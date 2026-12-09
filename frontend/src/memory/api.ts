import { request } from '../api/client';
import type { AnalysisInput, AnalysisResult, Observation } from '@trace/intelligence';
export interface Preferences {
  enabled: boolean;
  provider: 'browser' | 'render';
  embeddings: boolean;
  resurfacing: boolean;
  timezone: string;
}
export interface MemoryStatus {
  generation?: number;
  available: boolean;
  preferences: Preferences;
  total: number;
  analyzed: number;
  pending: number;
  bytes: number;
  quotaBytes: number;
  renderAvailable: boolean;
  familyGate: string;
  engine: string;
}
export interface Job {
  id: string;
  token: string;
  input: AnalysisInput;
  embeddings: boolean;
  provider: 'browser' | 'render';
  renderUrl?: string;
  grant?: string;
}
export interface MemoryRow extends Observation {
  entryId: string;
  revision: number;
  conceptId: string;
  conceptLabel: string;
  body: string;
}
export interface Concept {
  id: string;
  label: string;
  aliases: string[];
  kind: string;
  unit: string | null;
  status: string;
  hidden: boolean;
  count: number;
}
export interface Source {
  entryId: string;
  occurredAt: string;
  body: string;
}
export interface Review {
  total: number;
  analyzed: number;
  loggedDays: number;
  candidates: number;
  confirmed: number;
  truncated: boolean;
  topics: { label: string; count: number; entryIds: string[] }[];
  days: { day: string; entries: Source[] }[];
  decisions: MemoryRow[];
}
export interface Signal {
  id: string;
  label: string;
  kind: string;
  unit: string | null;
  points: { at: string; value: number | string; entryId: string; evidence: string }[];
}
export interface FollowUp {
  id: string;
  entryId: string;
  evidence: string;
  dueAt: string;
  state: string;
  outcomeEntryId?: string;
}
export interface VectorRow {
  id: string;
  revision: number;
  body: string;
  occurredAt: string;
  embedding: number[];
}
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return request(method, `/memory${path}`, body === undefined ? {} : { body }) as Promise<T>;
}
export const memoryApi = {
  status: () => call<MemoryStatus>('GET', '/status'),
  preferences: (patch: Partial<Preferences>) => call<Preferences>('PATCH', '/preferences', patch),
  claim: () => call<{ job: Job | null }>('POST', '/jobs/claim'),
  queryGrant: (text: string) =>
    call<{ input: AnalysisInput; grant: string; renderUrl: string }>('POST', '/query-grant', {
      text,
    }),
  complete: (job: Job, result: AnalysisResult) =>
    call('POST', '/jobs/complete', {
      id: job.id,
      token: job.token,
      revision: job.input.revision,
      result,
    }),
  release: (job: Job) => call('POST', '/jobs/release', { id: job.id, token: job.token }),
  observations: (range = '') =>
    call<{ items: MemoryRow[]; truncated: boolean; nextOffset: number | null }>(
      'GET',
      `/observations${range}`,
    ),
  source: (id: string) => call<Source>('GET', `/sources/${id}`),
  correct: (
    row: MemoryRow,
    patch: { status: 'confirmed' | 'dismissed'; value?: string | number; conceptId?: string },
  ) => call('PATCH', `/observations/${row.entryId}/${row.key}`, patch),
  concepts: () => call<{ items: Concept[] }>('GET', '/concepts'),
  concept: (
    id: string,
    patch: Partial<Pick<Concept, 'label' | 'aliases' | 'hidden'>> & { confirmed?: boolean },
  ) => call('PATCH', `/concepts/${id}`, patch),
  review: (range: string) => call<Review>('GET', `/reviews${range}`),
  signals: (range: string) =>
    call<{ groups: Signal[]; interpretation: string; sampled?: boolean }>(
      'GET',
      `/signals${range}`,
    ),
  resurfacing: () => call<{ items: MemoryRow[] }>('GET', '/resurfacing'),
  followUps: () => call<{ items: FollowUp[] }>('GET', '/follow-ups'),
  followUp: (row: MemoryRow, dueAt: string) =>
    call('POST', '/follow-ups', { entryId: row.entryId, key: row.key, dueAt }),
  updateFollowUp: (id: string, patch: { state: string; dueAt?: string; outcomeEntryId?: string }) =>
    call('PATCH', `/follow-ups/${id}`, patch),
  embeddings: (cursor?: string) =>
    call<{ items: VectorRow[]; nextCursor: string | null }>(
      'GET',
      `/embeddings${cursor ? `?cursor=${cursor}` : ''}`,
    ),
  export: () => call<unknown>('GET', '/export'),
};
