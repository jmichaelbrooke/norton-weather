"use strict";
const $ = id => document.getElementById(id);
const S = { place: "Norton", days: 4, wm: "HRRR", data: {}, alerts: null, failed: {}, old: [], ens: {}, at: 0, loadedAt: 0, triedAt: 0, alertsAt: 0, busy: false };
const full = fmt({ weekday: "short", month: "short", day: "numeric", hour: "numeric" }), day = fmt({ weekday: "short", month: "short", day: "numeric" }), clock = fmt({ hour: "numeric", minute: "2-digit" }), hr = fmt({ hour: "numeric" }), wk = fmt({ weekday: "short", day: "numeric" });
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function range(a, d) { const lo = Math.min(...a).toFixed(d), hi = Math.max(...a).toFixed(d); return lo === hi ? hi : lo + " to " + hi; }
const inches = a => { const t = Math.max(...a); return t < .05 ? "None" : Math.min(...a) < .05 ? "Up to " + t.toFixed(1) + " in" : range(a, 1) + " in"; };
const wet = a => { const t = Math.max(...a); return t < .01 ? "None" : Math.min(...a) < .01 ? "Up to " + t.toFixed(2) + " in" : range(a, 2) + " in"; };
const mph = a => a.length ? Math.round(Math.max(...a) * 1.15078) + " mph" : "n/a";

function drawToday() {
  const ms = mornings(S.data, S.place, Date.now()), list = $("mornings"), facts = $("next-facts"); list.replaceChildren(); facts.replaceChildren();
  if (!ms.length) { $("next-read").textContent = S.busy ? "Loading…" : "No model data loaded"; $("next-read").className = "read"; return; }
  const n = ms[0]; $("next-label").textContent = day(n.ms) + ", 4 to 8 AM"; $("next-read").textContent = n.read; $("next-read").className = "read" + (n.top >= .1 ? " snow" : "");
  for (const [k, v] of [["Low temperature", range(n.lows, 0) + "°F"], ["Overnight snow", inches(n.snow)], ["Overnight liquid", wet(n.liquid)], ["Top gust", mph(n.gust)], ["Snow odds (NBM)", n.pSnow == null ? "n/a" : n.pSnow + "%"], ["Ice odds (NBM)", n.pIce == null ? "n/a" : n.pIce + "%"]]) { const d = el("div"); d.append(el("dt", "", k), el("dd", "", v)); facts.append(d); }
  const up = upslope(S.data, Date.now()); $("flow").hidden = up.length < 4;
  if (up.length >= 4) $("flow").textContent = `Northwest flow from about ${full(up[0])} to ${full(up[up.length - 1])}. Snow showers off Black and Pine Mountain can linger, and models often run low.`;
  for (const m of ms.slice(1)) { const li = el("li"), a = el("div", "r"), b = el("div", "r sub"); a.append(el("b", "", day(m.ms)), el("span", "", range(m.lows, 0) + "°F")); b.append(el("span", m.top >= .1 ? "hot" : "", m.read), el("span", "", m.top >= .05 ? "Snow: " + inches(m.snow).toLowerCase() : "Gust " + mph(m.gust))); li.append(a, b); list.append(li); }
}
const CALLS = { good: "Good to run", maybe: "Toss-up", slick: "Slick or cold", bad: "Bad roads", unknown: "Too early" };
function drawBuses() {
  const norton = {}; for (const [n, d] of Object.entries(S.data)) norton[n] = d.Norton;
  const ul = $("bus-runs"), title = $("bus-title"), extra = $("bus-extra"); ul.replaceChildren(); extra.hidden = true; $("bus-sure").hidden = true;
  if (S.busy || !Object.keys(norton).length) { $("bus-day").textContent = "Bus call"; title.className = "read"; title.textContent = S.busy ? "Loading…" : "No forecasts loaded"; return; }
  const g = busGuess(norton, S.alerts, Date.now());
  $("bus-day").textContent = "Bus call for " + day(Date.parse(g.day.date + "T17:00:00Z")); title.textContent = g.title; title.className = "read " + g.tone;
  /* Old forecasts: say so, and don't claim more than low confidence. */
  const aged = S.old.filter(o => S.data[o.name]).length * 2 >= Object.keys(S.data).length; if (aged && g.sure) g.sure = "Low";
  const WHY = { High: "the forecasts agree.", Medium: "most forecasts agree.", Low: "the forecasts disagree. Check again in the morning." };
  $("bus-sure").hidden = !g.sure; $("bus-sure").textContent = g.sure ? `${g.sure} confidence: ${aged ? "these forecasts are hours old. Check again soon." : g.sure === "Medium" && g.runs.every(r => r.past || !r.slick) ? "it's still a few days out." : WHY[g.sure]}` : "";
  for (const r of g.runs) {
    const li = el("li"), a = el("div", "r"), left = el("span"); left.append(el("b", "", r.label), el("span", "sub what", r.what));
    a.append(left, el("b", "call " + (r.past ? "past" : r.call), r.past ? "Passed" : CALLS[r.call])); li.append(a);
    if (!r.past && (r.slick || r.alert)) { const why = Object.entries(r.why).sort((x, y) => y[1] - x[1]).map(x => x[0]).join(", "); li.append(el("div", "sub", [r.slick ? `${r.slick} of ${r.votes} forecasts: ${why}` : "", r.alert].filter(Boolean).join(". "))); }
    ul.append(li);
  }
  const say = []; if (g.kind === "delay") say.push("Alternate bus routes are possible."); if (g.day.off) say.push(`No school that day (${g.day.off}), so this is only what the roads would allow.`); if (g.day.half) say.push("12:30 dismissal is already scheduled."); if (!g.alertsChecked) say.push("NWS alerts couldn't be checked, so they aren't counted.");
  extra.textContent = say.join(" "); extra.hidden = !say.length;
}
function drawSnow() {
  const ul = $("totals"), now = Date.now(), end = now + S.days * 24 * HOUR; ul.replaceChildren();
  const rows = Object.entries(S.data).map(([name, d]) => { const r = d[S.place].filter(x => x.ms > now && x.ms <= end); return { name, snow: r.reduce((s, x) => s + x.snow, 0), water: r.reduce((s, x) => s + (x.water || 0), 0), own: r.length > 0 && r[0].water == null, last: r.length ? r[r.length - 1].ms : 0 }; }).filter(r => r.last);
  const top = Math.max(1, ...rows.map(r => r.snow));
  for (const r of rows) { const li = el("li"), a = el("div", "r"), t = el("div", "track"), i = el("i"); a.append(el("b", "", r.name), el("b", "", r.snow.toFixed(1) + " in")); i.style.width = r.snow / top * 100 + "%"; t.append(i);
    const short = r.last < end - 2 * HOUR ? ", through " + full(r.last) : ""; li.append(a, t, el("div", "sub", (r.own ? "Own ratio" : r.water >= .01 ? `${(r.water * 10).toFixed(1)} in at 10:1, ratio ${Math.round(r.snow / r.water)}:1` : "No measurable snow water") + short)); ul.append(li); }
  if (!rows.length) ul.append(el("li", "", S.busy ? "Loading…" : "No model data loaded."));
  drawEns();
}
function drawEns() {
  const box = $("ens"); box.replaceChildren(); const sets = Object.values(S.ens).filter(r => r.length); if (!sets.length) { box.append(el("p", "", !S.busy ? "The ensembles didn't load. Tap Refresh to try again." : "Loading…")); return; }
  const t = el("table"), h = el("tr"); for (const x of ["By 8 AM", "Middle", "1 in +", "3 in +"]) h.append(el("th", "", x)); t.append(h);
  for (const r of sets[0].filter(r => parts(r.ms) === 8)) { const all = sets.flatMap(s => { const q = s.find(x => x.ms === r.ms); return q ? q.sums : []; }).sort((a, b) => a - b); if (!all.length) continue; const tr = el("tr"), pc = n => Math.round(all.filter(v => v >= n).length / all.length * 100) + "%"; tr.append(el("td", "", wk(r.ms)), el("td", "", all[Math.floor(all.length / 2)].toFixed(1) + " in"), el("td", "", pc(1)), el("td", "", pc(3))); t.append(tr); }
  box.append(t); if (sets.length < 2) box.append(el("p", "note", "Only one of the two ensembles loaded, so there are fewer forecasts here."));
}
const NS = "http://www.w3.org/2000/svg";
function sv(tag, at, text) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; }
/* Staff points to where the wind comes from. Flag 50 kt, full feather 10, half 5. */
function barb(spd, dir, color) {
  const g = sv("g", { transform: `rotate(${dir})`, stroke: color, fill: color, "stroke-width": 1.7, "stroke-linecap": "round" }); let s = Math.round(spd / 5) * 5, y = -24;
  if (s < 5) { g.append(sv("circle", { r: 3.5, fill: "none" })); return g; }
  g.append(sv("circle", { r: 1.7 }), sv("line", { x1: 0, y1: 0, x2: 0, y2: y }));
  while (s >= 50) { g.append(sv("path", { d: `M0,${y}L10,${y + 1}L0,${y + 5}Z` })); y += 6; s -= 50; }
  if (s === 5 && y === -24) y += 4;
  while (s >= 10) { g.append(sv("line", { x1: 0, y1: y, x2: 10, y2: y - 3 })); y += 4.2; s -= 10; }
  if (s >= 5) g.append(sv("line", { x1: 0, y1: y, x2: 5.5, y2: y - 1.8 }));
  return g;
}
function drawWind() {
  const box = $("barbs"); box.replaceChildren(); document.querySelectorAll(".pick").forEach(p => p.remove());
  const d = S.data[S.wm]; if (!d) { box.append(el("p", "", S.busy ? "Loading…" : S.wm + " didn't load. Tap Refresh to try again.")); return; }
  const now = Date.now(), step = S.wm === "HRRR" ? 2 : 6, rows = d[S.place].filter(r => r.ms > now - HOUR && r.ms < now + 7 * 24 * HOUR && r.aloft).filter(r => (r.ms / HOUR) % step === 0);
  const levs = WIND_LEVELS.filter(l => rows.some(r => r.aloft.some(a => a.lev === l))), CW = 42, RH = 50, H = RH * (levs.length + 1) + 40;
  const wrap = el("div", "barbwrap"), lab = sv("svg", { width: 62, height: H, class: "lab" }), svg = sv("svg", { width: CW * rows.length, height: H, style: "flex:none" });
  levs.forEach((l, i) => { const zs = rows.flatMap(r => r.aloft.filter(a => a.lev === l).map(a => a.ft)), z = zs.reduce((a, b) => a + b, 0) / zs.length; lab.append(sv("text", { x: 0, y: RH * i + 23 }, l + " mb"), sv("text", { x: 0, y: RH * i + 38 }, (z / 1000).toFixed(1) + "k ft")); }); lab.append(sv("text", { x: 0, y: RH * levs.length + 29 }, "Surface"));
  const pick = el("p", "pick", "Tap a barb for details."); pick.setAttribute("role", "status"); let lastDay = "";
  rows.forEach((r, c) => {
    const x = CW * c + CW / 2, cells = levs.map(l => r.aloft.find(a => a.lev === l) || null).concat([{ lev: 0, spd: r.spd, dir: r.dir, c: (r.temp - 32) / 1.8, gust: r.gust }]);
    cells.forEach((a, i) => { if (!a) return; const y = RH * i + RH / 2, nw = a.dir >= 290 && a.dir <= 350 && a.spd >= 5, col = a.c < 0 ? "var(--cold)" : "var(--warm)";
      svg.append(sv("rect", { x: x - CW / 2, y: y - RH / 2, width: CW, height: RH, fill: "var(--cold)", "fill-opacity": nw ? (a.rh >= 80 ? .32 : .13) : 0 }));
      const q = a.dir * Math.PI / 180, o = a.spd < 2.5 ? 0 : 12, g = sv("g", { transform: `translate(${x - Math.sin(q) * o},${y + Math.cos(q) * o})` }); g.append(barb(a.spd, a.dir, col)); svg.append(g);
      const hit = sv("rect", { x: x - CW / 2, y: y - RH / 2, width: CW, height: RH, fill: "transparent" }); hit.addEventListener("click", () => { pick.textContent = `${full(r.ms)}, ${a.lev ? a.lev + " mb" : "surface"}: ${Math.round(a.dir)}° at ${Math.round(a.spd)} kt${a.gust ? ", gust " + Math.round(a.gust) : ""}, ${a.c.toFixed(1)}°C${a.rh != null ? ", RH " + Math.round(a.rh) + "%" : ""}`; }); svg.append(hit); });
    svg.append(sv("text", { x, y: H - 24, "text-anchor": "middle" }, hr(r.ms).replace(" ", "").toLowerCase())); const dd = wk(r.ms); if (dd !== lastDay && !(c === 0 && rows[1] && wk(rows[1].ms) !== dd)) { svg.append(sv("text", { x: x - CW / 2 + 4, y: H - 7, "font-weight": 700 }, dd)); lastDay = dd; }
  });
  wrap.append(lab, svg); box.append(wrap); box.after(pick);
}
const draw = () => { drawBuses(); drawToday(); drawSnow(); drawWind(); };

async function refreshAlerts() {
  const box = $("alert"), title = $("alert-title"), list = $("alert-list");
  try { const a = await loadAlerts(), home = a.filter(x => x.home), near = a.length - home.length; S.alerts = a; S.alertsAt = Date.now(); list.replaceChildren();
    box.className = "alert " + (home.length ? "on" : near ? "near" : "clear");
    title.textContent = (home.length ? [...new Set(home.map(x => x.event))].join(", ") + " for Norton and Wise County." : "No NWS watches, warnings or advisories for Norton and Wise County.") + (near ? ` ${near} nearby.` : "");
    for (const x of a) { const d = el("details"), s = el("summary", "", x.event); s.append(el("span", "", `${full(x.from)} to ${full(x.to)}. ${x.area}`)); d.append(s, el("pre", "", x.text)); list.append(d); }
  } catch (e) { S.alerts = null; list.replaceChildren(); box.className = "alert unknown"; title.textContent = "Couldn't check NWS alerts. See weather.gov/mrx."; S.alertsAt = 0; }
  drawBuses();
}
function status() { $("status").textContent = S.busy ? "Loading…" : !S.loadedAt ? "No forecasts loaded. Tap Refresh." : `Checked ${clock(S.loadedAt)}. Models from ${stamp(S.at)}.`; }
const stamp = ms => Date.now() - ms > 20 * HOUR || day(ms) !== day(Date.now()) ? full(ms) : clock(ms);
/* The notice at the top when a feed failed or an older copy is standing in. */
function drawFeed() {
  const box = $("feed"), miss = Object.entries(S.failed), group = (list, key) => { const m = new Map(); for (const x of list) m.set(key(x), (m.get(key(x)) || []).concat([x])); return [...m]; };
  box.replaceChildren(); box.hidden = S.busy || (!S.old.length && !miss.length); if (box.hidden) return;
  box.append(el("strong", "", S.old.length ? "Some forecasts are old" : "Some forecasts didn't load"));
  for (const [t, xs] of group(S.old, o => stamp(o.at))) box.append(el("p", "", `Last good copy, from ${t}: ${xs.map(x => x.name).join(", ")}.`));
  for (const [w, xs] of group(miss, x => x[1])) box.append(el("p", "", `Missing (${w}): ${xs.map(x => x[0]).join(", ")}.`));
  box.append(el("p", "sub", "BubCast tries again every 5 minutes while it's open. You can also tap Refresh."));
}
/* This phone's own last good copy. Storage can be off or full, so every use is guarded. */
const KEEP = "bubcast-last-1";
function saved() { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch (e) { return {}; } }
function save(x) { try { localStorage.setItem(KEEP, JSON.stringify(x)); } catch (e) { /* not saved, no harm */ } }

async function refresh() {
  if (S.busy) return; S.busy = true; S.triedAt = Date.now(); $("refresh").disabled = true; status(); S.data = {}; S.ens = {}; S.old = []; S.failed = {}; drawFeed(); draw();
  const mine = saved(), keep = {}, fresh = {}, order = Object.keys(MODELS).concat("NWS"), used = [];
  const shared = getOnce(SHARED, 12000).catch(() => null);
  const note = (key, name, r) => { keep[key] = { at: r.at, res: r.res }; if (Date.now() - r.at > OLD) S.old.push({ name, at: r.at }); };
  const fail = (key, name, e) => { S.failed[name] = reason(e); if (mine[key]) keep[key] = mine[key]; };
  const got = (n, r) => { note(n, n, r); used.push(r.at); fresh[n] = r.data; S.data = Object.assign({}, S.data, { [n]: r.data }); draw(); };
  await Promise.all([refreshAlerts(),
    ...Object.keys(MODELS).map(async n => { try { const s = await shared; got(n, await loadBest(modelURL(n), res => parseModel(n, res), [s && s.models && s.models[n], mine[n]])); } catch (e) { fail(n, n, e); } }),
    (async () => { try { let r; try { const res = await loadNWS(); r = { at: Date.now(), res, data: res }; } catch (e) { const c = mine.NWS; if (!c || Date.now() - c.at > TOO_OLD) throw e; r = { at: c.at, res: c.res, data: c.res }; } got("NWS", r); } catch (e) { fail("NWS", "NWS", e); } })(),
    ...Object.keys(ENSEMBLES).map(async n => { const key = "ens" + n, name = n + " ensemble"; try { const s = await shared, r = await loadBest(ensembleURL(n), res => parseEnsemble(n, res), [s && s.ensembles && s.ensembles[n], mine[key]]); note(key, name, r); S.ens[n] = r.data; } catch (e) { S.ens[n] = []; fail(key, name, e); } }),
    loadDiscussion().then(a => { $("afd").textContent = a.text.trim(); $("afd-time").textContent = "Issued " + full(a.ms); }, () => { $("afd").textContent = "The discussion didn't load."; })]);
  S.data = {}; for (const n of order) if (fresh[n]) S.data[n] = fresh[n];
  save(keep); S.at = Math.min(...used); S.loadedAt = used.length ? Date.now() : 0; S.busy = false; $("refresh").disabled = false; status(); drawFeed(); draw();
}
function choose(id, key, num) { const bs = $(id).querySelectorAll("button"); bs.forEach(b => b.addEventListener("click", () => { S[key] = num ? +b.dataset.v : b.dataset.v; bs.forEach(x => x.setAttribute("aria-pressed", x === b)); draw(); })); }
choose("place", "place"); choose("days", "days", true); choose("wm", "wm");
document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => { document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", x === b)); document.querySelectorAll(".tab").forEach(t => { t.hidden = t.id !== "tab-" + b.dataset.tab; }); scrollTo(0, 0); }));
$("refresh").addEventListener("click", refresh);
/* Reopening the app: alerts recheck after 2 minutes, models after 20, or after 5 if something was missing or old. */
function wake() { if (document.hidden) return; if (Date.now() - S.triedAt > (!S.loadedAt || S.old.length || Object.keys(S.failed).length ? 5 : 20) * 6e4) refresh(); else if (Date.now() - S.alertsAt > 2 * 6e4) refreshAlerts(); }
document.addEventListener("visibilitychange", wake); setInterval(wake, 6e4);

/* Install button, the same way Raider Radar does it. */
(function () {
  const b = $("install"), ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); let ask = null;
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; b.hidden = false; }); addEventListener("appinstalled", () => { b.hidden = true; });
  if (ios) b.hidden = false;
  b.addEventListener("click", () => { if (ask) { ask.prompt(); ask = null; b.hidden = true; } else alert('To install:\n\n1. Tap Share in Safari.\n2. Tap "Add to Home Screen".\n3. Tap Add.'); });
})();
refresh();
