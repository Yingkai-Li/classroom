// The rules of every question type, with no page or database code, so it can be tested on its own.
//
// choice  options[], multi, answer[]        value: [index, ...]
// number  min, max, whole, unit, score      value: number
//         score: 'none' | 'fraction' (closest to fraction x average) | 'exact' (closest to answer)
// text                                      value: string
// game    actions[], colActions[], payoffs[], rounds, match     value: index
//         payoffs: one string per row, "10,10 | 2,12" = (row player, column player) for each column

export const TYPES = { choice: 'Poll', number: 'Number', text: 'Short answer', game: 'Two-player game' };

const round2 = x => Math.round(x * 100) / 100;
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function parsePayoffs(rows) {
  return rows.map(r => r.split('|').map(c => c.split(',').map(x => x.trim() === '' ? NaN : Number(x))));
}
export const colActionsOf = a => a.colActions?.length ? a.colActions : a.actions;

// A game is symmetric when both players see the same table. Otherwise students get a role.
export function isSymmetric(a) {
  const M = parsePayoffs(a.payoffs);
  if (a.colActions?.length && a.colActions.join('\n') !== a.actions.join('\n')) return false;
  return M.every((row, i) => row.length === M.length && row.every(([x, y], j) => M[j][i][0] === y && M[j][i][1] === x));
}

export function check(a) {
  if (!a.title?.trim()) return 'Give the question a title.';
  if (a.type === 'choice' && a.options.length < 2) return 'Add at least two options.';
  if (a.type === 'choice' && a.options.length > 12) return 'Use at most 12 options.';
  if (a.type === 'number') {
    if (a.min != null && a.max != null && a.min >= a.max) return 'The smallest answer must be below the largest.';
    if (a.score === 'fraction' && !(a.fraction > 0)) return 'Enter the fraction of the average, for example 0.6667.';
    if (a.score === 'exact' && a.answer == null) return 'Enter the correct number.';
  }
  if (a.type === 'game') {
    const n = colActionsOf(a).length;
    if (a.actions.length < 2 || n < 2) return 'Each player needs at least two actions.';
    const M = parsePayoffs(a.payoffs);
    if (M.length !== a.actions.length || M.some(r => r.length !== n || r.some(c => c.length !== 2 || c.some(x => !Number.isFinite(x)))))
      return 'Fill every cell of the payoff table with two numbers, such as 10, 2.';
  }
  return null;
}

// What phones are allowed to see: everything except the correct answer.
export function publicView(a) {
  const { answer, group, ...v } = a;
  if (a.type === 'game') v.symmetric = isSymmetric(a);
  return v;
}

// Turns raw text from the number box into a value, or says what is wrong.
export function readNumber(v, raw) {
  const s = String(raw).trim().replace(/,/g, '');
  const x = Number(s);
  if (!s || !Number.isFinite(x)) return { error: 'Enter a number.' };
  if (v.whole && !Number.isInteger(x)) return { error: 'Enter a whole number.' };
  if (v.min != null && x < v.min || v.max != null && x > v.max)
    return { error: v.min != null && v.max != null ? `Enter a number from ${v.min} to ${v.max}.` : v.min != null ? `Enter ${v.min} or more.` : `Enter ${v.max} or less.` };
  return { value: x };
}

// Phones could send anything, so drop answers that do not fit the question.
export function validResponse(a, r) {
  const v = r.value;
  const idx = n => Number.isInteger(v) && v >= 0 && v < n;
  if (a.type === 'choice') return Array.isArray(v) && v.length > 0 && (a.multi || v.length === 1) && new Set(v).size === v.length && v.every(i => Number.isInteger(i) && i >= 0 && i < a.options.length);
  if (a.type === 'number') return typeof v === 'number' && !readNumber(a, v).error;
  if (a.type === 'text') return typeof v === 'string' && v.trim().length > 0;
  return idx(Math.max(a.actions.length, colActionsOf(a).length));
}

// Scores one round. `state` is carried between rounds; `alias` turns a phone id into its made-up name.
// Returns { result, state, priv }: result goes to every phone, priv[pid] only to that phone.
export function scoreRound(a, roundNo, responses, state = {}, alias = p => p, rng = Math.random) {
  const rs = responses.filter(r => validResponse(a, r));
  const n = rs.length;
  let result = { n }, priv = {};
  state = structuredClone(state);
  state.results ??= {};

  if (a.type === 'choice') {
    result.counts = a.options.map((_, i) => rs.filter(r => r.value.includes(i)).length);
    if (a.answer?.length) result.answer = a.answer;
  }

  if (a.type === 'number' && n) {
    const xs = rs.map(r => r.value);
    result.mean = round2(mean(xs));
    result.median = round2(median(xs));
    if (a.score === 'fraction' || a.score === 'exact') {
      const target = a.score === 'fraction' ? a.fraction * mean(xs) : a.answer;
      const gap = Math.min(...xs.map(x => Math.abs(x - target)));
      const won = rs.filter(r => Math.abs(Math.abs(r.value - target) - gap) < 1e-9);
      result.target = round2(target);
      result.winning = [...new Set(won.map(r => r.value))];
      result.winners = won.slice(0, 5).map(r => alias(r.pid));
      result.winnerCount = won.length;
    }
  }

  if (a.type === 'game') ({ result, priv, state } = scoreGame(a, roundNo, rs, state, alias, rng));

  state.results[roundNo] = result;
  return { result, state, priv };
}

const shuffle = (xs, rng) => { xs = [...xs]; for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };

// Fallback role for a phone that joined after roles were handed out.
export const defaultRole = pid => pid.charCodeAt(0) % 2;

export function dealRoles(pids, rng = Math.random) {
  return Object.fromEntries(shuffle(pids, rng).map((p, i) => [p, i % 2]));
}

function scoreGame(a, roundNo, rs, state, alias, rng) {
  const M = parsePayoffs(a.payoffs), sym = isSymmetric(a);
  const cols = colActionsOf(a);
  state.partners ??= {}; state.roles ??= {}; state.last ??= {}; state.totals ??= {}; state.log ??= {};
  const role = p => sym ? 0 : (state.roles[p] ??= defaultRole(p));
  rs = rs.filter(r => r.value < (role(r.pid) ? cols : a.actions).length);
  const move = Object.fromEntries(rs.map(r => [r.pid, r.value]));
  const here = Object.keys(move);

  if (a.match === 'random') state.partners = {};
  const P = state.partners;
  const fresh = shuffle(here.filter(p => !P[p]), rng);
  const pick = xs => xs[Math.floor(rng() * xs.length)];
  // Whoever is left over plays against a copy of someone else's move. That person's score is unaffected.
  if (sym) {
    while (fresh.length > 1) { const p = fresh.pop(), q = fresh.pop(); P[p] = q; P[q] = p; }
    const others = here.filter(p => p !== fresh[0]);
    if (fresh.length && others.length) P[fresh[0]] = pick(others);
  } else {
    const side = [fresh.filter(p => !role(p)), fresh.filter(p => role(p))];
    while (side[0].length && side[1].length) { const p = side[0].pop(), q = side[1].pop(); P[p] = q; P[q] = p; }
    for (const p of [...side[0], ...side[1]]) {
      const others = here.filter(q => role(q) !== role(p));
      if (others.length) P[p] = pick(others);
    }
  }

  const log = {}, cells = a.actions.map(() => cols.map(() => 0)), pays = [];
  for (const p of here) {
    const q = P[p];
    const theirs = q == null ? undefined : move[q] ?? state.last[q];
    if (theirs === undefined) { log[p] = { me: move[p], opp: null, pay: null }; continue; }
    const real = move[q] !== undefined && P[q] === p;
    const pay = role(p) ? M[theirs][move[p]][1] : M[move[p]][theirs][0];
    log[p] = { me: move[p], opp: theirs, pay, ...(real ? {} : { copy: true }) };
    state.totals[p] = round2((state.totals[p] ?? 0) + pay);
    pays.push(pay);
    if (real && (sym ? p < q : !role(p))) cells[move[p]][theirs]++;
  }
  Object.assign(state.last, move);
  state.log[roundNo] = log;

  const share = (r, k) => { const xs = here.filter(p => role(p) === r); return Array.from({ length: k }, (_, i) => xs.filter(p => move[p] === i).length); };
  const ranked = Object.entries(state.totals).sort((x, y) => y[1] - x[1]);
  const result = {
    n: here.length,
    counts: share(0, a.actions.length),
    ...(sym ? {} : { colCounts: share(1, cols.length) }),
    cells, pairs: cells.flat().reduce((x, y) => x + y, 0),
    meanPay: pays.length ? round2(mean(pays)) : null,
    top: ranked.slice(0, 5).map(([p, t]) => [alias(p), t]),
  };

  const priv = {};
  for (const p of Object.keys(state.totals).concat(here.filter(p => !(p in state.totals)))) {
    const history = Object.entries(state.log).filter(([, l]) => l[p]).map(([r, l]) => ({ r: +r, ...l[p] }));
    priv[p] = { round: roundNo, role: role(p), total: state.totals[p] ?? 0, history };
  }
  return { result, priv, state };
}

// ---------- names and codes ----------

const ADJ = 'Amber Bold Brave Breezy Bright Calm Clever Cosmic Curious Daring Eager Fancy Gentle Golden Happy Honest Humble Jolly Kind Lively Lucky Merry Mighty Neat Nimble Patient Polite Proud Quick Quiet Rapid Silver Sleepy Smooth Steady Sunny Swift Tidy Warm Witty'.split(' ');
const ANI = 'Badger Bear Beaver Bison Camel Crane Deer Dolphin Eagle Falcon Finch Fox Gecko Goose Hare Hawk Heron Hornbill Ibis Koala Lemur Lynx Magpie Mole Moose Myna Newt Orca Otter Owl Panda Pangolin Puffin Quail Robin Seal Stork Tapir Tiger Turtle'.split(' ');

export function newPlayer() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const b = crypto.getRandomValues(new Uint32Array(25));
  const pid = Array.from(b.slice(0, 22), x => A[x % 62]).join('');
  return { pid, alias: `${ADJ[b[22] % ADJ.length]} ${ANI[b[23] % ANI.length]} ${10 + b[24] % 90}` };
}

export const roomCode = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);

// ---------- CSV ----------

// Spreadsheets run text that starts with = + - or @ as a formula, so student text gets a leading '.
const cell = v => {
  if (v == null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(room, runs, responses, alias) {
  const head = ['course', 'lecture', 'question', 'type', 'started', 'round', 'participant', 'answer', 'opponent_answer', 'payoff', 'opponent_was_copy', 'submitted'];
  const lines = [head];
  const time = ms => ms ? new Date(ms).toISOString() : '';
  for (const run of runs) {
    const a = JSON.parse(run.activity), st = JSON.parse(run.state || '{}');
    const mine = responses.filter(r => r.run === run.id && validResponse(a, r))
      .sort((x, y) => x.round - y.round || alias(x.pid).localeCompare(alias(y.pid)));
    for (const r of mine) {
      const g = st.log?.[r.round]?.[r.pid];
      const col = a.type === 'game' && !isSymmetric(a) && (st.roles?.[r.pid] ?? defaultRole(r.pid));
      const label = (i, c) => (c ? colActionsOf(a) : a.actions)[i];
      const ans = a.type === 'choice' ? r.value.map(i => a.options[i]).join('; ') : a.type === 'game' ? label(r.value, col) : r.value;
      const other = g?.opp == null ? '' : label(g.opp, !isSymmetric(a) && !col);
      lines.push([room, a.group, a.title, TYPES[a.type], time(run.started), r.round, alias(r.pid), ans, other, g?.pay, g ? (g.copy ? 'yes' : 'no') : '', time(r.at)]);
    }
  }
  return lines.map(l => l.map(cell).join(',')).join('\r\n');
}
