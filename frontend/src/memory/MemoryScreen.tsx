import {
  memoryApi,
  type MemoryRow,
  type Review,
  type Concept,
  type Signal,
  type FollowUp,
  type Source,
} from './api';
import type { useMemory } from './useMemory';
import { midnight, addDays, monday, today } from './dates';
import './memory.css';
const { Button, Banner, Dialog, Select, Switch } = window.TRACE_UI;
const { useState, useEffect, useMemo } = React;
type Memory = ReturnType<typeof useMemory>;
type Tab = 'Review' | 'Observations' | 'Signals' | 'Follow-ups';
function displayTime(at: string, timezone: string) {
  return new Date(at).toLocaleString(undefined, {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
export function MemoryScreen({ memory, onBack }: { memory: Memory; onBack: () => void }) {
  const { status } = memory;
  const zone = status?.preferences.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [tab, setTab] = useState<Tab>('Review');
  const [from, setFrom] = useState(() => monday(zone));
  const [to, setTo] = useState(() => addDays(monday(zone), 6));
  const [conceptId, setConceptId] = useState('');
  const [query, setQuery] = useState('');
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const [rows, setRows] = useState<MemoryRow[]>([]);
  const [observationsPartial, setObservationsPartial] = useState(false);
  const [offset, setOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [expandedDays, setExpandedDays] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [signalsPartial, setSignalsPartial] = useState(false);
  const [follows, setFollows] = useState<FollowUp[]>([]);
  const [resurfaced, setResurfaced] = useState<MemoryRow[]>([]);
  const [source, setSource] = useState<Source | null>(null);
  const [editing, setEditing] = useState<MemoryRow | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editConcept, setEditConcept] = useState('');
  const [following, setFollowing] = useState<MemoryRow | null>(null);
  const [due, setDue] = useState(addDays(today(zone), 14));
  const [finishing, setFinishing] = useState<FollowUp | null>(null);
  const [outcome, setOutcome] = useState('');
  const [curating, setCurating] = useState<Concept | null>(null);
  const [label, setLabel] = useState('');
  const [aliases, setAliases] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [semantic, setSemantic] = useState<Source[] | null>(null);
  const valid = Boolean(from && to && from <= to);
  const range = useMemo(
    () =>
      valid
        ? `?${new URLSearchParams({ from: midnight(from, zone), to: midnight(addDays(to, 1), zone), ...(conceptId ? { conceptId } : {}) })}`
        : '',
    [from, to, zone, valid, conceptId],
  );
  const enabled = status?.available && status.preferences.enabled;
  useEffect(() => {
    if (!enabled || !valid) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([
      memoryApi.observations(`${range}&offset=${offset}`),
      memoryApi.review(range),
      memoryApi.concepts(),
      memoryApi.signals(range),
      memoryApi.followUps(),
      memoryApi.resurfacing(),
    ])
      .then(([o, r, c, s, f, old]) => {
        if (cancelled) return;
        setRows(o.items);
        setObservationsPartial(o.truncated);
        setNextOffset(o.nextOffset ?? null);
        setReview(r);
        setConcepts(c.items);
        setSignals(s.groups);
        setSignalsPartial(s.sampled ?? false);
        setFollows(f.items);
        setResurfaced(old.items);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, range, tick, status?.analyzed, status?.generation, valid, offset]);
  useEffect(() => {
    setOffset(0);
  }, [range]);
  const filtered = rows.filter(
    (row) =>
      (includeDismissed || row.status !== 'dismissed') &&
      (!query ||
        `${row.conceptLabel} ${row.value} ${row.body} ${concepts.find((c) => c.id === row.conceptId)?.aliases.join(' ') ?? ''}`
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
      setTick((t) => t + 1);
      await memory.refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this change.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function openSource(id: string) {
    try {
      setSource(await memoryApi.source(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The source moment is unavailable');
    }
  }
  const openRow = (row: MemoryRow) => void openSource(row.entryId);
  function moveWeek(delta: number) {
    setFrom(addDays(from, delta * 7));
    setTo(addDays(to, delta * 7));
    setSemantic(null);
  }
  async function exportAnalysis() {
    const data = await memoryApi.export();
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'trace-analysis-v1.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="memory" aria-labelledby="memory-title">
      <button className="memory-back" onClick={onBack}>
        ← Back to timeline
      </button>
      <div className="memory-heading">
        <div>
          <p className="memory-eyebrow">Your record, revisited</p>
          <h1 id="memory-title">Personal memory</h1>
          <p>Find the moments behind your ideas, decisions, and days.</p>
        </div>
        <span className="memory-beta">Preview</span>
      </div>
      {!status ? (
        <p role="status">Loading personal memory…</p>
      ) : !status.available ? (
        <Banner tone="warning" title="Personal memory is not enabled on this server">
          Your timeline remains ready. The operator can enable the memory feature after configuring
          its quality gates.
        </Banner>
      ) : (
        <>
          <details className="memory-settings" open={!status.preferences.enabled}>
            <summary>
              Intelligence settings{' '}
              <span>
                {status.preferences.provider === 'browser' ? 'On this device' : 'Render'} ·{' '}
                {status.preferences.enabled ? 'enabled' : 'off'}
              </span>
            </summary>
            <div className="memory-settings-body">
              <Switch
                label="Personal memory"
                description="Extract private, reviewable observations while Trace is open."
                checked={status.preferences.enabled}
                onChange={(enabled: boolean) =>
                  void act(() =>
                    memory.configure({
                      enabled,
                      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    }),
                  )
                }
              />
              <Select
                label="Process entries"
                options={
                  status.renderAvailable
                    ? ['On this device', 'Render free service']
                    : ['On this device']
                }
                value={
                  status.preferences.provider === 'browser'
                    ? 'On this device'
                    : 'Render free service'
                }
                onChange={(e: any) =>
                  void act(() =>
                    memory.configure({
                      provider: e.target.value === 'On this device' ? 'browser' : 'render',
                    }),
                  )
                }
              />
              <p className="memory-hint">
                Browser mode runs extraction here. Selecting Render sends entries to your configured
                service; that service may need time to wake up.
              </p>
              <Switch
                label="Semantic matching"
                description="Download an optional language model to find related wording. The model is cached on this device; text is never sent to an inference API."
                checked={status.preferences.embeddings}
                onChange={(embeddings: boolean) => void act(() => memory.configure({ embeddings }))}
              />
              <Switch
                label="Resurface related moments"
                description="Show earlier confirmed observations connected to recent topics."
                checked={status.preferences.resurfacing}
                onChange={(resurfacing: boolean) =>
                  void act(() => memory.configure({ resurfacing }))
                }
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || !enabled}
                onClick={() => void act(exportAnalysis)}
              >
                Export analysis JSON
              </Button>
            </div>
          </details>
          {enabled && (
            <>
              <div className="memory-status" aria-live="polite">
                <span className="memory-status-dot" />
                <span>{memory.activity || 'Ready to analyze'}</span>
                <span>
                  {status.analyzed} / {status.total} moments analyzed
                </span>
                {memory.error && <button onClick={memory.retry}>Retry</button>}
              </div>
              <p className="memory-hint">
                Interpretations are candidates until confirmed. Reviews use original excerpts;
                charts use observations you have confirmed.
              </p>
              <div className="memory-toolbar">
                <div className="memory-week">
                  <button aria-label="Previous week" onClick={() => moveWeek(-1)}>
                    ←
                  </button>
                  <button
                    onClick={() => {
                      const start = monday(zone);
                      setFrom(start);
                      setTo(addDays(start, 6));
                    }}
                  >
                    This week
                  </button>
                  <button aria-label="Next week" onClick={() => moveWeek(1)}>
                    →
                  </button>
                </div>
                <label>
                  From
                  <input
                    aria-label="Memory from date"
                    type="date"
                    value={from}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      setSemantic(null);
                    }}
                  />
                </label>
                <label>
                  Through
                  <input
                    aria-label="Memory through date"
                    type="date"
                    value={to}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setSemantic(null);
                    }}
                  />
                </label>
              </div>
              {!valid && <p role="alert">Choose a start date on or before the end date.</p>}
              <nav className="memory-tabs" aria-label="Personal memory views">
                {(['Review', 'Observations', 'Signals', 'Follow-ups'] as Tab[]).map((name) => (
                  <button
                    key={name}
                    aria-current={tab === name ? 'page' : undefined}
                    onClick={() => setTab(name)}
                  >
                    {name}
                    {name === 'Observations' && <span>{filtered.length}</span>}
                  </button>
                ))}
              </nav>
              {loading && (
                <p className="memory-hint" role="status">
                  Refreshing your memory…
                </p>
              )}
              {review?.truncated && (
                <Banner tone="warning" title="Partial view">
                  This view covers the newest 5,000 moments in the selected range. Narrow the dates
                  to inspect the remainder.
                </Banner>
              )}
              {tab === 'Review' && review && (
                <>
                  <div className="memory-stats">
                    <div>
                      <strong>{review.total}</strong>
                      <span>moments logged</span>
                    </div>
                    <div>
                      <strong>{review.loggedDays}</strong>
                      <span>days with entries</span>
                    </div>
                    <div>
                      <strong>{review.confirmed}</strong>
                      <span>confirmed observations</span>
                    </div>
                  </div>
                  <div className="memory-section-title">
                    <h2>Your week in moments</h2>
                    <span>
                      {review.analyzed} analyzed · {review.candidates} candidates
                    </span>
                  </div>
                  {review.total === 0 && (
                    <Empty
                      title="A quiet page for this period"
                      text="Choose another week, or capture a moment in your timeline."
                    />
                  )}
                  {review.topics.length > 0 && (
                    <div className="memory-topics" aria-label="Confirmed topics">
                      {review.topics.slice(0, 10).map((t) => (
                        <span key={t.label}>
                          {t.label} <b>{t.count}</b>
                        </span>
                      ))}
                    </div>
                  )}
                  {review.days.map((day) => (
                    <div className="memory-day" key={day.day}>
                      <h3>
                        {new Date(`${day.day}T12:00:00`).toLocaleDateString(undefined, {
                          weekday: 'long',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </h3>
                      {day.entries
                        .slice(0, expandedDays.includes(day.day) ? undefined : 5)
                        .map((entry) => (
                          <button
                            key={entry.entryId}
                            className="memory-excerpt"
                            onClick={() => void openSource(entry.entryId)}
                          >
                            <time>
                              {new Date(entry.occurredAt).toLocaleTimeString(undefined, {
                                timeZone: zone,
                                hour: 'numeric',
                                minute: '2-digit',
                              })}
                            </time>
                            <span>{entry.body}</span>
                            <span aria-hidden="true">↗</span>
                          </button>
                        ))}
                      {day.entries.length > 5 && (
                        <button
                          className="memory-back"
                          onClick={() =>
                            setExpandedDays((days) =>
                              days.includes(day.day)
                                ? days.filter((d) => d !== day.day)
                                : [...days, day.day],
                            )
                          }
                        >
                          {expandedDays.includes(day.day)
                            ? 'Show fewer'
                            : `Show ${day.entries.length - 5} more moments`}
                        </button>
                      )}
                    </div>
                  ))}
                  {resurfaced.length > 0 && (
                    <>
                      <h2>Worth revisiting</h2>
                      {resurfaced.map((row) => (
                        <button
                          className="memory-excerpt"
                          key={`${row.entryId}:${row.key}`}
                          onClick={() => openRow(row)}
                        >
                          <span>
                            <small>Related to {row.conceptLabel}</small>
                            <br />
                            {row.evidence}
                          </span>
                          <time>{displayTime(row.occurredAt, zone)}</time>
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
              {tab === 'Observations' && (
                <>
                  {observationsPartial && (
                    <Banner tone="warning" title="Partial observation list">
                      This range contains more than 5,000 moments. Narrow the dates to inspect the
                      remainder.
                    </Banner>
                  )}
                  <div className="memory-actions">
                    <button
                      disabled={offset === 0 || loading}
                      onClick={() => setOffset((n) => Math.max(0, n - 50))}
                    >
                      Previous observations
                    </button>
                    <span className="memory-hint">Page {Math.floor(offset / 50) + 1}</span>
                    <button
                      disabled={nextOffset === null || loading}
                      onClick={() => setOffset(nextOffset!)}
                    >
                      Next observations
                    </button>
                  </div>
                  <Switch
                    label="Include dismissed observations"
                    checked={includeDismissed}
                    onChange={setIncludeDismissed}
                  />
                  <div className="memory-filters">
                    <label className="memory-search">
                      Search your observations
                      <input
                        type="search"
                        value={query}
                        placeholder="A phrase, feeling, idea, or topic…"
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setSemantic(null);
                        }}
                      />
                    </label>
                    <label>
                      Concept
                      <select value={conceptId} onChange={(e) => setConceptId(e.target.value)}>
                        <option value="">All concepts</option>
                        {concepts.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label} ({c.count})
                          </option>
                        ))}
                      </select>
                    </label>
                    {status.preferences.embeddings && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || !query.trim()}
                        onClick={() =>
                          void act(async () => {
                            const results = await memory.search(query);
                            setSemantic(
                              results.map((r) => ({
                                entryId: r.id,
                                occurredAt: r.occurredAt,
                                body: r.body,
                              })),
                            );
                          })
                        }
                      >
                        Search related wording
                      </Button>
                    )}
                  </div>
                  {semantic && (
                    <div className="memory-semantic">
                      <h2>Related moments across your record</h2>
                      <p className="memory-hint">
                        Ranked by similarity. These results can fall outside the selected dates.
                      </p>
                      {semantic.length ? (
                        semantic.map((s) => (
                          <button
                            className="memory-excerpt"
                            key={s.entryId}
                            onClick={() => void openSource(s.entryId)}
                          >
                            <span>{s.body}</span>
                            <time>{displayTime(s.occurredAt, zone)}</time>
                          </button>
                        ))
                      ) : (
                        <p>No analyzed moments have semantic matches yet.</p>
                      )}
                    </div>
                  )}
                  {filtered.length === 0 && (
                    <Empty
                      title="Observations will gather here"
                      text="Capture an explicit moment such as “Slept five hours” or “Felt drained after lunch.” Analysis runs while Trace is open."
                    />
                  )}
                  {filtered.map((row) => (
                    <article className="memory-observation" key={`${row.entryId}:${row.key}`}>
                      <div className="memory-observation-head">
                        <span
                          className={`memory-badge ${row.status === 'confirmed' ? 'is-confirmed' : ''}`}
                        >
                          {row.status === 'confirmed' ? 'Confirmed by you' : 'Candidate'}
                        </span>
                        <span>
                          {row.kind} · {displayTime(row.occurredAt, zone)}
                        </span>
                      </div>
                      <h3>
                        {row.conceptLabel}{' '}
                        <span>
                          {typeof row.value === 'number'
                            ? `${row.value} ${row.unit ?? ''}`
                            : row.value !== row.conceptLabel
                              ? String(row.value)
                              : ''}
                        </span>
                      </h3>
                      <blockquote>{row.evidence}</blockquote>
                      <p className="memory-hint">
                        {row.modality !== 'actual' ? `${row.modality} · ` : ''}
                        {row.timePrecision === 'unresolved' ? 'Event time unresolved · ' : ''}
                        anchored to the source moment
                      </p>
                      <div className="memory-actions">
                        <button onClick={() => openRow(row)}>View source</button>
                        <button
                          onClick={() => {
                            setEditing(row);
                            setEditValue(String(row.value));
                            setEditConcept(row.conceptId);
                          }}
                        >
                          Correct
                        </button>
                        {row.status !== 'confirmed' && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              void act(() => memoryApi.correct(row, { status: 'confirmed' }))
                            }
                          >
                            Confirm
                          </button>
                        )}
                        <button
                          disabled={busy}
                          onClick={() =>
                            void act(() => memoryApi.correct(row, { status: 'dismissed' }))
                          }
                        >
                          Dismiss
                        </button>
                        {['decision', 'intention'].includes(row.kind) && (
                          <button
                            onClick={() => {
                              setFollowing(row);
                              setDue(addDays(today(zone), 14));
                            }}
                          >
                            Set follow-up
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                  {concepts.length > 0 && (
                    <details className="memory-settings">
                      <summary>
                        Your evolving concepts <span>{concepts.length}</span>
                      </summary>
                      <div className="memory-concepts">
                        {concepts.map((c) => (
                          <button
                            key={c.id}
                            onClick={() => {
                              setCurating(c);
                              setLabel(c.label);
                              setAliases(c.aliases.join(', '));
                            }}
                          >
                            <span>
                              {c.label}
                              <small>
                                {c.status}
                                {c.hidden ? ' · resurfacing hidden' : ''}
                              </small>
                            </span>
                            <b>{c.count}</b>
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
              {tab === 'Signals' && (
                <>
                  {signalsPartial && (
                    <Banner tone="warning" title="Partial signal view">
                      Showing the most frequent 100 concepts and up to 500 observations per concept.
                      Narrow dates or select a concept in Observations to explore more.
                    </Banner>
                  )}
                  <p className="memory-hint">
                    Confirmed observations only. Missing logs are unknown. Measurements with
                    different scales stay separate.
                  </p>
                  {!signals.length && (
                    <Empty
                      title="A clearer picture, built on evidence"
                      text="Confirm measurements or states in Observations to see them here. Trace makes no causal or diagnostic claims."
                    />
                  )}
                  {signals.map((signal) => (
                    <SignalCard
                      key={signal.id}
                      signal={signal}
                      zone={zone}
                      open={(id) => {
                        const entry = review?.days
                          .flatMap((d) => d.entries)
                          .find((e) => e.entryId === id);
                        if (entry) void openSource(entry.entryId);
                      }}
                    />
                  ))}
                </>
              )}
              {tab === 'Follow-ups' && (
                <>
                  <p className="memory-hint">
                    Follow-ups you chose. Finishing one requires a moment that records the outcome.
                  </p>
                  {!follows.length && (
                    <Empty
                      title="Give a decision time to unfold"
                      text="Choose “Set follow-up” on a decision or intention. Its original wording stays beside the result."
                    />
                  )}
                  {follows.map((f) => (
                    <article className="memory-observation" key={f.id}>
                      <div className="memory-observation-head">
                        <span className="memory-badge">{f.state}</span>
                        <time>
                          {displayTime(f.dueAt, zone)}
                          {['active', 'snoozed'].includes(f.state) &&
                          Date.parse(f.dueAt) < Date.now()
                            ? ' · due'
                            : ''}
                        </time>
                      </div>
                      <blockquote>{f.evidence}</blockquote>
                      <div className="memory-actions">
                        {!['completed', 'dismissed'].includes(f.state) && (
                          <>
                            <button
                              onClick={() => {
                                setFinishing(f);
                                setOutcome('');
                              }}
                            >
                              Record outcome
                            </button>
                            <button
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  memoryApi.updateFollowUp(f.id, {
                                    state: 'snoozed',
                                    dueAt: midnight(addDays(today(zone), 7), zone),
                                  }),
                                )
                              }
                            >
                              Snooze one week
                            </button>
                            <button
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  memoryApi.updateFollowUp(f.id, { state: 'dismissed' }),
                                )
                              }
                            >
                              Dismiss
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </>
              )}
            </>
          )}
        </>
      )}
      {(error || memory.error) && (
        <div role="alert">
          <Banner tone="error" title="Personal memory needs attention">
            {error || memory.error}
          </Banner>
        </div>
      )}
      {source && (
        <Dialog
          open
          title="Original moment"
          description={displayTime(source.occurredAt, zone)}
          onClose={() => setSource(null)}
          actions={
            <Button variant="ghost" onClick={() => setSource(null)}>
              Close
            </Button>
          }
        >
          <p className="memory-original">{source.body}</p>
          <p className="memory-hint">
            This is the original writing, preserved separately from its interpretation.
          </p>
        </Dialog>
      )}
      {editing && (
        <Dialog
          open
          title="Correct an observation"
          onClose={() => setEditing(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                disabled={
                  busy ||
                  !editValue.trim() ||
                  (typeof editing.value === 'number' && !Number.isFinite(Number(editValue)))
                }
                onClick={() =>
                  void act(() =>
                    memoryApi.correct(editing, {
                      status: 'confirmed',
                      value: typeof editing.value === 'number' ? Number(editValue) : editValue,
                      conceptId: editConcept,
                    }),
                  ).then((ok) => {
                    if (ok) setEditing(null);
                  })
                }
              >
                Save correction
              </Button>
            </>
          }
        >
          <blockquote>{editing.evidence}</blockquote>
          <label className="memory-field">
            Value
            <input
              type={typeof editing.value === 'number' ? 'number' : 'text'}
              step="any"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
            />
          </label>
          <label className="memory-field">
            Concept
            <select value={editConcept} onChange={(e) => setEditConcept(e.target.value)}>
              {concepts
                .filter((c) => c.kind === editing.kind && c.unit === editing.unit)
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
          </label>
          <p className="memory-hint">
            Your correction changes the interpretation. The original text stays intact.
          </p>
        </Dialog>
      )}
      {following && (
        <Dialog
          open
          title="When should we revisit this?"
          onClose={() => setFollowing(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setFollowing(null)}>
                Cancel
              </Button>
              <Button
                disabled={busy || !due}
                onClick={() =>
                  void act(() => memoryApi.followUp(following, midnight(due, zone))).then((ok) => {
                    if (ok) setFollowing(null);
                  })
                }
              >
                Confirm follow-up
              </Button>
            </>
          }
        >
          <blockquote>{following.evidence}</blockquote>
          <label className="memory-field">
            Follow-up date
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <p className="memory-hint">
            Appears in Follow-ups when you return to Trace. No notification is scheduled.
          </p>
        </Dialog>
      )}
      {finishing && (
        <Dialog
          open
          title="Link the outcome"
          onClose={() => setFinishing(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setFinishing(null)}>
                Cancel
              </Button>
              <Button
                disabled={busy || !outcome}
                onClick={() =>
                  void act(() =>
                    memoryApi.updateFollowUp(finishing.id, {
                      state: 'completed',
                      outcomeEntryId: outcome,
                    }),
                  ).then((ok) => {
                    if (ok) setFinishing(null);
                  })
                }
              >
                Save outcome
              </Button>
            </>
          }
        >
          <label className="memory-field">
            Outcome moment in this date range
            <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="">Choose the supporting moment</option>
              {review?.days
                .flatMap((d) => d.entries)
                .filter((e) => e.entryId !== finishing.entryId)
                .map((e) => (
                  <option key={e.entryId} value={e.entryId}>
                    {e.body.slice(0, 90)}
                  </option>
                ))}
            </select>
          </label>
          <p className="memory-hint">
            Capture the outcome first, or adjust the date range to include it.
          </p>
        </Dialog>
      )}
      {curating && (
        <Dialog
          open
          title="Your concept"
          onClose={() => setCurating(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setCurating(null)}>
                Cancel
              </Button>
              <Button
                disabled={busy || !label.trim()}
                onClick={() =>
                  void act(() =>
                    memoryApi.concept(curating.id, {
                      label,
                      aliases: aliases
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                      confirmed: true,
                    }),
                  ).then((ok) => {
                    if (ok) setCurating(null);
                  })
                }
              >
                Save concept
              </Button>
            </>
          }
        >
          <label className="memory-field">
            Name
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label className="memory-field">
            Search aliases, separated by commas
            <input value={aliases} onChange={(e) => setAliases(e.target.value)} />
          </label>
          <Switch
            label="Hide from resurfacing"
            checked={curating.hidden}
            onChange={(hidden: boolean) =>
              void act(() => memoryApi.concept(curating.id, { hidden })).then((ok) => {
                if (ok) setCurating({ ...curating, hidden });
              })
            }
          />
          <p className="memory-hint">Concepts can grow without changing the original entries.</p>
        </Dialog>
      )}
    </section>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="memory-empty">
      <span aria-hidden="true">◌</span>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
function SignalCard({
  signal,
  zone,
  open,
}: {
  signal: Signal;
  zone: string;
  open: (id: string) => void;
}) {
  const points = [...signal.points].sort((a, b) => a.at.localeCompare(b.at));
  const numeric = points.every((p) => typeof p.value === 'number');
  const values = points.map((p) => Number(p.value));
  const min = Math.min(...values),
    max = Math.max(...values);
  const start = Date.parse(points[0].at),
    duration = Math.max(1, Date.parse(points[points.length - 1].at) - start);
  return (
    <article className="memory-signal">
      <div className="memory-section-title">
        <h2>{signal.label}</h2>
        <span>
          {points.length} observations{signal.unit ? ` · ${signal.unit}` : ''}
        </span>
      </div>
      {
        <svg
          viewBox="0 0 600 140"
          role="img"
          aria-label={`${signal.label}: ${points.length} dated observations. Values are listed below.`}
        >
          {[25, 70, 115].map((y) => (
            <line key={y} x1="16" y1={y} x2="584" y2={y} className="memory-gridline" />
          ))}
          {points.map((p, i) => (
            <circle
              key={`${p.entryId}:${i}`}
              cx={16 + ((Date.parse(p.at) - start) / duration) * 568}
              cy={numeric ? 115 - ((Number(p.value) - min) / Math.max(1, max - min)) * 90 : 70}
              r="5"
            >
              <title>
                {displayTime(p.at, zone)}: {p.value} {signal.unit}
              </title>
            </circle>
          ))}
        </svg>
      }
      <details>
        <summary>View evidence</summary>
        <div className="memory-signal-data">
          {points.map((p, i) => (
            <button key={`${p.entryId}:${i}`} onClick={() => open(p.entryId)}>
              <time>{displayTime(p.at, zone)}</time>
              <strong>
                {p.value} {signal.unit}
              </strong>
              <span>{p.evidence}</span>
            </button>
          ))}
        </div>
      </details>
    </article>
  );
}
