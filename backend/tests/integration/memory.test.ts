import { beforeAll, afterEach, describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { startTestDb, clearDb } from '../helpers/db';
import { registerUser, bearer } from '../helpers/api';
import { EntryModel } from '../../src/models/entry';
import { ConceptModel, CorrectionModel, FollowUpModel } from '../../src/models/memory';
import { config } from '../../src/config';
const app = createApp();
beforeAll(startTestDb);
afterEach(clearDb);
async function setup(
  body = 'Slept five hours. Felt drained after lunch. Decided to stop late coffee.',
) {
  const { token, user } = await registerUser(app);
  await request(app)
    .patch('/api/memory/preferences')
    .set(bearer(token))
    .send({ enabled: true })
    .expect(200);
  const entry = (
    await request(app).post('/api/entries').set(bearer(token)).send({ body }).expect(201)
  ).body;
  return { token, user, entry };
}
async function processOne(token: string) {
  const job = (await request(app).post('/api/memory/jobs/claim').set(bearer(token)).expect(200))
    .body.job;
  const { analyze } = await import('@trace/intelligence');
  const result = analyze(job.input);
  const completion = { id: job.id, token: job.token, revision: job.input.revision, result };
  await request(app)
    .post('/api/memory/jobs/complete')
    .set(bearer(token))
    .send(completion)
    .expect(200);
  return { job, completion };
}
describe('personal memory: evidence, ownership and lifecycle', () => {
  it('is opt-in, claims once, publishes candidates and rejects duplicate completion', async () => {
    const { token } = await setup();
    const { completion } = await processOne(token);
    const status = (await request(app).get('/api/memory/status').set(bearer(token))).body;
    expect(status.analyzed).toBe(1);
    expect(status.familyGate).toBe('candidate-only');
    const rows = (await request(app).get('/api/memory/observations').set(bearer(token))).body.items;
    expect(rows).toHaveLength(3);
    expect(rows.every((o: { status: string }) => o.status === 'candidate')).toBe(true);
    await request(app)
      .post('/api/memory/jobs/complete')
      .set(bearer(token))
      .send(completion)
      .expect(409);
    expect(
      (await request(app).post('/api/memory/jobs/claim').set(bearer(token))).body.job,
    ).toBeNull();
  });
  it('prevents concurrent claims and reclaims an expired lease', async () => {
    const { token, entry } = await setup();
    const results = await Promise.all(
      [0, 1].map(() => request(app).post('/api/memory/jobs/claim').set(bearer(token))),
    );
    expect(results.filter((r) => r.body.job).length).toBe(1);
    await EntryModel.updateOne({ _id: entry.id }, { $set: { 'analysisLease.until': new Date(0) } });
    expect(
      (await request(app).post('/api/memory/jobs/claim').set(bearer(token))).body.job,
    ).toBeTruthy();
  });
  it('rejects invented observations and mismatched evidence', async () => {
    const { token } = await setup();
    const job = (await request(app).post('/api/memory/jobs/claim').set(bearer(token))).body.job;
    const { analyze } = await import('@trace/intelligence');
    const result = analyze(job.input);
    result.observations[0]!.value = 20;
    await request(app)
      .post('/api/memory/jobs/complete')
      .set(bearer(token))
      .send({ id: job.id, token: job.token, revision: job.input.revision, result })
      .expect(422);
    expect(await ConceptModel.countDocuments()).toBe(0);
  });
  it('invalidates old jobs on edit, deletion, disabling and provider changes', async () => {
    const { token, entry } = await setup();
    const job = (await request(app).post('/api/memory/jobs/claim').set(bearer(token))).body.job;
    const { analyze } = await import('@trace/intelligence');
    const completion = {
      id: job.id,
      token: job.token,
      revision: job.input.revision,
      result: analyze(job.input),
    };
    await request(app)
      .patch(`/api/entries/${entry.id}`)
      .set(bearer(token))
      .send({ body: 'Slept six hours.' })
      .expect(200);
    await request(app)
      .post('/api/memory/jobs/complete')
      .set(bearer(token))
      .send(completion)
      .expect(409);
    await processOne(token);
    await request(app).delete(`/api/entries/${entry.id}`).set(bearer(token)).expect(204);
    expect(
      (await request(app).get('/api/memory/observations').set(bearer(token))).body.items,
    ).toEqual([]);
    await request(app).post(`/api/entries/${entry.id}/restore`).set(bearer(token)).expect(200);
    expect((await request(app).get('/api/memory/status').set(bearer(token))).body.pending).toBe(1);
    await request(app)
      .patch('/api/memory/preferences')
      .set(bearer(token))
      .send({ enabled: false })
      .expect(200);
    await request(app).post('/api/memory/jobs/claim').set(bearer(token)).expect(409);
  });
  it('uses explicit confirmations for signals and preserves corrections on reprocessing', async () => {
    const { token, entry } = await setup();
    await processOne(token);
    expect((await request(app).get('/api/memory/signals').set(bearer(token))).body.groups).toEqual(
      [],
    );
    const row = (await request(app).get('/api/memory/observations').set(bearer(token))).body
      .items[0];
    await request(app)
      .patch(`/api/memory/observations/${entry.id}/${row.key}`)
      .set(bearer(token))
      .send({ status: 'confirmed', value: 6 })
      .expect(200);
    expect(
      (await request(app).get('/api/memory/signals').set(bearer(token))).body.groups[0].points[0]
        .value,
    ).toBe(6);
    await EntryModel.updateOne({ _id: entry.id }, { $set: { analysisPending: true } });
    await processOne(token);
    expect(
      (await request(app).get('/api/memory/observations').set(bearer(token))).body.items[0].value,
    ).toBe(6);
  });
  it('isolates corrections, concepts, follow-ups, exports and completions between users', async () => {
    const a = await setup();
    const b = await setup('A private second corpus.');
    const { completion } = await processOne(a.token);
    const row = (await request(app).get('/api/memory/observations').set(bearer(a.token))).body
      .items[0];
    await request(app)
      .patch(`/api/memory/observations/${a.entry.id}/${row.key}`)
      .set(bearer(b.token))
      .send({ status: 'confirmed' })
      .expect(404);
    await request(app)
      .patch(`/api/memory/concepts/${row.conceptId}`)
      .set(bearer(b.token))
      .send({ label: 'stolen' })
      .expect(404);
    await request(app)
      .post('/api/memory/jobs/complete')
      .set(bearer(b.token))
      .send(completion)
      .expect(409);
    expect(
      (await request(app).get('/api/memory/export').set(bearer(b.token))).body.entries,
    ).toEqual([]);
    await request(app).get('/api/memory/observations').expect(401);
  });
  it('records confirmed follow-ups and requires an owned outcome source', async () => {
    const { token, entry } = await setup();
    await processOne(token);
    const rows = (await request(app).get('/api/memory/observations').set(bearer(token))).body.items;
    const row = rows.find((r: { kind: string }) => r.kind === 'decision');
    const follow = (
      await request(app)
        .post('/api/memory/follow-ups')
        .set(bearer(token))
        .send({ entryId: entry.id, key: row.key, dueAt: '2027-01-01T00:00:00Z' })
        .expect(201)
    ).body;
    await request(app)
      .patch(`/api/memory/follow-ups/${follow.id}`)
      .set(bearer(token))
      .send({ state: 'completed' })
      .expect(422);
    const outcome = (
      await request(app)
        .post('/api/entries')
        .set(bearer(token))
        .send({ body: 'Finished the experiment.' })
    ).body;
    await request(app)
      .patch(`/api/memory/follow-ups/${follow.id}`)
      .set(bearer(token))
      .send({ state: 'completed', outcomeEntryId: outcome.id })
      .expect(200);
    await request(app)
      .patch(`/api/entries/${outcome.id}`)
      .set(bearer(token))
      .send({ body: 'The result needs a correction.' })
      .expect(200);
    expect(
      (await request(app).get('/api/memory/follow-ups').set(bearer(token))).body.items[0].state,
    ).toBe('needs-outcome');
    await request(app).delete(`/api/entries/${entry.id}`).set(bearer(token)).expect(204);
    expect(
      (await request(app).get('/api/memory/follow-ups').set(bearer(token))).body.items,
    ).toEqual([]);
  });
  it('purges all derived collections with a bulk deletion', async () => {
    const { token, user } = await setup();
    await processOne(token);
    await request(app)
      .delete('/api/entries')
      .set(bearer(token))
      .send({ password: 'correct horse battery' })
      .expect(200);
    expect(await ConceptModel.countDocuments({ userId: user.id })).toBe(0);
    expect(await CorrectionModel.countDocuments({ userId: user.id })).toBe(0);
    expect(await FollowUpModel.countDocuments({ userId: user.id })).toBe(0);
  });
  it('filters timeline dates using a half-open interval', async () => {
    const { token } = await setup();
    await request(app)
      .post('/api/entries')
      .set(bearer(token))
      .send({ body: 'old', occurredAt: '2020-01-01T00:00:00Z' });
    const page = await request(app)
      .get('/api/entries?from=2020-01-01T00:00:00Z&to=2020-01-02T00:00:00Z')
      .set(bearer(token));
    expect(page.body.items.map((e: { body: string }) => e.body)).toEqual(['old']);
  });
  it('does not change source updatedAt while claiming and analyzing', async () => {
    const { token, entry } = await setup();
    await processOne(token);
    const saved = (await request(app).get('/api/entries').set(bearer(token))).body.items[0];
    expect(saved.updatedAt).toBe(entry.updatedAt);
  });
  it('rolls back derived publication at the quota without blocking capture', async () => {
    const { token } = await setup();
    const old = config.intelligence.quotaBytes;
    try {
      config.intelligence.quotaBytes = 1;
      const job = (await request(app).post('/api/memory/jobs/claim').set(bearer(token))).body.job;
      const { analyze } = await import('@trace/intelligence');
      await request(app)
        .post('/api/memory/jobs/complete')
        .set(bearer(token))
        .send({
          id: job.id,
          token: job.token,
          revision: job.input.revision,
          result: analyze(job.input),
        })
        .expect(409);
      expect(await ConceptModel.countDocuments()).toBe(0);
      expect((await request(app).get('/api/memory/status').set(bearer(token))).body.analyzed).toBe(
        0,
      );
      await request(app)
        .post('/api/entries')
        .set(bearer(token))
        .send({ body: 'Another durable moment.' })
        .expect(201);
    } finally {
      config.intelligence.quotaBytes = old;
    }
  });
  it('purges derived text on account deletion and rejects old completions', async () => {
    const { token, user } = await setup();
    const { completion } = await processOne(token);
    await request(app)
      .delete('/api/auth/me')
      .set(bearer(token))
      .send({ password: 'correct horse battery' })
      .expect(204);
    expect(await ConceptModel.countDocuments({ userId: user.id })).toBe(0);
    await request(app)
      .post('/api/memory/jobs/complete')
      .set(bearer(token))
      .send(completion)
      .expect(401);
  });
  it('keeps uncertain event dates out of signal charts even after confirmation', async () => {
    const { token, entry } = await setup('Slept five hours last night.');
    await processOne(token);
    const row = (await request(app).get('/api/memory/observations').set(bearer(token))).body
      .items[0];
    expect(row.timePrecision).toBe('unresolved');
    await request(app)
      .patch(`/api/memory/observations/${entry.id}/${row.key}`)
      .set(bearer(token))
      .send({ status: 'confirmed' })
      .expect(200);
    expect((await request(app).get('/api/memory/signals').set(bearer(token))).body.groups).toEqual(
      [],
    );
  });
  it('paginates observations and retrieves full sources only for their owner', async () => {
    const body = Array.from({ length: 60 }, (_, i) => `#topic_${i}`).join(' ');
    const { token, entry } = await setup(body);
    await processOne(token);
    const first = (await request(app).get('/api/memory/observations').set(bearer(token))).body;
    const second = (await request(app).get('/api/memory/observations?offset=50').set(bearer(token)))
      .body;
    expect(first.items).toHaveLength(50);
    expect(first.nextOffset).toBe(50);
    expect(second.items).toHaveLength(10);
    expect(second.nextOffset).toBeNull();
    expect(
      (await request(app).get(`/api/memory/sources/${entry.id}`).set(bearer(token))).body.body,
    ).toBe(body);
    const other = await setup('Other corpus.');
    await request(app).get(`/api/memory/sources/${entry.id}`).set(bearer(other.token)).expect(404);
  });
  it('creates a matching personal concept when a state value is corrected', async () => {
    const { token, entry } = await setup('Felt drained after lunch.');
    await processOne(token);
    const row = (await request(app).get('/api/memory/observations').set(bearer(token))).body
      .items[0];
    await request(app)
      .patch(`/api/memory/observations/${entry.id}/${row.key}`)
      .set(bearer(token))
      .send({ status: 'confirmed', value: 'focused', conceptId: row.conceptId })
      .expect(200);
    const saved = (await request(app).get('/api/memory/observations').set(bearer(token))).body
      .items[0];
    expect(saved.value).toBe('focused');
    expect(saved.conceptLabel).toBe('focused');
    expect(saved.conceptId).not.toBe(row.conceptId);
  });
});
