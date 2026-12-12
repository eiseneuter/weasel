# Weasel

Android route planner for **fixed routes**: plan a route once, save its exact line, and drive exactly that line every day – with live traffic, arrival times and turn-by-turn arrows. Navigation apps re-route between your points as they see fit; Weasel does not.

- Saved routes keep their exact line; TomTom only recalculates times and traffic along it.
- Favourites, search with history, nearby search with green pins on the map, waypoints you pass without stopping, avoided streets and areas.
- Drag the line to see at once how many minutes a detour costs; save changes to routes and favourites with one tap.
- Road closures, accidents and roadworks appear on the map; closed streets ahead are bypassed for that drive only.
- Optional HERE traffic data fills gaps in TomTom's traffic picture; your own measured drives still correct the final times.
- 2D/3D driving view, light and dark map, English, German and Romanian.
- Works with your own free TomTom API key (and optionally a free HERE key), entered in the app.

| | | | |
|---|---|---|---|
| ![Home screen](bilder/beispiel-1.jpg) | ![Driving view](bilder/beispiel-2.jpg) | ![Nearby search](bilder/beispiel-3.jpg) | ![Dark mode](bilder/beispiel-4.jpg) |

The screenshots use an invented example route in Vienna.

## Build

The app is a small Java shell around a WebView; the logic lives in `weasel/app/src/main/assets/weasel.js` (MapLibre + TomTom Orbis maps), translations in `sprache.js`.

`weasel/bauen.sh` builds `weasel/Weasel.apk` with the Android SDK, JDK and Gradle that ship with Unity's Android module. With a regular Android SDK, `gradle assembleRelease` in `weasel/` does the same.

Code comments and the development notes in `PLAN.md` are in German.
