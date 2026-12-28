# Whale Watch

A small, ad-free Android app for whale watching from land between Noosa and Yamba: where to go, on which day, at what time.

**Download:** [WhaleWatch.apk](https://github.com/JaferSmash/next-train/raw/main/whale-watch/WhaleWatch.apk). Open the link on an Android phone and allow the install. After that, the app updates itself: on Android 12 and later, new versions download when you open it and install when you leave it, once you've allowed that.

## What it does
- Names the best lookout and time in the next 8 days within 50, 100 or 200 km of you, or along the whole stretch.
- Rates 19 lookouts for each of those days: great, good, fair or poor, with the best 3 hours, wind and waves.
- Shows when whales pass, week by week, heading north and then south.
- Alerts for the lookouts you pick, up to 7 days ahead, on any day or weekends. It also tells you if a day you were told about turns bad, when the season is about to start, and, if you turn it on, when someone logs a whale near your lookouts.
- Lists recent sightings from iNaturalist and links to local whale pages and searches on Facebook and Instagram, which don't let apps read their posts.
- Outside the season it says so. A preview shows this week's weather with July's whales.

## How a day is rated
Rating = whales passing × how easy they are to spot × a small allowance for how far the headland sticks out.

**Whales passing** is a usual-season curve, not a live count. It has two bell curves. The northbound one peaks on 4 July: surveys at Point Lookout put the peak in late June to early July. The southbound one peaks on 18 September: surveys at Peregian Beach found the peak week starting in mid-September by 2024, about three weeks earlier than in 2003 ([Scientific Reports, 2025](https://www.nature.com/articles/s41598-025-07010-9)). The widths were set by eye to fit two things: north and south are about equal in early August, as the [2004 Point Lookout survey](https://journal.iwc.int/index.php/jcrm/article/view/318) found, and the season starts and ends when it does in 1,050 humpbacks logged on iNaturalist between Noosa and Yamba. Those logs also depend on how many people are out looking, so they weren't used for the peaks. Dates shift a few days along the coast, at about 135 km a day going north and 100 km going south. The peak can move by up to two weeks between years. Once plenty are passing, more of them adds little to the rating.

**Easy to spot** depends on wind most, then rain, waves and low morning sun over the water. The cut-offs are judgement. They're guided by whale surveys, which drop days above Beaufort 3 (about 19 km/h) and stop in rain or strong wind.

The ratings haven't been checked against what people actually saw.

## Weather
The Bureau of Meteorology's coastal waters forecast comes first. It's written in sentences, so the app reads the wind range for each part of the day and holds the hourly wind inside it. That covers about 4 days. Hourly detail and later days come from Open-Meteo, or MET Norway if that doesn't answer.

## How it's built
- `app/assets/core.js` has the whale and weather maths, `sites.js` the lookouts, `app.js` the screens.
- `app/src/` is the Android side: location, downloads, updates, and `AlertJob.java`, which checks the forecast about every 3 hours. `Core.java` repeats the maths for that check, because the screens aren't running then.
- `tools/build.sh` builds the APK without the Android SDK. The signing key is not in this repo.
- `node test/core.js` checks the maths, `node test/parity.js` checks that `core.js` and `Core.java` agree, and `node test/ui.js <folder>` drives the screens (needs Playwright).

## Data
Bureau of Meteorology, [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), [MET Norway](https://api.met.no/) and [iNaturalist](https://www.inaturalist.org/). This app isn't affiliated with any of them. Don't use it for boating or safety decisions.
