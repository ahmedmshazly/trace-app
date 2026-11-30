# Trace revenue study (2026-11-30)

Verdict: KILL as a revenue product. Keep as a personal tool and portfolio piece.
Confidence: moderate-high. This is research, not a market test. A kill call here means "the odds do not justify the owner's time", not "proven impossible".

Method: public web research (pages fetched 2026-11-30) plus one adversarial AI critique (Muse, session 1). Muse is an AI critique and is not independent validation. Prices below were read on the vendor pages or App Store listings on the date above; they can change.

## What Trace has
One-line timestamped life log. Capture, timeline, search, tags, Markdown/JSON export, edit/backdate/soft-delete, accounts, password reset, account delete. Solid security basics (see the earlier audit). `createdAt` never changes; `occurredAt` is editable. No auto-capture, no sync apps, no AI, no integrations.

## Angles tested
| Angle | Existing products (source) | Price points seen | Why it fails for Trace |
|---|---|---|---|
| Developer wins / brag log | dev.log https://getdevlog.app/ ; DevChrono https://devchrono.com/ ; Bragduck https://bragduck.com/ ; Bragbook https://www.withbrag.com/pricing | DevChrono $7/mo or $72/yr; Bragduck Pro $4/mo; Bragbook $10/mo or $99/yr; dev.log free tier | Rivals auto-capture from GitHub/Jira and generate review text. A manual one-liner log is the free part everywhere. Demand source is the "brag document" habit (Julia Evans essay, https://nodesk.co/articles/brag-documents/), which people do in a plain doc. |
| Workplace evidence log | IncidentVault https://vaultlabs.app/incidentvault ; Traily https://apps.apple.com/us/app/traily-work-incident-log/id6755636564 ; WorkplaceLog https://apps.apple.com/us/app/workplacelog/id6763992115 ; WorkProof https://workproof.me/ ; also VERA, MyHRProof, ProofSnap | IncidentVault $9.99 once; Traily $19.99 once (17 ratings); WorkplaceLog $3.99/mo, $29.99/yr, $39.99 lifetime; WorkProof EUR 27/yr | At least 8 entrants at $10-40 one-off. Buyers want tamper-evidence. Trace's editable `occurredAt` and soft-delete cut against that. Traily's 17 ratings suggest small volume even for a dedicated product. Legal risk and trust burden are high for a solo student. |
| Freelancer proof-of-work log | ClearTimeline https://www.cleartimeline.com/features/proof-timeline (immutable server timestamps, client portal); Tracely https://www.gettracely.com/ | not verified | Needs client-facing portal and immutability. Different product. |
| Inventor / IP notebook | LeoLog https://leolog.io/ ; TimeBinder https://timebinder.io/invention-records-timestamping/ | not verified | Needs hash anchoring and legal credibility. |
| Self-hosted / privacy journal | Memos https://usememos.com/ (MIT, free, about 64.6k GitHub stars); Journiv https://github.com/journiv/journiv-app | free | Free open source sets the price at zero for the self-hosting crowd. |
| Build-in-public founder log | commiToday https://shipdesk.dev/blog/commitoday-build-in-public-from-your-commits ; LaunchLogs; IndieLog | mostly free or commit-driven | Value is auto-generated posts from commits, not a manual log. |
| Mainstream journaling | Day One https://dayoneapp.com/blog/introducing-day-one-silver-and-gold/ | Silver $49.99/yr, Gold $74.99/yr | Entrenched brand, apps on every platform. Trace is web-only. |

Market-size reports for "digital journal apps" (e.g. https://www.researchandmarkets.com/reports/6035247/digital-journal-apps-market-report) are top-down vendor figures and say nothing about what a web-only newcomer can capture. Not used.

## Name
"Trace" is a poor brand: several unrelated journal and diary apps already use it on the App Store (examples: https://apps.apple.com/ca/app/trace-a-daily-journal/id6758528656 , https://apps.apple.com/us/app/trace-voice-journal/id6785563053 , https://thetracejournal.com/). Muse also flagged a US trademark, which I did not verify. Muse says Whenline, Timestitch and Chronolog collide too (unverified by me). Rename before any public launch.

## The only wedge that beats free tools
Automatic capture (GitHub, calendar, chat) that produces review-ready text. Every strong competitor does this. It means integrations, OAuth, LLM cost and support. A solo student building a GitHub-only version could do it in weeks (Muse opinion), but would enter against DevChrono, Bragduck, Bragbook and dev.log with no distribution. I do not recommend it.

## Where I agree and disagree with Muse
- Agree: kill as revenue, every tested niche has cheaper or free incumbents, name collides, auto-capture is the only gap.
- Agree: Muse could not verify several prices and the trademark. I verified DevChrono, Bragduck, Bragbook, IncidentVault, Traily, WorkplaceLog and WorkProof prices on their own pages.
- Not tested by anyone: co-parenting logs, landlord/tenant incidents, caregiver logs, symptom logs. These are plausible but are legal or health-adjacent, need structured fields and export formats, and carry trust and liability burden. I did not research them and do not recommend chasing them without evidence.

## Honest revenue range
Realistic: near zero to low tens of dollars a month with no distribution. I found no source showing payers for a generic one-line log. Do not treat this as a forecast.

## If the owner still wants a test (not recommended)
One page, one price (about $60/yr or $20 one-off), no new features. Owner posts it himself in two developer communities. Pass: 200+ qualified visitors and 10+ payers in 30 days. Stop at day 30 under 5 payers, day 60 under 15, or week-4 retention under 30%. Needs a billing integration and a rename first. None of this has been built.

## Best use
Personal tool, portfolio piece (spec-driven, 48 backend tests, good security), and a case study. Merge the dependency-fix branch (`audit-dep-fixes`) after checking a preview deploy and a password-reset email.
