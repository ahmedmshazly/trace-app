import { memoryApi, type MemoryStatus, type Preferences, type Job, type VectorRow } from './api';
import type { AnalysisResult } from '@trace/intelligence';
import { semanticRank } from '@trace/intelligence';
const { useState, useEffect, useRef, useCallback } = React;
export function useMemory(userId: string | undefined) {
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [activity, setActivity] = useState('');
  const [error, setError] = useState('');
  const [generation, setGeneration] = useState(0);
  const worker = useRef<Worker | null>(null);
  const serial = useRef(0);
  const alive = useRef(true);
  const requests = useRef(
    new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>(),
  );
  const vectors = useRef<VectorRow[]>([]);
  const vectorGeneration = useRef<number | null>(null);
  const searchController = useRef<AbortController | null>(null);
  const rpc = useCallback(
    (payload: unknown) =>
      new Promise<any>((resolve, reject) => {
        if (!worker.current) {
          reject(new Error('Local analysis is not ready'));
          return;
        }
        const id = ++serial.current;
        requests.current.set(id, { resolve, reject });
        worker.current.postMessage({ ...(payload as object), id });
      }),
    [],
  );
  const refresh = useCallback(async () => {
    const next = await memoryApi.status();
    if (alive.current) setStatus(next);
    return next;
  }, []);
  useEffect(() => {
    alive.current = true;
    const local = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
    worker.current = local;
    local.onmessage = (event) => {
      if (event.data.type === 'progress') {
        setActivity(event.data.message);
        return;
      }
      const pending = requests.current.get(event.data.id);
      requests.current.delete(event.data.id);
      if (event.data.error) pending?.reject(new Error(event.data.error));
      else pending?.resolve(event.data.result);
    };
    local.onerror = () => {
      for (const pending of requests.current.values())
        pending.reject(new Error('Local analysis stopped. Retry to resume.'));
      requests.current.clear();
    };
    void refresh().catch(() => {
      /* capture works even when memory is unavailable */
    });
    return () => {
      alive.current = false;
      local.terminate();
      searchController.current?.abort();
      worker.current = null;
      vectors.current = [];
      for (const pending of requests.current.values())
        pending.reject(new Error('Analysis stopped'));
      requests.current.clear();
    };
  }, [userId, refresh, generation]);
  const enabled = status?.available && status.preferences.enabled;
  const provider = status?.preferences.provider;
  const embeddings = status?.preferences.embeddings;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    let job: Job | null = null;
    async function tick() {
      try {
        job = (await memoryApi.claim()).job;
        if (cancelled) {
          if (job) await memoryApi.release(job);
          return;
        }
        if (!job) {
          setActivity('Up to date');
          await refresh();
          timer = setTimeout(() => void tick(), 15000);
          return;
        }
        setActivity(
          job.provider === 'render' ? 'Analyzing on Render…' : 'Analyzing on this device…',
        );
        let result: AnalysisResult;
        if (job.provider === 'render') {
          const response = await fetch(`${job.renderUrl}/analyze`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ grant: job.grant, input: job.input }),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
          });
          if (!response.ok)
            throw new Error('Render analysis is unavailable. It may be waking up; retry shortly.');
          const output = await response.json();
          result = output.result;
          if (output.accepted) {
            job = null;
            if (!cancelled) {
              await refresh();
              timer = setTimeout(() => void tick(), 100);
            }
            return;
          }
        } else
          result = await rpc({ type: 'analyze', input: job.input, embeddings: job.embeddings });
        if (cancelled) return;
        await memoryApi.complete(job, result);
        job = null;
        vectors.current = [];
        if (!cancelled) {
          await refresh();
          setError('');
          timer = setTimeout(() => void tick(), 100);
        }
      } catch (err) {
        if (job && !cancelled) await memoryApi.release(job).catch(() => {});
        if (!cancelled) {
          setActivity('Analysis paused');
          setError(err instanceof Error ? err.message : 'Analysis could not finish');
        }
      }
    }
    void tick();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, provider, embeddings, rpc, refresh, generation]);
  const configure = useCallback(
    async (patch: Partial<Preferences>) => {
      await memoryApi.preferences(patch);
      setError('');
      vectors.current = [];
      await refresh();
      setGeneration((g) => g + 1);
    },
    [refresh],
  );
  const search = useCallback(
    async (query: string) => {
      if (!status?.preferences.embeddings) throw new Error('Enable semantic matching first.');
      searchController.current?.abort();
      const controller = new AbortController();
      searchController.current = controller;
      const snapshot = await memoryApi.status();
      const indexVersion = snapshot.generation ?? 0;
      let rows = vectors.current;
      if (!rows.length || vectorGeneration.current !== indexVersion) {
        rows = [];
        let cursor: string | undefined;
        do {
          const page = await memoryApi.embeddings(cursor);
          if (!alive.current) return [];
          rows.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        vectors.current = rows;
        vectorGeneration.current = indexVersion;
      }
      let ranked: { id: string; score: number }[];
      if (status.preferences.provider === 'render') {
        const job = await memoryApi.queryGrant(query);
        const response = await fetch(`${job.renderUrl}/embed-query`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ grant: job.grant, input: job.input }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
        });
        if (!response.ok)
          throw new Error('Render semantic matching is unavailable. Retry shortly.');
        ranked = semanticRank((await response.json()).embedding, rows).slice(0, 30);
      } else
        ranked = (await rpc({
          type: 'search',
          query,
          rows: rows.map((r) => ({ id: r.id, embedding: r.embedding })),
        })) as { id: string; score: number }[];
      return ranked
        .filter((r) => r.score > 0)
        .map((r) => ({ ...rows.find((e) => e.id === r.id)!, score: r.score }));
    },
    [rpc, status?.preferences.embeddings, status?.preferences.provider],
  );
  return {
    status,
    activity,
    error,
    refresh,
    configure,
    search,
    retry: () => {
      setError('');
      setGeneration((g) => g + 1);
    },
  };
}
