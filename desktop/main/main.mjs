// Wavrel desktop: one window, one embedded MQTT hub.
// Security posture: the window is sandboxed, loads only files shipped with the app through
// app://wavrel, cannot navigate away or open windows, and talks to this process over a
// short list of validated IPC calls.
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, clipboard, ipcMain, protocol, session, shell } from 'electron';
import { Hub } from './broker.mjs';
import { Models } from './models.mjs';
import { Link, linkUrl, validToken } from './link.mjs';
import { takeSnapshot } from './camera.mjs';
import * as store from './store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'app://wavrel/';
const ROOT = () => path.join(app.getAppPath(), 'console');
// Links the app may open in the browser: firmware sites, and every host the model atlas and glossary link to (tools/learn.mjs HOSTS).
const EXTERNAL = new Set(['espectre.dev', 'espresense.com', 'tasmota.github.io', 'templates.blakadder.com', 'github.com', 'mosquitto.org', 'install.wled.me', 'ollama.com', 'wavrel.com',
  'huggingface.co', 'nvidianews.nvidia.com', 'www.nvidia.com', 'www.phoronix.com', 'thenewstack.io', 'ai.google.dev', 'mistral.ai', 'docs.mistral.ai', 'www.apache.org',
  'opensource.org', 'www.llama.com', 'developers.google.com', 'poloclub.github.io', 'docs.edgeimpulse.com', 'wokwi.com', 'randomnerdtutorials.com', 'flaviocopes.com', 'arena.ai']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.md': 'text/plain; charset=utf-8' };
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'",
  "img-src 'self' data: blob: http: https:",   // http: is for a camera stream on the LAN
  "connect-src 'self' ws: wss:", "frame-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, supportFetchAPI: true } }]);

// Wavrel was called Sentinel Lab, and Electron names the data folder after the product. When this
// computer has settings from the old name and none under the new one, keep using the old folder:
// on Windows the hub password is sealed with a key kept in that folder, so moving only settings.json
// would lose it.
// An explicit --user-data-dir always wins.
const legacyData = path.join(app.getPath('appData'), 'Sentinel Lab');
if (!app.commandLine.hasSwitch('user-data-dir') && !existsSync(path.join(app.getPath('userData'), 'settings.json'))
  && existsSync(path.join(legacyData, 'settings.json'))) app.setPath('userData', legacyData);

let win = null;
const port = Number(process.env.WAVREL_MQTT_PORT) || 1883;
const hub = new Hub({ port, getPassword: () => store.getPassword() });
// Local models (Ollama) on this PC or the home network. WAVREL_OLLAMA_URL is for tests.
const models = new Models({ url: process.env.WAVREL_OLLAMA_URL || store.getModelUrl() });
// The relay server link: questions asked on Rokid glasses away from home (docs/ROKID_AGENT.md).
const link = new Link();
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const publicStatus = () => ({ ...hub.status(), hasPassword: store.hasPassword(), error: lastError });
let lastError = null;

hub.on('message', m => send('mqtt:message', m));

// A question from the relay server is handed to the window as if a phone had asked it on
// lab/in/ask, so the same switch, model and rate limit apply. Its answer is the alert the
// window publishes for that question (relayAnswer below). Nothing else crosses the link.
const HUB_OFF = { ko: 'PC의 Wavrel 허브가 꺼져 있어 답할 수 없습니다.', en: 'The Wavrel hub on the PC is off, so it cannot answer.', zh: '电脑上的 Wavrel 集线器已关闭，无法回答。' };
link.on('state', s => send('link:state', linkStatus()));
link.on('ask', q => {
  if (!hub.running || !win) { link.answer(q.id, HUB_OFF[q.lang] || HUB_OFF.en); return; }
  send('mqtt:message', { topic: 'lab/in/ask', payload: JSON.stringify({ v: 1, id: 'r' + q.id, text: q.text, lang: q.lang, from: 'rokid_agent' }), retain: false });
});
function relayAnswer(topic, payload) {
  if (topic !== 'lab/out/notify' || typeof payload !== 'string' || payload.length > 8192) return;
  let n; try { n = JSON.parse(payload); } catch { return; }
  if (n && n.kind === 'answer' && typeof n.re === 'string' && /^r[a-f0-9]{12}$/.test(n.re)) link.answer(n.re.slice(1), String(n.body || n.title || ''));
}
function linkStatus() { const saved = store.getLink(); return { ...link.status(), url: saved.url, hasToken: !!saved.token }; }
hub.on('clients', () => send('broker:state', publicStatus()));
hub.on('state', () => send('broker:state', publicStatus()));

async function startHub() {
  lastError = null;
  try { await hub.start(); } catch (e) { lastError = e.code === 'EADDRINUSE' ? 'PORT_IN_USE' : 'START_FAILED'; }
  send('broker:state', publicStatus());
  return publicStatus();
}

function openExternal(url) {
  try { const u = new URL(url); if (u.protocol === 'https:' && EXTERNAL.has(u.hostname)) shell.openExternal(u.toString()); } catch { /* ignore */ }
}

async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'wavrel' || request.method !== 'GET') return new Response('', { status: 404 });
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.normalize(path.join(ROOT(), rel));
  if (!file.startsWith(ROOT() + path.sep)) return new Response('', { status: 403 });
  try {
    const body = await fs.readFile(file);
    return new Response(body, { headers: { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } });
  } catch { return new Response('', { status: 404 }); }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 420, minHeight: 600, show: false, backgroundColor: '#05080d',
    title: 'Wavrel', icon: path.join(HERE, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#05080d', symbolColor: '#c9d3df', height: 44 },
    webPreferences: { preload: path.join(HERE, '..', 'preload', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: !app.isPackaged },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  win.loadURL(ORIGIN + 'index.html');
}

const trusted = event => { try { return event.senderFrame === event.sender.mainFrame && event.senderFrame.url.startsWith(ORIGIN); } catch { return false; } };
const handle = (channel, fn) => ipcMain.handle(channel, (event, arg) => { if (!trusted(event)) throw new Error('untrusted sender'); return fn(arg); });

function wireIpc() {
  handle('app:info', () => ({ name: app.getName(), version: app.getVersion(), platform: process.platform, packaged: app.isPackaged }));
  handle('broker:status', () => publicStatus());
  handle('broker:suggest', () => store.suggestPassword());
  handle('broker:setup', async password => {
    try { store.setPassword(password); } catch (e) { return { ...publicStatus(), error: e.code || 'INVALID' }; }
    await hub.stop(); return startHub();
  });
  handle('broker:reveal', () => store.getPassword());
  handle('broker:restart', async () => { await hub.stop(); return startHub(); });
  handle('mqtt:replay', () => hub.retainedList());
  handle('mqtt:publish', arg => { if (!arg) return false; relayAnswer(arg.topic, arg.payload); return hub.publish(arg.topic, arg.payload); });
  handle('models:list', () => models.list());
  handle('models:ask', arg => models.ask(arg && typeof arg === 'object' ? { model: arg.model, prompt: arg.prompt, system: arg.system, maxTokens: arg.maxTokens } : {}));
  // Takes one still from the camera on the LAN and asks a picture-reading model about it. The
  // picture goes only to the model server (this PC or the home network) and back to the window
  // to show what the model saw; nothing else receives it.
  handle('models:look', async arg => {
    const a = arg && typeof arg === 'object' ? arg : {};
    const shot = await takeSnapshot(a.camera);
    if (!shot.ok) return { ok: false, error: 'CAMERA_' + shot.error };
    const r = await models.ask({ model: a.model, prompt: a.prompt, system: a.system, maxTokens: a.maxTokens, images: [shot.b64] });
    return { ...r, image: 'data:image/jpeg;base64,' + shot.b64, imageBytes: shot.bytes };
  });
  // A picture from the glasses camera, sent by the phone relay on lab/in/look and handed over by the
  // window: only a JPEG (base64 starting with the JPEG marker) goes to the model server, nowhere else.
  handle('models:see', arg => {
    const a = arg && typeof arg === 'object' ? arg : {};
    if (typeof a.image !== 'string' || !a.image.startsWith('/9j/')) return { ok: false, error: 'BAD_IMAGE' };
    return models.ask({ model: a.model, prompt: a.prompt, system: a.system, maxTokens: a.maxTokens, images: [a.image] });
  });
  handle('models:chat', arg => models.chat(arg && typeof arg === 'object' ? { model: arg.model, messages: arg.messages, tools: arg.tools, maxTokens: arg.maxTokens } : {}));
  handle('models:embed', arg => models.embed(arg && typeof arg === 'object' ? { model: arg.model, input: arg.input } : {}));
  handle('models:url', raw => { if (!models.setUrl(raw)) return { ok: false, url: models.url }; store.setModelUrl(models.url); return { ok: true, url: models.url }; });
  handle('link:status', () => linkStatus());
  handle('link:set', arg => {
    const a = arg && typeof arg === 'object' ? arg : {};
    if (a.url === '') { store.clearLink(); link.stop(); return linkStatus(); }
    const url = linkUrl(a.url);
    if (!url) return { ...linkStatus(), refused: 'BAD_URL' };
    const token = typeof a.token === 'string' && a.token.trim() ? a.token.trim() : null;
    if (token && !validToken(token)) return { ...linkStatus(), refused: 'BAD_TOKEN' };
    try { store.setLink(url, token); } catch (e) { return { ...linkStatus(), refused: e.code || 'INVALID' }; }
    link.configure(store.getLink());
    return linkStatus();
  });
  handle('clipboard:write', text => { if (typeof text === 'string' && text.length <= 200_000) { clipboard.writeText(text); return true; } return false; });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (event, url) => { if (!url.startsWith(ORIGIN)) { event.preventDefault(); openExternal(url); } });
    contents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
    contents.on('will-attach-webview', event => event.preventDefault());
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serve);
    // The page may go full screen (presentation mode) and reach a camera on the LAN. Nothing else.
    const allowed = new Set(['fullscreen', 'local-network', 'local-network-access', 'loopback-network']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.has(permission) && wc.getURL().startsWith(ORIGIN)));
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && String(origin).startsWith('app://wavrel'));
    wireIpc();
    createWindow();
    if (store.hasPassword()) await startHub();
    const saved = store.getLink();
    if (saved.url && saved.token) link.configure(saved);
  });
  app.on('window-all-closed', async () => { link.stop(); await hub.stop().catch(() => {}); app.quit(); });
}
