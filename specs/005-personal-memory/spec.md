# 005 — Evidence-based personal memory

Status: implementation · Authorized: conversation, 2026-12-09

## Purpose
Turn English moments into private, correctable observations and evolving concepts.
Capture remains immediately usable. Every interpretation links to exact source text.
Only free services are permitted; browser execution is primary and Render is optional.

## Requirements and acceptance
- M1: extraction records UTF-16 evidence offsets, subject, modality, units, source time,
  extractor version and review status. Unsupported interpretation abstains.
- M2: new concepts are data; recurring candidates promote after three entries across
  two local days. Corrections/aliases never train a shared model.
- M3: jobs survive restarts, use expiring leases and reject stale/duplicate publication.
  Edits, deletion, restoration and account deletion invalidate dependent results.
- M4: browser and Render implement one contract. Switching never silently sends text
  to another provider. Private work stops at logout. No inference API or paid service.
- M5: inspect/correct observations, search dates/concepts, review a local week with
  processing coverage, source excerpts and factual summaries.
- M6: confirmed follow-ups support due dates, snooze, dismissal and explicit outcome
  links. Resurfacing is user-controlled; hypothetical actions are never completed facts.
- M7: compatible numeric signals and categories have accessible visualizations.
  Missing logs are unknown; causal claims and unvalidated associations are excluded.
- M8: derived JSON export is separate from legacy exports; content is never logged.
- M9: extraction families remain candidate-only until a human-reviewed holdout with
  >=50 positive examples/family reaches 95% precision. Never claim unrun validation.

## Evaluation examples
Include negation, third-party feelings, quoted speech, hypotheticals, uncertain dates,
conflicts, unknown phrases, multiline/emoji offsets, deletions and concurrent edits.
Performance targets: no capture regression; Render <=384 MB peak RSS. Free hosts
may sleep; no background delivery or uptime guarantee.
