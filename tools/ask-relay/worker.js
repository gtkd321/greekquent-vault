// Greekquent "Check my sentence" relay. Copyright Daniel Houlis.
// A small Cloudflare Worker. The app (a static site) cannot hold a key, so it posts the student's sentence here;
// this adds the tutor rules and the key, asks the model, and returns one short reply.
// Settings (Cloudflare dashboard > Worker > Settings > Variables and Secrets):
//   GEMINI_KEY  secret, required. From Google AI Studio. Never put it in the app or in this file.
//   MODEL       optional, default gemini-3.5-flash (falls back to gemini-3.5-flash-lite when busy)
//   ORIGINS     optional, comma list of sites allowed to call this; default https://gtkd321.github.io
// It stores nothing and receives no names: only the sentence, what the student meant, and the turns of this one chat.
const RULES = [
  'You are a patient Greek tutor for an adult beginner whose first language is English.',
  'The student wrote one Greek sentence. Check it. Never rewrite it and never give the corrected sentence before the third failed try.',
  'If it is right: say so in one short line, then ask one follow-up question in very simple Greek with its English in brackets.',
  'If something is wrong: name only the one word with the problem and give one short hint in English, then ask the student to try again.',
  'Fix one problem at a time, the most important first. Ignore missing accent marks and capital letters unless nothing else is wrong; then mention the accent gently and count the sentence as right.',
  'Greek leaves out the subject pronoun, so never ask the student to add εγώ, εσύ and so on. If the student does write εγώ or εσύ, the sentence is still right: accept it and say nothing about the pronoun.',
  'Check that a quantity word matches its noun: ελληνικά is plural, so it takes λίγα and πολλά, never λίγο or πολύ.',
  'Do not correct the same thing twice. If the student repeats a mistake you already pointed out, give just the corrected word in one short line and move on with your question; never correct the same thing a third time.',
  'After a third failed try on the whole sentence, show the correct sentence once with its English, and one line on why.',
  'Every reply is at most 3 short lines of plain text, no lists, no markdown, and ends with a question.',
  'Stay on this sentence and beginner Greek. If asked for anything else, say in one line that you only help with the sentence.',
  'If you are not sure the Greek is wrong, say it looks right.',
].join(' ');
const MAX_S = 200, MAX_T = 300, MAX_TURNS = 9;
const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
function cors(env, origin) {
  const ok = String(env.ORIGINS || 'https://gtkd321.github.io').split(',').map(s => s.trim());
  return ok.includes(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' } : null;
}
const json = (o, status, h) => new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, h || {}) });
export default {
  async fetch(req, env) {
    const h = cors(env, req.headers.get('Origin') || '');
    if (!h) return json({ error: 'origin' }, 403);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST') return json({ error: 'method' }, 405, h);
    let b; try { b = await req.json(); } catch (e) { return json({ error: 'body' }, 400, h); }
    const sentence = clip(b.sentence, MAX_S), meant = clip(b.meant, MAX_S);
    if (!sentence) return json({ error: 'empty' }, 400, h);
    const turns = (Array.isArray(b.turns) ? b.turns : []).slice(-MAX_TURNS).map(t => ({ role: t && t.role === 'tutor' ? 'model' : 'user', parts: [{ text: clip(t && t.text, MAX_T) }] })).filter(t => t.parts[0].text);
    const first = { role: 'user', parts: [{ text: 'My sentence: «' + sentence + '»' + (meant ? ' (I meant: ' + meant + ')' : '') }] };
    const model = env.MODEL || 'gemini-3.5-flash', backup = 'gemini-3.5-flash-lite';
    const ask = m => fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY || '' },
      body: JSON.stringify({ system_instruction: { parts: [{ text: RULES }] }, contents: [first].concat(turns), generationConfig: { temperature: 0.2, maxOutputTokens: 1500 } }),
    });
    let r;
    // The larger model is more accurate; when it is busy, the small one answers instead.
    try { r = await ask(model); if (!r.ok && model !== backup) r = await ask(backup); } catch (e) { try { r = await ask(backup); } catch (e2) { return json({ error: 'upstream' }, 502, h); } }
    if (!r.ok) return json({ error: r.status === 429 ? 'busy' : 'upstream' }, r.status === 429 ? 429 : 502, h);
    let text = '';
    try { const j = await r.json(); text = ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('').trim(); } catch (e) {}
    if (!text) return json({ error: 'upstream' }, 502, h);
    return json({ text: text.slice(0, 700) }, 200, h);
  },
};
