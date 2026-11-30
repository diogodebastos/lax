// hooks/lax-hook.mjs, a session of yours wanting a permission: the phone is asked only where your answer decides it.
// On a PRIVATE Lax (own port, temp home), with the hook input Claude Code really sends (2.1: permission_mode, and
// CLAUDE_CODE_ENTRYPOINT in the hook's environment): an interactive session asks, whatever its mode; a headless run
// that isn't Lax's own (claude -p from a script) and "don't ask" mode never do, and the hook says nothing, at once.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = 7793, LAX = `http://127.0.0.1:${PORT}`, HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lax-hook-ask-')));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = fn(); if (v) return v; } return fn(); };

const ENV = { ...process.env, LAX_HOME: HOME, LAX_PORT: String(PORT), LAX_URL: LAX, LAX_PUBLIC_URL: '', LAX_MIGRATE_AFTER: '9999', LAX_ASK_TIMEOUT: '30' };
for (const k of ['LAX_DATA', 'LAX_VOICE', 'LAX_JOB', 'LAX_BUILD', 'LAX_DRAFT', 'LAX_REFLECT', 'LAX_RECALL', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_REMOTE']) delete ENV[k];
const server = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.mjs')], { env: ENV, stdio: 'ignore' });
process.on('exit', () => { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); });
for (let i = 0; i < 50 && !fs.existsSync(path.join(HOME, 'secrets', 'token')); i++) await sleep(100);
for (let i = 0; i < 50; i++) { try { await fetch(LAX + '/'); break; } catch { await sleep(100); } }
const TOKEN = fs.readFileSync(path.join(HOME, 'secrets', 'token'), 'utf8').trim();
const post = (p, b) => fetch(LAX + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lax-token': TOKEN }, body: JSON.stringify(b) }).then((r) => r.json());

const phone = [], ac = new AbortController();
(async () => {
  const res = await fetch(`${LAX}/api/stream?t=${TOKEN}`, { signal: ac.signal }); let buf = '';
  for await (const c of res.body) { buf += Buffer.from(c).toString(); let i;
    while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(blk)?.[1], d = /^data: (.*)$/m.exec(blk)?.[1]; if (ev && d) phone.push({ ev, d: JSON.parse(d) }); } }
})().catch(() => {});
await sleep(300);

// One run of the hook, as Claude Code starts it: where the session runs is in its environment, the rest on stdin.
let n = 0;
function hook(event, { entry, mode = 'default', tool = 'Bash', input, env = {} } = {}) {
  const session = `s-${++n}`, p = spawn(process.execPath, [path.join(ROOT, 'hooks', 'lax-hook.mjs')], { env: { ...ENV, ...(entry && { CLAUDE_CODE_ENTRYPOINT: entry }), ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let out = ''; p.stdout.on('data', (d) => (out += d));
  const t0 = Date.now(), done = new Promise((resolve) => p.on('close', () => resolve({ out: out.trim(), ms: Date.now() - t0 })));
  p.stdin.end(JSON.stringify({ hook_event_name: event, session_id: session, cwd: path.join(HOME, 'proj'), permission_mode: mode, tool_name: tool,
    tool_input: input || { command: `curl -s https://example.com/${session}`, description: 'Fetch a page' } }));
  return { session, done };
}
const bubbleOf = (session, ms) => until(() => phone.find((e) => e.ev === 'bubble' && e.d.session === session && (e.d.kind === 'permission' || e.d.kind === 'question')), ms);
const decision = (out) => { try { return JSON.parse(out).hookSpecificOutput; } catch { return null; } };

// Sessions with you at them: Claude Code only gets here when it is showing its own dialog, whatever the mode.
for (const [entry, mode, name] of [[undefined, 'default', 'a terminal session'], ['claude-desktop', 'auto', 'the desktop app in auto mode'], ['cli', 'acceptEdits', 'a terminal session accepting edits'], ['claude-vscode', 'bypassPermissions', 'an editor session bypassing permissions']]) {
  const h = hook('PermissionRequest', { entry, mode }), b = await bubbleOf(h.session);
  check(`${name} waiting on its dialog → asked on the phone`, !!b && b.d.kind === 'permission' && b.d.actions === true, b?.d.text);
  if (b) await post('/api/decide', { id: b.d.id, decision: 'allow' });
  const r = await h.done;
  check('…and your yes is the answer', decision(r.out)?.hookEventName === 'PermissionRequest' && decision(r.out)?.decision?.behavior === 'allow', r.out);
}

// A headless run from a script (claude -p … --permission-mode acceptEdits --allowedTools …): nobody is at it.
for (const [entry, mode] of [['sdk-cli', 'acceptEdits'], ['sdk-cli', 'default'], ['sdk-cli', 'auto'], ['sdk-ts', 'default'], ['sdk-py', 'bypassPermissions']]) {
  const h = hook('PermissionRequest', { entry, mode }), r = await h.done;
  check(`headless (${entry}, ${mode}) → the hook says nothing, at once`, r.out === '' && r.ms < 3000, `${r.ms}ms ${r.out}`);
  check('…and nothing on the phone', !(await bubbleOf(h.session, 500)));
}
{ const h = hook('PermissionRequest', { entry: 'sdk-cli', tool: 'AskUserQuestion', input: { questions: [{ question: 'Tea or coffee?', header: 'drink', multiSelect: false, options: [{ label: 'Tea' }, { label: 'Coffee' }] }] } }), r = await h.done;
  check('a headless run\'s question isn\'t relayed either', r.out === '' && !(await bubbleOf(h.session, 500)), r.out); }

// "Don't ask" mode denies without asking, wherever it runs.
{ const h = hook('PermissionRequest', { entry: 'cli', mode: 'dontAsk' }), r = await h.done;
  check('"don\'t ask" mode → nothing', r.out === '' && r.ms < 3000 && !(await bubbleOf(h.session, 500)), `${r.ms}ms ${r.out}`); }

// It still tells Lax what the run does (its tab and the terminal), it just doesn't ask.
{ const h = hook('PreToolUse', { entry: 'sdk-cli', mode: 'acceptEdits' }), r = await h.done;
  check('a headless run\'s tools are left to Claude Code', r.out === '', r.out);
  check('…and still show in the terminal', !!(await until(() => phone.find((e) => e.ev === 'feed' && String(e.d.line || '').includes(h.session)))), ''); }

// A question in a session with you at it is still asked, and answered, on the phone.
{ const h = hook('PermissionRequest', { entry: 'claude-desktop', mode: 'auto', tool: 'AskUserQuestion', input: { questions: [{ question: 'Tea or coffee?', header: 'drink', multiSelect: false, options: [{ label: 'Tea' }, { label: 'Coffee' }] }] } });
  const b = await bubbleOf(h.session);
  check('an interactive session\'s question → asked on the phone', b?.d.kind === 'question', b?.d.text);
  if (b) await post('/api/decide', { id: b.d.id, decision: 'answer', answers: { 'Tea or coffee?': 'Tea' } });
  const d = decision((await h.done).out);
  check('…and answered there', d?.decision?.behavior === 'allow' && d.decision.updatedInput?.answers?.['Tea or coffee?'] === 'Tea', JSON.stringify(d)); }

// Lax's own runs are headless too, and the phone is their only way to ask: unchanged.
{ const h = hook('PreToolUse', { entry: 'sdk-cli', env: { LAX_VOICE: '1' } }), b = await bubbleOf(h.session);
  check('Lax\'s own assistant still asks on the phone', b?.d.kind === 'permission', b?.d.text);
  if (b) await post('/api/decide', { id: b.d.id, decision: 'allow' });
  check('…and your yes allows it', decision((await h.done).out)?.permissionDecision === 'allow'); }
{ const h = hook('PermissionRequest', { entry: 'sdk-cli', env: { LAX_VOICE: '1' } }), b = await bubbleOf(h.session);
  check('…its permission requests too', !!b, b?.d.text);
  if (b) await post('/api/decide', { id: b.d.id, decision: 'deny' });
  check('…and your no denies it', decision((await h.done).out)?.decision?.behavior === 'deny'); }
{ const h = hook('PreToolUse', { entry: 'sdk-cli', env: { LAX_JOB: 'no-such-job', LAX_JOB_TOOLS: 'read' } }), b = await bubbleOf(h.session);
  check('a scheduled job still asks on the phone', b?.d.kind === 'permission', b?.d.text);
  if (b) await post('/api/decide', { id: b.d.id, decision: 'deny' });
  const d = decision((await h.done).out);
  check('…and your no denies it', d?.permissionDecision === 'deny' && /said no on the phone/.test(d.permissionDecisionReason), JSON.stringify(d)); }
{ const r = await hook('PreToolUse', { entry: 'sdk-cli', env: { LAX_BUILD: path.join(HOME, 'wt') } }).done;
  check('Lax building is still fenced in, not asked about', decision(r.out)?.permissionDecision === 'deny' && r.ms < 3000, r.out); }
{ const r = await hook('PreToolUse', { entry: 'sdk-cli', tool: 'Read', input: { file_path: path.join(HOME, 'wt', 'a.txt') }, env: { LAX_BUILD: path.join(HOME, 'wt'), LAX_DRAFT: '1' } }).done;
  check('…and drafting a wish still reads', decision(r.out)?.permissionDecision === 'allow', r.out); }

ac.abort();
console.log(failed ? `\n${failed} check(s) failed` : 'hook-ask: ok');
process.exit(failed ? 1 : 0);
