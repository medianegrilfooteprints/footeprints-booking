// FootePrints booking service: Day Pass, tables at Gatsby's and the FootePrints Online Desk.
// One Worker in the hotel's Cloudflare account, with a D1 database (binding DB) and the pages in /public.
//
// Guest:  /daypass/          booking page        -> POST /api/daypass/book
//         /table/            table at Gatsby's    -> GET /api/table/calendar, /day, POST /api/table/book, /group (6 or more)
//         /spa/              Audrey's Spa         -> GET /api/spa/menu, /calendar, /day, POST /api/spa/book, /request (a treatment for two)
//         /manage/?c=&t=     the guest's booking  -> GET /api/booking, POST /api/booking/cancel, /move
// Desk:   /desk/             FootePrints Online Desk (password in the secret DESK_PASSWORD)
// Hooks:  /api/form/<form id>             requests from the website forms (Formspark webhook)
//         /api/hook/<hook_secret>/<kind>  anything else that adds requests, kind = unfinished, rooms, celebrations, retreats, spa, group
// Emails: Formspark forms (vars FS_BOOKING, FS_REMINDER, FS_TABLE, FS_SUMMARY, FS_SPA). Formspark emails the guest
//         (autoresponder, templates in emails/) and notifies the hotel inbox.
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
// Guests can book until the end of the sixth month from now, so every month on the calendar is complete.
const MONTHS_AHEAD = 6;
const lastDay = (today = jmParts().date) => new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) + MONTHS_AHEAD, 0)).toISOString().slice(0, 10);
function prettyDate(date) {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function annualClosure(date) {           // 24 December – 1 January, every year
  const m = date.slice(5, 7), d = +date.slice(8, 10);
  return (m === '12' && d >= 24) || (m === '01' && d === 1);
}
function clean(s, max = 200) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
function int(v, lo, hi) { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; }
function randomCode(prefix) {
  const b = crypto.getRandomValues(new Uint8Array(5)); let s = prefix;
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
    table: {
      limit: +s.table_limit || 20, slotLimit: +s.table_slot_limit || 20, max: +s.table_max || 5, first: s.table_first || '18:00', last: s.table_last || '21:00', step: +s.table_step || 30,
      lead: +s.table_lead_min || 60, cancelMin: +s.table_cancel_min || 120, stay: +s.table_stay_min || 120,
      plan: JSON.parse(s.table_plan || '[]'), planLive: s.table_plan_live === '1',
    },
    roomFee: s.room_service_fee ? +s.room_service_fee : 20,             // per room service order; Karina, 10 Dec 2026: “I think $20”, to confirm
    spaRooms: +s.spa_rooms || 1,                                          // treatments at the same time
    // Website guests at Audrey's Spa: how many hours ahead they can book, and until how many hours before they can change or cancel.
    // Both are PROVISIONAL (set by the chat, 17 Dec 2026), to confirm with the hotel; changed on the desk, Spa -> Online booking rules.
    spa: { lead: hoursOr(s.spa_lead_hours, 2), cancel: hoursOr(s.spa_cancel_hours, 2) },
  };
}
function hoursOr(v, d) { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? n : d; }
function totalDue(b, S) { return b.adults * S.adult + b.children * S.child; }

// Can a guest (not the desk) still book this date?
function bookable(date, S, closed) {
  const { date: today, hm } = jmParts();
  if (!DAY.test(date)) return 'date';
  if (date < today) return 'past';
  if (date === today && hm >= S.sameDayUntil) return 'too_late';
  if (date > lastDay()) return 'too_far';
  if (annualClosure(date) || closed) return 'closed';
  return null;
}
// Guest may cancel or move until cancelMin minutes before 9 AM on the day (Day Pass) or before the table's time.
function canChange(b, S) {
  if (b.product === 'table') return b.status === 'confirmed' && Date.now() < slotTime(b.date, b.slot) - S.table.cancelMin * 60e3;
  if (b.product === 'spa') return b.status === 'confirmed' && Date.now() < slotTime(b.date, b.slot) - S.spa.cancel * 36e5;
  const cut = Date.parse(b.date + 'T09:00:00Z') - JM - S.cancelMin * 60e3;
  return b.status === 'confirmed' && Date.now() < cut;
}
async function log(env, booking, action, who, detail) {
  await env.DB.prepare('INSERT INTO log (at, booking, action, who, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(nowIso(), booking, action, who, detail ? JSON.stringify(detail) : null).run();
}

// ---------- emails through Formspark ----------
// Returns true when Formspark accepted it. A failure never breaks a booking: it is written to the log table.
async function formspark(env, formId, subject, data, booking, from = 'Day Pass booking') {
  let why = 'no form id';
  if (formId) {
    try {
      const r = await fetch('https://submit-form.com/' + formId, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ ...data, _email: { subject, from, template: { title: subject } } }),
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
const deskUrl = env => env.DESK_URL ? env.DESK_URL + '/' : (env.PUBLIC_URL || '') + '/desk/';   // DESK_URL = the desk's own address, once it has one
function manageLink(env, b) { return (env.PUBLIC_URL || '') + '/manage/?c=' + b.code + '&t=' + b.token; }
function mailFields(env, b, S) {
  const due = totalDue(b, S);
  return {
    booking: b.code, name: b.name, first_name: b.name.split(/\s+/)[0], email: b.email, phone: b.phone || '',
    date: prettyDate(b.date).replace(/ (\d+), (\d{4})$/, '\u00a0$1,\u00a0$2'), hours: '7 AM – 10 PM',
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
    const code = randomCode('DP-'), token = randomToken();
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
  return json({ ok: true, today, last: lastDay(), max: S.max, adult: S.adult, child: S.child, sameDayUntil: S.sameDayUntil, days: out },
    200, { 'cache-control': 'no-store' });
}

async function humanOk(env, body) {                      // Turnstile, when its secret is set
  if (!env.TURNSTILE_SECRET) return true;
  const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: body.ts || '' }),
  }).then(r => r.json()).catch(() => ({}));
  return !!v.success;
}
async function book(env, request) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  if (body.website) return json({ ok: true, code: 'DP-OK' });              // honeypot: bots fill it, people don't see it
  if (!await humanOk(env, body)) return bad('check');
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
  if (b.product === 'spa') { const x = spaExtra(b); return { product: 'spa', code: b.code, date: b.date, slot: b.slot, time: to12(b.slot), until: x.end ? to12(x.end) : '', name: b.name, treatment: x.title || SPA,
    addons: spaAdds(x), min: x.min, price: x.price, due: x.total, status: b.status, canChange: canChange(b, S), cancelHours: S.spa.cancel }; }
  if (b.product === 'table') return { product: 'table', code: b.code, date: b.date, slot: b.slot, time: to12(b.slot), name: b.name, guests: guestsWord(b.guests), people: b.guests,
    venue: b.venue, area: areaText(b.area), table: b.table_no, status: b.status, canChange: canChange(b, S), cancelMin: S.table.cancelMin };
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
  if (b.product === 'spa') await env.DB.prepare('DELETE FROM spa_busy WHERE booking_id = ?').bind(b.id).run();   // the time is free again for everyone
  await log(env, b.id, 'cancelled', 'guest');
  const gone = { cancelled: 'By the guest' };
  const emailed = b.product === 'spa' ? await sendSpa(env, b, 'Spa booking cancelled', gone) : b.product === 'table' ? await sendTable(env, b, 'Table cancelled', gone) : await sendBooking(env, b, S, 'Day Pass cancelled', gone);
  return json({ ok: true, emailed });
}
async function guestMove(env, request, url) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  const S = await settings(env); const b = await findByToken(env, url, body);
  if (!b) return bad('not_found', 404);
  if (!canChange(b, S)) return bad('too_late');
  if (b.product === 'table') return moveTable(env, S, b, body);
  if (b.product === 'spa') return moveSpa(env, S, b, body);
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

// ---------- tables at Gatsby's ----------
const GATSBYS = 'Gatsby’s Restaurant';
const OCCASIONS = ['Birthday', 'Anniversary', 'Honeymoon', 'Proposal', 'Just dinner', 'Other'];
const toMin = hm => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
const toHm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const to12 = hm => { const h = +hm.slice(0, 2), m = hm.slice(3, 5); return (h % 12 || 12) + (m !== '00' ? ':' + m : '') + (h < 12 ? ' AM' : ' PM'); };
const guestsWord = n => n + (n === 1 ? ' guest' : ' guests');
const areaText = a => (a === 'inside' ? 'Inside' : a === 'outside' ? 'Outside' : '');
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

// What kind of evening a date is: a rule for that date, a rule for the weekday, or Gatsby's as usual.
async function eveningRules(env) {
  const { results } = await env.DB.prepare('SELECT * FROM evenings').all();
  const m = {}; for (const r of results) m[r.key] = r; return m;
}
function evening(rules, date, T) {
  const r = rules[date] || rules['dow' + new Date(date + 'T12:00:00Z').getUTCDay()];
  const first = (r && r.first) || T.first, last = (r && r.last) || T.last, slots = [];
  for (let m = toMin(first); m <= toMin(last); m += T.step) slots.push(toHm(m));
  // extra: what a special dinner adds. theme (the picture), price (US$ per person), menu, places (the guest chooses where to sit),
  // caps { first, hour }: guests in the first half hour, then guests per hour, as the kitchen asked.
  const x = r && r.extra ? JSON.parse(r.extra) : {}, hours = x.caps ? Math.ceil((slots.length - 1) / 2) : 0;
  return { venue: x.places ? x.places.join(' or ') : r ? r.venue : GATSBYS, title: r ? r.title : null, note: r ? r.note : null,
    cap: (r && r.cap) || (x.caps ? x.caps.first + hours * x.caps.hour : T.limit), slots, theme: x.theme || null, price: x.price || null, menu: x.menu || null, places: x.places || null, caps: x.caps || null,
    areas: !x.places && (!r || r.venue === GATSBYS), event: !!rules[date] };   // event: a rule for this one date                  // inside / outside is a choice at Gatsby's only
}
// Which arrival times share one limit: each time on its own, or the kitchen's first half hour and then hour by hour.
function slotGroup(e, slot, T) {
  if (!e.caps) return { slots: [slot], max: T.slotLimit };
  const i = e.slots.map(s => s.t || s).indexOf(slot), all = e.slots.map(s => s.t || s); if (i < 1) return { slots: [slot], max: e.caps.first };
  const from = 1 + 2 * Math.floor((i - 1) / 2); return { slots: all.slice(from, from + 2), max: e.caps.hour };
}
function tableDateWhy(date, T, closed) {
  const today = jmParts().date;
  if (!DAY.test(date)) return 'date';
  if (date < today) return 'past';
  if (date > lastDay()) return 'too_far';
  return closed ? 'closed' : null;
}
const slotTime = (date, slot) => Date.parse(date + 'T' + slot + ':00Z') - JM;      // Jamaica time -> ms
const slotOpen = (date, slot, T) => Date.now() < slotTime(date, slot) - T.lead * 60e3;

async function tableDay(env, S, date, ignoreId) {
  const T = S.table;
  const [rules, taken, closed] = await Promise.all([
    eveningRules(env),
    env.DB.prepare(`SELECT slot, table_no, guests FROM bookings WHERE product = 'table' AND date = ? AND status IN ('confirmed', 'arrived') AND id != ?`).bind(date, ignoreId || 0).all(),
    env.DB.prepare(`SELECT reason FROM closures WHERE product = 'table' AND date = ?`).bind(date).first(),
  ]);
  const e = evening(rules, date, T), why = tableDateWhy(date, T, !!closed);
  const total = taken.results.reduce((n, b) => n + b.guests, 0), at = {};
  for (const b of taken.results) at[b.slot] = (at[b.slot] || 0) + b.guests;
  const slots = e.slots.map(t => {
    const g = slotGroup(e, t, T), left = Math.max(0, Math.min(e.cap - total, g.max - g.slots.reduce((n, x) => n + (at[x] || 0), 0)));
    return { t, label: to12(t), left, open: !why && left > 0 && slotOpen(date, t, T) };
  });
  return { ...e, date, why, closed: closed ? closed.reason || 'Closed' : null, booked: total, slots,
    busy: taken.results.filter(b => b.table_no).map(b => ({ table: b.table_no, slot: b.slot })) };
}
async function tableCalendar(env, url) {
  const S = await settings(env), T = S.table, today = jmParts().date;
  const from = DAY.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : today;
  const days = Math.min(62, Math.max(1, +url.searchParams.get('days') || 42)), to = addDays(from, days - 1);
  const [rules, taken, closed] = await Promise.all([
    eveningRules(env),
    env.DB.prepare(`SELECT date, SUM(guests) AS n FROM bookings WHERE product = 'table' AND date BETWEEN ? AND ? AND status IN ('confirmed', 'arrived') GROUP BY date`).bind(from, to).all(),
    env.DB.prepare(`SELECT date FROM closures WHERE product = 'table' AND date BETWEEN ? AND ?`).bind(from, to).all(),
  ]);
  const n = {}; for (const r of taken.results) n[r.date] = r.n;
  const c = new Set(closed.results.map(r => r.date)), out = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i), e = evening(rules, d, T), left = Math.max(0, e.cap - (n[d] || 0));
    let why = tableDateWhy(d, T, c.has(d));
    if (!why && !e.slots.some(t => slotOpen(d, t, T))) why = 'too_late';
    // A special dinner that isn't booked online (its date is closed) still shows on the calendar, with its name.
    out.push({ date: d, open: !why && left > 0, left: why ? 0 : left, special: e.title || undefined, theme: e.theme || undefined, event: why === 'closed' && e.event ? true : undefined });
  }
  return json({ ok: true, today, last: lastDay(), max: T.max, cancelMin: T.cancelMin, days: out });
}
async function tableSlots(env, url) {
  const date = url.searchParams.get('date') || ''; if (!DAY.test(date)) return bad('date');
  const S = await settings(env), d = await tableDay(env, S, date);
  const plan = S.table.planLive && d.areas ? S.table.plan : [];
  return json({ ok: true, date, why: d.why, event: d.why === 'closed' && d.event, venue: d.venue, title: d.title, note: d.note, theme: d.theme, price: d.price, menu: d.menu, places: d.places, areas: d.areas, slots: d.slots,
    plan, busy: plan.length ? d.busy : [], stay: S.table.stay });
}

// The same idea as the Day Pass: one statement checks closed day, evening, time and table, then inserts.
const FREE_TABLE = `(?T IS NULL OR NOT EXISTS (SELECT 1 FROM bookings t WHERE t.product = 'table' AND t.date = ?D AND t.table_no = ?T AND t.id != ?I
    AND t.status IN ('confirmed', 'arrived')
    AND ABS(CAST(substr(t.slot, 1, 2) AS INTEGER) * 60 + CAST(substr(t.slot, 4, 2) AS INTEGER) - ?M) < ?S))`;
const put = (sql, map) => sql.replace(/\?([A-Z])\b/g, (x, k) => map[k] || x);
const TABLE_SQL = `
INSERT OR IGNORE INTO bookings
  (code, token, idem, product, date, slot, adults, guests, name, email, phone, heard, notes, status, channel, source, is_test, created_at, venue, area, table_no, occasion)
SELECT ?1, ?2, ?3, 'table', ?4, ?5, ?6, ?6, ?7, ?8, ?9, ?10, ?11, 'confirmed', ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19
WHERE ?20 = 1 OR (NOT EXISTS (SELECT 1 FROM closures WHERE product = 'table' AND date = ?4)
  AND (SELECT COALESCE(SUM(guests), 0) FROM bookings WHERE product = 'table' AND date = ?4 AND status IN ('confirmed', 'arrived')) + ?6 <= ?21
  AND (SELECT COALESCE(SUM(guests), 0) FROM bookings WHERE product = 'table' AND date = ?4 AND instr(?25, slot) > 0 AND status IN ('confirmed', 'arrived')) + ?6 <= ?22
  AND ${put(FREE_TABLE, { T: '?18', D: '?4', I: '0', M: '?23', S: '?24' })})`;

async function insertTable(env, S, b, day, override) {
  const g = slotGroup(day, b.slot, S.table);
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = randomCode('GT-'), token = randomToken();
    const r = await env.DB.prepare(TABLE_SQL).bind(code, token, b.idem || null, b.date, b.slot, b.guests, b.name, b.email || null, b.phone || null,
      b.heard || null, b.notes || null, b.channel, b.source || null, b.is_test, nowIso(), b.venue, b.area || null, b.table_no || null, b.occasion || null,
      override ? 1 : 0, day.cap, g.max, toMin(b.slot), S.table.stay, g.slots.join(',')).run();
    if (r.meta.changes === 1) return { ...b, product: 'table', adults: b.guests, children: 0, infants: 0, code, token, status: 'confirmed', id: r.meta.last_row_id };
    if (b.idem) {
      const prev = await env.DB.prepare('SELECT * FROM bookings WHERE idem = ?').bind(b.idem).first();
      if (prev) return { ...prev, repeat: true };
    }
    if (!await env.DB.prepare('SELECT 1 FROM bookings WHERE code = ?').bind(code).first()) return null;
  }
  return null;
}
async function whyNoTable(env, S, b) {
  const d = await tableDay(env, S, b.date, b.id);
  if (d.why) return bad(d.why, 409);
  const s = d.slots.find(x => x.t === b.slot);
  if (b.table_no && s && s.left >= b.guests) return bad('table_taken', 409);
  return bad(d.cap - d.booked < b.guests ? 'evening_full' : 'slot_full', 409, { left: s ? s.left : 0 });
}

function readGuest(body) {
  const name = clean(body.name, 80), email = clean(body.email, 120).toLowerCase(), phone = clean(body.phone, 40);
  if (name.length < 2) return { error: 'name' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: 'email' };
  if (phone.replace(/\D/g, '').length < 7) return { error: 'phone' };
  return { name, email, phone, is_test: /\btest\b/i.test(name) ? 1 : 0 };
}
function readSource(body) {
  const src = {}; for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) if (body[k]) src[k] = clean(body[k], 60);
  return Object.keys(src).length ? JSON.stringify(src) : null;
}
async function bookTable(env, request) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  if (body.website) return json({ ok: true, code: 'GT-OK' });
  if (!await humanOk(env, body)) return bad('check');
  const S = await settings(env), T = S.table;
  const date = clean(body.date, 10), slot = clean(body.slot, 5);
  if (!DAY.test(date)) return bad('date');
  const guests = int(body.guests, 1, 60); if (!guests) return bad('party');
  if (guests > T.max) return bad('group');
  const d = await tableDay(env, S, date); if (d.why) return bad(d.why);
  if (!d.slots.some(s => s.t === slot)) return bad('slot');
  if (!slotOpen(date, slot, T)) return bad('too_late');
  const g = readGuest(body); if (g.error) return bad(g.error);
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE email = ? AND created_at > ?').bind(g.email, new Date(Date.now() - 864e5).toISOString()).first();
  if (recent.n >= 5) return bad('too_many_today');
  let area = d.areas && ['inside', 'outside'].includes(body.area) ? body.area : null, table_no = null;
  if (body.table && T.planLive && d.areas) {
    const t = T.plan.find(x => x.id === body.table); if (!t) return bad('table_taken');
    if (t.seats < guests) return bad('table_small');
    table_no = t.id; area = t.area;
  }
  const b = { ...g, date, slot, guests, venue: d.places && d.places.includes(body.place) ? body.place : d.venue, area, table_no, channel: 'online', source: readSource(body), idem: clean(body.idem, 64) || null,
    heard: HEARD.includes(body.heard) ? body.heard : null, occasion: OCCASIONS.includes(body.occasion) ? body.occasion : null, notes: clean(body.notes, 500) || null };
  const saved = await insertTable(env, S, b, d, false);
  if (!saved) return whyNoTable(env, S, b);
  let emailed = true;
  if (!saved.repeat) {
    await log(env, saved.id, 'booked', 'guest', { guests });
    emailed = await sendTable(env, saved, 'New table', {});
  }
  return json({ ok: true, emailed, code: saved.code, manage: manageLink(env, saved), date: saved.date, time: to12(saved.slot), guests: guestsWord(saved.guests),
    venue: saved.venue, area: areaText(saved.area), table: saved.table_no });
}

const priceText = x => (x.menu ? x.menu.title + ', ' : '') + '$' + x.price + ' per person, plus 10% tax and 15% service charge';
// One email about a table. extra: { moved, previous } | { cancelled } | { reminder } | {}
async function sendTable(env, b, subject, extra) {
  const r = (await eveningRules(env))[b.date], x = r && r.extra ? JSON.parse(r.extra) : {};      // a special dinner: its name, and the price when there is one
  const when = prettyDate(b.date) + ', ' + to12(b.slot);
  return formspark(env, env.FS_TABLE, `${subject}: ${b.name}, ${when}, ${guestsWord(b.guests)}`, {
    update: extra.cancelled ? 'Your table is cancelled' : extra.reminder ? 'See you tomorrow at ' + to12(b.slot) : (extra.moved ? 'Your table has a new time: ' : 'Your table is booked: ') + when,
    booking: b.code, name: b.name, first_name: b.name.split(/\s+/)[0], email: b.email, phone: b.phone || '',
    date: prettyDate(b.date).replace(/ (\d+), (\d{4})$/, ' $1, $2'), time: to12(b.slot).replace(' ', ' '), guests: guestsWord(b.guests), where: b.venue,
    ...(b.area ? { seating: areaText(b.area) } : {}), ...(b.table_no ? { table: b.table_no } : {}), ...(b.venue === GATSBYS ? { gatsbys: 'Yes' } : {}),
    ...(r ? { evening: r.title } : {}), ...(x.price ? { menu: priceText(x) } : {}),
    occasion: b.occasion || '', notes: b.notes || '', heard: b.heard || '', manage: manageLink(env, b), book_again: (env.PUBLIC_URL || '') + '/table/', ...extra,
  }, b.id, 'Table booking');
}

async function moveTable(env, S, b, body) {
  const T = S.table, date = clean(body.date, 10), slot = clean(body.slot, 5);
  if (!DAY.test(date) || !HM.test(slot)) return bad('slot');
  if (date === b.date && slot === b.slot) return bad('same_date');
  const d = await tableDay(env, S, date, b.id); if (d.why) return bad(d.why);
  if (!d.slots.some(s => s.t === slot)) return bad('slot');
  if (!slotOpen(date, slot, T)) return bad('too_late_slot');
  const area = d.areas ? b.area : null, g = slotGroup(d, slot, T), venue = d.places && d.places.includes(b.venue) ? b.venue : d.venue;
  // The table itself is chosen again by the desk after a move.
  const r = await env.DB.prepare(`UPDATE bookings SET date = ?1, slot = ?2, venue = ?3, area = ?4, table_no = NULL, updated_at = ?5, reminder_at = NULL
    WHERE id = ?6 AND status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM closures WHERE product = 'table' AND date = ?1)
      AND (SELECT COALESCE(SUM(guests), 0) FROM bookings WHERE product = 'table' AND date = ?1 AND status IN ('confirmed', 'arrived') AND id != ?6) + ?7 <= ?8
      AND (SELECT COALESCE(SUM(guests), 0) FROM bookings WHERE product = 'table' AND date = ?1 AND instr(?10, slot) > 0 AND status IN ('confirmed', 'arrived') AND id != ?6) + ?7 <= ?9`)
    .bind(date, slot, venue, area, nowIso(), b.id, b.guests, d.cap, g.max, g.slots.join(',')).run();
  if (r.meta.changes !== 1) return whyNoTable(env, S, { ...b, date, slot, table_no: null });
  await log(env, b.id, 'moved', 'guest', { from: b.date + ' ' + b.slot, to: date + ' ' + slot });
  const moved = { ...b, date, slot, venue, area, table_no: null };
  const emailed = await sendTable(env, moved, 'Table moved', { moved: 'Yes', previous: prettyDate(b.date) + ', ' + to12(b.slot) });
  return json({ ok: true, emailed, booking: publicView(moved, S) });
}

// ---------- requests: website forms (Formspark webhook), group tables, phone and WhatsApp ----------
// unfinished = a room booking the guest left on the website; waitlist = a table for a special evening that isn't open for booking yet
const KINDS = ['unfinished', 'rooms', 'celebrations', 'retreats', 'spa', 'group', 'waitlist'];
const REQ_STATUS = ['new', 'replied', 'held', 'confirmed', 'declined', 'quiet', 'closed'];
function readFields(data) {                              // the forms use readable field names: find the useful ones
  const low = {}; for (const k of Object.keys(data)) low[k.toLowerCase()] = data[k];
  const pick = (...keys) => { for (const k of keys) { const v = clean(low[k], 160); if (v && v !== '-' && v !== 'Not set') return v; } return null; };
  const inn = pick('check-in'), outt = pick('check-out'), time = pick('time', 'time window');
  let when = inn ? inn + (outt ? ' – ' + outt : '') : pick('preferred date', 'date', 'dates', 'when');
  if (when && time) when += ', ' + time;
  const org = pick('company', 'brand / community'), about = pick('room', 'treatments', 'celebrating', 'trip', 'event', 'occasion');
  return { name: (pick('name', 'full name') || 'No name given').slice(0, 80), email: (pick('email') || '').toLowerCase() || null, phone: pick('phone / whatsapp', 'phone', 'whatsapp'),
    when_text: when, about: [org, about].filter(Boolean).join(' · ') || null, guests: pick('guests', 'group size', 'guest') };
}
async function addRequest(env, kind, data, o) {
  const f = readFields(data), small = {};
  for (const k of Object.keys(data).slice(0, 40)) if (k[0] !== '_' && k !== 'botcheck') small[clean(k, 60)] = clean(typeof data[k] === 'object' ? JSON.stringify(data[k]) : data[k], 1500);
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO requests (ext, kind, name, email, phone, about, when_text, guests, data, channel, is_test, received_at, status, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(o.ext || null, kind, f.name, f.email, f.phone, f.about, f.when_text, f.guests, JSON.stringify(small),
    o.channel || 'website', /\btest\b/i.test(f.name) ? 1 : 0, o.received || nowIso(), REQ_STATUS.includes(o.status) ? o.status : 'new', o.note || null).run();
  if (r.meta.changes !== 1) return null;                 // already here: a retry
  const id = r.meta.last_row_id;
  await env.DB.prepare('INSERT INTO request_log (request, at, who, action) VALUES (?, ?, ?, ?)').bind(id, o.received || nowIso(), o.who || 'website', 'received').run();
  return id;
}
// The website's own request forms. Formspark sends each new submission here (form -> Settings -> Webhook).
// The form ids are public, as they are in the website's code, so this address is as open as the form itself:
// it can only add a request to the desk, never read one, and a daily cap stops a flood (Formspark tries again later).
const FORMS = { QnrpYdX5T: 'rooms', Whc6lvhsR: 'spa', E6NtwKNUZ: 'celebrations', x7wi7hKie: 'retreats', mMM7Kjbpw: 'retreats', ruYyzSOmH: 'group' };
async function formHook(env, request, path) {            // /api/form/<form id>
  const kind = FORMS[path.split('/')[3]], ext = request.headers.get('formspark-submission-id') || '';
  if (!kind || !/^[\w-]{6,80}$/.test(ext)) return bad('not_found', 404);
  const raw = await request.text(); if (raw.length > 60000) return bad('too_big', 413);
  let data; try { data = JSON.parse(raw); } catch (e) { return bad('format'); }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length) return bad('format');
  const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM requests WHERE channel = 'website' AND received_at > ?`).bind(new Date(Date.now() - 864e5).toISOString()).first();
  if (n.n >= 200) return bad('busy', 429);
  await addRequest(env, kind, data, { ext });
  return json({ ok: true });
}
async function hook(env, request, path) {                // /api/hook/<secret>/<kind>, for anything that isn't a public form
  const [, , , secret, kind] = path.split('/');
  const real = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'hook_secret'`).first();
  if (!real || real.value.length < 30 || secret !== real.value || !(KINDS.includes(kind) || kind === 'booking')) return bad('not_found', 404);
  const raw = await request.text(); if (raw.length > 60000) return bad('too_big', 413);
  let data; try { data = JSON.parse(raw); } catch (e) { return bad('format'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('format');
  if (kind === 'booking') return importBooking(env, data);
  const t = Date.parse(data._received || '');            // an older request keeps its own date
  const id = await addRequest(env, kind, data, { ext: clean(request.headers.get('formspark-submission-id'), 80) || null,
    ...(Number.isFinite(t) && t < Date.now() ? { received: new Date(t).toISOString(), channel: 'import', status: data._status, note: clean(data._note, 300) } : {}) });
  return json({ ok: true, added: !!id });
}
// A booking made in Ticket Tailor or Eat App, copied here so the desk sees everyone. Safe to run again: the old system's
// number is the key. The guest gets no email from us (no confirmation, no reminder), because the old system writes to them.
const OLD = { tickettailor: 'Ticket Tailor', eatapp: 'Eat App' };
async function importBooking(env, d) {
  const ref = clean(d.ref, 60), from = OLD[d.from] ? d.from : null, product = from === 'eatapp' ? 'table' : 'daypass', date = clean(d.date, 10), slot = clean(d.slot, 5);
  const adults = int(d.adults, 0, 100), children = int(d.children || 0, 0, 100), infants = int(d.infants || 0, 0, 100), name = clean(d.name, 80), t = Date.parse(d.created || '');
  if (!ref || !from || !DAY.test(date) || adults === null || children === null || infants === null || !(adults + children + infants) || !name || (product === 'table' && !HM.test(slot))) return bad('format');
  const status = ['confirmed', 'arrived', 'noshow', 'cancelled'].includes(d.status) ? d.status : 'confirmed';
  const venue = product !== 'table' ? null : clean(d.venue, 60) || (date < jmParts().date ? GATSBYS : evening(await eveningRules(env), date, (await settings(env)).table).venue);
  for (let i = 0; i < 4; i++) {
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO bookings (code, token, idem, product, date, slot, adults, children, infants, guests, name, email, phone, notes, status, channel, source, is_test, created_at, reminder_at, venue, heard)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(randomCode(product === 'table' ? 'GT-' : 'DP-'), randomToken(), from + '-' + ref, product, date, product === 'table' ? slot : null,
      adults, children, infants, adults + children + infants, name, clean(d.email, 120).toLowerCase() || null, clean(d.phone, 40) || null, clean(d.notes, 500) || null, status, from, JSON.stringify({ ref }),
      /\btest\b/i.test(name) ? 1 : 0, Number.isFinite(t) ? new Date(t).toISOString() : nowIso(), nowIso(), venue, HEARD.includes(d.heard) ? d.heard : null).run();
    if (r.meta.changes === 1) return json({ ok: true, added: true });
    if (await env.DB.prepare('SELECT 1 FROM bookings WHERE idem = ?').bind(from + '-' + ref).first()) return json({ ok: true, added: false });
  }
  return bad('server', 500);
}
async function groupTable(env, request) {                // a request, not a booking: 6 or more, or a special evening that isn't open yet
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  if (body.website) return json({ ok: true });
  if (!await humanOk(env, body)) return bad('check');
  const S = await settings(env), date = clean(body.date, 10), slot = clean(body.slot, 5);
  const d = DAY.test(date) ? await tableDay(env, S, date) : { why: 'date' }, wait = d.why === 'closed' && d.event; if (d.why && !wait) return bad(d.why);
  const guests = int(body.guests, wait ? 1 : S.table.max + 1, 100); if (!guests) return bad('party');
  if (!d.slots.some(s => s.t === slot)) return bad('slot');
  if (!slotOpen(date, slot, S.table)) return bad('too_late');
  const g = readGuest(body); if (g.error) return bad(g.error);
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM requests WHERE email = ? AND received_at > ?').bind(g.email, new Date(Date.now() - 864e5).toISOString()).first();
  if (recent.n >= 5) return bad('too_many_today');
  if (wait) {
    const occ = OCCASIONS.includes(body.occasion) ? body.occasion : '', say = clean(body.notes, 500);
    const id = await addRequest(env, 'waitlist', { Event: d.title, Date: prettyDate(date), Time: to12(slot), Guests: String(guests), Occasion: occ || '-', Notes: say || '-', Name: g.name, email: g.email, 'Phone / WhatsApp': g.phone,
      'Heard about us': HEARD.includes(body.heard) ? body.heard : '-' }, { ext: clean(body.idem, 64) ? 'web-' + clean(body.idem, 64) : null });
    const emailed = !id || await formspark(env, env.FS_TABLE, `Special evening request: ${g.name}, ${d.title}, ${prettyDate(date)}, ${to12(slot)}, ${guestsWord(guests)}`, {
      update: 'You’re on our list: ' + d.title + ', ' + prettyDate(date), name: g.name, first_name: g.name.split(/\s+/)[0], email: g.email, phone: g.phone, evening: d.title,
      date: prettyDate(date).replace(/ (\d+), (\d{4})$/, ' $1, $2'), time: to12(slot).replace(' ', ' '), guests: guestsWord(guests), occasion: occ, notes: say, waitlist: 'Yes', desk: deskUrl(env) + '#gatsbys' }, null, 'Table booking');
    return json({ ok: true, emailed, waitlist: true });
  }
  const area = d.areas ? areaText(body.area) : '', occasion = OCCASIONS.includes(body.occasion) ? body.occasion : '', notes = clean(body.notes, 500);
  const id = await addRequest(env, 'group', { Date: prettyDate(date), Time: to12(slot), Guests: String(guests), Where: d.places && d.places.includes(body.place) ? body.place : d.venue, ...(d.event ? { Evening: d.title } : {}), Seating: area || 'No preference', Occasion: occasion || '-', Notes: notes || '-',
    Deposit: 'US$100, non-refundable (the guest has seen this)', Name: g.name, email: g.email, 'Phone / WhatsApp': g.phone }, { ext: clean(body.idem, 64) ? 'web-' + clean(body.idem, 64) : null });
  let emailed = true;
  if (id) emailed = await formspark(env, env.FS_TABLE, `Group table request: ${g.name}, ${prettyDate(date)}, ${to12(slot)}, ${guestsWord(guests)}`, {
    update: 'We have your group table request: ' + prettyDate(date), name: g.name, first_name: g.name.split(/\s+/)[0], email: g.email, phone: g.phone,
    date: prettyDate(date).replace(/ (\d+), (\d{4})$/, ' $1, $2'), time: to12(slot).replace(' ', ' '), guests: guestsWord(guests), where: d.places && d.places.includes(body.place) ? body.place : d.venue, ...(area ? { seating: area } : {}), ...(d.event ? { evening: d.title } : {}), ...(d.price ? { menu: priceText(d) } : {}),
    occasion, notes, group: 'Yes', desk: deskUrl(env) + '#gatsbys' }, null, 'Table booking');
  return json({ ok: true, emailed });
}

// ---------- Online Desk: home, tables, requests ----------
const REQ_COLS = 'id, kind, name, email, phone, about, when_text, guests, status, note, channel, is_test, received_at, first_reply_at, updated_at, updated_by';
// A special evening request waits for the evening, not for the team: it needs an answer once the date is open for booking.
async function withOpen(env, rows) {
  if (!rows.some(q => q.kind === 'waitlist')) return rows;
  const today = jmParts().date, c = await env.DB.prepare(`SELECT date FROM closures WHERE product = 'table' AND date >= ?`).bind(today).all(), closed = new Set(c.results.map(x => x.date));
  return rows.map(q => { if (q.kind !== 'waitlist') return q; const d = readDates(q.when_text); return { ...q, date: d && d.date, open: !!d && d.date >= today && !closed.has(d.date) }; });
}
async function deskHome(env, S, me) {
  const today = jmParts().date, tomorrow = addDays(today, 1), month = today.slice(0, 7), mine = k => me.see.includes(SECTION_OF[k]);
  const monthStart = new Date(Date.parse(month + '-01T00:00:00Z') - JM).toISOString();
  const [rows, closed, rules, waiting, counts, stats] = await Promise.all([
    env.DB.prepare(`SELECT product, date, slot, name, guests, status, is_test FROM bookings WHERE date IN (?, ?) AND status IN ('confirmed', 'arrived') ORDER BY slot, name`).bind(today, tomorrow).all(),
    env.DB.prepare('SELECT product, date, reason FROM closures WHERE date IN (?, ?)').bind(today, tomorrow).all(),
    eveningRules(env),
    env.DB.prepare(`SELECT ${REQ_COLS} FROM requests WHERE status = 'new' AND purged_at IS NULL ORDER BY kind != 'unfinished', received_at LIMIT 200`).all(),
    env.DB.prepare(`SELECT kind, COUNT(*) AS n FROM requests WHERE status = 'new' AND purged_at IS NULL GROUP BY kind`).all(),
    env.DB.prepare('SELECT kind, status, channel, received_at, first_reply_at FROM requests WHERE received_at >= ? AND is_test = 0').bind(monthStart).all(),
  ]);
  const day = date => {
    const of = p => {
      const list = rows.results.filter(b => b.product === p && b.date === date), c = closed.results.find(x => x.product === p && x.date === date);
      return { people: list.reduce((n, b) => n + b.guests, 0), bookings: list.length, arrived: list.filter(b => b.status === 'arrived').reduce((n, b) => n + b.guests, 0),
        closed: p === 'daypass' && annualClosure(date) ? '24 December – 1 January' : c ? c.reason || 'Closed' : null,
        list: list.slice(0, 6).map(b => ({ name: b.name, guests: b.guests, time: b.slot ? to12(b.slot) : null, test: b.is_test })) };
    };
    const e = evening(rules, date, S.table);
    return { date, pretty: prettyDate(date), daypass: mine('daypass') ? of('daypass') : null, table: mine('table') ? { ...of('table'), venue: e.venue, title: e.title } : null };
  };
  const od = me.see.includes('orders') || me.see.includes('spa') ? (await env.DB.prepare(`SELECT dept, COUNT(*) AS n FROM orders WHERE status = 'new' GROUP BY dept`).all()).results.filter(x => !DEPT_ACCESS[me.role] || DEPT_ACCESS[me.role].includes(x.dept)) : [];
  const newOrders = od.reduce((a, x) => a + x.n, 0), byDept = {}; for (const x of od) byDept['o_' + x.dept] = x.n;
  const answer = (await withOpen(env, waiting.results)).filter(q => (q.kind !== 'waitlist' || q.open) && mine(q.kind));
  const n = {}; for (const k of KINDS) n[k] = 0; for (const r of counts.results) if (mine(r.kind)) n[r.kind] = r.n; n.waitlist = answer.filter(q => q.kind === 'waitlist').length;
  const month_ = KINDS.filter(k => k !== 'waitlist' && mine(k)).map(kind => {
    const l = stats.results.filter(r => r.kind === kind), a = l.filter(r => r.first_reply_at), t = a.filter(r => r.channel !== 'import').map(r =>   // copied requests may have been answered long before
      (Date.parse(r.first_reply_at) - Date.parse(r.received_at)) / 36e5).sort((a, b) => a - b);
    return { kind, received: l.length, answered: a.length, confirmed: l.filter(r => r.status === 'confirmed').length, declined: l.filter(r => r.status === 'declined').length,
      reply_hours: t.length ? Math.round((t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2) * 10) / 10 : null };
  });
  return json({ ok: true, today: day(today), tomorrow: day(tomorrow), waiting: answer, counts: { ...n, ...byDept, orders: me.see.includes('orders') ? newOrders : 0 }, month: month_, limit: S.limit });
}
// A month of Day Pass or dinner bookings for the calendar on the desk: people, bookings and closed days.
async function deskMonth(env, S, url) {
  const product = url.searchParams.get('product') === 'table' ? 'table' : 'daypass', T = S.table;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : jmParts().date.slice(0, 7), from = month + '-01', to = month + '-31';
  const [taken, closed, rules] = await Promise.all([
    env.DB.prepare(`SELECT date, COUNT(*) AS bookings, SUM(guests) AS people FROM bookings WHERE product = ? AND date BETWEEN ? AND ? AND status IN ('confirmed', 'arrived') GROUP BY date`).bind(product, from, to).all(),
    env.DB.prepare('SELECT date, reason FROM closures WHERE product = ? AND date BETWEEN ? AND ?').bind(product, from, to).all(),
    product === 'table' ? eveningRules(env) : {}]);
  const n = {}, c = {}, days = []; for (const r of taken.results) n[r.date] = r; for (const r of closed.results) c[r.date] = r.reason || 'Closed';
  for (let d = from; d.slice(0, 7) === month; d = addDays(d, 1)) {
    const e = product === 'table' ? evening(rules, d, T) : null, b = n[d] || { people: 0, bookings: 0 };
    days.push({ date: d, people: b.people, bookings: b.bookings, limit: e ? e.cap : S.limit, closed: product === 'daypass' && annualClosure(d) ? '24 December – 1 January' : c[d] || null,
      title: e && e.title || undefined, event: e && e.event || undefined, theme: e && e.theme || undefined });
  }
  return json({ ok: true, month, product, days });
}
// Everything that came in during a month, by section: room requests, Day Pass, dinner, celebrations, retreats, spa.
// done = booked or confirmed, talk = answered or held, wait = not answered yet, gone = cancelled, declined or closed. Tests are left out.
async function deskOverview(env, url, me) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : jmParts().date.slice(0, 7);
  const start = new Date(Date.parse(month + '-01T00:00:00Z') - JM).toISOString(), end = new Date(Date.parse(addDays(month + '-28', 4).slice(0, 7) + '-01T00:00:00Z') - JM).toISOString();
  const [b, r] = await Promise.all([
    env.DB.prepare('SELECT product, status, COUNT(*) AS n, SUM(guests) AS people FROM bookings WHERE is_test = 0 AND created_at >= ? AND created_at < ? GROUP BY product, status').bind(start, end).all(),
    env.DB.prepare('SELECT kind, status, COUNT(*) AS n FROM requests WHERE is_test = 0 AND received_at >= ? AND received_at < ? GROUP BY kind, status').bind(start, end).all()]);
  const out = {}, row = k => out[k] = out[k] || { done: 0, talk: 0, wait: 0, gone: 0, people: 0 };
  for (const k of ['rooms', 'unfinished', 'daypass', 'table', 'celebrations', 'retreats', 'spa']) row(k);
  for (const x of b.results) { const o = row(x.product), dead = x.status === 'cancelled'; o[dead ? 'gone' : 'done'] += x.n; if (!dead) o.people += x.people; }
  const to = { new: 'wait', replied: 'talk', held: 'talk', confirmed: 'done' };
  for (const x of r.results) row(x.kind === 'group' || x.kind === 'waitlist' ? 'table' : x.kind)[x.kind === 'waitlist' && x.status === 'new' ? 'talk' : to[x.status] || 'gone'] += x.n;
  for (const k of Object.keys(out)) if (!me.see.includes(SECTION_OF[k])) delete out[k];
  return json({ ok: true, month, rows: out });
}
// The year for the events team: the hotel's own events, special dinners, days closed to the Day Pass (public holidays),
// and every open celebration, retreat and group request that names a date.
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function readDates(text) {                               // "Sat, May 22, 2027" or "Tue, Feb 2, 2027 – Sat, Feb 6, 2027 (4 nights)"
  const found = [...String(text || '').matchAll(/\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})\b/g)].map(m => {
    const i = MON.indexOf(m[1].toLowerCase()), d = m[3] + '-' + String(i + 1).padStart(2, '0') + '-' + m[2].padStart(2, '0'); return i >= 0 && DAY.test(d) && +m[2] >= 1 && +m[2] <= 31 ? d : null; }).filter(Boolean);
  return found.length ? { date: found[0], end: found[1] && found[1] > found[0] ? found[1] : found[0] } : null;
}
async function deskPlanner(env, me) {
  const from = jmParts().date.slice(0, 4) + '-01-01';
  const [ev, dinners, closed, req] = await Promise.all([
    env.DB.prepare('SELECT id, date, end_date, title, note, blocks, person FROM events WHERE end_date >= ? ORDER BY date').bind(from).all(),
    env.DB.prepare(`SELECT key, title FROM evenings WHERE key NOT LIKE 'dow%' AND key >= ? ORDER BY key`).bind(from).all(),
    env.DB.prepare(`SELECT date, reason FROM closures WHERE product = 'daypass' AND date >= ? ORDER BY date`).bind(from).all(),
    env.DB.prepare(`SELECT id, kind, name, about, when_text, guests, status, is_test FROM requests WHERE kind IN ('celebrations', 'retreats') AND status IN ('new', 'replied', 'held', 'confirmed') AND purged_at IS NULL ORDER BY received_at`).all()]);
  req.results = req.results.filter(q => me.see.includes(SECTION_OF[q.kind]));
  const events = ev.results.map(e => ({ type: 'event', id: e.id, date: e.date, end: e.end_date, title: e.title, note: e.note, blocks: !!e.blocks, can: me.role === 'admin' || (me.manage.includes('events') && !!e.person && e.person === me.id) }));
  const all = req.results.map(q => ({ type: 'request', ...q, ...(readDates(q.when_text) || { date: null, end: null }), flexible: /flexible/i.test(q.when_text || '') }));
  for (const q of all) if (q.date) {                     // what already stands on the same days
    const same = x => x.date && x.date <= q.end && x.end >= q.date;
    q.clash = [...events.filter(e => e.blocks && same(e)).map(e => e.title), ...all.filter(x => x !== q && x.status === 'confirmed' && same(x)).map(x => (x.about || 'Event') + ', ' + x.name + ' (confirmed)')];
  }
  return json({ ok: true, today: jmParts().date, events, requests: all, dinners: dinners.results.map(d => ({ type: 'dinner', date: d.key, end: d.key, title: d.title })),
    closed: closed.results.map(d => ({ type: 'closed', date: d.date, end: d.date, title: d.reason || 'Closed' })) });
}
async function deskTables(env, S, url) {
  const date = DAY.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : jmParts().date;
  const [d, list] = await Promise.all([tableDay(env, S, date),
    env.DB.prepare(`SELECT * FROM bookings WHERE product = 'table' AND date = ? ORDER BY status = 'cancelled', slot, created_at`).bind(date).all()]);
  return json({ ok: true, date, pretty: prettyDate(date), venue: d.venue, title: d.title, note: d.note, price: d.price, areas: d.areas, limit: d.cap, booked: d.booked, closed: d.closed, plan: S.table.plan, slots: d.slots,
    arrived: list.results.filter(b => b.status === 'arrived').reduce((n, b) => n + b.guests, 0),
    bookings: list.results.map(b => ({ ...b, token: undefined, idem: undefined, time: to12(b.slot), guestsText: guestsWord(b.guests), areaText: areaText(b.area) })) });
}
function readPlan(list) {                                // [{id, seats, area, shape, x, y}], x and y in % of the drawing
  if (!Array.isArray(list) || list.length > 80) return null;
  const seen = new Set(), out = [];
  for (const t of list) {
    const id = clean(t.id, 12), seats = int(t.seats, 1, 20), x = Number(t.x), y = Number(t.y);
    if (!id || seen.has(id) || !seats || !(x >= 0 && x <= 100) || !(y >= 0 && y <= 100)) return null;
    seen.add(id); out.push({ id, seats, area: t.area === 'outside' ? 'outside' : 'inside', shape: t.shape === 'round' ? 'round' : 'square', x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  }
  return out;
}
const setSetting = (env, key, value) => env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(key, String(value));

async function deskMore(env, request, url, path, S, method, body, who, me) {
  const T = S.table;
  if (path === '/api/desk/stays' || path === '/api/desk/orders' || path === '/api/desk/spa') return deskStay(env, path, method, body, url, who, me);
  if (path === '/api/desk/home') return deskHome(env, S, me);
  if (path === '/api/desk/tables') return deskTables(env, S, url);
  if (path === '/api/desk/month') return deskMonth(env, S, url);
  if (path === '/api/desk/overview') return deskOverview(env, url, me);
  if (path === '/api/desk/spa/settings' && method === 'POST') {     // website guests: hours ahead to book, hours before to change or cancel
    const lead = int(body.lead, 0, 168), cancel = int(body.cancel, 0, 168); if (lead === null || cancel === null) return bad('format');
    await env.DB.batch([setSetting(env, 'spa_lead_hours', lead), setSetting(env, 'spa_cancel_hours', cancel)]);
    await log(env, null, 'spa_settings', who, { lead, cancel }); return json({ ok: true });
  }
  if (path === '/api/desk/planner') {
    if (method === 'POST') {
      const id = int(body.id, 1, 1e9);
      if (body.remove) { if (!id) return bad('format');       // the hotel's own events, like Soundscape, can be removed by managers only
        const r = await env.DB.prepare('DELETE FROM events WHERE id = ?1 AND (?2 OR person = ?3)').bind(id, me.role === 'admin' ? 1 : 0, me.id || -1).run(); if (r.meta.changes !== 1) return bad('not_yours', 403); }
      else {
        const date = clean(body.date, 10), end = clean(body.end, 10) || date, title = clean(body.title, 80);
        if (!DAY.test(date) || !DAY.test(end) || end < date || end > addDays(date, 60)) return bad('date'); if (!title) return bad('title');
        await env.DB.prepare('INSERT INTO events (date, end_date, title, note, blocks, added_at, added_by, person) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(date, end, title, clean(body.note, 300) || null, body.blocks ? 1 : 0, nowIso(), who, me.id || null).run();
      }
      await log(env, null, 'event', who, { id, title: clean(body.title, 80), removed: !!body.remove });
    }
    return deskPlanner(env, me);
  }
  if (path === '/api/desk/tables/add' && method === 'POST') {
    const date = clean(body.date, 10), slot = clean(body.slot, 5), guests = int(body.guests, 1, 100), name = clean(body.name, 80);
    if (!DAY.test(date)) return bad('date'); if (!HM.test(slot)) return bad('slot'); if (!guests) return bad('party'); if (name.length < 2) return bad('name');
    const d = await tableDay(env, S, date), email = clean(body.email, 120).toLowerCase();
    const b = { date, slot, guests, name, email: email || null, phone: clean(body.phone, 40) || null, notes: clean(body.notes, 500) || null, venue: d.venue,
      area: d.areas && ['inside', 'outside'].includes(body.area) ? body.area : null, table_no: clean(body.table, 12) || null, channel: 'desk', is_test: /\btest\b/i.test(name) ? 1 : 0, idem: clean(body.idem, 64) || null };
    const saved = await insertTable(env, S, b, d, !!body.override);
    if (!saved) return whyNoTable(env, S, b);
    if (!saved.repeat) {
      await log(env, saved.id, 'booked', who, { guests, override: !!body.override });
      if (saved.email && body.notify) await sendTable(env, saved, 'New table', {});
    }
    return json({ ok: true, code: saved.code });
  }
  if (path === '/api/desk/tables/assign' && method === 'POST') {
    const id = int(body.id, 1, 1e9), table = clean(body.table, 12) || null;
    const b = id && await env.DB.prepare(`SELECT * FROM bookings WHERE id = ? AND product = 'table'`).bind(id).first(); if (!b) return bad('not_found', 404);
    const r = await env.DB.prepare(`UPDATE bookings SET table_no = ?1, updated_at = ?2 WHERE id = ?3 AND ${put(FREE_TABLE, { T: '?1', D: '?4', I: '?3', M: '?5', S: '?6' })}`)
      .bind(table, nowIso(), id, b.date, toMin(b.slot), T.stay).run();
    if (r.meta.changes !== 1) return bad('table_taken', 409);
    await log(env, id, 'table', who, { table }); return json({ ok: true });
  }
  if (path === '/api/desk/tables/settings' && method === 'POST') {
    const limit = int(body.limit, 1, 300), slotLimit = int(body.slotLimit, 1, 300), max = int(body.max, 1, 20); if (!limit || !slotLimit || !max) return bad('format');
    await env.DB.batch([setSetting(env, 'table_limit', limit), setSetting(env, 'table_slot_limit', slotLimit), setSetting(env, 'table_max', max)]);
    await log(env, null, 'table_settings', who, { limit, slotLimit, max }); return json({ ok: true });
  }
  if (path === '/api/desk/plan' && method === 'POST') {
    const plan = readPlan(body.plan); if (!plan) return bad('format');
    const live = body.live && plan.length ? 1 : 0;
    await env.DB.batch([setSetting(env, 'table_plan', JSON.stringify(plan)), setSetting(env, 'table_plan_live', live)]);
    await log(env, null, 'plan', who, { tables: plan.length, live }); return json({ ok: true, live });
  }
  if (path === '/api/desk/evenings') {
    if (method === 'POST') {
      const key = clean(body.key, 10); if (!DAY.test(key) && !/^dow[0-6]$/.test(key)) return bad('date');
      if (body.remove) await env.DB.prepare('DELETE FROM evenings WHERE key = ?').bind(key).run();
      else {
        const title = clean(body.title, 80), venue = clean(body.venue, 60) || GATSBYS; if (!title) return bad('title');
        const first = clean(body.first, 5) || null, last = clean(body.last, 5) || null;
        if ((first && !HM.test(first)) || (last && !HM.test(last)) || toMin(first || T.first) > toMin(last || T.last)) return bad('slot');
        await env.DB.prepare(`INSERT INTO evenings (key, venue, title, note, first, last, cap, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET venue = excluded.venue, title = excluded.title, note = excluded.note, first = excluded.first, last = excluded.last, cap = excluded.cap, updated_at = excluded.updated_at`)   // keeps the menu and the picture
          .bind(key, venue, title, clean(body.note, 300) || null, first, last, int(body.cap, 1, 300), nowIso()).run();
      }
      await log(env, null, 'evening', who, { key, removed: !!body.remove });
    }
    const r = await env.DB.prepare('SELECT * FROM evenings WHERE key LIKE ? OR key >= ? ORDER BY key').bind('dow%', jmParts().date).all();
    return json({ ok: true, evenings: r.results });
  }
  if (path === '/api/desk/requests') {
    const kinds = clean(url.searchParams.get('kind'), 20), open = url.searchParams.get('show') !== 'all'; if (!KINDS.includes(kinds)) return bad('format');
    const r = await env.DB.prepare(`SELECT ${REQ_COLS}, data FROM requests WHERE kind = ? AND purged_at IS NULL ${open ? `AND status IN ('new', 'replied', 'held')` : ''}
      ORDER BY status != 'new', received_at DESC LIMIT 150`).bind(kinds).all();
    return json({ ok: true, requests: (await withOpen(env, r.results)).map(x => ({ ...x, data: JSON.parse(x.data || '{}') })) });
  }
  if (path === '/api/desk/request') {
    const id = int(method === 'POST' ? body.id : url.searchParams.get('id'), 1, 1e9);
    const q = id && await env.DB.prepare(`SELECT ${REQ_COLS}, data FROM requests WHERE id = ? AND purged_at IS NULL`).bind(id).first(); if (!q) return bad('not_found', 404);
    if (method === 'POST') {
      const status = body.status === undefined ? q.status : body.status, note = body.note === undefined ? q.note : clean(body.note, 1000) || null;
      if (!REQ_STATUS.includes(status)) return bad('format');
      const now = nowIso(), steps = [];
      // The first answer counts once. Putting a request back to "new" clears it, so a wrong tap doesn't spoil the numbers.
      const first = status === 'new' ? null : q.first_reply_at || (status === 'quiet' || status === 'closed' ? null : now);
      steps.push(env.DB.prepare('UPDATE requests SET status = ?, note = ?, first_reply_at = ?, updated_at = ?, updated_by = ? WHERE id = ?').bind(status, note, first, now, who, id));
      const add = a => steps.push(env.DB.prepare('INSERT INTO request_log (request, at, who, action) VALUES (?, ?, ?, ?)').bind(id, now, who, a));
      if (status !== q.status) add(status); if (note !== q.note) add('note');
      await env.DB.batch(steps);
    }
    const [x, l] = await Promise.all([env.DB.prepare(`SELECT ${REQ_COLS}, data FROM requests WHERE id = ?`).bind(id).first(),
      env.DB.prepare('SELECT at, who, action FROM request_log WHERE request = ? ORDER BY id DESC LIMIT 30').bind(id).all()]);
    return json({ ok: true, request: { ...(await withOpen(env, [x]))[0], data: JSON.parse(x.data || '{}') }, history: l.results });
  }
  if (path === '/api/desk/request/add' && method === 'POST') {
    const name = clean(body.name, 80), kind = KINDS.includes(body.kind) ? body.kind : null; if (!kind) return bad('format'); if (name.length < 2) return bad('name');
    const id = await addRequest(env, kind, { Name: name, email: clean(body.email, 120), 'Phone / WhatsApp': clean(body.phone, 40), When: clean(body.when, 120), Guests: clean(body.guests, 40), Notes: clean(body.notes, 1000) || '-',
      'Came by': clean(body.via, 30) || 'Front desk' }, { channel: 'desk', who, ext: clean(body.idem, 64) ? 'desk-' + clean(body.idem, 64) : null });
    return json({ ok: true, id });
  }
  if (path === '/api/desk/find') {                       // one search for everything
    const q = clean(url.searchParams.get('q'), 60); if (q.length < 2) return json({ ok: true, bookings: [], requests: [] });
    const like = '%' + q.replace(/[%_]/g, '') + '%';
    const [b, r] = await Promise.all([
      env.DB.prepare(`SELECT id, code, product, date, slot, name, guests, status FROM bookings WHERE purged_at IS NULL AND (code LIKE ?1 OR name LIKE ?1 OR email LIKE ?1 OR phone LIKE ?1) ORDER BY date DESC LIMIT 20`).bind(like).all(),
      env.DB.prepare(`SELECT id, kind, name, about, when_text, status, received_at FROM requests WHERE purged_at IS NULL AND (name LIKE ?1 OR email LIKE ?1 OR phone LIKE ?1 OR about LIKE ?1) ORDER BY received_at DESC LIMIT 20`).bind(like).all()]);
    const mine = k => me.see.includes(SECTION_OF[k]);
    return json({ ok: true, bookings: b.results.filter(x => mine(x.product)).map(x => ({ ...x, time: x.slot ? to12(x.slot) : null })), requests: r.results.filter(x => mine(x.kind)) });
  }
  if (path === '/api/desk/export-requests') {            // numbers only, no names or contacts
    const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : jmParts().date.slice(0, 7);
    const r = await env.DB.prepare(`SELECT id, kind, about, when_text, guests, status, channel, is_test, received_at, first_reply_at, updated_at FROM requests
      WHERE substr(datetime(received_at, '-5 hours'), 1, 7) = ? ORDER BY received_at`).bind(month).all();
    return csvFile(r.results, ['id', 'kind', 'about', 'when_text', 'guests', 'status', 'channel', 'is_test', 'received_at', 'first_reply_at', 'updated_at'], `requests-${month}.csv`);
  }
  return bad('not_found', 404);
}
function csvFile(rows, cols, name) {                     // a leading = + - @ would run as a formula in Excel
  const cell = v => '"' + String(v == null ? '' : v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';
  return new Response([cols.join(',')].concat(rows.map(x => cols.map(c => cell(x[c])).join(','))).join('\n'),
    { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` } });
}

// ---------- desk: password -> signed cookie ----------
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

// ---------- the guest's own page during the stay (/stay/): food to the room, Audrey's Spa, requests ----------
// The front desk checks the guest in on the desk (room, name, check-out). The guest gets a short code and a link.
// Everything they order is charged to the room and signed for on delivery, as a paper check is today.
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const roomCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(x => CODE_ABC[x % CODE_ABC.length]).join('');
// The code and the link are kept sealed (AES-GCM, a key made from the service's secrets), so the desk can show them again.
async function sealKey(env) { return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionKey(env) + '|stay-seal')), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function seal(env, obj) { const iv = crypto.getRandomValues(new Uint8Array(12)), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env), new TextEncoder().encode(JSON.stringify(obj)));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(ct))); }
async function unseal(env, text) { try { const b = Uint8Array.from(atob(text), c => c.charCodeAt(0)); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await sealKey(env), b.slice(12)))); } catch (e) { return null; } }
const stayEnd = s => Date.parse(s.depart + 'T18:00:00Z') + JM;                    // the page stays open until 1 PM on check-out day (Jamaica)
async function roomMenu(env) { const r = await env.ASSETS.fetch(new Request('https://assets.local/assets/room-menu.json')); return r.json(); }
// Who answers an order, and when their 15 minutes start: dinner → Gatsby’s; breakfast, lunch and drinks → Blushy’s; spa → Audrey’s Spa; the rest → the front desk.
const DEPTS = { frontdesk: ['07:00', '23:00'], gatsbys: ['07:30', '22:00'], blushys: ['07:30', '22:00'], spa: ['09:00', '17:00'] };
const ANSWER_MIN = 15;
const deptOf = (kind, menu) => kind === 'spa' ? 'spa' : kind === 'request' ? 'frontdesk' : menu === 'dinner' ? 'gatsbys' : 'blushys';
function answerBy(dept, createdIso) {                                     // 15 minutes, counted from when that team is working
  const [a, b] = DEPTS[dept] || DEPTS.frontdesk, t = Date.parse(createdIso), p = jmParts(t);
  let start = t;
  if (p.hm < a) start = Date.parse(p.date + 'T' + a + ':00Z') - JM;
  else if (p.hm >= b) start = Date.parse(addDays(p.date, 1) + 'T' + a + ':00Z') - JM;
  return new Date(start + ANSWER_MIN * 60e3).toISOString();
}
const DEPT_ACCESS = { fb: ['gatsbys', 'blushys'], spa: ['spa'] };      // everyone else with Orders sees every team
const ORDER_KINDS = ['food', 'spa', 'request'], ORDER_STATUS = ['new', 'doing', 'onway', 'done', 'cancelled'];
// ---------- ratings and the day's report (managers: admin and owner) ----------
const REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJZ5RYDQAN2Y4RB1nYLeJ23sY';   // the hotel on Google
const MANAGERS = ['admin', 'owner'];
const DEPT_NAME = { frontdesk: 'Front desk', gatsbys: 'Gatsby’s', blushys: 'Blushy’s', spa: 'Audrey’s Spa' };
async function recentRatings(env) {
  const r = await env.DB.prepare(`SELECT o.id, o.title, o.dept, o.rating, o.rating_note, o.rated_at, o.answered_by, o.updated_by, s.room, s.name FROM orders o JOIN stays s ON s.id = o.stay
    WHERE o.rated_at > ? ORDER BY o.rated_at DESC LIMIT 60`).bind(new Date(Date.now() - 14 * 864e5).toISOString()).all();
  return r.results;
}
// One Jamaica day in the rooms: orders by team, money on the room bills, answers on time, ratings.
async function roomReport(env, day) {
  if (!DAY.test(day)) day = addDays(jmParts().date, -1);
  const from = new Date(Date.parse(day + 'T00:00:00Z') + 5 * 36e5).toISOString(), to = new Date(Date.parse(day + 'T00:00:00Z') + 29 * 36e5).toISOString();
  const o = (await env.DB.prepare(`SELECT o.*, s.room FROM orders o JOIN stays s ON s.id = o.stay WHERE o.created_at >= ? AND o.created_at < ? ORDER BY o.id`).bind(from, to).all()).results;
  const live = o.filter(x => x.status !== 'cancelled'), done = live.filter(x => x.status === 'done' && x.total);
  const teams = {}; for (const x of live) { const t = teams[x.dept || 'frontdesk'] = teams[x.dept || 'frontdesk'] || { orders: 0, answered: 0, onTime: 0, money: 0 };
    t.orders++; if (x.answered_at) { t.answered++; if (x.answered_at <= x.answer_by) t.onTime++; } if (x.status === 'done') t.money += x.total || 0; }
  const rated = (await env.DB.prepare(`SELECT o.rating, o.rating_note, o.title, s.room FROM orders o JOIN stays s ON s.id = o.stay WHERE o.rated_at >= ? AND o.rated_at < ?`).bind(from, to).all()).results;
  const open = await env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS m FROM orders WHERE status = 'done' AND total > 0 AND posted_at IS NULL`).first();
  return { day, orders: live.length, cancelled: o.length - live.length, money: Math.round(done.reduce((n, x) => n + x.total, 0) * 100) / 100,
    teams, ratings: rated, avg: rated.length ? Math.round(rated.reduce((n, x) => n + x.rating, 0) / rated.length * 10) / 10 : null,
    notOnBill: { n: open.n, money: Math.round(open.m * 100) / 100 },
    dnd: (await env.DB.prepare(`SELECT room FROM stays WHERE status = 'in' AND dnd_at IS NOT NULL ORDER BY room`).all()).results.map(x => x.room) };
}
function reportLines(R) {
  const t = Object.entries(R.teams).map(([k, v]) => `${DEPT_NAME[k] || k}: ${v.orders} ${v.orders === 1 ? 'order' : 'orders'}, ${v.answered ? Math.round(v.onTime / v.answered * 100) + '% answered within 15 min' : 'none answered'}${v.money ? ', ' + money(v.money) : ''}`);
  return {
    room_orders: R.orders ? `${R.orders} ${R.orders === 1 ? 'order' : 'orders'} from the rooms${R.cancelled ? ` (and ${R.cancelled} cancelled)` : ''}\n${t.join('\n')}` : 'No orders from the rooms yesterday.',
    room_bills: `${money(R.money)} delivered yesterday. ${R.notOnBill.n ? `${R.notOnBill.n} delivered ${R.notOnBill.n === 1 ? 'order' : 'orders'} (${money(R.notOnBill.money)}) still to put on the room bill.` : 'Everything delivered is on the room bills.'}`,
    ...(R.ratings.length ? { guest_ratings: `Average ${R.avg} of 5 from ${R.ratings.length} ${R.ratings.length === 1 ? 'rating' : 'ratings'}\n` + R.ratings.filter(x => x.rating <= 3).map(x => `${x.rating} of 5 · Room ${x.room} · ${x.title}${x.rating_note ? ' · “' + x.rating_note + '”' : ''}`).join('\n') } : {}),
    ...(R.dnd.length ? { do_not_disturb: 'Rooms: ' + R.dnd.join(', ') } : {}),
  };
}
async function stayOf(env, request) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)fpstay=([^;]+)/); if (!m) return null;
  const [id, exp, sig] = decodeURIComponent(m[1]).split('.'); if (!/^\d+$/.test(id || '') || !(Date.now() < +exp)) return null;
  const s = await env.DB.prepare(`SELECT * FROM stays WHERE id = ? AND status = 'in'`).bind(+id).first();
  return s && Date.now() < stayEnd(s) && sig === await hmac(sessionKey(env) + '|stay|' + s.code, `stay.${id}.${exp}`) ? s : null;
}
async function stayLogin(env, request) {
  const body = await request.json().catch(() => null) || {}, ip = 's:' + (request.headers.get('cf-connecting-ip') || 'x');
  const f = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_fail WHERE ip = ? AND at > ?').bind(ip, Date.now() - 15 * 60e3).first(); if (f.n >= 12) return bad('wait', 429);
  const code = clean(body.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, ''), room = clean(body.room, 10);
  let s = null;
  if (/^[\w-]{20,80}$/.test(body.token || '')) s = await env.DB.prepare(`SELECT * FROM stays WHERE token = ? AND status = 'in'`).bind(await sha(body.token)).first();
  else if (room && code.length === 6) s = await env.DB.prepare(`SELECT * FROM stays WHERE room = ? AND status = 'in' AND code = ?`).bind(room, await sha('code.' + code)).first();
  if (!s || Date.now() >= stayEnd(s)) { await env.DB.prepare('INSERT INTO login_fail (ip, at) VALUES (?, ?)').bind(ip, Date.now()).run(); return bad('code', 401); }
  const exp = stayEnd(s);
  return json({ ok: true }, 200, { 'set-cookie': `fpstay=${encodeURIComponent(`${s.id}.${exp}.` + await hmac(sessionKey(env) + '|stay|' + s.code, `stay.${s.id}.${exp}`))}; Path=/; Max-Age=${Math.ceil((exp - Date.now()) / 1000)}; HttpOnly; Secure; SameSite=Lax` });
}
const toMinJ = hm => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
async function staySettings(env) { const S = await settings(env); return { fee: S.roomFee, rooms: S.spaRooms }; }
// Free start times at the spa: every 30 minutes within opening hours, while fewer than `rooms` treatments overlap.
// skip = a website booking whose own time counts as free (the guest is moving it).
async function spaFree(env, date, minutes, rooms, hours, notice = 1, skip = 0) {
  const b = skip ? await env.DB.prepare('SELECT start, end FROM spa_busy WHERE date = ? AND booking_id IS NOT ?').bind(date, skip).all()
    : await env.DB.prepare(`SELECT start, end FROM spa_busy WHERE date = ?`).bind(date).all();
  return spaTimes(b.results, date, minutes, rooms, hours, notice);
}
function spaTimes(busy, date, minutes, rooms, hours, notice) {
  const out = [], soon = Date.now() + notice * 36e5;
  for (let t = toMinJ(hours[0]); t + minutes <= toMinJ(hours[1]); t += 30) {
    if (Date.parse(date + 'T' + toHm(t) + ':00Z') - JM < soon) continue;        // an hour's notice, a day for a couples massage
    if (busy.filter(x => toMinJ(x.start) < t + minutes && toMinJ(x.end) > t).length < rooms) out.push(toHm(t));
  }
  return out;
}
async function stayApi(env, request, url, p) {
  if (p === '/api/stay/login' && request.method === 'POST') return stayLogin(env, request);
  if (p === '/api/stay/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': 'fpstay=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' });
  const s = await stayOf(env, request); if (!s) return bad('signin', 401);
  const X = await staySettings(env), M = await roomMenu(env);
  if (p === '/api/stay/me') {
    const o = await env.DB.prepare('SELECT id, kind, title, items, note, total, when_text, due, status, created_at, rating FROM orders WHERE stay = ? ORDER BY id DESC LIMIT 60').bind(s.id).all();
    return json({ ok: true, first: s.name.split(/\s+/)[0], room: s.room, depart: s.depart, today: jmParts().date, now: jmParts().hm, fee: X.fee, dnd: s.dnd_at || null, allergies: s.allergies || '', review: REVIEW_URL, orders: o.results.map(x => ({ ...x, items: JSON.parse(x.items || '[]') })) });
  }
  if (p === '/api/stay/spa') {
    const date = url.searchParams.get('date') || '', min = int(url.searchParams.get('min'), 15, 300), notice = int(url.searchParams.get('notice') || 1, 1, 48) || 1;
    if (!DAY.test(date) || date < jmParts().date || date > s.depart || !min) return bad('date');
    return json({ ok: true, times: await spaFree(env, date, min, X.rooms, M.spaHours, notice) });
  }
  if (p === '/api/stay/order' && request.method === 'POST') {
    const body = await request.json().catch(() => null) || {}, note = clean(body.note, 300), now = jmParts();
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE stay = ? AND created_at > ?').bind(s.id, new Date(Date.now() - 36e5).toISOString()).first();
    if (recent.n >= 12) return bad('too_many', 429);                              // a safety net, not a rule guests should ever meet
    let kind, title, items = [], total = 0, when = 'As soon as possible', spa = null, due = null;
    if (body.kind === 'food') {
      const m = M.menus.find(x => x.k === body.menu); if (!m) return bad('format');
      // As soon as possible while the menu is served, or a pre-order: any half hour of that menu, from 30 minutes ahead until check-out day.
      if (body.time) {
        const day = clean(body.day, 10), t = clean(body.time, 5);
        if (!DAY.test(day) || !HM.test(t) || day < now.date || day > s.depart || t < m.from || toMinJ(t) > toMinJ(m.to) - 30 || Date.parse(day + 'T' + t + ':00Z') - JM < Date.now() + 25 * 60e3) return bad('time');
        due = day + ' ' + t; when = (day === now.date ? 'Today' : prettyDate(day).replace(/, \d{4}$/, '')) + ', ' + to12(t);
      } else if (now.hm < m.from || now.hm >= m.to) return bad('closed');
      for (const [name, q] of (Array.isArray(body.items) ? body.items : []).slice(0, 30)) {
        const it = m.sections.flatMap(x => x.items).find(x => x.n === name), qty = int(q, 1, 20); if (!it || !qty) return bad('format');
        items.push([it.n, qty, it.p]); total += it.p * qty;
      }
      if (!items.length) return bad('empty');
      kind = 'food'; title = m.title + ' to the room'; total = Math.round((total * 1.25 + X.fee) * 100) / 100;
    } else if (body.kind === 'spa') {
      const it = M.spa.flatMap(x => x.items).find(x => x.n === body.name && x.min === +body.min), date = clean(body.date, 10), start = clean(body.start, 5);
      const add = (Array.isArray(body.addons) ? body.addons : []).map(n => M.addons.find(a => a.n === n)); if (add.some(a => !a)) return bad('format');
      if (!it || !DAY.test(date) || !HM.test(start) || date < now.date || date > s.depart) return bad('format');
      const min = it.min + add.reduce((n, a) => n + a.min, 0);
      if (!(await spaFree(env, date, min, X.rooms, M.spaHours, it.notice || 1)).includes(start)) return bad('taken', 409);
      kind = 'spa'; due = date + ' ' + start; title = it.n + ', ' + it.min + ' min'; items = [[it.n, 1, it.p], ...add.map(a => [a.n + ' (add-on)', 1, a.p])];
      total = Math.round(items.reduce((n, x) => n + x[2], 0) * 1.25 * 100) / 100; when = prettyDate(date) + ', ' + to12(start);
      spa = { date, start, end: toHm(toMinJ(start) + min) };
    } else if (body.kind === 'request') {
      const a = M.ask.find(x => x.k === body.what); if (!a) return bad('format'); if (a.k === 'other' && note.length < 3) return bad('note');
      const v = body.details && typeof body.details === 'object' ? body.details : {};
      for (const f of a.f) {                                                   // each request asks its own questions
        let x = clean(v[f.k], 80);
        if (!x) { if (f.r) return bad('details', 400, { field: f.k }); continue; }
        if (f.t === 'choice' && !f.o.includes(x)) return bad('format');
        if (f.t === 'number') { const n = int(x, f.o[0], f.o[1]); if (!n) return bad('details', 400, { field: f.k }); x = String(n); }
        if (f.t === 'date' && (!DAY.test(x) || x < now.date)) return bad('details', 400, { field: f.k });
        if (f.t === 'time' && !HM.test(x)) return bad('details', 400, { field: f.k });
        items.push([f.l.replace(/\?$/, ''), f.t === 'date' ? prettyDate(x) : f.t === 'time' ? to12(x) : x]);
      }
      kind = 'request'; title = a.n; when = (items.find(x => /^(When|What time suits you|Until when)/.test(x[0])) || [0, ''])[1] || 'As soon as possible';
    } else return bad('format');
    const r = await env.DB.prepare(`INSERT INTO orders (stay, kind, title, items, note, total, when_text, due, status, created_at, dept, answer_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)`)
      .bind(s.id, kind, title, JSON.stringify(items), note || null, total, when, due, nowIso(), deptOf(kind, body.menu), answerBy(deptOf(kind, body.menu), nowIso())).run();
    if (spa) {                                                                  // the time is taken in the same breath, and given back if someone was quicker
      const b = await env.DB.prepare(`INSERT INTO spa_busy (date, start, end, note, order_id, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE (SELECT COUNT(*) FROM spa_busy WHERE date = ?1 AND start < ?3 AND end > ?2) < ?7`).bind(spa.date, spa.start, spa.end, title, r.meta.last_row_id, nowIso(), X.rooms).run();
      if (b.meta.changes !== 1) { await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(r.meta.last_row_id).run(); return bad('taken', 409); }
    }
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (p === '/api/stay/rate' && request.method === 'POST') {                  // after delivery: 1–5 and a word; 1–3 goes to the managers at once
    const body = await request.json().catch(() => null) || {}, id = int(body.id, 1, 1e9), stars = int(body.stars, 1, 5);
    if (!id || !stars) return bad('format');
    const r = await env.DB.prepare(`UPDATE orders SET rating = ?, rating_note = ?, rated_at = ? WHERE id = ? AND stay = ? AND status = 'done' AND rated_at IS NULL`)
      .bind(stars, clean(body.note, 400) || null, nowIso(), id, s.id).run();
    if (r.meta.changes !== 1) return bad('too_late', 409);
    await log(env, null, 'stay:rated', 'guest', { order: id, stars, room: s.room });
    return json({ ok: true, review: stars >= 4 ? REVIEW_URL : null });
  }
  if (p === '/api/stay/prefs' && request.method === 'POST') {                 // Do not disturb, and allergies the guest tells us
    const body = await request.json().catch(() => null) || {};
    if (body.dnd !== undefined) await env.DB.prepare('UPDATE stays SET dnd_at = ? WHERE id = ?').bind(body.dnd ? nowIso() : null, s.id).run();
    if (body.allergies !== undefined) await env.DB.prepare('UPDATE stays SET allergies = ? WHERE id = ?').bind(clean(body.allergies, 300) || null, s.id).run();
    return json({ ok: true });
  }
  if (p === '/api/stay/cancel' && request.method === 'POST') {
    const body = await request.json().catch(() => null) || {}, id = int(body.id, 1, 1e9);
    const r = await env.DB.prepare(`UPDATE orders SET status = 'cancelled', updated_at = ?, updated_by = 'guest' WHERE id = ? AND stay = ? AND status = 'new'`).bind(nowIso(), id || 0, s.id).run();
    if (r.meta.changes !== 1) return bad('too_late', 409);
    await env.DB.prepare('DELETE FROM spa_busy WHERE order_id = ?').bind(id).run(); return json({ ok: true });
  }
  return bad('not_found', 404);
}
// ---------- Audrey's Spa for website guests (/spa/) ----------
// The same spa day as the in-house page: a booked time is a row in spa_busy, so a website guest, an in-house guest and
// a time the spa blocked can never overlap. One treatment is booked at once and paid at the spa. A treatment for two
// (the ones with `notice` in the menu, today the Couples Massage) stays a request that the team answers.
// Needs migrations/2026-12-17-spa-online.sql (spa_busy.booking_id, bookings.extra).
const SPA = 'Audrey’s Spa';
const spaExtra = b => { try { return JSON.parse(b.extra || '{}') || {}; } catch (e) { return {}; } };
const spaAdds = x => (x.items || []).slice(1).map(i => i[0].replace(' (add-on)', ''));
const usd = n => '$' + (n % 1 ? n.toFixed(2) : n);
const withTax = n => Math.round(n * 1.25 * 100) / 100;                          // 10% government tax and 15% service charge, as on the room bill
function spaChoice(M, body, addons = true) {                                    // the treatment and its add-ons, priced from the menu, never from the page
  const it = M.spa.flatMap(g => g.items).find(x => x.n === body.treatment && x.min === +body.min);
  const add = (addons && Array.isArray(body.addons) ? body.addons : []).slice(0, 6).map(n => M.addons.find(a => a.n === n));
  if (!it || add.some(a => !a) || new Set(add).size !== add.length) return null;
  const min = it.min + add.reduce((n, a) => n + a.min, 0), price = it.p + add.reduce((n, a) => n + a.p, 0);
  return { it, add, min, price, total: withTax(price), title: it.n + ', ' + it.min + ' min' };
}
function spaDateWhy(date) { const today = jmParts().date; return !DAY.test(date) ? 'date' : date < today ? 'past' : date > lastDay() ? 'too_far' : null; }
const either = (fresh, old) => fresh().catch(old);                             // until the migration has run, the statement from before it still works
async function spaMenu(env) {
  const [S, M] = await Promise.all([settings(env), roomMenu(env)]);
  return json({ ok: true, today: jmParts().date, last: lastDay(), hours: M.spaHours, note: M.spaNote, lead: S.spa.lead, cancelHours: S.spa.cancel, addons: M.addons,
    groups: M.spa.map(g => ({ t: g.t, items: g.items.map(x => ({ n: x.n, min: x.min, p: x.p, d: x.d, ...(x.notice ? { request: x.notice } : {}) })) })) });
}
// min = the whole visit in minutes, add-ons included. req = hours of notice for a treatment that is a request: any time of the spa day can be asked for.
async function spaCalendar(env, url) {
  const [S, M] = await Promise.all([settings(env), roomMenu(env)]), today = jmParts().date;
  const from = DAY.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : today;
  const days = Math.min(62, Math.max(1, +url.searchParams.get('days') || 42)), to = addDays(from, days - 1);
  const min = int(url.searchParams.get('min'), 15, 480), req = int(url.searchParams.get('req') || 0, 1, 72); if (!min) return bad('format');
  const busy = req ? [] : (await env.DB.prepare('SELECT date, start, end FROM spa_busy WHERE date BETWEEN ? AND ?').bind(from, to).all()).results, by = {}, out = [];
  for (const x of busy) (by[x.date] = by[x.date] || []).push(x);
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i), left = spaDateWhy(d) ? 0 : spaTimes(by[d] || [], d, min, req ? 1 : S.spaRooms, M.spaHours, req || S.spa.lead).length;
    out.push({ date: d, open: left > 0, left });
  }
  return json({ ok: true, today, last: lastDay(), days: out });
}
async function spaSlots(env, url) {                                             // every start of the spa day; open = free and far enough ahead
  const date = url.searchParams.get('date') || '', why = spaDateWhy(date); if (why) return bad(why);
  const min = int(url.searchParams.get('min'), 15, 480), req = int(url.searchParams.get('req') || 0, 1, 72); if (!min) return bad('format');
  const [S, M] = await Promise.all([settings(env), roomMenu(env)]), mine = await findByToken(env, url);   // the guest's own booking, when they are moving it
  const free = req ? spaTimes([], date, min, 1, M.spaHours, req) : await spaFree(env, date, min, S.spaRooms, M.spaHours, S.spa.lead, mine && mine.product === 'spa' ? mine.id : 0);
  return json({ ok: true, date, slots: spaTimes([], date, min, 1, M.spaHours, -1e6).map(t => ({ t, label: to12(t), open: free.includes(t) })) });
}
function spaAnswer(env, b, emailed) {
  const x = spaExtra(b);
  return json({ ok: true, emailed, code: b.code, manage: manageLink(env, b), date: b.date, time: to12(b.slot), until: to12(x.end), treatment: x.title, addons: spaAdds(x), price: x.price, due: x.total });
}
async function bookSpa(env, request) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  if (body.website) return json({ ok: true, code: 'SP-OK' });                 // honeypot
  if (!await humanOk(env, body)) return bad('check');
  const [S, M] = await Promise.all([settings(env), roomMenu(env)]), c = spaChoice(M, body); if (!c) return bad('format');
  if (c.it.notice) return bad('request');                                       // for two: the team arranges it, see spaRequest
  const date = clean(body.date, 10), start = clean(body.start, 5), why = spaDateWhy(date); if (why) return bad(why);
  if (!HM.test(start)) return bad('slot');
  const g = readGuest(body); if (g.error) return bad(g.error);
  const idem = clean(body.idem, 64) || null, again = () => idem ? env.DB.prepare(`SELECT * FROM bookings WHERE idem = ? AND product = 'spa'`).bind(idem).first() : null;
  const prev = await again(); if (prev) return spaAnswer(env, prev, true);    // a double tap never makes a second booking
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE email = ? AND created_at > ?').bind(g.email, new Date(Date.now() - 864e5).toISOString()).first();
  if (recent.n >= 5) return bad('too_many_today');
  if (!(await spaFree(env, date, c.min, S.spaRooms, M.spaHours, S.spa.lead)).includes(start)) return bad('taken', 409);
  // The time is taken first, in one statement: it goes in only while fewer than `rooms` treatments overlap it.
  const end = toHm(toMinJ(start) + c.min), now = nowIso();
  const busy = await env.DB.prepare(`INSERT INTO spa_busy (date, start, end, note, created_by, created_at) SELECT ?1, ?2, ?3, ?4, 'website', ?5
    WHERE (SELECT COUNT(*) FROM spa_busy WHERE date = ?1 AND start < ?3 AND end > ?2) < ?6`).bind(date, start, end, c.title, now, S.spaRooms).run();
  if (busy.meta.changes !== 1) return bad('taken', 409);
  const busyId = busy.meta.last_row_id, back = () => env.DB.prepare('DELETE FROM spa_busy WHERE id = ?').bind(busyId).run();
  const extra = JSON.stringify({ title: c.title, min: c.min, end, items: [[c.it.n, c.it.p], ...c.add.map(a => [a.n + ' (add-on)', a.p])], price: c.price, total: c.total });
  let saved = null;
  try {
    for (let attempt = 0; attempt < 4 && !saved; attempt++) {
      const code = randomCode('SP-'), token = randomToken();
      const r = await env.DB.prepare(`INSERT OR IGNORE INTO bookings (code, token, idem, product, date, slot, adults, guests, name, email, phone, heard, notes, status, channel, source, is_test, created_at, venue, extra)
        VALUES (?, ?, ?, 'spa', ?, ?, 1, 1, ?, ?, ?, ?, ?, 'confirmed', 'online', ?, ?, ?, ?, ?)`).bind(code, token, idem, date, start, g.name, g.email, g.phone,
        HEARD.includes(body.heard) ? body.heard : null, clean(body.notes, 500) || null, readSource(body), g.is_test, now, SPA, extra).run();
      if (r.meta.changes === 1) saved = { id: r.meta.last_row_id, code, token, product: 'spa', date, slot: start, name: g.name, email: g.email, phone: g.phone, notes: clean(body.notes, 500) || null, extra, status: 'confirmed' };
      else if (await again()) break;
    }
    if (saved) await env.DB.prepare('UPDATE spa_busy SET booking_id = ? WHERE id = ?').bind(saved.id, busyId).run();
  } catch (e) { await back().catch(() => {}); throw e; }
  if (!saved) { await back(); const twin = await again(); return twin ? spaAnswer(env, twin, true) : bad('server', 500); }
  await log(env, saved.id, 'booked', 'guest', { spa: c.title });
  return spaAnswer(env, saved, await sendSpa(env, saved, 'New spa booking', {}));
}
// One email about a spa booking. extra: { moved, previous } | { cancelled } | { reminder } | { request } | {}
// Without the form (FS_SPA) nothing is sent and nothing fails: the page gives the guest their link to keep.
async function sendSpa(env, b, subject, extra) {
  if (!env.FS_SPA) return false;
  const x = spaExtra(b), when = prettyDate(b.date) + ', ' + to12(b.slot), add = spaAdds(x);
  return formspark(env, env.FS_SPA, `${subject}: ${b.name}, ${x.title}, ${when}`, {
    update: extra.request ? 'We have your request: ' + x.title : extra.cancelled ? 'Your treatment at Audrey’s Spa is cancelled' : extra.reminder ? 'See you tomorrow at ' + to12(b.slot) + ' at Audrey’s Spa'
      : (extra.moved ? 'Your treatment has a new time: ' : 'Your treatment is booked: ') + when,
    ...(b.code ? { booking: b.code } : {}), name: b.name, first_name: b.name.split(/\s+/)[0], email: b.email, phone: b.phone || '', treatment: x.title, ...(add.length ? { addons: add.join(', ') } : {}),
    date: prettyDate(b.date).replace(/ (\d+), (\d{4})$/, ' $1, $2'), time: (to12(b.slot) + (x.end && !extra.request ? ' – ' + to12(x.end) : '')).replace(/ (AM|PM)/g, ' $1'),
    pay_at_spa: usd(x.total) + ' by card (' + usd(x.price) + ' plus 10% government tax and 15% service charge)',
    notes: b.notes || '', ...(b.code ? { manage: manageLink(env, b) } : { desk: deskUrl(env) + '#spa' }), book_again: (env.PUBLIC_URL || '') + '/spa/', ...extra,
  }, b.id || null, 'Spa booking');
}
async function moveSpa(env, S, b, body) {
  const M = await roomMenu(env), x = spaExtra(b), date = clean(body.date, 10), start = clean(body.slot, 5);
  if (!DAY.test(date) || !HM.test(start) || !x.min) return bad('slot');
  if (date === b.date && start === b.slot) return bad('same_date');
  const why = spaDateWhy(date); if (why) return bad(why);
  if (!(await spaFree(env, date, x.min, S.spaRooms, M.spaHours, S.spa.lead, b.id)).includes(start)) return bad('taken', 409);
  const end = toHm(toMinJ(start) + x.min);                                      // the old time is let go and the new one taken in the same statement
  const r = await env.DB.prepare(`UPDATE spa_busy SET date = ?1, start = ?2, end = ?3 WHERE booking_id = ?4
    AND (SELECT COUNT(*) FROM spa_busy o WHERE o.date = ?1 AND o.start < ?3 AND o.end > ?2 AND o.booking_id IS NOT ?4) < ?5`).bind(date, start, end, b.id, S.spaRooms).run();
  if (r.meta.changes !== 1) return bad('taken', 409);
  const extra = JSON.stringify({ ...x, end });
  await env.DB.prepare('UPDATE bookings SET date = ?, slot = ?, extra = ?, updated_at = ?, reminder_at = NULL WHERE id = ?').bind(date, start, extra, nowIso(), b.id).run();
  await log(env, b.id, 'moved', 'guest', { from: b.date + ' ' + b.slot, to: date + ' ' + start });
  const moved = { ...b, date, slot: start, extra };
  const emailed = await sendSpa(env, moved, 'Spa booking moved', { moved: 'Yes', previous: prettyDate(b.date) + ', ' + to12(b.slot) });
  return json({ ok: true, emailed, booking: publicView(moved, S) });
}
// A treatment for two is a request, as it is on the website's own form: it lands in the same list (Online Desk, Spa, Requests).
async function spaRequest(env, request) {
  let body; try { body = await request.json(); } catch (e) { return bad('format'); }
  if (body.website) return json({ ok: true });
  if (!await humanOk(env, body)) return bad('check');
  const M = await roomMenu(env), c = spaChoice(M, body, false); if (!c || !c.it.notice) return bad('format');
  const date = clean(body.date, 10), slot = clean(body.start, 5), why = spaDateWhy(date); if (why) return bad(why);
  if (!HM.test(slot) || !spaTimes([], date, c.min, 1, M.spaHours, c.it.notice).includes(slot)) return bad('too_late');
  const g = readGuest(body); if (g.error) return bad(g.error);
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM requests WHERE email = ? AND received_at > ?').bind(g.email, new Date(Date.now() - 864e5).toISOString()).first();
  if (recent.n >= 5) return bad('too_many_today');
  const notes = clean(body.notes, 500), idem = clean(body.idem, 64);
  const id = await addRequest(env, 'spa', { Treatments: c.it.n + ' · ' + c.it.min + ' min · ' + usd(c.it.p), For: '2 people', 'Preferred date': prettyDate(date), 'Time window': 'From ' + to12(slot), Notes: notes || '-',
    Name: g.name, email: g.email, 'Phone / WhatsApp': g.phone, 'Sent from': 'The spa booking page' }, { ext: idem ? 'web-' + idem : null });
  const emailed = !id || await sendSpa(env, { name: g.name, email: g.email, phone: g.phone, date, slot, notes, extra: JSON.stringify({ title: c.title, price: c.price, total: c.total }) }, 'Spa request', { request: 'Yes' });
  return json({ ok: true, emailed, request: true });
}
// The desk changes a website guest's spa booking: cancelling frees the time, un-cancelling takes it again if it is still free.
async function spaDeskStatus(env, S, b, status, override) {
  if (status === 'cancelled') await env.DB.prepare('DELETE FROM spa_busy WHERE booking_id = ?').bind(b.id).run();
  else if (status === 'confirmed' && b.status === 'cancelled') {
    const x = spaExtra(b), end = x.end || toHm(toMinJ(b.slot) + (x.min || 60));
    const r = await env.DB.prepare(`INSERT INTO spa_busy (date, start, end, note, created_by, created_at, booking_id) SELECT ?1, ?2, ?3, ?4, 'website', ?5, ?6
      WHERE ?7 = 1 OR (SELECT COUNT(*) FROM spa_busy WHERE date = ?1 AND start < ?3 AND end > ?2) < ?8`).bind(b.date, b.slot, end, x.title || SPA, nowIso(), b.id, override ? 1 : 0, S.spaRooms).run();
    if (r.meta.changes !== 1) return bad('full', 409, { left: 0 });
  }
  return null;
}

// The desk side: check-in and check-out, the orders, the spa day.
async function deskStay(env, path, method, body, url, who, me) {
  const S = await settings(env), mineDept = d => !DEPT_ACCESS[me.role] || DEPT_ACCESS[me.role].includes(d);
  if (path === '/api/desk/stays') {
    let made = null;
    if (method === 'POST') {
      const id = int(body.id, 1, 1e9);
      if (body.do === 'in') {
        const room = clean(body.room, 10), name = clean(body.name, 80), depart = clean(body.depart, 10), email = clean(body.email, 120).toLowerCase(), today = jmParts().date;
        if (!room) return bad('room'); if (name.length < 2) return bad('name'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad('email'); if (!DAY.test(depart) || depart < today || depart > addDays(today, 90)) return bad('date');
        if (await env.DB.prepare(`SELECT 1 FROM stays WHERE room = ? AND status = 'in'`).bind(room).first()) return bad('room_taken', 409);
        made = { code: roomCode(), token: randomToken() + randomToken() };
        const r = await env.DB.prepare(`INSERT INTO stays (room, name, email, phone, guests, arrive, depart, code, token, status, created_at, created_by, allergies, notes, visit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'in', ?, ?, ?, ?, ?)`)
          .bind(room, name, email || null, clean(body.phone, 40) || null, int(body.guests, 1, 12) || null, today, depart, await sha('code.' + made.code), await sha(made.token), nowIso(), who, clean(body.allergies, 300) || null, clean(body.notes, 600) || null, int(body.visit, 1, 99) || null).run();
        made.id = r.meta.last_row_id;
        await env.DB.prepare('UPDATE stays SET secret = ? WHERE id = ?').bind(await seal(env, { code: made.code, token: made.token }), made.id).run();
      } else if (body.do === 'code' && id) {
        made = { code: roomCode(), token: randomToken() + randomToken(), id };
        await env.DB.prepare(`UPDATE stays SET code = ?, token = ?, secret = ? WHERE id = ? AND status = 'in'`).bind(await sha('code.' + made.code), await sha(made.token), await seal(env, { code: made.code, token: made.token }), id).run();      // the old code stops working everywhere
      } else if ((body.do === 'show' || body.do === 'resend') && id) {          // the same code again: for a guest who lost it, or to send the email again
        const st = await env.DB.prepare(`SELECT secret FROM stays WHERE id = ? AND status = 'in'`).bind(id).first(), x = st && st.secret && await unseal(env, st.secret);
        if (!x) return bad('no_code', 404); made = { ...x, id, shown: true };
      } else if (body.do === 'out' && id) {
        await env.DB.prepare(`UPDATE stays SET status = 'out', closed_at = ? WHERE id = ?`).bind(nowIso(), id).run();
      } else if (body.do === 'edit' && id) {                                     // a typo at check-in, a new room, a longer stay
        const room = clean(body.room, 10), name = clean(body.name, 80), depart = clean(body.depart, 10), email = clean(body.email, 120).toLowerCase();
        if (!room) return bad('room'); if (name.length < 2) return bad('name'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad('email'); if (!DAY.test(depart) || depart < jmParts().date) return bad('date');
        if (await env.DB.prepare(`SELECT 1 FROM stays WHERE room = ? AND status = 'in' AND id != ?`).bind(room, id).first()) return bad('room_taken', 409);
        await env.DB.prepare(`UPDATE stays SET room = ?, name = ?, email = ?, phone = ?, guests = ?, depart = ?, allergies = ?, notes = ?, visit = ? WHERE id = ? AND status = 'in'`)
          .bind(room, name, email, clean(body.phone, 40) || null, int(body.guests, 1, 12) || null, depart, clean(body.allergies, 300) || null, clean(body.notes, 600) || null, int(body.visit, 1, 99) || null, id).run();
      } else if (body.do === 'dnd' && id) {                                      // the guest forgot to turn it off
        await env.DB.prepare('UPDATE stays SET dnd_at = NULL WHERE id = ?').bind(id).run();
      } else return bad('format');
      if (body.do !== 'show') await log(env, null, 'stay:' + body.do, who, { id: made ? made.id : id });
      if (made && (!made.shown || body.do === 'resend')) {                   // the welcome email: their code and their link
        const s = await env.DB.prepare('SELECT * FROM stays WHERE id = ?').bind(made.id).first();
        made.emailed = !!(s && s.email) && await formspark(env, env.FS_STAY, `Your stay: ${s.name}, Room ${s.room}`, {
          update: 'Welcome to Negril FootePrints Hotel, ' + s.name.split(/\s+/)[0], name: s.name, first_name: s.name.split(/\s+/)[0], email: s.email, room: s.room, code: made.code,
          depart: prettyDate(s.depart) + ', 12 PM', date: 'Room ' + s.room, guests: 'your code is inside', link: (env.PUBLIC_URL || '') + '/stay/#k=' + made.token, site: (env.PUBLIC_URL || '') + '/stay/' }, null, 'Your stay');
      }
    }
    const r = await env.DB.prepare(`SELECT s.id, s.room, s.name, s.email, s.phone, s.guests, s.arrive, s.depart, s.allergies, s.notes, s.visit, s.dnd_at, (SELECT COUNT(*) FROM orders o WHERE o.stay = s.id AND o.status != 'cancelled') AS orders
      FROM stays s WHERE s.status = 'in' ORDER BY s.room`).all();
    return json({ ok: true, stays: r.results, made });
  }
  if (path === '/api/desk/orders') {
    if (method === 'POST') {
      const id = int(body.id, 1, 1e9), st = ORDER_STATUS.includes(body.status) ? body.status : null; if (!id || !st) return bad('format');
      const o = await env.DB.prepare('SELECT dept FROM orders WHERE id = ?').bind(id).first(); if (!o || !mineDept(o.dept)) return bad('no_access', 403);
      if (body.posted !== undefined) await env.DB.prepare('UPDATE orders SET posted_at = ?, posted_by = ? WHERE id = ?').bind(body.posted ? nowIso() : null, body.posted ? who : null, id).run();
      else await env.DB.prepare(`UPDATE orders SET status = ?1, updated_at = ?2, updated_by = ?3, answered_at = COALESCE(answered_at, CASE WHEN ?1 != 'new' THEN ?2 END), answered_by = COALESCE(answered_by, CASE WHEN ?1 != 'new' THEN ?3 END) WHERE id = ?4`).bind(st, nowIso(), who, id).run();
      if (st === 'cancelled') await env.DB.prepare('DELETE FROM spa_busy WHERE order_id = ?').bind(id).run();
    }
    const since = new Date(Date.now() - 36 * 36e5).toISOString();
    const r = await env.DB.prepare(`SELECT o.*, s.room, s.name, s.depart, s.allergies, s.notes, s.visit, s.dnd_at, s.status AS stay_status FROM orders o JOIN stays s ON s.id = o.stay WHERE o.status IN ('new', 'doing', 'onway') OR o.created_at > ? ORDER BY o.id LIMIT 300`).bind(since).all();
    // How fast each team answered: the last 7 days, cancelled-before-answer left out
    const week = new Date(Date.now() - 7 * 864e5).toISOString(), a = await env.DB.prepare(`SELECT dept, created_at, answer_by, answered_at FROM orders WHERE created_at > ? AND dept IS NOT NULL AND NOT (status = 'cancelled' AND answered_at IS NULL)`).bind(week).all();
    const speed = {}; for (const x of a.results) { if (!mineDept(x.dept)) continue; const d = speed[x.dept] = speed[x.dept] || { all: 0, answered: 0, onTime: 0, minutes: [] };
      d.all++; if (x.answered_at) { d.answered++; if (x.answered_at <= x.answer_by) d.onTime++; d.minutes.push(Math.max(0, (Date.parse(x.answered_at) - Date.parse(x.answer_by)) / 60e3 + ANSWER_MIN)); } }
    for (const k of Object.keys(speed)) { const m = speed[k].minutes.sort((p, q) => p - q); speed[k].median = m.length ? Math.round(m[Math.floor(m.length / 2)]) : null; delete speed[k].minutes; }
    const boss = MANAGERS.includes(me.role), hide = x => boss ? x : { ...x, rating: null, rating_note: null };
    const rooms = (await env.DB.prepare(`SELECT id, room, name, depart, allergies, notes, visit, dnd_at FROM stays WHERE status = 'in' ORDER BY room`).all()).results;
    return json({ ok: true, fee: S.roomFee, now: nowIso(), answerMin: ANSWER_MIN, speed, rooms, boss,
      ...(boss ? { report: await roomReport(env, url.searchParams.get('day') || addDays(jmParts().date, -1)), ratings: await recentRatings(env) } : {}),
      orders: r.results.filter(x => mineDept(x.dept)).map(x => hide({ ...x, items: JSON.parse(x.items || '[]') })) });
  }
  if (path === '/api/desk/spa') {
    const date = DAY.test(url.searchParams.get('date') || body.date || '') ? (url.searchParams.get('date') || body.date) : jmParts().date;
    if (method === 'POST') {
      if (body.do === 'block') { const a = clean(body.start, 5), b = clean(body.end, 5); if (!HM.test(a) || !HM.test(b) || b <= a) return bad('slot');
        await env.DB.prepare('INSERT INTO spa_busy (date, start, end, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(date, a, b, clean(body.note, 120) || 'Busy', who, nowIso()).run(); }
      else if (body.do === 'free') { const id = int(body.id, 1, 1e9) || 0;     // a website guest's time is freed by cancelling the booking, never here
        await either(() => env.DB.prepare('DELETE FROM spa_busy WHERE id = ? AND order_id IS NULL AND booking_id IS NULL').bind(id).run(), () => env.DB.prepare('DELETE FROM spa_busy WHERE id = ? AND order_id IS NULL').bind(id).run()); }
      else return bad('format');
    }
    const old = `SELECT b.id, b.date, b.start, b.end, b.note, b.order_id, b.created_by, o.title, o.status, s.room, s.name FROM spa_busy b LEFT JOIN orders o ON o.id = b.order_id LEFT JOIN stays s ON s.id = o.stay
      WHERE b.date = ? ORDER BY b.start`;
    // w_ = a guest who booked on the website (/spa/): name, contacts and what they pay at the spa
    const r = await either(() => env.DB.prepare(old.replace(' FROM spa_busy b', `, b.booking_id, w.code AS w_code, w.name AS w_name, w.email AS w_email, w.phone AS w_phone, w.notes AS w_notes, w.status AS w_status, w.is_test AS w_test, w.extra AS w_extra
      FROM spa_busy b LEFT JOIN bookings w ON w.id = b.booking_id`)).bind(date).all(), () => env.DB.prepare(old).bind(date).all());
    return json({ ok: true, date, rooms: S.spaRooms, lead: S.spa.lead, cancel: S.spa.cancel, list: r.results.filter(x => x.status !== 'cancelled').map(x => { if (!x.booking_id) return x;
      const e = spaExtra({ extra: x.w_extra }); return { ...x, w_extra: undefined, title: e.title || x.note, w_addons: spaAdds(e), w_due: e.total }; }) });
  }
  return bad('not_found', 404);
}

// ---------- who sees what ----------
// see = sections a person can open; manage = sections whose settings they can change (closed days, limits, special evenings, events).
const SECTIONS = ['guests', 'orders', 'daypass', 'gatsbys', 'blushys', 'rooms', 'celebrations', 'retreats', 'spa'];
const ROLES = {
  admin: { see: SECTIONS, manage: [...SECTIONS, 'events'] },
  fb: { see: ['orders', 'gatsbys', 'blushys'], manage: ['gatsbys'] },
  spa: { see: ['spa'], manage: [] },                                // Audrey’s Spa: the spa day and spa requests
  events: { see: ['celebrations', 'retreats'], manage: ['events'] },
  reservations: { see: ['rooms'], manage: [], shared: true },      // shared = one sign-in for a team
  frontdesk: { see: SECTIONS, manage: [], shared: true },
  owner: { see: SECTIONS, manage: [], readonly: true },            // looks at everything, changes nothing
};
const SECTION_OF = { unfinished: 'rooms', rooms: 'rooms', celebrations: 'celebrations', retreats: 'retreats', spa: 'spa', group: 'gatsbys', waitlist: 'gatsbys', daypass: 'daypass', table: 'gatsbys' };
const person = p => ({ id: p.id, name: p.name, email: p.email, role: p.role, ...(ROLES[p.role] || { see: [], manage: [] }) });
// Every request to the desk passes here first. Anything not named is refused.
async function allowed(env, me, path, method, url, body) {
  const see = x => me.see.includes(x), man = x => me.manage.includes(x), post = method === 'POST', sec = (body.product || url.searchParams.get('product')) === 'table' ? 'gatsbys' : 'daypass';
  if (me.readonly && method !== 'GET' && path !== '/api/desk/logout') return false;
  switch (path.slice('/api/desk/'.length)) {
    case 'me': case 'home': case 'overview': case 'find': case 'logout': return true;      // these show only the person's own sections
    case 'day': case 'add': return see('daypass');
    case 'status': { const b = await env.DB.prepare('SELECT product FROM bookings WHERE id = ?').bind(int(body.id, 1, 1e9) || 0).first(); return !b || see(SECTION_OF[b.product]); }
    case 'closures': return post ? man(sec) : see(sec);
    case 'month': return see(url.searchParams.get('product') === 'table' ? 'gatsbys' : 'daypass');
    case 'export': return man(sec);
    case 'settings': return post ? man('daypass') : see('daypass') || see('gatsbys');
    case 'tables': case 'tables/add': case 'tables/assign': return see('gatsbys');
    case 'tables/settings': case 'plan': return man('gatsbys');
    case 'evenings': return post ? man('gatsbys') : see('gatsbys');
    case 'planner': return post ? man('events') : see('celebrations') || see('retreats');
    case 'requests': return see(SECTION_OF[url.searchParams.get('kind')]);
    case 'request/add': return see(SECTION_OF[body.kind]);
    case 'request': { const q = await env.DB.prepare('SELECT kind FROM requests WHERE id = ?').bind(int(post ? body.id : url.searchParams.get('id'), 1, 1e9) || 0).first(); return !q || see(SECTION_OF[q.kind]); }
    case 'stays': return see('guests');
    case 'orders': return see('orders') || see('spa');
    case 'spa': return see('spa');
    case 'spa/settings': return man('spa');
    case 'export-requests': return me.role === 'admin' || me.role === 'owner';
    case 'team': return me.role === 'admin';
    default: return false;
  }
}

// ---------- signing in ----------
// Each person has their own password. The browser turns it into a long key (PBKDF2, 600,000 rounds) and sends only the key; we keep a salted hash of that.
// The old shared password opens the desk only until the first manager has chosen a password of their own. Then it stops working.
function sessionKey(env) { return 'fp-desk-v1|' + (env.DESK_PASSWORD || '') + '|' + (env.SESSION_SECRET || ''); }
const setupOpen = async env => !(await env.DB.prepare(`SELECT 1 FROM people WHERE role = 'admin' AND active = 1 AND hash IS NOT NULL`).first());
const SETUP = { id: 0, name: '', email: '', role: 'admin', setup: true, ...ROLES.admin };
async function whoIs(env, request) {
  if (!env.DESK_PASSWORD) return null;
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)fpdesk=([^;]+)/); if (!m) return null;
  const v = decodeURIComponent(m[1]).split('.');
  if (v.length === 2) return Date.now() < +v[0] && v[1] === await hmac(sessionKey(env), 'desk.' + v[0]) && await setupOpen(env) ? SETUP : null;
  const [id, exp, sig] = v; if (!/^\d+$/.test(id) || !sig || !(Date.now() < +exp)) return null;
  const p = await env.DB.prepare('SELECT * FROM people WHERE id = ? AND active = 1 AND hash IS NOT NULL').bind(+id).first();
  if (!p || sig !== await hmac(sessionKey(env) + '|' + p.hash, `desk.${id}.${exp}`)) return null;      // a new password or switched-off access signs every device out
  if (!p.last_seen || Date.now() - Date.parse(p.last_seen) > 36e5) await env.DB.prepare('UPDATE people SET last_seen = ? WHERE id = ?').bind(nowIso(), p.id).run();
  return person(p);
}
const cookie = v => ({ 'set-cookie': `fpdesk=${encodeURIComponent(v)}; Path=/; Max-Age=${14 * 86400}; HttpOnly; Secure; SameSite=Strict` });   // two weeks on that device
async function signIn(env, p) {
  const exp = Date.now() + 14 * 864e5; await env.DB.prepare('UPDATE people SET last_seen = ? WHERE id = ?').bind(nowIso(), p.id).run();
  return json({ ok: true }, 200, cookie(`${p.id}.${exp}.` + await hmac(sessionKey(env) + '|' + p.hash, `desk.${p.id}.${exp}`)));
}
const KEY = /^[0-9a-f]{64}$/;
async function deskLogin(env, request) {
  if (!env.DESK_PASSWORD) return bad('not_set_up', 503);
  const body = await request.json().catch(() => null) || {}, ip = request.headers.get('cf-connecting-ip') || 'x', email = clean(body.email, 120).toLowerCase(), acc = 'a:' + email, since = Date.now() - 15 * 60e3;
  const f = await env.DB.prepare('SELECT SUM(ip = ?1) AS ip, SUM(ip = ?2) AS acc FROM login_fail WHERE at > ?3').bind(ip, acc, since).first();
  if (f.ip >= 20 || (email && f.acc >= 8)) return bad('wait', 429);                                   // the hotel's computers share one address, so it gets more tries
  const wrong = async () => { await env.DB.batch([ip].concat(email ? acc : []).map(x => env.DB.prepare('INSERT INTO login_fail (ip, at) VALUES (?, ?)').bind(x, Date.now()))); return bad('password', 401); };
  if (!email) {                                            // the shared password, for the first set-up only
    if (!await setupOpen(env)) return wrong();
    if (await hmac(sessionKey(env), 'pw.' + String(body.password || '')) !== await hmac(sessionKey(env), 'pw.' + env.DESK_PASSWORD)) return wrong();
    const exp = Date.now() + 864e5; return json({ ok: true }, 200, cookie(exp + '.' + await hmac(sessionKey(env), 'desk.' + exp)));
  }
  const p = await env.DB.prepare('SELECT * FROM people WHERE email = ? AND active = 1 AND hash IS NOT NULL').bind(email).first();
  if (!p || !KEY.test(body.key || '') || await sha(p.salt + '.' + body.key) !== p.hash) return wrong();
  return signIn(env, p);
}
async function deskJoin(env, request) {                    // the personal link: shows whose it is, then takes the new password once
  const body = await request.json().catch(() => null) || {}, token = String(body.token || ''); if (!/^[\w-]{30,80}$/.test(token)) return bad('link', 404);
  const p = await env.DB.prepare('SELECT * FROM people WHERE invite = ? AND invite_exp > ? AND active = 1').bind(await sha(token), Date.now()).first(); if (!p) return bad('link', 404);
  if (body.key === undefined) return json({ ok: true, name: p.name, email: p.email });
  if (!KEY.test(body.key)) return bad('format');
  const salt = randomToken(), hash = await sha(salt + '.' + body.key);
  const r = await env.DB.prepare('UPDATE people SET salt = ?, hash = ?, invite = NULL, invite_exp = NULL WHERE id = ? AND invite = ?').bind(salt, hash, p.id, p.invite).run();
  if (r.meta.changes !== 1) return bad('link', 404);
  await log(env, null, 'password', p.name); return signIn(env, { ...p, hash });
}
async function deskTeam(env, method, body, me) {           // managers only
  let link = null;
  if (method === 'POST') {
    const id = int(body.id, 1, 1e9), p = id && await env.DB.prepare('SELECT * FROM people WHERE id = ?').bind(id).first(); if (body.do !== 'add' && !p) return bad('not_found', 404);
    if (body.do === 'add') {
      const name = clean(body.name, 60), email = clean(body.email, 120).toLowerCase(); if (name.length < 2) return bad('name'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad('email'); if (!Object.hasOwn(ROLES, body.role)) return bad('format');
      const r = await env.DB.prepare('INSERT OR IGNORE INTO people (name, email, role, added_at, added_by) VALUES (?, ?, ?, ?, ?)').bind(name, email, body.role, nowIso(), me.name || 'setup').run(); if (r.meta.changes !== 1) return bad('exists', 409);
    } else if (body.do === 'link') {
      if (!p.active) return bad('off'); link = randomToken() + randomToken();
      await env.DB.prepare('UPDATE people SET invite = ?, invite_exp = ? WHERE id = ?').bind(await sha(link), Date.now() + 7 * 864e5, id).run();
    } else if (body.do === 'role' || body.do === 'active') {
      if (id === me.id) return bad('self');                // so a manager can't lock everyone out
      if (body.do === 'role') { if (!Object.hasOwn(ROLES, body.role)) return bad('format'); await env.DB.prepare('UPDATE people SET role = ? WHERE id = ?').bind(body.role, id).run(); }
      else await env.DB.prepare('UPDATE people SET active = ?, invite = NULL, invite_exp = NULL' + (body.active ? '' : ', hash = NULL, salt = NULL') + ' WHERE id = ?').bind(body.active ? 1 : 0, id).run();
    } else return bad('format');
    await log(env, null, 'team:' + body.do, me.name || 'setup', { person: p ? p.name : clean(body.name, 60), role: body.role, active: body.active });
  }
  const r = await env.DB.prepare('SELECT id, name, email, role, active, hash IS NOT NULL AS ready, CASE WHEN invite_exp > ? THEN invite_exp END AS invited, last_seen FROM people ORDER BY active DESC, id').bind(Date.now()).all();
  return json({ ok: true, people: r.results, link });
}

async function deskApi(env, request, url, path, me) {
  const method = request.method, body = method === 'POST' ? await request.json().catch(() => null) || {} : {};
  if (!await allowed(env, me, path, method, url, body)) return bad('no_access', 403);
  if (path === '/api/desk/me') return json({ ok: true, me: { ...me, id: undefined }, site: env.PUBLIC_URL || url.origin, desk: deskUrl(env) });
  if (path === '/api/desk/team') return deskTeam(env, method, body, me);
  const S = await settings(env);
  const who = me.shared ? (clean(body.who, 30) ? clean(body.who, 30) + ', ' : '') + me.name : me.name || 'desk';   // a team that shares one sign-in types who is working
  const product = (body.product || url.searchParams.get('product')) === 'table' ? 'table' : 'daypass';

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
  if (path === '/api/desk/status' && method === 'POST') {
    const status = ['confirmed', 'arrived', 'noshow', 'cancelled'].includes(body.status) ? body.status : null;
    const id = int(body.id, 1, 1e9); if (!status || !id) return bad('format');
    const b = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first(); if (!b) return bad('not_found', 404);
    if (b.product === 'spa') { const no = await spaDeskStatus(env, S, b, status, !!body.override); if (no) return no; }
    else if (status === 'confirmed' && b.status === 'cancelled') {             // un-cancel only if the day still has room
      const left = b.product === 'table' ? await tableDay(env, S, b.date).then(d => d.cap - d.booked) : await placesLeft(env, S, b.date);
      if (left < b.guests && !body.override) return bad('full', 409, { left });
      if (b.table_no) await env.DB.prepare('UPDATE bookings SET table_no = NULL WHERE id = ?').bind(id).run();   // someone else may have that table now
    }
    await env.DB.prepare(`UPDATE bookings SET status = ?, updated_at = ?, cancelled_at = CASE WHEN ? = 'cancelled' THEN ? ELSE cancelled_at END,
      cancelled_by = CASE WHEN ? = 'cancelled' THEN 'desk' ELSE cancelled_by END WHERE id = ?`)
      .bind(status, nowIso(), status, nowIso(), status, id).run();
    await log(env, id, 'status:' + status, who);
    if (status === 'cancelled' && b.email && body.notify && !OLD[b.channel]) {
      const gone = { cancelled: 'By the front desk' };
      await (b.product === 'spa' ? sendSpa(env, b, 'Spa booking cancelled', gone) : b.product === 'table' ? sendTable(env, b, 'Table cancelled', gone) : sendBooking(env, b, S, 'Day Pass cancelled', gone));
    }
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
      await log(env, saved.id, 'booked', who, { guests: saved.guests, override: !!body.override });
      if (saved.email && body.notify) await sendBooking(env, saved, S, 'New Day Pass', {});
    }
    return json({ ok: true, code: saved.code });
  }
  if (path === '/api/desk/closures') {
    if (method === 'POST') {
      const date = clean(body.date, 10); if (!DAY.test(date)) return bad('date');
      if (body.remove) await env.DB.prepare('DELETE FROM closures WHERE product = ? AND date = ?').bind(product, date).run();
      else await env.DB.prepare(`INSERT OR REPLACE INTO closures (product, date, reason, added_at) VALUES (?, ?, ?, ?)`)
        .bind(product, date, clean(body.reason, 80) || 'Closed', nowIso()).run();
      await log(env, null, body.remove ? 'reopened' : 'closed', who, { product, date });
    }
    const r = await env.DB.prepare(`SELECT c.date, c.reason, (SELECT COALESCE(SUM(guests),0) FROM bookings b WHERE b.product = c.product
      AND b.date = c.date AND b.status IN ('confirmed','arrived')) AS booked FROM closures c WHERE c.product = ? AND c.date >= ? ORDER BY c.date`)
      .bind(product, jmParts().date).all();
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
      await log(env, null, 'settings', who, { limit: lim, max });
    }
    return json({ ok: true, settings: await settings(env) });
  }
  if (path === '/api/desk/export') {
    const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : jmParts().date.slice(0, 7);
    const cols = ['code', 'date', 'slot', 'venue', 'area', 'adults', 'children', 'infants', 'guests', 'occasion', 'status', 'channel', 'heard', 'source', 'is_test', 'created_at'];
    const r = await env.DB.prepare(`SELECT ${cols.join(', ')} FROM bookings WHERE product = ? AND substr(date, 1, 7) = ? ORDER BY date, slot, created_at`).bind(product, month).all();
    return csvFile(r.results, cols, `${product === 'table' ? 'tables' : 'daypass'}-${month}.csv`);
  }
  if (path === '/api/desk/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': 'fpdesk=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });
  }
  return deskMore(env, request, url, path, S, method, body, who, me);
}

// ---------- scheduled jobs ----------
async function reminders(env) {                          // Day Pass and tables, the evening before
  const S = await settings(env);
  const tomorrow = addDays(jmParts().date, 1), sent = [];
  const r = await env.DB.prepare(`SELECT * FROM bookings WHERE date = ? AND status = 'confirmed'
    AND reminder_at IS NULL AND email IS NOT NULL AND purged_at IS NULL ORDER BY id LIMIT 40`).bind(tomorrow).all();
  for (const b of r.results) {
    const ok = b.product === 'spa' ? await sendSpa(env, b, 'Spa reminder', { reminder: 'Yes' }) : b.product === 'table' ? await sendTable(env, b, 'Table reminder', { reminder: 'Yes' })
      : await formspark(env, env.FS_REMINDER, 'Day Pass reminder: ' + b.name, { update: 'See you tomorrow at Negril FootePrints Hotel', ...mailFields(env, b, S), reminder: 'Yes' }, b.id);
    if (ok) sent.push(b.id);
  }
  if (sent.length) await env.DB.prepare(`UPDATE bookings SET reminder_at = ? WHERE id IN (${sent.join(',')})`).bind(nowIso()).run();
}
async function morningList(env) {
  const S = await settings(env); const today = jmParts().date;
  const [r, t, w] = await Promise.all([
    env.DB.prepare(`SELECT * FROM bookings WHERE product = 'daypass' AND date = ? AND status = 'confirmed' ORDER BY name`).bind(today).all(),
    env.DB.prepare(`SELECT * FROM bookings WHERE product = 'table' AND date = ? AND status = 'confirmed' ORDER BY slot, name`).bind(today).all(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM requests WHERE status = 'new' AND kind != 'waitlist' AND purged_at IS NULL`).first(),
  ]);
  const people = r.results.reduce((n, b) => n + b.guests, 0);
  const lines = r.results.map(b => `${b.name} · ${guestsText(b)} · ${totalDue(b, S) ? money(totalDue(b, S)) + ' to pay' : 'free'} · ${b.code}${b.notes ? ' · ' + b.notes : ''}`);
  const tables = t.results.map(b => `${to12(b.slot)} · ${b.name} · ${guestsWord(b.guests)}${b.area ? ' · ' + areaText(b.area).toLowerCase() : ''} · ${b.code}${b.notes ? ' · ' + b.notes : ''}`);
  await formspark(env, env.FS_SUMMARY, `Day Pass today: ${people} ${people === 1 ? 'person' : 'people'}`, {
    date: prettyDate(today), people: `${people} of ${S.limit}`, bookings: r.results.length,
    list: lines.length ? lines.join('\n') : 'No Day Pass bookings today.',
    ...(tables.length ? { dinner: `${t.results[0].venue}\n${tables.join('\n')}` } : {}), ...(w.n ? { requests_to_answer: w.n } : {}), ...reportLines(await roomReport(env, addDays(today, -1))), desk: deskUrl(env),
  });
}
async function purge(env) {
  const cutoff = addDays(jmParts().date, -366);
  await env.DB.prepare(`UPDATE bookings SET name = 'Guest', email = NULL, phone = NULL, notes = NULL, token = 'x', purged_at = ?
    WHERE date < ? AND purged_at IS NULL`).bind(nowIso(), cutoff).run();
  await env.DB.prepare(`UPDATE requests SET name = 'Guest', email = NULL, phone = NULL, note = NULL, data = NULL, purged_at = ?
    WHERE received_at < ? AND purged_at IS NULL`).bind(nowIso(), cutoff).run();
  await env.DB.prepare(`UPDATE stays SET name = 'Guest', email = NULL, phone = NULL, status = 'out' WHERE depart < ? AND name != 'Guest'`).bind(cutoff).run();
  await env.DB.prepare(`UPDATE orders SET note = NULL WHERE created_at < ?`).bind(cutoff + 'T00:00:00Z').run();
  await env.DB.prepare(`UPDATE stays SET status = 'out', closed_at = ? WHERE status = 'in' AND depart < ?`).bind(nowIso(), addDays(jmParts().date, -7)).run();   // forgotten check-outs
  await env.DB.prepare('DELETE FROM login_fail WHERE at < ?').bind(Date.now() - 864e5).run();
}

// ---------- router ----------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    // Two addresses, one service: guests book on PUBLIC_URL, the team works on DESK_URL. Until DESK_URL is set, everything stays in one place.
    const team = env.DESK_URL && url.origin === env.DESK_URL;
    if (env.DESK_URL && !p.startsWith('/api/') && !/^\/(assets|img)\//.test(p)) {
      if (team && p.startsWith('/desk')) return Response.redirect(env.DESK_URL + '/', 302);
      if (team && /^\/(table|daypass|manage|stay|spa)\b/.test(p)) return Response.redirect(env.PUBLIC_URL + p + url.search, 302);
      if (!team && p.startsWith('/desk')) return Response.redirect(env.DESK_URL + '/', 302);
      if (!team && url.origin !== env.PUBLIC_URL) return Response.redirect(env.PUBLIC_URL + p + url.search, 302);
    }
    if (env.DESK_URL && !team && p.startsWith('/api/desk/')) return bad('not_found', 404);      // the desk answers only at its own address
    try {
      if (p === '/api/daypass/calendar') return await calendar(env, url);
      if (p === '/api/daypass/book' && request.method === 'POST') return await book(env, request);
      if (p === '/api/table/calendar') return await tableCalendar(env, url);
      if (p === '/api/table/day') return await tableSlots(env, url);
      if (p === '/api/table/book' && request.method === 'POST') return await bookTable(env, request);
      if (p === '/api/table/group' && request.method === 'POST') return await groupTable(env, request);
      if (p === '/api/spa/menu') return await spaMenu(env);
      if (p === '/api/spa/calendar') return await spaCalendar(env, url);
      if (p === '/api/spa/day') return await spaSlots(env, url);
      if (p === '/api/spa/book' && request.method === 'POST') return await bookSpa(env, request);
      if (p === '/api/spa/request' && request.method === 'POST') return await spaRequest(env, request);
      if (p.startsWith('/api/form/') && request.method === 'POST') return await formHook(env, request, p);
      if (p.startsWith('/api/hook/') && request.method === 'POST') return await hook(env, request, p);
      if (p === '/api/booking') return await getBooking(env, url);
      if (p === '/api/booking/cancel' && request.method === 'POST') return await guestCancel(env, request, url);
      if (p === '/api/booking/move' && request.method === 'POST') return await guestMove(env, request, url);
      if (p.startsWith('/api/stay/')) return await stayApi(env, request, url, p);
      if (p === '/api/desk/login' && request.method === 'POST') return await deskLogin(env, request);
      if (p.startsWith('/api/desk/')) {
        if (p === '/api/desk/join' && request.method === 'POST') return await deskJoin(env, request);
        if (p === '/api/desk/state') return json({ ok: true, setup: await setupOpen(env) });
        const me = await whoIs(env, request); if (!me) return bad('signin', 401);
        return await deskApi(env, request, url, p, me);
      }
      if (p.startsWith('/api/')) return bad('not_found', 404);
    } catch (e) {
      console.log('error', p, e && e.stack);
      return bad('server', 500);
    }
    if (p === '/' && !team) return Response.redirect(url.origin + '/daypass/' + url.search, 302);
    const res = await env.ASSETS.fetch(team && p === '/' ? new Request(url.origin + '/desk/', request) : request);
    const h = new Headers(res.headers);
    h.set('x-robots-tag', 'noindex');                     // booking pages stay out of search
    if (team || p.startsWith('/desk') || p.startsWith('/manage')) { if (!/^\/(assets|img)\//.test(p)) h.set('cache-control', 'no-store'); h.set('x-frame-options', 'DENY'); }
    return new Response(res.body, { status: res.status, headers: h });
  },
  async scheduled(event, env, ctx) {
    if (event.cron === '0 23 * * *') ctx.waitUntil(reminders(env));
    else if (event.cron === '0 12 * * *') ctx.waitUntil(morningList(env));
    else if (event.cron === '0 9 1 * *') ctx.waitUntil(purge(env));
  },
};
