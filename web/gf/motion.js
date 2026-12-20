// motion.js — the moving parts of the design systems (gf/anatomy.css).
// Adds the background layers, staggers a view's content as it appears, tilts
// Mass Weed's panels toward the pointer, and builds the segmented progress
// bars. It moves nothing when the person has asked for reduced motion.
(function () {
  'use strict';
  var GF = window.GF = window.GF || {};
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;
  var sys = function () { return (document.documentElement.dataset.theme || '').replace(/-.*$/, ''); };

  function layers() {
    if (!document.body || document.querySelector('.ds-stars')) return;
    var s = document.createElement('div'); s.className = 'ds-stars'; s.setAttribute('aria-hidden', 'true');
    var b = document.createElement('div'); b.className = 'ds-blobs'; b.setAttribute('aria-hidden', 'true');
    b.innerHTML = '<i></i><i></i>';
    document.body.prepend(b); document.body.prepend(s);
  }

  // Stagger the direct children of a view when it renders.
  GF.dsEnter = function (el) {
    if (!el || reduce) return;
    el.classList.remove('ds-enter');
    Array.prototype.forEach.call(el.children, function (c, i) { c.style.setProperty('--ds-i', Math.min(i, 8)); });
    void el.offsetWidth; el.classList.add('ds-enter');
    setTimeout(function () { el.classList.remove('ds-enter'); }, 1200);
  };

  // Segmented bars: <div class="ds-seg" data-n="0..20"></div>
  GF.dsSeg = function (root) {
    (root || document).querySelectorAll('.ds-seg:not([data-built])').forEach(function (s) {
      var n = +s.dataset.n || 0;
      for (var i = 0; i < 20; i++) { var e = document.createElement('span'); e.style.setProperty('--i', i); if (i < n) e.className = 'on'; s.appendChild(e); }
      s.setAttribute('data-built', '1'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', Math.round(n * 5) + '%');
    });
  };

  // Mass Weed: panels tilt toward the pointer, and a light follows it.
  var TILT = '.dash-card, .gf-tile'; // small cards only: a transform on a big panel would move pop-ups inside it
  function onMove(e) {
    if (sys() !== 'massweed') return;
    var c = e.target.closest && e.target.closest(TILT);
    if (!c) return;
    var r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    c.style.setProperty('--ds-mx', (x * 100) + '%'); c.style.setProperty('--ds-my', (y * 100) + '%');
    if (r.height > 360) return; // big panels only light up; tilting a long list would make it hard to read
    c.classList.add('ds-tilt', 'ds-live');
    c.style.setProperty('--ds-ry', ((x - .5) * 10) + 'deg'); c.style.setProperty('--ds-rx', ((.5 - y) * 8) + 'deg');
  }
  function onOut(e) {
    var c = e.target.closest && e.target.closest(TILT);
    if (!c || c.contains(e.relatedTarget)) return;
    c.classList.remove('ds-live'); c.style.setProperty('--ds-rx', '0deg'); c.style.setProperty('--ds-ry', '0deg');
  }
  var raf = 0;
  function onParallax(e) {
    if (raf || sys() !== 'massweed') return;
    raf = requestAnimationFrame(function () {
      raf = 0; var s = document.querySelector('.ds-stars');
      if (s) s.style.translate = ((e.clientX / innerWidth - .5) * -24) + 'px ' + ((e.clientY / innerHeight - .5) * -24) + 'px';
    });
  }

  // Phone top bar: assistant, module and look move behind one "more" button (<= 880px),
  // so the bar fits and nothing sits off-screen. The originals keep their handlers.
  function moreMenu() {
    var anchor = document.getElementById('header-avatar'); if (!anchor || document.getElementById('hdr-more')) return;
    var mk = function () { return (GF.state && GF.state.lang) === 'mk'; };
    // [selector of the original control, English, Macedonian]; the originals keep their own handlers
    var items = [['#today-btn', 'Today', 'Денес'], ['#lang-toggle-proxy', 'Language', 'Јазик'], ['#assistant-btn', 'Assistant', 'Асистент'],
      ['#module-btn', 'Module', 'Модул'], ['#theme-btn', 'Look', 'Изглед'], ['.header .icon-btn[onclick*="openSettings"]', 'Settings', 'Поставки']];
    var b = document.createElement('button'); b.id = 'hdr-more'; b.type = 'button'; b.className = 'icon-btn';
    b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-label', mk() ? 'Повеќе' : 'More'); b.setAttribute('aria-expanded', 'false'); b.innerHTML = '<span aria-hidden="true">⋯</span>';
    anchor.parentNode.insertBefore(b, anchor);
    var menu = document.createElement('div'); menu.id = 'hdr-more-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true; document.body.appendChild(menu);
    var close = function () { menu.hidden = true; b.setAttribute('aria-expanded', 'false'); };
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!menu.hidden) { close(); return; }
      b.setAttribute('aria-label', mk() ? 'Повеќе' : 'More');
      menu.innerHTML = '';
      items.forEach(function (it) {
        var orig;
        if (it[0] === '#lang-toggle-proxy') {   // the language switch: offer the language that is not active
          orig = mk() ? document.getElementById('lang-en') : document.getElementById('lang-mk');
          if (!orig) return; var label = mk() ? 'English' : 'Македонски';
        } else { orig = document.querySelector(it[0]); var label = mk() ? it[2] : it[1]; }
        if (!orig || orig.hidden || orig.style.display === 'none') return;
        var x = document.createElement('button'); x.type = 'button'; x.setAttribute('role', 'menuitem'); x.textContent = label;
        x.addEventListener('click', function () { close(); orig.click(); }); menu.appendChild(x);
      });
      menu.hidden = false; b.setAttribute('aria-expanded', 'true');
      var f = menu.querySelector('button'); if (f) f.focus();
    });
    document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { close(); b.focus(); } });
  }

  function boot() {
    layers(); moreMenu();
    GF.dsSeg();
    if (!reduce && finePointer) {
      document.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('pointerout', onOut, { passive: true });
      document.addEventListener('pointermove', onParallax, { passive: true });
    }
    // Stagger each view as it renders.
    var main = document.getElementById('panels'); // render.js draws every view here
    if (main && window.MutationObserver && !reduce) {
      var last = null;
      new MutationObserver(function () {
        GF.dsSeg(main);
        var v = GF.state && GF.state.view; if (v === last) return; last = v; // only when the view changes, not on refresh
        GF.dsEnter(main);
      }).observe(main, { childList: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
