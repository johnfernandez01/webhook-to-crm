'use strict';
// Runs the receiver + mock CRM, sends 5 sample webhooks, writes output/events.jsonl, output/contacts.json, output/report.html
const fs = require('fs');
const path = require('path');
const { createReceiver, sign } = require('./receiver');
const { createMockCrm } = require('./mock-crm');

const SECRET = 'demo-secret';
const out = path.join(__dirname, '..', 'output');
fs.mkdirSync(out, { recursive: true });
const events = [];
const log = e => events.push({ t: new Date().toISOString(), ...e });

const samples = [
  { label: 'Valid lead', body: { id: 101, name: 'Ava Martinez', email: 'ava@example.com', company: 'Brightside Dental', message: 'Need a quote for a booking form.' } },
  { label: 'Same lead sent twice (duplicate)', body: { id: 101, name: 'Ava Martinez', email: 'ava@example.com' } },
  { label: 'CRM down for first 2 tries (retry with backoff)', body: { id: 102, name: 'Ben Okafor', email: 'ben@example.com', company: 'Okafor Logistics', source: 'landing-page' } },
  { label: 'Invalid email (rejected)', body: { id: 103, name: 'No Email', email: 'not-an-email' } },
  { label: 'Bad signature (rejected)', body: { id: 104, name: 'Eve Mallory', email: 'eve@example.com' }, badSig: true },
];

(async () => {
  const crm = createMockCrm({ failFirstFor: ['ben@example.com'] });
  const receiver = createReceiver({ secret: SECRET, crmUrl: 'http://127.0.0.1:3061', log });
  await new Promise(r => crm.listen(3061, '127.0.0.1', r));
  await new Promise(r => receiver.listen(3060, '127.0.0.1', r));
  const results = [];
  for (const s of samples) {
    const raw = JSON.stringify(s.body);
    const res = await fetch('http://127.0.0.1:3060/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-signature': s.badSig ? 'sha256=deadbeef' : sign(SECRET, raw) },
      body: raw,
    });
    results.push({ label: s.label, status: res.status, response: await res.json() });
  }
  fs.writeFileSync(path.join(out, 'events.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'contacts.json'), JSON.stringify(crm.contacts, null, 2));
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const rows = results.map(r => `<tr><td>${esc(r.label)}</td><td class="s${String(r.status)[0]}">${r.status}</td><td><code>${esc(JSON.stringify(r.response))}</code></td></tr>`).join('');
  const ev = events.map(e => esc(JSON.stringify(e))).join('\n');
  const ct = esc(JSON.stringify(crm.contacts, null, 2));
  fs.writeFileSync(path.join(out, 'report.html'), `<!doctype html><meta charset="utf-8"><title>Webhook to CRM demo run</title>
<style>body{font:14px system-ui,sans-serif;margin:0;background:#f4f6f9;color:#14213d}header{background:#0f2a4a;color:#fff;padding:22px 32px}h1{margin:0;font-size:22px}header p{margin:6px 0 0;opacity:.8}main{padding:24px 32px;display:grid;gap:20px}section{background:#fff;border-radius:10px;padding:16px 20px;box-shadow:0 1px 3px #0002}h2{margin:0 0 10px;font-size:15px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:7px 8px;border-bottom:1px solid #e6e9ef;vertical-align:top}.s2{color:#1a7f37;font-weight:700}.s4,.s5{color:#c0392b;font-weight:700}pre{margin:0;background:#0d1b2a;color:#d6e4f0;padding:12px;border-radius:8px;font-size:12px;overflow:auto;white-space:pre-wrap}.cols{display:grid;grid-template-columns:1.2fr 1fr;gap:20px}</style>
<header><h1>Webhook to CRM: sample run</h1><p>Demo data and a local mock CRM. Not a client project. Generated ${new Date().toISOString().slice(0, 10)}.</p></header>
<main><section><h2>Webhooks sent and receiver responses</h2><table><tr><th>Case</th><th>HTTP</th><th>Response</th></tr>${rows}</table></section>
<div class="cols"><section><h2>Event log (events.jsonl)</h2><pre>${ev}</pre></section><section><h2>Contacts stored in the mock CRM</h2><pre>${ct}</pre></section></div></main>`);
  console.log(results.map(r => r.status + '  ' + r.label).join('\n'));
  console.log('\nCRM contacts created:', crm.contacts.length);
  receiver.close(); crm.close();
})();
