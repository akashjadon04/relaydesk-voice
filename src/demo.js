import { Store } from './store.js';
import { BookingAgent } from './agent.js';
import { createLocalModel } from './model.js';
const store = new Store();
const classify = process.env.MODEL_ENABLED === '1' ? createLocalModel() : undefined;
const agent = new BookingAgent(store, 'demo-call', { classify });
for (const prompt of ['What times are available?', 'I want the second option', 'confirm booking', 'cancel my booking']) {
  console.log('Caller:', prompt);
  console.log('RelayDesk:', await agent.handle(prompt));
}
if (classify?.close) await classify.close();
store.close();
