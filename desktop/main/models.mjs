// Local language models through Ollama's HTTP API. Pure Node (no Electron imports) so it can be
// tested on its own. The window never talks to the model server directly: it asks this module
// over IPC, and this module only ever calls an address on this computer or the home network.
import net from 'node:net';
import { isPrivateAddress } from './broker.mjs';

export const DEFAULT_URL = 'http://127.0.0.1:11434';

export const MODEL_LIMITS = Object.freeze({
  prompt: 8000,          // characters in one question
  imageChars: 4_100_000, // base64 characters of one picture (about 3 MB)
  system: 2000,          // characters of instructions
  answerTokens: 1024,    // the most tokens one answer may use
  responseBytes: 2_000_000,
  listTimeoutMs: 4000,
  askTimeoutMs: 180_000, // a large model's first answer includes loading it into memory
});

const NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;

/**
 * Tools a model may ask for. The window chooses which of these to offer, but only by name:
 * the descriptions and argument shapes are fixed here, and the window still checks and confirms
 * every call before anything happens (console/js/tools.js).
 */
export const TOOLS = Object.freeze({
  set_led: { type: 'function', function: { name: 'set_led', description: 'Turn the status LED strip to a colour for a few seconds.',
    parameters: { type: 'object', properties: { color: { type: 'string', description: 'red, green, blue, yellow, white, purple, orange, or #rrggbb' }, seconds: { type: 'integer', description: 'How long, 1 to 60 seconds' } }, required: ['color'] } } },
  read_room: { type: 'function', function: { name: 'read_room', description: 'Read the latest events from the home sensors: movement, rooms and the LED.',
    parameters: { type: 'object', properties: {} } } },
});
export const EMBED_LIMITS = Object.freeze({ inputs: 16, chars: 4000, dims: 8192 });
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/** A tool call from the model, reduced to a known name and small plain arguments, or null. */
export function readCall(c, allowed) {
  const f = c && c.function;
  if (!f || typeof f.name !== 'string' || !allowed.includes(f.name)) return null;
  let a = f.arguments;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return { name: f.name, args: null }; } }
  if (a == null) a = {};
  if (!plain(a) || Object.keys(a).length > 4) return { name: f.name, args: null };
  const args = {};
  for (const [k, v] of Object.entries(a)) {
    if (!/^[a-z_]{1,20}$/.test(k)) return { name: f.name, args: null };
    if (typeof v === 'string' && v.length <= 40) args[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) args[k] = v;
    else return { name: f.name, args: null };
  }
  return { name: f.name, args };
}

/** Checks a conversation the window sends for chat(). Returns the messages to send, or null. */
export function checkMessages(list, tools) {
  if (!Array.isArray(list) || !list.length || list.length > 12) return null;
  let total = 0; const out = [];
  for (const m of list) {
    if (!plain(m) || !['system', 'user', 'assistant', 'tool'].includes(m.role) || typeof m.content !== 'string') return null;
    if (m.content.length > MODEL_LIMITS.prompt) return null;
    total += m.content.length;
    const x = { role: m.role, content: m.content };
    if (m.role === 'assistant' && m.tool_calls !== undefined) {
      if (!Array.isArray(m.tool_calls) || m.tool_calls.length > 4) return null;
      const calls = m.tool_calls.map(c => readCall(c, tools));
      if (calls.some(c => !c || !c.args)) return null;
      x.tool_calls = calls.map(c => ({ function: { name: c.name, arguments: c.args } }));
    }
    if (m.role === 'tool') { if (!tools.includes(m.tool_name)) return null; x.tool_name = m.tool_name; }
    out.push(x);
  }
  if (total > 20000 || !out.some(m => m.role === 'user')) return null;
  return out;
}

/**
 * The model server's base URL, or null when it is not allowed.
 * Allowed: plain http to localhost, a loopback address, or a private (home network) address
 * written as an IP. Other host names are refused so a name cannot later resolve somewhere else.
 */
export function serverUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'http:' || u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== '/' && u.pathname !== '') return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ok = host === 'localhost' || (net.isIP(host) && isPrivateAddress(host));
  if (!ok) return null;
  return `http://${u.host}`;
}

export const validModelName = n => typeof n === 'string' && NAME.test(n) && !n.includes('..');

/** Turns one entry of Ollama's /api/tags into what the window shows. */
export function describeModel(m) {
  const d = (m && m.details) || {};
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const name = str(m && (m.name || m.model), 120);
  if (!validModelName(name)) return null;
  const fams = Array.isArray(d.families) ? d.families.filter(f => typeof f === 'string').map(f => f.toLowerCase()) : [];
  // Ollama does not list capabilities in /api/tags, so a picture-reading model is recognised by
  // its vision-encoder family or its name. A model that cannot read pictures ignores the image.
  const vision = fams.some(f => /^(clip|mllama|qwen2?5?vl|gemma3)$/.test(f)) || /vision|llava|moondream|minicpm-v|qwen2?\.?5?-?vl|gemma3|granite3\.2-vision/i.test(name);
  return { name, size: Number.isFinite(m.size) ? m.size : 0, family: str(d.family, 40), params: str(d.parameter_size, 20), quant: str(d.quantization_level, 20), vision };
}

/** Reads one Ollama /api/chat reply (stream off) into text and timing. */
export function readAnswer(j, ms) {
  const text = j && j.message && typeof j.message.content === 'string' ? j.message.content : null;
  if (text == null) return { ok: false, error: 'BAD_RESPONSE' };
  const tokens = Number.isFinite(j.eval_count) ? j.eval_count : null;
  const evalNs = Number.isFinite(j.eval_duration) && j.eval_duration > 0 ? j.eval_duration : null;
  const loadNs = Number.isFinite(j.load_duration) ? j.load_duration : null;
  return {
    ok: true, text: text.trim(), ms, tokens,
    tokensPerSec: tokens != null && evalNs ? Math.round((tokens / (evalNs / 1e9)) * 10) / 10 : null,
    loadMs: loadNs != null ? Math.round(loadNs / 1e6) : null,
    // Without streaming, the first token comes after loading the model and reading the question.
    firstMs: loadNs != null && Number.isFinite(j.prompt_eval_duration) ? Math.round((loadNs + j.prompt_eval_duration) / 1e6) : null,
  };
}

export class Models {
  constructor({ url = DEFAULT_URL, fetch = globalThis.fetch, now = Date.now } = {}) {
    this.fetch = fetch; this.now = now; this.url = serverUrl(url) || DEFAULT_URL;
    this.queue = Promise.resolve();
  }

  setUrl(raw) { const u = serverUrl(raw); if (!u) return false; this.url = u; return true; }

  async #call(path, body, timeoutMs) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await this.fetch(this.url + path, {
        method: body ? 'POST' : 'GET', signal: ctl.signal, redirect: 'error',
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      if (text.length > MODEL_LIMITS.responseBytes) return { error: 'TOO_LARGE' };
      let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
      if (!res.ok) return { error: res.status === 404 ? 'NO_SUCH_MODEL' : 'SERVER_ERROR', detail: j && typeof j.error === 'string' ? j.error.slice(0, 200) : '' };
      return j ? { j } : { error: 'BAD_RESPONSE' };
    } catch (e) {
      return { error: e && e.name === 'AbortError' ? 'TIMEOUT' : 'NOT_RUNNING' };
    } finally { clearTimeout(timer); }
  }

  /** Installed models, or the reason there are none to show. */
  async list() {
    const r = await this.#call('/api/tags', null, MODEL_LIMITS.listTimeoutMs);
    if (r.error) return { ok: false, url: this.url, error: r.error, models: [] };
    const models = (Array.isArray(r.j.models) ? r.j.models : []).map(describeModel).filter(Boolean).slice(0, 200);
    return { ok: true, url: this.url, models };
  }

  /**
   * One question to one model. Questions run one after another, because a laptop GPU holds
   * one model at a time; running them together would only make every answer slower.
   */
  ask({ model, prompt, system = '', maxTokens = 512, images = [] } = {}) {
    if (!validModelName(model)) return Promise.resolve({ ok: false, error: 'BAD_MODEL' });
    if (!Array.isArray(images) || images.length > 1 || images.some(b => typeof b !== 'string' || !b || b.length > MODEL_LIMITS.imageChars || !/^[A-Za-z0-9+/]+={0,2}$/.test(b))) return Promise.resolve({ ok: false, error: 'BAD_IMAGE' });
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MODEL_LIMITS.prompt) return Promise.resolve({ ok: false, error: 'BAD_PROMPT' });
    if (typeof system !== 'string' || system.length > MODEL_LIMITS.system) return Promise.resolve({ ok: false, error: 'BAD_PROMPT' });
    const tokens = Math.max(16, Math.min(MODEL_LIMITS.answerTokens, Math.floor(Number(maxTokens) || 512)));
    const run = async () => {
      const user = images.length ? { role: 'user', content: prompt, images } : { role: 'user', content: prompt };
      const messages = system.trim() ? [{ role: 'system', content: system }, user] : [user];
      const t0 = this.now();
      const r = await this.#call('/api/chat', { model, messages, stream: false, options: { num_predict: tokens } }, MODEL_LIMITS.askTimeoutMs);
      if (r.error) return { ok: false, error: r.error, detail: r.detail || '' };
      return readAnswer(r.j, this.now() - t0);
    };
    return this.#queue(run);
  }

  #queue(run) {
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  /**
   * A conversation that may offer tools (TOOLS, by name). Returns the text and any tool calls,
   * reduced to known names and small arguments. Nothing is run here: the window decides.
   */
  chat({ model, messages, tools = [], maxTokens = 512 } = {}) {
    if (!validModelName(model)) return Promise.resolve({ ok: false, error: 'BAD_MODEL' });
    if (!Array.isArray(tools) || tools.length > 4 || tools.some(t => !Object.hasOwn(TOOLS, t)) || new Set(tools).size !== tools.length) return Promise.resolve({ ok: false, error: 'BAD_TOOLS' });
    const msgs = checkMessages(messages, tools);
    if (!msgs) return Promise.resolve({ ok: false, error: 'BAD_PROMPT' });
    const tokens = Math.max(16, Math.min(MODEL_LIMITS.answerTokens, Math.floor(Number(maxTokens) || 512)));
    return this.#queue(async () => {
      const t0 = this.now();
      const body = { model, messages: msgs, stream: false, options: { num_predict: tokens } };
      if (tools.length) body.tools = tools.map(t => TOOLS[t]);
      const r = await this.#call('/api/chat', body, MODEL_LIMITS.askTimeoutMs);
      if (r.error) return { ok: false, error: r.error, detail: r.detail || '' };
      const raw = r.j.message && Array.isArray(r.j.message.tool_calls) ? r.j.message.tool_calls.slice(0, 4) : [];
      const a = readAnswer({ ...r.j, message: { content: (r.j.message && typeof r.j.message.content === 'string') ? r.j.message.content : (raw.length ? '' : null) } }, this.now() - t0);
      if (!a.ok) return a;
      return { ...a, calls: raw.map(c => readCall(c, tools)).filter(Boolean) };
    });
  }

  /** Embeddings for up to 16 short texts, for searching documents by meaning (RAG). */
  embed({ model, input } = {}) {
    if (!validModelName(model)) return Promise.resolve({ ok: false, error: 'BAD_MODEL' });
    if (!Array.isArray(input) || !input.length || input.length > EMBED_LIMITS.inputs || input.some(t => typeof t !== 'string' || !t.trim() || t.length > EMBED_LIMITS.chars)) return Promise.resolve({ ok: false, error: 'BAD_PROMPT' });
    return this.#queue(async () => {
      const t0 = this.now();
      const r = await this.#call('/api/embed', { model, input, truncate: true }, MODEL_LIMITS.askTimeoutMs);
      if (r.error) return { ok: false, error: r.error, detail: r.detail || '' };
      const e = r.j.embeddings;
      if (!Array.isArray(e) || e.length !== input.length) return { ok: false, error: 'BAD_RESPONSE' };
      const dims = Array.isArray(e[0]) ? e[0].length : 0;
      if (!dims || dims > EMBED_LIMITS.dims || e.some(v => !Array.isArray(v) || v.length !== dims || v.some(x => typeof x !== 'number' || !Number.isFinite(x)))) return { ok: false, error: 'BAD_RESPONSE' };
      return { ok: true, vectors: e, dims, ms: this.now() - t0 };
    });
  }
}
