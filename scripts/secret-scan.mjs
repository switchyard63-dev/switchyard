// Scans the working folder for keys, tokens, passwords, personal names and local paths. Exit code 1 if anything is found.
//   node scripts/secret-scan.mjs [extra-term ...]      e.g.  node scripts/secret-scan.mjs yourname
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.gradle', '.idea', '.angular', 'out', '.intellijPlatform', '.kotlin', 'node_modules']);
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.zip', '.jar', '.class', '.lock']);
const KEY_FILES = /(\.pem|\.key|\.crt|\.p12|\.pfx|\.jks|\.keystore)$|(^|[\\/])\.env(\.|$)/i;
const RULES = [
  ['private key block', /BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY/],
  ['AWS key', /AKIA[0-9A-Z]{16}/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['GitLab token', /glpat-[A-Za-z0-9_-]{15,}/],
  ['Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['API key (sk-)', /\bsk-[A-Za-z0-9]{20,}/],
  ['JWT', /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\./],
  ['hard-coded secret', /(password|passwd|secret|api[_-]?key|token|credential)\s*[:=]\s*["'][^"']{8,}["']/i],
  ['Windows user path', /[A-Za-z]:\\\\?Users\\\\?(?!Public|Default|you|user|name|dev|me\b)[A-Za-z0-9._-]+/],
  ['unix home path', /\/(Users|home)\/(?!claude|you|user|name|me\b|runner)[a-z][a-z0-9._-]+\//],
  ['email address', /[A-Za-z0-9._%+-]+@(?!example\.(com|org)|e\.com|switchyard\.local|users\.noreply)[A-Za-z0-9.-]+\.[a-z]{2,}/],
];
for (const t of process.argv.slice(2)) RULES.push([`personal term "${t}"`, new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')]);

const hits = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n); const st = statSync(p);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(n)) walk(p); continue; }
    if (KEY_FILES.test(p)) { hits.push([p, 0, 'key or env file', n]); continue; }
    if (SKIP_EXT.has(extname(n).toLowerCase()) || n === 'package-lock.json' || n === 'secret-scan.mjs' || st.size > 3e6) continue;
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      for (const [what, re] of RULES) if (re.test(line) && !/your (upload )?token|\$\{?[A-Z_]+/.test(line)) hits.push([p, i + 1, what, line.trim().slice(0, 100)]);
    });
  }
})(process.cwd());
for (const [p, l, w, t] of hits) console.log(`${p}:${l}  ${w}  ${t}`);
console.log(hits.length ? `\n${hits.length} finding(s)` : 'clean: nothing found');
process.exit(hits.length ? 1 : 0);
