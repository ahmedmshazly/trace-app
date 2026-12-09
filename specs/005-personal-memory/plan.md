# 005 implementation plan

1. Shared ESM TypeScript-compatible intelligence package: deterministic conservative
   extraction, evidence validation, semantic similarity and optional local embeddings.
2. Entry-owned revision/lease and embedded published analysis provide single-document
   compare-and-swap publication; concepts/feedback/follow-ups are user-scoped collections.
3. Authenticated REST contracts for settings, claims, completion, observations,
   concepts, weekly reviews, signals, resurfacing, follow-ups and analysis export.
4. Browser Web Worker and abortable coordinator, basic/enhanced capability reporting,
   semantic index isolated in memory by authenticated account; Render HTTP adapter.
5. Existing design tokens and components for memory workspace, evidence inspector,
   review navigation, concept curation, charts and follow-ups.
6. Unit/adversarial, integration/isolation/lifecycle and browser tests; pinned-model
   evaluation harness and resource benchmark. Enhanced capabilities are gated.

Complexity: retain MongoDB; embedded analysis avoids an extra queue. Replica-set
transactions serialize source/account deletion with cross-collection publication.
Models add semantic matching without an external inference API.
Render has no database access and no long-lived browser credential.
