import { createLocalModel, localRules } from './model.js';
import { BookingAgent } from './agent.js';
import { Store } from './store.js';
import assert from 'node:assert/strict';
const classify = createLocalModel();
const store = new Store();
try {
  const cases = [
    ['What appointment times are available?', 'LIST'],
    ['I would like the second option', 'SELECT'],
    ['I need to cancel my appointment', 'CANCEL'],
    ['When can I come in?', 'LIST'],
    ['Please remove my reservation', 'CANCEL'],
    ['Where is the nearest airport?', 'UNKNOWN'],
  ];
  for (const [text, expected] of cases) {
    const actual = await classify(text);
    console.log(JSON.stringify({ text, expected, actual }));
    assert.equal(actual, expected);
  }
  assert.equal(localRules('When can I come in?'), 'UNKNOWN');
  const agent = new BookingAgent(store, 'model-smoke', { classify });
  assert.match(await agent.handle('When can I come in?'), /option 1/);
  assert.match(await agent.handle('the second option'), /selected/);
  assert.equal(store.booking('model-smoke'), undefined);
  assert.match(await agent.handle('confirm booking'), /Confirmed/);
  assert.ok(store.booking('model-smoke'));
} finally {
  await classify.close();
  store.close();
}
