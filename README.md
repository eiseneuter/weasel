# Weasel

Android route planner for **fixed routes**: plan a route once, save its exact line, and drive exactly that line every day – with live traffic, arrival times and turn-by-turn arrows. Navigation apps re-route between your points as they see fit; Weasel does not.

- Saved routes keep their exact line; TomTom only recalculates times and traffic along it.
- Favourites, search with history, waypoints you pass without stopping, avoided streets and areas.
- 2D/3D driving view, light and dark map, English, German and Romanian.
- Works with your own free TomTom API key, entered in the app.

| | | | |
|---|---|---|---|
| ![Home screen](bilder/beispiel-1.jpg) | ![Driving view](bilder/beispiel-2.jpg) | ![Route overview](bilder/beispiel-3.jpg) | ![Dark mode](bilder/beispiel-4.jpg) |

The screenshots use an invented example route in Vienna.

## Build

The app is a small Java shell around a WebView; the logic lives in `weasel/app/src/main/assets/weasel.js` (MapLibre + TomTom Orbis maps), translations in `sprache.js`.

`weasel/bauen.sh` builds `weasel/Weasel.apk` with the Android SDK, JDK and Gradle that ship with Unity's Android module. With a regular Android SDK, `gradle assembleRelease` in `weasel/` does the same.

Code comments and the development notes in `PLAN.md` are in German.
