// MEDSIM - máy chủ lớp học: lưu hồ sơ người chơi, điểm và bảng xếp hạng (Cloudflare Workers + D1)
const SCENARIOS = ['ana', 'hypo', 'tm', 'heat', 'hyperk', 'arrest', 'sepsis', 'asthma', 'sz', 'acs', 'stroke', 'gib', 'dka', 'trauma', 'resp', 'tbi'];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const clean = (s, max) => String(s == null ? '' : s).normalize('NFC').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function join(req, env) {
  const b = await req.json().catch(() => ({}));
  const code = clean(b.code, 24), klass = clean(b.klass, 24).toUpperCase();
  if (code.length < 2) return json({ error: 'Mã học viên cần ít nhất 2 ký tự.' }, 400);
  if (env.CLASS_CODES) {                      // nếu đặt biến CLASS_CODES thì chỉ nhận các mã lớp trong danh sách
    const allowed = env.CLASS_CODES.split(',').map(s => s.trim().toUpperCase());
    if (!allowed.includes(klass)) return json({ error: 'Mã lớp không đúng. Hãy hỏi giảng viên.' }, 403);
  }
  const row = await env.DB.prepare('SELECT id, token_hash FROM players WHERE klass = ? AND code = ?').bind(klass, code).first();
  if (row) {
    if (b.token && (await sha(b.token)) === row.token_hash) return json({ token: b.token });
    return json({ error: 'Mã học viên này đã được dùng trên thiết bị khác trong lớp. Hãy chọn mã khác hoặc nhờ giảng viên đặt lại.' }, 409);
  }
  const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');
  await env.DB.prepare('INSERT INTO players (klass, code, token_hash, created_at) VALUES (?, ?, ?, ?)').bind(klass, code, await sha(token), Date.now()).run();
  return json({ token });
}

async function score(req, env) {
  const b = await req.json().catch(() => ({}));
  const p = b.token ? await env.DB.prepare('SELECT id FROM players WHERE token_hash = ?').bind(await sha(String(b.token))).first() : null;
  if (!p) return json({ error: 'Chưa đăng ký hồ sơ.' }, 401);
  const sc = String(b.sc), s = Math.round(Number(b.score));
  if (!SCENARIOS.includes(sc) || !(s >= 0 && s <= 100)) return json({ error: 'Dữ liệu không hợp lệ.' }, 400);
  const last = await env.DB.prepare('SELECT created_at FROM scores WHERE player_id = ? ORDER BY id DESC LIMIT 1').bind(p.id).first();
  if (last && Date.now() - last.created_at < 20000) return json({ error: 'Gửi điểm quá nhanh.' }, 429);
  await env.DB.prepare('INSERT INTO scores (player_id, sc, role, mode, score, outcome, sim_time, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(p.id, sc, b.role === 'dd' ? 'dd' : 'bs', b.mode === 'exam' ? 'exam' : 'practice', s, b.outcome === 'or' ? 'or' : 'arrest', Math.round(Number(b.sim_time)) || 0, Date.now()).run();
  return json({ ok: true });
}

async function leaderboard(url, env) {
  const klass = clean(url.searchParams.get('klass'), 24).toUpperCase(), sc = String(url.searchParams.get('sc'));
  if (!SCENARIOS.includes(sc)) return json({ rows: [] });
  const r = await env.DB.prepare('SELECT p.code AS code, MAX(s.score) AS best, COUNT(*) AS n FROM scores s JOIN players p ON p.id = s.player_id WHERE p.klass = ? AND s.sc = ? GROUP BY p.id ORDER BY best DESC, n ASC LIMIT 30').bind(klass, sc).all();
  return json({ rows: r.results });
}

// Giảng viên tải toàn bộ điểm: /api/export?key=MÃ_QUẢN_TRỊ&klass=MÃ_LỚP  (mở bằng Excel)
async function exportCsv(url, env) {
  if (!env.ADMIN_KEY || url.searchParams.get('key') !== env.ADMIN_KEY) return json({ error: 'Không có quyền.' }, 403);
  const klass = clean(url.searchParams.get('klass'), 24).toUpperCase();
  const r = await env.DB.prepare('SELECT p.klass, p.code, s.sc, s.role, s.mode, s.score, s.outcome, s.sim_time, s.created_at FROM scores s JOIN players p ON p.id = s.player_id WHERE (? = \'\' OR p.klass = ?) ORDER BY s.id').bind(klass, klass).all();
  const q = v => '"' + String(v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';
  const lines = ['Lớp,Mã học viên,Ca bệnh,Vai,Chế độ,Điểm,Kết cục,Thời gian mô phỏng (giây),Thời điểm'];
  for (const x of r.results) lines.push([x.klass, x.code, x.sc, x.role, x.mode, x.score, x.outcome, x.sim_time, new Date(x.created_at).toISOString()].map(q).join(','));
  return new Response('\ufeff' + lines.join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="medsim-diem.csv"', 'cache-control': 'no-store' } });
}

// Khi Worker được triển khai không kèm thư mục public (chưa nối với GitHub), trang game được lấy từ kho mã và lưu đệm 5 phút.
async function page(url, env) {
  if (url.pathname !== '/' && url.pathname !== '/index.html') return new Response('Not found', { status: 404 });
  const src = env.PAGE_URL || 'https://raw.githubusercontent.com/phanduythang/medsim/main/public/index.html';
  const r = await fetch(src, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) return new Response('Chua tai duoc trang game (' + r.status + ').', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(r.body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) { const a = await env.ASSETS.fetch(req); if (a.status !== 404) return a; }
      return page(url, env);
    }
    try {
      const path = url.pathname.slice(5);
      if (path === 'health') return json({ medsim: true });
      if (path === 'join' && req.method === 'POST') return await join(req, env);
      if (path === 'score' && req.method === 'POST') return await score(req, env);
      if (path === 'leaderboard') return await leaderboard(url, env);
      if (path === 'export') return await exportCsv(url, env);
      return json({ error: 'Không tìm thấy.' }, 404);
    } catch (e) { return json({ error: 'Lỗi máy chủ.' }, 500); }
  }
};
