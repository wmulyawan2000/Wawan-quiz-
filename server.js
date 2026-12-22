// Server Wawan Quiz: tanpa pustaka tambahan. Jalankan dengan "node server.js".
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { createGame } = require('./engine.js');
const PORT = process.env.PORT || 3000;
const HOST_CODE = process.env.HOST_CODE || ''; // bila diisi, hanya yang tahu kode ini bisa membuka kuis
const MAX_GAMES = 200, LIFE_MS = 4 * 3600e3;
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/engine.js': ['engine.js', 'text/javascript; charset=utf-8'] };
FILES['/spreadsheet.js'] = ['spreadsheet.js', 'text/javascript; charset=utf-8'];
FILES['/template-soal.xlsx'] = ['template-soal.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
FILES['/qrcode.js'] = ['qrcode.js', 'text/javascript; charset=utf-8'];
const games = new Map(); // pin -> { game, hostKey, keys: Map(key -> idPeserta), streams: Set, born }

const key = () => crypto.randomBytes(18).toString('base64url');
const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise((ok, no) => {
  let n = 0; const parts = [];
  req.on('data', c => { n += c.length; if (n > 800e3) { no(new Error('Data terlalu besar.')); req.destroy(); } else parts.push(c); });
  req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString() || '{}')); } catch { no(new Error('Data tidak terbaca.')); } });
  req.on('error', no);
});
const push = (g, s) => s.res.write('data: ' + JSON.stringify(g.game.view(s.id)) + '\n\n');

function open(quiz) {
  if (games.size >= MAX_GAMES) throw new Error('Server sedang penuh. Coba lagi nanti.');
  let pin; do pin = String(crypto.randomInt(100000, 1000000)); while (games.has(pin));
  const g = { hostKey: key(), keys: new Map(), streams: new Set(), born: Date.now(), wait: null };
  g.game = createGame(quiz, () => { // gabungkan perubahan beruntun agar ratusan peserta tetap ringan
    if (!g.wait) g.wait = setTimeout(() => { g.wait = null; for (const s of g.streams) push(g, s); }, 80);
  });
  games.set(pin, g);
  return { pin, key: g.hostKey };
}
const find = pin => { const g = games.get(String(pin || '')); if (!g) throw new Error('PIN tidak ditemukan. Periksa lagi angkanya.'); return g; };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && FILES[url.pathname]) {
      const [file, type] = FILES[url.pathname];
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      return fs.createReadStream(path.join(__dirname, file)).pipe(res);
    }
    if (url.pathname === '/api/ping') return send(res, 200, { app: 'wawan-quiz' });
    if (req.method === 'GET' && url.pathname === '/api/events') {
      const g = find(url.searchParams.get('pin')), k = url.searchParams.get('key');
      const host = k === g.hostKey;
      if (!host && !g.keys.has(k)) return send(res, 403, { error: 'Sesi tidak dikenal.' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const s = { res, id: host ? '' : g.keys.get(k) };
      g.streams.add(s); push(g, s);
      return req.on('close', () => g.streams.delete(s));
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'Tidak ditemukan.' });
    const b = await readBody(req);
    if (url.pathname === '/api/create') {
      if (HOST_CODE && b.code !== HOST_CODE) return send(res, 401, { error: 'Masukkan kode host yang benar.', needCode: true });
      return send(res, 200, open(b.quiz));
    }
    const g = find(b.pin);
    if (url.pathname === '/api/join') { const id = g.game.join(b.name), k = key(); g.keys.set(k, id); return send(res, 200, { key: k }); }
    if (url.pathname === '/api/act') {
      if (b.key === g.hostKey) g.game.host(b.type, b.id);
      else if (g.keys.has(b.key)) g.game.answer(g.keys.get(b.key), b.choice, b.question);
      else return send(res, 403, { error: 'Sesi tidak dikenal.' });
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'Tidak ditemukan.' });
  } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message }); }
}).listen(PORT, () => console.log('Wawan Quiz berjalan di http://localhost:' + PORT));

setInterval(() => { for (const g of games.values()) for (const s of g.streams) s.res.write(': hidup\n\n'); }, 15000);
setInterval(() => { for (const [pin, g] of games) if (Date.now() - g.born > LIFE_MS) { g.game.stop(); for (const s of g.streams) s.res.end(); games.delete(pin); } }, 60000);
