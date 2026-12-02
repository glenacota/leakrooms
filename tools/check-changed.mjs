import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

function git(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr || `git ${args[0]} failed with status ${result.status}`);
  }
  return result.stdout.split('\0').filter(Boolean);
}

function changedFiles() {
  const base = process.env.CHECK_BASE_SHA;
  if (base && /^0+$/.test(base)) return git(['ls-files', '-z']);
  if (base) {
    return git(['diff', '--name-only', '-z', '--diff-filter=ACMR', `${base}...HEAD`]);
  }
  return [
    ...git(['diff', '--name-only', '-z', '--diff-filter=ACMR', 'HEAD']),
    ...git(['ls-files', '--others', '--exclude-standard', '-z']),
  ];
}

export function filterCodeFiles(files) {
  return [...new Set(files)].filter((file) => /\.(?:js|mjs)$/.test(file));
}

function main() {
  const [mode] = process.argv.slice(2);
  const tool = {
    lint: ['eslint/bin/eslint.js', []],
    format: ['prettier/bin/prettier.cjs', ['--check']],
  }[mode];

  if (!tool) throw new Error('Usage: node tools/check-changed.mjs <lint|format>');

  const files = filterCodeFiles(changedFiles());
  if (files.length === 0) {
    console.log('No changed JavaScript files.');
    return;
  }

  const [entry, args] = tool;
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, 'node_modules', entry), ...args, ...files],
    { cwd: ROOT, stdio: 'inherit' }
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (IS_MAIN) main();
