# RelayDesk Voice

A local-first appointment assistant using Twilio Conversation Relay. It reads
available UTC appointments, asks the caller to choose, requires explicit
confirmation, and records the reservation in SQLite. A small local sentence
encoder recognizes paraphrases. The model cannot authorize a booking.

## What works

- Twilio TwiML and WebSocket protocol adapter with signature validation against
  the configured public origin.
- Persistent, unique appointment reservations with conflict handling.
- Explicit confirmation, duplicate confirmation handling, and cancellation
  within the same call. Cross-call identity and cancellation are not supported.
- Interruption invalidates pending model responses and unconfirmed selections.
- Optional on-device MiniLM intent inference, with local rules as fallback.
  No model-provider key is needed. The first model load downloads public weights.

## Run locally

Requires Node.js 22.13+ with `node:sqlite`. Node 24 was used for testing.

```sh
npm ci
npm test
npm run demo
npm run model:smoke
MODEL_ENABLED=1 npm run demo
```

The model smoke test downloads the quantized
[MiniLM encoder](https://huggingface.co/Xenova/all-MiniLM-L6-v2) on first use
(about 23 MB), then checks intent examples and a complete local booking.
The model is pinned to a revision. Set `MODEL_CACHE` to change the cache path.
For the protocol tests alone, `npm ci --omit=optional` is sufficient.

## Connect a real Twilio number

1. Enable Conversation Relay in the Twilio console after reviewing its
   predictive and generative AI/ML terms. Configure a Twilio voice number.
2. Deploy the server behind a public HTTPS origin that supports WebSocket
   upgrades. The process must have a persistent writable volume for SQLite.
3. Set `PUBLIC_BASE_URL` to that HTTPS origin, `TWILIO_AUTH_TOKEN` to the
   account auth token in your secret manager, and `MODEL_ENABLED=1`. Optionally
   set `PORT`, `BOOKING_DB`, and `MODEL_CACHE`.
4. Set the number's incoming Voice webhook to `POST /voice` at the public
   origin. Twilio connects to `wss://YOUR_HOST/relay`.
5. Call the number, ask for available times, choose an option, then say
   “confirm booking.” Verify the reservation in the SQLite database.

Twilio numbers and voice usage may incur charges. Never commit credentials.
The server rejects unsigned webhooks and WebSocket upgrades. The automated
protocol tests use locally generated signatures and simulated Twilio messages.
A live phone call and hosted deployment have not been verified.

## Design and limits

The schedule currently offers the next three weekday slots at 10:00, 14:00
and 16:00 UTC, excluding existing reservations. This is a single-instance
example, not a production calendar integration. There is no identity
verification, external calendar sync, SMS, or email. A call can cancel only
its own booking. Do not expose the database or log caller transcripts.

The local encoder compares a caller's utterance with curated intent examples.
Low-similarity or ambiguous matches fall back to rules. Confirmation and
cancellation require exact supported phrases. The server discards responses
superseded by an interruption. SQLite's unique slot constraint prevents
double booking even if two calls select the same time.

## Verification

`npm test` exercises the booking state machine, collision handling,
interruptions, signed HTTP and WebSocket exchanges, and rejected unsigned
connections. `npm run model:smoke` runs actual local inference. `npm run demo`
is a simulated conversation, not a telephone call.

Built for the Twilio Voice AI Hackathon, Track 1. The public contest requires a
live phone number and a public demo video. This repository alone is not a
contest submission.

## References

- [Conversation Relay](https://www.twilio.com/docs/voice/conversationrelay)
- [WebSocket message reference](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)
- [Twilio onboarding](https://www.twilio.com/docs/voice/conversationrelay/onboarding)

Code is MIT licensed. MiniLM model weights are Apache-2.0 licensed.
