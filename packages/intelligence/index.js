/** Pure, replayable English extraction. All unvalidated families abstain from
 * automatic factual use: their observations remain reviewable candidates. */
export const ENGINE_VERSION = "trace-rules-1";
export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
export const EMBEDDING_REVISION = "751bff37182d3f1213fa05d7196b954e230abad9";
const NUMBERS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
const NUMBER =
  "(?:-?\\d+(?:\\.\\d+)?|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\b)";
const validUnit = (unit) =>
  !/^(?:hundred|thousand|million|billion|and)$/i.test(unit);
const STATES =
  /^(?:(?:i\s+)?(?:feel|felt|am|was)\s+(?:really\s+|very\s+|a bit\s+)?)([\p{L}][\p{L} -]{0,45}?)(?=\s+(?:after|before|because|since|about|today|this|when|but|and)\b|[,;.!?]|$)/iu;
function slug(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 80);
}
function numeric(text) {
  return NUMBERS[text.toLowerCase()] ?? Number(text);
}
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

export function analyze(input) {
  if (
    !input ||
    typeof input.body !== "string" ||
    input.body.length > 10000 ||
    !Number.isFinite(Date.parse(input.occurredAt))
  )
    throw new Error("Invalid analysis input");
  const observations = [];
  function add(
    kind,
    concept,
    label,
    value,
    unit,
    start,
    end,
    modality = "actual",
  ) {
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) ||
        (Number.isInteger(value) && !Number.isSafeInteger(value)))
    )
      return;
    const evidence = input.body.slice(start, end);
    if (!evidence.trim()) return;
    const key = hash(`${kind}|${concept}|${start}|${evidence}`);
    if (observations.some((o) => o.key === key)) return;
    observations.push({
      key,
      kind,
      concept,
      label,
      value,
      unit,
      start,
      end,
      evidence,
      subject: "self",
      modality,
      negated: false,
      status: "candidate",
      occurredAt: input.occurredAt,
      timePrecision: /\b(yesterday|last night|last week|tomorrow|ago)\b/i.test(
        evidence,
      )
        ? "unresolved"
        : "entry",
      method: ENGINE_VERSION,
    });
  }
  // Sentence/clause boundaries retain original UTF-16 offsets, including emoji.
  // Quoted, conditional and attributed clauses are deliberately excluded.
  for (const match of input.body.matchAll(
    /(?:[^.!?\n;]|\.(?=\d))+(?:[.!?](?!\d))?/gu,
  )) {
    const raw = match[0];
    const text = raw.trim();
    const start = match.index + raw.indexOf(text);
    const end = start + text.length;
    if (
      !text ||
      text.endsWith("?") ||
      /["“”«»]/u.test(text) ||
      /^(?:>|if\b|what if\b|imagine\b|he\b|she\b|they\b|we\b|you\b|my (?:friend|wife|husband|partner|boss|child)\b)/i.test(
        text,
      ) ||
      /\b(?:said|says|told me|joked|sarcasm)\b/i.test(text)
    )
      continue;
    // Avoid attributing subordinate third-party statements to the writer.
    if (
      /\b(?:he|she|they|you)\s+(?:felt|feels|slept|decided|will|was|is)\b/i.test(
        text,
      )
    )
      continue;
    if (
      /\b(?:not|never|no longer|didn['’]t|don['’]t|isn['’]t|wasn['’]t|couldn['’]t|wouldn['’]t|haven['’]t|hadn['’]t)\b/i.test(
        text,
      )
    )
      continue;

    const sleep = text.match(
      new RegExp(
        `^(?:i\\s+)?slept\\s+(?:for\\s+)?(${NUMBER})\\s*(hours?|hrs?|h|minutes?|mins?)\\b`,
        "i",
      ),
    );
    if (sleep) {
      const n = numeric(sleep[1]);
      const hours = /^(?:m)/i.test(sleep[2]) ? n / 60 : n;
      if (hours >= 0 && hours <= 24)
        add(
          "measurement",
          "sleep duration",
          "Sleep duration",
          hours,
          "hours",
          start,
          end,
        );
    }
    const rating = text.match(
      /^(?:my\s+)?(energy|mood|focus|stress|pain)\s*(?:was|is|:|=)?\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/i,
    );
    if (
      rating &&
      Number(rating[3]) > 0 &&
      Number(rating[2]) <= Number(rating[3])
    )
      add(
        "measurement",
        `${rating[1].toLowerCase()} rating`,
        `${rating[1][0].toUpperCase()}${rating[1].slice(1)} rating`,
        Number(rating[2]),
        `out of ${rating[3]}`,
        start,
        end,
      );
    // New metric names and units are data, not new schema columns. Preserve
    // unfamiliar/case-sensitive units rather than inventing a conversion.
    const metric = text.match(
      new RegExp(
        `^(?:my\\s+)?([\\p{L}][\\p{L}\\p{N} _-]{0,50}?)(?:\\s*[:=]\\s*|\\s+(?:is|was)\\s+)(${NUMBER})\\s*([\\p{L}%µ]{1,24})(?=[.\\s]|$)`,
        "iu",
      ),
    );
    if (metric && validUnit(metric[3]))
      add(
        "measurement",
        slug(metric[1]),
        metric[1].trim(),
        numeric(metric[2]),
        metric[3],
        start,
        end,
        /^(?:target|goal|planned|potential|projected)\b/i.test(metric[1])
          ? "planned"
          : "actual",
      );
    const amount = text
      .replace(/[.!?]+$/, "")
      .match(
        new RegExp(
          `^(?:i\\s+)?(drank|ate|took|spent|read|ran|walked|cycled)\\s+(${NUMBER})\\s*([\\p{L}%µ]{1,24})(?:\\s+(?:of\\s+)?([\\p{L}][\\p{L} -]{0,50}))?$`,
          "iu",
        ),
      );
    if (amount && validUnit(amount[3])) {
      const label = `${amount[1]}${amount[4] ? ` ${amount[4]}` : ""}`;
      add(
        "measurement",
        slug(label),
        label,
        numeric(amount[2]),
        amount[3],
        start,
        end,
      );
    }
    const state = text.match(STATES);
    if (
      state &&
      !/\b(?:going|gonna|planning|thinking|wondering|supposed|told|with|having|a|an)\b/i.test(
        state[1],
      )
    ) {
      const value = state[1]
        .replace(/[.!?]+$/, "")
        .trim()
        .toLowerCase();
      if (value && value.split(/\s+/).length <= 4)
        add("state", value, value, value, null, start, end);
    }
    const decision = text.match(
      /^(?:i\s+)?(?:decided|chose|have decided)\s+to\s+(.+)/i,
    );
    if (decision)
      add(
        "decision",
        "decision",
        "Decision",
        decision[1].replace(/[.!?]+$/, ""),
        null,
        start,
        end,
        "planned",
      );
    const intention = text.match(
      /^(?:i\s+)(?:plan to|intend to|will|want to|am going to)\s+(.+)/i,
    );
    if (intention)
      add(
        "intention",
        "intention",
        "Intention",
        intention[1].replace(/[.!?]+$/, ""),
        null,
        start,
        end,
        "planned",
      );
    const idea = text.match(/^(?:(?:an?\s+)?idea\s*:\s*|maybe\s+)(.+)/i);
    if (idea)
      add(
        "idea",
        "idea",
        "Idea",
        idea[1].replace(/[.!?]+$/, ""),
        null,
        start,
        end,
        "hypothetical",
      );
    const activity = text.match(
      /^(?:i\s+)?(walked|ran|cycled|read|meditated|exercised|finished|completed|started|worked on)\b\s*(.*)/i,
    );
    if (activity)
      add(
        /^(?:finished|completed)$/i.test(activity[1]) ? "outcome" : "activity",
        slug(activity[1]),
        activity[1].toLowerCase(),
        text.replace(/[.!?]+$/, ""),
        null,
        start,
        end,
      );
    // Hashtags are explicit, extensible concepts with source evidence.
    for (const tag of text.matchAll(/#([\p{L}\p{N}_-]+)/gu)) {
      add(
        "entityMention",
        slug(tag[1]),
        tag[1],
        tag[1],
        null,
        start + tag.index,
        start + tag.index + tag[0].length,
      );
    }
  }
  return {
    version: ENGINE_VERSION,
    capabilities: [
      "evidence-spans",
      "explicit-measurements",
      "explicit-states",
      "decisions",
      "intentions",
      "ideas",
      "activities",
      "hashtags",
    ],
    observations: observations.slice(0, 100),
  };
}

export function validateEvidence(body, observations) {
  return observations.every(
    (o) =>
      Number.isInteger(o.start) &&
      Number.isInteger(o.end) &&
      o.start >= 0 &&
      o.end > o.start &&
      o.end <= body.length &&
      body.slice(o.start, o.end) === o.evidence,
  );
}
export function cosine(a, b) {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) return 0;
    dot += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
export function semanticRank(query, rows) {
  return rows
    .map((row) => ({ id: row.id, score: cosine(query, row.embedding) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
/** Chunk rather than silently truncate long entries; mean-pool and normalize. */
export async function embedText(text, extract) {
  const sum = new Array(384).fill(0);
  for (let i = 0; i < Math.max(1, text.length); i += 600) {
    const output = await extract(text.slice(i, i + 600));
    if (output.data.length !== 384)
      throw new Error("Unexpected embedding dimensions");
    for (let j = 0; j < sum.length; j++) {
      if (!Number.isFinite(output.data[j]))
        throw new Error("Invalid embedding");
      sum[j] += output.data[j];
    }
  }
  const length = Math.sqrt(sum.reduce((n, x) => n + x * x, 0));
  if (!length) throw new Error("Empty embedding");
  return sum.map((x) => x / length);
}
