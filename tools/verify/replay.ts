/** npm run verify:replay -- <file.json>: play one exported submission or replay file locally (tools/verify/replayFile.ts). */
import { readFileSync } from 'node:fs';
import { judgeReplay } from './replayFile';

const file = process.argv[2];
if (!file) {
  console.error('usage: npm run verify:replay -- <submission.json>');
  process.exit(2);
}
let text: string;
try {
  text = readFileSync(file, 'utf8');
} catch (e) {
  console.error(`cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
  process.exit(2);
}
const t0 = performance.now();
const { ok, message } = judgeReplay(text);
console.log(`${message} (${(performance.now() - t0).toFixed(1)} ms)`);
process.exit(ok ? 0 : 1);
