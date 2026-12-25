// The airport list behind every lookup and badge: FAA data for US fields, OurAirports elsewhere.
// netlify/lib/airports.json holds id -> [elevation ft, lat, lon, name].
const { us, alias, world } = require("./airports.json");

// Takes an ICAO id (KLXV, EGLL), an FAA id (LXV, 1V8, ANC) or an FAA id with a K in front (K1V8), and returns the
// airport or null. `id` is its own code; `metarId` is the code the weather service would file its reports under.
function findAirport(typed) {
  const id = String(typed || "").trim().toUpperCase();
  const bare = /^K[A-Z0-9]{3}$/.test(id) ? id.slice(1) : id;
  const key = [id, alias[id], "K" + id, bare, alias[bare]].find((k) => us[k] || world[k]);
  if (!key) return null;
  const [elevFt, lat, lon, name] = us[key] || world[key];
  return { id: key, metarId: key.length === 3 ? "K" + key : key, elevFt, lat, lon, name };
}

module.exports = { findAirport };
