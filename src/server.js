import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import twilio from 'twilio';
import { WebSocketServer, WebSocket } from 'ws';
import { Store } from './store.js';
import { BookingAgent } from './agent.js';
import { createLocalModel } from './model.js';

export function publicOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash ||
      url.username || url.password) throw new Error('PUBLIC_BASE_URL must be an HTTPS origin');
  return url.origin;
}

export function voiceXml(origin) {
  const response = new twilio.twiml.VoiceResponse();
  response.connect().conversationRelay({
    url: origin.replace(/^https:/, 'wss:') + '/relay',
    welcomeGreeting: 'Welcome to RelayDesk. I can help you reserve an appointment. Would you like to hear available times?',
    interruptible: 'any'
  });
  return response.toString();
}

export function createServer({ origin, authToken, store, classify }) {
  origin = publicOrigin(origin);
  if (!authToken || !store) throw new Error('A Twilio auth token and store are required');
  const wsUrl = origin.replace(/^https:/, 'wss:') + '/relay';
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); return;
    }
    if (req.method !== 'POST' || req.url !== '/voice') {
      res.writeHead(404); res.end(); return;
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (Buffer.byteLength(body) > 16384) { res.writeHead(413); res.end(); return; }
    }
    const params = Object.fromEntries(new URLSearchParams(body));
    if (!twilio.validateRequest(authToken, req.headers['x-twilio-signature'] || '', origin + '/voice', params)) {
      res.writeHead(403); res.end(); return;
    }
    res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
    res.end(voiceXml(origin));
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
  server.on('upgrade', (req, socket, head) => {
    // Use the configured public WebSocket URL, never an untrusted Host header.
    if (req.url !== '/relay' ||
        !twilio.validateRequest(authToken, req.headers['x-twilio-signature'] || '', wsUrl, {})) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });
  wss.on('connection', ws => {
    let agent = null, generation = 0;
    const setupTimer = setTimeout(() => { if (!agent) ws.close(1008, 'Setup required'); }, 5000);
    ws.on('close', () => { generation++; clearTimeout(setupTimer); });
    ws.on('error', () => { generation++; });
    ws.on('message', async raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { ws.close(1007, 'Invalid JSON'); return; }
      if (message.type === 'setup') {
        if (agent || !/^CA[0-9a-f]{32}$/i.test(message.callSid || '')) {
          ws.close(1008, 'Invalid setup'); return;
        }
        agent = new BookingAgent(store, message.callSid, { classify });
        clearTimeout(setupTimer); return;
      }
      if (!agent) { ws.close(1008, 'Setup required'); return; }
      if (message.type === 'interrupt') {
        generation++; agent.pending = null; return;
      }
      if (message.type !== 'prompt' || message.last !== true || typeof message.voicePrompt !== 'string') return;
      const current = ++generation;
      try {
        const answer = await agent.handle(message.voicePrompt, () => current === generation && ws.readyState === WebSocket.OPEN);
        if (answer && current === generation && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'text', token: answer, last: true, interruptible: true }));
        }
      } catch {
        if (current === generation && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'text', token: 'I could not complete that request. Please try again.', last: true }));
        }
      }
    });
  });
  return { server, wss };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.PUBLIC_BASE_URL || !process.env.TWILIO_AUTH_TOKEN) {
    console.error('Set PUBLIC_BASE_URL and TWILIO_AUTH_TOKEN. Use npm run demo for offline testing.');
    process.exit(1);
  }
  mkdirSync('data', { recursive: true });
  const store = new Store(process.env.BOOKING_DB || 'data/bookings.sqlite');
  const classify = process.env.MODEL_ENABLED === '1' ? createLocalModel() : undefined;
  if (classify) await classify('When can I come in?');
  const { server } = createServer({
    origin: process.env.PUBLIC_BASE_URL, authToken: process.env.TWILIO_AUTH_TOKEN, store, classify
  });
  server.listen(Number(process.env.PORT || 3000), () => console.log('RelayDesk listening'));
}
