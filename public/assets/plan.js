// The table plan of Gatsby's. Guests see it on /table/, the team draws it on the Online Desk.
// Each table: { id, seats, area: inside|outside, shape: square|round, x, y } with x and y in % of the drawing.
window.FPPlan = (function(){
  var css = '.fp-plan{position:relative;width:100%;aspect-ratio:16/11;background:#f6f3ec;border:1px solid #ddd6c9;border-radius:20px;overflow:hidden;touch-action:pan-y}'
    + '.fp-t{position:absolute;transform:translate(-50%,-50%);display:grid;place-items:center;align-content:center;gap:1px;min-width:44px;min-height:44px;padding:0;border:2px solid #0f3d44;background:#fff;color:#16343a;font:600 14px/1.1 Figtree,sans-serif;border-radius:12px;cursor:pointer}'
    + '.fp-t small{font:500 10.5px/1 Figtree,sans-serif;color:#4a5f63}.fp-t.round{border-radius:50%}.fp-t.outside{border-color:#3f9c86;background:#e9f7f3}'
    + '.fp-t:disabled{border-color:#d5cfc2;background:#ece7dc;color:#a39c8e;cursor:default}.fp-t:disabled small{color:#a39c8e}'
    + '.fp-t.sel{background:#0f3d44;border-color:#0f3d44;color:#fff}.fp-t.sel small{color:#7dd3bc}.fp-t:focus-visible{outline:3px solid #7dd3bc;outline-offset:2px}'
    + '.fp-plan.edit .fp-t{cursor:grab;touch-action:none}.fp-key{display:flex;flex-wrap:wrap;gap:6px 16px;margin:10px 0 0;color:#4a5f63;font-size:13px}'
    + '.fp-key i{display:inline-block;width:13px;height:13px;border:2px solid #0f3d44;border-radius:4px;margin-right:6px;vertical-align:-2px;background:#fff}.fp-key i.o{border-color:#3f9c86;background:#e9f7f3}.fp-key i.n{border-color:#d5cfc2;background:#ece7dc}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function draw(box, plan, o){
    box.className = 'fp-plan' + (o.edit ? ' edit' : ''); box.innerHTML = '';
    plan.forEach(function(t){
      var b = document.createElement('button'), big = Math.min(t.seats, 10), off = o.off && o.off(t); b.type = 'button';
      b.className = 'fp-t ' + t.shape + ' ' + t.area + (o.selected === t.id ? ' sel' : '');
      b.style.left = t.x + '%'; b.style.top = t.y + '%'; b.style.width = (9 + big * 0.9) + '%'; b.style.aspectRatio = t.shape === 'round' || t.seats < 5 ? '1' : '1.6';
      b.disabled = !!off; b.textContent = t.id; var s = document.createElement('small'); s.textContent = t.seats + (t.seats === 1 ? ' seat' : ' seats'); b.appendChild(s);
      b.setAttribute('aria-pressed', o.selected === t.id); b.setAttribute('aria-label', 'Table ' + t.id + ', ' + t.seats + ' seats, ' + t.area + (off ? ', ' + off : ''));
      if (o.edit) drag(b, box, t, o); else b.onclick = function(){ o.pick(t); };
      box.appendChild(b);
    });
  }
  function drag(b, box, t, o){
    b.onpointerdown = function(e){
      b.setPointerCapture(e.pointerId); var r = box.getBoundingClientRect(), moved = false;
      b.onpointermove = function(m){ moved = true; t.x = Math.round(Math.max(4, Math.min(96, (m.clientX - r.left) / r.width * 100))); t.y = Math.round(Math.max(6, Math.min(94, (m.clientY - r.top) / r.height * 100))); b.style.left = t.x + '%'; b.style.top = t.y + '%'; };
      b.onpointerup = b.onpointercancel = function(){ b.onpointermove = null; o.pick(t, moved); };
    };
    b.onkeydown = function(e){ var d = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] }[e.key]; if (!d) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.pick(t); } return; }
      e.preventDefault(); t.x = Math.max(4, Math.min(96, t.x + d[0])); t.y = Math.max(6, Math.min(94, t.y + d[1])); b.style.left = t.x + '%'; b.style.top = t.y + '%'; o.pick(t, true, true); };
  }
  return { draw: draw };
})();
