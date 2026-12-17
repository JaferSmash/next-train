# Next Train

A small, ad-free Android app for South East Queensland trains. It's a personal project.

**Download:** [NextTrain.apk](https://github.com/JaferSmash/next-train/raw/main/NextTrain.apk). Open the link on an Android phone and allow the install. After that, the app updates itself.

## What it does
- Finds your nearest station and shows the next northbound and southbound trains, with platforms.
- Saved stations show the next 2 direct trains to each one. Tap the heading to see the next 2 hours of trains.
- When no direct train leaves within 2 hours, it shows trips with one change. The change is at the first station along the line where a connecting train can be caught.
- "Get me home by" lists the latest trains that still get you home by a chosen time.
- Reminders notify you a set number of minutes before a train leaves. The clock icon at the top right lists them.
- If you're moving along a rail line, it guesses which train you're on and shows how long until your saved stations.
- Shows live delays from Translink's realtime feed. A train more than an hour late is treated as probably cancelled.

## Suggestions and problems
Please open an [issue](https://github.com/JaferSmash/next-train/issues) and describe what happened or what you'd like.

## How it's built
- `source/app/assets/` holds the whole user interface, as plain HTML and JavaScript running in an Android WebView.
  - `core.js` contains the timetable logic: departures, direct trips, trips with a change, arrive-by, train matching and a small GTFS-realtime decoder.
  - `app.js` builds the screens.
  - `data.js` is the rail timetable, generated from Translink's GTFS by `source/tools/build_data.py`.
  - You can open `index.html` in a desktop browser to try the screens. The browser build has no live delays or reminders.
- `source/app/src/` holds the Android side, a thin Java wrapper. It handles location, live data fetches, reminder alarms and notifications, and in-app updates.
- `source/tools/` builds the APK without the Android SDK. `mkres.py` writes the binary manifest and resources by hand, D8 compiles the Java, and apksig signs the result. The signing key is not in this repo.
- `source/test/` has Node scripts that check the timetable logic against real data.
- `version.json` and `NextTrain.apk` at the top level are what the app's updater reads.

The timetable inside the app runs until 13 Feb 2027 and is refreshed by publishing a new version.

Timetable and live data come from Translink (Queensland Government) under CC BY 4.0. This app isn't affiliated with Translink.
