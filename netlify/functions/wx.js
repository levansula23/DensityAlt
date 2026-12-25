const { findAirport, stationElevFt } = require("../lib/airports.js");
const UPSTREAM = {
  metar: "https://aviationweather.gov/api/data/metar",
  airport: "https://aviationweather.gov/api/data/airport",
};

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  const base = UPSTREAM[q.src];
  const ids = (q.ids || "").trim();
  const box = q.src === "metar" && !ids ? parseBox(q.bbox) : null;

  if (!base || (ids ? !/^[A-Za-z0-9]{2,6}$/.test(ids) : !box)) {
    return json(400, { error: "expected ?src=metar|airport&ids=<ICAO> or ?src=metar&bbox=<lat0,lon0,lat1,lon1>" });
  }

  // Airports come from our own list. The weather service only fills in ones the list doesn't have.
  const apt = ids ? findAirport(ids) : null;
  if (apt && q.src === "airport") {
    const r = json(200, [{ icaoId: apt.id, name: apt.name, elev: apt.elevFt / 3.28084, lat: apt.lat, lon: apt.lon }]);
    r.headers["cache-control"] = "public, max-age=3600, s-maxage=86400";
    return r;
  }
  const url = ids
    ? `${base}?ids=${encodeURIComponent(apt ? apt.metarId : ids.toUpperCase())}&format=json`
    : `${base}?bbox=${box.join(",")}&format=json`;
  // The weather service drops or stalls the odd call, so try twice before giving up.
  let detail = "";
  for (const ms of [3000, 3500]) {
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": "densityalt.com weather proxy (+https://densityalt.com)" },
        signal: AbortSignal.timeout(ms),
      });
      if (r.ok) {
        return {
          statusCode: r.status,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "public, max-age=120, s-maxage=300",
            "access-control-allow-origin": "*",
          },
          body: fixElevations(await r.text()),
        };
      }
      detail = "HTTP " + r.status;
      // Asked to slow down: trying again, here or in the browser, would only make it worse.
      if (r.status === 429) return json(503, { error: "weather service is rate limiting", detail });
      if (r.status === 400) break;
    } catch (e) {
      detail = String(e);
    }
  }
  // Never let the CDN keep a failure: the next lookup should get a fresh try.
  return json(502, { error: "upstream weather fetch failed", detail });
};

// Same records, with each elevation taken from our airport list where it has one, and impossible ones removed.
function fixElevations(text) {
  try {
    const list = JSON.parse(text);
    for (const m of list) {
      const ft = stationElevFt(m);
      m.elev = ft != null ? ft / 3.28084 : null;
    }
    return JSON.stringify(list);
  } catch (e) {
    return text;
  }
}

function parseBox(s) {
  const v = String(s || "").split(",").map(Number);
  if (v.length !== 4 || v.some((n) => !Number.isFinite(n))) return null;
  const [a0, o0, a1, o1] = v;
  if (a0 >= a1 || o0 >= o1 || a0 < -90 || a1 > 90 || o0 < -180 || o1 > 180) return null;
  if (a1 - a0 > 1 || o1 - o0 > 3) return null;
  return v.map((n) => n.toFixed(2));
}

function json(statusCode, obj) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" },
    body: JSON.stringify(obj),
  };
}
