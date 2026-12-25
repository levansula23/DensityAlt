// /airport-badge: pick an airport and a style, see the live badge, copy the code.
// The preview loads from this origin. Copied code always points at densityalt.com.
(function () {
  'use strict';
  var SITE = 'https://densityalt.com';
  var $ = function (id) { return document.getElementById(id); };
  var input = $('bdIcao'), img = $('bdImg'), status = $('bdStatus'), copy = $('bdCopy');
  if (!input) return;
  var icao = 'KLXV', theme = 'dark', seq = 0, timer, copyTimer;

  function norm(v) { return v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); }
  function say(kind, text) { status.className = 'icao-status' + (kind ? ' ' + kind : ''); status.textContent = text; }

  function render() {
    var q = theme === 'light' ? '?theme=light' : '';
    var calc = SITE + '/?icao=' + icao, svg = SITE + '/badge/' + icao + '.svg' + q;
    var code = {
      snipImg: '<a href="' + calc + '"><img src="' + svg + '" width="300" height="72" alt="Live density altitude at ' + icao + ', from DensityAlt"></a>',
      snipFrame: '<iframe src="' + SITE + '/embed/' + icao + q + '" width="320" height="190" style="border:0" loading="lazy" title="Live density altitude at ' + icao + '"></iframe>',
      snipPng: '<a href="' + calc + '"><img src="' + SITE + '/badge/' + icao + '.png' + q + '" width="300" height="72" alt="Density altitude at ' + icao + ', from DensityAlt" style="border:0"></a>',
      snipMd: '[![Density altitude at ' + icao + '](' + svg + ')](' + calc + ')',
      snipLink: '<a href="' + calc + '">Today\'s density altitude at ' + icao + '</a>'
    };
    Object.keys(code).forEach(function (id) { $(id).textContent = code[id]; });
    $('bdImgErr').hidden = true;
    img.src = '/badge/' + icao + '.svg' + q;
    img.alt = 'Live density altitude at ' + icao + ', from DensityAlt';
    $('bdImgLink').href = '/?icao=' + icao;
    document.querySelectorAll('[data-theme]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-theme') === theme));
    });
    $('bdCopyMsg').textContent = '';
  }

  function lookup() {
    var code = norm(input.value), mine = ++seq; // any newer call makes older answers stale
    clearTimeout(timer);
    input.value = code;
    if (code.length < 3) return say('err', 'Type a 3 or 4 character airport code. Still showing ' + icao + '.');
    say('loading', 'Looking up ' + code + '…');
    fetch('/badge/' + code + '.json').then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (w) {
      if (mine !== seq) return;
      if (!w) return say('err', 'We don’t know ' + code + '. Try the ICAO code, or the FAA ID for a US field. Still showing ' + icao + '.');
      icao = w.icao;
      input.value = icao;
      say('ok', 'Showing ' + icao + (w.name ? ', ' + w.name : '') + '.');
      render();
    }).catch(function () {
      if (mine === seq) say('err', 'Couldn’t get the weather for ' + code + '. Try again in a moment. Still showing ' + icao + '.');
    });
  }

  // Older browsers and blocked clipboards: copy from a hidden textarea.
  function oldCopy(text) {
    var t = document.createElement('textarea'), ok = false;
    t.value = text;
    t.style.cssText = 'position:fixed;top:-999px';
    document.body.appendChild(t);
    t.select();
    try { ok = document.execCommand('copy'); } catch (e) { /* not allowed */ }
    t.remove();
    return ok;
  }
  function copied(ok) {
    clearTimeout(copyTimer);
    if (!ok) window.getSelection().selectAllChildren($('snipImg'));
    $('bdCopyMsg').textContent = ok ? 'Copied.' : 'The code is selected. Copy it with Ctrl+C, ⌘C or your phone’s Copy menu.';
    if (ok) copyTimer = setTimeout(function () { $('bdCopyMsg').textContent = ''; }, 2500);
  }
  copy.addEventListener('click', function () {
    if (input.value && norm(input.value) !== icao) { $('bdCopyMsg').textContent = 'This is still the code for ' + icao + '. Press Show badge first.'; return; }
    var text = $('snipImg').textContent;
    if (!navigator.clipboard) return copied(oldCopy(text));
    navigator.clipboard.writeText(text).then(function () { copied(true); }, function () { copied(oldCopy(text)); });
  });

  input.addEventListener('input', function () {
    var v = norm(input.value);
    seq++; // the box changed, so drop any answer still on its way
    clearTimeout(timer);
    if (status.classList.contains('loading')) say('', 'Still showing ' + icao + '.');
    if (v.length === 4) timer = setTimeout(lookup, 650);
  });
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') lookup(); });
  $('bdGo').addEventListener('click', function () { if (!input.value) input.value = icao; lookup(); });
  document.querySelectorAll('[data-theme]').forEach(function (b) {
    b.addEventListener('click', function () { theme = b.getAttribute('data-theme'); render(); });
  });
  img.addEventListener('error', function () { $('bdImgErr').hidden = false; });
  img.addEventListener('load', function () { $('bdImgErr').hidden = true; });
  if (img.complete && !img.naturalWidth) $('bdImgErr').hidden = false;

  // Links like /airport-badge?icao=KDEN&theme=light still work.
  var params = new URLSearchParams(location.search);
  if (params.get('theme') === 'light') { theme = 'light'; render(); }
  if (params.get('icao')) { input.value = params.get('icao'); lookup(); }
})();
