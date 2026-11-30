// A question for you on the phone, from a script or a scheduled job: it waits for your tap and prints the answer.
//   node lib/ask.mjs "Send the PagerDuty application?" --options "Send it|Skip|Later" [--header "job agent"]
// Prints the option you picked (exit 0), or "no answer: <why>" (exit 3) when nobody answered in time, no phone is
// connected, or Lax isn't running. With no --options it asks Yes / No.
// It can only ask: whatever happens next is up to the caller, so Lax's assistant and scheduled jobs may run it
// without asking first (lib/allow.mjs). A scheduled job's question waits up to ten minutes (hooks/timeouts.mjs).
import fs from 'node:fs';
import { readToken } from './paths.mjs';
import { ASK_MS } from '../hooks/timeouts.mjs';

/** The request body for /api/ask: one question, a few options, as Claude Code's AskUserQuestion would send it. */
export function question(text, options = ['Yes', 'No'], header = 'question') {
  const opts = options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4);
  if (!String(text || '').trim()) throw new Error('usage: node lib/ask.mjs "<question>" [--options "A|B|C"] [--header <word>]');
  if (opts.length < 2) throw new Error('Give at least two options, separated by |.');
  return { tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: String(text).trim(), header: String(header).slice(0, 12), multiSelect: false,
    options: opts.map((label) => ({ label, description: '' })) }] } };
}

/** Ask and wait. → { answer } or { none: why }. */
export async function askPhone(text, { options, header, url = process.env.LAX_URL || 'http://127.0.0.1:7777', token = readToken(), job = process.env.LAX_JOB, cwd = process.cwd() } = {}) {
  if (!token) return { none: 'Lax is not set up on this Mac' };
  const body = { ...question(text, options, header), cwd, session_id: `ask-${process.pid}`, lax_voice: true, ...(job && { lax_job: job }) };
  let r;
  try {
    r = await (await fetch(url + '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lax-token': token }, body: JSON.stringify(body), signal: AbortSignal.timeout(ASK_MS) })).json();
  } catch (e) { return { none: `Lax did not answer (${e.name === 'TimeoutError' ? 'timed out' : 'is it running?'})` }; }
  if (r.decision === 'answer') return { answer: String(Object.values(r.answers || {})[0] ?? '') };
  return { none: r.why || (r.decision === 'deny' ? 'declined on the phone' : 'no answer on the phone in time') };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === new URL(import.meta.url).pathname) {
  const argv = process.argv.slice(2), flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
  const options = flag('--options')?.split('|'), header = flag('--header');
  try {
    const r = await askPhone(argv.join(' '), { options, header });
    if (r.answer) console.log(r.answer); else { console.log(`no answer: ${r.none}`); process.exit(3); }
  } catch (e) { console.error(e.message); process.exit(2); }
}
