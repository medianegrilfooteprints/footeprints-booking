// FootePrints Online Desk. One page, a section per tab; the address keeps the tab (#daypass, #gatsbys, #rooms…).
(function(){
  var $ = function(id){ return document.getElementById(id); };
  var page = $('page'), tab = 'home', day = {}, counts = {}, showAll = {}, openReq = null, draft = null, openList = {}, ovMonth = null, clash = {}, plannerReload = null;
  var TABS = [['home','Home'],['orders','Orders'],['guests','In-house'],['daypass','Day Pass'],['gatsbys','Gatsby’s'],['blushys','Blushy’s'],['rooms','Rooms'],['celebrations','Celebrations'],['retreats','Retreats'],['spa','Spa'],['team','Team']];
  var KIND = { unfinished:'Unfinished bookings', rooms:'Rooms', celebrations:'Celebrations', retreats:'Retreats', spa:'Spa', group:'Group table', waitlist:'Special evening' };
  var TAB_OF = { unfinished:'rooms', rooms:'rooms', celebrations:'celebrations', retreats:'retreats', spa:'spa', group:'gatsbys', waitlist:'gatsbys' };
  var ST = { 'new':'New', replied:'Replied', held:'Held for guest', confirmed:'Confirmed', declined:'Declined', quiet:'No answer from guest', closed:'Closed' };
  var BST = { confirmed:'Booked', arrived:'Arrived', noshow:'No-show', cancelled:'Cancelled' };
  var HERO = {
    daypass:['/img/daypass-pool.webp','Beach and infinity pool, 9 AM – 5 PM','Day <em>Pass</em>'],
    gatsbys:['/img/desk-gatsbys.webp','Dinner bookings','Gatsby’s <em>Restaurant</em>'],
    rooms:['/img/desk-rooms.webp','Requests from the website','Room <em>requests</em>'],
    celebrations:['/img/desk-celebrations.webp','Requests from the website','Weddings and <em>celebrations</em>'],
    retreats:['/img/desk-retreats.webp','Requests from the website','Retreats <em>and groups</em>'],
    spa:['/img/desk-spa.webp','Requests from the website','Audrey’s <em>Spa</em>']
  };
  var DOW = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

  // ---------- helpers ----------
  function jmNow(){ return new Date(Date.now() - 5 * 3600e3); }
  function today(){ return jmNow().toISOString().slice(0,10); }
  function add(d, n){ var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0,10); }
  function fmt(d){ return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone:'UTC', weekday:'short', month:'short', day:'numeric', year:'numeric' }); }
  function stamp(iso){ return new Date(Date.parse(iso)).toLocaleString('en-US', { timeZone:'America/Jamaica', month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }); }
  function to12(hm){ var h = +hm.slice(0,2); return (h % 12 || 12) + (hm.slice(3) !== '00' ? ':' + hm.slice(3) : '') + (h < 12 ? ' AM' : ' PM'); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function n(x, one, many){ return x + ' ' + (x === 1 ? one : many); }
  function ago(iso){ var m = Math.max(0, (Date.now() - Date.parse(iso)) / 6e4); return m < 60 ? n(Math.max(1, Math.round(m)), 'minute', 'minutes') : m < 2880 ? n(Math.round(m / 60), 'hour', 'hours') : n(Math.floor(m / 1440), 'day', 'days'); }
  function uid(){ return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random(); }
  function el(html){ var t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  var tt; function toast(text, bad){ var t = $('toast'); t.textContent = text; t.className = bad ? 'bad' : ''; t.hidden = false; clearTimeout(tt); tt = setTimeout(function(){ t.hidden = true; }, bad ? 6000 : 2800); }
  function who(){ if (ME.name && !ME.shared) return ME.name; try { return localStorage.getItem('fpdesk-who') || ''; } catch(e){ return ''; } }
  function api(path, body){
    if (body) body.who = who();
    return fetch('/api/desk/' + path, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type':'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials:'same-origin' })
      .then(function(r){ return r.json().then(function(j){ if (r.status === 401 && j.error === 'signin') { login(); throw j; } return j; }); })
      .catch(function(e){ if (!e || e.error !== 'signin') toast('No connection. Please try again.', true); throw e; });
  }
  var ERR = { name:'Please add a name.', date:'Please choose a date.', slot:'Please choose a time.', party:'Please add the number of guests.', need_adult:'Please add at least one adult.', table_taken:'That table is already taken at that time.',
    closed:'That day is closed. Tick “Add anyway” to add it all the same.', title:'Please add a title.', past:'That date has passed. Tick “Add anyway” to add it all the same.', too_far:'That date isn’t open yet. Tick “Add anyway” to add it all the same.' };
  function why(r){ return /full|not_enough/.test(r.error) ? 'Not enough room (' + (r.left || 0) + ' left). Tick “Add anyway” to add it all the same.' : ERR[r.error] || 'Couldn’t save. Please try again.'; }

  // ---------- signing in ----------
  var ME = { name:'', role:'', see:[], manage:[] }, mode = 'login', token = '', deskAt = '';
  function can(x){ return ME.manage.indexOf(x) >= 0; }
  function sees(x){ return ME.see.indexOf(x) >= 0; }
  function post(path, body){ return fetch('/api/desk/' + path, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify(body), credentials:'same-origin' }).then(function(r){ return r.json(); }); }
  // The password never leaves this browser: it becomes a long key here, and only the key is sent.
  function makeKey(email, pw){ var t = new TextEncoder(); return crypto.subtle.importKey('raw', t.encode(pw), 'PBKDF2', false, ['deriveBits']).then(function(k){ return crypto.subtle.deriveBits({ name:'PBKDF2', hash:'SHA-256', salt:t.encode('fp-desk|' + email.trim().toLowerCase()), iterations:600000 }, k, 256); })
    .then(function(b){ return Array.prototype.map.call(new Uint8Array(b), function(x){ return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
  function login(){ $('app').hidden = true; $('login').hidden = false; token = (location.hash.match(/^#join\/([\w-]+)$/) || [])[1] || '';
    if (token) return post('join', { token:token }).then(function(j){ if (j.ok) return form('join', j); form('login'); $('lerr').textContent = 'This link has been used or has expired. Please ask for a new one, or sign in.'; }).catch(offline);
    return fetch('/api/desk/state').then(function(r){ return r.json(); }).then(function(j){ form(j.setup ? 'setup' : 'login'); }).catch(function(){ form('login'); }); }
  function offline(){ $('lerr').textContent = 'No connection. Please try again.'; $('lgo').disabled = false; }
  function form(m, j){ mode = m; var J = m === 'join'; $('lerr').textContent = ''; $('lgo').disabled = false; $('pw').value = $('pw2').value = '';
    $('login').querySelector('h1').innerHTML = J ? 'Hello, <em>' + esc(j.name) + '</em>' : 'FootePrints <em>Online Desk</em>';
    $('lsay').hidden = !J; $('lsay').textContent = J ? 'Choose a password for your own sign-in, at least 10 characters. A few unrelated words work well.' : '';
    $('em').hidden = m === 'setup'; $('em').readOnly = J; if (J) $('em').value = j.email;
    $('pw').placeholder = m === 'setup' ? 'Desk password' : J ? 'New password' : 'Password'; $('pw').setAttribute('aria-label', $('pw').placeholder); $('pw').autocomplete = J ? 'new-password' : 'current-password';
    $('pw2').hidden = !J; $('lgo').textContent = J ? 'Save and sign in' : 'Sign in'; (m === 'login' && !$('em').value ? $('em') : $('pw')).focus(); }
  $('lf').onsubmit = function(e){ e.preventDefault(); var em = $('em').value.trim(), pw = $('pw').value, err = $('lerr'); err.textContent = '';
    if (mode !== 'setup' && !em){ err.textContent = 'Please enter your email.'; return; } if (!pw){ err.textContent = 'Please enter your password.'; return; }
    if (mode === 'join'){ if (pw.length < 10){ err.textContent = 'Please use at least 10 characters.'; return; } if (pw !== $('pw2').value){ err.textContent = 'The two passwords don’t match.'; return; } if (pw.toLowerCase().indexOf(em.split('@')[0].toLowerCase()) >= 0 || /^(.)\1+$/.test(pw)){ err.textContent = 'That password is easy to guess. Please choose another one.'; return; } }
    $('lgo').disabled = true;
    (mode === 'setup' ? post('login', { password:pw }) : makeKey(em, pw).then(function(k){ return post(mode === 'join' ? 'join' : 'login', { email:em, key:k, token:token }); })).then(function(j){ $('lgo').disabled = false;
      if (!j.ok){ err.textContent = j.error === 'wait' ? 'Too many tries. Please wait 15 minutes.' : j.error === 'not_set_up' ? 'The desk isn’t set up yet.' : j.error === 'link' ? 'This link has been used or has expired. Please ask for a new one.' : mode === 'setup' ? 'That password isn’t right.' : 'The email or the password isn’t right.'; return; }
      $('pw').value = $('pw2').value = ''; if (mode === 'join') history.replaceState(null, '', location.pathname); start(); }).catch(offline);
  };
  $('out').onclick = function(){ api('logout', {}).then(login); };
  $('who').onchange = function(){ try { localStorage.setItem('fpdesk-who', $('who').value.trim()); } catch(e){} toast($('who').value.trim() ? 'Hello, ' + $('who').value.trim() + '.' : 'Name cleared.'); };

  // ---------- tabs ----------
  function open(k){ return k === 'home' || (k === 'team' ? ME.role === 'admin' : sees(k)); }
  function drawTabs(){
    $('tabs').innerHTML = '';
    TABS.filter(function(t){ return open(t[0]); }).forEach(function(t){
      var k = t[0] === 'gatsbys' ? (counts.group || 0) + (counts.waitlist || 0) + (counts.o_gatsbys || 0) : t[0] === 'blushys' ? counts.o_blushys : t[0] === 'spa' ? (counts.spa || 0) + (counts.o_spa || 0) : t[0] === 'guests' ? counts.o_frontdesk : t[0] === 'rooms' ? (counts.rooms || 0) + (counts.unfinished || 0) : counts[t[0]], b = el('<button type="button" class="tab">' + t[1] + (k ? '<span class="n" title="New requests">' + k + '</span>' : '') + '</button>');
      if (t[0] === tab) b.setAttribute('aria-current', 'page');
      b.onclick = function(){ if (location.hash === '#' + t[0]) route(); else location.hash = t[0]; }; $('tabs').appendChild(b);
      if (t[0] === tab) requestAnimationFrame(function(){ var box = $('tabs'); box.scrollLeft = b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2; });
    });
  }
  function route(){
    var h = location.hash.slice(1).split('/'); tab = TABS.some(function(t){ return t[0] === h[0] && open(t[0]); }) ? h[0] : 'home';
    if (/^\d{4}-\d\d-\d\d$/.test(h[1] || '')) day[tab] = h[1]; else if (h[1]) openReq = +h[1];
    drawTabs(); window.scrollTo(0, 0); page.innerHTML = ''; plannerReload = null;
    if (tab === 'home') home(); else if (tab === 'daypass') daypass(); else if (tab === 'gatsbys') gatsbys(); else if (tab === 'team') team(); else if (tab === 'orders') ordersPage(); else if (tab === 'blushys') blushysPage(); else if (tab === 'guests') guestsPage(); else requestsPage(tab);
  }
  function hero(img, eyebrow, title){ var h = el('<section class="hero"><img src="' + img + '" alt=""><div><p class="eyebrow"></p><h1></h1><p class="say" aria-live="polite"></p></div></section>');
    h.querySelector('.eyebrow').textContent = eyebrow; h.querySelector('h1').innerHTML = title; page.appendChild(h); return h.querySelector('.say'); }
  function card(html){ var c = el('<section class="card">' + (html || '') + '</section>'); page.appendChild(c); return c; }
  // A long list shows its first rows; a button opens the rest.
  function fold(box, items, make, k, key){
    if (openReq && items.slice(k).some(function(q){ return q.id === openReq; })) openList[key] = true;
    var all = openList[key] || items.length <= k; (all ? items : items.slice(0, k)).forEach(function(q){ box.appendChild(make(q)); });
    var old = box.parentNode.querySelector('.fold'); if (old) old.remove(); if (items.length <= k) return;
    var b = el('<button type="button" class="b fold">' + (all ? 'Show fewer' : 'Show all ' + items.length) + '</button>'); box.after(b);
    b.onclick = function(){ openList[key] = !all; box.innerHTML = ''; fold(box, items, make, k, key); if (all) box.parentNode.scrollIntoView({ block:'nearest' }); };
  }
  function moveMonth(m, n){ var d = new Date(m + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0,7); }
  function monthName(m){ return new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone:'UTC', month:'long', year:'numeric' }); }
  function refreshCounts(){ return api('home').then(function(j){ counts = j.counts; drawTabs(); return j; }); }

  // ---------- home ----------
  function home(){
    var h = jmNow().getUTCHours(), w = who().split(' ')[0], say = hero('/img/desk-home.webp', fmt(today()), 'Good ' + (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening') + (w ? ', <em>' + esc(w) + '</em>' : ''));
    var body = el('<div style="display:contents"></div>'); page.appendChild(body);
    function load(){ return refreshCounts().then(function(j){ if (tab !== 'home') return; say.textContent = sentence(j); body.innerHTML = ''; fill(body, j); }); }
    load().catch(function(){});
  }
  function sentence(j){
    var t = j.today, m = j.tomorrow, w = 0; Object.keys(j.counts).forEach(function(k){ w += j.counts[k]; });
    var late = jmNow().getUTCHours() >= 21;
    function line(when, d){ if (!d.daypass && !d.table) return ''; var p = [d.daypass && d.daypass.people ? n(d.daypass.people, 'person', 'people') + ' on a Day Pass' : '', d.table && d.table.people ? n(d.table.people, 'guest', 'guests') + ' for dinner' : ''].filter(Boolean); return when + ': ' + (p.length ? p.join(' and ') : 'no bookings yet') + '. '; }
    return (late ? '' : line('Today', t)) + line('Tomorrow', m) + (w ? n(w, 'request is', 'requests are') + ' waiting for an answer.' : 'Every request is answered.');
  }
  function fill(box, j){
    if (ME.setup){ var su = el('<section class="card"><h2>Set up your own sign-in</h2><p>Everyone on the team now gets their own sign-in. Start with yours: it takes a minute.</p><button type="button" class="b s">Set up my sign-in</button></section>'); su.querySelector('button').onclick = function(){ location.hash = 'team'; }; box.appendChild(su); }
    var cols = el('<div class="cols"></div>'); if (j.today.daypass || j.today.table) box.appendChild(cols);
    [['Today', j.today], ['Tomorrow', j.tomorrow]].forEach(function(x){
      var d = x[1], c = el('<section class="card"><div class="dayh"><h2>' + x[0] + '</h2><span class="muted small">' + esc(fmt(d.date)) + '</span></div></section>');
      [['daypass', 'Day Pass', d.daypass, 'person', 'people'], ['gatsbys', d.table && d.table.title || 'Dinner at Gatsby’s', d.table, 'guest', 'guests']].filter(function(r){ return r[2]; }).forEach(function(r){
        var p = r[2], names = p.list.map(function(b){ return (b.time ? b.time + ' ' : '') + b.name + ' (' + b.guests + ')'; }).join(', ') + (p.bookings > p.list.length ? ' and ' + (p.bookings - p.list.length) + ' more' : '');
        var b = el('<button type="button" class="go"><span class="big' + (p.people ? '' : ' zero') + '">' + p.people + '</span><span><b></b><span class="who"></span></span><span class="arr" aria-hidden="true">›</span></button>');
        b.querySelector('b').textContent = r[1]; b.querySelector('.who').textContent = p.closed && !p.people ? 'Closed: ' + p.closed : p.people ? names + (p.arrived ? ' · ' + p.arrived + ' arrived' : '') : 'No bookings yet';
        b.onclick = function(){ location.hash = r[0] + '/' + d.date; }; c.appendChild(b);
      });
      cols.appendChild(c);
    });

    var a = el('<section class="card"><h2>Waiting for an answer</h2><div class="list"></div></section>'), l = a.querySelector('.list'); box.appendChild(a);
    if (!j.waiting.length) l.innerHTML = '<p class="muted" style="margin:0">Nothing is waiting. New requests from the website appear here.</p>';
    fold(l, j.waiting, function(q){ return reqRow(q, true); }, 3, 'waiting');

    overview(box);

    var f = el('<section class="card"><h2>Find a guest</h2><input type="search" placeholder="Name, email, phone or booking code" aria-label="Find a guest"><div class="list" style="margin-top:8px"></div></section>'); box.appendChild(f);
    var t, inp = f.querySelector('input'), out = f.querySelector('.list');
    inp.oninput = function(){ clearTimeout(t); t = setTimeout(function(){ var v = inp.value.trim(); if (v.length < 2){ out.innerHTML = ''; return; }
      api('find?q=' + encodeURIComponent(v)).then(function(r){
        if (inp.value.trim() !== v) return;
        out.innerHTML = '<table>' + r.bookings.map(function(b){ return '<tr><td><a href="#' + (b.product === 'spa' ? 'spa' : (b.product === 'table' ? 'gatsbys' : 'daypass') + '/' + b.date) + '">' + esc(b.name) + '</a></td><td>' + (b.product === 'spa' ? 'Spa, ' + esc(b.time) : b.product === 'table' ? 'Table, ' + esc(b.time) : 'Day Pass') + '</td><td>' + fmt(b.date) + '</td><td>' + b.guests + ' ppl</td><td>' + BST[b.status] + '</td></tr>'; }).join('')
          + r.requests.map(function(q){ return '<tr><td><a href="#' + TAB_OF[q.kind] + '/' + q.id + '">' + esc(q.name) + '</a></td><td>' + KIND[q.kind] + '</td><td colspan="2">' + esc(q.when_text || q.about || '') + '</td><td>' + ST[q.status] + '</td></tr>'; }).join('') + '</table>';
        if (!r.bookings.length && !r.requests.length) out.innerHTML = '<p class="muted">Nothing found.</p>';
      }).catch(function(){}); }, 250); };

    var mon = jmNow().toLocaleDateString('en-US', { timeZone:'UTC', month:'long' });
    var m = el('<section class="card"><details class="more"><summary>Reply times in ' + mon + '</summary><div><div class="scroll"><table><thead><tr><th></th><th class="r">Received</th><th class="r">Answered</th><th class="r">Confirmed</th><th class="r">Declined</th><th class="r">Usual reply time</th></tr></thead><tbody></tbody></table></div><div class="bar" style="margin-top:14px"><input type="month" aria-label="Month" value="' + today().slice(0,7) + '"><button type="button" class="b">Download the month (CSV)</button></div></div></details></section>');
    m.querySelector('tbody').innerHTML = j.month.map(function(r){ return '<tr><td>' + KIND[r.kind] + '</td><td class="r">' + r.received + '</td><td class="r">' + r.answered + '</td><td class="r">' + r.confirmed + '</td><td class="r">' + r.declined + '</td><td class="r">' + (r.reply_hours == null ? '–' : r.reply_hours < 1 ? 'under an hour' : n(Math.round(r.reply_hours), 'hour', 'hours')) + '</td></tr>'; }).join('');
    m.querySelector('button').onclick = function(){ location.href = '/api/desk/export-requests?month=' + m.querySelector('input').value; }; if (ME.role === 'admin' || ME.role === 'owner') box.appendChild(m);
  }

  // Everything that came in during a month, one bar per section. Each bar opens its section.
  var OVS = [['rooms','Room requests','rooms',0],['unfinished','Unfinished room bookings','rooms',0],['daypass','Day Pass','daypass',1],['table','Gatsby’s Restaurant','gatsbys',1],['celebrations','Weddings and celebrations','celebrations',0],['retreats','Retreats and groups','retreats',0],['spa','Audrey’s Spa','spa',0]];
  var PART = [['done','Booked or confirmed'],['talk','Answered, in progress'],['wait','Waiting for an answer'],['gone','Closed or cancelled']], FIRST = '2026-11';
  function overview(box){ var OV = OVS.filter(function(r){ return sees(r[2]); });
    var c = el('<section class="card"><div class="cal-h"><button type="button" aria-label="Previous month">‹</button><h2></h2><button type="button" aria-label="Next month">›</button></div><p class="cal-s" aria-live="polite"></p><div class="ov"></div><div class="key">' + PART.map(function(p){ return '<span><i class="s-' + p[0] + '"></i>' + p[1] + '</span>'; }).join('') + '</div><p class="muted small" style="margin:12px 0 0">Counted by the day they came in. Room bookings completed on the booking website aren’t in this screen.</p></section>'), x = c.querySelectorAll('.cal-h button'), o = c.querySelector('.ov'); box.appendChild(c);
    function load(m){ ovMonth = m; c.querySelector('h2').textContent = 'All bookings, ' + monthName(m); x[0].disabled = m <= FIRST; x[1].disabled = m >= today().slice(0,7);
      api('overview?month=' + m).then(function(j){ if (ovMonth !== m) return; var sum = { done:0, talk:0, wait:0, gone:0 }, top = 1;
        OV.forEach(function(r){ var v = j.rows[r[0]], t = 0; PART.forEach(function(p){ sum[p[0]] += v[p[0]]; t += v[p[0]]; }); v.total = t; top = Math.max(top, t); });
        var all = sum.done + sum.talk + sum.wait + sum.gone;
        c.querySelector('.cal-s').textContent = all ? all + ' came in: ' + sum.done + ' booked or confirmed, ' + sum.wait + ' waiting for an answer' + (sum.talk ? ', ' + sum.talk + ' in progress' : '') + (sum.gone ? ', ' + sum.gone + ' closed or cancelled' : '') + '.' : 'Nothing came in this month yet.';
        o.innerHTML = '';
        OV.forEach(function(r){ var v = j.rows[r[0]], say = [v.done ? (r[3] ? n(v.done, 'booking', 'bookings') + ', ' + n(v.people, 'person', 'people') : v.done + ' confirmed') : '', v.talk ? v.talk + ' in progress' : '', v.wait ? v.wait + ' waiting' : '', v.gone ? v.gone + (r[3] ? ' cancelled' : ' closed') : ''].filter(Boolean).join(' · ') || 'None yet';
          var b = el('<button type="button"><span><b>' + r[1] + '</b><small></small></span><span class="tr" aria-hidden="true"><span style="display:flex;gap:2px;width:' + (v.total / top * 100) + '%">' + PART.map(function(p){ return v[p[0]] ? '<i class="s-' + p[0] + '" style="flex:' + v[p[0]] + '" title="' + p[1] + ': ' + v[p[0]] + '"></i>' : ''; }).join('') + '</span></span><span class="tot">' + v.total + '</span></button>');
          b.querySelector('small').textContent = say; b.onclick = function(){ location.hash = r[2]; }; o.appendChild(b); }); }).catch(function(){}); }
    x[0].onclick = function(){ load(moveMonth(ovMonth, -1)); }; x[1].onclick = function(){ load(moveMonth(ovMonth, 1)); }; load(ovMonth || today().slice(0,7));
  }

  // ---------- requests ----------
  function reqRow(q, withKind){
    var list = q.kind === 'waitlist' && q.status === 'new' && !q.open;                       // waits for the evening to open, not for us
    var late = q.status === 'new' && q.kind !== 'waitlist' && Date.now() - Date.parse(q.received_at) > 864e5;
    var r = el('<div class="rq"><button type="button" class="rq-h" aria-expanded="false"><span><span class="nm"></span><span class="tag t-' + q.status + (q.status === 'confirmed' ? '-r' : '') + '">' + (list ? 'On the list' : ST[q.status]) + '</span>' + (q.kind === 'waitlist' && q.open && q.status === 'new' ? '<span class="tag t-first">Tables are open: write to them</span>' : '') + (q.kind === 'unfinished' && q.status === 'new' ? '<span class="tag t-first">Answer first</span>' : '') + (q.is_test ? '<span class="tag t-test">Test</span>' : '') + '<span class="meta" style="display:block"></span></span><span class="wait' + (late ? ' late' : '') + '"></span></button></div>');
    r.dataset.id = q.id; if ((clash[q.id] || []).length && /^(new|replied|held|confirmed)$/.test(q.status)){ var cl = el('<span class="tag t-clash"></span>'); cl.textContent = 'Same date: ' + clash[q.id].join(', '); r.querySelector('.meta').before(cl); }
    r.querySelector('.nm').textContent = q.name;
    r.querySelector('.meta').textContent = [withKind ? KIND[q.kind] : null, q.about && q.about.replace(/ \| /g, ', '), q.when_text, q.guests && (/^\d+$/.test(q.guests) ? n(+q.guests, 'guest', 'guests') : q.guests)].filter(Boolean).join(' · ') || 'No details';
    r.querySelector('.wait').textContent = q.status === 'new' && q.kind !== 'waitlist' ? 'waiting ' + ago(q.received_at) : ago(q.received_at) + ' ago';
    var h = r.querySelector('.rq-h');
    h.onclick = function(){ var b = r.querySelector('.rq-b'); if (b){ b.remove(); h.setAttribute('aria-expanded', 'false'); return; } h.setAttribute('aria-expanded', 'true'); openRow(r, q); };
    if (openReq === q.id){ openReq = null; setTimeout(function(){ h.click(); r.scrollIntoView({ block:'center' }); }, 0); }
    return r;
  }
  function openRow(row, q){
    var b = el('<div class="rq-b"><p class="muted" style="margin:0">Loading…</p></div>'); row.appendChild(b);
    api('request?id=' + q.id).then(function(j){ if (j.ok) detail(b, j, row); }).catch(function(){});
  }
  function detail(b, j, row){
    var q = j.request, tel = (q.phone || '').replace(/[^\d+]/g, ''), wa = tel.replace(/\D/g, ''); if (wa.length === 10) wa = '1' + wa;
    b.innerHTML = '<div><label>Where is this request now?</label><div class="seg"></div></div><dl></dl><div class="reply"></div><div class="bar contact"></div><div><label>Note for the team</label><textarea maxlength="1000" placeholder="What was agreed, what to check next"></textarea><button type="button" class="b" style="margin-top:8px">Save the note</button></div><ul class="hist"></ul>';
    Object.keys(ST).forEach(function(s){ var x = el('<button type="button" aria-pressed="' + (q.status === s) + '">' + ST[s] + '</button>'); x.onclick = function(){ if (q.status !== s) save({ status:s }); }; b.querySelector('.seg').appendChild(x); });
    b.querySelector('dl').innerHTML = Object.keys(q.data).filter(function(k){ return q.data[k] && q.data[k] !== '-'; }).map(function(k){ return '<dt>' + esc(k === 'email' ? 'Email' : k) + '</dt><dd>' + esc(String(q.data[k]).replace(/ \| /g, '\n')) + '</dd>'; }).join('');
    var c = b.querySelector('.contact');
    if (tel) c.appendChild(el('<a class="b" href="tel:' + tel + '">Call</a>'));
    var t = b.querySelector('textarea'); t.value = q.note || ''; if (ME.readonly){ t.readOnly = true; t.placeholder = 'No note'; b.querySelectorAll('.seg button').forEach(function(x){ x.disabled = true; }); } b.querySelector('textarea + button').onclick = function(){ save({ note:t.value }); };
    b.querySelector('.hist').innerHTML = j.history.map(function(h){ return '<li>' + stamp(h.at) + ': ' + esc({ received:'request received', note:'note changed' }[h.action] || 'marked “' + ST[h.action] + '”') + (h.who && h.who !== 'website' ? ' by ' + esc(h.who === 'desk' ? 'the desk' : h.who) : '') + '</li>'; }).join('');
    reply(b.querySelector('.reply'), q, wa, function(){ if (q.status === 'new' || q.status === 'quiet') save({ status:'replied' }); else toast('Thank you.'); });
    function save(x){ x.id = q.id; if (x.note === undefined && t.value.trim() !== (q.note || '')) x.note = t.value;
      api('request', x).then(function(r){ if (!r.ok){ toast('Couldn’t save. Please try again.', true); return; }
        toast(x.status ? r.request.name + ': ' + ST[r.request.status] : 'Note saved'); detail(b, r, row);
        var tg = row.querySelector('.tag'); tg.className = 'tag t-' + r.request.status + (r.request.status === 'confirmed' ? '-r' : ''); tg.textContent = ST[r.request.status];
        var w = row.querySelector('.wait'); w.className = 'wait'; w.textContent = r.request.status === 'new' ? 'waiting ' + ago(r.request.received_at) : ago(r.request.received_at) + ' ago'; refreshCounts().catch(function(){}); if (plannerReload && x.status) plannerReload(); }).catch(function(){}); }
  }
  // The ready message: choose one, fill in what only the team knows, copy it or open it in email or WhatsApp.
  function reply(box, q, wa, sent){
    if (q.kind === 'waitlist' && !q.open && q.status === 'new'){ box.innerHTML = '<h3>Nothing to send yet</h3><p style="margin:0">Our email already told the guest that we’ll write when tables open. Once this date is open for booking (Closed days, Reopen), the message to send appears here.</p>'; return; }
    var list = FPReplies.make(q, who()), cur = null, fields = [];
    box.innerHTML = '<h3>Reply to ' + esc(q.name.split(' ')[0]) + '</h3><div class="seg"></div><div class="grid2 need"></div><label class="lt">Message, ready to send</label><textarea class="msg-t"></textarea><div class="bar"><button type="button" class="b s" data-a="copy">Copy the message</button>' + (q.email ? '<button type="button" class="b" data-a="mail">Open in email</button>' : '') + (wa.length >= 10 ? '<button type="button" class="b" data-a="wa">Open in WhatsApp</button>' : '') + '<button type="button" class="b p" data-a="sent" hidden>I’ve sent it</button></div>';
    var seg = box.querySelector('.seg'), need = box.querySelector('.need'), t = box.querySelector('.msg-t'), B = function(a){ return box.querySelector('[data-a=' + a + ']'); };
    function grow(){ t.style.height = 'auto'; t.style.height = t.scrollHeight + 4 + 'px'; }
    function choose(m){ cur = m; fields = []; need.innerHTML = '';
      seg.querySelectorAll('button').forEach(function(x, i){ x.setAttribute('aria-pressed', list[i] === m); });
      t.value = m.text.replace(/\{\{([^|}]+)(?:\|([^}]*))?\}\}/g, function(x, label, val){ var f = fields.find(function(y){ return y.label === label; }); if (!f){ f = { label:label, now:val || '[' + label + ']', val:val || '' }; fields.push(f); } return f.now; });
      fields.forEach(function(f, i){ var id = 'rf' + q.id + '-' + i, w = el('<div><label for="' + id + '"></label><input id="' + id + '"></div>'), inp = w.querySelector('input'); w.querySelector('label').textContent = f.label; inp.value = f.val;
        inp.oninput = function(){ var nv = inp.value.trim() || '[' + f.label + ']'; t.value = t.value.split(f.now).join(nv); f.now = nv; inp.classList.remove('miss'); grow(); }; f.inp = inp; need.appendChild(w); });
      need.hidden = !fields.length; grow(); }
    function ready(){ var miss = fields.filter(function(f){ return t.value.indexOf('[' + f.label + ']') >= 0; }); miss.forEach(function(f){ f.inp.classList.add('miss'); });
      if (miss.length){ miss[0].inp.focus(); toast('Please fill in: ' + miss.map(function(f){ return f.label.toLowerCase(); }).join(', ') + '.', true); return false; } B('sent').hidden = false; return true; }
    list.forEach(function(m){ var x = el('<button type="button"></button>'); x.textContent = m.label; x.onclick = function(){ choose(m); }; seg.appendChild(x); });
    B('copy').onclick = function(){ if (!ready()) return; var done = function(){ toast('Copied. Paste it into your email or WhatsApp.'); };
      (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(done, function(){ t.focus(); t.select(); if (document.execCommand('copy')) done(); else toast('Please press and hold the message to copy it.', true); }); };
    if (B('mail')) B('mail').onclick = function(){ if (ready()) location.href = 'mailto:' + encodeURIComponent(q.email) + '?subject=' + encodeURIComponent(cur.subject) + '&body=' + encodeURIComponent(t.value.replace(/\n/g, '\r\n')); };
    if (B('wa')) B('wa').onclick = function(){ if (ready()) window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(t.value), '_blank', 'noopener'); };
    B('sent').onclick = sent; t.oninput = grow; choose(list[q.status === 'replied' || q.status === 'quiet' ? list.length - 1 : 0]);
  }
  function reqList(kind, title, say){
    var c = card('<div class="dayh" style="margin-bottom:14px"><h2></h2><button type="button" class="link"></button></div><div class="list"></div>'), l = c.querySelector('.list'), sw = c.querySelector('.link'); c.querySelector('h2').textContent = title;
    if (openReq) showAll[kind] = true;
    function load(){ sw.textContent = showAll[kind] ? 'Show open only' : 'Show closed too';
      return api('requests?kind=' + kind + (showAll[kind] ? '&show=all' : '')).then(function(j){ l.innerHTML = '';
        if (!j.requests.length) l.innerHTML = '<p class="muted" style="margin:0">' + (showAll[kind] ? 'No requests yet.' : 'No open requests.') + '</p>';
        fold(l, j.requests, function(q){ return reqRow(q); }, 5, kind);
        if (kind === 'waitlist'){ var by = {}, o = c.querySelector('.by') || c.insertBefore(el('<p class="by muted"></p>'), l); j.requests.filter(function(q){ return q.date && /^(new|replied|held)$/.test(q.status); }).forEach(function(q){ var x = by[q.date] = by[q.date] || { t:q.about, r:0, g:0 }; x.r++; x.g += +q.guests || 0; });
          o.textContent = Object.keys(by).sort().map(function(d){ return by[d].t + ', ' + fmt(d) + ': ' + n(by[d].g, 'guest', 'guests') + ' in ' + n(by[d].r, 'request', 'requests'); }).join(' · ') || 'Guests who asked us to write when tables open for a special evening.'; }
        var w = j.requests.filter(function(q){ return q.status === 'new'; }).length, h = j.requests.filter(function(q){ return q.status === 'held'; }).length;
        if (say) say.textContent = (w ? n(w, 'request is', 'requests are') + ' waiting for an answer.' : 'Every request is answered.') + (h ? ' ' + n(h, 'is', 'are') + ' held for a guest.' : ''); }); }
    sw.onclick = function(){ showAll[kind] = !showAll[kind]; load().catch(function(){}); }; load().catch(function(){}); return load;
  }
  function requestsPage(kind){
    var h = HERO[kind], say = hero(h[0], h[1], h[2]);
    if (kind === 'spa'){ spaDay(); var bb = board('spa'); page.insertBefore(bb, page.children[1]); }
    if (kind === 'rooms') reqList('unfinished', 'Unfinished bookings (from the old website)');
    if (kind !== 'celebrations' && kind !== 'retreats'){ addRequest(kind, reqList(kind, kind === 'rooms' ? 'Requests (from the request form on the new website)' : 'Requests', say)); return; }
    api('planner').catch(function(){ return null; }).then(function(p){ if (tab !== kind) return; readClash(p);       // dates first, so each request can say what it meets
      var load = reqList(kind, 'Requests', say); addRequest(kind, function(){ load(); if (plannerReload) plannerReload(); }); if (kind === 'celebrations' && p) planner(card(), p, load); });
  }
  function readClash(p){ if (p && p.ok){ clash = {}; p.requests.forEach(function(q){ clash[q.id] = q.clash || []; }); } }
  // The year: the hotel's events, celebration and retreat requests, special dinners and public holidays on one calendar.
  var yearNow = null;
  function planner(c, p, reloadList){
    var sel = null, MN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    c.innerHTML = '<div class="cal-h"><button type="button" aria-label="Previous year">‹</button><h2></h2><button type="button" aria-label="Next year">›</button></div><p class="cal-s"></p><div class="year"></div><div class="key"><span><i class="event-k"></i>Hotel event</span><span><i class="yes-k"></i>Confirmed celebration or retreat</span><span><i class="ask-k"></i>Requested date</span><span><i class="clash-k"></i>Dates clash</span><span><i class="dinner-k"></i>Special dinner</span><span><i class="off-k"></i>Holiday or closed day</span></div><div class="pick" hidden></div><h2 class="lh" style="margin:24px 0 4px"></h2><div class="pls"></div>'
      + '<details class="more" style="margin-top:18px;border-top:1px solid var(--line);padding-top:16px"><summary>Add a hotel event</summary><form><div class="grid2"><div><label for="v-t">Event</label><input id="v-t" required maxlength="80"></div><div><label for="v-a">First day</label><input id="v-a" type="date" required></div><div><label for="v-b">Last day</label><input id="v-b" type="date"></div></div><div style="margin-top:10px"><label for="v-n">Note (optional)</label><input id="v-n" maxlength="300"></div><label class="ck"><input id="v-x" type="checkbox" checked>No weddings or group events on these days</label><p class="err" role="alert"></p><button class="b p">Add the event</button></form></details>';
    var x = c.querySelectorAll('.cal-h button'), f = c.querySelector('form'); if (!can('events')) f.parentNode.hidden = true;
    if (!yearNow){ var next = p.requests.filter(function(q){ return q.date && q.date >= p.today; }).map(function(q){ return q.date; }).sort()[0]; yearNow = +(next || p.today).slice(0,4); }
    function on(d){ return p.events.concat(p.requests, p.dinners, p.closed).filter(function(i){ return i.date && i.date <= d && i.end >= d; }); }
    function bad(d){ var l = on(d), b = l.filter(function(i){ return i.type === 'event' && i.blocks || i.status === 'confirmed'; }).length, q = l.filter(function(i){ return i.type === 'request'; }).length; return q && b && !(q === 1 && b === 1 && l.some(function(i){ return i.status === 'confirmed'; })); }
    function span(i){ return i.end > i.date ? fmt(i.date).replace(/, \d{4}$/, '') + ' – ' + fmt(i.end) : fmt(i.date); }
    function row(i){
      var r = el('<div class="pl-i"><span class="wh"></span><span><span class="tag"></span><b></b> <span class="muted"></span></span></div>'), t = r.querySelector('.tag'), b = null;
      r.querySelector('.wh').textContent = i.date ? span(i) + (i.flexible ? ' (flexible)' : '') : i.when_text || 'No date yet';
      if (i.type === 'request'){ t.textContent = ST[i.status]; t.className = 'tag t-' + i.status + (i.status === 'confirmed' ? '-r' : ''); r.querySelector('b').textContent = (i.about || KIND[i.kind]).replace(/ \| /g, ', ') + ', ' + i.name; r.querySelector('.muted').textContent = i.guests ? (/^1$/.test(i.guests) ? '1 guest' : i.guests + (/guest/i.test(i.guests) ? '' : ' guests')) : '';
        if ((i.clash || []).length){ var k = el('<span class="tag t-clash" style="margin-top:6px"></span>'); k.textContent = 'Same date: ' + i.clash.join(', '); r.children[1].appendChild(document.createElement('br')); r.children[1].appendChild(k); }
        b = el('<button type="button" class="b">Open</button>'); b.onclick = function(){ if (i.kind !== tab){ location.hash = TAB_OF[i.kind] + '/' + i.id; return; } var q = page.querySelector('.rq[data-id="' + i.id + '"]'); if (!q){ openReq = i.id; reloadList(); return; } if (!q.querySelector('.rq-b')) q.querySelector('.rq-h').click(); q.scrollIntoView({ block:'center' }); }; }
      else { t.textContent = { event:'Hotel event', dinner:'Special dinner', closed:'No Day Pass' }[i.type]; t.className = 'tag' + (i.type === 'event' ? ' t-event' : ''); r.querySelector('b').textContent = i.title; r.querySelector('.muted').textContent = i.type === 'event' ? [i.blocks ? 'No weddings or group events on these days.' : '', i.note].filter(Boolean).join(' ') : '';
        if (i.type === 'event' && i.can){ b = el('<button type="button" class="b d">Remove</button>'); b.onclick = function(){ if (!b.dataset.sure){ b.dataset.sure = 1; b.textContent = 'Tap again'; return; } send({ id:i.id, remove:true }, 'Removed'); }; } }
      if (b) r.appendChild(b); return r;
    }
    function show(){ var k = c.querySelector('.pick'), l; k.hidden = !sel; if (!sel) return; l = on(sel); k.innerHTML = '<h3>' + fmt(sel) + '</h3>'; l.forEach(function(i){ k.appendChild(row(i)); });
      if (!l.length) k.appendChild(el('<p style="margin:0">Nothing is planned and nobody has asked for this day.</p>')); }
    function draw(){
      var Y = String(yearNow), inY = function(i){ return i.date && i.date.slice(0,4) <= Y && i.end.slice(0,4) >= Y; }, rq = p.requests.filter(inY), ev = p.events.filter(inY), g = c.querySelector('.year');
      c.querySelector('h2').textContent = 'Events in ' + Y; x[0].disabled = yearNow <= +p.today.slice(0,4); x[1].disabled = yearNow >= +p.today.slice(0,4) + 4;
      var cf = rq.filter(function(q){ return q.status === 'confirmed'; }).length;
      c.querySelector('.cal-s').textContent = (rq.length ? n(rq.length, 'requested date', 'requested dates') + (cf ? ', ' + cf + ' confirmed' : '') : 'No requests for this year yet') + ' · ' + n(ev.length, 'hotel event', 'hotel events') + '. Tap a day to see what’s on.';
      g.innerHTML = '';
      MN.forEach(function(name, m){ var first = Y + '-' + ('0' + (m + 1)).slice(-2) + '-01', h = '<div><h3>' + name + '</h3><div class="yg">' + 'SMTWTFS'.split('').map(function(w){ return '<span aria-hidden="true">' + w + '</span>'; }).join(''), d = first;
        for (var i = new Date(first + 'T12:00:00Z').getUTCDay(); i > 0; i--) h += '<i></i>';
        for (; d.slice(0,7) === first.slice(0,7); d = add(d, 1)){ var l = on(d), has = function(t){ return l.some(t); };
          var k = has(function(i){ return i.type === 'event'; }) ? 'event' : has(function(i){ return i.status === 'confirmed'; }) ? 'yes' : has(function(i){ return i.type === 'request'; }) ? 'ask' : has(function(i){ return i.type === 'dinner'; }) ? 'dinner' : l.length ? 'off' : '';
          h += '<button type="button" class="yd ' + k + (bad(d) ? ' clash' : '') + (d === p.today ? ' now' : '') + (d === sel ? ' sel' : '') + '" data-d="' + d + '" aria-label="' + esc(fmt(d) + (l.length ? ': ' + l.map(function(i){ return i.title || (i.about || '') + ' request'; }).join(', ') : '')) + '"' + (l.length ? ' title="' + esc(l.map(function(i){ return i.title || (i.about || 'Request') + ', ' + i.name; }).join('\n')) + '"' : '') + '>' + +d.slice(8) + '</button>'; }
        g.appendChild(el(h + '</div></div>')); });
      var out = c.querySelector('.pls'); out.innerHTML = ''; c.querySelector('.lh').textContent = 'What’s on in ' + Y;
      ev.concat(rq).filter(function(i){ return i.end >= p.today; }).sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).concat(p.requests.filter(function(q){ return !q.date; })).forEach(function(i){ out.appendChild(row(i)); });
      if (!out.children.length) out.innerHTML = '<p class="muted">Nothing yet.</p>'; show();
    }
    c.querySelector('.year').onclick = function(e){ var b = e.target.closest('.yd'); if (!b) return; var o = c.querySelector('.yd.sel'); if (o) o.classList.remove('sel'); sel = b.dataset.d; b.classList.add('sel'); show(); $('v-a').value = sel; c.querySelector('.pick').scrollIntoView({ block:'nearest' }); };
    x[0].onclick = function(){ yearNow--; sel = null; draw(); }; x[1].onclick = function(){ yearNow++; sel = null; draw(); };
    function take(j){ p = j; readClash(p); draw(); }
    function send(b, said){ return api('planner', b).then(function(j){ f.querySelector('.err').textContent = j.ok ? '' : j.error === 'date' ? 'Please check the dates.' : why(j); if (!j.ok) return; toast(said); if (b.date){ yearNow = +b.date.slice(0,4); f.reset(); } take(j); reloadList(); }).catch(function(){}); }
    f.onsubmit = function(e){ e.preventDefault(); send({ title:$('v-t').value, date:$('v-a').value, end:$('v-b').value, note:$('v-n').value, blocks:$('v-x').checked }, 'Event added'); };
    plannerReload = function(){ api('planner').then(function(j){ if (j.ok && c.isConnected) take(j); }).catch(function(){}); }; draw();
  }
  function addRequest(kind, load){ if (ME.readonly) return;
    var c = card('<details class="more"><summary>Add a request (phone, WhatsApp, in person)</summary><form><div class="grid2"><div><label for="r-name">Name</label><input id="r-name" name="name" required maxlength="80"></div><div><label for="r-phone">Phone or WhatsApp</label><input id="r-phone" name="phone" type="tel"></div><div><label for="r-email">Email</label><input id="r-email" name="email" type="email"></div></div><div class="grid2"><div><label for="r-when">Dates</label><input id="r-when" name="when"></div><div><label for="r-guests">Guests</label><input id="r-guests" name="guests"></div><div><label for="r-via">Came by</label><select id="r-via" name="via"><option>Phone</option><option>WhatsApp</option><option>In person</option><option>Email</option><option>Instagram</option></select></div></div><div style="margin:10px 0"><label for="r-notes">What they asked for</label><textarea id="r-notes" name="notes"></textarea></div><button class="b p">Add request</button> <span class="err" role="alert"></span></form></details>');
    var f = c.querySelector('form'), idem = uid(); if (kind === 'celebrations'){ f.elements.when.type = 'date'; f.querySelector('[for=r-when]').textContent = 'Date'; } else if (kind === 'retreats') f.elements.when.placeholder = 'Feb 2, 2027 – Feb 6, 2027';
    f.onsubmit = function(e){ e.preventDefault(); var x = { kind:kind, idem:idem }; ['name','phone','email','when','guests','via','notes'].forEach(function(k){ x[k] = f.elements[k].value; }); if (kind === 'celebrations' && x.when) x.when = fmt(x.when);
      api('request/add', x).then(function(r){ f.querySelector('.err').textContent = r.ok ? '' : why(r); if (!r.ok) return; idem = uid(); f.reset(); toast('Request added'); load(); refreshCounts(); }).catch(function(){}); };
  }

  // ---------- a day of bookings (Day Pass and Gatsby's) ----------
  function dayBar(c, key, go){
    var b = el('<div class="bar"><button class="b" type="button" aria-label="Previous day">‹</button><button class="b" type="button">Today</button><button class="b" type="button">Tomorrow</button><button class="b" type="button" aria-label="Next day">›</button><input type="date" aria-label="Date"></div>'), x = b.querySelectorAll('button'), i = b.querySelector('input');
    x[0].onclick = function(){ go(add(day[key], -1)); }; x[1].onclick = function(){ go(today()); }; x[2].onclick = function(){ go(add(today(), 1)); }; x[3].onclick = function(){ go(add(day[key], 1)); };
    i.onchange = function(){ if (i.value) go(i.value); }; c.appendChild(b); return i;
  }
  // The month at a glance: people booked on each day, closed days, special evenings. A tap opens the day below.
  function monthCal(product, pick){
    var c = card('<div class="cal-h"><button type="button" aria-label="Previous month">‹</button><h2></h2><button type="button" aria-label="Next month">›</button></div><p class="cal-s" aria-live="polite"></p><div class="mcal"></div><div class="key"><span><i class="l1"></i>A few guests</span><span><i class="l2"></i>A third full or more</span><span><i class="l3"></i>Two thirds full or more</span><span><i class="full"></i>Full</span><span><i class="shut"></i>Closed</span>' + (product === 'table' ? '<span><i class="evn"></i>Special evening</span>' : '') + '</div>'), x = c.querySelectorAll('.cal-h button'), g = c.querySelector('.mcal'), m = null, sel = null;
    function load(k){ m = k; c.querySelector('h2').textContent = monthName(k);
      return api('month?product=' + product + '&month=' + k).then(function(j){ if (m !== k) return; var t = today(), bk = 0, pp = 0, top = null;
        g.innerHTML = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(function(w){ return '<span class="dw" aria-hidden="true">' + w + '</span>'; }).join('');
        for (var i = new Date(k + '-01T12:00:00Z').getUTCDay(); i > 0; i--) g.appendChild(el('<i></i>'));
        j.days.forEach(function(d){ bk += d.bookings; pp += d.people; if (d.people && (!top || d.people > top.people)) top = d;
          var r = d.people / d.limit, cls = d.people ? (r >= 1 ? 'full' : r >= 2/3 ? 'l3' : r >= 1/3 ? 'l2' : 'l1') : d.closed ? 'shut' : '';
          var b = el('<button type="button" class="md ' + cls + (d.date < t ? ' past' : '') + (d.date === t ? ' now' : '') + (d.date === sel ? ' sel' : '') + (d.event ? ' evn' : '') + '"><span class="dn">' + +d.date.slice(8) + '</span>' + (d.people ? '<b>' + d.people + '</b><small class="w">' + (d.people === 1 ? 'guest' : 'guests') + '</small>' : '') + (d.closed ? '<small class="c">Closed</small>' : '') + (d.event ? '<small class="t"></small>' : '') + '</button>');
          if (d.event) b.querySelector('.t').textContent = d.title.replace(/ dinner$/, '');
          var say = fmt(d.date) + ': ' + (d.people ? n(d.people, 'guest', 'guests') + ' in ' + n(d.bookings, 'booking', 'bookings') + ', ' + Math.max(0, d.limit - d.people) + ' places left' : 'no bookings') + (d.closed ? '. Closed: ' + d.closed : '') + (d.title ? '. ' + d.title : ''); b.title = say; b.setAttribute('aria-label', say); b.dataset.d = d.date;
          b.onclick = function(){ pick(d.date); }; g.appendChild(b); });
        c.querySelector('.cal-s').textContent = bk ? n(bk, 'booking', 'bookings') + ', ' + n(pp, 'guest', 'guests') + '. Busiest day: ' + fmt(top.date).replace(/, \d{4}$/, '') + ' (' + n(top.people, 'guest', 'guests') + ').' : 'No bookings in this month' + (k >= t.slice(0,7) ? ' yet.' : '.'); }).catch(function(){}); }
    x[0].onclick = function(){ load(moveMonth(m, -1)); }; x[1].onclick = function(){ load(moveMonth(m, 1)); };
    return { show:function(d){ sel = d; g.querySelectorAll('.md').forEach(function(b){ b.classList.toggle('sel', b.dataset.d === d); }); return load(d.slice(0,7)); }, reload:function(){ return load(m); } };
  }
  function dayName(d){ return d === today() ? 'today' : d === add(today(), 1) ? 'tomorrow' : d === add(today(), -1) ? 'yesterday' : 'on ' + fmt(d); }
  var OLD = { tickettailor:'Ticket Tailor', eatapp:'Eat App' };
  function bookingRow(b, reload, extra){
    var old = OLD[b.channel];
    var r = el('<div class="bk ' + (b.status === 'cancelled' ? 'cancelled' : '') + '"><div><span class="nm"></span><span class="tag t-' + b.status + '">' + BST[b.status] + '</span>' + (b.is_test ? '<span class="tag t-test">Test</span>' : '')
      + (old ? '<span class="tag t-old">' + old + '</span>' : '') + '<div class="meta m1"></div><div class="meta">' + (b.phone ? '<a href="tel:' + esc(b.phone.replace(/[^\d+]/g,'')) + '">' + esc(b.phone) + '</a>' : '') + (b.email ? (b.phone ? ' · ' : '') + esc(b.email) : '') + (b.heard ? ' · heard via ' + esc(b.heard) : '') + '</div>' + (b.notes ? '<div class="notes">' + esc(b.notes) + '</div>' : '') + '</div><div class="acts"></div></div>');
    r.querySelector('.nm').textContent = (b.time ? b.time + ' · ' : '') + b.name; r.querySelector('.m1').textContent = extra; var acts = r.querySelector('.acts');
    function btn(label, cls, status){ var x = el('<button type="button" class="b ' + cls + '">' + label + '</button>'); x.onclick = function(){
      if (status === 'cancelled' && !x.dataset.sure){ x.dataset.sure = 1; x.textContent = old ? 'Cancel here? Cancel in ' + old + ' too' : b.email ? 'Cancel and email the guest?' : 'Tap again to cancel'; return; }
      x.disabled = true; api('status', { id:b.id, status:status, notify:true }).then(function(j){ if (!j.ok) toast(j.error === 'full' ? 'There is no room left that day.' : why(j), true); reload(); }).catch(function(){ x.disabled = false; }); }; acts.appendChild(x); }
    if (b.status === 'confirmed'){ btn('Arrived', 's', 'arrived'); btn('No-show', '', 'noshow'); btn('Cancel', 'd', 'cancelled'); }
    else btn(b.status === 'cancelled' ? 'Restore' : 'Undo', '', 'confirmed');
    return r;
  }
  function stats(list){ return '<div class="stats">' + list.map(function(s){ return '<div><b>' + s[0] + '</b><span>' + s[1] + '</span></div>'; }).join('') + '</div>'; }

  function closures(product, hint, changed){
    var c = card('<details class="more"><summary>Closed days</summary><p class="muted small"></p><div class="bar"><input type="date" aria-label="Date to close"><input placeholder="Reason, for example a private event" aria-label="Reason" style="flex:1;min-width:190px;width:auto"><button class="b p" type="button">Close this day</button></div><div class="tb" style="margin-top:12px"></div></details>');
    c.querySelector('p').textContent = hint; var i = c.querySelectorAll('input'), tb = c.querySelector('.tb');
    function load(x){ if (x) x.product = product; return api('closures?product=' + product, x).then(function(j){ if (!j.ok){ toast(why(j), true); return; } if (x && changed) changed();
      tb.innerHTML = ''; var t = el('<table></table>'); tb.appendChild(t);
      j.closures.forEach(function(d){ var r = el('<table><tbody><tr><td>' + fmt(d.date) + '</td><td>' + esc(d.reason || '') + (d.booked ? ' <b class="err">' + d.booked + ' already booked</b>' : '') + '</td><td class="r"><button class="b" type="button">Reopen</button></td></tr></tbody></table>').querySelector('tr'); r.querySelector('button').onclick = function(){ load({ date:d.date, remove:true }).then(function(){ toast('Reopened'); }); }; t.appendChild(r); }); }).catch(function(){}); }
    c.querySelector('button.p').onclick = function(){ if (!i[0].value){ toast('Please choose a date.', true); return; } load({ date:i[0].value, reason:i[1].value }).then(function(){ toast('Closed'); i[1].value = ''; }); }; load();
  }

  // ---------- Day Pass ----------
  function daypass(){
    day.daypass = day.daypass || today(); var h = HERO.daypass, say = hero(h[0], h[1], h[2]);
    var cal = monthCal('daypass', function(d){ go(d); top.scrollIntoView({ behavior:'smooth', block:'start' }); }), top = card(), inp = dayBar(top, 'daypass', go), info = el('<div></div>'); top.appendChild(info);
    var c = card('<h2>Guests</h2><div class="list"></div>'), l = c.querySelector('.list');
    top.classList.add('dcard'); function go(d){ day.daypass = d; inp.value = d; cal.show(d); return api('day?date=' + d).then(function(j){
      if (day.daypass !== d) return;
      say.textContent = j.booked ? n(j.booked, 'person is', 'people are') + ' booked ' + dayName(d) + '.' : 'No one is booked ' + dayName(d) + (d < today() ? '.' : ' yet.');
      info.innerHTML = '<h2 style="margin:16px 0 0">' + esc(j.pretty) + '</h2>' + stats([[j.booked, 'booked of ' + j.limit], [Math.max(0, j.limit - j.booked), 'places left'], [j.arrived, 'arrived']]) + (j.closed ? '<div class="closed">Closed to day visitors: ' + esc(j.closed) + '</div>' : '');
      l.innerHTML = j.bookings.length ? '' : '<p class="muted" style="margin:0">No Day Pass bookings for this day.</p>';
      j.bookings.forEach(function(b){ l.appendChild(bookingRow(b, function(){ go(day.daypass); }, b.guestsText + ' · ' + (b.due ? '$' + b.due + ' to pay' : 'free') + ' · ' + b.code + (b.channel === 'desk' ? ' · added at the desk' : ''))); }); }).catch(function(){}); }
    go(day.daypass);

    var a = card('<details class="more addc"><summary>Add a Day Pass (phone or walk-in)</summary><form><div class="grid2"><div><label for="a-date">Date</label><input id="a-date" name="date" type="date" required></div><div><label for="a-ad">Adults (13+)</label><input id="a-ad" name="adults" type="number" min="1" value="2"></div><div><label for="a-ch">Children (4–12)</label><input id="a-ch" name="children" type="number" min="0" value="0"></div><div><label for="a-in">Little ones (0–3)</label><input id="a-in" name="infants" type="number" min="0" value="0"></div></div><div class="grid2"><div><label for="a-name">Name</label><input id="a-name" name="name" required></div><div><label for="a-phone">Phone</label><input id="a-phone" name="phone" type="tel"></div><div><label for="a-email">Email (optional)</label><input id="a-email" name="email" type="email"></div></div><div style="margin-top:10px"><label for="a-notes">Notes</label><input id="a-notes" name="notes"></div><label class="ck"><input type="checkbox" name="notify">Email the guest a confirmation</label><label class="ck"><input type="checkbox" name="override">Add anyway, even if the day is full</label><button class="b p">Add Day Pass</button> <span class="err" role="alert"></span></form></details>');
    adder(a, 'add', ['adults','children','infants'], function(d){ go(d); }, day.daypass);
    if (!can('daypass')) return;
    closures('daypass', '24 December – 1 January is always closed. Close a day for a holiday or a private event, and guests can’t book it.', function(){ go(day.daypass); });
    var s = card('<details class="more"><summary>Limits and monthly numbers</summary><div><div class="grid2"><div><label for="s-l">People per day</label><input id="s-l" type="number" min="1"></div><div><label for="s-m">People per booking</label><input id="s-m" type="number" min="1"></div></div><p style="margin-top:12px"><button class="b p" type="button">Save limits</button></p><div class="bar"><input type="month" aria-label="Month" value="' + today().slice(0,7) + '"><button class="b x" type="button">Download the month (CSV)</button></div></div></details>');
    api('settings').then(function(j){ $('s-l').value = j.settings.limit; $('s-m').value = j.settings.max; }).catch(function(){});
    s.querySelector('.p').onclick = function(){ api('settings', { limit:+$('s-l').value, max:+$('s-m').value }).then(function(j){ toast(j.ok ? 'Saved' : 'Please check the numbers.', !j.ok); if (j.ok) go(day.daypass); }).catch(function(){}); };
    s.querySelector('.x').onclick = function(){ location.href = '/api/desk/export?product=daypass&month=' + s.querySelector('[type=month]').value; };
  }
  function adder(c, path, nums, done, d){
    var f = c.querySelector('form'), idem = uid(); f.elements.date.value = d;
    f.onsubmit = function(e){ e.preventDefault(); var x = { idem:idem };
      Array.prototype.forEach.call(f.elements, function(i){ if (i.name) x[i.name] = i.type === 'checkbox' ? i.checked : nums.indexOf(i.name) >= 0 ? +i.value || 0 : i.value; });
      api(path, x).then(function(r){ f.querySelector('.err').textContent = r.ok ? '' : why(r); if (!r.ok) return; idem = uid(); toast('Added ' + r.code); ['name','phone','email','notes'].forEach(function(k){ f.elements[k].value = ''; }); f.elements.override.checked = false; done(x.date); }).catch(function(){}); };
  }

  // ---------- Gatsby's ----------
  function gatsbys(){
    day.gatsbys = day.gatsbys || today(); var h = HERO.gatsbys, say = hero(h[0], h[1], h[2]), plan = [];
    var cal = monthCal('table', function(d){ go(d); top.scrollIntoView({ behavior:'smooth', block:'start' }); }), top = card(), inp = dayBar(top, 'gatsbys', go), info = el('<div></div>'); top.appendChild(info);
    var c = card('<h2>Tables</h2><div class="list"></div>'), l = c.querySelector('.list');
    top.classList.add('dcard'); function go(d){ day.gatsbys = d; inp.value = d; cal.show(d); return api('tables?date=' + d).then(function(j){
      if (day.gatsbys !== d) return; plan = j.plan;
      say.textContent = j.booked ? n(j.booked, 'guest is', 'guests are') + ' booked for dinner ' + dayName(d) + '.' : 'No tables are booked ' + dayName(d) + (d < today() ? '.' : ' yet.');
      var at = {}; j.bookings.forEach(function(b){ if (b.status === 'confirmed' || b.status === 'arrived') at[b.slot] = (at[b.slot] || 0) + b.guests; });
      info.innerHTML = '<h2 style="margin:16px 0 0">' + esc(j.pretty) + '</h2>' + (j.title ? '<div class="special"><b>' + esc(j.title) + '</b> · ' + esc(j.venue) + (j.price ? ' · US$' + j.price + ' per person, plus tax and service charge' : '') + '</div>' : '')
        + stats([[j.booked, 'guests booked of ' + j.limit], [Math.max(0, j.limit - j.booked), 'places left online'], [j.arrived, 'arrived']]) + (j.closed ? '<div class="closed">Closed to online bookings: ' + esc(j.closed) + '</div>' : '')
        + '<div class="slots">' + j.slots.map(function(s){ return '<span class="' + (at[s.t] ? 'on' : '') + '">' + s.label + (at[s.t] ? ': ' + n(at[s.t], 'guest', 'guests') : '') + '</span>'; }).join('') + '</div>';
      l.innerHTML = j.bookings.length ? '' : '<p class="muted" style="margin:0">No tables booked for this evening.</p>';
      j.bookings.forEach(function(b){
        var r = bookingRow(b, function(){ go(day.gatsbys); }, [b.guestsText, j.areas ? b.areaText || 'inside or outside' : null, b.occasion && b.occasion !== 'Just dinner' ? b.occasion : null, b.code, b.channel === 'desk' ? 'added at the desk' : null].filter(Boolean).join(' · '));
        if (b.status === 'confirmed' || b.status === 'arrived'){
          var id = 'tb' + b.id, t = plan.length ? '<select id="' + id + '"><option value="">No table yet</option>' + plan.map(function(p){ return '<option' + (p.id === b.table_no ? ' selected' : '') + ' value="' + esc(p.id) + '">' + esc(p.id) + ' (' + p.seats + ' seats, ' + p.area + ')</option>'; }).join('') + '</select>' : '<input id="' + id + '" maxlength="12" placeholder="Table no." value="' + esc(b.table_no || '') + '">';
          var w = el('<div class="tno">' + t + '</div>'), f = w.firstElementChild; f.setAttribute('aria-label', 'Table for ' + b.name);
          f.onchange = function(){ api('tables/assign', { id:b.id, table:f.value.trim() }).then(function(x){ toast(x.ok ? 'Table saved for ' + b.name : why(x), !x.ok); if (!x.ok) f.value = b.table_no || ''; else b.table_no = f.value.trim(); }).catch(function(){}); };
          r.querySelector('.acts').prepend(w);
        }
        l.appendChild(r); }); }).catch(function(){}); }
    go(day.gatsbys);
    page.appendChild(board('gatsbys')); page.insertBefore(page.lastChild, page.children[1]);
    reqList('group', 'Group requests, 6 or more');
    var wl = reqList('waitlist', 'Special evenings not open yet');

    var times = ''; for (var m = 1080; m <= 1410; m += 30){ var hm = Math.floor(m / 60) + ':' + (m % 60 ? '30' : '00'); times += '<option value="' + hm + '">' + to12(hm) + '</option>'; }
    var a = card('<details class="more addc"><summary>Add a table (phone or walk-in)</summary><form><div class="grid2"><div><label for="t-date">Date</label><input id="t-date" name="date" type="date" required></div><div><label for="t-slot">Time</label><select id="t-slot" name="slot">' + times + '</select></div><div><label for="t-g">Guests</label><input id="t-g" name="guests" type="number" min="1" value="2"></div><div><label for="t-area">Seating</label><select id="t-area" name="area"><option value="">No preference</option><option value="inside">Inside</option><option value="outside">Outside</option></select></div></div><div class="grid2"><div><label for="t-name">Name</label><input id="t-name" name="name" required></div><div><label for="t-phone">Phone</label><input id="t-phone" name="phone" type="tel"></div><div><label for="t-email">Email (optional)</label><input id="t-email" name="email" type="email"></div></div><div style="margin-top:10px"><label for="t-notes">Notes</label><input id="t-notes" name="notes"></div><label class="ck"><input type="checkbox" name="notify">Email the guest a confirmation</label><label class="ck"><input type="checkbox" name="override">Add anyway, even if the evening is full or closed</label><button class="b p">Add table</button> <span class="err" role="alert"></span></form></details>');
    adder(a, 'tables/add', ['guests'], function(d){ go(d); }, day.gatsbys);
    if (!can('gatsbys')) return;
    evenings(function(){ go(day.gatsbys); });
    closures('table', 'Close an evening for a private event, and guests can’t book it online.', function(){ go(day.gatsbys); wl().catch(function(){}); refreshCounts().catch(function(){}); });
    planEditor();
    var s = card('<details class="more"><summary>Limits and monthly numbers</summary><div><div class="grid2"><div><label for="g-l">Online guests per evening</label><input id="g-l" type="number" min="1"></div><div><label for="g-s">Online guests at the same time</label><input id="g-s" type="number" min="1"></div><div><label for="g-m">Guests per booking</label><input id="g-m" type="number" min="1"></div></div><p style="margin-top:12px"><button class="b p" type="button">Save limits</button></p><div class="bar"><input type="month" aria-label="Month" value="' + today().slice(0,7) + '"><button class="b x" type="button">Download the month (CSV)</button></div></div></details>');
    api('settings').then(function(j){ var t = j.settings.table; $('g-l').value = t.limit; $('g-s').value = t.slotLimit; $('g-m').value = t.max; }).catch(function(){});
    s.querySelector('.p').onclick = function(){ api('tables/settings', { limit:+$('g-l').value, slotLimit:+$('g-s').value, max:+$('g-m').value }).then(function(j){ toast(j.ok ? 'Saved' : 'Please check the numbers.', !j.ok); if (j.ok) go(day.gatsbys); }).catch(function(){}); };
    s.querySelector('.x').onclick = function(){ location.href = '/api/desk/export?product=table&month=' + s.querySelector('[type=month]').value; };
  }
  function keyName(k){ return k.slice(0,3) === 'dow' ? 'Every ' + DOW[+k[3]] : fmt(k); }
  function evenings(changed){
    var c = card('<details class="more"><summary>Special evenings</summary><p class="muted small">When dinner is somewhere else or at other times. Guests see the title and the text when they choose that date.</p><div class="tb"></div><form style="margin-top:14px"><div class="grid2"><div><label for="e-day">When</label><select id="e-day"><option value="">One date</option>' + DOW.map(function(d, i){ return '<option value="dow' + i + '">Every ' + d + '</option>'; }).join('') + '</select></div><div><label for="e-date">Date</label><input id="e-date" type="date"></div><div><label for="e-venue">Where</label><select id="e-venue"><option>Gatsby’s Restaurant</option><option>Blushy’s Bar &amp; Grill</option><option>The Skywalk</option></select></div></div><div class="grid2"><div><label for="e-title">Title</label><input id="e-title" maxlength="80"></div><div><label for="e-first">First time</label><input id="e-first" type="time" step="1800"></div><div><label for="e-last">Last time</label><input id="e-last" type="time" step="1800"></div><div><label for="e-cap">Online guests</label><input id="e-cap" type="number" min="1" placeholder="As usual"></div></div><div style="margin:10px 0"><label for="e-note">Text for guests</label><input id="e-note" maxlength="300"></div><button class="b p">Save evening</button> <span class="err" role="alert"></span></form></details>');
    var tb = c.querySelector('.tb'), f = c.querySelector('form'); $('e-day').onchange = function(){ $('e-date').disabled = !!$('e-day').value; };
    function load(x){ return api('evenings', x).then(function(j){ c.querySelector('.err').textContent = j.ok ? '' : why(j); if (!j.ok) return false; tb.innerHTML = '<table><tbody></tbody></table>';
      j.evenings.forEach(function(e){ var r = document.createElement('tr'); r.innerHTML = '<td>' + keyName(e.key) + '</td><td><b style="font-weight:600">' + esc(e.title) + '</b><br><span class="muted small">' + esc(e.venue) + (e.first || e.last ? ' · ' + (e.first ? 'from ' + to12(e.first) : '') + (e.last ? ' to ' + to12(e.last) : '') : '') + (e.cap ? ' · ' + e.cap + ' online guests' : '') + '</span></td><td class="r"><button type="button" class="b">Edit</button> <button type="button" class="b d">Remove</button></td>';
        var b = r.querySelectorAll('button'); b[0].onclick = function(){ var w = e.key.slice(0,3) === 'dow'; $('e-day').value = w ? e.key : ''; $('e-date').disabled = w; $('e-date').value = w ? '' : e.key; $('e-venue').value = e.venue; $('e-title').value = e.title; $('e-first').value = e.first || ''; $('e-last').value = e.last || ''; $('e-cap').value = e.cap || ''; $('e-note').value = e.note || ''; $('e-title').focus(); };
        b[1].onclick = function(){ if (!b[1].dataset.sure){ b[1].dataset.sure = 1; b[1].textContent = 'Tap again'; return; } load({ key:e.key, remove:true }).then(function(){ toast('Removed'); changed(); }); }; tb.querySelector('tbody').appendChild(r); }); return true; }).catch(function(){}); }
    f.onsubmit = function(e){ e.preventDefault(); load({ key:$('e-day').value || $('e-date').value, venue:$('e-venue').value, title:$('e-title').value, first:$('e-first').value, last:$('e-last').value, cap:$('e-cap').value, note:$('e-note').value }).then(function(ok){ if (ok){ toast('Saved'); f.reset(); $('e-date').disabled = false; changed(); } }); }; load();
  }
  function planEditor(){
    var c = card('<details class="more"><summary>Table plan</summary><p class="muted small">Add the tables as they stand in the restaurant and drag them into place. Guests see the plan only when you switch it on.</p><div class="pl"></div><div class="fp-key"><span><i></i>Inside</span><span><i class="o"></i>Outside</span></div><div class="grid2"><div><label for="p-id">Table</label><input id="p-id" maxlength="12" placeholder="1"></div><div><label for="p-seats">Seats</label><input id="p-seats" type="number" min="1" max="20" value="4"></div><div><label for="p-area">Where</label><select id="p-area"><option value="inside">Inside</option><option value="outside">Outside</option></select></div><div><label for="p-shape">Shape</label><select id="p-shape"><option value="square">Square</option><option value="round">Round</option></select></div></div><div class="bar" style="margin-top:12px"><button type="button" class="b" data-a="add">Add table</button><button type="button" class="b" data-a="upd" disabled>Change the chosen table</button><button type="button" class="b d" data-a="del" disabled>Remove it</button></div><label class="ck" style="margin-top:16px"><input type="checkbox" id="p-live">Guests choose their table on this plan</label><div class="bar"><button type="button" class="b p" data-a="save">Save the plan</button><span class="muted small st"></span></div></details>');
    var P = [], sel = null, box = c.querySelector('.pl'), B = function(a){ return c.querySelector('[data-a=' + a + ']'); };
    function dirty(){ c.querySelector('.st').textContent = 'Not saved yet'; }
    function draw(){ FPPlan.draw(box, P, { edit:true, selected:sel, pick:function(t, moved, quiet){ sel = t.id; if (moved) dirty(); $('p-id').value = t.id; $('p-seats').value = t.seats; $('p-area').value = t.area; $('p-shape').value = t.shape; if (!quiet) draw(); } }); B('upd').disabled = B('del').disabled = !sel; }
    function read(){ return { id:$('p-id').value.trim(), seats:+$('p-seats').value, area:$('p-area').value, shape:$('p-shape').value }; }
    B('add').onclick = function(){ var t = read(); if (!t.id) t.id = String(P.length + 1); if (P.some(function(x){ return x.id === t.id; })){ for (var i = 1; P.some(function(x){ return x.id === String(i); }); i++); t.id = String(i); } if (!(t.seats > 0)) return toast('Please add the number of seats.', true); t.x = 12 + (P.length % 6) * 15; t.y = 16 + Math.floor(P.length / 6) % 4 * 22; P.push(t); sel = t.id; dirty(); draw(); $('p-id').value = t.id; };
    B('upd').onclick = function(){ var t = P.find(function(x){ return x.id === sel; }), r = read(); if (!t || !r.id || !(r.seats > 0)) return; if (r.id !== sel && P.some(function(x){ return x.id === r.id; })) return toast('There is already a table ' + r.id + '.', true); Object.assign(t, r); sel = r.id; dirty(); draw(); };
    B('del').onclick = function(){ P = P.filter(function(x){ return x.id !== sel; }); sel = null; dirty(); draw(); };
    $('p-live').onchange = dirty;
    B('save').onclick = function(){ api('plan', { plan:P, live:$('p-live').checked }).then(function(j){ if (!j.ok) return toast('Couldn’t save the plan.', true); $('p-live').checked = !!j.live; c.querySelector('.st').textContent = ''; toast(j.live ? 'Saved. Guests can choose a table.' : 'Saved. Guests don’t see the plan.'); }).catch(function(){}); };
    api('settings').then(function(j){ P = j.settings.table.plan; $('p-live').checked = j.settings.table.planLive; draw(); }).catch(function(){});
  }

  // ---------- guests in the hotel: check-in gives them a code for their own page (/stay/) ----------
  function guestsPage(){
    var say = hero('/img/desk-rooms.webp', 'Guests in the hotel', 'In-house <em>guests</em>');
    var a = card('<h2>Check a guest in</h2><p class="muted small" style="margin:0 0 10px">They get an email with their code and a link to their own page: food to the room, Audrey’s Spa and requests, all on the room bill.</p><form><div class="grid2"><div><label for="g-room">Room</label><input id="g-room" required maxlength="10" inputmode="numeric"></div><div><label for="g-name">Guest name</label><input id="g-name" required maxlength="80"></div><div><label for="g-dep">Check-out</label><input id="g-dep" type="date" required></div><div><label for="g-n">Guests</label><input id="g-n" type="number" min="1" max="12" value="2"></div><div><label for="g-email">Email</label><input id="g-email" type="email" required></div><div><label for="g-ph">Phone or WhatsApp (optional)</label><input id="g-ph" type="tel"></div><div><label for="g-al">Allergies (optional)</label><input id="g-al" maxlength="300" placeholder="No nuts, no shellfish"></div><div><label for="g-vi">Which stay with us (optional)</label><input id="g-vi" type="number" min="1" max="99" placeholder="1 for the first time"></div><div style="grid-column:1/-1"><label for="g-no">Notes for the team (optional)</label><input id="g-no" maxlength="600" placeholder="Honeymoon, loves the corner table, early riser"></div></div><p class="err" role="alert"></p><button class="b p">Check in and get the code</button></form><div class="made"></div>'), f = a.querySelector('form');
    $('g-dep').value = add(today(), 3); $('g-dep').min = today();
    var bb = board('frontdesk'); page.insertBefore(bb, page.children[1]);
    var c = card('<h2>In the hotel now</h2><div class="list"></div>'), l = c.querySelector('.list');
    function draw(j){ l.innerHTML = ''; say.textContent = j.stays.length ? n(j.stays.length, 'room is', 'rooms are') + ' checked in.' : 'No one is checked in on the desk yet.';
      if (!j.stays.length) l.innerHTML = '<p class="muted" style="margin:0">Check a guest in above, and their room shows here.</p>';
      j.stays.forEach(function(s){ var late = s.depart < today(), r = el('<div class="bk"><div><span class="nm"></span><span class="tag ' + (late ? 't-noshow">Past check-out' : 't-arrived">In') + '</span><div class="meta"></div></div><div class="acts"></div></div>'), x = r.querySelector('.acts');
        r.querySelector('.nm').textContent = 'Room ' + s.room + ' · ' + s.name; r.querySelector('.meta').textContent = [fmt(s.arrive) + ' – ' + fmt(s.depart), s.guests ? n(s.guests, 'guest', 'guests') : '', n(s.orders, 'order', 'orders'), s.email, s.phone].filter(Boolean).join(' · ');
        if (s.dnd_at) r.querySelector('.tag').insertAdjacentHTML('afterend', '<span class="tag t-dnd">Do not disturb</span>');
        guestNotes(s).forEach(function(g){ r.firstChild.appendChild(g); });
        function b(t, k, go){ var q = el('<button type="button" class="b ' + k + '">' + t + '</button>'); q.onclick = function(){ go(q); }; x.appendChild(q); }
        b('Show code', 's', function(){ send({ do:'show', id:s.id }, s); });
        b('Edit', '', function(){ edit(r, s); });
        if (s.dnd_at) b('Turn off Do not disturb', '', function(){ send({ do:'dnd', id:s.id }); });
        b('New code', '', function(q){ if (!q.dataset.sure){ q.dataset.sure = 1; q.textContent = 'Tap again: their phone signs out'; return; } send({ do:'code', id:s.id }, s); });
        b('Check out', 'd', function(q){ if (!q.dataset.sure){ q.dataset.sure = 1; q.textContent = 'Tap again: their page closes'; return; } send({ do:'out', id:s.id }); });
        l.appendChild(r); }); }
    function edit(r, s){ var f = el('<form class="grid2" style="grid-column:1/-1;margin-top:6px"><div><label>Room</label><input name="room" required maxlength="10"></div><div><label>Guest name</label><input name="name" required maxlength="80"></div><div><label>Check-out</label><input name="depart" type="date" required></div><div><label>Guests</label><input name="guests" type="number" min="1" max="12"></div><div><label>Email</label><input name="email" type="email" required></div><div><label>Phone or WhatsApp</label><input name="phone" type="tel"></div><div><label>Allergies</label><input name="allergies" maxlength="300"></div><div><label>Which stay with us</label><input name="visit" type="number" min="1" max="99"></div><div style="grid-column:1/-1"><label>Notes for the team</label><input name="notes" maxlength="600"></div><div class="bar" style="grid-column:1/-1"><button class="b p">Save</button><button type="button" class="b">Cancel</button></div></form>');
      ['room','name','depart','guests','email','phone','allergies','visit','notes'].forEach(function(k){ f.elements[k].value = s[k] || ''; }); r.querySelector('.acts').hidden = true; r.appendChild(f); f.elements.name.focus();
      f.querySelector('button[type=button]').onclick = function(){ f.remove(); r.querySelector('.acts').hidden = false; };
      f.onsubmit = function(e){ e.preventDefault(); var x = { do:'edit', id:s.id }; ['room','name','depart','guests','email','phone','allergies','visit','notes'].forEach(function(k){ x[k] = f.elements[k].value; }); send(x).then(function(){ if (!a.querySelector('.err').textContent) toast('Saved'); }); }; }
    function made(m, s){ var site = (FPReplies.site || location.origin) + '/stay/', first = s.name.split(' ')[0], link = site + '#k=' + m.token;
      var msg = 'Welcome to Negril FootePrints Hotel, ' + first + '!\n\nThis is your page for your stay. You can order food and drinks to your room, book Audrey’s Spa, or ask us for anything:\n' + link + '\n\nOr open ' + site + ' and enter room ' + s.room + ' and the code ' + m.code + '.\n\nEverything goes on your room bill, and you sign the check when it arrives. Enjoy your stay!\n\n' + (who() || 'The front desk') + '\nNegril FootePrints Hotel';
      var w = (s.phone || '').replace(/\D/g, ''); if (w.length === 10) w = '1' + w;
      var box = el('<div class="reply" style="margin-top:16px"><h3>Room ' + esc(s.room) + ' · code <b class="code"></b></h3><p class="muted small" style="margin:-6px 0 10px">Write the code on their key card, or send them the message. A new code stops the old one.</p><textarea class="msg-t" readonly></textarea><div class="bar"><button type="button" class="b s">Copy the message</button>' + (w.length >= 10 ? '<button type="button" class="b">Open in WhatsApp</button>' : '') + (s.email ? '<button type="button" class="b">Open in email</button><button type="button" class="b again">Send the welcome email again</button>' : '') + '</div></div>');
      box.querySelector('.code').textContent = m.code; if (m.emailed) box.querySelector('p').textContent = 'We’ve emailed this to ' + s.email + '. Write the code on their key card too. A new code stops the old one.'; var t = box.querySelector('textarea'), q = box.querySelectorAll('button'); t.value = msg; a.querySelector('.made').innerHTML = ''; a.querySelector('.made').appendChild(box); t.style.height = t.scrollHeight + 6 + 'px';
      q[0].onclick = function(){ navigator.clipboard.writeText(msg).then(function(){ toast('Copied'); }); };
      var ag = box.querySelector('.again'); if (ag) ag.onclick = function(){ ag.disabled = true; api('stays', { do:'resend', id:m.id || s.id }).then(function(j){ toast(j.ok && j.made && j.made.emailed ? 'Sent again to ' + s.email + '.' : 'The email didn’t go. Please send the message yourself.', !(j.ok && j.made && j.made.emailed)); }).catch(function(){}); };
      Array.prototype.slice.call(q, 1).filter(function(b){ return !b.classList.contains('again'); }).forEach(function(b){ b.onclick = /WhatsApp/.test(b.textContent) ? function(){ window.open('https://wa.me/' + w + '?text=' + encodeURIComponent(msg), '_blank', 'noopener'); } : function(){ location.href = 'mailto:' + encodeURIComponent(s.email) + '?subject=' + encodeURIComponent('Your stay at Negril FootePrints Hotel') + '&body=' + encodeURIComponent(msg.replace(/\n/g, '\r\n')); }; });
      a.scrollIntoView({ block:'start' }); }
    function send(x, s){ return api('stays', x).then(function(j){ var e = { room:'Please add the room.', name:'Please add the guest’s name.', date:'Please check the check-out date.', no_code:'This code can’t be shown. Please make a new code.', room_taken:'That room is already checked in. Check the last guest out first.', email:'Please add the guest’s email: their code goes there.' };
      a.querySelector('.err').textContent = j.ok ? '' : e[j.error] || why(j); if (!j.ok){ toast(e[j.error] || why(j), true); return; } draw(j); if (j.made && j.made.shown && !j.made.emailed) {} else if (j.made && j.made.emailed) toast('The welcome email is on its way to ' + (s || j.stays.find(function(y){ return y.id === j.made.id; })).email + '.'); else if (j.made && j.emailed === false) toast('Saved, but the email didn’t go. Please send the message below yourself.', true); if (j.made) made(j.made, s || j.stays.find(function(y){ return y.id === j.made.id; })); }).catch(function(){}); }
    f.onsubmit = function(e){ e.preventDefault(); send({ do:'in', room:$('g-room').value, name:$('g-name').value, depart:$('g-dep').value, guests:$('g-n').value, email:$('g-email').value, phone:$('g-ph').value, allergies:$('g-al').value, notes:$('g-no').value, visit:$('g-vi').value }).then(function(){ if (!a.querySelector('.err').textContent){ f.reset(); $('g-dep').value = add(today(), 3); } }); };
    api('stays').then(function(j){ if (j.ok) draw(j); }).catch(function(){});
  }

  function ord(n){ return n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th','st','nd','rd'][n % 10] || 'th'); }
  function guestNotes(s){ var out = [];                                     // what the whole team should know about the guest
    if (s.allergies){ var a = el('<div class="gnote alg"><b>Allergies:</b> <span></span></div>'); a.lastChild.textContent = s.allergies; out.push(a); }
    if (s.notes || s.visit > 1){ var b = el('<div class="gnote"><span></span></div>'); b.firstChild.textContent = [s.visit > 1 ? ord(s.visit) + ' stay with us' : '', s.notes].filter(Boolean).join(' · '); out.push(b); }
    return out; }
  function stars(n){ return '<span class="stars-s" aria-label="' + n + ' of 5">' + '★★★★★'.slice(0, n) + '<i>' + '★★★★★'.slice(n) + '</i></span>'; }

  // ---------- orders from the rooms: a card per room, oldest first, 15 minutes to answer ----------
  var OST = { 'new':'New', doing:'Preparing', onway:'On its way', done:'Done', cancelled:'Cancelled' }, OTAG = { 'new':'t-new', doing:'t-held', onway:'t-replied', done:'t-arrived', cancelled:'t-cancelled' };
  var DEPT = { frontdesk:'Front desk', gatsbys:'Gatsby’s', blushys:'Blushy’s', spa:'Audrey’s Spa' }, rSeen = null, oSeen = null, oTimer = null, oDept = 'all', oAll = 'all', pastOpen = {};
  var NEXT = { food:[['doing','Preparing'],['onway','On its way'],['done','Delivered']], spa:[['doing','Confirm'],['done','Done']], request:[['doing','On it'],['done','Done']] };
  function chime(){ try { var c = new (window.AudioContext || window.webkitAudioContext)(); [0, .18].forEach(function(d, i){ var o = c.createOscillator(), g = c.createGain(); o.frequency.value = i ? 880 : 660; g.gain.setValueAtTime(.0001, c.currentTime + d); g.gain.exponentialRampToValueAtTime(.25, c.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + d + .35); o.connect(g).connect(c.destination); o.start(c.currentTime + d); o.stop(c.currentTime + d + .4); }); } catch(e){} }
  function mm(ms){ var m = Math.round(Math.abs(ms) / 60e3); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function clock(o){ var by = Date.parse(o.answer_by), now = Date.now();                 // the 15-minute timer
    if (o.answered_at){ var t = Date.parse(o.answered_at), late = t > by; return '<span class="clk ' + (late ? 'late' : 'ok') + '">Answered in ' + mm(t - by + 15 * 60e3) + (late ? ', ' + mm(t - by) + ' late' : '') + '</span>'; }
    if (o.status === 'cancelled') return '';
    return now > by ? '<span class="clk late">Answer now: ' + mm(now - by) + ' late</span>' : '<span class="clk ' + (by - now < 5 * 60e3 ? 'soon' : 'ok') + '">Answer within ' + mm(by - now) + '</span>'; }
  function orderBlock(o){
    var open = /^(new|doing|onway)$/.test(o.status), r = el('<div class="ob' + (open ? '' : ' past') + '"><div class="ob-main"><div class="ob-h"><b></b><span class="tag ' + OTAG[o.status] + '">' + OST[o.status] + '</span><span class="tag t-dept">' + DEPT[o.dept] + '</span></div><div class="meta m1"></div><div class="meta m2"></div>' + (o.note ? '<div class="notes"></div>' : '') + '<div class="clkrow"></div></div><div class="ob-act"></div></div>'), x = r.querySelector('.ob-act');
    r.querySelector('b').textContent = o.kind === 'food' && o.due ? o.title.replace(' to the room', '') + ', for ' + o.when_text.replace(/^Today, /, 'today at ') : o.title;
    r.querySelector('.m1').textContent = o.kind === 'food' ? o.items.map(function(i){ return i[1] + ' × ' + i[0]; }).join(', ') : o.kind === 'request' ? o.items.map(function(i){ return i[0] + ': ' + i[1]; }).join(' · ') : o.items.map(function(i){ return i[0]; }).join(' + ');
    r.querySelector('.m2').textContent = [o.kind === 'spa' ? o.when_text : '', 'received ' + stamp(o.created_at), o.total ? 'US$' + o.total.toFixed(2) + ' to the room bill' : '', o.updated_by ? OST[o.status] + ' by ' + o.updated_by : ''].filter(Boolean).join(' · ');
    if (o.note) r.querySelector('.notes').textContent = o.note;
    r.querySelector('.clkrow').innerHTML = clock(o) + (o.rating ? ' <span class="clk ' + (o.rating <= 3 ? 'late' : 'ok') + '">Guest: ' + o.rating + ' of 5' + (o.rating_note ? ' · “' + esc(o.rating_note) + '”' : '') + '</span>' : '');
    if (!ME.readonly){
      if (open){ var st = NEXT[o.kind], i = st.findIndex(function(s){ return s[0] === o.status; }), nx = st[i + 1] || st[0];
        var go = el('<button type="button" class="b s big">' + nx[1] + '</button>'); go.onclick = function(){ go.disabled = true; setO(o, { status:nx[0] }); }; x.appendChild(go);
        var cc = el('<button type="button" class="b d big">Cancel</button>'); cc.onclick = function(){ if (!cc.dataset.sure){ cc.dataset.sure = 1; cc.textContent = 'Tap again'; return; } setO(o, { status:'cancelled' }); }; x.appendChild(cc); }
      else if (o.status === 'done' && o.total){ var pb = el('<button type="button" class="b big ' + (o.posted_at ? 'posted' : '') + '">' + (o.posted_at ? '✓ On the room bill' : 'Put on the room bill') + '</button>'); pb.title = o.posted_at ? 'By ' + o.posted_by + ', ' + stamp(o.posted_at) : 'Tick when it’s entered in Room Key'; pb.onclick = function(){ setO(o, { posted:!o.posted_at }); }; x.appendChild(pb); } }
    return r; }
  function setO(o, x){ x.id = o.id; api('orders', x).then(function(j){ if (!j.ok) return toast(why(j), true); toast(x.posted !== undefined ? (x.posted ? 'Marked as on the room bill' : 'Unmarked') : 'Room ' + o.room + ': ' + OST[x.status]); boardDraw(j); refreshCounts().catch(function(){}); }).catch(function(){}); }
  var boardBox = null, boardOnly = null, boardJ = null;
  function board(only){                                                     // only = one team (its own tab), or every team (Orders)
    boardOnly = only || null; oDept = only || oAll;
    var c = card('<div class="dayh" style="margin-bottom:6px"><h2>' + (only ? 'Orders from the rooms' : 'Rooms') + '</h2><span class="muted small">Updates by itself · answer within 15 minutes</span></div>' + (only ? '' : '<div class="seg deps"></div>') + '<div class="rooms"></div><details class="more speedd" style="margin-top:16px"><summary>How fast we answer, last 7 days</summary><div class="speed"></div></details>');
    boardBox = c;
    if (!only){ var seg = c.querySelector('.deps'); [['all','All teams']].concat(Object.keys(DEPT).map(function(k){ return [k, DEPT[k]]; })).forEach(function(x){ var b = el('<button type="button"></button>'); b.textContent = x[1]; b.dataset.k = x[0]; b.setAttribute('aria-pressed', oDept === x[0]); b.onclick = function(){ oDept = oAll = x[0]; seg.querySelectorAll('button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); if (boardJ) boardDraw(boardJ); }; seg.appendChild(b); }); }
    function load(){ return api('orders').then(function(j){ if (j.ok && boardBox === c && c.isConnected) boardDraw(j); }).catch(function(){}); }
    load(); clearInterval(oTimer); oTimer = setInterval(function(){ if (!c.isConnected){ clearInterval(oTimer); return; } if (!document.hidden) load(); }, 15000);
    return c; }
  function boardDraw(j){ boardJ = j; var c = boardBox; if (!c) return;
    var list = j.orders.filter(function(o){ return oDept === 'all' || o.dept === oDept; });
    var fresh = j.orders.filter(function(o){ return o.status === 'new'; }).map(function(o){ return o.id; }); if (oSeen && fresh.some(function(id){ return oSeen.indexOf(id) < 0; })){ chime(); toast('A new order from a room'); } oSeen = fresh;
    var rooms = {}; list.forEach(function(o){ var r = rooms[o.room] = rooms[o.room] || { room:o.room, name:o.name, depart:o.depart, list:[] }; r.list.push(o); });
    var R = Object.keys(rooms).map(function(k){ var r = rooms[k]; r.open = r.list.filter(function(o){ return /^(new|doing|onway)$/.test(o.status); }); r.first = r.open.length ? Math.min.apply(null, r.open.map(function(o){ return Date.parse(o.status === 'new' ? o.answer_by : o.due ? o.due.replace(' ', 'T') + ':00-05:00' : o.created_at); })) : Infinity; return r; })
      .sort(function(a, b){ return a.first - b.first || (a.room < b.room ? -1 : 1); });
    var dn = (j.rooms || []).filter(function(y){ return y.dnd_at; }), strip = c.querySelector('.dndstrip');
    if (!strip){ strip = el('<p class="dndstrip"></p>'); c.querySelector('.rooms').before(strip); }
    strip.hidden = !dn.length; strip.innerHTML = dn.length ? '<b>Do not disturb:</b> ' + dn.map(function(y){ return 'Room ' + esc(y.room); }).join(', ') + '. No knocking and no cleaning; what they order still goes to them.' : '';
    if (j.boss && j.ratings){ var low = j.ratings.filter(function(x){ return x.rating <= 3; }).map(function(x){ return x.id; });
      if (rSeen && low.some(function(id){ return rSeen.indexOf(id) < 0; })){ chime(); toast('A guest gave a low rating. See Guest ratings below.', true); } rSeen = low; }
    var box = c.querySelector('.rooms'); box.innerHTML = ''; if (!R.length) box.innerHTML = '<p class="muted" style="margin:6px 0 0">No orders from the rooms' + (oDept === 'all' ? '' : ' for ' + DEPT[oDept]) + ' in the last day and a half.</p>';
    var many = R.length > 8, blocks = {};
    R.forEach(function(r){ var b = many ? 'Rooms ' + r.room.slice(0, -2) + '…' : ''; (blocks[b] = blocks[b] || []).push(r); });
    Object.keys(blocks).forEach(function(b){ if (b){ var h = el('<h3 class="blkh"></h3>'); h.textContent = b; box.appendChild(h); } var g = el('<div class="roomgrid"></div>'); box.appendChild(g);
      blocks[b].forEach(function(r){ var late = r.open.some(function(o){ return o.status === 'new' && Date.now() > Date.parse(o.answer_by); }), nw = r.open.filter(function(o){ return o.status === 'new'; }).length;
        var k = el('<section class="roomc' + (late ? ' late' : nw ? ' fresh' : r.open.length ? '' : ' quiet') + '"><header><span class="rn"></span><span class="gn"></span>' + (nw ? '<span class="tag t-new">' + nw + ' new</span>' : '') + '</header><div class="obs"></div></section>'), obs = k.querySelector('.obs');
        k.querySelector('.rn').textContent = 'Room ' + r.room; k.querySelector('.gn').textContent = r.name + ' · until ' + fmt(r.depart).replace(/, \d{4}$/, '');
        var st = (j.rooms || []).find(function(y){ return y.room === r.room; }) || r.list[0];
        if (st.dnd_at) k.querySelector('header').insertAdjacentHTML('beforeend', '<span class="tag t-dnd">Do not disturb</span>');
        var gn = guestNotes(st); if (gn.length){ var gw = el('<div class="gnotes"></div>'); gn.forEach(function(x){ gw.appendChild(x); }); obs.appendChild(gw); }
        r.open.sort(function(a, b){ return a.id - b.id; }).forEach(function(o){ obs.appendChild(orderBlock(o)); });
        var past = r.list.filter(function(o){ return r.open.indexOf(o) < 0; }); if (past.length){ var d = el('<details class="more pastd"><summary>' + n(past.length, 'earlier order', 'earlier orders') + (past.some(function(o){ return o.status === 'done' && o.total && !o.posted_at; }) ? ' · not yet on the room bill' : '') + '</summary><div></div></details>'); past.reverse().forEach(function(o){ d.lastChild.appendChild(orderBlock(o)); }); d.open = !!pastOpen[r.room]; d.ontoggle = function(){ pastOpen[r.room] = d.open; }; obs.appendChild(d); }
        g.appendChild(k); }); });
    var mg = c.querySelector('.mgr'); if (j.boss && !boardOnly){ if (!mg){ mg = el('<div class="mgr"><details class="more ratd"><summary></summary><div class="rats"></div></details><details class="more repd"><summary>Yesterday in the rooms</summary><div class="rep"></div></details></div>'); c.appendChild(mg); }
      var L = j.ratings || [], bad = L.filter(function(x){ return x.rating <= 3; }).length;
      mg.querySelector('.ratd summary').innerHTML = '<span>Guest ratings, last 14 days' + (L.length ? ' · average ' + (Math.round(L.reduce(function(a, x){ return a + x.rating; }, 0) / L.length * 10) / 10) + ' of 5' : '') + (bad ? ' · <b class="lowc">' + n(bad, 'low rating', 'low ratings') + '</b>' : '') + '</span>';
      mg.querySelector('.rats').innerHTML = L.length ? L.map(function(x){ return '<div class="rat' + (x.rating <= 3 ? ' low' : '') + '">' + stars(x.rating) + ' <b>Room ' + esc(x.room) + '</b> · ' + esc(x.title) + ' · ' + esc(DEPT[x.dept] || '') + (x.rating_note ? '<div class="rq">“' + esc(x.rating_note) + '”</div>' : '') + '<div class="muted small">' + esc(x.name) + ' · ' + stamp(x.rated_at) + (x.answered_by ? ' · answered by ' + esc(x.answered_by) : '') + '</div></div>'; }).join('') : '<p class="muted">No ratings yet. Guests rate an order after it’s delivered.</p>';
      var R2 = j.report; if (R2) mg.querySelector('.rep').innerHTML = '<p><b>' + fmt(R2.day) + '</b>: ' + n(R2.orders, 'order', 'orders') + (R2.cancelled ? ' (and ' + R2.cancelled + ' cancelled)' : '') + ', US$' + R2.money.toFixed(2) + ' delivered.</p>'
        + (Object.keys(R2.teams).length ? '<table><tr><th>Team</th><th class="r">Orders</th><th class="r">Answered in 15 min</th><th class="r">Delivered</th></tr>' + Object.keys(R2.teams).map(function(k){ var t = R2.teams[k]; return '<tr><td>' + (DEPT[k] || k) + '</td><td class="r">' + t.orders + '</td><td class="r">' + (t.answered ? Math.round(t.onTime / t.answered * 100) + '%' : '–') + '</td><td class="r">US$' + t.money.toFixed(2) + '</td></tr>'; }).join('') + '</table>' : '')
        + '<p>' + (R2.notOnBill.n ? n(R2.notOnBill.n, 'delivered order', 'delivered orders') + ' (US$' + R2.notOnBill.money.toFixed(2) + ') still to put on the room bill.' : 'Everything delivered is on the room bills.') + (R2.avg ? ' Guests rated the day ' + R2.avg + ' of 5.' : '') + '</p><p class="muted small">The same summary goes out every morning at 7 AM with the Day Pass list.</p>'; }
    var sp = c.querySelector('.speed'); sp.innerHTML = Object.keys(j.speed).length ? '<table><tr><th>Team</th><th class="r">Orders</th><th class="r">Answered on time</th><th class="r">Usual time</th></tr>' + Object.keys(j.speed).map(function(k){ var s = j.speed[k]; return '<tr><td>' + DEPT[k] + '</td><td class="r">' + s.all + '</td><td class="r">' + (s.answered ? Math.round(s.onTime / s.answered * 100) + '%' : '–') + '</td><td class="r">' + (s.median == null ? '–' : s.median + ' min') + '</td></tr>'; }).join('') + '</table>' : '<p class="muted">No orders yet.</p>';
  }
  setInterval(function(){ if (boardJ && boardBox && boardBox.isConnected && !document.hidden) boardDraw(boardJ); }, 30000);      // the timers move on
  function ordersPage(){ hero('/img/desk-gatsbys.webp', 'From the rooms', 'Room <em>orders</em>').textContent = 'Every room with an order, the oldest waiting first.'; board(); }
  function blushysPage(){ hero('/img/table-bonfire.webp', 'Breakfast, lunch and drinks to the rooms', 'Blushy’s <em>Bar & Grill</em>').textContent = 'Orders from the rooms for Blushy’s kitchen and bar.'; board('blushys'); }

  // ---------- Audrey's Spa: the day, with guests' bookings and time the spa blocks itself ----------
  function spaDay(){
    var d = today(), c = card('<h2>The spa day</h2><div class="bar" style="margin-bottom:12px"><button class="b" type="button" aria-label="Previous day">‹</button><button class="b" type="button">Today</button><button class="b" type="button" aria-label="Next day">›</button><input type="date" aria-label="Date"></div><div class="track"></div><div class="list"></div><details class="more" style="margin-top:14px"><summary>Block a time (phone or walk-in booking, a break)</summary><div class="grid2"><div><label for="sp-a">From</label><input id="sp-a" type="time" step="900" value="10:00"></div><div><label for="sp-b">To</label><input id="sp-b" type="time" step="900" value="11:00"></div><div><label for="sp-n">What it is</label><input id="sp-n" maxlength="120" placeholder="Walk-in, Hot Stone, Room 2105"></div></div><button type="button" class="b p" style="margin-top:12px">Block this time</button></details><details class="more rules" style="margin-top:10px" hidden><summary>Online booking rules (guests who book on the website)</summary><p class="muted small" style="margin:8px 0 10px">Provisional: to confirm with the hotel. In-house guests keep their own rule, one hour ahead.</p><div class="grid2"><div><label for="sp-l">Book at least this many hours ahead</label><input id="sp-l" type="number" min="0" max="168"></div><div><label for="sp-c">Change or cancel until this many hours before</label><input id="sp-c" type="number" min="0" max="168"></div></div><button type="button" class="b p sv" style="margin-top:12px">Save rules</button></details>'), x = c.querySelectorAll('.bar button'), i = c.querySelector('[type=date]');
    page.insertBefore(c, page.children[1] || null);
    function go(v){ d = v; i.value = v; api('spa?date=' + v).then(draw).catch(function(){}); }
    function draw(j){ if (!j.ok) return; var t = c.querySelector('.track'), l = c.querySelector('.list'), A = 540, B = 1020, m = function(h){ return +h.slice(0,2) * 60 + +h.slice(3); };
      t.innerHTML = [9,11,13,15].map(function(h){ return '<i class="hr" style="left:' + ((h * 60 - A) / (B - A) * 100) + '%">' + to12(('0' + h).slice(-2) + ':00') + '</i>'; }).join('') + j.list.map(function(b){ return '<span class="blk' + (b.order_id ? ' g' : b.booking_id ? ' w' : '') + '" style="left:' + ((m(b.start) - A) / (B - A) * 100) + '%;width:' + ((m(b.end) - m(b.start)) / (B - A) * 100) + '%"></span>'; }).join('');
      l.innerHTML = j.list.length ? '' : '<p class="muted" style="margin:10px 0 0">Nothing booked on ' + fmt(d) + '. Guests can book any free time online.</p>';
      if (j.lead != null && document.activeElement !== $('sp-l') && document.activeElement !== $('sp-c')){ $('sp-l').value = j.lead; $('sp-c').value = j.cancel; }
      j.list.forEach(function(b){ var r = el('<div class="bk"><div><span class="nm"></span><div class="meta"></div></div><div class="acts"></div></div>'); r.querySelector('.nm').textContent = to12(b.start) + ' – ' + to12(b.end) + ' · ' + (b.order_id || b.booking_id ? b.title : b.note);
        if (b.booking_id){                                      // booked on the website: who it is, how to reach them, what they pay at the spa
          r.querySelector('.nm').insertAdjacentHTML('afterend', '<span class="tag t-old">Website guest</span>' + (b.w_status !== 'confirmed' ? '<span class="tag t-' + b.w_status + '">' + BST[b.w_status] + '</span>' : '') + (b.w_test ? '<span class="tag t-test">Test</span>' : ''));
          r.querySelector('.meta').innerHTML = '<b style="font-weight:600">' + esc(b.w_name) + '</b>' + (b.w_phone ? ' · <a href="tel:' + esc(b.w_phone.replace(/[^\d+]/g,'')) + '">' + esc(b.w_phone) + '</a>' : '') + (b.w_email ? ' · <a href="mailto:' + esc(b.w_email) + '">' + esc(b.w_email) + '</a>' : '') + ' · ' + esc(b.w_code)
            + ((b.w_addons || []).length ? '<br>With ' + esc(b.w_addons.join(', ')) : '') + (b.w_due ? '<br>Pays at the spa: $' + (b.w_due % 1 ? b.w_due.toFixed(2) : b.w_due) + ' with tax and service' : '');
          if (b.w_notes){ var nt = el('<div class="notes"></div>'); nt.textContent = b.w_notes; r.firstChild.appendChild(nt); }
          if (!ME.readonly && b.w_status === 'confirmed'){ var k = el('<button type="button" class="b d">Cancel booking</button>'); k.onclick = function(){ if (k.dataset.sure !== '1'){ k.dataset.sure = '1'; k.textContent = 'Tap again to cancel'; return; }
            k.disabled = true; api('status', { id:b.booking_id, status:'cancelled', notify:true }).then(function(q){ toast(q.ok ? 'Cancelled. The time is free again.' : 'Couldn’t cancel. Please try again.', !q.ok); go(d); }).catch(function(){ k.disabled = false; }); }; r.querySelector('.acts').appendChild(k); }
          l.appendChild(r); return; }
        r.querySelector('.meta').textContent = b.order_id ? 'Room ' + b.room + ' · ' + b.name + ' · booked by the guest' + (b.status === 'doing' ? ', confirmed' : '') : 'Blocked by ' + (b.created_by || 'the spa');
        if (!b.order_id && !ME.readonly){ var f = el('<button type="button" class="b">Free this time</button>'); f.onclick = function(){ api('spa', { do:'free', id:b.id, date:d }).then(draw); }; r.querySelector('.acts').appendChild(f); }
        l.appendChild(r); }); }
    x[0].onclick = function(){ go(add(d, -1)); }; x[1].onclick = function(){ go(today()); }; x[2].onclick = function(){ go(add(d, 1)); }; i.onchange = function(){ if (i.value) go(i.value); };
    c.querySelector('.b.p').onclick = function(){ api('spa', { do:'block', date:d, start:$('sp-a').value, end:$('sp-b').value, note:$('sp-n').value }).then(function(j){ if (!j.ok) return toast('Please check the times.', true); toast('Blocked'); $('sp-n').value = ''; draw(j); }).catch(function(){}); };
    c.querySelector('.rules').hidden = !can('spa');
    c.querySelector('.sv').onclick = function(){ api('spa/settings', { lead:+$('sp-l').value, cancel:+$('sp-c').value }).then(function(j){ toast(j.ok ? 'Saved' : 'Please check the numbers.', !j.ok); if (j.ok) go(d); }).catch(function(){}); };
    if (ME.readonly) c.querySelector('details').hidden = true; go(d);
  }

  // ---------- the team: who has a sign-in and what they see ----------
  var ROLE = { admin:['Manager','Everything, with all settings'], fb:['Food and beverage','Gatsby’s, with its settings'], events:['Events','Celebrations, Retreats and the events calendar'], reservations:['Reservations','Rooms: requests and unfinished bookings'], frontdesk:['Front desk','Every section, without settings'], spa:['Audrey’s Spa','The spa day and spa requests'], owner:['Owner','Everything, to look at only'] };
  var ABOUT = { admin:'where you’ll see every booking and request', fb:'where you’ll find the table bookings and group requests for Gatsby’s', events:'where you’ll find the wedding, celebration and retreat requests and the events calendar', reservations:'where you’ll find the room requests and unfinished bookings', frontdesk:'where the front desk will find every booking and request', spa:'where you’ll see the spa bookings for each day and can block time', owner:'where you can see every booking and request at the hotel' };
  function roleSelect(id, v){ return '<select id="' + id + '">' + Object.keys(ROLE).map(function(k){ return '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + ROLE[k][0] + '</option>'; }).join('') + '</select>'; }
  function team(){
    page.appendChild(el('<section class="card"><h2>Team</h2><p class="muted" style="margin:0">' + (ME.setup ? 'Start with your own sign-in: press “This is me” next to your name and choose a password. From that moment the shared password stops working, and you can send everyone else their link.' : 'Each person has their own sign-in and sees only their sections. Send them their link, and they choose their own password. If someone leaves, turn off their access.') + '</p></section>'));
    var c = card('<h2>People</h2><div class="list"></div>'), l = c.querySelector('.list');
    var a = card('<details class="more"><summary>Add a person</summary><form><div class="grid2"><div><label for="tm-n">Name</label><input id="tm-n" required maxlength="60"></div><div><label for="tm-e">Email</label><input id="tm-e" type="email" required maxlength="120"></div><div><label for="tm-r">Sees</label>' + roleSelect('tm-r', 'frontdesk') + '</div></div><p class="muted small" id="tm-s" style="margin:10px 0"></p><p class="err" role="alert"></p><button class="b p">Add</button></form></details>'), f = a.querySelector('form');
    function hint(){ $('tm-s').textContent = ROLE[$('tm-r').value][1] + '.'; } $('tm-r').onchange = hint; hint(); if (ME.setup) a.hidden = true;
    function bad(j){ return { exists:'That email already has a sign-in.', email:'Please check the email address.', self:'You can’t change your own access. Another manager can.' }[j.error] || why(j); }
    function send(b, done){ return api('team', b).then(function(j){ if (!j.ok){ if (b.do === 'add') f.querySelector('.err').textContent = bad(j); else toast(bad(j), true); return; } f.querySelector('.err').textContent = ''; draw(j.people); if (done) done(j); }).catch(function(){}); }
    function draw(list){ l.innerHTML = ''; list.forEach(function(p){
      var self = p.email === ME.email, r = el('<div class="bk' + (p.active ? '' : ' cancelled') + '"><div><span class="nm"></span><span class="tag ' + (!p.active ? 't-cancelled' : p.ready ? 't-arrived' : p.invited ? 't-held' : '') + '">' + (!p.active ? 'Access is off' : p.ready ? 'Ready' : p.invited ? 'Link not used yet' : 'Needs a link') + '</span><div class="meta"></div><div class="meta">' + ROLE[p.role][0] + ': ' + ROLE[p.role][1] + (p.last_seen ? ' · last here ' + stamp(p.last_seen) : '') + '</div></div><div class="acts"></div></div>'), x = r.querySelector('.acts');
      r.querySelector('.nm').textContent = p.name + (self ? ' (you)' : ''); r.querySelector('.meta').textContent = p.email; r.dataset.id = p.id;
      function b(t, k, go){ var q = el('<button type="button" class="b ' + k + '">' + t + '</button>'); q.onclick = function(){ go(q); }; x.appendChild(q); }
      if (ME.setup){ if (p.role === 'admin' && p.active) b('This is me', 's', function(){ send({ do:'link', id:p.id }, function(j){ location.hash = 'join/' + j.link; }); }); }
      else if (!p.active) b('Turn on', '', function(){ send({ do:'active', id:p.id, active:true }); });
      else { b(p.ready || p.invited ? 'New link' : 'Get the link', p.ready ? '' : 's', function(){ send({ do:'link', id:p.id }, function(j){ show(p, j.link); }); });
        if (!self) b('Turn off', 'd', function(q){ if (!q.dataset.sure){ q.dataset.sure = 1; q.textContent = 'Tap again to turn off'; return; } send({ do:'active', id:p.id, active:false }, function(){ toast(p.name + ' can’t sign in any more.'); }); }); }
      l.appendChild(r); }); }
    function show(p, k){ var r = l.querySelector('[data-id="' + p.id + '"]'), till = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-US', { timeZone:'America/Jamaica', month:'long', day:'numeric' }), site = deskAt || location.origin + '/desk/', first = p.name.split(' ')[0]; if (/^(Dr|Mr|Mrs|Ms)\.?$/.test(first)) first += ' ' + p.name.split(' ').pop();
      var m = (p.role === 'frontdesk' || p.role === 'reservations' ? 'Hi,' : 'Hi ' + first + ',') + '\n\nI’ve set up your own access to the FootePrints Online Desk, ' + ABOUT[p.role] + '.\n\nPlease open this link and choose your password:\n' + site + '#join/' + k + '\n\nThe link works once, until ' + till + '. Please don’t forward it. After that, sign in with ' + p.email + ' and your password here:\n' + site + '\n\nThank you!\n' + ME.name;
      var b = el('<div class="reply" style="grid-column:1/-1"><h3>Message for ' + esc(p.name) + '</h3><textarea class="msg-t" readonly></textarea><div class="bar"><button type="button" class="b s">Copy the message</button><button type="button" class="b">Open in email</button></div><p class="muted small" style="margin:10px 0 0">' + (p.ready ? 'The old password works until the new one is chosen.' : 'You won’t see this link again. If it gets lost, make a new one.') + '</p></div>'), t = b.querySelector('textarea'), q = b.querySelectorAll('button'); r.appendChild(b); t.value = m; t.style.height = t.scrollHeight + 6 + 'px';
      q[0].onclick = function(){ navigator.clipboard.writeText(m).then(function(){ toast('Copied'); }, function(){ t.focus(); t.select(); document.execCommand('copy'); toast('Copied'); }); };
      q[1].onclick = function(){ location.href = 'mailto:' + encodeURIComponent(p.email) + '?subject=' + encodeURIComponent('Your access to the FootePrints Online Desk') + '&body=' + encodeURIComponent(m.replace(/\n/g, '\r\n')); }; b.scrollIntoView({ block:'nearest' }); }
    f.onsubmit = function(e){ e.preventDefault(); send({ do:'add', name:$('tm-n').value, email:$('tm-e').value, role:$('tm-r').value }, function(){ f.reset(); hint(); toast('Added. Now get the link.'); }); };
    api('team').then(function(j){ if (j.ok) draw(j.people); }).catch(function(){});
  }

  // ---------- start ----------
  function start(){ if (/^#join\//.test(location.hash)) return login();
    return api('me').then(function(j){ ME = j.me; FPReplies.site = j.site; deskAt = j.desk; document.body.classList.toggle('ro', !!ME.readonly); var fd = !!ME.shared; $('who').hidden = !fd; document.querySelector('.me label').hidden = !fd; $('myname').textContent = fd ? '' : ME.name; $('who').value = fd ? who() : ''; day = {}; return refreshCounts(); })
      .then(function(){ $('login').hidden = true; $('app').hidden = false; route(); }).catch(function(){}); }
  window.addEventListener('hashchange', function(){ if (/^#join\//.test(location.hash)) login(); else if (!$('app').hidden) route(); });
  // New requests show up by themselves: the numbers on the tabs every minute, the home page too when nobody is typing in it.
  setInterval(function(){ if (document.hidden || $('app').hidden) return;
    if (tab === 'home' && !page.querySelector('.rq-b') && !page.contains(document.activeElement) && !(page.querySelector('[type=search]') || {}).value){ page.innerHTML = ''; home(); } else refreshCounts().catch(function(){}); }, 60000);
  start();
})();
