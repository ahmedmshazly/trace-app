import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler';
import { requireUser, getUserId } from '../middleware/auth';
import * as memory from '../services/memory.service';
import { EntryModel } from '../models/entry';
import { ConceptModel, CorrectionModel, FollowUpModel } from '../models/memory';
import { makeAuthRateLimiter } from '../middleware/rate-limit';
import { config } from '../config';

const router = Router();
const date = z.string().datetime({ offset: true });
const id = z.string().regex(/^[a-f\d]{24}$/i);
const range = z
  .object({ from: date.optional(), to: date.optional(), conceptId: id.optional() })
  .refine((v) => !v.from || !v.to || Date.parse(v.from) < Date.parse(v.to), 'from must precede to');
const observation = z.object({
  key: z.string().min(1).max(80),
  kind: z.enum([
    'measurement',
    'state',
    'activity',
    'entityMention',
    'idea',
    'decision',
    'intention',
    'outcome',
    'relationship',
  ]),
  concept: z.string().min(1).max(100),
  label: z.string().min(1).max(100),
  value: z.union([z.string().max(10000), z.number().finite()]),
  unit: z.string().max(80).nullable(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  evidence: z.string().min(1).max(10000),
  subject: z.enum(['self', 'unknown', 'other']),
  modality: z.enum(['actual', 'planned', 'hypothetical', 'quoted']),
  negated: z.boolean(),
  status: z.enum(['candidate', 'confirmed', 'dismissed']),
  occurredAt: date,
  timePrecision: z.enum(['entry', 'unresolved']),
  method: z.string().max(100),
});
const completion = z.object({
  id,
  token: z.string().regex(/^[a-f\d]{48}$/),
  revision: z.number().int().positive(),
  result: z.object({
    version: z.string().max(100),
    capabilities: z.array(z.string().max(100)).max(30),
    observations: z.array(observation).max(100),
    embedding: z.array(z.number().finite().min(-1).max(1)).length(384).optional(),
  }),
});
router.post(
  '/worker-complete',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ grant: z.string().max(2000), result: completion.shape.result })
      .parse(req.body);
    const grant = memory.verifyRenderGrant(body.grant);
    res.json(
      await memory.completeJob(grant.userId, grant.id, grant.token, grant.revision, body.result),
    );
  }),
);
router.use(requireUser);
router.use(
  makeAuthRateLimiter({
    windowMs: 60_000,
    limit: 300,
    keyGenerator: (req) => `memory:${getUserId(req)}`,
    skip: () => config.isTest,
  }),
);
router.get(
  '/status',
  asyncHandler(async (req, res) => {
    res.json(await memory.memoryStatus(getUserId(req)));
  }),
);
router.patch(
  '/preferences',
  asyncHandler(async (req, res) => {
    const patch = z
      .object({
        enabled: z.boolean().optional(),
        provider: z.enum(['browser', 'render']).optional(),
        embeddings: z.boolean().optional(),
        resurfacing: z.boolean().optional(),
        timezone: z.string().min(1).max(80).optional(),
      })
      .strict()
      .parse(req.body);
    res.json(await memory.setPreferences(getUserId(req), patch));
  }),
);
router.use(
  asyncHandler(async (req, _res, next) => {
    await memory.requireMemory(getUserId(req));
    next();
  }),
);
router.post(
  '/jobs/claim',
  asyncHandler(async (req, res) => {
    res.json({ job: await memory.claimJob(getUserId(req)) });
  }),
);
router.post(
  '/query-grant',
  asyncHandler(async (req, res) => {
    const body = z.object({ text: z.string().trim().min(1).max(1000) }).parse(req.body);
    res.json(await memory.queryGrant(getUserId(req), body.text));
  }),
);
router.post(
  '/jobs/complete',
  asyncHandler(async (req, res) => {
    const body = completion.parse(req.body);
    res.json(
      await memory.completeJob(getUserId(req), body.id, body.token, body.revision, body.result),
    );
  }),
);
router.post(
  '/jobs/release',
  asyncHandler(async (req, res) => {
    const body = z.object({ id, token: z.string().max(100) }).parse(req.body);
    await memory.releaseJob(getUserId(req), body.id, body.token);
    res.json({ released: true });
  }),
);
router.get(
  '/observations',
  asyncHandler(async (req, res) => {
    const data = await memory.memoryRows(getUserId(req), range.parse(req.query));
    const offset = z.coerce.number().int().min(0).max(500000).default(0).parse(req.query.offset);
    res.json({
      items: data.rows
        .slice(offset, offset + 50)
        .map((row) => ({ ...row, body: row.body.slice(0, 200) })),
      nextOffset: offset + 50 < data.rows.length ? offset + 50 : null,
      total: data.total,
      analyzed: data.analyzed,
      truncated: data.truncated,
    });
  }),
);
router.get(
  '/sources/:id',
  asyncHandler(async (req, res) => {
    const entry = await EntryModel.findOne({
      _id: id.parse(req.params.id),
      userId: getUserId(req),
      deleted: false,
    })
      .select('body occurredAt')
      .lean();
    if (!entry) throw new (await import('../lib/errors.js')).NotFoundError();
    res.json({
      entryId: entry._id.toString(),
      body: entry.body,
      occurredAt: entry.occurredAt.toISOString(),
    });
  }),
);
router.patch(
  '/observations/:entryId/:key',
  asyncHandler(async (req, res) => {
    const patch = z
      .object({
        status: z.enum(['confirmed', 'dismissed']),
        value: z.union([z.number().finite(), z.string().min(1).max(10000)]).optional(),
        conceptId: id.optional(),
      })
      .strict()
      .parse(req.body);
    res.json(
      await memory.correctObservation(
        getUserId(req),
        String(req.params.entryId),
        String(req.params.key),
        patch,
      ),
    );
  }),
);
router.get(
  '/concepts',
  asyncHandler(async (req, res) => {
    res.json({ items: await memory.listConcepts(getUserId(req)) });
  }),
);
router.patch(
  '/concepts/:id',
  asyncHandler(async (req, res) => {
    const patch = z
      .object({
        label: z.string().trim().min(1).max(100).optional(),
        aliases: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
        confirmed: z.boolean().optional(),
        hidden: z.boolean().optional(),
      })
      .strict()
      .parse(req.body);
    res.json(await memory.updateConcept(getUserId(req), String(req.params.id), patch));
  }),
);
router.get(
  '/reviews',
  asyncHandler(async (req, res) => {
    res.json(await memory.weeklyReview(getUserId(req), range.parse(req.query)));
  }),
);
router.get(
  '/signals',
  asyncHandler(async (req, res) => {
    res.json(await memory.signalData(getUserId(req), range.parse(req.query)));
  }),
);
router.get(
  '/resurfacing',
  asyncHandler(async (req, res) => {
    res.json(await memory.resurfacing(getUserId(req)));
  }),
);
router.get(
  '/follow-ups',
  asyncHandler(async (req, res) => {
    res.json({ items: await memory.followUps(getUserId(req)) });
  }),
);
router.post(
  '/follow-ups',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ entryId: id, key: z.string().min(1).max(80), dueAt: date })
      .parse(req.body);
    res.status(201).json(await memory.saveFollowUp(getUserId(req), body));
  }),
);
router.patch(
  '/follow-ups/:id',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        state: z.enum(['active', 'snoozed', 'dismissed', 'completed']),
        dueAt: date.optional(),
        outcomeEntryId: id.optional(),
      })
      .parse(req.body);
    res.json(await memory.updateFollowUp(getUserId(req), String(req.params.id), body));
  }),
);
router.get(
  '/embeddings',
  asyncHandler(async (req, res) => {
    const cursor = z.object({ cursor: id.optional() }).parse(req.query).cursor;
    const items = await EntryModel.find({
      userId: getUserId(req),
      deleted: false,
      'analysis.embedding': { $exists: true },
      $expr: { $eq: ['$revision', '$analysis.revision'] },
      ...(cursor ? { _id: { $gt: cursor } } : {}),
    })
      .select('_id body revision occurredAt analysis.embedding')
      .sort({ _id: 1 })
      .limit(100)
      .lean();
    res.json({
      items: items.map((e) => ({
        id: e._id.toString(),
        revision: e.revision,
        body: e.body,
        occurredAt: e.occurredAt.toISOString(),
        embedding: e.analysis?.embedding,
      })),
      nextCursor: items.length === 100 ? items[99]?._id.toString() : null,
    });
  }),
);
router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    res.attachment('trace-analysis-v1.json').type('json');
    res.write(
      JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString() }).slice(0, -1) +
        ',"entries":[',
    );
    let first = true;
    for await (const entry of EntryModel.find({
      userId,
      deleted: false,
      $expr: { $eq: ['$revision', '$analysis.revision'] },
    })
      .select('revision occurredAt analysis')
      .sort({ _id: 1 })
      .lean()
      .cursor()) {
      if (res.destroyed) return;
      if (!first) res.write(',');
      first = false;
      res.write(
        JSON.stringify({
          entryId: entry._id.toString(),
          revision: entry.revision,
          occurredAt: entry.occurredAt,
          analysis: entry.analysis,
        }),
      );
    }
    res.write(
      '],"concepts":' +
        JSON.stringify(await ConceptModel.find({ userId }).select('-userId -__v').lean()),
    );
    res.write(
      ',"corrections":' +
        JSON.stringify(await CorrectionModel.find({ userId }).select('-userId -__v').lean()),
    );
    res.end(
      ',"followUps":' +
        JSON.stringify(await FollowUpModel.find({ userId }).select('-userId -__v').lean()) +
        '}',
    );
  }),
);
export default router;
