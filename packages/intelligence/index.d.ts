export type Kind =
  | "measurement"
  | "state"
  | "activity"
  | "entityMention"
  | "idea"
  | "decision"
  | "intention"
  | "outcome"
  | "relationship";
export interface Observation {
  key: string;
  kind: Kind;
  concept: string;
  label: string;
  value: string | number;
  unit: string | null;
  start: number;
  end: number;
  evidence: string;
  subject: "self" | "unknown" | "other";
  modality: "actual" | "planned" | "hypothetical" | "quoted";
  negated: boolean;
  status: "candidate" | "confirmed" | "dismissed";
  occurredAt: string;
  timePrecision: "entry" | "unresolved";
  method: string;
}
export interface AnalysisInput {
  body: string;
  occurredAt: string;
  revision: number;
}
export interface AnalysisResult {
  version: string;
  capabilities: string[];
  observations: Observation[];
  embedding?: number[];
  embeddingModel?: string;
}
export const ENGINE_VERSION: string;
export function analyze(input: AnalysisInput): AnalysisResult;
export function validateEvidence(
  body: string,
  observations: Observation[],
): boolean;
export function cosine(a: readonly number[], b: readonly number[]): number;
export function semanticRank(
  query: readonly number[],
  rows: { id: string; embedding: number[] }[],
): { id: string; score: number }[];
export const EMBEDDING_MODEL: string;
export const EMBEDDING_REVISION: string;
export function embedText(
  text: string,
  extract: (text: string) => Promise<{ data: ArrayLike<number> }>,
): Promise<number[]>;
