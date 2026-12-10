// The guest's page during the stay: food to the room, Audrey's Spa, requests, and what they have ordered.
(function(){
  var $ = function(id){ return document.getElementById(id); }, page = $('page');
  var M = null, ME = null, tab = 'food', menuK = null, bag = {}, poll = null;
  var TABS = [['food','Food & drinks'],['spa','Audrey’s Spa'],['ask','Ask us'],['orders','My orders']];
  var STATUS = { 'new':'Received', doing:'Being prepared', onway:'On its way', done:'Done', cancelled:'Cancelled' };
  var STATUS_SPA = { 'new':'Booked', doing:'Confirmed', onway:'Confirmed', done:'Done', cancelled:'Cancelled' };
  function el(h){ var t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function money(n){ return 'US$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }
  function to12(hm){ var h = +hm.slice(0,2); return (h % 12 || 12) + (hm.slice(3) !== '00' ? ':' + hm.slice(3) : '') + (h < 12 ? ' AM' : ' PM'); }
  function fmt(d, o){ return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', Object.assign({ timeZone:'UTC', weekday:'short', month:'short', day:'numeric' }, o || {})); }
  function add(d, n){ var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0,10); }
  var tt; function toast(t, bad){ var x = $('toast'); x.textContent = t; x.className = bad ? 'bad' : ''; x.hidden = false; clearTimeout(tt); tt = setTimeout(function(){ x.hidden = true; }, bad ? 6000 : 3000); }
  function api(p, body){ return fetch('/api/stay/' + p, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type':'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials:'same-origin' })
    .then(function(r){ return r.json().then(function(j){ if (r.status === 401 && j.error === 'signin'){ login(); throw j; } return j; }); }); }

  // ---------- opening the page: the link from the front desk, or room number and code ----------
  function login(){ clearInterval(poll); $('app').hidden = true; $('login').hidden = false; }
  $('lf').onsubmit = function(e){ e.preventDefault(); $('lerr').textContent = ''; $('lgo').disabled = true;
    api('login', { room:$('room').value.trim(), code:$('code').value.trim() }).then(function(j){ $('lgo').disabled = false;
      if (!j.ok){ $('lerr').textContent = j.error === 'wait' ? 'Too many tries. Please wait 15 minutes, or ask the front desk.' : 'The room number or the code isn’t right. The front desk can help.'; return; } start(); })
      .catch(function(){ $('lgo').disabled = false; $('lerr').textContent = 'No connection. Please try again.'; }); };
  $('out').onclick = function(){ api('logout', {}).then(login); };

  function start(){
    var k = (location.hash.match(/^#k=([\w-]+)$/) || [])[1];
    (k ? api('login', { token:k }).then(function(j){ history.replaceState(null, '', location.pathname); if (!j.ok){ login(); $('lerr').textContent = 'This link has ended. Please use your room number and code.'; throw j; } }) : Promise.resolve())
      .then(function(){ return Promise.all([api('me'), M ? M : fetch('/assets/room-menu.json').then(function(r){ return r.json(); })]); })
      .then(function(r){ ME = r[0]; M = r[1]; if (!ME.ok) return; $('login').hidden = true; $('app').hidden = false; $('myroom').textContent = 'Room ' + ME.room; draw(); clearInterval(poll); poll = setInterval(refresh, 20000); }).catch(function(){});
  }
  function refresh(){ if (document.hidden) return; api('me').then(function(j){ if (!j.ok) return; var a = JSON.stringify(ME.orders); ME = j; if (JSON.stringify(j.orders) !== a && tab === 'orders') draw(); else tabs(); }).catch(function(){}); }
  function tabs(){ var t = $('tabs'), live = ME.orders.filter(function(o){ return /^(new|doing|onway)$/.test(o.status); }).length; t.innerHTML = '';
    TABS.forEach(function(x){ var b = el('<button type="button" class="tab">' + x[1] + (x[0] === 'orders' && live ? ' <span class="n">' + live + '</span>' : '') + '</button>'); if (x[0] === tab) b.setAttribute('aria-current', 'page'); b.onclick = function(){ tab = x[0]; draw(); window.scrollTo(0, 0); }; t.appendChild(b); }); }
  function draw(){ tabs(); page.innerHTML = ''; $('bag').hidden = true;
    var h = +ME.now.slice(0,2), hero = el('<section class="hero"><img src="/img/desk-home.webp" alt=""><div><p class="eyebrow"></p><h1></h1><p class="say"></p></div></section>');
    hero.querySelector('.eyebrow').textContent = 'Room ' + ME.room + ' · until ' + fmt(ME.depart) + ', 12 PM';
    hero.querySelector('h1').innerHTML = 'Good ' + (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening') + ', <em>' + esc(ME.first) + '</em>';
    hero.querySelector('.say').textContent = { food:'Order from our kitchen and bar, and we’ll bring it to your room.', spa:'Book a treatment at Audrey’s Spa, 9 AM – 5 PM.', ask:'Anything you need in your room, just ask.', orders:'Everything you’ve ordered, as it happens.' }[tab];
    page.appendChild(hero); ({ food:food, spa:spa, ask:ask, orders:orders })[tab](); }

  // ---------- food and drinks ----------
  function openNow(m){ return ME.now >= m.from && ME.now < m.to; }
  function food(){
    var open = M.menus.filter(openNow); if (!menuK || !M.menus.some(function(m){ return m.k === menuK && openNow(m); })) menuK = open.length ? open[0].k : M.menus[0].k;
    var c = el('<section class="card"><div class="seg"></div><p class="when"></p><div class="list"></div></section>'), s = c.querySelector('.seg'); page.appendChild(c);
    M.menus.forEach(function(m){ var b = el('<button type="button"></button>'); b.textContent = m.title; b.setAttribute('aria-pressed', m.k === menuK); b.onclick = function(){ menuK = m.k; draw(); }; s.appendChild(b); });
    var m = M.menus.find(function(x){ return x.k === menuK; }), on = openNow(m), l = c.querySelector('.list');
    c.querySelector('.when').textContent = (on ? 'Served to your room until ' : 'Served to your room from ' + to12(m.from) + ' until ') + to12(m.to) + '. Prices in US dollars, plus 10% government tax, 15% service charge and a ' + money(ME.fee) + ' room service charge per order.';
    m.sections.forEach(function(sec){ var x = el('<div class="menu-sec"><h3></h3></div>'); x.firstChild.textContent = sec.t; l.appendChild(x);
      sec.items.forEach(function(it){ var key = m.k + '|' + it.n, d = el('<div class="dish"><div><b></b>' + (it.d ? '<div class="d"></div>' : '') + '</div><div class="qty"></div></div>'), q = d.querySelector('.qty');
        d.querySelector('b').textContent = it.n + (it.t ? ' · ' + it.t.join(' ') : ''); if (it.d) d.querySelector('.d').textContent = it.d;
        function paint(){ var n = bag[key] || 0; q.innerHTML = '<span class="pr">' + money(it.p) + '</span>' + (on ? (n ? '<button type="button" aria-label="One less">−</button><span>' + n + '</span>' : '') + '<button type="button" class="add" aria-label="Add ' + esc(it.n) + '">+</button>' : '');
          q.querySelectorAll('button').forEach(function(b){ b.onclick = function(){ bag[key] = Math.max(0, (bag[key] || 0) + (b.classList.contains('add') ? 1 : -1)); if (!bag[key]) delete bag[key]; paint(); bagBar(); }; }); }
        paint(); x.appendChild(d); }); });
    bagBar();
  }
  function lines(){ var m = M.menus.find(function(x){ return x.k === menuK; }), all = m.sections.reduce(function(a, s){ return a.concat(s.items); }, []);
    return Object.keys(bag).filter(function(k){ return k.indexOf(menuK + '|') === 0; }).map(function(k){ var it = all.find(function(x){ return x.n === k.slice(menuK.length + 1); }); return { n:it.n, p:it.p, q:bag[k] }; }); }
  function bagBar(){ var l = lines(), n = l.reduce(function(a, x){ return a + x.q; }, 0), sub = l.reduce(function(a, x){ return a + x.p * x.q; }, 0);
    $('bag').hidden = !n || tab !== 'food'; $('bag-n').textContent = n + (n === 1 ? ' item' : ' items'); $('bag-t').textContent = money(sub) + ' before tax'; $('bag-go').onclick = review; }
  function review(){ var l = lines(), sub = l.reduce(function(a, x){ return a + x.p * x.q; }, 0), m = M.menus.find(function(x){ return x.k === menuK; });
    page.innerHTML = ''; $('bag').hidden = true;
    var c = el('<section class="card"><h2>Your order</h2><table class="sum"></table><label for="note">Anything we should know? (optional)</label><textarea id="note" maxlength="300" placeholder="An allergy, no ice, extra napkins…"></textarea><p class="muted small" style="margin:12px 0">We’ll bring it to Room ' + esc(ME.room) + '. It goes on your room bill: you sign the check when it arrives.</p><div class="bar"><button type="button" class="b p" id="send">Send my order</button><button type="button" class="b" id="back">Change it</button></div></section>');
    c.querySelector('.sum').innerHTML = l.map(function(x){ return '<tr><td>' + x.q + ' × ' + esc(x.n) + '</td><td>' + money(x.p * x.q) + '</td></tr>'; }).join('')
      + '<tr><td>10% government tax and 15% service charge</td><td>' + money(sub * .25) + '</td></tr><tr><td>Room service charge</td><td>' + money(ME.fee) + '</td></tr><tr class="t"><td>Total</td><td>' + money(sub * 1.25 + ME.fee) + '</td></tr>';
    page.appendChild(c); window.scrollTo(0, 0); $('back').onclick = draw;
    $('send').onclick = function(){ var b = $('send'); b.disabled = true; api('order', { kind:'food', menu:m.k, items:l.map(function(x){ return [x.n, x.q]; }), note:$('note').value })
      .then(function(j){ b.disabled = false; if (!j.ok){ toast(j.error === 'closed' ? 'The ' + m.title.toLowerCase() + ' menu isn’t served now. Please choose another.' : 'Couldn’t send it. Please try again, or call the front desk.', true); return; }
        l.forEach(function(x){ delete bag[menuK + '|' + x.n]; }); toast('Thank you. Your order is on its way to the kitchen.'); return api('me').then(function(r){ ME = r; tab = 'orders'; draw(); }); }).catch(function(){ b.disabled = false; toast('No connection. Please try again.', true); }); };
  }

  // ---------- Audrey's Spa ----------
  function spa(){
    var c = el('<section class="card"><p class="muted" style="margin:0 0 6px"></p><div class="list"></div></section>'), l = c.querySelector('.list'); page.appendChild(c);
    c.querySelector('p').textContent = M.spaNote + ' Prices plus 10% government tax and 15% service charge, on your room bill.';
    M.spa.forEach(function(g){ var h = el('<h3 class="menu-sec" style="font-size:20px;margin:20px 0 4px"></h3>'); h.textContent = g.t; l.appendChild(h);
      g.items.forEach(function(it){ var b = el('<button type="button" class="trt" aria-expanded="false"><b></b><span class="pr">' + money(it.p) + '</span><small></small></button>'), box = null;
        b.querySelector('b').textContent = it.n + ', ' + it.min + ' min'; b.querySelector('small').textContent = it.d;
        b.onclick = function(){ if (box){ box.remove(); box = null; b.setAttribute('aria-expanded', 'false'); return; } b.setAttribute('aria-expanded', 'true'); box = booker(it); b.after(box); };
        l.appendChild(b); }); });
  }
  function booker(it){
    var days = [], d = ME.today; while (d <= ME.depart && days.length < 14){ days.push(d); d = add(d, 1); }
    var box = el('<div class="pick"><label>Add something (optional)</label><div class="addons"></div><label style="margin-top:12px">Day</label><div class="seg days"></div><label style="margin-top:12px">Time</label><div class="times"><span class="muted small">Choose a day.</span></div><label for="sn" style="margin-top:10px">Note (optional)</label><input id="sn" maxlength="200" placeholder="Pressure you like, an injury, your scrub choice…"><p class="err"></p><button type="button" class="b p" disabled>Book</button></div>');
    var sel = { day:null, start:null, add:[] }, go = box.querySelector('.b.p'), times = box.querySelector('.times');
    M.addons.forEach(function(a){ var x = el('<label class="ck"><input type="checkbox"> </label>'); x.appendChild(document.createTextNode(a.n + ', ' + a.min + ' min, ' + money(a.p)));
      x.firstChild.onchange = function(){ sel.add = Array.prototype.filter.call(box.querySelectorAll('.addons input'), function(i){ return i.checked; }).map(function(i, k){ return i.parentNode.textContent.split(',')[0].trim(); }); if (sel.day) load(); }; box.querySelector('.addons').appendChild(x); });
    function minutes(){ return it.min + sel.add.reduce(function(n, a){ return n + M.addons.find(function(x){ return x.n === a; }).min; }, 0); }
    days.forEach(function(x){ var b = el('<button type="button"></button>'); b.textContent = x === ME.today ? 'Today' : fmt(x); b.onclick = function(){ sel.day = x; box.querySelectorAll('.days button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); load(); }; box.querySelector('.days').appendChild(b); });
    function load(){ sel.start = null; go.disabled = true; times.innerHTML = '<span class="muted small">Looking…</span>';
      api('spa?date=' + sel.day + '&min=' + minutes() + '&notice=' + (it.notice || 1)).then(function(j){ times.innerHTML = '';
        if (!j.ok || !j.times.length){ times.innerHTML = '<span class="muted small">' + (it.notice ? 'This treatment needs 24 hours’ notice. ' : '') + 'No free time that day. Please choose another day.</span>'; return; }
        j.times.forEach(function(t){ var b = el('<button type="button" aria-pressed="false">' + to12(t) + '</button>'); b.onclick = function(){ sel.start = t; times.querySelectorAll('button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); go.disabled = false; go.textContent = 'Book ' + (sel.day === ME.today ? 'today' : fmt(sel.day)) + ' at ' + to12(t); }; times.appendChild(b); }); }).catch(function(){}); }
    go.onclick = function(){ go.disabled = true; api('order', { kind:'spa', name:it.n, min:it.min, date:sel.day, start:sel.start, addons:sel.add, note:box.querySelector('#sn').value })
      .then(function(j){ if (!j.ok){ box.querySelector('.err').textContent = j.error === 'taken' ? 'Someone has just taken that time. Please choose another.' : 'Couldn’t book it. Please try again.'; load(); return; }
        toast('Booked. We look forward to seeing you at Audrey’s Spa.'); return api('me').then(function(r){ ME = r; tab = 'orders'; draw(); window.scrollTo(0, 0); }); }).catch(function(){ go.disabled = false; }); };
    return box;
  }

  // ---------- ask us ----------
  function ask(){
    var c = el('<section class="card"><div class="asks"></div><div class="pick" hidden style="margin-top:14px"><h3 style="font-size:20px;margin:0 0 10px"></h3><p class="muted small"></p><label for="aw">When (optional)</label><input id="aw" maxlength="60" placeholder="Now, after 4 PM, tomorrow morning…"><label for="an" style="margin-top:10px">Note</label><textarea id="an" maxlength="300"></textarea><p class="err"></p><button type="button" class="b p">Send</button></div></section>'), p = c.querySelector('.pick'), cur = null;
    page.appendChild(c);
    M.ask.forEach(function(a){ var b = el('<button type="button" aria-pressed="false"></button>'); b.textContent = a.n; if (a.d){ var s = document.createElement('small'); s.textContent = a.d; b.appendChild(s); }
      b.onclick = function(){ cur = a; c.querySelectorAll('.asks button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); p.hidden = false; p.querySelector('h3').textContent = a.n; p.querySelector('p').textContent = a.d || ''; p.querySelector('.err').textContent = ''; $('an').placeholder = a.k === 'other' ? 'Tell us what you need' : 'Optional'; p.scrollIntoView({ block:'nearest' }); };
      c.querySelector('.asks').appendChild(b); });
    p.querySelector('.b').onclick = function(){ var b = this; b.disabled = true; api('order', { kind:'request', what:cur.k, when:$('aw').value, note:$('an').value }).then(function(j){ b.disabled = false;
      if (!j.ok){ p.querySelector('.err').textContent = j.error === 'note' ? 'Please tell us what you need.' : 'Couldn’t send it. Please try again.'; return; }
      toast('Thank you. We’re on it.'); return api('me').then(function(r){ ME = r; tab = 'orders'; draw(); }); }).catch(function(){ b.disabled = false; }); };
  }

  // ---------- what they have ordered ----------
  function orders(){
    var c = el('<section class="card"><h2>My orders</h2><div class="list"></div></section>'), l = c.querySelector('.list'); page.appendChild(c);
    if (!ME.orders.length) l.innerHTML = '<p class="muted" style="margin:0">Nothing yet. Your orders and spa bookings will show here.</p>';
    ME.orders.forEach(function(o){ var r = el('<div class="ord"><div><span class="nm"></span><span class="tag st-' + o.status + '">' + (o.kind === 'spa' ? STATUS_SPA : STATUS)[o.status] + '</span><div class="meta"></div></div><div class="acts"></div></div>');
      r.querySelector('.nm').textContent = o.title; r.querySelector('.meta').textContent = [o.items.filter(function(x){ return o.kind === 'food'; }).map(function(x){ return x[1] + ' × ' + x[0]; }).join(', '), o.kind !== 'food' ? o.when_text : '', o.total ? money(o.total) + ' on your room bill' : '', o.note].filter(Boolean).join(' · ');
      if (o.status === 'new'){ var b = el('<button type="button" class="b d">Cancel</button>'); b.onclick = function(){ if (!b.dataset.sure){ b.dataset.sure = 1; b.textContent = 'Tap again to cancel'; return; }
        api('cancel', { id:o.id }).then(function(j){ toast(j.ok ? 'Cancelled.' : 'It’s already being prepared. Please call the front desk.', !j.ok); return api('me'); }).then(function(r){ ME = r; draw(); }).catch(function(){}); }; r.querySelector('.acts').appendChild(b); }
      l.appendChild(r); });
  }
  start();
})();
