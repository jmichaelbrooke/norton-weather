/* BubCast's best guess on the buses. A rough road model runs hour by hour in every forecast,
   starting a week back so old snow counts, and each forecast votes on each bus time.
   Tuned on Norton City Schools' posted calls, Nov 2025 to Dec 2026 (104 school days), and the
   2026-27 Inclement Weather Plan. The school division makes the real call. */
"use strict";
const BUS_TIMES = [["7:30 AM", 7.5, "Regular start"], ["9:30 AM", 9.5, "2-hour delay"], ["10:30 AM", 10.5, "3-hour delay"], ["11:00 AM", 11, "Early dismissal"], ["12:30 PM", 12.5, "Early dismissal"], ["3:10 PM", 15 + 1 / 6, "Regular dismissal"]];
const ROAD = {
  slickSnow: 0.1,    // inches on back roads that usually mean a delay
  badSnow: 0.4,      // inches on back roads that usually mean no school
  sticksBelow: 34,   // snow starts to stick below this air temperature (F), fully by 30
  freezesAt: 32,     // wet roads can be icy at or below this
  glaze: 0.05,       // inches of freezing rain that make roads bad
  cold: 15,          // F. The plan considers a change below 15
  windChill: 10,     // F. Wind chills below this also count as cold
  veryCold: 8,       // F. Norton has closed on mornings this cold
  incoming: 0.3,     // inches falling 8 AM to 5 PM that make the ride home a concern, even if it melts at first
  meltPerDegree: 0.015, clearing: 0.005, // inches of snow lost per hour: per degree above 32, and to plows and traffic 4 AM to 8 PM
  dries: 0.01, driesCold: 0.001 // inches of water lost per hour, above and below about 36 F
};
/* School calendar for the rest of 2026-27, as [first day, last day, reason]. */
const NO_SCHOOL = [["2026-12-21", "2027-01-05", "Christmas break"], ["2027-01-06", "2027-01-06", "Teacher workday"], ["2027-02-15", "2027-02-15", "No school"], ["2027-03-26", "2027-04-02", "Spring break"], ["2027-05-26", "2027-08-01", "Summer break"]];
const HALF_DAYS = ["2027-01-07", "2027-01-08", "2027-02-12", "2027-03-12", "2027-05-24", "2027-05-25"];

const localParts = (() => { const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" }); return ms => { const o = {}; for (const p of f.formatToParts(ms)) o[p.type] = p.value; return { date: `${o.year}-${o.month}-${o.day}`, hour: +o.hour + o.minute / 60, dow: o.weekday.slice(0, 3) }; }; })();

function windChill(r) { const v = (r.spd || 0) * 1.15078; return r.temp > 50 || v < 3 ? r.temp : 35.74 + .6215 * r.temp - 35.75 * Math.pow(v, .16) + .4275 * r.temp * Math.pow(v, .16); }

/* Road state after each hour of one forecast. level: 0 fine, 1 slick or cold, 2 bad. */
function roadHistory(rows) {
  let snow = 0, film = 0, glaze = 0; let ground = null; const out = [];
  for (const r of rows) {
    const h = Math.floor(localParts(r.ms).hour), sun = h >= 10 && h <= 14 ? 5 : h >= 9 && h <= 15 ? 3 : 0, road = r.temp + sun;
    ground = ground == null ? road : ground + (road - ground) / 8; // pavement lags the air by about 8 hours
    const water = r.water != null ? r.water : r.snow / 12, rain = Math.max(0, r.liquid - water);
    const stick = Math.min(1, Math.max(0, (ROAD.sticksBelow - r.temp) / (ROAD.sticksBelow - 30))) * Math.min(1, Math.max(.1, (40 - ground) / 6)); // warm pavement melts the first snow
    snow += r.snow * stick; film += rain + water * (1 - stick);
    if (rain >= .005 && r.temp <= 32 && (r.pIce == null || r.pIce >= 30)) glaze += rain;
    const lost = Math.min(snow, Math.max(0, road - 32) * ROAD.meltPerDegree + (h >= 4 && h <= 20 ? ROAD.clearing : 0)); snow -= lost;
    if (road > 32) { film += lost / 10; glaze = Math.max(0, glaze - (road - 32) * .02); }
    film = Math.max(0, Math.min(.05, film) - (road < 36 ? ROAD.driesCold : ROAD.dries));
    const ice = glaze >= .01 || (film >= .01 && road <= ROAD.freezesAt), why = snow >= ROAD.slickSnow ? "snow" : ice ? "ice" : r.temp < ROAD.cold || windChill(r) < ROAD.windChill ? "cold" : "";
    out.push({ ms: r.ms, fell: r.snow, why, level: snow >= ROAD.badSnow || glaze >= ROAD.glaze || r.temp < ROAD.veryCold ? 2 : why ? 1 : 0 });
  }
  return out;
}

function schoolDay(now) {
  for (let i = 0; i < 6; i++) {
    const ms = now + i * 864e5, p = localParts(ms); if (p.dow === "Sat" || p.dow === "Sun") continue;
    if (i === 0 && p.hour > BUS_TIMES[5][1]) continue;
    const off = NO_SCHOOL.find(([a, b]) => p.date >= a && p.date <= b);
    return { date: p.date, off: off ? off[2] : null, half: HALF_DAYS.includes(p.date), hourNow: i === 0 ? p.hour : -1 };
  }
}

const STORM = /winter storm warning|ice storm warning|blizzard warning|snow squall warning|flash flood warning/i, ADVISORY = /winter weather advisory|winter storm watch|freezing rain advisory/i;

/* data is Norton's rows by forecast name; alerts is null when they couldn't be checked. */
function busGuess(data, alerts, now) {
  const day = schoolDay(now);
  /* The NWS forecast has no past hours, so it borrows another forecast's last week. */
  const past = (data.NBM || data.HRRR || data.GFS || data.ECMWF || []);
  const roads = Object.entries(data).map(([name, rows]) => roadHistory(name === "NWS" ? past.filter(r => r.ms < rows[0].ms).concat(rows) : rows));
  const runs = BUS_TIMES.filter(b => !(day.half && b[1] > 13)).map(([label, hour, what]) => {
    const run = { label, hour, what, past: hour < day.hourNow, votes: 0, slick: 0, bad: 0, why: {}, alert: null, ms: 0 };
    for (const rows of roads) {
      const near = rows.filter(r => { const p = localParts(r.ms); return p.date === day.date && Math.abs(p.hour - hour) <= .75; }); if (!near.length) continue;
      let worst = near.reduce((a, b) => b.level > a.level ? b : a);
      if (hour > 13 && !worst.level && rows.reduce((s, r) => { const p = localParts(r.ms); return s + (p.date === day.date && p.hour > 8 && p.hour <= 17 ? r.fell : 0); }, 0) >= ROAD.incoming) worst = { level: 1, why: "incoming snow" };
      run.ms = near[0].ms; run.votes++;
      if (worst.level >= 1) { run.slick++; run.why[worst.why] = (run.why[worst.why] || 0) + 1; } if (worst.level >= 2) run.bad++;
    }
    let share = run.votes ? run.slick / run.votes : 0; const badShare = run.votes ? run.bad / run.votes : 0;
    for (const a of (alerts || []).filter(a => a.home && run.ms >= a.from - 36e5 && run.ms <= a.to)) {
      if (STORM.test(a.event)) { share = Math.max(share, .6); run.alert = a.event; } else if (ADVISORY.test(a.event)) { share = Math.max(share, .3); run.alert = run.alert || a.event; }
    }
    run.call = run.votes < 2 ? "unknown" : badShare >= .5 ? "bad" : share >= .5 ? "slick" : share >= .25 ? "maybe" : "good"; return run;
  });
  const at = h => { const r = runs.find(r => r.hour === h); return !r || r.past ? "past" : r.call; }, poor = c => c === "bad" || c === "slick";
  const am = at(7.5), two = at(9.5), three = at(10.5), eleven = at(11), noon = at(12.5), last = day.half ? noon : at(BUS_TIMES[5][1]);
  let title, tone = "good", kind = "run";
  const set = (t, n, k) => { title = t; tone = n; kind = k; };
  if (runs.some(r => !r.past && r.call === "unknown")) set("Not enough forecasts to guess yet", "unknown", "unknown");
  else if (am === "bad" && three === "bad") set("Lean closed or a remote day", "bad", "closed");
  else if (am === "bad" && two === "bad") set("Lean 3-hour delay, buses at 10:30", "bad", "delay");
  else if (poor(am)) set("Lean 2-hour delay, buses at 9:30", "maybe", "delay");
  else if (am === "past" && two === "bad") set("Roads still look bad at 9:30", "bad", "closed");
  else if (poor(last) && am !== "maybe") {
    if (day.half) set("Watch the 12:30 run", "maybe", "early");
    else if (noon !== "past" && !poor(noon)) set("Lean early dismissal, buses at 12:30", "maybe", "early");
    else if (eleven !== "past" && !poor(eleven)) set("Lean early dismissal, buses at 11:00", "maybe", "early");
    else set("Roads look poor for the ride home", "maybe", "early");
  }
  else if (am === "maybe" && poor(last)) set("Shaky morning, and early dismissal is possible", "maybe", "maybe");
  else if (am === "maybe") set("Toss-up: a delay is possible", "maybe", "maybe");
  else if (runs.some(r => !r.past && r.call !== "good")) set(am === "good" ? "Start on time, but watch later" : "Watch the later runs", "maybe", "maybe");
  else set(day.half ? "Run on schedule, 12:30 dismissal day" : "Run on schedule", "good", "run");
  /* Confidence is how well the forecasts agree on the run that decides the call. More than two days out, it is never high. */
  const left = runs.filter(r => !r.past && r.votes > 1), key = kind === "early" ? left.filter(r => r.hour >= 12.5) : kind === "delay" || kind === "closed" ? left.slice(0, 1) : left;
  const agree = key.length ? Math.min(...key.map(r => Math.max(r.slick, r.votes - r.slick) / r.votes)) : 0;
  let sure = kind === "unknown" ? "" : agree >= .9 ? "High" : agree >= .7 ? "Medium" : "Low";
  if (kind === "maybe") sure = "Low"; else if (sure === "High" && left.length && left[0].ms - now > 48 * 36e5) sure = "Medium";
  return { day, runs, title, tone, kind, sure, alertsChecked: alerts != null };
}
if (typeof module !== "undefined") module.exports = { busGuess, schoolDay, roadHistory };
