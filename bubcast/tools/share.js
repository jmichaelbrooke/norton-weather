/* Run by GitHub about once an hour: downloads the models once for everyone.
   node share.js previous.json latest.json
   If a model won't load, the previous good copy is kept with its own time, up to 12 hours. */
"use strict";
const fs = require("fs"), W = require("../weather.js");
const [prevFile, outFile] = process.argv.slice(2), WAITS = process.env.QUICK ? [1, 1] : [15, 30, 60, 90];

async function patient(url) {
  for (let i = 0; ; i++) try { return await W.getOnce(url, 45000); } catch (e) { console.log("  try", i + 1, W.reason(e)); if (i >= WAITS.length) throw e; await W.wait(WAITS[i] * 1000); }
}
(async () => {
  let prev = {}; try { prev = JSON.parse(fs.readFileSync(prevFile, "utf8")); } catch (e) { console.log("No previous copy"); }
  const out = { made: Date.now(), models: {}, ensembles: {} }; let fresh = 0;
  const one = async (kind, name, url, parse) => {
    try { const res = await patient(url); parse(name, res); out[kind][name] = { at: Date.now(), res }; fresh++; console.log("Fresh", kind, name); }
    catch (e) { const p = prev[kind] && prev[kind][name]; if (p && Date.now() - p.at < W.TOO_OLD) { out[kind][name] = p; console.log("Kept old", kind, name, new Date(p.at).toISOString()); } else console.log("Missing", kind, name); }
  };
  for (const n of Object.keys(W.MODELS)) await one("models", n, W.modelURL(n), W.parseModel);
  for (const n of Object.keys(W.ENSEMBLES)) await one("ensembles", n, W.ensembleURL(n), W.parseEnsemble);
  if (!fresh) { console.log("Nothing new, leaving the shared copy alone"); process.exit(1); }
  fs.writeFileSync(outFile, JSON.stringify(out)); console.log("Saved", fresh, "fresh feeds,", fs.statSync(outFile).size, "bytes");
})();
