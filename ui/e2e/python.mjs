// Runs the Python browser checks one after another with the browser from chrome.mjs: node e2e/python.mjs picker.py ...
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromePath } from './chrome.mjs';

const python = process.platform === 'win32' ? 'python' : 'python3';
const chrome = chromePath();
let failed = false;

for (const script of process.argv.slice(2)) {
  console.log(`\n${script}`);
  const path = fileURLToPath(new URL(script, import.meta.url));
  const run = spawnSync(python, [path, '--chrome', chrome], { stdio: 'inherit' });
  if (run.error) console.error(run.error.message);
  if (run.status !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
