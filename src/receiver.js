'use strict';
// Webhook receiver: verify HMAC signature -> validate -> de-duplicate -> map -> POST to CRM with retries.
const http = require('http');
const crypto = require('crypto');

function sign(secret, body) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
}

function validLead(p) {
  const errors = [];
  if (!p || typeof p !== 'object') return ['body must be a JSON object'];
  if (!p.id) errors.push('id is required');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email || '')) errors.push('valid email is required');
  if (!p.name) errors.push('name is required');
  return errors;
}

function toCrmContact(p) {
  const [first, ...rest] = String(p.name).trim().split(/\s+/);
  return {
    first_name: first,
    last_name: rest.join(' ') || '-',
    email: String(p.email).toLowerCase(),
    company: p.company || null,
    source: p.source || 'web-form',
    notes: p.message || '',
    external_id: String(p.id),
  };
}

async function postWithRetry(url, payload, { attempts = 4, baseMs = 100, log }) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': payload.external_id },
        body: JSON.stringify(payload),
      });
      if (res.ok) return { attempt: i, body: await res.json() };
      lastErr = new Error('CRM responded ' + res.status);
      if (res.status < 500 && res.status !== 429) break; // do not retry client errors
    } catch (e) { lastErr = e; }
    log({ event: 'crm_retry', attempt: i, error: lastErr.message, external_id: payload.external_id });
    await new Promise(r => setTimeout(r, baseMs * 2 ** (i - 1)));
  }
  throw lastErr;
}

function createReceiver({ secret, crmUrl, log = () => {} }) {
  const seen = new Set();
  return http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/webhook') {
      res.writeHead(404); return res.end();
    }
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks);
      const given = req.headers['x-signature'] || '';
      const want = sign(secret, raw);
      const ok = given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
      const reply = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (!ok) { log({ event: 'rejected', reason: 'bad_signature' }); return reply(401, { error: 'bad signature' }); }
      let payload;
      try { payload = JSON.parse(raw.toString()); } catch { log({ event: 'rejected', reason: 'bad_json' }); return reply(400, { error: 'invalid JSON' }); }
      const errors = validLead(payload);
      if (errors.length) { log({ event: 'rejected', reason: 'invalid', errors, id: payload && payload.id }); return reply(422, { errors }); }
      if (seen.has(String(payload.id))) { log({ event: 'duplicate_ignored', id: payload.id }); return reply(200, { status: 'duplicate' }); }
      try {
        const out = await postWithRetry(crmUrl + '/contacts', toCrmContact(payload), { log });
        seen.add(String(payload.id));
        log({ event: 'forwarded', id: payload.id, crm_id: out.body.id, attempts: out.attempt });
        return reply(202, { status: 'forwarded', crm_id: out.body.id });
      } catch (e) {
        log({ event: 'failed', id: payload.id, error: e.message });
        return reply(502, { error: 'crm unavailable' });
      }
    });
  });
}

module.exports = { createReceiver, sign, toCrmContact, validLead };

if (require.main === module) {
  const port = process.env.PORT || 3050;
  createReceiver({
    secret: process.env.WEBHOOK_SECRET || 'change-me',
    crmUrl: process.env.CRM_URL || 'http://127.0.0.1:3051',
    log: e => console.log(JSON.stringify({ t: new Date().toISOString(), ...e })),
  }).listen(port, () => console.log('webhook receiver on :' + port));
}
