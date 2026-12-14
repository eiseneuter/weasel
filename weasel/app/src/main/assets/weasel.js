'use strict';
/* Weasel – Home und Fahransicht.
 * Fährt eine im Planer gespeicherte Route. Die Route wird NIE neu geplant:
 * Grundlage sind immer die gespeicherten Routenpunkte. Aktualisiert werden nur
 * Verkehr und Ankunftszeit (TomTom, jede Minute, ab der aktuellen Position).
 * Ausnahme „freie Fahrt“ zu einem einzelnen Ziel (Suche/Favorit): dort wird beim
 * Verlassen der Route neu berechnet, weil es keine geplante Strecke gibt.
 * Java (MainActivity) liefert GPS über weaselPosition(), Sprache über Android.sprich(). */

// Im normalen Browser (Test) gibt es keine Java-Brücke: Ersatz mit localStorage/Konsole.
const B = window.Android || {
  sprich: t => { console.log('SPEAK: ' + t); (window.gesprochen = window.gesprochen || []).push(t); },
  speichere: (k, v) => localStorage.setItem('weasel-' + k, v),
  lade: k => localStorage.getItem('weasel-' + k),
};

const $ = s => document.querySelector(s);
const lade = (k, d) => { try { const v = B.lade(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const speichere = (k, v) => B.speichere(k, JSON.stringify(v));
const kopie = o => JSON.parse(JSON.stringify(o));

const ETA_INTERVALL_MS = 60000;      // Ankunftszeit/Verkehr neu holen
const RUECKWEG_INTERVALL_MS = 20000; // Rückweg zur Route neu berechnen
const VERKEHR_KACHELN_MS = 120000;
const ABSEITS_M = 45;                // weiter weg = nicht mehr auf der Route
const ZURUECK_M = 25;                // so nah = wieder auf der Route
const ANSAGE_FERN_M = 300;
const ANSAGE_NAH_M = 60;
const IASI = { lat: 47.1585, lng: 27.6014 };

let einst = Object.assign({ key: '', ton: true, verkehrkarte: true, sprache: 'en', marker: 'dreieck', dunkel: false, stempel: true },
  lade('einstellungen', {}));
delete einst.pc; delete einst.kacheln;          // PC-Abgleich und Kachel-Schalter gibt es nicht mehr
setzeSprache(einst.sprache);
// Neigung der Fahrkarte (Regler unten links): 29° = flache 2D-Karte; frühere 2D-Einstellung übernehmen
if (einst.kipp == null) einst.kipp = einst.perspektive === false ? 29 : 60;
delete einst.neigung; delete einst.perspektive;
let routen = lade('routen', []);
let favoriten = lade('favoriten', []);
let meiden = lade('meiden', []);       // „Avoid street“: gesperrte Straßenstellen { id, name, lat, lng, geaendert }
let parken = lade('parken', null);     // Parkplatz: { lat, lng, name, zeit } – eine Marke, auf jeder Karte sichtbar
/** Fahrt vom Home-Screen: kein Planungsmodus, Karte wieder geneigt (3D) wie gewohnt. */
function fahrModus() {
  planAn = false;
  if (!ist3D()) { einst.kipp = Number(einst.kipp3D) || 60; speichere('einstellungen', einst); }
}
let anwDa = false;                     // Abbiegebalken zeigt eine echte Anweisung (sonst: Griff „Where to weasel?“)
let planAn = false;                    // Karte im Planungsmodus: Suchkasten („Where to weasel?“) oben auf der Karte
const uid = () => Math.random().toString(36).slice(2, 10);
// Runde 76: Fahrzeit-Messung entfernt – alte Messwerte löschen
if (lade('fahrzeiten', null)) speichere('fahrzeiten', null);
if (lade('messung', null)) speichere('messung', null);
let F = null;              // laufende Fahrt
let letztePos = null;      // letzte GPS-Position, auch ohne Fahrt (Start für freie Fahrt, Suche)
let gpsText = 'Waiting for GPS …';
let posGemerkt = 0, letzteGpsZeit = 0, posUngefaehr = false;
// Bis das Handy eine Position liefert: zuletzt gespeicherte Position (für ungefähre Fahrzeiten zu Favoriten)
{
  const g = lade('letztePos', null);
  if (g && g.lat != null) { letztePos = { lat: g.lat, lng: g.lng }; posUngefaehr = true; }
}

// ------------------------------------------------------------ Hilfen

const dauer = s => {
  const m = Math.max(0, Math.round(s / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const uhr = d => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dez = x => SPRACHE === 'en' ? x : x.replace('.', ',');     // Deutsch und Rumänisch: Dezimalkomma
const km = m => dez((m / 1000).toFixed(1)) + ' km';
const abstand = m => m >= 1000 ? `${dez((m / 1000).toFixed(1))} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`;
const abstandGesprochen = m => m >= 1000 ? `${(m / 1000).toFixed(1)} kilometres` : `${Math.max(10, Math.round(m / 50) * 50)} metres`;
// Für die Ansage Straßennummern wie „/DN28/E583“ weglassen – liest die Sprachausgabe nur holprig vor
const fuerAnsage = t => t.replace(/\s*\/\s*(DN|DJ|DC|E|A)\s?\d+[A-Z]?/g, '');
const sprich = t => { if (einst.ton) B.sprich(fuerAnsage(ue(t))); };

function startStatus(text, fehler = false) {
  const el = $('#startstatus');
  el.textContent = text;
  el.className = fehler ? 'fehler' : '';
}
let fahrtStatusEn = '';           // zuletzt gezeigte Meldung auf Englisch (angezeigt wird sie übersetzt)
// Rückmeldungen („Destination set“, „Route saved“ …) verschwinden nach 5 s (lange nach 8 s); stehen bleiben nur
// Zustände, die noch andauern: kein GPS, keine Verbindung, Warten, laufende Berechnung (endet mit „…“), Zielen
let fahrtStatusTimer = null;
const STATUS_BLEIBT = /…\s*$|^No GPS signal|^No connection|^Waiting|^Touch the map|^GPS|^No location|^Location unavailable/;
function fahrtStatus(text) {
  fahrtStatusEn = text || '';
  $('#fahrtstatus').textContent = fahrtStatusEn;
  clearTimeout(fahrtStatusTimer);
  if (fahrtStatusEn && !STATUS_BLEIBT.test(fahrtStatusEn)) {
    const t = fahrtStatusEn;
    fahrtStatusTimer = setTimeout(() => { if (fahrtStatusEn === t) fahrtStatus(''); }, t.length > 40 ? 8000 : 5000);
  }
}

async function holeJson(url, ms = 10000, koerper = null) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, koerper ? { signal: c.signal, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(koerper) } : { signal: c.signal });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.code = r.status; throw e; }
    return await r.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('timeout');
    throw e;
  } finally { clearTimeout(t); }
}

// ------------------------------------------------------------ TomTom

/** Route durch die Punkte – oder, mit opt.linie = [[lat, lng], …], GENAU diese Strecke nachrechnen:
 *  Zeit, Verkehr und Abbiegeanweisungen für die feste Linie, TomTom wählt dabei keine eigenen Straßen. */
async function tomtom(punkte, mitAnweisungen, opt = {}) {
  const q = new URLSearchParams({
    key: einst.key, traffic: opt.verkehr === false ? 'false' : 'true', travelMode: 'car', routeType: 'fastest',
    routeRepresentation: 'polyline', computeTravelTimeFor: 'all', sectionType: 'traffic',
  });
  // mit Anweisungen (also für die Führung) auch die erlaubte Höchstgeschwindigkeit je Abschnitt holen
  // Fahrtrichtung am Start: TomTom setzt den Start dann auf die richtige Fahrbahn (kein Wenden am Anfang)
  if (opt.richtung != null && !opt.linie) q.set('vehicleHeading', String(Math.round(opt.richtung) % 360));
  if (mitAnweisungen) { q.set('instructionsType', 'text'); q.set('language', tomtomSprache()); q.append('sectionType', 'speedLimit'); }
  // Alternativen (freie Fahrt mit HERE): TomTom liefert bis zu n weitere Strecken, bewertet wird danach
  if (opt.alternativen && !opt.linie) q.set('maxAlternatives', String(opt.alternativen));
  let orte, koerper = null;
  if (opt.linie) {
    const a = opt.linie[0], z = opt.linie[opt.linie.length - 1];
    orte = `${a[0].toFixed(6)},${a[1].toFixed(6)}:${z[0].toFixed(6)},${z[1].toFixed(6)}`;
    q.set('minDeviationDistance', '0'); q.set('minDeviationTime', '0'); q.set('maxAlternatives', '0');
    koerper = { supportingPoints: opt.linie.map(p => ({ latitude: p[0], longitude: p[1] })) };
  } else orte = punkte.map(p => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join(':');
  const url = `https://api.tomtom.com/routing/1/calculateRoute/${orte}/json?${q}`;
  const hole = async k => {
    try { return await holeJson(url, opt.ms || 20000, k); }
    catch (e) {
      if (e.code !== 429) throw e;
      await new Promise(r => setTimeout(r, 1500));   // kurz gedrosselt: einmal nachfassen
      return holeJson(url, opt.ms || 20000, k);
    }
  };
  // freie Berechnung: gesperrte Strecken („Avoid“) umfahren – im Zweifel mit großem Umweg. Eine feste Linie bleibt.
  // TomTom nimmt höchstens 10 Rechtecke und verwirft ALLE, sobald Start/Anker/Ziel nur durch eine Sperre erreichbar
  // sind. Darum: die Sperren der Strecke nach auf die 10 Rechtecke verteilen (lange Sperren gröber); fährt das
  // Ergebnis durch eine nicht mitgeschickte Sperre, kommt sie nach vorn; hat TomTom verworfen, wird die Sperre rund um
  // Start/Anker/Ziel ausgespart (60, 150, 300 m) und neu gerechnet.
  let d;
  // HERE-Sperrungen gelten nur für diese Fahrt – nie für Strecken, die gespeichert werden (opt.hereSperren = false)
  const sperren = opt.linie ? [] : meideReihenfolge(punkte, opt.hereSperren !== false);
  if (sperren.length) {
    const vorn = new Set(), RADIEN = [0, 60, 150, 300];
    let stufe = 0;
    for (let runde = 0; runde < 8; runde++) {
      const reihe = [...sperren.filter(m => vorn.has(m)), ...sperren.filter(m => !vorn.has(m))];
      const { rechtecke, dabei } = sperrPlan(reihe, punkte, RADIEN[stufe]);
      if (!rechtecke.length) { d = null; break; }
      try { d = await hole({ avoidAreas: { rectangles: rechtecke.map(alsTomTomRechteck) } }); }
      catch (e) { if (e.code !== 400) throw e; d = null; }
      const pts = d ? d.routes[0].legs.flatMap(l => l.points.map(q => [q.latitude, q.longitude])) : [];
      if (!d || rechtecke.some(r => legSchneidet(pts, r))) {         // TomTom hat die Sperren verworfen
        if (++stufe >= RADIEN.length) { d = null; break; }
        continue;
      }
      const neu = sperren.filter(m => !dabei.has(m) && !vorn.has(m) && legTrifft(pts, m));
      if (!neu.length) break;
      neu.forEach(m => vorn.add(m));
    }
    if (!d) d = await hole(null);
  } else d = await hole(koerper);
  const e = leseRoute(d.routes[0]);
  if (opt.alternativen) e.alternativen = d.routes.slice(1).map(leseRoute);
  return e;
}
/** Eine Route aus der TomTom-Antwort in unsere Form bringen. */
function leseRoute(r) {
  const linie = [];
  r.legs.forEach(l => l.points.forEach(p => linie.push([p.latitude, p.longitude])));
  return {
    linie,
    legs: r.legs.map(l => l.points.map(p => [p.latitude, p.longitude])),
    zeit: r.summary.travelTimeInSeconds,
    verz: r.summary.trafficDelayInSeconds || 0,
    laenge: r.summary.lengthInMeters,
    // [Anteil der Länge, Anteil der Zeit] an jeder Abbiegung (nur mit Anweisungen)
    profil: r.guidance && r.summary.lengthInMeters > 0 && r.summary.travelTimeInSeconds > 0 ? (r.guidance.instructions || [])
      .filter(i => i.travelTimeInSeconds != null && i.routeOffsetInMeters != null)
      .map(i => [i.routeOffsetInMeters / r.summary.lengthInMeters, i.travelTimeInSeconds / r.summary.travelTimeInSeconds]) : null,
    stau: (r.sections || []).filter(s => s.sectionType === 'TRAFFIC')
      .map(s => ({ von: s.startPointIndex, bis: s.endPointIndex, grad: s.magnitudeOfDelay || 0, verz: s.delayInSeconds || 0 })),
    tempo: (r.sections || []).filter(s => s.sectionType === 'SPEED_LIMIT' && s.maxSpeedLimitInKmh > 0)
      .map(s => ({ von: s.startPointIndex, bis: s.endPointIndex, kmh: Math.round(s.maxSpeedLimitInKmh) })),
    anweisungen: ((r.guidance || {}).instructions || [])
      .map(i => ({ idx: i.pointIndex, text: i.message || '', art: i.maneuver || '',
        ausfahrt: i.roundaboutExitNumber, winkel: i.turnAngleInDecimalDegrees, strasse: i.street || '' })),
  };
}

/** Sperr-Rechtecke für TomTom (höchstens 10): jede Sperre ist eine Strecke entlang der Straße; sie wird in
 *  schmale Rechtecke zerlegt (achsparallel, wie TomTom sie will), ±12 m um die Strecke. Bevorzugt werden die
 *  Rechtecke, die der Fahrt am nächsten liegen. */
const MEIDEN_M = 12;
function rechteckeVon(m) {
  const dicht = dichtePunkte(m);
  const kx = 111320 * Math.cos(dicht[0][0] * Math.PI / 180), ky = 110540;
  // gierig zusammenfassen, solange das Rechteck schmal bleibt (kürzere Seite höchstens 18 m)
  const recht = [];
  let i = 0;
  while (i < dicht.length) {
    let la0 = dicht[i][0], la1 = la0, ln0 = dicht[i][1], ln1 = ln0, j = i + 1;
    for (; j < dicht.length; j++) {
      const n0 = Math.min(la0, dicht[j][0]), n1 = Math.max(la1, dicht[j][0]), e0 = Math.min(ln0, dicht[j][1]), e1 = Math.max(ln1, dicht[j][1]);
      if (Math.min((n1 - n0) * ky, (e1 - e0) * kx) > 18) break;
      la0 = n0; la1 = n1; ln0 = e0; ln1 = e1;
    }
    const dlat = MEIDEN_M / ky, dlng = MEIDEN_M / kx;
    recht.push({ s: la0 - dlat, w: ln0 - dlng, n: la1 + dlat, o: ln1 + dlng });
    i = j >= dicht.length ? j : j - 1;           // nächstes Rechteck schließt lückenlos an
    if (j >= dicht.length) break;
  }
  return recht;
}
/** Sperren nach Abstand zur geplanten Strecke (Geraden zwischen den Punkten), nächste zuerst. */
function meideReihenfolge(punkte, mitHere = false) {
  const alle = mitHere ? [...meiden, ...hereSperren] : meiden;
  if (!alle.length || !punkte || !punkte.length) return [];
  const k = Math.cos(punkte[0].lat * Math.PI / 180);
  const abst = r => {
    const cx = (r.w + r.o) / 2 * k, cy = (r.s + r.n) / 2;
    let best = Infinity;
    for (let i = 0; i < punkte.length; i++) {
      const a = punkte[i], b = punkte[Math.min(i + 1, punkte.length - 1)];
      const ax = a.lng * k, ay = a.lat, dx = b.lng * k - ax, dy = b.lat - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx - cx, ay + t * dy - cy));
    }
    return best;
  };
  return alle.map(m => ({ m, d: Math.min(...rechteckeVon(m).map(abst)) })).sort((a, b) => a.d - b.d).map(x => x.m);
}
/** Dichte Punkte (alle ~8 m) entlang einer Sperre. */
function dichtePunkte(m) {
  const pts = m.strecke && m.strecke.length >= 2 ? m.strecke : [[m.lat, m.lng]];
  const kx = 111320 * Math.cos(pts[0][0] * Math.PI / 180), ky = 110540;
  const dicht = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], d = Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * ky), n = Math.max(1, Math.ceil(d / 8));
    for (let t = 1; t <= n; t++) dicht.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]);
  }
  return dicht;
}
/** Rechtecke für TomTom: die Sperren (in dieser Reihenfolge) teilen sich 10 Rechtecke. Rund um die Anfragepunkte
 *  bleibt ein Stück frei (rad m, mindestens so viel, dass kein Punkt in einem Rechteck liegt). Jedes Stück bekommt
 *  erst ein Rechteck, die übrigen gehen an die Stücke mit den längsten Teilen; ein Teil ist das Rechteck um seine
 *  Punkte (±12 m). */
function sperrPlan(reihe, punkte, rad) {
  const ky = 110540;
  const stuecke = [];                               // { m, pts }
  for (const m of reihe) {
    const kx = 111320 * Math.cos(m.lat * Math.PI / 180);
    const frei = q => punkte.every(p => Math.hypot((q[1] - p.lng) * kx, (q[0] - p.lat) * ky) > rad + MEIDEN_M * 1.5 + 2);
    let lauf = [];
    for (const q of dichtePunkte(m)) {
      if (frei(q)) lauf.push(q);
      else { if (lauf.length) stuecke.push({ m, pts: lauf }); lauf = []; }
    }
    if (lauf.length) stuecke.push({ m, pts: lauf });
    if (stuecke.length >= 10) break;
  }
  const teil = stuecke.slice(0, 10).map(s => ({ ...s, k: 1, max: Math.max(1, Math.ceil(s.pts.length / 3)) }));
  let rest = 10 - teil.length;
  while (rest > 0) {
    let w = null;
    for (const t of teil) if (t.k < t.max && (!w || t.pts.length / t.k > w.pts.length / w.k)) w = t;
    if (!w) break;
    w.k++; rest--;
  }
  const rechtecke = [];
  for (const t of teil) {
    const kx = 111320 * Math.cos(t.pts[0][0] * Math.PI / 180), dlat = MEIDEN_M / ky, dlng = MEIDEN_M / kx;
    for (let i = 0; i < t.k; i++) {
      const a = Math.floor(i * (t.pts.length - 1) / t.k), b = Math.ceil((i + 1) * (t.pts.length - 1) / t.k);
      const z = t.pts.slice(a, b + 1);
      const la = z.map(q => q[0]), ln = z.map(q => q[1]);
      rechtecke.push({ s: Math.min(...la) - dlat, n: Math.max(...la) + dlat, w: Math.min(...ln) - dlng, o: Math.max(...ln) + dlng });
    }
  }
  return { rechtecke, dabei: new Set(teil.map(t => t.m)) };
}
/** Abstand eines Punkts zum Rechteck in Metern (0 = drin). */
function rechteckAbstandM(r, q) {
  const dy = Math.max(r.s - q.lat, 0, q.lat - r.n) * 110540;
  const dx = Math.max(r.w - q.lng, 0, q.lng - r.o) * 111320 * Math.cos(q.lat * Math.PI / 180);
  return Math.hypot(dx, dy);
}
const alsTomTomRechteck = r => ({ southWestCorner: { latitude: +r.s.toFixed(6), longitude: +r.w.toFixed(6) },
  northEastCorner: { latitude: +r.n.toFixed(6), longitude: +r.o.toFixed(6) } });

/** Wo gesucht wird, der Reihe nach: 1. sichtbarer Kartenausschnitt (Karte offen), 2. aktuelle Position (GPS der
 *  letzten 2 min), 3. letzte bekannte Position. */
function suchMitte() {
  if (karte && ansicht === 'fahrt') { const c = karte.getCenter(); return { lat: c.lat, lng: c.lng }; }
  if (letztePos && Date.now() - letzteGpsZeit < 120000) return letztePos;
  return letztePos || IASI;
}
async function sucheOrte(text) {
  const p = suchMitte();
  const q = new URLSearchParams({ key: einst.key, limit: 20, language: tomtomSprache(), lat: p.lat, lon: p.lng });
  const d = await holeJson(`https://api.tomtom.com/search/2/search/${encodeURIComponent(text)}.json?${q}`);
  return (d.results || []).map(r => {
    const adr = (r.address || {}).freeformAddress || '';
    const name = (r.poi || {}).name;
    return { name: name || adr, adresse: name ? adr : '', lat: r.position.lat, lng: r.position.lon };
  });
}

// Allgemeine Suche („Lidl“): alle Treffer im Umkreis von 10 km um die Suchmitte (suchMitte). Nächste zuerst.
const UMKREIS_M = 10000;
async function sucheUmkreis(text) {
  const p = suchMitte();
  const q = new URLSearchParams({ key: einst.key, limit: 100, language: tomtomSprache(), lat: p.lat, lon: p.lng,
    radius: UMKREIS_M, typeahead: 'false' });
  const d = await holeJson(`https://api.tomtom.com/search/2/search/${encodeURIComponent(text)}.json?${q}`);
  const m = o => { const g = Math.PI / 180, x = (o.lng - p.lng) * g * Math.cos((o.lat + p.lat) / 2 * g), y = (o.lat - p.lat) * g; return Math.hypot(x, y) * 6371000; };
  return (d.results || []).map(r => {
    const adr = (r.address || {}).freeformAddress || '';
    const name = (r.poi || {}).name;
    return { name: name || adr, adresse: name ? adr : '', lat: r.position.lat, lng: r.position.lon };
  }).filter(o => m(o) <= UMKREIS_M * 1.05).sort((a, b) => m(a) - m(b));
}
// Treffer der allgemeinen Suche als grüne Nadeln auf der Karte; Tipp = Pin-Box wie bei der normalen Nadel.
// Bleiben stehen, wenn die Suchbox zuklappt – weg mit ✕ im Suchfeld, „+“ (neue Planung) oder dem Ende der Fahrt.
let trefferMarken = [];
const TREFFER_SVG = '<svg viewBox="0 0 28 38" aria-hidden="true"><path d="M14 37 C14 37 2 22 2 13.5 A12 12 0 0 1 26 13.5 C26 22 14 37 14 37 Z" fill="#1f9d4c" stroke="#fff" stroke-width="2.5"/><circle cx="14" cy="13.5" r="4.2" fill="#fff"/></svg>';
function loescheTrefferMarken() { trefferMarken.forEach(m => m.remove()); trefferMarken = []; }
function zeigeTrefferMarken(liste) {
  loescheTrefferMarken();
  if (!karte || !F || !liste.length) return;
  for (const o of liste) {
    const el = document.createElement('div');
    el.className = 'treffermarke';
    el.innerHTML = TREFFER_SVG;
    el.addEventListener('click', ev => { ev.stopPropagation(); zeigeOrtAufKarte(o, false); });
    trefferMarken.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([o.lng, o.lat]).addTo(karte));
  }
  // Karte so, dass alle Treffer unter der (offenen) Trefferliste zu sehen sind
  const b = new maplibregl.LngLatBounds();
  liste.forEach(o => b.extend([o.lng, o.lat]));
  const kopf = $('#kopf').getBoundingClientRect(), r = karte.getContainer().getBoundingClientRect();
  const oben = Math.min(Math.max(70, kopf.bottom - r.top + 16), r.height - 220);
  F.folgen = false;
  zielFolgteVorher = false;
  $('#zentrieren').hidden = false;
  karte.fitBounds(b, { padding: { top: oben, bottom: 90, left: 40, right: 40 }, maxZoom: 16, pitch: 0, bearing: 0, duration: 400 });
}

// ------------------------------------------------------------ Geometrie (lokal in Metern)

let breite0 = 47;
function xy(lat, lng) { return [lng * 111320 * Math.cos(breite0 * Math.PI / 180), lat * 110540]; }

/** Nächster Punkt auf der Linie zwischen Segment von..bis. */
function naechster(x, y, pts, von, bis) {
  let best = { dist: Infinity, i: von, t: 0 };
  for (let i = von; i < bis; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    if (d < best.dist) best = { dist: d, i, t };
  }
  return best;
}
const versatzIn = (G, n) => G.kum[n.i] + n.t * (G.kum[n.i + 1] - G.kum[n.i]);
const versatz = n => versatzIn(F, n);

/** Führung aus einer TomTom-Route: Linie, Meter entlang der Linie, Abbiege-Anweisungen. */
function baueFuehrung(e) {
  const G = { linie: e.linie, xy: e.linie.map(p => xy(p[0], p[1])), kum: [0],
              idx: 0, fortschritt: 0, angesagt: new Set(), abseitsZaehler: 0 };
  for (let i = 1; i < G.xy.length; i++) {
    G.kum.push(G.kum[i - 1] + Math.hypot(G.xy[i][0] - G.xy[i - 1][0], G.xy[i][1] - G.xy[i - 1][1]));
  }
  G.gesamt = G.kum[G.kum.length - 1];
  // dieselbe Länge in Karten-Einheiten (Mercator): so misst MapLibre den Fortschritt entlang der Linie
  const mx = p => [p[1] * Math.PI / 180, Math.log(Math.tan(Math.PI / 4 + p[0] * Math.PI / 360))];
  G.kumM = [0];
  for (let i = 1; i < e.linie.length; i++) {
    const a = mx(e.linie[i - 1]), b = mx(e.linie[i]);
    G.kumM.push(G.kumM[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  // ohne Start, Wegpunkt-Meldungen und Ziel – das Ziel sagen wir selbst an
  G.anw = e.anweisungen
    .filter((a, i) => i > 0 && a.idx != null && !/^(WAYPOINT|ARRIVE|DEPART)/.test(a.art) && a.text)
    .map(a => ({ ...a, off: G.kum[Math.min(a.idx, G.kum.length - 1)] }));
  // Höchstgeschwindigkeit je Abschnitt, in Metern entlang der Linie
  const k = i => G.kum[Math.min(i, G.kum.length - 1)];
  G.tempo = (e.tempo || []).map(t => ({ von: k(t.von), bis: k(t.bis), kmh: t.kmh })).filter(t => t.bis > t.von);
  return G;
}

// ------------------------------------------------------------ Seiten: Home links, Karte rechts

let ansicht = 'home';
const SCHIEBEN_MS = 300;

function zeigeStart() {
  ansicht = 'home';
  setTimeout(hereSteuern, 0);
  beendeWahl(false);
  beendeFavEdit();                  // Nadel und Options-Kasten gehören zur Karte, nicht auf den Home-Screen
  document.body.classList.remove('zeigt-fahrt');
  $('#parkhome').hidden = !parken;
  zeigeKacheln();
  if (!einst.key) $('#einstellungen').open = true;
  $('#key').value = einst.key;
  $('#here').checked = !!einst.here;
  $('#herekey').value = einst.hereKey || '';
  $('#ton').checked = einst.ton;
  $('#verkehrkarte').checked = einst.verkehrkarte;
  $('#stempelan').checked = !!einst.stempel;
  $('#marker').value = einst.marker;
  $('#sprache').value = einst.sprache || 'en';
  berechneVorab();
}

function zeigeFahrt() {
  ansicht = 'fahrt';
  setTimeout(hereSteuern, 0);
  document.body.classList.add('zeigt-fahrt');
  setTimeout(() => {
    if (!karte) return;
    karte.resize();
    folgeKamera(true);
  }, SCHIEBEN_MS + 20);
}

// Öffnen der App: Sie kommt so wieder, wie man sie verlassen hat (Ansicht, Route, Planung) – wenn Android sie neu
// anlegt (?wieder=1) oder sie zuletzt vor weniger als 12 h benutzt wurde. Nötig, weil manche Telefone (Xiaomi)
// Apps im Hintergrund ganz beenden: Das Öffnen sieht dann aus wie ein Neustart. Erst nach längerer Pause beginnt
// sie leer auf dem Startbildschirm.
const PAUSE_MS = Date.now() - lade('pauseZeit', 0);
const WIEDER = /[?&]wieder=1/.test(location.search) || PAUSE_MS < 12 * 3600000;
if (!WIEDER) speichere('aktiveFahrt', null);

// ------------------------------------------------------------ Home: Kacheln

// Vorab berechnete aktuelle Fahrzeiten: 'r:<id>' / 'f:<id>' -> { zeit, laenge, stand }
const vorab = {};
let vorabLaeuft = false, vorabStand = 0, vorabNochmal = false;
const VORAB_MS = 120000;

const fahrzeit = s => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
};
const kmKurz = m => m >= 10000 ? `${Math.round(m / 1000)} km` : `${dez((m / 1000).toFixed(1))} km`;

function kachelInfo(schluessel, ersatz) {
  const v = vorab[schluessel];
  return v ? `${v.ungefaehr ? '≈ ' : ''}${fahrzeit(Math.max(60, v.zeit))} · ${kmKurz(v.laenge)}` : ersatz;
}
function setzeKachelInfo(schluessel, text) {
  const el = document.querySelector(`[data-schluessel="${CSS.escape(schluessel)}"] small`);
  if (el) el.textContent = text;
}

/** Aktuelle Fahrzeit für alle Routen (wie geplant) und Favoriten (ab hier) – nacheinander, schonend. */
async function berechneVorab(erzwingen = false) {
  if (vorabLaeuft) { if (erzwingen) vorabNochmal = true; return; }   // läuft schon: danach nochmal
  if (!einst.key || ansicht !== 'home') return;
  if (!erzwingen && Date.now() - vorabStand < VORAB_MS) return;
  vorabLaeuft = true;
  vorabStand = Date.now();
  const auftraege = [
    ...routen.map(r => ({ k: 'r:' + r.id, r, punkte: r.punkte, linie: linieGueltig(r) ? r.linie.flat() : null })),
    ...(letztePos ? favoriten.map(f => ({ k: 'f:' + f.id, punkte: [letztePos, f] })) : []),
  ];
  for (const a of auftraege) {
    if (ansicht !== 'home') break;
    try {
      // Routen mit Anweisungen: deren Zwischenzeiten verteilen die Fahrzeit auf die Stücke zwischen den Stopps
      const e = await tomtom(a.punkte, !!a.r && stempelAn(), a.linie ? { linie: a.linie } : {});
      vorab[a.k] = { zeit: e.zeit + (a.r ? stempelZuschlagRoute(a.r, e) : 0), laenge: e.laenge, ungefaehr: a.k.startsWith('f:') && posUngefaehr };
      setzeKachelInfo(a.k, kachelInfo(a.k, ''));
    } catch { /* Kachel behält bisherige Info */ }
    await new Promise(r => setTimeout(r, 350));
  }
  vorabLaeuft = false;
  if (vorabNochmal) { vorabNochmal = false; berechneVorab(true); }
}
setInterval(() => { if (!document.hidden) berechneVorab(); }, 30000);

// Home: Routen und Favoriten in EINER Liste, frei mischbar. Die Reihenfolge steht als Schlüssel-Liste
// ('r:<id>' / 'f:<id>') im Speicher; Neues kommt nach oben.
function homeFolge() {
  const alle = new Map([...routen.map(r => ['r:' + r.id, r]), ...favoriten.map(f => ['f:' + f.id, f])]);
  let gemerkt = lade('reihenfolge', null);
  if (!gemerkt) { gemerkt = [...alle.keys()]; speichere('reihenfolge', gemerkt); }   // erster Lauf: Reihenfolge wie bisher
  const folge = gemerkt.filter(k => alle.has(k));
  let neu = false;
  for (const k of alle.keys()) if (!folge.includes(k)) { folge.unshift(k); neu = true; }   // Neues kommt nach oben
  if (neu) speichere('reihenfolge', folge);                                                // … und bleibt dort stehen
  return folge.map(k => ({ k, o: alle.get(k) }));
}
function zeigeKacheln() {
  const liste = $('#routenliste');
  liste.innerHTML = '';
  $('#favliste').innerHTML = !favoriten.length && !routen.length
    ? '<p class="leer">No routes or favorites yet – tap + to pick places on the map.</p>' : '';
  const folge = homeFolge();
  folge.forEach(({ k, o }) => {
    let d;
    if (k[0] === 'r') {
      const r = o;
      d = baueKachel(k, r.name, kachelInfo(k, r.laenge_m ? `… · ${kmKurz(r.laenge_m)}` : '…'), 'route');
      kachelGesten(d, {
        tippen: () => { fahrModus(); starteFahrt(r); },
        halten: () => zeigeMenue(r.name, {
          google: () => oeffneLink(googleRoute(r.punkte), r.punkte.length - 2),
          teilen: () => teile(`${r.name}: ${googleRoute(r.punkte)}`),
          bearbeiten: () => bearbeiteRoute(r),
          umbenennen: () => benenneUm(r, 'routen'),
          loeschen: () => loesche(routen, r, 'routen', `Delete route "${r.name}"?`, zeigeKacheln),
        }),
      });
    } else {
      const f = o;
      d = baueKachel(k, f.name, kachelInfo(k, letztePos ? '…' : 'no GPS yet'), 'fav');
      kachelGesten(d, {
        tippen: () => { fahrModus(); fahreZu(f); },
        halten: () => zeigeMenue(f.name, {
          google: () => oeffneLink(googleZiel(f), 0),
          teilen: () => teile(`${f.name}: ${googleOrt(f)}`),
          bearbeiten: () => bearbeiteFavorit(f),
          umbenennen: () => benenneUm(f, 'favoriten'),
          loeschen: () => loesche(favoriten, f, 'favoriten', `Delete favorite "${f.name}"?`, zeigeKacheln),
        }),
      });
    }
    d.querySelector('.griff').addEventListener('pointerdown', e => sortiere(e, d, liste, (start, ziel) => {
      const keys = folge.map(x => x.k);
      keys.splice(ziel, 0, keys.splice(start, 1)[0]);
      speichere('reihenfolge', keys);
    }, zeigeKacheln));
    liste.appendChild(d);
  });
}
/** Route oder Favorit direkt auf dem Home-Screen umbenennen (lang drücken → Rename). */
function benenneUm(eintrag, speicherName) {
  const name = (prompt(speicherName === 'routen' ? 'Route name:' : 'Favorite name:', eintrag.name) || '').trim();
  if (!name || name === eintrag.name) return;
  if (speicherName === 'routen' && routen.some(x => x !== eintrag && x.name === name)) { alert(`A route named "${name}" already exists`); return; }
  eintrag.name = name;
  eintrag.geaendert = new Date().toISOString();
  speichere(speicherName, speicherName === 'routen' ? routen : favoriten);
  // läuft genau diese Route gerade: Name in der Fahrt mitziehen
  if (speicherName === 'routen' && F && F.route.id === eintrag.id) { F.route.name = name; zeigePlan(); merkeAktiveFahrt(F.route, F.geaendert); }
  zeigeKacheln();
}
const zeigeRouten = zeigeKacheln, zeigeFavoriten = zeigeKacheln;

// Route: grüne Abzweigung (Y), weiß unterlegt; Favorit: gelber Stern
const SYMBOL = {
  route: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 21 V13 L5.5 4.5 M12 13 L18.5 4.5" stroke="#fff" stroke-width="6.4"/>' +
    '<path d="M12 21 V13 L5.5 4.5 M12 13 L18.5 4.5" stroke="#12a84a" stroke-width="3.4"/></g></svg>',
  fav: '★',
};
function baueKachel(schluessel, name, info, art) {
  const d = document.createElement('div');
  d.className = 'kachel ' + art;
  d.dataset.schluessel = schluessel;
  d.innerHTML = `<span class="griff">≡</span><span class="symbol">${SYMBOL[art]}</span><span class="name" translate="no"><b></b><small></small></span>`;
  d.querySelector('b').textContent = name;
  d.querySelector('small').textContent = info;
  return d;
}

/** Kachel antippen = losfahren, lang drücken = löschen anbieten. Scrollen bricht ab. */
function kachelGesten(el, { tippen, halten }) {
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.griff')) return;
    const sx = e.clientX, sy = e.clientY, id = e.pointerId;
    let erledigt = false;
    el.classList.add('halten');
    const timer = setTimeout(() => {
      erledigt = true;
      aufraeumen();
      if (window.Android && Android.vibriere) Android.vibriere(40);
      halten();
    }, 700);
    const bewege = ev => {
      if (ev.pointerId === id && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) { erledigt = true; aufraeumen(); }
    };
    const ende = ev => {
      if (ev.pointerId !== id) return;
      aufraeumen();
      if (!erledigt && ev.type === 'pointerup') tippen();
    };
    function aufraeumen() {
      clearTimeout(timer);
      el.classList.remove('halten');
      document.removeEventListener('pointermove', bewege);
      document.removeEventListener('pointerup', ende);
      document.removeEventListener('pointercancel', ende);
    }
    document.addEventListener('pointermove', bewege);
    document.addEventListener('pointerup', ende);
    document.addEventListener('pointercancel', ende);
  });
}

// ------------------------------------------------------------ Menü: Google Maps, Teilen, Bearbeiten, Löschen

const gk = p => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const MAX_GOOGLE = 9;
function googleRoute(punkte) {
  const q = new URLSearchParams({ api: '1', origin: gk(punkte[0]), destination: gk(punkte[punkte.length - 1]), travelmode: 'driving' });
  const mitte = punkte.slice(1, -1);
  if (mitte.length) q.set('waypoints', mitte.map(gk).join('|'));
  return 'https://www.google.com/maps/dir/?' + q;
}
const googleZiel = f => `https://www.google.com/maps/dir/?api=1&destination=${gk(f)}&travelmode=driving`;
const googleOrt = f => `https://www.google.com/maps/search/?api=1&query=${gk(f)}`;

function oeffneLink(url, zwischenpunkte) {
  if (zwischenpunkte > MAX_GOOGLE) {
    startStatus(`This route has ${zwischenpunkte} via points – Google Maps accepts at most ${MAX_GOOGLE}.`, true);
  }
  location.href = url;   // Java öffnet Google Maps
}
function teile(text) {
  if (window.Android && Android.teile) Android.teile(text);
  else if (navigator.share) navigator.share({ text }).catch(() => {});
  else prompt('Copy link:', text);
}

let menueAktionen = {}, menueOffen = 0, menueZu = null;
const MENUE_STANDARD = $('#menue .blatt').innerHTML;
/** Blatt von unten mit Knöpfen. knoepfe = [[aktion, Text, Klasse?, Erklärung?], …]; ohne → Kachel-Menü. */
function zeigeMenue(titel, aktionen, knoepfe = null, nachZu = null) {
  const blatt = $('#menue .blatt');
  blatt.innerHTML = MENUE_STANDARD;
  if (knoepfe) setzeMenueKnoepfe(knoepfe);
  menueAktionen = aktionen;
  if (menueZu) { const zu = menueZu; setTimeout(() => zu(null), 0); }   // noch offene Frage: „nichts gewählt“
  menueZu = nachZu;
  menueOffen = Date.now();
  $('#menuetitel').textContent = titel;
  $('#menue').hidden = false;
}
function schliesseMenue(aktion) {
  $('#menue').hidden = true;
  const fn = aktion && menueAktionen[aktion];
  const zu = menueZu;
  menueZu = null;
  setTimeout(() => { if (zu) zu(aktion || null); if (fn) fn(); }, 50);
}
$('#menue').addEventListener('click', e => {
  if (Date.now() - menueOffen < 450) return;   // Klick vom Loslassen nach dem langen Druck
  const b = e.target.closest('button');
  if (!b && e.target.id !== 'menue') return;      // Klick ins Blatt, aber nicht auf einen Knopf
  schliesseMenue(b && b.dataset.aktion);
});
/** Auswahl als Promise: liefert die Aktion des gewählten Knopfs oder null (Abbrechen, daneben, Zurück-Taste). */
const waehle = (titel, knoepfe) => new Promise(fertig => zeigeMenue(titel, {}, knoepfe, fertig));
function setzeMenueKnoepfe(knoepfe) {
  const blatt = $('#menue .blatt');
  blatt.querySelectorAll('button').forEach(b => b.remove());
  for (const [aktion, text, klasse, erklaerung] of knoepfe) {
    const b = document.createElement('button');
    b.dataset.aktion = aktion;
    if (klasse) b.className = klasse;
    b.textContent = text;
    if (erklaerung) { const s = document.createElement('small'); s.textContent = erklaerung; b.append(s); }
    blatt.append(b);
  }
}
/** Abfrage mit Namensfeld unter dem Titel (Speichern-Dialog). knoepfeFuer(name) liefert die Knöpfe zum gerade
 *  eingetippten Namen – sie werden bei jeder Eingabe neu gebaut. Liefert { wahl, name }; wahl null = nichts gewählt. */
function waehleMitNamen(titel, name, knoepfeFuer, platzhalter = 'Route name') {
  return new Promise(fertig => {
    const feld = document.createElement('input');
    zeigeMenue(titel, {}, knoepfeFuer(name), w => fertig({ wahl: w, name: feld.value.trim() }));
    feld.className = 'menuename';
    feld.value = name;
    feld.placeholder = platzhalter;
    feld.autocomplete = 'off';
    feld.spellcheck = false;
    feld.addEventListener('input', () => setzeMenueKnoepfe(knoepfeFuer(feld.value.trim())));
    feld.addEventListener('keydown', e => { if (e.key === 'Enter') feld.blur(); });
    $('#menuetitel').after(feld);
  });
}

function loesche(liste, eintrag, speicherName, frage, neuZeichnen) {
  if (!confirm(frage)) return;
  liste.splice(liste.indexOf(eintrag), 1);
  speichere(speicherName, liste);
  neuZeichnen();
}

/** Kachel am Griff ziehen: sie gleitet mit dem Finger, die anderen weichen live aus. */
function sortiere(ev, el, liste, umsetzen, neuZeichnen) {
  ev.preventDefault();
  const kacheln = [...liste.querySelectorAll('.kachel')];
  const start = kacheln.indexOf(el);
  if (start < 0 || kacheln.length < 2) return;
  const r0 = kacheln[0].getBoundingClientRect(), r1 = kacheln[1].getBoundingClientRect();
  const schritt = r1.top - r0.top;
  const scroller = $('#start');
  const id = ev.pointerId, sy = ev.clientY, scroll0 = scroller.scrollTop;
  let ziel = start, rollen = 0, letzteY = sy;
  el.classList.add('gezogen');
  kacheln.forEach(k => { if (k !== el) k.style.transition = 'transform .2s ease'; });

  const anordnen = () => {
    const dy = letzteY - sy + (scroller.scrollTop - scroll0);
    el.style.transform = `translateY(${dy}px) scale(1.03)`;
    ziel = Math.max(0, Math.min(kacheln.length - 1, start + Math.round(dy / schritt)));
    kacheln.forEach((k, i) => {
      if (k === el) return;
      let v = 0;
      if (start < ziel && i > start && i <= ziel) v = -schritt;
      if (start > ziel && i < start && i >= ziel) v = schritt;
      k.style.transform = v ? `translateY(${v}px)` : '';
    });
  };
  const rollTimer = setInterval(() => { if (rollen) { scroller.scrollBy(0, rollen); anordnen(); } }, 30);
  const bewege = e => {
    if (e.pointerId !== id) return;
    letzteY = e.clientY;
    rollen = e.clientY < 70 ? -12 : e.clientY > innerHeight - 70 ? 12 : 0;
    anordnen();
  };
  const ende = e => {
    if (e.pointerId !== id) return;
    clearInterval(rollTimer);
    document.removeEventListener('pointermove', bewege);
    document.removeEventListener('pointerup', ende);
    document.removeEventListener('pointercancel', ende);
    // gezogene Kachel gleitet auf ihren neuen Platz, dann neu aufbauen
    el.style.transition = 'transform .15s ease';
    el.classList.remove('gezogen');
    el.style.transform = `translateY(${(ziel - start) * schritt}px)`;
    setTimeout(() => {
      if (ziel !== start && e.type === 'pointerup') {
        umsetzen(start, ziel);
      }
      neuZeichnen();
    }, 160);
  };
  document.addEventListener('pointermove', bewege);
  document.addEventListener('pointerup', ende);
  document.addEventListener('pointercancel', ende);
}

// ------------------------------------------------------------ Favorit bearbeiten (eigene Seite)


/** Favorit auf der Vollbildkarte bearbeiten: Stern ziehen (oder Nadel → „Move here“), Name im Namensfeld, ✓ speichert. */
let favEdit = null, favEditMarke = null;
function bearbeiteFavorit(f) {
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  planAn = true;
  oeffneKarte();
  favEdit = { f, lat: f.lat, lng: f.lng };
  zeigeFavMarke();
  zeigePlan();
  zeigeStelle(f, 16.5);
}
function zeigeFavMarke() {
  favEditMarke?.remove();
  favEditMarke = null;
  if (!favEdit || !karte) return;
  const el = document.createElement('div');
  el.className = 'favmarke';
  el.textContent = '★';
  el.addEventListener('pointerdown', ev => starteZug(ev, { art: 'fav', name: favEdit.f.name }));
  el.addEventListener('click', ev => ev.stopPropagation());
  favEditMarke = new maplibregl.Marker({ element: el }).setLngLat([favEdit.lng, favEdit.lat]).addTo(karte);
}
/** Runde 75: Namen von Marken stehen nicht mehr daneben, sondern erscheinen beim Antippen im Statusfeld über dem
 *  Zentrieren-Knopf (wie bei Meldungen und Themen-Marken). Erster Tipp = Name; zweiter Tipp, solange der Name dort
 *  steht, = die bisherige Aktion (z. B. „Remove this stop?“). Marken ohne echten Namen fragen gleich. */
let namenTipp = null;
function zeigeMarkenName(schluessel, name) {
  name = (name || '').trim();
  if (!name || /^Map point -?\d/.test(name) || name === 'Dropped pin') return false;
  if (namenTipp === schluessel && fahrtStatusEn === name) { namenTipp = null; return false; }
  namenTipp = schluessel;
  fahrtStatus(name);
  return true;
}
function beendeFavEdit() { favEdit = null; favEditMarke?.remove(); favEditMarke = null; }
/** Gespeicherte Route auf der Karte bearbeiten (Home → Edit): Route zeigen, Namensfeld offen. */
function bearbeiteRoute(r) {
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  planAn = true;
  starteFahrt(r);
  F.folgen = false;
  $('#zentrieren').hidden = false;
}

// Zuletzt gewählte Ziele (höchstens 100, neuestes zuerst; dieselbe Stelle rückt nach vorn statt doppelt)
let verlauf = lade('verlauf', []);
const VERLAUF_MAX = 100;
function merkeZiel(o) {
  if (!o || o.lat == null) return;
  const nah = x => Math.abs(x.lat - o.lat) < 3e-4 && Math.abs(x.lng - o.lng) < 4e-4;     // ~30 m
  const alt = verlauf.find(nah);
  verlauf = [{ name: o.name || (alt && alt.name) || 'Dropped pin', adresse: o.adresse || (alt && alt.adresse) || '',
    lat: o.lat, lng: o.lng, zeit: Date.now() }, ...verlauf.filter(x => !nah(x))].slice(0, VERLAUF_MAX);
  speichere('verlauf', verlauf);
}

// Suche („Where to weasel?“) – auf dem Home-Screen (Treffer = hinfahren) und, beim Planen, oben auf der Karte
// (Treffer = Karte dorthin, Options-Kasten klappt auf). Drei Reiter: Haus = Adresssuche, Uhr = letzte Ziele,
// Stern = Favoriten. Der Text im Feld sucht im Haus-Reiter bei TomTom, in den anderen filtert er die Liste.
const REITER = [
  ['suche', 'Search', '<svg viewBox="0 0 24 24"><path d="M3.5 11 L12 4 L20.5 11 M6 9.5 V20 H10 V14.5 H14 V20 H18 V9.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>'],
  ['verlauf', 'Recent', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7 V12 L15.5 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'],
  ['favs', 'Favorites', '<svg viewBox="0 0 24 24"><path d="M12 3.5 L14.6 9 L20.5 9.6 L16 13.6 L17.3 19.5 L12 16.5 L6.7 19.5 L8 13.6 L3.5 9.6 L9.4 9 Z" fill="currentColor"/></svg>'],
];
const AN_STRECKE_M = 150;
function luftlinie(a, b) {
  const g = Math.PI / 180, x = (b.lng - a.lng) * g * Math.cos((a.lat + b.lat) / 2 * g), y = (b.lat - a.lat) * g;
  const m = Math.hypot(x, y) * 6371000;
  return m < 950 ? abstand(m) : kmKurz(m);
}
/** Liegt der Ort höchstens 150 m neben dem Teil der Route, der noch vor uns liegt? */
function anStrecke(o) {
  if (!F || !F.linie || F.ziel || F.route.leer) return false;
  const [x, y] = xy(o.lat, o.lng);
  return naechster(x, y, F.xy, Math.min(F.idx, F.xy.length - 2), F.xy.length - 1).dist <= AN_STRECKE_M;
}
function richteSucheEin({ feld, leeren, liste, wahl, meldung, los = null, umkreis = null, beimLeeren = null }) {
  let timer = null, nr = 0, reiter = 'suche', offen = false, treffer = null, trefferText = '', allgemein = false;
  const huelle = feld.closest('.suche, #kartensuche');
  const leiste = document.createElement('div');
  leiste.className = 'suchreiter';
  leiste.hidden = true;
  leiste.innerHTML = REITER.map(([k, t, svg]) => `<button data-r="${k}" title="${t}">${svg}</button>`).join('');
  liste.before(leiste);
  // Reiter antippen: Feld behält den Fokus (Tastatur bleibt), Liste wechselt
  leiste.querySelectorAll('button').forEach(k => {
    k.addEventListener('pointerdown', e => e.preventDefault());
    k.onclick = () => { reiter = k.dataset.r; zeige(); };
  });
  const schliesse = () => { offen = false; leiste.hidden = true; liste.innerHTML = ''; };
  const leere = () => { feld.value = ''; leeren.hidden = true; if (los) los.hidden = true; feld.blur(); nr++; treffer = null; allgemein = false; schliesse(); };
  leeren.onclick = () => { leere(); if (beimLeeren) beimLeeren(); };
  const istFav = o => favoriten.some(f => Math.abs(f.lat - o.lat) < 1e-5 && Math.abs(f.lng - o.lng) < 1e-5);
  const zeile = (o, mitStern = true) => {
    // Zeile antippen = wählen; Stern leer = als Favorit speichern, Stern voll = ist schon einer
    const z = document.createElement('div');
    z.className = 'trefferzeile';
    z.innerHTML = '<button class="hin" translate="no"><b></b><small></small></button><button class="weit"></button>' + (mitStern ? '<button class="fav" title="Save as favorite">☆</button>' : '');
    z.querySelector('b').textContent = o.name;
    z.querySelector('small').textContent = o.adresse || '';
    z.querySelector('.hin').onclick = z.querySelector('.weit').onclick = () => {
      const w = { ...o };
      // aus der allgemeinen Suche: Text bleibt stehen (✕ räumt später auch die grünen Punkte weg), Liste zu
      if (allgemein && trefferText === feld.value.trim()) { schliesse(); feld.blur(); } else leere();
      wahl(w);
    };
    // rechts: Luftlinie ab hier, darunter „on route“, wenn der Ort an der noch offenen Strecke liegt
    const weit = z.querySelector('.weit');
    if (letztePos) weit.innerHTML = `<span translate="no">${luftlinie(letztePos, o)}</span>`;
    if (anStrecke(o)) weit.insertAdjacentHTML('beforeend', '<i>on route</i>');
    weit.hidden = !weit.innerHTML;
    const stern = z.querySelector('.fav');
    if (stern) {
      if (istFav(o)) { stern.textContent = '★'; stern.classList.add('an'); }
      stern.addEventListener('pointerdown', e => e.preventDefault());
      stern.onclick = () => {
        if (istFav(o)) { meldung(`"${o.name}" is already a favorite.`); return; }
        if (!merkeFavorit(o)) return;
        stern.textContent = '★';
        stern.classList.add('an');
      };
    }
    return z;
  };
  const leerText = t => { const p = document.createElement('p'); p.className = 'leer'; p.textContent = t; liste.appendChild(p); };
  function zeige() {
    if (!offen) return;
    leiste.hidden = false;
    leiste.querySelectorAll('button').forEach(k => k.classList.toggle('an', k.dataset.r === reiter));
    liste.innerHTML = '';
    const text = feld.value.trim(), t = text.toLowerCase();
    const passt = o => !t || (o.name + ' ' + (o.adresse || '')).toLowerCase().includes(t);
    if (reiter === 'suche') {
      if (text.length < 3) leerText('Type an address or place');
      else if (!treffer || trefferText !== text) leerText('Searching …');
      else if (!treffer.length) leerText(allgemein ? 'Nothing found within 10 km.' : 'Nothing found.');
      else {
        if (allgemein) leerText(`${treffer.length} within 10 km – marked green on the map`);
        treffer.forEach(o => liste.appendChild(zeile(o)));
      }
    } else if (reiter === 'verlauf') {
      const v = verlauf.filter(passt);
      if (!v.length) leerText(verlauf.length ? 'Nothing matches.' : 'No destinations yet.');
      v.forEach(o => liste.appendChild(zeile(o)));
    } else {
      const f = favoriten.filter(passt);
      if (!f.length) leerText(favoriten.length ? 'Nothing matches.' : 'No favorites yet.');
      f.forEach(x => liste.appendChild(zeile({ name: x.name, adresse: '', lat: x.lat, lng: x.lng }, false)));
    }
  }
  const oeffne = () => { offen = true; zeige(); };
  feld.addEventListener('focus', oeffne);
  // außerhalb des Suchkastens tippen schließt die Liste (der eingegebene Text bleibt stehen)
  document.addEventListener('pointerdown', e => { if (offen && !huelle.contains(e.target)) schliesse(); }, true);
  feld.addEventListener('input', () => {
    clearTimeout(timer);
    leeren.hidden = !feld.value;
    const text = feld.value.trim();
    nr++;
    offen = true;
    if (los) los.hidden = text.length < 3;
    if (trefferText !== text) allgemein = false;
    zeige();
    if (reiter !== 'suche' || text.length < 3) return;
    if (!einst.key) { meldung('Enter the TomTom key in Settings first.', true); return; }
    timer = setTimeout(async () => {
      const n = ++nr;
      try {
        const r = await sucheOrte(text);
        if (n !== nr) return;
        treffer = r; trefferText = text; allgemein = false;
        zeige();
      } catch (e) { meldung('Search failed: ' + e.message, true); }
    }, 400);
  });
  // Lupe bzw. Enter: allgemeine Suche – alle Treffer im Umkreis, Liste bleibt offen, Tastatur geht zu
  if (los && umkreis) {
    const starte = async () => {
      const text = feld.value.trim();
      if (text.length < 3) return;
      if (!einst.key) { meldung('Enter the TomTom key in Settings first.', true); return; }
      clearTimeout(timer);
      const n = ++nr;
      reiter = 'suche'; offen = true; allgemein = true; treffer = null; trefferText = '';
      feld.blur();
      zeige();
      try {
        const r = await umkreis(text);
        if (n !== nr) return;
        treffer = r; trefferText = text;
        zeige();
      } catch (e) { if (n === nr) { allgemein = false; meldung('Search failed: ' + e.message, true); } }
    };
    los.addEventListener('pointerdown', e => e.preventDefault());
    los.onclick = starte;
    feld.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); starte(); } });
  }
  // im Haus-Reiter nachträglich suchen, wenn man mit Text aus einem anderen Reiter wechselt
  leiste.querySelector('[data-r="suche"]').addEventListener('click', () => {
    const text = feld.value.trim();
    if (text.length >= 3 && trefferText !== text) feld.dispatchEvent(new Event('input'));
  });
}
/** Ort unter einem frei gewählten Namen als Favorit speichern; false = abgebrochen. */
function merkeFavorit(o) {
  const name = (prompt('Favorite name:', o.name) || '').trim();
  if (!name) return false;
  favoriten.push({ id: uid(), name, lat: o.lat, lng: o.lng, geaendert: new Date().toISOString() });
  speichere('favoriten', favoriten);
  zeigeFavoriten();
  vorabStand = 0;
  berechneVorab(true);
  if (ansicht !== 'home') fahrtStatus(`Saved "${name}" as favorite.`);
  return true;
}
richteSucheEin({ feld: $('#suchfeld'), leeren: $('#suchleeren'), liste: $('#treffer'), meldung: startStatus,
  wahl: o => { fahrModus(); fahreZu(o); } });
richteSucheEin({ feld: $('#ksuchfeld'), leeren: $('#ksuchleeren'), liste: $('#ktreffer'),
  meldung: t => fahrtStatus(t), wahl: o => zeigeOrtAufKarte(o),
  los: $('#ksuchlos'), beimLeeren: loescheTrefferMarken,
  umkreis: async text => { const r = await sucheUmkreis(text); zeigeTrefferMarken(r); return r; } });

// „+“ im Suchkasten: zur Vollbildkarte, Suchkasten kommt mit, Nadel ist scharf
$('#suchplus').onclick = () => {
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  planAn = true;
  speichere('aktiveFahrt', null);       // immer von vorn: leere Karte, die gerade geladene wird verworfen
  beendeFavEdit();
  $('#ksuchfeld').value = '';
  $('#ksuchleeren').hidden = $('#ksuchlos').hidden = true;
  loescheTrefferMarken();
  $('#ktreffer').innerHTML = '';
  beginne({ id: null, name: '', leer: true, frei: true, punkte: [] });
};
$('#kparkknopf').onclick = () => { if (parken && F) { beendeWahl(false); zeigeStelle(parken, 17); } };
// „P“ auf dem Home-Screen: flache Karte, auf den Parkplatz zentriert
$('#parkhome').onclick = () => {
  if (!parken) return;
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  oeffneKarte();
  zeigeStelle(parken, 17);
};

$('#key').onchange = e => { einst.key = e.target.value.trim(); speichere('einstellungen', einst); zeigeStart(); };
// HERE: Schalter und Schlüssel – aus oder ohne Schlüssel läuft alles nur mit TomTom
$('#here').onchange = e => { einst.here = e.target.checked; speichere('einstellungen', einst); hereSteuern(); };
$('#herekey').onchange = e => { einst.hereKey = e.target.value.trim(); speichere('einstellungen', einst); hereSteuern(); };
$('#hereinfo').onclick = () => { const h = $('#herehilfe'); h.hidden = !h.hidden; $('#hereinfo').classList.toggle('aktiv', !h.hidden); };
$('#ton').onchange = e => { einst.ton = e.target.checked; speichere('einstellungen', einst); };
$('#verkehrkarte').onchange = e => { einst.verkehrkarte = e.target.checked; speichere('einstellungen', einst); };
$('#sprache').onchange = e => {
  einst.sprache = e.target.value;
  speichere('einstellungen', einst);
  setzeSprache(einst.sprache);
  zeigeKacheln();     // Entfernungen mit Dezimalkomma bzw. -punkt neu
};
$('#keyinfo').onclick = () => { const h = $('#keyhilfe'); h.hidden = !h.hidden; $('#keyinfo').classList.toggle('aktiv', !h.hidden); };
$('#marker').onchange = e => {
  einst.marker = e.target.value;
  speichere('einstellungen', einst);
  ichMarke?.remove();          // beim nächsten GPS-Signal mit neuem Aussehen
  ichMarke = null;
};
window.weaselMeldung = t => startStatus(t, true);

// ------------------------------------------------------------ Fahrkarte (MapLibre)
// Vektorkarte von TomTom (Orbis) mit Live-Verkehr. Im Perspektiv-Modus dreht sich die Karte mit der
// Fahrtrichtung und ist nach vorn gekippt; im Draufsicht-Modus flach und eingenordet.

let karte = null, karteKey = null, ichMarke = null, karteBereit = Promise.resolve();
let richtungGlatt = null;            // geglättete Fahrtrichtung in Grad
const GEO_LEER = { type: 'FeatureCollection', features: [] };
const linieGeo = (punkte, eigenschaften = {}) => ({ type: 'Feature', properties: eigenschaften,
  geometry: { type: 'LineString', coordinates: punkte.map(p => [p[1], p[0]]) } });
const datenPuffer = {};

const hell = () => einst.dunkel ? 'dark' : 'light';
const kartenWunsch = () => einst.key + '|' + einst.verkehrkarte + '|' + einst.dunkel;
function stilUrl() {
  return `https://api.tomtom.com/maps/orbis/assets/styles/0.*/style.json?apiVersion=1&key=${einst.key}` +
    `&map=basic_street-${hell()}` + (einst.verkehrkarte ? `&trafficFlow=flow_relative-${hell()}` : '');
}

// Stark geneigte Karte: MapLibre spiegelt Marken, die HINTER der Kamera liegen, nach vorn an den Horizont – ein
// abgefahrener Stopp „folgt“ dann dem Auto. Darum alle Marken mitführen und solche ausblenden.
const alleMarken = new Set();
{
  const P = maplibregl.Marker.prototype, an = P.addTo, weg = P.remove;
  P.addTo = function (k) { const r = an.call(this, k); alleMarken.add(this); pruefeMarken([this]); return r; };
  P.remove = function () { alleMarken.delete(this); return weg.call(this); };
}
// Beim Fahren (geneigt, Karte folgt) tauchen gesetzte Symbole erst ab 600 m Entfernung auf, nicht schon am Horizont
const MARKEN_AB_M = 600, GESETZT = '.meidmarke, .parkmarke, .buchstabe, .ankerpunkt, .favmarke, .stoermarke';
function pruefeMarken(marken = alleMarken) {
  if (!karte) return;
  const t = karte.transform, M = t.pixelMatrix, W = t.worldSize;
  if (!M) return;
  const ich = F && F.folgen && F.linie && ansicht === 'fahrt' && !favEdit && ist3D() ? angezeigt : null;
  for (const m of marken) {
    const q = m.getLngLat();
    if (!q) continue;
    const c = maplibregl.MercatorCoordinate.fromLngLat(q);
    const tiefe = M[3] * c.x * W + M[7] * c.y * W + M[15];              // Abstand vor der Kamera, negativ = dahinter
    m.getElement().classList.toggle('hinten', tiefe < t.cameraToCenterDistance * 0.1);
    m.getElement().classList.toggle('fern', !!ich && m.getElement().matches(GESETZT) && abstandM(ich, q) > MARKEN_AB_M);
  }
}

function karteEinrichten() {
  const wunsch = kartenWunsch();
  if (karte && karteKey !== wunsch) { karte.remove(); karte = null; ichMarke = null; }
  if (!karte) {
    karteKey = wunsch;
    karte = new maplibregl.Map({
      container: 'karte', style: stilUrl(), center: [IASI.lng, IASI.lat], zoom: 13,
      maxPitch: 80, attributionControl: { compact: true },
    });
    richteAnkerZiehenEin();
    richteFingerEin();
    richteZielEin();
    karteBereit = new Promise(r => karte.once('load', r)).then(ebenenAnlegen);
    // Bewegt der Nutzer die Karte selbst (schieben, drehen, kippen), folgt sie nicht mehr automatisch
    for (const ev of ['dragstart', 'rotatestart', 'pitchstart']) {
      karte.on(ev, e => {
        if (!F || !e.originalEvent) return;
        // Zoomen mit zwei Fingern verschiebt die Karte nebenbei – das ist kein Wegschieben, also weiter folgen
        if (ev === 'dragstart' && e.originalEvent.touches && e.originalEvent.touches.length > 1) return;
        F.folgen = false;
        $('#zentrieren').hidden = false;
      });
    }
    // eigener Zoom bleibt beim Folgen: als Versatz zum automatischen Zoom
    karte.on('zoom', e => { if (F && e.originalEvent && zoomGlatt != null) F.zoomVersatz = Math.max(-4, Math.min(3, karte.getZoom() - zoomGlatt)); });
    setInterval(verkehrAuffrischen, VERKEHR_KACHELN_MS);
    karte.on('idle', ergaenzeMeidenStrecken);
    karte.on('move', () => pruefeMarken());
  }
  for (const id of ['route', 'stau', 'rueck', 'ziel', 'startp', 'vorschau']) setzeDaten(id, GEO_LEER);
  ichMarke?.remove();
  ichMarke = null;
  angezeigt = null;
  gleiten = null;
  zeigeMeiden();
  zeigeParken();
  zeigeStoerungen();          // die Karte kann neu sein (hell/dunkel): Symbole wieder drauf
  themenNeuAufKarte();
  karteHaken();
  karte.resize();
}

function ebenenAnlegen() {
  // eigene Ebenen über die Verkehrslinien von TomTom, aber unter die Beschriftungen
  const ebenen = karte.getStyle().layers;
  let ab = ebenen.reduce((m, l, i) => (l.source === 'vectorTilesFlow' ? i : m), -1) + 1;
  const schrift = (ebenen.slice(ab).find(l => l.type === 'symbol') || ebenen[ab] || {}).id;
  for (const id of ['meiden', 'route', 'stau', 'rueck', 'ziel', 'startp', 'vorschau']) {
    karte.addSource(id, { type: 'geojson', data: datenPuffer[id] || GEO_LEER });
  }
  const rund = { 'line-cap': 'round', 'line-join': 'round' };
  const breite = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, a, 18, b];
  karte.addLayer({ id: 'route-rand', type: 'line', source: 'route', layout: rund,
    paint: { 'line-color': '#ffffff', 'line-width': breite(6, 22) } }, schrift);
  karte.addLayer({ id: 'route', type: 'line', source: 'route', layout: rund,
    paint: { 'line-color': '#1e6fe8', 'line-width': breite(3.5, 15) } }, schrift);
  // gesperrte Strecken: gelb, halbdurchsichtig, breiter als die Route
  karte.addLayer({ id: 'meiden', type: 'line', source: 'meiden', layout: rund,
    paint: { 'line-color': '#facc15', 'line-opacity': 0.55, 'line-width': breite(8, 30) } }, schrift);
  karte.addLayer({ id: 'stau', type: 'line', source: 'stau', layout: rund,
    paint: { 'line-color': ['get', 'farbe'], 'line-width': breite(3, 10) } }, schrift);
  karte.addLayer({ id: 'rueck', type: 'line', source: 'rueck', layout: { 'line-join': 'round' },
    paint: { 'line-color': '#ff8a00', 'line-width': breite(3.5, 12), 'line-dasharray': [1.4, 1] } }, schrift);
  // Vorschau beim Anker-Ziehen: wie im Planer weiß unterlegt, blau gestrichelt
  karte.addLayer({ id: 'vorschau-rand', type: 'line', source: 'vorschau', layout: rund,
    paint: { 'line-color': '#ffffff', 'line-width': breite(6, 20), 'line-opacity': .85 } }, schrift);
  karte.addLayer({ id: 'vorschau', type: 'line', source: 'vorschau', layout: { 'line-join': 'round' },
    paint: { 'line-color': '#2563eb', 'line-width': breite(3.5, 13), 'line-opacity': .95, 'line-dasharray': [1.6, 1.3] } }, schrift);
  // Orts-Symbole der Karte: ihre ursprünglichen Filter merken, damit wir sie nach Gruppen einschränken können
  ortsEbenen = ebenen.filter(l => l.type === 'symbol' && l['source-layer'] === 'poi').map(l => ({ id: l.id, filter: l.filter || null }));
  strassenEbenen = ebenen.filter(l => l.type === 'line' && l['source-layer'] === 'roads').map(l => l.id);
  zeigeOrte();
  // dunkle Karte: Himmel und Horizont dunkelblau statt weiß
  if (einst.dunkel) {
    try { karte.setSky({ 'sky-color': '#0a1a36', 'horizon-color': '#12294d', 'fog-color': '#12294d',
      'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.35, 'atmosphere-blend': 0 }); } catch { /* ältere Karte */ }
  }
  karte.addLayer({ id: 'ziel', type: 'circle', source: 'ziel',
    paint: { 'circle-radius': 9, 'circle-color': '#ff8c00', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3,
      'circle-pitch-alignment': 'map' } });
  karte.addLayer({ id: 'startp', type: 'circle', source: 'startp',
    paint: { 'circle-radius': 8, 'circle-color': '#1f9d4c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3,
      'circle-pitch-alignment': 'map' } });
}
// Orte der TomTom-Karte: immer die, die fürs Fahren zählen (Tanken/Laden/Werkstatt, Parken, Bahnhof/Flughafen, Krankenhaus);
// Läden, Lokale, Banken, Behörden, Hotels usw. nur mit dem Shops-Knopf in der Themenzeile (früher Schalter in den Einstellungen).
// Aus „transport“ und „healthcare“ zählt nur ein Teil: Bahnhof/Flughafen ja, Bus-/Tram-Halt und Taxistand nein;
// Krankenhaus ja, Praxen und Apotheken nein (die tauchen sonst bei nahem Zoom massenhaft auf).
const FAHR_ORTE = ['driving', 'parking'];
const FAHR_NICHT = ['bus_station', 'bus_stop', 'public_transport_station', 'public_transport_platform', 'public_transport_stop', 'taxi_stand', 'tram_stop'];
let ortsEbenen = [];
function zeigeOrte() {
  if (!karte) return;
  const th = einst.themen || {}, nur = !th.shops;
  // eigene Symbole an → dieselbe Art aus der Karte nehmen (sonst doppelt)
  const weg = [], kat = ['to-string', ['get', 'category']];
  if (th.tanken) weg.push(['==', kat, 'fuel_station']);
  if (th.laden) weg.push(['>=', ['index-of', 'charg', kat], 0], ['>=', ['index-of', 'electric', kat], 0]);
  if (th.parken) weg.push(['==', ['to-string', ['get', 'group']], 'parking']);
  for (const e of ortsEbenen) {
    try {
      if (!karte.getLayer(e.id)) continue;
      const gruppe = ['any', ['match', ['get', 'group'], FAHR_ORTE, true, false],
        ['all', ['==', ['get', 'group'], 'transport'], ['match', ['get', 'category'], FAHR_NICHT, false, true]],
        ['==', ['get', 'category'], 'hospital']];
      const teile = [e.filter, nur ? gruppe : null, weg.length ? ['!', ['any', ...weg]] : null].filter(Boolean);
      karte.setFilter(e.id, teile.length > 1 ? ['all', ...teile] : teile[0] || null);
    } catch { /* Stil lädt gerade */ }
  }
}
const punktGeo = p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });

// Parkplatz: weißes P auf blauem Quadrat – auf jeder Karte, egal welche Route; Tipp darauf fragt nach dem Löschen
let parkMarke = null;
function zeigeParken() {
  parkMarke?.remove();
  parkMarke = null;
  $('#parkhome').hidden = !parken;
  $('#kparkknopf').hidden = !parken;
  if (!karte || !parken) return;
  const el = document.createElement('div');
  el.className = 'parkmarke';
  el.textContent = 'P';
  el.title = 'Parking spot – tap to remove';
  el.addEventListener('pointerdown', ev => starteZug(ev, { art: 'park' }));
  el.addEventListener('click', ev => ev.stopPropagation());
  parkMarke = new maplibregl.Marker({ element: el }).setLngLat([parken.lng, parken.lat]).addTo(karte);
}
function parkeHier(ort) {
  parken = { lat: ort.lat, lng: ort.lng, name: ort.name, zeit: new Date().toISOString() };
  speichere('parken', parken);
  zeigeParken();
  fahrtStatus('Parking spot saved');
}

// „Avoid“: gesperrte Strecke entlang der Straße (Standard 100 m, das Zeichen sitzt in der Mitte), gelb halbdurchsichtig.
// Kurz antippen = Löschen anbieten; 1 s gedrückt halten, dann ziehen = Strecke kürzer/länger (Abstand Finger–Mitte = halbe Länge).
const MEIDEN_LAENGE = 100, MEIDEN_MIN = 20, MEIDEN_MAX = 2000;
const STRASSEN_AUS = new Set(['path', 'track', 'pedestrian', 'footway', 'cycleway', 'steps', 'bridleway']);
/** Straßenstück aus den Kartenkacheln: ab dem Punkt in beide Richtungen je halbe Länge der Straße folgen
 *  (an Kreuzungen geradeaus, gleicher Name bevorzugt). Liefert { lat, lng, strecke } oder null. */
function strassenStueck(ort, laenge) {
  if (!karte || !karte.getSource('vectorTiles')) return null;
  let feats;
  try { feats = karte.querySourceFeatures('vectorTiles', { sourceLayer: 'roads' }); } catch { return null; }
  const kx = 111320 * Math.cos(ort.lat * Math.PI / 180), ky = 110540;
  const P = q => [(q[0] - ort.lng) * kx, (q[1] - ort.lat) * ky];             // Meter um den Punkt
  const segs = [];
  for (const f of feats) {
    const pr = f.properties || {};
    if (STRASSEN_AUS.has(pr.category) || STRASSEN_AUS.has(pr.subcategory)) continue;
    const g = f.geometry, linien = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const l of linien) for (let i = 0; i < l.length - 1; i++) {
      const a = P(l[i]), b = P(l[i + 1]);
      if (Math.min(Math.hypot(...a), Math.hypot(...b)) > laenge + 400) continue;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
      segs.push({ a, b, name: pr.name || '' });
    }
  }
  if (!segs.length) return null;
  const proj = (s, p) => {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / l2));
    const q = [s.a[0] + t * dx, s.a[1] + t * dy];
    return { t, q, d: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  };
  let best = null;
  for (const s of segs) { const r = proj(s, [0, 0]); if (!best || r.d < best.r.d) best = { s, r }; }
  if (best.r.d > 40) return null;                                         // keine Straße in der Nähe
  const start = best.r.q, name = best.s.name;
  const norm = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const dir0 = norm([best.s.b[0] - best.s.a[0], best.s.b[1] - best.s.a[1]]);
  // in Richtung r laufen, bis die Länge erreicht ist
  const laufe = (r0, rest) => {
    const pfad = [];
    let p = start, r = r0, n = 0;
    while (rest > 0.5 && n++ < 400) {
      // nächstes Stück: geht durch p (±2 m), zeigt ungefähr in Richtung r; geradeaus und gleicher Name bevorzugt
      let wahl = null;
      for (const s of segs) {
        const pr = proj(s, p);
        if (pr.d > 2) continue;
        for (const [von, nach] of [[s.a, s.b], [s.b, s.a]]) {
          const v = [nach[0] - p[0], nach[1] - p[1]], l = Math.hypot(v[0], v[1]);
          if (l < 0.5) continue;
          const u = [v[0] / l, v[1] / l], cos = u[0] * r[0] + u[1] * r[1];
          if (cos < 0.5) continue;                                              // mehr als 60° Knick: nicht weiter
          const wert = cos + (s.name && s.name === name ? 0.3 : 0);
          if (!wahl || wert > wahl.wert) wahl = { wert, nach, u, l };
        }
      }
      if (!wahl) break;
      const schritt = Math.min(wahl.l, rest);
      p = [p[0] + wahl.u[0] * schritt, p[1] + wahl.u[1] * schritt];
      r = wahl.u;
      rest -= schritt;
      pfad.push(p);
    }
    return pfad;
  };
  const vor = laufe(dir0, laenge / 2), zurueck = laufe([-dir0[0], -dir0[1]], laenge / 2);
  const zuLL = q => [+(ort.lat + q[1] / ky).toFixed(6), +(ort.lng + q[0] / kx).toFixed(6)];
  const pts = [...zurueck.reverse(), start, ...vor];
  // fast gleiche Punkte zusammenfassen
  const glatt = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 1);
  if (glatt.length < 2) return null;
  const c = zuLL(start);
  return { lat: c[0], lng: c[1], strecke: glatt.map(zuLL) };
}
const streckenLaenge = st => { let d = 0; for (let i = 1; i < st.length; i++) d += abstandM({ lat: st[i - 1][0], lng: st[i - 1][1] }, { lat: st[i][0], lng: st[i][1] }); return d; };
function zeigeMeidenLinien() {
  setzeDaten('meiden', { type: 'FeatureCollection', features: meiden.filter(m => m.strecke && m.strecke.length >= 2).map(m => linieGeo(m.strecke)) });
}
let meidenMarken = [];
function zeigeMeiden() {
  meidenMarken.forEach(m => m.remove());
  meidenMarken = [];
  if (!karte) return;
  zeigeMeidenLinien();
  for (const m of meiden) {
    const el = document.createElement('div');
    el.className = 'meidmarke';
    el.innerHTML = '<span class="zeichen">!</span>';
    el.title = 'Avoided stretch – tap to remove, hold to change the length';
    el.addEventListener('pointerdown', ev => meidenZiehen(ev, m, el));
    el.addEventListener('click', ev => ev.stopPropagation());
    meidenMarken.push(new maplibregl.Marker({ element: el }).setLngLat([m.lng, m.lat]).addTo(karte));
  }
}
/** Alte Sperren (nur ein Punkt) bekommen ihre Strecke, sobald die Kacheln an der Stelle geladen sind. */
function ergaenzeMeidenStrecken() {
  if (!karte || karte.getZoom() < 14) return;
  const b = karte.getBounds();
  let neu = false;
  for (const m of meiden) {
    if (m.strecke || !b.contains([m.lng, m.lat])) continue;
    const st = strassenStueck(m, m.laenge || MEIDEN_LAENGE);
    if (!st) continue;
    Object.assign(m, st, { laenge: Math.round(streckenLaenge(st.strecke)) });
    neu = true;
  }
  if (neu) { speichere('meiden', meiden); zeigeMeiden(); }
}
function meidenZiehen(ev, m, el) {
  if (ev.button !== 0) return;
  ev.stopPropagation();
  const id = ev.pointerId, sx = ev.clientX, sy = ev.clientY;
  let aktiv = false, ring = null, plan = null, laeuft = false, label = null;
  try { el.setPointerCapture(id); } catch { /* egal */ }
  // Finger auf dem Zeichen verschiebt nicht die Karte
  const warPan = karte.dragPan.isEnabled();
  if (warPan) karte.dragPan.disable();
  const timer = setTimeout(() => {
    aktiv = true;
    ring = zeigeRing(sx, sy);
    label = document.createElement('span');
    label.className = 'meidlaenge';
    label.textContent = `${m.laenge || MEIDEN_LAENGE} m`;
    el.appendChild(label);
    if (window.Android && Android.vibriere) Android.vibriere(40);
  }, 1000);
  const neu = e => {
    const r = karte.getContainer().getBoundingClientRect();
    const ll = karte.unproject([e.clientX - r.left, e.clientY - r.top]);
    const halb = abstandM({ lat: ll.lat, lng: ll.lng }, m);
    const laenge = Math.round(Math.min(MEIDEN_MAX, Math.max(MEIDEN_MIN, halb * 2)) / 10) * 10;
    if (plan === laenge) return;
    plan = laenge;
    if (laeuft) return;
    laeuft = true;
    requestAnimationFrame(() => {
      laeuft = false;
      const st = strassenStueck(m, plan);
      if (st) { m.strecke = st.strecke; m.laenge = plan; zeigeMeidenLinien(); }
      label.textContent = `${plan} m`;
    });
  };
  const bewege = e => {
    if (e.pointerId !== id) return;
    if (!aktiv) { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) aufraeumen(); return; }
    ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    neu(e);
  };
  const ende = e => {
    if (e.pointerId !== id) return;
    const war = aktiv;
    aufraeumen();
    if (e.type !== 'pointerup') return;
    if (!war) {
      if (Math.hypot(e.clientX - sx, e.clientY - sy) <= 10 && !zeigeMarkenName('meid:' + m.id, m.text || m.name)) loesche(meiden, m, 'meiden', `Stop avoiding "${m.text || m.name || 'this stretch'}"?`, () => { zeigeMeiden(); meidenGeaendert(); });
      return;
    }
    m.geaendert = new Date().toISOString();
    speichere('meiden', meiden);
    zeigeMeiden();
    meidenGeaendert(`Avoided stretch: ${m.laenge} m`);
  };
  function aufraeumen() {
    clearTimeout(timer);
    if (warPan) karte.dragPan.enable();
    if (ring) ring.remove();
    if (label) label.remove();
    el.removeEventListener('pointermove', bewege);
    el.removeEventListener('pointerup', ende);
    el.removeEventListener('pointercancel', ende);
  }
  el.addEventListener('pointermove', bewege);
  el.addEventListener('pointerup', ende);
  el.addEventListener('pointercancel', ende);
}
function meideStrasse(ort) {
  // kurze Meldung, die neben dem Zeichen auf der Karte steht (leer lassen geht auch; Abbrechen = nicht meiden)
  const text = prompt('Short note for this spot (shown on the map):', '');
  if (text == null) return;
  const st = strassenStueck(ort, MEIDEN_LAENGE);
  meiden.push({ id: uid(), name: ort.name, lat: ort.lat, lng: ort.lng, ...(st || {}), laenge: st ? Math.round(streckenLaenge(st.strecke)) : 0,
    text: text.trim().slice(0, 60), geaendert: new Date().toISOString() });
  speichere('meiden', meiden);
  zeigeMeiden();
  meidenGeaendert('Street avoided');
}
/** Nach jeder Änderung an den Sperren: gespeicherte Routen prüfen, laufende freie Fahrt neu rechnen. */
function meidenGeaendert(text = 'Avoided streets changed') {
  vorabStand = 0;
  meidenFest.clear();                    // Strecken haben sich geändert: alles einmal neu prüfen
  fahrtStatus(text + ' – checking your routes …');
  umfahreMeiden().then(n => {
    fahrtStatus(n ? `${text} – ${n} saved route${n === 1 ? '' : 's'} rerouted` : text);
    if (!F || F.route.leer) return;
    if (F.route.frei && F.pos) ladeGrundroute(F);                               // freie Fahrt: sofort neu rechnen
    else if (F.abseits) { F.rueckLaeuft = false; berechneRueckweg(); }
  });
}

/** Schneidet die Linie [[lat, lng], …] das Rechteck {s, w, n, o}? (Liang-Barsky je Teilstück) */
function legSchneidet(leg, r) {
  for (let i = 0; i < leg.length - 1; i++) {
    const [y0, x0] = leg[i], [y1, x1] = leg[i + 1], dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, ok = true;
    for (const [pp, q] of [[-dx, x0 - r.w], [dx, r.o - x0], [-dy, y0 - r.s], [dy, r.n - y0]]) {
      if (pp === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / pp;
      if (pp < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
      else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (ok) return true;
  }
  return false;
}
/** Läuft dieser Abschnitt durch die Sperre (schneidet eines ihrer Rechtecke)? */
const legTrifft = (leg, m) => rechteckeVon(m).some(r => legSchneidet(leg, r));
/** Sperren gelten für ALLE festen Routen: jeder gespeicherte Abschnitt, der durch eine Sperre läuft, wird
 *  einmal neu berechnet (zwischen seinen beiden Punkten, um die Sperre herum) und so gespeichert. Abschnitte,
 *  die sich nicht umfahren lassen (z. B. ein Routenpunkt liegt in der Sperre), bleiben und werden gemerkt. */
let meidenLaeuft = false;
const meidenFest = new Set(lade('meidenFest', []));
async function umfahreMeiden() {
  if (meidenLaeuft || !einst.key || !meiden.length) return 0;
  meidenLaeuft = true;
  let n = 0;
  const pruefe = async r => {
    let neu = false;
    for (let i = 0; i < r.linie.length; i++) {
      if (!r.linie[i]) continue;
      const treffer = meiden.filter(m => legTrifft(r.linie[i], m));
      if (!treffer.length) continue;
      const a = r.punkte[i], b = r.punkte[i + 1];
      const schl = `${a.lat},${a.lng}>${b.lat},${b.lng}|${treffer.map(m => m.id).sort().join(',')}`;
      if (meidenFest.has(schl)) continue;
      let leg;
      try { leg = rundeLinie((await tomtom([a, b], false, { verkehr: false, hereSperren: false })).legs)[0]; } catch { continue; }   // später nochmal
      if (meiden.some(m => legTrifft(leg, m))) { meidenFest.add(schl); continue; }
      r.linie = r.linie.slice();
      r.linie[i] = leg;
      neu = true;
    }
    return neu;
  };
  try {
    for (const r of routen.slice()) {
      if (!linieGueltig(r) || !await pruefe(r)) continue;
      r.geaendert = new Date().toISOString();
      n++;
      // dieselbe Route wird gerade gefahren: die neue Strecke übernehmen
      if (F && F.route.id === r.id && !F.geaendert && F.route.punkte.length === r.punkte.length) {
        F.route.linie = r.linie.slice();
        ladeGrundroute(F);
      }
    }
    // noch nicht gespeicherte, geplante Route auf der Karte
    if (F && !F.route.frei && !F.route.id && linieGueltig(F.route) && await pruefe(F.route)) ladeGrundroute(F);
  } finally { meidenLaeuft = false; }
  speichere('meidenFest', [...meidenFest]);
  if (n) { speichere('routen', routen); vorabStand = 0; if (ansicht === 'home') { zeigeRouten(); berechneVorab(true); } }
  return n;
}
setTimeout(() => umfahreMeiden().then(n => { if (n && ansicht === 'home') startStatus(`${n} route${n === 1 ? '' : 's'} rerouted around avoided streets.`); }), 2500);

function setzeDaten(id, geo) {
  datenPuffer[id] = geo;
  karteBereit.then(() => { const q = karte && karte.getSource(id); if (q) q.setData(datenPuffer[id]); });
}

/** Verkehrs-Kacheln regelmäßig neu laden (Live-Verkehr). */
function verkehrAuffrischen() {
  if (!karte || !karte.isStyleLoaded()) return;
  try {
    for (const id of Object.keys(karte.getStyle().sources)) {
      const q = karte.getSource(id);
      if (!q || !q.tiles || !q.setTiles || !q.tiles.some(u => /traffic/i.test(u))) continue;
      q.setTiles(q.tiles.map(u => u.replace(/([?&])_t=\d+/, '$1').replace(/[?&]$/, '') +
        (u.includes('?') ? '&' : '?') + '_t=' + Date.now()));
    }
  } catch { /* nächster Versuch beim nächsten Intervall */ }
}

const STAU_FARBE = { 0: '#9ca3af', 1: '#eab308', 2: '#f97316', 3: '#dc2626', 4: '#7f1d1d' };

let stauRoh = null, stauGemalt = '';
/** startOff = Meter entlang der Route, bei denen diese Linie beginnt (ETA rechnet nur den Rest). */
function zeichneStau(linie, stau, startOff = 0) {
  const kum = [0];
  for (let i = 1; i < linie.length; i++) {
    const [ax, ay] = xy(linie[i - 1][0], linie[i - 1][1]), [bx, by] = xy(linie[i][0], linie[i][1]);
    kum.push(kum[i - 1] + Math.hypot(bx - ax, by - ay));
  }
  stauRoh = { linie, stau, startOff, kum };
  stauGemalt = '';
  maleStau();
}
/** Stau-Abschnitte zeichnen – nur was noch vor uns liegt. TomTom-Abschnitte, mit HERE gemischt (falls an). */
function maleStau() {
  if (!stauRoh) return;
  const { linie, stau, startOff, kum } = stauRoh, ges = kum[kum.length - 1];
  const ab = F && !F.abseits ? (abgefahren || 0) - startOff : -1;
  const mixStand = hereAn() && hereFluss ? hereFluss.zeit : 0;
  if (!stauRoh.mix || stauRoh.mixStand !== mixStand) { stauRoh.mix = stauMischung(linie, stau, kum); stauRoh.mixStand = mixStand; }
  const g = stauRoh.mix, stuecke = [];
  // nur echte Verzögerungen einfärben (Grad 0 = keine: dort bleibt die Route blau)
  for (let i = 0; i < g.length;) {
    let j = i + 1;
    while (j < g.length && g[j] === g[i]) j++;
    const a = Math.max(i * HERE_BIN, ab), b = Math.min(j * HERE_BIN, ges);
    if (g[i] >= 1 && b - a > 1) stuecke.push({ a, b, grad: g[i] });
    i = j;
  }
  const stand = 'x' + mixStand + stuecke.map(o => Math.round(o.a / 20) + ':' + o.grad).join();   // nichts Neues: der Karte keine Arbeit machen
  if (stand === stauGemalt) return;
  stauGemalt = stand;
  setzeDaten('stau', { type: 'FeatureCollection', features: stuecke.map(o =>
    linieGeo(linieZwischen(linie, kum, o.a, o.b), { farbe: STAU_FARBE[o.grad] || '#f97316' })) });
}

// ------------------------------------------------------------ HERE (Schalter in den Einstellungen)
// TomTom bleibt die Grundlage (Karte, Route, Ansagen, Stau-Abschnitte). HERE ergänzt und korrigiert:
// · Verkehrsfluss entlang der Route → rote/orange Abschnitte werden verlängert, verkürzt oder kommen dazu,
//   die Ankunftszeit mischt beide Verzögerungen (nur wo HERE live misst)
// · Störungen an der Route (Sperrung, Unfall, Baustelle, Gefahr) als Marken; Sperrungen gelten fürs Routing
//   als vorübergehende Sperrflächen – feste Routen werden nur für diese Fahrt umgeleitet, nie gespeichert.
// Abrufe nur auf der Karte: Fluss alle 2 min, Störungen alle 5 min, je für die nächsten 15 km.

const hereAn = () => !!(einst.here && einst.hereKey);
const HERE_FLUSS_MS = 120000, HERE_STOER_MS = 300000, HERE_VORAUS_M = 15000, HERE_BIN = 10, HERE_LIVE = 0.7;
let hereFluss = null;              // { zeit, liste: [{ pts: [[x, y, d]], abschnitte: [{ bis (m), grad, tempo, frei, live }] }] }
let hereStoerungen = [];           // [{ id, art, gesperrt, text, bis, strecke, lat, lng, off }]
let hereSperren = [];              // Sperrungen als Sperrflächen (wie „Avoid“, nur vorübergehend)
let hereStoerMarken = [], hereAngesagt = new Set(), hereTimer = [], hereZuletzt = 0;

/** HERE Flexible Polyline (Präzision 5, 2D). */
const FLEX = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function flexPolyline(pts) {
  const uns = v => { let t = ''; while (v > 0x1f) { t += FLEX[(v & 0x1f) | 0x20]; v = Math.floor(v / 32); } return t + FLEX[v]; };
  const sig = v => uns(v < 0 ? -2 * v - 1 : 2 * v);
  let t = uns(1) + uns(5), la = 0, ln = 0;
  for (const [a, b] of pts) { const A = Math.round(a * 1e5), B = Math.round(b * 1e5); t += sig(A - la) + sig(B - ln); la = A; ln = B; }
  return t;
}
/** Linie ausdünnen (Douglas-Peucker, 8 m) – der Korridor braucht nur die Form. */
function duenneAus(linie, tol = 8) {
  if (linie.length <= 2) return linie.slice();
  const P = linie.map(q => xy(q[0], q[1])), behalte = new Uint8Array(linie.length);
  behalte[0] = behalte[linie.length - 1] = 1;
  const stapel = [[0, linie.length - 1]];
  while (stapel.length) {
    const [a, b] = stapel.pop();
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / l; if (d > bd) { bd = d; best = i; } }
    if (best > 0) { behalte[best] = 1; stapel.push([a, best], [best, b]); }
  }
  return linie.filter((q, i) => behalte[i]);
}
/** Korridor-Abfragen für ein Stück Linie (höchstens 150 Punkte je Abfrage). */
async function holeHere(art, linie, radius, extra = '') {
  const pts = duenneAus(linie), aus = [];
  for (let i = 0; i < pts.length - 1; i += 149) {
    const teil = pts.slice(i, i + 150);
    const url = `https://data.traffic.hereapi.com/v7/${art}?in=corridor:${flexPolyline(teil)};r=${radius}` +
      `&locationReferencing=shape${extra}&apiKey=${encodeURIComponent(einst.hereKey)}`;
    const d = await holeJson(url, 12000);
    aus.push(...(d.results || []));
  }
  return aus;
}
/** Stück der Route ab dem Fortschritt (höchstens HERE_VORAUS_M). */
function hereStueck() {
  if (!F || !F.linie || !F.kum) return null;
  const ab = Math.max(0, (F.fortschritt || 0) - 100), bis = ab + HERE_VORAUS_M;
  const st = F.linie.filter((q, i) => F.kum[i] >= ab && F.kum[i] <= bis);
  return st.length >= 2 ? st : F.linie.slice(0, 2);
}
/** HERE-Stau-Grad in der TomTom-Skala: 1 gelb, 2 orange, 3 rot, 4 gesperrt. */
const hereGrad = f => f.traversability === 'closed' || f.jamFactor >= 10 ? 4 : f.jamFactor >= 8 ? 3 : f.jamFactor >= 6 ? 2 : f.jamFactor >= 4 ? 1 : 0;
/** Fluss-Ergebnisse in Punkte (lokale Meter, Länge entlang des Stücks) und Abschnitte (Unterabschnitte) umsetzen. */
function leseFluss(liste) {
  return liste.map(r => {
    const pts = [];
    let d = 0, vor = null;
    for (const l of ((r.location || {}).shape || {}).links || []) for (const p of l.points || []) {
      const [x, y] = xy(p.lat, p.lng);
      if (vor) d += Math.hypot(x - vor[0], y - vor[1]);
      if (!vor || x !== vor[0] || y !== vor[1]) pts.push([x, y, d]);
      vor = [x, y];
    }
    const f = r.currentFlow || {}, teil = f.subSegments && f.subSegments.length ? f.subSegments : [{ ...f, length: d || 1 }];
    let bis = 0;
    const abschnitte = teil.map(t => ({ bis: (bis += t.length || 0), grad: hereGrad(t), tempo: t.speed, frei: t.freeFlow,
      live: (t.confidence != null ? t.confidence : f.confidence || 0) >= HERE_LIVE }));
    // Unterabschnitte summieren sich nicht immer genau zur Form: auf deren Länge strecken
    const k = bis > 0 && d > 0 ? d / bis : 1;
    abschnitte.forEach(a => { a.bis *= k; });
    return { pts, abschnitte };
  }).filter(r => r.pts.length >= 2);
}
/** HERE-Werte auf eine Linie legen: je 10-m-Stück der beste passende Wert (≤ 15 m daneben, gleiche Richtung). */
const hereCache = new WeakMap();
function hereAufLinie(linie, daten = hereFluss) {
  if (!daten || !linie || linie.length < 2) return null;
  const c = hereCache.get(linie);
  if (c && c.zeit === daten.zeit) return c.bins;
  const P = linie.map(q => xy(q[0], q[1])), kum = [0];
  for (let i = 1; i < P.length; i++) kum.push(kum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const n = Math.max(1, Math.ceil(kum[kum.length - 1] / HERE_BIN)), bins = new Array(n).fill(null);
  // Raster der Liniensegmente (50 m), damit nicht jeder Prüfpunkt die ganze Linie absucht
  const Z = 50, raster = new Map(), zelle = (x, y) => Math.floor(x / Z) + ',' + Math.floor(y / Z);
  for (let i = 0; i < P.length - 1; i++) {
    const x0 = Math.min(P[i][0], P[i + 1][0]), x1 = Math.max(P[i][0], P[i + 1][0]), y0 = Math.min(P[i][1], P[i + 1][1]), y1 = Math.max(P[i][1], P[i + 1][1]);
    for (let gx = Math.floor(x0 / Z); gx <= Math.floor(x1 / Z); gx++) for (let gy = Math.floor(y0 / Z); gy <= Math.floor(y1 / Z); gy++) {
      const k = gx + ',' + gy; if (!raster.has(k)) raster.set(k, []); raster.get(k).push(i);
    }
  }
  for (const r of daten.liste) {
    for (let s = 0; s < r.pts.length - 1; s++) {
      const [ax, ay, ad] = r.pts[s], [bx, by, bd] = r.pts[s + 1], l = Math.hypot(bx - ax, by - ay);
      if (!l) continue;
      const ux = (bx - ax) / l, uy = (by - ay) / l, schritte = Math.max(1, Math.ceil(l / 8));
      for (let k = 0; k <= schritte; k++) {
        const x = ax + (bx - ax) * k / schritte, y = ay + (by - ay) * k / schritte, dHier = ad + (bd - ad) * k / schritte;
        const a = r.abschnitte.find(t => dHier <= t.bis + 0.5) || r.abschnitte[r.abschnitte.length - 1];
        let best = null;
        for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
          for (const i of raster.get((Math.floor(x / Z) + gx) + ',' + (Math.floor(y / Z) + gy)) || []) {
            const [px, py] = P[i], [qx, qy] = P[i + 1], dx = qx - px, dy = qy - py, l2 = dx * dx + dy * dy;
            if (!l2) continue;
            const t = Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / l2));
            const d = Math.hypot(x - px - t * dx, y - py - t * dy);
            if (d > 15 || (best && d >= best.d)) continue;
            if ((dx * ux + dy * uy) / Math.sqrt(l2) < 0.77) continue;          // Richtung weicht > 40° ab (Gegenfahrbahn)
            best = { d, m: kum[i] + t * Math.sqrt(l2) };
          }
        }
        if (!best) continue;
        const b = Math.min(n - 1, Math.floor(best.m / HERE_BIN)), alt = bins[b];
        if (!alt || (a.live && !alt.live) || (a.live === alt.live && a.grad > alt.grad)) bins[b] = a;
      }
    }
  }
  hereCache.set(linie, { zeit: daten.zeit, bins });
  return bins;
}
/** Stau-Grad je 10-m-Stück aus TomTom (Abschnitte nach Punktindex) und HERE gemischt. */
function stauMischung(linie, stau, kum) {
  const n = Math.max(1, Math.ceil(kum[kum.length - 1] / HERE_BIN)), tt = new Int8Array(n);
  for (const s of stau) {
    if (!(s.bis > s.von) || !(s.grad >= 1)) continue;
    const a = Math.floor(kum[Math.min(s.von, kum.length - 1)] / HERE_BIN), b = Math.ceil(kum[Math.min(s.bis, kum.length - 1)] / HERE_BIN);
    for (let i = Math.max(0, a); i < Math.min(n, b); i++) tt[i] = Math.max(tt[i], s.grad);
  }
  const h = hereAn() ? hereAufLinie(linie) : null;
  if (!h) return tt;
  const aus = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const t = tt[i], x = h[i] && h[i].live ? h[i].grad : null;
    aus[i] = x == null ? t
      : x === 4 ? 4                                   // HERE meldet gesperrt
      : t >= 1 && x >= 1 ? Math.max(t, x)            // beide Stau: der stärkere
      : t === 0 && x >= 2 ? x                         // nur HERE, deutlich: Abschnitt verlängert bzw. neu
      : t >= 2 && x === 0 ? t - 1                     // nur TomTom, HERE live frei: eine Stufe heller
      : t;
  }
  // Lücken bis 20 m zwischen gleichen Graden schließen, einzelne 10-m-Krümel weg
  for (let i = 1; i < n - 1; i++) {
    if (!aus[i] && aus[i - 1] && (aus[i + 1] === aus[i - 1] || (i + 2 < n && aus[i + 2] === aus[i - 1]))) aus[i] = aus[i - 1];
    if (aus[i] && !aus[i - 1] && !aus[i + 1] && !tt[i]) aus[i] = 0;
  }
  return aus;
}
/** Teilstück einer Linie zwischen a und b Metern. */
function linieZwischen(linie, kum, a, b) {
  const pkt = d => {
    let i = 1; while (i < kum.length - 1 && kum[i] < d) i++;
    const t = (d - kum[i - 1]) / ((kum[i] - kum[i - 1]) || 1), p = linie[i - 1], q = linie[i];
    return [p[0] + (q[0] - p[0]) * Math.max(0, Math.min(1, t)), p[1] + (q[1] - p[1]) * Math.max(0, Math.min(1, t))];
  };
  const aus = [pkt(a)];
  for (let i = 0; i < linie.length; i++) if (kum[i] > a && kum[i] < b) aus.push(linie[i]);
  aus.push(pkt(b));
  return aus;
}
/** Zeit und Verzögerung mit HERE: wo HERE live misst, zählt die Mitte aus beiden Verzögerungen. */
function zeitMitHere(e, daten = hereFluss) {
  const roh = { zeit: e.zeit, verz: e.verz || 0 };
  if (!hereAn() || !daten || !e.linie || e.linie.length < 2) return roh;
  const h = hereAufLinie(e.linie, daten);
  if (!h) return roh;
  if (!e.kum) {
    e.kum = [0];
    for (let k = 1; k < e.linie.length; k++) {
      const [ax, ay] = xy(e.linie[k - 1][0], e.linie[k - 1][1]), [bx, by] = xy(e.linie[k][0], e.linie[k][1]);
      e.kum.push(e.kum[k - 1] + Math.hypot(bx - ax, by - ay));
    }
  }
  // je 10-m-Stück, wo HERE live misst: TomTom-Verzögerung (anteilig aus seinen Stau-Abschnitten) gegen HERE-Verzögerung.
  // HERE zählt nur auf echten Stau-Stücken (Grad ≥ 1) – sonst rechnet HERE gegen freie Fahrt ohne Ampeln und läge immer drüber.
  const tt = new Float64Array(h.length);
  for (const s of e.stau || []) {
    if (!s.verz) continue;
    const a = Math.floor(e.kum[Math.min(s.von, e.kum.length - 1)] / HERE_BIN), b = Math.max(a + 1, Math.ceil(e.kum[Math.min(s.bis, e.kum.length - 1)] / HERE_BIN));
    for (let i = Math.max(0, a); i < Math.min(h.length, b); i++) tt[i] += s.verz / (b - a);
  }
  let dt = 0, mitte = 0, gedeckt = 0;
  h.forEach((x, i) => {
    if (!x || !x.live) return;
    gedeckt++;
    const dh = x.grad >= 1 && x.tempo > 0 && x.frei > 0 ? Math.max(0, HERE_BIN / Math.max(1, x.tempo) - HERE_BIN / x.frei) : 0;
    dt += tt[i];
    mitte += (tt[i] + dh) / 2;
  });
  if (!gedeckt) return roh;
  return { zeit: Math.max(0, e.zeit - dt + mitte), verz: Math.max(0, roh.verz - dt + mitte) };
}

/** HERE-Störungen umsetzen (Sperrung, Unfall, Baustelle, Gefahr). */
const HERE_ARTEN = { accident: 'unfall', roadClosure: 'sperre', construction: 'bau', disabledVehicle: 'gefahr', roadHazard: 'gefahr' };
function leseStoerungen(liste) {
  const aus = [];
  for (const r of liste) {
    const d = r.incidentDetails || {}, gesperrt = !!d.roadClosed || d.type === 'roadClosure';
    let art = gesperrt ? 'sperre' : HERE_ARTEN[d.type];
    if (!art) continue;
    const strecke = [];
    for (const l of ((r.location || {}).shape || {}).links || []) for (const p of l.points || []) strecke.push([p.lat, p.lng]);
    if (!strecke.length) continue;
    aus.push({ id: 'here:' + d.id, art, gesperrt, text: ((d.description || d.summary || {}).value || ''), bis: d.endTime || null,
      strecke, lat: strecke[0][0], lng: strecke[0][1], name: ((d.description || {}).value || '') });
  }
  return aus;
}
/** Störungen von TomTom (Incident Details v5) im Rechteck um das Routenstück: Sperrung, Unfall, Baustelle, Gefahr. */
const TT_ARTEN = { 1: 'unfall', 3: 'gefahr', 5: 'gefahr', 7: 'bau', 8: 'sperre', 9: 'bau', 11: 'gefahr', 14: 'gefahr' };
async function tomtomStoerungen(st) {
  let s0 = 90, w0 = 180, n0 = -90, o0 = -180;
  for (const [la, ln] of st) { s0 = Math.min(s0, la); n0 = Math.max(n0, la); w0 = Math.min(w0, ln); o0 = Math.max(o0, ln); }
  const rand = 0.002;
  const felder = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,events{description},endTime}}}';
  const q = new URLSearchParams({ key: einst.key, bbox: [w0 - rand, s0 - rand, o0 + rand, n0 + rand].map(x => x.toFixed(5)).join(','),
    fields: felder, language: tomtomSprache(), timeValidityFilter: 'present' });
  const d = await holeJson(`https://api.tomtom.com/traffic/services/5/incidentDetails?${q}`, 12000);
  const aus = [];
  for (const x of d.incidents || []) {
    const p = x.properties || {}, art = TT_ARTEN[p.iconCategory], g = x.geometry || {};
    if (!art) continue;
    const strecke = g.type === 'Point' ? [[g.coordinates[1], g.coordinates[0]]] : (g.coordinates || []).map(c => [c[1], c[0]]);
    if (!strecke.length) continue;
    const text = (p.events || []).map(e => e.description).filter(Boolean).join(', ');
    aus.push({ id: 'tt:' + p.id, art, gesperrt: art === 'sperre', text, bis: p.endTime || null, strecke, lat: strecke[0][0], lng: strecke[0][1], name: text });
  }
  return aus;
}
/** Wo das Symbol hin soll: wo die Störung die Route erreicht (ihr erster Punkt ≤ 40 m an der Linie), sonst
 *  die Mitte ihrer Strecke – nicht ihr Anfang, der bei langen Sperrungen weit weg von der Route liegen kann. */
function stoerOrt(s, st) {
  const P = st.map(q => xy(q[0], q[1]));
  for (const q of s.strecke) {
    const [x, y] = xy(q[0], q[1]), n = naechster(x, y, P, 0, P.length - 1);
    if (n.dist <= 40) return q;
  }
  return s.strecke[Math.floor((s.strecke.length - 1) / 2)];
}
/** Liegt die Störung an diesem Routenstück (≤ 40 m)? */
function stoerungAnStueck(s, st) {
  const P = st.map(q => xy(q[0], q[1]));
  return s.strecke.some(q => { const [x, y] = xy(q[0], q[1]); return naechster(x, y, P, 0, P.length - 1).dist <= 40; });
}
const STOER_SVG = {
  sperre: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#c0392b" stroke="#fff" stroke-width="2"/><rect x="5.5" y="10" width="13" height="4" rx="1" fill="#fff"/></svg>',
  unfall: '<svg viewBox="0 0 24 24"><path d="M12 2 L23 21 H1 Z" fill="#dc2626" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M12 9 V14" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.5" fill="#fff"/></svg>',
  bau: '<svg viewBox="0 0 24 24"><path d="M12 2 L23 21 H1 Z" fill="#f97316" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M12 9 V14" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.5" fill="#fff"/></svg>',
  gefahr: '<svg viewBox="0 0 24 24"><path d="M12 2 L23 21 H1 Z" fill="#eab308" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M12 9 V14" stroke="#111" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.5" fill="#111"/></svg>',
};
const STOER_TEXT = { sperre: 'Road closed', unfall: 'Accident', bau: 'Roadworks', gefahr: 'Hazard' };
function zeigeStoerungen() {
  hereStoerMarken.forEach(m => m.remove());
  hereStoerMarken = [];
  if (!karte) return;
  for (const s of hereStoerungen) {
    const el = document.createElement('div');
    el.className = 'stoermarke ' + s.art;
    el.innerHTML = STOER_SVG[s.art];
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      const bis = s.bis && new Date(s.bis) - Date.now() < 7 * 864e5 ? ` – until ${uhr(new Date(s.bis))}` : '';
      fahrtStatus(STOER_TEXT[s.art] + (s.text && s.text !== STOER_TEXT[s.art] ? ': ' + s.text : '') + bis);
    });
    const m = new maplibregl.Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(karte);
    m.stoerung = s;
    hereStoerMarken.push(m);
  }
  karteHaken();
  symboleSichtbar();
}
/** Nicht zupflastern (Großstadt: Hunderte Störungen, dazu Shops, Parkplätze …): je nach Zoom nur das Wichtige, und
 *  nie zwei Symbole übereinander. Reihenfolge: Wetter, Störungen (auf der Route vor daneben, Sperrung vor Unfall vor
 *  Baustelle vor Gefahr), Parken, Laden, Shops.
 *  Störungen: weit draußen sagen sie nichts mehr (die Linie mit ihren Staufarben zeigt das Wesentliche, um Sperrungen
 *  wird ohnehin gerechnet): unter Zoom 11 keine · 11–13 Sperrungen/Unfälle auf der Route · 13–14,5 Sperrungen/
 *  Unfälle überall, Baustellen/Gefahren auf der Route · ab 14,5 alles. Orte ab 13, Wetter immer. */
const STOER_RANG = { sperre: 0, unfall: 1, bau: 2, gefahr: 3 }, SYMBOL_LUFT_PX = 8;
const stoerSichtbar = () => symboleSichtbar();
function symboleSichtbar() {
  if (!karte) return;
  const z = karte.getZoom(), wichtig = s => s.art === 'sperre' || s.art === 'unfall', auf = s => s.off != null && s.off >= 0;
  const gezeigt = [];
  const setze = (m, zeigen, w, h) => {
    if (zeigen) {
      const p = karte.project(m.getLngLat());
      if (gezeigt.some(q => Math.abs(q.x - p.x) < (q.w + w) / 2 + SYMBOL_LUFT_PX && Math.abs(q.y - p.y) < (q.h + h) / 2 + SYMBOL_LUFT_PX)) zeigen = false;
      else gezeigt.push({ x: p.x, y: p.y, w, h });
    }
    m.getElement().style.display = zeigen ? '' : 'none';
  };
  // Wetter zuerst: höchstens 7 Punkte, gerade in der Übersicht nützlich
  for (const m of (themaMarken.wetter || new Map()).values()) setze(m, !!einst.themen.wetter, 60, 24);
  const reihe = hereStoerMarken.slice().sort((a, b) =>
    (auf(b.stoerung) - auf(a.stoerung)) || (STOER_RANG[a.stoerung.art] - STOER_RANG[b.stoerung.art]));
  for (const m of reihe) {
    const s = m.stoerung;
    setze(m, z >= 14.5 || (z >= 13 ? wichtig(s) || auf(s) : z >= 11 && wichtig(s) && auf(s)), 20, 20);
  }
  for (const t of THEMEN_REIHE) {
    if (t === 'wetter') continue;
    for (const m of (themaMarken[t] || new Map()).values()) setze(m, !!einst.themen[t] && z >= THEMEN[t].abZoom, 20, 20);
  }
}
/** Einmal je Karte (sie wird beim Wechsel hell/dunkel neu angelegt): nach jeder Bewegung Symbole ordnen und Themen
 *  bei Bedarf nachladen. */
let hakenKarte = null;
function karteHaken() {
  if (!karte || hakenKarte === karte) return;
  hakenKarte = karte;
  // Shops nach jeder Bewegung neu abgleichen: TomTom zeichnet je nach Zoom andere Orte
  karte.on('moveend', () => { if (einst.themen.shops && themaDaten.shops) zeigeThema('shops'); symboleSichtbar(); themenBewegt(); belegungHolen(); });
  // Orte der TomTom-Karte antippen: Pin-Box wie bei Suchtreffern (Start, Ziel, Stopp …)
  karte.on('click', e => {
    if (zielScharf || zielOffen || !F || !ortsEbenen.length) return;
    let f;
    try {
      const ids = ortsEbenen.map(o => o.id).filter(id => karte.getLayer(id));
      f = karte.queryRenderedFeatures([[e.point.x - 14, e.point.y - 14], [e.point.x + 14, e.point.y + 14]], { layers: ids })
        .find(f => f.geometry.type === 'Point' && (f.properties || {}).name);
    } catch { return; }
    if (!f) return;
    const [lng, lat] = f.geometry.coordinates;
    zeigeOrtAufKarte({ name: f.properties.name, lat, lng }, false);
  });
}
/** Lage der Störungen entlang der laufenden Route (für Ansage und Umleitung), sonst -1. */
function stoerungAufRoute(s) {
  if (!F || !F.xy) return -1;
  let best = null;
  for (const q of s.strecke) {
    const [x, y] = xy(q[0], q[1]), n = naechster(x, y, F.xy, 0, F.xy.length - 1);
    if (n.dist <= 25 && (!best || versatz(n) < best)) best = versatz(n);
  }
  return best == null ? -1 : best;
}
/** Ansage, wenn eine Sperrung oder ein Unfall in den nächsten 2 km auf der Route liegt (je Störung einmal). */
function hereAnsage() {
  if (!F || !F.linie || F.ziel) return;
  for (const s of hereStoerungen) {
    if (s.off == null || s.off < 0 || hereAngesagt.has(s.id) || (s.art !== 'sperre' && s.art !== 'unfall')) continue;
    const vor = s.off - (F.fortschritt || 0);
    if (vor > 0 && vor <= 2000) { hereAngesagt.add(s.id); sprich(s.art === 'sperre' ? 'Road closed ahead.' : 'Accident ahead.'); }
  }
}

async function hereFlussHolen() {
  const st = hereStueck();
  if (!st || !hereAn()) return;
  hereZuletzt = Date.now();
  try {
    const liste = leseFluss(await holeHere('flow', st, 25));
    hereFluss = { zeit: Date.now(), liste };
    hereFehlerZahl = 0;
    if (!F) return;
    stauGemalt = ''; maleStau();
    if (F.eta && !F.ziel) zeigeEta(F.eta, false);
  } catch (e) { hereFehler(e); }
}
/** Störungen an der Route: TomTom immer, HERE zusätzlich (wenn an). Doppelte (gleiche Art, ≤ 60 m) nur einmal.
 *  Gedächtnis je Fahrt: abgefragt wird nur der Korridor der AKTUELLEN Linie – nach einer Umleitung läge die Sperrung
 *  außerhalb und „verschwände“, die Originalstrecke käme zurück, die Sperrung wäre wieder da … (Berlin: 2× je
 *  Sekunde hin und her). Darum gilt eine Störung als weg nur, wenn ihre Stelle neu abgefragt wurde und sie dort
 *  fehlt, oder wenn sie 20 min nicht mehr gemeldet wurde. Fällt eine Quelle aus, bleibt ihr letzter Stand. */
const STOER_VERGESSEN_MS = 20 * 60000;
let stoerAbruf = 0;
async function hereStoerungenHolen() {
  const st = hereStueck();
  if (!st) return;
  const fahrt = F, nr = ++stoerAbruf;
  const [tt, he] = await Promise.all([
    einst.key ? tomtomStoerungen(st).catch(() => null) : null,
    hereAn() ? (async () => {
      const sprache = { de: 'de-DE', ro: 'ro-RO' }[einst.sprache] || 'en-US';
      try { const l = leseStoerungen(await holeHere('incidents', st, 40, '&lang=' + sprache)); hereFehlerZahl = 0; return l; }
      catch (e) { hereFehler(e); return null; }
    })() : null]);
  if (!F || F !== fahrt || nr !== stoerAbruf || (tt == null && he == null)) return;   // veraltete Antwort: weg
  const jetzt = Date.now(), gem = fahrt.stoerGedaechtnis = fahrt.stoerGedaechtnis || new Map();
  const neu = [...(tt || []), ...(he || [])].filter(x => stoerungAnStueck(x, st));
  const gemeldet = new Set(neu.map(x => x.id));
  for (const x of neu) { [x.lat, x.lng] = stoerOrt(x, st); gem.set(x.id, { s: x, zeit: jetzt }); }
  for (const [id, g] of gem) {
    const quelleDa = id.startsWith('tt:') ? tt != null : he != null;
    const weg = !gemeldet.has(id) && quelleDa && stoerungAnStueck(g.s, st);    // Stelle abgefragt, nicht mehr gemeldet
    if (weg || jetzt - g.zeit > STOER_VERGESSEN_MS) gem.delete(id);
  }
  const alle = [];
  for (const { s: x } of gem.values()) {
    const doppelt = alle.find(y => y.art === x.art && abstandM({ lat: y.lat, lng: y.lng }, { lat: x.lat, lng: x.lng }) < 60);
    if (doppelt) { doppelt.gesperrt = doppelt.gesperrt || x.gesperrt; if (!doppelt.text) doppelt.text = x.text; continue; }
    alle.push({ ...x });
  }
  hereStoerungen = alle;
  hereStoerungen.forEach(x => { x.off = stoerungAufRoute(x); });
  const vorher = hereSperren.map(m => m.id).sort().join();
  hereSperren = hereStoerungen.filter(x => x.gesperrt);
  zeigeStoerungen();
  hereAnsage();
  if (hereSperren.map(m => m.id).sort().join() !== vorher) umleitenUmSperren();
}
/** Schlüssel abgelehnt: einmal je Schlüssel sagen (sonst sähe man nur „nichts“). Netzfehler bleiben still. */
let hereFehlerGemeldet = '', hereFehlerZahl = 0;
function hereFehler(e) {
  // ein falscher Schlüssel kommt oft nur als Netzfehler an (HERE schickt dann keine CORS-Kopfzeile):
  // zweimal hintereinander gescheitert, während TomTom in den letzten 3 min geantwortet hat = Schlüssel
  hereFehlerZahl++;
  const tomtomGeht = F && F.etaStand && Date.now() - F.etaStand.getTime() < 180000;
  if ((e.code === 401 || e.code === 403 || (hereFehlerZahl >= 2 && tomtomGeht)) && hereFehlerGemeldet !== einst.hereKey) {
    hereFehlerGemeldet = einst.hereKey;
    fahrtStatus('HERE not reachable – check the HERE key in Settings');
  }
}
/** Abrufe starten (Karte offen, Route steht) bzw. stoppen: Störungen immer, HERE-Fluss nur mit HERE. */
let hereTimerArt = '';
function hereSteuern() {
  if (einst.here && !einst.hereKey && F && ansicht === 'fahrt' && hereFehlerGemeldet !== '-') {
    hereFehlerGemeldet = '-';
    fahrtStatus('HERE is on, but there is no HERE key in Settings');
  }
  if (!hereAn() && hereFluss) { hereFluss = null; stauGemalt = ''; maleStau(); }
  const an = F && F.linie && ansicht === 'fahrt';
  const art = an ? (hereAn() ? 'h' : 't') : '';
  if (art === hereTimerArt && (hereTimer.length || !art)) return;
  hereTimer.forEach(clearInterval); hereTimer = [];
  hereTimerArt = art;
  if (!art) return;
  hereStoerungenHolen();
  hereTimer.push(setInterval(hereStoerungenHolen, HERE_STOER_MS));
  if (art === 'h') { hereFlussHolen(); hereTimer.push(setInterval(hereFlussHolen, HERE_FLUSS_MS)); }
}
/** Neue Strecke (Grundroute neu): sofort frische HERE-Daten für sie. */
function hereNeueStrecke() {
  if (Date.now() - hereZuletzt < 30000) {       // gerade erst geholt: nur neu auf die Strecke legen
    hereStoerungen.forEach(st => { st.off = stoerungAufRoute(st); });
    stoerSichtbar();
    stauGemalt = ''; maleStau();
    return;
  }
  hereZuletzt = Date.now();
  hereTimer.forEach(clearInterval); hereTimer = []; hereTimerArt = '';
  hereSteuern();  if (einst.themen.wetter) wetterHolen();
}

/** Feste Route: Abschnitte, die durch eine HERE-Sperrung führen, nur für diese Fahrt umleiten. Die Originale werden
 *  gemerkt (nach Anfangs- und Endpunkt des Abschnitts) – gespeichert wird immer das Original. Ist die Sperrung weg,
 *  kommt das Original zurück. */
let umleitenLaeuft = false;
async function umleitenUmSperren() {
  if (!F || F.route.frei || F.route.leer || !linieGueltig(F.route) || umleitenLaeuft) return;
  // Notbremse gegen Hin und Her: mehr als 4 Umleitungen in einer Minute → 5 min lang die jetzige Linie behalten
  const jetzt = Date.now();
  F.umleitZeiten = (F.umleitZeiten || []).filter(t => jetzt - t < 60000);
  if (F.umleitPause > jetzt) return;
  if (F.umleitZeiten.length >= 4) { F.umleitPause = jetzt + 300000; F.umleitZeiten = []; return; }
  const fahrt = F, r = F.route, P = r.punkte;
  fahrt.umleitungAlt = fahrt.umleitungAlt || {};
  umleitenLaeuft = true;
  let neu = false, umgeleitet = false;
  // Punkte während einer Abfrage geändert (Stopp gesetzt, verschoben …): Nummern passen nicht mehr → abbrechen, gleich neu
  const stand = JSON.stringify(P.map(p => [p.lat, p.lng]));
  const geaendert = () => F !== fahrt || fahrt.route !== r || !linieGueltig(r) || JSON.stringify(r.punkte.map(p => [p.lat, p.lng])) !== stand;
  try {
    for (let i = 0; i < r.linie.length; i++) {
      const schl = `${P[i].lat},${P[i].lng}>${P[i + 1].lat},${P[i + 1].lng}`;
      const orig = fahrt.umleitungAlt[schl] || r.linie[i];
      const voraus = !fahrt.punktOff || fahrt.punktOff[i + 1] == null || fahrt.punktOff[i + 1] > (fahrt.fortschritt || 0);
      const trifft = hereSperren.filter(m => legTrifft(orig, m));
      if (!trifft.length || !voraus) {
        if (fahrt.umleitungAlt[schl]) { r.linie = r.linie.slice(); r.linie[i] = orig; delete fahrt.umleitungAlt[schl]; neu = true; }
        continue;
      }
      if (fahrt.umleitungAlt[schl] && !hereSperren.some(m => legTrifft(r.linie[i], m))) continue;      // schon umgeleitet
      let leg;
      try { leg = rundeLinie((await tomtom([P[i], P[i + 1]], false)).legs)[0]; } catch { if (geaendert()) break; continue; }
      if (geaendert()) break;
      if (hereSperren.some(m => legTrifft(leg, m))) continue;   // kein Weg drumherum: nur die Warnung
      r.linie = r.linie.slice();
      r.linie[i] = leg;
      fahrt.umleitungAlt[schl] = orig;
      neu = true;
      fahrt.umleitungGesagt = fahrt.umleitungGesagt || new Set();
      for (const m of trifft) if (!fahrt.umleitungGesagt.has(m.id)) { fahrt.umleitungGesagt.add(m.id); umgeleitet = true; }
    }
  } finally { umleitenLaeuft = false; }
  if (F === fahrt && geaendert()) { setTimeout(() => { if (F === fahrt) umleitenUmSperren(); }, 4000); return; }
  if (!neu || F !== fahrt) return;
  fahrt.umleitZeiten.push(Date.now());
  if (umgeleitet) { sprich('Road closed ahead. Rerouting.'); fahrtStatus('Road closed – detour for this drive'); trifftGesagt(fahrt); }
  hereZuletzt = 0;                                // neue Straßen: HERE-Fluss gleich für sie holen
  ladeGrundroute(fahrt);
}
/** Umgeleitete Sperrungen nicht noch einmal als „Road closed ahead“ ansagen. */
function trifftGesagt(fahrt) { if (F === fahrt) (fahrt.umleitungGesagt || []).forEach(id => hereAngesagt.add(id)); }
/** Linie zum Speichern: umgeleitete Abschnitte durch ihre Originale ersetzen. */
function linieOhneUmleitung(fahrt) {
  const r = fahrt.route, alt = fahrt.umleitungAlt || {}, P = r.punkte;
  return r.linie.map((leg, i) => alt[`${P[i].lat},${P[i].lng}>${P[i + 1].lat},${P[i + 1].lng}`] || leg);
}

/** Freie Fahrt: TomTom-Strecke und Alternativen mit HERE bewerten, die schnellste gewinnt. */
async function besteMitHere(e) {
  const alle = [e, ...(e.alternativen || [])];
  if (alle.length < 2 || !hereAn()) return e;
  try {
    const bew = await Promise.all(alle.map(async x => {
      const daten = { zeit: Date.now() + Math.random(), liste: leseFluss(await holeHere('flow', x.linie.slice(0, 4000), 25)) };
      return zeitMitHere(x, daten).zeit;
    }));
    let k = 0;
    bew.forEach((z, i) => { if (z < bew[k] - 30) k = i; });      // nur wechseln, wenn es wirklich schneller ist
    return alle[k];
  } catch { return e; }
}

// ------------------------------------------------------------ Themen auf der Karte (Runde 70)
// Unter der Suchbox ein- und ausschalten (gemerkt), von links: Tankstellen, Ladesäulen, Parkplätze, Shops, Straßenwetter.
// · Tankstellen/Ladesäulen (Runde 74): TomTom im Ausschnitt (nearbySearch) und entlang der Route mit Umwegzeit
//   (searchAlongRoute, höchstens 10 min Umweg), dazu HERE im Ausschnitt, falls Schlüssel da. Dasselbe Ziel von mehreren
//   Quellen (≤ 50 m) nur einmal; Vorrang: Route (hat den Umweg) vor TomTom (hat die Belegung) vor HERE.
//   Ladesäulen: Belegung live (TomTom chargingAvailability) als farbiger Rand – grün frei, rot belegt, grau gestört;
//   nur für sichtbare, höchstens 10 Abfragen je Kartenbewegung, 5 min gemerkt.
//   Die eigenen Tankstellen-/Lade-/Park-Symbole der TomTom-Karte sind aus, solange der Knopf an ist (sonst doppelt).
//   (Blitzer gab es kurz: HERE liefert sie im Gratisplan nicht, OpenStreetMap/Overpass war nicht verlässlich – entfernt.)
// · Shops/Laden/Parken: HERE-Ortssuche (browse) im sichtbaren Ausschnitt, erst ab Zoom 13. Sparsam: neu nur, wenn die
//   Karte deutlich weiter ist (40 % des Radius) oder weiter herausgezoomt, und höchstens alle 20 s je Thema.
//   Tipp auf ein Symbol öffnet die Pin-Box (Start, Ziel, Stopp …).
// · Wetter: HERE Weather (aktuelle Beobachtung + Warnungen des Wetterdienstes) auf der Route alle 10 km voraus (höchstens 6 Punkte, dazu das Ziel),
//   ohne Route in der Kartenmitte; alle 15 min neu. Glättegefahr (≤ 2 °C und Niederschlag oder sehr feucht) hervorgehoben.
//   Warnungen (Unwetter, Glatteis …) gelten für einen Ort und ein Tagesviertel, ohne Strecke: Warnungen entlang einer
//   Route (/v3/alerts, Flächen) sind im HERE-Gratisplan gesperrt (403) – darum kein automatisches Meiden.
const THEMEN = {
  tanken:  { here: false, abZoom: 12, kat: '700-7600-0116', tt: '7311', ttFrage: 'gas station', name: 'Fuel',
             svg: '<svg viewBox="0 0 24 24"><path d="M5 21 V5 a2 2 0 0 1 2-2 h6 a2 2 0 0 1 2 2 V21 Z M7 5.5 V10 H13 V5.5 Z" fill="currentColor" fill-rule="evenodd"/><path d="M15 9 H17 a1.5 1.5 0 0 1 1.5 1.5 V17 a1.5 1.5 0 0 0 3 0 V8.5 L19 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
  shops:   { here: true, abZoom: 13, kat: '600-6300-0066,600-6000-0061,600-6100-0062', name: 'Shop',
             svg: '<svg viewBox="0 0 24 24"><path d="M5 8 H19 L18 20.5 H6 Z" fill="currentColor"/><path d="M9 10 V7 a3 3 0 0 1 6 0 V10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>' },
  laden:   { here: false, abZoom: 13, kat: '700-7600-0322', tt: '7309', ttFrage: 'charging station', name: 'EV charging',
             svg: '<svg viewBox="0 0 24 24"><path d="M13.5 1.5 L4.5 13.5 H11 L9.8 22.5 L19.5 10 H13 Z" fill="currentColor"/></svg>' },
  parken:  { here: true, abZoom: 13, kat: '800-8500-0000,800-8500-0177,800-8500-0178', name: 'Parking', svg: '<b>P</b>' },
  wetter:  { here: true, abZoom: 0 },
};
const THEMEN_REIHE = ['wetter', 'tanken', 'laden', 'parken', 'shops'];   // Vorrang beim Ausdünnen
const THEMA_NEU_MS = 20000, WETTER_MS = 15 * 60000, WETTER_ABSTAND_M = 10000;
einst.themen = einst.themen || {};
// früherer Schalter „Nur fahrrelevante Orte“ aus: entspricht dem Shops-Knopf an
if (einst.nurFahrorte === false && !('shops' in einst.themen)) einst.themen.shops = true;
delete einst.nurFahrorte; delete einst.namen; delete einst.mitschnitt;   // Runde 75/76: Beschriftungen und GPS-Mitschnitt entfallen
delete einst.themen.blitzer;   // Blitzer gab es kurz (Runde 70), ohne verlässliche Quelle wieder entfernt
const themaDaten = {}, themaMarken = {}, themaStand = {}, themaLaeuft = {};
const themaRoute = {};              // Tanken/Laden entlang der Route: { linie, liste }

/** Knöpfe unter der Suchbox. */
function zeigeThemenKnoepfe() {
  for (const b of document.querySelectorAll('#themen button[data-thema]')) b.classList.toggle('an', !!einst.themen[b.dataset.thema]);
}
for (const b of document.querySelectorAll('#themen button[data-thema]')) {
  b.addEventListener('click', () => {
    const t = b.dataset.thema;
    // Shops: alle Orte der TomTom-Karte (Läden, Lokale, Banken …) statt nur der fahrrelevanten, dazu Läden von HERE
    // (Supermärkte, Lebensmittel, Einkaufszentren) – die gehen auch ohne HERE-Schlüssel, dann eben nur TomTom
    if (!einst.themen[t] && THEMEN[t].here && !einst.hereKey && t !== 'shops') { fahrtStatus('Needs a HERE key – enter it in Settings'); return; }
    einst.themen[t] = !einst.themen[t];
    speichere('einstellungen', einst);
    zeigeThemenKnoepfe();
    if (t === 'shops' || t === 'tanken' || t === 'laden' || t === 'parken') zeigeOrte();
    if (einst.themen[t]) { themaStand[t] = null; themaHolen(t); themaEntlangRoute(t); }
    else { (themaMarken[t] || new Map()).forEach(m => m.remove()); themaMarken[t] = new Map(); }
  });
}
zeigeThemenKnoepfe();

/** Karte bewegt (oder neue Route): Themen nachladen, wo nötig. */
function themenBewegt() { for (const t of THEMEN_REIHE) if (einst.themen[t]) themaHolen(t); }

/** Sichtbarer Ausschnitt: Mitte und halbe Diagonale in Metern. */
function ausschnitt() {
  const b = karte.getBounds(), c = karte.getCenter();
  return { lat: c.lat, lng: c.lng, r: abstandM({ lat: b.getNorth(), lng: b.getEast() }, { lat: b.getSouth(), lng: b.getWest() }) / 2, b };
}

async function themaHolen(t) {
  if (!karte || !F || themaLaeuft[t] || !einst.themen[t]) return;
  if (THEMEN[t].here && !einst.hereKey) return;
  karteHaken();
  const z = karte.getZoom(), a = ausschnitt(), alt = themaStand[t], jetzt = Date.now();
  if (t === 'wetter') return wetterHolen();
  if (z < THEMEN[t].abZoom) { symboleSichtbar(); return; }
  const r0 = Math.max(800, Math.min(5000, a.r));
  if (alt && (jetzt - alt.zeit < THEMA_NEU_MS || (abstandM(alt, a) < alt.r * 0.4 && r0 <= alt.r * 1.3 && jetzt - alt.zeit < 3600000))) return;
  themaLaeuft[t] = true;
  try {
    const r = Math.round(r0);
    const sprache = { de: 'de-DE', ro: 'ro-RO' }[einst.sprache] || 'en-US';
    const vonHere = async () => {
      if (!einst.hereKey) return [];
      const q = new URLSearchParams({ at: `${a.lat.toFixed(5)},${a.lng.toFixed(5)}`, in: `circle:${a.lat.toFixed(5)},${a.lng.toFixed(5)};r=${r}`,
        categories: THEMEN[t].kat, limit: 100, lang: sprache, apiKey: einst.hereKey });
      const d = await holeJson('https://browse.search.hereapi.com/v1/browse?' + q, 12000);
      return (d.items || []).map(it => {
        const adr = ((it.address || {}).label || '').replace(it.title + ', ', '');
        return { id: it.id, name: it.title, adresse: adr, lat: it.position.lat, lng: it.position.lng };
      });
    };
    const vonTomtom = async () => {
      if (!THEMEN[t].tt) return [];
      const q = new URLSearchParams({ key: einst.key, lat: a.lat.toFixed(5), lon: a.lng.toFixed(5), radius: r, categorySet: THEMEN[t].tt,
        limit: 100, language: tomtomSprache() });
      const d = await holeJson('https://api.tomtom.com/search/2/nearbySearch/.json?' + q, 12000);
      return (d.results || []).map(ttOrt);
    };
    // eine Quelle darf ausfallen; nur wenn alle scheitern, zählt der Fehler
    const erg = await Promise.allSettled([vonTomtom(), vonHere()]);
    if (erg.every(e => e.status === 'rejected')) throw erg[1].reason || erg[0].reason;
    if (erg[1].status === 'rejected' && [401, 403].includes(erg[1].reason.code) && !THEMEN[t].tt) throw erg[1].reason;
    const liste = vereineOrte(...erg.map(e => e.status === 'fulfilled' ? e.value : []));
    themaStand[t] = { lat: a.lat, lng: a.lng, r, zeit: Date.now() };
    if (!einst.themen[t]) return;
    themaDaten[t] = liste;
    zeigeThema(t);
  } catch (e) {
    themaStand[t] = { ...(themaStand[t] || a), zeit: Date.now() };       // nicht gleich wieder versuchen
    if (e.code === 401 || e.code === 403) fahrtStatus('HERE not reachable – check the HERE key in Settings');
  } finally { themaLaeuft[t] = false; }
}

/** TomTom-Suchtreffer → Ort (mit Umweg in Sekunden bei Suche entlang der Route und Belegungs-ID bei Ladesäulen). */
function ttOrt(x) {
  const ds = (x.dataSources || {}).chargingAvailability;
  return { id: 'tt:' + x.id, name: (x.poi || {}).name || '', adresse: (x.address || {}).freeformAddress || '',
    lat: x.position.lat, lng: x.position.lon, umweg: x.detourTime, beleg: ds ? ds.id : null };
}
/** Listen zusammenführen: ein Ort, den eine frühere Liste schon hat (≤ 50 m), kommt nicht noch einmal. */
function vereineOrte(...listen) {
  const aus = [];
  for (const l of listen) for (const o of l) {
    const da = aus.find(x => abstandM(x, o) < 50);
    if (!da) aus.push({ ...o });
    else { if (da.umweg == null && o.umweg != null) da.umweg = o.umweg; if (!da.beleg && o.beleg) da.beleg = o.beleg; }
  }
  return aus;
}
/** Tanken/Laden entlang der aktuellen Route (TomTom, höchstens 10 min Umweg) – einmal je neuer Linie. */
async function themaEntlangRoute(t) {
  if (!THEMEN[t] || !THEMEN[t].tt || !einst.themen[t] || !F || !F.linie || F.linie.length < 2) return;
  const linie = F.linie;
  if (themaRoute[t] && themaRoute[t].linie === linie) return;
  themaRoute[t] = { linie, liste: [] };
  const schritt = Math.max(1, Math.ceil(linie.length / 1500));
  const punkte = linie.filter((_, i) => i % schritt === 0 || i === linie.length - 1).map(p => ({ lat: p[0], lon: p[1] }));
  try {
    const q = new URLSearchParams({ key: einst.key, maxDetourTime: 600, limit: 20, language: tomtomSprache() });
    const d = await holeJson(`https://api.tomtom.com/search/2/searchAlongRoute/${encodeURIComponent(THEMEN[t].ttFrage)}.json?` + q, 15000,
      { route: { points: punkte } });
    if (!themaRoute[t] || themaRoute[t].linie !== linie) return;
    // ohne Kategoriefilter gesucht (mit Filter liefert TomTom für Ladesäulen nichts) – darum hier nach Kategorie sieben
    themaRoute[t].liste = (d.results || []).filter(x => ((x.poi || {}).categorySet || []).some(c => String(c.id) === THEMEN[t].tt)).map(ttOrt);
    zeigeThema(t);
  } catch { /* dann eben nur der Ausschnitt */ }
}
function themenEntlangRoute() { for (const t of ['tanken', 'laden']) themaEntlangRoute(t); }

/** Belegung der sichtbaren Ladesäulen (TomTom), als Rand am Symbol: grün frei, rot belegt, grau gestört. */
const belegCache = new Map();       // Belegungs-ID → { zeit, frei, gesamt, art }
let belegLaeuft = false;
async function belegungHolen() {
  if (belegLaeuft || !karte || !einst.themen.laden || !themaMarken.laden) return;
  belegLaeuft = true;
  try {
    const b = karte.getBounds(), jetzt = Date.now();
    const offen = [...themaMarken.laden.values()].map(m => m.ort)
      .filter(o => o && o.beleg && b.contains([o.lng, o.lat]) && !(belegCache.get(o.beleg) && jetzt - belegCache.get(o.beleg).zeit < 300000))
      .slice(0, 10);
    for (const o of offen) {
      try {
        const d = await holeJson(`https://api.tomtom.com/search/2/chargingAvailability.json?key=${einst.key}&chargingAvailability=${o.beleg}`, 10000);
        let frei = 0, belegt = 0, kaputt = 0, gesamt = 0;
        for (const c of d.connectors || []) {
          const a = (c.availability || {}).current || {};
          frei += a.available || 0; belegt += (a.occupied || 0) + (a.reserved || 0); kaputt += a.outOfService || 0; gesamt += c.total || 0;
        }
        const art = frei > 0 ? 'frei' : belegt > 0 ? 'belegt' : kaputt > 0 ? 'gestoert' : '';
        belegCache.set(o.beleg, { zeit: Date.now(), frei, gesamt, art });
      } catch { belegCache.set(o.beleg, { zeit: Date.now(), art: '' }); }
    }
    for (const m of themaMarken.laden.values()) belegZeigen(m);
  } finally { belegLaeuft = false; }
}
function belegZeigen(m) {
  const c = m.ort && m.ort.beleg && belegCache.get(m.ort.beleg), el = m.getElement();
  for (const k of ['frei', 'belegt', 'gestoert']) el.classList.toggle(k, !!c && c.art === k);
}

/** HERE-Laden, den die TomTom-Karte gerade sichtbar zeigt (gleicher Name, höchstens 60 m)? Dann kein zweites Symbol.
 *  Nur gezeichnete TomTom-Orte zählen – TomTom blendet viele aus Platzgründen aus, die sollen von HERE kommen. */
function tomtomHatOrt() {
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let orte = [];
  try {
    orte = karte.queryRenderedFeatures({ layers: ortsEbenen.map(e => e.id).filter(id => karte.getLayer(id)) });
  } catch { return () => false; }
  orte = orte.filter(f => f.geometry.type === 'Point' && f.properties.name)
    .map(f => ({ n: norm(f.properties.name), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
  return o => {
    const n = norm(o.name);
    return !!n && orte.some(t => (t.n.startsWith(n) || n.startsWith(t.n)) && abstandM(t, o) < 60);
  };
}
/** Symbole eines Themas setzen – vorhandene bleiben stehen (kein Flackern), nur Neues kommt dazu, Altes geht. */
function zeigeThema(t) {
  if (!karte) return;
  const alt = themaMarken[t] || new Map(), neu = new Map();
  const doppelt = t === 'shops' ? tomtomHatOrt() : () => false;
  const daten = themaRoute[t] && F && themaRoute[t].linie === F.linie ? vereineOrte(themaRoute[t].liste, themaDaten[t] || []) : themaDaten[t] || [];
  for (const o of daten) {
    if (doppelt(o)) continue;
    let m = alt.get(o.id);
    if (m && m.karte === karte && (t !== 'wetter' || m.ort.schluessel === wetterSchluessel(o))) { m.ort = o; alt.delete(o.id); neu.set(o.id, m); continue; }
    const el = document.createElement('div');
    if (t === 'wetter') {
      el.className = 'wettermarke' + (o.glatt ? ' glatt' : '') + ((o.warnung || []).length ? ' warnung' : '');
      el.innerHTML = `${wetterSvg(o)}<span>${o.temp}°</span>${(o.warnung || []).length ? '<b>!</b>' : ''}`;
    }
    else { el.className = 'themamarke ' + t; el.innerHTML = THEMEN[t].svg; }
    el.addEventListener('click', ev => { ev.stopPropagation(); themaAntippen(t, m.ort); });
    m = new maplibregl.Marker({ element: el }).setLngLat([o.lng, o.lat]).addTo(karte);
    m.karte = karte;
    m.ort = o;
    if (t === 'laden') belegZeigen(m);
    neu.set(o.id, m);
  }
  alt.forEach(m => m.remove());
  themaMarken[t] = neu;
  symboleSichtbar();
  if (t === 'laden') belegungHolen();
}
const wetterSchluessel = o => `${o.temp}|${o.icon}|${o.glatt}|${(o.warnung || []).join('|')}`;
function themaAntippen(t, o) {
  if (t === 'wetter') { fahrtStatus(`${o.text}, ${o.temp} °C` + (o.glatt ? ' – risk of ice' : '') + ((o.warnung || []).length ? ' – warning: ' + (o.warnung || []).join(', ') : '')); return; }
  // Umweg und Belegung hinten an den Namen (Pin-Box zeigt den Namen)
  const extra = [];
  if (o.umweg != null) extra.push(ue(`+${Math.max(0, Math.round(o.umweg / 60))} min detour`));
  const c = o.beleg && belegCache.get(o.beleg);
  if (c && c.gesamt) extra.push(ue(`${c.frei} of ${c.gesamt} free`));
  zeigeOrtAufKarte({ name: o.name + (extra.length ? ' · ' + extra.join(' · ') : ''), adresse: o.adresse, lat: o.lat, lng: o.lng }, false);
}

/** Wetterpunkte: auf der Route alle 10 km ab der eigenen Position (höchstens 6) und das Ziel; ohne Route die Kartenmitte. */
function wetterPunkte() {
  if (F && F.linie && F.kum && F.gesamt > 0) {
    const ab = F.fortschritt || 0, P = [];
    for (let d = ab; d < F.gesamt && P.length < 6; d += WETTER_ABSTAND_M) {
      const i = Math.max(0, F.kum.findIndex(k => k >= d));
      P.push(F.linie[i]);
    }
    const z = F.linie[F.linie.length - 1];
    if (!P.length || abstandM({ lat: P[P.length - 1][0], lng: P[P.length - 1][1] }, { lat: z[0], lng: z[1] }) > 3000) P.push(z);
    return P.map(q => ({ lat: q[0], lng: q[1] }));
  }
  const c = karte.getCenter();
  return [{ lat: c.lat, lng: c.lng }];
}
const wetterCache = new Map();      // gerundeter Ort → { zeit, o }
async function wetterHolen() {
  if (themaLaeuft.wetter) return;
  const punkte = wetterPunkte(), jetzt = Date.now();
  // ohne Route: erst neu, wenn die Karte über 10 km weiter ist
  const alt = themaStand.wetter;
  if (alt && alt.anzahl === punkte.length && punkte.length === 1 && abstandM(alt, punkte[0]) < WETTER_ABSTAND_M && jetzt - alt.zeit < WETTER_MS) return;
  if (alt && alt.anzahl === punkte.length && punkte.length > 1 && alt.routeNr === F.ladeNr && jetzt - alt.zeit < WETTER_MS) return;
  themaLaeuft.wetter = true;
  themaStand.wetter = { ...punkte[0], anzahl: punkte.length, routeNr: F && F.ladeNr, zeit: jetzt };
  const sprache = { de: 'de', ro: 'ro' }[einst.sprache] || 'en';
  try {
    const liste = [];
    for (const p of punkte) {
      const k = `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`;
      let c = wetterCache.get(k);
      if (!c || jetzt - c.zeit > WETTER_MS) {
        const d = await holeJson(`https://weather.hereapi.com/v3/report?products=observation,alerts&location=${k}&lang=${sprache}&apiKey=${encodeURIComponent(einst.hereKey)}`, 12000);
        const pl = d.places || [], b = ((pl.find(p => p.observations) || {}).observations || [])[0];
        if (!b) continue;
        const temp = Math.round(b.temperature), nass = (b.rainFall > 0) || (b.snowFall > 0) || (+b.humidity >= 92);
        const warnung = [...new Set(((pl.find(p => p.alerts) || {}).alerts || []).filter(warnungJetzt).map(w => w.description).filter(Boolean))];
        c = { zeit: jetzt, o: { temp, text: b.description || b.skyDesc || '', icon: b.iconName || '', glatt: temp <= 2 && nass, warnung } };
        wetterCache.set(k, c);
      }
      liste.push({ ...c.o, id: 'w:' + k, lat: p.lat, lng: p.lng });
    }
    if (!einst.themen.wetter) return;
    themaDaten.wetter = liste;
    zeigeThema('wetter');
  } catch (e) {
    if (e.code === 401 || e.code === 403) fahrtStatus('HERE not reachable – check the HERE key in Settings');
  } finally { themaLaeuft.wetter = false; }
}
setInterval(() => { if (einst.themen.wetter && F && ansicht === 'fahrt') { themaStand.wetter = null; wetterHolen(); } }, WETTER_MS);
/** Gilt eine HERE-Warnung jetzt oder in den nächsten zwölf Stunden? HERE nennt Tagesviertel (night, morning, afternoon,
 *  evening) mit Wochentag; „night“ ist die Nacht NACH dem genannten Tag (Reihenfolge: night su, morning mo …). */
function warnungJetzt(w) {
  const TAGE = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'], VIERTEL = ['night', 'morning', 'afternoon', 'evening'];
  const segs = new Set((w.timeSegments || []).map(s => s.weekday + ' ' + s.segment));
  if (!segs.size) return true;
  for (let h = 0; h <= 12; h += 6) {
    const d = new Date(Date.now() + h * 3600000), std = d.getHours();
    const v = std < 6 ? 0 : std < 12 ? 1 : std < 18 ? 2 : 3;
    const tag = v === 0 ? (d.getDay() + 6) % 7 : d.getDay();
    if (segs.has(TAGE[tag] + ' ' + VIERTEL[v])) return true;
  }
  return false;
}
/** Wettersymbol nach HERE-iconName (sunny, cloudy, rain, snow, fog, tstorm …). */
function wetterSvg(o) {
  const n = o.icon.toLowerCase(), nacht = n.startsWith('night');
  const wolke = '<path d="M7 18 H17 a3.6 3.6 0 0 0 .3-7.2 a5.4 5.4 0 0 0-10.5 1.4 A2.9 2.9 0 0 0 7 18 Z" fill="#dfe7ea"/>';
  if (/tstorm|thunder/.test(n)) return `<svg viewBox="0 0 24 24">${wolke}<path d="M12.5 15 L10 19.5 H12.5 L11.2 23 L15 18 H12.6 L13.8 15 Z" fill="#facc15"/></svg>`;
  if (/snow|flurr|sleet|ice|freez/.test(n)) return `<svg viewBox="0 0 24 24">${wolke}<g fill="#9be7ff"><circle cx="9" cy="21" r="1.3"/><circle cx="13" cy="22" r="1.3"/><circle cx="16.5" cy="20.5" r="1.3"/></g></svg>`;
  if (/rain|shower|drizzle/.test(n)) return `<svg viewBox="0 0 24 24">${wolke}<path d="M9 19.5 L8 22.5 M12.5 19.5 L11.5 22.5 M16 19.5 L15 22.5" stroke="#60a5fa" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  if (/fog|haze|mist|smok/.test(n)) return '<svg viewBox="0 0 24 24"><path d="M4 9 H20 M3 13 H21 M5 17 H19" stroke="#dfe7ea" stroke-width="2.2" stroke-linecap="round"/></svg>';
  if (/cloud|overcast/.test(n) && !/mostly_clear|mostly_sunny|partly/.test(n)) return `<svg viewBox="0 0 24 24">${wolke}</svg>`;
  const himmel = nacht ? '<path d="M14.5 4 a7 7 0 1 0 5.5 11 a5.6 5.6 0 0 1-5.5-11 Z" fill="#fde68a"/>'
    : '<circle cx="12" cy="12" r="4.6" fill="#facc15"/><path d="M12 2.5 V5 M12 19 V21.5 M2.5 12 H5 M19 12 H21.5 M5.3 5.3 L7 7 M17 17 L18.7 18.7 M5.3 18.7 L7 17 M17 7 L18.7 5.3" stroke="#facc15" stroke-width="1.8" stroke-linecap="round"/>';
  return `<svg viewBox="0 0 24 24">${himmel}${/partly|mostly_cloudy/.test(n) ? '<path d="M9 20 H18 a3 3 0 0 0 .2-6 a4.4 4.4 0 0 0-8.6 1.2 A2.4 2.4 0 0 0 9 20 Z" fill="#dfe7ea"/>' : ''}</svg>`;
}
/** Neue Karte (hell/dunkel) oder neue Strecke: Symbole neu setzen bzw. Wetter für die neue Strecke holen. */
function themenNeuAufKarte() {
  hakenKarte = null;
  for (const t of THEMEN_REIHE) { (themaMarken[t] || new Map()).forEach(m => m.remove()); themaMarken[t] = new Map(); if (einst.themen[t]) zeigeThema(t); }
  karteHaken();
}

/** Anteil der Linie (0…1) bei d Metern – in Karten-Einheiten, damit er exakt zur Zeichnung passt. */
function anteilAuf(d) {
  const K = F.kum, Mk = F.kumM;
  if (!Mk || Mk.length !== K.length) return d / F.gesamt;
  d = Math.max(0, Math.min(d, F.gesamt));
  let lo = 1, hi = K.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (K[m] < d) lo = m + 1; else hi = m; }
  const t = (d - K[lo - 1]) / ((K[lo] - K[lo - 1]) || 1);
  return (Mk[lo - 1] + t * (Mk[lo] - Mk[lo - 1])) / (Mk[Mk.length - 1] || 1);
}

// Abgefahrene Strecke: die Linie wird an der eigenen Position abgeschnitten (nur der Rest wird gezeichnet).
// Früher per Farbverlauf ausgeblendet – das ließ in der Karte ganze Kachelstücke der Linie verschwinden.
let abgefahren = 0, abgefahrenGemalt = -99, abgefahrenZeit = 0, abgefahrenTimer = null;
function maleAbgefahren(sofort = false) {
  if (!F || !F.linie) return;
  const d = Math.max(0, Math.min(abgefahren, F.gesamt - 1));
  if (!sofort && Math.abs(d - abgefahrenGemalt) < 2) return;
  const jetzt = performance.now();
  // höchstens ~6-mal pro Sekunde neu zeichnen, und erst, wenn die Karte mit dem letzten Stand fertig ist
  // (sonst staut sich auf langsamen Telefonen die Arbeit) – nach 1,5 s aber auf jeden Fall
  const seit = jetzt - abgefahrenZeit;
  if (!sofort && (seit < 150 || (seit < 1500 && !linieFertig()))) {
    if (!abgefahrenTimer) abgefahrenTimer = setTimeout(() => { abgefahrenTimer = null; maleAbgefahren(); }, 160);
    return;
  }
  abgefahrenZeit = jetzt;
  abgefahrenGemalt = d;
  setzeDaten('route', linieGeo(restLinie(d)));
}
const linieFertig = () => { try { return !karte || !karte.getSource('route') || karte.isSourceLoaded('route'); } catch { return true; } };
/** Die Routenlinie ab d Metern. */
function restLinie(d) {
  if (d <= 0) return F.linie;
  const K = F.kum;
  let lo = 1, hi = K.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (K[m] <= d) lo = m + 1; else hi = m; }
  const p = punktAuf(d);
  return [[p.lat, p.lng], ...F.linie.slice(lo)];
}

// Eigene Position: wieselfarbenes Dreieck oder wieselfarbenes Auto (von oben), Spitze = Fahrtrichtung
const WIESEL = '#c46a32';
const MARKER_SVG = {
  dreieck: `<svg viewBox="0 0 48 48" class="mit"><circle cx="24" cy="24" r="23" fill="rgba(196,106,50,.2)"/>
      <path d="M24 4 L40 40 L24 31 L8 40 Z" fill="${WIESEL}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>`,
  auto: `<svg viewBox="0 0 48 48" class="mit"><circle cx="24" cy="24" r="23" fill="rgba(196,106,50,.2)"/>
      <rect x="11" y="10.5" width="4" height="8" rx="1.5" fill="#2a1a12"/><rect x="33" y="10.5" width="4" height="8" rx="1.5" fill="#2a1a12"/>
      <rect x="11" y="29.5" width="4" height="8" rx="1.5" fill="#2a1a12"/><rect x="33" y="29.5" width="4" height="8" rx="1.5" fill="#2a1a12"/>
      <rect x="13.5" y="4" width="21" height="40" rx="8" fill="${WIESEL}" stroke="#fff" stroke-width="2.5"/>
      <path d="M17 15 Q24 11 31 15 L30 20 Q24 18 18 20 Z" fill="#2c3e46"/>
      <path d="M18 33 Q24 35 30 33 L31 37 Q24 39.5 17 37 Z" fill="#2c3e46"/>
      <rect x="17.5" y="21" width="13" height="10" rx="2.5" fill="#d98a52"/>
      <circle cx="17.5" cy="6.8" r="1.6" fill="#fff6c7"/><circle cx="30.5" cy="6.8" r="1.6" fill="#fff6c7"/></svg>`,
};
const MARKER_OHNE = `<svg viewBox="0 0 48 48" class="ohne"><circle cx="24" cy="24" r="23" fill="rgba(196,106,50,.2)"/>
      <circle cx="24" cy="24" r="11" fill="${WIESEL}" stroke="#fff" stroke-width="3.5"/></svg>`;

// Eigene Position gleitet zwischen zwei GPS-Signalen (typisch 1 pro Sekunde) Bild für Bild weiter,
// die Kamera folgt im selben Takt – statt einmal pro Sekunde zu springen.
let angezeigt = null;            // gerade gezeichnete Position { lat, lng, r }
let gleiten = null;              // { von, nach, t0, dauer }
let letzterFix = 0, bildLaeuft = false, fixAbstand = 1000;
let bildNr = 0, letztesBild = 0, gewecktZeit = 0;
// Neigung der Karte vom Regler: 29° = flache, eingenordete 2D-Karte, darüber 3D mit Drehung nach Fahrtrichtung
const KIPP_2D = 29, KIPP_MAX = 80;
const kippWert = () => Math.min(KIPP_MAX, Math.max(KIPP_2D, Number(einst.kipp) || 60));
const ist3D = () => kippWert() > KIPP_2D;

const abstandM = (a, b) => { const [ax, ay] = xy(a.lat, a.lng), [bx, by] = xy(b.lat, b.lng); return Math.hypot(ax - bx, ay - by); };
function winkelMisch(a, b, t) {
  if (a == null) return b;
  if (b == null) return a;
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

/** Punkt und Richtung bei d Metern entlang der Routenlinie. */
function punktAuf(d) {
  const K = F.kum, L = F.linie;
  d = Math.max(0, Math.min(d, F.gesamt));
  let lo = 1, hi = K.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (K[m] < d) lo = m + 1; else hi = m; }
  const t = (d - K[lo - 1]) / ((K[lo] - K[lo - 1]) || 1);
  return { lat: L[lo - 1][0] + t * (L[lo][0] - L[lo - 1][0]), lng: L[lo - 1][1] + t * (L[lo][1] - L[lo - 1][1]) };
}
function richtungAuf(d) {
  // etwas zurück und etwas voraus: Kurven werden weich durchfahren statt an jedem Knick zu springen
  const a = punktAuf(d - 10), b = punktAuf(d + 16);
  const [ax, ay] = xy(a.lat, a.lng), [bx, by] = xy(b.lat, b.lng);
  return (Math.atan2(bx - ax, by - ay) * 180 / Math.PI + 360) % 360;
}

const VOR_M = 20, ABBIEGEN_MINUS_M = 10;
/** Auf der Route: Position auf die Linie setzen und entlang der Linie gleiten (kein seitliches Zittern). */
function zeigeIchAufRoute(off, tempo) {
  if (!karte || !F.linie) return;
  // GPS hinkt beim Fahren hinterher: den Pfeil bis zu 20 m voraus setzen (ab ~30 km/h voll, im Stand gar nicht)
  off = Math.min(F.gesamt, off + Math.min(VOR_M, Math.max(0, tempo || 0) * 2.5));
  const alt = angezeigt && angezeigt.linie === F.linie && angezeigt.off != null ? angezeigt.off : null;
  if (alt != null && off < alt && alt - off < 25) off = alt;                  // GPS-Rauschen: nie rückwärts rollen
  if (alt != null && tempo < 0.8 && Math.abs(off - alt) < 6) off = alt;       // im Stand ruhig bleiben
  const p = punktAuf(off);
  zeigeIch(p.lat, p.lng, richtungAuf(off), { off, linie: F.linie });
}

function zeigeIch(lat, lng, richtung, aufRoute = null) {
  if (!karte) return;
  const nach = { lat, lng, r: richtung >= 0 ? richtung : richtungGlatt, off: aufRoute ? aufRoute.off : null,
    linie: aufRoute ? aufRoute.linie : null };
  if (aufRoute) richtungGlatt = nach.r;
  const jetzt = performance.now();
  // Gleitdauer ≈ Abstand der GPS-Signale (etwas länger, damit der Pfeil nicht vor dem nächsten Signal stehen bleibt)
  if (letzterFix) fixAbstand = fixAbstand * 0.7 + Math.min(2000, jetzt - letzterFix) * 0.3;
  let dauer = Math.min(1600, Math.max(250, fixAbstand * 1.15));
  letzterFix = jetzt;
  // Bildfolge steht (seit 1,5 s kein Bild, obwohl eins bestellt ist): nicht darauf warten, direkt zeichnen
  const steht = bildLaeuft && jetzt - letztesBild > 1500 && !document.hidden;
  if (steht) {
    cancelAnimationFrame(bildNr);
    bildLaeuft = false;
    if (jetzt - gewecktZeit > 15000 && window.Android && Android.weckeAnzeige) { gewecktZeit = jetzt; Android.weckeAnzeige(); }
  }
  // Vom freien Zeigen zurück auf die Linie: kurz hingleiten und sofort wieder als „auf der Linie“ führen. Das normale
  // Gleiten dauert länger als der GPS-Takt, wird also nie fertig – die Linie hinter dem Auto blieb dadurch stehen.
  if (aufRoute && angezeigt && (angezeigt.off == null || angezeigt.linie !== aufRoute.linie)) {
    if (gleiten && gleiten.nach.off != null && gleiten.nach.linie === aufRoute.linie) angezeigt = { ...gleiten.nach };
    else dauer = Math.min(dauer, 450);
    abgefahren = nach.off; maleAbgefahren();
  }
  if (steht || !angezeigt || !ichMarke || abstandM(angezeigt, nach) > 300) {   // erstes Signal oder großer Sprung: nicht gleiten
    angezeigt = nach;
    gleiten = null;
    if (nach.off != null) { abgefahren = nach.off; maleAbgefahren(); }
    zeichneIchMarke();
    kameraAuf();
    return;
  }
  gleiten = { von: { ...angezeigt }, nach, t0: jetzt, dauer };
  if (!bildLaeuft) { bildLaeuft = true; letztesBild = jetzt; bildNr = requestAnimationFrame(bild); }
}

/** Ein Fehler in einem Bild darf die Anzeige nicht dauerhaft anhalten. */
function bild(jetzt) {
  letztesBild = performance.now();
  try { bildSchritt(jetzt); } catch (e) { console.error(e); gleiten = null; bildLaeuft = false; }
}
function bildSchritt(jetzt) {
  if (!gleiten || !karte) { bildLaeuft = false; return; }
  const t = Math.max(0, Math.min(1, (jetzt - gleiten.t0) / gleiten.dauer));
  const { von, nach } = gleiten;
  if (von.off != null && nach.off != null && von.linie === nach.linie && F && F.linie === nach.linie) {
    const d = von.off + (nach.off - von.off) * t;
    const q = punktAuf(d);
    angezeigt = { lat: q.lat, lng: q.lng, r: richtungAuf(d), off: d, linie: nach.linie };
    if (Math.abs(d - abgefahren) > 1.5) { abgefahren = d; maleAbgefahren(); }
  } else {
    angezeigt = { lat: von.lat + (nach.lat - von.lat) * t, lng: von.lng + (nach.lng - von.lng) * t,
      r: winkelMisch(von.r, nach.r, t), off: null, linie: null };
  }
  zeichneIchMarke();
  kameraAuf();
  if (t < 1) bildNr = requestAnimationFrame(bild);
  else {
    // am Ziel des Gleitens die Lage auf der Linie behalten – sonst gleitet der nächste Schritt wieder
    // „frei“ und die Linie unter dem Pfeil wird nicht gelöscht
    angezeigt = { ...angezeigt, off: nach.off, linie: nach.linie };
    if (nach.off != null && F && F.linie === nach.linie) { abgefahren = nach.off; maleAbgefahren(); }
    gleiten = null; bildLaeuft = false;
  }
}

function zeichneIchMarke() {
  if (!ichMarke) {
    const el = document.createElement('div');
    el.className = 'ich';
    el.innerHTML = (MARKER_SVG[einst.marker] || MARKER_SVG.dreieck) + MARKER_OHNE;
    ichMarke = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'viewport', subpixelPositioning: true })
      .setLngLat([angezeigt.lng, angezeigt.lat]).addTo(karte);
  }
  ichMarke.setLngLat([angezeigt.lng, angezeigt.lat]);
  ichMarke.getElement().classList.toggle('ohne-richtung', angezeigt.r == null);
  if (angezeigt.r != null) ichMarke.setRotation(angezeigt.r);
}

// Automatischer Zoom nach Tempo: langsam = nah (Stadt, Abbiegen), schnell = weiter weg (mehr Vorausblick).
// Kurz vor einem Manöver wird wieder herangezoomt. Eigener Zoom mit zwei Fingern bleibt als Versatz erhalten.
const ZOOM_STUFEN = [[0, 17.7], [30, 17.6], [50, 17.1], [80, 16.4], [120, 15.5]];   // km/h → Zoom in der 3D-Ansicht
let tempoGlatt = 0, zoomGlatt = null, zoomZeit = 0;
function zoomWunsch() {
  const kmh = tempoGlatt * 3.6, S = ZOOM_STUFEN;
  let z = S[S.length - 1][1];
  for (let i = 1; i < S.length; i++) {
    if (kmh <= S[i][0]) { z = S[i - 1][1] + (S[i][1] - S[i - 1][1]) * (kmh - S[i - 1][0]) / (S[i][0] - S[i - 1][0]); break; }
  }
  // vor dem nächsten Abbiegen (ab 300 m, voll ab 120 m) heranzoomen
  const G = F && (F.abseits ? F.rueck : F);
  if (G && G.anw) {
    const a = G.anw.find(x => x.off > G.fortschritt + 5);
    if (a) { const d = a.off - G.fortschritt; if (d < 300) z = Math.max(z, z + (17.4 - z) * Math.min(1, (300 - d) / 180)); }
  }
  return z - (ist3D() ? 0 : 1);          // die flache Karte zeigt bei gleichem Zoom weniger Vorausblick
}
/** Aktueller Zoom: gleitet weich zum Wunsch (höchstens ~0,35 Stufen pro Sekunde). */
function zoomJetzt() {
  const ziel = zoomWunsch(), jetzt = performance.now();
  if (zoomGlatt == null || jetzt - zoomZeit > 3000) zoomGlatt = ziel;
  else { const m = 0.35 * (jetzt - zoomZeit) / 1000; zoomGlatt += Math.max(-m, Math.min(m, ziel - zoomGlatt)); }
  zoomZeit = jetzt;
  return zoomGlatt + ((F && F.zoomVersatz) || 0);
}

/** Kamerawerte: Perspektive (gedreht, stark gekippt, eigene Position im unteren Drittel) oder Draufsicht. */
function kameraZiel() {
  const h = karte.getContainer().clientHeight;
  const p = angezeigt || F.pos;
  if (ist3D()) {
    return { center: [p.lng, p.lat], pitch: kippWert(), zoom: zoomJetzt(),
      bearing: kameraRichtung(),
      padding: { top: h * 0.45, bottom: 0, left: 0, right: 0 } };
  }
  // flache 2D-Karte: nicht eingenordet, sondern wie in 3D mit der Straße nach vorn
  return { center: [p.lng, p.lat], pitch: 0, zoom: zoomJetzt(),
    bearing: kameraRichtung(),
    padding: { top: h * 0.3, bottom: 0, left: 0, right: 0 } };
}

/** Überblick: flach, in der aktuellen Drehung, so weit zurück, dass die (restliche) Strecke knapp ins Bild passt. */
function zeigeUebersicht() {
  if (!karte || !F || !F.linie) return false;
  const pts = restLinie(Math.max(0, Math.min(abgefahren, F.gesamt - 1))).map(q => maplibregl.MercatorCoordinate.fromLngLat([q[1], q[0]]));
  const w = karte.getBearing() * Math.PI / 180, c = Math.cos(w), s = Math.sin(w);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const m of pts) {                                   // in das gedrehte Bild umrechnen
    const x = m.x * c + m.y * s, y = -m.x * s + m.y * c;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const el = karte.getContainer(), R = el.getBoundingClientRect();
  const oben = Math.max(0, $('#kopf').getBoundingClientRect().bottom - R.top) + 30;
  const unten = Math.max(0, R.bottom - $('#unten').getBoundingClientRect().top) + 30;
  const pad = { top: oben, bottom: unten, left: 36, right: 36 };
  const bw = Math.max(50, R.width - pad.left - pad.right), bh = Math.max(50, R.height - pad.top - pad.bottom);
  const zoom = Math.min(17, Math.log2(Math.min(bw / ((x1 - x0) || 1e-9), bh / ((y1 - y0) || 1e-9)) / 512));
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const mitte = new maplibregl.MercatorCoordinate(mx * c - my * s, mx * s + my * c).toLngLat();
  F.uebersicht = { folgte: !!F.folgen };
  F.folgen = false;
  $('#zentrieren').hidden = false;
  weichBis = performance.now() + 600;
  karte.easeTo({ center: mitte, zoom, pitch: 0, bearing: karte.getBearing(), padding: pad, duration: 600 });
  return true;
}

/** Bild für Bild: Kamera direkt auf die gleitende Position setzen. */
function kameraAuf() {
  if (!karte || !F || !F.folgen || ansicht !== 'fahrt' || !(angezeigt || F.pos)) return;
  // Finger auf der Karte (Zoomen, Drehen) oder weicher Übergang läuft: nicht dazwischenfunken –
  // jumpTo würde die Geste von MapLibre abbrechen
  if (finger.size || performance.now() < weichBis) return;
  karte.jumpTo(kameraZiel());
}

/** Beim Umschalten (3D/2D, Zentrieren, Einblenden): weich zur Folge-Ansicht übergehen. */
function folgeKamera(sofort = false, dauer = 700) {
  if (!karte || !F || !(angezeigt || F.pos) || !F.folgen || ansicht !== 'fahrt' || finger.size) return;
  const d = sofort ? 0 : dauer;
  weichBis = performance.now() + d;
  karte.easeTo({ ...kameraZiel(), duration: d });
}

/** Finger auf der Karte mitzählen; solange einer liegt, gehört die Karte dem Nutzer. */
const finger = new Set();
let weichBis = 0;
function richteFingerEin() {
  karte.getCanvasContainer().addEventListener('pointerdown', e => {
    if (e.isPrimary) finger.clear();         // erster Finger: ein verlorenes „Finger weg“ von früher zählt nicht mehr
    finger.add(e.pointerId);
  }, true);
  const weg = e => {
    if (!finger.delete(e.pointerId) || finger.size) return;
    if (F && F.folgen) setTimeout(() => folgeKamera(false, 450), 60);   // nach dem Zoomen sanft wieder einfangen
  };
  document.addEventListener('pointerup', weg, true);
  document.addEventListener('pointercancel', weg, true);
}

/** Fahrtrichtung: nur aus guten Messungen (ab 2,5 m/s und brauchbarer Genauigkeit) oder aus der Bewegung selbst
 *  (zwei Positionen mindestens 15 m auseinander). Sonst bleibt die letzte stabile Richtung – im Stand dreht nichts. */
let bewegAnker = null, richtungGut = null;   // richtungGut = { r, zeit }: letzte verlässliche Fahrtrichtung
const RICHTUNG_TEMPO = 2.5, RICHTUNG_GEN = 20;
function aktualisiereRichtung(richtung, tempo, gen = -1, lat = null, lng = null) {
  const genau = !(gen > RICHTUNG_GEN);
  let r = tempo >= RICHTUNG_TEMPO && richtung >= 0 && genau ? richtung : null;
  if (lat != null) {
    const p = { lat, lng };
    if (!bewegAnker || !genau) bewegAnker = genau ? p : bewegAnker;
    else {
      const d = abstandM(bewegAnker, p);
      if (d >= Math.max(15, 1.5 * (gen > 0 ? gen : 0))) {
        const [ax, ay] = xy(bewegAnker.lat, bewegAnker.lng), [bx, by] = xy(lat, lng);
        if (r == null && tempo >= 1) r = (Math.atan2(bx - ax, by - ay) * 180 / Math.PI + 360) % 360;
        bewegAnker = p;
      }
    }
  }
  if (r == null && F && F.linie && !F.abseits && richtungGlatt == null) {
    const a = F.linie[F.idx], b = F.linie[Math.min(F.idx + 3, F.linie.length - 1)];
    if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
      const [ax, ay] = xy(a[0], a[1]), [bx, by] = xy(b[0], b[1]);
      r = (Math.atan2(bx - ax, by - ay) * 180 / Math.PI + 360) % 360;
    }
  }
  if (r == null) return;
  if (tempo >= RICHTUNG_TEMPO && genau) richtungGut = { r, zeit: Date.now() };
  if (richtungGlatt == null) { richtungGlatt = r; return; }
  const diff = ((r - richtungGlatt + 540) % 360) - 180;
  richtungGlatt = (richtungGlatt + diff * 0.5 + 360) % 360;
}
/** Verlässliche Fahrtrichtung der letzten 30 s (für TomTom) oder null. */
const fahrtRichtung = () => richtungGut && Date.now() - richtungGut.zeit < 30000 ? richtungGut.r : null;

// Kamera dreht ruhig: höchstens 45°/s abseits der Linie (90°/s auf der Linie), kleine Wackler unter 8° abseits gar nicht
let kamR = null, kamZeit = 0;
function kameraRichtung() {
  const ziel = angezeigt && angezeigt.r != null ? angezeigt.r : null, jetzt = performance.now();
  if (ziel == null) return karte.getBearing();
  const dt = (jetzt - kamZeit) / 1000;
  kamZeit = jetzt;
  if (kamR == null || dt > 1.5 || dt < 0) return (kamR = ziel);
  const aufLinie = angezeigt.off != null, diff = ((ziel - kamR + 540) % 360) - 180;
  if (!aufLinie && Math.abs(diff) < 8) return kamR;
  const schritt = Math.max((aufLinie ? 90 : 45) * dt, Math.abs(diff) * Math.min(1, dt * 2) * 0.5);
  kamR = (kamR + Math.sign(diff) * Math.min(Math.abs(diff), schritt) + 360) % 360;
  return kamR;
}


// ------------------------------------------------------------ Tipp auf die Fahrkarte

let fahrMenueZuletzt = 0;

async function adresseZu(lat, lng) {
  const q = new URLSearchParams({ key: einst.key, language: tomtomSprache() });
  const d = await holeJson(`https://api.tomtom.com/search/2/reverseGeocode/${lat.toFixed(6)},${lng.toFixed(6)}.json?${q}`);
  const a = ((d.addresses || [])[0] || {}).address || {};
  const strasse = [a.streetName, a.streetNumber].filter(Boolean).join(' ');
  const ort = a.municipality || a.municipalitySubdivision || '';
  return strasse ? (ort ? `${strasse}, ${ort}` : strasse) : (a.freeformAddress || null);
}

// ------------------------------------------------------------ Anker per Finger auf der Route
// Route 1 s halten (Ring + Vibration), ziehen, loslassen: Anker in genau diesem Abschnitt der Route.

function zeigeRing(x, y) {
  const r = document.createElement('div');
  r.className = 'ring';
  r.innerHTML = '<span></span><span></span><span></span><b></b>';
  r.style.transform = `translate(${x}px, ${y}px)`;
  document.body.appendChild(r);
  return r;
}

/** Index des Abschnitts (zwischen zwei Routenpunkten), in dem ein Punkt der Routenlinie liegt. */
function abschnittBei(ll) {
  const [x, y] = xy(ll.lat, ll.lng);
  const n = naechster(x, y, F.xy, 0, F.xy.length - 1);
  const off = versatz(n);
  let j = 0;
  while (j < F.punktOff.length - 2 && F.punktOff[j + 1] <= off) j++;
  return j;
}

// Zielen mit dem Finger: die Nadel steht ein Stück ÜBER dem Finger, der Infokasten rechts daneben –
// so verdeckt der Finger nicht, wohin man zielt. Gewählt wird die Spitze der Nadel.
const ZIEL_HOCH = 70;   // Nadelspitze über dem Berührpunkt: rund 30 px über der Fingerkuppe – überall gleich
function zielAnzeige(hoch = ZIEL_HOCH) {
  const el = document.createElement('div');
  el.className = 'fingernadel';
  el.innerHTML = '<svg viewBox="0 0 28 38" aria-hidden="true"><path d="M14 37 C14 37 2 22 2 13.5 A12 12 0 0 1 26 13.5 C26 22 14 37 14 37 Z" fill="#e6007a" stroke="#fff" stroke-width="2.5"/><circle cx="14" cy="13.5" r="4.2" fill="#fff"/></svg>';
  const pin = new maplibregl.Marker({ element: el, anchor: 'bottom' });
  const info = document.createElement('div');
  info.className = 'zielinfo';
  info.hidden = true;
  $('#fahrt').appendChild(info);          // gehört zur Karte: wandert mit ihr aus dem Bild
  let dran = false, x = 0, y = 0;
  // Finger bzw. Nadel nahe am Bildrand: die Karte schiebt sich von selbst in diese Richtung weiter (je näher, desto schneller)
  let letzteE = null, schubAn = false;
  const RAND = 70, TEMPO = 10;
  const schub = () => {
    if (!schubAn) return;
    if (letzteE && dran && finger.size <= 1) {
      const r = karte.getContainer().getBoundingClientRect(), kopf = $('#kopf').getBoundingClientRect();
      const oben = Math.max(0, kopf.height > 4 ? kopf.bottom - r.top : 0);          // oben zählt die Kante unter den Kästen
      const fx = letzteE.clientX - r.left, fy = letzteE.clientY - r.top;
      const kraft = d => Math.min(1, Math.max(0, (RAND - d) / RAND));
      const dx = kraft(r.width - fx) - kraft(fx), dy = kraft(r.height - fy) - kraft(fy - hoch - oben);
      if (dx || dy) {
        karte.panBy([dx * TEMPO, dy * TEMPO], { duration: 0 });
        if (Z.beiSchub) Z.beiSchub(letzteE); else Z.setze(letzteE);
      }
    }
    requestAnimationFrame(schub);
  };
  const Z = {
    info,
    punkt(e) {
      const r = karte.getContainer().getBoundingClientRect();
      return karte.unproject([e.clientX - r.left, e.clientY - r.top - hoch]);
    },
    setze(e) {
      const ll = Z.punkt(e);
      pin.setLngLat(ll);
      if (!dran) { pin.addTo(karte); dran = true; }
      letzteE = e;
      if (!schubAn) { schubAn = true; requestAnimationFrame(schub); }
      x = e.clientX; y = e.clientY - hoch;
      Z.lege();
      return ll;
    },
    /** Kasten wieder an die Nadel legen – wenn sich das Bild geändert hat (Tastatur zu, Handy gedreht). */
    neuLegen() {
      if (!dran) return;
      const ll = pin.getLngLat(), q = karte.project(ll), r = karte.getContainer().getBoundingClientRect();
      x = r.left + q.x; y = r.top + q.y;
      Z.lege();
    },
    /** Nadel ohne Finger auf einen Ort setzen (Suchtreffer). */
    setzeOrt(ll) {
      pin.setLngLat([ll.lng, ll.lat]);
      if (!dran) { pin.addTo(karte); dran = true; }
      const q = karte.project([ll.lng, ll.lat]), r = karte.getContainer().getBoundingClientRect();
      x = r.left + q.x; y = r.top + q.y;
      Z.lege();
    },
    /** Kasten rechts neben den Nadelkopf legen, am rechten Rand links daneben, nie aus dem Bild. */
    lege() {
      const w = info.offsetWidth, h = info.offsetHeight;
      let links, oben = y - 18 - h / 2;                        // neben dem Nadelkopf
      if (x + 24 + w <= innerWidth - 8) links = x + 24;        // rechts daneben
      else if (x - 24 - w >= 8) links = x - 24 - w;            // kein Platz: links daneben
      else {                                                   // auch das nicht: über die Nadel
        links = x - w / 2;
        oben = y - 46 - h;
        if (oben < 8) oben = y + 10;                           // ganz oben: unter die Spitze
      }
      links = Math.max(8, Math.min(links, innerWidth - w - 8));
      oben = Math.max(8, Math.min(oben, innerHeight - h - 8));
      info.style.transform = `translate(${links}px, ${oben}px)`;
    },
    text(t) { info.textContent = t; info.hidden = !t; Z.lege(); },
    /** Finger ist oben: nicht mehr von selbst schieben. */
    halt() { schubAn = false; },
    weg() { schubAn = false; pin.remove(); info.remove(); },
  };
  return Z;
}

/** Feste Routenlinie (samt Stau) ein- oder ausblenden – während der gestrichelten Vorschau ist sie weg. */
function zeigeRoute(an) {
  for (const id of ['route', 'route-rand', 'stau']) {
    try { if (karte.getLayer(id)) karte.setLayoutProperty(id, 'visibility', an ? 'visible' : 'none'); } catch { /* Stil lädt */ }
  }
}

function richteAnkerZiehenEin() {
  const c = karte.getCanvasContainer();
  c.addEventListener('pointerdown', ev => {
    if (!F || !F.linie || zielScharf || zielOffen || ev.button !== 0 || !karte.getLayer('route')) return;
    if (ev.target.closest && ev.target.closest('.maplibregl-marker')) return;     // Marken ziehen sich selbst
    const rect = c.getBoundingClientRect();
    const px = ev.clientX - rect.left, py = ev.clientY - rect.top;
    const treffer = karte.queryRenderedFeatures([[px - 16, py - 16], [px + 16, py + 16]], { layers: ['route', 'route-rand'] });
    if (!treffer.length) return;
    starteZug(ev, { art: 'linie', j: abschnittBei(karte.unproject([px, py])) });
  });
}

/** Mit dem Finger ziehen: 1 s halten, dann zeigen Ringe den Griff und die Nadel steht über dem Finger.
 *  was = { art: 'linie', j } neuer Anker in Abschnitt j · { art: 'punkt', i, loeschbar, stop } Routenpunkt i verschieben
 *  (Tipp ohne Ziehen: löschen fragen) · { art: 'park' } · { art: 'fav' } · { art: 'leerstart' } */
function starteZug(ev, was) {
  if (!F || !karte || zielScharf || zielOffen || ev.button !== 0) return;
  const id = ev.pointerId, sx = ev.clientX, sy = ev.clientY, fahrt = F, folgte = F.folgen;
  const mitRoute = (was.art === 'linie' || was.art === 'punkt') && !!F.linie;
  const P = F.route.punkte, n = P.length;
  const a = was.art === 'linie' ? was.j : was.i - 1, b = was.art === 'linie' ? was.j + 1 : was.i + 1;
  const vonP = mitRoute && a >= 0 ? P[a] : null, nachP = mitRoute && b < n ? P[b] : null;
  const o1 = vonP ? F.punktOff[a] : 0, o2 = nachP ? F.punktOff[b] : (F.gesamt || 0);
  const altPts = [vonP, was.art === 'punkt' ? P[was.i] : null, nachP].filter(Boolean);
  let aktiv = false, Z = null, vorbei = false, ring = null, letzte = ev, losgelassen = false;
  // Live-Vorschau der neuen Strecke: höchstens alle 0,5 s eine Anfrage, immer nur eine gleichzeitig
  let vorschauLaeuft = false, vorschauWunsch = null, vorschauZuletzt = 0, basis = null;
  async function vorschau() {
    if (!mitRoute || vorschauLaeuft || !vorschauWunsch || vorbei) return;
    const warte = 500 - (Date.now() - vorschauZuletzt);
    if (warte > 0) { setTimeout(vorschau, warte); return; }
    const ll = vorschauWunsch;
    vorschauWunsch = null;
    vorschauLaeuft = true;
    vorschauZuletzt = Date.now();
    try {
      const pts = [vonP, { lat: ll.lat, lng: ll.lng }, nachP].filter(Boolean);
      if (pts.length < 2) return;
      if (!basis) basis = altPts.length >= 2 ? await tomtom(altPts, false) : { zeit: 0, laenge: 0 };
      const e = await tomtom(pts, false);
      if (vorbei) return;
      // die ganze Route gestrichelt mit dem neuen Abschnitt, die feste Linie solange ausgeblendet
      const davor = vonP ? F.linie.filter((q, i) => F.kum[i] <= o1 && F.kum[i] >= abgefahren) : [];
      const danach = nachP ? F.linie.filter((q, i) => F.kum[i] >= o2) : [];
      setzeDaten('vorschau', linieGeo([...davor, ...e.linie, ...danach]));
      zeigeRoute(false);
      Z.vorschau = { diff: e.zeit - basis.zeit, dm: e.laenge - basis.laenge, fuer: ll };
      if (losgelassen) maleVorschau(Z);       // Pin-Box ist offen: Umweg dort eintragen
      else {
        const dz = Math.round((e.zeit - basis.zeit) / 60);
        const diff = dz === 0 ? ' (±0)' : ` (${dz > 0 ? '+' : '−'}${Math.abs(dz)} min)`;
        Z.text(`${km(F.gesamt + e.laenge - basis.laenge)} · ${dauer((F.zeit || 0) + (F.stempelPlus || 0) + e.zeit - basis.zeit)}${diff}`);
      }
    } catch { /* Vorschau ist nur eine Hilfe */ }
    finally { vorschauLaeuft = false; if (vorschauWunsch) vorschau(); }
  }
  // behalten = Nadel und gestrichelte Vorschau bleiben (Linie losgelassen: Pin-Box zeigt den Umweg)
  const aufraeumen = (behalten = false) => {
    document.removeEventListener('pointermove', bewege);
    document.removeEventListener('pointerup', ende);
    document.removeEventListener('pointercancel', ende);
    document.removeEventListener('pointerdown', zweiter, true);
    clearTimeout(timer);
    if (aktiv) { karte.dragPan.enable(); karte.touchZoomRotate.enable(); }
    ring?.remove(); ring = null;
    if (behalten) return;
    Z?.weg();
    vorbei = true;
    if (mitRoute) { setzeDaten('vorschau', GEO_LEER); zeigeRoute(true); }
    if (aktiv && F === fahrt) { F.folgen = folgte; $('#zentrieren').hidden = F.folgen; }
  };
  // zweiter Finger = Zoomen oder Drehen: dann wird nichts verschoben – auch nicht, wenn schon gezogen wird
  const zweiter = e => { if (e.pointerId !== id) aufraeumen(); };
  /** Linie losgelassen: noch kein Anker – erst die Pin-Box mit dem Umweg (+/− Minuten). „Anchor“ setzt ihn in genau
   *  diesem Abschnitt; Tipp daneben verwirft Box, gestrichelte Vorschau und Nadel. */
  function zeigeZugBox(ll) {
    aufraeumen(true);
    losgelassen = true;
    Z.halt();
    zielFolgteVorher = folgte;
    Z.abschnitt = was.j;
    Z.eigeneVorschau = true;
    const weg = Z.weg;
    Z.weg = () => { weg(); vorbei = true; setzeDaten('vorschau', GEO_LEER); zeigeRoute(true); };
    // die letzte Vorschau galt evtl. noch einer früheren Fingerstelle: für die Stelle des Loslassens nachrechnen
    if (!Z.vorschau || Z.vorschau.fuer.lat !== ll.lat || Z.vorschau.fuer.lng !== ll.lng) { vorschauWunsch = ll; vorschau(); }
    const ort = { lat: ll.lat, lng: ll.lng, name: `Map point ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}` };
    zeigePinOptionen(Z, ort);
    adresseZu(ll.lat, ll.lng).then(n => { if (n && zielOffen === Z) { ort.name = n; bauePinBox(); } }).catch(() => {});
  }
  // 1 s halten (Ringe + kurzes Vibrieren), erst dann greift der Finger den Punkt bzw. die Linie
  const timer = setTimeout(() => {
    if (finger.size > 1) { aufraeumen(); return; }
    aktiv = true;
    karte.dragPan.disable();
    karte.touchZoomRotate.disable();
    F.folgen = false;
    ring = zeigeRing(letzte.clientX, letzte.clientY);
    Z = zielAnzeige();
    Z.beiSchub = e => { vorschauWunsch = Z.setze(e); vorschau(); };
    vorschauWunsch = Z.setze(letzte);
    if (mitRoute) Z.text('…');
    if (window.Android && Android.vibriere) Android.vibriere(40);
    vorschau();
  }, 1000);
  function bewege(e) {
    if (e.pointerId !== id) return;
    letzte = e;
    if (!aktiv) {   // Finger bewegt, bevor 1 s um ist: normales Verschieben der Karte
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) aufraeumen();
      return;
    }
    ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    vorschauWunsch = Z.setze(e); vorschau();
  }
  function ende(e) {
    if (e.pointerId !== id) return;
    const war = aktiv, ll = war ? Z.punkt(e) : null;
    if (war && was.art === 'linie' && e.type === 'pointerup' && F === fahrt) { fahrMenueZuletzt = Date.now(); zeigeZugBox(ll); return; }
    aufraeumen();
    if (e.type !== 'pointerup' || F !== fahrt) return;
    fahrMenueZuletzt = Date.now();
    if (!war) {                       // Tipp ohne Ziehen: erst der Name, beim zweiten Tipp die Frage
      if (zeigeMarkenName(`${was.art}:${was.i ?? ''}:${was.ende || ''}`, was.name)) return;
      if (was.art === 'punkt' && was.loeschbar && confirm(was.stop ? 'Remove this stop?' : 'Remove this anchor?')) loeschePunkt(was.i);
      else if (was.art === 'punkt' && was.ende && confirm(was.ende === 'start' ? 'Remove the start?' : 'Remove the destination?')) loescheEnde(was.ende);
      else if (was.art === 'leerstart' && confirm('Remove the start?')) { delete F.route.start; zeigePlan(); }
      else if (was.art === 'leerziel' && confirm('Remove the destination?')) { delete F.route.ziel; zeigePlan(); }
      else if (was.art === 'park' && confirm('Remove the parking spot?')) { parken = null; speichere('parken', null); zeigeParken(); }
      return;
    }
    const ort = { lat: ll.lat, lng: ll.lng };
    if (was.art === 'punkt') verschiebePunkt(was.i, ort);
    else if (was.art === 'park') parkeHier({ ...ort, name: parken ? parken.name : '' });
    else if (was.art === 'fav' && favEdit) { favEdit.lat = ort.lat; favEdit.lng = ort.lng; zeigeFavMarke(); zeigeSpeichern(); }
    else if (was.art === 'leerziel') { F.route.ziel = { ...ort, name: F.route.ziel.name }; zeigePlan(); }
    else if (was.art === 'leerstart') { F.route.start = { ...ort, name: `Map point ${ort.lat.toFixed(5)}, ${ort.lng.toFixed(5)}` }; zeigePlan(); }
    if (F.folgen) folgeKamera();
  }
  document.addEventListener('pointermove', bewege);
  document.addEventListener('pointerup', ende);
  document.addEventListener('pointercancel', ende);
  document.addEventListener('pointerdown', zweiter, true);
}

/** Punkte-Folge einer gespeicherten Route mit Herkunft (Station, Formpunkt) – wie im Planer. */
function flacheAus(stationen) {
  const aus = [];
  (stationen || []).forEach((s, i) => {
    if (s.typ === 'baustein') (s.punkte || []).forEach((p, k) => aus.push({ st: i, bau: k }));
    else if (s.lat != null) aus.push({ st: i });
    else return;
    (s.form || []).forEach((f, k) => aus.push({ st: i, form: k }));
  });
  return aus;
}

/** Abschnitt (zwischen zwei Punkten), in dem ein neuer Punkt den kleinsten Umweg ergibt. */
function besterAbschnitt(pts, ort, nurVorUns) {
  const d = (p, q) => { const [ax, ay] = xy(p.lat, p.lng), [bx, by] = xy(q.lat, q.lng); return Math.hypot(ax - bx, ay - by); };
  let best = -1, bestUmweg = Infinity;
  for (let j = 0; j < pts.length - 1; j++) {
    if (nurVorUns && F.punktOff && F.punktOff[j + 1] != null && F.punktOff[j + 1] <= F.fortschritt) continue;
    const u = d(pts[j], ort) + d(ort, pts[j + 1]) - d(pts[j], pts[j + 1]);
    if (u < bestUmweg) { bestUmweg = u; best = j; }
  }
  return best < 0 ? pts.length - 2 : best;
}
/** Stationen passend zu den Punkten machen (ältere Routen, Routen mit Bausteinen): Start, Ziel, dazwischen Anker. */
function sichereStationen(r) {
  const fl = flacheAus(r.stationen);
  if (fl.length === r.punkte.length && !(r.stationen || []).some(s => s.typ === 'baustein')) { r.stationen = kopie(r.stationen); return; }
  const P = r.punkte, alt = r.stationen || [];
  r.stationen = [station({ ...P[0], name: (alt[0] || {}).name || 'Start' }, P.slice(1, -1).map(q => ({ lat: q.lat, lng: q.lng }))),
    station({ ...P[P.length - 1], name: (alt[alt.length - 1] || {}).name || 'Destination' })];
}
/** Nach einer Änderung an der Route: merken und neu berechnen. Gespeichert wird erst mit ✓ (oder am Ende der Fahrt gefragt). */
function routeGeaendert(text) {
  const r = F.route;
  if (!r.frei) {
    if (r.id) F.geaendert = true;
    merkeAktiveFahrt(r, !!r.id);
  }
  fahrtStatus(text + ' – recalculating …');
  zeigeSpeichern();
  ladeGrundroute(F);
}
/** Ankerpunkt (stop = false) oder Zwischenstopp in die Route einfügen: in den Abschnitt mit dem kleinsten Umweg. */
function fuegeAnkerInFahrt(ort, abschnitt = null, stop = false) {
  const r = F.route;
  if (r.frei) {
    // freie Fahrt: zwischen aktueller Position und Ziel
    const pts = [F.pos || r.punkte[0], ...(r.zwischen || []), r.ziel];
    const j = abschnitt != null ? Math.min(abschnitt, pts.length - 2) : besterAbschnitt(pts, ort, false);
    r.zwischen = r.zwischen || [];
    r.zwischen.splice(j, 0, { lat: ort.lat, lng: ort.lng, ...(stop ? { stop: true, name: ort.name } : {}) });
  } else {
    const j = abschnitt != null ? Math.min(abschnitt, r.punkte.length - 2) : besterAbschnitt(r.punkte, ort, true);
    sichereStationen(r);
    const q = flacheAus(r.stationen)[j], s = r.stationen[q.st], k = q.form != null ? q.form + 1 : 0;
    if (stop) r.stationen.splice(q.st + 1, 0, station(ort, s.form.splice(k)));   // Anker dahinter gehören zum neuen Stopp
    else s.form.splice(k, 0, { lat: ort.lat, lng: ort.lng });
    r.punkte = r.punkte.slice();
    r.punkte.splice(j + 1, 0, { lat: ort.lat, lng: ort.lng });
    // nur der geteilte Abschnitt wird neu berechnet, alle anderen Abschnitte bleiben exakt gleich
    if (Array.isArray(r.linie) && r.linie.length === r.punkte.length - 2) { r.linie = r.linie.slice(); r.linie.splice(j, 1, null, null); }
    else r.linie = null;
  }
  sprich(stop ? 'Stop added. Recalculating.' : 'Anchor added. Recalculating.');
  routeGeaendert(stop ? 'Stop added' : 'Anchor added');
}
/** Routenpunkt i (Anker, Stopp, Start, Ziel) an eine andere Stelle setzen. */
function verschiebePunkt(i, ort) {
  const r = F.route, n = r.punkte.length, ll = { lat: ort.lat, lng: ort.lng };
  const name = ort.name || `Map point ${ort.lat.toFixed(5)}, ${ort.lng.toFixed(5)}`;
  let benannt = null;
  if (r.frei) {
    if (i === n - 1) { r.ziel = ll; r.name = name; benannt = r; speichere('aktiveFahrt', { typ: 'ziel', name, ...ll }); }
    else if (i > 0) Object.assign(r.zwischen[i - 1], ll, { erledigt: false, nah: false, dahinter: 0 });
    else return;
  } else {
    sichereStationen(r);
    const q = flacheAus(r.stationen)[i], s = r.stationen[q.st];
    if (q.form != null) s.form[q.form] = ll;
    else { Object.assign(s, ll, { name }); benannt = s; }
    r.punkte = r.punkte.slice();
    r.punkte[i] = ll;
    if (Array.isArray(r.linie) && r.linie.length === n - 1) { r.linie = r.linie.slice(); if (i > 0) r.linie[i - 1] = null; if (i < n - 1) r.linie[i] = null; }
    else r.linie = null;
  }
  // Adresse als Namen nachtragen
  if (benannt && !ort.name) adresseZu(ll.lat, ll.lng).then(a => { if (a && benannt.name === name) { benannt.name = a; if (F && F.route === r && !r.frei) merkeAktiveFahrt(r, !!r.id); } }).catch(() => {});
  routeGeaendert(i === 0 ? 'Start moved' : i === n - 1 ? 'Destination moved' : 'Point moved');
}
/** Anker oder Zwischenstopp i entfernen (Start und Ziel bleiben). */
function loeschePunkt(i) {
  const r = F.route, n = r.punkte.length;
  if (i <= 0 || i >= n - 1) return;
  if (r.frei) r.zwischen.splice(i - 1, 1);
  else {
    sichereStationen(r);
    const q = flacheAus(r.stationen)[i], s = r.stationen[q.st];
    if (q.form != null) s.form.splice(q.form, 1);
    else { r.stationen[q.st - 1].form.push(...(s.form || [])); r.stationen.splice(q.st, 1); }   // seine Anker bleiben
    r.punkte = r.punkte.slice();
    r.punkte.splice(i, 1);
    if (Array.isArray(r.linie) && r.linie.length === n - 1) { r.linie = r.linie.slice(); r.linie.splice(i - 1, 2, null); }
    else r.linie = null;
  }
  routeGeaendert('Point removed');
}

/** Start oder Ziel entfernen. Gibt es Zwischenstopps, rückt der nächste bzw. letzte Stopp nach. Sonst bleibt bei einer
 *  noch nicht gespeicherten Route nur der andere Punkt stehen (leere Karte mit Start oder Ziel); eine gespeicherte
 *  Route braucht beides – dort den Punkt verschieben statt löschen. */
function loescheEnde(ende) {
  const r = F.route, n = r.punkte.length;
  const leereKarte = extra => {
    planAn = true;
    speichere('aktiveFahrt', null);
    beginne({ id: null, name: '', leer: true, frei: true, punkte: [], ...extra });
    F.folgen = false;
    $('#zentrieren').hidden = false;
  };
  if (r.frei) {
    if (ende !== 'ziel') return;
    const zw = r.zwischen || [];
    let m = -1;
    zw.forEach((z, k) => { if (z.stop) m = k; });
    if (m < 0) { leereKarte({}); return; }
    r.ziel = { lat: zw[m].lat, lng: zw[m].lng };
    r.name = zw[m].name || r.name;
    r.zwischen = zw.slice(0, m);
    speichere('aktiveFahrt', { typ: 'ziel', name: r.name, ...r.ziel });
    routeGeaendert('Destination removed');
    return;
  }
  sichereStationen(r);
  const fl = flacheAus(r.stationen), istStation = k => fl[k].form == null && fl[k].bau == null;
  const ganz = Array.isArray(r.linie) && r.linie.length === n - 1;
  if (ende === 'start') {
    let k = 1;
    while (k < n - 1 && !istStation(k)) k++;
    if (k === n - 1) {      // kein Stopp: es bliebe nur das Ziel
      if (r.id) { fahrtStatus('A saved route needs a start – move it instead'); return; }
      const z = r.stationen[fl[n - 1].st];
      leereKarte({ ziel: { lat: z.lat, lng: z.lng, name: z.name } });
      return;
    }
    r.stationen.splice(fl[0].st, 1);
    r.punkte = r.punkte.slice(k);
    r.linie = ganz ? r.linie.slice(k) : null;
    routeGeaendert('Start removed');
  } else {
    let k = n - 2;
    while (k > 0 && !istStation(k)) k--;
    if (k === 0) {          // kein Stopp: es bliebe nur der Start
      if (r.id) { fahrtStatus('A saved route needs a destination – move it instead'); return; }
      const a = r.stationen[fl[0].st];
      leereKarte({ start: { lat: a.lat, lng: a.lng, name: a.name } });
      return;
    }
    r.stationen[fl[k].st].form = [];
    r.stationen.splice(fl[n - 1].st, 1);
    r.punkte = r.punkte.slice(0, k + 1);
    r.linie = ganz ? r.linie.slice(0, k) : null;
    if (!r.id) r.name = r.stationen[fl[k].st].name || r.name;
    routeGeaendert('Destination removed');
  }
}

// Routenpunkte auf der Karte: Anker als kleine weiße Punkte, Start/Stopps/Ziel als Buchstaben – alle mit dem Finger ziehbar
let punktMarken = [];
const buchstabe = i => String.fromCharCode(65 + (i % 26));
function zeigePunktMarken() {
  punktMarken.forEach(m => m.remove());
  punktMarken = [];
  if (!karte || !F) return;
  const r = F.route, P = r.punkte || [], n = P.length;
  const marke = (p, text, klasse, zug, name, i = -1) => {
    const el = document.createElement('div');
    el.className = klasse;
    el.innerHTML = text ? `<b>${text}</b>` : '<i></i>';
    if (zug) { zug.name = name; el.addEventListener('pointerdown', ev => starteZug(ev, zug)); }
    el.addEventListener('click', ev => ev.stopPropagation());
    const m = new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(karte);
    m.punktNr = i;
    punktMarken.push(m);
  };
  if (r.leer) {
    if (r.start) marke(r.start, 'A', 'buchstabe start', { art: 'leerstart' }, r.start.name);
    if (r.ziel) marke(r.ziel, 'B', 'buchstabe ziel', { art: 'leerziel' }, r.ziel.name || r.name);
    return;
  }
  // freie Fahrt, Strecke noch nicht berechnet (z. B. kein GPS): das Ziel trotzdem schon zeigen
  if (!F.linie && r.frei && r.ziel) { marke(r.ziel, 'B', 'buchstabe ziel', null, r.ziel.name || r.name); return; }
  if (!F.linie || n < 2) return;
  const fl = r.frei ? null : flacheAus(r.stationen), passt = fl && fl.length === n;
  let b = 1;
  // Name des Punkts: aus der Station (feste Route) bzw. aus Ziel/Zwischenstopp (freie Fahrt)
  const nameVon = i => {
    if (passt && fl[i].form == null && fl[i].bau == null) { const st = r.stationen[fl[i].st]; if (st && st.name) return st.name; }
    if (r.frei) return i === n - 1 ? (r.ziel && r.ziel.name) || r.name : ((r.zwischen || [])[i - 1] || {}).name;
    return P[i].name;
  };
  P.forEach((p, i) => {
    if (i === 0) { if (!r.frei) marke(p, 'A', 'buchstabe start', { art: 'punkt', i, ende: 'start' }, nameVon(i)); return; }
    if (i === n - 1) { marke(p, buchstabe(passt ? fl[i].st : b), 'buchstabe ziel', { art: 'punkt', i, ende: 'ziel' }, nameVon(i)); return; }
    const stop = r.frei ? !!r.zwischen[i - 1].stop : passt && fl[i].form == null && fl[i].bau == null;
    if (stop) marke(p, buchstabe(passt ? fl[i].st : b++), 'buchstabe stopp', { art: 'punkt', i, loeschbar: true, stop: true }, nameVon(i), i);
    else marke(p, '', 'ankerpunkt', { art: 'punkt', i, loeschbar: true }, null, i);
  });
  versteckeErledigte();
}
/** Abgefahrene Stopps und Anker von der Karte nehmen; bei festen Routen sind sie im Planungsmodus wieder da. */
function versteckeErledigte() {
  if (!F || !F.punktOff || F.punktRef !== F.route.punkte) return;
  for (const m of punktMarken) {
    const i = m.punktNr;
    if (!(i > 0)) continue;
    const weg = F.route.frei ? !!F.route.punkte[i].erledigt : !planAn && F.punktOff[i] < F.fortschritt - 25;
    m.getElement().classList.toggle('erledigt', weg);
  }
}
/** Freie Fahrt: merken, welche Stopps/Anker erreicht sind – eine Neuberechnung führt sonst dorthin zurück.
 *  Erreicht = höchstens 60 m daran gewesen und auf der Linie vorbei (oder 15 Signale lang klar dahinter). */
function merkeErledigte() {
  if (!F.route.frei || !F.punktOff || F.punktRef !== F.route.punkte) return;
  const P = F.route.punkte;
  for (let i = 1; i < P.length - 1; i++) {
    const p = P[i];
    if (p.erledigt) continue;
    if (abstandM(F.pos, p) <= 60) p.nah = true;
    if (F.punktOff[i] >= F.fortschritt - 25) break;       // der nächste offene Punkt: weiter vorn nichts prüfen
    p.dahinter = (p.dahinter || 0) + 1;
    if (p.nah || p.dahinter >= 15) { p.erledigt = true; stempelAusgelassen(p); } else break;
  }
}

// ------------------------------------------------------------ Fahrt

// Feste Strecke: Jede Route trägt ihre exakte Linie in Abschnitten (route.linie[i] = Straßen zwischen
// punkte[i] und punkte[i+1]). Gefahren wird genau diese Linie. Berechnet wird ein Abschnitt nur, wenn er
// fehlt (neuer Anker, ältere Route ohne Linie) – danach bleibt er fest.
const linieGueltig = r => Array.isArray(r.linie) && r.punkte && r.linie.length === r.punkte.length - 1 &&
  r.linie.every(l => l && l.length >= 2);
const rundeLinie = legs => legs.map(leg => leg.map(q => [+q[0].toFixed(5), +q[1].toFixed(5)]));

async function sichereLinie(route) {
  const P = route.punkte;
  if (linieGueltig(route)) return;
  const komplettNeu = !Array.isArray(route.linie) || route.linie.length !== P.length - 1;
  if (komplettNeu) {
    // ältere Route ohne Linie: einmalig ohne Verkehr festschreiben
    const e = await tomtom(P, false, { verkehr: false, hereSperren: false });
    route.linie = rundeLinie(e.legs);
    // dauerhaft zur gespeicherten Route, wenn sie dort unverändert liegt
    const g = routen.find(x => x.id === route.id);
    if (g && !g.linie && g.punkte.length === P.length && g.punkte.every((q, i) => q.lat === P[i].lat && q.lng === P[i].lng)) {
      g.linie = route.linie;
      g.geaendert = new Date().toISOString();
      speichere('routen', routen);
    }
    return;
  }
  // einzelne Abschnitte fehlen (neuer Anker): nur diese berechnen, alle anderen bleiben unverändert
  for (let i = 0; i < route.linie.length; i++) {
    if (route.linie[i] && route.linie[i].length >= 2) continue;
    let j = i;
    while (j + 1 < route.linie.length && !route.linie[j + 1]) j++;
    // aktuelle Punkte lesen: kommt währenddessen ein Anker dazu, ist P schon veraltet (sonst Route aus 1 Punkt → HTTP 400)
    const teil = route.punkte.slice(i, j + 2);
    if (teil.length < 2) break;
    const e = await tomtom(teil, false, { hereSperren: false });
    rundeLinie(e.legs).forEach((leg, k) => { route.linie[i + k] = leg; });
    i = j;
  }
}

/** Gespeicherte Route fahren (feste Strecke). */
/** Laufende Fahrt merken (für Neustart der App / Rückkehr aus dem Planer), mit ungespeicherten Änderungen. */
function merkeAktiveFahrt(route, geaendert) {
  if (F && F.route === route && F.umleitungAlt && Array.isArray(route.linie)) route = { ...route, linie: linieOhneUmleitung(F) };
  if (!route.id) {      // geplante, noch nicht gespeicherte Route
    speichere('aktiveFahrt', { typ: 'entwurf', name: route.name, punkte: route.punkte, stationen: route.stationen, linie: route.linie,
      nichtFragen: !!route.nichtFragen });
    return;
  }
  speichere('aktiveFahrt', { typ: 'route', id: route.id, name: route.name,
    ...(geaendert ? { punkte: route.punkte, stationen: route.stationen, linie: route.linie, geaendert: true } : {}) });
}

/** geaendert = Route weicht von der gespeicherten ab (Anker in der Fahrt, Änderung im Planer ohne Speichern). */
function starteFahrt(route, geaendert = false) {
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  merkeAktiveFahrt(route, geaendert);
  beginne({ ...route, punkte: route.punkte.slice(), linie: Array.isArray(route.linie) ? route.linie.slice() : null });
  F.geaendert = geaendert;
  zeigeSpeichern();
}

/** Änderungen einer Fahrt an einer gespeicherten Route: Speicherdialog mit Namensfeld (Speichern-Symbol auf der Karte,
 *  Home, Ankunft, Fahrt beenden). Gleicher Name: „Save“ überschreibt, „Save new“ speichert daneben (Name + " new").
 *  Neuer Name: das ist eine neue Route neben der alten (zuerst angeboten), „Overwrite“ überschreibt die alte unter
 *  ihrem bisherigen Namen. „Don't save“ verwirft. Liefert 'save' | 'neu' | 'weg' – oder null (später noch einmal fragen). */
let frageLaeuft = false;
async function fragSpeichern(fahrt) {
  if (!fahrt || fahrt.route.frei || !fahrt.route.id || frageLaeuft || !fahrt.geaendert) return null;
  const r = fahrt.route, alt = routen.find(x => x.id === r.id);
  if (!linieGueltig(r)) { if (F === fahrt) fahrtStatus('Wait until the route is calculated'); return null; }
  const altName = alt ? alt.name : r.name;
  const knoepfe = n => {
    n = n || altName;
    const neuName = freierName(n !== altName ? n : altName + ' new');
    const neu = ['neu', 'Save new', '', alt ? `Keeps "${alt.name}" as it is and saves "${neuName}"` : `Saves "${neuName}"`];
    return [
      ...(!alt ? [neu] : n !== altName ? [neu, ['save', 'Overwrite', '', `Overwrites "${alt.name}" with the changed route`]]
        : [['save', 'Save', '', 'Overwrites the saved route'], neu]),
      ['weg', "Don't save", 'gefahr', 'Discards the changes'],
    ];
  };
  frageLaeuft = true;
  const { wahl, name: eingabe } = await waehleMitNamen(`Route "${altName}" was changed`, altName, knoepfe);
  frageLaeuft = false;
  if (!wahl) return null;
  const name = eingabe || altName;
  const neuName = freierName(name !== altName ? name : altName + ' new');
  const melde = t => { if (ansicht === 'home') zeigeStart(); else if (F === fahrt) fahrtStatus(t); };
  if (wahl === 'weg') {
    fahrt.geaendert = false;
    if (F === fahrt) { merkeAktiveFahrt(r, false); zeigeSpeichern(); }
    return wahl;
  }
  const daten = { stationen: kopie(r.stationen), punkte: kopie(r.punkte), linie: linieOhneUmleitung(fahrt),
    laenge_m: F === fahrt && F.gesamt ? Math.round(F.gesamt) : null, geaendert: new Date().toISOString() };
  if (wahl === 'save' && alt) {
    Object.assign(alt, daten);
    r.name = alt.name;
    delete vorab['r:' + r.id];
  } else {
    r.id = uid();
    r.name = neuName;
    routen.push({ id: r.id, name: neuName, ...daten });
  }
  speichere('routen', routen);
  fahrt.geaendert = false;
  if (F === fahrt) { merkeAktiveFahrt(r, false); zeigeSpeichern(); }
  vorabStand = 0;
  melde(wahl === 'save' ? `Route "${r.name}" saved` : `New route "${r.name}" saved`);
  return wahl;
}

/** Freie Fahrt zu einem einzelnen Ziel (Suche oder Favorit) ab der aktuellen Position. */
function fahreZu(ort) {
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  merkeZiel(ort);
  speichere('aktiveFahrt', { typ: 'ziel', name: ort.name, lat: ort.lat, lng: ort.lng });
  beginne({ id: null, name: ort.name, frei: true, ziel: { lat: ort.lat, lng: ort.lng }, punkte: [] });
}

// ------------------------------------------------------------ Planen auf der Karte
// Leere Karte (ohne Route), Start/Ziel per Nadel oder Suche. Nur ein Ziel = freie Fahrt ab der eigenen Position
// (wird nicht gespeichert). Mit eigenem Start entsteht eine feste Route, die man unter einem Namen speichern kann;
// ist sie gespeichert, werden alle weiteren Änderungen im Hintergrund gespeichert.

/** Vollbildkarte zeigen: die laufende Fahrt – oder eine leere Karte. */
function oeffneKarte() {
  if (F) { zeigeFahrt(); zeigePlan(); }
  else beginne({ id: null, name: '', leer: true, frei: true, punkte: [] });
}
/** Karte still auf eine Stelle setzen (flach, eingenordet) – z. B. den Parkplatz. */
function zeigeStelle(ort, zoom) {
  const setze = () => { if (karte) karte.jumpTo({ center: [ort.lng, ort.lat], zoom, pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } }); };
  F.folgen = false;
  $('#zentrieren').hidden = false;
  setze();
  setTimeout(() => { if (F && !F.folgen) setze(); }, SCHIEBEN_MS + 60);
}
/** Suchtreffer im Kartenmodus: Karte dorthin (springen), Nadel drauf, Options-Kasten klappt auf. */
function zeigeOrtAufKarte(o, springen = true) {
  if (!F || !karte) return;
  beendeWahl(false);
  F.folgen = false;
  zielFolgteVorher = false;
  $('#zentrieren').hidden = false;
  if (springen) karte.jumpTo({ center: [o.lng, o.lat], zoom: Math.max(karte.getZoom(), 16.5) });
  const Z = zielAnzeige();
  Z.setzeOrt(o);
  zeigePinOptionen(Z, { lat: o.lat, lng: o.lng, name: o.adresse && o.adresse !== o.name ? `${o.name}, ${o.adresse}` : o.name });
}
const istEntwurf = r => !!r && !r.id && (r.leer ? !!r.start : !r.frei);
/** Suchkasten, Speichern-Symbol und Hinweis der Karte auf den Stand bringen. */
function zeigePlan() {
  $('#kartensuche').hidden = !planAn || !F;
  zeigeBalken();
  zeigeOrte();
  if (!F) return;
  zeigeSpeichern();
  zeigeHinweis();
  zeigePunktMarken();
}
const LUPE_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="14" cy="14" r="8" fill="none" stroke="currentColor" stroke-width="3.4"/>' +
  '<path d="M20.2 20.2 L27 27" stroke="currentColor" stroke-width="3.8" stroke-linecap="round"/></svg>';
function zeigeHinweis() {
  if (!F) return;
  const r = F.route;
  $('#khinweis').textContent = favEdit ? 'Drag the star – or pick a place and choose "Move here"'
    : F.linie && !r.leer ? 'Pull the blue line to add anchors'
    : (r.leer || r.frei) && r.ziel ? (F.pos ? 'Destination is set – you can still set a start' : 'Destination is set – set a start, or wait for GPS')
    : 'Hold the map for 1 s or use the search box to pick a place';
}
const station = (o, form = []) => ({ id: uid(), typ: 'stopp', name: o.name || '', lat: o.lat, lng: o.lng, form });
/** Feste, noch nicht gespeicherte Route aus Start, Ankern und Ziel. */
function beginneEntwurf(start, zwischen, ziel) {
  const nur = q => ({ lat: q.lat, lng: q.lng });
  planAn = true;
  const route = { id: null, name: ziel.name || 'Route', stationen: [station(start, zwischen.map(nur)), station(ziel)],
    punkte: [start, ...zwischen, ziel].map(nur), linie: null };
  merkeAktiveFahrt(route, false);
  beginne(route);
  F.folgen = false;                    // Überblick über die geplante Strecke, nicht zur eigenen Position springen
  $('#zentrieren').hidden = false;
}
const aenderbar = r => !r.frei && !r.leer && (!r.id || planAn);
function setzeStart(ort) {
  const r = F.route;
  if (aenderbar(r)) { verschiebePunkt(0, ort); return; }
  if (r.id || r.leer) {
    // leere Karte – oder eine gespeicherte Route: die bleibt unverändert, es beginnt eine neue
    planAn = true;
    if (r.leer && r.ziel) { beginneEntwurf(ort, [], r.ziel); return; }     // Ziel stand schon: Route ist komplett
    if (r.leer) { r.start = ort; zeigePlan(); }
    else { speichere('aktiveFahrt', null); beginne({ id: null, name: '', leer: true, frei: true, punkte: [], start: ort }); F.folgen = false; $('#zentrieren').hidden = false; }
    fahrtStatus('Start set – now pick a destination');
  } else beginneEntwurf(ort, r.zwischen || [], { ...r.ziel, name: r.name });
}
function setzeZiel(ort) {
  merkeZiel(ort);
  const r = F.route;
  if (r.leer && r.start) beginneEntwurf(r.start, [], ort);
  else if (r.leer && planAn) {
    // leere Karte: Strecke ab der eigenen Position (ohne GPS vorerst nur die Marke B). Ein Start kann noch gesetzt werden.
    fahreZu(ort);
    F.folgen = false;                  // im Planungsmodus beim Überblick bleiben
    $('#zentrieren').hidden = false;
    zeigePlan();
    fahrtStatus('Destination set');
  }
  else if (aenderbar(r)) { if (!r.id) r.name = ort.name; verschiebePunkt(r.punkte.length - 1, ort); }
  else fahreZu(ort);      // leere Karte, freie Fahrt oder (beim normalen Fahren) gespeicherte Route: neue freie Fahrt
}
// Speichern-Symbol (oben rechts unter der Suchbox): gespeicherte Route mit geänderter Strecke · verschobener Favorit.
// Eine neue Route fragt einmal von selbst, sobald Start und Ziel stehen (frageNeueRoute).
function zeigeSpeichern() {
  const k = $('#speichern');
  if (!F) { k.hidden = true; return; }
  const r = F.route;
  const favVerschoben = !!favEdit && (favEdit.lat !== favEdit.f.lat || favEdit.lng !== favEdit.f.lng);
  k.hidden = !(favVerschoben || (!favEdit && r.id && !r.frei && F.geaendert));
}
/** Namen ohne Doppelte: hängt " new" an, bis er frei ist. */
const freierName = name => { while (routen.some(x => x.name === name)) name += ' new'; return name; };
/** Speichern-Symbol bei einer gespeicherten Route. „Don't save“ stellt die gespeicherte Fassung wieder her. */
async function speichereRouteMitFrage() {
  const fahrt = F, id = F.route.id;
  const wahl = await fragSpeichern(F);
  if (!wahl || F !== fahrt) return;
  if (wahl === 'weg') {
    const alt = routen.find(x => x.id === id);
    if (alt) bearbeiteRoute(alt);
    fahrtStatus('Changes discarded');
    return;
  }
  zeigeSpeichern();
}
/** Verschobener Favorit: Speicherdialog mit Namensfeld. „Don't save“ setzt den Stern an die alte Stelle zurück. */
async function speichereFavoritMitFrage() {
  const fe = favEdit;
  if (!fe || frageLaeuft) return;
  const f = fe.f;
  frageLaeuft = true;
  const { wahl, name } = await waehleMitNamen(`Favorite "${f.name}" was moved`, f.name,
    n => [['save', 'Save', '', `Saves the new place as "${n || f.name}"`], ['weg', "Don't save", 'gefahr', 'Puts the favorite back where it was']],
    'Favorite name');
  frageLaeuft = false;
  if (!wahl || favEdit !== fe) return;
  if (wahl === 'weg') { fe.lat = f.lat; fe.lng = f.lng; zeigeFavMarke(); zeigeSpeichern(); fahrtStatus('Changes discarded'); return; }
  Object.assign(f, { name: name || f.name, lat: fe.lat, lng: fe.lng, geaendert: new Date().toISOString() });
  speichere('favoriten', favoriten);
  delete vorab['f:' + f.id];
  vorabStand = 0;
  zeigeFavMarke();
  zeigeSpeichern();
  fahrtStatus(`Favorite "${f.name}" saved`);
}
$('#speichern').onclick = () => { if (!F) return; if (favEdit) speichereFavoritMitFrage(); else if (F.route.id) speichereRouteMitFrage(); };
/** Neue Route (eigener Start und Ziel, noch nicht gespeichert): eine Frage „Speichern oder nicht“ mit dem Namen.
 *  „Don't save“: auch beim Zurück nach Home wird nicht mehr gefragt. Nichts gewählt: Home fragt noch einmal. */
async function frageNeueRoute(fahrt) {
  const r = fahrt && fahrt.route;
  if (!r || r.frei || r.leer || r.id || r.nichtFragen || frageLaeuft || !linieGueltig(r) || !fahrt.linie) return null;
  frageLaeuft = true;
  const vorschlag = freierName((r.name || '').trim() || 'Route');
  const { wahl, name } = await waehleMitNamen('Save this route?', vorschlag, n => [
    ['save', 'Save', '', `as "${freierName(n || vorschlag)}"`],
    ['weg', "Don't save", 'gefahr', 'The route stays on the map until you start something else']]);
  frageLaeuft = false;
  if (!wahl || F !== fahrt || r.id) return null;
  if (wahl === 'save') speichereNeueRoute(freierName(name || vorschlag));
  else { r.nichtFragen = true; merkeAktiveFahrt(r, false); fahrtStatus('Route is not saved'); }
  return wahl;
}
/** Geplante Route (eigener Start, noch nicht gespeichert) unter diesem Namen speichern. */
function speichereNeueRoute(name) {
  const r = F.route;
  r.id = uid();
  r.name = name;
  routen.push({ id: r.id, name, stationen: kopie(r.stationen), punkte: kopie(r.punkte), linie: linieOhneUmleitung(F),
    laenge_m: Math.round(F.gesamt), geaendert: new Date().toISOString() });
  speichere('routen', routen);
  merkeAktiveFahrt(r, false);
  vorabStand = 0;
  zeigePlan();
  fahrtStatus(`Route "${name}" saved`);
}

function beginne(route) {
  if (F) F.timer.forEach(t => { clearInterval(t); clearTimeout(t); });
  const alteFahrt = F;
  if (alteFahrt && alteFahrt.geaendert && alteFahrt.route.id !== route.id) setTimeout(() => fragSpeichern(alteFahrt), 600);
  zeigeFahrt();
  beendeWahl(false);
  zeigeDunkelKnopf();
  $('#zentrieren').hidden = true;
  anwDa = false;
  $('#anweisung').hidden = true;
  zeigeStrasse('');
  $('#warnung').hidden = true;
  $('#ankunftzeit').textContent = '--:--'; $('#restzeit').textContent = '';
  leereEtatab(); $('#rest').textContent = route.leer ? 'No route yet' : 'Calculating …';
  fahrtStatus('');
  karteEinrichten();
  F = { route, folgen: true, idx: 0, fortschritt: 0, abseitsZaehler: 0, abseits: false,
        angesagt: new Set(), pos: posUngefaehr ? null : letztePos, ziel: false, timer: [], rueckwegZeit: 0,
        startZeit: Date.now() };
  hereAngesagt = new Set();
  beginneStempel();
  zeigePlan();
  richtungGlatt = null;
  if (route.leer) {
    // leere Karte: bei der eigenen Position (oder dem gewählten Start), sonst Stadtmitte
    const m = route.start || letztePos || IASI;
    karte.jumpTo({ center: [m.lng, m.lat], zoom: 15, pitch: 0, bearing: 0 });
    if (F.pos && !route.start) { zeigeIch(F.pos.lat, F.pos.lng, -1); folgeKamera(true); }
    return;
  }
  const sicht = route.frei ? [route.ziel, ...(letztePos ? [letztePos] : [])] : route.punkte;
  if (sicht.length > 1) {
    const b = new maplibregl.LngLatBounds();
    sicht.forEach(p => b.extend([p.lng, p.lat]));
    karte.fitBounds(b, { padding: 70, pitch: 0, bearing: 0, duration: 0 });
  } else karte.jumpTo({ center: [sicht[0].lng, sicht[0].lat], zoom: 15 });
  F.timer.push(setInterval(aktualisiereEta, ETA_INTERVALL_MS));
  ladeGrundroute(F);
}

async function ladeGrundroute(fahrt, ungefaehr = false) {
  if (fahrt.route.leer) return;
  clearTimeout(fahrt.wdhTimer);
  const nr = fahrt.ladeNr = (fahrt.ladeNr || 0) + 1;         // nur die jüngste Anfrage zählt
  const ms = (fahrt.versuche || 0) < 2 ? 10000 : 20000;      // hängende Verbindung: erst schnell neu versuchen
  if (fahrt.route.frei) {
    const start = fahrt.pos || (ungefaehr ? letztePos : null);
    if (!start) {
      leereEtatab(); $('#rest').textContent = 'Waiting for GPS …'; fahrt.wartetAufGps = true;
      // kein GPS (Haus, Tiefgarage): nach 3 s ab der zuletzt bekannten Position rechnen, das erste Signal berichtigt
      if (letztePos) { fahrt.wdhTimer = setTimeout(() => { if (F === fahrt && fahrt.wartetAufGps) ladeGrundroute(fahrt, true); }, 3000); fahrt.timer.push(fahrt.wdhTimer); }
      return;
    }
    fahrt.wartetAufGps = false;
    fahrt.ungefaehrStart = fahrt.pos ? null : start;
    if (fahrt.route.zwischen) fahrt.route.zwischen = fahrt.route.zwischen.filter(p => !p.erledigt);
    fahrt.route.punkte = [start, ...(fahrt.route.zwischen || []), fahrt.route.ziel];
  }
  try {
    let e;
    if (fahrt.route.frei) {
      e = await tomtom(fahrt.route.punkte, true, { ms, richtung: fahrt.ungefaehrStart ? null : fahrtRichtung(), alternativen: hereAn() ? 2 : 0 });
      if (e.alternativen && e.alternativen.length) {
        // Alternativen mit HERE bewerten; die gewählte braucht Anweisungen – die liefert TomTom auch für Alternativen
        const best = await besteMitHere(e);
        if (F !== fahrt || fahrt.ladeNr !== nr) return;
        // andere Strecke gewählt: genau diese Linie mit Anweisungen und Verkehr nachrechnen
        if (best !== e) e = await tomtom(null, true, { linie: best.linie, ms });
        if (F !== fahrt || fahrt.ladeNr !== nr) return;
      }
    }
    else {
      // feste Route: Linie sicherstellen, dann GENAU diese Linie mit Anweisungen und Verkehr nachrechnen
      await sichereLinie(fahrt.route);
      if (F !== fahrt) return;
      e = await tomtom(null, true, { linie: fahrt.route.linie.flat(), ms });
    }
    if (F !== fahrt || fahrt.ladeNr !== nr) return;   // inzwischen beendet oder neuer angefragt
    if (fahrt.versuche) { fahrt.versuche = 0; fahrtStatus(''); }
    uebernehmeGrundroute(e);
    hereTempo(fahrt);
    themenEntlangRoute();
    zeigePlan();
    zeigeEta(e);
    hereNeueStrecke();
    // neue Route steht zum ersten Mal: einmal von selbst fragen, ob sie gespeichert werden soll
    if (!fahrt.route.id && !fahrt.route.frei && !fahrt.route.gefragt) { fahrt.route.gefragt = true; setTimeout(() => { if (F === fahrt) frageNeueRoute(fahrt); }, 400); }
    zeichneStau(e.linie, e.stau);
    // nur eigene Zwischenmeldungen („… recalculating …“) wegräumen, Ergebnis-Meldungen stehen lassen
    if (!F.pos) fahrtStatus(gpsText);
    else if (/…\s*$|^Waiting/.test(fahrtStatusEn)) fahrtStatus('');
    if (F.pos && !F.route.frei) aktualisiereEta();
  } catch (err) {
    if (F !== fahrt || fahrt.ladeNr !== nr) return;
    leereEtatab(); $('#rest').textContent = 'No route – retrying …';
    fahrtStatus(err.message);
    // kurzer Netzaussetzer: nach 2, 4, 8 s noch einmal, danach alle 20 s
    fahrt.versuche = (fahrt.versuche || 0) + 1;
    fahrt.wdhTimer = setTimeout(() => { if (F === fahrt) ladeGrundroute(fahrt, ungefaehr); }, [2000, 4000, 8000][fahrt.versuche - 1] || 20000);
    fahrt.timer.push(fahrt.wdhTimer);
  }
}

function uebernehmeGrundroute(e) {
  breite0 = e.linie[0][0];
  const G = baueFuehrung(e);
  Object.assign(F, { linie: G.linie, xy: G.xy, kum: G.kum, kumM: G.kumM, gesamt: G.gesamt, anw: G.anw, tempo: G.tempo,
    idx: 0, fortschritt: 0, angesagt: new Set(), abseits: false, abseitsZaehler: 0, rueck: null });
  $('#warnung').hidden = true;
  setzeDaten('rueck', GEO_LEER);
  // Läuft die Strecke trotzdem durch eine gesperrte Strecke (TomTom fand keinen Weg drumherum)? Dann sagen, statt still
  // (die letzten Meter an Start/Anker/Ziel zählen nicht – die lassen sich nicht vermeiden)
  const P = (F.route.punkte || []).filter(Boolean);
  const durch = meiden.filter(m => rechteckeVon(m).some(r => legSchneidet(G.linie, r) && P.every(q => rechteckAbstandM(r, q) > 80)));
  if (durch.length) setTimeout(() => fahrtStatus(`No way around ${durch.length === 1 ? 'an avoided stretch' : durch.length + ' avoided stretches'} – the route passes through`), 50);

  // Lage der gespeicherten Routenpunkte entlang der Linie (der Reihe nach suchen)
  let ab = 0;
  F.punktOff = F.route.punkte.map(p => {
    const [x, y] = xy(p.lat, p.lng);
    const n = naechster(x, y, F.xy, ab, F.xy.length - 1);
    ab = n.i;
    return versatz(n);
  });
  F.punktRef = F.route.punkte;         // punktOff gehört zu genau dieser Punktliste

  F.zeit = e.zeit;
  F.profil = e.profil || null;
  F.etaOff = 0; F.eta = null;          // gehörte zur alten Linie; die neue Zeit folgt gleich
  abgefahren = 0;
  maleAbgefahren(true);
  if (F.pos) { zeigeIch(F.pos.lat, F.pos.lng, -1); folgeKamera(); }
}

/** Anfang und Ende von Abschnitt j der Route, so wie gerade gefahren (mit Anschluss ab der Position). */
function abschnittEnden(j) {
  const P = F.route.punkte;
  return [P[j], P[j + 1]];
}

function zeigeEta(e, frisch = true) {
  if (frisch) { F.etaStand = new Date(); F.eta = e; F.etaOff = F.fortschritt || 0; }
  const mh = zeitMitHere(e);                 // TomTom, wo HERE live misst mit HERE gemischt
  // Stücke mit Zeitstempeln: Mittelwert aus Schätzung und gefahrenen Zeiten
  const zuschlag = stempelZuschlag();
  F.stempelPlus = zuschlag.get(F.route.punkte.length - 1) || 0;
  const zeit = Math.max(0, mh.zeit + F.stempelPlus);
  const basis = e.zeit === 0 ? Date.now() : F.etaStand.getTime();
  const plus = s => s >= 60 ? `<span class="stau">+${dauer(s)}</span>` : '';
  // kompakt: nur das Ziel, wie früher
  // eine Zeile: links die Fahrdauer, rechts groß die Ankunft – darunter nur noch km und Stau (flacher Kasten)
  $('#restzeit').textContent = dauer(zeit);
  $('#ankunftzeit').textContent = uhr(new Date(basis + zeit * 1000));
  $('#rest').innerHTML = km(e.laenge) + (mh.verz >= 60 ? ` · <span class="stau">+${dauer(mh.verz)} traffic</span>` : '');
  // ausgeklappt (Tipp auf den Kasten): Tabelle – Ziel, dann alle Stopps voraus, je Name, Ankunft, Dauer, km, Stau
  const spalten = [{ ...zielInfo(), zeit, laenge: e.laenge, verz: mh.verz, ziel: true }];
  for (const st of stoppsVoraus()) {
    const t = teilBis(e, F.punktOff[st.i] - (F.etaOff || 0), mh.zeit);
    if (!t) continue;
    if (F.profil) t.zeit = mh.zeit * restAnteil(F.punktOff[st.i]);      // genauer als gleichmäßig nach der Strecke
    t.zeit = Math.max(0, Math.min(zeit, t.zeit + (zuschlag.get(st.i) || 0)));
    spalten.push({ ...st, ...t });
  }
  F.stoppGezeigt = spalten.length > 1 ? spalten[1].i : -1;
  const tab = $('#etatab'), links = tab.scrollLeft;
  tab.innerHTML = spalten.map(c => `<div class="spalte${c.ziel ? ' ziel' : ''}">` +
    `<small><i>${c.buchstabe}</i> <span${c.name ? ' translate="no"' : ''}></span></small>` +
    `<b>${uhr(new Date(basis + c.zeit * 1000))}</b><span>${dauer(c.zeit)}</span><span>${km(c.laenge)}</span>${plus(c.verz)}</div>`).join('');
  tab.querySelectorAll('.spalte small > span').forEach((el, k) => { el.textContent = spalten[k].name || (spalten[k].ziel ? 'Destination' : 'Stop'); });
  tab.scrollLeft = links;
  zeigeEtaMehr();
}
/** Zeit, Länge und Stau vom Stand der letzten Abfrage bis zu einer Stelle d (Länge entlang der Linie) –
 *  Fahrzeit ohne Stau anteilig nach der Strecke, Stau aus den TomTom-Abschnitten, die davor liegen. */
function teilBis(e, d, zeit) {
  if (!(d > 0) || !e.linie || e.linie.length < 2) return null;
  if (!e.kum) {
    e.kum = [0];
    for (let k = 1; k < e.linie.length; k++) {
      const [ax, ay] = xy(e.linie[k - 1][0], e.linie[k - 1][1]), [bx, by] = xy(e.linie[k][0], e.linie[k][1]);
      e.kum.push(e.kum[k - 1] + Math.hypot(bx - ax, by - ay));
    }
  }
  const ges = e.kum[e.kum.length - 1];
  if (!(ges > 0)) return null;
  const anteil = Math.min(1, d / ges);
  let verz = 0;
  for (const s of e.stau || []) {
    const a = e.kum[Math.min(s.von, e.kum.length - 1)], b = e.kum[Math.min(s.bis, e.kum.length - 1)];
    if (!s.verz || a >= d) continue;
    verz += b > a ? s.verz * Math.min(1, (d - a) / (b - a)) : s.verz;
  }
  verz = Math.min(verz, e.verz || verz);
  const ohne = Math.max(0, zeit - (e.verz || 0));
  return { zeit: Math.min(zeit, ohne * anteil + verz), laenge: e.laenge * anteil, verz };
}
/** Buchstabe und Name eines Routenpunkts – so wie auf der Karte. */
function punktBeschriftung(i) {
  const r = F.route, P = r.punkte || [], n = P.length;
  const fl = r.frei ? null : flacheAus(r.stationen || []), passt = fl && fl.length === n;
  let b = 1, buch = 'B';
  if (passt) buch = buchstabe(fl[i].st);
  else { for (let k = 1; k < i; k++) if (istStopp(k)) b++; buch = buchstabe(b); }
  let name = '';
  if (passt && fl[i].form == null && fl[i].bau == null) name = (r.stationen[fl[i].st] || {}).name || '';
  else if (r.frei) name = i === n - 1 ? (r.ziel && r.ziel.name) || r.name : ((r.zwischen || [])[i - 1] || {}).name || '';
  if (/^Map point -?\d/.test(name) || name === 'Dropped pin') name = '';
  return { i, buchstabe: buch, name };
}
const zielInfo = () => F.punktOff && F.route.punkte && F.route.punkte.length >= 2
  ? punktBeschriftung(F.route.punkte.length - 1) : { buchstabe: 'B', name: F.route.name || '' };
/** Alle Zwischenstopps, die noch vor uns liegen. */
function stoppsVoraus() {
  if (!F || !F.linie || !F.punktOff || F.route.leer) return [];
  const aus = [];
  for (let i = 1; i < F.punktOff.length - 1; i++) if (F.punktOff[i] > (F.fortschritt || 0) + 25 && istStopp(i)) aus.push(punktBeschriftung(i));
  return aus;
}
/** Ist Routenpunkt i ein Zwischenstopp (Buchstabe) – kein bloßer Anker? */
function istStopp(i) {
  const r = F.route, n = (r.punkte || []).length;
  if (i <= 0 || i >= n - 1) return false;
  if (r.frei) return !!((r.zwischen || [])[i - 1] || {}).stop;
  const fl = flacheAus(r.stationen || []);
  return fl.length === n && fl[i].form == null && fl[i].bau == null;
}
/** Nächster Zwischenstopp vor uns (Index in den Routenpunkten) oder -1. */
function naechsterStopp() { const s = stoppsVoraus(); return s.length ? s[0].i : -1; }

// Infokasten: Tipp klappt ihn über die ganze Breite auf (Knöpfe weichen), nach 5 s ohne Berührung oder bei
// erneutem Tipp wieder kompakt. Passen nicht alle Spalten, blendet die letzte aus, „›“ zeigt: weiter wischen.
let etaZuTimer = null;
function etaZuSpaeter() { clearTimeout(etaZuTimer); etaZuTimer = setTimeout(() => klappeEta(false), 5000); }
function leereEtatab() { $('#etatab').innerHTML = ''; klappeEta(false); }
function klappeEta(auf) {
  clearTimeout(etaZuTimer);
  if (auf && !$('#etatab').children.length) return;      // noch keine Werte: Kasten bleibt, wie er ist
  $('#fahrt').classList.toggle('etabreit', auf);
  if (auf) { $('#etatab').scrollLeft = 0; etaZuSpaeter(); }
  requestAnimationFrame(zeigeEtaMehr);
}
function zeigeEtaMehr() {
  const t = $('#etatab'), mehr = $('#fahrt').classList.contains('etabreit') && t.scrollLeft + t.clientWidth < t.scrollWidth - 4;
  t.classList.toggle('mehr', mehr);
  $('#etamehr').hidden = !mehr;
}
$('#oben').onclick = () => klappeEta(!$('#fahrt').classList.contains('etabreit'));
// erst nach dem Aufziehen steht die echte Breite fest: dann prüfen, ob alle Spalten passen
$('#oben').addEventListener('transitionend', e => { if (e.target === $('#oben')) zeigeEtaMehr(); });
$('#etatab').addEventListener('scroll', () => { zeigeEtaMehr(); etaZuSpaeter(); }, { passive: true });
$('#oben').addEventListener('pointerdown', () => { if ($('#fahrt').classList.contains('etabreit')) etaZuSpaeter(); });

// aktuelle Uhrzeit links im Kasten, klein und mit „Now“ beschriftet (groß daneben: die Ankunft)
const zeigeUhr = () => { const u = uhr(new Date()), el = $('#jetztzeit'); if (el.textContent !== u) el.textContent = u; };
zeigeUhr();
setInterval(zeigeUhr, 1000);

/** Ankunftszeit + Verkehr ab der aktuellen Position, über die restlichen Routenpunkte. */
async function aktualisiereEta() {
  if (!F || !F.linie || F.etaLaeuft) return;
  const fahrt = F;
  F.etaLaeuft = true;
  try {
    // Zeit und Verkehr für den REST der gefahrenen Linie – nie für eine andere Strecke
    const startOff = F.fortschritt;
    const rest = [[punktAuf(startOff).lat, punktAuf(startOff).lng], ...F.linie.slice(F.kum.findIndex(k => k > startOff + 1))];
    if (rest.length < 2) return;
    const e = await tomtom(null, false, { linie: rest });
    if (F !== fahrt) return;
    zeigeEta(e);
    zeichneStau(e.linie, e.stau, startOff);
    if (F.pos && !/^Time stamp/.test(fahrtStatusEn)) fahrtStatus('');
  } catch (err) {
    if (F === fahrt) fahrtStatus(`No connection – ETA from ${F.etaStand ? uhr(F.etaStand) : '–'}`);
  } finally {
    fahrt.etaLaeuft = false;
  }
}

/** Nächster Punkt der Linie von G über die GANZE Linie – beim Fahren bevorzugt mit passender Fahrtrichtung
 *  (Gegenrichtung zählt 40 m schlechter). So landet man nach Pause oder Umweg nicht auf einem Stück, das
 *  zufällig nahe liegt, aber in die andere Richtung führt. */
function fangeAufLinie(G, x, y, richtung, tempo) {
  const mitRichtung = tempo > 2 && richtung >= 0;
  let best = { dist: Infinity, wert: Infinity, i: 0, t: 0 };
  for (let i = 0; i < G.xy.length - 1; i++) {
    const [ax, ay] = G.xy[i], [bx, by] = G.xy[i + 1];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    if (d > 150) continue;
    let wert = d;
    if (mitRichtung && l2) {
      const w = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
      const diff = Math.abs(((w - richtung) % 360 + 540) % 360 - 180);
      if (diff > 60) wert += 40;
    }
    if (wert < best.wert) best = { dist: d, wert, i, t };
  }
  return best;
}

// App im Hintergrund: Android schaltet GPS ab. Danach die Position NICHT aus der alten Lage weiterführen,
// sondern beim ersten frischen, brauchbaren GPS-Signal direkt neu auf die Linie setzen (ohne Gleiten, ohne „Off route“).
const NEU_EINORDNEN_MS = 25000;
let wiederZeit = Date.now();
window.weaselPause = () => { finger.clear(); if (F) F.pauseSeit = Date.now(); speichere('ansicht', ansicht); speichere('pauseZeit', Date.now()); };
window.weaselWieder = () => {
  wiederZeit = Date.now();
  if (!F || !F.pauseSeit) return;
  const lange = Date.now() - F.pauseSeit > 3000;
  F.pauseSeit = 0;
  if (lange && F.linie) { F.neuEinordnen = Date.now(); F.abseitsZaehler = 0; }
};

/** Von Java: neue Position. quelle: 'gps' (genau), 'netz' (WLAN/Mobilfunk), 'alt' (zuletzt bekannt);
 *  alter: wie viele Sekunden die Messung schon alt ist. */
window.weaselPosition = (lat, lng, gen, richtung, tempo, quelle = 'gps', alter = 0) => {
  // nach einer Pause: veraltete oder ungenaue Positionen nicht auf die Karte – das Auto bleibt stehen, bis
  // ein frisches GPS-Signal da ist (höchstens 25 s, dann wie gewohnt)
  if (F && F.neuEinordnen) {
    const frisch = quelle === 'gps' && alter <= 3;
    if (Date.now() - F.neuEinordnen > NEU_EINORDNEN_MS) F.neuEinordnen = 0;
    else if (!frisch || (gen > 40 && Date.now() - F.neuEinordnen < 12000)) return;
  }
  if (quelle === 'gps' && alter > 10) quelle = 'alt';   // alte GPS-Messung (letzte bekannte) zählt nicht als frisch
  if (quelle === 'gps') { letzteGpsZeit = Date.now(); if (fahrtStatusEn === KEIN_GPS) fahrtStatus(''); }
  else if (Date.now() - letzteGpsZeit < 10000) return;   // frisches GPS vorhanden: ungenauere Quellen ignorieren
  const warUngefaehr = !letztePos || posUngefaehr;
  letztePos = { lat, lng };
  posUngefaehr = quelle === 'alt';
  // für den Planer merken („Current location“ als Start neuer Routen)
  if (warUngefaehr || Date.now() - posGemerkt > 15000) { posGemerkt = Date.now(); speichere('letztePos', { lat, lng, zeit: posGemerkt }); }
  // Fahrzeiten zu den Favoriten brauchen die Position: bei der ersten bzw. ersten aktuellen neu rechnen
  if (warUngefaehr && !posUngefaehr) berechneVorab(true);
  // verlässliche Fahrtrichtung auch ohne Fahrt merken – eine neue Route startet damit auf der richtigen Fahrbahn
  if (quelle === 'gps' && tempo >= RICHTUNG_TEMPO && richtung >= 0 && !(gen > RICHTUNG_GEN)) richtungGut = { r: richtung, zeit: Date.now() };
  if (!F) return;
  // Route ab ungefährer Position berechnet: mit der ersten aktuellen Position neu rechnen, wenn sie woanders liegt
  if (F.ungefaehrStart && quelle !== 'alt') {
    const weit = abstandM(F.ungefaehrStart, { lat, lng }) > 100;
    F.ungefaehrStart = null;
    if (weit) { F.pos = { lat, lng }; fahrtStatus('Recalculating …'); ladeGrundroute(F); return; }
  }
  // Während der Fahrt zählt für die Routenführung nur echtes GPS
  if (quelle !== 'gps' && F.linie) { F.pos = F.pos || { lat, lng }; zeigeIch(lat, lng, -1); return; }
  const erste = !F.pos;
  F.pos = { lat, lng };
  if (F.wartetAufGps && !F.route.leer) { ladeGrundroute(F); return; }
  aktualisiereRichtung(richtung, tempo, gen, lat, lng);
  tempoGlatt = tempoGlatt * 0.75 + Math.max(0, tempo || 0) * 0.25;   // Tempo für den automatischen Zoom
  const roh = () => zeigeIch(lat, lng, -1);   // Richtung: die geglättete aus guten Messungen
  if (!F.linie) { roh(); folgeKamera(); return; }
  stempelSignal(F.pos, gen, tempo);

  const [x, y] = xy(lat, lng);
  const letzter = F.xy.length - 1;
  const toleranz = Math.max(ABSEITS_M, Math.min(gen > 0 ? gen : 0, 80));
  const neu = !!F.neuEinordnen;
  let n;
  if (neu || F.abseits) {
    // nach Pause oder abseits: überall auf der Linie suchen (man kann weit vorn wieder einfädeln)
    n = fangeAufLinie(F, x, y, richtung, tempo);
  } else {
    n = naechster(x, y, F.xy, Math.max(0, F.idx - 5), Math.min(letzter, F.idx + 400));
    if (n.dist > 60) {
      const g = fangeAufLinie(F, x, y, richtung, tempo);
      if (g.dist < n.dist - 15) n = g;
    }
    // Sprung auf ein anderes Stück der Linie (Kreuzung, Kehre, Parallelstraße): erst nach 3 passenden Messungen
    // glauben, solange gilt das nahe Stück um die bisherige Lage
    const off = versatz(n), sprung = off - F.fortschritt > 80 || F.fortschritt - off > 40;
    if (sprung && n.dist <= toleranz) {
      F.sprung = F.sprung && Math.abs(F.sprung.off - off) < 60 ? { off, n: F.sprung.n + 1 } : { off, n: 1 };
      if (F.sprung.n < 3) {
        let j = F.idx;
        while (j < letzter && F.kum[j] < F.fortschritt + 80) j++;
        // passt auch das nahe Stück nicht, zählt das Signal als Messung neben der Linie
        n = naechster(x, y, F.xy, Math.max(0, F.idx - 5), Math.max(j, Math.min(letzter, F.idx + 1)));
      } else F.sprung = null;
    } else F.sprung = null;
  }
  if (F.neuBerechnung) { roh(); return; }
  if (neu) {
    F.neuEinordnen = 0;
    F.schonBis = Date.now() + 8000;          // kurz nach der Pause noch nicht „Off route“ melden
    angezeigt = null; letzterFix = 0;        // springen statt aus der alten Lage zu gleiten
    richtungGlatt = null; tempoGlatt = Math.max(0, tempo || 0);
    if (n.dist <= toleranz) {
      F.idx = n.i; F.fortschritt = versatz(n);
      if (F.abseits) { F.abseits = false; F.rueck = null; $('#warnung').hidden = true; setzeDaten('rueck', GEO_LEER); }
    }
    aktualisiereEta();
  }
  if (n.dist <= toleranz) { F.idx = n.i; F.fortschritt = versatz(n); }

  // zurück auf der Route? Sofort bei ≤ 25 m, oder zweimal hintereinander ≤ 45 m in Fahrtrichtung
  if (F.abseits) {
    const passt = n.dist <= ABSEITS_M && n.wert === n.dist && tempo > 2;   // wert = dist: Richtung stimmt
    F.wiederZaehler = passt ? (F.wiederZaehler || 0) + 1 : 0;
    if (n.dist <= ZURUECK_M + (gen > 30 ? 15 : 0) || F.wiederZaehler >= 2) { F.wiederZaehler = 0; zurueckAufRoute(); }
  }
  // auf der Route: Pfeil auf die Linie setzen (ruhig), sonst die echte Position zeigen
  if (n.dist <= toleranz && !F.abseits) { zeigeIchAufRoute(F.fortschritt, tempo); maleStau(); } else roh();

  if (n.dist > toleranz) {
    if (!(F.schonBis > Date.now())) F.abseitsZaehler++;
    if (F.abseitsZaehler >= 3 && !F.abseits) verlasseRoute();
  } else {
    F.abseitsZaehler = 0;
  }

  if (F.abseits) {
    if (F.rueck) {
      // auf dem Rückweg: wie auf der Route führen; wer auch davon abkommt, bekommt einen neuen Rückweg
      const R = F.rueck;
      const nr = naechster(x, y, R.xy, Math.max(0, R.idx - 5), Math.min(R.xy.length - 1, R.idx + 400));
      if (nr.dist <= toleranz) { R.idx = nr.i; R.fortschritt = versatzIn(R, nr); R.abseitsZaehler = 0; maleRueck(R, nr); }
      else R.abseitsZaehler++;
      if (R.abseitsZaehler >= 3 && Date.now() - F.rueckwegZeit > 8000) berechneRueckweg();
      else ansagen(R, true);
    } else if (Date.now() - F.rueckwegZeit > RUECKWEG_INTERVALL_MS) berechneRueckweg();
  } else {
    ansagen();
    hereAnsage();
  }

  aktualisiereStrasse();
  merkeErledigte();
  versteckeErledigte();
  // Stopp passiert: rechte Spalte des Infokastens auf den nächsten Stopp umstellen
  if (F.eta && !F.ziel && F.stoppGezeigt != null && naechsterStopp() !== F.stoppGezeigt) zeigeEta(F.eta, false);
  if (!F.ziel && !F.abseits && F.gesamt - F.fortschritt < 40) {
    F.ziel = true;
    sprich('You have arrived.');
    zeigeAnweisung(null, 'You have arrived', { art: 'ARRIVE' });
    speichere('aktiveFahrt', null);
    if (F.eta) zeigeEta({ ...F.eta, zeit: 0, verz: 0, laenge: 0 }, false);
    if (F.geaendert) { const fahrt = F; setTimeout(() => fragSpeichern(fahrt), 2500); }
  }

  if (erste) { fahrtStatus(''); aktualisiereEta(); }
};

window.weaselGps = s => {
  gpsText = s === 'suche' ? 'Waiting for GPS …' : s;
  if (F && !F.pos) fahrtStatus(gpsText);
};

// GPS bleibt während der Fahrt weg: sagen, statt das Auto kommentarlos stehen zu lassen (Java fordert GPS dann neu an)
const KEIN_GPS = 'No GPS signal';
setInterval(() => {
  if (!F || !F.linie || F.ziel || F.neuEinordnen || ansicht !== 'fahrt' || document.hidden || !letzteGpsZeit || fahrtStatusEn) return;
  if (Date.now() - Math.max(letzteGpsZeit, wiederZeit) > 8000) fahrtStatus(KEIN_GPS);
}, 2000);

/**
 * Tempolimits von HERE für genau die aktuelle Linie (Routing v8 „import“): HERE ist in Iași aktueller (30er-Zonen, die
 * TomTom noch mit 50 führt). HERE hat Vorrang, TomTom füllt nur die Lücken. Ohne HERE oder bei Fehler bleibt TomTom.
 */
async function hereTempo(fahrt) {
  if (!hereAn() || !fahrt.linie || fahrt.linie.length < 2) return;
  const linie = fahrt.linie, tomtomTempo = fahrt.tempo || [];
  // HERE nimmt lange Spuren an, aber nicht beliebig: Punkte unter 10 m Abstand weglassen, höchstens ~4000
  const spur = [linie[0]];
  const schritt = Math.max(10, fahrt.gesamt / 4000);
  for (let i = 1, letzt = 0; i < linie.length; i++) {
    if (fahrt.kum[i] - fahrt.kum[letzt] >= schritt || i === linie.length - 1) { spur.push(linie[i]); letzt = i; }
  }
  let d;
  try {
    d = await holeJson(`https://router.hereapi.com/v8/import?transportMode=car&return=polyline&spans=speedLimit,length` +
      `&apiKey=${encodeURIComponent(einst.hereKey)}`, 15000, { trace: spur.map(([lat, lng]) => ({ lat, lng })) });
  } catch (_) { return; }
  if (F !== fahrt || fahrt.linie !== linie || !d.routes || !d.routes[0]) return;   // inzwischen neue Strecke
  const roh = []; let m = 0;
  for (const sec of d.routes[0].sections || []) for (const sp of sec.spans || []) {
    const len = sp.length || 0;
    if (sp.speedLimit > 0) roh.push({ von: m, bis: m + len, kmh: Math.round(sp.speedLimit * 3.6 / 5) * 5 });
    m += len;
  }
  if (!roh.length || !m) return;
  // HERE misst in echten Metern auf seiner Linie, wir in Linien-Einheiten: auf unsere Gesamtlänge strecken
  const f = fahrt.gesamt / m;
  const here = [];
  for (const t of roh) {
    const s = { von: t.von * f, bis: t.bis * f, kmh: t.kmh }, l = here[here.length - 1];
    if (l && l.kmh === s.kmh && Math.abs(l.bis - s.von) < 1) l.bis = s.bis; else here.push(s);
  }
  // Lücken (HERE ohne Angabe) mit TomTom füllen
  const neu = [...here];
  for (const t of tomtomTempo) {
    let stuecke = [[t.von, t.bis]];
    for (const h of here) stuecke = stuecke.flatMap(([a, b]) => (h.bis <= a || h.von >= b) ? [[a, b]] : [[a, h.von], [h.bis, b]].filter(([x, y]) => y - x > 5));
    for (const [a, b] of stuecke) neu.push({ von: a, bis: b, kmh: t.kmh });
  }
  neu.sort((a, b) => a.von - b.von);
  fahrt.tempo = neu;
}

/** Erlaubte Höchstgeschwindigkeit (km/h) an der aktuellen Stelle von G (HERE, sonst TomTom); null, wenn unbekannt. */
function tempoBei(G) {
  if (!G || !G.tempo) return null;
  const off = G.fortschritt + 5;   // ein paar Meter voraus: neues Schild gilt ab der Schildstelle
  const t = G.tempo.find(t => off >= t.von && off < t.bis);
  return t ? t.kmh : null;
}
// Straße, auf der wir gerade fahren: aus den Kartenkacheln unter dem Auto (nächste Straße, passende Richtung zählt mehr),
// sichtbar unten im Abbiegebalken. Ohne Karte unter dem Auto (Überblick, weggeschoben): Straße der letzten Anweisung.
let strassenEbenen = [], strasseOrt = null, strasseZeit = 0;
function zeigeStrasse(name) {
  const el = $('#hierstrasse');
  if (!name) strasseOrt = null;
  if (el.textContent !== name) el.textContent = name;
  el.hidden = !name;
  $('#anweisung').classList.toggle('mitstrasse', !!name);
}
function strasseAusKarte(p, richtung) {
  if (!karte || !F.folgen || karte.getZoom() < 14) return null;
  let feats;
  try {
    const ebenen = strassenEbenen.filter(id => karte.getLayer(id));
    if (!ebenen.length) return null;
    const q = karte.project([p.lng, p.lat]);
    feats = karte.queryRenderedFeatures([[q.x - 45, q.y - 45], [q.x + 45, q.y + 45]], { layers: ebenen });
  } catch { return null; }
  const kx = 111320 * Math.cos(p.lat * Math.PI / 180), ky = 110540;
  let best = null;
  for (const f of feats) {
    const pr = f.properties || {}, g = f.geometry;
    if (STRASSEN_AUS.has(pr.category) || STRASSEN_AUS.has(pr.subcategory)) continue;
    for (const l of g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) {
      for (let i = 0; i < l.length - 1; i++) {
        const ax = (l[i][0] - p.lng) * kx, ay = (l[i][1] - p.lat) * ky, dx = (l[i + 1][0] - l[i][0]) * kx, dy = (l[i + 1][1] - l[i][1]) * ky;
        const l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const s = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)), d = Math.hypot(ax + s * dx, ay + s * dy);
        if (d > 25) continue;
        let wert = d + (pr.name ? 0 : 6);
        if (richtung != null) { const w = Math.abs((((Math.atan2(dx, dy) * 180 / Math.PI - richtung) % 180) + 180) % 180); if (Math.min(w, 180 - w) > 35) wert += 25; }
        if (!best || wert < best.wert) best = { wert, name: pr.name || '' };
      }
    }
  }
  return best && best.name;
}
function aktualisiereStrasse() {
  const p = angezeigt || F.pos, jetzt = Date.now();
  if (!anwDa || F.ziel || !p) { zeigeStrasse(''); return; }
  if (jetzt - strasseZeit < 1800 || (strasseOrt && abstandM(strasseOrt, p) < 10)) return;
  strasseZeit = jetzt;
  let name = strasseAusKarte(p, p.r);
  if (name == null) {
    const G = F.abseits ? F.rueck : F;
    const a = G && G.anw && G.anw.filter(x => x.off <= G.fortschritt).pop();
    name = (a && a.strasse) || '';
  }
  zeigeStrasse(name);
  strasseOrt = { lat: p.lat, lng: p.lng };
}

let tempoSchild = null;   // gerade angezeigte Höchstgeschwindigkeit

/** Anweisungsbalken: Pfeil, Entfernung, Straße – und ggf. „then“ mit dem direkt folgenden Manöver.
 *  Rechts daneben das Tempolimit-Schild, wenn TomTom eins kennt (rot umrandet, innen rot bei Überschreitung). */
function zeigeAnweisung(meter, text, a, danach) {
  let el = $('#anweisung');
  anwDa = true;
  el.hidden = false;
  el.classList.remove('griff');
  el = $('#anwinhalt');   // nur den Inhalt neu schreiben – der Mess-Knopf rechts bleibt stehen
  el.innerHTML = `<div class="pfeilbox">${a ? pfeilSvg(a) : ''}</div>` +
    `<div class="atext">${meter != null ? `<div class="abstand">${abstand(meter)}</div>` : ''}<div class="strasse"></div></div>` +
    (danach ? `<div class="danach"><small>then</small>${pfeilSvg(danach)}</div>` : '') +
    (tempoSchild && a && a.art !== 'ARRIVE' ? `<div class="tempo${tempoGlatt * 3.6 > tempoSchild + 7 ? ' zuschnell' : ''}" translate="no">${tempoSchild}</div>` : '');
  el.querySelector('.strasse').textContent = text;
}

/** Anweisung anzeigen und ansagen – für die Route (G = F) oder den Rückweg zur Route (G = F.rueck). */
function ansagen(G = F, rueckweg = false) {
  if (F.ziel) return;
  tempoSchild = tempoBei(G);
  const k = G.anw.findIndex(a => a.off > G.fortschritt + 5);
  if (k < 0) {
    if (rueckweg) zeigeAnweisung(G.gesamt - G.fortschritt, 'Rejoin your route', { art: 'STRAIGHT' });
    else zeigeAnweisung(G.gesamt - G.fortschritt, 'Destination', { art: 'ARRIVE' });
    return;
  }
  const a = G.anw[k];
  const d = Math.max(0, a.off - G.fortschritt - ABBIEGEN_MINUS_M);   // lieber etwas zu früh als zu spät
  zeigeAnweisung(d, a.strasse || a.text, a);
  if (d <= ANSAGE_NAH_M) {
    if (!G.angesagt.has(k + 'n')) { G.angesagt.add(k + 'n'); G.angesagt.add(k + 'f'); sprich(a.text); }
  } else if (d <= ANSAGE_FERN_M && !G.angesagt.has(k + 'f')) {
    G.angesagt.add(k + 'f');
    sprich(`In ${abstandGesprochen(d)}: ${a.text}`);
  }
}

function verlasseRoute() {
  if (F.route.frei) {   // freie Fahrt: keine geplante Strecke, also neu berechnen
    sprich('Recalculating.');
    fahrtStatus('Recalculating …');
    F.abseitsZaehler = 0;
    // am nächsten Stopp schon gewesen (nur nicht genau auf der Linie, z. B. daneben geparkt): nicht dorthin zurückführen
    const offen = (F.route.zwischen || []).find(p => !p.erledigt);
    if (offen && offen.nah) offen.erledigt = true;
    F.neuBerechnung = true;
    const fahrt = F;
    ladeGrundroute(F).finally(() => { fahrt.neuBerechnung = false; });
    return;
  }
  F.abseits = true;
  F.rueck = null;
  $('#warnung').hidden = false;
  // noch gar nicht auf der Route (woanders losgefahren): zur festen Strecke hinführen
  const nochNicht = F.fortschritt < 50;
  $('#warnung').textContent = nochNicht ? 'Follow the orange line' : 'Off route';
  sprich(nochNicht ? 'Follow the orange line to your route.' : 'Off route. Follow the orange line back to your route.');
  berechneRueckweg();
}

/** Orange Linie: auch hier nur zeichnen, was noch vor uns liegt. */
function maleRueck(R, n) {
  const a = R.linie[n.i], b = R.linie[n.i + 1];
  setzeDaten('rueck', linieGeo([[a[0] + n.t * (b[0] - a[0]), a[1] + n.t * (b[1] - a[1])], ...R.linie.slice(n.i + 1)]));
}

function zurueckAufRoute() {
  F.abseits = false;
  F.rueck = null;
  $('#warnung').hidden = true;
  setzeDaten('rueck', GEO_LEER);
  sprich('Back on route.');
}

/** Weg zurück auf die Route mit voller Führung – nicht stur zur Stelle, an der man sie verlassen hat, sondern zum
 *  günstigsten Punkt der restlichen Route: Kandidaten alle 300 m (bis 6 km, nicht über den nächsten Stopp hinaus), die
 *  drei nächsten werden bei TomTom gerechnet, es gewinnt Rückweg + Restroute ab dort. Wer dort gegen die
 *  Fahrtrichtung der Route ankäme, zahlt 2 min Aufschlag. Die geplante Route selbst bleibt unverändert. */
async function berechneRueckweg() {
  if (!F.pos || F.rueckLaeuft) return;
  F.rueckwegZeit = Date.now();
  F.rueckLaeuft = true;
  const fahrt = F, pos = F.pos;
  // ab hier darf eingefädelt werden: hinter der Stelle, an der man die Route verlassen hat – oder, wenn man noch gar
  // nicht auf ihr war, hinter dem Punkt der Linie, der der aktuellen Position am nächsten liegt
  let abOff = F.fortschritt;
  if (F.fortschritt < 50) {
    const [x, y] = xy(pos.lat, pos.lng);
    abOff = versatz(naechster(x, y, F.xy, 0, F.xy.length - 1));
  }
  let bis = Math.min(F.gesamt, abOff + 6000);
  for (let i = 1; F.punktOff && i < F.punktOff.length - 1; i++) if (istStopp(i) && F.punktOff[i] > abOff + 30) { bis = Math.min(bis, F.punktOff[i]); break; }
  const kand = [];
  for (let o = Math.min(abOff + 150, F.gesamt); o <= bis + 1; o += 300) kand.push(o);
  if (!kand.length) kand.push(F.gesamt);
  const wahl = kand.map(o => ({ o, p: punktAuf(o) })).sort((a, b) => abstandM(pos, a.p) - abstandM(pos, b.p)).slice(0, 3);
  const sProM = F.zeit && F.gesamt ? F.zeit / F.gesamt : 1 / 11;
  try {
    const erg = await Promise.allSettled(wahl.map(k => tomtom([pos, k.p], true, { richtung: fahrtRichtung() })));
    if (F !== fahrt || !F.abseits) return;
    let best = null;
    erg.forEach((x, k) => {
      if (x.status !== 'fulfilled' || x.value.linie.length < 2) return;
      const e = x.value, L = e.linie, a = L[Math.max(0, L.length - 4)], z = L[L.length - 1];
      const [ax, ay] = xy(a[0], a[1]), [zx, zy] = xy(z[0], z[1]);
      const an = (Math.atan2(zx - ax, zy - ay) * 180 / Math.PI + 360) % 360;
      const gegen = Math.abs(((an - richtungAuf(wahl[k].o) + 540) % 360) - 180) > 100;
      const kosten = e.zeit + (F.gesamt - wahl[k].o) * sProM + (gegen ? 120 : 0);
      if (!best || kosten < best.kosten) best = { kosten, e };
    });
    if (!best) return;
    F.rueck = baueFuehrung(best.e);
    setzeDaten('rueck', linieGeo(best.e.linie));
    ansagen(F.rueck, true);
  } catch { /* nächster Versuch beim nächsten GPS-Signal bzw. Intervall */ }
  finally { fahrt.rueckLaeuft = false; }
}

function beendeFahrt() {
  const fahrt = F;
  if (F) F.timer.forEach(t => { clearInterval(t); clearTimeout(t); });
  F = null;
  speichere('aktiveFahrt', null);
  setzeStempelFahrt(null);
  hereStoerungen = []; hereSperren = []; zeigeStoerungen();
  $('#kartensuche').hidden = true;
  planAn = false;
  loescheTrefferMarken();
  zeigeStart();
  if (fahrt && fahrt.geaendert) fragSpeichern(fahrt);
}

/** Laufende Fahrt wieder anzeigen – oder nach Rückkehr aus dem Planer neu starten. */
function zurFahrt() {
  if (F) { zeigeFahrt(); return; }
  const a = lade('aktiveFahrt', null);
  if (!a) { zeigeStart(); return; }
  stempelWeiter = true;                // App neu geöffnet: das angefangene Stück weiter messen
  if (a.typ === 'entwurf' && a.punkte && a.punkte.length >= 2) {
    planAn = true;
    beginne({ id: null, name: a.name, stationen: a.stationen, punkte: a.punkte, linie: a.linie || null, nichtFragen: !!a.nichtFragen });
  } else if (a.typ === 'route') {
    const r = routen.find(x => x.id === a.id);
    if (r && a.geaendert && a.punkte && a.punkte.length >= 2) starteFahrt({ ...r, punkte: a.punkte, stationen: a.stationen, linie: a.linie || null }, true);
    else if (r) starteFahrt(r);
    else { speichere('aktiveFahrt', null); zeigeStart(); }
  } else {
    fahreZu(a);
  }
}

// ------------------------------------------------------------ Zeitstempel (Runde 77)
// Gemessene Fahrzeiten zwischen zwei ausdrücklich gesetzten Punkten (Start, Stopp, Ziel – keine Anker, nicht die eigene
// Position). Läuft von selbst: Wer an einem Punkt war (≤ 100 m) und den nächsten erreicht (≤ 100 m), bekommt für dieses
// Stück einen Stempel. Welche Straßen dazwischen gefahren wurden, ist egal. Angezeigte Zeiten für ein Stück mit Stempeln
// sind der Mittelwert aus der aktuellen Schätzung und den Stempeln – in jeder Route, in der das Stück vorkommt. Es zählen
// nur Stempel aus derselben Viertelstunde (Uhrzeit der Abfahrt am Anfang des Stücks); sonst bleibt es bei der Schätzung.

const STEMPEL_M = 100;               // so nah am Punkt gilt er als erreicht (man parkt selten genau davor)
const STEMPEL_LUECKE_MS = 120000;    // so lange ohne GPS: Abfahrt bzw. Ankunft in der Lücke ist unbekannt
const STEMPEL_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2.2"/>' +
  '<path d="M12 7 V12.3 L15.6 14.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// [{ von: {lat,lng}, nach: {lat,lng}, werte: [{ s: gefahrene Sekunden, p: Schätzung bei der Abfahrt, t: Ankunft }] }]
let stempel = lade('stempel', null) || [];
// laufendes Stück: { von, nach, ab: Abfahrt, weg: Umkreis verlassen, innen: zuletzt im Umkreis, fix: letztes GPS, prognose }
let T = null, stempelWeiter = false, stempelGemerkt = 0, stempelPulsBis = 0;
const stempelAn = () => !!einst.stempel;
const gleicherOrt = (a, b) => abstandM(a, b) <= STEMPEL_M;

/** Gespeicherte Stempel für ein Stück (Richtung zählt); bei mehreren passenden das nächstgelegene. */
function stempelFuer(von, nach) {
  let best = null, bestD = Infinity;
  for (const x of stempel) {
    if (!x.werte.length || !gleicherOrt(x.von, von) || !gleicherOrt(x.nach, nach)) continue;
    const d = abstandM(x.von, von) + abstandM(x.nach, nach);
    if (d < bestD) { best = x; bestD = d; }
  }
  return best;
}
/** Viertelstunde des Tages (0–95) zu einem Zeitpunkt in ms. */
const viertel = ms => { const d = new Date(ms); return d.getHours() * 4 + Math.floor(d.getMinutes() / 15); };
/** Um wie viele Sekunden der Mittelwert aus Schätzung und Stempeln von der Schätzung abweicht. abfahrt = wann (ms) das
 *  Stück beginnt: nur Stempel, deren Abfahrt in derselben Viertelstunde lag, zählen. */
function stempelAbweichung(von, nach, schaetzung, abfahrt) {
  const x = stempelFuer(von, nach), v = viertel(abfahrt);
  const werte = x ? x.werte.filter(w => viertel(w.t - w.s * 1000) === v) : [];
  return werte.length ? (schaetzung + werte.reduce((a, w) => a + w.s, 0)) / (werte.length + 1) - schaetzung : 0;
}
/** Zeitprofil einer Strecke: Anteil der Fahrzeit (0–1) bis zum Anteil x der Länge; ohne Zwischenzeiten gleichmäßig. */
function profilBei(profil, x) {
  x = Math.max(0, Math.min(1, x));
  if (!profil || profil.length < 2) return x;
  let i = 1;
  while (i < profil.length - 1 && profil[i][0] < x) i++;
  const [x0, z0] = profil[i - 1], [x1, z1] = profil[i];
  return x1 > x0 ? z0 + (z1 - z0) * (x - x0) / (x1 - x0) : z1;
}
/** Anteil der Restzeit e (gerechnet ab F.etaOff) bis zur Stelle off der Linie. */
function restAnteil(off) {
  const a = profilBei(F.profil, (F.etaOff || 0) / F.gesamt);
  return a >= 1 ? 1 : Math.max(0, Math.min(1, (profilBei(F.profil, off / F.gesamt) - a) / (1 - a)));
}

/** Ausdrücklich gesetzte Punkte der laufenden Fahrt, der Reihe nach. Bei freier Fahrt ist Punkt 0 nur die Position. */
function stempelPunkte() {
  const r = F.route, P = r.punkte || [], n = P.length, aus = [];
  if (n < 2 || r.leer) return aus;
  const offs = F.punktOff && F.punktRef === P ? F.punktOff : [];
  for (let i = 0; i < n; i++) {
    if (i === 0 ? r.frei : i < n - 1 && !istStopp(i)) continue;
    aus.push({ i, p: P[i], lat: P[i].lat, lng: P[i].lng, off: i === n - 1 && offs.length ? F.gesamt : offs[i] });
  }
  return aus;
}
/** Die Punkte, die nach dem zuletzt erreichten noch kommen. */
function stempelVoraus() {
  const L = stempelPunkte();
  if (F.route.frei) return L.filter(q => !q.p.erledigt && !q.p.stempelDa);
  if (!T) return L.slice(1);
  let k = L.findIndex(q => q.i === T.von.i && gleicherOrt(q, T.von));
  if (k < 0) k = L.findIndex(q => gleicherOrt(q, T.von));          // Punkte dazugekommen oder entfernt: Nummer verschoben
  return L.slice(k + 1);
}
/** Geschätzte Sekunden von Punkt a (null = ab der letzten Abfrage) bis b; null, solange keine Zeit vorliegt. */
function stempelSchaetzung(a, b) {
  if (!F.eta || F.ziel || b.off == null || !(F.gesamt > 0)) return null;
  const ab = F.etaOff || 0, zeit = zeitMitHere(F.eta).zeit;
  const aOff = a && a.off != null ? a.off : ab;
  const s = zeit * Math.max(0, restAnteil(b.off) - restAnteil(Math.max(aOff, ab)));
  // die Abfrage begann schon hinter a: auf das ganze Stück hochrechnen
  if (aOff >= ab) return s;
  const ganz = profilBei(F.profil, b.off / F.gesamt) - profilBei(F.profil, aOff / F.gesamt);
  const rest = profilBei(F.profil, b.off / F.gesamt) - profilBei(F.profil, ab / F.gesamt);
  return rest > 0.001 ? s * ganz / rest : null;
}
/** Zuschlag (Sekunden) bis zu jedem Punkt voraus, aus den Stempeln aller Stücke davor: Map Punktnummer → Sekunden.
 *  Vom gerade gefahrenen Stück zählt nur der Teil, der noch vor uns liegt. */
function stempelZuschlag() {
  const aus = new Map();
  if (!F || F.ziel || !stempelAn() || !stempel.length || !F.punktOff || F.punktRef !== F.route.punkte) return aus;
  const L = stempelPunkte(), hier = F.fortschritt || 0, ab = F.etaOff || 0;
  let uhrzeit = Date.now();            // voraussichtliche Abfahrt am Anfang des jeweiligen Stücks
  let summe = 0, a = T ? { ...T.von, off: undefined } : null;
  if (!F.route.frei) {
    const davor = L.filter(q => q.off <= hier + 25 && q.off < F.gesamt);
    const von = T && L.find(q => q.i === T.von.i && gleicherOrt(q, T.von));
    a = von || davor[davor.length - 1] || L[0];
  }
  for (const q of L) {
    if (a && q.i === a.i && gleicherOrt(q, a)) continue;
    if (!F.route.frei && a && a.off != null && q.off <= a.off) continue;
    if (q.off <= hier && q.off < F.gesamt) continue;
    const rest = stempelSchaetzung({ off: Math.max((a && a.off) ?? ab, ab) }, q) || 0;
    let plus = 0;
    if (a) {
      const laeuft = !!(T && T.weg && T.nach && gleicherOrt(a, T.von) && gleicherOrt(q, T.nach));
      const ganz = laeuft && T.prognose ? T.prognose : stempelSchaetzung(a, q);
      // unterwegs gilt die Viertelstunde der wirklichen Abfahrt weiter
      if (ganz > 0) plus = stempelAbweichung(a, q, ganz, laeuft ? T.ab : uhrzeit) * Math.min(1, rest / ganz);
    }
    summe += plus;
    uhrzeit += (rest + plus) * 1000;
    aus.set(q.i, summe);
    a = q;
  }
  return aus;
}
/** Zuschlag für eine gespeicherte Route auf Home (ganze Strecke ab ihrem Start). e = Antwort von TomTom. */
function stempelZuschlagRoute(r, e) {
  if (!stempelAn() || !stempel.length) return 0;
  const fl = flacheAus(r.stationen), P = r.punkte, n = P.length;
  if (fl.length !== n || !linieGueltig(r)) return 0;
  const kum = [0];
  for (const leg of r.linie) {
    let m = 0;
    for (let i = 1; i < leg.length; i++) m += abstandM({ lat: leg[i - 1][0], lng: leg[i - 1][1] }, { lat: leg[i][0], lng: leg[i][1] });
    kum.push(kum[kum.length - 1] + m);
  }
  let summe = 0, a = 0, uhrzeit = Date.now();      // als führe man jetzt los
  for (let i = 1; i < n; i++) {
    if (i < n - 1 && (fl[i].form != null || fl[i].bau != null)) continue;
    const s = e.zeit * (profilBei(e.profil, kum[i] / kum[n - 1]) - profilBei(e.profil, kum[a] / kum[n - 1]));
    const plus = s > 0 ? stempelAbweichung(P[a], P[i], s, uhrzeit) : 0;
    summe += plus;
    uhrzeit += (s + plus) * 1000;
    a = i;
  }
  return summe;
}

function merkeStempelFahrt(sofort = false) {
  if (!sofort && Date.now() - stempelGemerkt < 10000) return;
  stempelGemerkt = Date.now();
  speichere('stempelFahrt', T);
}
function setzeStempelFahrt(t) { T = t; merkeStempelFahrt(true); zeigeStempel(); }
/** Neue Fahrt: nur nach einem Neustart der App läuft das gemerkte Stück weiter. */
function beginneStempel() {
  const alt = stempelWeiter && stempelAn() ? lade('stempelFahrt', null) : null;
  stempelWeiter = false;
  stempelPulsBis = 0;
  setzeStempelFahrt(alt && alt.von ? { ...alt, geladen: true } : null);
}
const stempelOrt = q => ({ i: q.i, lat: q.lat, lng: q.lng });
/** Punkt erreicht: ab hier beginnt das nächste Stück. */
function stempelAb(q, jetzt) {
  if (F.route.frei) q.p.stempelDa = true;
  setzeStempelFahrt({ von: stempelOrt(q), nach: null, ab: jetzt, weg: false, innen: jetzt, fix: jetzt, prognose: null });
}
/** Jedes echte GPS-Signal während der Fahrt. */
function stempelSignal(pos, gen, tempo) {
  if (!stempelAn() || !F || !F.linie || F.route.leer || gen > 60) return;
  const jetzt = Date.now(), luecke = T ? jetzt - T.fix > STEMPEL_LUECKE_MS : false;
  let voraus = stempelVoraus();
  // nach einem Neustart der App passt die Fahrt nicht mehr (Zwischenstopp verloren): lieber kein Stempel
  if (T && T.geladen) {
    if (T.nach && !(voraus[0] && gleicherOrt(voraus[0], T.nach))) { setzeStempelFahrt(null); voraus = stempelVoraus(); }
    else delete T.geladen;
  }
  const hier = F.fortschritt || 0;

  // nächsten Punkt erreicht? Nah dran UND auf der Strecke so weit (sonst zählte bei Rundfahrten schon der Start als Ziel)
  let vorher = T ? (stempelPunkte().find(q => q.i === T.von.i && gleicherOrt(q, T.von)) || {}).off || 0 : 0;
  for (let k = 0; k < voraus.length; k++) {
    const q = voraus[k];
    if (abstandM(pos, q) <= STEMPEL_M) {
      const mitte = q.off == null ? Infinity : (vorher + q.off) / 2;
      const lange = k === 0 && T && T.weg && T.prognose && jetzt - T.ab > T.prognose * 400;       // 40 % der Zeit
      if (hier >= Math.max(q.off == null ? Infinity : q.off - 400, mitte) || ((F.abseits || q.off == null) && (hier >= mitte || lange))) {
        // ausgelassener Stopp (k > 0) oder Ankunft in einer GPS-Lücke: kein Stempel, aber das nächste Stück zählt wieder
        if (k === 0 && T && T.weg && !luecke) setzeStempel(T, q, jetzt);
        stempelAb(q, jetzt);
        if (F.eta) zeigeEta(F.eta, false);
        return;
      }
    }
    if (q.off != null) vorher = q.off;
  }

  if (!T) {                          // feste Route: am gesetzten Start (freie Fahrt beginnt nur an der eigenen Position)
    const s = !F.route.frei && stempelPunkte()[0];
    if (s && abstandM(pos, s) <= STEMPEL_M && hier < 400) stempelAb(s, jetzt);
    return;
  }
  const naechst = voraus[0];
  if (gleicherOrt(pos, T.von)) {
    // Abfahrt = zuletzt hier gestanden; ohne Halt = Ankunft. Ein Aufenthalt zählt so nicht zur Fahrzeit.
    if (tempo < 1 || (luecke && !T.weg)) { T.ab = jetzt; T.weg = false; T.prognose = null; }
    T.innen = jetzt;
  } else if (!T.weg) {
    if (jetzt - T.innen > STEMPEL_LUECKE_MS) { setzeStempelFahrt(null); return; }      // wann ging es los? unbekannt
    T.weg = true;
  }
  T.fix = jetzt;
  if (naechst) {
    const neu = !T.nach || !gleicherOrt(T.nach, naechst);
    if (!T.weg) T.prognose = stempelSchaetzung(stempelPunkte().find(q => q.i === T.von.i && gleicherOrt(q, T.von)) || null, naechst);
    else if (neu || T.prognose == null) {                        // Ziel unterwegs geändert: bisherige Zeit + Schätzung ab hier
      const rest = stempelSchaetzung({ off: hier }, naechst);
      T.prognose = rest == null ? null : rest + (jetzt - T.ab) / 1000;
    }
    if (neu) { T.nach = stempelOrt(naechst); merkeStempelFahrt(true); }
  }
  merkeStempelFahrt();
  zeigeStempel();
}
/** Freie Fahrt: ein Stopp wurde umfahren – das Stück bis zum übernächsten Punkt ist dann kein direktes mehr. */
function stempelAusgelassen(p) { if (T && p.stop && !p.stempelDa) setzeStempelFahrt(null); }

/** Stempel setzen: gefahrene Zeit merken, Uhr pulsieren lassen, Ergebnis nennen. */
function setzeStempel(t, q, jetzt) {
  const s = Math.round((jetzt - t.ab) / 1000), p = t.prognose ? Math.round(t.prognose) : null;
  // unbrauchbar: praktisch keine Fahrt, oder unterwegs stundenlang gestanden
  if (s < 30 || s > (p ? 3 * p + 3600 : 12 * 3600)) return;
  let x = stempelFuer(t.von, q);
  if (!x) stempel.push(x = { von: { lat: t.von.lat, lng: t.von.lng }, nach: { lat: q.lat, lng: q.lng }, werte: [] });
  x.werte.push({ s, p, t: jetzt });
  speichere('stempel', stempel);
  vorabStand = 0;
  const b = punktBeschriftung(q.i), m = p == null ? null : Math.round((s - p) / 60);
  fahrtStatus(`Time stamp ${b.name || b.buchstabe}: ${dauer(s)}` + (m == null ? '' : ` (${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(m)} min)`));
  stempelPulsBis = jetzt + 8000;
  setTimeout(zeigeStempel, 8100);
}
/** Uhr über dem Speichern-Symbol: nur Anzeige. Da, solange ein Stück gemessen wird; pulsiert bei einem neuen Stempel. */
function zeigeStempel() {
  const el = $('#stempel'), puls = Date.now() < stempelPulsBis;
  const da = stempelAn() && !!F && !F.route.leer && (puls || (!!T && stempelVoraus().length > 0));
  if (el.hidden === da) el.hidden = !da;
  el.classList.toggle('puls', puls);
  $('#fahrt').classList.toggle('mitstempel', da);
}
$('#stempel').innerHTML = STEMPEL_SVG;
$('#stempelan').onchange = e => {
  einst.stempel = e.target.checked;
  speichere('einstellungen', einst);
  setzeStempelFahrt(null);
  if (F && F.eta) zeigeEta(F.eta, false);
  berechneVorab(true);               // Zeiten auf Home mit bzw. ohne Stempel
};

// ------------------------------------------------------------ Abbiegebalken als Griff für die Suchbox
/** Abbiegebalken = Griff für die Suchbox, darum immer da: ohne Anweisung (leere Karte, noch kein GPS) steht
 *  dort „Where to weasel?“ – außer die Suchbox ist ohnehin offen. */
function zeigeBalken() {
  if (anwDa) return;
  const el = $('#anweisung');
  el.hidden = !F || !$('#kartensuche').hidden;
  if (el.hidden || el.classList.contains('griff')) return;
  el.classList.add('griff');
  $('#anwinhalt').innerHTML = `${LUPE_SVG}<span>Where to weasel?</span>`;
}
/** Suchbox herausfahren. */
function klappeAuf() {
  if (!F) return;
  if (!planAn) schaltePlan();
  zeigeBalken();
}
/** Tipp auf den Abbiegebalken, wenn etwas offen ist (oder dort nach oben wischen): alles einfahren, was gerade heraushängt.
 *  An den Kästen selbst fährt nur der jeweilige Kasten ein. */
function klappeZu() {
  const s = $('#kartensuche');
  if (!planAn || s.hidden) { zeigeBalken(); return; }
  s.classList.add('zu');
  setTimeout(() => { s.classList.remove('zu'); if (planAn && F) schaltePlan(); zeigeBalken(); }, 170);
}
// Abbiegebalken antippen: ist etwas offen, fährt alles ein, sonst fährt es heraus. Wischen: runter = auf, hoch = zu.
{
  const a = $('#anweisung');
  let s = null;
  a.addEventListener('pointerdown', e => { s = { id: e.pointerId, x: e.clientX, y: e.clientY, knopf: !!e.target.closest('button') }; });
  const ende = e => {
    if (!s || e.pointerId !== s.id) return;
    const dy = e.clientY - s.y, tipp = !s.knopf && Math.hypot(e.clientX - s.x, dy) < 12;
    s = null;
    if (e.type !== 'pointerup') return;
    const offen = !$('#kartensuche').hidden;
    if (dy > 28 || (tipp && !offen)) klappeAuf(); else if (dy < -28 || tipp) klappeZu();
  };
  a.addEventListener('pointerup', ende);
  a.addEventListener('pointercancel', ende);
}
/** Zum Home-Screen; eine an der Strecke geänderte gespeicherte Route fragt dabei nach dem Speichern. */
async function nachHause() {
  const fahrt = F;
  // erst die Abfrage auf der Karte, der Seitenwechsel kommt danach; ohne Antwort (Tipp daneben) bleibt die Karte
  if (fahrt && fahrt.geaendert && !fahrt.route.frei && fahrt.route.id && linieGueltig(fahrt.route) && !frageLaeuft) {
    const wahl = await fragSpeichern(fahrt);
    if (!wahl || F !== fahrt) return;
  }
  // verschobener Favorit: speichern oder zurücksetzen
  if (fahrt && favEdit && (favEdit.lat !== favEdit.f.lat || favEdit.lng !== favEdit.f.lng) && !frageLaeuft) {
    const fe = favEdit;
    await speichereFavoritMitFrage();
    if (favEdit !== fe || favEdit.lat !== favEdit.f.lat || favEdit.lng !== favEdit.f.lng) return;
  }
  // neue Route mit eigenem Start und Ziel, noch nicht gespeichert: Speichern anbieten – außer es hieß schon „Don't save“.
  // Eine freie Fahrt ab der aktuellen Position wird nie zum Speichern angeboten.
  const r = fahrt && fahrt.route;
  if (r && !r.frei && !r.leer && !r.id && !r.nichtFragen && linieGueltig(r) && fahrt.linie && !frageLaeuft) {
    const wahl = await frageNeueRoute(fahrt);
    if (!wahl || F !== fahrt) return;
  }
  zeigeStart();
}
$('#zurueck').onclick = nachHause;
// Vorwärts zur Fahrt; lang drücken beendet sie
function vorZurKarte() {
  if (F || lade('aktiveFahrt', null)) { zurFahrt(); return; }
  if (!einst.key) { startStatus('Enter the TomTom key in Settings first.', true); return; }
  planAn = true;                      // leere Karte mit Suchkasten, Nadel NICHT vorgewählt
  oeffneKarte();
}
// Home nach links wischen = Karte (wie der Karten-Knopf oben rechts); die Seite zieht dabei etwas mit
{
  const s = $('#start');
  let w = null;
  s.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || ansicht !== 'home' || e.target.closest('input, select, .griff, #menue')) { w = null; return; }
    w = { x: e.touches[0].clientX, y: e.touches[0].clientY, achse: null };
  }, { passive: true });
  s.addEventListener('touchmove', e => {
    if (!w) return;
    const dx = e.touches[0].clientX - w.x, dy = e.touches[0].clientY - w.y;
    if (!w.achse && Math.hypot(dx, dy) > 12) w.achse = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
    if (w.achse === 'x') { s.style.transition = 'none'; s.style.transform = `translateX(${Math.min(0, dx) * 0.5}px)`; }
    w.dx = dx;
  }, { passive: true });
  const ende = () => {
    if (!w) return;
    const ok = w.achse === 'x' && w.dx < -70;
    w = null;
    s.style.transition = ''; s.style.transform = '';
    if (ok) vorZurKarte();
  };
  s.addEventListener('touchend', ende);
  s.addEventListener('touchcancel', () => { w = null; s.style.transition = ''; s.style.transform = ''; });
}
kachelGesten($('#vor'), {
  tippen: vorZurKarte,
  halten: () => { if (F && confirm('End the current drive?')) beendeFahrt(); },
});
// Zahnrad in der Suchbox: Home mit aufgeklappten Einstellungen
$('#zueinst').onclick = async () => {
  await nachHause();
  if (ansicht !== 'home') return;
  const d = $('#einstellungen');
  d.open = true;
  setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'start' }), SCHIEBEN_MS);
};
/** Planungsmodus – Suchkasten und Namensfeld oben auf der Karte ein- und ausblenden. */
function schaltePlan() {
  if (!F) return;
  planAn = !planAn;
  if (!planAn) {
    const fav = !!favEdit;
    beendeWahl(); beendeFavEdit();
    if (F.linie && !fav) {
      // Planung zu, Strecke steht: in den Fahrmodus (geneigt, Karte folgt), ohne Speicher-Abfrage
      fahrModus();
      F.folgen = true;
      F.uebersicht = null;
      F.zoomVersatz = 0;
      $('#zentrieren').hidden = true;
      zeigePlan();
      folgeKamera();
      return;
    }
  }
  zeigePlan();
}
$('#zentrieren').onclick = () => {
  if (!F) return;
  const u = F.uebersicht;
  F.folgen = true;
  F.uebersicht = null;
  F.zoomVersatz = 0;                 // Zentrieren stellt auch den automatischen Zoom wieder her
  $('#zentrieren').hidden = true;
  // aus dem 2D-Überblick (Tipp auf den Neigungsknopf) zurück: auch die Neigung von vorher wiederherstellen
  if (u && !ist3D()) { F.zoom = null; einst.kipp = Number(einst.kipp3D) || 60; zeigeKippGriff(); speichere('einstellungen', einst); }
  folgeKamera();
};
// ------------------------------------------------------------ Neigungsregler (unten rechts)
// Antippen zeigt eine dezente Bahn; ziehen (am Knopf oder auf der Bahn) neigt die Karte live.
// Ganz unten (29°) = flache 2D-Karte. Um 60° rastet der Regler ein. Nach 2,5 s ohne Berührung verschwindet die Bahn.

let kippTimer = null;
function zeigeKippGriff() {
  const t = (kippWert() - KIPP_2D) / (KIPP_MAX - KIPP_2D);
  $('#kippbahn .griff').style.top = `${(1 - t) * 100}%`;
}
function setzeKipp(v) {
  v = Math.round(Math.min(KIPP_MAX, Math.max(KIPP_2D, v)));
  if (v >= 58 && v <= 62) v = 60;                              // Einrasten bei der Standard-Neigung
  if (v === kippWert()) return;
  const war3D = ist3D(), warRast = kippWert() === 60;
  einst.kipp = v;
  zeigeKippGriff();
  if (v === 60 && !warRast && window.Android && Android.vibriere) Android.vibriere(12);
  if (!karte || !F) return;
  if (war3D !== ist3D()) {                                     // Wechsel 2D ↔ 3D: weich umschalten
    F.zoom = null;
    if (F.folgen) folgeKamera(false, 450); else karte.easeTo({ pitch: ist3D() ? v : 0, duration: 450 });
  } else if (F.folgen && (angezeigt || F.pos) && performance.now() >= weichBis) {
    karte.jumpTo(kameraZiel());
  } else if (!F.folgen) karte.jumpTo({ pitch: ist3D() ? v : 0 });
}
function kippAusblendenSpaeter() {
  clearTimeout(kippTimer);
  kippTimer = setTimeout(() => {
    $('#kippbahn').hidden = true;
    $('#kipp').classList.remove('aktiv');
    speichere('einstellungen', einst);
  }, 2500);
}
function schliesseKipp() {
  clearTimeout(kippTimer);
  $('#kippbahn').hidden = true;
  $('#kipp').classList.remove('aktiv');
  speichere('einstellungen', einst);
}
function kippZiehen(ev, absolut) {
  ev.preventDefault();
  const el = ev.currentTarget;
  let gezogen = false;
  el.setPointerCapture(ev.pointerId);
  clearTimeout(kippTimer);
  const zeigeBahn = () => { $('#kippbahn').hidden = false; $('#kipp').classList.add('aktiv'); zeigeKippGriff(); };
  zeigeBahn();
  const spur = $('#kippbahn .spur');
  const sy = ev.clientY, sv = kippWert();
  const ausY = e => {
    const r = spur.getBoundingClientRect();
    if (absolut) return KIPP_2D + (1 - (e.clientY - r.top) / r.height) * (KIPP_MAX - KIPP_2D);
    return sv + (sy - e.clientY) / (r.height || 210) * (KIPP_MAX - KIPP_2D);     // am Knopf: relativ ziehen
  };
  if (absolut) setzeKipp(ausY(ev));
  const bewege = e => {
    if (e.pointerId !== ev.pointerId) return;
    if (Math.abs(e.clientY - sy) > 6 && !gezogen) { gezogen = true; zeigeBahn(); }
    if (gezogen || absolut) setzeKipp(ausY(e));
  };
  const ende = e => {
    if (e.pointerId !== ev.pointerId) return;
    el.removeEventListener('pointermove', bewege);
    el.removeEventListener('pointerup', ende);
    el.removeEventListener('pointercancel', ende);
    if (!absolut && !gezogen) {
      // Tipp auf den Knopf: direkt zur flachen 2D-Karte und wieder zurück zur letzten 3D-Neigung
      if (e.type === 'pointerup') {
        if (ist3D()) {
          // 2D als Überblick: Drehung bleibt, es wird zurückgezoomt, bis die Strecke knapp ins Bild passt
          einst.kipp3D = kippWert();
          if (F && F.linie) { einst.kipp = KIPP_2D; zeigeKippGriff(); zeigeUebersicht(); }
          else setzeKipp(KIPP_2D);
        } else {
          const u = F && F.uebersicht;
          if (F) F.uebersicht = null;
          if (u && u.folgte) { F.folgen = true; $('#zentrieren').hidden = true; }     // aus dem Überblick zurück zur Fahrt
          setzeKipp(Number(einst.kipp3D) || 60);
        }
      }
      speichere('einstellungen', einst);
      kippAusblendenSpaeter();          // Regler bleibt kurz offen, falls man die Neigung noch ziehen will
      return;
    }
    speichere('einstellungen', einst);
    kippAusblendenSpaeter();
  };
  el.addEventListener('pointermove', bewege);
  el.addEventListener('pointerup', ende);
  el.addEventListener('pointercancel', ende);
}
$('#kipp').addEventListener('pointerdown', e => kippZiehen(e, false));
$('#kippbahn').addEventListener('pointerdown', e => kippZiehen(e, true));

// ------------------------------------------------------------ Hell / dunkel (nur von Hand): Mond- bzw. Sonnenknopf in der Suchbox
const MOND_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M20.5 4.5 A11.5 11.5 0 1 0 27.5 20 A9.5 9.5 0 0 1 20.5 4.5 Z" fill="currentColor"/></svg>';
const SONNE_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="6" fill="currentColor"/>' +
  '<g stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M16 3.5 V7 M16 25 V28.5 M3.5 16 H7 M25 16 H28.5 M7.2 7.2 L9.6 9.6 M22.4 22.4 L24.8 24.8 M7.2 24.8 L9.6 22.4 M22.4 9.6 L24.8 7.2"/></g></svg>';
function zeigeDunkelKnopf() {
  // helle Karte: Mond (Tipp = dunkel) · dunkle Karte: Sonne (Tipp = hell)
  $('#hell').innerHTML = einst.dunkel ? SONNE_SVG : MOND_SVG;
  $('#hell').title = einst.dunkel ? 'Light map' : 'Dark map';
  $('#karte').classList.toggle('dunkel', !!einst.dunkel);
  $('#fahrt').classList.toggle('dunkel', !!einst.dunkel);
}
$('#hell').onclick = () => {
  einst.dunkel = !einst.dunkel;
  speichere('einstellungen', einst);
  zeigeDunkelKnopf();
  if (!karte) return;
  karteKey = kartenWunsch();
  karte.setStyle(stilUrl(), { diff: false });
  karteBereit = new Promise(r => karte.once('style.load', r)).then(ebenenAnlegen);
};
zeigeDunkelKnopf();

// ------------------------------------------------------------ Ort auf der Fahrkarte wählen (Nadel-Knopf)
// Knopf scharf schalten → Finger auf die Karte → Nadel und Adresse stehen über dem Finger, zielen →
// loslassen → daneben klappen „Anchor“ und „Destination“ aus.

let zielScharf = false, zielOffen = null, zielFolgteVorher = false;

/** Kasten mit dem Finger in beliebiger Richtung wegwischen; ein kurzer Tipp bleibt ein Tipp auf seine Knöpfe. */
function wegWischbar(box, zu) {
  let s = null;
  box.style.touchAction = 'none';
  box.addEventListener('pointerdown', e => { s = { id: e.pointerId, x: e.clientX, y: e.clientY, weit: false }; box.gewischt = false; });
  box.addEventListener('pointermove', e => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, d = Math.hypot(dx, dy);
    if (d > 10 && !s.weit) { s.weit = true; box.gewischt = true; try { box.setPointerCapture(s.id); } catch { /* egal */ } }
    if (s.weit) { box.style.translate = `${dx}px ${dy}px`; box.style.opacity = Math.max(.25, 1 - d / 170); }
  });
  const ende = e => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, d = Math.hypot(dx, dy), war = s.weit;
    s = null;
    if (!war) return;
    if (d > 55 && e.type === 'pointerup') {
      box.style.transition = 'translate .16s ease-out, opacity .16s ease-out';
      box.style.translate = `${dx * 2.5}px ${dy * 2.5}px`;
      box.style.opacity = 0;
      setTimeout(zu, 160);
    } else {
      box.style.transition = 'translate .15s, opacity .15s';
      box.style.translate = ''; box.style.opacity = '';
      setTimeout(() => { box.style.transition = ''; }, 160);
    }
  };
  box.addEventListener('pointerup', ende);
  box.addEventListener('pointercancel', ende);
}

function schalteZielmodus(an) {
  if (!karte || !F) return;
  zielScharf = an;
  if (!an && zielBricht) zielBricht();
  if (an) {
    schliesseZielOptionen(false);
    zielFolgteVorher = F.folgen;
    F.folgen = false;                       // Karte steht still, solange man zielt
    karte.dragPan.disable();
    // ohne Verschieben gibt MapLibre die Geste an den Browser zurück – der würde das Zielen abbrechen
    karte.getCanvasContainer().style.touchAction = 'none';
  } else {
    karte.dragPan.enable();
    karte.touchZoomRotate.enable();
    karte.getCanvasContainer().style.touchAction = '';
    if (/^Touch the map/.test(fahrtStatusEn)) fahrtStatus('');
  }
  zeigeHinweis();
}

/** Optionen schließen; zurueck = wieder so folgen wie vorher. */
function schliesseZielOptionen(zurueck = true) {
  if (zielOffen) { zielOffen.weg(); zielOffen = null; }
  if (zurueck && F) {
    F.folgen = zielFolgteVorher;
    $('#zentrieren').hidden = F.folgen;
    if (F.folgen) folgeKamera();
  }
}
const beendeWahl = (zurueck = true) => { if (zielScharf) schalteZielmodus(false); schliesseZielOptionen(zurueck); };

/** Options-Kasten an der Nadel: immer zwei Knöpfe nebeneinander. „Anchor“ nur, wenn es eine Route gibt. */
function zeigePinOptionen(Z, ort) {
  zielOffen = Z;
  Z.seit = Date.now();
  Z.ort = ort;
  bauePinBox();
}
function bauePinBox() {
  const Z = zielOffen;
  if (!Z || !F) return;
  const box = Z.info, mitRoute = !!F.linie && !F.route.leer;
  box.classList.add('offen');
  box.innerHTML = '<div class="adrzeile"><div class="adr" translate="no"></div>' +
    '<button class="google" data-a="google" title="Search on Google (opening hours, website)">' + GOOGLE_SVG + '</button></div>' +
    '<div class="vorschau"></div><div class="knoepfe">' +
    '<button class="start" data-a="start">◉ Start</button><button class="ziel" data-a="ziel">⚑ Destination</button>' +
    (mitRoute ? '<button class="anker" data-a="anker">＋ Anchor</button><button class="stopp" data-a="stopp">● Stop</button>' : '') +
    '<button class="meid" data-a="meid"><i class="ausruf">!</i> Avoid</button><button class="park" data-a="park">P Parking</button>' +
    `<button class="fav breit" data-a="fav"><i>★</i> ${favEdit ? 'Move favorite here' : 'Favorite'}</button></div>`;
  box.querySelector('.adr').textContent = Z.ort.name;
  box.hidden = false;
  maleVorschau(Z);
  pinVorschau(Z);
  box.querySelectorAll('button').forEach(k => k.onclick = () => {
    const o = Z.ort, a = k.dataset.a;
    if (a === 'google') { sucheBeiGoogle(o); return; }      // Box bleibt offen
    if (a === 'fav') {
      if (favEdit) { favEdit.lat = o.lat; favEdit.lng = o.lng; zeigeFavMarke(); zeigeSpeichern(); schliesseZielOptionen(false); }
      else if (merkeFavorit(o)) schliesseZielOptionen();
      return;
    }
    schliesseZielOptionen(a !== 'start' && a !== 'ziel');
    const j = Z.abschnitt != null ? Z.abschnitt : null;     // von der gezogenen Linie: genau dieser Abschnitt
    ({ start: setzeStart, ziel: setzeZiel, meid: meideStrasse, park: parkeHier, anker: x => fuegeAnkerInFahrt(x, j),
      stopp: x => fuegeAnkerInFahrt(x, j, true) })[a](o);
  });
}
const GOOGLE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 L17 7 M9 7 H17 V15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** Ort im Browser bei Google suchen: Name bzw. Geschäft + Adresse (Öffnungszeiten, Website, Kontakt zeigt Google). */
function sucheBeiGoogle(o) {
  const text = /^Map point -?\d/.test(o.name || '') ? `${o.lat.toFixed(6)},${o.lng.toFixed(6)}` : o.name;
  location.href = 'https://www.google.com/search?q=' + encodeURIComponent(text);   // Java öffnet den Browser
}
/** +/− Zeit mit Vorzeichen: „+4 min“, „−1 h 05“, „±0 min“. */
const umwegZeit = s => { const m = Math.round(s / 60); return (m > 0 ? '+' : m < 0 ? '−' : '±') + dauer(Math.abs(m) * 60); };
/** Umweg bzw. Fahrzeit in die Pin-Box schreiben: Z.vorschau = { diff (s), dm (m) } oder { text }. */
function maleVorschau(Z) {
  const el = zielOffen === Z && Z.info.querySelector('.vorschau');
  if (!el) return;
  const v = Z.vorschau;
  el.innerHTML = '';
  if (v && v.text) el.textContent = v.text;
  else if (v && v.diff != null) {
    const m = Math.round(v.diff / 60), dk = v.dm / 1000;
    el.innerHTML = `<span>Via this point</span> <b class="diff ${m > 0 ? 'plus' : m < 0 ? 'minus' : 'null'}">${umwegZeit(v.diff)}</b>` +
      ` <span>· ${dk >= 0 ? '+' : '−'}${dez(Math.abs(dk).toFixed(1))} km</span>`;
  } else if (Z.eigeneVorschau) el.textContent = '…';
  Z.lege();
}
/** Vorhersage im Kasten: mit Route der Umweg über diesen Punkt, ohne Route die Fahrt von hier dorthin. */
async function pinVorschau(Z) {
  if (Z.eigeneVorschau || Z.vorschauLaeuft || Z.vorschau !== undefined) return;
  Z.vorschauLaeuft = true;
  const o = Z.ort;
  let v = null;
  try {
    if (F.linie && !F.route.leer) {
      const P = F.route.punkte, j = besterAbschnitt(P, o, !F.route.frei);
      const [alt, neu] = await Promise.all([tomtom([P[j], P[j + 1]], false), tomtom([P[j], o, P[j + 1]], false)]);
      v = { diff: neu.zeit - alt.zeit, dm: neu.laenge - alt.laenge };
    } else if (letztePos && !posUngefaehr) {
      const e = await tomtom([letztePos, o], false);
      v = { text: `From here: ${dauer(e.zeit)} · ${km(e.laenge)}` };
    }
  } catch { /* ohne Vorhersage */ }
  Z.vorschau = v;
  Z.vorschauLaeuft = false;
  maleVorschau(Z);
}

let zielBricht = null;      // bricht das gerade laufende Zielen ab (zweiter Finger)
function richteZielEin() {
  // Tipp daneben oder Karte verschieben schließt die Optionen
  // Tipp irgendwo außerhalb der Pin-Box (auch Suchleiste, Knöpfe, Kästen) schließt sie ebenfalls
  document.addEventListener('pointerdown', e => {
    if (!zielOffen || Date.now() - zielOffen.seit < 300 || zielOffen.info.contains(e.target)) return;
    if (!$('#menue').hidden) return;                     // Dialog darüber (z. B. Favoritenname)
    schliesseZielOptionen();
  }, true);
  karte.on('click', () => { if (zielOffen && Date.now() - zielOffen.seit > 400) schliesseZielOptionen(); });
  karte.on('movestart', e => { if (zielOffen && e.originalEvent) schliesseZielOptionen(); });
  // Bildgröße ändert sich (Tastatur klappt zu): der offene Kasten bleibt bei seiner Nadel
  karte.on('resize', () => { if (zielOffen) { zielOffen.neuLegen(); setTimeout(() => zielOffen && zielOffen.neuLegen(), 350); } });
  window.addEventListener('resize', () => setTimeout(() => { if (karte && ansicht === 'fahrt') { karte.resize(); if (zielOffen) zielOffen.neuLegen(); } }, 120));
  const c = karte.getCanvasContainer();
  c.addEventListener('pointerdown', ev => {
    if (!zielScharf || !F) return;
    // zweiter Finger = Zoomen oder Drehen: das laufende Zielen abbrechen, keine Nadel, kein Kasten; die Nadel bleibt scharf
    if (zielBricht) { zielBricht(); return; }
    if (finger.size > 1) return;
    ev.preventDefault();
    starteZielen(ev);
  });
  // 1 s auf eine freie Stelle der Karte drücken (nicht auf die Route, nicht auf eine Marke): Nadel wird scharf und zielt sofort
  c.addEventListener('pointerdown', ev => {
    if (zielScharf || zielOffen || !F || ev.button !== 0 || finger.size > 1) return;
    if (ev.target.closest && ev.target.closest('.maplibregl-marker')) return;
    if (F.linie && karte.getLayer('route')) {
      const r = c.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      if (karte.queryRenderedFeatures([[px - 16, py - 16], [px + 16, py + 16]], { layers: ['route', 'route-rand'] }).length) return;
    }
    const id = ev.pointerId, sx = ev.clientX, sy = ev.clientY;
    let letzte = ev;
    const weg = () => {
      clearTimeout(timer);
      document.removeEventListener('pointermove', bewege);
      document.removeEventListener('pointerup', ende);
      document.removeEventListener('pointercancel', ende);
      document.removeEventListener('pointerdown', zweiter, true);
    };
    const bewege = e => { if (e.pointerId !== id) return; letzte = e; if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) weg(); };
    const ende = e => { if (e.pointerId === id) weg(); };
    const zweiter = e => { if (e.pointerId !== id) weg(); };
    const timer = setTimeout(() => {
      weg();
      if (!F || finger.size !== 1 || zielScharf || zielOffen) return;
      schalteZielmodus(true);
      starteZielen(letzte);
    }, 1000);
    document.addEventListener('pointermove', bewege);
    document.addEventListener('pointerup', ende);
    document.addEventListener('pointercancel', ende);
    document.addEventListener('pointerdown', zweiter, true);
  });
  /** Zielen mit diesem Finger: Nadel über dem Finger, beim Loslassen klappt der Options-Kasten auf. */
  function starteZielen(ev) {
    const id = ev.pointerId;
    const Z = zielAnzeige();
    let ort = null, adrNr = 0, adrTimer = null;
    const adresse = () => {
      clearTimeout(adrTimer);
      adrTimer = setTimeout(async () => {
        const nr = ++adrNr, ll = ort;
        try { const n = await adresseZu(ll.lat, ll.lng); if (nr === adrNr && n) { ort.name = n; zeigeText(); } } catch { /* ohne Adresse */ }
      }, 350);
    };
    let fertig = false;
    const zeigeText = () => { if (!fertig) Z.text(ort.name); else baueOptionen(); };
    const setze = e => {
      const ll = Z.setze(e);
      ort = { lat: ll.lat, lng: ll.lng, name: `Map point ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}` };
      Z.text('Looking up address …');
      adresse();
    };
    Z.beiSchub = e => setze(e);
    setze(ev);
    if (window.Android && Android.vibriere) Android.vibriere(20);
    const bewege = e => { if (e.pointerId === id) setze(e); };
    const baueOptionen = () => { Z.ort = ort; bauePinBox(); };
    const loese = () => {
      zielBricht = null;
      document.removeEventListener('pointermove', bewege);
      document.removeEventListener('pointerup', ende);
      document.removeEventListener('pointercancel', ende);
    };
    zielBricht = () => { loese(); clearTimeout(adrTimer); adrNr++; Z.weg(); };
    const ende = e => {
      if (e.pointerId !== id) return;
      loese();
      schalteZielmodus(false);
      if (e.type !== 'pointerup') { Z.weg(); schliesseZielOptionen(); return; }
      fertig = true;
      Z.halt();
      zeigePinOptionen(Z, ort);              // erst beim Loslassen: Optionen ausklappen
    };
    document.addEventListener('pointermove', bewege);
    document.addEventListener('pointerup', ende);
    document.addEventListener('pointercancel', ende);
  }
}


/** Android-Zurück-Taste: von der Karte zum Home-Screen (Fahrt läuft weiter). */
window.weaselZurueck = () => {
  if (!$('#menue').hidden) { schliesseMenue(null); return true; }
  if (zielScharf || zielOffen) { beendeWahl(); return true; }
  if (ansicht !== 'home') { if (ansicht === 'fahrt') nachHause(); else zeigeStart(); return true; }
  return false;
};

// nach dem Neuanlegen durch Android: dort weitermachen, wo man war (Karte mit der Fahrt bzw. Home)
if (WIEDER && lade('ansicht', 'home') === 'fahrt' && lade('aktiveFahrt', null)) zurFahrt(); else zeigeStart();

// ------------------------------------------------------------ Suchleiste auf der Karte wegwischen
// Nach links, rechts oder oben wischen blendet die Leiste aus (Planung zu, Karte bleibt wie sie ist).
// Ein Tipp auf den Abbiegebalken holt sie zurück. In der Trefferliste zählt nur seitliches Wischen (sie rollt senkrecht).
(() => {
  const el = $('#kartensuche');
  el.addEventListener('pointerdown', ev => {
    if (!ev.isPrimary || ev.target.closest('button')) return;
    const sx = ev.clientX, sy = ev.clientY, id = ev.pointerId, inListe = !!ev.target.closest('.trefferliste');
    let achse = null, dx = 0, dy = 0;
    const bewege = e => {
      if (e.pointerId !== id) return;
      dx = e.clientX - sx; dy = e.clientY - sy;
      if (!achse) {
        if (Math.hypot(dx, dy) < 14) return;
        achse = Math.abs(dx) > Math.abs(dy) ? 'x' : (dy < 0 && !inListe ? 'y' : 'nix');
        if (achse !== 'nix') { el.style.transition = 'none'; if (document.activeElement) document.activeElement.blur(); }
      }
      if (achse === 'x') { el.style.transform = `translateX(${dx}px)`; el.style.opacity = Math.max(.25, 1 - Math.abs(dx) / 260); }
      else if (achse === 'y') { el.style.transform = `translateY(${Math.min(0, dy)}px)`; el.style.opacity = Math.max(.25, 1 + dy / 200); }
    };
    const ende = e => {
      if (e.pointerId !== id) return;
      document.removeEventListener('pointermove', bewege);
      document.removeEventListener('pointerup', ende);
      document.removeEventListener('pointercancel', ende);
      if (!achse || achse === 'nix') return;
      const weit = achse === 'x' ? Math.abs(dx) > 70 : dy < -45;
      const zurueck = () => { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; };
      if (!weit || e.type !== 'pointerup') { el.style.transition = 'transform .18s ease, opacity .18s ease'; el.style.transform = ''; el.style.opacity = ''; setTimeout(zurueck, 200); return; }
      el.style.transition = 'transform .16s ease, opacity .16s ease';
      el.style.transform = achse === 'x' ? `translateX(${dx < 0 ? -110 : 110}%)` : 'translateY(-120%)';
      el.style.opacity = 0;
      setTimeout(() => {
        zurueck();
        if (!F || !planAn) return;
        planAn = false;
        beendeWahl(); beendeFavEdit();
        zeigePlan();
      }, 170);
    };
    document.addEventListener('pointermove', bewege);
    document.addEventListener('pointerup', ende);
    document.addEventListener('pointercancel', ende);
  });
})();
