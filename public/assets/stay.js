// The guest's page during the stay. Home first (what's on now, their orders, quick buttons), then food to the room,
// Audrey's Spa, requests and their orders. Everything goes on the room bill; nothing is paid online.
(function(){
  var $ = function(id){ return document.getElementById(id); }, page = $('page');
  var M = null, ME = null, tab = 'home', menuK = null, secI = 0, bag = {}, poll = null, askPick = null;
  var TABS = [['home','Home'],['food','Food & drinks'],['spa','Audrey’s Spa'],['ask','Ask us'],['orders','My orders']];
  var STATUS = { 'new':'Received', doing:'Being prepared', onway:'On its way', done:'Delivered', cancelled:'Cancelled' };
  var STATUS_SPA = { 'new':'Booked', doing:'Confirmed', onway:'Confirmed', done:'Done', cancelled:'Cancelled' };
  var STATUS_ASK = { 'new':'Received', doing:'On it', onway:'On it', done:'Done', cancelled:'Cancelled' };
  function el(h){ var t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function money(n){ return 'US$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }
  function to12(hm){ var h = +hm.slice(0,2); return (h % 12 || 12) + (hm.slice(3) !== '00' ? ':' + hm.slice(3) : '') + (h < 12 ? ' AM' : ' PM'); }
  function fmt(d, o){ return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', Object.assign({ timeZone:'UTC', weekday:'short', month:'short', day:'numeric' }, o || {})); }
  function add(d, n){ var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0,10); }
  function mins(hm){ return +hm.slice(0,2) * 60 + +hm.slice(3); }
  function hm(m){ return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2); }
  function dayName(d){ return d === ME.today ? 'Today' : d === add(ME.today, 1) ? 'Tomorrow' : fmt(d); }
  var tt; function toast(t, bad){ var x = $('toast'); x.textContent = t; x.className = bad ? 'bad' : ''; x.hidden = false; clearTimeout(tt); tt = setTimeout(function(){ x.hidden = true; }, bad ? 6000 : 3000); }
  function api(p, body){ return fetch('/api/stay/' + p, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type':'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials:'same-origin' })
    .then(function(r){ return r.json().then(function(j){ if (r.status === 401 && j.error === 'signin'){ login(); throw j; } return j; }); }); }
  function go(t){ tab = t; draw(); window.scrollTo(0, 0); }

  // ---------- opening the page: the link from the email, or room number and code ----------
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
  function refresh(){ if (document.hidden) return; api('me').then(function(j){ if (!j.ok) return; var a = JSON.stringify(ME.orders); ME = j; if (JSON.stringify(j.orders) !== a && (tab === 'orders' || tab === 'home')) draw(); else tabs(); }).catch(function(){}); }
  function live(){ return ME.orders.filter(function(o){ return /^(new|doing|onway)$/.test(o.status); }); }
  function tabs(){ var t = $('tabs'), n = live().length; t.innerHTML = '';
    TABS.forEach(function(x){ var b = el('<button type="button" class="tab">' + x[1] + (x[0] === 'orders' && n ? ' <span class="n">' + n + '</span>' : '') + '</button>'); if (x[0] === tab) b.setAttribute('aria-current', 'page'); b.onclick = function(){ go(x[0]); }; t.appendChild(b); }); }
  function draw(){ tabs(); page.innerHTML = ''; $('bag').hidden = true;
    var h = +ME.now.slice(0,2), hero = el('<section class="hero"><img src="/img/' + ({ spa:'desk-spa.webp', food:'table-gatsbys.webp' }[tab] || 'desk-home.webp') + '" alt=""><div><p class="eyebrow"></p><h1></h1><p class="say"></p></div></section>');
    hero.querySelector('.eyebrow').textContent = 'Room ' + ME.room + ' · check-out ' + fmt(ME.depart) + ', 12 PM';
    hero.querySelector('h1').innerHTML = { home:'Good ' + (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening') + ', <em>' + esc(ME.first) + '</em>', food:'Food <em>to your room</em>', spa:'Audrey’s <em>Spa</em>', ask:'Ask <em>us</em>', orders:'My <em>orders</em>' }[tab];
    hero.querySelector('.say').textContent = { home:'Everything for your stay in one place. It all goes on your room bill.', food:'From our kitchen and bar, now or for later.', spa:'Treatments 9 AM – 5 PM. Choose a time that suits you.', ask:'Anything you need in your room, just ask.', orders:'What you’ve ordered and booked, as it happens.' }[tab];
    page.appendChild(hero); ({ home:home, food:food, spa:spa, ask:ask, orders:orders })[tab](); }

  // ---------- home ----------
  function servedNow(){ return M.menus.filter(function(m){ return m.k !== 'drinks' && ME.now >= m.from && ME.now < m.to; })[0]; }
  function nextMeal(){ var l = M.menus.filter(function(m){ return m.k !== 'drinks'; }); return l.find(function(m){ return ME.now < m.from; }) || l[0]; }
  function home(){
    var now = servedNow(), sat = new Date(ME.today + 'T12:00:00Z').getUTCDay() === 6, n = mins(ME.now), on = [];
    on.push(now ? [now.title + ' is being served', 'At ' + (now.k === 'dinner' ? 'Gatsby’s Restaurant' : 'Blushy’s Bar & Grill') + ' or in your room, until ' + to12(now.to) + '.'] : ['The kitchen opens at ' + to12(nextMeal().from), 'You can pre-order ' + nextMeal().title.toLowerCase() + ' now.']);
    if (n < 18 * 60) on.push(n >= 16 * 60 ? ['Happy hour, until 6 PM', 'Two for one on selected drinks at Blushy’s Bar & Grill.'] : ['Happy hour at 4 PM', 'Two for one on selected drinks at Blushy’s Bar & Grill, 4 – 6 PM.']);
    if (sat && n < 21 * 60) on.push(['Bonfire tonight at 7 PM', 'On the beach, every Saturday.']);
    if (n >= 9 * 60 && n < 17 * 60) on.push(['Pool and spa open until 5 PM', 'Book a treatment below.']);
    var c = el('<section class="card"><h2>Right now</h2><div class="nowl"></div></section>'); page.appendChild(c);
    on.forEach(function(x){ var r = el('<div class="nowi"><b></b><span></span></div>'); r.firstChild.textContent = x[0]; r.lastChild.textContent = x[1]; c.querySelector('.nowl').appendChild(r); });
    var lv = live(); if (lv.length){ var o = el('<section class="card"><div class="dayh"><h2>On its way</h2><button type="button" class="link">All my orders</button></div><div class="list"></div></section>'); o.querySelector('.link').onclick = function(){ go('orders'); }; lv.slice(0, 3).forEach(function(x){ o.querySelector('.list').appendChild(orderRow(x)); }); page.appendChild(o); }
    var un = ME.orders.filter(function(o){ return o.status === 'done' && (!o.rating || Object.prototype.hasOwnProperty.call(THX, o.id)) && o.created_at > new Date(Date.now() - 2 * 864e5).toISOString(); })[0];
    if (un){ var rc = el('<section class="card"><h2>How was it?</h2><div class="list"></div></section>'); rc.querySelector('.list').appendChild(orderRow(un)); page.appendChild(rc); }
    page.appendChild(roomCard());
    var q = el('<section class="card"><h2>What would you like?</h2><div class="tiles"></div></section>'), g = q.querySelector('.tiles'); page.appendChild(q);
    var T = [['food', now ? 'Order ' + now.title.toLowerCase() : 'Pre-order ' + nextMeal().title.toLowerCase(), 'Delivered to your room'], ['spa', 'Book Audrey’s Spa', 'Massage, facials, body treatments'], ['towels', 'Fresh towels', 'We bring them to your room'],
      ['cleaning', 'Room cleaning', 'Choose a good time'], ['latecheckout', 'Late check-out', 'Until 3 PM or 6 PM'], ['transfer', 'Airport transfer', 'A private car to Montego Bay'], ['table', 'Reserve a table at Gatsby’s', 'Dinner 6 – 10 PM'], ['wa', 'Message the front desk', 'WhatsApp']];
    T.forEach(function(x){ var b = el('<button type="button" class="tile"><b></b><small></small></button>'); b.firstChild.textContent = x[1]; b.lastChild.textContent = x[2];
      b.onclick = x[0] === 'food' || x[0] === 'spa' ? function(){ go(x[0]); } : x[0] === 'table' ? function(){ window.open('/table/', '_blank', 'noopener'); } : x[0] === 'wa' ? function(){ window.open('https://wa.me/' + M.whatsapp + '?text=' + encodeURIComponent('Hello, this is ' + ME.first + ' in room ' + ME.room + '. '), '_blank', 'noopener'); } : function(){ askPick = x[0]; go('ask'); };
      g.appendChild(b); });
    var k = el('<section class="card"><h2>Good to know</h2><div class="info"></div></section>'); page.appendChild(k);
    M.info.forEach(function(x){ var d = el('<details class="more"><summary></summary><p></p></details>'); d.firstChild.textContent = x.t; d.lastChild.textContent = x.d; k.querySelector('.info').appendChild(d); });
  }

  // ---------- your room: Do not disturb, allergies ----------
  function roomCard(){
    var c = el('<section class="card room"><div class="dnd"><div><b>Do not disturb</b><small></small></div><button type="button" class="b"></button></div>'
      + '<details class="more"><summary>Allergies or food we should know about</summary><div class="alg"><textarea maxlength="300" placeholder="For example: no nuts, no shellfish"></textarea><button type="button" class="b s">Save</button></div></details></section>');
    var on = !!ME.dnd, b = c.querySelector('.dnd button'), t = c.querySelector('textarea');
    c.classList.toggle('on', on); b.textContent = on ? 'Turn off' : 'Turn on'; b.className = 'b ' + (on ? 'd' : 's');
    c.querySelector('small').textContent = on ? 'On. Please also hang the sign on your door. We won’t knock or come to clean; anything you order still comes to you.' : 'Turn it on and we won’t knock or come to clean. Please also hang the sign on your door.';
    b.onclick = function(){ b.disabled = true; api('prefs', { dnd: !on }).then(function(){ return api('me'); }).then(function(j){ ME = j; toast(ME.dnd ? 'Do not disturb is on.' : 'Do not disturb is off.'); draw(); }).catch(function(){ b.disabled = false; toast('Something went wrong. Please try again.', 1); }); };
    t.value = ME.allergies || ''; if (ME.allergies) c.querySelector('details').open = true;
    c.querySelector('.alg button').onclick = function(){ api('prefs', { allergies: t.value }).then(function(){ ME.allergies = t.value.trim(); toast(ME.allergies ? 'Saved. The kitchen and the spa will see it.' : 'Removed.'); }).catch(function(){ toast('Something went wrong. Please try again.', 1); }); };
    return c;
  }
  var THX = {};                                                              // rated in this visit: keep the thank-you (and the Google link) on screen
  function thanksEl(review){ var t = review ? el('<div class="rate"><div class="thanks"><b>Thank you, we’re so glad!</b><span>Would you share a few words on Google? It helps other travellers find us.</span><a class="b s" target="_blank" rel="noopener">Review us on Google</a></div></div>') : el('<div class="rate"><div class="thanks"><b>Thank you for telling us.</b><span>Our manager will look at this today and may get in touch.</span></div></div>');
    if (review) t.querySelector('a').href = review; return t; }
  function rateBox(o){
    var w = el('<div class="rate"><b>How was it?</b><div class="stars" role="group" aria-label="Your rating"></div><div class="rnext" hidden><textarea maxlength="400" placeholder="Anything to tell us? (optional)"></textarea><button type="button" class="b s">Send</button></div></div>'), st = 0, S = w.querySelector('.stars');
    for (var i = 1; i <= 5; i++) (function(n){ var x = el('<button type="button" class="star" aria-label="' + n + ' of 5">★</button>'); x.onclick = function(){ st = n; S.querySelectorAll('.star').forEach(function(y, k){ y.classList.toggle('on', k < n); y.setAttribute('aria-pressed', k < n); }); w.querySelector('.rnext').hidden = false; w.querySelector('textarea').placeholder = n <= 3 ? 'What went wrong? Our manager reads this today.' : 'Anything to tell us? (optional)'; }; S.appendChild(x); })(i);
    w.querySelector('.rnext button').onclick = function(){ var btn = this; btn.disabled = true;
      api('rate', { id:o.id, stars:st, note:w.querySelector('textarea').value }).then(function(j){
        if (!j.ok){ btn.disabled = false; toast('Something went wrong. Please try again.', 1); return; }
        o.rating = st; THX[o.id] = j.review || ''; w.replaceWith(thanksEl(THX[o.id]));
      }).catch(function(){ btn.disabled = false; toast('Something went wrong. Please try again.', 1); }); };
    return w;
  }

  // ---------- food and drinks: every menu any time, now or for later ----------
  function isOpen(m){ return ME.now >= m.from && ME.now < m.to; }
  function food(){
    if (!menuK){ var s = servedNow(); menuK = s ? s.k : nextMeal().k; secI = 0; }
    var m = M.menus.find(function(x){ return x.k === menuK; });
    var c = el('<section class="card mcard"><div class="mtabs meals"></div><p class="hours"></p><div class="mtabs cats"></div><div class="dishes"></div><p class="fine">Prices in US dollars, plus 10% government tax and 15% service charge, and a ' + money(ME.fee) + ' room service charge per order. V vegan · G gluten-free.</p></section>');
    page.appendChild(c);
    M.menus.forEach(function(x){ var b = el('<button type="button"></button>'); b.textContent = x.title; b.setAttribute('aria-pressed', x.k === menuK); b.onclick = function(){ menuK = x.k; secI = 0; draw(); }; c.querySelector('.meals').appendChild(b); });
    c.querySelector('.hours').textContent = isOpen(m) ? 'Served now, until ' + to12(m.to) + '. Order for right away or for later.' : 'Served ' + to12(m.from) + ' – ' + to12(m.to) + '. Order now, and choose the time you’d like it.';
    m.sections.forEach(function(s, i){ var b = el('<button type="button"></button>'); b.textContent = s.t; b.setAttribute('aria-pressed', i === secI); b.onclick = function(){ secI = i; c.querySelectorAll('.cats button').forEach(function(y, j){ y.setAttribute('aria-pressed', j === i); }); dishes(); }; c.querySelector('.cats').appendChild(b); });
    c.querySelector('.cats').hidden = m.sections.length < 2;
    function dishes(){ var box = c.querySelector('.dishes'); box.innerHTML = '';
      m.sections[secI].items.forEach(function(it){ var key = m.k + '|' + it.n, d = el('<div class="dish"><div><b></b>' + (it.d ? '<div class="d"></div>' : '') + '</div><div class="qty"></div></div>'), q = d.querySelector('.qty');
        d.querySelector('b').textContent = it.n + (it.t ? ' · ' + it.t.join(' ') : ''); if (it.d) d.querySelector('.d').textContent = it.d;
        function paint(){ var n = bag[key] || 0; q.innerHTML = '<span class="pr">' + money(it.p) + '</span>' + (n ? '<button type="button" aria-label="One less ' + esc(it.n) + '">−</button><span class="c">' + n + '</span>' : '') + '<button type="button" class="add" aria-label="Add ' + esc(it.n) + '">+</button>';
          q.querySelectorAll('button').forEach(function(b){ b.onclick = function(){ bag[key] = Math.max(0, (bag[key] || 0) + (b.classList.contains('add') ? 1 : -1)); if (!bag[key]) delete bag[key]; paint(); bagBar(); }; }); }
        paint(); box.appendChild(d); }); }
    dishes(); bagBar();
  }
  function lines(){ var m = M.menus.find(function(x){ return x.k === menuK; }), all = m.sections.reduce(function(a, s){ return a.concat(s.items); }, []);
    return Object.keys(bag).filter(function(k){ return k.indexOf(menuK + '|') === 0; }).map(function(k){ var it = all.find(function(x){ return x.n === k.slice(menuK.length + 1); }); return { n:it.n, p:it.p, q:bag[k], k:k }; }); }
  function bagBar(){ var l = lines(), n = l.reduce(function(a, x){ return a + x.q; }, 0), sub = l.reduce(function(a, x){ return a + x.p * x.q; }, 0);
    $('bag').hidden = !n || tab !== 'food'; $('bag-n').textContent = n + (n === 1 ? ' item' : ' items'); $('bag-t').textContent = money(sub) + ' before tax'; $('bag-go').onclick = review; }
  // the times this menu can arrive: today from 30 minutes ahead, and every day until check-out
  function slots(m, day){ var a = mins(m.from), b = mins(m.to) - 30, out = []; if (day === ME.today) a = Math.max(a, Math.ceil((mins(ME.now) + 30) / 30) * 30);
    for (var t = a; t <= b; t += 30) out.push(hm(t)); return out; }
  function review(){
    var m = M.menus.find(function(x){ return x.k === menuK; }), when = { asap:isOpen(m), day:null, time:null }, days = [];
    for (var d = ME.today; d <= ME.depart && days.length < 8; d = add(d, 1)) if (slots(m, d).length) days.push(d);
    if (!when.asap){ when.day = days[0] || null; when.time = when.day ? slots(m, when.day)[0] : null; }
    page.innerHTML = ''; $('bag').hidden = true; window.scrollTo(0, 0);
    var c = el('<section class="card"><div class="dayh"><h2>Your ' + esc(m.title.toLowerCase()) + ' order</h2><button type="button" class="link">Add more</button></div><div class="olist"></div><h3 class="sub">When would you like it?</h3><div class="seg wseg"></div><div class="times wt"></div><label for="note" style="margin-top:14px">Anything we should know? (optional)</label><textarea id="note" maxlength="300" placeholder="An allergy, no ice, cutlery for two…"></textarea><table class="sum"></table><p class="muted small" style="margin:0 0 14px">We’ll bring it to Room ' + esc(ME.room) + '. It goes on your room bill: you sign the check when it arrives.</p><p class="err" role="alert"></p><button type="button" class="b p" id="send"></button></section>');
    page.appendChild(c); c.querySelector('.link').onclick = draw;
    function lst(){ var l = lines(), b = c.querySelector('.olist'); b.innerHTML = ''; if (!l.length){ draw(); return; }
      l.forEach(function(x){ var r = el('<div class="dish"><div><b></b></div><div class="qty"><span class="pr">' + money(x.p * x.q) + '</span><button type="button">−</button><span class="c">' + x.q + '</span><button type="button" class="add">+</button></div></div>'); r.querySelector('b').textContent = x.n;
        var q = r.querySelectorAll('button'); q[0].onclick = function(){ bag[x.k]--; if (!bag[x.k]) delete bag[x.k]; lst(); }; q[1].onclick = function(){ bag[x.k]++; lst(); }; b.appendChild(r); });
      var sub = l.reduce(function(a, x){ return a + x.p * x.q; }, 0);
      c.querySelector('.sum').innerHTML = '<tr><td>Food and drinks</td><td>' + money(sub) + '</td></tr><tr><td>10% government tax and 15% service charge</td><td>' + money(sub * .25) + '</td></tr><tr><td>Room service charge</td><td>' + money(ME.fee) + '</td></tr><tr class="t"><td>Total on your room bill</td><td>' + money(sub * 1.25 + ME.fee) + '</td></tr>'; }
    function wdraw(){ var s = c.querySelector('.wseg'), t = c.querySelector('.wt'); s.innerHTML = ''; t.innerHTML = '';
      if (isOpen(m)){ var a = el('<button type="button">As soon as possible</button>'); a.setAttribute('aria-pressed', when.asap); a.onclick = function(){ when.asap = true; wdraw(); }; s.appendChild(a); }
      days.forEach(function(d){ var b = el('<button type="button"></button>'); b.textContent = dayName(d); b.setAttribute('aria-pressed', !when.asap && when.day === d); b.onclick = function(){ when.asap = false; when.day = d; when.time = slots(m, d)[0]; wdraw(); }; s.appendChild(b); });
      if (!when.asap && when.day) slots(m, when.day).forEach(function(x){ var b = el('<button type="button">' + to12(x) + '</button>'); b.setAttribute('aria-pressed', when.time === x); b.onclick = function(){ when.time = x; wdraw(); }; t.appendChild(b); });
      $('send').textContent = when.asap ? 'Send my order' : when.day ? 'Order for ' + (when.day === ME.today ? 'today' : when.day === add(ME.today, 1) ? 'tomorrow' : fmt(when.day)) + ' at ' + to12(when.time) : 'Send my order';
      $('send').disabled = !when.asap && !when.day; if (!when.asap && !days.length) t.innerHTML = '<span class="muted small">There’s no time left for this menu before you check out.</span>'; }
    lst(); wdraw();
    $('send').onclick = function(){ var b = $('send'), l = lines(); b.disabled = true; c.querySelector('.err').textContent = '';
      api('order', { kind:'food', menu:m.k, items:l.map(function(x){ return [x.n, x.q]; }), note:$('note').value, day:when.asap ? null : when.day, time:when.asap ? null : when.time })
      .then(function(j){ b.disabled = false; if (!j.ok){ c.querySelector('.err').textContent = j.error === 'closed' ? 'This menu isn’t served right now. Please choose a time.' : j.error === 'time' ? 'That time has just passed. Please choose another.' : 'Couldn’t send it. Please try again, or message the front desk.'; return; }
        l.forEach(function(x){ delete bag[x.k]; }); toast(when.asap ? 'Thank you. Your order is on its way to the kitchen.' : 'Thank you. We’ll bring it ' + dayName(when.day).toLowerCase() + ' at ' + to12(when.time) + '.'); return api('me').then(function(r){ ME = r; go('orders'); }); }).catch(function(){ b.disabled = false; toast('No connection. Please try again.', true); }); };
  }

  // ---------- Audrey's Spa ----------
  var spaI = 0;
  function spa(){
    var c = el('<section class="card"><p class="muted" style="margin:0 0 12px"></p><div class="seg cats2"></div><div class="list"></div></section>'), l = c.querySelector('.list'); page.appendChild(c);
    c.querySelector('p').textContent = M.spaNote + ' Prices plus 10% government tax and 15% service charge, on your room bill.';
    M.spa.forEach(function(g, i){ var b = el('<button type="button"></button>'); b.textContent = g.t; b.setAttribute('aria-pressed', i === spaI); b.onclick = function(){ spaI = i; draw(); }; c.querySelector('.cats2').appendChild(b); });
    M.spa[spaI].items.forEach(function(it){ var b = el('<button type="button" class="trt" aria-expanded="false"><b></b><span class="pr">' + money(it.p) + '</span><small></small></button>'), box = null;
      b.querySelector('b').textContent = it.n + ', ' + it.min + ' min'; b.querySelector('small').textContent = it.d;
      b.onclick = function(){ if (box){ box.remove(); box = null; b.setAttribute('aria-expanded', 'false'); return; } l.querySelectorAll('.pick').forEach(function(x){ x.remove(); }); l.querySelectorAll('.trt').forEach(function(x){ x.setAttribute('aria-expanded', 'false'); }); b.setAttribute('aria-expanded', 'true'); box = booker(it); b.after(box); };
      l.appendChild(b); });
  }
  function booker(it){
    var days = [], d = ME.today; while (d <= ME.depart && days.length < 14){ days.push(d); d = add(d, 1); }
    var box = el('<div class="pick"><label>Add something (optional)</label><div class="addons"></div><label style="margin-top:12px">Day</label><div class="seg days"></div><label style="margin-top:12px">Time</label><div class="times"><span class="muted small">Choose a day.</span></div><label for="sn" style="margin-top:10px">Note (optional)</label><input id="sn" maxlength="200" placeholder="Pressure you like, an injury, your scrub choice…"><p class="err"></p><button type="button" class="b p" disabled>Choose a day and time</button></div>');
    var sel = { day:null, start:null, add:[] }, bk = box.querySelector('.b.p'), times = box.querySelector('.times');
    M.addons.forEach(function(a){ var x = el('<label class="ck"><input type="checkbox"> </label>'); x.appendChild(document.createTextNode(a.n + ', ' + a.min + ' min, ' + money(a.p))); x.firstChild.dataset.n = a.n;
      x.firstChild.onchange = function(){ sel.add = Array.prototype.filter.call(box.querySelectorAll('.addons input'), function(i){ return i.checked; }).map(function(i){ return i.dataset.n; }); if (sel.day) load(); }; box.querySelector('.addons').appendChild(x); });
    function minutes(){ return it.min + sel.add.reduce(function(n, a){ return n + M.addons.find(function(x){ return x.n === a; }).min; }, 0); }
    days.forEach(function(x){ var b = el('<button type="button"></button>'); b.textContent = dayName(x); b.onclick = function(){ sel.day = x; box.querySelectorAll('.days button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); load(); }; box.querySelector('.days').appendChild(b); });
    function load(){ sel.start = null; bk.disabled = true; bk.textContent = 'Choose a time'; times.innerHTML = '<span class="muted small">Looking…</span>';
      api('spa?date=' + sel.day + '&min=' + minutes() + '&notice=' + (it.notice || 1)).then(function(j){ times.innerHTML = '';
        if (!j.ok || !j.times.length){ times.innerHTML = '<span class="muted small">' + (it.notice ? 'This treatment needs 24 hours’ notice. ' : '') + 'No free time that day. Please choose another day.</span>'; return; }
        j.times.forEach(function(t){ var b = el('<button type="button" aria-pressed="false">' + to12(t) + '</button>'); b.onclick = function(){ sel.start = t; times.querySelectorAll('button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); bk.disabled = false; bk.textContent = 'Book ' + dayName(sel.day).toLowerCase() + ' at ' + to12(t); }; times.appendChild(b); }); }).catch(function(){}); }
    bk.onclick = function(){ bk.disabled = true; api('order', { kind:'spa', name:it.n, min:it.min, date:sel.day, start:sel.start, addons:sel.add, note:box.querySelector('#sn').value })
      .then(function(j){ if (!j.ok){ box.querySelector('.err').textContent = j.error === 'taken' ? 'Someone has just taken that time. Please choose another.' : 'Couldn’t book it. Please try again.'; load(); return; }
        toast('Booked. Please arrive 10 minutes early.'); return api('me').then(function(r){ ME = r; go('orders'); }); }).catch(function(){ bk.disabled = false; }); };
    return box;
  }

  // ---------- ask us: each request asks its own questions ----------
  function ask(){
    var c = el('<section class="card"><div class="asks"></div><div class="pick" hidden style="margin-top:14px"><h3 style="font-size:20px;margin:0 0 6px"></h3><p class="muted small"></p><div class="qs"></div><label for="an" style="margin-top:12px">Note (optional)</label><textarea id="an" maxlength="300"></textarea><p class="err"></p><button type="button" class="b p">Send</button></div></section>'), p = c.querySelector('.pick'), cur = null, val = {};
    page.appendChild(c);
    function field(f){ var w = el('<div class="q"><label></label></div>'); w.firstChild.textContent = f.l + (f.r ? '' : ' (optional)');
      if (f.t === 'choice'){ var g = el('<div class="seg"></div>'); f.o.forEach(function(o){ var b = el('<button type="button" aria-pressed="false"></button>'); b.textContent = o; b.onclick = function(){ val[f.k] = o; g.querySelectorAll('button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); }; g.appendChild(b); }); w.appendChild(g); }
      else if (f.t === 'number'){ var n = el('<div class="qty"><button type="button">−</button><span class="c"></span><button type="button" class="add">+</button></div>'), sp = n.querySelector('.c'); val[f.k] = Math.min(2, f.o[1]); sp.textContent = val[f.k];
        n.firstChild.onclick = function(){ val[f.k] = Math.max(f.o[0], val[f.k] - 1); sp.textContent = val[f.k]; }; n.lastChild.onclick = function(){ val[f.k] = Math.min(f.o[1], val[f.k] + 1); sp.textContent = val[f.k]; }; w.appendChild(n); }
      else { var i = el('<input>'); i.type = f.t === 'text' ? 'text' : f.t; if (f.t === 'date'){ i.min = ME.today; i.value = ME.depart; val[f.k] = ME.depart; } if (f.k === 'flight') i.placeholder = 'For example AA 1234'; i.oninput = function(){ val[f.k] = i.value; }; w.appendChild(i); }
      return w; }
    function pick(a, b){ cur = a; val = {}; c.querySelectorAll('.asks button').forEach(function(y){ y.setAttribute('aria-pressed', y === b); }); p.hidden = false; p.querySelector('h3').textContent = a.n; p.querySelector('p').textContent = a.d || ''; p.querySelector('.err').textContent = '';
      var q = p.querySelector('.qs'); q.innerHTML = ''; a.f.forEach(function(f){ q.appendChild(field(f)); });
      if (a.k === 'latecheckout'){ var x = el('<p class="muted small" style="margin:8px 0 0"></p>'); x.textContent = 'On your check-out day, ' + fmt(ME.depart) + '.'; q.appendChild(x); }
      $('an').placeholder = a.k === 'other' ? 'Tell us what you need' : 'Anything else we should know'; p.querySelector('label[for=an]').textContent = a.k === 'other' ? 'What do you need?' : 'Note (optional)';
      setTimeout(function(){ p.scrollIntoView({ block:'nearest', behavior:'smooth' }); }, 50); }
    M.ask.forEach(function(a){ var b = el('<button type="button" aria-pressed="false"></button>'); b.textContent = a.n; if (a.d){ var s = document.createElement('small'); s.textContent = a.d; b.appendChild(s); } b.onclick = function(){ pick(a, b); }; c.querySelector('.asks').appendChild(b); if (askPick === a.k) setTimeout(function(){ pick(a, b); }, 0); });
    askPick = null;
    p.querySelector('.b').onclick = function(){ var b = this, miss = cur.f.filter(function(f){ return f.r && !val[f.k]; });
      if (miss.length){ p.querySelector('.err').textContent = 'Please answer: ' + miss.map(function(f){ return f.l.replace(/\?$/, '').toLowerCase(); }).join(', ') + '.'; return; }
      b.disabled = true; api('order', { kind:'request', what:cur.k, details:val, note:$('an').value }).then(function(j){ b.disabled = false;
        if (!j.ok){ p.querySelector('.err').textContent = j.error === 'note' ? 'Please tell us what you need.' : j.error === 'details' ? 'Please check your answers.' : 'Couldn’t send it. Please try again.'; return; }
        toast('Thank you. We’re on it.'); return api('me').then(function(r){ ME = r; go('orders'); }); }).catch(function(){ b.disabled = false; }); };
  }

  // ---------- what they have ordered ----------
  function orderRow(o){
    var L = o.kind === 'spa' ? STATUS_SPA : o.kind === 'request' ? STATUS_ASK : STATUS, steps = o.kind === 'food' ? ['new','doing','onway','done'] : o.kind === 'spa' ? ['new','doing','done'] : ['new','doing','done'], at = steps.indexOf(o.status);
    var r = el('<div class="ord"><div><span class="nm"></span><div class="meta"></div>' + (o.status !== 'cancelled' ? '<ol class="steps">' + steps.map(function(x, i){ return '<li class="' + (i < at ? 'did' : i === at ? 'now' : '') + '">' + L[x] + '</li>'; }).join('') + '</ol>' : '') + '</div><div class="acts"><span class="big-st st-' + o.status + '">' + L[o.status] + '</span></div></div>');
    r.querySelector('.nm').textContent = o.kind === 'food' && o.due ? o.title.replace(' to the room', '') + ' for ' + o.when_text.replace(/^Today, /, '') : o.title;
    r.querySelector('.meta').textContent = [o.kind === 'food' ? o.items.map(function(x){ return x[1] + ' × ' + x[0]; }).join(', ') : o.kind === 'request' ? o.items.map(function(x){ return x[0] + ': ' + x[1]; }).join(' · ') : o.items.length > 1 ? o.items.slice(1).map(function(x){ return '+ ' + x[0]; }).join(', ') : '', o.kind === 'spa' ? o.when_text : '', o.total ? money(o.total) + ' on your room bill' : '', o.note].filter(Boolean).join(' · ');
    if (o.status === 'new'){ var b = el('<button type="button" class="b d">Cancel</button>'); b.onclick = function(){ if (!b.dataset.sure){ b.dataset.sure = 1; b.textContent = 'Tap again to cancel'; return; }
      api('cancel', { id:o.id }).then(function(j){ toast(j.ok ? 'Cancelled.' : 'It’s already being prepared. Please message the front desk.', !j.ok); return api('me'); }).then(function(r){ ME = r; draw(); }).catch(function(){}); }; r.querySelector('.acts').appendChild(b); }
    if (Object.prototype.hasOwnProperty.call(THX, o.id)) r.firstChild.appendChild(thanksEl(THX[o.id]));
    else if (o.status === 'done' && !o.rating) r.firstChild.appendChild(rateBox(o));
    else if (o.rating) r.firstChild.appendChild(el('<div class="rated">You rated it ' + o.rating + ' of 5</div>'));
    return r;
  }
  function orders(){
    var c = el('<section class="card"><div class="list"></div></section>'), l = c.querySelector('.list'); page.appendChild(c);
    if (!ME.orders.length) l.innerHTML = '<p class="muted" style="margin:0">Nothing yet. Your orders, spa bookings and requests will show here.</p>';
    ME.orders.forEach(function(o){ l.appendChild(orderRow(o)); });
  }
  start();
})();
