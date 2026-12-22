// Model output can suggest an intent. It cannot authorize a booking.
export function parseIntent(text) {
  const match = String(text).trim().toUpperCase().match(/^(LIST|SELECT|CANCEL|HELP|UNKNOWN)\b/);
  return match?.[1] ?? 'UNKNOWN';
}

export function localRules(text) {
  const s = text.toLowerCase();
  if (/\bcancel\b/.test(s)) return 'CANCEL';
  if (/\b(first|second|third|one|two|three|1|2|3|ten|four|fourteen|sixteen|10|14|16)\b/.test(s)) return 'SELECT';
  if (/\b(available|availability|times|slots|list|appointments|schedule|book)\b/.test(s)) return 'LIST';
  if (/\b(help|how|what)\b/.test(s)) return 'HELP';
  return 'UNKNOWN';
}

// A local sentence encoder matches paraphrases to examples. The result is only
// an intent hint. Booking and cancellation still require explicit commands.
const examples = {
  LIST: ['What times are available?', 'Show me the free appointment slots.', 'When can I come in?', 'What openings do you have?'],
  SELECT: ['I choose the first option.', 'I would like the second slot.', 'Book option three.'],
  CANCEL: ['Please cancel my booking.', 'I want to remove my reservation.', 'Cancel my appointment.'],
  HELP: ['How does this work?', 'What can you help me with?', 'Explain the booking process.']
};

export function createLocalModel() {
  let resources;
  const classify = async text => {
    if (!resources) resources = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = process.env.MODEL_CACHE || '.cache/transformers';
      const encoder = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        revision: '751bff37182d3f1213fa05d7196b954e230abad9', dtype: 'q8'
      });
      const entries = Object.entries(examples).flatMap(([intent, phrases]) =>
        phrases.map(phrase => ({ intent, phrase })));
      const vectors = await encoder(entries.map(e => e.phrase), { pooling: 'mean', normalize: true });
      const width = vectors.dims[1];
      return { encoder, entries: entries.map((e, i) => ({
        intent: e.intent, vector: vectors.data.slice(i * width, (i + 1) * width)
      })) };
    })();
    const { encoder, entries } = await resources;
    const query = await encoder(String(text).slice(0, 500), { pooling: 'mean', normalize: true });
    const scores = new Map();
    for (const { intent, vector } of entries) {
      let score = 0;
      for (let i = 0; i < vector.length; i++) score += vector[i] * query.data[i];
      scores.set(intent, Math.max(scores.get(intent) ?? -1, score));
    }
    const ranked = [...scores].sort((a, b) => b[1] - a[1]);
    return ranked[0][1] >= 0.40 && ranked[0][1] - ranked[1][1] >= 0.04
      ? ranked[0][0] : 'UNKNOWN';
  };
  classify.close = async () => {
    if (resources) { const { encoder } = await resources; await encoder.dispose(); }
  };
  return classify;
}
