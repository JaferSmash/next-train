# Surf Watch

A small, ad-free Android app that compares the beaches within a drive you choose (1 hour to start with): which are windy, what the surf and swell are doing, the tide and which way it's going, the UV, and how clean the water is likely to be. Slide to look up to 48 hours ahead, or tap a beach for its day.

**Download:** [SurfWatch.apk](https://github.com/JaferSmash/next-train/raw/main/surf-watch/SurfWatch.apk). Open the link on an Android phone and allow the install. After that, the app updates itself: on Android 12 and later, new versions download when you open it and install when you leave it, once you've allowed that.

It covers 68 beaches from Agnes Water in Queensland to Sawtell in New South Wales. It knows nothing about rips, closures or patrols, so check [BeachSafe](https://beachsafe.org.au/) and swim between the flags.

## Where each thing comes from
Local sources come first.

| | Source | How it's used |
|---|---|---|
| Tide | Bureau of Meteorology tide predictions | The nearest suitable tide place, with a smooth curve between each high and low |
| Wind now | Bureau stations | The reading, blended with the forecast. It counts fully within 10 km, fades to nothing at 50 km, and gives way to the forecast over 6 hours |
| Wind later | [Open-Meteo](https://open-meteo.com/), or MET Norway if that doesn't answer | Hourly |
| Waves now | Queensland Government wave buoys | The forecast is scaled to the nearest buoy within 40 km, by no less than 0.6 and no more than 1.6 times, fading out over a day |
| Waves later | Open-Meteo marine (Météo-France's model) | Swell and wind waves, hourly |
| UV | Bureau daily maximum | Spread over the day by the height of the sun, for a clear sky (Madronich 2007 gives the shape, and days the Bureau hasn't forecast) |
| Water | Rain at the closest Bureau gauges, then forecast rain when looking ahead. In New South Wales, [Beachwatch](https://www.beachwatch.nsw.gov.au/)'s pollution forecast for today and its lab tests, at the 7 beaches it covers here | See below |
| Drive time | [OSRM](https://project-osrm.org/) on OpenStreetMap | No live traffic. North Stradbroke is the drive to the Cleveland ferry plus 75 minutes. Kept for a week. If it doesn't answer, a rough guess from distance, shown as "about" |

## What's a judgement
- **Surf height** at a beach. Each beach has a direction it faces and a range of swell directions that reach it (in `beaches.js`, set by hand and compared with a coastline map). Waves from outside that range lose height quickly, long-period ones less. Breaking height then follows Komar and Gaunt (1973). It hasn't been checked against surf reports, and it can't see sandbanks.
- **Water.** Rain washes stormwater and sewage into the sea. Councils and Beachwatch say to wait at least a day after heavy rain at open beaches and 3 days in rivers and estuaries, but don't put a number on heavy. The app says likely dirty after 25 mm in a day at an open beach (20 mm beside a river mouth) or 20 mm over 3 days in a bay or creek, and could be dirty after 10 mm in a day, 60 mm over 3 days (25 mm beside a river mouth), or 8 mm over 3 days in a bay. Those numbers were set by judgement, with Beachwatch's reports of estuary sites failing after 5 to 10 mm in mind, and haven't been checked against lab results. A Beachwatch forecast for today replaces them. A poor or bad lab test in the last 10 days makes it at least could be dirty. No open live results were found for Queensland beaches.
- **Words.** Calm is under 10 km/h, light under 18, breezy under 25, windy from 25, very windy from 38. Clean, bumpy, choppy and messy come from wind speed and whether it blows on or off the beach.
- **Best surf** ranks by size and cleanness, up to about 2 m.

## How it's built
- `app/assets/core.js` has the maths, `beaches.js` the beaches, `app.js` the screens. `app/src/` is a thin Java wrapper, the same as Tog Tonight's.
- `tools/build.sh` builds the APK without the Android SDK. The signing key is not in this repo.
- `node test/core.js` checks the maths. `node test/ui.js <folder>` drives the screens with made-up data (needs Playwright).

This app isn't affiliated with anyone named here. Map data © OpenStreetMap contributors.
