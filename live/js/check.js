// Tests the published database rules: what a student phone may do and, just as important, what it may not.
import { NOW } from './store.js';
import { newPlayer } from './engine.js';

export async function runSetupCheck(host, phone, code, report) {
  const { pid } = newPlayer();
  const R = `rooms/${code}`, id = `x_1_${pid}`;
  const answer = extra => ({ pid, run: 'x', round: 1, value: [0], at: NOW, ...extra });
  let all = true;
  const step = async (name, work, shouldFail) => {
    let e = null;
    try { await work(); } catch (x) { e = x; }
    const good = shouldFail ? e?.code === 'permission-denied' : !e;
    all &&= good;
    report(name, good, good ? '' : e ? `(${e.code || e.message})` : '(it was allowed)');
    return good;
  };
  const no = true;
  if (!await step('You can write to the database', () => host.set(R, { title: 'Setup check', run: 'x', round: 1, status: 'open', view: '' }))) return false;
  await step('A phone can see the question', () => phone.get(R));
  await step('A phone can join', () => phone.set(`${R}/players/${pid}`, { alias: 'Test', seen: NOW }));
  await step('A phone can answer', () => phone.set(`${R}/responses/${id}`, answer()));
  await step('A phone can change its answer', () => phone.set(`${R}/responses/${id}`, answer({ value: [1] })));
  await step('You can read answers', async () => { if ((await host.list(`${R}/responses`, [['run', '==', 'x'], ['round', '==', 1]])).length < 1) throw new Error('none found'); });
  await step('A phone cannot read answers', () => phone.list(`${R}/responses`), no);
  await step('A phone cannot list who joined', () => phone.list(`${R}/players`), no);
  await step('A phone cannot see past questions', () => phone.list(`${R}/runs`), no);
  await step('A phone cannot see saved questions', () => phone.list('library'), no);
  await step('A phone cannot change the question', () => phone.set(R, { title: 'x' }), no);
  await step('A phone cannot answer a different round', () => phone.set(`${R}/responses/x_2_${pid}`, answer({ round: 2 })), no);
  await host.merge(R, { status: 'closed' });
  await step('A phone cannot answer after closing', () => phone.set(`${R}/responses/${id}`, answer()), no);
  await step('Test data removed', () => host.batch([[`${R}/responses/${id}`, null], [`${R}/players/${pid}`, null], [R, null]]));
  return all;
}
