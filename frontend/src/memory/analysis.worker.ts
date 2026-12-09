import {
  analyze,
  embedText,
  EMBEDDING_MODEL,
  EMBEDDING_REVISION,
  semanticRank,
} from '@trace/intelligence';
import type { AnalysisInput } from '@trace/intelligence';
let extractor: Promise<(text: string) => Promise<{ data: ArrayLike<number> }>> | undefined;
async function embed(text: string) {
  if (!extractor)
    extractor = import('@huggingface/transformers').then(async ({ pipeline, env }) => {
      env.allowLocalModels = false;
      env.backends.onnx.wasm!.numThreads = 1;
      env.backends.onnx.wasm!.wasmPaths = '/onnx/';
      const model = await pipeline('feature-extraction', EMBEDDING_MODEL, {
        revision: EMBEDDING_REVISION,
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (p: any) => {
          if (p.status === 'progress')
            self.postMessage({
              type: 'progress',
              message: `Downloading language model: ${Math.round(p.progress)}%`,
            });
        },
      });
      return async (text: string) => ({
        data: (await model(text, { pooling: 'mean', normalize: true })).data as Float32Array,
      });
    });
  return embedText(text, (await extractor)!);
}
async function respond(
  event: MessageEvent<{
    id: number;
    type: 'analyze' | 'search';
    input?: AnalysisInput;
    embeddings?: boolean;
    query?: string;
    rows?: { id: string; embedding: number[] }[];
  }>,
) {
  const { id, type } = event.data;
  try {
    if (type === 'search') {
      const query = await embed(event.data.query!);
      self.postMessage({ id, result: semanticRank(query, event.data.rows ?? []).slice(0, 30) });
    } else {
      const result = analyze(event.data.input!);
      if (event.data.embeddings) result.embedding = await embed(event.data.input!.body);
      self.postMessage({ id, result });
    }
  } catch {
    // Dependency/network errors may contain URLs; never relay text or tokens.
    self.postMessage({
      id,
      error:
        'The local model could not run. Retry or disable semantic matching to use basic extraction.',
    });
  }
}
let queue = Promise.resolve();
self.onmessage = (event) => {
  queue = queue.then(() => respond(event));
};
