// The live match as pure data and pure functions: no network, no DOM, no
// clock reads. Every operation carries the times it needs (`at`, `atMs`), so
// replaying the same operations always yields the same state — which is what
// lets a controller's queued actions be re-applied on top of a newer server
// copy after a conflict or a dropped connection (see sync.js).
import { formationOf } from '../positions.js';

/* ── Match format ──────────────────────────────────────────────────────── */

export const DEFAULT_FORMAT = [30, 30, 20];

export const FORMAT_PRESETS = [
  { label: '3 שלישים · 30/30/20', format: [30, 30, 20] },
  { label: '3 שלישים · 20', format: [20, 20, 20] },
  { label: '2 מחציות · 25', format: [25, 25] },
  { label: '2 מחציות · 30', format: [30, 30] },
  { label: '2 מחציות · 45', format: [45, 45] },
  { label: '4 רבעים · 15', format: [15, 15, 15, 15] },
];

export function cleanFormat(f) {
  const out = (Array.isArray(f) ? f : []).map((m) => Math.round(Number(m))).filter((m) => m > 0 && m <= 90).slice(0, 6);
  return out.length ? out : [...DEFAULT_FORMAT];
}

/* ── Players on the field ──────────────────────────────────────────────
   Youth football here is nine-a-side until the older age groups move to
   eleven. The season sets the default (settings.size); a single match can
   override it before kickoff. A state from before sizes existed reads as 9. */

export const SIZES = [
  { n: 9, label: 'תשיעיות' },
  { n: 11, label: '11 על 11' },
];
export const DEFAULT_SIZE = 9;
export const cleanSize = (n) => (SIZES.some((x) => x.n === Number(n)) ? Number(n) : DEFAULT_SIZE);
export const sizeOf = (state) => cleanSize(state?.size);
// The match's live stream (Veo), when the team films: a link a controlling
// device sets, so it is taken only as a web address — it lands in an href.
export const cleanStream = (url) => { const u = String(url ?? '').trim(); return u.length <= 500 && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ''; };
// One of the size's formations (positions.js), by id; anything else — none
// yet, or one of the other size — is the size's default.
export const cleanFormation = (size, id) => formationOf(cleanSize(size), String(id || '')).id;
export const formationOfState = (state) => formationOf(sizeOf(state), state?.formation);
export const describeSize = (n) => SIZES.find((x) => x.n === cleanSize(n)).label;

// The starting lineup of the most recent match that recorded one, as the
// default for the next: most weeks the same players start. Players who have
// left the squad drop out, and a lineup bigger than this match's size is cut
// to it. `matches` is newest first (season.recent).
export function previousLineup(matches, players, size) {
  const ids = new Set((players || []).map((p) => p.id));
  const last = (matches || []).find((m) => Array.isArray(m.lineup) && m.lineup.length);
  if (!last) return [];
  const seen = new Set();
  return last.lineup
    .filter((l) => ids.has(l.pid) && !seen.has(l.pid) && seen.add(l.pid))
    .slice(0, cleanSize(size))
    .map((l) => ({ pid: l.pid, pos: l.pos || '' }));
}

const WORDS = { 1: 'משחק', 2: 'מחצית', 3: 'שליש', 4: 'רבע' };
export const periodWord = (format) => WORDS[format.length] || 'חלק';
export const periodName = (format, i) => (format.length === 1 ? 'משחק' : `${periodWord(format)} ${i + 1}`);
export const describeFormat = (format) =>
  format.length === 1 ? `משחק אחד · ${format[0]} דק׳`
    : `${format.length} ${{ 2: 'מחציות', 3: 'שלישים', 4: 'רבעים' }[format.length] || 'חלקים'} · ${
      format.every((m) => m === format[0]) ? `${format[0]} דק׳` : format.join('/')}`;

/* ── Clock ─────────────────────────────────────────────────────────────── */

export function elapsedMs(state, now) {
  const c = state.clock || {};
  return Math.max(0, (c.accMs || 0) + (c.running && c.startedAt != null ? now - c.startedAt : 0));
}

const offsetMin = (format, period) => format.slice(0, period).reduce((a, b) => a + b, 0);

// Wraps a number-with-symbols in Unicode directional isolates (LRI…PDI).
// In Hebrew text the trailing apostrophe of "23'" and the leading plus of
// "+01:23" are direction-neutral, so the bidi algorithm moves them to the
// wrong side and the page reads "'23". Isolating the label here — in the
// data, not in CSS — fixes it everywhere it lands: timeline, sheet titles,
// toasts, button labels, aria text.
export const ltr = (s) => `\u2066${s}\u2069`;

// Match minute in the usual football form: the 23rd minute is "23'", and
// time played past a period's length is stoppage — "30+2'" — rather than a
// minute that belongs to the next period.
export function minuteLabel(format, period, atMs, { atStart = false } = {}) {
  if (atStart) return `תחילת ${periodName(format, period)}`;
  const len = (format[period] ?? format.at(-1)) * 60000;
  const base = offsetMin(format, period);
  if (atMs < len) return ltr(`${base + Math.floor(atMs / 60000) + 1}'`);
  return ltr(`${base + format[period]}+${Math.floor((atMs - len) / 60000) + 1}'`);
}

export function clockText(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const inStoppage = (state, now) =>
  state.status === 'running' && elapsedMs(state, now) >= (state.format[state.period] || 0) * 60000;

/* ── State ─────────────────────────────────────────────────────────────── */

// Calendar date in Israel for a timestamp — from the operation's own time,
// so the reducer stays pure.
export function israelDate(ms) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).reduce((o, x) => ({ ...o, [x.type]: x.value }), {});
  return `${p.year}-${p.month}-${p.day}`;
}

// `fixture` names the schedule row this match was opened from ({date,
// opponent}); the finished match carries it, and that is what takes the row
// off the schedule even when the match was played on another day.
export function newLive({ id, opponent, home = true, round = null, friendly = false, date, format, size, formation = '', lineup, players, fixture = null }) {
  const squad = (players || []).map((p) => ({ id: p.id, name: p.name, number: p.number ?? null, pos: p.pos || '', pos2: p.pos2 || '' }));
  return {
    id,
    status: 'setup',          // setup · running · break · fulltime · ended
    opponent: opponent || '',
    home: home !== false,
    round: round ?? null,
    friendly: friendly === true,
    date: date || '',
    format: cleanFormat(format),
    size: cleanSize(size),
    formation: cleanFormation(size, formation),
    stream: '',
    fixture: fixture && fixture.date ? { date: fixture.date, opponent: fixture.opponent || '' } : null,
    period: 0,
    clock: { running: false, startedAt: null, accMs: 0 },
    lineup: (lineup || []).filter((l) => squad.some((p) => p.id === l.pid)).map((l) => ({ pid: l.pid, pos: l.pos || '' })),
    events: [],
    // A snapshot of the squad at kickoff: the live screen renders from this
    // alone, and a player renamed or removed later still reads correctly in
    // this match's history.
    players: squad,
  };
}

/* ── State from the wire ───────────────────────────────────────────────
   The bridge takes live state from any device holding control, and that
   device need not be running this app. The views print numbers and ids
   straight into markup (only text is escaped), so whatever arrives is
   rebuilt field by field with its type forced: a "shirt number" that is a
   string of HTML would otherwise run in every viewer's browser, the
   manager's included. tests/e2e.mjs feeds such a state to every screen. */

// Events a controller can fix or delete (the rest are the whistle's).
export const EDITABLE = ['goal', 'miss', 'sub', 'shape'];

const num = (v, d = null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v) => (v == null ? '' : String(v));
const STATUSES = ['setup', 'running', 'break', 'fulltime', 'ended'];

const cleanPlayers = (list) => (Array.isArray(list) ? list : [])
  .filter((p) => p && p.id != null)
  .map((p) => ({ id: str(p.id), name: str(p.name), number: num(p.number), pos: str(p.pos), pos2: str(p.pos2) }));
const cleanLineup = (list) => (Array.isArray(list) ? list : [])
  .filter((l) => l && l.pid != null)
  .map((l) => ({ pid: str(l.pid), pos: str(l.pos) }));

// `ord`: the place among players sharing a spot (positions.js, swapSlots).
const cleanMove = (m) => ({ pid: str(m.pid), pos: str(m.pos), ...(Number.isInteger(m.ord) && m.ord >= 0 && m.ord < 12 ? { ord: m.ord } : {}) });

function cleanEvent(e) {
  const out = { id: str(e.id), type: str(e.type), period: num(e.period, 0), atMs: num(e.atMs, 0) };
  if (e.atStart) out.atStart = true;
  if ((e.type === 'period_start' || e.type === 'period_end') && Number.isFinite(e.wall)) out.wall = e.wall;
  if (e.type === 'goal' || e.type === 'miss') {
    out.side = e.side === 'them' ? 'them' : 'us';
    if (out.side === 'us') { out.scorer = e.scorer == null ? null : str(e.scorer); if (e.type === 'goal') out.assist = e.assist == null ? null : str(e.assist); }
    if (e.type === 'goal' && e.pen === true) out.pen = true;
    if (e.type === 'goal' && e.og === true && out.side === 'us') { out.og = true; out.scorer = null; out.assist = null; }
  } else if (e.type === 'sub') {
    out.out = str(e.out); out.in = str(e.in); out.pos = str(e.pos);
  } else if (e.type === 'shape') {
    // "4-2-2": digits and dashes only — it is printed into the page.
    out.formation = /^\d(-\d){1,4}$/.test(str(e.formation)) ? str(e.formation) : '';
    out.moves = (Array.isArray(e.moves) ? e.moves : []).slice(0, 30).filter((m) => m && m.pid != null)
      .map(cleanMove);
  }
  return out;
}
const cleanEvents = (list) => (Array.isArray(list) ? list : []).filter((e) => e && typeof e === 'object').map(cleanEvent);

export function cleanLive(s) {
  if (!s || typeof s !== 'object') return null;
  const clock = s.clock && typeof s.clock === 'object' ? s.clock : {};
  return {
    id: str(s.id),
    status: STATUSES.includes(s.status) ? s.status : 'setup',
    opponent: str(s.opponent), home: s.home !== false, round: num(s.round), friendly: s.friendly === true, date: str(s.date),
    format: cleanFormat(s.format), size: cleanSize(s.size), formation: cleanFormation(s.size, s.formation), stream: cleanStream(s.stream),
    fixture: s.fixture && s.fixture.date ? { date: str(s.fixture.date), opponent: str(s.fixture.opponent) } : null,
    period: num(s.period, 0),
    clock: { running: !!clock.running, startedAt: num(clock.startedAt), accMs: num(clock.accMs, 0) },
    lineup: cleanLineup(s.lineup),
    events: cleanEvents(s.events),
    adjusts: (Array.isArray(s.adjusts) ? s.adjusts : []).slice(-40).filter((a) => a && Number.isFinite(a.wall) && Number.isFinite(a.ms))
      .map((a) => ({ period: num(a.period, 0), wall: a.wall, ms: a.ms })),
    players: cleanPlayers(s.players),
  };
}

// A played match in the season: a live one carries the same parts, written
// by the bridge from what the controlling device sent. Hand-entered fields
// pass through; only what a controller could have written is retyped.
// Scorers of a result entered by hand (no live events): who scored each of
// our goals and who set it up, no minutes. Ids land in HTML attributes.
const cleanGoals = (list) => (Array.isArray(list) ? list : []).slice(0, 40).filter((g) => g && typeof g === 'object')
  .map((g) => (g.og === true ? { og: true, scorer: null, assist: null }
    : { scorer: g.scorer == null || g.scorer === '' ? null : str(g.scorer), assist: g.assist == null || g.assist === '' ? null : str(g.assist) }));

export function cleanPlayedMatch(m) {
  const out = { ...m, date: str(m.date), opponent: str(m.opponent), round: num(m.round), friendly: m.friendly === true };
  if ('events' in m) out.events = cleanEvents(m.events);
  if ('goals' in m) out.goals = cleanGoals(m.goals);
  if ('lineup' in m) out.lineup = cleanLineup(m.lineup);
  if ('players' in m) out.players = cleanPlayers(m.players);
  if ('format' in m) out.format = cleanFormat(m.format);
  if (m.fixture) out.fixture = m.fixture.date ? { date: str(m.fixture.date), opponent: str(m.fixture.opponent) } : null;
  return out;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

function endPeriod(s, at) {
  const atMs = elapsedMs(s, at);
  const e = { id: `end-${s.period}`, type: 'period_end', period: s.period, atMs };
  if (Number.isFinite(at)) e.wall = at;
  s.events.push(e);
  s.clock = { running: false, startedAt: null, accMs: 0 };
  s.period += 1;
  s.status = s.period >= s.format.length ? 'fulltime' : 'break';
}

// Applies one operation. Unknown or out-of-place operations return the state
// unchanged rather than throwing: a queued action that a newer server state
// has made meaningless (a second "start" for a period already started from
// another phone) must fall away quietly, not wedge the queue.
export function reduce(state, op) {
  const s = clone(state);
  switch (op.t) {
    case 'meta':
      if (s.status !== 'setup') return state;
      for (const k of ['opponent', 'home', 'round', 'date']) if (k in op.patch) s[k] = op.patch[k];
      if ('format' in op.patch) s.format = cleanFormat(op.patch.format);
      if ('size' in op.patch) s.size = cleanSize(op.patch.size);
      if ('formation' in op.patch || 'size' in op.patch) s.formation = cleanFormation(s.size, op.patch.formation ?? s.formation);
      return s;
    // Any time until the match is closed: the stream often starts late.
    case 'stream':
      if (s.status === 'ended') return state;
      s.stream = cleanStream(op.url);
      return s;
    case 'lineup':
      if (s.status !== 'setup') return state;
      s.lineup = op.lineup.filter((l) => s.players.some((p) => p.id === l.pid)).map((l) => ({ pid: l.pid, pos: l.pos || '' }));
      return s;
    case 'start':
      if (!(s.status === 'setup' || s.status === 'break')) return state;
      // The match is dated by its kick-off, not by the schedule: fixtures
      // move, and a match started from a later fixture happened today.
      if (s.status === 'setup' && op.at) s.date = israelDate(op.at);
      s.status = 'running';
      s.clock = { running: true, startedAt: op.at, accMs: 0 };
      // The real time of the whistle, kept for whoever runs the match: a clock
      // started late is estimated from it afterwards.
      s.events.push({ id: `start-${s.period}`, type: 'period_start', period: s.period, atMs: 0, ...(Number.isFinite(op.at) ? { wall: op.at } : {}) });
      return s;
    case 'pause':
      if (s.status !== 'running' || !s.clock.running) return state;
      s.clock = { running: false, startedAt: null, accMs: elapsedMs(s, op.at) };
      return s;
    case 'resume':
      if (s.status !== 'running' || s.clock.running) return state;
      s.clock = { running: true, startedAt: op.at, accMs: s.clock.accMs };
      return s;
    case 'adjust': {
      if (s.status !== 'running') return state;
      const now = elapsedMs(s, op.at);
      const target = Math.max(0, now + op.ms);
      // Each correction, with the real time it was made: the record next to
      // the whistles that says how the clock got where it is.
      if (target !== now) s.adjusts = [...(s.adjusts || []), { period: s.period, wall: op.at, ms: target - now }].slice(-40);
      s.clock = s.clock.running
        ? { running: true, startedAt: op.at, accMs: target }
        : { running: false, startedAt: null, accMs: target };
      return s;
    }
    case 'end':
      if (s.status !== 'running' || s.period !== op.period) return state;
      endPeriod(s, op.at);
      return s;
    case 'goal':
    case 'miss':
    case 'sub': {
      if (s.events.some((e) => e.id === op.id)) return state;
      if (!['running', 'break', 'fulltime'].includes(s.status)) return state;
      const e = { id: op.id, type: op.t, period: op.period, atMs: op.atMs };
      if (op.atStart) e.atStart = true;
      if (op.t === 'goal') {
        e.side = op.side === 'them' ? 'them' : 'us';
        if (e.side === 'us') { e.scorer = op.og ? null : op.scorer || null; e.assist = op.og || op.pen ? null : op.assist || null; }
        // A penalty goal, and (ours only) an own goal by the opponent: no
        // scorer of ours, and credited to no one.
        if (op.pen) e.pen = true;
        if (op.og && e.side === 'us') e.og = true;
      } else if (op.t === 'miss') {
        // A penalty that did not go in (missed or saved): shown, never scored.
        e.side = op.side === 'them' ? 'them' : 'us';
        if (e.side === 'us') e.scorer = op.scorer || null;
      } else {
        if (!op.out || !op.in || op.out === op.in) return state;
        e.out = op.out; e.in = op.in; e.pos = op.pos || '';
      }
      s.events.push(e);
      return s;
    }
    // Another formation during the match (or the same one, players moved):
    // no one comes on or goes off, only positions change from this minute.
    // `moves` is where every player on the field stands after it.
    case 'shape': {
      if (s.events.some((e) => e.id === op.id)) return state;
      if (!['running', 'break'].includes(s.status)) return state;
      const moves = (op.moves || []).filter((m) => m && m.pid).map(cleanMove);
      if (!moves.length) return state;
      const e = { id: op.id, type: 'shape', period: op.period, atMs: op.atMs, formation: op.formation || '', moves };
      if (op.atStart) e.atStart = true;
      s.events.push(e);
      return s;
    }
    case 'edit': {
      const e = s.events.find((x) => x.id === op.id);
      if (!e || !EDITABLE.includes(e.type)) return state;
      // A sub entered with the wrong player is corrected in place: the
      // minutes, the pitch and the timeline are computed from the events, so
      // the corrected sub counts as if it had been entered that way.
      if (e.type === 'sub' && ('in' in op.patch || 'out' in op.patch)) {
        const inn = 'in' in op.patch ? op.patch.in : e.in, out = 'out' in op.patch ? op.patch.out : e.out;
        if (!inn || !out || inn === out) return state;
        e.in = inn; e.out = out;
      }
      for (const k of ['scorer', 'assist', 'atMs', 'period', 'atStart', 'pos', 'og']) if (k in op.patch) e[k] = op.patch[k];
      if (e.atStart === false) delete e.atStart;
      if (!e.og) delete e.og;
      else { e.scorer = null; e.assist = null; }
      return s;
    }
    case 'del':
      s.events = s.events.filter((e) => e.id !== op.id || !EDITABLE.includes(e.type));
      return s;
    case 'finish':
      if (s.status === 'running') endPeriod(s, op.at);
      if (!['break', 'fulltime'].includes(s.status)) return state;
      s.status = 'ended';
      return s;
    case 'reopen':
      // A mistaken "finish" is recoverable; the result is re-saved on the
      // next finish, replacing the earlier one (the bridge keys it by id).
      if (s.status !== 'ended') return state;
      s.status = s.period >= s.format.length ? 'fulltime' : 'break';
      return s;
    default:
      return state;
  }
}

/* ── Derived ───────────────────────────────────────────────────────────── */

const order = (a, b) => a.period - b.period || a.atMs - b.atMs;

export const playerById = (state, id) => state.players.find((p) => p.id === id) || null;

export function score(state) {
  let us = 0, them = 0;
  for (const e of state.events) if (e.type === 'goal') (e.side === 'them' ? them++ : us++);
  return { us, them };
}

// Who is on the field now, and where: the starting lineup with every
// substitution and formation change applied in match order. A sub keeps the
// slot's position unless it names its own; a formation change moves the
// players it names who are still on.
// A sub takes effect only if the one going off is on the field and the one
// coming on is not. A sub bringing on a player already there (its incoming
// player corrected to one a later sub brings on, or its minute moved past
// another sub) took the one going off away and put nobody in his place: a
// player vanished from the pitch mid-match (the owner). Such a sub is left
// out, everywhere a match is replayed, and the bridge does the same.
export const takes = (field, e) => !!e.in && field.has(e.out) && !field.has(e.in);

export function onField(state) {
  const field = new Map(state.lineup.map((l) => [l.pid, { pos: l.pos }]));
  const changes = state.events.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'sub' || e.type === 'shape')
    .sort((a, b) => order(a.e, b.e) || a.i - b.i);
  for (const { e } of changes) {
    if (e.type === 'shape') {
      for (const m of e.moves || []) if (field.has(m.pid)) field.set(m.pid, { pos: m.pos, ord: m.ord });
      continue;
    }
    if (!takes(field, e)) continue;
    // Into the same slot: the same side of a shared spot too.
    const was = field.get(e.out);
    field.delete(e.out);
    field.set(e.in, e.pos && e.pos !== was.pos ? { pos: e.pos } : was);
  }
  return [...field].map(([pid, s]) => ({ pid, pos: s.pos, ...(s.ord == null ? {} : { ord: s.ord }) }));
}

// Who was on the field just before an event: the players a sub could have
// taken off, when it is corrected.
export function onFieldBefore(state, id) {
  const i = state.events.findIndex((e) => e.id === id);
  if (i < 0) return onField(state);
  const ev = state.events[i];
  const events = state.events.filter((e, j) => j !== i && (order(e, ev) < 0 || (order(e, ev) === 0 && j < i)));
  return onField({ ...state, events });
}

// The formation on the field now: the last change during the match, else
// the one the match started in.
export function formationNow(state) {
  const shapes = state.events.filter((e) => e.type === 'shape' && e.formation).sort(order);
  return shapes.length ? shapes[shapes.length - 1].formation : formationOfState(state).id;
}

export function bench(state) {
  const on = new Set(onField(state).map((f) => f.pid));
  return state.players.filter((p) => !on.has(p.id));
}

// Newest first, for the timeline.
export function timeline(state) {
  return state.events.map((e, i) => ({ e, i }))
    .sort((a, b) => order(b.e, a.e) || b.i - a.i)
    .map(({ e }) => e);
}

// Minutes each player spent on the field, from the lineup, the subs and how
// long each period actually ran (including stoppage). Periods that never
// started count as zero; a period still running counts up to `now`.
export function minutesPlayed(state, now = null) {
  const lengths = state.format.map((_, p) => {
    const end = state.events.find((e) => e.type === 'period_end' && e.period === p);
    if (end) return end.atMs;
    if (state.status === 'running' && state.period === p && now != null) return elapsedMs(state, now);
    return 0;
  });
  const ms = new Map();
  const field = new Map(state.lineup.map((l) => [l.pid, l.pos]));
  const subs = state.events.filter((e) => e.type === 'sub').sort(order);
  let k = 0;
  for (let p = 0; p < state.format.length; p++) {
    const L = lengths[p];
    let cursor = 0;
    // Subs recorded against an earlier period that never got an end time
    // still have to be applied before this one is counted.
    while (k < subs.length && subs[k].period < p) apply(subs[k++]);
    while (k < subs.length && subs[k].period === p) {
      const at = Math.min(Math.max(subs[k].atMs, 0), L);
      credit(at - cursor);
      cursor = at;
      apply(subs[k++]);
    }
    credit(L - cursor);
  }
  const out = {};
  for (const [pid, v] of ms) out[pid] = Math.round(v / 60000);
  return out;

  function credit(d) { if (d > 0) for (const pid of field.keys()) ms.set(pid, (ms.get(pid) || 0) + d); }
  function apply(e) {
    if (!takes(field, e)) return;
    const pos = e.pos || field.get(e.out);
    field.delete(e.out);
    field.set(e.in, pos);
  }
}

// Where each player of a finished match played, in the order he first stood
// there: the lineup, subs and formation changes walked like minutesPlayed. A
// position held for less than `minMs` is left out (a formation change undone
// at once, a swap for the last minute — the owner's pick). Under a minute is
// the same rule, and the case it was asked for again: a substitute inherits
// the player he replaced, then within a minute is moved to where he actually
// plays — that inherited spell is not a position on his card, as long as he
// held another one longer. A player who held none that long keeps the one he
// held longest, so a short cameo is still a position and not a missed match.
// Only the names leave here, never the time: a player's card must not tell
// how long he played. The bridge walks the same way (positionsPlayed_), for
// the player's own phone.
export const POS_MIN_MS = 5 * 60000;
export function positionsPlayed(state, minMs = POS_MIN_MS) {
  const out = {};
  for (const [pid, m] of positionTimes(state)) {
    const all = [...m];
    const long = all.filter(([, ms]) => ms >= minMs).map(([pos]) => pos);
    out[pid] = long.length ? long : [all.reduce((a, b) => (b[1] > a[1] ? b : a))[0]];
  }
  return out;
}

// The one position each player held longest in a match — a cell of the
// coach's minutes map. Coach and manager only: they see minutes anyway.
export function mainPositions(state) {
  const out = {};
  for (const [pid, m] of positionTimes(state)) out[pid] = [...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return out;
}

// pid → Map(position → ms held), walking lineup, subs and formation changes.
function positionTimes(state) {
  const format = state.format || [];
  const events = state.events || [];
  const lengths = format.map((_, p) => {
    const end = events.find((e) => e.type === 'period_end' && e.period === p);
    return end ? end.atMs : 0;
  });
  const held = new Map();
  const field = new Map();
  const stand = (pid, pos) => {
    if (!pid || !pos) return;
    field.set(pid, pos);
    const m = held.get(pid) || held.set(pid, new Map()).get(pid);
    if (!m.has(pos)) m.set(pos, 0);
  };
  for (const l of state.lineup || []) stand(l.pid, l.pos);
  const changes = events.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'sub' || e.type === 'shape')
    .sort((a, b) => order(a.e, b.e) || a.i - b.i).map(({ e }) => e);
  let k = 0;
  for (let p = 0; p < format.length; p++) {
    const L = lengths[p];
    let cursor = 0;
    while (k < changes.length && changes[k].period < p) apply(changes[k++]);
    while (k < changes.length && changes[k].period === p) {
      const at = Math.min(Math.max(changes[k].atMs, 0), L);
      credit(at - cursor);
      cursor = at;
      apply(changes[k++]);
    }
    credit(L - cursor);
  }
  while (k < changes.length) apply(changes[k++]);
  return held;

  function credit(d) {
    if (d > 0) for (const [pid, pos] of field) held.get(pid).set(pos, held.get(pid).get(pos) + d);
  }
  function apply(e) {
    if (e.type === 'shape') {
      for (const m of e.moves || []) if (field.has(m.pid)) stand(m.pid, m.pos);
      return;
    }
    if (!takes(field, e)) return;
    const pos = e.pos || field.get(e.out);
    field.delete(e.out);
    stand(e.in, pos);
  }
}

// The event's place on the clock when it is entered: "now" while a period
// runs, or the start of the next period during a break — which is what the
// "period start" option means for a change made at the interval.
export function stampNow(state, now) {
  if (state.status === 'running') return { period: state.period, atMs: elapsedMs(state, now) };
  if (state.status === 'break') return { period: state.period, atMs: 0, atStart: true };
  const last = state.format.length - 1;
  return { period: last, atMs: state.format[last] * 60000 };
}

// A substitution or a change of positions made now. Never before one already
// recorded in this period: after the clock is corrected back, a change
// stamped by the clock alone was replayed first and the older one undid it —
// two players swapped, and nothing moved.
export function squadStamp(state, now) {
  const stamp = stampNow(state, now);
  if (state.status !== 'running') return stamp;
  const last = state.events.filter((e) => (e.type === 'sub' || e.type === 'shape') && e.period === stamp.period)
    .reduce((ms, e) => Math.max(ms, e.atMs), 0);
  return { ...stamp, atMs: Math.max(stamp.atMs, last) };
}
