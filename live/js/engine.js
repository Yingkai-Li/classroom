// The rules of every question type, with no page or database code, so it can be tested on its own.
//
// choice  options[], multi, answer[]        value: [index, ...]
// number  min, max, whole, unit, score      value: number
//         score: 'none' | 'fraction' (closest to fraction x average) | 'exact' (closest to answer)
// text                                      value: string
// game    actions[], colActions[], payoffs[], rounds, match     value: index
//         payoffs: one string per row, "10,10 | 2,12" = (row player, column player) for each column
// set     items[] (polls, numbers, texts)   value: ['[0,2]', '21', '', ...]
//         Each answer is stored as JSON text, '' if skipped. Reaching the last item means finished.
// bandit  rounds, arms[], order, seed      value: '0213...', the machines played, in order
//         arm: { name, kind: 'range', lo, hi, mean } (no mean: every value equally likely) or { name, kind: 'gamble', prize, chance }, and seq[],
//         the payoffs of its 1st, 2nd, 3rd... try. Everyone gets the same seq, so luck is the same for all.

export const TYPES = { choice: 'Poll', number: 'Number', text: 'Short answer', game: 'Two-player game', set: 'Question set', bandit: 'Bandit game' };
export const NOT_IN_SETS = ['game', 'set', 'bandit'];
export const MAX_ITEMS = 12; // the database rules accept lists of up to 12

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

export const itemText = it => it.prompt || it.title;

export function check(a) {
  if (a.type === 'set') {
    if (!a.title?.trim()) return 'Give the set a title.';
    if (!a.items?.length) return 'Add at least one question to the set.';
    if (a.items.length > MAX_ITEMS) return `Use at most ${MAX_ITEMS} questions in a set.`;
    for (const [i, it] of a.items.entries()) {
      const bad = check({ ...it, title: itemText(it) });
      if (bad) return `Question ${i + 1}: ${bad}`;
    }
    return null;
  }
  if (!a.title?.trim()) return 'Give the question a title.';
  if (a.type === 'bandit') return checkBandit(a);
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
  if (a.type === 'bandit') {
    const { type, title, prompt, rounds } = a;
    return { type, title, prompt, rounds, n: a.arms.length, code: hide(a.arms.map(x => x.seq)) };
  }
  if (a.type === 'game') v.symmetric = isSymmetric(a);
  if (a.type === 'set') v.items = a.items.map(publicView);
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
  if (a.type === 'bandit') return typeof v === 'string' && v.length > 0 && v.length <= a.rounds && [...v].every(c => c >= '0' && +c < a.arms.length);
  if (a.type === 'set') return Array.isArray(v) && v.length > 0 && v.length <= a.items.length && setAnswers(a, v).some(x => x !== null);
  return idx(Math.max(a.actions.length, colActionsOf(a).length));
}

// The answers in one student's set, null where skipped, not reached or not valid.
export function setAnswers(a, value) {
  return a.items.map((it, i) => {
    if (typeof value?.[i] !== 'string' || !value[i]) return null;
    try { const x = JSON.parse(value[i]); return validResponse(it, { value: x }) ? x : null; } catch { return null; }
  });
}

// true, false, or null when the question has no correct answer. Decimals may be off by rounding.
export function isCorrect(a, value) {
  if (a.type === 'choice' && a.answer?.length) return value != null && value.length === a.answer.length && value.every(i => a.answer.includes(i));
  if (a.type === 'number' && a.score === 'exact') return value != null && Math.abs(value - a.answer) < (a.whole ? 1e-9 : 0.005);
  return null;
}
export const gradedCount = a => a.items.filter(it => isCorrect(it, null) !== null).length;
export const setScore = (a, value) => setAnswers(a, value).filter((x, i) => isCorrect(a.items[i], x)).length;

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

  if (a.type === 'number' && a.score === 'exact') result.answer = a.answer;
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

  if (a.type === 'set') {
    result.finished = rs.filter(r => r.value.length === a.items.length).length;
    result.items = a.items.map((it, i) => scoreRound(it, 1, rs.map(r => ({ pid: r.pid, value: setAnswers(a, r.value)[i] })), {}, alias).result);
    result.graded = gradedCount(a);
  }

  if (a.type === 'bandit' && n) Object.assign(result, scoreBandit(a, rs, alias));

  if (a.type === 'game') ({ result, priv, state } = scoreGame(a, roundNo, rs, state, alias, rng));

  state.results[roundNo] = result;
  return { result, state, priv };
}

// ---------- bandit game ----------

export const MAX_ARMS = 6;
const lowHigh = m => m.kind === 'range' ? [m.lo, m.hi] : [0, m.prize];
export const armMean = m => m.seq.reduce((x, y) => x + y, 0) / m.seq.length;
const topOf = a => Math.max(...a.arms.map(m => lowHigh(m)[1]));
export const bestArm = a => a.arms.map(armMean).reduce((b, x, i, xs) => x > xs[b] ? i : b, 0);
export const describeArm = m => m.kind === 'range' ? (m.lo === m.hi ? `always ${m.lo}` : `${m.lo} to ${m.hi}` + (m.mean == null || 2 * m.mean === m.lo + m.hi ? '' : `, more often ${2 * m.mean > m.lo + m.hi ? 'high' : 'low'}`)) : `${m.prize} in ${m.seq.filter(Boolean).length} of ${m.seq.length} tries, otherwise 0`;

function checkBandit(a) {
  if (!(a.rounds >= 5 && a.rounds <= 100)) return 'Use from 5 to 100 tries.';
  if (a.arms.length < 2) return 'Add at least two machines.';
  const whole = x => Number.isInteger(x) && x >= 0 && x <= 1000;
  for (const [i, m] of a.arms.entries()) {
    if (m.kind === 'range' && !(whole(m.lo) && whole(m.hi) && m.lo <= m.hi)) return `Machine ${i + 1}: enter two whole numbers from 0 to 1000, the smaller one first.`;
    if (m.kind === 'range' && m.mean != null && !(m.mean > m.lo && m.mean < m.hi)) return `Machine ${i + 1}: the average must lie between the lowest and highest points.`;
    if (m.kind === 'gamble' && !(whole(m.prize) && m.prize > 0 && m.chance >= 0 && m.chance <= 100)) return `Machine ${i + 1}: enter a whole-number prize and a chance from 0 to 100.`;
    if (a.order === 'iid' && m.start?.length) {
      if (m.start.length > a.rounds - FIX) return `Machine ${i + 1}: set at most ${a.rounds - FIX} first tries.`;
      const ok = chances(m).vals, bad = m.start.find(x => !ok.includes(x));
      if (bad !== undefined) return `Machine ${i + 1}: ${Number.isFinite(bad) ? bad : 'one of the first tries'} is not something it can pay.`;
    }
    if (m.seq?.length !== a.rounds) return a.order === 'iid' && m.seq ? `Machine ${i + 1}: the first tries are too far from its average to be balanced later.` : 'Draw the sequence again.';
  }
  return null;
}

export function seeded(seed) { // mulberry32
  let s = seed >>> 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const hash = s => [...s].reduce((x, c) => Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

// A range whose chances rise (or fall) steadily, so that its average is m.mean. The list has that average exactly,
// up to rounding to a whole number of points.
// The possible payoffs of a machine and the chance of each.
function chances(m) {
  if (m.kind === 'gamble') return { vals: [0, m.prize], probs: [1 - m.chance / 100, m.chance / 100] };
  const vals = Array.from({ length: m.hi - m.lo + 1 }, (_, i) => m.lo + i);
  return { vals, probs: m.mean != null ? tilt(m, vals) : vals.map(() => 1 / vals.length) };
}
function tilt(m, vals) {
  const probs = q => { const w = vals.map(v => Math.exp(q * (v - (q > 0 ? m.hi : m.lo)))), s = w.reduce((x, y) => x + y, 0); return w.map(x => x / s); };
  const avg = q => probs(q).reduce((s, p, i) => s + p * vals[i], 0);
  let a = -20, b = 20;
  for (let i = 0; i < 100; i++) { const c = (a + b) / 2; avg(c) < m.mean ? a = c : b = c; }
  return probs((a + b) / 2);
}
function tilted(m, rounds) {
  const { vals, probs } = chances(m);
  const want = probs.map(p => p * rounds), n = want.map(Math.floor);
  const spare = want.map((x, i) => [x - n[i], i]).sort((x, y) => y[0] - x[0]);
  for (let i = 0, left = rounds - n.reduce((x, y) => x + y, 0); i < left; i++) n[spare[i][1]]++;
  // Move single results one step up or down until the total is right, always where it hurts the shape least.
  let gap = Math.round(m.mean * rounds) - n.reduce((s, k, i) => s + k * vals[i], 0);
  while (gap) {
    const d = Math.sign(gap);
    let best = -1, bs = -Infinity;
    n.forEach((k, i) => { if (!k || i + d < 0 || i + d >= n.length) return; const score = k - want[i] + want[i + d] - n[i + d]; if (score > bs) { bs = score; best = i; } });
    n[best]--; n[best + d]++; gap -= d;
  }
  return n.flatMap((k, i) => Array(k).fill(vals[i]));
}

// Each machine pays its true share of every result, in random order.
function fillArm(m, rounds, rng) {
  let xs;
  if (m.kind === 'gamble') { const k = Math.round(rounds * m.chance / 100); xs = Array.from({ length: rounds }, (_, i) => i < k ? m.prize : 0); }
  else if (m.mean != null) xs = tilted(m, rounds);
  else {
    const vals = Array.from({ length: m.hi - m.lo + 1 }, (_, i) => m.lo + i), whole = Math.floor(rounds / vals.length);
    xs = Array.from({ length: whole }, () => vals).flat();
    // Leftover places are spread evenly and in mirrored pairs, so the average stays right.
    const k = rounds - xs.length, last = vals.length - 1;
    for (let i = 0; i < k; i++) {
      const j = Math.min(i, k - 1 - i), at = Math.floor((j + .5) * vals.length / k - .5 + 1e-9);
      xs.push(vals[i === j ? at : last - at]);
    }
  }
  return shuffle(xs, rng);
}

// order 'iid': the tries set by hand, then independent draws, then two tries that bring the average back to its
// true value. Two tries can only correct a small drift, so the independent part is drawn again until they can.
const FIX = 2;
function drawIid(m, rounds, rng) {
  const { vals, probs } = chances(m), start = m.start ?? [], sum = xs => xs.reduce((x, y) => x + y, 0);
  const goal = m.kind === 'gamble' ? m.prize * Math.round(rounds * m.chance / 100) : Math.round(rounds * vals.reduce((s, v, i) => s + v * probs[i], 0));
  const one = () => { let u = rng(), i = 0; while (i < vals.length - 1 && (u -= probs[i]) >= 0) i++; return vals[i]; };
  for (let k = 0; k < 20000; k++) {
    const xs = [...start, ...Array.from({ length: rounds - FIX - start.length }, one)], left = goal - sum(xs);
    const ends = vals.filter(v => vals.includes(left - v));
    if (ends.length) { const v = ends[Math.floor(rng() * ends.length)]; return [...xs, v, left - v]; }
  }
  return null; // the tries set by hand are too far from the average
}

// order 'slow': the best machine pays its lowest amount first while another pays more, so it looks bad at the start.
export function drawSequences(a) {
  const rng = seeded(a.seed);
  if (a.order === 'iid') return a.arms.map(m => ({ ...m, seq: drawIid(m, a.rounds, rng) ?? [] }));
  for (let tries = 0; ; tries++) {
    const arms = a.arms.map(m => ({ ...m, seq: fillArm(m, a.rounds, rng) }));
    if (a.order !== 'slow' || tries > 500) return arms;
    const b = bestArm({ arms }), first = arms[b].seq[0];
    const early = k => arms.every(m => { const [lo, hi] = lowHigh(m); return Math.abs(armMean({ seq: m.seq.slice(0, k) }) - armMean(m)) <= .1001 * Math.max(hi - lo, topOf(a)); });
    if (first === Math.min(...arms[b].seq) && arms.some((m, i) => i !== b && m.seq[0] > first) && (a.rounds < 20 || early(10))) return arms;
  }
}
export const armsKey = a => JSON.stringify([a.rounds, a.order, a.seed, a.arms.map(m => [...(m.kind === 'range' ? ['range', m.lo, m.hi, m.mean ?? null] : ['gamble', m.prize, m.chance]), a.order === 'iid' ? m.start ?? [] : []])]);

// Phones pay out instantly, so they must hold the sequence. This only stops it from being read at a glance.
const hide = seqs => btoa(JSON.stringify(seqs).split('').reverse().map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ (i % 13 + 1))).join(''));
export const unhide = code => JSON.parse(atob(code).split('').map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ (i % 13 + 1))).reverse().join(''));

// Starter games sit in a public file, so what the machines pay is scrambled there too.
export const seal = x => hide(x);
export const unseal = q => { const { sealed, ...rest } = q; return sealed ? { ...rest, ...unhide(sealed) } : q; };
// What phones get when a bandit game closes. What the machines pay is added only when the instructor reveals it.
export const banditScoresOnly = ({ n, finished, mean, median }) => ({ n, finished, mean, median });

// The order of the machines on one phone: which machine is behind A, B, C...
export const phoneOrder = (pid, run, n) => shuffle(Array.from({ length: n }, (_, i) => i), seeded(hash(pid + run)));

export function playBandit(a, value) {
  const c = a.arms.map(() => 0);
  return [...value].map(x => ({ arm: +x, pay: a.arms[+x].seq[c[+x]++] }));
}
export const banditPoints = (a, value) => playBandit(a, value).reduce((s, t) => s + t.pay, 0);

function gamma(k, rng) { // Marsaglia and Tsang, for k >= 1
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()), v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(1 - rng()) < x * x / 2 + d - d * v + d * Math.log(v)) return d * v;
  }
}
// UCB adds this multiple of sqrt(log(nT) / tries) to a machine's average. 1 is the bonus on the slides;
// half of it did better in simulations of both starter games, which last only 40 tries.
const BONUS = { ucb: 1, ucbHalf: .5 };
// Average points of a strategy on this exact sequence. Payoffs are divided by the largest possible one first.
export function strategyPoints(a, name, M = 2000, seed = 1) {
  const rng = seeded(seed), n = a.arms.length, T = a.rounds, top = topOf(a);
  let total = 0;
  for (let m = 0; m < M; m++) {
    const c = Array(n).fill(0), s = Array(n).fill(0);
    for (let t = 0; t < T; t++) {
      let best = 0, bs = -Infinity;
      for (let i = 0; i < n; i++) {
        const avg = s[i] / Math.max(1, c[i]);
        let v;
        if (name === 'thompson') { const x = gamma(1 + s[i], rng), y = gamma(1 + c[i] - s[i], rng); v = x / (x + y); }
        else v = c[i] === 0 ? 99 : avg + (BONUS[name] ?? 0) * Math.sqrt(Math.log(n * T) / c[i]);
        v += rng() * 1e-9; // break ties at random
        if (v > bs) { bs = v; best = i; }
      }
      const pay = a.arms[best].seq[c[best]];
      c[best]++; s[best] += pay / top; total += pay;
    }
  }
  return total / M;
}
export const strategies = a => ({ leader: Math.round(strategyPoints(a, 'leader')), ucb: Math.round(strategyPoints(a, 'ucb')), ucbHalf: Math.round(strategyPoints(a, 'ucbHalf')), thompson: Math.round(strategyPoints(a, 'thompson')) });

function scoreBandit(a, rs, alias) {
  const T = a.rounds, b = bestArm(a), done = rs.filter(r => r.value.length === T);
  const pts = done.map(r => banditPoints(a, r.value));
  const at = Array.from({ length: T }, (_, t) => { const xs = rs.filter(r => r.value.length > t); return xs.length ? Math.round(100 * xs.filter(r => +r.value[t] === b).length / xs.length) : null; });
  const ranked = done.map((r, i) => [alias(r.pid), pts[i]]).sort((x, y) => y[1] - x[1]);
  return {
    finished: done.length, best: a.arms[b].seq.reduce((x, y) => x + y, 0), bestArm: b,
    mean: pts.length ? round2(mean(pts)) : null, median: pts.length ? round2(median(pts)) : null,
    bench: strategies(a), onBest: at, top: ranked.slice(0, 5),
    arms: a.arms.map((m, i) => ({ name: m.name, pays: describeArm(m), avg: round2(armMean(m)), tries: done.length ? round2(mean(done.map(r => [...r.value].filter(c => +c === i).length))) : null })),
  };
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

// Friendly words only. Left out on purpose: anything that is also slang, an insult, a nationality or a remark about
// size, looks or speed (peach, melon, kiwi, coconut, dumpling, pig, sloth), and food with pork, beef or alcohol.
const NAMES = `Apple,Apricot,Avocado,Blueberry,Clementine,Cranberry,Dragonfruit,Grapefruit,Guava,Jackfruit,Lime,Longan,Lychee,Mango,Mangosteen,Mulberry,Nectarine,Orange,Persimmon,Pineapple,Pomegranate,Rambutan,Raspberry,Satsuma,Starfruit,Strawberry,Tangerine,Yuzu,
Bagel,Baguette,Caramel,Churro,Cinnamon Roll,Cookie,Croissant,Gelato,Granola,Kaya Toast,Lemonade,Macaron,Matcha,Mochi,Noodle,Pancake,Pandan Cake,Parfait,Pasta,Popcorn,Pretzel,Ramen,Scone,Shortcake,Smoothie,Sorbet,Sushi,Toffee,Waffle,
Alpaca,Axolotl,Bumblebee,Butterfly,Capybara,Chinchilla,Chipmunk,Dolphin,Dormouse,Duckling,Fawn,Finch,Firefly,Flamingo,Gecko,Giraffe,Hamster,Hedgehog,Hornbill,Hummingbird,Kangaroo,Kingfisher,Koala,Ladybug,Lemur,Llama,Meerkat,Narwhal,Otter,Owl,Panda,Parrot,Penguin,Platypus,Pony,Puffin,Quokka,Red Panda,Reindeer,Robin,Seahorse,Seal,Sparrow,Squirrel,Swan,Toucan,Wallaby,Wombat,Zebra`.replace(/\n/g, '').split(',');
// Numbers from 100 to 999 without the ones that are unlucky, rude or loaded somewhere.
const NUMBERS = Array.from({ length: 900 }, (_, i) => String(i + 100)).filter(n => !/4|13|38|69|88|187|250|377|666|911|995|999/.test(n));

const pickOne = xs => xs[crypto.getRandomValues(new Uint32Array(1))[0] % xs.length];
export const newAlias = () => `${pickOne(NAMES)} ${pickOne(NUMBERS)}`;
export const isAlias = s => { const m = /^(.+) (\d{3})$/.exec(s ?? ''); return !!m && NAMES.includes(m[1]) && NUMBERS.includes(m[2]); };

export function newPlayer() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const pid = Array.from(crypto.getRandomValues(new Uint32Array(22)), x => A[x % 62]).join('');
  return { pid, alias: newAlias() };
}
export const nameStats = { names: NAMES, numbers: NUMBERS };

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
  const head = ['course', 'lecture', 'question', 'part', 'type', 'started', 'round', 'participant', 'answer', 'opponent_answer', 'payoff', 'opponent_was_copy', 'correct', 'submitted'];
  const lines = [head];
  const time = ms => ms ? new Date(ms).toISOString() : '';
  for (const run of runs) {
    const a = JSON.parse(run.activity), st = JSON.parse(run.state || '{}');
    const mine = responses.filter(r => r.run === run.id && validResponse(a, r))
      .sort((x, y) => x.round - y.round || alias(x.pid).localeCompare(alias(y.pid)));
    const yes = c => c === null ? '' : c ? 'yes' : 'no';
    const say = (q, v) => q.type === 'choice' ? v.map(i => q.options[i]).join('; ') : v;
    for (const r of mine) {
      if (a.type === 'set') {
        setAnswers(a, r.value).forEach((v, i) => v !== null && lines.push([room, a.group, a.title, `${i + 1}. ${itemText(a.items[i])}`, TYPES[a.items[i].type], time(run.started), r.round, alias(r.pid), say(a.items[i], v), '', '', '', yes(isCorrect(a.items[i], v)), time(r.at)]));
        continue;
      }
      if (a.type === 'bandit') {
        playBandit(a, r.value).forEach((t, i) => lines.push([room, a.group, a.title, `Try ${i + 1}`, TYPES.bandit, time(run.started), r.round, alias(r.pid), a.arms[t.arm].name, '', t.pay, '', '', time(r.at)]));
        continue;
      }
      const g = st.log?.[r.round]?.[r.pid];
      const col = a.type === 'game' && !isSymmetric(a) && (st.roles?.[r.pid] ?? defaultRole(r.pid));
      const label = (i, c) => (c ? colActionsOf(a) : a.actions)[i];
      const ans = a.type === 'game' ? label(r.value, col) : say(a, r.value);
      const other = g?.opp == null ? '' : label(g.opp, !isSymmetric(a) && !col);
      lines.push([room, a.group, a.title, '', TYPES[a.type], time(run.started), r.round, alias(r.pid), ans, other, g?.pay, g ? (g.copy ? 'yes' : 'no') : '', yes(isCorrect(a, r.value)), time(r.at)]);
    }
  }
  return lines.map(l => l.map(cell).join(',')).join('\r\n');
}
