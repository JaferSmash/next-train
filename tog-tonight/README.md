# Tog Tonight

A small, ad-free Android app that says what a baby or toddler should wear to bed tonight: the clothes, the sleeping bag tog, and what goes underneath.

**Download:** [TogTonight.apk](https://github.com/JaferSmash/next-train/raw/main/tog-tonight/TogTonight.apk). Open the link on an Android phone and allow the install. After that, the app updates itself: on Android 12 and later, new versions download when you open it and install when you leave it, once you've allowed that.

It's a guide, not medical advice. Feel their tummy or back: warm is right, hot or sweaty means take a layer off.

## How the clothes are chosen
The app shows every option for the room, the first one largest.

| Room | Any one of these |
|---|---|
| 27° and up | just a nappy; undies for a toddler; nappy and 0.2 tog, only if they need one to settle |
| 24° to 26° | short pyjamas; nappy and singlet; nappy and 0.2 tog; short-sleeve bodysuit and 0.2 tog |
| 20° to 23° | long-sleeve pyjamas; short-sleeve bodysuit and 1.0 tog; long-sleeve pyjamas and 0.2 or 1.0 tog |
| 18° to 19° | long pyjamas, singlet and 1.5 tog; long pyjamas and 2.5 tog; warm long pyjamas and a singlet |
| 16° to 17° | long pyjamas, singlet and 2.5 tog; warm long pyjamas, singlet and a thin blanket for a toddler |
| under 16° | warm long pyjamas, singlet and 3.5 tog |

- The 0.2, 1.0, 2.5 and 3.5 tog ranges are the ones [Baby Bunting](https://www.babybunting.com.au/tog-rating-guide) and [Love to Dream](https://www.lovetodream.com.au/blogs/baby-sleep/what-is-a-tog) publish, and [ergoPouch](https://ergopouch.com.au/pages/what-to-wear-guide) is close to them. Where ranges meet, the lighter one is used.
- What goes under each tog mostly follows ergoPouch's examples. It allows 0.2 tog at 24° and above with no upper limit.
- Setting an age narrows the options: a muslin wrap only under 3 months, when [Red Nose](https://rednose.org.au/safe-sleep-and-safer-pregnancy/newborn-to-1-year/when-should-we-stop-wrapping/) says to stop, undies from 1 year, and a blanket from 2 years ([ergoPouch](https://www.ergopouch.com.au/blogs/toddler-sleep/what-age-can-my-toddler-have-a-pillow-or-blanket-quilt), citing Red Nose). The temperatures don't change with age, because the charts don't.
- 1.5 tog for 18° to 20°, 2.5 tog over pyjamas alone there, and just a nappy from 27°, follow [baby go](https://babygo.uk/pages/baby-sleeping-bag-guide) and [daynurseries.co.uk](https://www.daynurseries.co.uk/advice/how-to-dress-your-baby-for-sleep-baby-sleeping-bag-tog-rating-guide). The Australian charts stop at 27°.
- [Red Nose Australia](https://rednose.org.au/safe-sleep-and-safer-pregnancy/newborn-to-1-year/how-to-dress-baby-for-sleep/) gives no temperatures or tog numbers. It says to dress a baby as you'd dress yourself for the room, to match the tog to the room, and that overheating is a risk. The options without a tog are this app's reading of that, not a published chart.
- The advice is for the warmest the room gets from bedtime to 6 am, because overheating is the bigger danger.

## How the room is worked out
Sleep charts go by room temperature and forecasts are for outside. A [Queensland University of Technology study](https://eprints.qut.edu.au/127450) of 77 Brisbane houses gives the link: middle temperatures of 26.6° inside and 25.9° outside in summer, 19.8° and 17.0° in winter, and 0.41° inside for each degree outside. The app sets the level from the last 24 hours outside and adds 0.41 of the swing, an hour late. (The paper's winter sentence prints its two numbers the other way round. They're swapped here because that matches its own regression and the narrower spread it reports indoors.)

That's a typical house without aircon, and it hasn't been checked against a real bedroom. A thermometer reading typed into the app shifts the estimate. One from the last 12 hours counts alone, otherwise the last five within 30 days are averaged. With aircon or a heater, the app uses the temperature you set. If you give a time it goes off, the room then drifts back to the estimate, two thirds of the way in 90 minutes. That speed is an assumption, chosen on the quick side because a warmer room means lighter clothes.

Outside, Bureau of Meteorology station readings are adjusted to your spot. The hourly shape comes from Open-Meteo, or MET Norway if that doesn't answer, moved to meet the latest reading and the Bureau's forecast low.

## How it's built
- `app/assets/core.js` has the maths, `app.js` the screens. `app/src/` is a thin Java wrapper, the same as Rain Check's.
- `tools/build.sh` builds the APK without the Android SDK. The signing key is not in this repo.
- `node test/core.js` checks the maths. `node test/ui.js <folder>` drives the screens with made-up weather (needs Playwright).

Weather: Bureau of Meteorology, [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) and [MET Norway](https://api.met.no/). This app isn't affiliated with anyone named here.
