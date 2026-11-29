// Model atlas and glossary (learn/*.json, tools/learn.mjs, console/js/fit.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load, outputs, renderPage, root, Fit, HOSTS, okUrl } from '../tools/learn.mjs';

const lf = s => s.replace(/\r\n/g, '\n');

test('T-LRN-001 the atlas and the glossary are valid and the generated files are up to date', () => {
  const d = load();
  assert.ok(d.models.length >= 15 && d.terms.length >= 40);
  for (const maker of ['nvidia', 'meta', 'xai', 'google', 'openai']) assert.ok(d.models.some(m => m.maker === maker), `the atlas covers ${maker}`);
  for (const [rel, body] of Object.entries(outputs(d))) assert.equal(lf(fs.readFileSync(path.join(root, rel), 'utf8')), body, `${rel} is out of date: run node tools/learn.mjs`);
});

test('T-LRN-002 the memory estimate is the same simple formula everywhere', () => {
  assert.deepEqual({ ...Fit.estimate(4, 4) }, { weights: 2.4, extra: 0.9, need: 3.3 });
  assert.equal(Fit.verdict(Fit.estimate(4, 4).need, 8, 16), 'gpu');
  const thirty = Fit.estimate(30, 4).need;
  assert.equal(Fit.verdict(thirty, 8, 16), 'no');
  assert.equal(Fit.verdict(thirty, 8, 32), 'split', 'with 32 GB of system memory it runs, split');
  assert.equal(Fit.estimate(117, 4, 65).weights, 65, 'a model that ships in 4 bits uses its real, smaller file');
  assert.equal(Fit.estimate(8, 4, 9.6).weights, 4.8, 'a bigger default tag does not change the 4-bit estimate');
  assert.equal(Fit.estimate(8, 16).weights, 16);
  const e4b = load().models.find(m => m.id === 'gemma-4-e4b');
  assert.equal(Fit.verdict(e4b.fit[4].need, 8, 16), 'gpu', 'a laptop with 8 GB runs Gemma 4 E4B at 4 bits');
});

test('T-LRN-003 bad atlas or glossary data is refused', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wavrel-learn-'));
  const files = ['models.json', 'terms.json'], good = {};
  for (const f of files) { good[f] = fs.readFileSync(path.join(root, 'learn', f), 'utf8'); fs.writeFileSync(path.join(tmp, f), good[f]); }
  const bad = (f, change, re) => { const j = JSON.parse(good[f]); change(j); fs.writeFileSync(path.join(tmp, f), JSON.stringify(j)); assert.throws(() => load(tmp), re); fs.writeFileSync(path.join(tmp, f), good[f]); };
  bad('models.json', j => { j.models[0].terms.push('no-such-term'); }, /unknown term no-such-term/);
  bad('models.json', j => { j.models.find(m => m.license.name === 'Apache 2.0').license.class = 'conditions'; }, /only Apache 2.0 and MIT/);
  bad('models.json', j => { j.models.find(m => m.license.class === 'limited').license.class = 'open'; }, /only Apache 2.0 and MIT/);
  bad('models.json', j => { j.models[0].sources = ['https://example.com/model']; }, /listed host/);
  bad('models.json', j => { j.models[0].sources = ['http://huggingface.co/x']; }, /listed host/);
  bad('models.json', j => { const m = j.models.find(x => x.arch === 'dense' && x.params.total > 2); m.params.active = 1; }, /arch must be moe/);
  bad('models.json', j => { j.models[0].params.active = j.models[0].params.total + 1; j.models[0].arch = 'moe'; }, /below the total/);
  bad('models.json', j => { j.models[1].id = j.models[0].id; }, /duplicate model/);
  bad('models.json', j => { delete j.models[0].ollama; delete j.models[0].how; }, /ollama tag or a how line/);
  bad('models.json', j => { j.models[0].summary.en = '<b>x</b>'; }, /summary/);
  bad('models.json', j => { j.models[0].projects = ['no-such-project']; }, /existing projects/);
  bad('terms.json', j => { j.terms[0].try = { project: 'no-such-project' }; }, /does not exist/);
  bad('terms.json', j => { j.terms[0].related = [j.terms[0].id]; }, /other terms/);
  bad('terms.json', j => { j.terms[0].more = { url: 'https://evil.example/', title: 'x' }; }, /listed host/);
  bad('terms.json', j => { j.terms[0].level = 'expert'; }, /basic or deeper/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('T-LRN-004 links go only to listed hosts that the desktop app also opens, and the pages are static and linked both ways', () => {
  const main = fs.readFileSync(path.join(root, 'desktop', 'main', 'main.mjs'), 'utf8');
  const allowed = new Set([...main.match(/const EXTERNAL = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]));
  for (const h of HOSTS) assert.ok(allowed.has(h), `the app opens ${h}`);
  const d = load();
  for (const m of d.models) for (const u of [...m.sources, m.license.url].filter(Boolean)) assert.ok(okUrl(u), u);
  for (const lang of ['ko', 'en']) {
    const html = renderPage(d, lang);
    assert.ok(!/<script>|\son[a-z]+="/i.test(html), 'no inline scripts or handlers');
    assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]), ['/js/fit.js', '/js/learn.js']);
    assert.match(html, /hreflang="ko" href="https:\/\/wavrel.com\/learn\/"/);
    assert.match(html, /hreflang="en" href="https:\/\/wavrel.com\/en\/learn\/"/);
    for (const m of d.models) assert.ok(html.includes(`id="m-${m.id}"`));
    for (const t of d.terms) assert.ok(html.includes(`id="t-${t.id}"`));
    for (const id of new Set([...html.matchAll(/href="#t-([a-z0-9.-]+)"/g)].map(x => x[1]))) assert.ok(d.terms.some(t => t.id === id), `link to term ${id}`);
  }
  const odd = { ...d, models: [{ ...d.models[0], name: 'A & B <i>' }] };
  assert.ok(renderPage(odd, 'en').includes('A &amp; B &lt;i&gt;'));
  for (const rel of ['web/projects/index.html', 'web/en/projects/index.html', 'web/index.html', 'web/en/index.html']) {
    const html = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(html, /href="\/(en\/)?learn\/"/, `${rel} links to the learn page`);
  }
});
