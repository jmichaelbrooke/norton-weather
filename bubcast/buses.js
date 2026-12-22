/* BubCast's best guess on the buses. A rough road model runs hour by hour in every forecast,
   and each forecast votes on each bus time. The transportation director makes the real call.
   Change the numbers in ROAD to tune it. */
"use strict";
const BUS_TIMES = [["7:30 AM", 7.5, "Regular start"], ["9:30 AM", 9.5, "2-hour delay"], ["12:30 PM", 12.5, "Early dismissal"], ["3:10 PM", 15 + 1 / 6, "Regular dismissal"]];
const ROAD = {
  badSnow: 0.4,      // inches still on the road that make a run a bad idea
  ice: 0.01,         // inches of water frozen on the road
  sticksBelow: 34,   // snow starts to stick below this air temperature (F), fully by 30
  freezesAt: 30,     // wet roads freeze at or below this
  meltPerDegree: 0.08, clearing: 0.1, // inches of snow lost per hour: per degree above 32, and to plows and traffic 4 AM to 8 PM
  dries: 0.01        // inches of water lost per hour
};
/* School calendar for the rest of 2026-27, as [first day, last day, reason]. */
const NO_SCHOOL = [["2026-12-21", "2027-01-05", "Christmas break"], ["2027-01-06", "2027-01-06", "Teacher workday"], ["2027-02-15", "2027-02-15", "No school"], ["2027-03-26", "2027-04-02", "Spring break"], ["2027-05-26", "2027-08-01", "Summer break"]];
const HALF_DAYS = ["2027-01-07", "2027-01-08", "2027-02-12", "2027-03-12", "2027-05-24", "2027-05-25"];

const localParts = (() => { const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" }); return ms => { const o = {}; for (const p of f.formatToParts(ms)) o[p.type] = p.value; return { date: `${o.year}-${o.month}-${o.day}`, hour: +o.hour + o.minute / 60, dow: o.weekday.slice(0, 3) }; }; })();

/* Road state after each hour of one forecast: snow lying, ice, and whether freezing rain fell. */
function roadHistory(rows) {
  let snow = 0, film = 0, glaze = 0; const out = [], temps = [];
  for (const r of rows) {
    const h = localParts(r.ms).hour, sun = h >= 10 && h <= 14 ? 5 : h >= 9 && h <= 15 ? 3 : 0, road = r.temp + sun;
    temps.push(r.temp); const recent = temps.slice(-24), mean = recent.reduce((a, b) => a + b, 0) / recent.length;
    const water = r.water != null ? r.water : r.snow / 12, rain = Math.max(0, r.liquid - water);
    const stick = Math.min(1, Math.max(0, (ROAD.sticksBelow - r.temp) / (ROAD.sticksBelow - 30))) * (mean > 45 ? .5 : 1);
    snow += r.snow * stick; film += rain + water * (1 - stick);
    if (rain >= .005 && r.temp <= 32 && (r.pIce == null || r.pIce >= 30)) glaze += rain;
    let lost = Math.max(0, road - 32) * ROAD.meltPerDegree + (h >= 4 && h <= 20 ? ROAD.clearing : 0); lost = Math.min(snow, lost); snow -= lost;
    if (road > 32) { film += lost / 10; glaze = Math.max(0, glaze - (road - 32) * .02); }
    film = Math.max(0, Math.min(.05, film) - ROAD.dries);
    const icy = glaze >= ROAD.ice || (film >= ROAD.ice && road <= ROAD.freezesAt);
    out.push({ ms: r.ms, snow, icy, glaze: glaze >= ROAD.ice, bad: snow >= ROAD.badSnow || icy });
  }
  return out;
}

function schoolDay(now) {
  for (let i = 0; i < 6; i++) {
    const ms = now + i * 864e5, p = localParts(ms); if (p.dow === "Sat" || p.dow === "Sun") continue;
    if (i === 0 && p.hour > BUS_TIMES[3][1]) continue;
    const off = NO_SCHOOL.find(([a, b]) => p.date >= a && p.date <= b);
    return { date: p.date, off: off ? off[2] : null, half: HALF_DAYS.includes(p.date), hourNow: i === 0 ? p.hour : -1 };
  }
}

const STORM = /winter storm warning|ice storm warning|blizzard warning|snow squall warning|flash flood warning/i, ADVISORY = /winter weather advisory|winter storm watch|freezing rain advisory/i;

/* data is Norton's rows by forecast name; alerts is null when they couldn't be checked. */
function busGuess(data, alerts, now) {
  const day = schoolDay(now), roads = Object.entries(data).map(([name, rows]) => ({ name, rows: roadHistory(rows) }));
  const runs = BUS_TIMES.filter(b => !(day.half && b[1] > 13)).map(([label, hour, what]) => {
    const run = { label, hour, what, past: hour < day.hourNow, votes: 0, bad: 0, snowy: 0, icy: 0, alert: null, ms: 0 };
    for (const m of roads) {
      const near = m.rows.filter(r => { const p = localParts(r.ms); return p.date === day.date && Math.abs(p.hour - hour) <= .75; }); if (!near.length) continue;
      run.ms = near[0].ms; run.votes++; if (near.some(r => r.bad)) run.bad++; if (near.some(r => r.icy)) run.icy++; else if (near.some(r => r.snow >= ROAD.badSnow)) run.snowy++;
    }
    let share = run.votes ? run.bad / run.votes : 0;
    for (const a of (alerts || []).filter(a => a.home && run.ms >= a.from - 36e5 && run.ms <= a.to)) {
      if (STORM.test(a.event)) { share = Math.max(share, .6); run.alert = a.event; } else if (ADVISORY.test(a.event)) { share = Math.max(share, .3); run.alert = run.alert || a.event; }
    }
    run.call = run.votes < 2 ? "unknown" : share >= .5 ? "bad" : share >= .25 ? "maybe" : "good"; return run;
  });
  const at = h => { const r = runs.find(r => r.hour === h); return !r || r.past ? "past" : r.call; }, am = at(7.5), late = at(9.5), noon = at(12.5), pm = day.half ? "past" : at(BUS_TIMES[3][1]);
  let title, tone = "good";
  if (runs.filter(r => !r.past).some(r => r.call === "unknown")) { title = "Not enough forecasts to guess yet"; tone = "unknown"; }
  else if (am === "bad" && late === "bad") { title = "Roads look bad at 7:30 and 9:30"; tone = "bad"; }
  else if (am === "bad") { title = late === "maybe" ? "Lean 2-hour delay, but 9:30 is a toss-up" : "Lean 2-hour delay, buses at 9:30"; tone = "maybe"; }
  else if (am === "past" && late === "bad") { title = "Roads still look bad at 9:30"; tone = "bad"; }
  else if (pm === "bad" && noon === "bad") { title = "Roads look bad by 12:30, early dismissal included"; tone = "bad"; }
  else if (pm === "bad" && noon !== "past") { title = "Lean early dismissal, buses at 12:30"; tone = "maybe"; }
  else if (pm === "bad") { title = "Roads look bad for the 3:10 run"; tone = "bad"; }
  else if (noon === "bad") { title = day.half ? "Roads look bad for the 12:30 run" : "Rough roads midday, better by 3:10"; tone = "maybe"; }
  else if (am === "maybe") { title = "Toss-up: a 2-hour delay is possible"; tone = "maybe"; }
  else if ([late, noon, pm].includes("maybe")) { title = am === "good" ? "Start on time, but watch later runs" : "Watch the later runs"; tone = "maybe"; }
  else title = day.half ? "Run on schedule, 12:30 dismissal day" : "Run on schedule";
  return { day, runs, title, tone, alertsChecked: alerts != null };
}
if (typeof module !== "undefined") module.exports = { busGuess, schoolDay, roadHistory };
