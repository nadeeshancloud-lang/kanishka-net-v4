'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { ROOT } = require('../config');
const cards = {menu:'banner',connected:'connected',downloads:'downloads',movies:'movies',studio:'studio',tools:'tools',groups:'groups',settings:'settings',games:'games'};
function size(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'unknown';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KiB';
  return (bytes / 1048576).toFixed(1) + ' MiB';
}
function time(sec) {
  if (!Number.isFinite(sec) || sec < 0) return 'unknown';
  const n = Math.floor(sec);
  return n >= 3600 ? [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map((x,i)=>i?String(x).padStart(2,'0'):x).join(':') :
    Math.floor(n/60) + ':' + String(n%60).padStart(2,'0');
}
async function card(send,enabled,kind,caption) {
  const file = path.join(ROOT,'assets',(cards[kind] || cards.menu) + '.jpg');
  if (enabled && fs.existsSync(file)) {
    try { return await send({image:{url:file},caption}); }
    catch { /* Text still works if the WhatsApp media upload fails. */ }
  }
  return send({text:caption});
}
class UserError extends Error {}
async function json(url, options = {}) {
  const response = await fetch(url, { ...options, signal:AbortSignal.timeout(14_000),
    headers:{'User-Agent':'KanishkaNET/5.0 (WhatsApp assistant)',...options.headers} });
  if (!response.ok) throw new UserError(response.status === 429 ? 'The provider is busy. Try again shortly.' : 'The provider could not complete this request (' + response.status + ').');
  return response.json();
}
module.exports = {cards,size,time,card,json,UserError};
