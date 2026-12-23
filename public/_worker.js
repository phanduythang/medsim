// MEDSIM - máy chủ lớp học: tài khoản, hồ sơ nhân vật, điểm và bảng xếp hạng (Cloudflare Pages/Workers + D1)
const SCENARIOS = ['ana1', 'ana2', 'copd', 'htn', 'ana', 'hypo', 'tm', 'heat', 'hyperk', 'arrest', 'sepsis', 'asthma', 'sz', 'acs', 'stroke', 'gib', 'dka', 'trauma', 'resp', 'tbi'];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const clean = (s, max) => String(s == null ? '' : s).normalize('NFC').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const newToken = () => crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');

// Mật khẩu không bao giờ được lưu: chỉ lưu kết quả PBKDF2-SHA256 100.000 vòng với muối ngẫu nhiên
async function passHash(password, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
const profileOf = r => ({ username: r.code, name: r.name || '', facility: r.facility || '', gender: r.gender || 'nu', aura: r.aura || 'cyan', klass: r.klass || '' });
const byToken = async (env, token) => token ? env.DB.prepare('SELECT * FROM players WHERE token_hash = ?').bind(await sha(String(token))).first() : null;

async function register(req, env) {
  const b = await req.json().catch(() => ({}));
  const username = clean(b.username, 24).toLowerCase(), password = String(b.password || '');
  if (!/^[a-z0-9._-]{3,24}$/.test(username)) return json({ error: 'Tên đăng nhập gồm 3 đến 24 ký tự: chữ không dấu, số, dấu chấm, gạch.' }, 400);
  if (password.length < 6 || password.length > 100) return json({ error: 'Mật khẩu cần ít nhất 6 ký tự.' }, 400);
  if (await env.DB.prepare('SELECT id FROM players WHERE code = ?').bind(username).first()) return json({ error: 'Tên đăng nhập đã có người dùng.' }, 409);
  const salt = hex(crypto.getRandomValues(new Uint8Array(16))), token = newToken();
  await env.DB.prepare('INSERT INTO players (klass, code, token_hash, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(clean(b.klass, 24).toUpperCase(), username, await sha(token), await passHash(password, salt), salt, Date.now()).run();
  return json({ token, profile: profileOf({ code: username, klass: clean(b.klass, 24).toUpperCase() }) });
}

async function login(req, env) {
  const b = await req.json().catch(() => ({}));
  const username = clean(b.username, 24).toLowerCase(), password = String(b.password || '');
  const r = await env.DB.prepare('SELECT * FROM players WHERE code = ?').bind(username).first();
  if (!r || !r.pass_hash || !same(await passHash(password, r.salt), r.pass_hash)) return json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, 401);
  const token = newToken();
  await env.DB.prepare('UPDATE players SET token_hash = ? WHERE id = ?').bind(await sha(token), r.id).run();
  return json({ token, profile: profileOf(r) });
}

// Đăng nhập Google: chỉ bật khi đã đặt biến GOOGLE_CLIENT_ID. Mã định danh được Google xác nhận lại ở máy chủ.
async function google(req, env) {
  if (!env.GOOGLE_CLIENT_ID) return json({ error: 'Đăng nhập Google chưa được bật.' }, 400);
  const b = await req.json().catch(() => ({}));
  const g = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(b.credential || '')));
  const info = g.ok ? await g.json() : null;
  if (!info || info.aud !== env.GOOGLE_CLIENT_ID || String(info.email_verified) !== 'true' || !info.sub) return json({ error: 'Google không xác nhận được tài khoản.' }, 401);
  let r = await env.DB.prepare('SELECT * FROM players WHERE google_sub = ?').bind(info.sub).first();
  const token = newToken();
  if (r) await env.DB.prepare('UPDATE players SET token_hash = ? WHERE id = ?').bind(await sha(token), r.id).run();
  else {
    let base = clean(String(info.email).split('@')[0], 18).toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'nguoichoi', username = base;
    for (let i = 0; i < 20 && await env.DB.prepare('SELECT id FROM players WHERE code = ?').bind(username).first(); i++) username = base + Math.floor(Math.random() * 9000 + 1000);
    await env.DB.prepare('INSERT INTO players (klass, code, token_hash, google_sub, name, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind('', username, await sha(token), info.sub, clean(info.name, 40), Date.now()).run();
    r = { code: username, name: clean(info.name, 40), klass: '' };
  }
  return json({ token, profile: profileOf(r) });
}

async function profile(req, env) {
  const b = await req.json().catch(() => ({}));
  const p = await byToken(env, b.token);
  if (!p) return json({ error: 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.' }, 401);
  if (b.name == null) return json({ profile: profileOf(p) });
  const name = clean(b.name, 40), facility = clean(b.facility, 60), klass = clean(b.klass, 24).toUpperCase();
  if (name.length < 2) return json({ error: 'Tên nhân vật cần ít nhất 2 ký tự.' }, 400);
  const gender = b.gender === 'nam' ? 'nam' : 'nu', aura = clean(b.aura, 12).replace(/[^a-z]/g, '') || 'cyan';
  await env.DB.prepare('UPDATE players SET name = ?, facility = ?, gender = ?, aura = ?, klass = ? WHERE id = ?').bind(name, facility, gender, aura, klass, p.id).run();
  return json({ profile: profileOf({ code: p.code, name, facility, gender, aura, klass }) });
}

async function score(req, env) {
  const b = await req.json().catch(() => ({}));
  const p = await byToken(env, b.token);
  if (!p) return json({ error: 'Chưa đăng nhập.' }, 401);
  const sc = String(b.sc), s = Math.round(Number(b.score));
  if (!SCENARIOS.includes(sc) || !(s >= 0 && s <= 100)) return json({ error: 'Dữ liệu không hợp lệ.' }, 400);
  const last = await env.DB.prepare('SELECT created_at FROM scores WHERE player_id = ? ORDER BY id DESC LIMIT 1').bind(p.id).first();
  if (last && Date.now() - last.created_at < 20000) return json({ error: 'Gửi điểm quá nhanh.' }, 429);
  await env.DB.prepare('INSERT INTO scores (player_id, sc, role, mode, score, outcome, sim_time, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(p.id, sc, 'dd', b.mode === 'exam' ? 'exam' : 'practice', s, b.outcome === 'or' ? 'or' : 'arrest', Math.round(Number(b.sim_time)) || 0, Date.now()).run();
  return json({ ok: true });
}

async function leaderboard(url, env) {
  const klass = clean(url.searchParams.get('klass'), 24).toUpperCase(), sc = String(url.searchParams.get('sc'));
  if (!SCENARIOS.includes(sc)) return json({ rows: [] });
  const r = await env.DB.prepare("SELECT COALESCE(NULLIF(p.name, ''), p.code) AS code, COALESCE(p.facility, '') AS facility, MAX(s.score) AS best, COUNT(*) AS n FROM scores s JOIN players p ON p.id = s.player_id WHERE (? = '' OR p.klass = ?) AND s.sc = ? GROUP BY p.id ORDER BY best DESC, n ASC LIMIT 30").bind(klass, klass, sc).all();
  return json({ rows: r.results });
}

// Giảng viên tải toàn bộ điểm: /api/export?key=MÃ_QUẢN_TRỊ&klass=MÃ_LỚP  (mở bằng Excel)
async function exportCsv(url, env) {
  if (!env.ADMIN_KEY || url.searchParams.get('key') !== env.ADMIN_KEY) return json({ error: 'Không có quyền.' }, 403);
  const klass = clean(url.searchParams.get('klass'), 24).toUpperCase();
  const r = await env.DB.prepare("SELECT p.klass, p.code, p.name, p.facility, s.sc, s.mode, s.score, s.outcome, s.sim_time, s.created_at FROM scores s JOIN players p ON p.id = s.player_id WHERE (? = '' OR p.klass = ?) ORDER BY s.id").bind(klass, klass).all();
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';
  const lines = ['Lớp,Tên đăng nhập,Tên nhân vật,Cơ sở y tế,Ca bệnh,Chế độ,Điểm,Kết cục,Thời gian mô phỏng (giây),Thời điểm'];
  for (const x of r.results) lines.push([x.klass, x.code, x.name, x.facility, x.sc, x.mode, x.score, x.outcome, x.sim_time, new Date(x.created_at).toISOString()].map(q).join(','));
  return new Response('\ufeff' + lines.join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="medsim-diem.csv"', 'cache-control': 'no-store' } });
}

// Khi chưa nối với GitHub, trang game và các tệp tĩnh (biểu tượng, manifest, sw.js) được lấy từ thư mục public của kho mã, lưu đệm 5 phút.
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', webmanifest: 'application/manifest+json; charset=utf-8', json: 'application/json; charset=utf-8', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8' };
async function page(url, env) {
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1), ext = name.split('.').pop().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || name === '_worker.js' || !TYPES[ext]) return new Response('Not found', { status: 404 });
  const base = env.PAGE_BASE || 'https://raw.githubusercontent.com/phanduythang/medsim/main/public/';
  const r = await fetch(base + name, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) return new Response('Not found (' + r.status + ')', { status: r.status === 404 ? 404 : 502, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(r.body, { headers: { 'content-type': TYPES[ext], 'cache-control': name === 'sw.js' ? 'no-cache' : 'public, max-age=300' } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) { const a = await env.ASSETS.fetch(req); if (a.status !== 404) return a; }
      return page(url, env);
    }
    try {
      const path = url.pathname.slice(5), post = req.method === 'POST';
      if (path === 'health') return json({ medsim: true, accounts: true, google: env.GOOGLE_CLIENT_ID || null });
      if (path === 'register' && post) return await register(req, env);
      if (path === 'login' && post) return await login(req, env);
      if (path === 'google' && post) return await google(req, env);
      if (path === 'profile' && post) return await profile(req, env);
      if (path === 'score' && post) return await score(req, env);
      if (path === 'leaderboard') return await leaderboard(url, env);
      if (path === 'export') return await exportCsv(url, env);
      return json({ error: 'Không tìm thấy.' }, 404);
    } catch (e) { return json({ error: 'Lỗi máy chủ.' }, 500); }
  }
};
