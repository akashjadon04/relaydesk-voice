import { localRules } from './model.js';
import { speakSlot } from './store.js';

function normalize(s) {
  return String(s).toLowerCase().trim().replace(/[.!?,]/g, '').replace(/\s+/g, ' ');
}
function selectedIndex(s, offered) {
  const ordinal = s.match(/\b(first|second|third)\b/);
  if (ordinal) return ['first', 'second', 'third'].indexOf(ordinal[1]);
  const option = s.match(/\b(?:option|slot|number)\s+(one|two|three|1|2|3)\b/) ||
    s.match(/^(?:the )?(one|two|three|1|2|3)$/);
  if (option) return ({ one: 0, two: 1, three: 2, '1': 0, '2': 1, '3': 2 })[option[1]];
  const hours = { ten: 10, fourteen: 14, sixteen: 16, '10': 10, '14': 14, '16': 16 };
  const found = s.match(/\b(ten|fourteen|sixteen|10|14|16)\b/);
  if (found) {
    const matches = offered.map((slot, i) => new Date(slot).getUTCHours() === hours[found[1]] ? i : -1).filter(i => i >= 0);
    return matches.length === 1 ? matches[0] : -1;
  }
  return -1;
}
export class BookingAgent {
  constructor(store, callId, { classify, now = () => new Date() } = {}) {
    this.store = store; this.callId = callId; this.classify = classify;
    this.now = now; this.offered = []; this.pending = null;
  }
  list() {
    this.offered = this.store.available(this.now());
    this.pending = null;
    return this.offered.length
      ? 'Available times are ' + this.offered.map((slot, i) => `option ${i + 1}, ${speakSlot(slot)}`).join('; ') + '. Which would you prefer?'
      : 'There are no available times right now.';
  }
  async handle(input, isCurrent = () => true) {
    const s = normalize(input).slice(0, 500);
    if (!s) return null;
    const confirm = /^(yes|yes confirm|confirm|please confirm|confirm booking|confirm my booking|yes please|yes book it)$/.test(s);
    const cancel = /^(cancel booking|cancel my booking|cancel appointment|cancel my appointment)$/.test(s);
    let intent = localRules(s);
    if (!confirm && !cancel && this.classify) {
      try {
        const modelIntent = await this.classify(s);
        if (['LIST', 'SELECT', 'CANCEL', 'HELP'].includes(modelIntent)) intent = modelIntent;
      } catch { /* Local rules remain available if the model fails. */ }
    }
    if (!isCurrent()) return null;
    if (confirm) {
      const existing = this.store.booking(this.callId);
      if (existing) return `You already have a booking for ${speakSlot(existing.slot)}.`;
      if (!this.pending) return 'There is no time to confirm. Please ask for available times first.';
      const slot = this.pending; this.pending = null;
      const result = this.store.reserve(this.callId, slot, this.now());
      return result ? `Confirmed for ${speakSlot(slot)}. Your booking is recorded.` : 'That time is no longer available. ' + this.list();
    }
    if (cancel) {
      this.pending = null;
      return this.store.cancel(this.callId) ? 'Your booking has been canceled.' : 'There is no confirmed booking for this call.';
    }
    this.pending = null;
    const booked = this.store.booking(this.callId);
    if (booked) return `You already have a booking for ${speakSlot(booked.slot)}. Say cancel my booking to cancel it.`;
    if (intent === 'LIST') return this.list();
    if (intent === 'SELECT') {
      const index = selectedIndex(s, this.offered);
      if (index < 0 || !this.offered[index]) return 'Please choose one of the offered options, or ask for available times.';
      this.pending = this.offered[index];
      return `You selected ${speakSlot(this.pending)}. Say confirm booking to reserve it.`;
    }
    if (intent === 'CANCEL') return 'To cancel a confirmed booking, say cancel my booking.';
    return 'I can read available appointment times and reserve one after you confirm. Would you like the available times?';
  }
}
