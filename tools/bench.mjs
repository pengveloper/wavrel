// Eval sets: one JSON file per set in bench/ (01-numbers.json and so on).
// The Models view runs a set on the chosen models and grades every answer with the
// simple rules written in the set, so the grade is the same every time and anyone can
// see why an answer passed or failed. This script checks the files and writes
//   console/js/bench-data.js   read by the app and the web demo
//
//   node tools/bench.mjs           write it
//   node tools/bench.mjs --check   exit 1 if it is out of date or a set breaks a rule
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'bench');

/** The two tools the app offers a model (desktop/main/models.mjs TOOLS). */
export const TOOL_NAMES = ['set_led', 'read_room'];
export const CHECKS = ['has', 'not', 'number', 'json', 'max', 'lines', 'no_number', 'tool', 'no_tool'];
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KEY = /^[a-z_]{1,20}$/;

function fail(file, msg) { throw new Error(`bench/${file}: ${msg}`); }
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[<>]/.test(v);
const pair = (v, max) => !!v && typeof v === 'object' && text(v.ko, max) && text(v.en, max) && Object.keys(v).length === 2;
const words = v => !!v && typeof v === 'object' && Object.keys(v).length === 2
  && ['ko', 'en'].every(l => Array.isArray(v[l]) && v[l].length >= 1 && v[l].length <= 12 && v[l].every(w => text(w, 40)));
const only = (file, where, o, keys) => { for (const k of Object.keys(o)) if (!keys.includes(k)) fail(file, `${where} has an unknown key ${k}`); };
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

function readJson(from, f) { try { return JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')); } catch (e) { fail(f, `cannot read: ${e.message}`); } }
function glossary(from) {
  const f = path.join(path.dirname(from), 'learn', 'terms.json'), g = fs.existsSync(f) ? f : path.join(root, 'learn', 'terms.json');
  return new Set(JSON.parse(fs.readFileSync(g, 'utf8')).terms.map(t => t.id));
}
function projectIds(from) {
  const p = fs.existsSync(path.join(path.dirname(from), 'projects')) ? path.join(path.dirname(from), 'projects') : path.join(root, 'projects');
  return new Set(fs.readdirSync(p).filter(f => /^\d+-.+\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(p, f), 'utf8')).id));
}

function checkCheck(file, where, c, tools) {
  if (!c || typeof c !== 'object' || !CHECKS.includes(c.t)) fail(file, `${where}: t must be one of ${CHECKS.join(', ')}`);
  switch (c.t) {
    case 'has': only(file, where, c, ['t', 'any']); if (!words(c.any)) fail(file, `${where}: has needs any with 1 to 12 ko and en words`); break;
    case 'not': only(file, where, c, ['t', 'words']); if (!words(c.words)) fail(file, `${where}: not needs words with 1 to 12 ko and en words`); break;
    case 'number': only(file, where, c, ['t', 'value', 'tol']);
      if (!Number.isFinite(c.value) || (c.tol !== undefined && !(Number.isFinite(c.tol) && c.tol >= 0 && c.tol <= Math.abs(c.value)))) fail(file, `${where}: number needs a value and a tolerance from 0 to the value`); break;
    case 'json': only(file, where, c, ['t', 'keys']); if (!Array.isArray(c.keys) || !c.keys.length || c.keys.length > 6 || !c.keys.every(k => KEY.test(k))) fail(file, `${where}: json needs 1 to 6 keys`); break;
    case 'max': only(file, where, c, ['t', 'chars']);
      if (!(int(c.chars, 1, 2000) || (c.chars && typeof c.chars === 'object' && Object.keys(c.chars).length === 2 && int(c.chars.ko, 1, 2000) && int(c.chars.en, 1, 2000)))) fail(file, `${where}: max needs chars from 1 to 2000, or ko and en`); break;
    case 'lines': only(file, where, c, ['t', 'n']); if (!int(c.n, 1, 20)) fail(file, `${where}: lines needs n from 1 to 20`); break;
    case 'no_number': case 'no_tool': only(file, where, c, ['t']); break;
    case 'tool': only(file, where, c, ['t', 'name', 'args']);
      if (!TOOL_NAMES.includes(c.name)) fail(file, `${where}: tool name must be one of ${TOOL_NAMES.join(', ')}`);
      if (c.args !== undefined && (!c.args || typeof c.args !== 'object' || Array.isArray(c.args) || Object.keys(c.args).length > 4
        || Object.entries(c.args).some(([k, v]) => !KEY.test(k) || !(text(v, 40) || Number.isFinite(v))))) fail(file, `${where}: tool args must be up to 4 plain values`);
      break;
  }
  if ((c.t === 'tool' || c.t === 'no_tool') && !tools) fail(file, `${where}: tool checks need "tools": true on the set`);
}

export function load(from = dir) {
  const files = fs.readdirSync(from).filter(f => f.endsWith('.json')).sort();
  if (!files.length) fail('', 'no sets');
  const terms = glossary(from), projects = projectIds(from), seen = new Set(), sets = [];
  for (const f of files) {
    const m = /^(\d{2})-([a-z0-9-]+)\.json$/.exec(f);
    if (!m) fail(f, 'file names look like 01-name.json');
    const s = readJson(from, f);
    only(f, 'the set', s, ['id', 'title', 'summary', 'terms', 'project', 'tools', 'maxTokens', 'system', 'context', 'items']);
    if (s.id !== m[2] || !ID.test(s.id)) fail(f, 'id must match the file name');
    if (seen.has(s.id)) fail(f, `duplicate set ${s.id}`); seen.add(s.id);
    if (!pair(s.title, 40) || !pair(s.summary, 300)) fail(f, 'title (40) and summary (300) need ko and en');
    if (!Array.isArray(s.terms) || !s.terms.length || s.terms.length > 4 || s.terms.some(t => !terms.has(t))) fail(f, 'terms must name 1 to 4 glossary terms');
    if (s.project !== undefined && !projects.has(s.project)) fail(f, `project ${s.project} does not exist`);
    if (s.tools !== undefined && s.tools !== true) fail(f, 'tools may only be true');
    if (!int(s.maxTokens, 16, 512)) fail(f, 'maxTokens must be 16 to 512');
    if (s.system !== undefined && !pair(s.system, 400)) fail(f, 'system needs ko and en (400)');
    if (s.context !== undefined && !pair(s.context, 2000)) fail(f, 'context needs ko and en (2000)');
    if (!Array.isArray(s.items) || s.items.length < 3 || s.items.length > 12) fail(f, 'a set has 3 to 12 items');
    const ids = new Set();
    for (const it of s.items) {
      only(f, `item ${it && it.id}`, it || {}, ['id', 'ask', 'example', 'checks']);
      if (!ID.test(it.id || '') || ids.has(it.id)) fail(f, `bad or repeated item id ${it.id}`); ids.add(it.id);
      if (!pair(it.ask, 600)) fail(f, `${it.id}: ask needs ko and en (600)`);
      // A passing answer in each language: shown to learners, and the tests grade it to prove the rules can be met.
      if (s.tools ? it.example !== undefined : !pair(it.example, 400)) fail(f, `${it.id}: ${s.tools ? 'tool sets have no example' : 'example (a passing answer) needs ko and en (400)'}`);
      if (!Array.isArray(it.checks) || !it.checks.length || it.checks.length > 4) fail(f, `${it.id}: 1 to 4 checks`);
      it.checks.forEach((c, i) => checkCheck(f, `${it.id} check ${i + 1}`, c, s.tools === true));
    }
    sets.push(s);
  }
  return sets;
}

export function renderData(sets) {
  return '/* Generated by tools/bench.mjs from bench/*.json. Edit those files, then run the script. */\n'
    + `window.BENCH=Object.freeze(${JSON.stringify(sets)});\n`;
}

export function outputs(sets = load()) { return { 'console/js/bench-data.js': renderData(sets) }; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let stale = 0;
  const lf = s => s.replace(/\r\n/g, '\n');
  for (const [rel, body] of Object.entries(outputs())) {
    const file = path.join(root, rel);
    const now = fs.existsSync(file) ? lf(fs.readFileSync(file, 'utf8')) : null;
    if (now === body) continue;
    if (check) { stale++; console.error(`out of date: ${rel}`); continue; }
    fs.writeFileSync(file, body);
    console.log(`wrote ${rel}`);
  }
  if (check && stale) { console.error('run: node tools/bench.mjs'); process.exit(1); }
  if (check) console.log('bench: generated file is up to date');
}
