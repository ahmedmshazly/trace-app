import { randomBytes, createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { Types, type QueryFilter, type ClientSession } from 'mongoose';
import type { AnalysisResult, Observation } from '@trace/intelligence';
import { EntryModel, type Entry } from '../models/entry';
import { UserModel } from '../models/user';
import { ConceptModel, CorrectionModel, FollowUpModel } from '../models/memory';
import { config } from '../config';
import { AppError, NotFoundError, ValidationError } from '../lib/errors';
import { memoryTransaction } from './memory-lifecycle';

const LEASE_MS = 5 * 60_000;
const ROW_LIMIT = 5000;
const DEFAULT_MEMORY = {
  enabled: false,
  provider: 'browser' as const,
  embeddings: false,
  resurfacing: true,
  timezone: 'UTC',
};
export type Preferences = Omit<typeof DEFAULT_MEMORY, 'provider'> & {
  provider: 'browser' | 'render';
};
export interface MemoryRow extends Observation {
  entryId: string;
  revision: number;
  conceptId: string;
  conceptLabel: string;
  body: string;
}
export interface Range {
  from?: string;
  to?: string;
  conceptId?: string;
}
function oid(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new NotFoundError();
  return new Types.ObjectId(id);
}
function conflict(message = 'Analysis changed; retry with a fresh job'): never {
  throw new AppError(409, 'STALE_ANALYSIS', message);
}
async function derivedBytes(userId: string, session?: ClientSession): Promise<number> {
  let bytes = 0;
  // Sequential operations are required inside a MongoDB transaction.
  for (const collection of [
    EntryModel.collection,
    ConceptModel.collection,
    CorrectionModel.collection,
    FollowUpModel.collection,
  ]) {
    const entries = collection === EntryModel.collection;
    const report = await collection
      .aggregate<{
        bytes: number;
      }>(
        [
          { $match: { userId: oid(userId), ...(entries ? { analysis: { $exists: true } } : {}) } },
          {
            $group: { _id: null, bytes: { $sum: { $bsonSize: entries ? '$analysis' : '$$ROOT' } } },
          },
        ],
        { session },
      )
      .toArray();
    bytes += report[0]?.bytes ?? 0;
  }
  return bytes;
}
async function checkQuota(userId: string, session: ClientSession) {
  if ((await derivedBytes(userId, session)) > config.intelligence.quotaBytes)
    throw new AppError(
      409,
      'ANALYSIS_QUOTA',
      'Analysis storage is full. Your moments can still be saved.',
    );
}
export async function preferences(userId: string): Promise<Preferences> {
  const user = await UserModel.findById(userId).lean();
  if (!user) throw new NotFoundError();
  return { ...DEFAULT_MEMORY, ...user.memory };
}
export async function requireMemory(userId: string): Promise<Preferences> {
  if (!config.intelligence.enabled)
    throw new AppError(503, 'MEMORY_UNAVAILABLE', 'Personal memory is not enabled on this server.');
  const prefs = await preferences(userId);
  if (!prefs.enabled) throw new AppError(409, 'MEMORY_DISABLED', 'Enable personal memory first.');
  return prefs;
}
export async function setPreferences(
  userId: string,
  patch: Partial<Preferences>,
): Promise<Preferences> {
  if (patch.enabled && !config.intelligence.enabled)
    throw new AppError(503, 'MEMORY_UNAVAILABLE', 'Personal memory is not enabled on this server.');
  if (
    patch.provider === 'render' &&
    (!config.intelligence.renderUrl || !config.intelligence.serviceSecret)
  )
    throw new ValidationError('Render analysis is not configured.');
  if (patch.timezone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: patch.timezone }).format();
    } catch {
      throw new ValidationError('Invalid timezone');
    }
  }
  return memoryTransaction(userId, async (session) => {
    const current = await UserModel.findById(userId).session(session);
    if (!current) throw new NotFoundError();
    const next = { ...DEFAULT_MEMORY, ...current.toObject().memory, ...patch };
    current.memory = next;
    await current.save({ session });
    // Old V1 entries acquire the additive revision only when memory is enabled.
    await EntryModel.updateMany(
      { userId, revision: { $exists: false } },
      { $set: { revision: 1, analysisPending: true } },
      { session, timestamps: false },
    );
    if (patch.provider !== undefined || patch.enabled === false || patch.embeddings !== undefined) {
      await EntryModel.updateMany(
        { userId, analysisLease: { $exists: true } },
        { $unset: { analysisLease: 1 }, $set: { analysisPending: true } },
        { session, timestamps: false },
      );
    }
    if (patch.embeddings === true && !current.isNew) {
      await EntryModel.updateMany(
        { userId, deleted: false, 'analysis.embedding': { $exists: false } },
        { $set: { analysisPending: true } },
        { session, timestamps: false },
      );
    }
    return next;
  });
}
export async function memoryStatus(userId: string) {
  const owner = await UserModel.findById(userId).select('memory memoryIndexEpoch').lean();
  if (!owner) throw new NotFoundError();
  const prefs = { ...DEFAULT_MEMORY, ...owner.memory };
  const [total, analyzed, usage] = await Promise.all([
    EntryModel.countDocuments({ userId, deleted: false }),
    EntryModel.countDocuments({
      userId,
      deleted: false,
      $expr: { $eq: ['$revision', '$analysis.revision'] },
    }),
    derivedBytes(userId),
  ]);
  return {
    available: config.intelligence.enabled,
    generation: owner.memoryIndexEpoch ?? 0,
    preferences: prefs,
    total,
    analyzed,
    pending: total - analyzed,
    bytes: usage,
    quotaBytes: config.intelligence.quotaBytes,
    renderAvailable: Boolean(config.intelligence.renderUrl && config.intelligence.serviceSecret),
    familyGate: 'candidate-only',
    engine: 'trace-rules-1',
  };
}
export async function claimJob(userId: string) {
  const prefs = await requireMemory(userId);
  if (
    prefs.provider === 'render' &&
    (!config.intelligence.renderUrl || !config.intelligence.serviceSecret)
  )
    throw new AppError(
      503,
      'RENDER_UNAVAILABLE',
      'Render is not configured. Choose On this device in Intelligence settings.',
    );
  return memoryTransaction(
    userId,
    async (session) => {
      const user = await UserModel.findById(userId).session(session);
      if (!user?.memory.enabled || user.memory.provider !== prefs.provider) conflict();
      await checkQuota(userId, session);
      const token = randomBytes(24).toString('hex');
      const entry = await EntryModel.findOneAndUpdate(
        {
          userId,
          deleted: false,
          analysisPending: { $ne: false },
          $or: [
            { analysisLease: { $exists: false } },
            { 'analysisLease.until': { $lte: new Date() } },
          ],
        },
        {
          $set: {
            analysisLease: {
              token,
              provider: prefs.provider,
              until: new Date(Date.now() + LEASE_MS),
            },
          },
        },
        { returnDocument: 'after', sort: { occurredAt: -1 }, session, timestamps: false },
      );
      if (!entry) return null;
      const input = {
        body: entry.body,
        occurredAt: entry.occurredAt.toISOString(),
        revision: entry.revision,
      };
      const job = {
        id: entry._id.toString(),
        token,
        input,
        embeddings: prefs.embeddings,
        provider: prefs.provider,
      };
      if (prefs.provider !== 'render') return job;
      const payload = Buffer.from(
        JSON.stringify({
          userId,
          id: job.id,
          token,
          revision: entry.revision,
          inputHash: createHash('sha256').update(JSON.stringify(input)).digest('hex'),
          embeddings: prefs.embeddings,
          callbackUrl: `${config.appOrigin}/api/memory/worker-complete`,
          exp: Date.now() + LEASE_MS,
        }),
      ).toString('base64url');
      const signature = createHmac('sha256', config.intelligence.serviceSecret!)
        .update(payload)
        .digest('hex');
      return { ...job, renderUrl: config.intelligence.renderUrl, grant: `${payload}.${signature}` };
    },
    false,
  );
}
export function verifyRenderGrant(raw: string): {
  userId: string;
  id: string;
  token: string;
  revision: number;
} {
  try {
    if (!config.intelligence.serviceSecret) throw new Error();
    const [payload, signature] = raw.split('.');
    if (!payload || !signature || !/^[a-f\d]{64}$/.test(signature)) throw new Error();
    const expected = createHmac('sha256', config.intelligence.serviceSecret)
      .update(payload)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new Error();
    const grant = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      userId: string;
      id: string;
      token: string;
      revision: number;
      exp: number;
    };
    if (
      !Number.isFinite(grant.exp) ||
      grant.exp < Date.now() ||
      grant.exp > Date.now() + LEASE_MS ||
      !Types.ObjectId.isValid(grant.userId) ||
      !Types.ObjectId.isValid(grant.id)
    )
      throw new Error();
    return grant;
  } catch {
    throw new AppError(401, 'INVALID_WORKER_GRANT', 'Invalid or expired analysis grant');
  }
}
export async function completeJob(
  userId: string,
  id: string,
  token: string,
  revision: number,
  result: AnalysisResult,
) {
  await requireMemory(userId);
  const { validateEvidence, analyze, ENGINE_VERSION, EMBEDDING_MODEL, EMBEDDING_REVISION } =
    await import('@trace/intelligence');
  return memoryTransaction(userId, async (session) => {
    const user = await UserModel.findById(userId).session(session);
    const entry = await EntryModel.findOne({
      _id: oid(id),
      userId,
      deleted: false,
      revision,
      'analysisLease.token': token,
      'analysisLease.until': { $gt: new Date() },
    }).session(session);
    if (!entry || !user?.memory.enabled || entry.analysisLease?.provider !== user.memory.provider)
      conflict();
    if (result.version !== ENGINE_VERSION || !validateEvidence(entry.body, result.observations))
      throw new ValidationError('Invalid extraction version or evidence spans');
    // Recompute the cheap rules at the trust boundary. The client cannot promote
    // a family or inject arbitrary claims/capabilities through its result payload.
    const canonical = analyze({
      body: entry.body,
      occurredAt: entry.occurredAt.toISOString(),
      revision,
    });
    if (JSON.stringify(result.observations) !== JSON.stringify(canonical.observations))
      throw new ValidationError('Extraction does not match the declared engine');
    if (
      result.embedding &&
      Math.abs(Math.sqrt(result.embedding.reduce((n, x) => n + x * x, 0)) - 1) > 0.01
    )
      throw new ValidationError('Embedding must be normalized');
    const analysis = {
      ...canonical,
      ...(user.memory.embeddings && result.embedding
        ? {
            embedding: result.embedding,
            embeddingModel: `${EMBEDDING_MODEL}@${EMBEDDING_REVISION}`,
          }
        : {}),
      revision,
      analyzedAt: new Date().toISOString(),
      bytes: 0,
    };
    analysis.bytes = Buffer.byteLength(JSON.stringify(analysis));
    for (const observation of canonical.observations) {
      const key = `${observation.kind}:${observation.concept}:${observation.unit ?? ''}`;
      await ConceptModel.updateOne(
        { userId, key },
        {
          $setOnInsert: {
            kind: observation.kind,
            label: observation.label,
            aliases: [],
            unit: observation.unit,
            confirmed: false,
            hidden: false,
          },
        },
        { upsert: true, session },
      );
    }
    entry.analysis = analysis;
    entry.analysisPending = false;
    entry.analysisLease = undefined;
    await entry.save({ session, timestamps: false });
    await checkQuota(userId, session);
    return { accepted: true };
  });
}
export async function releaseJob(userId: string, id: string, token: string) {
  await EntryModel.updateOne(
    { _id: oid(id), userId, 'analysisLease.token': token },
    { $unset: { analysisLease: 1 } },
    { timestamps: false },
  );
}
export async function queryGrant(userId: string, text: string) {
  const prefs = await requireMemory(userId);
  if (
    prefs.provider !== 'render' ||
    !prefs.embeddings ||
    !config.intelligence.serviceSecret ||
    !config.intelligence.renderUrl
  )
    throw new ValidationError('Select Render and enable semantic matching first');
  const input = { body: text, occurredAt: new Date().toISOString(), revision: 1 };
  const payload = Buffer.from(
    JSON.stringify({
      scope: 'query',
      inputHash: createHash('sha256').update(JSON.stringify(input)).digest('hex'),
      callbackUrl: `${config.appOrigin}/api/memory/worker-complete`,
      exp: Date.now() + LEASE_MS,
    }),
  ).toString('base64url');
  const signature = createHmac('sha256', config.intelligence.serviceSecret)
    .update(payload)
    .digest('hex');
  return { input, grant: `${payload}.${signature}`, renderUrl: config.intelligence.renderUrl };
}

function rangeFilter(userId: string, range: Range): QueryFilter<Entry> {
  const filter: QueryFilter<Entry> = { userId: oid(userId), deleted: false };
  if (range.from || range.to)
    filter.occurredAt = {
      ...(range.from ? { $gte: new Date(range.from) } : {}),
      ...(range.to ? { $lt: new Date(range.to) } : {}),
    };
  return filter;
}
export async function memoryRows(userId: string, range: Range = {}) {
  const [entries, concepts, corrections] = await Promise.all([
    EntryModel.find(rangeFilter(userId, range))
      .sort({ occurredAt: -1, _id: -1 })
      .limit(ROW_LIMIT + 1)
      .lean(),
    ConceptModel.find({ userId }).lean(),
    CorrectionModel.find({ userId }).lean(),
  ]);
  const byKey = new Map(concepts.map((c) => [c.key, c]));
  const byId = new Map(concepts.map((c) => [c._id.toString(), c]));
  const overlays = new Map(corrections.map((c) => [`${c.entryId}:${c.key}`, c]));
  const rows: MemoryRow[] = [];
  let analyzed = 0;
  for (const entry of entries.slice(0, ROW_LIMIT)) {
    if (!entry.analysis || entry.analysis.revision !== entry.revision) continue;
    analyzed++;
    for (const o of entry.analysis.observations) {
      const correction = overlays.get(`${entry._id}:${o.key}`);
      const applied = correction?.evidence === o.evidence ? correction : undefined;
      const aliases = concepts.filter(
        (c) =>
          c.kind === o.kind &&
          c.unit === o.unit &&
          c.aliases.some((a) => a.toLowerCase() === o.concept),
      );
      const c =
        (applied?.conceptId ? byId.get(applied.conceptId) : undefined) ??
        (aliases.length === 1 ? aliases[0] : undefined) ??
        byKey.get(`${o.kind}:${o.concept}:${o.unit ?? ''}`);
      if (!c || (range.conceptId && c._id.toString() !== range.conceptId)) continue;
      rows.push({
        ...o,
        ...(applied ? { status: applied.status, value: applied.value ?? o.value } : {}),
        entryId: entry._id.toString(),
        revision: entry.revision,
        conceptId: c._id.toString(),
        conceptLabel: c.label,
        body: entry.body,
      });
    }
  }
  return {
    rows,
    entries: entries.slice(0, ROW_LIMIT),
    total: Math.min(entries.length, ROW_LIMIT),
    analyzed,
    truncated: entries.length > ROW_LIMIT,
    concepts,
  };
}
export async function listConcepts(userId: string) {
  const prefs = await preferences(userId);
  const data = await memoryRows(userId);
  return data.concepts
    .map((c) => {
      const rows = data.rows.filter(
        (r) => r.conceptId === c._id.toString() && r.status !== 'dismissed',
      );
      const count = new Set(rows.map((r) => r.entryId)).size;
      const days = new Set(
        rows.map((r) =>
          new Intl.DateTimeFormat('en-CA', { timeZone: prefs.timezone }).format(
            new Date(r.occurredAt),
          ),
        ),
      ).size;
      return {
        id: c._id.toString(),
        label: c.label,
        kind: c.kind,
        unit: c.unit,
        aliases: c.aliases,
        hidden: c.hidden,
        status: c.confirmed || (count >= 3 && days >= 2) ? 'established' : 'candidate',
        count,
      };
    })
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
export async function updateConcept(
  userId: string,
  id: string,
  patch: { label?: string; aliases?: string[]; confirmed?: boolean; hidden?: boolean },
) {
  return memoryTransaction(userId, async (session) => {
    const concept = await ConceptModel.findOneAndUpdate(
      { _id: oid(id), userId },
      { $set: patch },
      { returnDocument: 'after', session },
    );
    if (!concept) throw new NotFoundError();
    await checkQuota(userId, session);
    return { id: concept._id.toString(), label: concept.label };
  });
}
export async function correctObservation(
  userId: string,
  entryId: string,
  key: string,
  patch: { status: 'confirmed' | 'dismissed'; value?: string | number; conceptId?: string },
) {
  return memoryTransaction(userId, async (session) => {
    const entry = await EntryModel.findOne({ _id: oid(entryId), userId, deleted: false }).session(
      session,
    );
    const observation =
      entry?.analysis?.revision === entry?.revision
        ? entry?.analysis?.observations.find((o) => o.key === key)
        : undefined;
    if (!observation) throw new NotFoundError();
    if (patch.value !== undefined && typeof patch.value !== typeof observation.value)
      throw new ValidationError('Keep the original value type');
    if (typeof patch.value === 'string' && !patch.value.trim())
      throw new ValidationError('Value must not be blank');
    if (
      patch.conceptId &&
      !(await ConceptModel.exists({
        _id: oid(patch.conceptId),
        userId,
        kind: observation.kind,
        unit: observation.unit,
      }).session(session))
    )
      throw new ValidationError('Concept kind and unit must match');
    const correction = { ...patch };
    if (
      observation.kind === 'state' &&
      patch.status === 'confirmed' &&
      typeof patch.value === 'string' &&
      patch.value !== observation.value
    ) {
      if (patch.value.trim().length > 80)
        throw new ValidationError('Keep a personal state under 80 characters');
      const original = await ConceptModel.findOne({
        userId,
        key: `state:${observation.concept}:`,
      }).session(session);
      if (!patch.conceptId || patch.conceptId === original?._id.toString()) {
        const value = patch.value.trim().toLowerCase();
        const concept = await ConceptModel.findOneAndUpdate(
          { userId, key: `state:${value}:` },
          {
            $setOnInsert: {
              kind: 'state',
              label: value,
              unit: null,
              aliases: [],
              hidden: false,
              confirmed: true,
            },
          },
          { session, upsert: true, returnDocument: 'after' },
        );
        correction.conceptId = concept._id.toString();
        correction.value = value;
      }
    }
    await CorrectionModel.updateOne(
      { userId, entryId, key },
      { $set: { evidence: observation.evidence, ...correction } },
      { session, upsert: true },
    );
    await checkQuota(userId, session);
    return { updated: true };
  });
}
export async function weeklyReview(userId: string, range: Range) {
  const data = await memoryRows(userId, range);
  const prefs = await preferences(userId);
  const active = data.rows.filter((r) => r.status === 'confirmed');
  const days = new Map<string, { entryId: string; occurredAt: string; body: string }[]>();
  for (const entry of data.entries) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: prefs.timezone }).format(
      entry.occurredAt,
    );
    const list = days.get(day) ?? [];
    list.push({
      entryId: entry._id.toString(),
      occurredAt: entry.occurredAt.toISOString(),
      body: entry.body.slice(0, 200),
    });
    days.set(day, list);
  }
  const topics = new Map<string, { label: string; count: number; entryIds: string[] }>();
  for (const row of active) {
    const topic = topics.get(row.conceptId) ?? { label: row.conceptLabel, count: 0, entryIds: [] };
    if (!topic.entryIds.includes(row.entryId)) {
      topic.count++;
      topic.entryIds.push(row.entryId);
    }
    topics.set(row.conceptId, topic);
  }
  return {
    from: range.from,
    to: range.to,
    timezone: prefs.timezone,
    total: data.total,
    analyzed: data.analyzed,
    loggedDays: days.size,
    truncated: data.truncated,
    candidates: data.rows.filter((r) => r.status === 'candidate').length,
    confirmed: active.length,
    topics: [...topics.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20)
      .map((t) => ({ ...t, entryIds: t.entryIds.slice(0, 50) })),
    days: [...days].map(([day, entries]) => ({ day, entries })),
    decisions: active
      .filter((r) => r.kind === 'decision' || r.kind === 'intention')
      .slice(0, 50)
      .map((r) => ({
        ...r,
        evidence: r.evidence.slice(0, 200),
        body: r.body.slice(0, 200),
        value: String(r.value).slice(0, 200),
      })),
  };
}
export async function signalData(userId: string, range: Range) {
  const data = await memoryRows(userId, range);
  const groups = new Map<
    string,
    {
      id: string;
      label: string;
      kind: string;
      unit: string | null;
      points: { at: string; value: string | number; entryId: string; evidence: string }[];
    }
  >();
  for (const row of data.rows.filter(
    (r) =>
      r.status === 'confirmed' &&
      r.timePrecision === 'entry' &&
      r.modality === 'actual' &&
      ['measurement', 'state', 'activity', 'outcome'].includes(r.kind),
  )) {
    const group = groups.get(row.conceptId) ?? {
      id: row.conceptId,
      label: row.conceptLabel,
      kind: row.kind,
      unit: row.unit,
      points: [],
    };
    group.points.push({
      at: row.occurredAt,
      value: row.value,
      entryId: row.entryId,
      evidence: row.evidence.slice(0, 200),
    });
    groups.set(row.conceptId, group);
  }
  return {
    groups: [...groups.values()]
      .sort((a, b) => b.points.length - a.points.length)
      .slice(0, 100)
      .map((g) => ({ ...g, totalPoints: g.points.length, points: g.points.slice(0, 500) })),
    total: data.total,
    analyzed: data.analyzed,
    truncated: data.truncated,
    sampled: groups.size > 100 || [...groups.values()].some((g) => g.points.length > 500),
    interpretation:
      'Descriptive observations only. Missing logs are unknown; these views do not establish causes.',
  };
}
export async function resurfacing(userId: string) {
  const prefs = await preferences(userId);
  if (!prefs.resurfacing) return { items: [] };
  const data = await memoryRows(userId);
  const hidden = new Set(data.concepts.filter((c) => c.hidden).map((c) => c._id.toString()));
  const recent = new Set(
    data.rows
      .filter(
        (r) => r.status === 'confirmed' && Date.parse(r.occurredAt) > Date.now() - 7 * 86400_000,
      )
      .map((r) => r.conceptId),
  );
  const seen = new Set<string>();
  const items = data.rows
    .filter((r) => {
      if (
        r.status !== 'confirmed' ||
        !recent.has(r.conceptId) ||
        hidden.has(r.conceptId) ||
        Date.parse(r.occurredAt) > Date.now() - 30 * 86400_000 ||
        seen.has(r.entryId)
      )
        return false;
      seen.add(r.entryId);
      return true;
    })
    .slice(0, 5);
  return { items };
}
export async function followUps(userId: string) {
  const docs = await FollowUpModel.find({ userId }).sort({ dueAt: 1 }).limit(200).lean();
  const ids = [
    ...docs.map((d) => d.entryId),
    ...docs.flatMap((d) => (d.outcomeEntryId ? [d.outcomeEntryId] : [])),
  ];
  const entries = await EntryModel.find({ userId, _id: { $in: ids }, deleted: false }).lean();
  const byId = new Map(entries.map((e) => [e._id.toString(), e]));
  return docs
    .filter((d) => {
      const e = byId.get(d.entryId.toString());
      return (
        e?.analysis?.revision === e?.revision &&
        e?.analysis?.observations.some((o) => o.key === d.key && o.evidence === d.evidence)
      );
    })
    .map((d) => ({
      id: d._id.toString(),
      entryId: d.entryId.toString(),
      evidence: d.evidence,
      dueAt: d.dueAt.toISOString(),
      state:
        d.state === 'completed' &&
        (!d.outcomeEntryId || byId.get(d.outcomeEntryId.toString())?.revision !== d.outcomeRevision)
          ? 'needs-outcome'
          : d.state,
      ...(d.outcomeEntryId && byId.has(d.outcomeEntryId.toString())
        ? { outcomeEntryId: d.outcomeEntryId.toString() }
        : {}),
    }));
}
export async function saveFollowUp(
  userId: string,
  input: { entryId: string; key: string; dueAt: string },
) {
  return memoryTransaction(userId, async (session) => {
    const entry = await EntryModel.findOne({
      _id: oid(input.entryId),
      userId,
      deleted: false,
    }).session(session);
    const o =
      entry?.analysis?.revision === entry?.revision
        ? entry?.analysis?.observations.find(
            (o) => o.key === input.key && ['decision', 'intention'].includes(o.kind),
          )
        : undefined;
    if (!o) throw new NotFoundError();
    const doc = await FollowUpModel.findOneAndUpdate(
      { userId, entryId: input.entryId, key: input.key },
      { $set: { evidence: o.evidence, dueAt: new Date(input.dueAt), state: 'active' } },
      { returnDocument: 'after', upsert: true, session },
    );
    await checkQuota(userId, session);
    return { id: doc._id.toString() };
  });
}
export async function updateFollowUp(
  userId: string,
  id: string,
  patch: {
    state: 'active' | 'snoozed' | 'dismissed' | 'completed';
    dueAt?: string;
    outcomeEntryId?: string;
  },
) {
  return memoryTransaction(userId, async (session) => {
    const follow = await FollowUpModel.findOne({ _id: oid(id), userId }).session(session);
    if (!follow) throw new NotFoundError();
    const source = await EntryModel.findOne({
      _id: follow.entryId,
      userId,
      deleted: false,
    }).session(session);
    if (!source || source.analysis?.revision !== source.revision) throw new NotFoundError();
    const outcome = patch.outcomeEntryId
      ? await EntryModel.findOne({ _id: oid(patch.outcomeEntryId), userId, deleted: false })
          .select('revision')
          .session(session)
      : null;
    if (patch.outcomeEntryId && !outcome) throw new NotFoundError();
    if (
      patch.state === 'completed' &&
      (!patch.outcomeEntryId || patch.outcomeEntryId === follow.entryId.toString())
    )
      throw new ValidationError('Choose a source moment for the outcome');
    if (patch.state === 'snoozed' && (!patch.dueAt || Date.parse(patch.dueAt) <= Date.now()))
      throw new ValidationError('Choose a future snooze time');
    follow.state = patch.state;
    if (patch.dueAt) follow.dueAt = new Date(patch.dueAt);
    follow.outcomeEntryId = patch.state === 'completed' ? oid(patch.outcomeEntryId!) : undefined;
    follow.outcomeRevision = patch.state === 'completed' ? outcome?.revision : undefined;
    await follow.save({ session });
    await checkQuota(userId, session);
    return { updated: true };
  });
}
