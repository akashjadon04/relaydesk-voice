import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export class Store {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY, call_id TEXT NOT NULL, slot TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS bookings_call ON bookings(call_id);
    `);
  }
  available(now = new Date()) {
    const slots = [];
    const day = new Date(now);
    for (let n = 0; n < 14 && slots.length < 3; n++) {
      day.setUTCDate(day.getUTCDate() + 1);
      if ([0, 6].includes(day.getUTCDay())) continue;
      for (const hour of [10, 14, 16]) {
        const slot = new Date(day);
        slot.setUTCHours(hour, 0, 0, 0);
        const key = slot.toISOString();
        if (!this.db.prepare('SELECT 1 FROM bookings WHERE slot = ?').get(key)) slots.push(key);
        if (slots.length === 3) break;
      }
    }
    return slots;
  }
  booking(callId) {
    return this.db.prepare('SELECT * FROM bookings WHERE call_id = ?').get(callId);
  }
  reserve(callId, slot, now = new Date()) {
    if (!this.available(now).includes(slot)) return null;
    try {
      const id = randomUUID();
      this.db.prepare('INSERT INTO bookings VALUES (?, ?, ?, ?)').run(id, callId, slot, now.toISOString());
      return { id, call_id: callId, slot };
    } catch (error) {
      if (String(error.message).includes('UNIQUE constraint')) return null;
      throw error;
    }
  }
  cancel(callId) {
    return this.db.prepare('DELETE FROM bookings WHERE call_id = ?').run(callId).changes > 0;
  }
  close() { this.db.close(); }
}

export function speakSlot(value) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true
  }).format(new Date(value)) + ' UTC';
}
