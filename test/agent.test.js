import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, speakSlot } from '../src/store.js';
import { BookingAgent } from '../src/agent.js';
import { localRules, parseIntent } from '../src/model.js';

const now = () => new Date('2026-12-22T12:00:00Z');
function fixture(t, id = 'call') {
  const store = new Store(); t.after(() => store.close());
  return { store, agent: new BookingAgent(store, id, { now }) };
}
test('list, select, confirm, idempotency and cancel', async t => {
  const { store, agent } = fixture(t);
  assert.match(await agent.handle('What times are available?'), /option 1/);
  assert.match(await agent.handle('the second one'), /selected/);
  assert.equal(store.booking('call'), undefined);
  assert.match(await agent.handle('confirm booking'), /Confirmed/);
  assert.equal(store.booking('call').slot, agent.offered[1]);
  assert.match(await agent.handle('yes'), /already have/);
  assert.match(await agent.handle('cancel my booking'), /canceled/);
  assert.equal(store.booking('call'), undefined);
});
test('no booking without an offer and explicit confirmation', async t => {
  const { store, agent } = fixture(t);
  assert.match(await agent.handle('yes'), /no time/);
  assert.match(await agent.handle('second'), /choose/);
  await agent.handle('available times');
  await agent.handle('first option');
  await agent.handle('maybe yes');
  await agent.handle('yes');
  assert.equal(store.booking('call'), undefined);
});
test('competing calls cannot reserve the same slot', async t => {
  const { store, agent } = fixture(t);
  const other = new BookingAgent(store, 'other', { now });
  for (const a of [agent, other]) { await a.handle('list slots'); await a.handle('first option'); }
  assert.match(await agent.handle('yes'), /Confirmed/);
  assert.match(await other.handle('yes'), /no longer available/);
  assert.equal(store.booking('other'), undefined);
});
test('a late model response cannot change state after interruption', async t => {
  const { store } = fixture(t);
  let resolve, current = true;
  const agent = new BookingAgent(store, 'call', { now, classify: () => new Promise(r => { resolve = r; }) });
  const pending = agent.handle('list slots', () => current);
  current = false; resolve('LIST');
  assert.equal(await pending, null); assert.deepEqual(agent.offered, []);
});
test('only the exact cancellation command removes a booking', async t => {
  const { store, agent } = fixture(t);
  for (const s of ['list', 'first', 'yes']) await agent.handle(s);
  await agent.handle('do not cancel my booking');
  assert.ok(store.booking('call'));
});
test('model output is bounded to known intents', () => {
  assert.equal(parseIntent('SELECT'), 'SELECT');
  assert.equal(parseIntent('SELECTED'), 'UNKNOWN');
  assert.equal(parseIntent('CONFIRM'), 'UNKNOWN');
  assert.equal(localRules('cancel my booking'), 'CANCEL');
});
test('offers are future UTC weekdays and spoken with timezone', t => {
  const { store } = fixture(t);
  const slots = store.available(now());
  assert.equal(slots.length, 3);
  assert.ok(slots.every(s => new Date(s) > now() && ![0, 6].includes(new Date(s).getUTCDay())));
  assert.match(speakSlot(slots[0]), /UTC$/);
});
