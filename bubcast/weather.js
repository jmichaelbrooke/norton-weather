/* Loads and works out the numbers. No keys or accounts: every feed here is public. */
"use strict";
const HOUR = 36e5, TZ = "America/New_York";
const PLACES = { "Norton": [36.933, -82.629], "High Knob": [36.893, -82.628] };
const LEVELS = [1000, 925, 900, 850, 800, 750, 700, 600, 500];
const WIND_LEVELS = [500, 700, 800, 850, 900, 925];
const MODELS = { HRRR: ["ncep_hrrr_conus", 3], RRFS: ["ncep_rrfs_conus", 4], NBM: ["ncep_nbm_conus", 8], GFS: ["ncep_gfs_global", 10], ECMWF: ["ecmwf_ifs025", 10] };
const HOME_ZONES = ["VAZ002", "VAC195", "VAC720"]; // Wise forecast zone, Wise County, City of Norton
const NEAR_ZONES = ["VAZ001", "VAZ003", "VAZ005", "VAZ006", "VAC105", "VAC051", "VAC169", "VAC167"]; // Lee, Dickenson, Scott, Russell

async function getJSON(url) { try { return await getOnce(url); } catch (e) { return getOnce(url); } } // one retry
async function getOnce(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
  try { const r = await fetch(url, { signal: c.signal, cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

/* Kuchera ratio from the warmest temperature (C) between the ground and 500 mb. */
function kuchera(maxC) { const d = 271.16 - (maxC + 273.15); return Math.max(0, 12 + (d < 0 ? 2 * d : d)); }

const byPlace = f => Object.values(PLACES).map(f).join(",");
const OM = "latitude=" + byPlace(p => p[0]) + "&longitude=" + byPlace(p => p[1]) + "&timezone=GMT&temperature_unit=fahrenheit&wind_speed_unit=kn&precipitation_unit=inch";

async function loadModel(name) {
  const [id, days] = MODELS[name], winds = name === "HRRR" || name === "GFS";
  let v = "temperature_2m,precipitation,rain,snowfall,wind_speed_10m,wind_direction_10m,wind_gusts_10m";
  if (name === "NBM") v += ",snowfall_probability,freezing_rain_probability,ice_pellets_probability";
  else v += ",showers" + LEVELS.map(l => `,temperature_${l}hPa,geopotential_height_${l}hPa`).join("");
  if (winds) v += WIND_LEVELS.map(l => `,wind_speed_${l}hPa,wind_direction_${l}hPa,relative_humidity_${l}hPa`).join("");
  const res = await getJSON(`https://api.open-meteo.com/v1/forecast?${OM}&hourly=${v}&past_days=7&forecast_days=${days}&models=${id}`);
  const out = {};
  Object.keys(PLACES).forEach((place, pi) => {
    const h = res[pi].hourly, elev = res[pi].elevation * 3.28084; // feet: asking for inches also turns heights into feet
    out[place] = h.time.map((t, i) => {
      const x = k => h[k] ? h[k][i] : null;
      if (x("temperature_2m") == null) return null;
      const row = { ms: Date.parse(t + "Z"), temp: x("temperature_2m"), spd: x("wind_speed_10m"), dir: x("wind_direction_10m"), gust: x("wind_gusts_10m"), liquid: x("precipitation") || 0 };
      const sf = x("snowfall") || 0;
      if (name === "NBM") { row.snow = sf; row.pSnow = x("snowfall_probability"); row.pIce = Math.max(x("freezing_rain_probability") || 0, x("ice_pellets_probability") || 0); }
      else {
        // Snow water: this service stores HRRR, GFS and ECMWF snow as water x 7. RRFS keeps its own density, so take precip minus rain.
        row.water = name === "RRFS" ? (sf > 0 ? Math.max(0, row.liquid - (x("rain") || 0) - (x("showers") || 0)) : 0) : sf / 7;
        const temps = [(row.temp - 32) / 1.8];
        for (const l of LEVELS) { const T = x(`temperature_${l}hPa`), z = x(`geopotential_height_${l}hPa`); if (T != null && z != null && z >= elev) temps.push((T - 32) / 1.8); }
        row.snow = row.water * kuchera(Math.max(...temps));
      }
      if (winds) row.aloft = WIND_LEVELS.map(l => { const z = x(`geopotential_height_${l}hPa`), s = x(`wind_speed_${l}hPa`); return z != null && z >= elev && s != null ? { lev: l, ft: z, spd: s, dir: x(`wind_direction_${l}hPa`), rh: x(`relative_humidity_${l}hPa`), c: (x(`temperature_${l}hPa`) - 32) / 1.8 } : null; }).filter(Boolean);
      return row;
    }).filter(Boolean);
    if (!out[place].length) throw new Error(name + " returned no data");
  });
  return out;
}

/* NWS gridded forecast. Values cover the hours that begin at validTime; rain and snow are moved to the end of the hour to match the models. */
async function loadNWS() {
  const out = {};
  await Promise.all(Object.entries(PLACES).map(async ([place, [la, lo]]) => {
    const p = (await getJSON(`https://api.weather.gov/points/${la},${lo}`)).properties, q = (await getJSON(p.forecastGridData)).properties;
    const spread = (k, share) => { const m = new Map(); for (const v of (q[k] && q[k].values) || []) { const [a, d] = v.validTime.split("/"), g = /P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(d), n = Math.max(1, (+g[1] || 0) * 24 + (+g[2] || 0)); for (let i = 0; i < n; i++) m.set(Date.parse(a) + i * HOUR, v.value == null ? null : share ? v.value / n : v.value); } return m; };
    const T = spread("temperature"), W = spread("windSpeed"), D = spread("windDirection"), G = spread("windGust"), Q = spread("quantitativePrecipitation", true), S = spread("snowfallAmount", true);
    out[place] = [...T.keys()].sort((a, b) => a - b).filter(ms => T.get(ms) != null).map(ms => ({ ms, temp: T.get(ms) * 1.8 + 32, spd: (W.get(ms) || 0) * .539957, dir: D.get(ms), gust: G.get(ms) == null ? null : G.get(ms) * .539957, liquid: (Q.get(ms - HOUR) || 0) / 25.4, snow: (S.get(ms - HOUR) || 0) / 25.4 }));
  }));
  return out;
}

async function loadAlerts() {
  const j = await getJSON("https://api.weather.gov/alerts/active?zone=" + HOME_ZONES.concat(NEAR_ZONES).join(","));
  return j.features.map(f => f.properties).map(a => ({ event: a.event, home: ((a.geocode && a.geocode.UGC) || []).some(z => HOME_ZONES.includes(z)), from: Date.parse(a.onset || a.effective), to: Date.parse(a.ends || a.expires), area: a.areaDesc, text: [a.headline, a.description, a.instruction].filter(Boolean).join("\n\n") })).sort((a, b) => b.home - a.home || a.from - b.from);
}
async function loadDiscussion() { const j = await getJSON("https://api.weather.gov/products/types/AFD/locations/MRX/latest"); return { ms: Date.parse(j.issuanceTime), text: j.productText }; }

async function loadEnsemble(id) {
  const [la, lo] = PLACES.Norton, h = (await getJSON(`https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${la}&longitude=${lo}&timezone=GMT&precipitation_unit=inch&hourly=snowfall&forecast_days=10&models=${id}`)).hourly;
  const now = Date.now(), members = Object.keys(h).filter(k => k.startsWith("snowfall")), sum = members.map(() => 0), rows = [];
  h.time.forEach((t, i) => { const ms = Date.parse(t + "Z"); if (ms <= now) return; members.forEach((k, m) => { sum[m] += (h[k][i] || 0) / 7 * 10; }); rows.push({ ms, sums: sum.slice() }); });
  return rows;
}

const parts = (() => { const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", hour: "2-digit" }); return ms => +f.format(ms); })();
const fmt = o => { const f = new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: TZ }, o)); return ms => f.format(ms); };

/* One entry per coming 8 AM: 4 to 8 AM temperature and gusts, plus 8 PM to 8 AM snow and liquid, across every model that reaches it. */
function mornings(data, place, now) {
  const out = [];
  for (let e = Math.ceil(now / HOUR) * HOUR; out.length < 7 && e < now + 9 * 24 * HOUR; e += HOUR) {
    if (parts(e) !== 8) continue;
    const m = { ms: e, lows: [], snow: [], liquid: [], gust: [], pSnow: null, pIce: null };
    for (const [name, d] of Object.entries(data)) {
      const rows = d[place], win = rows.filter(r => r.ms >= e - 4 * HOUR && r.ms <= e), night = rows.filter(r => r.ms > e - 12 * HOUR && r.ms <= e);
      if (!win.length || rows[rows.length - 1].ms < e) continue;
      m.lows.push(Math.min(...win.map(r => r.temp))); const g = win.map(r => r.gust).filter(v => v != null); if (g.length) m.gust.push(Math.max(...g));
      m.snow.push(night.reduce((s, r) => s + r.snow, 0)); m.liquid.push(night.reduce((s, r) => s + r.liquid, 0));
      if (name === "NBM") { m.pSnow = Math.max(...night.map(r => r.pSnow || 0)); m.pIce = Math.max(...night.map(r => r.pIce || 0)); }
    }
    if (m.lows.length < 2) continue;
    m.mid = m.lows.slice().sort((a, b) => a - b)[Math.floor(m.lows.length / 2)];
    const top = Math.max(...m.snow), wet = Math.max(...m.liquid) >= .01;
    m.top = top;
    m.read = top >= 1 ? "Snow possible, 1 inch or more" : top >= .1 ? "Light snow possible" : wet && m.mid <= 32 ? "Wet and below freezing" : m.mid <= 32 ? "Below freezing, dry" : wet ? "Wet, above freezing" : "Above freezing, dry";
    out.push(m);
  }
  return out;
}
/* Northwest flow off Black Mountain and Pine Mountain: cold, moist wind from 290 to 350 degrees near ridge height.
   Snow showers then linger, and most models run low. Returns the hours it is on in the next day and a half. */
function upslope(data, now) {
  const rows = ((data.HRRR || data.GFS || {}).Norton || []).filter(r => r.ms > now && r.ms <= now + 36 * HOUR);
  return rows.filter(r => (r.aloft || []).some(a => (a.lev === 850 || a.lev === 800) && a.dir >= 290 && a.dir <= 350 && a.spd >= 12 && a.rh >= 80 && a.c < 0)).map(r => r.ms);
}
if (typeof module !== "undefined") module.exports = { kuchera, mornings };
