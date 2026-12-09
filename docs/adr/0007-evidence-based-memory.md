# ADR-0007: Derived personal memory and interchangeable local inference

Accepted 2026-12-09 for feature 005, authorized by the product owner.

Keep the MERN system of record. Add an ESM engine shared by a browser Web Worker
and an optional free Render Node service. No paid inference, Python service,
second database, message broker or generative model is introduced.

Entry revision and leased analysis live in the entry document. Publication is
an expiring lease/revision check inside a transaction, so an obsolete extractor cannot resurrect deleted
content or overwrite a newer interpretation. Derived observations are embedded
and bounded; separate user-scoped collections hold concepts, corrections and
follow-ups. Raw entry exports remain backward-compatible.

MongoDB replica-set transactions and a per-account write lock serialize
cross-collection publication with source edits, capture and account deletion.
The single-member replica set in Compose and tests meets this deployment
requirement. It prevents partial privacy deletion and orphaned derived text
under concurrent callbacks.

Trained embedding models run locally in the selected runner. Rules perform
conservative extraction; optional richer models must pass accuracy and resource
gates before activation. No candidate is presented as a verified fact.

Consequences: analysis is eventually consistent and pauses with unavailable
compute. Render may sleep and has a smaller capability set. A strict derived
storage quota bounds free-tier use. Statistical associations and generated prose
are deferred until their evidence/quality gates are met. Derived data and edits
must be invalidated and purged with their source.
