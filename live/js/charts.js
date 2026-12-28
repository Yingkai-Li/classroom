// Every dot is one student.
import { h, s, fmt, pct } from './dom.js';
import { parsePayoffs, colActionsOf } from './engine.js';

export const tray = n => h('div.tray', { role: 'img', 'aria-label': `${n} answers so far` }, Array.from({ length: n }, () => h('i')));

export function choiceChart(v, res, prev) {
  const max = Math.max(1, ...res.counts);
  const pitch = Math.min(26, 100000 / max); // CSS shrinks dots further when a row is too wide
  return h('ol.poll', v.options.map((o, i) => {
    const k = res.counts[i], good = res.answer?.includes(i);
    return h('li', { className: res.answer && !good ? 'faded' : '' },
      h('div.lab', h('span', o), good && h('strong.good', ' ✓ Correct')),
      h('div.row',
        h('div.dots', { style: `--n:${max};--pitch:${pitch}px`, title: `${k} of ${res.n}` }, Array.from({ length: k }, () => h('i'))),
        h('div.val', h('strong', pct(k, res.n)), h('span', ` ${k}`), prev && h('span.prev', `was ${pct(prev.counts[i], prev.n)}`))));
  }));
}

// How far the class has got in a question set: one row of dots per question.
export function progressChart(texts, counts) {
  const max = Math.max(1, ...counts);
  return h('ol.poll.progress', texts.map((t, i) => h('li', h('div.lab', `${i + 1}. ${t}`),
    h('div.row', h('div.dots', { style: `--n:${max};--pitch:20px` }, Array.from({ length: counts[i] }, () => h('i'))), h('div.val', h('strong', String(counts[i])))))));
}

// `marks` replaces the average and target lines: [value, label] pairs, each on its own level.
export function numberChart(v, values, res, marks) {
  if (!values.length) return h('p.empty', 'No answers this round.');
  const W = 1000, T = marks ? marks.length * 26 + 14 : 64, H = 266 + T, L = 20, R = 20, B = 34;
  let lo = v.min ?? Math.min(...values), hi = v.max ?? Math.max(...values);
  // One wild answer should not squash everyone else, so an open-ended axis covers what was sent.
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo;
  const wholeSpan = v.whole && span <= 40;
  const step = wholeSpan ? 1 : niceStep(span / 52);
  const start = Math.floor(lo / step) * step;
  const nb = Math.floor((hi - start) / step + 1e-9) + 1;
  const bw = (W - L - R) / nb;
  const bins = Array.from({ length: nb }, () => []);
  for (const x of [...values].sort((a, b) => a - b)) bins[Math.min(nb - 1, Math.max(0, Math.floor((x - start) / step + 1e-9)))].push(x);
  const tallest = Math.max(...bins.map(b => b.length));
  const p = Math.min(bw, 24, (H - T - B) / tallest), r = Math.max(1.5, p / 2 - 1);
  // A dot sits at the middle of its bin; the mean and target use the same scale.
  const X = x => L + ((x - start) / step + (wholeSpan ? .5 : 0)) * bw;
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${values.length} answers, average ${fmt(res.mean, v.unit)}` });
  g.append(s('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'axis' }));
  const tick = niceStep(span / 7, wholeSpan || v.whole);
  for (let t = Math.ceil(start / tick - 1e-9) * tick; t <= hi + 1e-9; t += tick) g.append(s('text', { x: X(t), y: H - 10, class: 'tick', 'text-anchor': 'middle' }, fmt(+t.toFixed(6), v.unit)));
  bins.forEach((b, i) => b.forEach((x, j) => {
    const win = res.winning?.some(w => Math.abs(w - x) < 1e-9);
    g.append(s('circle', { cx: L + (i + .5) * bw, cy: H - B - 2 - p * (j + .5), r, class: win ? 'dot win' : 'dot' }, s('title', {}, fmt(x, v.unit))));
  }));
  const mark = (x, text, y, cls) => {
    const px = Math.min(W - R, Math.max(L, X(x))), end = px > W - 230;
    g.append(s('line', { x1: px, x2: px, y1: y + 6, y2: H - B, class: 'mark ' + cls }),
      s('text', { x: px + (end ? -8 : 8), y: y + 12, class: 'marktext', 'text-anchor': end ? 'end' : 'start' }, text));
  };
  if (marks) { [...marks].sort((x, y) => y[0] - x[0]).forEach(([x, label], i) => mark(x, `${label} ${fmt(x)}`, 2 + 26 * i, '')); return g; }
  mark(res.mean, `Average ${fmt(res.mean, v.unit)}`, 28, 'mean');
  if (res.target != null) mark(res.target, `${v.score === 'fraction' ? 'Target' : 'Correct answer'} ${fmt(res.target, v.unit)}`, 2, 'target');
  return g;
}

function niceStep(raw, whole) {
  const e = 10 ** Math.floor(Math.log10(raw));
  const m = [1, 2, 5, 10].find(k => k * e >= raw - 1e-12) * e;
  return whole ? Math.max(1, Math.round(m)) : m;
}

const SERIES = ['#2568A8', '#E4572E', '#0B9382', '#C98A12'];

// One line of percentages over the rounds of a game.
export function shareLine(title, shares) {
  const W = 640, H = 270, L = 48, R = 20, T = 16, B = 32, n = shares.length;
  const X = r => L + (n < 2 ? 0 : (r - 1) / (n - 1) * (W - L - R)), Y = p => T + (100 - p) / 100 * (H - T - B);
  const pts = shares.map((p, i) => [i + 1, p]).filter(q => q[1] != null);
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${title}: ` + pts.map(([r, p]) => `try ${r} ${p}%`).join(', ') });
  for (const p of [0, 50, 100]) g.append(s('line', { x1: L, x2: W - R, y1: Y(p), y2: Y(p), class: p ? 'grid' : 'axis' }), s('text', { x: L - 8, y: Y(p) + 5, class: 'tick', 'text-anchor': 'end' }, p + '%'));
  const every = n > 12 ? 5 : 1;
  for (let r = 1; r <= n; r++) if (r === 1 || r % every === 0) g.append(s('text', { x: X(r), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, String(r)));
  g.append(s('polyline', { points: pts.map(([r, p]) => `${X(r)},${Y(p)}`).join(' '), fill: 'none', stroke: SERIES[0], 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  for (const [r, p] of pts) g.append(s('circle', { cx: X(r), cy: Y(p), r: 4.5, fill: SERIES[0], stroke: '#fff', 'stroke-width': 2 }, s('title', {}, `Try ${r}: ${p}%`)));
  return h('figure', h('figcaption', title), g);
}

// Share choosing each action, round by round. With two actions one line says it all.
export function gameTrend(v, results, total) {
  const rounds = Object.keys(results).map(Number).sort((a, b) => a - b);
  const sides = v.symmetric ? [['counts', v.actions, '']] : [['counts', v.actions, (v.roles?.[0] || 'Player 1') + ': '], ['colCounts', colActionsOf(v), (v.roles?.[1] || 'Player 2') + ': ']];
  const lines = [];
  for (const [key, acts, who] of sides) {
    const shown = acts.length === 2 ? [0] : acts.map((_, i) => i).slice(0, 4);
    for (const i of shown) lines.push({ name: who + acts[i], pts: rounds.map(r => { const c = results[r][key], n = c.reduce((a, b) => a + b, 0); return [r, n ? 100 * c[i] / n : null]; }).filter(p => p[1] != null) });
  }
  const many = lines.length > 4 ? lines.slice(0, 4) : lines;
  const W = 520, H = 250, L = 48, R = 20, T = 16, B = 32, last = Math.max(total || 0, rounds.at(-1), 2);
  const X = r => L + (r - 1) / (last - 1) * (W - L - R), Y = p => T + (100 - p) / 100 * (H - T - B);
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': many.map(l => `${l.name}: ` + l.pts.map(([r, p]) => `round ${r} ${Math.round(p)}%`).join(', ')).join('; ') });
  for (const p of [0, 50, 100]) g.append(s('line', { x1: L, x2: W - R, y1: Y(p), y2: Y(p), class: p ? 'grid' : 'axis' }), s('text', { x: L - 8, y: Y(p) + 5, class: 'tick', 'text-anchor': 'end' }, p + '%'));
  const every = Math.ceil(last / 12);
  for (let r = 1; r <= last; r += every) g.append(s('text', { x: X(r), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, String(r)));
  many.forEach((l, k) => {
    g.append(s('polyline', { points: l.pts.map(([r, p]) => `${X(r)},${Y(p)}`).join(' '), fill: 'none', stroke: SERIES[k], 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
    for (const [r, p] of l.pts) g.append(s('circle', { cx: X(r), cy: Y(p), r: 5, fill: SERIES[k], stroke: '#fff', 'stroke-width': 2 }, s('title', {}, `Round ${r}: ${Math.round(p)}% ${l.name}`)));
  });
  const single = many.length === 1;
  return h('figure', h('figcaption', single ? `Share choosing ${many[0].name}, by round` : 'Share choosing each action, by round'),
    !single && h('ul.legend', many.map((l, k) => h('li', h('i', { style: `background:${SERIES[k]}` }), l.name))), g);
}

// The payoff table with the number of pairs that ended up in each cell.
export function gameTable(v, res) {
  const M = parsePayoffs(v.payoffs), cols = colActionsOf(v);
  let cells = res?.cells;
  const max = cells ? Math.max(1, ...cells.flat()) : 1;
  return h('table.bimatrix', h('caption', cells ? 'Pairs in each outcome this round' : v.symmetric ? 'You earn, they earn' : `${v.roles?.[0] || 'Player 1'} (rows) earns, ${v.roles?.[1] || 'Player 2'} (columns) earns`),
    h('thead', h('tr', h('td'), cols.map(c => h('th', { scope: 'col' }, c)))),
    h('tbody', v.actions.map((a, i) => h('tr', h('th', { scope: 'row' }, a), cols.map((_, j) => {
      const k = cells?.[i][j];
      return h('td', cells && { style: `background:color-mix(in srgb, #2568A8 ${Math.round(42 * k / max)}%, #fff)` }, cells && h('strong', String(k)), h('span', M[i][j].join(', ')));
    })))));
}

// For one-round games: how each side split, with no trend to draw.
export function gameShares(v, res) {
  const side = (counts, acts, who) => [who && h('h2', who), choiceChart({ options: acts }, { counts, n: counts.reduce((a, b) => a + b, 0) })];
  return h('div.sides', v.symmetric ? side(res.counts, v.actions) : [side(res.counts, v.actions, v.roles?.[0] || 'Player 1'), side(res.colCounts, colActionsOf(v), v.roles?.[1] || 'Player 2')]);
}
