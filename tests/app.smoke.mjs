// 데스크톱 앱 연기 시험: 실제 Electron 창을 띄워 첫 실행부터 메시지 수신까지 확인합니다.
// 실행:  npm run test:app   (Linux에서는 화면이 필요합니다: xvfb-run -a npm run test:app)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import mqtt from 'mqtt';
import { _electron } from 'playwright-core';
import { createApp as relayServer } from '../server/app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'smoke'); fs.mkdirSync(out, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wavrel-'));
const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const linux = process.platform === 'linux';
const common = [...(linux ? ['--no-sandbox', '--password-store=basic', '--use-angle=swiftshader'] : []), '--enable-unsafe-swiftshader'];
const args = [...common, '--lang=ko', root, `--user-data-dir=${userData}`];   // 화면 언어는 기기 언어를 따르므로, 한국어 문장을 확인하는 첫 실행은 한국어로 띄웁니다
const ID = 'a1b2c3d4e5f60718';
// Ollama 대신 같은 API로 답하는 작은 서버. 모델 화면과 안경 질문 경로를 실제 앱에서 확인합니다.
const ollama = http.createServer((req, res) => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
  const j = b ? JSON.parse(b) : null; res.writeHead(200, { 'content-type': 'application/json' });
  if (req.url === '/api/tags') res.end(JSON.stringify({ models: [{ name: 'tiny-test:1b', size: 1e9, details: { family: 'test', parameter_size: '1B', quantization_level: 'Q4_0' } },
    { name: 'eyes-test:4b', size: 3e9, details: { family: 'test', families: ['test', 'clip'], parameter_size: '4B', quantization_level: 'Q4_0' } }] }));
  else if (req.url === '/api/embed') {
    // 낱말 몇 개가 있는지로 만든 벡터: 'CSI'가 든 질문은 'CSI'가 든 조각과 가깝습니다.
    res.end(JSON.stringify({ embeddings: j.input.map(t => [/CSI/.test(t) ? 1 : 0, /LED/.test(t) ? 1 : 0, /양자화/.test(t) ? 1 : 0, 0.05]) }));
  } else {
    const pic = j.messages.at(-1).images, user = (j.messages.find(m => m.role === 'user') || {}).content || '';
    if (pic) seenPictures.push(pic[0]);
    const timing = { eval_count: 8, eval_duration: 4e8, load_duration: 1e6, prompt_eval_duration: 2e8 };
    if (j.tools) {
      seenTools.push(j.tools.map(t => t.function.name));
      const done = j.messages.some(m => m.role === 'tool');
      const call = /100초/.test(user) ? { color: 'purple', seconds: 100 } : { color: 'blue', seconds: 10 };
      res.end(JSON.stringify({ message: done ? { role: 'assistant', content: 'LED 요청을 처리했습니다.' } : { role: 'assistant', content: '', tool_calls: [{ function: { name: 'set_led', arguments: call } }] }, ...timing }));
    } else res.end(JSON.stringify({ message: { role: 'assistant', content: pic ? '현관에 사람 한 명이 보입니다.' : /자료 조각/.test((j.messages[0] || {}).content || '') ? '와이파이 신호 정보로 움직임을 봅니다 [1].' : j.messages.some(m => m.role === 'system') ? '거실은 지금 조용합니다.' : '시험용 답입니다.' }, ...timing })); } }); });
const seenTools = [];
const seenPictures = [];
// 시험용 카메라: Tasmota처럼 /snapshot.jpg에서 아주 작은 JPEG 한 장을 줍니다.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const cam = http.createServer((req, res) => { if (req.url === '/snapshot.jpg') { res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(JPEG); } else { res.writeHead(404); res.end(); } });
await new Promise(r => cam.listen(0, '127.0.0.1', r));
await new Promise(r => ollama.listen(0, '127.0.0.1', r));
// 창을 다루는 동작은 모두 창 안에서 직접 실행합니다.
// Windows 빌드 서버에서는 시험 도구가 창이 열리는 순간을 놓치는 일이 있었고, 그러면 도구의 누르기와 기다림이 창은 멀쩡한데도 끝나지 않았습니다.
// 창 안에서 식을 실행하는 길은 그때도 동작했으므로, 조건 기다리기와 누르기를 그 길 위에 다시 만들었습니다.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const drive = page => ({
  async until(fn, arg, timeout = 20_000) { const end = Date.now() + timeout; let last = null;
    for (;;) { try { const v = await page().evaluate(fn, arg); if (v) return v; } catch (e) { last = e; }
      if (Date.now() > end) throw new Error('timed out waiting for ' + String(fn).replace(/\s+/g, ' ').slice(0, 160) + (arg == null ? '' : ' with ' + JSON.stringify(arg)) + (last ? ' (' + String(last.message).slice(0, 120) + ')' : ''));
      await sleep(150); } },
  present(sel, timeout) { return this.until(q => !!document.querySelector(q), sel, timeout); },
  // 누르기 전에, 그 자리에 정말 그 요소가 보이고 다른 것에 가려지지 않았는지 확인합니다
  async click(sel) {
    await this.until(q => { const e = document.querySelector(q); if (!e || e.disabled) return false; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); if (!b.width || !b.height) return false;
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return top === e || e.contains(top); }, sel, 30_000);
    await page().evaluate(q => { document.querySelector(q).click(); }, sel).catch(() => { /* 누르면 화면이 새로 열리는 버튼 */ }); },
  key(k) { return page().evaluate(key => { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }, k); },
});
// 화면 기록은 참고용입니다. GPU가 없는 빌드 서버에서는 3D 장면 캡처가 느릴 수 있어, 실패해도 시험 결과에는 넣지 않습니다.
const shot = async (win, name) => { try { await win.screenshot({ path: path.join(out, name), timeout: 15_000 }); } catch { console.log(`note screenshot skipped: ${name}`); } };
const step = (name, ok = true) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };
const tryConnect = password => new Promise(resolve => {
  const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { username: 'lab', password, reconnectPeriod: 0, connectTimeout: 8000, clientId: 'espresense-a1b2c3d4e5f6' });
  c.once('connect', () => resolve(c)); c.once('error', () => { c.end(true); resolve(null); });
});

const app = await _electron.launch({ args, cwd: root, env: { ...process.env, LANGUAGE: 'ko', WAVREL_MQTT_PORT: String(port), WAVREL_OLLAMA_URL: `http://127.0.0.1:${ollama.address().port}`, ...(linux ? { WAVREL_DEV_BASIC_STORE: '1' } : {}) }, timeout: 60_000 });
let failed = false;
try {
  let win = await app.firstWindow(); const ui = drive(() => win);
  const pageErrors = []; win.on('pageerror', e => pageErrors.push(String(e))); win.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });
  await ui.until(() => document.readyState !== 'loading', null, 90_000);   // 빌드 서버에서는 첫 화면(3D 장면 준비 포함)이 뜨는 데 오래 걸릴 때가 있습니다
  const ready = () => ui.until(() => window.Lab && window.I18N && window.Desk && window.Desk.status(), null, 90_000);
  // 언어를 바꾸면 화면이 새로 열립니다. Windows에서는 그 뒤로 처음 잡아 둔 창 객체의 기다림이 끝나지 않는 일이 있어,
  // 열려 있는 창을 직접 물어 원하는 언어로 돌아온 창을 다시 잡습니다.
  const settle = async lang => { const end = Date.now() + 45_000;
    for (;;) { for (const w of app.windows()) { try { if (await w.evaluate(l => !!(window.I18N && I18N.lang === l && window.Lab && window.Desk && window.Desk.status()), lang)) return w; } catch { /* 다시 여는 중 */ } }
      if (Date.now() > end) throw new Error('the window did not come back in ' + lang); await new Promise(r => setTimeout(r, 300)); } };
  await ready();
  // --lang이 듣지 않는 환경에서는 화면 안에서 한국어로 바꿉니다.
  const langState = () => win.evaluate(() => ({ lang: window.I18N && I18N.lang, saved: (() => { try { return localStorage.getItem('wavrel-lang'); } catch (e) { return 'unavailable: ' + e.name; } })(), system: navigator.language, search: location.search }));
  if ((await langState()).lang !== 'ko') {
    await win.evaluate(() => { I18N.set('ko'); }).catch(() => {}); win = await settle('ko');
    const st = await langState(); console.log('note started in English, switched to Korean: ' + JSON.stringify(st));
    assert.equal(st.lang, 'ko'); assert.equal(st.search, '', 'the language parameter is removed from the address once applied');
  }

  console.log('note 3D scene: ' + (await win.evaluate(() => (window.Space && Space.ok) ? 'WebGL' : '2D fallback')));
  // 1. 창의 격리 상태
  const iso = await win.evaluate(async () => ({ url: location.href, require: typeof window.require, process: typeof window.process, bridge: Object.keys(window.desktop).sort(),
    csp: (await fetch('index.html')).headers.get('content-security-policy'), outside: await fetch('app://wavrel/../package.json').then(r => r.status, () => 0) }));
  assert.equal(iso.url, 'app://wavrel/index.html'); assert.equal(iso.require, 'undefined'); assert.equal(iso.process, 'undefined');
  assert.ok(iso.csp.includes("script-src 'self'") && iso.csp.includes("object-src 'none'")); assert.notEqual(iso.outside, 200);
  assert.deepEqual(iso.bridge, ['ask', 'chat', 'copy', 'embed', 'info', 'look', 'models', 'onBroker', 'onMessage', 'onRemote', 'publish', 'remote', 'replayRetained', 'restart', 'revealPassword', 'see', 'setModelServer', 'setRemote', 'setup', 'status', 'suggestPassword']);
  assert.equal((await win.evaluate(() => window.desktop.setRemote('ws://agent.example.com/link', 'z'.repeat(20)))).refused, 'BAD_URL', 'the relay link must use wss:// unless it is this PC');
  assert.equal((await win.evaluate(() => window.desktop.setModelServer('http://8.8.8.8:11434'))).ok, false, 'the model server must be on this PC or the home network');
  step('window is isolated: no Node, fixed bridge, CSP header, no path escape');

  // 2. 첫 실행: 비밀번호를 정하기 전에는 브로커가 꺼져 있다
  await ui.present('#setup:not([hidden])', 20_000);
  assert.equal((await win.evaluate(() => window.desktop.status())).running, false);
  assert.equal(await tryConnect('anything-at-all'), null);
  await sleep(2600); await shot(win, '01-setup.png');
  await ui.click('#su-gen'); await ui.until(() => document.querySelector('#su-pass').value.length === 20);
  const password = await win.evaluate(() => document.querySelector('#su-pass').value);
  await ui.click('#su-go');
  await ui.until(() => window.Desk.status() && window.Desk.status().running, null, 15_000);
  await ui.present('#desk:not([hidden])'); await sleep(600); await shot(win, '02-broker.png');
  // 휴대폰 연결: QR을 누를 때만 만들고, 가리면 지운다. QR은 허브 비밀번호를 담은 pair 링크다.
  if (await win.evaluate(() => window.Desk.status().addresses.length)) {
    await ui.click('#dk-pair-show');
    await ui.until(() => !document.querySelector('#dk-qr').hidden && document.querySelector('#dk-qr svg path').getAttribute('d').length > 500, null, 8_000);
    const link = await win.evaluate(() => Pair.url({ addresses: Desk.status().addresses, port: Desk.status().port, password: '__pw__' }));
    assert.ok(link.startsWith('https://wavrel.com/pair/#v=1&h=') && link.endsWith('&k=__pw__'), link);
    await sleep(300); await shot(win, '02b-pair.png');
    await ui.click('#dk-pair-show');
    await ui.until(() => document.querySelector('#dk-qr').hidden && !document.querySelector('#dk-qr svg'));
  }
  const saved = fs.readFileSync(path.join(userData, 'settings.json'), 'utf8');
  assert.ok(!saved.includes(password), 'the password must not be stored in clear text');
  step('first run: broker starts only after a password is set, and the password is not stored in clear text');
  await ui.until(() => /^Wavrel \d+\.\d+\.\d+$/.test(document.querySelector('#dk-ver').textContent), null, 5_000);
  assert.equal(await win.evaluate(() => document.querySelector('#dk-ver').textContent), 'Wavrel ' + JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, 'the broker dialog shows the app version');
  await ui.click('#dk-close');
  // 처음 안내: 허브 창을 닫으면 프로젝트 고르기가 한 번 뜨고, '나중에'를 누르면 다시 뜨지 않는다
  await ui.until(() => !document.querySelector('#welcome').hidden && document.querySelectorAll('#wl-cards .wl-card').length >= 4, null, 5_000);
  await sleep(300); await shot(win, '01b-welcome.png');
  await ui.click('#wl-later');
  await ui.until(() => document.querySelector('#welcome').hidden, null, 5_000);
  assert.equal(await win.evaluate(() => Lab.cfg.lab.welcomed), true);
  await win.evaluate(() => Welcome.maybe());
  assert.equal(await win.evaluate(() => document.querySelector('#welcome').hidden), true, 'the guide does not come back by itself');

  // 3. 인증
  // 연결이 안 된 것과 허브가 거절한 것을 구분합니다: 틀린 비밀번호는 허브의 거절 횟수가 실제로 늘어야 통과입니다.
  const rejected = async () => (await win.evaluate(() => window.desktop.status())).counts.authRejected;
  const rejectedAtStart = await rejected(); let refused = false;
  for (let i = 0; i < 3 && !refused; i++) { assert.equal(await tryConnect('wrong-password-123'), null, 'a wrong password never connects'); refused = await rejected() > rejectedAtStart; }
  assert.ok(refused, 'the hub itself rejected the wrong password');
  let board = null; for (let i = 0; i < 3 && !board; i++) board = await tryConnect(password);   // 빌드 서버에서 첫 연결이 늦는 일이 있어 다시 시도합니다
  assert.ok(board, 'correct password connects');
  const commands = [], alerts = []; board.on('message', (topic, p) => { if (topic === 'wled/lab/api') commands.push(p.toString()); else if (topic === 'lab/out/notify') alerts.push(p.toString()); });
  await new Promise(r => board.subscribe(['wled/lab/api', 'lab/out/notify'], r));
  step('authentication: wrong password rejected, correct password accepted');

  // 창 조작 버튼(최소화, 닫기)이 차지하는 영역 밖에 브로커 버튼이 있어야 누를 수 있습니다. 좁은 화면에서도 마찬가지입니다.
  const fit = await win.evaluate(() => { const o = navigator.windowControlsOverlay, r = document.querySelector('#openConn').getBoundingClientRect(), area = o && o.visible ? o.getTitlebarAreaRect() : null;
    return { left: r.left, right: r.right, limit: area ? area.x + area.width : innerWidth, width: innerWidth }; });
  assert.ok(fit.left >= 0 && fit.right <= fit.limit + 1, `hub button must stay clear of the window controls: ${JSON.stringify(fit)}`);
  step(`top bar fits a ${fit.width}px wide window`);

  // 4. 보드 메시지가 화면까지
  await ui.until(() => Lab.S.source === 'live', null, 10_000);
  await ui.present('#sp-empty:not([hidden])', 20_000);
  const box = await win.evaluate(() => { const r = document.querySelector('#sp-empty').getBoundingClientRect(), v = document.querySelector('#v-space').getBoundingClientRect(); return { empty: [Math.round(r.width), Math.round(r.height)], view: [Math.round(v.width), Math.round(v.height)], hash: location.hash, visibility: document.visibilityState }; });
  console.log('note waiting-state layout:', JSON.stringify(box));
  assert.ok(box.empty[0] > 0 && box.empty[1] > 0, 'the waiting-for-boards message must have a size');
  await shot(win, '03-waiting.png');
  board.publish(`espectre/v1/devices/${ID}/sensing`, JSON.stringify({ threshold: 0.5 }), { retain: true });
  for (const r of ['office', 'living', 'entry']) board.publish(`espresense/rooms/${r}/status`, 'online');
  let t = 0; const timer = setInterval(() => { t += 0.2; const burst = (t % 6) > 3;
    board.publish(`espectre/v1/devices/${ID}/motion`, JSON.stringify({ timestamp_ms: Math.round(t * 1000), state: burst ? 'motion' : 'idle', score: burst ? 1.2 + Math.random() * 0.2 : 0.1 + Math.random() * 0.05 }));
    ['office', 'living', 'entry'].forEach((r, i) => board.publish(`espresense/devices/tag1/${r}`, JSON.stringify({ id: 'tag1', name: 'tag', distance: 2 + i, rssi: -60 }))); }, 200);
  await ui.until(() => Lab.S.csi.size === 1 && Lab.S.rooms.size === 3 && Lab.cfg.bring.csi && Lab.cfg.bring.rooms && Lab.cfg.bring.rooms.list.length === 3, null, 15_000);
  const seen = await win.evaluate(() => ({ source: Lab.S.source, sim: Lab.S.simEver, bring: Object.keys(Lab.cfg.bring).sort(), clients: window.Desk.status().clients }));
  assert.equal(seen.source, 'live'); assert.equal(seen.sim, false); assert.deepEqual(seen.bring, ['broker', 'csi', 'rooms']);
  assert.equal(seen.clients[0].id, 'espres…');
  await sleep(5000); await shot(win, '04-live.png');
  step('board messages reach the window; first-measurement steps fill in; client id is masked');

  // 5. 규칙이 보낸 명령이 기기에게 도달
  for (let i = 0; i < 100 && !commands.length; i++) await new Promise(r => setTimeout(r, 250));   // 규칙은 움직임이 시작될 때 실행됩니다
  const got = commands[0] || null;
  assert.ok(got && JSON.parse(got).seg, 'a rule command arrives as WLED JSON');
  // 앱이 보낸 명령은 화면의 LED 표시와 기록에도 남아야 한다 (웹 콘솔에서 브로커가 되돌려 줄 때와 같게)
  // 기록에 남은 마지막 LED 명령을 기준으로 봅니다. LED 표시는 8초 뒤 꺼지므로, 그보다 최근 명령이면 켜져 있어야 합니다.
  // (Windows 빌드 서버에서는 창 안의 평가 한 번이 수 초 걸릴 때가 있어, 켜져 있는 순간을 잡는 방식은 우연에 기댑니다)
  const led = await ui.until(() => { const e = [...Lab.S.log].reverse().find(l => l.topic === Lab.cfg.led.topic); if (!e) return null;
    return { age: Date.now() - Date.parse(e.t), lit: Array.isArray(Lab.S.led.color) && Lab.S.led.color.length === 3, logged: Lab.S.log.filter(l => l.topic === Lab.cfg.led.topic).length }; }, null, 30_000);
  assert.ok(led.logged >= 1, 'the LED command is in the log');
  assert.ok(led.lit || led.age > 7000, 'a recent LED command lights the console LED: ' + JSON.stringify(led));
  step('rule engine command is delivered to devices and shows on the console LED and in the log');

  // 5-1. 알림: 구독한 기기(안경·휴대폰 앱 자리)에 정해진 꼴로 도착하고, 기기가 꾸며 낸 알림은 어디에도 가지 않는다
  for (let i = 0; i < 40 && !alerts.length; i++) await new Promise(r => setTimeout(r, 250));
  const alert = alerts[0] ? JSON.parse(alerts[0]) : null;
  assert.ok(alert && alert.v === 1 && alert.kind === 'motion' && alert.source === 'broker', 'a motion alert arrives as v1 JSON labelled as broker data');
  assert.ok(!alerts[0].includes(ID), 'the alert carries no full device id');
  const before = alerts.length; board.publish('lab/out/notify', JSON.stringify({ v: 1, title: 'forged' })); await new Promise(r => setTimeout(r, 600));
  assert.ok(!alerts.slice(before).some(a => a.includes('forged')), 'a device cannot publish an alert');
  await ui.click('#tab-rules'); await ui.until(() => /움직임$/.test(document.querySelector('#ntl-title').textContent), null, 5000);   // 자동화 화면의 미리보기에도 같은 문장이 뜬다
  await win.evaluate(() => Glass.open()); await sleep(500);
  const glass = await win.evaluate(() => ({ open: Glass.isOpen(), state: document.querySelector('#gl-state').textContent, src: document.querySelector('#gl-src').textContent }));
  assert.equal(glass.open, true); assert.ok(['움직임', '조용함'].includes(glass.state)); assert.equal(glass.src, '실측');
  await shot(win, '04-glass.png'); await ui.key('Escape');
  await ui.until(() => !Glass.isOpen(), null, 5000);
  step('alerts reach a subscriber as v1 JSON, cannot be forged by a device, and the glasses screen opens and closes');
  // 5-2. 모델 화면: 이 PC의 모델 서버에서 목록을 읽고 답을 받는다. 안경에서 온 질문에는 고른 모델이 답하고, 답은 알림으로 나간다
  await ui.click('#tab-models'); await ui.present('#md-list input[value="tiny-test:1b"]', 10_000);
  await win.evaluate(() => { const cb = document.querySelector('#md-list input'); cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#md-prompt').value = '안녕'; });
  await ui.click('#md-run'); await ui.until(() => /시험용 답/.test(document.querySelector('#md-out').textContent), null, 10_000);
  await win.evaluate(() => { const g = document.querySelector('#md-glass'); g.checked = true; g.dispatchEvent(new Event('change', { bubbles: true }));
    const s = document.querySelector('#md-gmodel'); s.value = 'tiny-test:1b'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  // 휴대폰 앱 자리: 따로 붙은 클라이언트가 질문을 보내고 알림 토픽에서 답을 받습니다. (위 시험의 보드는 알림을 꾸며 내려다 허브가 끊었습니다)
  const phone = await new Promise((resolve, reject) => { const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { username: 'lab', password, reconnectPeriod: 0, connectTimeout: 8000, clientId: 'wavrel-relay-smoke' });
    c.once('connect', () => resolve(c)); c.once('error', reject); });
  const answers = []; phone.on('message', (topic, p) => { if (topic === 'lab/out/notify') answers.push(p.toString()); });
  await new Promise(r => phone.subscribe('lab/out/notify', r));
  phone.publish('lab/in/ask', JSON.stringify({ v: 1, id: 'q-smoke', text: '거실에 누가 있어?', lang: 'ko', from: 'relay' }));
  for (let i = 0; i < 40 && !answers.some(a => a.includes('q-smoke')); i++) await sleep(250);
  const answer = answers.map(a => JSON.parse(a)).find(a => a.re === 'q-smoke');
  phone.end(true);
  if (!answer) console.log('note models state:', JSON.stringify(await win.evaluate(() => ({ cfg: Lab.cfg.models, asks: document.querySelector('#md-asks').textContent }))));
  assert.ok(answer && answer.kind === 'answer' && answer.source === 'local_model' && answer.body === '거실은 지금 조용합니다.' && answer.model === 'tiny-test:1b', 'a question from the glasses is answered on the alert topic: ' + JSON.stringify(answer));
  await shot(win, '06-models.png');
  step('models view reads the local model server, compares answers, and answers a question from the glasses as an alert');
  // 5-2b. 카메라에게 묻기: 카메라 사진 한 장이 메인 프로세스를 거쳐 사진을 읽는 모델에만 가고, 모델이 본 사진과 답이 보인다
  await win.evaluate(port => { Lab.cfg.cam.url = `http://127.0.0.1:${port}/snapshot.jpg`; Lab.save(); Look.draw(); }, cam.address().port);
  await ui.until(() => document.querySelector('#lk-model').value === 'eyes-test:4b' && !document.querySelector('#lk-go').disabled, null, 10_000);
  assert.deepEqual(await win.evaluate(() => [...document.querySelectorAll('#lk-model option')].map(o => o.value)), ['', 'eyes-test:4b'], 'only picture-reading models are offered');
  await ui.click('#lk-go');
  await ui.until(() => document.querySelector('#lk-text').textContent === '현관에 사람 한 명이 보입니다.', null, 10_000);
  assert.ok(await win.evaluate(() => document.querySelector('#lk-img').src.startsWith('data:image/jpeg;base64,')), 'the window shows the picture the model saw');
  assert.equal(Buffer.from(seenPictures.at(-1), 'base64').equals(JPEG), true, 'the model server received the camera picture');
  assert.equal((await win.evaluate(p => window.desktop.look('eyes-test:4b', 'q', `http://8.8.8.8:${p}/snapshot.jpg`), 80)).error, 'CAMERA_BAD_URL', 'cameras outside the home network are refused');
  await sleep(300); await shot(win, '06-models-look.png');
  step('ask the camera: one picture goes from the camera to the picture-reading model through the main process, and the answer and picture are shown');
  // 5-2c. 블라인드 비교: 이름과 속도를 가린 채 고르면 그때 이름이 보이고 표가 쌓인다
  await win.evaluate(() => { for (const cb of document.querySelectorAll('#md-list input')) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
    const b = document.querySelector('#md-blind'); b.checked = true; document.querySelector('#md-prompt').value = '안녕'; });
  await ui.click('#md-run');
  await ui.until(() => document.querySelectorAll('#md-out button[data-vote]').length === 2, null, 10_000);
  const blind = await win.evaluate(() => [...document.querySelectorAll('#md-out .md-card')].map(c => c.querySelector('b').textContent + '|' + c.querySelector('.kv').textContent));
  assert.deepEqual(blind.map(x => x.split('|')[0]).sort(), ['답 A', '답 B'], 'names are hidden');
  assert.ok(blind.every(x => x.split('|')[1] === ''), 'speed is hidden too: ' + blind);
  const pickedModel = await win.evaluate(() => document.querySelector('#md-out button[data-vote]').dataset.vote);
  await ui.click('#md-out button[data-vote]');
  await ui.until(() => !document.querySelector('#md-out button[data-vote]') && /tiny-test:1b/.test(document.querySelector('#md-out').textContent), null, 5_000);
  assert.equal(await win.evaluate(m => Lab.cfg.models.votes[m], pickedModel), 1);
  assert.match(await win.evaluate(() => document.querySelector('#md-out').textContent), /첫 글자까지 0\.2초/, 'time to first word is shown after the vote');
  // 5-2d. 내 문서에 묻기: Wavrel 자료를 임베딩으로 색인하고, 질문과 가까운 조각을 근거로 답한다
  await win.evaluate(() => { const e = document.querySelector('#dq-embed'); e.value = 'tiny-test:1b'; e.dispatchEvent(new Event('change')); const m = document.querySelector('#dq-model'); m.value = 'tiny-test:1b'; m.dispatchEvent(new Event('change')); });
  await ui.click('#dq-build');
  await ui.until(() => /조각 \d+개를 색인했습니다/.test(document.querySelector('#dq-note').textContent), null, 20_000);
  await win.evaluate(() => { document.querySelector('#dq-q').value = 'CSI가 뭐야?'; });
  await ui.click('#dq-go');
  await ui.until(() => /\[1\]/.test(document.querySelector('#dq-answer').textContent) && document.querySelectorAll('#dq-hits li').length === 3, null, 10_000);
  assert.match(await win.evaluate(() => document.querySelector('#dq-hits li').textContent), /CSI/, 'the closest passage is about CSI');
  await win.evaluate(() => document.querySelector('#dq-panel').scrollIntoView()); await sleep(400); await shot(win, '06-models-docs.png');
  // 5-2e. 말로 기기 다루기: 모델의 set_led 요청은 사람이 실행을 눌러야 LED를 바꾸고, 범위를 벗어난 값은 막힌다
  await win.evaluate(() => { const m = document.querySelector('#tl-model'); m.value = 'tiny-test:1b'; m.dispatchEvent(new Event('change')); document.querySelector('#tl-q').value = 'LED를 파랗게 10초 켜 줘'; });
  // 앞 단계 규칙이 켠 LED는 시간이 지나면 저절로 꺼지므로 지금 색 대신, 모델이 요청한 파란색(규칙은 쓰지 않는 색) 명령이 나갔는지 셉니다.
  const blueSent = () => win.evaluate(() => Lab.S.log.filter(m => m.topic === Lab.cfg.led.topic && m.payload.includes('[47,123,255]')).length);
  const blueBefore = await blueSent();
  await ui.click('#tl-go');
  await ui.until(() => !!document.querySelector('#tl-log button[data-ok]'), null, 10_000);
  assert.deepEqual(seenTools.at(-1), ['set_led', 'read_room'], 'only the two fixed tools are offered');
  await sleep(300);
  assert.equal(await blueSent(), blueBefore, 'nothing happens before approval: no blue LED command was sent');
  await ui.click('#tl-log button[data-ok]');
  await ui.until(() => Lab.S.led.color && Lab.S.led.color.join(',') === '47,123,255', null, 10_000);
  assert.equal(await blueSent(), blueBefore + 1, 'after approval exactly one blue LED command was sent');
  await ui.until(() => /LED 요청을 처리했습니다/.test(document.querySelector('#tl-log').textContent), null, 10_000);
  await win.evaluate(() => { document.querySelector('#tl-q').value = '보라색으로 100초'; });
  await ui.click('#tl-go');
  await ui.until(() => /허용 범위/.test(document.querySelector('#tl-log').textContent) && document.querySelectorAll('#tl-log .tl-answer').length === 2, null, 10_000);
  assert.equal(await win.evaluate(() => document.querySelectorAll('#tl-log button[data-ok]').length), 0, 'a refused call never asks for approval');
  await win.evaluate(() => document.querySelector('#tl-panel').scrollIntoView()); await sleep(400); await shot(win, '06-models-tools.png');
  step('models view: blind comparison hides names until a vote, documents are answered from the closest passages, and tool calls run only after approval and within limits');
  // 5-2f. 시험 세트: 고른 모델마다 세트의 문제를 차례로 묻고 규칙으로 채점한다. 도구 세트는 도구를 실행하지 않고 부른 것만 본다
  const blueBefore2 = await blueSent();
  await win.evaluate(() => { const s = document.querySelector('#bn-set'); s.value = 'tools'; s.dispatchEvent(new Event('change')); document.querySelector('#bn-panel').scrollIntoView(); });
  assert.equal(await win.evaluate(() => document.querySelectorAll('#bn-items li').length), 6, 'the questions and their rules can be read before running');
  assert.match(await win.evaluate(() => document.querySelector('#bn-items li').textContent), /set_led\(color: red, seconds: 5\) 부르기/);
  await ui.click('#bn-run');
  await ui.until(() => /끝났습니다/.test(document.querySelector('#bn-note').textContent), null, 30_000);
  const benchRows = await win.evaluate(() => [...document.querySelectorAll('#bn-table tbody tr')].map(tr => [...tr.cells].map(c => c.textContent)));
  assert.deepEqual(benchRows.map(r => r[0]).sort(), ['eyes-test:4b', 'tiny-test:1b'], 'every chosen model is tested');
  assert.ok(benchRows.every(r => r[1] === '1/6'), 'the stand-in server always asks for a blue LED, so only the blue question passes: ' + JSON.stringify(benchRows));
  assert.deepEqual(seenTools.at(-1), ['set_led', 'read_room']);
  const firstFail = await win.evaluate(() => [...document.querySelectorAll('#bn-detail li.no')][0].querySelector('.kv').textContent);
  assert.match(firstFail, /값이 다름: color blue → red, seconds 10 → 5/, 'the reason says which values differ');
  await ui.click('#bn-detail li.no button[data-flip]');
  await ui.until(() => [...document.querySelectorAll('#bn-table tbody tr')].some(tr => tr.cells[1].textContent === '2/6'), null, 5_000);
  assert.match(await win.evaluate(() => document.querySelector('#bn-hist li').textContent), /도구 고르기 — .*2\/6/, 'the run is kept with the changed grade');
  assert.equal(await win.evaluate(() => Lab.cfg.models.bench.length), 1);
  await ui.click('#bn-copy');
  await ui.until(() => /마크다운 표로 복사/.test(document.querySelector('#bn-note').textContent), null, 5_000);
  assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /^### Wavrel 시험 세트: 도구 고르기[\s\S]*\| (tiny-test:1b|eyes-test:4b) \| 2\/6 \|/);
  assert.equal(await blueSent(), blueBefore2, 'the tool set never ran a tool: the blue LED the stand-in model asked for was never sent');
  await sleep(400); await shot(win, '06-models-bench.png');
  step('eval sets: each chosen model answers every question, answers are graded by the set rules with reasons, a person can change a grade, and results are kept and copied');
  // 5-3. 밖에서 묻기: 로키드 플랫폼 자리에서 중계 서버로 질문을 보내면, 서버가 이 PC에 전하고 고른 모델의 답이 SSE로 돌아온다
  const relayAk = 'smoke_ak_' + 'x'.repeat(30), relayToken = 'smoke_home_' + 'y'.repeat(30);
  const relay = relayServer({ rokidAk: relayAk, homeToken: relayToken });
  await new Promise(r => relay.server.listen(0, '127.0.0.1', r));
  const relayPort = relay.server.address().port;
  await win.evaluate(([u, t]) => { document.querySelector('#rm-url').value = u; document.querySelector('#rm-token').value = t; }, [`ws://127.0.0.1:${relayPort}/link`, relayToken]);
  await ui.click('#rm-save');
  await ui.until(() => document.querySelector('#rm-state').classList.contains('live'), null, 10_000);
  assert.equal(await win.evaluate(() => document.querySelector('#rm-token').value), '', 'the token field is cleared after saving');
  assert.ok(!fs.readFileSync(path.join(userData, 'settings.json'), 'utf8').includes(relayToken), 'the PC token is not stored in clear text');
  await sleep(1600);   // 콘솔은 질문 사이에 1.5초를 둡니다
  const sse = await (await fetch(`http://127.0.0.1:${relayPort}/rokid/sse`, { method: 'POST', headers: { authorization: `Bearer ${relayAk}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message_id: 'smoke-1', agent_id: 'agent-smoke', message: [{ role: 'user', type: 'text', text: '거실에 누가 있어?' }], metadata: { language: 'ko-KR', location: '어딘가' } }) })).text();
  const evs = sse.split('\n\n').filter(b => b.startsWith('event:message')).map(b => JSON.parse(b.split('\n')[1].slice(5)));
  assert.equal(evs[0] && evs[0].answer_stream, '거실은 지금 조용합니다.', 'the relay server streams back the answer of the chosen model: ' + sse.slice(0, 300));
  assert.ok(evs.length === 2 && evs[1].is_finish === true && evs[0].message_id === 'smoke-1' && evs[0].agent_id === 'agent-smoke', 'the stream ends with the closing event and echoes the ids');
  await ui.until(() => /질문 1개를 받아 1개에 답했습니다/.test(document.querySelector('#rm-note').textContent), null, 5_000);
  await shot(win, '06-models-remote.png');
  await ui.click('#rm-off'); await ui.until(() => !document.querySelector('#rm-state').classList.contains('live'), null, 5_000);
  await relay.close();
  step('ask from anywhere: a Rokid agent request through the relay server is answered by the chosen model, and the PC token is not kept in clear text');
  // 5-4. 프로젝트 화면: 목록이 나오고, 단계와 부품 체크가 저장된다
  await win.evaluate(() => { location.hash = 'projects'; });
  await ui.until(() => document.querySelectorAll('#pj-list .pj-item').length >= 6, null, 5_000);
  const enterNotify = () => win.evaluate(() => Lab.cfg.rules.filter(r => r.when.t === 'enter' && r.then.t === 'notify' && r.on).length);
  assert.equal(await enterNotify(), 0);
  await ui.click('#pj-list li:nth-child(2) .pj-item');   // ble-rooms: picking it sets it up (auto is on by default)
  await ui.until(() => !!document.querySelector('#pj-undo'), null, 5_000);
  assert.equal(await enterNotify(), 1, 'picking the project turned on the rule it needs');
  await sleep(300); await shot(win, '07-projects-setup.png');
  await ui.click('#pj-undo');
  await ui.until(() => !!document.querySelector('#pj-apply'), null, 5_000);
  assert.equal(await enterNotify(), 0, 'undo removed only that rule');
  await ui.click('#pj-apply');
  await ui.until(() => !!document.querySelector('#pj-undo'), null, 5_000);
  assert.equal(await enterNotify(), 1);
  await ui.click('#pj-detail .pj-steps input[data-step="0"]');
  await ui.click('#pj-detail .pj-checks input[data-part]');
  await ui.until(() => /1\/\d+ 단계/.test(document.querySelector('#pj-list li:nth-child(2) .kv').textContent), null, 5_000);
  const lab = await win.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => (localStorage.getItem(k) || '').includes('"lab"')) || 'null')));
  assert.ok(lab && lab.lab && lab.lab.done['ble-rooms'] && lab.lab.done['ble-rooms'][0] === 0 && Object.keys(lab.lab.have).length === 1, 'ticked steps and parts are saved');
  // 실기 확인: 실제 보드가 붙은 허브에서만 남고, 기록 복사는 evidence 형식의 JSON을 준다
  await ui.until(() => !!document.querySelector('#pjc-save'), null, 5_000);
  await win.evaluate(() => { document.querySelectorAll('.pjc-row select').forEach(s => { s.value = 'pass'; }); document.querySelector('#pjc-note').value = 'desk 192.168.0.9'; });
  await ui.click('#pjc-save');
  await ui.until(() => document.querySelectorAll('.pjc-list li').length === 1, null, 5_000);
  const rec = await win.evaluate(() => Lab.cfg.lab.checks['ble-rooms'][0]);
  assert.ok(rec.id.startsWith('EVD-') && rec.id.endsWith('-ble-rooms') && rec.source === 'live' && rec.note === 'desk [IP]' && rec.criteria.every(c => c.result === 'pass') && /^\d+\.\d+\.\d+$/.test(rec.app), 'a hardware check record is kept: ' + JSON.stringify(rec));
  await ui.click('.pjc-list button[data-copy="0"]');
  await ui.until(() => /EVD-.*\.json/.test(document.querySelector('#pjc-msg').textContent), null, 5_000);
  assert.equal(JSON.parse(await app.evaluate(({ clipboard }) => clipboard.readText())).id, rec.id, 'Copy record puts the evidence JSON on the clipboard');
  await sleep(800); await shot(win, '07-projects.png');
  step('projects view: picking a project sets up its rules, undo puts them back, ticked steps and parts are kept, and a hardware check is recorded and copied');

  // 배움: 도감 판정이 내 PC 값을 따라 바뀌고, 설치 명령을 복사하고, 프로젝트의 '익히는 개념'에서 용어로 간다
  await ui.click('#tab-learn');
  await ui.until(() => document.querySelectorAll('#lr-grid .lr-card').length >= 15, null, 5_000);
  assert.ok((await win.evaluate(() => document.querySelector('#lm-gpt-oss-20b .lr-fit').className)).includes('fit-split'), 'gpt-oss-20b is split on 8 GB');
  await win.evaluate(() => { const s = document.querySelector('#lr-vram'); s.value = '24'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await ui.until(() => document.querySelector('#lm-gpt-oss-20b .lr-fit').classList.contains('fit-gpu'), null, 5_000);
  assert.equal(await win.evaluate(() => Lab.cfg.lab.pc.vram), 24, 'the PC values are kept');
  await win.evaluate(() => { const s = document.querySelector('#lr-vram'); s.value = '8'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await ui.click('#lm-gemma-4-e4b [data-more]');
  await ui.until(() => !!document.querySelector('#lm-gemma-4-e4b [data-copy]'), null, 5_000);
  await ui.click('#lm-gemma-4-e4b [data-copy]');
  await ui.until(() => document.querySelector('#lm-gemma-4-e4b [data-copy]').textContent !== '복사', null, 5_000);
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'ollama run gemma4:e4b');
  await sleep(300); await shot(win, '08-learn.png');
  await ui.click('#lr-tab-terms');
  await win.evaluate(() => { const q = document.querySelector('#lr-q'); q.value = '양자화'; q.dispatchEvent(new Event('input')); });
  await ui.until(() => !!document.querySelector('#lt-quantization') && document.querySelectorAll('.lr-tcard').length < 6, null, 5_000);
  await win.evaluate(() => Projects.open('wifi-motion'));
  await ui.until(() => !!document.querySelector('#pj-deep button[data-term="csi"]'), null, 5_000);
  const rulesBefore = await win.evaluate(() => JSON.stringify(Lab.cfg.rules));
  await win.evaluate(() => document.querySelector('#pj-deep').scrollIntoView()); await sleep(900); await shot(win, '08b-project-deep.png');
  await ui.click('#pj-deep button[data-term="csi"]');
  await ui.until(() => location.hash === '#learn' && !document.querySelector('#lr-terms').hidden && !!document.querySelector('#lt-csi.hit'), null, 5_000);
  await sleep(900); await shot(win, '08c-term.png');
  await win.evaluate(() => Projects.open('wifi-motion'));
  await ui.click('#pj-deep button[data-open="led-status"]');
  await ui.until(() => /LED/.test(document.querySelector('#pj-detail h2').textContent), null, 5_000);
  assert.equal(await win.evaluate(() => JSON.stringify(Lab.cfg.rules)), rulesBefore, 'opening a project from a combination does not change rules');
  step('learn view: the atlas estimate follows the PC values, the install command is copied, and project concepts open the glossary');

  // 안경: 렌즈 앱을 켜면 휴대폰 자리의 클라이언트가 lab/out/hud로 카드를 받고, 다른 앱으로 바꾸면 앞 카드를 내린다.
  // 안경 카메라 사진(lab/in/look)은 보고 묻기 앱을 켰을 때만 사진 읽는 모델에 가고, 답이 렌즈 카드로 돌아온다.
  const lensPhone = await new Promise((resolve, reject) => { const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { username: 'lab', password, reconnectPeriod: 0, connectTimeout: 8000, clientId: 'wavrel-relay-lens' });
    c.once('connect', () => resolve(c)); c.once('error', reject); });
  const cards = [], lensNotes = [];
  lensPhone.on('message', (topic, p) => { if (topic === 'lab/out/hud') cards.push(JSON.parse(p.toString())); else lensNotes.push(JSON.parse(p.toString())); });
  await new Promise(r => lensPhone.subscribe(['lab/out/hud', 'lab/out/notify'], r));
  const waitCard = async (pred, what) => { for (let i = 0; i < 60 && !cards.some(pred); i++) await sleep(200); assert.ok(cards.some(pred), what + ': ' + JSON.stringify(cards.slice(-3))); return cards.filter(pred).at(-1); };
  await ui.click('#tab-lens');
  await ui.click('#ln-cards button[data-app="room"]');
  const roomCard = await waitCard(c => c.app === 'room' && c.card === 'status', 'the room board reaches the phone');
  assert.equal(roomCard.label, '방 상황'); assert.ok(roomCard.rows.length >= 2 && roomCard.rows.length <= 5);
  // 앞 단계의 알림(답은 15초)이 아직 떠 있으면 미리보기는 알림을 먼저 보여 주므로, 그것이 지나 마지막 카드와 같아질 때까지 기다립니다.
  await ui.until(() => { const t = document.querySelector('#ln-lens .ln-title'), c = Lens.state().sent; return !!t && !!c && c.app === 'room' && t.textContent === c.title; }, null, 20_000);
  // 휴대폰 Relay가 lab/in/glass로 안경 상태를 알리면 안경 화면에 보이고, 연결 점검은 그 카드를 띄웠다는 답으로 끝난다.
  const shownId = await win.evaluate(() => Lens.state().sent.id);
  lensPhone.publish('lab/in/glass', JSON.stringify({ v: 1, state: 'on', app: 'hi-rokid', battery: 76, wearing: true, shown: shownId, ok: true, hud: true, at: Date.now(), from: 'relay' }));
  await ui.until(() => document.querySelector('#ln-glass-b').textContent === '지금 카드가 렌즈에 떠 있습니다.' && /Hi Rokid · 배터리 76% · 착용 중/.test(document.querySelector('#ln-glass-t').textContent), null, 8_000);
  await shot(win, '07-glasses-room.png');
  await ui.click('#ln-check');
  const checkCard = await waitCard(c => c.app === 'check' && c.card === 'status' && c.ttl === 20, 'the check card reaches the phone');
  lensPhone.publish('lab/in/glass', JSON.stringify({ v: 1, state: 'on', app: 'hi-rokid', battery: 76, wearing: true, shown: checkCard.id, ok: true, hud: true, at: Date.now(), from: 'relay' }));
  await ui.until(() => /렌즈까지/.test(document.querySelector('#ln-check-out').textContent) && document.querySelector('#ln-glass-b').textContent === '점검 카드가 렌즈에 떠 있습니다.', null, 8_000);
  await sleep(1000); // the lens preview's reveal
  await shot(win, '07-glasses-check.png');
  await ui.click('#ln-cards button[data-app="prompter"]');
  await win.evaluate(() => { const t = document.querySelector('#ln-p-text'); t.value = '첫째 줄입니다\n둘째 줄입니다\n셋째 줄입니다'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await ui.click('#ln-p-go');
  const pr = await waitCard(c => c.app === 'prompter' && /^발표 1\/3$/.test(c.title), 'the teleprompter card');
  assert.match(pr.body, /^첫째 줄입니다\n둘째 줄입니다/);
  assert.ok(cards.some(c => c.app === 'room' && c.card === 'clear'), 'switching apps takes the room board down first');
  const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD'; // only its start: the stand-in model server does not decode it
  lensPhone.publish('lab/in/look', JSON.stringify({ v: 1, id: 'l-smoke', text: '앞에 뭐가 보여?', lang: 'ko', image: jpeg, from: 'relay' }));
  for (let i = 0; i < 30 && !lensNotes.some(n => n.kind === 'lens'); i++) await sleep(200);
  assert.ok(lensNotes.some(n => n.kind === 'lens' && /보고 묻기/.test(n.body)), 'a picture while Look and ask is off is not read, and the phone is told why');
  await ui.click('#ln-cards button[data-app="look"]');
  await win.evaluate(() => { const s = document.querySelector('#ln-l-model'); s.value = 'eyes-test:4b'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.deepEqual(await win.evaluate(() => [...document.querySelectorAll('#ln-l-model option')].map(o => o.value)), ['', 'eyes-test:4b'], 'only picture-reading models are offered');
  await sleep(3100);
  const picturesBefore = seenPictures.length;
  lensPhone.publish('lab/in/look', JSON.stringify({ v: 1, id: 'l-smoke2', text: '앞에 뭐가 보여?', lang: 'ko', image: jpeg, from: 'relay' }));
  const lookCard = await waitCard(c => c.app === 'look' && c.body === '현관에 사람 한 명이 보입니다.', 'the picture-reading model answers on the lens');
  assert.equal(lookCard.source, 'local_model'); assert.equal(seenPictures.length, picturesBefore + 1); assert.equal(seenPictures.at(-1), jpeg, 'the picture went to the model unchanged');
  await shot(win, '07-glasses-look.png');
  await ui.click('#ln-stop');
  await waitCard(c => c.app === 'look' && c.card === 'clear', 'taking the app off clears the lens');
  lensPhone.end(true);
  step('glasses view: lens apps reach the phone on lab/out/hud, the phone\'s glasses status and a connection check show on the PC, switching apps clears the old card, and a glasses picture is read only by the chosen model while Look and ask is on');
  clearInterval(timer); board.end(true);

  // 6. 화면 기록 (데모)
  await ui.click('#openConn'); await ui.click('#dk-demo'); await ui.click('#tab-space'); await sleep(9000); await shot(win, '05-demo-space.png');
  assert.ok(await win.evaluate(() => document.querySelectorAll('#sp-feed li').length >= 3 && !document.querySelector('#v-space').hidden), 'the space view is showing its event list');
  const dim = await win.evaluate(async () => { let min = 1; for (let i = 0; i < 8; i++) { for (const li of [...document.querySelectorAll('#sp-feed li')].slice(1, 4)) min = Math.min(min, +getComputedStyle(li).opacity); await new Promise(r => setTimeout(r, 80)); } return min; });
  assert.equal(dim, 1, 'event list rows stay fully visible between updates');   // 같은 내용을 다시 그려 목록이 깜빡이던 문제의 재발 방지
  for (const v of ['motion', 'presence', 'rules', 'projects', 'lens', 'nodes', 'evidence']) { await ui.click('#tab-' + v); await sleep(1200); await shot(win, `06-${v}.png`); }
  assert.deepEqual(pageErrors.filter(t => !/^Failed to load resource/.test(t)), [], 'no script errors in any view');   // 프로젝트 화면에서 매 프레임 오류가 나던 문제의 재발 방지
  step('demo views open without errors');
  // 7. 창은 밖으로 나가지 못한다
  await win.evaluate(() => { try { location.href = 'https://example.com/'; } catch (e) { /* blocked */ } }); await sleep(800);
  assert.equal((await win.evaluate(() => location.href)).startsWith('app://wavrel/'), true);
  assert.equal(await win.evaluate(() => window.open('https://example.com/') === null), true);
  assert.equal(app.windows().length, 1);
  step('navigation and new windows are blocked');

} catch (e) { failed = true; console.error(e);
  // 실패했을 때 원인을 좁힐 수 있도록 창의 상태를 남깁니다.
  try { const w = await app.firstWindow(); console.log('state at failure:', JSON.stringify(await w.evaluate(() => ({ lang: window.I18N && I18N.lang, address: location.href, setupHidden: document.querySelector('#setup').hidden, emptyHidden: document.querySelector('#sp-empty').hidden, csi: window.Lab && Lab.S.csi.size, rooms: window.Lab && Lab.S.rooms.size, devs: window.Lab && Lab.S.devs.size, deskHidden: document.querySelector('#desk').hidden, source: window.Lab && Lab.S.source, status: window.Desk && window.Desk.status(), size: [innerWidth, innerHeight], visibility: document.visibilityState, body: document.body.className })))); } catch { /* ignore */ }
  try { await (await app.firstWindow()).screenshot({ path: path.join(out, 'failure.png') }); } catch { /* ignore */ } }
await app.close().catch(() => {});
await new Promise(r => setTimeout(r, 1000));
try { fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* 임시 폴더는 운영체제가 치웁니다 */ }

// ---- 두 번째 실행: 영어. 새 프로필로 띄워 첫 실행 화면부터 영어인지 봅니다. ----
// 화면 안에서 언어를 바꾸면 페이지가 새로 열리는데, Windows 빌드 서버에서는 그 뒤로 창을 다루는 기다림이 가끔 끝나지 않습니다.
// 그래서 전체 화면 점검은 처음부터 영어로 띄운 창에서 하고, 언어 버튼은 맨 마지막에 눌러 결과만 확인합니다.
async function english() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wavrel-en-'));
  const app2 = await _electron.launch({ args: [...common, '--lang=en-US', root, `--user-data-dir=${profile}`], cwd: root, env: { ...process.env, LANGUAGE: 'en', WAVREL_MQTT_PORT: String(port), ...(linux ? { WAVREL_DEV_BASIC_STORE: '1' } : {}) }, timeout: 60_000 });
  try {
    let win = await app2.firstWindow(); const ui = drive(() => win); await ui.until(() => document.readyState !== 'loading', null, 90_000);   // 빌드 서버에서는 첫 화면(3D 장면 준비 포함)이 뜨는 데 오래 걸릴 때가 있습니다
    await ui.until(() => window.Lab && window.I18N && window.Desk && window.Desk.status(), null, 90_000);
    const state = w => w.evaluate(() => ({ lang: I18N.lang, doc: document.documentElement.lang, saved: (() => { try { return localStorage.getItem('wavrel-lang'); } catch (e) { return 'unavailable'; } })(), search: location.search }));
    const st = await state(win); assert.equal(st.lang, 'en', 'an English system starts in English: ' + JSON.stringify(st)); assert.equal(st.doc, 'en');
    const leftover = () => win.evaluate(() => { const H = /[\u3131-\u318e\uac00-\ud7a3]/, seen = [];
      const w = document.createTreeWalker(document.body, 4, { acceptNode: n => /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) || n.parentNode.closest('.lang') ? 2 : 1 });
      for (let n; (n = w.nextNode());) if (H.test(n.nodeValue)) seen.push(n.nodeValue.trim().slice(0, 60));
      for (const el of document.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) if (!el.closest('.lang')) for (const a of ['title', 'aria-label', 'placeholder', 'alt']) { const v = el.getAttribute(a); if (v && H.test(v)) seen.push('@' + a + ' ' + v.slice(0, 50)); }
      return seen; });
    const korean = (await leftover()).map(t => 'first run: ' + t); await shot(win, '07-en-first-run.png');
    await ui.click('#su-demo'); await sleep(4000);
    for (const v of ['space', 'motion', 'presence', 'camera', 'rules', 'models', 'lens', 'nodes', 'evidence']) { await ui.click('#tab-' + v); await sleep(900); korean.push(...(await leftover()).map(t => v + ': ' + t)); if (v === 'space' || v === 'rules') await shot(win, `07-en-${v}.png`); }
    await ui.click('#tab-projects'); await sleep(700); await win.evaluate(() => document.querySelector('#pj-list button[data-id="wifi-motion"]').click()); await sleep(500); korean.push(...(await leftover()).map(t => 'projects: ' + t));
    await ui.click('#tab-learn'); await sleep(500); await win.evaluate(() => document.querySelector('#lm-gemma-4-e4b [data-more]').click()); await sleep(300); korean.push(...(await leftover()).map(t => 'learn: ' + t));
    await ui.click('#lr-tab-terms'); await sleep(300); korean.push(...(await leftover()).map(t => 'glossary: ' + t)); await shot(win, '08-en-glossary.png');
    await win.evaluate(() => Welcome.open()); await sleep(400); korean.push(...(await leftover()).map(t => 'welcome: ' + t)); await shot(win, '07-en-welcome.png'); await ui.click('#wl-later');
    await win.evaluate(() => Glass.open()); await sleep(500); korean.push(...(await leftover()).map(t => 'glass: ' + t)); await win.evaluate(() => Glass.close());
    await ui.click('#openConn'); await sleep(500); korean.push(...(await leftover()).map(t => 'broker panel: ' + t)); await ui.click('#dk-close');
    const report = await win.evaluate(() => Report.build().replace(/<style[\s\S]*?<\/style>/, ''));
    assert.deepEqual(korean, [], 'no Korean text is left on any English screen');
    assert.ok(!/[\u3131-\u318e\uac00-\ud7a3]/.test(report), 'the English report holds no Korean text');
    assert.deepEqual(await win.evaluate(() => [...I18N.missing]), [], 'every sentence shown has a translation');
    // 빈 표의 안내 줄은 제목 줄 아래, 표 안에 있어야 한다 (다른 화면의 스타일이 새어 들어와 제목 줄을 가리던 문제의 재발 방지)
    await ui.click('#tab-evidence'); await sleep(600);
    const emptyRow = await win.evaluate(() => { const td = document.querySelector('#ev-sessions tr.empty td'), th = document.querySelector('#ev-sessions th'); if (!td) return null; const a = td.getBoundingClientRect(), b = th.getBoundingClientRect(); return { left: a.left - b.left, below: a.top >= b.bottom - 1 }; });
    assert.ok(emptyRow && Math.abs(emptyRow.left) < 2 && emptyRow.below, 'the empty-table row sits under its header: ' + JSON.stringify(emptyRow));
    step('English: no Korean text on the first-run screen, any view, the getting-started guide, the glasses screen, the broker panel or the report');

    // 언어 버튼: 누르면 화면이 한국어로 다시 열리고, 선택이 저장되며, 주소에는 흔적이 남지 않는다
    await win.evaluate(() => { document.querySelector('#lang').click(); }).catch(() => {});
    let after = null; const end = Date.now() + 45_000;
    while (!after && Date.now() < end) { for (const w of app2.windows()) { try { const x = await state(w); if (x.lang === 'ko') after = x; } catch { /* 다시 여는 중 */ } } if (!after) await new Promise(r => setTimeout(r, 300)); }
    assert.ok(after, 'the window comes back in Korean after the language button');
    assert.equal(after.saved, 'ko'); assert.equal(after.search, ''); assert.equal(after.doc, 'ko');
    step('language button: the window reopens in the other language and the choice is saved');
  } catch (e) { failed = true; console.error(e); try { await (await app2.firstWindow()).screenshot({ path: path.join(out, 'failure-en.png'), timeout: 10_000 }); } catch { /* ignore */ } }
  await app2.close().catch(() => {});
  await new Promise(r => setTimeout(r, 1000));
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* 임시 폴더는 운영체제가 치웁니다 */ }
}
if (!failed) await english();
process.exit(failed ? 1 : 0);
