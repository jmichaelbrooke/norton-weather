# BubCast

A phone web app with live winter weather for Norton and High Knob, VA. Open https://jmichaelbrooke.github.io/norton-weather/bubcast/ and install it to the home screen.

- `weather.js` loads the feeds and does the math (Kuchera ratio, morning road window). `app.js` draws the screens.
- Models and ensembles come from Open-Meteo.com (NOAA and ECMWF data). Alerts, forecast and discussion come from api.weather.gov. No keys or accounts.
- Kuchera uses the warmest temperature between the ground and 500 mb. NBM and NWS keep their own snow ratios.
- It needs a connection. Nothing is saved for offline use.
- `buses.js` makes the bus guess for 7:30 AM, 9:30 AM (2-hour delay), 12:30 PM (early dismissal) and 3:10 PM. It estimates snow and ice left on Norton roads in each forecast, then counts how many call the roads bad: half or more is bad, a quarter or more is a toss-up. NWS winter warnings and advisories raise it. Tune the numbers in `ROAD`; the school calendar is at the top of the file. It is a guess, not a school decision.
- When you change a script or the styles, raise the `?v=` number on all four lines in `index.html`, or phones may mix old and new files for a few minutes.
