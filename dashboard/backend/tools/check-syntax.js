// Syntax check (node --check) over every .js file in src/, test/ and tools/. Exit 1 on the first failure list.
// Usage: npm run check
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.js')) files.push(p);
  }
};
['src', 'test', 'tools'].forEach((d) => walk(path.join(root, d)));
const failed = files.filter((f) => {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    return false;
  } catch (err) {
    console.error(String(err.stderr || err));
    return true;
  }
});
console.log(`${files.length - failed.length}/${files.length} files OK`);
process.exit(failed.length ? 1 : 0);
