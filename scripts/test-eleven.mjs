// ElevenLabs as Lax's voice (lib/eleven.mjs): what is said, the request that is sent, and that a missing key, a refusal
// or a slow answer gives null (the page then speaks with the device's voice). No key and no network here: fetch is faked.
import * as eleven from '../lib/eleven.mjs';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

check('no key: not ready, and nothing is asked', !eleven.ready({}) && (await eleven.speak('Hello', { env: {}, fetch: () => { throw new Error('asked'); } })) === null);
check('a key from the Mac\'s env: ready, with a default voice and the low-latency model',
  eleven.ready({ ELEVENLABS_API_KEY: ' k ' }) && eleven.config({ ELEVENLABS_API_KEY: ' k ' }).key === 'k' && eleven.config({ ELEVENLABS_API_KEY: 'k' }).model === 'eleven_flash_v2_5');
check('markdown marks and code blocks are not read out', eleven.sayable('**Done**: `npm test` passed.\n```js\nlet a\n```\nAll good.') === 'Done: npm test passed. All good.');
const long = 'This is a sentence. '.repeat(60);
check('a long answer is cut at a sentence end', eleven.sayable(long).length <= eleven.MAX_CHARS && eleven.sayable(long).endsWith('sentence.'));
check('the language goes as a two-letter code, only to the models that take one',
  eleven.langCode('pt-PT') === 'pt' && eleven.langCode('en-US') === 'en' && eleven.langCode('pt-PT', 'eleven_multilingual_v2') === null && eleven.langCode('') === null);
const r = eleven.request('Olá, **Ana**.', { lang: 'pt-PT', key: 'k', voice: 'v 1' }), body = JSON.parse(r.init.body);
check('the request: the voice in the path, the key in its header, the text cleaned, MP3 back',
  r.url === 'https://api.elevenlabs.io/v1/text-to-speech/v%201?output_format=mp3_44100_64' && r.init.headers['xi-api-key'] === 'k'
  && body.text === 'Olá, Ana.' && body.model_id === 'eleven_flash_v2_5' && body.language_code === 'pt', JSON.stringify(body));

const env = { ELEVENLABS_API_KEY: 'k' }; let calls = 0;
const ok = async () => { calls++; return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; };
const a = await eleven.speak('I need you.', { env, fetch: ok }), b = await eleven.speak('I need you.', { env, fetch: ok });
check('audio comes back as a Buffer, and the same line is not asked for twice', Buffer.isBuffer(a) && a.length === 3 && b === a && calls === 1);
const logs = [];
check('ElevenLabs says no (a bad key, no credit): null, and the reason is logged without the key',
  (await eleven.speak('Something else.', { env, fetch: async () => ({ ok: false, status: 401, text: async () => '{"detail":"invalid"}' }), log: (l) => logs.push(l) })) === null && /401/.test(logs[0]) && !logs[0].includes('xi-api-key'));
check('too slow: null, so the device speaks instead',
  (await eleven.speak('A slow one.', { env, timeoutMs: 30, log: () => {}, fetch: (u, i) => new Promise((_, rej) => { const hold = setTimeout(() => {}, 2000); i.signal.addEventListener('abort', () => { clearTimeout(hold); rej(i.signal.reason); }); }) })) === null);
check('nothing to say: nothing is asked', (await eleven.speak('```\ncode only\n```', { env, fetch: () => { throw new Error('asked'); } })) === null);

console.log(failed ? `\n${failed} failed` : '\nall good');
process.exit(failed ? 1 : 0);
