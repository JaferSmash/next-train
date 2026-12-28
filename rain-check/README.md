# Rain Check

A small, ad-free Android weather app: how much it rained, how much it will rain, and how hot it is, where you're standing.

**Download:** [RainCheck.apk](https://github.com/JaferSmash/next-train/raw/main/rain-check/RainCheck.apk). Open the link on an Android phone and allow the install. After that, the app updates itself: on Android 12 and later, new versions download when you open it and install when you leave it, once you've allowed that.

## What it does
- Rain in the last 1 hour, 24 hours or any time up to 30 days at your exact spot, from Bureau of Meteorology rain radar (squares of about 500 m) and the gauges around you.
- Rain expected in the next 1 hour, 8 hours or any time up to 7 days.
- Rain between two days, from 30 days ago to 7 days ahead, day by day. Days run from midnight to midnight.
- Temperature now, today's low and high so far, and what's still to come, with a chart of 24 hours either side of now. Rain has the same chart.
- Live rain radar with the last half hour playing, zooming out from your area to 512 km around the radar.
- Rain maps for the times you choose: what fell, what's forecast, and the days between two dates. Play steps through them.
- Storm clock: countdowns to the first rain, the first storm and the first bad weather in the next 3 days.
- Will my washing dry if I hang it now: yes, maybe or no, when it should be dry, and when to get it off the line before rain.
- Compares up to 11 sources on their own page, the local forecast first and the rest by accuracy. Tap any number for the details behind it.
- Location from GPS, a place search or coordinates. Settings are saved. A favourite saves a location with its rain times.

## How rain at your spot is worked out
The Bureau's rainfall radar pictures give a range, such as 1 to 5 mm, for the square you're in. The app blends the gauges around you, closer ones counting for more, to pick a value inside that range, and uses their timing when the window covers part of a day. The legend labels only some of the range steps; the ones between are estimates checked against gauge totals. The radar pictures go back 7 days. Older days come from the Bureau's daily rainfall map (5 km squares), about 3 MB the first time you look back 30 days at a place. These pictures come from 31 radars, each covering a 256 km square; the closest one that includes your spot is used, however far off. Where none does, the app finds the closest of 65 radars that can still see your spot (up to about 256 km north, south, east or west) and reads how hard it has been raining there over the last half hour. That's a rougher guide, with rates estimated from the legend colours, so it only helps with the last hour and counts like a gauge 20 km away. Where no radar reaches at all, the blended gauges are used alone. Temperature blends the stations around you, adjusted for the difference a weather model gives between each station and your spot.

Rain on the live radar counts too. The last-hour picture leaves out much of the light or brand new rain: on one check of all 31 radars, 22% of the squares with rain falling had nothing on it. So where that picture is empty, or a place has none, the app adds up the last half hour of rain rate pictures over your spot and weighs that against the gauges as if it were a gauge 3 km away. That share is an estimate. "Raining now" shows when the latest picture has at least 0.2 mm an hour in the 3 km around you. The app reads the radar again every 5 minutes and everything else every 10 while it's open.

## How the maps work
`app/assets/maps.js` draws them on the Bureau's own radar backgrounds, for the closest radar. Past maps add up the Bureau's rainfall pictures (last hour, since 9 am, and each 24 hours to 9 am for 7 days), then its daily rainfall map (5 km squares) for older days. The pictures give a range, so the map uses the middle of it. A day that's only partly inside the chosen time is scaled by when the rain fell at your spot, and the caption says "partly estimated". Where there's no rainfall radar, a weather model fills in rain since 9 am. Forecast maps use one model, the best scored here, on 121 points about 25 km apart. Each map loads only when you scroll near it.

## How the storm clock works
Up to an hour ahead, it follows the rain on the closest radar's last half hour of pictures and works out when it lands on you. Tested on 39 radars on one quiet night, 11 of 15 "rain is coming" calls were right, to within about 5 minutes on average. It missed about three quarters of new rain, because showers often form on the spot.

Beyond that it uses hourly forecasts from the eight weather models and MET Norway. A storm counts where a model gives a thunderstorm, or at least 1.5 mm in an hour with CAPE of 800 or more. Bad weather is a storm, 4 mm of rain in an hour, or gusts of 60 km/h. It shows the first hour at least a quarter of the sources agree on. If only the Bureau's daily forecast mentions a storm, it shows the day with no countdown. It isn't a warning service.

## How the washing answer is worked out
Drying time comes from the Penman evaporation equation, using hourly humidity, temperature, wind and sun from Open-Meteo, or MET Norway if that doesn't answer. The nearest Bureau station's latest reading corrects the next few hours. The amount of water in the cloth is an assumption, set so the times match published ones: 1 to 2 hours for clothes on a sunny summer day, most of a winter's day for towels. It hasn't been checked against real washing.

Rain could start once a quarter of the hourly sources have had 0.3 mm. It's likely once half have, or a quarter on a day the Bureau gives at least a 50% chance. The answer is yes if clothes dry before rain could start, maybe if they dry before it's likely, and no otherwise. A yes becomes a maybe if it rained in the last hour or the Bureau's chance for the drying time is 50% or more.

## How sources are ranked
The Bureau of Meteorology's forecast comes first. It loses that place only if at least 10 days of checks, some with rain, show another source scoring at least 10 points better. The other sources go by score:

Each source's forecast from a day earlier is compared with what the nearest gauge then measured. Rain, judged in 3-hour blocks, counts for 70 points and temperature for 30. Readings are kept on the phone for 30 days, so the ranking gets steadier with use. Sources with no public archive are scored from forecasts the app saves when it's opened. If no gauge answers, sources are compared with the middle of all the estimates instead, and the app says so.

The Bureau's official forecast comes from its daily town forecasts, for the nearest of 656 towns. It gives one range a day, so the app uses the middle, and the other sources decide which hours it falls in. `app/assets/places.js` lists the towns; their coordinates were looked up by name with Open-Meteo's place search and the Bureau's station list.

## How it's built
- `app/assets/core.js` has the weather maths, `app.js` the screens, `maps.js` the radar and maps. `app/src/` is a thin Java wrapper for location, downloads and updates.
- `tools/build.sh` builds the APK without the Android SDK. The signing key is not in this repo.
- `node test/core.js` checks the maths. `node test/ui.js <folder>` drives the screens with made-up weather (needs Playwright).

## Data
Bureau of Meteorology, [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), [MET Norway](https://api.met.no/) and World Weather Online through [wttr.in](https://wttr.in/). This app isn't affiliated with any of them. Don't rely on it for safety decisions.
