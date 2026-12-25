// Hot & High: live density altitude at about 400 US airports, highest first. /hot-and-high#KLXV opens on one airport.
(function () {
  'use strict';
  var body = document.getElementById('hhBody'), find = document.getElementById('hhFind'), more = document.getElementById('hhMore'), status = document.getElementById('hhStatus');
  if (!body) return;
  var REFRESH_MS = 10 * 60 * 1000, DROP_MIN = 180, TOP = 10; // reports older than 3 hours aren't current weather, here or on the server
  var STATES = { arizona: 'AZ', california: 'CA', colorado: 'CO', idaho: 'ID', kansas: 'KS', maryland: 'MD', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new mexico': 'NM', 'north carolina': 'NC', 'north dakota': 'ND', oklahoma: 'OK', oregon: 'OR', 'south dakota': 'SD', texas: 'TX', utah: 'UT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wyoming: 'WY' };
  var list = [], updated = '', loadedAt = 0, failed = false, loading = false, showAll = false, clockOff = 0;

  var num = function (n) { return Math.round(n).toLocaleString('en-US'); };
  var nb = function (t) { return '<span class="nb">' + t + '</span>'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var ageMin = function (s) { return Math.max(0, Math.round(((Date.now() - clockOff) / 1000 - s.obsTime) / 60)); };
  var ageText = function (m) { return m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min ago'; };

  function row(s) {
    var up = s.excessFt >= 0;
    return '<tr' + (up ? '' : ' class="cool"') + '><td class="rk">' + s.rank + '</td>' +
      '<td><a href="/?icao=' + encodeURIComponent(s.icao) + '"><b>' + esc(s.icao) + '</b> ' + esc(s.name) + '</a><span class="sub">' + esc(s.city) + ', ' + esc(s.state) + '<span class="dot"> · </span>' + nb(String(Math.round(s.tempC)).replace('-', '−') + ' °C · ' + ageText(ageMin(s))) + '</span></td>' +
      '<td class="n"><b class="da">' + num(s.daFt) + ' ft</b><span class="sub">' + num(Math.abs(s.excessFt)) + ' ft ' + (up ? 'above' : 'below') + ' the field</span></td></tr>';
  }
  function message(html) { body.innerHTML = '<tr><td colspan="3">' + html + '</td></tr>'; more.hidden = true; }

  function render() {
    var live = list.filter(function (s) { return ageMin(s) <= DROP_MIN; });
    if (!live.length) {
      status.textContent = '';
      message(failed ? 'Live weather isn’t available right now. This page keeps trying every minute.' : 'Loading live weather…');
      return;
    }
    var line = (failed ? 'Couldn’t refresh, still trying. Last updated ' : 'Updated ') + updated + ' · ' + live.length + ' airports reporting';
    if (status.textContent !== line) status.textContent = line;
    var q = find.value.trim().toLowerCase(), words = q.split(/\s+/);
    var code = STATES[q] || q.toUpperCase(), inState = live.filter(function (s) { return s.state === code; });
    var hits = !q ? live : inState.length ? inState : live.filter(function (s) { var hay = (s.icao + ' ' + s.name + ' ' + s.city + ' ' + s.state).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); });
    if (!hits.length) {
      message('Not on this list. ' + (/^[a-z0-9]{3,4}$/.test(q) ? '<a href="/?icao=' + encodeURIComponent(q.toUpperCase()) + '">Look up ' + esc(q.toUpperCase()) + ' in the calculator</a>.' : 'Any airport works in the <a href="/">calculator</a>.'));
      return;
    }
    var at = body.contains(document.activeElement) && document.activeElement.getAttribute('href'); // a refresh keeps the keyboard's place
    body.innerHTML = (q || showAll ? hits : hits.slice(0, TOP)).map(row).join('');
    if (at) { at = body.querySelector('a[href="' + at + '"]'); if (at) at.focus({ preventScroll: true }); }
    more.hidden = !!q || live.length <= TOP;
    more.textContent = showAll ? 'Show the top 10 only' : 'Show all ' + live.length + ' airports';
  }

  function load() {
    if (loading) return;
    loading = true;
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 20000);
    fetch('/api/hot-and-high', { signal: ctrl.signal }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      var off = Date.now() - Date.parse(r.headers.get('date') || ''); clockOff = Math.abs(off) > 300000 ? off : 0; // a wrong device clock can't make a fresh report look old
      return r.json();
    }).then(function (d) {
      var good = d.stations.filter(function (s) { return isFinite(s.daFt) && isFinite(s.elevFt) && isFinite(s.obsTime); });
      if (!good.length) throw new Error('empty');
      good.sort(function (a, b) { return b.daFt - a.daFt; }).forEach(function (s, i) { s.rank = i + 1; });
      list = good; updated = new Date(d.updated).toISOString().slice(11, 16) + 'Z'; loadedAt = Date.now(); failed = false;
    }).catch(function () { failed = true; }).then(function () { clearTimeout(timer); loading = false; render(); });
  }

  function tick() { if (document.hidden) return; render(); if (failed || !loadedAt || Date.now() - loadedAt >= REFRESH_MS) load(); }
  find.addEventListener('input', render);
  more.addEventListener('click', function () { showAll = !showAll; render(); });
  document.addEventListener('visibilitychange', tick);
  setInterval(tick, 60000);
  var hash = /^#(K[A-Z0-9]{3})$/i.exec(location.hash); if (hash) find.value = hash[1].toUpperCase();
  load();
})();
