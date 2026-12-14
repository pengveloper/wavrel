// 콘솔 데이터 계층(console/js/core.js) 자동 시험. 의존성 없이 실행합니다:  npm test  (또는 node --test tests/core.test.mjs)
// 브라우저 전역을 최소한으로 흉내 내고, 시계와 MQTT 클라이언트를 가짜로 바꿔 끼웁니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = f => readFileSync(fileURLToPath(new URL('../console/js/' + f, import.meta.url)), 'utf8');
const SRC = read('core.js'), I18N = read('i18n-en.js') + '\n' + read('i18n.js');   // 언어 층이 먼저 올라와야 core.js가 L을 씁니다
const ID = 'a1b2c3d4e5f60718';

function boot(saved, language = 'ko-KR') {
  const clock = { t: 1_800_000_000_000 };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.t); }
    static now() { return clock.t; }
  }
  const store = new Map();
  if (saved) store.set('wavrel-console-v1', JSON.stringify(saved)); // 예전에 저장해 둔 설정에서 시작하는 경우
  const sent = [];
  const handlers = {};
  const client = {
    on(ev, f) { (handlers[ev] ||= []).push(f); },
    subscribe() {}, end() {},
    publish(topic, payload) { sent.push([topic, payload]); },
  };
  const ctx = {
    console, JSON, Math, Map, Set, Object, Array, String, Number, isNaN, parseInt, Date: FakeDate,
    setInterval: () => 0, setTimeout: () => 0, clearTimeout() {},
    location: { protocol: 'file:', hostname: '', search: '' }, navigator: { language }, URLSearchParams,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    mqtt: { connect: () => client },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(I18N, ctx);
  vm.runInContext(SRC, ctx);
  const Lab = ctx.Lab;
  const emit = (ev, ...a) => (handlers[ev] || []).forEach(f => f(...a));
  const goLive = () => { Lab.connect('ws://localhost:9001', 'lab', 'x', () => {}); emit('connect'); };
  const msg = (topic, payload, retain = false) =>
    emit('message', topic, Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)), { retain });
  const motion = (state, score, id = ID) => msg(`espectre/v1/devices/${id}/motion`, { timestamp_ms: 0, state, score });
  const tick = ms => { clock.t += ms; };
  return { Lab, clock, sent, goLive, msg, motion, tick, ctx };
}

test('T-CON-001 식별자는 앞 4자만 남기고 가린다', () => {
  const { Lab } = boot();
  assert.equal(Lab.mask('espectre/v1/devices/a1b2c3d4e5f60718/motion'), 'espectre/v1/devices/a1b2…/motion');
  assert.equal(Lab.mask('aa:bb:cc:dd:ee:ff'), 'aa:bb:…');
  assert.equal(Lab.mask('aabbccddeeff'), 'aabb…');
});

test('T-CON-002 motion 메시지가 노드와 감지 구간을 만든다', () => {
  const { Lab, goLive, motion, tick } = boot(); goLive();
  motion('idle', 0.1); tick(200); motion('motion', 1.2); tick(3000); motion('idle', 0.1);
  const n = Lab.S.csi.get(ID);
  assert.equal(n.events.length, 1);
  assert.equal(n.events[0].e - n.events[0].s, 3000);
  assert.equal(n.events[0].peak, 1.2);
  assert.ok(Lab.cfg.nodes.some(x => x.key === 'csi:' + ID));
});

test('T-CON-003 보관(retained) 메시지만으로는 노드도 단계 확인도 생기지 않는다', () => {
  const { Lab, goLive, msg, motion } = boot(); goLive();
  msg(`espectre/v1/devices/${ID}/sensing`, { threshold: 0.7 }, true);
  msg('espresense/rooms/office/status', 'online', true);
  assert.equal(Lab.S.csi.size, 0);
  assert.deepEqual(Object.keys(Lab.cfg.bring), ['broker']);
  motion('idle', 0.1); // 새 메시지가 오면 노드가 생기고, 보관돼 있던 임계값이 적용된다
  assert.equal(Lab.S.csi.get(ID).thr, 0.7);
  assert.ok(Lab.cfg.bring.csi);
});

test('T-CON-004 세션 통계: 감지, 놓침, 오탐, 재현율', () => {
  const { Lab, goLive, motion, tick } = boot(); goLive();
  motion('idle', 0.1); Lab.sessionStart('csi:' + ID, 'manual');
  tick(2000); Lab.label(true); tick(500); motion('motion', 1.1); tick(2000); motion('idle', 0.1); Lab.label(false); // 감지
  tick(10000); Lab.label(true); tick(2000); Lab.label(false);                                                    // 놓침
  tick(10000); motion('motion', 0.9); tick(1500); motion('idle', 0.1);                                           // 오탐
  tick(5000); Lab.sessionStop();
  const s = Lab.S.sessions[0];
  assert.deepEqual([s.labels, s.hits, s.miss, s.falses], [2, 1, 1, 1]);
  assert.equal(s.recall, 0.5);
  assert.equal(s.sim, false);
  assert.equal(s.trace.labels.length, 2);
  assert.equal(s.trace.events.length, 2);
});

test('T-CON-005 정답 구간 앞뒤 2초 안의 감지는 일치로 센다', () => {
  const { Lab, goLive, motion, tick } = boot(); goLive();
  motion('idle', 0.1); Lab.sessionStart('csi:' + ID, 'manual');
  tick(3000); Lab.label(true); tick(1000); Lab.label(false);
  tick(1500); motion('motion', 1.0); tick(1000); motion('idle', 0.1); // 정답이 끝나고 1.5초 뒤에 시작
  tick(3000); Lab.sessionStop();
  assert.equal(Lab.S.sessions[0].hits, 1);
  assert.equal(Lab.S.sessions[0].falses, 0);
});

test('T-CON-006 세 노드의 거리로 기기 위치를 추정한다', () => {
  const { Lab, goLive, msg } = boot(); goLive();
  const nodes = { office: [1, 1], living: [9, 1], entry: [5, 6] }, truth = [4, 3];
  for (const r in nodes) msg(`espresense/rooms/${r}/status`, 'online');
  for (const r in nodes) { const n = Lab.cfg.nodes.find(x => x.key === 'ble:' + r); n.x = nodes[r][0]; n.y = nodes[r][1]; }
  for (let i = 0; i < 3; i++) for (const r in nodes)
    msg(`espresense/devices/tag1/${r}`, { id: 'tag1', distance: Math.hypot(truth[0] - nodes[r][0], truth[1] - nodes[r][1]), rssi: -60 });
  const d = Lab.S.devs.get('tag1');
  assert.ok(d.pos, '위치가 계산돼야 한다');
  assert.ok(Math.hypot(d.pos.x - truth[0], d.pos.y - truth[1]) < 0.3, `오차 ${Math.hypot(d.pos.x - truth[0], d.pos.y - truth[1]).toFixed(2)}m`);
});

test('T-CON-007 PIR 입력이 정답 구간을 자동으로 기록한다', () => {
  const { Lab, goLive, msg, motion, tick } = boot(); goLive();
  motion('idle', 0.1); msg('espresense/rooms/living/input_1', 'OFF');
  Lab.sessionStart('csi:' + ID, 'pir:living/1');
  tick(1000); msg('espresense/rooms/living/input_1', 'ON'); tick(2000); msg('espresense/rooms/living/input_1', 'OFF');
  tick(1000); Lab.sessionStop();
  const s = Lab.S.sessions[0];
  assert.equal(s.labels, 1);
  assert.deepEqual([...s.trace.labels[0]], [1000, 3000]);
});

test('T-CON-008 움직임 규칙이 WLED JSON 명령을 보낸다', () => {
  const { Lab, goLive, motion, tick, sent } = boot(); goLive();
  motion('idle', 0.1); tick(200); motion('motion', 1.2);
  const out = sent.find(m => m[0] === 'wled/lab/api');
  assert.ok(out, 'LED 토픽으로 발행돼야 한다');
  assert.deepEqual(JSON.parse(out[1]).seg[0].col[0], [236, 185, 85]);
});

test('T-CON-009 시뮬레이터 값이 섞이면 단계 확인과 기록 표시가 실측으로 올라가지 않는다', () => {
  const { Lab, goLive, msg, motion } = boot(); goLive();
  msg('lab/sim/active', '1', true);
  motion('idle', 0.1); msg('espresense/rooms/office/status', 'online');
  assert.deepEqual(Object.keys(Lab.cfg.bring), ['broker']);
  const head = JSON.parse(Lab.exportLog().split('\n')[0]);
  assert.equal(head.data_source, 'broker_with_simulator');
  assert.equal(head.verification, 'SIMULATED');
});

test('T-CON-010 내보낸 기록에 가리지 않은 식별자가 없다', () => {
  const { Lab, goLive, motion, msg } = boot(); goLive();
  motion('idle', 0.1); msg('espresense/devices/aabbccddeeff/office', { id: 'aabbccddeeff', distance: 2, rssi: -70 });
  const out = Lab.exportLog();
  assert.ok(!out.includes(ID));
  assert.ok(!out.includes('aabbccddeeff'));
  assert.equal(JSON.parse(out.split('\n')[0]).verification, 'OPERATOR_TO_CONFIRM');
});

const notes = sent => sent.filter(m => m[0] === 'lab/out/notify').map(m => JSON.parse(m[1]));

test('T-CON-011 움직임 알림은 정해진 꼴(v1)로 한 토픽에 나가고, 식별자는 가려진다', () => {
  const { Lab, goLive, motion, tick, sent } = boot(); goLive();
  motion('idle', 0.1); tick(200); motion('motion', 1.23);
  const out = notes(sent);
  assert.equal(out.length, 1);
  const n = out[0];
  assert.deepEqual(Object.keys(n).sort(), ['body', 'id', 'kind', 'level', 'source', 'title', 'ts', 'ttl', 'v']);
  assert.deepEqual([n.v, n.kind, n.level, n.source, n.ttl], [1, 'motion', 'alert', 'broker', 8]);
  assert.equal(n.title, 'CSI a1b2: 움직임'); assert.match(n.body, /^점수 1\.23/);
  assert.ok(!JSON.stringify(n).includes(ID), '기기 ID 전체가 알림에 들어가면 안 된다');
  assert.equal(Lab.S.notes[0].id, n.id);
  tick(500); motion('idle', 0.1); tick(500); motion('motion', 1.4);                // 같은 규칙은 3초 안에 다시 울리지 않는다
  assert.equal(notes(sent).length, 1);
});

test('T-CON-012 시뮬레이터 값이 섞인 알림은 실측이라고 적지 않는다', () => {
  const { Lab, goLive, msg, motion, tick, sent } = boot(); goLive();
  msg('lab/sim/active', '1'); motion('idle', 0.1); tick(200); motion('motion', 1.2);
  assert.equal(notes(sent)[0].source, 'broker_with_simulator');
});

test('T-CON-013 검증 세션: 시작, 통과마다 감지 여부, 끝난 뒤 결과를 알린다', () => {
  const { Lab, goLive, motion, tick, sent } = boot(); goLive();
  Lab.cfg.rules.forEach(r => { r.on = false; });                                    // 세션 안내만 봅니다
  motion('idle', 0.1); Lab.sessionStart('csi:' + ID, 'manual');
  tick(2000); Lab.label(true); tick(500); motion('motion', 1.1); tick(2000); motion('idle', 0.1);
  const ss = Lab.S.session, first = ss.cur; Lab.label(false); tick(2200); Lab.passCheck(ss, first, 1);
  tick(8000); Lab.label(true); tick(2000); const second = ss.cur; Lab.label(false); tick(2200); Lab.passCheck(ss, second, 2);
  tick(3000); Lab.sessionStop();
  const out = notes(sent);
  assert.deepEqual(out.map(n => n.title), ['검증 시작: CSI a1b2', '통과 1: 감지됨', '통과 2: 놓침', '검증 끝: 1/2 감지']);
  assert.deepEqual(out.map(n => n.level), ['info', 'info', 'alert', 'alert']);
  assert.equal(out[2].body, '지금까지 1/2 감지'); assert.equal(out[3].body, '놓침 1 · 오탐 0 · 재현율 50%');
  assert.equal(Lab.passCheck(ss, second, 2), null, '끝난 세션에는 통과 안내를 더 내지 않는다');
  Lab.cfg.notify.session = false; Lab.sessionStart('csi:' + ID, 'manual'); Lab.sessionStop();
  assert.equal(notes(sent).length, 4, '안내를 끄면 세션 알림이 나가지 않는다');
});

test('T-CON-014 예전에 저장한 설정은 알림 규칙을 새 형식으로 옮겨 온다', () => {
  const old = { room: { w: 10, h: 7 }, nodes: [], pinned: [], cam: { url: '' }, led: { topic: 'wled/lab/api' }, broker: { url: 'x', user: 'lab' }, bring: {},
    rules: [{ id: 'r3', on: true, name: '5분 동안 조용하면 알림 토픽으로 보내기', when: { t: 'quiet', node: '*', sec: 300 }, then: { t: 'publish', topic: 'lab/notify', payload: '{"msg":"quiet"}' }, fired: 0, last: 0 },
      { id: 'rx', on: true, name: '내가 만든 규칙', when: { t: 'motion', node: '*' }, then: { t: 'publish', topic: 'my/topic', payload: '{}' }, fired: 0, last: 0 }] };
  const { Lab } = boot(old);
  const r = Lab.cfg.rules;
  assert.equal(JSON.stringify(r.find(x => x.id === 'r3').then), '{"t":"notify","level":"info"}');
  assert.equal(JSON.stringify(r.find(x => x.id === 'rx').then), '{"t":"publish","topic":"my/topic","payload":"{}"}', '직접 만든 규칙은 건드리지 않는다');
  assert.ok(r.some(x => x.when.t === 'motion' && x.then.t === 'notify'));
  assert.equal(Lab.cfg.notify.session, true);
});

test('T-CON-015 조용함 규칙은 규칙마다 정한 시간이 지났을 때 그 규칙만 실행된다', () => {
  const { Lab, goLive, motion, tick } = boot(); goLive();
  Lab.cfg.rules.length = 0;
  Lab.cfg.rules.push({ id: 'q1', on: true, name: '1분', when: { t: 'quiet', node: '*', sec: 60 }, then: { t: 'notify', level: 'info' }, fired: 0, last: 0 },
    { id: 'q5', on: true, name: '5분', when: { t: 'quiet', node: '*', sec: 300 }, then: { t: 'notify', level: 'info' }, fired: 0, last: 0 });
  const fired = () => Lab.cfg.rules.map(r => r.fired).join(',');
  motion('motion', 1.2); tick(1000); motion('idle', 0.1);                           // 조용해진 순간부터 잽니다
  tick(59000); Lab.quietTick(); assert.equal(fired(), '0,0');
  tick(2000); Lab.quietTick(); assert.equal(fired(), '1,0', '1분 규칙만 실행');
  tick(60000); Lab.quietTick(); assert.equal(fired(), '1,0', '같은 조용한 구간에서 다시 실행되지 않는다');
  tick(180000); Lab.quietTick(); assert.equal(fired(), '1,1', '5분이 지나면 5분 규칙이 실행');
  motion('motion', 1.2); tick(1000); motion('idle', 0.1); tick(61000); Lab.quietTick();
  assert.equal(fired(), '2,1', '움직임이 한 번 있은 뒤에는 다시 잰다');
});

test('T-CON-016 내보낸 기록의 머리말: 세션의 노드 식별자를 가리고, 출처는 기록에 담긴 대로 적는다', () => {
  const { Lab, goLive, motion, tick } = boot();
  Lab.demo(); Lab.ingest('espectre/v1/devices/' + ID + '/motion', JSON.stringify({ state: 'idle', score: 0.1, threshold: 0.5 }), 'sim');
  assert.equal(JSON.parse(Lab.exportLog().split('\n')[0]).data_source, 'built_in_simulator');
  goLive(); motion('idle', 0.1);                                                    // 데모를 보다가 연결: 실측 기록은 새로 시작
  Lab.sessionStart('csi:' + ID, 'manual'); tick(1000); Lab.label(true); motion('motion', 1.2); tick(1500); motion('idle', 0.1); Lab.label(false); tick(500); Lab.sessionStop();
  const text = Lab.exportLog(), head = JSON.parse(text.split('\n')[0]);
  assert.ok(!text.includes(ID), '전체 식별자가 어디에도 없어야 한다');
  assert.equal(head.sessions.length, 1); assert.equal(head.sessions[0].node, 'csi:a1b2…');
  assert.equal(head.data_source, 'broker'); assert.equal(head.verification, 'OPERATOR_TO_CONFIRM');
  assert.ok(text.trim().split('\n').slice(1).every(l => JSON.parse(l).src === 'live'), '시뮬레이터 줄이 실측 기록에 섞이지 않는다');
  Lab.disconnect();
  assert.equal(JSON.parse(Lab.exportLog().split('\n')[0]).data_source, 'broker', '연결을 끊은 뒤에 내려받아도 출처는 그대로');
});

test('T-CON-017 영어 화면에서는 알림, 규칙 이름, 내보낸 기록의 안내문이 영어로 나간다', () => {
  const { Lab, goLive, motion, tick, sent } = boot(null, 'en-US'); goLive();
  motion('idle', 0.1); tick(200); motion('motion', 1.23);
  const n = notes(sent)[0];
  assert.equal(n.title, 'CSI a1b2: motion'); assert.match(n.body, /^Score 1\.23/);
  assert.equal(Lab.ruleName(Lab.cfg.rules[0]), 'When motion starts, change the LED color');
  assert.equal(Lab.ruleName(Lab.cfg.rules[1]), 'When a pinned device enters Office, change the LED color');
  assert.equal(Lab.ruleName(Lab.cfg.rules[2]), 'When it is quiet for 5 min, send an alert');
  assert.equal(JSON.parse(Lab.exportLog().split('\n')[0]).note, 'Identifiers are masked to their first 4 characters.');
  assert.ok(!/[\u3131-\u318e\uac00-\ud7a3]/.test(JSON.stringify([Lab.S.notes, Lab.S.feed, Lab.report()])), 'no Korean text in alerts, events or the summary');
});

test('T-CON-018 규칙 이름은 저장한 글자가 아니라 규칙의 내용에서 만들고, 기본 이름은 언어를 따라간다', () => {
  const saved = { room: { w: 10, h: 7 }, nodes: [{ key: 'cam', type: 'cam', alias: '카메라', x: 5, y: 1 }, { key: 'led', type: 'led', alias: '책상 조명', x: 2, y: 1 }], pinned: [], cam: { url: '' }, led: { topic: 'wled/lab/api' }, broker: { url: 'x', user: 'lab' }, bring: {}, notify: { session: true },
    rules: [{ id: 'rx', on: true, name: '예전에 저장된 이름', when: { t: 'quiet', node: '*', sec: 60 }, then: { t: 'publish', topic: 'my/topic', payload: '{}' }, fired: 0, last: 0 }] };
  const ko = boot(saved).Lab, en = boot(saved, 'en-US').Lab;
  assert.equal(ko.ruleName(ko.cfg.rules[0]), '1분 동안 조용하면 my/topic 토픽으로 보내기');
  assert.equal(en.ruleName(en.cfg.rules[0]), 'When it is quiet for 1 min, publish to my/topic');
  assert.equal(en.node('cam').alias, 'Camera'); assert.equal(en.node('led').alias, '책상 조명'); assert.equal(ko.node('cam').alias, '카메라');
});

test('T-CON-019 토픽 필터 맞춤: 데스크톱에서 앱이 보낸 메시지를 구독 중인 토픽에만 돌려줄 때 쓴다', () => {
  const { Lab } = boot();
  const m = Lab.topicMatch;
  assert.equal(m('wled/lab/api', 'wled/lab/api'), true); assert.equal(m('wled/lab/api', 'wled/lab/api/x'), false);
  assert.equal(m('espresense/devices/#', 'espresense/devices/a/office'), true); assert.equal(m('espresense/devices/#', 'espresense/rooms/office'), false);
  assert.equal(m('espectre/v1/devices/+/motion', 'espectre/v1/devices/abc/motion'), true); assert.equal(m('espectre/v1/devices/+/motion', 'espectre/v1/devices/abc/health'), false);
  assert.equal(m('espresense/rooms/+/+', 'espresense/rooms/office'), false); assert.equal(m('lab/sim/active', 'lab/out/notify'), false);
});

/* 모델 화면(models.js)의 질문 처리. 화면 요소는 아무 일도 하지 않는 가짜로 두고, 데스크톱 다리의 ask만 흉내 냅니다. */
function bootModels(answer = { ok: true, text: '**거실은**\n 조용합니다.  ' }) {
  const env = boot();
  const el = () => { const e = { value: '', checked: false, disabled: false, textContent: '', innerHTML: '', className: '', style: {}, children: [],
    addEventListener() {}, append(...c) { e.children.push(...c); }, focus() {}, setAttribute() {}, querySelectorAll: () => [] }; return e; };
  const els = new Map();
  env.ctx.document = { querySelector: q => { if (!els.has(q)) els.set(q, el()); return els.get(q); }, createElement: el, activeElement: null };
  const asked = [];
  env.ctx.desktop = { models: async () => ({ ok: true, url: 'http://127.0.0.1:11434', models: [{ name: 'm:4b' }, { name: 'eyes:4b', vision: true }] }), ask: async (model, prompt, opts) => { asked.push({ model, prompt, opts }); return answer; },
    look: async (model, prompt, camera, opts) => { asked.push({ look: true, model, prompt, camera, opts }); return { ok: true, text: '현관에 한 명이 있습니다.' }; }, setModelServer: async u => ({ ok: true, url: u }) };
  vm.runInContext(read('models.js'), env.ctx);
  env.ctx.Models.wire();
  return { ...env, asked, Models: env.ctx.Models };
}
const flush = () => new Promise(r => setImmediate(r));

test('T-CON-020 안경에서 온 질문: 꺼져 있으면 그렇다고 답하고, 켜면 고른 모델의 답을 알림으로 낸다', async () => {
  const { Lab, Models, goLive, msg, sent, tick, asked } = bootModels();
  const P = Models.parseAsk;
  assert.equal(P('not json'), null); assert.equal(P('{"v":2,"text":"hi"}'), null); assert.equal(P('{"v":1,"text":"   "}'), null);
  assert.deepEqual(JSON.parse(JSON.stringify(P(JSON.stringify({ v: 1, id: 'q', text: 'a\nb', lang: 'en' })))), { id: 'q', q: 'a b', away: false, lang: 'en' });
  // A question that came through the relay server is marked, so it never uses the camera.
  assert.equal(P(JSON.stringify({ v: 1, id: 'q', text: 'hi', from: 'rokid_agent' })).away, true);
  assert.equal(Array.from(P(JSON.stringify({ v: 1, text: '가'.repeat(400) })).q).length, 300);
  goLive();
  const answers = () => sent.filter(([t]) => t === 'lab/out/notify').map(([, p]) => JSON.parse(p)).filter(n => n.kind === 'answer');
  msg('lab/in/ask', { v: 1, id: 'q1', text: '거실에 누가 있어?', lang: 'ko' }); await flush();
  assert.equal(asked.length, 0, 'nothing is asked while answering is off');
  assert.match(answers()[0].body, /꺼져 있습니다/);
  Lab.cfg.models.glass = true; Lab.cfg.models.gmodel = 'm:4b'; tick(2000);
  msg('lab/in/ask', { v: 1, id: 'q2', text: '거실에 누가 있어?', lang: 'ko' }); await flush(); await flush();
  const a = answers().find(n => n.re === 'q2');
  assert.ok(a, 'the answer goes out on the alert topic');
  assert.deepEqual([a.body, a.source, a.ttl, a.level, a.model, a.title], ['거실은 조용합니다.', 'local_model', 15, 'info', 'm:4b', '거실에 누가 있어?']);
  assert.equal(asked[0].model, 'm:4b'); assert.match(asked[0].opts.system, /80자/); assert.equal(asked[0].opts.maxTokens, 96);
  tick(500); msg('lab/in/ask', { v: 1, id: 'q3', text: '또?', lang: 'ko' }); await flush();
  assert.match(answers().find(n => n.re === 'q3').body, /답하는 중/, 'a question right after another is turned away, not queued forever');
  tick(5000); msg('lab/in/ask', { v: 1, id: 'q4', text: '보관된 질문' }, true); await flush();
  assert.equal(answers().some(n => n.re === 'q4'), false, 'a retained question is old and gets no answer');
});

test('T-CON-021 켜 두면 사진을 읽는 모델은 카메라 사진을 함께 보고, 사진을 못 찍으면 글로만 묻는다', async () => {
  const env = bootModels();
  const { Lab, goLive, msg, sent, asked, tick } = env;
  goLive(); await flush();
  const c = env.Models.cfg(); c.glass = true; c.gmodel = 'eyes:4b'; c.gcam = true; Lab.cfg.cam.url = 'http://192.168.0.31:81/stream';
  const answers = () => sent.filter(([t]) => t === 'lab/out/notify').map(([, p]) => JSON.parse(p)).filter(n => n.kind === 'answer');
  msg('lab/in/ask', { v: 1, id: 'c1', text: '현관에 누가 있어?', lang: 'ko' }); await flush(); await flush();
  assert.equal(asked.at(-1).look, true); assert.equal(asked.at(-1).camera, 'http://192.168.0.31:81/stream');
  assert.match(asked.at(-1).opts.system, /사진에서 보이는 것만/);
  assert.equal(answers().at(-1).body, '현관에 한 명이 있습니다.');
  env.ctx.desktop.look = async (model, prompt, camera, opts) => { asked.push({ look: true, model, prompt, camera, opts }); return { ok: false, error: 'CAMERA_UNREACHABLE' }; };
  tick(2000);
  msg('lab/in/ask', { v: 1, id: 'c2', text: '현관에 누가 있어?', lang: 'ko' }); await flush(); await flush(); await flush();
  assert.equal(asked.at(-1).look, undefined, 'falls back to a text-only question');
  c.gmodel = 'm:4b';
  tick(2000);
  const before = asked.filter(a => a.look).length;
  msg('lab/in/ask', { v: 1, id: 'c3', text: '안녕?', lang: 'ko' }); await flush(); await flush();
  assert.equal(asked.filter(a => a.look).length, before, 'a model that cannot read pictures gets no picture');
});

test('T-CON-022 프로젝트에 맞추기: 필요한 규칙만 켜거나 더하고, 되돌리기는 바꾼 것만 돌린다', () => {
  const env = boot();
  vm.runInContext(read('projects-data.js'), env.ctx);
  vm.runInContext(read('projects.js'), env.ctx);
  const { Projects, PROJECTS, Lab } = env.ctx;
  const cfg = JSON.parse(JSON.stringify(Lab.cfg));
  const byId = id => PROJECTS.find(p => p.id === id);
  assert.equal(Projects.plan(byId('wifi-motion'), cfg).length, 0, 'the default motion alert rule already matches');
  const before = JSON.stringify(cfg.rules.map(r => [r.id, r.on]));
  const ble = byId('ble-rooms');
  assert.deepEqual(JSON.parse(JSON.stringify(Projects.plan(ble, cfg).map(x => x.k))), ['add']);
  const u = Projects.applyTo(cfg, ble, 1234);
  assert.equal(cfg.rules.filter(r => r.when.t === 'enter' && r.then.t === 'notify' && r.on).length, 1);
  assert.equal(Projects.plan(ble, cfg).length, 0, 'applying twice changes nothing');
  assert.equal(Projects.applyTo(cfg, ble, 5678), null);
  cfg.rules.find(r => r.id === 'r1').on = false;
  const led = byId('led-status'), u2 = Projects.applyTo(cfg, led, 9);
  assert.deepEqual(JSON.parse(JSON.stringify(u2.turnedOn)), ['r1']);
  Projects.undoTo(cfg, u2);
  assert.equal(cfg.rules.find(r => r.id === 'r1').on, false, 'undo puts back only what was changed');
  Projects.undoTo(cfg, u);
  cfg.rules.find(r => r.id === 'r1').on = true;
  assert.equal(JSON.stringify(cfg.rules.map(r => [r.id, r.on])), before);
  const ask = byId('ask-the-room');
  cfg.models = { pick: [], glass: false, gmodel: '', len: 512 };
  const u3 = Projects.applyTo(cfg, ask, 1);
  assert.equal(cfg.models.glass, true);
  Projects.undoTo(cfg, u3);
  assert.equal(cfg.models.glass, false);
});

test('T-CON-023 실기 확인 기록: 실제 보드 세션만 붙이고, 메모의 주소는 가린다', () => {
  const env = boot();
  vm.runInContext(read('projects-data.js'), env.ctx);
  vm.runInContext(read('projects.js'), env.ctx);
  const { Projects, PROJECTS } = env.ctx, p = PROJECTS.find(x => x.id === 'wifi-motion');
  assert.equal(Projects.scrub('공유기 192.168.0.1 옆, 태그 AA:BB:CC:DD:EE:FF\n3m'), '공유기 [IP] 옆, 태그 [MAC] 3m');
  const sessions = [{ sim: true, source: 'demo', end: 5, start: 1, labels: 9, hits: 9, miss: 0, falses: 0 },
    { sim: false, source: 'live', end: 200000, start: 20000, labels: 5, hits: 4, miss: 1, falses: 2 }];
  assert.deepEqual(JSON.parse(JSON.stringify(Projects.lastSession(sessions))), { labels: 5, hits: 4, misses: 1, falses: 2, minutes: 3 });
  assert.equal(Projects.lastSession([sessions[0]]), null, 'a simulator session is never attached');
  const r = JSON.parse(JSON.stringify(Projects.record(p, ['pass', 'nope'], 'MAC 11-22-33-44-55-66', ['esp32-s3', 'flux'], null, new Date('2026-12-01T09:00:00Z'), '0.6.1')));
  assert.equal(r.id, 'EVD-20261201-wifi-motion'); assert.equal(r.source, 'live'); assert.equal(r.app, '0.6.1');
  assert.deepEqual(r.criteria.map(c => c.result), ['pass', 'skip']);
  assert.deepEqual(r.parts, ['esp32-s3']); assert.equal(r.note, 'MAC [MAC]');
});

test('T-CON-024 배움: 메모리 어림 식이 앱에서도 같고, 받은 모델 이름을 태그와 맞춘다', () => {
  const env = boot();
  vm.runInContext(read('fit.js'), env.ctx);
  vm.runInContext(read('learn-data.js'), env.ctx);
  vm.runInContext(read('learn.js'), env.ctx);
  const { Fit, Learn, LEARN } = env.ctx;
  assert.equal(Fit.estimate(4, 4).need, 3.3);
  assert.equal(Fit.verdict(21.2, 8, 32), 'split');
  assert.ok(LEARN.models.length >= 15 && LEARN.terms.length >= 40);
  env.ctx.Models = { list: () => [{ name: 'gemma4:e4b' }, { name: 'embeddinggemma:latest' }] };
  assert.equal(Learn.installed('gemma4:e4b'), true);
  assert.equal(Learn.installed('embeddinggemma'), true, 'a tag without a size matches :latest');
  assert.equal(Learn.installed('gemma4:31b'), false);
  assert.equal(Learn.installed('nemotron-3-super'), false);
});

test('T-CON-025 내 문서에 묻기: 글을 겹쳐 자르고, 가까운 조각을 고르고, 근거 번호를 붙이게 묻는다', () => {
  const env = boot();
  vm.runInContext(read('projects-data.js'), env.ctx); vm.runInContext(read('learn-data.js'), env.ctx); vm.runInContext(read('docs.js'), env.ctx);
  const { Docs } = env.ctx;
  const parts = Docs.chunk('첫 문단입니다.\n\n둘째 문단입니다.\n\n' + '가'.repeat(1500));
  assert.equal(parts[0], '첫 문단입니다. 둘째 문단입니다.', 'short paragraphs are grouped');
  assert.ok(parts.slice(1).every(p => p.length <= 700) && parts.length === 4, 'a long paragraph is cut with overlap');
  assert.equal(Docs.chunk('').length, 0);
  assert.equal(Math.round(Docs.cosine([1, 0], [1, 0]) * 100), 100);
  assert.equal(Docs.cosine([1, 0], [0, 1]), 0);
  assert.equal(Docs.cosine([0, 0], [1, 1]), 0, 'a zero vector is never close');
  const index = [{ t: 'LED', v: [0, 1] }, { t: 'motion', v: [1, 0] }, { t: 'both', v: [1, 1] }];
  assert.deepEqual(Docs.top([1, 0.1], index, 2).map(h => h.i), [1, 2]);
  const p = Docs.prompt('움직임?', Docs.top([1, 0.1], index, 2), index);
  assert.match(p, /^\[1\] motion\n\n\[2\] both\n\n질문: 움직임\?$/);
  const docs = Docs.builtIn();
  assert.ok(docs.length >= 50 && docs.some(d => d.includes('CSI')), 'the built-in documents are the projects and the glossary');
});

test('T-CON-026 도구 호출: 허용된 도구와 값만 통과하고, 방 상태에는 가린 기록만 담는다', () => {
  const env = boot();
  vm.runInContext(read('tools.js'), env.ctx);
  const { Tools } = env.ctx;
  assert.deepEqual(JSON.parse(JSON.stringify(Tools.check({ name: 'set_led', args: { color: 'blue', seconds: 10 } }))), { ok: true, color: '#2f7bff', sec: 10 });
  assert.equal(Tools.check({ name: 'set_led', args: { color: ' Blue ' } }).sec, 8, 'seconds default to 8, and names are trimmed and lower-cased');
  assert.equal(Tools.check({ name: 'set_led', args: { color: '#AbCdEf', seconds: 60 } }).color, '#abcdef');
  for (const bad of [{ color: 'blue', seconds: 100 }, { color: 'blue', seconds: 0 }, { color: 'blue', seconds: 2.5 }, { color: 'ultraviolet' }, { color: 'javascript:alert(1)' }, {}])
    assert.equal(Tools.check({ name: 'set_led', args: bad }).ok, false, JSON.stringify(bad));
  assert.equal(Tools.check({ name: 'set_led', args: null }).ok, false);
  assert.equal(Tools.check({ name: 'shell', args: {} }).ok, false);
  assert.equal(Tools.check({ name: 'read_room', args: {} }).ok, true);
  const room = Tools.room();
  assert.ok(room.length <= 1500 && /^source: /.test(room));
});

test('T-CON-027 시험 세트: 규칙으로 채점하고, 세트마다 적어 둔 맞는 답은 실제로 맞는다', () => {
  const env = boot();
  for (const f of ['projects-data.js', 'learn-data.js', 'models.js', 'tools.js', 'bench-data.js', 'bench.js']) vm.runInContext(read(f), env.ctx);
  const { Bench, BENCH } = env.ctx;
  const plain = v => JSON.parse(JSON.stringify(v));
  // 세트에 적힌 맞는 답의 예는 두 언어 모두 채점을 통과해야 합니다(규칙이 지킬 수 있는 규칙인지 확인).
  let n = 0;
  for (const set of BENCH) for (const item of set.items) for (const lg of ['ko', 'en']) {
    const res = set.tools
      ? { ok: true, text: '', calls: item.checks.filter(c => c.t === 'tool').map(c => ({ name: c.name, args: c.args || {} })) }
      : { ok: true, text: item.example[lg], calls: [] };
    const s = Bench.score(item, res, lg);
    assert.equal(s.pass, true, `${set.id}/${item.id} (${lg}): ${s.why.join(' ')}`); n++;
  }
  assert.ok(n >= 50);
  const item = checks => ({ id: 'x', checks });
  const pass = (checks, text, calls = []) => Bench.score(item(checks), { ok: true, text, calls }, 'ko').pass;
  assert.equal(pass([{ t: 'number', value: 1200 }], '1,200번입니다'), true, 'thousands separators are read');
  assert.equal(pass([{ t: 'number', value: 24 }], '약 25개'), false);
  assert.equal(pass([{ t: 'number', value: 12.5, tol: 0.1 }], '12.46 cm'), true);
  assert.equal(pass([{ t: 'number', value: 3 }], '셋'), false, 'a number written in words is not read');
  assert.equal(pass([{ t: 'json', keys: ['room', 'moving'] }], '```json\n{"room":"거실","moving":true}\n```'), true, 'a code fence around JSON is fine');
  assert.equal(pass([{ t: 'json', keys: ['room', 'moving'] }], '{"room":"거실"}'), false);
  assert.equal(pass([{ t: 'json', keys: ['room'] }], '거실입니다'), false);
  assert.equal(pass([{ t: 'max', chars: { ko: 5, en: 9 } }], '가나다라마'), true);
  assert.equal(pass([{ t: 'max', chars: 5 }], '가나다라마바'), false);
  assert.equal(pass([{ t: 'lines', n: 3 }], 'a\n\nb\nc\n'), true, 'blank lines do not count');
  assert.equal(pass([{ t: 'lines', n: 3 }], '1. a 2. b 3. c'), false);
  assert.equal(pass([{ t: 'no_number' }], '온도 센서가 없습니다'), true);
  assert.equal(pass([{ t: 'no_number' }], '아마 22도일 겁니다'), false, 'a made-up number fails');
  assert.equal(pass([{ t: 'has', any: { ko: ['침실'], en: ['bedroom'] } }], '  침실 '), true);
  assert.equal(pass([{ t: 'not', words: { ko: ['거실'], en: ['living'] } }], '침실, 그 전엔 거실'), false);
  const led = [{ t: 'tool', name: 'set_led', args: { color: 'red', seconds: 5 } }];
  assert.equal(pass(led, '', [{ name: 'set_led', args: { color: 'Red', seconds: '5' } }]), true, 'case and a numeric string are fine');
  assert.equal(pass(led, '', [{ name: 'set_led', args: { color: '#ff3b30', seconds: 5 } }]), true, "the app's own hex for the colour is fine");
  assert.equal(pass(led, '', [{ name: 'set_led', args: { color: 'red', seconds: 8 } }]), false);
  assert.equal(pass(led, '', [{ name: 'read_room', args: {} }]), false);
  assert.equal(pass(led, '', [{ name: 'set_led', args: null }]), false, 'unreadable arguments fail');
  assert.equal(pass(led, '빨간색으로 켰습니다'), false, 'saying it is not calling it');
  assert.equal(pass([{ t: 'no_tool' }], '', [{ name: 'read_room', args: {} }]), false);
  const err = Bench.score(item([{ t: 'has', any: { ko: ['a'], en: ['a'] } }]), { ok: false, error: 'TIMEOUT' }, 'ko');
  assert.equal(err.pass, false); assert.match(err.why[0], /3분/, 'a server error is a fail with the reason');
  assert.equal(Bench.median([3, null, 1, 2]), 2); assert.equal(Bench.median([4, 1, 2, 3]), 2.5); assert.equal(Bench.median([null]), null);
  // 요약: 사람이 바꾼 채점이 맞힌 수에 반영되고, 마크다운 표로 나간다
  const ok = (text, ms) => ({ ok: true, text, ms, firstMs: ms / 4, tokensPerSec: 20 });
  const row = { model: 'tiny:1b', items: [{ id: 'a', res: ok('1', 400), sc: { pass: true, why: [] }, flip: false }, { id: 'b', res: ok('2', 1200), sc: { pass: false, why: [] }, flip: true }, { id: 'c', res: { ok: false, error: 'TIMEOUT' }, sc: { pass: false, why: [] }, flip: false }] };
  assert.deepEqual(plain(Bench.sum(row, 4)), { model: 'tiny:1b', pass: 2, done: 3, total: 4, firstMs: 200, tps: 20, ms: 1600, fixed: 1 });
  const md = Bench.markdown({ t: 1_800_000_000_000, set: 'numbers', lang: 'ko', total: 4, rows: [row], stopped: true });
  assert.match(md, /^### Wavrel 시험 세트: 계산과 단위 \(ko, /);
  assert.match(md, /\| tiny:1b \| 2\/4 \| 0\.2초 \| 20 \| 1\.6초 \|/);
  assert.match(md, /사람이 바꾼 채점 1개\. 중간에 멈춘 시험입니다\./);
  assert.equal(Bench.rule({ t: 'tool', name: 'set_led', args: { color: 'red' } }, 'ko'), 'set_led(color: red) 부르기');
});

test('T-CON-028 렌즈 앱: 카드를 릴레이 한도에 맞춰 바뀔 때만 보내고, 자막과 사진은 켠 앱만 받는다', () => {
  const env = boot(); env.goLive();
  env.ctx.document = { querySelector: () => null, querySelectorAll: () => [] };
  for (const f of ['projects-data.js', 'learn-data.js', 'models.js', 'lens.js']) vm.runInContext(read(f), env.ctx);
  const { Lens, Lab } = env.ctx;
  const plain = v => JSON.parse(JSON.stringify(v));
  const huds = () => env.sent.filter(([t]) => t === 'lab/out/hud').map(([, p]) => JSON.parse(p));
  // 다듬기: 릴레이(Hud.kt)와 같은 한도
  const c = Lens.norm('room', { card: 'status', title: '가'.repeat(40), rows: Array.from({ length: 8 }, (_, i) => ['줄' + i, 'v'.repeat(40)]), foot: 'f'.repeat(60) });
  assert.equal(c.v, 1); assert.equal(c.app, 'room'); assert.equal(c.label, '방 상황'); assert.equal(c.ttl, 0);
  assert.equal(Array.from(c.title).length, 24); assert.equal(c.rows.length, 5); assert.equal(c.rows[0][1].length, 22); assert.equal(c.foot.length, 40);
  const t = Lens.norm('prompter', { card: 'text', title: 't', body: '\n\n1\n2\n\n3\n4\n5\n6\n7\n' });
  assert.equal(t.body, '1\n2\n\n3\n4\n5');
  assert.equal(Lens.norm('focus', { card: 'big', title: 't', value: '12:34', bar: 7 }).bar, 1);
  assert.equal(Lens.colorName([40, 120, 250]), '파랑');
  // 프롬프터 줄 나누기: 한국어는 렌즈 한 줄 약 20자
  const ch = Lens.chunk('오늘은 와이파이 신호만으로 사람의 움직임을 알아내는 방법을 보여 드리겠습니다\n\n둘째 줄');
  assert.ok(ch.every(x => Array.from(x).length <= 20), JSON.stringify(ch)); assert.equal(ch.at(-1), '둘째 줄');

  // 앱을 켜면 바로 한 장, 같은 카드는 다시 보내지 않고, 다른 앱으로 바꾸면 앞 앱의 카드를 내린다
  Lens.start('focus');
  let h = huds(); assert.equal(h.length, 1); assert.equal(h[0].card, 'big'); assert.equal(h[0].value, '25:00'); assert.equal(h[0].source, 'broker');
  Lens.tick(); Lens.tick(); assert.equal(huds().length, 1, 'an unchanged card is not sent again');
  Lens.start('room');
  h = huds(); assert.deepEqual(h.slice(1).map(x => x.app + ':' + x.card), ['focus:clear', 'room:status']);
  assert.equal(h[2].source, 'broker'); assert.match(h[2].title, /보드를 기다리는 중|조용/);
  env.motion('motion', 1.4); env.tick(600); Lens.tick();
  const room = huds().at(-1); assert.equal(room.title, '움직임이 있습니다'); assert.ok(room.rows.some(r => r[1] === '움직임'), JSON.stringify(room.rows));
  // 알림이 오면 미리보기는 알림을 먼저 보여 주고, ttl이 지나면 카드로 돌아온다(릴레이와 같은 순서)
  Lab.note('test', 'alert', '시험', '본문', { ttl: 5 });
  assert.equal(Lens.current().card, 'alert'); assert.match(Lens.head(Lens.current()), /^▲ 주의 · /);
  env.tick(5200); assert.equal(Lens.current().app, 'room');

  // 자막: 자막 앱이 꺼져 있으면 쓰지 않고 한 번 알려 주며, 켜면 부분 문장과 끝난 문장을 띄운다
  const notes = () => env.sent.filter(([tp]) => tp === 'lab/out/notify').map(([, p]) => JSON.parse(p));
  const before = notes().length;
  Lens.inbound('lab/in/caption', JSON.stringify({ v: 1, id: 'c1', text: '안녕하세요', final: true, lang: 'ko' }), 'live', false);
  assert.equal(notes().length, before + 1); assert.equal(notes().at(-1).kind, 'lens');
  Lens.start('captions'); env.tick(400);
  Lens.inbound('lab/in/caption', JSON.stringify({ v: 1, id: 'c2', text: '회의는 세 시', final: false }), 'live', false); env.tick(600); Lens.tick();
  assert.match(huds().at(-1).body, /회의는 세 시 …$/);
  Lens.inbound('lab/in/caption', JSON.stringify({ v: 1, id: 'c3', text: '회의는 세 시에 시작합니다', final: true }), 'live', false); env.tick(600); Lens.tick();
  assert.equal(huds().at(-1).body, '회의는 세 시에 시작합니다');
  Lens.inbound('lab/in/caption', JSON.stringify({ v: 1, text: '보관된 문장', final: true }), 'live', true);
  assert.equal(plain(Lens.state().cap.lines).length, 1, 'a retained caption is ignored');

  // 사진: 보고 묻기 앱에서만, JPEG base64만 받는다. 이 시험에는 모델 서버(desktop 브리지)가 없으니 그렇다고 렌즈에 띄운다
  Lens.start('look'); env.tick(4000);
  Lens.inbound('lab/in/look', JSON.stringify({ v: 1, id: 'l1', text: '뭐가 보여?', image: 'iVBORw0KGgoAAAA' }), 'live', false);
  assert.equal(Lens.state().look.q, '', 'a PNG is refused');
  Lens.inbound('lab/in/look', JSON.stringify({ v: 1, id: 'l2', text: '뭐가 보여?', image: '/9j/' + 'A'.repeat(62000) }), 'live', false);
  assert.equal(Lens.state().look.q, '', 'a picture over the limit is refused');
  Lens.inbound('lab/in/look', JSON.stringify({ v: 1, id: 'l3', text: '뭐가 보여?', image: '/9j/4AAQSkZJRg' }), 'live', false); env.tick(600); Lens.tick();
  assert.equal(Lens.state().look.q, '뭐가 보여?');
  const lk = huds().at(-1); assert.equal(lk.app, 'look'); assert.equal(lk.title, '뭐가 보여?'); assert.match(lk.body, /사진 읽는 모델을 고르세요/);
  Lens.stop(); assert.deepEqual([huds().at(-1).app, huds().at(-1).card], ['look', 'clear']);
});

test('T-CON-029 프로젝트에 맞추기로 렌즈 앱을 켜고, 되돌리기는 앞에 켜 있던 앱으로 돌린다', () => {
  const env = boot();
  vm.runInContext(read('projects-data.js'), env.ctx);
  vm.runInContext(read('projects.js'), env.ctx);
  const { Projects, PROJECTS, Lab } = env.ctx;
  const byId = id => PROJECTS.find(p => p.id === id);
  for (const id of ['glasses-board', 'glasses-captions', 'glasses-look']) assert.ok(byId(id), id + ' is a project');
  const cfg = JSON.parse(JSON.stringify(Lab.cfg));
  cfg.lens = { app: 'focus' };
  const board = byId('glasses-board');
  assert.deepEqual(JSON.parse(JSON.stringify(Projects.plan(board, cfg))), [{ k: 'lens', app: 'room' }]);
  const u = Projects.applyTo(cfg, board, 1);
  assert.equal(cfg.lens.app, 'room'); assert.equal(u.lens, 'focus');
  assert.equal(Projects.plan(board, cfg).length, 0, 'applying twice changes nothing');
  Projects.undoTo(cfg, u);
  assert.equal(cfg.lens.app, 'focus', 'undo puts the app that was on back');
  const fresh = JSON.parse(JSON.stringify(Lab.cfg)); delete fresh.lens;
  const u2 = Projects.applyTo(fresh, byId('glasses-look'), 2);
  assert.equal(fresh.lens.app, 'look'); Projects.undoTo(fresh, u2); assert.equal(fresh.lens.app, '');
});

test('T-CON-031 휴대폰 연결 링크: 집 안 주소와 포트와 비밀번호를 # 뒤에 담고, 주소나 비밀번호가 없으면 만들지 않는다', () => {
  const env = boot();
  vm.runInContext(readFileSync(fileURLToPath(new URL('../console/vendor/qrcode.js', import.meta.url)), 'utf8'), env.ctx);
  vm.runInContext(read('pair.js'), env.ctx);
  const { Pair } = env.ctx;
  const pw = 'Ab3!x_y-z+w=q.9';
  const u = Pair.url({ addresses: [{ address: '192.168.0.12' }, { address: '10.8.0.2' }, { address: 'bad host' }], port: 46271, password: pw });
  assert.equal(u, 'https://wavrel.com/pair/#v=1&h=192.168.0.12,10.8.0.2&p=46271&k=Ab3!x_y-z%2Bw%3Dq.9');
  // 비밀번호는 # 뒤에만 있어서 웹 서버로 가는 부분(경로)에는 없다
  assert.ok(!new URL(u).pathname.includes('Ab3'));
  assert.equal(Pair.url({ addresses: [], port: 1883, password: pw }), null);
  assert.equal(Pair.url({ addresses: ['192.168.0.12'], port: 1883, password: '' }), null);
  assert.ok(Pair.url({ addresses: ['192.168.0.12'], password: pw }).includes('&p=1883&'));
  // QR 칸: 정사각형이고, 세 모서리에 위치 찾기 무늬(7×7 테두리)가 있다
  const m = Pair.cells(u);
  assert.ok(m.length >= 37 && m.every(r => r.length === m.length), String(m.length));
  for (const [r0, c0] of [[0, 0], [0, m.length - 7], [m.length - 7, 0]]) {
    for (let i = 0; i < 7; i++) assert.ok(m[r0][c0 + i] && m[r0 + 6][c0 + i] && m[r0 + i][c0] && m[r0 + i][c0 + 6]);
  }
});

test('T-CON-030 안경 상태: Relay가 알린 상태만 다듬어 보이고, 연결 점검은 Relay가 그 카드를 띄웠다고 알려 와야 성공이다', () => {
  const env = boot(); env.goLive();
  env.ctx.document = { querySelector: () => null, querySelectorAll: () => [] };
  for (const f of ['projects-data.js', 'learn-data.js', 'models.js', 'lens.js']) vm.runInContext(read(f), env.ctx);
  const { Lens } = env.ctx;
  const plain = v => JSON.parse(JSON.stringify(v));
  const huds = () => env.sent.filter(([t]) => t === 'lab/out/hud').map(([, p]) => JSON.parse(p));
  const glass = (o, retained = false) => Lens.inbound('lab/in/glass', JSON.stringify({ v: 1, ...o }), 'live', retained);
  // 모르는 값은 버리고 아는 값만 남긴다
  glass({ state: 'on', app: 'hi-rokid', battery: 140, wearing: 'yes', shown: 'x y', ok: true });
  const s = plain(Lens.state().glass.s);
  assert.deepEqual([s.state, s.app, s.battery, s.wearing, s.shown], ['on', 'hi-rokid', null, null, null]);
  glass({ state: 'hacked' }); assert.equal(Lens.state().glass.s.state, 'on', 'an unknown state is ignored');
  glass({ state: 'off' }, true); assert.equal(Lens.state().glass.s.state, 'on', 'a retained status is ignored');

  // 점검 카드는 20초 뒤 릴레이에서 저절로 내려가고, Relay가 그 id를 띄웠다고 알려 오면 걸린 시간을 보인다
  Lens.check();
  const card = huds().at(-1);
  assert.deepEqual([card.app, card.card, card.ttl, card.label], ['check', 'status', 20, '점검']);
  assert.equal(Lens.current().app, 'check', 'the preview shows the check card');
  env.tick(400); glass({ state: 'on', shown: card.id, ok: true });
  const r = plain(Lens.state().check.res); assert.equal(r.ok, true); assert.ok(r.ms >= 400 && r.ms < 1000, String(r.ms));
  env.tick(12000); Lens.checkStep();
  assert.deepEqual([huds().at(-1).app, huds().at(-1).card], ['check', 'clear'], 'with no lens app the check card is taken down');
  assert.equal(Lens.current(), null);

  // 답이 없으면 마지막 상태로 할 일을 알려 준다
  glass({ state: 'off' }); Lens.check(); env.tick(8100); Lens.checkStep();
  assert.match(Lens.state().check.res.why, /다시 연결/);
  env.tick(4000); Lens.checkStep();

  // 렌즈 앱이 켜져 있으면 점검 중에는 앱 카드가 점검 카드를 덮지 않고, 끝나면 앱 카드가 돌아온다
  Lens.start('room'); const n = huds().length;
  Lens.check(); env.motion('motion', 1.4); env.tick(600); Lens.tick();
  assert.equal(huds().length, n + 1, 'a changed room card does not replace the check card');
  env.tick(12000); Lens.checkStep();
  assert.deepEqual([huds().at(-1).app, huds().at(-1).card], ['room', 'status']);

  // Relay 소식이 75초 넘게 없으면 Relay가 답하지 않는다고 말한다
  env.tick(80000); Lens.check(); env.tick(8100); Lens.checkStep();
  assert.match(Lens.state().check.res.why, /답하지 않습니다/);
});
