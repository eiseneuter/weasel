'use strict';
/* Abbiegepfeile für die Fahransicht, als SVG (weiß auf dem grünen Anweisungsbalken).
 * Grundlage ist das Manöver aus der TomTom-Anweisung (maneuver, roundaboutExitNumber). */

// Richtung je Manöver in Grad: 0 = geradeaus, positiv = rechts, negativ = links
const MANOEVER_WINKEL = {
  STRAIGHT: 0, FOLLOW: 0, SWITCH_MAIN_ROAD: 0, SWITCH_PARALLEL_ROAD: 0, ENTER_MOTORWAY: 0, ENTER_FREEWAY: 0,
  ENTER_HIGHWAY: 0, ENTRANCE_RAMP: 0, DEPART: 0,
  BEAR_RIGHT: 45, TURN_RIGHT: 90, SHARP_RIGHT: 135, TAKE_EXIT: 35, MOTORWAY_EXIT_RIGHT: 35,
  BEAR_LEFT: -45, TURN_LEFT: -90, SHARP_LEFT: -135, MOTORWAY_EXIT_LEFT: -35,
};

/** Pfeilspitze am Punkt (x, y) in Richtung rad (0 = nach oben). */
function spitze(x, y, rad, gr = 13) {
  const dx = Math.sin(rad), dy = -Math.cos(rad);
  const px = -dy, py = dx;
  const t = [x + dx * gr, y + dy * gr];
  const a = [x + px * gr, y + py * gr];
  const b = [x - px * gr, y - py * gr];
  return `<path d="M${t} L${a} L${b} Z" fill="currentColor"/>`;
}

const STRICH = 'fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"';
const BLASS = 'fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"';

function pfeilAbbiegen(winkel) {
  const rad = winkel * Math.PI / 180;
  const ex = 50 + Math.sin(rad) * 30, ey = 46 - Math.cos(rad) * 30;
  return `<path d="M50 92 V50 Q50 46 ${50 + Math.sin(rad) * 4} ${46 - Math.cos(rad) * 4} L${ex} ${ey}" ${STRICH}/>` +
    spitze(ex, ey, rad);
}

/** Gabelung: blasser Ast geradeaus, kräftiger Ast nach links/rechts (Spur halten, Ausfahrt). */
function pfeilGabel(seite) {
  const s = seite > 0 ? 1 : -1;
  const ex = 50 + s * 22, ey = 22;
  return `<path d="M50 92 V58 L50 16" ${BLASS}/>` +
    `<path d="M50 92 V62 Q50 52 ${50 + s * 10} 44 L${ex} ${ey + 4}" ${STRICH}/>` +
    spitze(ex, ey + 2, s * 0.55);
}

function pfeilWende() {
  // Wenden über links (Rechtsverkehr)
  return `<path d="M64 92 V44 A16 16 0 0 0 32 44 V66" ${STRICH}/>` + spitze(32, 68, Math.PI);
}

function pfeilKreisel(ausfahrt, winkel) {
  // Ausfahrtsrichtung im Uhrzeigersinn ab oben (0 = geradeaus); „zurück“ = knapp links neben der Einfahrt
  let grad = (((winkel ?? 0) % 360) + 360) % 360;
  if (grad > 170 && grad < 190) grad = 200;
  const rad = grad * Math.PI / 180;
  const cx = 50, cy = 44, r = 18;
  const ax = cx + Math.sin(rad) * r, ay = cy - Math.cos(rad) * r;
  const ex = cx + Math.sin(rad) * (r + 17), ey = cy - Math.cos(rad) * (r + 17);
  // Rechtsverkehr: von der Einfahrt unten gegen den Uhrzeigersinn bis zur Ausfahrt
  const bogen = (180 - grad + 360) % 360 || 360;
  const gross = bogen > 180 ? 1 : 0;
  const nummer = ausfahrt ? `<text x="${cx}" y="${cy + 7}" text-anchor="middle" font-size="20" font-weight="800"
      font-family="system-ui, sans-serif" fill="currentColor">${ausfahrt}</text>` : '';
  return `<circle cx="${cx}" cy="${cy}" r="${r}" ${BLASS}/>` +
    `<path d="M50 94 V${cy + r} A${r} ${r} 0 ${gross} 0 ${ax.toFixed(1)} ${ay.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)}" ${STRICH}/>` +
    spitze(ex, ey, rad, 12) + nummer;
}

function pfeilZiel() {
  return `<path d="M34 92 V14" ${STRICH}/>` +
    `<path d="M34 16 H74 L64 30 L74 44 H34 Z" fill="currentColor"/>`;
}

/** SVG für eine Anweisung { art, ausfahrt, winkel }. */
function pfeilSvg(a) {
  const art = a.art || '';
  let inhalt;
  if (/^ARRIVE/.test(art) || art === 'ZIEL') inhalt = pfeilZiel();
  else if (/UTURN/.test(art)) inhalt = pfeilWende();
  else if (/^ROUNDABOUT/.test(art)) {
    const w = art === 'ROUNDABOUT_CROSS' ? 0 : art === 'ROUNDABOUT_BACK' ? 180
      : (a.winkel ?? (art === 'ROUNDABOUT_LEFT' ? -90 : 90));
    inhalt = pfeilKreisel(a.ausfahrt, w);
  }
  else if (art === 'KEEP_RIGHT' || art === 'TAKE_EXIT' || art === 'MOTORWAY_EXIT_RIGHT') inhalt = pfeilGabel(1);
  else if (art === 'KEEP_LEFT' || art === 'MOTORWAY_EXIT_LEFT') inhalt = pfeilGabel(-1);
  else inhalt = pfeilAbbiegen(MANOEVER_WINKEL[art] ?? 0);
  return `<svg viewBox="0 0 100 100" class="pfeil" aria-hidden="true">${inhalt}</svg>`;
}
