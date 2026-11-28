'use strict';
// Tiny stand-in for a CRM REST API (e.g. HubSpot/Pipedrive style). Fails the first call for
// chosen emails so the retry logic can be shown.
const http = require('http');

function createMockCrm({ failFirstFor = [] } = {}) {
  const contacts = [];
  const tries = {};
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/contacts') {
      let b = '';
      req.on('data', c => (b += c));
      req.on('end', () => {
        const c = JSON.parse(b);
        tries[c.email] = (tries[c.email] || 0) + 1;
        if (failFirstFor.includes(c.email) && tries[c.email] <= 2) {
          res.writeHead(503); return res.end('{"error":"temporarily unavailable"}');
        }
        const rec = { id: 'crm_' + String(contacts.length + 1).padStart(4, '0'), ...c };
        contacts.push(rec);
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(rec));
      });
    } else if (req.method === 'GET' && req.url === '/contacts') {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(contacts));
    } else { res.writeHead(404); res.end(); }
  });
  server.contacts = contacts;
  return server;
}
module.exports = { createMockCrm };
