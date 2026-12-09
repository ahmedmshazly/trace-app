import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { createServer, verifyGrant, readServiceSecret } from "../server.js";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const secret = "test-only-secret-with-at-least-thirty-two-characters";
test("reads a mounted secret file without putting credentials in process arguments", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-secret-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "secret");
  writeFileSync(path, `${secret}\n`, { mode: 0o600 });
  assert.equal(
    readServiceSecret({ ANALYSIS_SERVICE_SECRET_FILE: path }),
    secret,
  );
  assert.equal(readServiceSecret({ ANALYSIS_SERVICE_SECRET: secret }), secret);
});
function signed(payload) {
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${p}.${createHmac("sha256", secret).update(p).digest("hex")}`;
}
test("grants reject tampering and expiration", () => {
  const grant = signed({
    exp: Date.now() + 1000,
    callbackUrl: "https://trace.test/api/memory/worker-complete",
  });
  assert.ok(verifyGrant(grant, secret));
  assert.throws(() => verifyGrant(grant + "f", secret));
  assert.throws(() => verifyGrant(grant, secret, Date.now() + 2000));
});
test("runner validates the bound input, uses only the configured callback and never requires a database", async (t) => {
  let callbacks = 0;
  const origin = "https://trace.test";
  const server = createServer({
    secret,
    origin,
    callback: async () => {
      callbacks++;
      return { ok: true };
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const input = {
    body: "Slept five hours.",
    revision: 1,
    occurredAt: "2026-12-09T00:00:00Z",
  };
  const grant = signed({
    inputHash: createHash("sha256").update(JSON.stringify(input)).digest("hex"),
    callbackUrl: `${origin}/api/memory/worker-complete`,
    exp: Date.now() + 60000,
    embeddings: false,
  });
  const post = (body) =>
    fetch(`${base}/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const response = await post({ input, grant });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.result.observations[0].value, 5);
  assert.equal(result.accepted, true);
  assert.equal(callbacks, 1);
  assert.equal(
    (await post({ input: { ...input, body: "forged" }, grant })).status,
    422,
  );
  assert.equal((await post({ input, grant: "invalid" })).status, 422);
});
