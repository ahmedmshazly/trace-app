import http from "node:http";
import { readFileSync } from "node:fs";
import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import {
  analyze,
  embedText,
  EMBEDDING_MODEL,
  EMBEDDING_REVISION,
} from "@trace/intelligence";
import { pathToFileURL } from "node:url";

export function verifyGrant(raw, secret, now = Date.now()) {
  if (
    !secret ||
    secret.length < 32 ||
    typeof raw !== "string" ||
    raw.length > 2000
  )
    throw new Error("Invalid grant");
  const [payload, signature] = raw.split(".");
  if (!payload || !/^[a-f\d]{64}$/.test(signature ?? ""))
    throw new Error("Invalid grant");
  const digest = createHmac("sha256", secret).update(payload).digest();
  if (!timingSafeEqual(digest, Buffer.from(signature, "hex")))
    throw new Error("Invalid grant");
  const grant = JSON.parse(Buffer.from(payload, "base64url").toString());
  if (
    !Number.isFinite(grant.exp) ||
    grant.exp <= now ||
    grant.exp > now + 300_000 ||
    typeof grant.callbackUrl !== "string"
  )
    throw new Error("Expired grant");
  return grant;
}
let model;
export function readServiceSecret(env = process.env) {
  return (
    env.ANALYSIS_SERVICE_SECRET ??
    (env.ANALYSIS_SERVICE_SECRET_FILE
      ? readFileSync(env.ANALYSIS_SERVICE_SECRET_FILE, "utf8").trim()
      : undefined)
  );
}
async function embedding(text) {
  model ??= import("@huggingface/transformers")
    .then(async ({ pipeline, env }) => {
      env.allowLocalModels = false;
      env.backends.onnx.wasm.numThreads = 1;
      return pipeline("feature-extraction", EMBEDDING_MODEL, {
        revision: EMBEDDING_REVISION,
        dtype: "q8",
        device: "cpu",
      });
    })
    .catch((error) => {
      model = undefined;
      throw error;
    });
  const extract = await model;
  return embedText(text, (text) =>
    extract(text, { pooling: "mean", normalize: true }),
  );
}
export function createServer({
  secret = readServiceSecret(),
  origin = process.env.APP_ORIGIN,
  embed = embedding,
  callback = fetch,
} = {}) {
  if (!secret || secret.length < 32 || !origin)
    throw new Error(
      "APP_ORIGIN and a 32-character ANALYSIS_SERVICE_SECRET are required",
    );
  let busy = false;
  return http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.headers.origin === origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "content-type");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    }
    const send = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health")
      return send(200, {
        healthy: true,
        capabilities: ["rules", "embeddings"],
        busy,
      });
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    if (
      req.method !== "POST" ||
      !["/analyze", "/embed-query"].includes(req.url)
    )
      return send(404, { error: "Not found" });
    if (busy) return send(429, { error: "Analysis is busy; retry shortly" });
    let acquired = false;
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 60_000) {
          send(413, { error: "Payload too large" });
          return;
        }
      }
      const body = JSON.parse(raw);
      const grant = verifyGrant(body.grant, secret);
      if (
        grant.callbackUrl !== `${origin}/api/memory/worker-complete` ||
        createHash("sha256")
          .update(JSON.stringify(body.input))
          .digest("hex") !== grant.inputHash
      )
        throw new Error("Invalid input");
      if (busy) return send(429, { error: "Analysis is busy; retry shortly" });
      busy = true;
      acquired = true;
      if (req.url === "/embed-query") {
        if (grant.scope !== "query" || body.input.body.length > 1000)
          throw new Error("Invalid query");
        return send(200, { embedding: await embed(body.input.body) });
      }
      if (grant.scope) throw new Error("Invalid job scope");
      const result = analyze(body.input);
      if (grant.embeddings) result.embedding = await embed(body.input.body);
      let accepted = false;
      try {
        const response = await callback(grant.callbackUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ grant: body.grant, result }),
          signal: AbortSignal.timeout(15000),
        });
        accepted = response.ok;
      } catch {
        /* The caller can publish with its own authenticated session. */
      }
      return send(200, { result, accepted });
    } catch {
      return send(422, { error: "Invalid job or unavailable local model" });
    } finally {
      if (acquired) busy = false;
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const server = createServer();
  server.requestTimeout = 120_000;
  server.headersTimeout = 15_000;
  server.listen(Number(process.env.PORT || 10000), "0.0.0.0");
}
