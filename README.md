# Weasel

Android route planner for **fixed routes**: plan a route once, save its exact line, and drive exactly that line every day – with live traffic, arrival times and turn-by-turn arrows. Navigation apps re-route between your points as they see fit; Weasel does not.

- Saved routes keep their exact line; TomTom only recalculates times and traffic along it.
- Favourites, search with history, nearby search with green pins on the map, waypoints you pass without stopping, avoided streets and areas.
- Drag the line to see at once how many minutes a detour costs; save changes to routes and favourites with one tap.
- Road closures, accidents and roadworks appear on the map; closed streets ahead are bypassed for that drive only. Symbols thin out as you zoom out, so the streets stay readable.
- Map layers you switch on with one tap: fuel stations and EV chargers (with live charger availability and the detour time for stops along your route), parking, shops, and road weather with ice risk and weather warnings.
- Optional HERE traffic data fills gaps in TomTom's traffic picture and supplies more up-to-date speed limits.
- Time stamps: Weasel times each stretch between two stops by itself and averages it with the estimate – shown only for departures in the same quarter of an hour. Stored on your phone only, can be switched off.
- 2D/3D driving view, light and dark map, English, German and Romanian.
- Works with your own free TomTom API key (and optionally a free HERE key), entered in the app.

| | | | |
|---|---|---|---|
| ![Home screen](bilder/beispiel-1.jpg) | ![Driving view](bilder/beispiel-2.jpg) | ![Map layers: fuel, EV chargers, weather](bilder/beispiel-3.jpg) | ![Dark map with a new time stamp](bilder/beispiel-4.jpg) |

The screenshots use an invented example route in Vienna.

## Build

The app is a small Java shell around a WebView; the logic lives in `weasel/app/src/main/assets/weasel.js` (MapLibre + TomTom Orbis maps), translations in `sprache.js`.

`weasel/bauen.sh` builds `weasel/Weasel.apk` with the Android SDK, JDK and Gradle that ship with Unity's Android module. With a regular Android SDK, `gradle assembleRelease` in `weasel/` does the same.

Code comments and the development notes in `PLAN.md` are in German.
