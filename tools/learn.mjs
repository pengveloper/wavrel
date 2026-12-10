// Learn: the model atlas (learn/models.json) and the glossary (learn/terms.json).
// This script checks them and writes what the app and the website read:
//   console/js/learn-data.js       the Learn view in the app and the demo
//   web/learn/index.html           wavrel.com/learn/ (Korean)
//   web/en/learn/index.html        wavrel.com/en/learn/ (English)
//
//   node tools/learn.mjs           write the three files
//   node tools/learn.mjs --check   exit 1 if they are out of date (CI and tests)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'learn');

/** Links in the data may only point at these hosts. The desktop app opens the same list in the browser (desktop/main/main.mjs). */
export const HOSTS = ['huggingface.co', 'ollama.com', 'github.com', 'nvidianews.nvidia.com', 'www.nvidia.com', 'www.phoronix.com', 'thenewstack.io',
  'ai.google.dev', 'mistral.ai', 'docs.mistral.ai', 'www.apache.org', 'opensource.org', 'www.llama.com', 'developers.google.com', 'poloclub.github.io',
  'docs.edgeimpulse.com', 'wokwi.com', 'randomnerdtutorials.com', 'flaviocopes.com', 'arena.ai'];
export const KINDS = ['text', 'image', 'audio', 'video', 'speech', 'embed', 'tools', 'thinking'];
export const ARCH = ['dense', 'moe', 'hybrid'];
export const LICENSE = ['open', 'conditions', 'limited'];
export const LEVELS = ['basic', 'deeper'];
export const VIEWS = ['space', 'projects', 'motion', 'presence', 'camera', 'rules', 'models', 'nodes', 'evidence', 'glass', 'learn'];
const ID = /^[a-z0-9]+([.-][a-z0-9]+)*$/;
const TAG = /^[a-z0-9][a-z0-9._-]*(:[a-z0-9._-]+)?$/;

function fail(file, msg) { throw new Error(`learn/${file}: ${msg}`); }
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[<>]/.test(v);
const pair = (v, max) => !!v && text(v.ko, max) && text(v.en, max);
const lists = (v, max, most = 6) => !!v && Array.isArray(v.ko) && Array.isArray(v.en) && v.ko.length > 0 && v.ko.length === v.en.length && v.ko.length <= most && [...v.ko, ...v.en].every(t => text(t, max));
export function okUrl(u) { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.includes(x.hostname) && !/[<>"\s]/.test(u); } catch { return false; } }

/** The fit estimate the app uses, loaded from the same file. */
export const Fit = (() => { const ctx = { globalThis: {} }; ctx.globalThis = ctx; vm.runInNewContext(fs.readFileSync(path.join(root, 'console', 'js', 'fit.js'), 'utf8'), ctx); return ctx.Fit; })();

function projectIds() {
  return fs.readdirSync(path.join(root, 'projects')).filter(f => /^\d\d-.*\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(root, 'projects', f), 'utf8')).id);
}

/** Reads and checks the atlas and the glossary. Throws with the file name and the first problem found. */
export function load(from = dir) {
  const read = f => { try { return JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')); } catch (e) { fail(f, `cannot read: ${e.message}`); } };
  const M = read('models.json'), T = read('terms.json'), projects = new Set(projectIds());

  if (!/^\d{4}-\d{2}-\d{2}$/.test(M.checked || '')) fail('models.json', 'checked must be a date (YYYY-MM-DD)');
  if (!M.makers || typeof M.makers !== 'object') fail('models.json', 'makers must be an object');
  for (const [k, v] of Object.entries(M.makers)) if (!ID.test(k) || !text(v, 40)) fail('models.json', `maker ${k} needs a short name`);
  if (!T.categories || typeof T.categories !== 'object') fail('terms.json', 'categories must be an object');
  for (const [k, v] of Object.entries(T.categories)) if (!ID.test(k) || !pair(v, 40)) fail('terms.json', `category ${k} needs ko and en names`);
  if (!Array.isArray(T.terms) || !T.terms.length) fail('terms.json', 'terms must be a list');
  if (!Array.isArray(M.models) || !M.models.length) fail('models.json', 'models must be a list');

  const termIds = new Set(), modelIds = new Set();
  for (const t of T.terms) { if (!t || !ID.test(t.id || '')) fail('terms.json', `bad term id ${t && t.id}`); if (termIds.has(t.id)) fail('terms.json', `duplicate term ${t.id}`); termIds.add(t.id); }
  for (const m of M.models) { if (!m || !ID.test(m.id || '')) fail('models.json', `bad model id ${m && m.id}`); if (modelIds.has(m.id)) fail('models.json', `duplicate model ${m.id}`); modelIds.add(m.id); }
  const terms = (where, ids, max = 8) => { if (!Array.isArray(ids) || ids.length > max) fail(where[0], `${where[1]} terms must be a list of up to ${max}`); for (const id of ids) if (!termIds.has(id)) fail(where[0], `${where[1]} names an unknown term ${id}`); };

  for (const m of M.models) {
    const f = ['models.json', m.id];
    if (!text(m.name, 60)) fail(f[0], `${m.id} needs a name`);
    if (!M.makers[m.maker]) fail(f[0], `${m.id} has an unknown maker ${m.maker}`);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(m.released || '')) fail(f[0], `${m.id} released must be YYYY-MM`);
    const p = m.params || {};
    if (!(typeof p.total === 'number' && p.total > 0 && p.total <= 5000)) fail(f[0], `${m.id} params.total must be billions of parameters`);
    for (const k of ['active', 'effective']) if (p[k] !== undefined && !(typeof p[k] === 'number' && p[k] > 0 && p[k] < p.total)) fail(f[0], `${m.id} params.${k} must be below the total`);
    for (const k of Object.keys(p)) if (!['total', 'active', 'effective'].includes(k)) fail(f[0], `${m.id} params has an unknown key ${k}`);
    if (!ARCH.includes(m.arch)) fail(f[0], `${m.id} arch must be one of ${ARCH.join(', ')}`);
    if (p.active !== undefined && m.arch !== 'moe') fail(f[0], `${m.id} has active parameters, so arch must be moe`);
    if (m.context !== undefined && !(Number.isInteger(m.context) && m.context >= 512 && m.context <= 20_000_000)) fail(f[0], `${m.id} context must be a token count`);
    if (!Array.isArray(m.kinds) || !m.kinds.length || !m.kinds.every(k => KINDS.includes(k)) || new Set(m.kinds).size !== m.kinds.length) fail(f[0], `${m.id} kinds must be some of ${KINDS.join(', ')}`);
    const l = m.license || {};
    if (!text(l.name, 60) || !LICENSE.includes(l.class)) fail(f[0], `${m.id} license needs a name and a class (${LICENSE.join(', ')})`);
    if (l.url !== undefined && !okUrl(l.url)) fail(f[0], `${m.id} license url must be https on a listed host`);
    if (/apache|^mit$/i.test(l.name) !== (l.class === 'open')) fail(f[0], `${m.id}: only Apache 2.0 and MIT are counted as open`);
    if (m.ollama !== undefined) {
      if (!m.ollama || !TAG.test(m.ollama.tag || '')) fail(f[0], `${m.id} ollama.tag must be a model tag such as gemma4:e4b`);
      if (m.ollama.size !== undefined && !(typeof m.ollama.size === 'number' && m.ollama.size > 0 && m.ollama.size < 2000)) fail(f[0], `${m.id} ollama.size must be gigabytes`);
    }
    if (m.how !== undefined && !pair(m.how, 160)) fail(f[0], `${m.id} how needs ko and en`);
    if (!m.ollama && !m.how) fail(f[0], `${m.id} needs an ollama tag or a how line`);
    if (!pair(m.summary, 300)) fail(f[0], `${m.id} summary needs ko and en (up to 300 characters)`);
    if (!lists(m.goodFor, 80, 4)) fail(f[0], `${m.id} goodFor needs matching ko and en lists`);
    if (!pair(m.note, 320)) fail(f[0], `${m.id} note needs ko and en (up to 320 characters)`);
    terms(f, m.terms);
    if (!Array.isArray(m.projects) || !m.projects.every(id => projects.has(id))) fail(f[0], `${m.id} projects must name existing projects`);
    if (!Array.isArray(m.sources) || !m.sources.length || m.sources.length > 3 || !m.sources.every(okUrl)) fail(f[0], `${m.id} needs 1 to 3 sources, https on a listed host`);
  }

  for (const t of T.terms) {
    const f = ['terms.json', t.id];
    if (!T.categories[t.cat]) fail(f[0], `${t.id} has an unknown category ${t.cat}`);
    if (!LEVELS.includes(t.level)) fail(f[0], `${t.id} level must be basic or deeper`);
    if (!text(t.ko, 40) || !text(t.en, 60)) fail(f[0], `${t.id} needs a ko and en name`);
    if (!pair(t.short, 160)) fail(f[0], `${t.id} short needs ko and en (up to 160 characters)`);
    if (!pair(t.long, 520)) fail(f[0], `${t.id} long needs ko and en (up to 520 characters)`);
    if (t.example !== undefined && !pair(t.example, 160)) fail(f[0], `${t.id} example needs ko and en`);
    if (t.compare !== undefined && (!termIds.has(t.compare.id) || t.compare.id === t.id || !pair(t.compare, 200))) fail(f[0], `${t.id} compare needs another term and ko and en`);
    if (!Array.isArray(t.related) || t.related.length > 6 || t.related.some(id => !termIds.has(id) || id === t.id)) fail(f[0], `${t.id} related must name up to 6 other terms`);
    if (t.try !== undefined) {
      const k = Object.keys(t.try);
      if (k.length !== 1) fail(f[0], `${t.id} try needs exactly one of view, project, model`);
      if (k[0] === 'view' ? !VIEWS.includes(t.try.view) : k[0] === 'project' ? !projects.has(t.try.project) : k[0] === 'model' ? !modelIds.has(t.try.model) : true) fail(f[0], `${t.id} try points at something that does not exist`);
    }
    if (t.more !== undefined && (!okUrl(t.more.url) || !text(t.more.title, 90))) fail(f[0], `${t.id} more needs an https url on a listed host and a title`);
  }
  const models = M.models.map(m => ({ ...m, fit: { 4: Fit.estimate(m.params.total, 4, m.ollama && m.ollama.size), 8: Fit.estimate(m.params.total, 8), 16: Fit.estimate(m.params.total, 16) } }));
  return { checked: M.checked, makers: M.makers, models, categories: T.categories, terms: T.terms };
}

export function renderData(d) {
  const keep = { checked: d.checked, makers: d.makers, models: d.models.map(({ fit, ...m }) => m), categories: d.categories, terms: d.terms };
  return '/* Generated by tools/learn.mjs from learn/models.json and learn/terms.json. Edit those files, then run the script. */\n'
    + `window.LEARN=Object.freeze(${JSON.stringify(keep)});\n`;
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Words shared by the page here and the app (console/js/learn.js keeps its own copy for i18n). */
export const WORDS = {
  ko: {
    kinds: { text: '글', image: '사진', audio: '소리', video: '영상', speech: '받아쓰기', embed: '임베딩', tools: '도구 호출', thinking: '추론 모드' },
    arch: { dense: 'dense', moe: 'MoE', hybrid: '하이브리드' },
    license: { open: '상업적 사용 자유', conditions: '조건부 상업적 사용', limited: '상업적 사용 제한' },
    fit: { gpu: '그래픽 메모리에 다 들어갑니다', split: '일반 메모리와 나눠 실어 느리게 돌아갑니다', no: '이 PC로는 어렵습니다' },
    level: { basic: '기초', deeper: '심화' },
    total: n => `전체 ${n}B`, active: n => `활성 ${n}B`, effective: n => `실효 ${n}B`, ctx: n => `문맥 ${n >= 1e6 ? `${n / 1e6}M` : `${Math.round(n / 1024)}K`}`,
    need: (b, e) => `${b}비트 기준 약 ${e.need}GB 필요 (가중치 ${e.weights} + 여유 ${e.extra})`,
  },
  en: {
    kinds: { text: 'Text', image: 'Pictures', audio: 'Sound', video: 'Video', speech: 'Transcription', embed: 'Embeddings', tools: 'Tool calling', thinking: 'Reasoning' },
    arch: { dense: 'Dense', moe: 'MoE', hybrid: 'Hybrid' },
    license: { open: 'Free for commercial use', conditions: 'Commercial use with conditions', limited: 'Limited commercial use' },
    fit: { gpu: 'Fits in graphics memory', split: 'Runs slowly, split with system memory', no: 'Too big for this PC' },
    level: { basic: 'Basics', deeper: 'Deeper' },
    total: n => `${n}B total`, active: n => `${n}B active`, effective: n => `${n}B effective`, ctx: n => `${n >= 1e6 ? `${n / 1e6}M` : `${Math.round(n / 1024)}K`} context`,
    need: (b, e) => `About ${e.need} GB at ${b} bits (weights ${e.weights} + headroom ${e.extra})`,
  },
};

const COPY = {
  ko: {
    title: 'Wavrel 배우기: 공개 AI 모델 도감과 용어 사전',
    desc: 'NVIDIA, Meta, xAI, Google, OpenAI 등이 공개한 AI 모델의 크기, 할 수 있는 것, 라이선스, 내 PC에서 돌아가는지를 비교하고, 모델과 ESP32 용어를 쉬운 말로 익히는 곳입니다.',
    h1: '모델과 용어로 배우기',
    lede: '누구나 받을 수 있는 공개 모델이 무엇을 할 수 있고 서로 어떻게 다른지, 그리고 자주 나오는 말이 무슨 뜻인지 정리했습니다. 앱의 배움 화면에서도 같은 내용을 보고, 용어에서 바로 해당 프로젝트로 갈 수 있습니다.',
    atlasH: '모델 도감', atlasIntro: '크기, 할 수 있는 것, 라이선스, 내 PC에서 돌아가는지를 한눈에 봅니다. 메모리는 아래 식으로 어림한 값이고, 실제로는 대화 길이와 실행 프로그램에 따라 달라집니다.',
    pcH: '내 PC', vram: '그래픽 메모리', ram: '일반 메모리', bits: '정밀도', bitsOpt: b => `${b}비트`, maker: '만든 곳', all: '전체', fitsOnly: '내 PC에 맞는 것만',
    formula: '필요한 메모리 ≈ 전체 파라미터 × 비트당 크기(4비트 0.6GB/B, 8비트 1.07GB/B, 16비트 2GB/B) + 15% + 0.5GB',
    noJs: '기본값은 그래픽 메모리 8GB, 일반 메모리 16GB, 4비트입니다.',
    dl: n => `받는 크기 ${n}GB`, bigTag: (n, w) => `기본 태그 파일(${n}GB)이 4비트 어림값(${w}GB)보다 큽니다. 기본 태그가 더 정밀한 형식일 수 있으니 크기를 보고 고르세요.`,
    good: '이럴 때 좋습니다', diff: '눈여겨볼 점', run: '돌리는 법', src: '출처', words: '관련 용어', used: '쓰는 프로젝트', checked: d => `${d}에 확인한 정보입니다. 모델은 빠르게 바뀌니 출처에서 최신 내용을 확인하세요.`,
    termsH: '용어 사전', termsIntro: '모델과 보드를 다룰 때 자주 나오는 말을 쉬운 말로 풀었습니다. 기초부터 읽고, 헷갈리는 짝을 함께 보면 좋습니다.',
    eg: '예', vs: '헷갈리는 짝', see: '함께 보기', tryIt: 'Wavrel에서 해 보기', more: '더 읽기',
    tryView: { models: '앱의 모델 화면', learn: '모델 도감', nodes: '앱의 노드 화면', presence: '앱의 위치 화면', evidence: '앱의 기록 화면' },
    addH: '고치거나 더하기', add: '모델은 learn/models.json, 용어는 learn/terms.json에 들어 있습니다. 출처를 붙여 풀 리퀘스트로 보내 주세요.', addLink: '데이터 보기',
    nav: ['데모', '받기', '프로젝트', '배우기'], other: ['/en/learn/', 'English', 'en'], home: '/', homeLabel: 'Wavrel 처음 화면', skip: '본문으로 건너뛰기', navLabel: '사이트', footLabel: '바닥글', privacy: '개인정보 처리방침', contact: '문의',
    foot: 'Wavrel은 MIT 라이선스 오픈소스입니다.', demoUrl: '/demo/?lang=ko', projects: '/projects/', self: 'https://wavrel.com/learn/',
  },
  en: {
    title: 'Learn with Wavrel: an atlas of open AI models and a glossary',
    desc: 'Compare open AI models from NVIDIA, Meta, xAI, Google, OpenAI and others by size, abilities, license and whether they run on your PC, and learn model and ESP32 terms in plain words.',
    h1: 'Learn the models and the words',
    lede: 'What freely downloadable open models can do and how they differ, and what the words you keep meeting mean. The Learn view in the app has the same content, and each term links to a project where you can try it.',
    atlasH: 'Model atlas', atlasIntro: 'Size, abilities, license and whether it runs on your PC, at a glance. Memory is estimated with the formula below; real use depends on chat length and the program that runs the model.',
    pcH: 'Your PC', vram: 'Graphics memory', ram: 'System memory', bits: 'Precision', bitsOpt: b => `${b}-bit`, maker: 'Made by', all: 'All', fitsOnly: 'Only what fits my PC',
    formula: 'Memory needed ≈ total parameters × size per parameter (4-bit 0.6 GB/B, 8-bit 1.07 GB/B, 16-bit 2 GB/B) + 15% + 0.5 GB',
    noJs: 'The defaults are 8 GB of graphics memory, 16 GB of system memory and 4 bits.',
    dl: n => `${n} GB download`, bigTag: (n, w) => `The default tag (${n} GB) is bigger than the 4-bit estimate (${w} GB): it may use a more precise format, so check the size before you pick.`,
    good: 'Good for', diff: 'Worth noticing', run: 'How to run it', src: 'Sources', words: 'Related terms', used: 'Used in projects', checked: d => `Information checked on ${d}. Models change fast, so check the sources for the latest.`,
    termsH: 'Glossary', termsIntro: 'Words that come up with models and boards, in plain language. Start with the basics, and read the easily confused pairs together.',
    eg: 'Example', vs: 'Easily confused with', see: 'See also', tryIt: 'Try it in Wavrel', more: 'Read more',
    tryView: { models: 'the Models view in the app', learn: 'the model atlas', nodes: 'the Nodes view in the app', presence: 'the Presence view in the app', evidence: 'the Records view in the app' },
    addH: 'Fix or add', add: 'Models live in learn/models.json and terms in learn/terms.json. Send a pull request with your sources.', addLink: 'See the data',
    nav: ['Demo', 'Get it', 'Projects', 'Learn'], other: ['/learn/', '한국어', 'ko'], home: '/en/', homeLabel: 'Wavrel home', skip: 'Skip to content', navLabel: 'Site', footLabel: 'Footer', privacy: 'Privacy policy', contact: 'Contact',
    foot: 'Wavrel is open source under the MIT license.', demoUrl: '/demo/?lang=en', projects: '/en/projects/', self: 'https://wavrel.com/en/learn/',
  },
};

const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="18" r="3.2" fill="#ecb955"/><path d="M6 10.5a7.5 7.5 0 0 1 7.5 7.5M6 5.5A12.5 12.5 0 0 1 18.5 18" fill="none" stroke="#9cc6ff" stroke-width="2.2" stroke-linecap="round"/></svg>';
export const DEFAULT_PC = { vram: 8, ram: 16, bits: 4 };

export function renderPage(d, lang, projectTitles = {}) {
  const c = COPY[lang], w = WORDS[lang], term = Object.fromEntries(d.terms.map(t => [t.id, t]));
  const tname = id => lang === 'ko' ? term[id].ko : term[id].en;
  const tlink = id => `<a href="#t-${id}">${esc(tname(id))}</a>`;
  const host = u => new URL(u).hostname.replace(/^www\./, '');
  const sizes = m => [w.total(m.params.total), m.params.active ? w.active(m.params.active) : '', m.params.effective ? w.effective(m.params.effective) : '', m.context ? w.ctx(m.context) : ''].filter(Boolean).join(' · ');
  const opts = (list, sel, fmt = x => `${x} GB`) => list.map(v => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(fmt(v))}</option>`).join('');
  const cards = d.models.map(m => {
    const e = m.fit[DEFAULT_PC.bits], v = Fit.verdict(e.need, DEFAULT_PC.vram, DEFAULT_PC.ram);
    return `
        <article class="mcard" id="m-${m.id}" data-maker="${m.maker}" data-total="${m.params.total}"${m.ollama && m.ollama.size ? ` data-file="${m.ollama.size}"` : ''} aria-labelledby="m-${m.id}-t">
          <header>
            <h3 id="m-${m.id}-t">${esc(m.name)}</h3>
            <p class="who">${esc(d.makers[m.maker])} · ${m.released}</p>
            <p class="meta"><span class="state">${esc(sizes(m))}</span><span class="state">${w.arch[m.arch]}</span><span class="state lic-${m.license.class}">${w.license[m.license.class]}</span></p>
            <p class="kinds">${m.kinds.map(k => `<span>${w.kinds[k]}</span>`).join('')}</p>
          </header>
          <p class="fit fit-${v}" data-fit><strong>${w.fit[v]}</strong> <span>${esc(w.need(DEFAULT_PC.bits, e))}</span></p>
          <p class="sum">${esc(m.summary[lang])}</p>
          <h4>${c.good}</h4><ul class="dots">${m.goodFor[lang].map(t => `<li>${esc(t)}</li>`).join('')}</ul>
          <h4>${c.diff}</h4><p>${esc(m.note[lang])}</p>
          <h4>${c.run}</h4>${m.ollama ? `<p><code>ollama run ${esc(m.ollama.tag)}</code>${m.ollama.size ? ` <span class="small">${esc(c.dl(m.ollama.size))}</span>` : ''}</p>${m.ollama.size && m.ollama.size > m.fit[4].weights * 1.3 ? `<p class="small">${esc(c.bigTag(m.ollama.size, m.fit[4].weights))}</p>` : ''}` : ''}${m.how ? `<p>${esc(m.how[lang])}</p>` : ''}
          <p class="small">${c.words}: ${m.terms.map(tlink).join(', ')}</p>
          ${m.projects.length ? `<p class="small">${c.used}: ${m.projects.map(id => `<a href="${c.projects}#${id}">${esc(projectTitles[id] || id)}</a>`).join(', ')}</p>` : ''}
          <p class="small">${c.src}: ${m.sources.map(u => `<a href="${esc(u)}">${esc(host(u))}</a>`).join(', ')} · ${esc(m.license.url ? '' : m.license.name)}${m.license.url ? `<a href="${esc(m.license.url)}">${esc(m.license.name)}</a>` : ''}</p>
        </article>`;
  }).join('');
  const tryLine = t => {
    if (!t.try) return '';
    const [k, v] = Object.entries(t.try)[0];
    const href = k === 'project' ? `${c.projects}#${v}` : k === 'model' ? `#m-${v}` : v === 'learn' ? '#models' : `${c.demoUrl}#${v}`;
    const label = k === 'project' ? (projectTitles[v] || v) : k === 'model' ? (d.models.find(m => m.id === v) || { name: v }).name : (c.tryView[v] || v);
    return `<p class="small">${c.tryIt}: <a href="${href}">${esc(label)}</a></p>`;
  };
  const groups = Object.entries(d.categories).map(([cat, name]) => {
    const list = d.terms.filter(t => t.cat === cat);
    return `
        <section class="tgroup" aria-labelledby="c-${cat}">
          <h3 id="c-${cat}">${esc(name[lang])}</h3>${list.map(t => `
          <article class="term" id="t-${t.id}" aria-labelledby="t-${t.id}-t">
            <h4 id="t-${t.id}-t">${esc(lang === 'ko' ? t.ko : t.en)}${lang === 'ko' ? ` <span lang="en">${esc(t.en)}</span>` : ''} <span class="state">${w.level[t.level]}</span></h4>
            <p class="short">${esc(t.short[lang])}</p>
            <p>${esc(t.long[lang])}</p>
            ${t.example ? `<p class="small">${c.eg}: ${esc(t.example[lang])}</p>` : ''}
            ${t.compare ? `<p class="small">${c.vs} ${tlink(t.compare.id)}: ${esc(t.compare[lang])}</p>` : ''}
            ${t.related.length ? `<p class="small">${c.see}: ${t.related.map(tlink).join(', ')}</p>` : ''}
            ${tryLine(t)}
            ${t.more ? `<p class="small">${c.more}: <a href="${esc(t.more.url)}">${esc(t.more.title)}</a></p>` : ''}
          </article>`).join('')}
        </section>`;
  }).join('');
  const navHref = [c.demoUrl, `${c.home}#get`, c.projects, lang === 'ko' ? '/learn/' : '/en/learn/'];
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.title)}</title>
<meta name="description" content="${esc(c.desc)}">
<link rel="canonical" href="${c.self}">
<link rel="alternate" hreflang="ko" href="https://wavrel.com/learn/">
<link rel="alternate" hreflang="en" href="https://wavrel.com/en/learn/">
<link rel="alternate" hreflang="x-default" href="https://wavrel.com/en/learn/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Wavrel">
<meta property="og:title" content="${esc(c.title)}">
<meta property="og:description" content="${esc(c.desc)}">
<meta property="og:url" content="${c.self}">
<meta property="og:image" content="https://wavrel.com/img/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#05080d">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/img/icon.png" type="image/png">
<link rel="stylesheet" href="/css/fonts.css">
<link rel="stylesheet" href="/css/site.css">
<script src="/js/fit.js" defer></script>
<script src="/js/learn.js" defer></script>
</head>
<body>
<!-- Generated by tools/learn.mjs from learn/models.json and learn/terms.json. -->
<a class="skip" href="#main">${c.skip}</a>
<header class="site">
  <div class="wrap">
    <a class="brand" href="${c.home}" aria-label="${c.homeLabel}">${ICON}Wavrel</a>
    <nav class="nav" aria-label="${c.navLabel}">
      <a class="opt" href="${navHref[0]}">${c.nav[0]}</a>
      <a class="opt" href="${navHref[1]}">${c.nav[1]}</a>
      <a class="opt" href="${navHref[2]}">${c.nav[2]}</a>
      <a class="opt" href="${navHref[3]}" aria-current="page">${c.nav[3]}</a>
      <a class="lang" href="${c.other[0]}" hreflang="${c.other[2]}" lang="${c.other[2]}">${c.other[1]}</a>
    </nav>
  </div>
</header>

<main id="main">
  <section class="hero" aria-labelledby="hero-title">
    <div class="wrap">
      <h1 id="hero-title">${c.h1}</h1>
      <p class="lede">${c.lede}</p>
      <p class="jump"><a class="btn" href="#models">${c.atlasH}</a> <a class="btn" href="#terms">${c.termsH}</a></p>
    </div>
  </section>
  <section class="sec" id="models" aria-labelledby="models-title">
    <div class="wrap">
      <h2 id="models-title">${c.atlasH}</h2>
      <p class="intro">${c.atlasIntro}</p>
      <form class="pc" id="pc" aria-labelledby="pc-title" hidden>
        <h3 id="pc-title">${c.pcH}</h3>
        <label>${c.vram} <select id="pc-vram">${opts([4, 6, 8, 12, 16, 24, 32, 48, 80], DEFAULT_PC.vram)}</select></label>
        <label>${c.ram} <select id="pc-ram">${opts([8, 16, 32, 64, 128], DEFAULT_PC.ram)}</select></label>
        <label>${c.bits} <select id="pc-bits">${opts([4, 8, 16], DEFAULT_PC.bits, c.bitsOpt)}</select></label>
        <label>${c.maker} <select id="pc-maker"><option value="">${c.all}</option>${Object.entries(d.makers).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label class="inl"><input type="checkbox" id="pc-fits"> ${c.fitsOnly}</label>
      </form>
      <p class="small formula">${c.formula}</p>
      <p class="small nojs">${c.noJs}</p>
      <div class="mgrid" id="mgrid" data-lang="${lang}">${cards}
      </div>
      <p class="small">${esc(c.checked(d.checked))}</p>
    </div>
  </section>
  <section class="sec" id="terms" aria-labelledby="terms-title">
    <div class="wrap">
      <h2 id="terms-title">${c.termsH}</h2>
      <p class="intro">${c.termsIntro}</p>
      <div class="tlist">${groups}
      </div>
    </div>
  </section>
  <section class="sec" aria-labelledby="add-title">
    <div class="wrap">
      <h2 id="add-title">${c.addH}</h2>
      <p class="intro">${c.add}</p>
      <p class="intro"><a class="btn" href="https://github.com/pengveloper/wavrel/tree/main/learn">${c.addLink}</a></p>
    </div>
  </section>
</main>

<footer class="foot">
  <div class="wrap">
    <div>
      <p>${c.foot}</p>
      <p>© 2026 pengveloper</p>
    </div>
    <nav aria-label="${c.footLabel}">
      <a href="/privacy/">${c.privacy}</a>
      <a href="mailto:pengbase.team@gmail.com">${c.contact}</a>
      <a href="https://github.com/pengveloper/wavrel">GitHub</a>
      <a href="${c.other[0]}" hreflang="${c.other[2]}" lang="${c.other[2]}">${c.other[1]}</a>
    </nav>
  </div>
</footer>
</body>
</html>
`;
}

function titles(lang) {
  const out = {};
  for (const f of fs.readdirSync(path.join(root, 'projects')).filter(f => /^\d\d-.*\.json$/.test(f))) { const p = JSON.parse(fs.readFileSync(path.join(root, 'projects', f), 'utf8')); out[p.id] = p.title[lang]; }
  return out;
}

export function outputs(data = load()) {
  return {
    'console/js/learn-data.js': renderData(data),
    'web/learn/index.html': renderPage(data, 'ko', titles('ko')),
    'web/en/learn/index.html': renderPage(data, 'en', titles('en')),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let stale = 0;
  const lf = s => s.replace(/\r\n/g, '\n');
  for (const [rel, body] of Object.entries(outputs())) {
    const file = path.join(root, rel);
    const now = fs.existsSync(file) ? lf(fs.readFileSync(file, 'utf8')) : null;
    if (now === body) continue;
    if (check) { stale++; console.error(`out of date: ${rel}`); continue; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    console.log(`wrote ${rel}`);
  }
  if (check && stale) { console.error('run: node tools/learn.mjs'); process.exit(1); }
  if (check) console.log('learn: generated files are up to date');
}
