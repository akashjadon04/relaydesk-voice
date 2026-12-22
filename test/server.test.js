import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import twilio from 'twilio';
import { WebSocket } from 'ws';
import { createServer, publicOrigin, voiceXml } from '../src/server.js';
import { Store } from '../src/store.js';

const origin = 'https://relay.example';
const token = 'local-test-token';
const sign = (url, params = {}) => twilio.getExpectedTwilioSignature(token, url, params);
test('public origin rejects insecure and ambiguous URLs', () => {
  for (const u of ['http://example.com', 'https://example.com/path', 'https://example.com/?x=1', 'https://u:p@example.com'])
    assert.throws(() => publicOrigin(u));
  assert.match(voiceXml(origin), /ConversationRelay.*wss:\/\/relay.example\/relay/);
});
test('signed webhook and websocket complete a booking', async t => {
  const store = new Store();
  const { server, wss } = createServer({ origin, authToken: token, store });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { wss.close(); await new Promise(r => server.close(r)); store.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const params = { CallSid: 'CA' + 'a'.repeat(32) };
  let response = await fetch(base + '/voice', { method: 'POST', body: new URLSearchParams(params) });
  assert.equal(response.status, 403);
  response = await fetch(base + '/voice', { method: 'POST', body: new URLSearchParams(params),
    headers: { 'x-twilio-signature': sign(origin + '/voice', params) } });
  assert.equal(response.status, 200); assert.match(await response.text(), /ConversationRelay/);
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/relay', {
    headers: { 'x-twilio-signature': sign('wss://relay.example/relay') }
  });
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'setup', callSid: params.CallSid }));
  for (const [prompt, expected] of [['list slots', /option 1/], ['second option', /selected/], ['confirm booking', /Confirmed/]]) {
    const reply = once(socket, 'message');
    socket.send(JSON.stringify({ type: 'prompt', voicePrompt: prompt, last: true }));
    const [raw] = await reply;
    const message = JSON.parse(raw.toString());
    assert.equal(message.type, 'text'); assert.match(message.token, expected);
  }
  assert.ok(store.booking(params.CallSid));
  socket.close(); await once(socket, 'close');
});
test('unsigned websocket upgrade is rejected', async t => {
  const store = new Store();
  const { server, wss } = createServer({ origin, authToken: token, store });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { wss.close(); await new Promise(r => server.close(r)); store.close(); });
  const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/relay');
  await assert.rejects(once(socket, 'open'), /403/);
});

test('an interrupted model result cannot send stale speech or reserve a slot', async t => {
  const store = new Store();
  let begin, finish;
  const started = new Promise(resolve => { begin = resolve; });
  const { server, wss } = createServer({
    origin, authToken: token, store,
    classify: () => {
      begin();
      return new Promise(resolve => { finish = resolve; });
    }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { wss.close(); await new Promise(r => server.close(r)); store.close(); });
  const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/relay', {
    headers: { 'x-twilio-signature': sign('wss://relay.example/relay') }
  });
  await once(socket, 'open');
  const callSid = 'CA' + 'b'.repeat(32);
  socket.send(JSON.stringify({ type: 'setup', callSid }));
  socket.send(JSON.stringify({ type: 'prompt', voicePrompt: 'list slots', last: true }));
  await started;
  // The following prompt is an exact confirmation, so it does not need the model.
  socket.send(JSON.stringify({ type: 'interrupt' }));
  const reply = once(socket, 'message');
  socket.send(JSON.stringify({ type: 'prompt', voicePrompt: 'confirm booking', last: true }));
  const [raw] = await reply;
  assert.match(JSON.parse(raw.toString()).token, /no time to confirm/);
  finish('LIST');
  assert.equal(store.booking(callSid), undefined);
  socket.close(); await once(socket, 'close');
});
