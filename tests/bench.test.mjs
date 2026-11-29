// Eval sets (bench/*.json, tools/bench.mjs). Grading itself is tested in core.test.mjs (T-CON-027).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load, outputs, root, TOOL_NAMES } from '../tools/bench.mjs';
import { TOOLS } from '../desktop/main/models.mjs';

const lf = s => s.replace(/\r\n/g, '\n');

test('T-BEN-001 the eval sets are valid and the generated file is up to date', () => {
  const sets = load();
  assert.ok(sets.length >= 5);
  for (const id of ['numbers', 'format', 'sensor-log', 'tools', 'honesty']) assert.ok(sets.some(s => s.id === id), `${id} is built in`);
  assert.deepEqual(TOOL_NAMES, Object.keys(TOOLS), 'sets may only expect the tools the app offers');
  assert.ok(sets.every(s => !s.tools || s.items.some(i => i.checks.some(c => c.t === 'no_tool'))), 'a tool set also asks something that needs no tool');
  for (const [rel, body] of Object.entries(outputs(sets))) assert.equal(lf(fs.readFileSync(path.join(root, rel), 'utf8')), body, `${rel} is out of date: run node tools/bench.mjs`);
});

test('T-BEN-002 a set that breaks a rule is refused', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wavrel-bench-')), dir = path.join(tmp, 'bench');
  fs.mkdirSync(dir);
  const src = path.join(root, 'bench');
  for (const f of fs.readdirSync(src)) if (f.endsWith('.json')) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  const bad = (file, change, re) => {
    const p = path.join(dir, file), good = fs.readFileSync(p, 'utf8'), j = JSON.parse(good);
    change(j); fs.writeFileSync(p, JSON.stringify(j)); assert.throws(() => load(dir), re); fs.writeFileSync(p, good);
  };
  bad('01-numbers.json', j => { j.items[0].checks = [{ t: 'regex', re: '.*' }]; }, /t must be one of/);
  bad('01-numbers.json', j => { j.items[0].checks = [{ t: 'tool', name: 'set_led' }]; }, /need "tools": true/);
  bad('04-tools.json', j => { j.items[0].checks = [{ t: 'tool', name: 'shell' }]; }, /tool name must be one of/);
  bad('04-tools.json', j => { j.items[0].checks[0].args = { color: '<b>' }; }, /plain values/);
  bad('01-numbers.json', j => { delete j.items[0].example; }, /example \(a passing answer\)/);
  bad('01-numbers.json', j => { delete j.items[0].ask.en; }, /ask needs ko and en/);
  bad('01-numbers.json', j => { j.items[0].checks = [{ t: 'number', value: 3, tol: 9 }]; }, /tolerance/);
  bad('01-numbers.json', j => { j.terms = ['no-such-term']; }, /glossary terms/);
  bad('01-numbers.json', j => { j.project = 'no-such-project'; }, /does not exist/);
  bad('01-numbers.json', j => { j.id = 'other'; }, /match the file name/);
  bad('01-numbers.json', j => { j.items = j.items.slice(0, 2); }, /3 to 12 items/);
  bad('02-format.json', j => { j.items[1].checks[0].chars = { ko: 0, en: 60 }; }, /max needs chars/);
  bad('02-format.json', j => { j.extra = 1; }, /unknown key extra/);
  assert.equal(load(dir).length, load().length, 'the copies are valid again');
  fs.rmSync(tmp, { recursive: true, force: true });
});
