# Norton Winter

A phone web app with live winter weather for Norton and High Knob, VA. Open https://jmichaelbrooke.github.io/norton-weather/winter/ and install it to the home screen.

- `weather.js` loads the feeds and does the math (Kuchera ratio, morning road window). `app.js` draws the screens.
- Models and ensembles come from Open-Meteo.com (NOAA and ECMWF data). Alerts, forecast and discussion come from api.weather.gov. No keys or accounts.
- Kuchera uses the warmest temperature between the ground and 500 mb. NBM and NWS keep their own snow ratios.
- It needs a connection. Nothing is saved for offline use.
