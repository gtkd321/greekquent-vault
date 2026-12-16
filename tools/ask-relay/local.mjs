// Runs the same worker on this computer for testing: node local.mjs [port]. MOCK=1 answers without a model.
import http from 'node:http';
import worker from './worker.js';
const port = +process.argv[2] || 8840, env = { GEMINI_KEY: process.env.GEMINI_KEY || 'x', MODEL: process.env.MODEL, ORIGINS: process.env.ORIGINS || 'http://localhost:8820' };
if (process.env.MOCK) { const real = globalThis.fetch; globalThis.fetch = async (u, o) => { if (!String(u).includes('generativelanguage')) return real(u, o);
  if (process.env.MOCK === '429') return new Response('{}', { status: 429 });
  const b = JSON.parse(o.body), n = b.contents.length; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: n === 1 ? 'Close. Look at the word «θέλω»: who wants it?\nCan you try again?' : 'Σωστά. Τι θέλεις να πιεις; (What do you want to drink?)' }] } }] }), { status: 200 }); }; }
http.createServer(async (q, s) => { const body = await new Promise(r => { const c = []; q.on('data', d => c.push(d)); q.on('end', () => r(Buffer.concat(c))); });
  const r = await worker.fetch(new Request('http://localhost' + q.url, { method: q.method, headers: q.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(q.method) ? undefined : body }), env);
  s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer())); }).listen(port, () => console.log('relay on ' + port));
