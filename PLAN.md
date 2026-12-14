# Routenplaner – Projektplan

## Ziel

Morgens eine **feste, am PC geplante Route** (Beispiel: Zuhause → Durchfahrtspunkt Einkaufszentrum → Schule, ca. 7 km) in **Google Maps auf Android** fahren. Die Route soll sich unterwegs nicht verändern. Google zeigt nur Verkehr und Ankunftszeit.

Rahmen: Android, kein Abo, lokale Anwendung am PC.

## Grundproblem und Lösungsweg

Navi-Apps nehmen per Link nur Punkte an und rechnen den Weg dazwischen selbst. Google Maps nimmt bis zu **9 Zwischenpunkte** (`api=1`-Link).
Lösung: Das Tool setzt die Punkte so, dass Google zwischen zwei Punkten keine Wahl mehr hat. Damit ist die Route festgenagelt.

**Einschränkung:** In Google-Maps-Links ist jeder Zwischenpunkt ein **Stopp** („Zwischenziel erreicht“), auch reine Durchfahrtspunkte. Echte Durchfahrtspunkte kann Google per Link nicht.
Deshalb: **so wenige Punkte wie möglich**. Auf dem Handy testen, ob die Navigation nach einem Punkt von selbst weiterläuft.

## Begriffe

- **Stopp:** echter Halt (z. B. Kinder absetzen). Kommt derzeit nicht vor.
- **Wegpunkt:** Durchfahrtspunkt bzw. Meilenstein, z. B. am Einkaufszentrum vorbei. Die Route muss dort durch, ohne anzuhalten.
- **Festnagel-Punkt:** Punkt, den das Tool automatisch setzt, damit Google nicht abweicht.
- **Routen-Baustein:** gespeichertes Streckenstück mit festem Verlauf, wiederverwendbar.

Im Tool unterscheiden sich Stopps und Wegpunkte bei Fahrzeitberechnung und Anzeige. Im Google-Link werden technisch beide zu Zwischenzielen.

## Oberfläche

Lokale Webseite: links Seitenleiste, rechts Karte.

```
┌─ Route: Schulweg morgens ──────────────┐┌──────────── Karte ────────────┐
│ ≡ ● Zuhause            [Favorit ▾] ✕   ││                               │
│ ≡ ◆ Schleichweg Nord   [Route ▾]   ✕   ││  Straßenkarte + Verkehrslage  │
│ ≡ ○ Einkaufszentrum    [Favorit ▾] ✕   ││  Route als Linie, ziehbar     │
│ ≡ ● Schule             [Favorit ▾] ✕   ││  Festnagel-Punkte sichtbar    │
│ [+ Ziel]  [+ Route]                    ││                               │
├────────────────────────────────────────┤│                               │
│ Fahrzeit jetzt: 52 min (+18 Stau)      ││                               │
│ [Google-Link]  [QR-Code]  [Speichern]  ││                               │
└────────────────────────────────────────┘└───────────────────────────────┘
```

- **≡** Feld per Ziehen umsortieren, Karte rechnet sofort neu
- **●** Stopp, **○** Wegpunkt (umschaltbar), **◆** Routen-Baustein
- Ziel-Feld: Adresse suchen, auf Karte klicken oder aus Favoriten wählen. Mit einem Stern wird ein Punkt Favorit.
- Komplette Liste als benannte Route speichern. „Speichern“ aktualisiert die geladene Route, „Als neue“ (oder ein geänderter Name) legt eine neue an.
- Routen-Bausteine (◆): vorerst zurückgestellt, Bedienelement entfernt.
- Live-Vorschau: Beim Ziehen an Linie, Formpunkt oder Station wird die Route laufend neu berechnet (gestrichelt).
- Karte: Linie anfassen und verziehen (wie bei Google). Dabei entsteht ein Formpunkt, die Route folgt den Straßen.

## Funktionen nach Ausbaustufe

### Stufe 1 – Grundgerüst
- Karte (OpenStreetMap) mit Verkehrslage von TomTom
- Stationsliste: hinzufügen, sortieren, löschen, Adresssuche, Klick auf Karte
- Route berechnen und anzeigen (TomTom Routing)
- Route durch Ziehen verformen
- Fahrzeit mit aktuellem Verkehr für **genau diese Strecke**
- Favoriten und Routen speichern (`daten/*.json`)

### Stufe 2 – Google-Export
- Festnagel-Punkte automatisch berechnen (siehe unten)
- Google-Maps-Link erzeugen, am PC öffnen zur Kontrolle
- QR-Code zum Abscannen mit dem Handy
- Festnagel-Punkte von Hand verschieben, hinzufügen oder entfernen

### Stufe 3 – Messung (optional)
- Mehrere Varianten als Kandidaten markieren
- Werktags automatisch Fahrzeiten abfragen (z. B. 6:30–8:30 alle 15 min)
- Auswertung: welche Variante gewinnt zu welcher Abfahrtszeit

### Stufe 4 – Android-App „Fahransicht“
Eigene App fürs Handy in der Halterung, ohne Android Auto. Ersetzt den Google-Link und hat dessen Haken nicht: keine 9-Punkte-Grenze, keine Zwischenziel-Ansagen, die App rechnet **nie** neu.
- Routen aus dem PC-Tool holen (WLAN zu Hause, auf dem Handy gespeichert)
- Karte: feste Route als Linie in Verkehrsfarben, eigene Position, Ansicht folgt der Fahrtrichtung
- Ankunftszeit jede Minute neu, für genau diese Strecke (TomTom mit allen Routenpunkten)
- Abweichung: Warnung, Weg zurück auf die Route (nur kürzestes Stück bis zum nächsten Routenpunkt, keine neue Route)
- Optional Sprachansagen über die Android-Sprachausgabe, Abbiege-Anweisungen von TomTom
- Optional Hinweis, wenn eine gespeicherte Alternative gerade deutlich schneller ist
- Bildschirm bleibt an, große Schrift, keine Bedienung während der Fahrt nötig
- Umgesetzt als **„Weasel“** (Ordner `weasel/`): schlanke Java-Hülle (GPS, Sprachausgabe, Bildschirm an, Speicher) mit Webansicht; Karte und Fahrlogik in `app/src/main/assets/weasel.js` (Leaflet, TomTom direkt vom Handy)
- Bauen: `weasel/bauen.sh` → `weasel/Weasel.apk` (nutzt SDK, JDK 17 und Gradle aus der Unity-Installation)
- Routen holen: PC-Tool mit `python3 server.py --lan` starten, im Handy die angezeigte Adresse eintragen. Der TomTom-Schlüssel kommt dabei mit aufs Handy.
- Logo: gerissener Wieselkopf im Comic-Stil (`weasel/logo.svg`)
- **Planen auch in der App:** Der Planer aus `web/` wird beim Bauen nach `assets/planer/` kopiert (eine Codebasis). `web/plattform.js` ersetzt in der App den PC-Server: Routing/Suche direkt bei TomTom, Speichern im Handy. Bedienung per Finger (Linie ziehen, Liste sortieren, Doppeltipp entfernt Formpunkt).
- TomTom-Schlüssel kann in Weasel direkt eingetragen werden – dann geht alles ohne PC. „Routen vom PC holen“ führt zusammen (PC ersetzt gleiche Routen, Handy-eigene bleiben).
- Home-Screen: Suche nach freiem Ziel, sortierbare Routen, Favoriten (Import vom PC zusammen mit Routen). Freie Fahrt zu einem Ziel rechnet beim Verlassen neu, geplante Routen nie.
- Seiten: Home liegt links, Karte und Planer schieben sich von rechts herein. Karte/Planer: ‹ zurück; Home: › neben dem Logo zurück zur laufenden Fahrt (lang drücken beendet sie). Android-Zurück-Taste: Karte/Planer → Home.
- Home-Kacheln (orange): antippen = losfahren, lang drücken = löschen, ≡ ziehen = live umsortieren, ✎ = bearbeiten. Unter dem Namen die aktuelle Fahrzeit (Routen wie geplant, Favoriten ab GPS-Position), alle 2 min neu, solange Home offen ist.
- Finger-Bedienung im Planer: Linie oder Ankerpunkt 1 s halten (Ring-Effekt, Vibration), dann ziehen; Doppeltipp entfernt Ankerpunkt. Maus am PC: sofort ziehen.
- Alle Oberflächen-Texte und Ansagen auf Englisch.
- Abgleich Handy ↔ PC („Sync with PC“): zuerst Richtung wählen – PC → Phone bzw. Phone → PC ersetzt die andere Seite komplett ohne Rückfrage; „Merge both“: gleiche ID → neuere Fassung (`geaendert`) gewinnt, Neues wandert hinüber, Gelöschtes wird über `daten/geloescht.json` entfernt. Handy schreibt per POST (keine CORS-Vorabanfrage). Der PC-Planer holt vor jedem Speichern den aktuellen Stand.
- Gespeicherte Routen ändern sich nie stillschweigend: „Save“ im Planer fragt bei geänderter Route (Update / Save as new / Cancel); Anker in der Navigation und ungespeicherte Planer-Änderungen gelten nur für die laufende Fahrt, am Fahrtende fragt Weasel (Update / Save as new / Discard).
- Rückweg zur Route mit voller Führung (Pfeile, Ansagen), Ziel ~150 m vor der Stelle, an der die Route verlassen wurde. Neuberechnung, wenn auch der Rückweg verlassen wird.
- „Select on map“: Straße und Hausnummer per Reverse-Geocoding (TomTom, ohne Schlüssel OpenStreetMap).
- PC-App: `python3 baue-appimage.py` → `weasel/Weasel-x86_64.AppImage` (neben der APK). Daten in `~/.local/share/weasel`, Dienst `weasel.service` (systemd-Benutzerdienst, `--server --lan`).
- PC-Home-Screen (`web/home.js`): Routen und Favoriten mit aktueller Fahrzeit, Suche mit ☆, Klick = im Planer öffnen bzw. Route dorthin planen, Rechtsklick = Menü, ≡ ziehen = umsortieren, ‹/› zwischen Home und Planer.
- PC-Firewall (ufw) muss Port 8765 fürs Heimnetz freigeben, sonst erreicht das Handy den PC nicht.

## Festnagel-Algorithmus (Stufe 2)

Eingabe: gezeichnete Route R (Linienzug) und Anker = Start, Wegpunkte, Ziel.

1. Zwischen je zwei aufeinanderfolgenden Ankern die **schnellste Route ohne Vorgaben** abfragen, einmal mit und einmal ohne Verkehr. Das dient als Ersatz für das, was Google tun würde.
2. Mit R vergleichen und die erste Stelle suchen, an der die Abfrage von R abweicht.
3. Dort einen Festnagel-Punkt auf R setzen, **50–100 m nach der Abzweigung, mitten auf dem Straßenstück**, nicht auf der Kreuzung.
4. Wiederholen, bis alles deckungsgleich ist oder 9 Punkte erreicht sind. Die Wegpunkte zählen mit.
5. Ergebnis ist nur eine Schätzung, weil TomTom ≠ Google. **Endkontrolle:** Link im Browser öffnen, Google zeigt dort dieselbe Route wie in der App.

## Google-Link-Format

```
https://www.google.com/maps/dir/?api=1
  &origin=LAT,LNG
  &destination=LAT,LNG
  &waypoints=LAT,LNG|LAT,LNG|...      (max. 9)
  &travelmode=driving
```

## Technik

- **Server:** Python 3, nur Standardbibliothek. Liefert die Webseite aus, speichert Daten, hält den API-Schlüssel und führt später die Messung aus.
- **Oberfläche:** HTML/JS, Leaflet für die Karte, kein Build-Schritt
- **Dienste:** TomTom (kostenloses Entwicklerkonto) für Verkehrskacheln, Routing mit Vorgaben (`supportingPoints`), Fahrzeit mit Verkehr und Adresssuche. Kartenhintergrund: OpenStreetMap.
- **Daten:** `daten/favoriten.json`, `daten/routen.json`, später `daten/messungen.csv`
- **Schlüssel:** `config.json` mit `{"tomtom_key": "..."}`, wird nicht weitergegeben
- **Start:** `python3 server.py`, dann http://localhost:8765 öffnen
- **Ohne Schlüssel:** Notbetrieb mit OSRM (Routing) und Nominatim (Suche), ohne Verkehr

## Ordner

```
/home/eisen/Projekte/routenplaner/
  PLAN.md
  server.py
  config.json        (TomTom-Schlüssel, selbst anlegen)
  web/               (index.html, app.js, style.css)
  daten/             (Favoriten, Routen, Messungen)
```

## Offene Punkte

- [ ] TomTom-Entwicklerkonto anlegen, Schlüssel in `config.json`
- [ ] Koordinaten: Zuhause, Durchfahrtspunkt, Schule (über die Favoriten selbst eintragen)
- [ ] Auf dem Handy testen: läuft die Navigation nach einem Zwischenziel von selbst weiter?

## Runde 27 (2026-11-25): Fahrkarte umgebaut
- Neigungsregler unten links (29–80°, 29° = 2D, rastet bei 60° ein, ohne Gradzahl, Bahn blendet nach 2,5 s aus); 3D/2D-Knopf und Neigung in den Settings entfallen.
- Hell/Dunkel-Knopf (nur manuell, zeigt das Umschaltziel: Mond im hellen, Sonne im dunklen Modus); TomTom-Stil basic_street-dark + flow_relative-dark.
- Kein Tipp-Menü mehr auf der Fahrkarte; Nadel-Knopf schaltet Zielen scharf: Finger auf die Karte, Nadel 80 px über dem Finger + Info daneben, loslassen → Anchor / Destination. Anker-Ziehen nutzt dieselbe Zielanzeige.
- Zurück-Knopf immer oben links (Fahrkarte, Punktwahl, Planer in App und PC); Vorwärts oben rechts.
- Gesten: Kamera pausiert, solange ein Finger auf der Karte liegt (jumpTo hatte Gesten abgebrochen); Zoomen mit zwei Fingern folgt weiter.
- Pfeil rollt auf der Routenlinie (keine seitliche Unruhe), Marker mit subpixelPositioning.
- Feste Route: abseits der Route losgefahren bzw. kurz nach dem Start abgebogen → Anschluss ab der aktuellen Position (`F.anschluss`), die Route selbst bleibt.
- Anker ziehen in der Fahrt: Live-Vorschau des Umwegs (max. 2 Anfragen/s) mit +min/+km.
- Planer: Routen-Dropdown und „New“ ausgeblendet, „Current location“ (Fadenkreuz) im Eingabe-Dropdown, Select on map mit Zurück statt Cancel; Tipp-Kästchen ohne „Show“, großes X.
- PC-Home: Symbole Link kopieren (Google Maps) / Bearbeiten / Löschen auf jeder Kachel.

## Runde 29 (2026-11-25): Fahrkarte unten neu geordnet
- Unten: ‹ und Nadel links, Zeitkasten mittig (Text zentriert, Tipp = hell/dunkel, eigener Knopf entfällt), Zentrieren mittig darüber, ✎ und Neigung rechts. Zweiter Tipp auf Neigung schließt die Bahn.
- Nadel-Knopf: Nadel 40 px über dem Finger, schaltet von 2D auf 3D (60°). Anker-Ziehen bleibt bei 80 px.
- Planer am Handy: beim Ziehen von Linie/Punkten Nadel 80 px über dem Finger, Etikett daneben, gezogen wird die Nadelspitze.
- „Current location“ zeigt laufende Punkte im Feld, bis das GPS antwortet.

## Runde 33 (2026-11-26): Feste Routen
- Ursache der „wandernden“ Routen: gespeichert waren nur Punkte, TomTom wählte die Straßen dazwischen bei jeder Berechnung neu (Verkehr/Uhrzeit).
- Jetzt trägt jede Route `linie` = Abschnitte [[lat, lng], …] zwischen je zwei Punkten. Ein Abschnitt wird einmal berechnet und bleibt fest; neu gerechnet wird nur ein Abschnitt, dessen Endpunkte sich ändern (Planer: `legCache`/`holeLegs`, Fahrt: `sichereLinie`).
- Zeit, Verkehr und Anweisungen kommen aus der TomTom-Rekonstruktion (POST calculateRoute mit `supportingPoints`, minDeviationDistance/Time=0): Server `/api/route {linie}`, App `tomtom(null, …, {linie})`. Auch ETA (Rest der Linie) und Kachel-Fahrzeiten.
- Ältere Routen ohne Linie werden beim ersten Öffnen/Fahren ohne Verkehr festgeschrieben; die 8 vorhandenen am PC per Skript (Sicherung daten/routen.json.vor-festen-linien).
- Abseits losgefahren: Rückweg zum nächstgelegenen Stück der festen Linie (der „Anschluss“ aus Runde 27 ist wieder raus).
- Fahrkarte: abgefahrene Strecke wird ausgeblendet (line-gradient), Anker-Ziehen sieht aus wie im Planer (blauer Ring, blau gestrichelte Vorschau), im Dunkelmodus helle Knöpfe, Zentrier-Knopf mit Wellen beim Erscheinen.
- AppImage: gebaut wird weiter nach weasel/; der Nutzer kopiert es selbst nach ~/AppImages/weasel.appimage (dort starten Dienst und Startmenü).

## Runde 34 (2026-11-27): Fahrkarte – voraus, Avoid street, Zeitmessung
- Pfeil bis 20 m voraus auf der Linie (`VOR_M`, skaliert mit Tempo: ab ~30 km/h voll, im Stand 0); Abbiege-Entfernung −10 m (`ABBIEGEN_MINUS_M`, Anzeige und Ansage).
- Abgefahrene Strecke blieb stehen, wenn die Position schon vor der Route bekannt war: `bild()` verlor am Ende des Gleitens `off`/`linie`. Behoben; Anteil jetzt in Mercator (`kumM`, `anteilAuf`).
- Dunkle Karte: `setSky` dunkelblau + Hintergrund von `#karte.dunkel`.
- „Avoid street“: Liste `meiden` ({id, name, lat, lng, geaendert}; App-Speicher bzw. daten/meiden.json, im Sync, Löschen über `geloescht`). Jede FREIE Berechnung schickt bis zu 10 Rechtecke (±12 m) als `avoidAreas` (App `tomtom()`, plattform.js, server.py `meide_rechtecke`); bei HTTP 400 ohne Sperren. Feste Linien bleiben. Marke = rotes Sperrzeichen, Tipp darauf hebt auf. Pin-Kasten (Fahrkarte) und Tipp-Menü (Planer).
- Zeitmessung: ▶/❚❚ rechts im Abbiegebalken (nur gespeicherte Routen), Kasten `#statistik` darunter (Minuten, Abweichung zur beim Start gezeigten Zeit, Zeilen je halbe Stunde, „Apply to route“, ⌃ / nach oben wischen). `messung` und `fahrzeiten` ({routeId: {'07:30': [s, …]}}) nur im App-Speicher, nicht im Sync. Gespeichert wird echte Zeit − TomTom-Vorhersage; angezeigt wird TomTom + Mittelwert, nur in der passenden halben Stunde (Home-Kachel: jetzt; Fahrt: Fahrtbeginn, anteilig zum Rest).
- Pin-Kasten: in jede Richtung wegwischbar (`wegWischbar`), X entfällt.
- Automatischer Zoom nach Tempo (`ZOOM_STUFEN`, `zoomWunsch`/`zoomJetzt`): 17,6 bis 30 km/h → 15,5 bei 120 km/h, vor dem Abbiegen (ab 300 m) wieder heran, 2D 1,5 Stufen weiter weg; eigener Zwei-Finger-Zoom bleibt als `F.zoomVersatz`, Zentrieren setzt ihn zurück.
- Telefon hängt nur per MTP am PC, USB-Debugging ist aus: APK lässt sich per `kioclient copy` in Download legen (Überschreiben geht nicht), installieren und syncen muss der Nutzer am Telefon.

## Runde 35 (2026-11-27) – Planen auf der Vollbildkarte (nur Handy-App, noch NICHT gebaut)
Ziel: den Edit-Screen (Planer) schrittweise ersetzen; die PC-App bleibt außen vor.
- Home: Routen (grünes Y) und Favoriten (dunklere Kachel, gelber Stern) als eine Liste ohne Überschriften;
  im Suchkasten rechts „+“ (zur Karte, Nadel scharf, Suchkasten kommt mit) und „P“ (nur wenn Parkplatz gesetzt).
  Der Planer ist nur noch über Settings → „Open the route editor“, Lang-Druck → Edit und ✎ erreichbar.
- Karte ohne Route: „leere Fahrt“ (`F.route.leer`). `planAn` = Suchkasten oben auf der Karte.
- Pin-Kasten, immer zwei nebeneinander: Start, Destination, Avoid, Parking, Favorite (+ Anchor, wenn es eine Linie gibt).
  Destination = freie Fahrt ab Position (nicht gespeichert). Start = feste, ungespeicherte Route (`!id && !frei`);
  dann Namensfeld (✓ speichert, ✕ blendet aus). Bei einer GESPEICHERTEN Route beginnen Start/Destination eine neue,
  die gespeicherte bleibt unverändert (wie im Planer).
- Gespeicherte Route: Anker werden nach der Berechnung im Hintergrund gespeichert (`speichereAenderung`), keine Frage mehr.
- Avoid gilt für alle festen Routen: `umfahreMeiden()` rechnet betroffene Abschnitte einmal neu (beim Setzen, nach Sync,
  beim Start). Nicht umfahrbare Abschnitte merkt `meidenFest`. Sperre löschen stellt die alte Strecke nicht wieder her.
- Parkplatz: `parken` (eine Marke, nur im App-Speicher, nicht im Sync).
- Statistik: Klammer unten im Abbiegebalken bzw. Balken nach unten wischen; Pause fährt sie weiter automatisch aus.
- Neigungsknopf: Tipp = 2D ↔ 3D, Ziehen = Regler. 2D ist nicht mehr eingenordet, sondern Straße nach vorn.
- Nadelspitze überall 70 px über dem Berührpunkt (`ZIEL_HOCH`).
- Bilder: `weasel/vorschau/60…68`.

## Runde 36 (2026-11-27) – Bearbeiten komplett auf der Karte (gebaut)
- Planer ist aus der App heraus nicht mehr erreichbar (Knopf entfernt; Home → Edit und ✎ führen auf die Karte).
- Ziehen ohne Wartezeit (`starteZug`): blaue Linie = Anker hinzufügen, weißer Punkt = Anker verschieben (Tipp = löschen fragen),
  Buchstaben (A Start, Stopps, Ziel) verschieben, P und Favoriten-Stern verschieben. Ringe + Nadel über dem Finger.
- „Stop“ im Pin-Kasten = echte Zwischenstation (eigener Buchstabe). Pin-Kasten zeigt Vorhersage („Via this point: +2 min“ /
  „From here: 12 min“).
- Kein Hintergrund-Speichern mehr: Änderungen an gespeicherter Route → ✓ wird grün → Blatt „Save“ (überschreibt) /
  „Save new“ (alter Name + " new", bzw. der eingetippte neue Name). Ohne ✓ fragt Weasel wie früher am Ende der Fahrt.
- Start/Destination ändern die gespeicherte Route nur im Planungsmodus (✎ / Home → Edit); beim normalen Fahren
  beginnt Destination weiter eine freie Fahrt.
- Favorit bearbeiten auf der Karte (`favEdit`): Stern ziehen oder Nadel → „Move favorite here“, Name im Namensfeld, ✓.
- „then“-Symbol im Abbiegebalken entfernt. Auswahl-Nadel magenta. Bausteine werden beim ersten Bearbeiten aufgelöst.
- Bilder: `weasel/vorschau/70…76`.

## Runde 37 (2026-11-27) – gebaut
- Ziehen wieder erst nach 1 s Halten (Linie und alle Punkte); Bewegung vorher = Karte schieben, zweiter Finger bricht immer ab.
- Neigungsknopf: Drücken öffnet den Regler, Tipp schaltet zusätzlich 2D ↔ 3D. Fahrt vom Home-Screen startet immer in 3D (`fahrModus`).
- Home: Karten-Knopf (immer da; ohne Route leere Karte + Suchkasten, Nadel nicht scharf). „+“ beginnt immer bei null.
  Karte: Haus-Knopf statt ‹. Stift wird im Planungsmodus zum grünen Auto, sobald Start und Ziel stehen (losfahren ohne Abfrage).
- Nach „Start“ ist die Nadel scharf (Ziel wählen). Pin-Kasten ohne Wegwischen (Tipp daneben schließt).
- Suchkasten schlägt Favoriten vor (Karte: schon beim Antippen; Home: sobald getippt wird).

## Runde 38 (2026-11-27) – gebaut
- Eine Abfrage für alle Fälle (`fragSpeichern`): „Save“ / „Save new“ / „Don't save“ – bei ✓ im Planungsmodus, bei Ankunft,
  beim Wechsel auf Home (`nachHause`) und beim Beenden der Fahrt. Nach einer Antwort wird nicht noch einmal gefragt
  (auch nicht beim Start einer anderen Route). Tipp neben das Blatt = keine Antwort, es wird später wieder gefragt.
- „Don't save“ im Planungsmodus stellt die gespeicherte Fassung wieder her; sonst läuft die Fahrt mit der geänderten Strecke weiter.

## Runde 39 (2026-11-27) – gebaut
- Leere Karte, zuerst „Destination“: Ziel wird nur gemerkt (Marke B, `F.route.ziel` an der leeren Route), Hinweis, grünes Auto
  frei (= freie Fahrt ab Position). Danach „Start“ → komplette geplante Route. Vorher startete sofort eine freie Fahrt,
  die ohne GPS nur „Waiting for GPS“ zeigte.
- Nadelmodus: zweiter Finger bricht das Zielen ab (`zielBricht`), Zoomen/Drehen bleibt möglich, Nadel bleibt scharf.

## Runde 40 (2026-11-27) – gebaut
- App-Neustart löscht die gemerkte Fahrt (`aktiveFahrt`, `messung`): das Kartensymbol öffnet dann eine leere Karte.
- Haus-Knopf bei geänderter Route: erst die Abfrage auf der Karte, Seitenwechsel danach; Tipp daneben = auf der Karte bleiben.

## Runde 41 (2026-11-27) – gebaut
- Freie Fahrt ohne GPS: das Ziel steht sofort als B auf der Karte (Karte dort zentriert), die Strecke folgt, sobald GPS da ist.

## Runde 42 (2026-11-27) – gebaut
- Pin-Kasten bleibt nach einer Größenänderung des Bildes (Tastatur klappt zu) an seiner Nadel (`Z.neuLegen`); vorher blieb er oben über dem Suchkasten stehen.

## Runde 43 (2026-11-27) – gebaut
- Grünes Auto poppt beim Erscheinen kurz auf und sendet Kreise. Statusmeldungen brechen um statt abgeschnitten zu werden.
- Haus-Knopf bei neuer, ungespeicherter Route mit eigenem Start: „Save this route?“ (Save / Don't save, einmal pro Route).
  Freie Fahrten ab der aktuellen Position werden nie zum Speichern angeboten.
- Kurzer Tipp auf Start/Ziel/Stopp fragt nach dem Löschen (`loescheEnde`): mit Stopps rückt der nächste nach; ohne Stopps bleibt
  bei ungespeicherter Route nur der andere Punkt stehen; eine gespeicherte Route ohne Stopps behält Start und Ziel (verschieben).

## Runde 44 (2026-11-27) – gebaut
- P-Knopf auch im Suchkasten auf der Karte (zentriert flach auf den Parkplatz).
- 1 s auf eine freie Kartenstelle drücken (nicht Route, nicht Marke) = Nadel scharf und zielt sofort (`starteZielen`); Wischen oder zweiter Finger bricht ab.

## Runde 45 (2026-11-28) – gebaut
- Einstellung „Only driving-related places on map“ (`einst.nurFahrorte`, Standard an): beim Fahren zeigt die Karte nur Orte der
  TomTom-Gruppen driving, parking, transport, healthcare (`zeigeOrte`, Filter auf den Ebenen mit source-layer `poi`).
  Im Planungsmodus bleiben alle Orte sichtbar. Checkboxen der Settings sind jetzt Schiebeschalter.

## Runde 46 (2026-11-28) – gebaut
- Nadel bzw. Finger näher als 70 px am Bildrand (oben: unter den Kästen): die Karte schiebt sich von selbst weiter, je näher desto schneller. Gilt beim Zielen mit der Nadel und beim Ziehen von Linie/Punkten (`schub` in `zielAnzeige`).

## Runde 47 (28.11.2026)
- Linie begann in 3D erst ~100 m vor dem Auto: Ursache war das Ausblenden der gefahrenen Strecke per `line-gradient` (ganze Kachelstücke verschwanden). Jetzt wird die Linie an der eigenen Position abgeschnitten (`maleAbgefahren` → `restLinie`, höchstens ~6-mal/s, ab 2 m Änderung); `lineMetrics` entfällt.
- Tipp auf den Neigungsknopf: Überblick (`zeigeUebersicht`) – flach, aktuelle Drehung bleibt, Zoom so, dass die restliche Strecke knapp ins Bild passt; Folgen aus, Zentrier-Knopf da. Zweiter Tipp: zurück zu 3D und (falls vorher gefolgt) wieder folgen.
- `#routeedit`: Lupe ohne Strecke, Stift mit Strecke; grünes Auto entfällt. Stift aus bei stehender Strecke = Fahrmodus (wie vorher das Auto). Ziel zuerst auf leerer Karte = sofort freie Strecke ab der eigenen Position (Planung bleibt offen, Start kann noch gesetzt werden).
- Home: Routen und Favoriten in einer frei mischbaren Liste (`zeigeKacheln`, `homeFolge`, Speicher `reihenfolge` mit Schlüsseln `r:<id>`/`f:<id>`).
- „+“ auf Home ist grün und verwirft immer die geladene Karte (auch Namensfeld und Suchtext).

## Runde 48 (28.11.2026)
- Suchleiste auf der Karte (`#kartensuche`) ist wegwischbar: links, rechts oder nach oben. Schließt die Planung, Karte bleibt stehen (kein Wechsel in den Fahrmodus); Lupe/Stift holt sie zurück. In der Trefferliste zählt nur seitliches Wischen.

## Runde 49 (01.12.2026)
- Avoid-Marke: rotes Rund mit weißem „!“ (auch im Pin-Kasten-Knopf). Beim Setzen fragt die App nach einer kurzen Meldung (max. 60 Zeichen), die neben der Marke steht; Abbrechen = keine Sperre. Feld `text` in `meiden`.
- Suchfeld (Home und Karte) mit drei Reitern: Haus = TomTom-Suche (Standard), Uhr = letzte 100 Ziele (`verlauf`, `merkeZiel` in `fahreZu`/`setzeZiel`, gleiche Stelle ~30 m rückt nach vorn) mit Favoriten-Stern, Stern = Favoriten. Text filtert Uhr/Stern. Liste schließt bei Tipp außerhalb.
- Einträge schlanker: eine durchgehende Liste mit dünnen Trennlinien statt Einzelkästen.

## Runde 50 (01.12.2026)
- `#routeedit` zeigt immer die Lupe (Verhalten unverändert).
- Ziel-Marke B und Zielpunkt orange (#ff8c00).
- Avoid als Strecke: `strassenStueck(ort, laenge)` folgt den Straßen-Kacheln (`vectorTiles`/`roads`, ohne Fuß-/Radwege) ab dem Punkt je halbe Länge in beide Richtungen (geradeaus, gleicher Name bevorzugt, max. 60° Knick). Standard 100 m (50 + 50), Zeichen in der Mitte, Linie gelb halbdurchsichtig (Ebene `meiden`). 1 s halten + ziehen: Abstand Finger–Mitte = halbe Länge (20 m … 2 km, beide Enden gleich); kurz tippen = Löschen. Felder `strecke`, `laenge`; alte Punkt-Sperren bekommen ihre Strecke beim nächsten `idle` der Karte.
- Routing: `rechteckeVon(m)` zerlegt die Strecke in schmale achsparallele Rechtecke (±12 m), `meideRechtecke` nimmt die 10 der Fahrt nächsten; `legTrifft` prüft Schnitt mit den Rechtecken. Nach jeder Änderung `meidenGeaendert()` (meidenFest geleert, Routen neu geprüft).

## Runde 51 (01.12.2026)
- Ziehen der Linie schlug Wege über gesperrte Strecken vor: TomTom nimmt nur 10 Sperr-Rechtecke, und die Auswahl (nach Abstand zur Mitte der Punkte) ließ die betroffene Sperre weg. Jetzt: Rechtecke nach Abstand zur geplanten Strecke sortiert; fährt das Ergebnis durch ein nicht mitgeschicktes Rechteck, kommt es dazu und es wird neu gerechnet (max. 3 Runden). Rechtecke, in denen ein Anfragepunkt liegt, fallen weg statt die ganze Anfrage (400) ohne Sperren zu rechnen.

## Runde 52 (01.12.2026)
- Befund (Screenshot 08:32, Querung trotz „Kein Überqueren“): TomTom behandelt `avoidAreas` als „wenn möglich“. Ist Start, Anker oder Ziel nur durch eine Sperre erreichbar, verwirft TomTom ALLE Sperren der Anfrage und rechnet ganz normal (getestet: Box ±60 m wird umfahren, ±80 m sperrt alle Zugänge zum Ziel → Route fährt durch).
- `tomtom()`: läuft das Ergebnis durch ein mitgeschicktes Rechteck, fallen die Rechtecke nahe an Start/Anker/Ziel weg (60, 150, 300 m) und es wird neu gerechnet, damit wenigstens die übrigen Sperren gelten.
- `uebernehmeGrundroute`: läuft die Strecke trotzdem durch eine Sperre, Meldung „No way around … – the route passes through“.
- Nachtrag Runde 52: TomTom lehnt mehr als 10 Rechtecke ab (400 „Too many avoid area rectangles“). Lange Sperren lagen daher nur teilweise in der Anfrage → Route querte an einer nicht mitgeschickten Stelle (Screenshot 09:24, „Kein Überqueren“). Neu: `sperrPlan` verteilt die 10 Rechtecke auf die Sperren (nach Abstand zur Strecke; jede Sperre erst 1, Rest an die längsten Teile; lange Sperren also gröber = größerer Umweg). Rund um Start/Anker/Ziel bleibt die Sperre ausgespart (0/60/150/300 m, Stufe steigt, wenn TomTom verwirft). Fährt das Ergebnis durch eine nicht mitgeschickte Sperre, kommt sie nach vorn. Test: 760-m-Sperre quer → 1,50 km Umweg statt 0,82 km durch. Warnung nur, wenn die Route mehr als 80 m von Start/Anker/Ziel entfernt durch eine Sperre fährt.

## Runde 53 (02.12.)

- **Zentrieren aus dem Überblick:** Tipp auf den Neigungsknopf zeigt die ganze Strecke flach; der Zentrier-Knopf stellt
  von dort jetzt auch die Neigung von vorher wieder her (bisher blieb die Karte in 2D).
- **Home:** neu angelegte Routen und Favoriten kommen in der Liste nach oben (`homeFolge` merkt die Reihenfolge sofort).
- **Infokasten mit Stopps:** zwei Spalten – links weiß das Ziel (Ankunft fett, Dauer, km), rechts blau der nächste
  Zwischenstopp. Die Stopp-Werte sind der Anteil der Reststrecke bis zum Stopp (keine eigene TomTom-Abfrage).
  Ohne Stopp bleibt der Kasten wie bisher.
- **Nadel-Knopf entfällt** (auch das „+“ in der Suchleiste der Karte). Unten: Home, Lupe | Infokasten | Neigung.
  Eine Nadel gibt es nur noch durch 1 s Druck auf die Karte; es gibt keinen „scharfen“ Zustand mehr von außen.

## Runde 54 (02.12.)

- **PC-App aufgegeben:** web/, server.py, baue-appimage.py, appimage/, beide AppImages, weasel.service, Desktop-Eintrag
  in den Papierkorb (gio trash). In der App: Sync, PC-Adresse, Planer (assets/planer), Leaflet, alte Favoriten-Seite raus;
  bauen.sh kopiert nichts mehr. Übrig auf dem PC: config.json/daten/ hier und ~/.local/share/weasel (Schlüssel, alte Daten).
- **Einstellungen:** ohne PC-Adresse, Sync und Turn-by-turn-Schalter (Kacheln immer an). Neu: Info-Knopf „i“ im
  Schlüsselfeld (Kurzanleitung + Link my.tomtom.com – das alte Developer-Portal gibt es seit 15.09.2026 nicht mehr),
  Sprachwahl English/Deutsch/Română.
- **Sprache:** sprache.js übersetzt alles, was der Code (weiter auf Englisch) in die Seite schreibt (MutationObserver),
  dazu alert/confirm/prompt und eigene Ansagen (`ue()`); Eigennamen in Elementen mit translate="no". TomTom-Abbiegetexte,
  Suche und Adressen in der Sprache (de-DE/ro-RO), Dezimalkomma, Android-Stimme und OK/Abbrechen folgen.
- **Home:** keine „… saved“-Meldungen mehr unten.
- **Namensschilder** an Start/Stopp/Ziel/Favorit: weiß, Rahmen und Schrift in der Markenfarbe (gelber Stern: dunkleres Gold
  für die Schrift). „Map point …“ und „Dropped pin“ zählen nicht als Name.
- **Nur fahrrelevante Orte:** Filter enger – driving, parking, Bahnhöfe/Flughafen, Krankenhäuser. Praxen, Apotheken,
  Bus-/Tram-Halte und Taxistände fielen bisher durch (Gruppen healthcare/transport) und tauchten nah und geneigt auf.

## Runde 55 (02.12.)

- **Umbenennen auf Home:** Kachel lang drücken → „Rename“ (Routen und Favoriten); doppelte Routennamen werden abgelehnt,
  läuft die Route gerade, zieht der Name in der Fahrt mit.
- Alte PC-Daten (config.json, daten/, ~/.local/share/weasel) gelöscht – der TomTom-Schlüssel steht nur noch in der App.
- „Avoid“ heißt auf Deutsch „Vermeiden“ (vorher „Meiden“/„gesperrt“).

## Runde 56 (02.12.)

- **Infokasten kompakt wie früher:** Ankunft, Dauer · km, darunter „+x min traffic“. Unten: ⌂ Lupe | Kasten | Neigung ☾/☀.
- **Tipp auf den Kasten:** klappt über die volle Breite auf, die Knöpfe weichen seitlich aus. Tabelle: zuerst das Ziel
  (weiß), dann alle Stopps voraus (blau), je Buchstabe + Name, Ankunft, Dauer, km und „+x min“, wenn Stau davor liegt.
  Zu viele Spalten: die rechte blendet aus, „›“, seitlich wischen. Nach 5 s ohne Berührung oder bei erneutem Tipp wieder kompakt.
  Teilwerte: Fahrzeit ohne Stau anteilig nach Strecke + Stau der TomTom-Abschnitte davor (delayInSeconds).
- **Hell/dunkel** wieder als eigener Knopf: Mond auf der hellen, Sonne auf der dunklen Karte.
- Test ohne Schlüssel: TomTom im Browser nachgebaut (pw/r60.js).

## Runde 57 (03.12.2026)
- Rückkehr aus dem Hintergrund: Java meldet `weaselPause`/`weaselWieder` und das Alter jeder Messung. Danach werden veraltete und ungenaue Positionen ignoriert (höchstens 25 s). Das erste frische GPS-Signal setzt das Auto direkt auf die Linie: Suche über die ganze Linie mit Richtungsprüfung, ohne Gleiten, und 8 s lang kein „Off route“.
- Wieder auf der Route: Abseits wird über die ganze Linie gesucht (Gegenrichtung zählt 40 m schlechter). Zurück gilt sofort bei ≤ 25 m oder bei zweimal hintereinander ≤ 45 m in Fahrtrichtung.
- Tempolimit-Schild im Abbiegebalken: TomTom `sectionType=speedLimit` (`maxSpeedLimitInKmh`) bei Abfragen mit Anweisungen. Das Schild wird rot, wenn man mehr als 7 km/h zu schnell ist.
- Messungen: Wer später auf der Strecke startet, bekommt die Abweichung anteilig auf die ganze Strecke hochgerechnet (höchstens ×4). Der Slot ist die geschätzte Abfahrt am Startpunkt. Einträge sind jetzt `{s, t, a}`, alte Zahlen gelten weiter.
- Home: aufklappbare Liste „Measured drive times“ (scrollbar) mit Löschen je Eintrag.

## Runde 58 (04.12.2026)
- Home nach links wischen öffnet die Karte (wie der Kartenknopf). Die Seite zieht beim Wischen etwas mit.
- Die Suchbox „Where to weasel?“ sitzt jetzt unter dem Abbiegebalken. Die Klammer ▾ im Balken ist immer da und öffnet die Suchbox. Läuft eine Messung, öffnet sie zusätzlich die Statistik. Nach unten wischen am Balken öffnet, nach oben wischen schließt. Die Klammer ⌃ in der Statistik schließt beide Boxen.
- Neuer Einstellungsschalter „Marker labels“ (DE „Marker-Beschriftungen“) (`einst.namen`) blendet Markernamen und Avoid-Notizen aus.
- Eine Messung gilt erst ab 300 m Strecke als „später gestartet“.

## Runde 59 (08.12.2026)
- Marken hinter der geneigten Kamera werden ausgeblendet (MapLibre spiegelte sie nach vorn, ein passierter Stopp „folgte“ dem Auto). Passierte Stopps und Anker verschwinden von der Karte; bei festen Routen sind sie im Planungsmodus wieder da.
- Freie Fahrt: Erreichte Stopps fallen bei einer Neuberechnung weg. Wer höchstens 60 m am nächsten Stopp war und dann abweicht, wird nicht zurückgeführt.
- Route laden: ohne GPS nach 3 s ab der zuletzt bekannten Position (das erste Signal berichtigt), nach Netzfehlern neuer Versuch nach 2, 4, 8 und dann alle 20 s, Zeitlimit zuerst 10 s. Nur die jüngste Anfrage zählt.
- Einklappen: Tipp auf den Abbiegebalken (oder dort nach oben wischen) zieht alles ein, was heraushängt. An Suchbox und Statistik selbst fährt nur der jeweilige Kasten ein.
- „Off route“ ist ein kleiner Hinweis rechts neben dem Zentrierknopf.

## Runde 60 (08.12.2026)
- Blaue Linie blieb hinter dem Auto stehen: Nach einem freien Zwischenschritt (kurz neben der Linie, Netzortung, Neuberechnung) dauerte das Gleiten zurück länger als der GPS-Takt und wurde nie fertig, das Auto galt nie wieder als „auf der Linie“. Jetzt höchstens 450 ms, die Linie wird sofort abgeschnitten. Auch die orange Linie wird beim Fahren kürzer. Die Karte bekommt neue Liniendaten erst, wenn sie mit den letzten fertig ist (spätestens nach 1,5 s).
- Eingefrorenes Auto (Ursache nicht nachgestellt, drei Absicherungen): Java fordert GPS nach 10 s Stille neu an (danach seltener), Meldung „No GPS signal“ nach 8 s; bleibt die Bildfolge stehen, wird direkt gezeichnet und die Ansicht geweckt (`weckeAnzeige`); ein verlorenes „Finger weg“ blockiert die Kamera nicht mehr.
- Abbiegebalken ist der Griff: Tipp öffnet bzw. schließt alles, der Pfeil ist weg. Ohne Anweisung steht dort „Where to weasel?“. Unten im Balken die Straße, auf der man fährt (aus den Kartenkacheln, sonst aus der letzten Anweisung).
- Hell/dunkel und Zahnrad (Home → Einstellungen) sitzen in der Suchbox. Unten nur noch Home | Zeitkasten | Neigung. Im Zeitkasten links klein „Now“ mit Uhrzeit; ohne Werte klappt er nicht auf.
- „Nur fahrrelevante Orte“ gilt auch bei offener Suchbox. Gesetzte Symbole erscheinen beim Fahren in 3D erst ab 600 m.
- Suchlisten: Luftlinie ab hier, „on route“ bei höchstens 150 m neben der noch offenen Strecke.

## Runde 61 (09.12.2026)
- Uhrzeit im Zeitkasten größer (21 px) und mittig im linken Feld.
- Geänderte Route unter neuem Namen speichern: Die Frage bietet zuerst „Save new“ an (alte Route bleibt), „Overwrite“ überschreibt die alte unter ihrem bisherigen Namen. Eine laufende Zeitmessung zieht zur neuen Route um.
- Strecke unterwegs geändert und noch nicht als neue Route gespeichert: „Apply to route“ ist gesperrt, mit Hinweis – die Zeit zählt nicht für die alte Route.

## Runde 62 (11.12.2026)
- Freie Fahrt: TomTom bekommt die Fahrtrichtung (`vehicleHeading`) aus der letzten verlässlichen Messung (ab 2,5 m/s, Genauigkeit ≤ 20 m, höchstens 30 s alt), auch wenn sie vor dem Start der Fahrt gemessen wurde.
- Rückweg zur Route: nicht mehr stur 150 m hinter der Verlassstelle. Kandidaten alle 300 m auf der restlichen Route (bis 6 km, nicht über den nächsten Stopp hinaus), die drei nächsten werden gerechnet, es gewinnt Rückweg + Restroute (Ankunft gegen die Fahrtrichtung: +2 min). Bei jeder Neuberechnung neu gewählt.
- Ruhigere Richtung: GPS-Richtung zählt erst ab 2,5 m/s und Genauigkeit ≤ 20 m, sonst Richtung aus der Bewegung (≥ 15 m zwischen zwei Positionen), sonst bleibt die letzte. Kamera dreht höchstens 45°/s abseits der Linie (Wackler unter 8° ignoriert), 90°/s auf der Linie.
- Sprung auf ein anderes Stück der Linie (> 80 m vor, > 40 m zurück) erst nach 3 passenden Messungen.
- GPS-Mitschnitt (Einstellung „Record GPS log“, Standard an): Java schreibt jede rohe Messung nach Android/data/app.weasel/files/gps/JJJJ-MM-TT.csv, Dateien älter als 14 Tage werden gelöscht. Nur lokal, nie ins Repo.

## Runde 63 (12.12.2026)
- Zeitkasten flacher: Fahrdauer links in der Zeile der Ankunft, darunter nur km und Stau in einer Zeile.
- Namensfeld in der Suchbox entfällt. Neue Route (eigener Start und Ziel): sobald sie zum ersten Mal berechnet ist, eine Frage „Save this route?“ mit Namensfeld; „Don't save“ fragt auch beim Zurück nach Home nicht mehr (bleibt beim Neustart erhalten).
- Geänderte gespeicherte Route: Speichern-Symbol oben rechts unter der Suchbox. Tipp darauf (oder Home, Ankunft, Ende der Fahrt) öffnet den Speicherdialog mit Namensfeld: gleicher Name → „Save“ überschreibt, neuer Name → zuerst „Save new“ (alte bleibt), „Overwrite“ behält den alten Namen. Ein verschobener Favorit nutzt dasselbe Symbol.
- Blaue Linie ziehen setzt keinen Anker mehr: Nach dem Loslassen bleibt die gestrichelte Strecke stehen, die Pin-Box zeigt den Umweg hervorgehoben (+/− Zeit, km). „Anchor“ bzw. „Stop“ setzt den Punkt in genau diesem Abschnitt; Tipp daneben verwirft Box, Vorschau und Nadel.
- Pin-Box: „Stop“ violett (Parken bleibt blau). Neben der Adresse ein ↗-Knopf: Google-Suche nach Name + Adresse im Browser.
- Allgemeine Suche: Lupe in der Kartensuchleiste (oder Enter) sucht alle Treffer im Umkreis von 10 km (ohne GPS um die zuletzt bekannte Position, höchstens 100, nächste zuerst). Treffer als grüne Nadeln, die Karte zeigt sie unterhalb der offenen Liste. Tipp auf eine Nadel öffnet die Pin-Box. Die Nadeln bleiben beim Einklappen der Suchbox; ✕ im Suchfeld, „+“ oder das Ende der Fahrt räumen sie weg.

## Runde 64 (12.12.2026)
- Suchliste: bis 20 Treffer beim Tippen (vorher 6), rollt ohne sichtbaren Balken.
- Kartensuchleiste: Lupe direkt neben dem Feld, ✕ ganz rechts.
- Pin-Box schließt bei jedem Tipp außerhalb der Box (auch Suchleiste, Knöpfe, Zeitkasten).

## Runde 65 (12.12.2026)
- Route verschwand nach App-Wechsel: Android beendet die App im Hintergrund, beim Zurückkehren lud die Seite neu und löschte die aktive Fahrt (gewollt nur beim echten Neustart). Jetzt meldet Java ein Neuanlegen (`?wieder=1`, bei gespeichertem Zustand), die Seite holt die Fahrt zurück und öffnet wieder die Karte, wenn man dort war. Abgestürzter Seiten-Prozess (`onRenderProcessGone`) legt die Ansicht neu an statt die App zu beenden. Mehr Konfig-Änderungen (Dichte, Schrift, Tastatur …) führen nicht mehr zum Neuanlegen.

## Runde 66 (12.12.2026) – HERE als zweite Verkehrsquelle
- Einstellungen: Schalter „HERE traffic data“ und Feld für den HERE-Schlüssel mit Kurzanleitung (Anmeldung verlangt Kreditkarte oder PayPal, Nutzung bleibt im Gratiskontingent). Aus oder ohne Schlüssel: alles wie bisher nur mit TomTom.
- TomTom bleibt die Grundlage (Karte, Route, Ansagen). Abrufe nur auf der Karte: HERE-Verkehrsfluss alle 2 min, Störungen alle 5 min, je im Korridor der nächsten 15 km (Flexible Polyline, ausgedünnt). Neue Strecke: höchstens alle 30 s neu abrufen.
- Stau-Linie: HERE-Werte werden auf die Linie gelegt (≤ 15 m, gleiche Richtung, 10-m-Stücke). Nur HERE-Live-Werte (confidence ≥ 0,7) zählen: beide Stau → der stärkere; nur HERE deutlich (orange/rot) → Abschnitt verlängert bzw. neu; nur TomTom ab orange, HERE live frei → eine Stufe heller; gesperrt → dunkelrot. Gleiches Design, keine neuen Zahlen.
- Ankunftszeit: je Stück, wo HERE live misst, Mitte aus TomTom-Verzögerung und HERE-Verzögerung (HERE nur auf echten Stau-Stücken). Danach wie bisher die eigene Messkorrektur.
- Störungen (Sperrung, Unfall, Baustelle ab „major“, Gefahr) als Marken an der Route; Tipp zeigt die Beschreibung. Sperrung oder Unfall in den nächsten 2 km wird einmal angesagt.
- Routing: HERE-Sperrungen sind vorübergehende Sperrflächen (wie „Avoid“) für freie Fahrten, Rückweg und Vorschauen – nie für Strecken, die gespeichert werden. Feste Route: betroffene Abschnitte vor uns werden nur für diese Fahrt umgeleitet (Ansage einmal je Sperrung); gespeichert wird immer das Original, das zurückkommt, sobald die Sperrung weg ist.
- Freie Fahrt: TomTom liefert bis zu 2 Alternativen, die mit HERE bewertet werden; gewechselt wird nur bei mindestens 30 s Vorteil.
- HERE meldet sich, wenn es nichts liefern kann: Schalter an ohne Schlüssel → Hinweis; Schlüssel falsch → „HERE not reachable – check the HERE key“ (ein falscher Schlüssel kommt wegen fehlender CORS-Kopfzeile nur als Netzfehler an: zwei Fehlschläge hintereinander, während TomTom antwortet).
- Meldungen auf der Karte („Destination set“, „Route saved“ …) verschwinden nach 5 s (lange nach 8 s); nur andauernde Zustände (kein GPS, keine Verbindung, Warten, laufende Berechnung) bleiben stehen.
- Störungen kommen jetzt auch von TomTom (Incident Details v5, Rechteck um die nächsten 15 km, alle 5 min) – unabhängig vom HERE-Schalter. Grund: HERE kannte im Test vor Ort 0 Störungen, TomTom 14 (Sperrungen, Baustellen). Alle Baustellen an der Route (≤ 40 m) werden gezeigt, nicht nur große; HERE und TomTom doppelt (gleiche Art, ≤ 60 m) nur einmal. TomTom-Sperrungen gehen in dieselbe Umleitung wie HERE-Sperrungen.

## Runde 67 (12.12.2026)
- Symbole auf der Karte 30 % kleiner (Start/Stopp/Ziel, Anker, Favorit, Parken, Vermeiden, Störungen, grüne Suchnadeln). Greiffläche bleibt etwa gleich (äußerer Kasten bzw. unsichtbarer Rand). Eigene Positionsmarke und Zielnadel unverändert.

## Runde 68 (12.12.2026) – Störungen in Großstädten
- Route pendelte in Berlin zwischen zwei Verläufen (Test quer durch die Stadt: 112 Umleitungen in 60 s), die Warnsymbole sprangen mit. Ursache: Störungen werden nur im Korridor der aktuellen Linie abgefragt – nach der Umleitung lag die Sperrung außerhalb, galt als weg, das Original kam zurück, dort war sie wieder da. Jetzt merkt sich die Fahrt alle Störungen; eine gilt erst als weg, wenn ihre Stelle neu abgefragt wurde und sie fehlt, oder nach 20 min ohne Meldung. Fällt eine Quelle aus, bleibt ihr letzter Stand. Veraltete Antworten werden verworfen. Notbremse: mehr als 4 Umleitungen in einer Minute → 5 min die jetzige Linie behalten. Im Test: 4 Umleitungen in den ersten 7 s, dann Ruhe.
- Störungssymbole je nach Zoom: unter 11 keine (die Linie mit Staufarben und die Sperrungen der Verkehrsschicht reichen), 11–13 Sperrungen/Unfälle auf der Route, 13–14,5 Sperrungen/Unfälle überall plus Baustellen/Gefahren auf der Route, ab 14,5 alles. Nie zwei Symbole übereinander (≤ 28 px): auf der Route vor daneben, Sperrung vor Unfall vor Baustelle vor Gefahr. Berlin quer: 76 Störungen → 0 / 5 / 41 / 72 sichtbar.

## Runde 69 (12.12.2026)
- Suche: Mittelpunkt der Reihe nach 1. sichtbarer Kartenausschnitt (Karte offen), 2. aktuelle Position (GPS der letzten 2 min), 3. letzte bekannte Position. Gilt für die Suche beim Tippen und für die Umkreissuche (10 km um diesen Punkt).
- Störungssymbole und grüne Suchnadeln standen an der falschen Stelle und schwammen beim Zoomen: `position: relative` (Runde 67, für die Tippfläche) überschrieb MapLibres `position: absolute`, die Marken rutschten im Seitenfluss untereinander (Test: bis 530 px daneben, jetzt 1 px). Regel entfernt.
- Störungssymbol sitzt dort, wo die Störung die Route erreicht (erster Punkt ≤ 40 m an der Linie), sonst in der Mitte ihrer Strecke – nicht mehr an ihrem Anfang, der bei langen Sperrungen weit weg liegen kann.
- App-Zustand merken: Beim Öffnen kommt die App so wieder, wie man sie verlassen hat (Karte oder Start, Route, Planung), wenn sie vor weniger als 12 h zuletzt benutzt wurde – auch ohne `?wieder=1`. Grund: Xiaomi beendet Apps im Hintergrund ganz, das Öffnen sah dann wie ein Neustart aus und landete auf dem Startbildschirm. Zeitpunkt (`pauseZeit`) schreibt Java direkt in `onPause`, zusätzlich `weaselPause`. Nach 12 h beginnt sie leer auf dem Start. Laufende Zeitmessung nach mehr als 30 min Pause verworfen (sonst falsche Fahrzeit).

## Runde 70 (13.12.2026) – Themen unter der Suchbox
- Unter der Suchbox auf der Karte fünf Knöpfe zum Ein- und Ausschalten (gemerkt): Shops, Blitzer, Ladesäulen, Parkplätze, Straßenwetter.
- Shops (Supermarkt, kleiner Lebensmittelladen, Einkaufszentrum – die Oberkategorie „Einkaufen“ bringt vor allem Friseure und Möbel), Ladesäulen, Parkplätze: HERE-Ortssuche (browse) im sichtbaren Ausschnitt (Radius 0,8–5 km), ab Zoom 13. Neu abgefragt nur bei deutlich anderem Ausschnitt, höchstens alle 20 s je Thema. Tipp auf ein Symbol öffnet die Pin-Box.
- Straßenwetter: HERE Weather (aktuelle Beobachtung) auf der Route alle 10 km voraus (höchstens 6 Punkte, dazu das Ziel), ohne Route in der Kartenmitte; alle 15 min neu. Kleines Schild mit Symbol und Temperatur; Glättegefahr (≤ 2 °C und Regen/Schnee oder Luftfeuchte ≥ 92 %) hellblau. Tipp zeigt Beschreibung (in der App-Sprache von HERE).
- Blitzer: HERE hat sie im Gratisplan nicht (Map Attributes antwortet mit 429, Safety Cameras ist ein Bezahlprodukt). Ersatz: OpenStreetMap über Overpass (highway=speed_camera), ab Zoom 11. Unsicher: overpass-api.de hat die Adresse des Entwicklungsrechners dauerhaft gesperrt, ein zweiter öffentlicher Server antwortete 429 – Abdeckung in OSM ungeprüft. Kommt nichts, sagt die App es einmal.
- Alle Symbole (Störungen und Themen) teilen eine Ausdünnung: nie zwei übereinander, Vorrang Wetter, Störungen, Blitzer, Parken, Laden, Shops. Symbole wandern beim Wechsel hell/dunkel mit auf die neue Karte (vorher verschwanden die Störungssymbole dabei).
- Tempolimits TomTom vs. HERE (HERE-Routenimport der TomTom-Linie, spans=speedLimit): Abdeckung beide 98–100 %, Übereinstimmung Wien 100 %, Berlin 95 %, Iași 83 % (TomTom 50, HERE 30 auf einigen Straßen). Umgestellt (Runde 71): `hereTempo(fahrt)` holt nach jeder neuen Grundroute die HERE-Limits für genau diese Linie (Spur ausgedünnt auf ≥10 m, höchstens ~4000 Punkte, m/s → km/h auf 5 gerundet, HERE-Meter auf unsere Gesamtlänge gestreckt). HERE hat Vorrang, TomTom füllt Lücken; ohne HERE-Schalter/Schlüssel oder bei Fehler bleibt TomTom. Vor Ort bestätigt: HERE liegt mit 30 richtig, wo TomTom noch 50 führt.

## Runde 72 – Blitzer raus, runde Knöpfe in die Themenzeile
- Blitzer-Thema entfernt (HERE im Gratisplan ohne Blitzer, Overpass nicht verlässlich); alte Einstellung `einst.themen.blitzer` wird beim Start gelöscht.
- Hell/Dunkel (`#hell`) und Einstellungen (`#zueinst`) sitzen jetzt rund rechts in `#themen` statt in der Suchzeile; das Suchfeld hat dafür die volle Breite. Themen-Handler nur noch für `#themen button[data-thema]`.

## Runde 73 – Shops-Knopf = Orte der TomTom-Karte, Schalter „Nur fahrrelevante Orte“ entfällt
- Shops fragt nicht mehr HERE ab: der Knopf schaltet die nicht fahrrelevanten Orte der TomTom-Karte (Läden, Lokale, Banken, Museen …) zu; fahrrelevante (Tanken/Laden/Werkstatt, Parken, Bahnhof/Flughafen, Krankenhaus) sind immer da. Alter Schalter aus → Shops an (einmalige Übernahme), `einst.nurFahrorte` gelöscht.
- Orte der TomTom-Karte sind antippbar (`karteHaken`, Klick ±14 px auf die POI-Ebenen) → Pin-Box wie bei Suchtreffern. Test: 18 von 18 sichtbaren Orten getroffen.
- Nachtrag: Shops zeigt beides – TomTom-Orte (alle Arten) und HERE-Läden (Supermarkt, Lebensmittel, Einkaufszentrum; ohne HERE-Schlüssel nur TomTom). HERE-Läden, die TomTom gerade sichtbar zeichnet (gleicher Name, ≤ 60 m), entfallen (`tomtomHatOrt`, nur gezeichnete TomTom-Orte zählen, Abgleich bei jedem `moveend`).

## Runde 74 – Tankstellen, Ladesäulen-Belegung, Umweg entlang der Route, Wetterwarnungen
- Knöpfe von links: Tankstellen (neu), Ladesäulen, Parken, Shops, Wetter, Hell/Dunkel, Einstellungen.
- Tanken/Laden: TomTom `nearbySearch` (Kategorie 7311/7309) im Ausschnitt + HERE browse (falls Schlüssel) + TomTom `searchAlongRoute` (max. 10 min Umweg, 20 Treffer, einmal je neuer Linie; Abfrage „gas station“/„charging station“ OHNE categorySet – mit Filter liefert TomTom bei Ladesäulen 0 – und lokal nach Kategorie gesiebt). `vereineOrte`: ≤ 50 m = derselbe Ort, Vorrang Route > TomTom > HERE. Getestet Wien: 0 Doppelte.
- Belegung live: TomTom `chargingAvailability` (ID aus `dataSources`, ~90 % der Treffer haben eine, auch in Iași), nur sichtbare, ≤ 10 je Kartenbewegung, 5 min Cache. Ring: hellgrün frei, rot belegt, grau gestört. Pin-Box-Name: „+N min Umweg“, „x von y frei“.
- TomTom-eigene Kartensymbole (fuel_station / charg*/electric* / Gruppe parking) aus, solange der jeweilige Knopf an ist.
- Wetter: `products=observation,alerts` (eine Abfrage). Warnungen gelten für einen Ort + Tagesviertel („night“ = Nacht nach dem Tag); gezeigt, wenn jetzt oder in 12 h. Schild mit oranger Kante und „!“, Antippen nennt den Text. Warnungen entlang der Route (`POST /v3/alerts`, GeoJSON-Flächen) wären zum Meiden geeignet, sind aber im Gratisplan gesperrt (403) – darum kein automatisches Meiden.
- Nachtrag: `sichereLinie` liest beim Nachrechnen einzelner Abschnitte die aktuellen `route.punkte` (kam währenddessen ein Anker dazu, war P veraltet → TomTom-Anfrage mit einem Punkt, HTTP 400). Version 0.3.

## Runde 75 – Markernamen nur noch beim Antippen
- Schalter „Marker labels“ entfällt (`einst.namen` gelöscht), die Schilder neben Start/Stopps/Ziel, Favorit und Avoid-Notiz auch.
- Antippen zeigt den Namen (bzw. die Avoid-Notiz) im Statusfeld über dem Zentrieren-Knopf, wie bei Meldungen und Themen-Marken. Zweiter Tipp, solange der Name dort steht = die bisherige Frage („Remove this stop?“, „Stop avoiding …?“). Marken ohne echten Namen fragen gleich.

## Runde 76 – Fahrzeit-Messung und GPS-Mitschnitt entfernt
- Weg: ▶/❚❚-Knopf im Abbiegebalken, Statistik-Kasten, „Gemessene Fahrzeiten“ auf Home und das Einrechnen der gemessenen Abweichung in die Zeiten gespeicherter Routen (Kacheln und Ankunft zeigen jetzt die reine TomTom/HERE-Zeit). Gespeicherte Werte (`fahrzeiten`, `messung`) werden beim Start gelöscht.
- Weg: Schalter „Record GPS log“ und das Schreiben der CSV-Dateien in Java (`einst.mitschnitt` gelöscht). Vorhandene Dateien im App-Ordner bleiben liegen.
- Der Abbiegebalken bleibt Griff für die Suchbox.

## Runde 77 – Zeitstempel (automatisch gemessene Fahrzeiten zwischen Stopps)
- Schalter „Time stamps“ (`einst.stempel`, Standard an). Misst von selbst jedes Stück zwischen zwei ausdrücklich gesetzten Punkten (Start, Stopp, Ziel). Anker und die eigene Position zählen nicht: Position → Ziel ergibt keinen Stempel, Position → Stopp → Ziel einen.
- Erreicht = ≤ 100 m am Punkt und auf der Strecke weit genug (Rundfahrten!). Weg dazwischen egal, Neuberechnung und App-Neustart unterbrechen nicht (`stempelFahrt`). Abfahrt = zuletzt am Punkt gestanden, der Aufenthalt zählt also nicht. Kein Stempel: Stopp ausgelassen, Abfahrt/Ankunft in einer GPS-Lücke > 2 min, mehr als 3 × Schätzung + 1 h.
- `stempel` = [{ von, nach, werte: [{ s, p, t }] }], Orte auf 100 m genau, Richtung zählt, unabhängig von der Route.
- Anzeige: Mittelwert aus aktueller Schätzung und allen Stempeln derselben Viertelstunde (Abfahrt am Anfang des Stücks; bei späteren Stücken die voraussichtliche Abfahrt dort). Gilt für Ankunft, Stopp-Tabelle und Route-Kacheln auf Home. Ohne passenden Stempel bleibt die Schätzung.
- Zwischenzeiten je Stück kommen aus den TomTom-Anweisungen (`e.profil`) statt gleichmäßig nach der Strecke – auch die Stopp-Tabelle wird dadurch genauer.
- Speichern-Symbol jetzt unten links über Home, darüber die Uhr (`#stempel`, nur Anzeige): da, solange ein Stück gemessen wird; pulsiert 8 s grün bei einem neuen Stempel, Statusfeld nennt Zeit und Abweichung.
- Nachtrag: `umleitenUmSperren` bricht ab und beginnt neu, wenn sich während einer Abfrage die Routenpunkte ändern (sonst Absturz bzw. Umleitung im falschen Abschnitt). Version 0.4.
