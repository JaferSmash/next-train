# Mozzie Meter

A small, ad-free Android app that gives the chance of mosquitoes bothering you, as a percentage, and says when to use repellent. It covers right now, this evening, dawn and the week ahead, with a home screen widget.

**Download:** [MozzieMeter.apk](https://github.com/JaferSmash/next-train/raw/main/mozzie-meter/MozzieMeter.apk). Open the link on an Android phone and allow the install. After that, the app updates itself: on Android 12 and later, new versions download when you open it and install when you leave it, once you've allowed that.

## How the answer is worked out
It's an estimate: how many mosquitoes there are, times how keen they are to bite, turned into a percentage for the worst moment of each part of the day. It hasn't been checked against trap counts.

**How many there are**
- Rain at your spot over the last month, from the Bureau of Meteorology's daily rainfall map (5 km squares). Rain counts once eggs have had time to become adults, about 8 days in summer and 17 in a cool winter. It then counts fully for about a week and fades over the next.
- Tides over 2.4 m at Brisbane Bar, which hatch saltmarsh mosquitoes. They count fully within 5 km of tidal shore between Tweed Heads and Noosa, and fade to nothing at 20 km. The tide list ends in December 2027.
- Average temperature over the last two weeks.

**How keen they are**
- Time of day: full from sunset for 2 hours, high around dawn, lower late at night and lowest in the day. More daytime biting is allowed for when king tide mosquitoes are flying.
- Wind, using a curve that falls steeply from still air to a light breeze. People are assumed to feel half the wind measured in the open.
- Temperature, dropping sharply around 17.5 °C. Dry air and heavy rain also lower it.

**What's from sources and what's a judgement**
- From sources: the 2.4 m tide, 30 mm rain and 10-day figures, and the 10 km flight range ([Brisbane City Council](https://www.brisbane.qld.gov.au/environment-waste/natural-environment/biodiversity-brisbane/wildlife-brisbane/pest-animals-invasive-species/mosquitoes/types-mosquitoes)); the shape of the wind effect ([Hoffmann and Miller 2003](https://bioone.org/journals/journal-of-medical-entomology/volume-40/issue-5/0022-2585-40.5.607/Reassessment-of-the-Role-and-Utility-of-Wind-in-Suppression/10.1603/0022-2585-40.5.607.full)); the 17.5 °C drop ([The Conversation](https://theconversation.com/where-do-all-the-mosquitoes-go-in-the-winter-185021)); biting at dawn, dusk and night ([WA Health](https://www.health.wa.gov.au/en/Articles/A_E/Common-mosquitoes-in-Western-Australia)); tide heights ([Maritime Safety Queensland](https://www.msq.qld.gov.au/tides/tide-tables)); repellent advice (Queensland Health).
- Judgement: how much each part counts, how much lower daytime and late night are, the curve that turns the result into a percentage, and the 35% and 60% marks where the advice changes.

## Weather
The hourly forecast comes from Open-Meteo, or MET Norway if that doesn't answer. The nearest Bureau station's latest reading corrects the next 6 hours. If the rainfall map doesn't answer, Open-Meteo's rain is used. The first download is about 3 MB of maps, which are kept; after that it's the newest few days. The widget updates every 3 hours for the last place chosen in the app.

## How it's built
- `app/src/` has everything that decides the answer: `Model.java` (the maths and wording), `Source.java` (downloads), `Tides.java`, `Grid.java` (reads the rainfall map). The app and the widget both use it. `app/assets/` only draws.
- `tools/build.sh` builds the APK without the Android SDK. The signing key is not in this repo.
- `test/Tests.java` checks the model and downloads with made-up weather. `test/ui.js` drives the screens. `test/Live.java` runs it for a real place.

This app isn't affiliated with any of these services.
