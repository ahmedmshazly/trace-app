import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, validateEvidence, cosine } from "../index.js";
const run = (body) =>
  analyze({ body, revision: 1, occurredAt: "2026-12-09T12:00:00Z" });
test("extracts explicit measurements, a state, decision and tentative idea with evidence", () => {
  const body =
    "Slept five hours. Felt drained after lunch. Decided to stop late coffee for two weeks. Maybe a build queue would help Trace.";
  const result = run(body);
  assert.deepEqual(
    result.observations.map((o) => o.kind),
    ["measurement", "state", "decision", "idea"],
  );
  assert.equal(result.observations[0].value, 5);
  assert.equal(result.observations[1].concept, "drained");
  assert.equal(result.observations[2].modality, "planned");
  assert.equal(result.observations[3].modality, "hypothetical");
  assert.ok(result.observations.every((o) => o.status === "candidate"));
  assert.ok(validateEvidence(body, result.observations));
});
test("abstains on negation, attribution, quotes, hypotheticals and impossible durations", () => {
  for (const body of [
    "I did not sleep five hours.",
    "She felt drained.",
    "My friend slept five hours.",
    "If I slept five hours I would feel bad.",
    'He said "I felt happy".',
    "I felt not happy.",
    "I was told she felt drained.",
    "Slept 28 hours.",
  ])
    assert.equal(run(body).observations.length, 0, body);
});
test("preserves unfamiliar states and UTF-16 evidence positions", () => {
  const body = "🙂 a moment. Felt screen hangover after coding. #new_topic";
  const observations = run(body).observations;
  assert.equal(observations[0].concept, "screen hangover");
  assert.ok(validateEvidence(body, observations));
  assert.equal(
    validateEvidence(body, [{ ...observations[0], start: 0 }]),
    false,
  );
});
test("normalizes compatible durations and preserves rating scales", () => {
  assert.equal(run("Slept 90 minutes.").observations[0].value, 1.5);
  assert.equal(run("Energy 2/5.").observations[0].unit, "out of 5");
  assert.equal(run("Energy 8/5.").observations.length, 0);
});
test("replays deterministically and handles unknown text without inventing a fact", () => {
  assert.deepEqual(run("Quantum marmalade."), run("Quantum marmalade."));
  assert.equal(run("Quantum marmalade.").observations.length, 0);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([1], [1, 2]), 0);
});
test("discovers unfamiliar metric names, preserves unknown units and supports decimals", () => {
  const body =
    "Caffeine: 200 mg. Screen time was 3.5 hours. Noise budget: 8 widgets. Drank two cups of coffee. Energy 2.5/5.";
  const result = run(body);
  const measurements = result.observations.filter(
    (o) => o.kind === "measurement",
  );
  assert.deepEqual(
    measurements.map((o) => [o.concept, o.value, o.unit]),
    [
      ["caffeine", 200, "mg"],
      ["screen time", 3.5, "hours"],
      ["noise budget", 8, "widgets"],
      ["drank coffee", 2, "cups"],
      ["energy rating", 2.5, "out of 5"],
    ],
  );
  assert.ok(validateEvidence(body, measurements));
  assert.equal(run("Slept 5.5 hours.").observations[0].value, 5.5);
  assert.equal(run("Slept five hours?").observations.length, 0);
  assert.equal(run("Weight: fourteen kg.").observations.length, 0);
  assert.equal(
    run("Noise budget: one hundred widgets.").observations.length,
    0,
  );
  assert.equal(
    run("Target distance: 5 km.").observations[0].modality,
    "planned",
  );
  assert.equal(run("Temperature: -5 C.").observations[0].value, -5);
  assert.equal(
    run(`Count: ${"9".repeat(400)} widgets.`).observations.length,
    0,
  );
});
