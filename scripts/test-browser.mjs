// Lax in a browser on the Mac, for when the phone isn't next to you. On a PRIVATE Lax (own port, temp home):
// `lax open` hands the paired link to the browser and never prints the token; a tab counts as you being reachable;
// and, in a headless Chrome when there is one, a question is answered by a click or by typing, and typing reaches Lax.
// Then the same page as the Android app shows it on the open phone (touch, no keyboard at hand): tap the line and type.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = 7797, LAX = `http://127.0.0.1:${PORT}`, HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lax-browser-')));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = await fn(); if (v) return v; } return fn(); };

process.env.LAX_HOME = HOME; delete process.env.LAX_DATA;
const { askPhone } = await import('../lib/ask.mjs');

// What stands in for the browser: it writes down the link it was handed.
const OPENED = path.join(HOME, 'opened.txt'), OPENER = path.join(HOME, 'opener.mjs');
fs.writeFileSync(OPENER, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(OPENED)}, process.argv.slice(2).join(' '));\n`);
const ENV = { ...process.env, LAX_HOME: HOME, LAX_PORT: String(PORT), LAX_URL: LAX, LAX_PUBLIC_URL: '', LAX_MIGRATE_AFTER: '9999', LAX_OPEN: `${process.execPath} ${OPENER}` };
delete ENV.LAX_DATA;
const run = (file, args = [], env = ENV) => new Promise((resolve) => { const p = spawn(process.execPath, [path.join(ROOT, file), ...args], { env }); let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => resolve({ code, out: out.trim() })); });

const never = await run('bin/lax-open.mjs');
check('lax open before Lax ever ran → says so, opens nothing', never.code === 1 && /never run/.test(never.out) && !fs.existsSync(OPENED), never.out);

const server = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.mjs')], { env: ENV, stdio: 'ignore' });
let chrome = null, profile = null;
process.on('exit', () => { server.kill(); chrome?.kill(); for (const d of [HOME, profile]) if (d) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });
for (let i = 0; i < 50 && !fs.existsSync(path.join(HOME, 'secrets', 'token')); i++) await sleep(100);
for (let i = 0; i < 50; i++) { try { await fetch(LAX + '/'); break; } catch { await sleep(100); } }
const TOKEN = fs.readFileSync(path.join(HOME, 'secrets', 'token'), 'utf8').trim();

const down = await run('bin/lax-open.mjs', [], { ...ENV, LAX_PORT: '1' });
check('Lax not running → says so, opens nothing, no token', down.code === 1 && /isn't running/.test(down.out) && !down.out.includes(TOKEN) && !fs.existsSync(OPENED), down.out);
const open = await run('bin/claude-lax.mjs', ['open']);
const link = fs.existsSync(OPENED) ? fs.readFileSync(OPENED, 'utf8') : '';
check('lax open hands the browser the paired link', open.code === 0 && link === `http://localhost:${PORT}/?t=${TOKEN}`, link.replace(TOKEN, '<token>'));
check('…and never prints the token', !!open.out && !open.out.includes(TOKEN), open.out);

const page = await (await fetch(link.replace('localhost', '127.0.0.1'))).text(), js = fs.readFileSync(path.join(ROOT, 'public', 'lax.js'), 'utf8');
check('the page has a line to type on, on the open phone and in a browser', /<form id="say">.*<input[^>]* id="sayText"/.test(page) && /body\.big #say \{ display:flex/.test(page) && /const KEYS = !NATIVE &&/.test(js));

// A tab on the Mac is somewhere to ask: with none, a job's question comes straight back; with one, it is shown there.
check('no tab, no phone → no answer, and why', /no phone is connected/.test((await askPhone('Ship?', { url: LAX, token: TOKEN })).none || ''));

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
if (!CHROME || typeof WebSocket === 'undefined') console.log('· no Chrome here: the page itself was not driven (set CHROME to its path)');
else {
  // A private headless Chrome, driven over its debugging port: no dependencies.
  const DEBUG = 9357; profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lax-chrome-'));
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
  const target = await until(() => fetch(`http://127.0.0.1:${DEBUG}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page'), () => null), 15000);
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map(), errors = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d.result ?? d); waiting.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.split('\n')[0] ?? d.params.exceptionDetails.text); };
  const cdp = (method, params = {}) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.value;
  const type = async (text) => { for (const ch of text) await cdp('Input.dispatchKeyEvent', { type: 'char', text: ch }); };
  const key = async (k, code) => { for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: code, ...(t === 'keyDown' && k === 'Enter' && { text: '\r' }) }); };
  const click = async (sel) => { const at = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, ...at, button: 'left', clickCount: 1 }); };
  await cdp('Runtime.enable'); await cdp('Page.enable');
  // What would open a pop-up is counted instead: the browser's mic permission (getUserMedia, speech recognition) and prompt().
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.asked = { mic: 0, speech: 0, prompt: 0 };
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { asked.mic++; return Promise.reject(new DOMException('counted', 'NotAllowedError')); };
    for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) if (window[k]) window[k].prototype.start = function () { asked.speech++; };
    window.prompt = () => { asked.prompt++; return null; };
    // ?app: the page as the Android app shows it. Its bridge (LaxBridge.kt) is stood in for, and every call to it counted.
    if (new URLSearchParams(location.search).has('app')) { window.nativeCalls = {};
      const says = { isNative: true, insets: '{}', recall: '', takeAudio: '', nightMode: true };
      window.LaxNative = new Proxy({}, { get: (_, k) => (...a) => { nativeCalls[k] = (nativeCalls[k] || 0) + 1; return says[k]; } }); }` });
  const popups = () => js(`JSON.stringify(asked)`), NONE = '{"mic":0,"speech":0,"prompt":0}';
  await cdp('Page.navigate', { url: link }); // as `lax open` hands it over: "tap to wake" first

  check('waking it promises sound, not the mic', await until(() => js(`typeof sayText !== 'undefined' && document.querySelector('#wake small')?.textContent === '(unlocks sound)'`)), await js(`document.querySelector('#wake')?.textContent`));
  await click('#wake');
  check('…and asks the browser for nothing', await until(() => js(`!document.querySelector('#wake')`)) && await popups() === NONE, await popups());
  check('the tab links to Lax and shows it awake', await until(() => js(`typeof linkedOnce !== 'undefined' && linkedOnce && !macAsleep && !document.querySelector('#wake')`)));
  check('…the token leaves the address bar', await js(`location.search`) === '' || !(await js(`location.href`)).includes(TOKEN));
  check('…with a line to type on under the terminal', await js(`(() => { const r = document.querySelector('#say').getBoundingClientRect(), t = document.querySelector('#term').getBoundingClientRect();
    return document.body.classList.contains('keys') && r.height > 10 && r.top >= t.bottom - 1 && r.bottom <= innerHeight; })()`));

  // Typing to Lax: the words go where the voice would, marked as typed. (The talk itself is caught here: no assistant runs.)
  await js(`{ const real = api; api = (p, b) => p === '/api/talk' ? (window.typed = b, Promise.resolve({ ok: true })) : real(p, b); 0 }`);
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', text: 'w' }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW' });
  check('a letter key starts the line', await js(`document.activeElement.id === 'sayText' && sayText.value === 'w'`), await js(`document.activeElement.id + ':' + sayText.value`));
  await type('hat is on today?'); await key('Enter', 13);
  check('Enter sends it to Lax as typed, and clears the line', await until(() => js(`window.typed && window.typed.text === 'what is on today?' && window.typed.voice === false && window.typed.target === 'background' && sayText.value === ''`)), await js(`JSON.stringify(window.typed || null)`));

  // A scheduled job asks: the tab shows the options, a click answers.
  const asked = askPhone('Send the PagerDuty application?', { url: LAX, token: TOKEN, options: ['Send it', 'Skip', 'Later'], header: 'job agent' });
  const shown = await until(() => js(`document.querySelector('#bubble').classList.contains('question') && [...document.querySelectorAll('#bubble .opt')].map((b) => b.textContent).join('|')`));
  check('a question shows in the tab with its options', shown === 'Send it|Skip|Later', String(shown));
  check('…and the tab\'s title counts it', await until(() => js(`document.title.startsWith('(1) ')`)), await js(`document.title`));
  await js(`document.querySelectorAll('#bubble .opt')[1].click()`);
  check('a click answers it', (await asked).answer === 'Skip');
  check('…and the title is back', await until(() => js(`!document.title.startsWith('(')`)), await js(`document.title`));

  // An answer of your own: "other", typed.
  const asked2 = askPhone('Which role first?', { url: LAX, token: TOKEN, options: ['Platform', 'Data'] });
  await until(() => js(`document.querySelector('#bubble').classList.contains('question') && /Which role/.test(document.querySelector('#bubble .text').textContent)`));
  await js(`document.querySelector('#bubble .other').click()`);
  check('"other" asks for it on the line, without the mic', await js(`document.activeElement.id === 'sayText' && !listening && /answer/.test(sayText.placeholder)`), await js(`sayText.placeholder`));
  await type('the Lisbon one'); await key('Enter', 13);
  check('what you type is the answer', (await asked2).answer === 'the Lisbon one');
  check('…and it did not go to Lax as talk', await js(`window.typed.text`) === 'what is on today?');

  // Esc gives the question back its buttons; the next line is talk again.
  const asked3 = askPhone('Run it now?', { url: LAX, token: TOKEN });
  await until(() => js(`/Run it now/.test(document.querySelector('#bubble .text').textContent)`));
  await js(`document.querySelector('#bubble .other').click()`); await key('Escape', 27);
  check('Esc cancels "other"', await js(`answerHook === null && document.activeElement.id !== 'sayText' && /other/.test(document.querySelector('#bubble .other').textContent)`));
  await js(`document.querySelectorAll('#bubble .opt')[0].click()`);
  check('…and a click still answers', (await asked3).answer === 'Yes');

  // All of that without a pop-up. The mic is asked for when you tap Lax to talk, and only then; blocked, the line takes over.
  check('typing and answering never asked for the mic, nor opened a dialog', await popups() === NONE, await popups());
  const hasSpeech = await js(`!!SR`);
  if (!hasSpeech) console.log('· this Chrome has no speech recognition: tapping Lax was not driven');
  else {
    await click('#stage');
    check('a tap on Lax is what asks for the mic', await until(() => js(`listening && asked.speech === 1 && asked.mic === 0 && asked.prompt === 0`)), await popups());
    await js(`rec.onerror({ error: 'not-allowed' })`);
    check('the mic blocked → it says so and the line takes over, no dialog', await js(`!listening && document.activeElement.id === 'sayText' && asked.prompt === 0 && /type below/.test(document.querySelector('#bubble .text').textContent)`), await js(`document.querySelector('#bubble .text').textContent`));
    await js(`sayText.blur()`);
  }

  // The phone's sizes keep the phone's page: no line on the cover screen, none without a keyboard.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 512, height: 260, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  check('no line on the cover screen', await js(`getComputedStyle(document.querySelector('#say')).display`) === 'none');
  check('nothing broke on the page', errors.length === 0, errors.join(' | '));

  // ---- The Android app, phone open (the Flip's inner screen): touch, no keyboard at hand. The same line, tapped. ----
  await cdp('Emulation.setDeviceMetricsOverride', { width: 360, height: 880, deviceScaleFactor: 3, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: `http://localhost:${PORT}/?app` });
  const tap = async (sel) => { const at = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(120); };
  const mic = () => js(`(nativeCalls.listenFor || 0) + (nativeCalls.listen || 0)`);
  const rects = () => js(`(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(), s = q('#say'), t = q('#top'), m = q('#term');
    return { say: [Math.round(s.top), Math.round(s.bottom)], top: [Math.round(t.top), Math.round(t.bottom)], term: Math.round(m.height), h: innerHeight }; })()`);
  check('in the app, phone open: awake without a tap, and no keyboard assumed', await until(() => js(`typeof linkedOnce !== 'undefined' && linkedOnce && !!NATIVE && !KEYS && !document.querySelector('#wake') && document.body.classList.contains('big')`)), await js(`document.body.className`));
  await js(`{ const real = api; api = (p, b) => p === '/api/talk' ? (window.typed = b, Promise.resolve({ ok: true })) : real(p, b); 0 }`);
  const before = await rects();
  check('…the line to type on is there, under the terminal, with a send button', await js(`(() => { const f = getComputedStyle(document.querySelector('#say')), b = document.querySelector('#say button').getBoundingClientRect(), r = document.querySelector('#say').getBoundingClientRect();
    return f.display === 'flex' && r.height >= 40 && r.bottom <= innerHeight && b.width > 20 && r.top >= document.querySelector('#term').getBoundingClientRect().bottom - 1; })()`), JSON.stringify(before));
  check('…big enough that the phone doesn\'t zoom in on it, and its keyboard helps', await js(`parseFloat(getComputedStyle(sayText).fontSize) >= 16 && sayText.autocapitalize === 'sentences' && sayText.spellcheck && sayText.enterKeyHint === 'send'`));
  await tap('#sayText');
  check('a tap on the line starts it, not the mic', await js(`document.activeElement.id === 'sayText' && !listening`) && await mic() === 0);
  await js(`laxOnKeyboard(310)`); // what the app reports when Android's keyboard is up (MainActivity.kt)
  const up = await rects();
  check('the keyboard comes up: the line sits on it, Lax\'s half stays put', up.say[1] === 880 - 310 && up.top.join() === before.top.join() && up.term > 20 && await js(`document.body.classList.contains('big') && document.body.classList.contains('kb')`), JSON.stringify(up));
  await type('On my way'); await key('Enter', 13);
  check('the keyboard\'s send sends it to Lax as typed', await until(() => js(`window.typed && window.typed.text === 'On my way' && window.typed.voice === false && window.typed.target === 'background' && sayText.value === ''`)), await js(`JSON.stringify(window.typed || null)`));
  check('…and the line lets go, so the keyboard closes', await js(`document.activeElement.id !== 'sayText' && !document.body.classList.contains('kb')`));
  await js(`laxOnKeyboard(0)`);
  check('…and the page is as it was', JSON.stringify(await rects()) === JSON.stringify(before), JSON.stringify(await rects()));

  // Lax is right above the line: while you type, a tap on it only closes the keyboard.
  await tap('#sayText'); await js(`laxOnKeyboard(310)`); await type('never mind');
  await tap('#stage');
  check('typing, a tap on Lax closes the keyboard and opens no mic', await js(`document.activeElement.id !== 'sayText' && !listening && sayText.value === 'never mind'`) && await mic() === 0, String(await mic()));
  await js(`laxOnKeyboard(0); sayText.value = ''`);
  await tap('#stage');
  check('…the next tap talks, as before', await until(() => js(`listening`)) && await mic() === 1, String(await mic()));
  await js(`cancelListening()`);

  // A question: "other" is typed here too, sent with the line's own button.
  const asked4 = askPhone('Which flight?', { url: LAX, token: TOKEN, options: ['Morning', 'Evening'] });
  await until(() => js(`document.querySelector('#bubble').classList.contains('question') && /Which flight/.test(document.querySelector('#bubble .text').textContent)`));
  await tap('#bubble .other');
  check('in the app "other" asks for it on the line, without the mic', await js(`document.activeElement.id === 'sayText' && !listening && sayText.placeholder === 'type your answer'`) && await mic() === 1, await js(`document.activeElement.id + ':' + sayText.placeholder`));
  await js(`laxOnKeyboard(310)`); await type('The one at noon'); await tap('#say button');
  check('what you type is the answer', (await asked4).answer === 'The one at noon');
  check('…it did not go to Lax as talk, and the keyboard closes', await js(`window.typed.text === 'On my way' && document.activeElement.id !== 'sayText'`));
  await js(`laxOnKeyboard(0)`);

  // The phone's back key closes the keyboard: the question has its buttons back.
  const asked5 = askPhone('Book it?', { url: LAX, token: TOKEN });
  await until(() => js(`/Book it/.test(document.querySelector('#bubble .text').textContent)`));
  await tap('#bubble .other'); await js(`laxOnKeyboard(310)`); await js(`laxOnKeyboard(0)`);
  check('closing the keyboard cancels "other"', await js(`answerHook === null && document.activeElement.id !== 'sayText' && /other/.test(document.querySelector('#bubble .other').textContent)`));
  await tap('#bubble .opt');
  check('…and a tap still answers', (await asked5).answer === 'Yes');
  check('typing in the app never opened the mic, nor a dialog', await popups() === NONE && await mic() === 1, await popups());

  // Folded: the cover screen has no room for a keyboard. It keeps voice and its buttons.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 512, height: 260, deviceScaleFactor: 1, mobile: true }); await sleep(300);
  check('no line on the app\'s cover screen', await js(`getComputedStyle(document.querySelector('#say')).display === 'none' && document.body.classList.contains('wide')`));
  check('nothing broke on the app\'s page', errors.length === 0, errors.join(' | '));
  ws.close();
}

console.log(failed ? `\n${failed} check(s) failed` : 'browser: ok');
process.exit(failed ? 1 : 0);
