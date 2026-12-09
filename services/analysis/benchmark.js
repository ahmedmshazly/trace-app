import {
  analyze,
  embedText,
  EMBEDDING_MODEL,
  EMBEDDING_REVISION,
} from "@trace/intelligence";
import { pipeline, env } from "@huggingface/transformers";
env.backends.onnx.wasm.numThreads = 1;
const start = performance.now();
const model = await pipeline("feature-extraction", EMBEDDING_MODEL, {
  revision: EMBEDDING_REVISION,
  dtype: "q8",
  device: "cpu",
});
const input = {
  body: "Slept five hours. Felt drained after lunch. Decided to stop late coffee for two weeks.",
  occurredAt: "2026-12-09T00:00:00Z",
  revision: 1,
};
for (let i = 0; i < 10; i++) {
  analyze(input);
  await embedText(input.body, (text) =>
    model(text, { pooling: "mean", normalize: true }),
  );
}
const peakMb = process.resourceUsage().maxRSS / 1024;
process.stdout.write(
  JSON.stringify({
    model: EMBEDDING_MODEL,
    revision: EMBEDDING_REVISION,
    samples: 10,
    elapsedMs: Math.round(performance.now() - start),
    peakMb,
    passedMemoryGate: peakMb <= 384,
  }) + "\n",
);
if (peakMb > 384) process.exitCode = 1;
