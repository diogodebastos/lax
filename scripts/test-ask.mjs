// lib/ask.mjs: a script asks you a question on the phone and gets your tap back. On a PRIVATE Lax (own port, temp home):
// the question's shape, an answer tapped on the phone, nobody connected, and Lax not running.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = 7796, LAX = `http://127.0.0.1:${PORT}`, HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lax-ask-')));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = fn(); if (v) return v; } return fn(); };

process.env.LAX_HOME = HOME; delete process.env.LAX_DATA;
const { question, askPhone } = await import('../lib/ask.mjs');

const q = question('Send the application?', ['Send it', ' Skip ', '', 'Later'], 'job agent with a long name');
check('one question, trimmed options, a short header', q.tool_name === 'AskUserQuestion' && q.tool_input.questions.length === 1
  && q.tool_input.questions[0].options.map((o) => o.label).join('|') === 'Send it|Skip|Later' && q.tool_input.questions[0].header.length <= 12);
check('no options → Yes / No', question('Ship?').tool_input.questions[0].options.map((o) => o.label).join('|') === 'Yes|No');
let threw = ''; try { question('', ['a', 'b']); } catch (e) { threw = e.message; }
check('no question → usage', /usage/.test(threw));
threw = ''; try { question('x', ['only']); } catch (e) { threw = e.message; }
check('one option is not a question', /at least two/.test(threw));

check('Lax not running → no answer, and why', /is it running/.test((await askPhone('Ship?', { url: 'http://127.0.0.1:1', token: 'x' })).none || ''));

const ENV = { ...process.env, LAX_HOME: HOME, LAX_PORT: String(PORT), LAX_URL: LAX, LAX_PUBLIC_URL: '', LAX_MIGRATE_AFTER: '9999' };
delete ENV.LAX_DATA;
const server = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.mjs')], { env: ENV, stdio: 'ignore' });
process.on('exit', () => { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); });
for (let i = 0; i < 50 && !fs.existsSync(path.join(HOME, 'secrets', 'token')); i++) await sleep(100);
for (let i = 0; i < 50; i++) { try { await fetch(LAX + '/'); break; } catch { await sleep(100); } }
const TOKEN = fs.readFileSync(path.join(HOME, 'secrets', 'token'), 'utf8').trim();
const post = (p, b) => fetch(LAX + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lax-token': TOKEN }, body: JSON.stringify(b) }).then((r) => r.json());

check('no phone connected → no answer, and why', /no phone is connected/.test((await askPhone('Ship?', { url: LAX, token: TOKEN })).none || ''));

const phone = [], ac = new AbortController();
(async () => {
  const res = await fetch(`${LAX}/api/stream?t=${TOKEN}`, { signal: ac.signal }); let buf = '';
  for await (const c of res.body) { buf += Buffer.from(c).toString(); let i;
    while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(blk)?.[1], d = /^data: (.*)$/m.exec(blk)?.[1]; if (ev && d) phone.push({ ev, d: JSON.parse(d) }); } }
})().catch(() => {});
await sleep(300);

// The command line, as a script would run it: the phone gets the question, a tap comes back as the printed answer.
const run = (args) => new Promise((resolve) => { const p = spawn(process.execPath, [path.join(ROOT, 'lib', 'ask.mjs'), ...args], { env: ENV }); let out = ''; p.stdout.on('data', (d) => (out += d)); p.on('close', (code) => resolve({ code, out: out.trim() })); });
const asked = run(['Send the PagerDuty application?', '--options', 'Send it|Skip|Later', '--header', 'job agent']);
const bubble = await until(() => phone.find((e) => e.ev === 'bubble' && e.d.kind === 'question' && /PagerDuty/.test(e.d.text)));
check('the phone shows the question with its options', !!bubble && bubble.d.questions[0].options.map((o) => o.label).join('|') === 'Send it|Skip|Later', bubble?.d.text);
await post('/api/decide', { id: bubble.d.id, decision: 'answer', answers: { [bubble.d.questions[0].question]: 'Send it' } });
const got = await asked;
check('your tap comes back as the answer', got.code === 0 && got.out === 'Send it', JSON.stringify(got));

const declined = run(['Run the long job now?']);
const b2 = await until(() => phone.find((e) => e.ev === 'bubble' && /long job/.test(e.d.text || '')));
await post('/api/decide', { id: b2.d.id, decision: 'deny' });
const no = await declined;
check('a decline → "no answer", exit 3', no.code === 3 && /^no answer: declined on the phone/.test(no.out), JSON.stringify(no));

ac.abort();
console.log(failed ? `\n${failed} check(s) failed` : 'ask: ok');
process.exit(failed ? 1 : 0);
