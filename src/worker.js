// FootePrints booking service: Day Pass now, Gatsby's tables next.
// One Worker in the hotel's Cloudflare account, with a D1 database (binding DB) and the pages in /public.
//
// Guest:  /daypass/          booking page        -> POST /api/daypass/book
//         /manage/?c=&t=     the guest's booking  -> GET /api/booking, POST /api/booking/cancel, /move
// Desk:   /desk/             front desk screen (password in the secret DESK_PASSWORD)
// Emails: three Formspark forms (vars FS_BOOKING, FS_REMINDER, FS_SUMMARY). Formspark emails the guest
//         (autoresponder, template in emails/daypass.html) and notifies the hotel inbox.
// Cron:   23:00 UTC = 6 PM Jamaica  reminders for tomorrow
//         12:00 UTC = 7 AM Jamaica  today's list to the hotel
//         09:00 UTC on the 1st      remove guest details older than 12 months
// Jamaica is UTC-5 all year.

const JM = -5 * 3600e3;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LIVE = ['confirmed', 'arrived'];
const HEARD = ['Instagram', 'TikTok', 'Facebook', 'Google', 'Friend or family', 'Staying nearby', 'Been before', 'Other'];

// ---------- small helpers ----------
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const bad = (error, status = 400, extra) => json({ ok: false, error, ...extra }, status);
const nowIso = () => new Date().toISOString();
function jmParts(ms = Date.now()) {
  const d = new Date(ms + JM);
  return { date: d.toISOString().slice(0, 10), hm: d.toISOString().slice(11, 16) };
}
function addDays(date, n) {
  const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
function prettyDate(date) {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function annualClosure(date) {           // 24 December – 1 January, every year
  const m = date.slice(5, 7), d = +date.slice(8, 10);
  return (m === '12' && d >= 24) || (m === '01' && d === 1);
}
function clean(s, max = 200) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
function int(v, lo, hi) { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; }
function randomCode() {
  const b = crypto.getRandomValues(new Uint8Array(5)); let s = 'DP-';
  for (const x of b) s += ALPHABET[x % ALPHABET.length]; return s;
}
function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function guestsText(b) {
  const p = [];
  if (b.adults) p.push(b.adults + (b.adults === 1 ? ' adult' : ' adults'));
  if (b.children) p.push(b.children + (b.children === 1 ? ' child (4–12)' : ' children (4–12)'));
  if (b.infants) p.push(b.infants + (b.infants === 1 ? ' little one (0–3)' : ' little ones (0–3)'));
  return p.join(', ');
}
const money = n => '$' + n.toLocaleString('en-US');

async function settings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  const s = {}; for (const r of results) s[r.key] = r.value;
  return {
    limit: +s.daypass_limit || 20, max: +s.daypass_max || 10,
    adult: +s.daypass_price_adult || 30, child: +s.daypass_price_child || 20,
    cancelMin: +s.daypass_cancel_min || 60, sameDayUntil: s.daypass_sameday_until || '15:00',
    horizon: +s.daypass_horizon_days || 120,
  };
}
function totalDue(b, S) { return b.adults * S.adult + b.children * S.child; }

// Can a guest (not the desk) still book this date?
function bookable(date, S, closed) {
  const { date: today, hm } = jmParts();
  if (!DAY.test(date)) return 'date';
  if (date < today) return 'past';
  if (date === today && hm >= S.sameDayUntil) return 'too_late';
  if (date > addDays(today, S.horizon)) return 'too_far';
  if (annualClosure(date) || closed) return 'closed';
  return null;
}
// Guest may cancel or move until cancelMin minutes before 9 AM on the day.
function canChange(b, S) {
  const cut = Date.parse(b.date + 'T09:00:00Z') - JM - S.cancelMin * 60e3;
  return b.status === 'confirmed' && Date.now() < cut;
}
async function log(env, booking, action, who, detail) {
  await env.DB.prepare('INSERT INTO log (at, booking, action, who, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(nowIso(), booking, action, who, detail ? JSON.stringify(detail) : null).run();
}

// ---------- emails through Formspark ----------
// Returns true when Formspark accepted it. A failure never breaks a booking: it is written to the log table.
async function formspark(env, formId, subject, data, booking) {
  let why = 'no form id';
  if (formId) {
    try {
      const r = await fetch('https://submit-form.com/' + formId, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ ...data, _email: { subject, from: 'Day Pass booking', template: { title: subject } } }),
      });
      if (r.ok) return true;
      why = r.status + ' ' + (await r.text()).slice(0, 200);
    } catch (e) { why = e.message; }
  }
  console.log('email not sent', subject, why);
  await log(env, booking || null, 'email_failed', 'service', { why }).catch(() => {});
  return false;
}
// One email about a booking. extra: { moved, previous_date } | { cancelled } | {}
function sendBooking(env, b, S, subject, extra) {
  return formspark(env, env.FS_BOOKING, `${subject}: ${b.name}, ${prettyDate(b.date)}, ${b.guests} ${b.guests === 1 ? 'person' : 'people'}`,
    { // "update" is also the subject line of the guest's email: {{data.update}}
      update: extra.cancelled ? 'Your Day Pass is cancelled' : (extra.moved ? 'Your Day Pass has a new date: ' : 'Your Day Pass is booked: ') + prettyDate(b.date),
      ...mailFields(env, b, S), ...extra }, b.id);
}
function manageLink(env, b) { return (env.PUBLIC_URL || '') + '/manage/?c=' + b.code + '&t=' + b.token; }
function mailFields(env, b, S) {
  const due = totalDue(b, S);
  return {
    booking: b.code, name: b.name, first_name: b.name.split(/\s+/)[0], email: b.email, phone: b.phone || '',
    date: prettyDate(b.date).replace(/ (\d+), (\d{4})$/, '\u00a0$1,\u00a0$2'), hours: '9 AM – 5 PM',
    guests: guestsText(b),
    pay_at_hotel: due ? money(due) + ', by card on the day' : 'Free',
    notes: b.notes || '', heard: b.heard || '',
    manage: manageLink(env, b), book_again: (env.PUBLIC_URL || '') + '/daypass/',
  };
}

// ---------- capacity-safe booking ----------
// One SQL statement: it inserts only if the day is open and the new party still fits the daily limit.
// D1 runs statements one at a time, so two guests can't both take the last places.
const INSERT_SQL = `
INSERT OR IGNORE INTO bookings
  (code, token, idem, product, date, adults, children, infants, guests, name, email, phone, heard, notes,
   status, channel, source, is_test, created_at)
SELECT ?1, ?2, ?3, 'daypass', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'confirmed', ?14, ?15, ?16, ?17
WHERE NOT EXISTS (SELECT 1 FROM closures WHERE product = 'daypass' AND date = ?4)
  AND (?18 = 1 OR (SELECT COALESCE(SUM(guests), 0) FROM bookings
                   WHERE product = 'daypass' AND date = ?4 AND status IN ('confirmed', 'arrived')) + ?8 <= ?19)`;

async function insertBooking(env, S, b, override) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = randomCode(), token = randomToken();
    const r = await env.DB.prepare(INSERT_SQL).bind(
      code, token, b.idem || null, b.date, b.adults, b.children, b.infants, b.guests, b.name, b.email || null,
      b.phone || null, b.heard || null, b.notes || null, b.channel, b.source || null, b.is_test, nowIso(),
      override ? 1 : 0, S.limit,
    ).run();
    if (r.meta.changes === 1) return { ...b, code, token, status: 'confirmed', id: r.meta.last_row_id };
    if (b.idem) {
      const prev = await env.DB.prepare('SELECT * FROM bookings WHERE idem = ?').bind(b.idem).first();
      if (prev) return { ...prev, repeat: true };
    }
    const clash = await env.DB.prepare('SELECT 1 FROM bookings WHERE code = ?').bind(code).first();
    if (!clash) return null;            // closed or full
  }
  return null;
}
async function placesLeft(env, S, date) {
  const r = await env.DB.prepare(`SELECT COALESCE(SUM(guests), 0) AS n FROM bookings
    WHERE product = 'daypass' AND date = ? AND status IN ('confirmed', 'arrived')`).bind(date).first();
  return Math.max(0, S.limit - r.n);
}

function readParty(body, S, desk) {
  const adults = int(body.adults, 0, 50), children = int(body.children, 0, 50), infants = int(body.infants, 0, 50);
  if (adults === null || children === null || infants === null) return { error: 'party' };
  if (adults < 1) return { error: 'need_adult' };
  const guests = adults + children + infants;
  if (!desk && guests > S.max) return { error: 'too_many', max: S.max };
  return { adults, children, infants, guests };
}

// ---------- guest API ----------
async function calendar(env, url) {
  const S = await settings(env);
  const { date: today } = jmParts();
  const from = DAY.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : today;
  const days = Math.min(62, Math.max(1, +url.searchParams.get('days') || 42));
  const to = addDays(from, days - 1);
  const [taken, closed] = await Promise.all([
    env.DB.prepare(`SELECT date, SUM(guests) AS n FROM bookings WHERE product = 'daypass' AND date BETWEEN ? AND ?
                    AND status IN ('confirmed', 'arrived') GROUP BY date`).bind(from, to).all(),
    env.DB.prepare(`SELECT date FROM closures WHERE product = 'daypass' AND date BETWEEN ? AND ?`).bind(from, to).all(),
  ]);
  const t = {}; for (const r of taken.results) t[r.date] = r.n;
  const c = new Set(closed.results.map(r => r.date));
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i), why = bookable(d, S, c.has(d));
    const left = Math.max(0, S.limit - (t[d] || 0));
    out.push({ date: d, open: !why && left > 0, left: why ? 0 : left, why: why || (left ? null : 'full') });
  }
  return json({ ok: true, today, max: S.max, adult: S.adult, child: S.child, sameDayUntil: S.sameDayUntil, days: out },
    200, { 'cache-control': 'no-store' });
}

async function book(env, request) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  if (body.website) return json({ ok: true, code: 'DP-OK' });              // honeypot: bots fill it, people don't see it
  if (env.TURNSTILE_SECRET) {
    const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: body.ts || '' }),
    }).then(r => r.json()).catch(() => ({}));
    if (!v.success) return bad('check');
  }
  const S = await settings(env);
  const date = clean(body.date, 10);
  const closed = await env.DB.prepare(`SELECT 1 FROM closures WHERE product = 'daypass' AND date = ?`).bind(date).first();
  const why = bookable(date, S, !!closed);
  if (why) return bad(why);
  const party = readParty(body, S, false); if (party.error) return bad(party.error, 400, party);
  const name = clean(body.name, 80), email = clean(body.email, 120).toLowerCase(), phone = clean(body.phone, 40);
  if (name.length < 2) return bad('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad('email');
  if (phone.replace(/\D/g, '').length < 7) return bad('phone');
  const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE email = ? AND created_at > ?`)
    .bind(email, new Date(Date.now() - 864e5).toISOString()).first();
  if (recent.n >= 5) return bad('too_many_today');
  const src = {}; for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) if (body[k]) src[k] = clean(body[k], 60);
  const b = {
    ...party, date, name, email, phone, channel: 'online',
    heard: HEARD.includes(body.heard) ? body.heard : null, notes: clean(body.notes, 500) || null,
    idem: clean(body.idem, 64) || null, source: Object.keys(src).length ? JSON.stringify(src) : null,
    is_test: /\btest\b/i.test(name) ? 1 : 0,
  };
  const saved = await insertBooking(env, S, b, false);
  if (!saved) {
    const left = await placesLeft(env, S, date);
    return bad(left ? 'not_enough' : 'full', 409, { left });
  }
  let emailed = true;
  if (!saved.repeat) {
    await log(env, saved.id, 'booked', 'guest', { guests: saved.guests });
    emailed = await sendBooking(env, saved, S, 'New Day Pass', {});
  }
  return json({ ok: true, emailed, code: saved.code, manage: manageLink(env, saved), date: saved.date, guests: guestsText(saved), due: totalDue(saved, S) });
}

async function findByToken(env, url, body) {
  const c = clean((body && body.c) || url.searchParams.get('c'), 12).toUpperCase();
  const t = clean((body && body.t) || url.searchParams.get('t'), 64);
  if (!c || !t) return null;
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE code = ?').bind(c).first();
  return b && b.token === t && !b.purged_at ? b : null;
}
function publicView(b, S) {
  return { code: b.code, date: b.date, pretty: prettyDate(b.date), name: b.name, guests: guestsText(b),
    adults: b.adults, children: b.children, infants: b.infants,
    due: totalDue(b, S), status: b.status, canChange: canChange(b, S), cancelMin: S.cancelMin };
}
async function getBooking(env, url) {
  const S = await settings(env); const b = await findByToken(env, url);
  return b ? json({ ok: true, booking: publicView(b, S) }) : bad('not_found', 404);
}
async function guestCancel(env, request, url) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  const S = await settings(env); const b = await findByToken(env, url, body);
  if (!b) return bad('not_found', 404);
  if (!canChange(b, S)) return bad('too_late');
  await env.DB.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_at = ?, cancelled_by = 'guest', updated_at = ? WHERE id = ?`)
    .bind(nowIso(), nowIso(), b.id).run();
  await log(env, b.id, 'cancelled', 'guest');
  const emailed = await sendBooking(env, b, S, 'Day Pass cancelled', { cancelled: 'By the guest' });
  return json({ ok: true, emailed });
}
async function guestMove(env, request, url) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  const S = await settings(env); const b = await findByToken(env, url, body);
  if (!b) return bad('not_found', 404);
  if (!canChange(b, S)) return bad('too_late');
  const date = clean(body.date, 10);
  if (date === b.date) return bad('same_date');
  const closed = await env.DB.prepare(`SELECT 1 FROM closures WHERE product = 'daypass' AND date = ?`).bind(date).first();
  const why = bookable(date, S, !!closed); if (why) return bad(why);
  // Same capacity rule as a new booking, counting everyone else on the new date.
  const r = await env.DB.prepare(`UPDATE bookings SET date = ?1, updated_at = ?2, reminder_at = NULL WHERE id = ?3
      AND NOT EXISTS (SELECT 1 FROM closures WHERE product = 'daypass' AND date = ?1)
      AND (SELECT COALESCE(SUM(guests), 0) FROM bookings WHERE product = 'daypass' AND date = ?1
           AND status IN ('confirmed', 'arrived') AND id != ?3) + ?4 <= ?5`)
    .bind(date, nowIso(), b.id, b.guests, S.limit).run();
  if (r.meta.changes !== 1) return bad('full', 409);
  await log(env, b.id, 'moved', 'guest', { from: b.date, to: date });
  const moved = { ...b, date };
  const emailed = await sendBooking(env, moved, S, 'Day Pass moved', { moved: 'Yes', previous_date: prettyDate(b.date) });
  return json({ ok: true, emailed, booking: publicView(moved, S) });
}

// ---------- desk: password -> signed cookie ----------
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// Sign-in cookie is signed with a key made from the desk password, so changing the password signs everyone out.
function sessionKey(env) { return 'fp-desk-v1|' + (env.DESK_PASSWORD || '') + '|' + (env.SESSION_SECRET || ''); }
async function deskOk(env, request) {
  if (!env.DESK_PASSWORD) return false;
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)fpdesk=([^;]+)/);
  if (!m) return false;
  const [exp, sig] = decodeURIComponent(m[1]).split('.');
  if (!exp || !sig || Date.now() > +exp) return false;
  return sig === await hmac(sessionKey(env), 'desk.' + exp);
}
async function deskLogin(env, request) {
  if (!env.DESK_PASSWORD) return bad('not_set_up', 503);
  const ip = request.headers.get('cf-connecting-ip') || 'x';
  const since = Date.now() - 15 * 60e3;
  const f = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_fail WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (f.n >= 8) return bad('wait', 429);
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  const given = await hmac(sessionKey(env), 'pw.' + String(body.password || ''));
  const real = await hmac(sessionKey(env), 'pw.' + env.DESK_PASSWORD);
  if (given !== real) {
    await env.DB.prepare('INSERT INTO login_fail (ip, at) VALUES (?, ?)').bind(ip, Date.now()).run();
    return bad('password', 401);
  }
  const exp = Date.now() + 14 * 864e5;                     // stays signed in for two weeks on that device
  const v = exp + '.' + await hmac(sessionKey(env), 'desk.' + exp);
  return json({ ok: true }, 200, { 'set-cookie': `fpdesk=${encodeURIComponent(v)}; Path=/; Max-Age=${14 * 86400}; HttpOnly; Secure; SameSite=Strict` });
}

async function deskApi(env, request, url, path) {
  const S = await settings(env);
  const method = request.method;
  const body = method === 'POST' ? await request.json().catch(() => ({})) : {};

  if (path === '/api/desk/day') {
    const date = DAY.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : jmParts().date;
    const [list, closed] = await Promise.all([
      env.DB.prepare(`SELECT * FROM bookings WHERE product = 'daypass' AND date = ? ORDER BY status = 'cancelled', created_at`).bind(date).all(),
      env.DB.prepare(`SELECT reason FROM closures WHERE product = 'daypass' AND date = ?`).bind(date).first(),
    ]);
    const live = list.results.filter(b => LIVE.includes(b.status));
    return json({ ok: true, date, pretty: prettyDate(date), limit: S.limit,
      booked: live.reduce((n, b) => n + b.guests, 0), arrived: list.results.filter(b => b.status === 'arrived').reduce((n, b) => n + b.guests, 0),
      closed: annualClosure(date) ? '24 December – 1 January' : (closed ? closed.reason || 'Closed' : null),
      bookings: list.results.map(b => ({ ...b, token: undefined, idem: undefined, guestsText: guestsText(b), due: totalDue(b, S) })) });
  }
  if (path === '/api/desk/search') {
    const q = clean(url.searchParams.get('q'), 60);
    if (q.length < 2) return json({ ok: true, results: [] });
    const like = '%' + q.replace(/[%_]/g, '') + '%';
    const r = await env.DB.prepare(`SELECT id, code, date, name, email, phone, guests, status FROM bookings
      WHERE product = 'daypass' AND purged_at IS NULL AND (code LIKE ?1 OR name LIKE ?1 OR email LIKE ?1 OR phone LIKE ?1)
      ORDER BY date DESC LIMIT 30`).bind(like).all();
    return json({ ok: true, results: r.results });
  }
  if (path === '/api/desk/status' && method === 'POST') {
    const status = ['confirmed', 'arrived', 'noshow', 'cancelled'].includes(body.status) ? body.status : null;
    const id = int(body.id, 1, 1e9); if (!status || !id) return bad('format');
    const b = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first(); if (!b) return bad('not_found', 404);
    if (status === 'confirmed' && b.status === 'cancelled') {             // un-cancel only if the day still has room
      const left = await placesLeft(env, S, b.date); if (left < b.guests && !body.override) return bad('full', 409, { left });
    }
    await env.DB.prepare(`UPDATE bookings SET status = ?, updated_at = ?, cancelled_at = CASE WHEN ? = 'cancelled' THEN ? ELSE cancelled_at END,
      cancelled_by = CASE WHEN ? = 'cancelled' THEN 'desk' ELSE cancelled_by END WHERE id = ?`)
      .bind(status, nowIso(), status, nowIso(), status, id).run();
    await log(env, id, 'status:' + status, 'desk');
    if (status === 'cancelled' && b.email && body.notify) await sendBooking(env, b, S, 'Day Pass cancelled', { cancelled: 'By the front desk' });
    return json({ ok: true });
  }
  if (path === '/api/desk/add' && method === 'POST') {
    const date = clean(body.date, 10); if (!DAY.test(date)) return bad('date');
    const party = readParty(body, S, true); if (party.error) return bad(party.error);
    const name = clean(body.name, 80); if (name.length < 2) return bad('name');
    const email = clean(body.email, 120).toLowerCase();
    const b = { ...party, date, name, email: email || null, phone: clean(body.phone, 40) || null, heard: HEARD.includes(body.heard) ? body.heard : null,
      notes: clean(body.notes, 500) || null, channel: 'desk', source: null, is_test: /\btest\b/i.test(name) ? 1 : 0, idem: clean(body.idem, 64) || null };
    const saved = await insertBooking(env, S, b, !!body.override);
    if (!saved) { const left = await placesLeft(env, S, date); return bad(left ? 'not_enough' : 'full', 409, { left }); }
    if (!saved.repeat) {
      await log(env, saved.id, 'booked', 'desk', { guests: saved.guests, override: !!body.override });
      if (saved.email && body.notify) await sendBooking(env, saved, S, 'New Day Pass', {});
    }
    return json({ ok: true, code: saved.code });
  }
  if (path === '/api/desk/closures') {
    if (method === 'POST') {
      const date = clean(body.date, 10); if (!DAY.test(date)) return bad('date');
      if (body.remove) await env.DB.prepare(`DELETE FROM closures WHERE product = 'daypass' AND date = ?`).bind(date).run();
      else await env.DB.prepare(`INSERT OR REPLACE INTO closures (product, date, reason, added_at) VALUES ('daypass', ?, ?, ?)`)
        .bind(date, clean(body.reason, 80) || 'Closed', nowIso()).run();
      await log(env, null, body.remove ? 'reopened' : 'closed', 'desk', { date });
    }
    const r = await env.DB.prepare(`SELECT c.date, c.reason, (SELECT COALESCE(SUM(guests),0) FROM bookings b WHERE b.product = 'daypass'
      AND b.date = c.date AND b.status IN ('confirmed','arrived')) AS booked FROM closures c WHERE c.product = 'daypass' AND c.date >= ? ORDER BY c.date`)
      .bind(jmParts().date).all();
    return json({ ok: true, closures: r.results });
  }
  if (path === '/api/desk/settings') {
    if (method === 'POST') {
      const lim = int(body.limit, 1, 200), max = int(body.max, 1, 50);
      if (!lim || !max) return bad('format');
      await env.DB.batch([
        env.DB.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('daypass_limit', ?)`).bind(String(lim)),
        env.DB.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('daypass_max', ?)`).bind(String(max)),
      ]);
      await log(env, null, 'settings', 'desk', { limit: lim, max });
    }
    return json({ ok: true, settings: await settings(env) });
  }
  if (path === '/api/desk/export') {
    const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : jmParts().date.slice(0, 7);
    const r = await env.DB.prepare(`SELECT code, date, adults, children, infants, guests, status, channel, heard, source, is_test, created_at
      FROM bookings WHERE product = 'daypass' AND substr(date, 1, 7) = ? ORDER BY date, created_at`).bind(month).all();
    const cols = ['code', 'date', 'adults', 'children', 'infants', 'guests', 'status', 'channel', 'heard', 'source', 'is_test', 'created_at'];
    const csv = [cols.join(',')].concat(r.results.map(x => cols.map(c => '"' + String(x[c] == null ? '' : x[c]).replace(/"/g, '""') + '"').join(','))).join('\n');
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="daypass-${month}.csv"` } });
  }
  if (path === '/api/desk/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': 'fpdesk=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });
  }
  return bad('not_found', 404);
}

// ---------- scheduled jobs ----------
async function reminders(env) {
  const S = await settings(env);
  const tomorrow = addDays(jmParts().date, 1);
  const r = await env.DB.prepare(`SELECT * FROM bookings WHERE product = 'daypass' AND date = ? AND status = 'confirmed'
    AND reminder_at IS NULL AND email IS NOT NULL AND purged_at IS NULL`).bind(tomorrow).all();
  for (const b of r.results) {
    const sent = await formspark(env, env.FS_REMINDER, 'Day Pass reminder: ' + b.name, { update: 'See you tomorrow at Negril FootePrints Hotel', ...mailFields(env, b, S), reminder: 'Yes' }, b.id);
    if (sent) await env.DB.prepare('UPDATE bookings SET reminder_at = ? WHERE id = ?').bind(nowIso(), b.id).run();
  }
}
async function morningList(env) {
  const S = await settings(env); const today = jmParts().date;
  const r = await env.DB.prepare(`SELECT * FROM bookings WHERE product = 'daypass' AND date = ? AND status = 'confirmed' ORDER BY name`).bind(today).all();
  const people = r.results.reduce((n, b) => n + b.guests, 0);
  const lines = r.results.map(b => `${b.name} · ${guestsText(b)} · ${totalDue(b, S) ? money(totalDue(b, S)) + ' to pay' : 'free'} · ${b.code}${b.notes ? ' · ' + b.notes : ''}`);
  await formspark(env, env.FS_SUMMARY, `Day Pass today: ${people} ${people === 1 ? 'person' : 'people'}`, {
    date: prettyDate(today), people: `${people} of ${S.limit}`, bookings: r.results.length,
    list: lines.length ? lines.join('\n') : 'No Day Pass bookings today.', desk: (env.PUBLIC_URL || '') + '/desk/',
  });
}
async function purge(env) {
  const cutoff = addDays(jmParts().date, -366);
  await env.DB.prepare(`UPDATE bookings SET name = 'Guest', email = NULL, phone = NULL, notes = NULL, token = 'x', purged_at = ?
    WHERE date < ? AND purged_at IS NULL`).bind(nowIso(), cutoff).run();
  await env.DB.prepare('DELETE FROM login_fail WHERE at < ?').bind(Date.now() - 864e5).run();
}

// ---------- router ----------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      if (p === '/api/daypass/calendar') return await calendar(env, url);
      if (p === '/api/daypass/book' && request.method === 'POST') return await book(env, request);
      if (p === '/api/booking') return await getBooking(env, url);
      if (p === '/api/booking/cancel' && request.method === 'POST') return await guestCancel(env, request, url);
      if (p === '/api/booking/move' && request.method === 'POST') return await guestMove(env, request, url);
      if (p === '/api/desk/login' && request.method === 'POST') return await deskLogin(env, request);
      if (p.startsWith('/api/desk/')) {
        if (!(await deskOk(env, request))) return bad('signin', 401);
        return await deskApi(env, request, url, p);
      }
      if (p.startsWith('/api/')) return bad('not_found', 404);
    } catch (e) {
      console.log('error', p, e && e.stack);
      return bad('server', 500);
    }
    if (p === '/' || p === '') return Response.redirect(url.origin + '/daypass/' + url.search, 302);
    const res = await env.ASSETS.fetch(request);
    const h = new Headers(res.headers);
    h.set('x-robots-tag', 'noindex');                     // booking pages stay out of search
    if (p.startsWith('/desk') || p.startsWith('/manage')) h.set('cache-control', 'no-store');
    return new Response(res.body, { status: res.status, headers: h });
  },
  async scheduled(event, env, ctx) {
    if (event.cron === '0 23 * * *') ctx.waitUntil(reminders(env));
    else if (event.cron === '0 12 * * *') ctx.waitUntil(morningList(env));
    else if (event.cron === '0 9 1 * *') ctx.waitUntil(purge(env));
  },
};
