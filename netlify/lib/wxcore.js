// Shared server-side weather + density altitude helpers for the badge and Hot & High functions.
// Mirrors the browser logic in app.js (wxFetchStation / nearbyWx / calcDA) so a badge and the
// calculator it links to show the same numbers.

const AWC = "https://aviationweather.gov/api/data";
const UA = { "User-Agent": "densityalt.com (+https://densityalt.com)" };
const FT_PER_M = 3.28084, HPA_TO_INHG = 0.02953, NEAR_NM = 25, LAPSE_C_PER_FT = 0.00198, STALE_S = 3 * 3600;
const { findAirport, stationElevFt } = require("./airports.js");

async function getJSON(url, ms = 6000) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
    return r.ok ? JSON.parse(await r.text()) : null;
  } catch (e) {
    return null;
  }
}

// One question to the weather service. In slow spells it stalls for 5 to 12 seconds, or its cache hands out a copy that is
// hours old, and asking the same address again can bring the same old copy. So after a second, or as soon as the first
// call fails or `again` doubts its answer, `second` is asked: for reports that is the bulk file, a different path that
// stays quick and current. The newest report per station wins.
// Returns { list, sure }: sure is false when a doubted answer couldn't be checked.
// list is null when there was no answer; then status is the last HTTP status (429 = asked to slow down, 0 = none).
const HEDGE_MS = 1000, DOUBT_MS = 2000, LATE_S = 75 * 60;
async function call(url, signal) {
  try {
    const r = await fetch(url, { headers: UA, signal });
    if (r.status === 204) return { list: [], status: 204 };
    const txt = r.ok ? await r.text() : "", d = r.ok ? (txt ? JSON.parse(txt) : []) : null;
    return { list: Array.isArray(d) ? d : null, status: r.status, detail: "HTTP " + r.status }; // not a list: not an answer from this service
  } catch (e) {
    return { list: null, status: 0, detail: String(e) };
  }
}
function ask(url, { ms = 6000, again = () => false, second = (signal) => call(url, signal), trusted = (list) => !again(list) } = {}) {
  return new Promise((resolve) => {
    const c = new AbortController(), lists = [];
    let sent = false, open = 1, done = false, last = { status: 0, detail: "timed out" }, hedge, limit;
    const end = (sure) => {
      if (done) return;
      done = true;
      clearTimeout(hedge);
      clearTimeout(limit);
      c.abort();
      resolve(lists.length ? { list: newest(lists), sure } : { list: null, sure: false, status: last.status, detail: last.detail });
    };
    const take = (r, good) => {
      open--;
      if (done) return;
      if (!r.list) {
        last = r;
        // 429 and 400: asking again would be no use, or make it worse
        if (r.status === 429 || r.status === 400) sent = true;
      } else {
        lists.push(r.list);
        if (good(r.list)) return end(true);
        clearTimeout(limit); // something to show already, so don't wait long for a better one
        limit = setTimeout(end, DOUBT_MS, false);
      }
      if (!sent) more();
      else if (!open) end(lists.length === 2);
    };
    const more = () => {
      clearTimeout(hedge);
      sent = true;
      open++;
      second(c.signal).then((r) => take(r, trusted));
    };
    hedge = setTimeout(() => { if (!sent) more(); }, HEDGE_MS);
    limit = setTimeout(end, ms, false);
    call(url, c.signal).then((r) => take(r, (l) => !again(l)));
  });
}

// Every station once, with its newest report.
function newest(lists) {
  if (lists.length === 1) return lists[0];
  const by = new Map();
  // the bulk file has no names, so keep one the other answer had
  for (const m of lists.flat()) { const x = by.get(m.icaoId); if (!x || m.obsTime > x.obsTime) by.set(m.icaoId, x ? { name: x.name, ...m } : m); }
  return [...by.values()];
}

// Stations report at least once an hour, so an answer whose newest report is older than 75 minutes is worth a second look.
// An empty area is too: it can't be told from a lookup that went wrong.
const late = (list) => { const t = Math.max(0, ...list.map((m) => m.obsTime || 0)); return t > 0 && Date.now() / 1000 - t > LATE_S; };
const lateArea = (list) => !list.length || late(list);

// The reports in the bulk file that `pick` wants. It holds every station heard from in the last 80 minutes or so.
const fromBulk = (pick) => async () => {
  const all = await metarsBulk();
  return all ? { list: pick(all) } : { list: null, status: all === undefined ? 429 : 0, detail: "bulk file failed" };
};
const some = (list) => list.length > 0;
const askStation = (id, ms) => ask(`${AWC}/metar?ids=${encodeURIComponent(id)}&format=json`, { ms, again: late, trusted: some, second: fromBulk((all) => (all[id] ? [all[id]] : [])) });
// box: south, west, north, east
const askArea = (box, ms) => ask(`${AWC}/metar?bbox=${box.join(",")}&format=json`, { ms, again: lateArea, trusted: some, second: fromBulk((all) => Object.values(all).filter((m) => m.lat >= +box[0] && m.lon >= +box[1] && m.lat <= +box[2] && m.lon <= +box[3])) });
const askAirport = (id, ms) => ask(`${AWC}/airport?ids=${encodeURIComponent(id)}&format=json`, { ms });

const fresh = (m) => m && m.obsTime && Date.now() / 1000 - m.obsTime <= STALE_S;

function distNm(a1, o1, a2, o2) {
  const r = Math.PI / 180;
  const h = Math.sin(((a2 - a1) * r) / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(((o2 - o1) * r) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function altimFromSurface(hPa, elevM) {
  return Math.pow(Math.pow(hPa - 0.3, 0.190284) + 8.4228807e-5 * elevM, 1 / 0.190284) * HPA_TO_INHG;
}

// Same formulas as calcDA() in app.js.
function computeDA(elevFt, tempC, altInHg) {
  const paFt = elevFt + (29.92 - altInHg) * 1000;
  const isaC = 15 - 1.98 * (paFt / 1000);
  const isaDevC = tempC - isaC;
  const daFt = paFt + 120 * isaDevC;
  return { paFt: Math.round(paFt), daFt: Math.round(daFt), isaDevC: Math.round(isaDevC), excessFt: Math.round(daFt - elevFt) };
}

// Latest METARs for many stations, keyed by ICAO. Batches keep each upstream call small.
// complete is false when a batch failed, or came back old and unconfirmed, so the caller knows not to keep it for long.
async function metarsFor(ids, batch = 60) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += batch) chunks.push(ids.slice(i, i + batch));
  const res = await Promise.all(chunks.map((c) => ask(`${AWC}/metar?ids=${c.join(",")}&format=json`, { ms: 7000, again: late })));
  const out = {};
  for (const { list } of res) for (const m of list || []) if (!out[m.icaoId] || m.obsTime > out[m.icaoId].obsTime) out[m.icaoId] = m;
  return { met: out, complete: res.every((x) => x.list && x.sure) };
}

// Every current METAR in one ~250 KB download (AWC's bulk cache, refreshed each minute).
// Returns the same shape as the JSON API (icaoId, obsTime, temp, altim hPa, elev m, lat, lon, rawOb), without names,
// null when the download failed or is an old copy, or undefined when the service asked us to slow down (429).
async function metarsBulk() {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 7000);
  try {
    const r = await fetch("https://aviationweather.gov/data/cache/metars.cache.csv.gz", { headers: UA, signal: c.signal });
    if (r.status === 429) return undefined;
    if (!r.ok) return null;
    let buf = Buffer.from(await r.arrayBuffer());
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = require("zlib").gunzipSync(buf);
    const lines = buf.toString("utf8").split("\n");
    const head = lines[0].split(","), col = (n) => head.indexOf(n);
    const iId = col("station_id"), iT = col("observation_time"), iTc = col("temp_c"), iAlt = col("altim_in_hg"), iEl = col("elevation_m"), iLat = col("latitude"), iLon = col("longitude");
    if ([iId, iT, iTc, iAlt, iEl, iLat, iLon].some((i) => i < 0)) return null;
    const out = {};
    for (let k = 1; k < lines.length; k++) {
      const line = lines[k];
      if (!line) continue;
      // raw_text is the only quoted field and is always first
      const q = line.startsWith('"') ? line.indexOf('",', 1) : -1;
      const rawOb = q > 0 ? line.slice(1, q) : "";
      const f = [rawOb, ...(q > 0 ? line.slice(q + 2) : line.slice(line.indexOf(",") + 1)).split(",")];
      const id = f[iId], obsTime = Date.parse(f[iT]) / 1000;
      if (!id || !obsTime || (out[id] && out[id].obsTime >= obsTime)) continue;
      const num = (v) => (v === "" || v == null || isNaN(+v) ? null : +v);
      const altIn = num(f[iAlt]);
      out[id] = { icaoId: id, obsTime, temp: num(f[iTc]), altim: altIn == null ? null : altIn / HPA_TO_INHG, elev: num(f[iEl]), lat: num(f[iLat]), lon: num(f[iLon]), rawOb };
    }
    // the newest report in a current file is a few minutes old
    return Object.values(out).some((m) => Date.now() / 1000 - m.obsTime < 30 * 60) ? out : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Nearest current METAR as near; null if there is none within range, undefined if the feed didn't answer.
async function nearestMetar(lat, lon, skip) {
  const dA = NEAR_NM / 60, dO = dA / Math.max(0.3, Math.cos((lat * Math.PI) / 180));
  const box = [lat - dA, Math.max(-180, lon - dO), lat + dA, Math.min(180, lon + dO)].map((v) => v.toFixed(2));
  const { list, sure } = await askArea(box);
  if (!list) return { sure };
  let best = null;
  for (const m of list) {
    if (m.altim == null || m.lat == null || m.icaoId === skip || !fresh(m)) continue;
    const nm = distNm(lat, lon, m.lat, m.lon);
    if (nm <= NEAR_NM && (!best || nm < best.nm)) best = { m, nm };
  }
  return { near: best, sure };
}

async function modelAt(lat, lon) {
  const d = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,surface_pressure`);
  const cur = d && d.current;
  if (!cur || cur.temperature_2m == null || cur.surface_pressure == null || d.elevation == null) return null;
  return { tempC: cur.temperature_2m, altInHg: altimFromSurface(cur.surface_pressure, d.elevation), elevFt: d.elevation * FT_PER_M };
}

const ABBR = { Arpt: "Airport", Cnty: "County", Fld: "Field", Intl: "International", Meml: "Memorial", Muni: "Municipal", Rgnl: "Regional", Exec: "Executive", Mtn: "Mountain" };
const tidyName = (s) => (s || "").replace(/,\s*[A-Z]{2},\s*US$/, "").replace(/\b[A-Z][a-z]{2,4}\b/g, (w) => ABBR[w] || w).replace(/\s+/g, " ").trim();

// Current density altitude at one airport: its own METAR, else the nearest METAR within 25 nm
// (temperature lapse-adjusted when the elevations differ by 500 ft or more), else a weather model.
// Returns null for an unknown airport and { unavailable: true } when the weather services don't answer.
// feedDown marks a result built without the METAR feed, unsure one built on an old answer that couldn't be confirmed.
// Neither is cached for long.
async function stationWx(icao) {
  icao = String(icao || "").toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(icao)) return null;
  const listed = findAirport(icao);
  if (listed) icao = listed.id;
  else if (icao.length === 3) icao = "K" + icao;
  const metarId = listed ? listed.metarId : icao;
  const { list: metars, sure } = await askStation(metarId);
  const own = (metars || [])[0];
  let name = own && own.name ? tidyName(own.name) : listed ? listed.name.replace(/, [A-Z]{2}$/, "") : null;
  // Field elevation, not the METAR sensor's: our airport list first, then the AWC airport record.
  let elevFt = listed ? listed.elevFt : null, apts = [];
  // The station's own position first, as in the calculator, so both search around the same point.
  const at = own && own.lat != null ? own : listed;
  let lat = at ? at.lat : null, lon = at ? at.lon : null;
  if (elevFt == null || lat == null) {
    apts = (await askAirport(icao)).list;
    const apt = (apts || [])[0];
    if (apt) {
      if (!name && apt.name) name = tidyName(apt.name.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()));
      if (elevFt == null) elevFt = stationElevFt(apt);
      if (lat == null) { lat = apt.lat; lon = apt.lon; }
    }
  }
  if (elevFt == null && own) elevFt = stationElevFt(own);
  if (elevFt == null || lat == null) return metars && apts ? null : { unavailable: true };
  // As in the calculator, each value comes from the best source: the field's own report, the nearest station, the model.
  const cur = fresh(own) ? own : null;
  let tempC = cur && cur.temp != null ? cur.temp : null, altInHg = cur && cur.altim != null ? cur.altim * HPA_TO_INHG : null;
  if (tempC != null && altInHg != null) {
    return finish({ icao, name, elevFt, lat, lon, tempC, altInHg, obsTime: own.obsTime, source: "metar", sourceId: icao, unsure: !sure || undefined, rawOb: own.rawOb });
  }
  // if this field's own call failed, let the area search pick its report up
  const { near, sure: nearSure } = await nearestMetar(lat, lon, metars ? metarId : null);
  const unsure = (metars && !sure) || !nearSure || undefined;
  const ownPart = tempC != null ? "temperature" : altInHg != null ? "altimeter" : undefined;
  if (near && (tempC != null || near.m.temp != null)) {
    if (tempC == null) {
      const s = stationElevFt(near.m), dh = (s != null ? s : elevFt) - elevFt;
      tempC = near.m.temp + (Math.abs(dh) >= 500 ? dh * LAPSE_C_PER_FT : 0);
    }
    if (altInHg == null) altInHg = near.m.altim * HPA_TO_INHG;
    return finish({ icao, name, elevFt, lat, lon, tempC, altInHg, obsTime: near.m.obsTime, source: "nearby", sourceId: near.m.icaoId, sourceNm: Math.max(1, Math.round(near.nm)), unsure, ownPart });
  }
  const mod = await modelAt(lat, lon);
  if (!mod) return { unavailable: true };
  if (tempC == null) tempC = mod.tempC;
  if (altInHg == null) altInHg = near ? near.m.altim * HPA_TO_INHG : mod.altInHg;
  return finish({ icao, name, elevFt, lat, lon, tempC, altInHg, obsTime: Math.floor(Date.now() / 1000), source: "model", feedDown: near === undefined, unsure, altimId: near ? near.m.icaoId : undefined, ownPart });
}

// Round the inputs exactly as lookupICAO() fills the calculator (ft, whole °C, 0.01 inHg),
// so clicking through from a badge shows the same density altitude.
function finish(w) {
  const elevFt = Math.round(w.elevFt), tempC = Math.round(w.tempC), altInHg = Math.round(w.altInHg * 100) / 100;
  return { ...w, elevFt, tempC, altInHg, ...computeDA(elevFt, tempC, altInHg) };
}

module.exports = { FT_PER_M, HPA_TO_INHG, askStation, askArea, askAirport, fresh, computeDA, finish, metarsFor, metarsBulk, stationWx, tidyName };
