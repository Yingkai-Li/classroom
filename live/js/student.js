import { openStore, NOW, DEMO } from './store.js';
import { newPlayer, newAlias, isAlias, roomCode, readNumber, parsePayoffs, colActionsOf, defaultRole, setAnswers, itemText, isCorrect, TYPES, unhide, phoneOrder, playBandit } from './engine.js';
import { h, show, fmt, pct } from './dom.js';
import { updating, refresh } from './fresh.js';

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

if (await updating()) message('Updating', 'One moment.');
else if (!code) askForCode();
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
  else if (!isAlias(me.alias)) keep.set(meKey, me = { ...me, alias: newAlias() }); // a name from an older list
  const store = await openStore('student');

  let room, priv, joined = false, drawn = '', changing = false, pos = null, posKey = '';
  let saver = null, savedLen = 0, lastTap = 0; // bandit game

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
    if (active && posKey !== sentKey()) { posKey = sentKey(); pos = null; changing = false; savedLen = 0; clearTimeout(saver); saver = null; }
    const key = JSON.stringify([room.run, room.round, room.status, sent, changing, pos, savedLen === sent?.value?.length, active && room.status !== 'open' && [priv?.data, room.view], active && mine()?.role]);
    if (key === drawn) return;
    drawn = key;
    if (!active) return idle();
    const v = JSON.parse(room.view);
    // A question type this copy does not know: the page was opened before the site was updated.
    if (!TYPES[v.type]) { message('Updating', 'If this message stays, close this page and open the link again.'); refresh('type ' + v.type + room.run).catch(console.error); return; }
    if (room.status === 'open' && v.type === 'bandit') return bandit(v, sent?.value ?? '');
    if (room.status === 'open' && v.type === 'set') return setStep(v, sent?.value ?? []);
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

  async function send(value, btn, after) {
    const { run, round } = room;
    btn && (btn.disabled = true);
    try {
      await store.set(`rooms/${code}/responses/${run}_${round}_${me.pid}`, { pid: me.pid, run, round, value, at: NOW });
      keep.set(`live:sent:${me.pid}:${run}:${round}`, { value });
      changing = false;
      after?.();
      draw();
    } catch (e) {
      console.error(e);
      if (btn) btn.disabled = false;
      const box = app.querySelector('.error');
      if (box) box.textContent = e.code === 'permission-denied' ? 'This round has closed.' : 'Not sent. Check your connection and try again.';
    }
  }

  // The answer form for a poll, number or short answer. submit(value, button) sends it.
  function answerForm(v, before, submit, label) {
    const err = h('p.error', { role: 'alert' });
    let form;
    if (v.type === 'choice') {
      const many = v.multi, btn = h('button.big', label || (many ? 'Send choices' : 'Send answer'));
      const box = v.options.map((o, i) => h('label.option', h('input', { type: many ? 'checkbox' : 'radio', name: 'o', value: i, checked: !!before?.includes(i) }), h('span', o)));
      form = h('form', { onsubmit: e => {
        e.preventDefault();
        const picked = [...form.querySelectorAll('input:checked')].map(x => +x.value);
        if (!picked.length) { err.textContent = 'Choose an answer first.'; return; }
        submit(picked, btn);
      } }, h('fieldset', h('legend', many ? 'Choose all that apply' : 'Choose one'), box), err, btn);
    } else if (v.type === 'number') {
      const range = v.min != null && v.max != null ? `From ${fmt(v.min, v.unit)} to ${fmt(v.max, v.unit)}` : v.unit ? `Your answer in ${v.unit}` : 'Your answer';
      const input = h('input.number', { id: 'n', type: 'text', inputMode: v.min >= 0 ? (v.whole ? 'numeric' : 'decimal') : 'text', autocomplete: 'off', value: before ?? '' });
      const btn = h('button.big', label || 'Send answer');
      form = h('form', { onsubmit: e => {
        e.preventDefault();
        const r = readNumber(v, input.value);
        if (r.error) { err.textContent = r.error; input.focus(); return; }
        submit(r.value, btn);
      } }, h('label', { htmlFor: 'n' }, range), input, err, btn);
    } else if (v.type === 'text') {
      const input = h('textarea', { id: 't', rows: 5, maxLength: 300, value: before ?? '' });
      const btn = h('button.big', label || 'Send answer');
      form = h('form', { onsubmit: e => {
        e.preventDefault();
        if (!input.value.trim()) { err.textContent = 'Write an answer first.'; return; }
        submit(input.value.trim(), btn);
      } }, h('label', { htmlFor: 't' }, 'Your answer, up to 300 characters'), input, err, btn);
    }
    return form;
  }

  function ask(v, before) {
    document.body.dataset.state = 'ask';
    let form;
    if (v.type !== 'game') form = answerForm(v, before, send);
    else {
      const err = h('p.error', { role: 'alert' });
      const [acts] = labels(v), p = mine();
      form = h('div.play', p?.history?.length > 0 && lastRound(v, p), payoffTable(v),
        h('div.moves', acts.map((a, i) => h('button.big', { onclick: e => send(i, e.target) }, a))), err);
    }
    show(app, h('div.sheet', head(v), form, who()));
  }

  // ---------- bandit game ----------

  const letter = i => String.fromCharCode(65 + i);
  const points = n => `${n} ${n === 1 ? 'point' : 'points'}`;
  // The tries so far, with the machine letters used on this phone.
  function banditSoFar(v, value) {
    const seqs = unhide(v.code), order = phoneOrder(me.pid, room.run + room.round, v.n);
    const tries = playBandit({ arms: seqs.map(seq => ({ seq })) }, value).map(t => ({ ...t, slot: order.indexOf(t.arm) }));
    return { order, tries, total: tries.reduce((x, t) => x + t.pay, 0) };
  }

  function bandit(v, value) {
    const { order, tries, total } = banditSoFar(v, value), last = tries.at(-1), over = tries.length === v.rounds;
    if (savedLen < value.length && !saver) saveBandit(value.length === v.rounds ? 0 : 1500);
    document.body.dataset.state = over ? 'sent' : 'ask';
    // The slot that was just played flashes; everything stays readable as plain text.
    if (over) return show(app, h('div.center', h('p', v.title), last && h('p', `Your last try: Machine ${letter(last.slot)} paid ${points(last.pay)}.`), h('h1.sent', points(total)),
      h('p', savedLen === value.length ? 'All your tries are saved. See how you did when the game closes.' : 'Saving your tries. Keep this page open.'), triesList(tries), who()));
    const tap = slot => {
      if (room.status !== 'open' || Date.now() - lastTap < 450) return; // time to see the payoff, and no double taps
      lastTap = Date.now();
      const next = value + order[slot];
      keep.set(sentKey(), { value: next });
      if (next.length === v.rounds) { clearTimeout(saver); saver = null; }
      draw();
      app.querySelectorAll('.machine')[slot]?.focus({ preventScroll: true });
    };
    show(app, h('div.sheet.bandit',
      h('p.meta', h('span', v.title), h('span', `Try ${tries.length + 1} of ${v.rounds}`)),
      tries.length === 0 && v.prompt && h('p', v.prompt),
      h('div.payout', { role: 'status', className: 'payout' + (last ? '' : ' first') }, last
        ? [h('p', `Try ${tries.length}: Machine ${letter(last.slot)} paid`), h('p.big-pay', points(last.pay))]
        : h('p', 'Tap a machine to play it.')),
      h('p.total', 'Total so far ', h('strong', String(total))),
      h('div.machines', order.map((_, slot) => {
        const got = tries.filter(t => t.slot === slot).map(t => t.pay), just = last?.slot === slot;
        return h('button.machine', { onclick: () => tap(slot), className: 'machine' + (just ? ' just' : ''), 'aria-label': `Machine ${letter(slot)}, ${got.length} tries` },
          h('span.mname', `Machine ${letter(slot)}`),
          h('span.mlist', got.length ? got.join(', ') : 'Not tried yet'));
      })),
      who()));
  }

  const triesList = tries => h('ol.tries', tries.map((t, i) => h('li', h('span', `${i + 1}`), ` ${letter(t.slot)} `, h('strong', String(t.pay)))));

  // Play is instant. Tries are sent in the background, at most every second and a half.
  function saveBandit(wait) {
    const key = sentKey(), { run, round } = room;
    saver = setTimeout(async () => {
      const value = keep.get(key)?.value ?? '';
      try {
        await store.set(`rooms/${code}/responses/${run}_${round}_${me.pid}`, { pid: me.pid, run, round, value, at: NOW });
        if (posKey === key) savedLen = value.length;
      } catch (e) {
        console.error(e);
        if (e.code !== 'permission-denied') await new Promise(r => setTimeout(r, 3000));
      }
      if (posKey === key) { saver = null; draw(); }
    }, wait);
  }

  function banditResults(v, value) {
    const r = v.result;
    if (!value) return h('p', 'You did not play this one.');
    const { order, tries, total } = banditSoFar(v, value);
    const done = tries.length === v.rounds;
    return [h('h1.verdict', points(total)), !done && h('p', `The game closed after your try ${tries.length}.`),
      h('dl.facts', r.best != null && [h('dt', 'Best machine every time'), h('dd', String(r.best)),
          done && [h('dt', r.best < total ? 'You beat it by' : 'Your regret'), h('dd', String(Math.abs(r.best - total)))]],
        r.mean != null && [h('dt', 'Class average'), h('dd', fmt(r.mean))]),
      r.arms && h('ul.reveal', order.map((arm, slot) => {
        const m = r.arms[arm], n = tries.filter(t => t.slot === slot).length;
        return h('li', { className: arm === r.bestArm ? 'best' : '' }, h('p', h('strong', `Machine ${letter(slot)}`), arm === r.bestArm && h('strong.yes', ' ✓ the best')), h('p', `Pays ${m.pays}. Average ${fmt(m.avg)}.`), h('p.hint', `You tried it ${n} ${n === 1 ? 'time' : 'times'}.`));
      })),
      h('h2', 'Your tries'), triesList(tries)];
  }

  // ---------- question sets, one question at a time ----------

  // Every step saves all answers so far, so nothing is lost if time runs out.
  function setStep(v, value) {
    const n = v.items.length;
    if (pos === null) pos = value.length;
    if (pos >= n) return setDone(v, value);
    document.body.dataset.state = 'ask';
    const it = v.items[pos], before = setAnswers(v, value)[pos];
    const save = (text, btn) => {
      const next = Array.from({ length: Math.max(value.length, pos + 1) }, (_, i) => i === pos ? text : value[i] ?? '');
      const here = pos, at = posKey;
      send(next, btn, () => {
        if (posKey !== at) return;
        // Someone filling a gap in a finished set goes to the next gap, not through everything again.
        const gap = value.length === n && before === null && text ? next.indexOf('') : null;
        pos = gap === null ? here + 1 : gap < 0 ? n : gap;
      });
    };
    const last = pos === n - 1;
    show(app, h('div.sheet',
      h('p.meta', h('span', v.title), h('span', `Question ${pos + 1} of ${n}`)),
      h('div.steps', { 'aria-hidden': 'true' }, v.items.map((_, i) => h('i', { className: i < pos ? 'done' : i === pos ? 'now' : '' }))),
      pos === 0 && v.prompt && h('p', v.prompt),
      h('h1.prompt', itemText(it)),
      answerForm(it, before, (x, btn) => save(JSON.stringify(x), btn), last ? 'Finish' : 'Next'),
      h('div.stepnav', pos > 0 ? h('button.quiet', { onclick: () => { pos--; draw(); } }, 'Back') : h('span'), before === null && h('button.quiet', { onclick: e => save('', e.target) }, 'Skip')),
      who()));
    scrollTo(0, 0);
  }

  function setDone(v, value) {
    document.body.dataset.state = 'sent';
    const got = setAnswers(v, value), missed = got.flatMap((x, i) => x === null ? [i + 1] : []);
    show(app, h('div.center', h('p', v.title), h('h1.sent', 'All done'),
      missed.length ? h('p', `You skipped question ${missed.join(', ')}. You can still go back.`) : h('p', `All ${v.items.length} answers are saved.`),
      h('p', 'Results appear when the set closes.'),
      h('button.quiet', { onclick: () => { pos = missed.length ? missed[0] - 1 : 0; draw(); } }, missed.length ? 'Go back to it' : 'Review my answers'), who()));
  }

  function setResults(v, value) {
    const res = v.result, got = setAnswers(v, value ?? []);
    const marks = v.items.map((it, i) => {
      return isCorrect({ ...it, answer: res.items[i].answer }, got[i]);
    });
    const score = marks.filter(Boolean).length;
    return [value && res.graded > 0 && h('h1.verdict', `${score} of ${res.graded} correct`),
      h('ol.review', v.items.map((it, i) => {
        const r = res.items[i];
        const line = (k, t) => h('p', h('span', k + ' '), h('strong', t));
        return h('li', h('h2', `${i + 1}. ${itemText(it)}`),
          marks[i] !== null && got[i] !== null && h('p', { className: marks[i] ? 'yes' : 'no' }, marks[i] ? '✓ Correct' : '✗ Not correct'),
          line('You:', got[i] === null ? 'no answer' : sayAnswer(it, got[i])),
          marks[i] !== null && !marks[i] && line('Correct answer:', it.type === 'choice' ? r.answer.map(x => it.options[x]).join(', ') : fmt(r.answer, it.unit)),
          it.type === 'choice' && r.n > 0 && h('ul.hint', it.options.map((o, k) => h('li', `${pct(r.counts[k], r.n)} chose ${o}`))),
          it.type === 'number' && r.n > 0 && h('p.hint', `Class average ${fmt(r.mean, it.unit)}`));
      }))];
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
    if (v.type === 'bandit') body = banditResults(v, value);
    else if (v.type === 'set') body = setResults(v, value);
    else if (v.type === 'choice') {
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
