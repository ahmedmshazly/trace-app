# Personal memory operations (feature 005)

## Enable locally

Install with `npm run install:all`. MongoDB **must be a replica set** for the
cross-collection privacy transactions. `docker compose up -d` configures a
single-member development replica set automatically. Atlas already supports
transactions. Do not run this version against standalone MongoDB.

For `npm run dev` on the host, start only MongoDB with
`docker compose up -d mongo` and use
`mongodb://localhost:27017/trace_dev?replicaSet=rs0&directConnection=true`.
The full Compose stack already configures its API connection correctly.

Set `INTELLIGENCE_ENABLED=true` on the API and start the app. Open **Memory**,
enable **Personal memory**, and capture an English entry such as “Slept five
hours. Felt drained after lunch.” The browser Web Worker processes pending
entries while the app is open. Existing entries are backfilled newest first.
Capture does not invoke a model; durable writes share an account lock with
deletion so a racing capture cannot recreate data after an account wipe.

The feature flag defaults to off. Extraction families are always candidates in
this release: confirm/correct observations before they enter charts or factual
review topics. Raw-entry review excerpts do not require confirmation.

## Optional local semantic model

Enable **Semantic matching** separately. Transformers.js runs the Apache-2.0
`Xenova/all-MiniLM-L6-v2` checkpoint at revision
`751bff37182d3f1213fa05d7196b954e230abad9` using quantized CPU/WASM inference.
Long entries are chunked before mean pooling; vectors are normalized. Model
files are downloaded from Hugging Face, without journal content. ONNX runtime
assets are served same-origin under `/onnx/`. Vercel CSP permits WASM and the
model download hosts, while keeping scripts and workers same-origin.

Only public model assets are cached by the inference library. The semantic
index and private worker data are held in memory, isolated by account and
cleared on logout. Download/storage failures pause analysis with a retry action.
Turning semantic matching off retains basic extraction.

## Free Render fallback

The optional `render.yaml` blueprint specifies **plan: free**, one web service,
no paid database, cron job, persistent disk or inference API. Nothing is
provisioned automatically by installation. Configure:

| API | Render service |
| --- | --- |
| `RENDER_ANALYSIS_URL=https://your-service.onrender.com` | `APP_ORIGIN=https://your-trace-origin` |
| `ANALYSIS_SERVICE_SECRET` (>=32 random characters) | Same `ANALYSIS_SERVICE_SECRET` |

Open Memory and explicitly select Render. Each job receives a five-minute,
HMAC-signed grant binding its entry revision, input digest, lease and callback.
Render has no database credentials. It validates input, serializes inference,
and submits through the configured API callback. There is no fire-and-forget
work inside Vercel. Callbacks and session-based completion share stale-job guards.

The free service may sleep or be unavailable. Switching providers invalidates
outstanding leases. In-progress browser computation is terminated; jobs left by
closed tabs can be reclaimed after lease expiry. No synthetic keepalive traffic
is generated. Render still requires a real browser/app request to start work.

## Recovery, quotas and export

- Entry revisions invalidate analysis on edit/backdating/delete/restore.
- MongoDB transactions serialize concept/correction/follow-up writes against
  source mutations and account deletion. Derived data is removed on account or
  full-corpus deletion; stale callbacks cannot recreate it.
- `ANALYSIS_QUOTA_BYTES` defaults to 50,000,000 **per account**. It includes
  persisted analysis, concepts, corrections and follow-ups (BSON payloads).
  Index overhead and total database capacity need separate monitoring. This is
  a bounded personal/beta deployment, not unlimited free multi-tenant storage.
- Exhaustion rolls back derived writes and pauses analysis, preserving source
  capture. Export data and adjust the free deployment's capacity allocation;
  never silently upgrade a plan. Operator database monitoring should preserve
  headroom for raw entries and authentication data.
- Interactive views cap at 5,000 entries and label partial results. Observations
  paginate in groups of 50; review excerpts are bounded, and opening a source
  fetches the full current owned entry. Signal views label their 100-concept /
  500-point limits. Narrow dates to see other periods. Analysis JSON export traverses the entire analyzed
  corpus and includes concepts, correction overlays and follow-ups separately.
- Original Markdown/JSON exports keep their original shape.
- Pause all new work with `INTELLIGENCE_ENABLED=false`; capture keeps working.
  Re-enable to resume leases/backfill. Keep previous application artifacts and
  additive fields for rollback; do not drop source data.

## Evaluation and release gates

Run `npm run test:intelligence`, `npm test --prefix backend`,
`npm test --prefix services/analysis`, and frontend typecheck/lint/build/e2e.
The backend suite starts a temporary replica set.

`node packages/intelligence/evaluate.js held-out.jsonl` evaluates exact supported
facts, precision and recall per family. Each line contains `body`, `expected`
(`kind`, `evidence`, `value`), `reviewedByHuman` and `split: "holdout"`.
The example fixture is explicitly **not human reviewed** and cannot pass.
At least 50 human-reviewed positives per family and 95% precision are required;
inspect negatives, abstention and bias before changing factual-use policy.
The tool never enables production families automatically.

`npm run benchmark --prefix services/analysis` measures real local model
execution and peak RSS; it fails above 384 MB. This measures the test host,
not Render's 0.1-CPU runtime. Measure hosted cold/warm latency separately.

Local verification on 2026-12-09 with Transformers.js 4.3.2 measured approximately
189 MB peak RSS across ten sample inference runs, below the 384 MB gate. Chromium
also exercised the downloaded model under the production CSP. These are
engineering checks, not human-reviewed extraction-accuracy certification.

GLiNER/richer extraction, generated prose, automatic experiment outcomes and
statistical associations remain outside the activated capabilities until
their separate quality/resource gates are met. The running app reports the
actual engine and candidate status instead of claiming unsupported intelligence.
