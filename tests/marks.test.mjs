import test from 'node:test';
import assert from 'node:assert/strict';
import { messageProblems, fileProblems, lineProblems } from '../tools/check-marks.mjs';

const ROBOT = String.fromCodePoint(0x1F916);
const HOME = ['', 'home', 'someone', ''].join('/'); // built here so this file passes its own check
const MAC = ['', 'Users', 'someone', ''].join('/');

test('T-MRK-001 a commit message with a tool credit is refused', () => {
  assert.deepEqual(messageProblems('Add the pairing page\n\nBody text.'), []);
  assert.deepEqual(messageProblems('Bump electron from 45.5.0 to 45.6.1'), []);
  assert.deepEqual(messageProblems('Add Gemma 3 to the model bench'), []);
  for (const bad of [
    'Fix\n\nCo-Authored-By: Helper <noreply@anthropic.com>',
    'Fix\n\nCo-authored-by: someone using GPT <x@example.org>',
    'Fix\n\nGenerated with some tool',
    `Fix ${ROBOT}`,
    'Fix\n\nSession: https://claude.ai/code/x',
  ]) assert.notEqual(messageProblems(bad).length, 0, bad);
  assert.deepEqual(messageProblems('Fix\n# Generated with comment lines is ignored'), []);
});

test('T-MRK-002 a file name that carries a tool name is refused', () => {
  assert.deepEqual(fileProblems('tools/check-marks.mjs'), []);
  assert.deepEqual(fileProblems('docs/DESIGN.md'), []);
  for (const bad of ['CLAUDE.md', 'docs/copilot-instructions.md', '.cursorrules', 'notes/chatgpt.txt']) {
    assert.notEqual(fileProblems(bad).length, 0, bad);
  }
});

test('T-MRK-003 a home-directory path in a script is refused, elsewhere it is left alone', () => {
  assert.notEqual(lineProblems('tools/x.mjs', `const p = '${HOME}wavrel/dist';`).length, 0);
  assert.notEqual(lineProblems('.github/workflows/ci.yml', `  run: cd ${MAC}wavrel`).length, 0);
  assert.deepEqual(lineProblems('tools/x.mjs', "const p = join(root, 'dist');"), []);
  assert.deepEqual(lineProblems('docs/NOTES.md', `See ${HOME} for an example`), []);
});
