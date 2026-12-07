/* wavrel.com/pair: the page a phone camera opens from the QR code in the desktop app's hub panel.
   When Wavrel Relay is installed and wavrel.com is verified for it, Android opens the app directly
   and this page never shows. Otherwise it offers one button that hands the same values to the app.
   The values are after # in the address, so they never reach this website; the page clears them from
   the address bar and keeps nothing. relay/.../Pairing.kt reads the same fields. */
(() => {
  'use strict';
  const APK = 'https://github.com/pengveloper/wavrel/releases/latest/download/Wavrel-Relay.apk';
  const raw = location.hash.slice(1);
  if (raw) history.replaceState(null, '', location.pathname + location.search);
  const q = new URLSearchParams(raw);
  const host = /^[A-Za-z0-9.-]{1,253}$/;
  const hosts = (q.get('h') || '').split(',').filter(h => host.test(h)).slice(0, 3);
  const port = Number(q.get('p') || 1883);
  const key = q.get('k') || '';
  const ok = q.get('v') === '1' && hosts.length > 0 && Number.isInteger(port) && port > 0 && port < 65536 && key.length > 0 && key.length <= 128;
  const android = /Android/i.test(navigator.userAgent);
  const lang = (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-lang]')) el.hidden = el.dataset.lang !== lang;
  const state = !ok ? 'none' : android ? 'ready' : 'other';
  for (const el of document.querySelectorAll('[data-state]')) el.hidden = !el.dataset.state.split(' ').includes(state);
  if (!ok) return;
  // Rebuilt from the checked values only, so nothing else in the link can reach the intent.
  const query = 'v=1&h=' + hosts.join(',') + '&p=' + port + '&k=' + encodeURIComponent(key);
  const intent = 'intent://pair?' + query + '#Intent;scheme=wavrel;package=com.wavrel.relay;S.browser_fallback_url=' + encodeURIComponent(APK) + ';end';
  for (const a of document.querySelectorAll('[data-open]')) a.href = intent;
  for (const el of document.querySelectorAll('[data-where]')) el.textContent = hosts[0] + (port === 1883 ? '' : ':' + port);
})();
