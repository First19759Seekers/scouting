'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_FILE = path.join(ROOT, 'data.json');

/* ================= 持久化 ================= */
let db = load();
function load() {
  try {
    const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!Array.isArray(d.users)) d.users = [];
    if (!Array.isArray(d.records)) d.records = [];
    if (!d.teamNames || typeof d.teamNames !== 'object' || Array.isArray(d.teamNames)) d.teamNames = {};
    return d;
  } catch (e) {
    return { users: [], records: [], teamNames: {} };
  }
}
function persist() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
  catch (e) { console.error('persist error:', e.message); }
}

/* ================= 工具 ================= */
function hashPwd(pwd, salt) { return crypto.scryptSync(String(pwd), salt, 64).toString('hex'); }
function newToken() { return crypto.randomBytes(24).toString('hex'); }
function newId() { return crypto.randomBytes(8).toString('hex'); }
function json(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Token',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS'
  });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

/* 会话：token -> userId（内存，重启后需重新登录） */
const sessions = Object.create(null);
function currentUser(req) {
  const t = String(req.headers['x-token'] || '');
  const uid = sessions[t];
  if (!uid) return null;
  return db.users.find(u => u.id === uid) || null;
}
function publicUser(u) {
  return { id: u.id, username: u.username, isHost: !!u.isHost, createdAt: u.createdAt };
}

/* ================= 静态文件 ================= */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
};
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  let fp = path.join(PUBLIC, path.normalize(rel).replace(/^([/\\]|\.\.[/\\])+/, ''));
  if (!fp.startsWith(PUBLIC)) fp = path.join(PUBLIC, 'index.html');
  fs.readFile(fp, (err, data) => {
    if (err) {
      fs.readFile(path.join(PUBLIC, 'index.html'), (e2, d2) => {
        if (e2) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(d2);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

/* ================= 路由 ================= */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (req.method === 'OPTIONS') return json(res, 204, {});

  if (!p.startsWith('/api/')) return serveStatic(req, res, p);

  try {
    /* 当前状态 */
    if (p === '/api/state' && req.method === 'GET') {
      const u = currentUser(req);
      return json(res, 200, {
        needsSetup: db.users.length === 0,
        user: u ? publicUser(u) : null
      });
    }

    /* 注册：第一个注册的用户自动成为主账号 */
    if (p === '/api/register' && req.method === 'POST') {
      const b = await readBody(req);
      const username = String(b.username || '').trim();
      const password = String(b.password || '');
      if (username.length < 2 || username.length > 24) return json(res, 400, { ok: false, msg: '账号需为 2–24 个字符' });
      if (password.length < 4) return json(res, 400, { ok: false, msg: '密码至少 4 位' });
      if (db.users.some(u => u.username === username)) return json(res, 400, { ok: false, msg: '该账号已存在' });
      const isHost = db.users.length === 0;
      const salt = crypto.randomBytes(16).toString('hex');
      const u = { id: newId(), username, salt, hash: hashPwd(password, salt), isHost, createdAt: Date.now() };
      db.users.push(u);
      persist();
      const token = newToken();
      sessions[token] = u.id;
      return json(res, 200, { ok: true, token, user: publicUser(u) });
    }

    /* 登录 */
    if (p === '/api/login' && req.method === 'POST') {
      const b = await readBody(req);
      const username = String(b.username || '').trim();
      const password = String(b.password || '');
      const u = db.users.find(x => x.username === username);
      if (!u || u.hash !== hashPwd(password, u.salt)) return json(res, 401, { ok: false, msg: '账号或密码错误' });
      const token = newToken();
      sessions[token] = u.id;
      return json(res, 200, { ok: true, token, user: publicUser(u) });
    }

    /* 退出 */
    if (p === '/api/logout' && req.method === 'POST') {
      const t = String(req.headers['x-token'] || '');
      delete sessions[t];
      return json(res, 200, { ok: true });
    }

    /* 校验会话（前端刷新页面时用 token 换用户信息） */
    if (p === '/api/me' && req.method === 'GET') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '登录已过期，请重新登录' });
      return json(res, 200, { ok: true, user: publicUser(u) });
    }

    /* 提交一条记录：任何登录账号都可以 */
    if (p === '/api/records' && req.method === 'POST') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '请先登录' });
      const b = await readBody(req);
      const rec = b.record;
      if (!rec || typeof rec !== 'object') return json(res, 400, { ok: false, msg: '记录数据无效' });
      rec._owner = u.id;
      rec._ownerName = u.username;
      rec._ts = Date.now();
      rec._id = newId();
      db.records.push(rec);
      // 同步队号→队名映射到字典（任何账号录入都能贡献）
      if (rec.team !== undefined && rec.team !== '' && rec.teamName) {
        db.teamNames[String(rec.team).trim()] = String(rec.teamName).trim();
      }
      persist();
      return json(res, 200, { ok: true, count: db.records.length });
    }

    /* 获取全部记录：仅主账号 */
    if (p === '/api/records' && req.method === 'GET') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '请先登录' });
      if (!u.isHost) return json(res, 403, { ok: false, msg: '只有主账号可以查看排名数据' });
      return json(res, 200, { ok: true, records: db.records });
    }

    /* 清空全部记录：仅主账号 */
    if (p === '/api/records' && req.method === 'DELETE') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '请先登录' });
      if (!u.isHost) return json(res, 403, { ok: false, msg: '只有主账号可以清除数据' });
      const n = db.records.length;
      db.records = [];
      persist();
      return json(res, 200, { ok: true, cleared: n });
    }

    /* 队号→队名字典：任何登录账号可读（用于录入时自动带出队名） */
    if (p === '/api/teamnames' && req.method === 'GET') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '请先登录' });
      return json(res, 200, { ok: true, teamNames: db.teamNames || {} });
    }

    /* 批量导入/覆盖队名字典：仅主账号 */
    if (p === '/api/teamnames' && req.method === 'POST') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '请先登录' });
      if (!u.isHost) return json(res, 403, { ok: false, msg: '只有主账号可以导入队名库' });
      const b = await readBody(req);
      const items = Array.isArray(b.items) ? b.items : [];
      let n = 0;
      items.forEach(it => {
        const team = String(it.team === undefined ? '' : it.team).trim();
        const name = String(it.name === undefined ? '' : it.name).trim();
        if (team) { db.teamNames[team] = name; n++; }
      });
      persist();
      return json(res, 200, { ok: true, added: n, total: Object.keys(db.teamNames).length });
    }

    /* 账号列表 + 各账号提交数：仅主账号 */
    if (p === '/api/users' && req.method === 'GET') {
      const u = currentUser(req);
      if (!u) return json(res, 401, { ok: false, msg: '请先登录' });
      if (!u.isHost) return json(res, 403, { ok: false, msg: '无权查看' });
      const counts = {};
      db.records.forEach(r => { counts[r._owner] = (counts[r._owner] || 0) + 1; });
      const users = db.users.map(x => ({ ...publicUser(x), count: counts[x.id] || 0 }));
      return json(res, 200, { ok: true, users });
    }

    return json(res, 404, { ok: false, msg: '接口不存在' });
  } catch (e) {
    console.error('api error:', e);
    return json(res, 500, { ok: false, msg: '服务器错误：' + e.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('FTC Scouting server running on port ' + PORT);
  console.log('Users: ' + db.users.length + ', Records: ' + db.records.length);
});
