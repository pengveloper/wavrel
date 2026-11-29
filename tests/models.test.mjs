// 로컬 모델 연결(desktop/main/models.mjs) 자동 시험. Ollama 대신 같은 API를 흉내 내는 작은 HTTP 서버에 붙습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Models, serverUrl, validModelName, describeModel, readAnswer, readCall, checkMessages, TOOLS } from '../desktop/main/models.mjs';

/** Ollama의 /api/tags, /api/chat만 흉내 내는 서버. handler로 응답을 바꿉니다. */
async function fakeOllama(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const j = body ? JSON.parse(body) : null; seen.push({ method: req.method, url: req.url, body: j });
      const out = handler(req, j, seen.length) || { status: 404, body: { error: 'not found' } };
      const send = () => { res.writeHead(out.status || 200, { 'content-type': 'application/json' }); res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body)); };
      out.delay ? setTimeout(send, out.delay) : send();
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise(r => server.close(r)) };
}

const TAGS = { models: [
  { name: 'nemotron-mini:4b', size: 2_700_000_000, details: { family: 'nemotron', parameter_size: '4B', quantization_level: 'Q4_K_M' } },
  { name: 'muse-glimmer:30b', size: 18_000_000_000, details: { family: 'muse', parameter_size: '30B', quantization_level: 'Q4_K_M' } },
  { name: '../../etc/passwd', size: 1 },
] };
const chat = text => ({ body: { message: { role: 'assistant', content: text }, eval_count: 40, eval_duration: 2e9, load_duration: 5e8, done: true } });

test('T-MOD-001 모델 서버 주소는 이 PC와 집 안 망의 http 주소만 받는다', () => {
  for (const [raw, want] of [['http://127.0.0.1:11434', 'http://127.0.0.1:11434'], ['http://localhost:11434/', 'http://localhost:11434'],
    ['http://192.168.0.20:11434', 'http://192.168.0.20:11434'], ['http://[::1]:11434', 'http://[::1]:11434']]) assert.equal(serverUrl(raw), want, raw);
  for (const raw of ['https://127.0.0.1:11434', 'http://8.8.8.8:11434', 'http://ollama.example.com', 'http://my-pc.local:11434',
    'http://user:pw@127.0.0.1:11434', 'http://127.0.0.1:11434/api', 'http://127.0.0.1:11434/?x=1', 'file:///etc/passwd', '', null]) assert.equal(serverUrl(raw), null, String(raw));
});

test('T-MOD-002 설치된 모델 목록을 읽고, 이상한 이름은 버린다', async () => {
  const s = await fakeOllama(req => (req.url === '/api/tags' ? { body: TAGS } : null));
  const r = await new Models({ url: s.url }).list();
  assert.equal(r.ok, true);
  assert.deepEqual(r.models.map(m => m.name), ['nemotron-mini:4b', 'muse-glimmer:30b']);
  assert.deepEqual(r.models[0], { name: 'nemotron-mini:4b', size: 2_700_000_000, family: 'nemotron', params: '4B', quant: 'Q4_K_M', vision: false });
  assert.equal(validModelName('a/b:1'), true); assert.equal(validModelName('a/../b'), false); assert.equal(describeModel({}), null);
  await s.close();
});

test('T-MOD-003 서버가 꺼져 있으면 NOT_RUNNING을 알린다', async () => {
  const s = await fakeOllama(() => null); const url = s.url; await s.close();
  const r = await new Models({ url }).list();
  assert.deepEqual([r.ok, r.error, r.models.length], [false, 'NOT_RUNNING', 0]);
});

test('T-MOD-004 질문을 보내고 답, 걸린 시간, 초당 토큰을 돌려준다', async () => {
  const s = await fakeOllama((req, j) => (req.url === '/api/chat' ? chat('  거실에 움직임이 있습니다.  ') : null));
  let t = 1000; const m = new Models({ url: s.url, now: () => (t += 250) });
  const r = await m.ask({ model: 'nemotron-mini:4b', prompt: '요약해 줘', system: '짧게', maxTokens: 64 });
  assert.deepEqual(r, { ok: true, text: '거실에 움직임이 있습니다.', ms: 250, tokens: 40, tokensPerSec: 20, loadMs: 500, firstMs: null });
  const sent = s.seen[0].body;
  assert.equal(sent.stream, false); assert.equal(sent.model, 'nemotron-mini:4b'); assert.equal(sent.options.num_predict, 64);
  assert.deepEqual(sent.messages, [{ role: 'system', content: '짧게' }, { role: 'user', content: '요약해 줘' }]);
  await s.close();
});

test('T-MOD-005 잘못된 모델 이름, 빈 질문, 너무 긴 질문은 서버에 보내지 않는다', async () => {
  const s = await fakeOllama(() => chat('x'));
  const m = new Models({ url: s.url });
  assert.equal((await m.ask({ model: '../x', prompt: 'hi' })).error, 'BAD_MODEL');
  assert.equal((await m.ask({ model: 'a', prompt: '   ' })).error, 'BAD_PROMPT');
  assert.equal((await m.ask({ model: 'a', prompt: 'x'.repeat(8001) })).error, 'BAD_PROMPT');
  assert.equal((await m.ask({ model: 'a', prompt: 'hi', system: {} })).error, 'BAD_PROMPT');
  assert.equal(s.seen.length, 0);
  await s.close();
});

test('T-MOD-006 질문은 한 번에 하나씩 차례로 처리한다', async () => {
  let active = 0, peak = 0;
  const s = await fakeOllama(() => { active++; peak = Math.max(peak, active); return { ...chat('ok'), delay: 60 }; });
  const orig = s.seen; const m = new Models({ url: s.url });
  const wrap = m.fetch; m.fetch = async (...a) => { const r = await wrap(...a); active--; return r; };
  const out = await Promise.all([m.ask({ model: 'a', prompt: '1' }), m.ask({ model: 'b', prompt: '2' }), m.ask({ model: 'c', prompt: '3' })]);
  assert.deepEqual(out.map(o => o.ok), [true, true, true]);
  assert.equal(peak, 1); assert.deepEqual(orig.map(x => x.body.model), ['a', 'b', 'c']);
  await s.close();
});

test('T-MOD-007 없는 모델과 이상한 응답을 구분해서 알린다', async () => {
  const s = await fakeOllama((req, j) => (j.model === 'missing' ? { status: 404, body: { error: "model 'missing' not found" } } : { body: '<html>' }));
  const m = new Models({ url: s.url });
  const a = await m.ask({ model: 'missing', prompt: 'hi' });
  assert.deepEqual([a.ok, a.error, a.detail], [false, 'NO_SUCH_MODEL', "model 'missing' not found"]);
  assert.equal((await m.ask({ model: 'other', prompt: 'hi' })).error, 'BAD_RESPONSE');
  assert.deepEqual(readAnswer({}, 1), { ok: false, error: 'BAD_RESPONSE' });
  assert.equal(m.setUrl('http://example.com'), false); assert.equal(m.url, s.url);
  await s.close();
});

test('T-MOD-008 사진 한 장을 함께 보내고, 사진 모양이 아닌 것은 보내지 않는다; 사진을 읽는 모델을 알아본다', async () => {
  const srv = await fakeOllama((req, j) => j && j.messages ? chat(j.messages.at(-1).images ? '사람 한 명이 보입니다.' : '사진이 없습니다.') : null);
  try {
    const m = new Models({ url: srv.url });
    const r = await m.ask({ model: 'gemma3:4b', prompt: '누가 있어?', images: ['/9j/4AAQSkZJRg=='] });
    assert.equal(r.ok, true); assert.equal(r.text, '사람 한 명이 보입니다.');
    assert.deepEqual(srv.seen.at(-1).body.messages.at(-1).images, ['/9j/4AAQSkZJRg==']);
    const before = srv.seen.length;
    for (const images of [['not base64!'], ['a', 'b'], 'x', [''], ['A'.repeat(4_100_001)]])
      assert.equal((await m.ask({ model: 'gemma3:4b', prompt: 'q', images })).error, 'BAD_IMAGE');
    assert.equal(srv.seen.length, before, 'refused pictures never reach the server');
  } finally { await srv.close(); }
  const d = n => describeModel({ name: n.name, size: 1, details: { families: n.f } });
  assert.equal(d({ name: 'llava:7b', f: ['llama', 'clip'] }).vision, true);
  assert.equal(d({ name: 'llama3.2-vision:11b', f: ['mllama'] }).vision, true);
  assert.equal(d({ name: 'gemma3:4b', f: ['gemma3'] }).vision, true);
  assert.equal(d({ name: 'qwen2.5vl:7b', f: ['qwen25vl'] }).vision, true);
  assert.equal(d({ name: 'nemotron-mini:4b', f: ['nemotron'] }).vision, false);
});

test('T-MOD-009 도구 호출: 정해진 도구의 설명만 보내고, 모델의 호출은 아는 이름과 작은 값으로 줄여 돌려준다', async () => {
  const s = await fakeOllama((req, j) => req.url === '/api/chat' ? { body: { message: { role: 'assistant', content: '',
    tool_calls: [{ function: { name: 'set_led', arguments: { color: 'blue', seconds: 10 } } }, { function: { name: 'rm_rf', arguments: {} } },
      { function: { name: 'read_room', arguments: '{}' } }, { function: { name: 'set_led', arguments: { color: { nested: true } } } }] },
    eval_count: 5, eval_duration: 1e8, load_duration: 2e8, prompt_eval_duration: 3e8 } } : null);
  const m = new Models({ url: s.url });
  const r = await m.chat({ model: 'gemma4:e4b', messages: [{ role: 'system', content: 'help' }, { role: 'user', content: 'LED 파랗게' }], tools: ['set_led', 'read_room'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.calls, [{ name: 'set_led', args: { color: 'blue', seconds: 10 } }, { name: 'read_room', args: {} }, { name: 'set_led', args: null }], 'unknown names are dropped, odd values become null');
  assert.equal(r.firstMs, 500, 'first word = loading + reading the question');
  const sent = s.seen.at(-1).body;
  assert.deepEqual(sent.tools, [TOOLS.set_led, TOOLS.read_room], 'only the fixed tool descriptions are sent');
  // 이어 가는 대화: 모델의 호출과 도구 결과
  const r2 = await m.chat({ model: 'gemma4:e4b', tools: ['set_led'], messages: [{ role: 'user', content: 'x' },
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'set_led', arguments: { color: 'blue' } } }] }, { role: 'tool', tool_name: 'set_led', content: 'done' }] });
  assert.equal(r2.ok, true);
  assert.equal(s.seen.at(-1).body.messages[2].tool_name, 'set_led');
  const before = s.seen.length;
  for (const bad of [
    { tools: ['shell'] }, { tools: ['set_led', 'set_led'] },
    { messages: [{ role: 'root', content: 'x' }] }, { messages: [{ role: 'system', content: 'only system' }] },
    { messages: [{ role: 'user', content: 'x' }, { role: 'tool', tool_name: 'shell', content: 'x' }] },
    { messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: '', tool_calls: [{ function: { name: 'shell', arguments: {} } }] }] },
    { messages: Array.from({ length: 13 }, () => ({ role: 'user', content: 'x' })) },
    { messages: [{ role: 'user', content: 'x'.repeat(8001) }] }]) {
    const x = await m.chat({ model: 'gemma4:e4b', messages: [{ role: 'user', content: 'hi' }], tools: ['set_led'], ...bad });
    assert.equal(x.ok, false, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal(s.seen.length, before, 'refused requests never reach the server');
  assert.equal(readCall({ function: { name: 'set_led', arguments: '{bad json' } }, ['set_led']).args, null);
  assert.equal(checkMessages([{ role: 'user', content: 'x', extra: 1 }], []).length, 1, 'extra keys are dropped, not passed on');
  await s.close();
});

test('T-MOD-010 임베딩: 16개까지 짧은 글을 보내고, 응답 모양이 맞을 때만 벡터를 돌려준다', async () => {
  let reply = j => ({ body: { embeddings: j.input.map((t, i) => [i, t.length, 1]) } });
  const s = await fakeOllama((req, j) => req.url === '/api/embed' ? reply(j) : null);
  const m = new Models({ url: s.url });
  const r = await m.embed({ model: 'embeddinggemma', input: ['가', '나다'] });
  assert.deepEqual({ ok: r.ok, dims: r.dims, vectors: r.vectors }, { ok: true, dims: 3, vectors: [[0, 1, 1], [1, 2, 1]] });
  assert.equal(s.seen.at(-1).body.truncate, true);
  const before = s.seen.length;
  for (const input of [[], Array(17).fill('x'), ['x'.repeat(4001)], [''], ['ok', 3], 'not a list']) assert.equal((await m.embed({ model: 'embeddinggemma', input })).ok, false);
  assert.equal((await m.embed({ model: '../x', input: ['a'] })).ok, false);
  assert.equal(s.seen.length, before);
  reply = () => ({ body: { embeddings: [[1, 2]] } });
  assert.equal((await m.embed({ model: 'e', input: ['a', 'b'] })).error, 'BAD_RESPONSE', 'one vector for two inputs');
  reply = () => ({ body: { embeddings: [[1, 'x']] } });
  assert.equal((await m.embed({ model: 'e', input: ['a'] })).error, 'BAD_RESPONSE');
  reply = () => ({ body: { embeddings: [[1, 2], [1]] } });
  assert.equal((await m.embed({ model: 'e', input: ['a', 'b'] })).error, 'BAD_RESPONSE', 'different sizes');
  await s.close();
});
