import { openStore, NOW, DEMO } from './store.js';
import { newPlayer, roomCode, readNumber, parsePayoffs, colActionsOf, defaultRole } from './engine.js';
import { h, show, fmt, pct } from './dom.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const code = roomCode(params.get('r'));
const as = params.get('as'); // ?as=2 pretends to be a second phone, for testing in one browser

// Private browsing can block storage. The page still works, but a reload counts as a new phone.
const mem = {};
const keep = {
  get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return mem[k] ?? null; } },
  set: (k, v) => { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

if (!code) askForCode();
else join().catch(e => { console.error(e); message('Could not connect', 'Check your internet connection, then reload this page.'); });

function askForCode() {
  document.body.dataset.state = 'wait';
  const input = h('input', { id: 'code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true });
  show(app, h('form.center', { onsubmit: e => { e.preventDefault(); const c = roomCode(input.value); if (c) location.search = '?r=' + c; } },
    h('label', { htmlFor: 'code' }, 'Course code'), input, h('button.big', 'Join')));
}

function message(title, text) {
  document.body.dataset.state = 'wait';
  show(app, h('div.center', h('h1', title), text && h('p', text)));
}

async function join() {
  message('Connecting', 'If this takes long, check your internet connection.');
  const meKey = 'live:me' + (as ? ':' + as : '');
  let me = keep.get(meKey);
  if (!me?.pid) keep.set(meKey, me = newPlayer());
  const store = await openStore('student');

  let room, priv, joined = false, drawn = '', changing = false;

  store.watch(`rooms/${code}`, r => {
    room = r;
    if (r && !joined) {
      joined = true;
      store.set(`rooms/${code}/players/${me.pid}`, { alias: me.alias, seen: NOW }).catch(console.error);
      store.watch(`rooms/${code}/private/${me.pid}`, p => { priv = p; draw(); }, console.error);
    }
    draw();
  }, e => { console.error(e); message('Could not connect', 'Reload this page to try again.'); });

  const sentKey = () => `live:sent:${me.pid}:${room.run}:${room.round}`;
  const mine = () => priv && priv.run === room.run ? JSON.parse(priv.data) : null;

  function draw() {
    if (!room) return message(`No course called ${code}`, 'Check the link or the code on the screen.');
    const active = room.run && room.status !== 'idle';
    const sent = active ? keep.get(sentKey()) : null;
    // Redraw only when something changed, so a half-typed answer is never lost.
    const key = JSON.stringify([room.run, room.round, room.status, sent, changing, active && room.status !== 'open' && priv?.data, active && mine()?.role]);
    if (key === drawn) return;
    drawn = key;
    if (!active) return idle();
    const v = JSON.parse(room.view);
    if (room.status === 'open') return sent && !changing ? waiting(v, sent.value) : ask(v, sent?.value);
    if (room.status === 'closed') return message('Time is up', 'Results are on the way.');
    results(v, sent?.value);
  }

  const who = () => h('p.who', 'You are ', h('strong', me.alias));

  function idle() {
    document.body.dataset.state = 'wait';
    show(app, h('div.center', h('p.course', room.title || code), h('p.hello', 'You are'), h('h1.alias', me.alias),
      h('p', 'This made-up name is how your answers appear. Keep this page open: questions show up here.'),
      DEMO && h('p.note', 'Demo mode: works only inside this browser.')));
  }

  const head = v => [
    h('p.meta', h('span', v.title), v.type === 'game' && v.rounds > 1 ? h('span', `Round ${room.round} of ${v.rounds}`) : room.round > 1 && h('span', `Round ${room.round}`)),
    v.prompt && h('h1.prompt', v.prompt)];

  const labels = v => {
    const r = role(v);
    return r ? [colActionsOf(v), v.actions] : [v.actions, colActionsOf(v)];
  };
  function role(v) { return v.type !== 'game' || v.symmetric ? 0 : mine()?.role ?? defaultRole(me.pid); }

  async function send(value, btn) {
    const { run, round } = room;
    btn && (btn.disabled = true);
    try {
      await store.set(`rooms/${code}/responses/${run}_${round}_${me.pid}`, { pid: me.pid, run, round, value, at: NOW });
      keep.set(`live:sent:${me.pid}:${run}:${round}`, { value });
      changing = false;
      draw();
    } catch (e) {
      console.error(e);
      if (btn) btn.disabled = false;
      const box = app.querySelector('.error');
      if (box) box.textContent = e.code === 'permission-denied' ? 'This round has closed.' : 'Not sent. Check your connection and try again.';
    }
  }

  function ask(v, before) {
    document.body.dataset.state = 'ask';
    const err = h('p.error', { role: 'alert' });
    let form;
    if (v.type === 'choice') {
      const many = v.multi, btn = h('button.big', many ? 'Send choices' : 'Send answer');
      const box = v.options.map((o, i) => h('label.option', h('input', { type: many ? 'checkbox' : 'radio', name: 'o', value: i, checked: !!before?.includes(i) }), h('span', o)));
      form = h('form', { onsubmit: e => {
        e.preventDefault();
        const picked = [...form.querySelectorAll('input:checked')].map(x => +x.value);
        if (!picked.length) { err.textContent = 'Choose an answer first.'; return; }
        send(picked, btn);
      } }, h('fieldset', h('legend', many ? 'Choose all that apply' : 'Choose one'), box), err, btn);
    } else if (v.type === 'number') {
      const range = v.min != null && v.max != null ? `From ${fmt(v.min, v.unit)} to ${fmt(v.max, v.unit)}` : v.unit ? `Your answer in ${v.unit}` : 'Your answer';
      const input = h('input.number', { id: 'n', type: 'text', inputMode: v.min >= 0 ? (v.whole ? 'numeric' : 'decimal') : 'text', autocomplete: 'off', value: before ?? '' });
      const btn = h('button.big', 'Send answer');
      form = h('form', { onsubmit: e => {
        e.preventDefault();
        const r = readNumber(v, input.value);
        if (r.error) { err.textContent = r.error; input.focus(); return; }
        send(r.value, btn);
      } }, h('label', { htmlFor: 'n' }, range), input, err, btn);
    } else if (v.type === 'text') {
      const input = h('textarea', { id: 't', rows: 5, maxLength: 300, value: before ?? '' });
      const btn = h('button.big', 'Send answer');
      form = h('form', { onsubmit: e => {
        e.preventDefault();
        if (!input.value.trim()) { err.textContent = 'Write an answer first.'; return; }
        send(input.value.trim(), btn);
      } }, h('label', { htmlFor: 't' }, 'Your answer, up to 300 characters'), input, err, btn);
    } else {
      const [acts] = labels(v), p = mine();
      form = h('div.play', p?.history?.length > 0 && lastRound(v, p), payoffTable(v),
        h('div.moves', acts.map((a, i) => h('button.big', { onclick: e => send(i, e.target) }, a))), err);
    }
    show(app, h('div.sheet', head(v), form, who()));
  }

  function payoffTable(v) {
    const r = role(v), M = parsePayoffs(v.payoffs), [mineL, theirs] = labels(v);
    const cell = (i, j) => r ? [M[j][i][1], M[j][i][0]] : M[i][j];
    return h('table.payoff', h('caption', !v.symmetric && h('strong', `Your side: ${v.roles?.[r] || 'player ' + (r + 1)}. `), 'What you earn, then what they earn'),
      h('thead', h('tr', h('td'), theirs.map(t => h('th', { scope: 'col' }, 'They: ' + t)))),
      h('tbody', mineL.map((m, i) => h('tr', h('th', { scope: 'row' }, 'You: ' + m), theirs.map((_, j) => { const [x, y] = cell(i, j); return h('td', h('strong', String(x)), ', ' + y); })))));
  }

  function lastRound(v, p) {
    const l = p.history.at(-1), [mineL, theirs] = labels(v);
    if (l.pay == null) return h('p.last', `Round ${l.r}: nobody was free to play you, so no points.`);
    return h('p.last', `Round ${l.r}: you chose ${mineL[l.me]}, they chose ${theirs[l.opp]}. You earned `, h('strong', fmt(l.pay)), `. Total ${fmt(p.total)}.`);
  }

  function sayAnswer(v, value) {
    if (v.type === 'choice') return value.map(i => v.options[i]).join(', ');
    if (v.type === 'number') return fmt(value, v.unit);
    if (v.type === 'game') return labels(v)[0][value];
    return value;
  }

  function waiting(v, value) {
    document.body.dataset.state = 'sent';
    show(app, h('div.center', h('p', 'Answer sent'), h('h1.sent', sayAnswer(v, value)),
      h('p', v.type === 'game' ? 'Waiting for the other player.' : 'Results appear when the question closes.'),
      h('button.quiet', { onclick: () => { changing = true; draw(); } }, 'Change my answer'), who()));
  }

  function results(v, value) {
    document.body.dataset.state = 'results';
    const res = v.result, has = value != null;
    let body;
    if (v.type === 'choice') {
      const right = res.answer && has && value.length === res.answer.length && value.every(i => res.answer.includes(i));
      body = [res.answer && has && h('h1.verdict', right ? 'Correct' : 'Not this time'),
        h('ul.shares', v.options.map((o, i) => h('li', { className: value?.includes(i) ? 'mine' : '' },
          h('span.fill', { style: `width:${res.n ? 100 * res.counts[i] / res.n : 0}%` }),
          h('span', o, value?.includes(i) && h('em', ' (you)'), res.answer?.includes(i) && h('strong', ' ✓ correct')), h('span', pct(res.counts[i], res.n)))))];
    } else if (v.type === 'number') {
      const won = has && res.winning?.includes(value);
      body = [res.winners && has && h('h1.verdict', won ? 'You won this round' : `You were ${fmt(Math.abs(value - res.target), v.unit)} away`),
        h('dl.facts', has && [h('dt', 'Your answer'), h('dd', fmt(value, v.unit))],
          res.n > 0 && [h('dt', 'Class average'), h('dd', fmt(res.mean, v.unit))],
          res.target != null && [h('dt', v.score === 'fraction' ? 'Target' : 'Correct answer'), h('dd', fmt(res.target, v.unit))])];
    } else if (v.type === 'text') {
      body = [has && h('p', 'You wrote: ' + value), h('p', 'The answers are on the main screen.')];
    } else {
      const p = mine(), l = p?.history?.find(x => x.r === room.round), [mineL, theirs] = labels(v);
      body = !l ? h('p', 'You did not play this round.') : [
        l.pay == null ? h('h1.verdict', 'No opponent this round') : [h('h1.verdict', `You earned ${fmt(l.pay)}`),
          h('p', `You chose ${mineL[l.me]}, they chose ${theirs[l.opp]}.`)],
        h('dl.facts', h('dt', 'Your total'), h('dd', fmt(p.total)))];
      if (p?.history?.length > 1) body = [body, h('table.history', h('thead', h('tr', ['Round', 'You', 'They', 'Earned'].map(x => h('th', { scope: 'col' }, x)))),
        h('tbody', [...p.history].reverse().map(x => h('tr', h('td', String(x.r)), h('td', mineL[x.me]), h('td', x.opp == null ? '' : theirs[x.opp]), h('td', fmt(x.pay))))))];
    }
    show(app, h('div.sheet', head(v), !has && v.type !== 'game' && h('p', 'You did not answer this one.'), body, who()));
  }
}
