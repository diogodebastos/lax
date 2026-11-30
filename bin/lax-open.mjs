// `lax open`: Lax in a browser on this Mac, for when the phone isn't next to you. It opens the same page the phone
// shows, already paired: questions and approvals to answer, a line to type on, its voice. The link carries Lax's token,
// so it goes straight to the browser and is never printed.
//   lax open     (or: npm run open, in the lax repo)
// LAX_OPEN: another command to open the link with, e.g. LAX_OPEN="open -a Safari".
import { spawnSync } from 'node:child_process';
import { readToken } from '../lib/paths.mjs';

const PORT = Number(process.env.LAX_PORT || 7777);
const token = readToken();
if (!token) { console.log('Lax has never run here: start it first (npm start in the lax repo).'); process.exit(1); }
const up = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
if (!up) { console.log(`Lax isn't running on this Mac (nothing answers on port ${PORT}): start it first (npm start in the lax repo).`); process.exit(1); }

const [cmd, ...args] = (process.env.LAX_OPEN || (process.platform === 'darwin' ? 'open' : 'xdg-open')).split(' ').filter(Boolean);
const r = spawnSync(cmd, [...args, `http://localhost:${PORT}/?t=${token}`], { stdio: 'ignore' });
if (r.error || r.status) { console.log(`Couldn't open a browser (${cmd}). Open http://localhost:${PORT}/pair and click "open Lax".`); process.exit(1); }
console.log(`Lax is open in your browser (http://localhost:${PORT}). Click once to wake it, then type on the line under the terminal, or hold space to talk.`);
process.exit(0);
