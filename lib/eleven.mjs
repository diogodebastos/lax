// ElevenLabs as Lax's voice (optional). The phone and the browser speak with the device's own text-to-speech; with an
// ElevenLabs key on the Mac, Lax can speak with an ElevenLabs voice instead: the page asks the Mac for the sentence as
// audio (/api/speak) and plays it, and falls back to the device's voice when there is no key, no network, or it takes
// too long. The key stays on the Mac (~/.lax/secrets/env.json: ELEVENLABS_API_KEY); the phone never sees it.
//   ELEVENLABS_VOICE_ID   which voice (default: a stock voice from the ElevenLabs library)
//   ELEVENLABS_MODEL      default eleven_flash_v2_5: the low-latency model, which also takes a language code
import crypto from 'node:crypto';

const API = 'https://api.elevenlabs.io/v1/text-to-speech';
export const DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb', DEFAULT_MODEL = 'eleven_flash_v2_5', MAX_CHARS = 600;

export const config = (env = process.env) => ({ key: (env.ELEVENLABS_API_KEY || '').trim(), voice: (env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE).trim(), model: (env.ELEVENLABS_MODEL || DEFAULT_MODEL).trim() });
export const ready = (env = process.env) => !!config(env).key;

/** What is said: no markdown marks, no code blocks, one sentence run, and never more than a short paragraph (a long
 *  answer is on the screen; the voice says its start). */
export function sayable(text) {
  const s = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/[`*_#]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length <= MAX_CHARS) return s;
  const cut = s.slice(0, MAX_CHARS), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return (end > 200 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' '))).trim();
}
/** "pt-PT" → "pt". Only the v2.5 models take a language code; the others work the language out themselves. */
export const langCode = (lang, model = DEFAULT_MODEL) => (/_v2_5$/.test(model) ? (String(lang || '').toLowerCase().match(/^[a-z]{2}/) || [null])[0] : null);

/** The request for one sentence, as { url, init }. Pure: the tests read it without a key or a network. */
export function request(text, { lang, key, voice = DEFAULT_VOICE, model = DEFAULT_MODEL } = {}) {
  const language_code = langCode(lang, model);
  return { url: `${API}/${encodeURIComponent(voice)}?output_format=mp3_44100_64`,
    init: { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text: sayable(text), model_id: model, ...(language_code ? { language_code } : {}) }) } };
}

// The same short lines come back often ("I need you.", "Question."): keep the last few as audio.
const cache = new Map(), KEEP = 40;
const keyOf = (text, c, lang) => crypto.createHash('sha1').update([c.voice, c.model, langCode(lang, c.model) || '', sayable(text)].join('\n')).digest('hex');

/** The sentence as MP3 (a Buffer), or null when there is no key, nothing to say, ElevenLabs says no, or it takes
 *  longer than `timeoutMs` (the page then speaks with the device's voice, so a slow network never leaves Lax mute). */
export async function speak(text, { lang, timeoutMs = 6000, env = process.env, fetch: f = fetch, log = console.log } = {}) {
  const c = config(env);
  if (!c.key || !sayable(text)) return null;
  const k = keyOf(text, c, lang), hit = cache.get(k);
  if (hit) { cache.delete(k); cache.set(k, hit); return hit; }
  const { url, init } = request(text, { lang, ...c });
  try {
    const r = await f(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) { log(`[eleven] ${r.status} ${(await r.text().catch(() => '')).slice(0, 160)}`); return null; }
    const audio = Buffer.from(await r.arrayBuffer());
    if (!audio.length) return null;
    cache.set(k, audio); if (cache.size > KEEP) cache.delete(cache.keys().next().value);
    return audio;
  } catch (e) { log(`[eleven] ${e.name === 'TimeoutError' ? 'took too long' : e.message}`); return null; }
}
