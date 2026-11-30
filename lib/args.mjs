// What `lax …` hands to Claude Code: the channel flag first, then whatever you typed.
// The flag takes a list, so a prompt right after it (`lax 'fix the tests'`) would be read as one more channel and
// refused ("entries must be tagged"). `--` ends the list, so the prompt arrives as a prompt.
// Options you type (`lax --resume <id>`, `lax -c`) end the list by themselves and pass through unchanged.
export const CHANNEL = ['--dangerously-load-development-channels', 'server:lax'];
export function laxArgs(argv = []) {
  return [...CHANNEL, ...(argv.length && !argv[0].startsWith('-') ? ['--', ...argv] : argv)];
}
