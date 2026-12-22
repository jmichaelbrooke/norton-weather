# BubCast

A phone web app with live winter weather for Norton and High Knob, VA. Open https://jmichaelbrooke.github.io/norton-weather/bubcast/ and install it to the home screen.

- `weather.js` loads the feeds and does the math (Kuchera ratio, morning road window). `app.js` draws the screens.
- Models and ensembles come from Open-Meteo.com (NOAA and ECMWF data). Alerts, forecast and discussion come from api.weather.gov. No keys or accounts.
- Kuchera uses the warmest temperature between the ground and 500 mb. NBM and NWS keep their own snow ratios.
- Shared copy: `.github/workflows/bubcast-data.yml` runs `tools/share.js` about once an hour and puts the models in `latest.json` on the `bubcast-data` branch. That branch is overwritten each time, so it never grows. Phones read it instead of each calling Open-Meteo.
- Order for each model: shared copy under 2.5 hours old, then the live feed (three tries), then the newest good copy from GitHub or the phone, up to 12 hours old. Copies over 3 hours old are marked on screen, and when half or more are old the bus confidence is held to Low.
- NWS alerts and the NWS forecast are always loaded live. Alerts are never shown from a saved copy.
- `buses.js` makes the bus guess for 7:30, 9:30 (2-hour delay), 10:30 (3-hour delay), 11:00 and 12:30 (early dismissal) and 3:10. It estimates snow, ice and cold on Norton roads in each forecast, going back 7 days so old snow counts, then counts votes: half or more decides it, a quarter or more is a toss-up. NWS winter warnings and advisories raise it. Tune the numbers in `ROAD`; the school calendar is at the top of the file.
- Tuning: scored against Norton City Schools' posted calls for 104 school days (Nov 2025 to Dec 2026). Those tests used after-the-fact weather, so expect it to do worse the night before. It is a guess, not a school decision.
- Forecaster's rules built in: warm pavement melts the first snow, wind chill counts as cold, and northwest flow off Black and Pine Mountain gets its own note on the Today screen.
- When you change a script or the styles, raise the `?v=` number on all four lines in `index.html`, or phones may mix old and new files for a few minutes.
- Confidence is how well the forecasts agree on the deciding bus run. Scored after the fact on the same 104 days, High was right 87 of 88 times and Low 6 of 11.
