// The UI ships inside the plugin, so both carry the same version. Exit code 1 if they differ.
//   node scripts/check-version.mjs
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const plugin = /^\s*version\s*=\s*(\S+)/m.exec(read('gradle.properties'))?.[1];
if (!plugin) {
  console.error('There is no version in gradle.properties.');
  process.exit(1);
}
const lock = JSON.parse(read('ui/package-lock.json'));
const versions = {
  'ui/package.json': JSON.parse(read('ui/package.json')).version,
  'ui/package-lock.json': lock.version,
  'ui/package-lock.json, first package': lock.packages[''].version,
};
const wrong = Object.entries(versions).filter(([, version]) => version !== plugin);
for (const [place, version] of wrong) console.error(`${place} says ${version}, but gradle.properties says ${plugin}.`);
if (wrong.length) {
  console.error(`To fix it, in ui/: npm version ${plugin} --no-git-tag-version`);
  process.exit(1);
}
console.log(`The plugin and the UI are both ${plugin}.`);
