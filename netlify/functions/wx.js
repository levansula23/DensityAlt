const { findAirport, stationElevFt } = require("../lib/airports.js");
const { ask, late, lateArea } = require("../lib/wxcore.js");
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
  const { list, sure, status, detail } = await ask(url, { ms: 7000, again: q.src === "airport" ? undefined : ids ? late : lateArea });
  if (!list) {
    // Never let the CDN keep a failure: the next lookup should get a fresh try.
    // Asked to slow down (429) is passed on as 503, so the browser doesn't ask again either.
    return status === 429 ? json(503, { error: "weather service is rate limiting", detail }) : json(502, { error: "upstream weather fetch failed", detail });
  }
  return {
    statusCode: list.length ? 200 : 204,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // an old answer that couldn't be confirmed is only kept for a moment
      "cache-control": sure ? "public, max-age=120, s-maxage=300" : "public, max-age=0, s-maxage=20",
      "access-control-allow-origin": "*",
    },
    body: list.length ? JSON.stringify(fixElevations(list)) : "",
  };
};

// Same records, with each elevation taken from our airport list where it has one, and impossible ones removed.
function fixElevations(list) {
  for (const m of list) {
    const ft = stationElevFt(m);
    m.elev = ft != null ? ft / 3.28084 : null;
  }
  return list;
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
