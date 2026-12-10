#!/usr/bin/env node
// Keeps tool credits out of the history: no assistant names or "generated with" lines in commit
// messages, no assistant names in file names, and no home-directory paths in scripts.
// Run by tools/hooks/commit-msg before each commit and by CI over a pull request's commits.
//
//   node tools/check-marks.mjs --message <file>   check one commit message
//   node tools/check-marks.mjs --staged           check the files staged for commit
//   node tools/check-marks.mjs --range <a>..<b>   check every commit message and file in a range
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NAMES = ['claude', 'anthropic', 'chatgpt', 'copilot', 'codex'];
const NAME = new RegExp(`\\b(${NAMES.join('|')})\\b`, 'i');
const MESSAGE = [
  NAME,
  /generated (with|by)\b/i,
  /^co-authored-by:.*(noreply@(anthropic|openai)\.com|\b(gpt|gemini|cursor)\b)/im,
  /\b(claude\.(ai|com)|anthropic\.com|chatgpt\.com)\b/i,
  /\u{1F916}/u,
];
const FILE = new RegExp(`(^|/)[^/]*(${[...NAMES, 'openai', 'gemini', 'cursorrules'].join('|')})[^/]*$`, 'i');
const SCRIPT = /\.(mjs|cjs|js|ts|py|sh|ps1|ya?ml|kts|gradle)$|(^|\/)hooks\//;
const HOME = /(^|[\s'"`=(:])\/(home|Users)\/[A-Za-z0-9._-]+\//;

export function messageProblems(text) {
  const body = text.split('\n').filter((l) => !l.startsWith('#')).join('\n');
  return MESSAGE.filter((re) => re.test(body)).map((re) => `commit message matches ${re}`);
}

export function fileProblems(path) {
  return FILE.test(path) ? [`file name ${path} names an assistant or its settings`] : [];
}

export function lineProblems(path, line) {
  return SCRIPT.test(path) && HOME.test(line) ? [`${path} adds a home-directory path; use a path relative to the repository`] : [];
}

function git(...args) { return execFileSync('git', args, { encoding: 'utf8' }); }

function staged() {
  const out = [];
  for (const path of git('diff', '--cached', '--name-only', '--diff-filter=ACR').split('\n').filter(Boolean)) {
    out.push(...fileProblems(path));
    const added = git('diff', '--cached', '-U0', '--', path).split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'));
    for (const l of added) out.push(...lineProblems(path, l.slice(1)));
  }
  return out;
}

function range(spec) {
  const out = [];
  for (const sha of git('rev-list', '--no-merges', spec).split('\n').filter(Boolean)) {
    out.push(...messageProblems(git('log', '-1', '--format=%B', sha)).map((p) => `${sha.slice(0, 7)}: ${p}`));
  }
  for (const path of git('diff', '--name-only', '--diff-filter=ACR', spec.replace('..', '...')).split('\n').filter(Boolean)) out.push(...fileProblems(path));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, value] = process.argv.slice(2);
  const problems = flag === '--message' ? messageProblems(readFileSync(value, 'utf8'))
    : flag === '--staged' ? staged()
    : flag === '--range' ? range(value)
    : null;
  if (!problems) { console.error('usage: check-marks.mjs --message <file> | --staged | --range <a>..<b>'); process.exit(2); }
  for (const p of problems) console.error(`check-marks: ${p}`);
  if (problems.length) { console.error('check-marks: see CONTRIBUTING.md'); process.exit(1); }
}
