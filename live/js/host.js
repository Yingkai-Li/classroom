import { openStore, NOW, DEMO } from './store.js';
import { TYPES, check, publicView, scoreRound, dealRoles, isSymmetric, validResponse, colActionsOf, parsePayoffs, roomCode, toCSV } from './engine.js';
import { h, show, fmt, pct, plural } from './dom.js';
import { tray, choiceChart, numberChart, gameTrend, gameTable, gameShares } from './charts.js';
import { qrcode } from '../lib/qrcode.js';
import { runSetupCheck } from './check.js';

const app = document.getElementById('app');
const CHECK_ROOM = 'SETUP-CHECK';
let store, user, rooms = [], code = null, tab = 'run';
let room, run, players = [], responses = [], library = [], hidden = new Set();
let stops = [], stopResponses = null, watchedRun = null, clock = null, busy = false, notice = '';

const joinURL = c => new URL('./?r=' + c, location.href).href;
const shortURL = c => joinURL(c).replace(/^https?:\/\//, '');
const alias = pid => players.find(p => p.id === pid)?.alias ?? 'Unnamed';
const at = (...p) => `rooms/${code}/${p.join('/')}`;

start();

async function start() {
  show(app, h('p.loading', 'Loading'));
  try { store = await openStore('host'); } catch (e) {
    console.error(e);
    return show(app, h('div.gate', h('h1', 'Could not load Firebase'), h('p', 'Check your internet connection and the values in config.js, then reload.')));
  }
  store.warm();
  store.onUser(async u => {
    user = u;
    if (!u) return signInPage();
    try {
      rooms = (await store.list('rooms')).filter(r => r.id !== CHECK_ROOM);
    } catch (e) { console.error(e); return deniedPage(e); }
    const last = roomCode(new URLSearchParams(location.search).get('r') || sessionStorage.getItem('room'));
    if (rooms.some(r => r.id === last)) openRoom(last); else coursesPage();
  });
}

// ---------- signing in ----------

function signInPage(error) {
  show(app, h('div.gate', h('h1', 'Run class questions'), h('p', 'Sign in with the Google account listed in your database rules.'),
    h('button.main', { onclick: async () => { try { await store.signIn(); } catch (e) { console.error(e); signInPage(signInHelp(e)); } } }, 'Sign in with Google'),
    error && h('p.error', { role: 'alert' }, error)));
}
function signInHelp(e) {
  const c = e.code || '';
  if (c.includes('unauthorized-domain')) return `Firebase does not accept sign-ins from this address yet. In the Firebase console open Authentication, Settings, Authorized domains, and add ${location.hostname}.`;
  if (c.includes('operation-not-allowed') || c.includes('configuration-not-found')) return 'Google sign-in is off. In the Firebase console open Authentication, Sign-in method, and enable Google.';
  if (c.includes('popup-blocked')) return 'The browser blocked the sign-in window. Allow pop-ups for this site, then try again.';
  if (c.includes('popup-closed') || c.includes('cancelled')) return 'The sign-in window was closed before it finished.';
  if (c.includes('api-key')) return 'Firebase did not accept the apiKey in config.js. Copy the values again from Project settings.';
  return `Sign-in failed (${c || e.message}).`;
}
function deniedPage(e) {
  const denied = e.code === 'permission-denied';
  show(app, h('div.gate', h('h1', denied ? 'This account cannot run questions' : 'Could not reach the database'),
    h('p', denied ? `You are signed in as ${user.email}. In the Firebase console open Firestore, Rules, paste in firestore.rules, put this exact email in the list, and press Publish. It can take a minute to apply.`
      : 'Check that you have created a Firestore database in this Firebase project, then reload.'),
    h('button.main', { onclick: () => location.reload() }, 'Try again'), h('button', { onclick: () => store.signOut() }, 'Use another account')));
}

// ---------- courses ----------

function coursesPage() {
  leaveRoom();
  const id = h('input', { id: 'cid', required: true, placeholder: 'EC4501', autocomplete: 'off' });
  const title = h('input', { id: 'ctitle', required: true, placeholder: 'Course title', autocomplete: 'off' });
  const err = h('p.error', { role: 'alert' });
  show(app, DEMO && demoBanner(), h('div.page.narrow', h('h1', 'Courses'),
    rooms.length ? h('ul.courses', rooms.map(r => h('li', h('button', { onclick: () => openRoom(r.id) }, h('strong', r.id), h('span', r.title))))) : h('p', 'Add your first course. Each course gets its own link that never changes.'),
    h('form.addcourse', { onsubmit: async e => {
      e.preventDefault();
      const c = roomCode(id.value);
      if (c.length < 2) { err.textContent = 'Use at least two letters or digits for the code.'; return; }
      if (rooms.some(r => r.id === c)) { err.textContent = `${c} already exists.`; return; }
      const data = { title: title.value.trim(), run: '', round: 0, status: 'idle', view: '' };
      try { await store.set(`rooms/${c}`, data); } catch (x) { err.textContent = 'Not saved. ' + (x.code || x.message); return; }
      rooms.push({ id: c, ...data });
      openRoom(c);
    } }, h('h2', 'Add a course'),
      h('label', { htmlFor: 'cid' }, 'Code, used in the link'), id, h('label', { htmlFor: 'ctitle' }, 'Title'), title, err, h('button.main', 'Add course')),
    h('p.foot', h('button.quiet', { onclick: setupPage }, 'Check the setup'), !DEMO && h('button.quiet', { onclick: () => store.signOut() }, `Sign out ${user.email}`))));
}

const demoBanner = () => h('p.demo', h('strong', 'Demo mode. '), 'Nothing is saved online and phones cannot join. Fill in config.js to connect Firebase.');

function leaveRoom() {
  stops.forEach(f => f()); stops = [];
  stopResponses?.(); stopResponses = null; watchedRun = null;
  clearInterval(clock); clock = null;
  code = null; room = run = null; players = []; responses = []; library = []; tab = 'run'; notice = '';
}

function openRoom(c) {
  leaveRoom();
  code = c;
  try { sessionStorage.setItem('room', c); } catch {}
  document.title = `${c}, class questions`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const guard = fn => x => { if (code === c) fn(x); };
  const fail = e => { console.error(e); notice = 'Lost the connection to the database. Reload this page.'; draw(); };
  stops.push(
    store.watch(`rooms/${c}`, guard(r => { room = r; follow(); }), fail),
    store.watchList(`rooms/${c}/players`, [['seen', '>=', today]], guard(p => { players = p; tab === 'run' && draw(); }), fail),
    store.watchList('library', [['course', '==', c]], guard(l => { library = l.map(x => ({ id: x.id, at: x.at, ...JSON.parse(x.json) })).sort(byOrder); tab !== 'past' && refresh(); }), fail));
  clock = setInterval(tick, 250);
}
const byOrder = (a, b) => (a.group || '~').localeCompare(b.group || '~', undefined, { numeric: true }) || (a.at || 0) - (b.at || 0) || a.id.localeCompare(b.id, undefined, { numeric: true });

// Keep the current run and its answers in step with the room, including after a page reload.
async function follow() {
  const id = room?.run || null;
  if (id !== watchedRun) {
    stopResponses?.(); stopResponses = null; responses = []; hidden = new Set(); run = null;
    watchedRun = id;
    if (id) {
      const r = await store.get(at('runs', id));
      if (watchedRun !== id) return;
      run = r && { id, ...r, activity: JSON.parse(r.activity), state: JSON.parse(r.state) };
      const [c, w] = [code, id];
      stopResponses = store.watchList(at('responses'), [['run', '==', id]], x => { if (code === c && watchedRun === w) { responses = x; if (tab === 'run') count(); } });
    }
  }
  refresh();
}

// ---------- running a question ----------

const inRound = r => responses.filter(x => x.round === r && validResponse(run.activity, x));

async function guardBusy(fn) {
  if (busy) return;
  busy = true; notice = ''; draw();
  try { await fn(); } catch (e) { console.error(e); notice = `That did not go through (${e.code || e.message}). Try again.`; }
  busy = false; draw();
}

const launch = a => guardBusy(async () => {
  const { id: _, at: __, ...activity } = a;
  const id = Date.now().toString(36);
  const state = {};
  if (activity.type === 'game' && !isSymmetric(activity)) {
    state.roles = dealRoles(players.map(p => p.id));
    await store.batch(Object.entries(state.roles).map(([p, role]) => [at('private', p), { run: id, data: JSON.stringify({ role, history: [], total: 0 }) }]));
  }
  await store.set(at('runs', id), { title: activity.title, type: activity.type, started: Date.now(), rounds: 0, answers: 0, activity: JSON.stringify(activity), state: JSON.stringify(state) });
  tab = 'run';
  await store.merge(`rooms/${code}`, { run: id, round: 1, status: 'open', opened: Date.now(), view: JSON.stringify(publicView(activity)) });
});

const closeRound = () => guardBusy(async () => {
  const round = room.round, a = run.activity;
  // Stop new answers first, then read the final set from the server.
  if (room.status === 'open') await store.merge(`rooms/${code}`, { status: 'closed' });
  const all = await store.list(at('responses'), [['run', '==', run.id], ['round', '==', round]]);
  const { result, state, priv } = scoreRound(a, round, all, run.state, alias);
  await store.batch(Object.entries(priv).map(([p, d]) => [at('private', p), { run: run.id, data: JSON.stringify(d) }]));
  run.state = state;
  run.answers = (run.answers || 0) + result.n;
  await store.merge(at('runs', run.id), { state: JSON.stringify(state), rounds: round, answers: run.answers });
  await store.merge(`rooms/${code}`, { status: 'results', view: JSON.stringify({ ...publicView(a), result }) });
});

const nextRound = () => guardBusy(() => store.merge(`rooms/${code}`, { round: room.round + 1, status: 'open', opened: Date.now(), view: JSON.stringify(publicView(run.activity)) }));
const finish = () => guardBusy(() => store.merge(`rooms/${code}`, { run: '', round: 0, status: 'idle', view: '' }));

function secondsLeft() {
  const s = run?.activity.seconds;
  return s && room?.status === 'open' ? Math.max(0, Math.ceil(s - (Date.now() - room.opened) / 1000)) : null;
}
function tick() {
  const left = secondsLeft();
  if (left == null) return;
  const el = document.getElementById('timer');
  if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  if (left === 0 && !busy) closeRound();
}
// While answers arrive, update only the tray and the count.
function count() {
  if (room?.status !== 'open') return draw();
  const box = document.getElementById('tray');
  if (!box || !run) return draw();
  const n = inRound(room.round).length;
  show(box, tray(n));
  document.getElementById('count').textContent = answered(n);
}
const answered = n => players.length ? `${n} of ${players.length} answered` : `${n} answered`;

// ---------- pages ----------

let editing = null;
// Redraw after new data arrives, but never while a question is being written.
const refresh = () => { if (!(tab === 'questions' && editing)) draw(); };

function draw() {
  if (!code || !room) return;
  if (tab === 'run' && room.run && run) return stage();
  document.body.dataset.stage = '';
  show(app, DEMO && demoBanner(), topbar(), notice && h('p.error.banner', { role: 'alert' }, notice),
    tab === 'run' ? lobby() : tab === 'questions' ? questionsPage() : pastPage());
}

function topbar() {
  const go = t => () => { tab = t; editing = null; past = null; if (t === 'past') loadPast(); draw(); };
  const item = (t, label) => h('button', { onclick: go(t), 'aria-current': tab === t ? 'page' : null }, label);
  return h('header.top', h('button.course', { onclick: () => { try { sessionStorage.removeItem('room'); } catch {} coursesPage(); }, title: 'Switch course' }, code),
    h('nav', item('run', 'Run'), item('questions', 'Questions'), item('past', 'Past results')));
}

function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`); svg.setAttribute('class', 'qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code for ' + text);
  svg.setAttribute('shape-rendering', 'crispEdges');
  p.setAttribute('d', d); svg.append(p);
  return svg;
}

const testPhones = () => DEMO && h('p.testphones', 'Try it: open ', [1, 2, 3].map((n, i) => [i ? ', ' : '', h('a', { href: joinURL(code) + '&as=' + n, target: '_blank' }, `student ${n}`)]), ' in new tabs.');

function lobby() {
  return h('div.lobby',
    h('section.join', h('p', 'Join at'), h('p.url', shortURL(code)), qr(joinURL(code)), h('p.here', h('strong', String(players.length)), players.length === 1 ? ' phone here today' : ' phones here today'), testPhones()),
    h('section.pick', h('div.bar', h('h1', room.title || code), h('button', { onclick: () => { tab = 'questions'; edit(blank()); } }, 'New question')),
      library.length ? grouped(library, a => h('li', h('div', h('strong', a.title), h('span', TYPES[a.type])), h('button.main', { onclick: () => launch(a), disabled: busy }, 'Start'))) : emptyLibrary()));
}

function grouped(list, row) {
  const groups = Map.groupBy ? Map.groupBy(list, a => a.group || 'Other') : list.reduce((m, a) => m.set(a.group || 'Other', [...(m.get(a.group || 'Other') || []), a]), new Map());
  return [...groups].map(([g, xs]) => h('section.group', h('h2', g), h('ul', xs.map(row))));
}

let packs = null;
function emptyLibrary() {
  return h('div.empty', h('p', 'No questions yet.'), packButton() || h('p', 'Press New question to write one.'));
}
function packButton() {
  if (!packs) { packs = {}; fetch('packs/index.json').then(r => r.json()).then(p => { packs = p; refresh(); }).catch(() => {}); return null; }
  const file = packs[code];
  if (!file || file.done) return null;
  return h('button', { onclick: async e => {
    e.target.disabled = true;
    const items = await fetch('packs/' + file.file).then(r => r.json());
    const have = new Set(library.map(a => a.id)), t = Date.now();
    const add = items.map((a, i) => [`${code}-${a.id}`, a, i]).filter(([id]) => !have.has(id));
    file.done = true;
    if (add.length) await store.batch(add.map(([id, { id: _, ...a }, i]) => [`library/${id}`, { course: code, at: t + i, json: JSON.stringify(a) }]));
    draw();
  } }, `Add the ${file.count} starter questions for ${code}`);
}

// ---------- the projected screen ----------

function stage() {
  document.body.dataset.stage = room.status;
  const a = run.activity, v = publicView(a), r = room.round, st = run.state;
  const isGame = a.type === 'game', done = room.status === 'results';
  const more = isGame && a.rounds ? r < a.rounds : true;
  const roundText = isGame && a.rounds > 1 ? `Round ${r} of ${a.rounds}` : isGame && !a.rounds || r > 1 ? `Round ${r}` : '';
  const open = room.status === 'open', n = inRound(r).length;
  show(app, DEMO && demoBanner(),
    h('div.stage',
      h('header', h('p.meta', a.title, roundText && h('span', roundText)), a.prompt && h('h1', a.prompt)),
      notice && h('p.error.banner', { role: 'alert' }, notice),
      done ? h('div.board', board(a, v, r, st)) : h('div.collect',
        h('div.left', preview(a, v), h('div', { id: 'tray' }, tray(n)), h('p.count', { id: 'count' }, answered(n))),
        h('aside', qr(joinURL(code)), h('p.url', shortURL(code)), testPhones())),
      h('footer.controls',
        !done && h('button.main', { onclick: closeRound, disabled: busy }, open ? 'Close and show results' : 'Show results'),
        done && more && h('button.main', { onclick: nextRound, disabled: busy }, isGame ? 'Next round' : 'Ask again'),
        h('button', { onclick: finish, disabled: busy, className: done && !more ? 'main' : '' }, done ? 'Finish' : 'Cancel question'),
        a.seconds && open && h('span', { id: 'timer', role: 'timer' }),
        h('span.gap'), h('button.quiet', { onclick: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.() }, 'Full screen'))));
  tick();
}

function preview(a, v) {
  if (a.type === 'choice') return h('ol.options', a.options.map(o => h('li', o)));
  if (a.type === 'game') return gameTable(v);
  if (a.type === 'number' && a.min != null && a.max != null) return h('p.range', `Answer from ${fmt(a.min, a.unit)} to ${fmt(a.max, a.unit)}`);
  return null;
}

function board(a, v, r, st) {
  const res = st.results?.[r];
  if (!res) return h('p', 'Loading results');
  const prev = st.results[r - 1];
  if (!res.n) return h('p.empty', 'Nobody answered this round.');
  if (a.type === 'choice') return [choiceChart(v, res, prev?.n ? prev : null), h('p.count', plural(res.n, 'answer'))];
  if (a.type === 'text') {
    const xs = inRound(r).filter(x => !hidden.has(x.id)).sort((x, y) => x.at - y.at);
    return [h('ul.wall', xs.map(x => h('li', h('p', x.value), h('button.quiet', { onclick: () => { hidden.add(x.id); draw(); }, 'aria-label': 'Hide this answer' }, 'Hide')))), h('p.count', plural(res.n, 'answer'))];
  }
  if (a.type === 'number') return [numberChart(v, inRound(r).map(x => x.value), res), h('div.under', winnerLine(a, res), roundsTable(a, st))];
  return [h('div.split', a.rounds === 1 ? gameShares(v, res) : gameTrend(v, st.results, a.rounds), gameTable(v, res)),
    h('div.scores', res.meanPay == null ? h('p', 'Nobody had an opponent this round.') : h('p', 'Average earned this round ', h('strong', fmt(res.meanPay))),
      res.top.length > 0 && h('p', r === a.rounds ? 'Top scores: ' : 'Top scores so far: ', res.top.slice(0, 3).map(([n, t], i) => [i ? ', ' : '', h('strong', n), ` ${fmt(t)}`])))];
}
function winnerLine(a, res) {
  if (!res.winners) return h('p.count', plural(res.n, 'answer'), `, median ${fmt(res.median, a.unit)}`);
  const names = res.winners.map((n, i) => [i ? ', ' : '', h('strong', n)]);
  return h('p.winner', h('i.windot'), res.winnerCount === 1 ? 'Winner: ' : `${res.winnerCount} winners: `, names, res.winnerCount > 5 && ` and ${res.winnerCount - 5} more`, ` with ${res.winning.map(x => fmt(x, a.unit)).join(' and ')}`);
}
function roundsTable(a, st) {
  const rs = Object.entries(st.results).filter(([, x]) => x.n);
  if (rs.length < 2) return null;
  const t = a.score === 'fraction' || a.score === 'exact';
  return h('table.rounds', h('thead', h('tr', ['Round', 'Answers', 'Average', 'Median', t && (a.score === 'fraction' ? 'Target' : 'Correct answer')].filter(Boolean).map(x => h('th', { scope: 'col' }, x)))),
    h('tbody', rs.map(([r, x]) => h('tr', h('td', r), h('td', String(x.n)), h('td', fmt(x.mean, a.unit)), h('td', fmt(x.median, a.unit)), t && h('td', fmt(x.target, a.unit))))));
}

// ---------- writing questions ----------

const blank = (type = 'choice') => ({ type, title: '', group: '', prompt: '', options: ['', ''], actions: ['', ''], colActions: [], payoffs: ['|', '|'], rounds: 5, match: 'fixed', score: 'none', whole: true });

function questionsPage() {
  if (editing) return editor();
  return h('div.page', h('div.bar', h('h1', 'Questions'), h('div', library.length > 0 && packButton(), h('button.main', { onclick: () => edit(blank()) }, 'New question'))),
    library.length ? grouped(library, a => h('li', h('div', h('strong', a.title), h('span', TYPES[a.type])),
      h('div.acts', h('button', { onclick: () => edit(structuredClone(a)) }, 'Edit'),
        h('button', { onclick: () => edit({ ...structuredClone(a), id: undefined, title: a.title + ' (copy)' }) }, 'Copy'),
        h('button', { onclick: () => confirm(`Delete "${a.title}"? Past results are kept.`) && store.del('library/' + a.id) }, 'Delete')))) : emptyLibrary());
}
const edit = a => { editing = { ...blank(a.type), ...a }; draw(); };

function editor() {
  const a = editing, redraw = () => { read(); draw(); };
  const F = {};
  const field = (key, label, el, hint) => { el.id = 'f-' + key; F[key] = el; return h('div.field', h('label', { htmlFor: el.id }, label), hint && h('p.hint', hint), el); };
  const input = (key, label, hint, extra = {}) => field(key, label, h('input', { value: a[key] ?? '', autocomplete: 'off', ...extra }), hint);
  const select = (key, label, opts, hint) => field(key, label, h('select', { onchange: redraw }, opts.map(([v, t]) => h('option', { value: v, selected: String(a[key]) === v }, t))), hint);
  const numOrNull = s => s.trim() === '' || !Number.isFinite(+s) ? null : +s;
  const err = h('p.error', { role: 'alert' });
  let pay = [];

  function read() {
    for (const k of ['title', 'group', 'prompt', 'unit']) if (F[k]) a[k] = F[k].value.trim();
    for (const k of ['min', 'max', 'fraction', 'seconds', 'rounds']) if (F[k]) a[k] = numOrNull(F[k].value);
    if (F.answerNum) a.answer = numOrNull(F.answerNum.value);
    if (F.score) a.score = F.score.value;
    if (F.match) a.match = F.match.value;
    if (F.whole) a.whole = F.whole.value === 'true';
    if (F.multi) a.multi = F.multi.value === 'true';
    if (F.options) {
      const rows = [...document.querySelectorAll('.optrow')].map(r => ({ t: r.querySelector('input[type=text]').value.trim(), ok: r.querySelector('input[type=checkbox]').checked }));
      a.options = rows.map(r => r.t);
      a.answer = rows.flatMap((r, i) => r.ok ? [i] : []);
    }
    if (F.acts) {
      a.payoffs = pay.map(r => r.map(c => c.value.trim()).join('|'));
      a.actions = F.acts.map(x => x.value.trim());
      a.colActions = F.colActs ? F.colActs.map(x => x.value.trim()) : [];
    }
    if (F.r0) a.roles = [F.r0.value.trim(), F.r1.value.trim()];
  }

  let body;
  if (a.type === 'choice') {
    F.options = true;
    body = [select('multi', 'How many can they choose?', [['false', 'One'], ['true', 'Any number']]),
      h('fieldset.opts', h('legend', 'Options'), h('p.hint', 'Tick an option to mark it correct. Phones learn the correct answer only when you show results.'),
        a.options.map((o, i) => h('div.optrow', h('input', { type: 'checkbox', checked: !!a.answer?.includes?.(i), 'aria-label': `Option ${i + 1} is correct` }), h('input', { type: 'text', value: o, 'aria-label': `Option ${i + 1}` }),
          a.options.length > 2 && h('button.quiet', { type: 'button', onclick: () => { read(); a.options.splice(i, 1); a.answer = a.answer.filter(x => x !== i).map(x => x > i ? x - 1 : x); draw(); } }, 'Remove'))),
        a.options.length < 12 && h('button', { type: 'button', onclick: () => { read(); a.options.push(''); draw(); [...document.querySelectorAll('.optrow input[type=text]')].at(-1).focus(); } }, 'Add option'))];
  } else if (a.type === 'number') {
    body = [h('div.pair', input('min', 'Smallest answer', null, { inputMode: 'text' }), input('max', 'Largest answer', null, { inputMode: 'text' })),
      h('div.pair', select('whole', 'Numbers allowed', [['true', 'Whole numbers'], ['false', 'Any number']]), input('unit', 'Unit, if any', null, { placeholder: '$ or %' })),
      select('score', 'Winner', [['none', 'No winner'], ['fraction', 'Closest to a fraction of the average'], ['exact', 'Closest to the correct number']]),
      a.score === 'fraction' && input('fraction', 'Fraction of the average', 'For two thirds, enter 0.6667.'),
      a.score === 'exact' && field('answerNum', 'Correct number', h('input', { value: typeof a.answer === 'number' ? a.answer : '' }))];
  } else if (a.type === 'text') {
    body = null;
  } else {
    const diff = a.colActions?.length > 0 || a.sides === 'two';
    const cols = diff ? (a.colActions?.length ? a.colActions : a.actions.map(() => '')) : a.actions;
    const cells = a.payoffs.map(r => r.split('|'));
    F.acts = a.actions.map((x, i) => h('input', { value: x, placeholder: `Action ${i + 1}`, 'aria-label': `Row action ${i + 1}` }));
    if (diff) F.colActs = cols.map((x, j) => h('input', { value: x, placeholder: `Action ${j + 1}`, 'aria-label': `Column action ${j + 1}` }));
    pay = a.actions.map((_, i) => cols.map((_, j) => h('input', { value: (cells[i]?.[j] ?? '').trim(), placeholder: '10, 2', 'aria-label': `Payoffs for row ${i + 1}, column ${j + 1}` })));
    if (!diff) F.acts.forEach((x, i) => x.addEventListener('input', () => { heads[i].textContent = x.value || `Action ${i + 1}`; }));
    const heads = diff ? F.colActs : cols.map((x, j) => h('span', x || `Action ${j + 1}`));
    body = [
      h('div.field', h('label', { htmlFor: 'f-sides' }, 'Actions'), h('select', { id: 'f-sides', onchange: e => { read(); if (e.target.value === 'two') { a.sides = 'two'; a.colActions = a.actions.map(() => ''); } else { a.sides = 'one'; a.colActions = []; } draw(); } },
        h('option', { value: 'one', selected: !diff }, 'Both players have the same actions'), h('option', { value: 'two', selected: diff }, 'The players have different actions'))),
      h('fieldset', h('legend', 'Payoffs'), h('p.hint', 'In each cell enter what the row player earns, then what the column player earns.'),
        h('table.payedit', h('thead', h('tr', h('td'), heads.map(x => h('th', x)))), h('tbody', pay.map((r, i) => h('tr', h('th', F.acts[i]), r.map(c => h('td', c)))))),
        a.actions.length < 4 && h('button', { type: 'button', onclick: () => { read(); a.actions.push(''); if (a.colActions.length) a.colActions.push(''); a.payoffs = a.payoffs.map(r => r + '|').concat('|'.repeat(a.actions.length - 1)); draw(); } }, 'Add an action'),
        a.actions.length > 2 && h('button', { type: 'button', onclick: () => { read(); a.actions.pop(); if (a.colActions.length) a.colActions.pop(); a.payoffs = a.payoffs.slice(0, -1).map(r => r.split('|').slice(0, -1).join('|')); draw(); } }, 'Remove the last action')),
      h('div.pair', input('rounds', 'Rounds', 'Leave empty to decide as you go.', { inputMode: 'numeric' }),
        select('match', 'Opponents', [['fixed', 'Same opponent every round'], ['random', 'New opponent every round']])),
      h('details', { open: !!a.roles?.some(Boolean) }, h('summary', 'Names for the two sides'), h('p.hint', 'Used only when the two players see different payoffs.'),
        h('div.pair', field('r0', 'Row player', h('input', { value: a.roles?.[0] ?? '' })), field('r1', 'Column player', h('input', { value: a.roles?.[1] ?? '' }))))];
  }

  async function save(thenStart) {
    read();
    const x = clean(a);
    const bad = check(x);
    if (bad) { err.textContent = bad; err.scrollIntoView({ block: 'nearest' }); return; }
    const id = a.id || `${code}-${Date.now().toString(36)}`;
    try { await store.set('library/' + id, { course: code, at: a.at || Date.now(), json: JSON.stringify(x) }); }
    catch (e) { console.error(e); err.textContent = `Not saved (${e.code || e.message}).`; return; }
    editing = null;
    if (thenStart) { tab = 'run'; launch(x); } else draw();
  }

  return h('form.page.narrow.editor', { onsubmit: e => { e.preventDefault(); save(false); } },
    h('h1', a.id ? 'Edit question' : 'New question'),
    h('div.field', h('label', { htmlFor: 'f-type' }, 'Type'), h('select', { id: 'f-type', onchange: e => { read(); a.type = e.target.value; a.answer = undefined; draw(); } }, Object.entries(TYPES).map(([k, t]) => h('option', { value: k, selected: k === a.type }, t)))),
    h('div.pair', input('title', 'Title'), input('group', 'Lecture or topic', null, { placeholder: 'Lecture 1' })),
    field('prompt', 'What students read', h('textarea', { rows: 3, value: a.prompt ?? '' })),
    body, input('seconds', 'Time limit in seconds', 'Leave empty for no limit.', { inputMode: 'numeric' }),
    err, h('div.actions', h('button.main', 'Save'), h('button', { type: 'button', onclick: () => save(true), disabled: !!room.run }, 'Save and start now'), h('button.quiet', { type: 'button', onclick: () => { editing = null; draw(); } }, 'Cancel')));
}

// Keep only the fields that belong to this type.
function clean(a) {
  const base = { type: a.type, title: a.title, group: a.group || undefined, prompt: a.prompt || undefined, seconds: a.seconds > 0 ? a.seconds : undefined };
  if (a.type === 'choice') {
    const kept = a.options.map((t, i) => [t, i]).filter(([t]) => t);
    const answer = kept.flatMap(([, i], k) => a.answer?.includes(i) ? [k] : []);
    return { ...base, options: kept.map(([t]) => t), multi: a.multi || undefined, answer: answer.length ? answer : undefined };
  }
  if (a.type === 'number') return { ...base, min: a.min ?? undefined, max: a.max ?? undefined, whole: a.whole || undefined, unit: a.unit || undefined, score: a.score, fraction: a.score === 'fraction' ? a.fraction : undefined, answer: a.score === 'exact' ? a.answer ?? undefined : undefined };
  if (a.type === 'game') return { ...base, actions: a.actions.filter(Boolean), colActions: a.colActions.filter(Boolean), payoffs: a.payoffs, rounds: a.rounds > 0 ? Math.round(a.rounds) : undefined, match: a.match, roles: a.roles?.some(Boolean) ? a.roles : undefined };
  return base;
}

// ---------- past results ----------

let past = null;
async function loadPast() {
  const c = code;
  try {
    const [runs, people] = await Promise.all([store.list(at('runs')), store.list(at('players'))]);
    if (code !== c) return;
    past = { runs: runs.filter(r => r.rounds > 0).sort((x, y) => y.started - x.started), names: Object.fromEntries(people.map(p => [p.id, p.alias])) };
  } catch (e) { console.error(e); notice = `Could not load past results (${e.code || e.message}).`; }
  if (tab === 'past') draw();
}
const pastAlias = pid => past.names[pid] ?? 'Unnamed';

function pastPage() {
  if (!past) return h('div.page', h('p', 'Loading'));
  if (past.open) return pastOne(past.open);
  return h('div.page', h('div.bar', h('h1', 'Past results'), past.runs.length > 0 && h('button', { onclick: () => download(past.runs) }, 'Download all as CSV')),
    past.runs.length ? h('ul.runs', past.runs.map(r => h('li', h('div', h('strong', r.title), h('span', `${new Date(r.started).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, ${plural(r.rounds, 'round')}, ${plural(r.answers, 'answer')}`)),
      h('div.acts', h('button', { onclick: () => openPast(r) }, 'View'), h('button', { onclick: () => download([r]) }, 'CSV'), h('button', { onclick: () => removeRun(r) }, 'Delete'))))) : h('p', 'Results appear here after you close your first question.'));
}
async function openPast(r) {
  past.open = { ...r, activity: JSON.parse(r.activity), state: JSON.parse(r.state), answersList: await store.list(at('responses'), [['run', '==', r.id]]), round: r.rounds };
  draw();
}
function pastOne(p) {
  const a = p.activity, v = publicView(a), res = p.state.results[p.round];
  const xs = p.answersList.filter(x => x.round === p.round && validResponse(a, x));
  const body = !res?.n ? h('p.empty', 'Nobody answered this round.') : a.type === 'choice' ? choiceChart(v, res) : a.type === 'number' ? [numberChart(v, xs.map(x => x.value), res), h('div.under', winnerLine(a, res), roundsTable(a, p.state))]
    : a.type === 'text' ? h('ul.wall', xs.map(x => h('li', h('p', x.value)))) : h('div.split', a.rounds === 1 ? gameShares(v, res) : gameTrend(v, p.state.results, a.rounds), gameTable(v, res));
  return h('div.page', h('div.bar', h('h1', a.title), h('button', { onclick: () => { past.open = null; draw(); } }, 'Back')), a.prompt && h('p', a.prompt),
    p.rounds > 1 && h('div.field.short', h('label', { htmlFor: 'round' }, 'Round'), h('select', { id: 'round', onchange: e => { p.round = +e.target.value; draw(); } }, Array.from({ length: p.rounds }, (_, i) => h('option', { value: i + 1, selected: p.round === i + 1 }, String(i + 1))))),
    h('div.board', body));
}
async function removeRun(r) {
  if (!confirm(`Delete the results of "${r.title}" and every answer in it? This cannot be undone.`)) return;
  const xs = await store.list(at('responses'), [['run', '==', r.id]]);
  await store.batch([...xs.map(x => [at('responses', x.id), null]), [at('runs', r.id), null]]);
  loadPast();
}
async function download(runs) {
  const rs = await store.list(at('responses'), runs.length === 1 ? [['run', '==', runs[0].id]] : []);
  const blob = new Blob(['\ufeff' + toCSV(code, runs, rs, pastAlias)], { type: 'text/csv' });
  const link = h('a', { href: URL.createObjectURL(blob), download: `${code}-${runs.length === 1 ? runs[0].title.replace(/[^\w]+/g, '-').toLowerCase() : 'all-results'}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

// ---------- setup check ----------

async function setupPage() {
  const list = h('ul.checks');
  const done = h('p');
  show(app, h('div.page.narrow', h('h1', 'Setup check'), h('p', DEMO ? 'Demo mode has no database to check. Fill in config.js first.' : 'This acts as you and as a student phone on your real database, then cleans up.'), list, done, h('button', { onclick: coursesPage }, 'Back to courses')));
  if (DEMO) return;
  const ok = await runSetupCheck(store, await openStore('check'), CHECK_ROOM, (name, good, detail) => list.append(h('li', { className: good ? 'ok' : 'bad' }, h('strong', good ? 'Passed: ' : 'Failed: '), name, detail && h('span', ' ' + detail))));
  done.textContent = ok ? 'Everything works. You can use the site in class.' : 'Paste firestore.rules into the Firebase console again, check your email in it, press Publish, wait a minute and repeat this check.';
}
