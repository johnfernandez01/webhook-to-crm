# Webhook to CRM

A small Node.js (no dependencies, Node 18+) webhook receiver that takes form leads and forwards them to a CRM API safely. It is a demo with a local mock CRM. It is not a client project and no real CRM or customer data is involved.

## What it does

1. **Verifies the sender** with an HMAC-SHA256 signature header (`X-Signature`), using a timing-safe compare.
2. **Validates** the payload (id, name, valid email) and returns `422` with the reasons if it fails.
3. **De-duplicates** by lead id so a re-delivered webhook does not create a second contact.
4. **Maps** the fields to the CRM's contact shape (first/last name, lowercase email, source, notes, external id).
5. **Forwards** to the CRM with an `Idempotency-Key` header and **exponential-backoff retries** on 5xx/429 (no retries on 4xx).
6. **Logs** every decision as one JSON line.

## Run the demo

```bash
node src/demo.js
```

This starts the receiver and the mock CRM, sends five sample webhooks and writes `output/events.jsonl`, `output/contacts.json`, `output/results.json` and `output/report.html`.

| Case | Result |
|---|---|
| Valid lead | `202`, contact created |
| Same lead twice | `200 duplicate`, nothing created |
| CRM returns 503 twice | `202` after 3 attempts |
| Invalid email | `422` |
| Bad signature | `401` |

Run it for real by pointing it at your CRM: `WEBHOOK_SECRET=... CRM_URL=https://crm.example.com node src/receiver.js`. Adjust `toCrmContact()` in `src/receiver.js` to your CRM's field names.

![Sample run](screenshots/sample-run.png)

## Files

- `src/receiver.js`: the receiver (exported `createReceiver` plus a CLI entry point)
- `src/mock-crm.js`: local stand-in CRM that can fail on purpose
- `src/demo.js`: scripted run that produces the `output/` files and report
