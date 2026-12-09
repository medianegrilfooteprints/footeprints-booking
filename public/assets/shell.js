(function(){  // the full-screen menu, same as on the website
  var ov = document.getElementById('fp-menu'), mb = document.querySelector('.mb'), x = ov.querySelector('.x'), root = document.documentElement;
  function open(){ ov.hidden = false; root.classList.add('menu-open'); requestAnimationFrame(function(){ ov.classList.add('open'); }); x.focus(); }
  function close(){ ov.classList.remove('open'); root.classList.remove('menu-open'); setTimeout(function(){ ov.hidden = true; }, 260); mb.focus({ preventScroll: true }); }
  mb.addEventListener('click', open); x.addEventListener('click', close);
  document.addEventListener('keydown', function(e){
    if (ov.hidden) return;
    if (e.key === 'Escape') close();
    if (e.key === 'Tab'){ var a = ov.querySelectorAll('a,button'), f = a[0], l = a[a.length - 1];   // keep the keyboard inside the menu
      if (e.shiftKey && document.activeElement === f){ e.preventDefault(); l.focus(); } else if (!e.shiftKey && document.activeElement === l){ e.preventDefault(); f.focus(); } }
  });
})();
