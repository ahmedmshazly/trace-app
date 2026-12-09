import { readFile } from "node:fs/promises";
import { analyze, ENGINE_VERSION } from "./index.js";
if (!process.argv[2]) throw new Error("Usage: node evaluate.js held-out.jsonl");
const cases = (await readFile(process.argv[2], "utf8"))
  .trim()
  .split("\n")
  .map(JSON.parse);
const reports = new Map();
for (const item of cases) {
  const actual = analyze({
    body: item.body,
    revision: 1,
    occurredAt: "2026-12-09T00:00:00Z",
  }).observations;
  for (const kind of new Set([
    ...actual.map((o) => o.kind),
    ...item.expected.map((o) => o.kind),
  ])) {
    const r = reports.get(kind) ?? {
      family: kind,
      truePositive: 0,
      falsePositive: 0,
      falseNegative: 0,
      humanReviewedPositives: 0,
    };
    const predicted = actual.filter((o) => o.kind === kind);
    const gold = item.expected.filter((o) => o.kind === kind);
    const remaining = [...gold];
    for (const p of predicted) {
      const i = remaining.findIndex(
        (g) => g.evidence === p.evidence && g.value === p.value,
      );
      if (i < 0) r.falsePositive++;
      else {
        r.truePositive++;
        remaining.splice(i, 1);
      }
    }
    r.falseNegative += remaining.length;
    if (item.reviewedByHuman === true && item.split === "holdout")
      r.humanReviewedPositives += gold.length;
    reports.set(kind, r);
  }
}
const families = [...reports.values()].map((r) => {
  const precision = r.truePositive / (r.truePositive + r.falsePositive || 1);
  const recall = r.truePositive / (r.truePositive + r.falseNegative || 1);
  return {
    ...r,
    precision,
    recall,
    eligible:
      precision >= 0.95 &&
      r.humanReviewedPositives >= 50 &&
      cases.every((c) => c.reviewedByHuman === true && c.split === "holdout"),
  };
});
process.stdout.write(
  JSON.stringify(
    {
      engine: ENGINE_VERSION,
      examples: cases.length,
      families,
      note: "This report does not enable automatic factual use. Review label quality and family coverage before a release.",
    },
    null,
    2,
  ) + "\n",
);
if (!families.length || families.some((r) => !r.eligible)) process.exitCode = 2;
