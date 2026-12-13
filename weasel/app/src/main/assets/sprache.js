'use strict';
/* Weasel – Oberflächensprache (English / Deutsch / Română).
 * Der Code schreibt weiter englische Texte; diese Datei übersetzt sie beim Einsetzen in die Seite (MutationObserver),
 * dazu Dialoge (alert/confirm/prompt) und Ansagen über ue(). Feste Texte stehen in W, Texte mit Werten in MUSTER.
 * Was der Nutzer selbst benennt (Routen, Favoriten, Adressen) steht in Elementen mit translate="no" und bleibt. */

let SPRACHE = 'en';

// Englisch → [Deutsch, Rumänisch]
const W = {
  // Home und Einstellungen
  'Settings': ['Einstellungen', 'Setări'],
  'TomTom key': ['TomTom-Schlüssel', 'Cheie TomTom'],
  'Paste your key here': ['Schlüssel hier einfügen', 'Lipește cheia aici'],
  'How do I get a key?': ['Wie bekomme ich einen Schlüssel?', 'Cum obțin o cheie?'],
  'Free, no credit card needed:': ['Kostenlos, ohne Kreditkarte:', 'Gratuit, fără card bancar:'],
  'Sign up at MyTomTom.': ['Bei MyTomTom registrieren.', 'Înregistrează-te la MyTomTom.'],
  'Open “API & SDK Keys” – a key named “My first API key” is already there.': ['„API & SDK Keys“ öffnen – dort liegt schon ein Schlüssel „My first API key“.', 'Deschide „API & SDK Keys” – acolo există deja o cheie „My first API key”.'],
  'Copy it and paste it into the field above.': ['Kopieren und oben ins Feld einfügen.', 'Copiaz-o și lipește-o în câmpul de mai sus.'],
  'Language': ['Sprache', 'Limbă'],
  'Voice guidance': ['Sprachansagen', 'Ghidare vocală'],
  'Traffic on map': ['Verkehr auf der Karte', 'Trafic pe hartă'],
  'Position marker': ['Positionsmarke', 'Marcaj poziție'],
  'Weasel triangle': ['Wiesel-Dreieck', 'Triunghi nevăstuică'],
  'Weasel car': ['Wiesel-Auto', 'Mașină nevăstuică'],
  'Where to weasel?': ['Wohin wieseln?', 'Unde mergem?'],
  'Clear': ['Leeren', 'Șterge'],
  'Show the parking spot on the map': ['Parkplatz auf der Karte zeigen', 'Arată locul de parcare pe hartă'],
  'Show the parking spot': ['Parkplatz zeigen', 'Arată locul de parcare'],
  'Pick a point on the map': ['Punkt auf der Karte wählen', 'Alege un punct pe hartă'],
  'Map (hold to end the current drive)': ['Karte (halten beendet die Fahrt)', 'Hartă (ține apăsat pentru a încheia cursa)'],
  'No routes or favorites yet – tap + to pick places on the map.': ['Noch keine Routen oder Favoriten – tippe auf +, um Orte auf der Karte zu wählen.', 'Încă nu ai trasee sau favorite – atinge + pentru a alege locuri pe hartă.'],
  'no GPS yet': ['noch kein GPS', 'încă fără GPS'],
  'Enter the TomTom key in Settings first.': ['Bitte zuerst den TomTom-Schlüssel in den Einstellungen eintragen.', 'Introdu mai întâi cheia TomTom în Setări.'],
  'Open in Google Maps': ['In Google Maps öffnen', 'Deschide în Google Maps'],
  'Share link': ['Link teilen', 'Distribuie linkul'],
  'Edit': ['Bearbeiten', 'Editează'],
  'Rename': ['Umbenennen', 'Redenumește'],
  'Delete': ['Löschen', 'Șterge'],
  'Record GPS log': ['GPS-Mitschnitt aufzeichnen', 'Înregistrează jurnal GPS'],
  'Marker labels': ['Marker-Beschriftungen', 'Etichete marcaje'],
  'Measured drive times': ['Gemessene Fahrzeiten', 'Timpi de parcurs măsurați'],
  'Delete this measurement?': ['Diese Messung löschen?', 'Ștergi această măsurătoare?'],
  'Deleted route': ['Gelöschte Route', 'Traseu șters'],
  'Cancel': ['Abbrechen', 'Anulează'],
  'Name': ['Name', 'Nume'],
  'Save': ['Speichern', 'Salvează'],
  'Search new location': ['Neuen Ort suchen', 'Caută o locație nouă'],
  'Back without saving': ['Zurück ohne Speichern', 'Înapoi fără salvare'],
  'Tap the map or drag the pin to move the favorite.': ['Auf die Karte tippen oder die Nadel ziehen, um den Favoriten zu verschieben.', 'Atinge harta sau trage acul pentru a muta favoritul.'],
  'Copy link:': ['Link kopieren:', 'Copiază linkul:'],

  // Suche
  'Search': ['Suche', 'Căutare'],
  'Recent': ['Zuletzt', 'Recente'],
  'Favorites': ['Favoriten', 'Favorite'],
  'Save as favorite': ['Als Favorit speichern', 'Salvează ca favorit'],
  'Type an address or place': ['Adresse oder Ort eingeben', 'Scrie o adresă sau un loc'],
  'Searching …': ['Suche …', 'Caut …'],
  'Nothing found.': ['Nichts gefunden.', 'Nu am găsit nimic.'],
  'Nothing matches.': ['Kein Treffer.', 'Nicio potrivire.'],
  'No destinations yet.': ['Noch keine Ziele.', 'Încă nu există destinații.'],
  'No favorites yet.': ['Noch keine Favoriten.', 'Încă nu există favorite.'],
  'Search failed.': ['Suche fehlgeschlagen.', 'Căutarea a eșuat.'],
  'Favorite name:': ['Name des Favoriten:', 'Numele favoritului:'],

  // Karte: Knöpfe, Kasten unten, Planen
  'Home (drive keeps running)': ['Home (Fahrt läuft weiter)', 'Acasă (cursa continuă)'],
  'Search / plan on the map': ['Suchen / auf der Karte planen', 'Caută / planifică pe hartă'],
  'Tap: dark / light map': ['Tippen: dunkle / helle Karte', 'Atinge: hartă întunecată / luminoasă'],
  'Tap: all stops in detail': ['Tippen: alle Stopps im Detail', 'Atinge: toate opririle în detaliu'],
  'Dark map': ['Dunkle Karte', 'Hartă întunecată'],
  'Light map': ['Helle Karte', 'Hartă luminoasă'],
  'Stop': ['Stopp', 'Oprire'],
  'Tap for the light map': ['Tippen für die helle Karte', 'Atinge pentru harta luminoasă'],
  'Tap for the dark map': ['Tippen für die dunkle Karte', 'Atinge pentru harta întunecată'],
  'Center on me': ['Auf mich zentrieren', 'Centrează pe mine'],
  'Tap: flat 2D map / 3D – drag: tilt': ['Tippen: flache 2D-Karte / 3D – ziehen: neigen', 'Atinge: hartă 2D / 3D – trage: înclinare'],
  'Calculating …': ['Berechne …', 'Calculez …'],
  'No route yet': ['Noch keine Route', 'Încă niciun traseu'],
  'Waiting for GPS …': ['Warte auf GPS …', 'Aștept GPS …'],
  'No GPS signal': ['Kein GPS-Signal', 'Fără semnal GPS'],
  'Now': ['Jetzt', 'Acum'],
  'on route': ['am Weg', 'pe drum'],
  'Off route': ['Abseits der Route', 'În afara traseului'],
  'Follow the orange line': ['Folge der orangen Linie', 'Urmează linia portocalie'],
  'No route – retrying …': ['Keine Route – neuer Versuch …', 'Fără traseu – reîncerc …'],
  'Choose route name': ['Routenname wählen', 'Alege numele traseului'],
  'Favorite name': ['Name des Favoriten', 'Numele favoritului'],
  'Route name': ['Name der Route', 'Numele traseului'],
  'HERE traffic data (in addition to TomTom)': ['HERE-Verkehrsdaten (zusätzlich zu TomTom)', 'Date de trafic HERE (pe lângă TomTom)'],
  'HERE key': ['HERE-Schlüssel', 'Cheie HERE'],
  'Paste your HERE key here': ['HERE-Schlüssel hier einfügen', 'Lipește cheia HERE aici'],
  'How do I get a HERE key?': ['Wie bekomme ich einen HERE-Schlüssel?', 'Cum obțin o cheie HERE?'],
  'Optional: HERE corrects and extends the traffic jams from TomTom, shows closures, accidents and roadworks on the route and drives around closed roads. Free for this use – it stays well inside the monthly free quota. HERE does ask you to link a credit card or PayPal when you sign up.':
    ['Optional: HERE korrigiert und ergänzt die Staus von TomTom, zeigt Sperrungen, Unfälle und Baustellen an der Route und fährt um gesperrte Straßen herum. Für diese Nutzung kostenlos – sie bleibt weit im monatlichen Gratiskontingent. HERE verlangt bei der Anmeldung trotzdem, eine Kreditkarte oder PayPal zu verbinden.',
     'Opțional: HERE corectează și completează ambuteiajele de la TomTom, arată drumuri închise, accidente și lucrări pe traseu și ocolește drumurile închise. Gratuit pentru această utilizare – rămâne mult sub cota lunară gratuită. HERE cere totuși, la înregistrare, să conectezi un card sau PayPal.'],
  'Sign up at the HERE platform.': ['Bei der HERE-Plattform registrieren.', 'Înregistrează-te pe platforma HERE.'],
  'Access Manager → “Create new app” (subscription: “No linked subscription”).': ['Access Manager → „Create new app“ (Abo: „No linked subscription“).', 'Access Manager → „Create new app” (abonament: „No linked subscription”).'],
  'Open the app → “Credentials” → “API Keys” → “Create API key”.': ['App öffnen → „Credentials“ → „API Keys“ → „Create API key“.', 'Deschide aplicația → „Credentials” → „API Keys” → „Create API key”.'],
  'Copy it, paste it into the field above and switch on “HERE traffic data”.': ['Kopieren, oben ins Feld einfügen und „HERE-Verkehrsdaten“ einschalten.', 'Copiaz-o, lipește-o în câmpul de mai sus și pornește „Date de trafic HERE”.'],
  'Road closed ahead.': ['Straße voraus gesperrt.', 'Drum închis în față.'],
  'Accident ahead.': ['Unfall voraus.', 'Accident în față.'],
  'Road closed ahead. Rerouting.': ['Straße voraus gesperrt. Umleitung.', 'Drum închis în față. Recalculez.'],
  'Road closed – detour for this drive': ['Straße gesperrt – Umleitung für diese Fahrt', 'Drum închis – ocolire pentru această cursă'],
  'Road closed': ['Straße gesperrt', 'Drum închis'],
  // Runde 70: Themen unter der Suchbox
  'Shops': ['Geschäfte', 'Magazine'],
  'EV charging': ['Ladesäulen', 'Stații de încărcare'],
  'Fuel': ['Tankstellen', 'Benzinării'],
  'Parking': ['Parken', 'Parcare'],
  'Road weather': ['Straßenwetter', 'Vremea pe drum'],
  'Needs a HERE key – enter it in Settings': ['Braucht einen HERE-Schlüssel – in den Einstellungen eintragen', 'Necesită o cheie HERE – introdu-o în Setări'],
  'Accident': ['Unfall', 'Accident'],
  'Roadworks': ['Baustelle', 'Lucrări'],
  'Hazard': ['Gefahr', 'Pericol'],
  'HERE not reachable – check the HERE key in Settings': ['HERE nicht erreichbar – bitte den HERE-Schlüssel in den Einstellungen prüfen', 'HERE nu răspunde – verifică cheia HERE în Setări'],
  'HERE is on, but there is no HERE key in Settings': ['HERE ist an, aber in den Einstellungen fehlt der HERE-Schlüssel', 'HERE este pornit, dar lipsește cheia HERE din Setări'],
  'Save changes': ['Änderungen speichern', 'Salvează modificările'],
  'Show all matches nearby on the map': ['Alle Treffer in der Nähe auf der Karte zeigen', 'Arată pe hartă toate rezultatele din apropiere'],
  'Via this point': ['Über diesen Punkt', 'Prin acest punct'],
  'Search on Google (opening hours, website)': ['Bei Google suchen (Öffnungszeiten, Website)', 'Caută pe Google (program, site)'],
  'Nothing found within 10 km.': ['Im Umkreis von 10 km nichts gefunden.', 'Nimic găsit pe o rază de 10 km.'],
  'Puts the favorite back where it was': ['Setzt den Favoriten an die alte Stelle zurück', 'Pune favoritul înapoi unde era'],
  'Save the route under this name': ['Route unter diesem Namen speichern', 'Salvează traseul cu acest nume'],
  'Do not save this route': ['Diese Route nicht speichern', 'Nu salva acest traseu'],
  'Hold the map for 1 s or use the search box to pick a place': ['Karte 1 s gedrückt halten oder die Suche nutzen, um einen Ort zu wählen', 'Ține apăsat pe hartă 1 s sau folosește căutarea pentru a alege un loc'],
  'Pull the blue line to add anchors': ['Blaue Linie ziehen, um Anker zu setzen', 'Trage linia albastră pentru a adăuga ancore'],
  'Destination is set – you can still set a start': ['Ziel steht – du kannst noch einen Start setzen', 'Destinația e setată – poți seta și un start'],
  'Destination is set – set a start, or wait for GPS': ['Ziel steht – Start setzen oder auf GPS warten', 'Destinația e setată – setează un start sau așteaptă GPS'],
  'Drag the star – or pick a place and choose "Move here"': ['Stern ziehen – oder einen Ort wählen und „Hierher verschieben“ tippen', 'Trage steaua – sau alege un loc și „Mută aici”'],
  'Looking up address …': ['Suche Adresse …', 'Caut adresa …'],
  'Start': ['Start', 'Start'],
  'Destination': ['Ziel', 'Destinație'],
  'Route': ['Route', 'Traseu'],
  '◉ Start': ['◉ Start', '◉ Start'],
  '⚑ Destination': ['⚑ Ziel', '⚑ Destinație'],
  '＋ Anchor': ['＋ Anker', '＋ Ancoră'],
  '● Stop': ['● Stopp', '● Oprire'],
  'Avoid': ['Vermeiden', 'Evită'],
  'P Parking': ['P Parken', 'P Parcare'],
  'Favorite': ['Favorit', 'Favorit'],
  'Move favorite here': ['Favorit hierher verschieben', 'Mută favoritul aici'],
  'Short note for this spot (shown on the map):': ['Kurze Notiz zu dieser Stelle (steht auf der Karte):', 'Notă scurtă pentru acest loc (apare pe hartă):'],
  'Avoided stretch – tap to remove, hold to change the length': ['Vermiedene Strecke – tippen zum Entfernen, halten zum Ändern der Länge', 'Porțiune evitată – atinge pentru a șterge, ține apăsat pentru lungime'],
  'Parking spot – tap to remove': ['Parkplatz – tippen zum Entfernen', 'Loc de parcare – atinge pentru a șterge'],
  'Parking spot saved': ['Parkplatz gespeichert', 'Loc de parcare salvat'],
  'Remove the parking spot?': ['Parkplatz entfernen?', 'Ștergi locul de parcare?'],
  'Street avoided': ['Strecke wird vermieden', 'Strada e evitată'],
  'Avoided streets changed': ['Vermiedene Strecken geändert', 'Străzile evitate s-au schimbat'],
  'Anchor added': ['Anker gesetzt', 'Ancoră adăugată'],
  'Stop added': ['Stopp hinzugefügt', 'Oprire adăugată'],
  'Point moved': ['Punkt verschoben', 'Punct mutat'],
  'Point removed': ['Punkt entfernt', 'Punct șters'],
  'Start moved': ['Start verschoben', 'Start mutat'],
  'Start removed': ['Start entfernt', 'Start șters'],
  'Destination moved': ['Ziel verschoben', 'Destinație mutată'],
  'Destination removed': ['Ziel entfernt', 'Destinație ștearsă'],
  'Destination set': ['Ziel gesetzt', 'Destinație setată'],
  'Start set – now pick a destination': ['Start gesetzt – jetzt ein Ziel wählen', 'Start setat – acum alege o destinație'],
  'Remove this anchor?': ['Diesen Anker entfernen?', 'Ștergi această ancoră?'],
  'Remove this stop?': ['Diesen Stopp entfernen?', 'Ștergi această oprire?'],
  'Remove the start?': ['Start entfernen?', 'Ștergi startul?'],
  'Remove the destination?': ['Ziel entfernen?', 'Ștergi destinația?'],
  'A saved route needs a start – move it instead': ['Eine gespeicherte Route braucht einen Start – verschiebe ihn stattdessen', 'Un traseu salvat are nevoie de start – mută-l în schimb'],
  'A saved route needs a destination – move it instead': ['Eine gespeicherte Route braucht ein Ziel – verschiebe es stattdessen', 'Un traseu salvat are nevoie de destinație – mut-o în schimb'],
  'Pick a destination first': ['Zuerst ein Ziel wählen', 'Alege mai întâi o destinație'],
  'Wait until the route is calculated': ['Warte, bis die Route berechnet ist', 'Așteaptă până se calculează traseul'],
  'Route is not saved': ['Route wird nicht gespeichert', 'Traseul nu se salvează'],
  'Changes discarded': ['Änderungen verworfen', 'Modificări anulate'],
  'Recalculating …': ['Berechne neu …', 'Recalculez …'],
  'Rejoin your route': ['Zurück auf deine Route', 'Revino pe traseu'],
  'You have arrived': ['Du bist angekommen', 'Ai ajuns'],
  'End the current drive?': ['Aktuelle Fahrt beenden?', 'Închei cursa curentă?'],
  'Route name:': ['Routenname:', 'Numele traseului:'],
  'then': ['dann', 'apoi'],

  // Speichern-Abfragen
  'Overwrite': ['Überschreiben', 'Suprascrie'],
  '· route changed – save it as a new route to keep this time': ['· Route geändert – als neue Route speichern, um diese Zeit zu behalten', '· traseu modificat – salvează-l ca traseu nou pentru a păstra timpul'],
  'Save new': ['Neu speichern', 'Salvează ca nou'],
  "Don't save": ['Nicht speichern', 'Nu salva'],
  'Discards the changes': ['Verwirft die Änderungen', 'Renunță la modificări'],
  'Overwrites the saved route': ['Überschreibt die gespeicherte Route', 'Suprascrie traseul salvat'],
  'This route was changed': ['Diese Route wurde geändert', 'Acest traseu a fost modificat'],
  'Save this route?': ['Diese Route speichern?', 'Salvezi acest traseu?'],
  'You choose the name next': ['Den Namen wählst du gleich', 'Alegi numele imediat'],
  'The route stays on the map until you start something else': ['Die Route bleibt auf der Karte, bis du etwas Neues beginnst', 'Traseul rămâne pe hartă până începi altceva'],

  // Fahrzeit-Messung
  'Measure the real driving time': ['Echte Fahrzeit messen', 'Măsoară timpul real de condus'],
  'Pause the timer and show the statistics': ['Zeitmessung anhalten und Statistik zeigen', 'Oprește cronometrul și arată statistica'],
  'Resume the timer': ['Zeitmessung fortsetzen', 'Reia cronometrul'],
  'Show the driving time statistics': ['Fahrzeit-Statistik zeigen', 'Arată statistica timpilor'],
  'Save this difference as a new value – shown times use the average': ['Diese Abweichung als neuen Wert speichern – angezeigte Zeiten nutzen den Mittelwert', 'Salvează diferența ca valoare nouă – timpii afișați folosesc media'],
  'Apply to route': ['Für die Route übernehmen', 'Aplică traseului'],
  'Collapse': ['Einklappen', 'Restrânge'],
  'Press ▶ to measure this drive': ['▶ drücken, um diese Fahrt zu messen', 'Apasă ▶ pentru a măsura cursa'],
  'No values yet for this route': ['Noch keine Werte für diese Route', 'Încă nu există valori pentru acest traseu'],

  // Ansagen (eigene; die Abbiege-Texte liefert TomTom schon in der Sprache)
  'You have arrived.': ['Du bist angekommen.', 'Ai ajuns la destinație.'],
  'Recalculating.': ['Route wird neu berechnet.', 'Recalculez traseul.'],
  'Back on route.': ['Wieder auf der Route.', 'Ai revenit pe traseu.'],
  'Follow the orange line to your route.': ['Folge der orangen Linie zu deiner Route.', 'Urmează linia portocalie spre traseu.'],
  'Off route. Follow the orange line back to your route.': ['Abseits der Route. Folge der orangen Linie zurück.', 'Ai ieșit de pe traseu. Urmează linia portocalie înapoi.'],
  'Stop added. Recalculating.': ['Stopp hinzugefügt. Route wird neu berechnet.', 'Oprire adăugată. Recalculez.'],
  'Anchor added. Recalculating.': ['Anker gesetzt. Route wird neu berechnet.', 'Ancoră adăugată. Recalculez.'],
};

// Texte mit Werten: [Muster, Deutsch, Rumänisch]. $n = Wert unverändert, @n = Wert ebenfalls übersetzt.
// Statt einer Vorlage geht auch eine Funktion (m, sprache) => Text.
const MUSTER = [
  [/^Delete route "(.*)"\?$/, 'Route „$1“ löschen?', 'Ștergi traseul „$1”?'],
  [/^Delete favorite "(.*)"\?$/, 'Favorit „$1“ löschen?', 'Ștergi favoritul „$1”?'],
  [/^Stop avoiding "this stretch"\?$/, 'Diese Strecke nicht mehr vermeiden?', 'Nu mai eviți această porțiune?'],
  [/^Stop avoiding "(.*)"\?$/, '„$1“ nicht mehr vermeiden?', 'Nu mai eviți „$1”?'],
  [/^Route "(.*)" saved$/, 'Route „$1“ gespeichert', 'Traseul „$1” a fost salvat'],
  [/^New route "(.*)" saved$/, 'Neue Route „$1“ gespeichert', 'Traseu nou „$1” salvat'],
  [/^Favorite "(.*)" saved$/, 'Favorit „$1“ gespeichert', 'Favoritul „$1” a fost salvat'],
  [/^Saved "(.*)" as favorite\.$/, '„$1“ als Favorit gespeichert.', '„$1” salvat ca favorit.'],
  [/^"(.*)" is already a favorite\.$/, '„$1“ ist schon ein Favorit.', '„$1” este deja favorit.'],
  [/^A route named "(.*)" already exists$/, 'Es gibt schon eine Route „$1“', 'Există deja un traseu „$1”'],
  [/^Route "(.*)" was changed$/, 'Route „$1“ wurde geändert', 'Traseul „$1” a fost modificat'],
  [/^Overwrites the route, new name "(.*)"$/, 'Überschreibt die Route, neuer Name „$1“', 'Suprascrie traseul, nume nou „$1”'],
  [/^Overwrites "(.*)" with the changed route$/, 'Überschreibt „$1“ mit der geänderten Strecke', 'Suprascrie „$1” cu traseul modificat'],
  [/^Keeps "(.*)" as it is and saves "(.*)"$/, 'Lässt „$1“ wie es ist und speichert „$2“', 'Păstrează „$1” și salvează „$2”'],
  [/^Saves "(.*)"$/, 'Speichert „$1“', 'Salvează „$1”'],
  [/^as "(.*)"$/, 'als „$1“', 'ca „$1”'],
  [/^(Road closed|Accident|Roadworks|Hazard)(: .*?)?(?: – until (\d\d:\d\d))?$/, (m, sp) => {
    const t = { 'Road closed': ['Straße gesperrt', 'Drum închis'], Accident: ['Unfall', 'Accident'], Roadworks: ['Baustelle', 'Lucrări'], Hazard: ['Gefahr', 'Pericol'] }[m[1]];
    return (sp === 'de' ? t[0] : t[1]) + (m[2] || '') + (m[3] ? (sp === 'de' ? ' – bis ' : ' – până la ') + m[3] : '');
  }],
  [/^(.*, -?\d+ °C)( – risk of ice)?( – warning: (.+))?$/, (m, s) => m[1] + (m[2] ? (s === 'de' ? ' – Glättegefahr' : ' – pericol de polei') : '') + (m[3] ? (s === 'de' ? ' – Warnung: ' : ' – avertizare: ') + m[4] : '')],
  [/^\+(\d+) min detour$/, '+$1 min Umweg', '+$1 min ocol'],
  [/^(\d+) of (\d+) free$/, '$1 von $2 frei', '$1 din $2 libere'],
  [/^(\d+) within 10 km – marked green on the map$/, '$1 im Umkreis von 10 km – grün auf der Karte markiert', '$1 pe o rază de 10 km – marcate cu verde pe hartă'],
  [/^Favorite "(.*)" was moved$/, 'Favorit „$1“ wurde verschoben', 'Favoritul „$1” a fost mutat'],
  [/^Saves the new place as "(.*)"$/, 'Speichert die neue Stelle als „$1“', 'Salvează noul loc ca „$1”'],
  [/^Search failed: (.*)$/, 'Suche fehlgeschlagen: $1', 'Căutarea a eșuat: $1'],
  [/^Avoided stretch: (\d+) m$/, 'Vermiedene Strecke: $1 m', 'Porțiune evitată: $1 m'],
  [/^From here: (.*)$/, 'Von hier: $1', 'De aici: $1'],
  [/^Via this point: (.*)$/, 'Über diesen Punkt: $1', 'Prin acest punct: $1'],
  [/^No connection – ETA from (.*)$/, 'Keine Verbindung – Ankunft von $1', 'Fără conexiune – sosire de la $1'],
  [/^\+(.*) traffic$/, '+$1 Stau', '+$1 trafic'],
  [/^(.*) – recalculating …$/, '@1 – berechne neu …', '@1 – recalculez …'],
  [/^(.*) – checking your routes …$/, '@1 – prüfe deine Routen …', '@1 – verific traseele …'],
  [/^(.*) – (\d+) saved routes? rerouted$/, '@1 – $2 gespeicherte Route(n) umgeleitet', '@1 – $2 trasee salvate redirecționate'],
  [/^(\d+) routes? rerouted around avoided streets\.$/, '$1 Route(n) um vermiedene Strecken umgeleitet.', '$1 trasee ocolesc acum străzile evitate.'],
  [/^No way around an avoided stretch – the route passes through$/, 'Kein Weg um die vermiedene Strecke – die Route führt hindurch', 'Nu există ocolire – traseul trece prin porțiunea evitată'],
  [/^No way around (\d+) avoided stretches – the route passes through$/, 'Kein Weg um $1 vermiedene Strecken – die Route führt hindurch', 'Nu există ocolire pentru $1 porțiuni evitate – traseul trece prin ele'],
  [/^This route has (\d+) via points – Google Maps accepts at most (\d+)\.$/, 'Diese Route hat $1 Zwischenpunkte – Google Maps nimmt höchstens $2.', 'Traseul are $1 puncte intermediare – Google Maps acceptă cel mult $2.'],
  [/^Discard the measured values for (.*)\?$/, 'Gemessene Werte für $1 verwerfen?', 'Renunți la valorile măsurate pentru $1?'],
  [/^Saved – average for (\S+) is now (.*)$/, 'Gespeichert – Mittel für $1 jetzt $2', 'Salvat – media pentru $1 este acum $2'],
  [/^(.*) vs\. (.*) shown at start( · started at (\d+) %, scaled to the whole route)?( · paused)?$/, (m, s) => s === 'de'
    ? `${m[1]} ggü. ${m[2]} beim Start${m[3] ? ` · ab ${m[4]} % gemessen, auf die ganze Strecke hochgerechnet` : ''}${m[5] ? ' · pausiert' : ''}`
    : `${m[1]} față de ${m[2]} la start${m[3] ? ` · măsurat de la ${m[4]} %, extrapolat la tot traseul` : ''}${m[5] ? ' · pauză' : ''}`],
  [/^(?:(.*) · )?start (\d\d:\d\d)(?: · measured (\d+) %)?$/, (m, s) => (m[1] ? m[1] + ' · ' : '') +
    (s === 'de' ? `Start ${m[2]}${m[3] ? ` · ${m[3]} % gemessen` : ''}` : `start ${m[2]}${m[3] ? ` · măsurat ${m[3]} %` : ''}`)],
  [/^(\d+) drives?$/, (m, s) => s === 'de' ? `${m[1]} ${m[1] === '1' ? 'Fahrt' : 'Fahrten'}` : `${m[1]} ${m[1] === '1' ? 'cursă' : 'curse'}`],
  // Ansage „In 300 metres: …“ – die Anweisung selbst kommt von TomTom schon übersetzt
  [/^In ([\d.,]+) (metres|kilometres): (.*)$/s, (m, s) => {
    const z = m[1].replace('.', ','), meter = m[2] === 'metres';
    if (s === 'de') return `In ${z} ${meter ? 'Metern' : 'Kilometern'}: ${m[3]}`;
    const ganz = /^\d+$/.test(z) && Number(z) >= 20;             // rumänisch: „300 de metri“
    return `În ${z} ${ganz ? 'de ' : ''}${meter ? 'metri' : 'kilometri'}: ${m[3]}`;
  }],
];

/** Text in die eingestellte Sprache; Unbekanntes bleibt englisch. Leerraum am Rand bleibt erhalten. */
function ue(s) {
  if (SPRACHE === 'en' || s == null) return s;
  const k = String(s), kern = k.trim();
  if (!kern) return k;
  const i = SPRACHE === 'de' ? 0 : 1;
  let neu = null;
  if (Object.prototype.hasOwnProperty.call(W, kern)) neu = W[kern][i];
  else for (const [re, ...z] of MUSTER) {
    const m = kern.match(re);
    if (!m) continue;
    const v = z.length === 1 ? z[0] : z[i];
    neu = typeof v === 'function' ? v(m, SPRACHE) : v.replace(/([$@])(\d)/g, (_, a, n) => a === '@' ? ue(m[n]) : (m[n] || ''));
    break;
  }
  if (neu == null) return k;
  const a = k.indexOf(kern);
  return k.slice(0, a) + neu + k.slice(a + kern.length);
}

// ------------------------------------------------------------ Seite übersetzen (auch alles, was später dazukommt)
const UE_TEXT = new WeakMap();      // Textknoten → { en, aus }
const UE_ATTR = new WeakMap();      // Element → { title: { en, aus }, … }
const UE_ATTRIBUTE = ['title', 'placeholder'];
const geschuetzt = el => !el || !!el.closest('[translate="no"], script, style, svg, input, textarea');

function ueText(n) {
  if (geschuetzt(n.parentElement)) return;
  let o = UE_TEXT.get(n);
  if (!o || n.data !== o.aus) o = { en: n.data };          // von außen geändert: neuer englischer Text
  o.aus = ue(o.en);
  UE_TEXT.set(n, o);
  if (n.data !== o.aus) n.data = o.aus;
}
function ueAttr(el, name) {
  if (!el.hasAttribute(name) || (el.closest && el.closest('[translate="no"]'))) return;
  const alle = UE_ATTR.get(el) || {};
  let o = alle[name];
  const jetzt = el.getAttribute(name);
  if (!o || jetzt !== o.aus) o = { en: jetzt };
  o.aus = ue(o.en);
  alle[name] = o;
  UE_ATTR.set(el, alle);
  if (jetzt !== o.aus) el.setAttribute(name, o.aus);
}
function ueBaum(n) {
  if (n.nodeType === 3) { ueText(n); return; }
  if (n.nodeType !== 1) return;
  UE_ATTRIBUTE.forEach(a => ueAttr(n, a));
  if (n.tagName === 'SVG' || n.tagName === 'svg' || n.getAttribute('translate') === 'no') return;
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let k;
  while ((k = w.nextNode())) {
    if (k.nodeType === 3) ueText(k);
    else UE_ATTRIBUTE.forEach(a => ueAttr(k, a));
  }
}
const ueBeobachter = new MutationObserver(liste => {
  for (const m of liste) {
    if (m.type === 'characterData') ueText(m.target);
    else if (m.type === 'attributes') ueAttr(m.target, m.attributeName);
    else m.addedNodes.forEach(ueBaum);
  }
});

/** Sprache umstellen: ganze Seite neu übersetzen, Sprachausgabe der App mitziehen. */
function setzeSprache(code) {
  SPRACHE = ['de', 'ro'].includes(code) ? code : 'en';
  document.documentElement.lang = SPRACHE;
  ueBaum(document.body);
  if (window.Android && Android.setzeSprache) Android.setzeSprache(SPRACHE);
}
/** Sprachcode für TomTom (Abbiege-Texte, Suche, Adressen). */
const tomtomSprache = () => ({ de: 'de-DE', ro: 'ro-RO' })[SPRACHE] || 'en-GB';

// Dialoge: Frage übersetzen, Antwort bleibt wie eingegeben
for (const f of ['alert', 'confirm', 'prompt']) {
  const alt = window[f].bind(window);
  window[f] = (text, ...rest) => alt(ue(text), ...rest);
}

// sprache.js steht am Ende von <body>: die Seite ist schon da, also gleich beobachten
ueBeobachter.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: UE_ATTRIBUTE });
