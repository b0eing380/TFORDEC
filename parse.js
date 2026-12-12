// TFORDEC — lecture du dossier PPS et de la flight card Guru2, contrôles
// Toutes les masses en lb, distances en m. Aucune valeur n'est devinée :
// un champ introuvable vaut null et le contrôle correspondant le signale.

const m1 = (re, t, g = 1) => { const m = re.exec(t); return m ? m[g] : null; };
const num = v => (v === null || v === undefined ? null : Number(v));

function fuelLine(label, t) {
  const m = new RegExp(label + "[^:\\n]*:\\s+(\\d+:\\d\\d)?\\s*(\\d+)").exec(t);
  return m ? Number(m[2]) : null;
}
function fuelTime(label, t) {
  const m = new RegExp(label + "[^:\\n]*:\\s+(\\d+):(\\d\\d)\\s+\\d+").exec(t);
  return m ? +m[1] * 60 + +m[2] : null;
}
function weight(label, t) {
  const m = new RegExp("\\b" + label + "\\s*:\\s*(\\d+)\\s*<\\s*(\\d+)").exec(t);
  return m ? { plan: Number(m[1]), max: Number(m[2]) } : null;
}

import { isNight, civilTwilight } from "./solar.js";

export function parsePPS(pages) {
  const t = pages.join("\n\f\n");
  const d = {};
  let m = /FROM\s+(\w{4})\/[^\n]*?\s+TO\s+(\w{4})\/[^\n]*?DOF\s+(\d{2})(\d{2})(\d{2})/.exec(t);
  if (!m || !/OPERATIONAL FLIGHT PLAN/.test(t)) throw new Error("Ce PDF n'est pas un dossier PPS Jetfly (OFP introuvable).");
  d.dep = m[1]; d.dest = m[2];
  d.dof = { d: m[3], m: m[4], y: "20" + m[5] };
  d.date = `${m[3]}/${m[4]}/20${m[5]}`;
  d.callsign = m1(/Page\s+1\s+\w{4}-\w{4}\s+(\w+)/, t);
  d.ppsId = m1(/for flight (\w+)-\w{4}-\w{4}/, t);
  d.regOfp = m1(/\bREG\s+(\w+)/, t);
  d.reg = m1(/REGISTRATION\s+([A-Z0-9]{1,2}-[A-Z0-9]+)/, t);
  d.type = m1(/\bTYP\s+(\w+)/, t);
  d.eobt = m1(/EOBT\s+(\d\d:\d\d)/, t);
  d.dur = m1(/DUR\s+(\d+:\d\d)/, t);
  d.alt1 = m1(/ALTERNATE 1\s+(\w{4})\//, t);
  d.alt2 = m1(/ALTERNATE 2\s+(\w{4})\//, t);
  d.crzFl = num(m1(/Init CRZ FL:\s*(\d+)/, t));
  d.flightType = m1(/F ?L ?I ?G ?H ?T ?T ?Y ?P ?E\s*\n\s*([A-Za-z]+)/, t);
  // Plan de vol ATC (champ 15 = route, champ 16 = dégagements)
  m = /\(FPL-(\w+)-(\w+)\s*\n-[^\n]+\n-(\w{4})(\d{4})\s*\n-([\s\S]+?)\n-(\w{4})(\d{4})([^\n]*)\n-([\s\S]*?)\)/.exec(t);
  if (m) {
    d.fpl = { callsign: m[1], rulesType: m[2], adep: m[3], eobt: m[4], route: m[5].replace(/\s+/g, " ").trim(), ades: m[6], eet: m[7],
      altns: m[8].trim().split(/\s+/).filter(Boolean), f18: m[9].replace(/\s+/g, " ").trim() };
    d.fpl.levels = [...d.fpl.route.matchAll(/[NKM]\d{3,4}(F|A)(\d{3})/g)].map(x => x[1] === "F" ? Number(x[2]) : Number(x[2]) / 10);
    d.fpl.talt = m1(/TALT\/(\w{4})/, d.fpl.f18);
  } else d.fpl = null;
  // Carburant
  d.taxi = fuelLine("Taxi Fuel\\s", t);
  d.trip = fuelLine("Trip " + d.dep + "-" + d.dest, t);
  d.cont = fuelLine("Contingency", t);
  d.altn1Fuel = fuelLine("Altern\\. 1", t);
  d.altn2Fuel = fuelLine("Altern\\. 2", t);
  d.altn1Min = fuelTime("Altern\\. 1", t); d.altn2Min = fuelTime("Altern\\. 2", t);
  d.finalRes = fuelLine("Final Reserve", t);
  d.finalResMin = fuelTime("Final Reserve", t);
  d.add = fuelLine("Add\\. Fuel", t);
  d.extra = fuelLine("Extra Fuel", t);
  d.minReq = fuelLine("Min\\. Required", t);
  d.planRamp = fuelLine("Plan Ramp", t);
  d.blockFuel = num(m1(/Block fuel:\s*(\d+)/, t));
  d.miniFuel = num(m1(/Mini fuel:\s*(\d+)/, t));
  // Masses
  d.tow = num(m1(/Plan TOW:\s*(\d+)/, t));
  d.ldw = num(m1(/Plan LDW:\s*(\d+)/, t));
  d.w = { ZFW: weight("ZFW", t), RW: weight("RW", t), TOW: weight("TOW", t), LDW: weight("LDW", t) };
  // Passagers
  m = /Distribution\(M\/F\/C\/I\):\s*\n?\s*(\d+)\/\s*(\d+)\/\s*(\d+)\/\s*(\d+)/.exec(t);
  d.pax = m ? { m: +m[1], f: +m[2], c: +m[3], i: +m[4] } : null;
  d.paxTotal = num(m1(/PAX\/averg WT:\s*(\d+)/, t));
  d.paxLoad = num(m1(/PAX load\s*:\s*(\d+)/, t));
  d.cargoLoad = num(m1(/CARGO load\s*:\s*(\d+)/, t));
  // Messages importants de l'OFP (colonne de droite de la page 1)
  const p1 = (pages.find(pg => /OPERATIONAL FLIGHT PLAN/.test(pg)) || "").split("\n");
  d.importantMsgs = [];
  for (const line of p1.slice(0, 12)) {
    const mm = /(?:ARR\s+_+|DUR\s+\d+:\d\d|Burn\s+_+lb|Bloc\s+_+:_+)\s{2,}(.+)$/.exec(line);
    if (mm && mm[1].trim() && !/^_+$/.test(mm[1].trim()) && !/CREW NOTES/.test(mm[1])) d.importantMsgs.push(mm[1].trim());
  }
  d.reqDivIcao = m1(/Required to div (\w{4})/, t);
  // carburant de dégagement retenu : celui du terrain de « Required to div » (sinon le plus élevé)
  d.altFuelUsed = d.reqDivIcao && d.reqDivIcao === d.alt2 ? d.altn2Fuel : d.reqDivIcao && d.reqDivIcao === d.alt1 ? d.altn1Fuel
    : Math.max(...[d.altn1Fuel, d.altn2Fuel].filter(Number.isFinite));
  if (!Number.isFinite(d.altFuelUsed)) d.altFuelUsed = null;
  d.firstPoint = d.fpl ? firstRoutePoint(d.fpl.route) : null;
  d.lastPoint = d.fpl ? lastRoutePoint(d.fpl.route) : null;
  d.refuelEuLb = num(m1(/ReFuelEU\s*=\s*(\d+)\s*lb/, t));
  { const w = /Wind comp:\s*(\d+)\s*KTS?\s*(HEAD|TAIL)/i.exec(t); d.windComp = w ? { kt: +w[1], head: /HEAD/i.test(w[2]) } : null; }
  d.handlers = {};
  for (const h of (d.fpl?.f18 || "").matchAll(/HANDLED BY ([A-Z0-9][A-Z0-9 &.-]*?) ([A-Z]{4})\b/g)) d.handlers[h[2]] = h[1].trim();
  // Catégories de terrain (PIC check-list)
  d.cat = {};
  for (const [k, re] of [["dep", /Departure\s+(\w{4})\s+CAT\s+([ABC])/], ["dest", /Arrival\s+(\w{4})\s+CAT\s+([ABC])/],
    ["alt1", /Alt 1\s+(\w{4})\s+CAT\s+([ABC])/], ["alt2", /Alt 2\s+(\w{4})\s+CAT\s+([ABC])/]]) {
    m = re.exec(t); if (m) d.cat[k] = { icao: m[1], cat: m[2] };
  }
  // SET-IMC
  const si = /SPA\.SET-IMC Risk Analysis\s+(\w{4})\s+\S+\s+(\w{4})\s+\(([^)]*)\)\s+in\s+(\w+)\s+as\s+(\w+)/.exec(t);
  d.setImc = si ? { dep: si[1], dest: si[2], date: si[3], reg: si[4], callsign: si[5],
    level: num(m1(/SPA\.SET-IMC[\s\S]*?Route\s*\n\s*[NKM]\d{3,4}F(\d{3})/, t)),
    diversions: (m1(/Enroute Diversions\s*\n\s*([A-Z0-9 ]+)/, t) || "").trim().split(/\s+/).filter(Boolean) } : null;
  d.setopsFl = num(m1(/Single Engine OPS[\s\S]{0,300}?FL\s*(\d+)/, t));
  return d;
}

// Premier point de la route FPL (on saute vitesse/niveau, DCT, SID, voies aériennes)
// dernier point significatif de la route du plan de vol (avant la STAR / la destination)
export function lastRoutePoint(route) {
  for (const tok of (route || "").split(" ").reverse()) {
    const w = tok.split("/")[0];
    if (!w || /^[NKM]\d{3,4}[FAS]\d{3,4}$/.test(tok) || /^(DCT|IFR|VFR|STAR)$/.test(w)) continue;
    if (/^[A-Z]{2,5}\d[A-Z]$/.test(w)) continue;            // désignation de STAR (ex. BANKO1A)
    if (/^[A-Z]{1,2}\d{1,4}$/.test(w)) continue;             // voie aérienne (ex. L50, Q63)
    return w;
  }
  return null;
}
export function firstRoutePoint(route) {
  for (const tok of (route || "").split(" ")) {
    const w = tok.split("/")[0];
    if (!w || /^[NKM]\d{3,4}[FAS]\d{3,4}$/.test(tok) || /^(DCT|IFR|VFR|SID)$/.test(w)) continue;
    if (/^[A-Z]{2,5}\d[A-Z]$/.test(w)) continue;            // désignation de SID (ex. OST8C)
    if (/^[A-Z]{1,2}\d{1,4}$/.test(w)) continue;             // voie aérienne (ex. L615)
    return w;
  }
  return null;
}

// g = flight card Guru2 de ce vol (ou null). Guru recalcule avec le carburant réel :
// FOB = ATOM + taxi − ZFW ; carburant à l'atterrissage = LM (destination) − ZFW.
export function computePPS(d, g = null) {
  const c = {};
  const zfw = d.w?.ZFW?.plan ?? null;
  const atom = g?.pages?.takeoff?.atom ?? null, lm = g?.pages?.landing?.lm ?? null;
  if (g && [atom, zfw, d.taxi].every(Number.isFinite)) { c.fob = atom + d.taxi - zfw; c.fobSrc = "Guru2"; }
  else { c.fob = d.blockFuel; c.fobSrc = "OFP"; }
  const ok = [d.blockFuel, d.taxi, d.trip, d.altFuelUsed, d.finalRes].every(v => Number.isFinite(v));
  if (ok) {
    c.fuelAtLdg = g && [lm, zfw].every(Number.isFinite) ? lm - zfw : d.blockFuel - d.taxi - d.trip;
    c.reqDivert = d.altFuelUsed + d.finalRes;           // convention retenue : ALT (terrain de « Required to div ») + FR
    c.reqDivIcao = d.reqDivIcao || (d.altFuelUsed === d.altn2Fuel ? d.alt2 : d.alt1);
    c.extraHoldFuel = c.fuelAtLdg - c.reqDivert;
    c.extraHoldMin = c.extraHoldFuel > 0 ? Math.floor(c.extraHoldFuel * 60 / 400) : 0; // arrondi inférieur
  }
  return c;
}

export function parseGuru(raws) {
  const g = { pages: {} };
  const first = raws[0] || "";
  if (!/Guru2/.test(raws.join("\n"))) throw new Error("Ce PDF n'est pas une flight card Guru2.");
  g.flightId = m1(/^(\w+)/, first);
  g.tail = m1(/\nTail\n([A-Z0-9-]+)/, first);
  g.acType = m1(/\nAircraft Type\n([^\n]+)/, first);
  g.dep = m1(/\nDeparture\n(\w{4})/, first);
  g.dest = m1(/\nDestination\n(\w{4})/, first);
  for (const r of raws) {
    const airport = m1(/\n([A-Z0-9]{4}) \/ [A-Z0-9]{3}\n/, r);
    const icing = m1(/Icing conditions\n(YES|NO)/, r);
    if (/\nTakeoff\n/.test(r)) {
      g.pages.takeoff = { airport, icing, rwy: m1(/\nTakeoff\n(\w+)/, r), flaps: num(m1(/\nFlaps\n(\d+)/, r)),
        vr: num(m1(/\nVR\n(\d+)/, r)), tora: num(m1(/\nTORA\n(\d+) m/, r)), torque: m1(/\nTorque\n([\d.]+) psi/, r), todr: num(m1(/\nTODR\n(\d+) m/, r)),
        atom: num(m1(/\nATOM\n(\d+) lb/, r)), toda: num(m1(/\nTODA\n(\d+) m/, r)), asda: num(m1(/\nASDA\n(\d+) m/, r)), slope: m1(/\nSlope\n(-?[\d.]+)/, r), vy: num(m1(/\nVy\n(\d+)/, r)), wind: m1(/Wind\s*\n?\s*([0-9VRB]{3}\/\d+)\s*kt/, r), oat: num(m1(/OAT\s*\n?\s*(-?\d+) ?°C/, r)), qnh: num(m1(/QNH\s*\n?\s*(\d{3,4}) ?hPa/, r)), elev: num(m1(/AD elev\s*\n?\s*(-?\d+) ft/i, r)) };
    }
    // une page peut contenir plusieurs blocs (ex. 2 « Dispatch Alternate ») : on découpe par titre
    for (const [k, title] of [["landing", "Dispatch Landing"], ["alternate", "Dispatch Alternate"], ["reland", "Reland"]]) {
      const parts = r.split(new RegExp("\\n(?=" + title + "\\n)")).slice(1);
      for (const b of parts) {
        const pg = { airport: m1(/\n([A-Z0-9]{4}) \/ [A-Z0-9]{3}\n/, b), icing: m1(/Icing conditions\n(YES|NO)/, b), rwy: m1(new RegExp(title + "\\n(\\w+)"), b), flaps: num(m1(/\nLand Flaps\n(\d+)/, b)),
          vapp: num(m1(/\nVapp\n(\d+)/, b)), lda: num(m1(/\nLDA\n(\d+) m/, b)), ldr: num(m1(/\nLDR\n(\d+) m/, b)), lm: num(m1(/\n(?:LM|ALM)\n(\d+) lb/, b)),
          wind: m1(/\nWind\n?\s*([0-9VRB]{3}\/\d+) ?kt/, b) || m1(/Wind ([0-9VRB]{3}\/\d+) kt/, b),
          oat: num(m1(/OAT\s*\n?\s*(-?\d+) ?°C/, b)), qnh: num(m1(/QNH\s*\n?\s*(\d{3,4}) ?hPa/, b)), elev: num(m1(/AD elev\s*\n?\s*(-?\d+) ft/i, b)), rwyCond: m1(/\nRunway\n?\s*([A-Z0-9 -]+?)\n/, b),
          ld: num(m1(/\nLD\n(\d+) m/, b)), maxPct: num(m1(/using max (\d+)% of LDA/, b)) };   // LD : distance brute ; facteur OPReg (max % de la LDA)
        if (k === "alternate") (g.pages.alternates ||= []).push(pg); else if (!g.pages[k]) g.pages[k] = pg;
      }
    }
  }
  g.pages.alternate = g.pages.alternates?.[0] || null;
  return g;
}

// Vent : composantes pour une piste (cap vrai OurAirports si la désignation existe, sinon désignation × 10)
const CROSS_LIMIT = { 0: 30, 15: 25, 30: 20, 40: 15 };          // OM-B 1.11 (vent moyen établi)
export function rwyHeading(AIRPORTS, icao, rwy) {
  const ap = AIRPORTS?.[icao];
  for (const r of ap?.r || []) {
    if (r[6] === null || r[6] === undefined) continue;
    const src = r[7]?.src ? "QFU vrai " + RWY_SRC[r[7].src] : "cap vrai OurAirports";
    if (r[0] === rwy) return { hdg: r[6], src };
    if (r[1] === rwy) return { hdg: r[7]?.he ?? (r[6] + 180) % 360, src };
  }
  const n = parseInt(rwy, 10);
  return Number.isFinite(n) ? { hdg: (n * 10) % 360, src: "désignation de piste" } : null;
}
export function windComp(wind, hdg) {
  const m = /^(\d{3}|VRB)\/(\d+)$/.exec(wind || ""); if (!m || hdg === null) return null;
  const spd = +m[2];
  if (m[1] === "VRB") return { vrb: true, spd, head: null, cross: null, side: null };
  const a = ((+m[1] - hdg + 540) % 360 - 180) * Math.PI / 180;
  return { vrb: false, spd, head: Math.round(spd * Math.cos(a) * 10) / 10, cross: Math.round(Math.abs(spd * Math.sin(a)) * 10) / 10, side: Math.sin(a) > 0 ? "droite" : Math.sin(a) < 0 ? "gauche" : "axe" };
}
export function distNm(a, b) {
  const R = 3440.065, r = x => x * Math.PI / 180;
  const dl = r(b.lat - a.lat), dn = r(b.lon - a.lon);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Analyse SET-IMC : celle du dossier, sinon la saisie manuelle de la pilote
export function setImcOf(d, opts = {}) {
  if (d.setImc) return d.setImc;
  const m = opts.setImcManual;
  return m && (m.fl || m.div?.length) ? { manual: true, ocr: !!m.ocr, level: m.fl ?? null, diversions: m.div || [] } : null;
}

// Contrôles : status = "ok" | "alerte" | "manuel" ; chaque ligne dit ce qui a été comparé
export function runChecks(d, c, g, opts = {}) {
  const L = [];
  const add = (group, label, status, detail) => L.push({ group, label, status, detail });
  const eq = (a, b) => a !== null && b !== null && a === b;
  const G1 = "Cohérence du dossier";
  const fuelSum = [d.taxi, d.trip, d.cont, d.altFuelUsed, d.finalRes, d.add, d.extra];
  if (fuelSum.every(Number.isFinite)) {
    const s = fuelSum.reduce((a, b) => a + b, 0);
    add(G1, "Somme des postes carburant = Min. Required", s === d.minReq ? "ok" : "alerte",
      `${s} lb / ${d.minReq} lb (dégagement compté : ${d.reqDivIcao || "le plus élevé"} ${d.altFuelUsed} lb${d.alt2 ? ", un seul dégagement est compté quand il y en a deux" : ""})`);
  } else add(G1, "Somme des postes carburant", "alerte", "Un poste carburant n'a pas été lu");
  add(G1, "Plan Ramp = Block fuel", eq(d.planRamp, d.blockFuel) ? "ok" : "alerte", `${d.planRamp} / ${d.blockFuel} lb`);
  add(G1, "Block fuel ≥ Min. Required", d.blockFuel >= d.minReq ? "ok" : "alerte", `${d.blockFuel} / ${d.minReq} lb`);
  if (c.fobSrc === "Guru2") add(G1, "FOB recalculé par Guru2 ≥ Min. Required", c.fob >= d.minReq ? "ok" : "alerte",
    `${c.fob} lb (ATOM ${g.pages.takeoff.atom} + taxi ${d.taxi} − ZFW ${d.w.ZFW.plan}) / mini ${d.minReq} lb ; OFP : ${d.blockFuel} lb`);
  add(G1, "TOW = RW − taxi", eq(d.tow, d.w.RW?.plan - d.taxi) ? "ok" : "alerte", `${d.tow} / ${d.w.RW?.plan} − ${d.taxi}`);
  add(G1, "LW = TOW − trip", eq(d.ldw, d.tow - d.trip) ? "ok" : "alerte", `${d.ldw} / ${d.tow} − ${d.trip}`);
  if (d.pax) add(G1, "PAX = M + F + C + I", eq(d.paxTotal, d.pax.m + d.pax.f + d.pax.c + d.pax.i) ? "ok" : "alerte",
    `${d.paxTotal} / ${d.pax.m}+${d.pax.f}+${d.pax.c}+${d.pax.i}`);
  add(G1, "Immatriculation OFP = General Declaration", d.reg && d.reg.replace("-", "") === d.regOfp ? "ok" : (d.reg ? "alerte" : "manuel"),
    d.reg ? `${d.regOfp} / ${d.reg}` : "General Declaration absente du dossier");
  if (d.fpl) {
    add(G1, "Plan de vol ATC = OFP (indicatif, départ, destination)",
      d.fpl.callsign === d.callsign && d.fpl.adep === d.dep && d.fpl.ades === d.dest ? "ok" : "alerte",
      `${d.fpl.callsign} ${d.fpl.adep}→${d.fpl.ades} / ${d.callsign} ${d.dep}→${d.dest}`);
    add(G1, "Dégagement 1 OFP déposé dans le plan de vol", d.fpl.altns.includes(d.alt1) ? "ok" : "alerte",
      `OFP ${d.alt1 || "—"} / FPL ${d.fpl.altns.join(" ") || "—"}`);
  } else add(G1, "Plan de vol ATC", "manuel", "Plan de vol ATC introuvable dans le dossier");

  const G2 = "Masses";
  for (const [k, lab] of [["TOW", "Masse au décollage ≤ max"], ["LDW", "Masse à l'atterrissage ≤ max"], ["ZFW", "Masse sans carburant ≤ max"], ["RW", "Masse au roulage ≤ max"]]) {
    const w = d.w[k];
    add(G2, lab, w ? (w.plan <= w.max ? "ok" : "alerte") : "alerte", w ? `${w.plan} lb / max ${w.max} lb (marge ${w.max - w.plan} lb)` : "Non lu dans l'OFP");
  }

  const G3 = "SET-IMC";
  const si = setImcOf(d, opts);
  add(G3, "Analyse SET-IMC présente dans le dossier", si ? (si.manual ? "manuel" : "ok") : "manuel",
    si ? (si.manual ? `${si.ocr ? "Lu sur la carte SETOPS par lecture optique, à vérifier" : "Saisie manuelle (page non lisible en texte)"} : ${si.level !== null ? "FL" + String(si.level).padStart(3, "0") : "FL n/d"}, ${si.diversions.join(" ") || "aucun terrain saisi"}` : `${si.dep}→${si.dest}, ${si.date}`)
      : "Page « EASA SPA.SET-IMC Risk Analysis » non lisible en texte (souvent une page dessinée en fin de dossier) : la vérifier et saisir FL et terrains dans la note sheet");
  if (si && !si.manual) {
    add(G3, "Analyse SET-IMC faite pour ce vol", d.setImc.dep === d.dep && d.setImc.dest === d.dest && d.setImc.reg === d.regOfp && d.setImc.callsign === d.callsign ? "ok" : "alerte",
      `${d.setImc.reg} ${d.setImc.callsign} ${d.setImc.dep}→${d.setImc.dest} / ${d.regOfp} ${d.callsign} ${d.dep}→${d.dest}`);
    add(G3, "Terrains de déroutement listés", d.setImc.diversions.length ? "ok" : "alerte", d.setImc.diversions.join(" ") || "Aucun");
  }
  const lvl = d.setopsFl ?? si?.level ?? null;
  const fplMax = d.fpl?.levels?.length ? Math.max(...d.fpl.levels) : null;
  if (lvl !== null && d.crzFl !== null) {
    add(G3, "FL de croisière ≥ FL de l'analyse SET-IMC", d.crzFl >= lvl ? "ok" : "alerte", `CRZ FL${String(d.crzFl).padStart(3, "0")} / SET-IMC FL${String(lvl).padStart(3, "0")}`);
  } else add(G3, "FL de croisière vs SET-IMC", "manuel", "Niveau SET-IMC non lu : à vérifier sur l'analyse SET-IMC");
  if (fplMax !== null && d.crzFl !== null) add(G3, "FL du plan de vol = FL de croisière OFP", fplMax === d.crzFl ? "ok" : "alerte", `FPL max FL${String(fplMax).padStart(3, "0")} / OFP FL${String(d.crzFl).padStart(3, "0")}`);
  if (si?.level != null && d.setopsFl != null) add(G3, "Même FL sur la carte et dans l'analyse SET-IMC", si.level === d.setopsFl ? "ok" : "alerte", `carte FL${d.setopsFl} / analyse FL${si.level}`);

  // SET-IMC : niveau par défaut FL190 (OM-A 8.1.13.4) et durée de risque (8.1.13.4 : 15 min)
  if (si?.level != null && d.crzFl != null && d.crzFl >= 190) {
    if (si.level <= 190) add(G3, "Niveau de l'analyse SET-IMC (FL190 par défaut si croisière ≥ FL190)", "ok", `Analyse FL${si.level}, croisière FL${d.crzFl} (OM-A 8.1.13.4)`);
    else { const ment = d.importantMsgs.some(s => /SET|IMC|FL\s?\d{3}|LEVEL/i.test(s));
      add(G3, "Analyse SET-IMC au-dessus de FL190 : mention dans les messages importants de l'OFP", ment ? "manuel" : "alerte",
        `Analyse FL${si.level}. Messages importants : ${d.importantMsgs.join(" | ") || "aucun"} (OM-A 8.1.13.4 : un niveau plus haut que FL190 doit y être indiqué)`); }
  }
  if (opts.x?.riskMin != null) add(G3, "Durée totale de risque ≤ 15 min", opts.x.riskMin <= 15 ? "ok" : "manuel",
    `Total Risk Time ${opts.x.riskTxt}${opts.x.riskMin > 15 ? " : au-delà de 15 min, l'évaluation du risque cumulé de l'analyse doit le couvrir (OM-A 8.1.13.4)" : ""}`);

  // Carburant : règles OM-A 8.1.7.2
  const GF = "Carburant (OM-A 8.1.7)";
  if (d.taxi !== null) add(GF, "Taxi = 50 lb (PC-12)", d.taxi === 50 ? "ok" : "manuel", `${d.taxi} lb${d.taxi > 50 ? " : supérieur au standard, vérifier la raison" : ""}`);
  if ([d.cont, d.trip, d.finalRes].every(Number.isFinite)) {
    const c5 = Math.ceil(d.trip * 0.05), h5 = Math.ceil(d.finalRes / 6), need = Math.max(c5, h5);
    add(GF, "Contingency ≥ le plus grand de 5 % du trip et 5 min d'attente", d.cont >= need ? "ok" : "alerte",
      `${d.cont} lb / requis ${need} lb (5 % trip = ${c5} lb ; 5 min d'attente = réserve finale ÷ 6 = ${h5} lb)`);
  }
  if (d.finalResMin !== null) add(GF, "Réserve finale = 30 min", d.finalResMin === 30 ? "ok" : "alerte", `${Math.floor(d.finalResMin / 60)}:${String(d.finalResMin % 60).padStart(2, "0")} pour ${d.finalRes} lb`);

  // Masses passagers et bagages (OM-A 8.1.8.3 : masses PPS 199 / 159 / 77 lb, bagage 33 lb)
  const GM = "Masses";
  if (d.pax && Number.isFinite(d.paxLoad)) {
    const seated = d.pax.m + d.pax.f + d.pax.c;
    if (!seated) add(GM, "Masses standard PPS (passagers et bagages)", "ok", "Aucun passager");
    else {
      const std = 199 * d.pax.m + 159 * d.pax.f + 77 * d.pax.c;
      add(GM, "Passagers aux masses standard PPS (199 / 159 / 77 lb)", d.paxLoad === std ? "ok" : "manuel",
        d.paxLoad === std ? `PAX load ${d.paxLoad} lb = masses standard` : `PAX load ${d.paxLoad} lb / standard ${std} lb (écart ${d.paxLoad - std} lb) : masses réelles ou déclarées`);
      if (Number.isFinite(d.cargoLoad)) { const sb = 33 * seated;
        add(GM, "Bagages au standard (33 lb par passager)", d.cargoLoad === sb ? "ok" : "manuel",
          d.cargoLoad === sb ? `CARGO load ${d.cargoLoad} lb = ${seated} × 33 lb` : `CARGO load ${d.cargoLoad} lb / standard ${sb} lb (${seated} × 33 lb) : masses déclarées ou pesées`); }
    }
  }

  const G4 = "Dégagements (météo)";
  const AP = opts.airports || {};
  if (d.fpl?.talt) {
    const a = AP[d.dep], b = AP[d.fpl.talt];
    if (a && b) { const nm = Math.round(distNm(a, b));
      add(G4, "Dégagement au décollage à moins de 115 NM (PC-12)", nm <= 115 ? "ok" : "alerte", `${d.dep} → ${d.fpl.talt} : ${nm} NM (orthodromie, coordonnées OurAirports) ; OM-A 8.1.3.10.2`);
    } else add(G4, "Dégagement au décollage à moins de 115 NM (PC-12)", "manuel", `${d.fpl.talt} absent de la base de terrains : distance à vérifier`);
    add(G4, "Dégagement au décollage déposé en TALT/ (case 18)", "ok", `TALT/${d.fpl.talt}`);
  }
  add(G4, "Dégagement au décollage si le départ n'est pas accessible", "manuel",
    `Dossier : ${d.fpl?.talt ? "TALT " + d.fpl.talt : "aucun dégagement au décollage"}. Requis si la météo du départ est sous les minima d'atterrissage ou si le retour est impossible ; à moins de 115 NM (OM-A 8.1.3.10.2). Accessibilité météo : version suivante.`);
  const nAlt = [d.alt1, d.alt2].filter(Boolean).length;
  const wd = opts.x?.wxDoc?.[d.dest];
  if (opts.x?.wxDoc && (!wd || (!wd.metar.length && !wd.taf.length)))
    add(G4, "Pas d'information météo à destination : 2 dégagements requis", nAlt >= 2 ? "ok" : "alerte",
      `Aucun METAR ni TAF de ${d.dest} dans le dossier ; ${nAlt} dégagement(s) (${[d.alt1, d.alt2].filter(Boolean).join(", ") || "aucun"}) ; OM-A 8.1.3.10.3`);
  add(G4, "2 dégagements à destination si la destination n'est pas accessible", "manuel",
    `Dossier : ${nAlt} dégagement(s) (${[d.alt1, d.alt2].filter(Boolean).join(", ") || "aucun"}). Requis si la météo de destination (ETA ±1 h) est sous les minima ou sans information météo (OM-A 8.1.3.10.3). Accessibilité météo : version suivante.`);

  if (opts.refuel) {
    const pts = [["départ", d.dep], ["destination", d.dest], ["dégagement 1", d.alt1], ["dégagement 2", d.alt2], ["dégagement décollage", d.fpl?.talt]]
      .filter(([, a]) => a && opts.refuel.has(a));
    add("Carburant UE", "Terrains de la liste ReFuelEU Aviation", pts.length ? "manuel" : "ok",
      (pts.length ? pts.map(([k, a]) => `${a} (${k})`).join(", ") + " : « EU » en exposant sur la note sheet. " : "Aucun terrain du vol dans la liste. ") + opts.refuelSource);
  }
  if (g) {
    const G5 = "Flight card Guru2";
    const gReg = (g.tail || "").replace("-", "");
    add(G5, "Même avion", gReg === d.regOfp ? "ok" : "alerte", `Guru ${g.tail} / dossier ${d.reg || d.regOfp}`);
    add(G5, "Même vol", g.flightId === d.ppsId ? "ok" : "alerte", `Guru ${g.flightId} / dossier ${d.ppsId}`);
    const to = g.pages.takeoff, ld = g.pages.landing;
    const als = g.pages.alternates || [];
    if (to) {
      add(G5, "Décollage calculé au départ", to.airport === d.dep ? "ok" : "alerte", `Guru ${to.airport} / dossier ${d.dep}`);
      add(G5, "Masse Guru au décollage ≥ TOW prévue", to.atom >= d.tow ? "ok" : "alerte", `ATOM ${to.atom} / TOW ${d.tow} lb`);
      if (to.tora !== null && to.todr !== null) add(G5, "TEM perfo limitative au décollage (TORA − TODR < 40 m)", to.tora - to.todr < 40 ? "manuel" : "ok", `TORA ${to.tora} m − TODR ${to.todr} m = ${to.tora - to.todr} m`);
    } else add(G5, "Page Takeoff", "alerte", "Absente de la flight card");
    if (ld) {
      add(G5, "Atterrissage calculé à destination", ld.airport === d.dest ? "ok" : "alerte", `Guru ${ld.airport} / dossier ${d.dest}`);
      add(G5, "Masse Guru à l'atterrissage ≥ LW prévue", ld.lm >= d.ldw ? "ok" : "alerte", `LM ${ld.lm} / LW ${d.ldw} lb`);
      if (ld.lda !== null && ld.ldr !== null) add(G5, "TEM perfo limitative à l'atterrissage (LDA − LDR < 40 m)", ld.lda - ld.ldr < 40 ? "manuel" : "ok", `LDA ${ld.lda} m − LDR ${ld.ldr} m = ${ld.lda - ld.ldr} m`);
    } else add(G5, "Page Dispatch Landing", "alerte", "Absente de la flight card");
    for (const al of als) {
      if (al.lda !== null && al.ldr !== null) add(G5, `TEM perfo limitative au dégagement ${al.airport} (LDA − LDR < 40 m)`, al.lda - al.ldr < 40 ? "manuel" : "ok", `LDA ${al.lda} m − LDR ${al.ldr} m = ${al.lda - al.ldr} m`);
      add(G5, `Dégagement ${al.airport} calculé = dégagement du dossier`, [d.alt1, d.alt2].includes(al.airport) ? "ok" : "alerte", `Guru ${al.airport} / dossier ${[d.alt1, d.alt2].filter(Boolean).join(", ")}`);
      if (al.lm !== null && d.ldw !== null) add(G5, `Masse Guru au dégagement ${al.airport} ≥ LW prévue`, al.lm >= d.ldw ? "ok" : "alerte", `LM ${al.lm} / LW ${d.ldw} lb`);
    }
    // Vent de la carte Guru : TEM au-delà de 15 kt de travers, alerte au-delà de la limite des volets ou 10 kt arrière (OM-B 1.11)
    for (const [lab, pg] of [["décollage", to], ["atterrissage", ld], ...als.map(a => ["dégagement", a])]) {
      if (!pg?.rwy) continue;
      // OM-B 1.5 : largeur de piste ≥ 11 m, altitude-pression ≤ 10 000 ft
      const rw = (AP[pg.airport]?.r || []).find(r => r[0] === pg.rwy || r[1] === pg.rwy);
      if (rw && rw[3]) add(G5, `Largeur de piste ${pg.airport} RWY ${pg.rwy} ≥ 11 m`, rw[3] >= 11 ? "ok" : "alerte", `${rw[3]} m (${RWY_SRC[rw[7]?.src] || "OurAirports, non officiel"}) ; OM-B 1.5`);
      if (pg.elev !== null && pg.elev !== undefined) {
        const pa = pg.qnh ? Math.round(pg.elev + 27 * (1013.25 - pg.qnh)) : null;
        add(G5, `Altitude-pression ${pg.airport} ≤ 10 000 ft`, (pa ?? pg.elev) <= 10000 ? "ok" : "alerte",
          `Altitude ${pg.elev} ft${pa !== null ? `, QNH ${pg.qnh} hPa → environ ${pa} ft (27 ft/hPa)` : ""} ; OM-B 1.5`);
      }
      if (!pg.wind) continue;
      const h = rwyHeading(AP, pg.airport, pg.rwy), w = windComp(pg.wind, h?.hdg ?? null);
      if (!w) continue;
      if (w.vrb) { add(G5, `Vent ${lab} ${pg.airport} RWY ${pg.rwy}`, w.spd > 10 ? "manuel" : "ok", `VRB/${w.spd} kt : composantes non calculables`); continue; }
      const lim = CROSS_LIMIT[pg.flaps] ?? null, tail = w.head < 0 ? -w.head : 0;
      const over = (lim !== null && w.cross > lim) || tail > 10;
      add(G5, `Vent ${lab} ${pg.airport} RWY ${pg.rwy}`, over ? "alerte" : w.cross > 15 ? "tem" : "ok",
        `${pg.wind} kt : travers ${w.cross} kt (de ${w.side}), ${w.head >= 0 ? "face " + w.head : "arrière " + tail} kt ; limites volets ${pg.flaps ?? "?"} : travers ${lim ?? "?"} kt, arrière 10 kt. Seuil TEM 15 kt (limite volets 40). Cap ${h.hdg}° (${h.src}).`);
    }
    for (const a of [d.alt1, d.alt2].filter(Boolean)) if (!als.some(x => x.airport === a)) add(G5, `Dégagement ${a} calculé dans Guru`, "manuel", "Pas de page « Dispatch Alternate » pour ce terrain");
  }
  return L;
}

// La flight card n'est reportée dans la note sheet que si elle est bien celle de ce vol
export function guruAlt(d, g) {          // dégagement reporté sur la note sheet : celui du dégagement 1 du dossier
  const als = g?.pages?.alternates || [];
  return als.find(a => a.airport === d.alt1) || als[0] || null;
}
export function guruMatches(d, g) {
  return !!g && (g.tail || "").replace("-", "") === d.regOfp && g.flightId === d.ppsId;
}

// sources officielles des pistes (sinon OurAirports)
export const RWY_SRC = { eAIP: "eAIP AD 2.12", DFS: "DFS AIXM", ENAIRE: "AIP ENAIRE", NATS: "UK eAIP" };
export const FF_TAIL = "LX-5BL";
export function foreflightUrl(d) {
  if (!d.fpl) return null;
  const pts = [d.dep];
  for (const tok of d.fpl.route.split(" ")) {
    if (/^[NKM]\d{3,4}[FAS]\d{3,4}$/.test(tok) || tok === "DCT" || tok === "IFR" || tok === "VFR") continue;
    pts.push(tok.split("/")[0]);
  }
  pts.push(d.dest);
  const spd = m1(/[NK](\d{3,4})[FA]/, d.fpl.route);
  const q = [...pts];
  if (spd) q.push(Number(spd) + "kts");
  if (d.crzFl) q.push(d.crzFl * 100 + "ft");
  q.push(FF_TAIL);   // profil avion ForeFlight commun à toute la flotte PC-12 (choix de Lilian)
  if (d.eobt) q.push(`${d.dof.y}${d.dof.m}${d.dof.d}T${d.eobt}:00Z`);
  return "foreflightmobile://maps/search?q=" + q.map(s => /^[A-Za-z0-9:.\-]+$/.test(s) ? s : encodeURIComponent(s)).join("+");
}

// ---------- TEM (données du dossier + base OurAirports + liste ABM) ----------
// Lignes 2 du nav log : distance cumulée (NM) et MORA (centaines de ft) à chaque point
const NAV2 = /^(\S+)\s+(?:(\d{3})\s+)?(\d+)\s+(\S+)\s+(?:[A-Z]\s+)?(?:\d+ft\s+)?(?:\d+\.\d+\s+)?(\d+:\d\d)\s+(\d+)\s/;
export function parseNavlog(pages) {
  const main = [], alt = [], alts = {};
  let inAlt = false, altIcao = null;
  for (const p of pages) {
    if (!/AIRWAY\s+MEA\s+ACC/.test(p)) continue;
    for (const line of p.split("\n")) {
      const a = /^Alternate (\w{4})/.exec(line);
      if (a) { inAlt = true; altIcao = a[1]; alts[altIcao] ||= []; continue; }
      const m = NAV2.exec(line);
      if (m) { const l = { acc: +m[3], id: m[4], mora: +m[6] * 100 }; if (inAlt) { alt.push(l); alts[altIcao].push(l); } else main.push(l); }
    }
  }
  return { main, alt, altIcao, alts };
}
function moraNear(legs, start, near) {      // near(debut, fin) -> le segment touche la zone
  let prev = start, max = null, ids = [];
  for (const l of legs) {
    if (near(prev, l.acc)) { if (max === null || l.mora > max) max = l.mora; ids.push(l.id); }
    prev = l.acc;
  }
  return { max, ids };
}

// fiche « Flight Fuel Regime » du dossier (Jetfly) : régime du plan de vol (N - Commercial, G - …), type de vol
export function parseFuelRegime(flows) {
  const pg = (flows || []).find(t => /Flight Fuel Regime/.test(t)); if (!pg) return null;
  const lines = pg.split("\n").map(l => l.trim());
  const i = lines.findIndex(l => /^F ?P ?L\b/.test(l) && /M ?O ?T/.test(l));
  const row = i >= 0 ? lines[i + 1] || "" : "";
  const m = /^([NSGMX])\s*-\s*(.*?)\s+(YES|NO|Y ES)\s+(YES|NO|Y ES)\s+(YES|NO|Y ES)\s*$/i.exec(row) || /^([NSGMX])\s*-\s*(.+)$/.exec(row);
  const ft = lines.findIndex(l => l.replace(/\s/g, "") === "FLIGHTTYPE");   // titres espacés « F L I G H T T Y P E »
  return { fpl: m ? m[1] : null, reason: m ? m[2].trim() : null, flightType: ft >= 0 ? lines[ft + 1] || null : null, raw: row };
}
// General Declaration : équipage et passagers, date d'expiration des passeports
const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
export function parseGendec(pages) {
  const p = pages.find(t => /GENERAL DECLARATION/.test(t)); if (!p) return null;
  const sec = (a, b) => { const i = p.indexOf(a); if (i < 0) return ""; const j = b.map(x => p.indexOf(x, i + a.length)).filter(k => k > 0); return p.slice(i + a.length, j.length ? Math.min(...j) : p.length); };
  const people = (txt, kind) => {
    const body = txt.replace(/^[^\n]*\n[^\n]*EXPIRATION DATE[^\n]*\n?/, "");
    const starts = [...body.matchAll(/(?:^|\n)\s*(\d{1,2})\s+([A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ' -]+?)\s*,\s*([^,\n]+)/g)];
    return starts.map((m, k) => {
      const seg = body.slice(m.index, k + 1 < starts.length ? starts[k + 1].index : body.length);
      // les lignes précédentes peuvent contenir la fin de la cellule passeport (« GA9545184, ») : on lit la date dans le segment
      const dates = [...seg.matchAll(/\b(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})\b/g)].map(x => Date.UTC(+x[3], MON[x[2].toUpperCase()], +x[1]));
      const role = /\b(PIC|SIC|CC|FA)\b/.exec(seg)?.[1] || null;
      return { kind, n: +m[1], last: m[2].trim(), first: m[3].trim().split(/\s+/)[0], role, exp: dates.length ? dates[dates.length - 1] : null };
    });
  };
  return { crew: people(sec("CREW DETAILS", ["PASSENGER DETAILS"]), "équipage"), pax: people(sec("PASSENGER DETAILS", ["TOTAL CREW", "DECLARATION OF HEALTH"]), "passager") };
}
// Trigrammes équipage (OFP : « CPT MRO » / « FO LBE », ou « Cockpit : MRO / LBE »)
export function parseCrew(all) {
  const cpt = /\bCPT\s+([A-Z]{3})\b/.exec(all)?.[1] || null, fo = /\bFO\s+([A-Z]{3})\b/.exec(all)?.[1] || null;
  const ck = /Cockpit\s*:\s*([A-Z]{3})\s*\/\s*([A-Z]{3})/.exec(all);
  return { cpt: cpt || ck?.[1] || null, fo: fo || ck?.[2] || null };
}
// Table de correction carburant de l'OFP (FL, vent, temps, carburant) : niveaux alternatifs
export function parseFlTable(all) {
  const rows = [], seen = new Set();
  for (const m of all.matchAll(/(?:^|\s)(>)?(\d{3})\s+(-?\d{1,3})\s+(\d{2,3}\.\d)\s+(\d{3,5})\s+(\d{1,3})(<)?(?=\s|$)/g)) {
    const fl = +m[2]; if (fl < 50 || fl > 350 || fl % 10 || seen.has(fl)) continue; seen.add(fl);
    rows.push({ fl, wc: +m[3], min: +m[4], fuel: +m[5], per10: +m[6], plan: !!m[1] });
  }
  return rows.length >= 2 ? rows : [];
}
// Centrage OFP (colonnes : limite avant, centrage prévu, limite arrière) pour TOW, LDW et ZFW
export function parseCg(all) {
  const i = all.indexOf("CG POSITION"); if (i < 0) return null;
  const seg = all.slice(i, i + 2500);
  const tr = [...seg.matchAll(/(\d{3}\.\d)\s+(\d{3}\.\d)\s+(\d{3}\.\d)/g)].map(m => ({ fwd: +m[1], cg: +m[2], aft: +m[3] }));
  const dom = /DOM C\/G\s*:\s*(\d{3}\.\d+)/.exec(seg)?.[1];
  return tr.length >= 1 ? { to: tr[0] || null, ldw: tr[1] || null, zfw: tr[2] || null, dom: dom ? +dom : null } : null;
}
export function parseExtras(pages, raws, flows) {
  const t = pages.join("\n"), r = raws.join("\n"), fl = (flows || raws).join("\n");
  const x = {};
  x.elev = {};
  let m = /\n\s*(\w{4})\s+(-?\d+)ft\s*\n/.exec(t); if (m) x.elev[m[1]] = +m[2];        // départ (1re ligne du nav log)
  m = /DEST\s+(\w{4})\/[^\n]*Elev:\s*(-?\d+)\s*ft/.exec(t); if (m) x.elev[m[1]] = +m[2];
  m = /ALTERNATE 1\s+(\w{4})\/[^\n]*Elev:\s*(-?\d+)\s*ft/.exec(t); if (m) x.elev[m[1]] = +m[2];
  m = /ALTERNATE 2\s+(\w{4})\/[^\n]*Elev:\s*(-?\d+)\s*ft/.exec(t); if (m) x.elev[m[1]] = +m[2];
  x.dogs = [...t.matchAll(/Dog row (\d)\s+(\d+)(?:[ \t]+(\d+))?/g)].map(d => ({ row: d[1], vals: [d[2], d[3]].filter(Boolean).map(Number) }));
  x.gendec = parseGendec(pages); x.crew = parseCrew(t); x.flTable = parseFlTable(t); x.cg = parseCg(t);
  // Page carburant Jetfly : fournisseurs listés au départ et à l'arrivée
  const fr = pages.filter(p => /Flight Fuel Regime|A ?R ?R ?I ?V ?A ?L/.test(p) && /€|S ?U ?P ?P ?L ?I ?E ?R/.test(p)).join("\n");
  if (fr) {
    const iD = fr.search(/D ?E ?P ?A ?R ?T ?U ?R ?E\s*—/), iA = fr.search(/A ?R ?R ?I ?V ?A ?L\s*—/);
    const seg = (a, b) => (a < 0 ? null : fr.slice(a, b > a ? b : undefined));
    const cnt = s => (s === null ? null : (s.match(/€/g) || []).length);
    x.fuel = { dep: cnt(seg(iD, iA)), arr: cnt(seg(iA, -1)) };
  } else x.fuel = null;
  // SIGMET (ordre du flux : texte propre)
  m = /SIGMET\(s\) for ([\s\S]*?)End of WX information/.exec(fl);
  x.sigmets = [];
  if (m) for (const s of m[1].split(/(?=\b\w{4} SIGMET \S+ VALID)/)) {
    const h = /(\w{4}) SIGMET (\S+) VALID\s+(\d{6}\/\d{6})/.exec(s); if (!h) continue;
    // texte du SIGMET sur une ligne (les phénomènes sont souvent coupés en fin de ligne : « SEV\nTURB »)
    const one = s.replace(/\s+/g, " ");
    const ph = [...one.matchAll(/\b((?:SEV|MOD) (?:TURB|ICE(?: \(FZRA\))?|MTW)|(?:EMBD|OBSC|FRQ|SQL|ISOL|OCNL) (?:TSGR|TS|CB|TCU)|HVY (?:DS|SS|GR)|RDOACT CLD|VA ERUPTION|VA CLD|VA|TC [A-Z]+|TC|MT OBSC|SFC (?:WSPD|VIS)|(?:BKN|OVC) CLD)\b/g)].map(p => p[1]);
    const lv = /\b(SFC|FL\d{3}|\d+FT|\d+M)\/((?:FL)?\d{3}|\d+FT|\d+M)\b/.exec(one) || /\b(?:TOP ABV|TOP|ABV) (FL\d{3})\b/.exec(one) || /\b(?:BLW) (FL\d{3})\b/.exec(one);
    const txt = s.replace(/\s+/g, " ").trim();
    const name = (/\b\w{4} ([A-Z' -]+?) (?:FIR|UIR|FIR\/UIR|CTA)\b/.exec(txt) || [])[1] || null;
    const mov = /\bMOV ([NSEW]{1,3}) (\d+) ?(KT|KMH)\b/.exec(txt), stnr = /\bSTNR\b/.test(txt);
    const chg = /\bINTSF\b/.test(txt) ? "s'intensifiant" : /\bWKN\b/.test(txt) ? "en atténuation" : /\bNC\b/.test(txt) ? "sans changement" : null;
    const kind = /\bOBS\b/.test(txt) ? "observé" : /\bFCST\b/.test(txt) ? "prévu" : null;
    x.sigmets.push({ fir: h[1], num: h[2], valid: h[3], phen: [...new Set(ph)], levels: lv ? lv[0] : null, raw: txt, name, kind, chg,
      mov: stnr ? "stationnaire" : mov ? `vers ${mov[1]} à ${mov[2]} ${mov[3] === "KT" ? "kt" : "km/h"}` : null, area: sigArea(txt) });
  }
  // NOTAM des terrains de départ, destination et dégagement : mots-clés TEM
  x.notams = {};
  const KW = /\b(RFFS|FIRE FIGHTING|RESCUE AND FIRE|FUEL|JET ?A-?1|PARACHUT\w*|GLIDING|GLIDER\w*|PJE)\b/;
  const secRe = /\n(Departure|Destination|Alternate) airport (\w{4}) - [^\n]*\n([\s\S]*?)(?=\n(?:Departure|Destination|Alternate|Adequate) airport \w{4} - |\nFIR \w{4} |\nNOTAMs excluded|$)/g;
  const nStart = r.search(/NOTAMs\s+for flight/);
  const nt = nStart >= 0 ? r.slice(nStart) : "";
  for (const s of nt.matchAll(secRe)) {
    const icao = s[2]; const hits = x.notams[icao] || [];
    for (const blk of s[3].split(/\|#\d+\|-+/)) {
      const id = /([A-Z]\d{4}\/\d{2}) NOTAM[NRC]/.exec(blk); const e = /E\)\s*([\s\S]*?)(?:\n[FG]\)|$)/.exec(blk);
      const k = e && KW.exec(e[1]);
      if (id && k) hits.push({ id: id[1], kw: k[1], text: e[1].replace(/\s+/g, " ").trim().slice(0, 160) });
    }
    x.notams[icao] = hits;
  }
  m = /Adequate airport\(s\):\s*([A-Z0-9 ]+)\./.exec(t);
  x.adequate = m ? [...new Set(m[1].trim().split(/\s+/))] : [];
  for (const h of t.matchAll(/Adequate airport\s+(\w{4}) - /g)) if (!x.adequate.includes(h[1])) x.adequate.push(h[1]);
  x.wxRwy = {};
  for (const w of t.matchAll(/(?:Departure|Destination|Alternate|Adequate) airport (\w{4}) - [^\n]*?RWY((?: \d{2}[LRC]?)+)/g)) x.wxRwy[w[1]] = w[2].trim().split(" ");
  x.nav = parseNavlog(pages);
  // METAR / TAF du dossier (pages WX), mis au format standard « METAR OACI ... » / « TAF OACI ... »
  const wi = fl.indexOf("WX for flight"), we = fl.indexOf("End of WX information", wi);
  x.wxDoc = null;
  if (wi >= 0) {
    x.wxDoc = {}; x.wxSearched = m1(/WX search performed (\d{4}-\d\d-\d\d \d\d:\d\d)/, fl.slice(wi, wi + 400));
    let cur = null, rep = null;
    for (const line of fl.slice(wi, we < 0 ? undefined : we).split("\n")) {
      const h = /(?:Departure|Destination|Alternate|Adequate) airport (\w{4}) - /.exec(line) || /^(\w{4}) - .*(?:Departure|Destination|Alternate|Adequate) airport\s*$/.exec(line);
      if (h) { cur = h[1]; x.wxDoc[cur] ||= { metar: [], taf: [] }; rep = null; continue; }
      if (/^SIGMET/.test(line)) { cur = null; continue; }
      if (!cur) continue;
      const r = /^(SA|SP|METAR|SPECI|FT|FC|TAF)\s+((?:AMD |COR )?)(\d{6})Z\s*(.*)$/.exec(line.trim());
      if (r) {
        const typ = /^(FT|FC|TAF)$/.test(r[1]) ? "taf" : "metar", word = typ === "taf" ? "TAF" : (r[1] === "SP" || r[1] === "SPECI" ? "SPECI" : "METAR");
        rep = { type: typ, icao: cur, time: r[3], text: `${word} ${r[2]}${cur} ${r[3]}Z ${r[4]}`.replace(/\s+/g, " ").trim() };
        x.wxDoc[cur][typ].push(rep);
      } else if (rep && !/=\s*$/.test(rep.text)) rep.text += " " + line.trim();
    }
    for (const k in x.wxDoc) for (const t2 of ["metar", "taf"]) x.wxDoc[k][t2].forEach(o => { o.text = o.text.replace(/=\s*$/, ""); });
  }
  // Messages de vol (page « All Messages for flight »)
  x.msgs = [];
  const mi = fl.indexOf("All Messages for flight");
  if (mi >= 0) {
    const me = fl.indexOf("End of Messages information", mi);
    const lines = fl.slice(mi, me < 0 ? mi + 4000 : me).split("\n").slice(2);
    for (let k = 0; k < lines.length; k++) {
      const s = /^\s*Msg Sender:\s*(\S+)\s+Msg Sent:\s*(.+)$/.exec(lines[k]);
      if (s) x.msgs.push({ title: (lines[k - 1] || "").trim(), sender: s[1], sent: s[2].trim(), body: [] });
      else if (x.msgs.length && (k + 1 >= lines.length || !/Msg Sender:/.test(lines[k + 1]))) x.msgs.at(-1).body.push(lines[k].trim());
    }
    x.msgs.forEach(mg => { mg.body = mg.body.filter(Boolean).join(" ").replace(/\s*Flight Messages Page \d+ of \d+.*$/, ""); });
  }
  // SET-IMC : durée totale de risque (si la page est en texte)
  m = /Total Risk Time[\s\S]{0,60}?(\d+)h\s*(\d+)m\s*(\d+)s/.exec(t);
  x.riskMin = m ? +m[1] * 60 + +m[2] + +m[3] / 60 : null; x.riskTxt = m ? `${m[1]}h ${m[2]}m ${m[3]}s` : null;
  // plan de vol accepté : message « ACK » (IFPS / ATC) dans les flight messages ou le dossier
  { const m = (x.msgs || []).find(z => /\bACK\b|ACKNOWLEDGE/i.test(`${z.title} ${z.body}`));
    const fl = m ? null : (flows || []).map(p => /^.{0,80}(-TITLE\s+ACK\b|\bACK\b.{0,60}\b(IFPL|FPL|IFPS)\b).{0,80}$/m.exec(p)).find(Boolean);
    x.fplAck = m ? { src: "message", text: `${m.title} (${m.sender}, ${m.sent})` } : fl ? { src: "dossier", text: fl[0].trim().slice(0, 140) } : null; }
  // FIR traversées : première colonne des lignes du log de navigation (« LIRR 152 2 RMC25 … »)
  { const F = new Set(); const navTxt = (flows || []).join("\n"); const end = navTxt.search(/WX for flight/);
    for (const m of (end > 0 ? navTxt.slice(0, end) : navTxt).matchAll(/^([A-Z]{4}) \d{3} \d+ \S+ \d+ /gm)) F.add(m[1]);
    x.routeFirs = [...F]; }
  // pages graphiques utiles au briefing : coupe verticale, cartes TEMSI / SIGWX, carte SETOPS (SET-IMC)
  const F = flows || raws;
  x.chartPages = { xsec: F.findIndex(p => /VERTICAL CROSS SECTION/i.test(p)), sigwx: F.map((p, k) => /SIGNIFICANT WEATHER/i.test(p) || (p.length < 200 && /Données du .* UTC/.test(p)) ? k : -1).filter(k => k >= 0),
    setops: F.findIndex(p => /Single Engine OPS/i.test(p)) };
  return x;
}

const g2 = x => x?._guru?.pages || null;     // carte Guru2 du vol, attachée par la page
export function temChecks(d, x, AIRPORTS, ABM, nb, FICHES, ABM_INFO = {}, OMC_CAT = {}) {
  const L = [], G = "TEM (préparation)";
  const add = (label, tem, detail, st) => L.push({ group: G, label, status: st || (tem ? "tem" : "ok"), detail });
  const roles = [["départ", d.dep], ["destination", d.dest], ["dégagement 1", d.alt1], ["dégagement 2", d.alt2]].filter(([, a]) => a);
  const rm = new Map(); for (const [k, a] of roles) rm.set(a, rm.has(a) ? rm.get(a) + ", " + k : k);
  const uniq = [...rm.entries()];   // [icao, rôles]
  // Relief : terrain > 2000 ft ou MORA > 5000 ft à moins de 25 NM
  const nav = x.nav, tot = nav.main.length ? nav.main[nav.main.length - 1].acc : null;
  const mora = {};   // par rôle : le même terrain peut être départ et dégagement
  if (nav.main.length) {
    mora["départ"] = moraNear(nav.main, 0, (a) => a < 25);
    mora["destination"] = moraNear(nav.main, 0, (a, b) => b > tot - 25);
  }
  for (const [icao, legs] of Object.entries(nav.alts || {})) {
    if (!legs.length) continue;
    const at = legs[legs.length - 1].acc;
    const role = icao === d.alt1 ? "dégagement 1" : icao === d.alt2 ? "dégagement 2" : null;
    if (role) mora[role] = moraNear(legs, tot, (a, b) => b > at - 25);
  }
  for (const [role, icao] of roles) {
    const el = x.elev[icao] ?? AIRPORTS[icao]?.el ?? null;
    const mo = mora[role];
    const hi = (el !== null && el > 2000) || (mo && mo.max !== null && mo.max > 5000);
    add(`Relief — ${icao} (${role})`, hi,
      `Altitude ${el ?? "n/d"} ft${x.elev[icao] !== undefined ? " (OFP)" : el !== null ? " (OurAirports)" : ""} ; MORA max à moins de 25 NM : ${mo && mo.max !== null ? mo.max + " ft (segments " + mo.ids.join(", ") + ")" : "n/d"}. Seuils : 2000 ft / 5000 ft.`);
  }
  // Longueur de piste (OurAirports, non officiel)
  for (const [icao, role] of uniq) {
    const ap = AIRPORTS[icao];
    if (!ap) { add(`Piste < 1000 m — ${icao} (${role})`, true, "Terrain absent de la base OurAirports : longueur à vérifier dans l'AIP."); continue; }
    const longest = Math.max(...ap.r.map(r => r[2]));
    const short = ap.r.filter(r => r[2] < 1000).map(r => `${r[0]}/${r[1]} ${r[2]} m`);
    add(`Piste < 1000 m — ${icao} (${role})`, longest < 1000,
      `Plus longue piste ${longest} m. ${short.length ? "Pistes de moins de 1000 m : " + short.join(", ") + " (selon la piste en service). " : ""}Source ${RWY_SRC[ap.src] || "OurAirports, non officielle"}${x.wxRwy[icao] ? " ; désignations du dossier : " + x.wxRwy[icao].join(" ") : ""}.`);
  }
  // Catégorie C
  for (const [k, lab] of [["dep", "départ"], ["dest", "destination"], ["alt1", "dégagement 1"], ["alt2", "dégagement 2"]]) {
    const c = d.cat[k]; if (c) add(`Catégorie de terrain — ${c.icao} (${lab})`, c.cat === "C", `CAT ${c.cat} (PIC check-list de l'OFP)`);
  }
  // Airport Briefing Manual
  for (const [icao, role] of uniq) {
    const e = ABM[icao];
    const inf = ABM_INFO[icao], oc = OMC_CAT[icao];
    const pc12 = t => !/\b(PC-?24|FA7X|SF-?50)\b/i.test(t) || /\bPC-?12\b/i.test(t);
    const th = inf ? [inf, ...(inf.more || [])].flatMap(z => z.th || []).filter(pc12) : [];
    const head = inf ? [inf.cat ? `catégorie ${inf.cat}` : null, inf.training === "YES" ? "formation requise" : null, inf.restriction && inf.restriction !== "NO" ? `restriction : ${inf.restriction}` : null, inf.ats ? `ATS ${inf.ats}` : null, inf.rffs ? `RFFS ${inf.rffs}` : null, inf.nearest ? `terrain le plus proche ${inf.nearest}` : null].filter(Boolean).join(", ") : "";
    add(`Terrain de l'ABM — ${icao} (${role})`, !!e, e ? `ABM ${e.join(" ; ")}${head ? " : " + head : ""}.${th.length ? " Menaces : " + [...new Set(th)].join(" • ") : ""}`
      : oc ? `Absent de l'ABM ; OM-C 1.3.2 : catégorie PC-12 ${oc.pc12}, briefing : ${oc.src}` : "Absent de l'ABM (rév. 1.2 du 01/12/2026)");
  }
  // Chiens : OM-B 6.4.3 (au plus 45 kg par chien et par adulte ; 2-3 chiens pour un seul adulte : 35 kg au total ; 4 chiens : 3 adultes minimum)
  const dogVals = x.dogs.flatMap(r => r.vals), dogSum = dogVals.reduce((a, b) => a + b, 0);
  if (dogSum > 0 && d.pax) {
    const adults = d.pax.m + d.pax.f, kg = v => Math.round(v / 2.20462 * 10) / 10;
    const rows = dogVals.filter(v => v > 0);
    // maximum possible selon le nombre d'adultes (tableau OM-B 6.4.3), nombre de chiens inconnu
    const maxKg = adults === 0 ? 0 : adults === 1 ? (rows.length > 1 ? 35 : 45) : adults === 2 ? 90 : adults === 3 ? 135 : 180;
    const over = kg(dogSum) > maxKg || rows.some(v => kg(v) > 45);
    const fmtKg = v => `${v} lb · ${kg(v)} kg`;
    const tbl = { head: ["Rangée chiens (OFP)", "Masse", "Limite OM-B 6.4.3"], rows: [
      ...x.dogs.map(r => [`Dog row ${r.row}`, r.vals.map(fmtKg).join(" / "), r.vals.some(v => kg(v) > 45) ? "⚠ > 45 kg pour un chien" : "≤ 45 kg par chien"]),
      ["Total", fmtKg(dogSum), `${adults} adulte(s) → max ${maxKg} kg${kg(dogSum) > maxKg ? " ⚠ dépassé" : ""}`]],
      note: "Nombre de chiens non indiqué par l'OFP (masses seulement). Table OM-B 6.4.3 : 1 chien 45 kg max ; 1 adulte → 2-3 chiens 35 kg au total, 4 interdits ; 2 adultes → 45 + 35 kg ; 3 adultes → 45 + 45 + 35 kg ; 4 adultes ou plus → 45 kg par chien. Au-delà : vol non commercial (OM-A 8.7.1.2 : 4 chiens max, 35 kg chacun)." };
    L.push({ group: G, label: "Chiens en cabine (OM-B 6.4.3)", status: over ? "alerte" : "manuel", table: tbl,
      detail: `Dog rows : ${x.dogs.map(r => r.row + " = " + r.vals.join("/") + " lb").join(", ")} soit ${kg(dogSum)} kg ; ${adults} adulte(s), maximum possible ${maxKg} kg. Limites : 1 adulte → 1 chien ≤ 45 kg ou 2-3 chiens ≤ 35 kg au total, 4 non autorisés ; 2 adultes → 45 kg par adulte (1 + 2 chiens : 45 + 35 kg), 4 non autorisés ; 3 adultes → jusqu'à 4 chiens (2 chiens d'un même adulte : 35 kg) ; 4 adultes et plus → 1 chien ≤ 45 kg par adulte. Le nombre de chiens par adulte n'est pas dans l'OFP : à vérifier.` });
  }
  // Nuit (EASA : entre la fin du crépuscule civil du soir et le début de celui du matin)
  if (nb?.W) {
    const z = t => (t ? new Date(t).toISOString().slice(11, 16) + "Z" : "—");
    for (const [role, icao, t0] of [["départ (ETD)", d.dep, nb.W.etd], ["destination (ETA)", d.dest, nb.W.eta], ["dégagement 1 (ETA)", d.alt1, nb.W.eta], ["dégagement 2 (ETA)", d.alt2, nb.W.eta]]) {
      const ap = AIRPORTS[icao]; if (!icao) continue;
      if (!ap) { add(`Nuit — ${icao} (${role})`, false, "Coordonnées absentes de la base : non calculé"); continue; }
      const n = isNight(ap.lat, ap.lon, t0), tw = civilTwilight(ap.lat, ap.lon, t0);
      add(`Nuit — ${icao} (${role})`, n, `${z(t0)} ; crépuscule civil : début ${z(tw.dawn)}, fin ${z(tw.dusk)} (soleil à −6°, calcul local)${role.startsWith("dégagement") ? " ; heure d'arrivée au dégagement plus tardive que l'ETA destination" : ""}`);
    }
  }
  // Température froide (OM-A 8.3.3.7 : correction si la température du terrain est à 0 °C ou moins ; limites propres dans l'ABM)
  {
    const temps = {};
    const put = (icao, v, src) => { if (icao && v !== null && v !== undefined && Number.isFinite(v)) (temps[icao] ||= []).push(`${v} °C (${src})`) && (temps[icao].min = Math.min(temps[icao].min ?? 99, v)); };
    for (const [icao, o] of Object.entries(x.wxDoc || {})) { const mt = o.metar.reduce((b, m) => (!b || m.time > b.time ? m : b), null); const tt = mt && / (M?\d{2})\/(M?\d{2}|\/\/) /.exec(mt.text); if (tt) put(icao, +tt[1].replace("M", "-"), "METAR du dossier " + mt.time + "Z"); }
    for (const pg of [g2(x)?.takeoff, g2(x)?.landing, ...(g2(x)?.alternates || [])]) if (pg) put(pg.airport, pg.oat, "Guru2");
    for (const [role, icao] of [["départ", d.dep], ["destination", d.dest], ["dégagement 1", d.alt1], ["dégagement 2", d.alt2]]) {
      const tp = temps[icao]; if (!icao || !tp) continue;
      add(`Température froide — ${icao} (${role})`, tp.min <= 0 || !!ABM[icao], `${tp.join(" ; ")}${tp.min <= 0 ? " : corriger les altitudes publiées (OM-A 8.3.3.7)" : ""}${ABM[icao] ? " ; terrain de l'ABM : limite de température propre possible (ex. LSGS), voir " + ABM[icao].join(", ") : ""}`);
    }
  }
  // État de piste (SNOWTAM : codes RWYCC par tiers ; < 5 = piste contaminée)
  for (const r of (nb?.res || []).filter(r => r.keep && r.n.subj === "SW")) {
    const s = /^\d{8}\s+(\d{2}[LRC]?)\s+(\d)\/(\d)\/(\d)\s+\S+\s+\S+\s+(\S+)/.exec(r.n.e);
    if (!s) { add(`SNOWTAM — ${r.icao} (${r.role})`, true, r.n.e); continue; }
    const rc = Math.min(+s[2], +s[3], +s[4]);
    add(`État de piste ${r.icao} RWY ${s[1]} (${r.role})`, rc < 5, `RWYCC ${s[2]}/${s[3]}/${s[4]}, état ${s[5]} (${r.n.id})${rc < 5 ? " : piste contaminée (la variation RFFS exige RCC 5 ou 6)" : ""}`);
  }
  // Chien à bord
  const dog = x.dogs.some(r => r.vals.some(v => v > 0));
  add("Chien à bord", dog, x.dogs.length ? x.dogs.map(r => `Dog row ${r.row} : ${r.vals.join(" / ")}`).join(" ; ") : "Lignes « Dog row » non lues dans l'OFP");
  // Carburant disponible (page carburant Jetfly)
  if (x.fuel) {
    add(`Fournisseur carburant — ${d.dep} (départ)`, !x.fuel.dep, `${x.fuel.dep ?? 0} fournisseur(s) listé(s) dans la page carburant Jetfly`);
    add(`Fournisseur carburant — ${d.dest} (arrivée)`, !x.fuel.arr, `${x.fuel.arr ?? 0} fournisseur(s) listé(s) dans la page carburant Jetfly`);
  } else add("Fournisseur carburant", true, "Page carburant Jetfly introuvable dans le dossier");
  // SIGMET : seulement ceux valides pendant le vol (EOBT → EOBT + EET)
  const { sg, live, fmt } = sigmetsInFlight(d, x);
  add("SIGMET valide pendant le vol", live.length > 0,
    (live.length ? live.map(fmt).join(" ; ") + ". Position par rapport à la route non calculée." : sg.length ? "Aucun pendant le vol. Hors créneau : " + sg.map(fmt).join(" ; ") : "Aucun SIGMET dans le dossier")
    + ` Créneau du vol : EOBT ${d.eobt}Z + ${d.dur}.`);
  // NOTAM (filtrés par les fenêtres horaires) : RFFS, carburant, parachutisme / vol à voile
  if (nb) {
    const R3 = ["départ", "destination", "dégagement 1", "dégagement 2"];
    for (const [role, icao] of roles) {
      const r = rffsFor(icao, role, nb, FICHES);
      add(`RFFS — ${icao} (${role})`, r.min !== null && r.min <= 1, r.text, r.min === null && r.notams.length ? "manuel" : null);
      const fu = nb.res.filter(z => z.icao === icao && z.role === role && z.keep && z.why === "carburant");
      add(`NOTAM carburant — ${icao} (${role})`, fu.length > 0, fu.length ? fu.map(z => `${z.n.id} ${z.n.e.slice(0, 160)}`).join(" | ") : "Aucun NOTAM carburant valide dans la fenêtre");
      const pj = nb.res.filter(z => z.icao === icao && z.role === role && !z.why.startsWith("hors créneau") && /PARACHUT|GLIDING|GLIDER|\bPJE\b/.test(z.n.e));
      add(`NOTAM parachutisme / vol à voile — ${icao} (${role})`, pj.length > 0, pj.length ? pj.map(z => `${z.n.id} ${z.n.e.slice(0, 160)}`).join(" | ") : "Aucun NOTAM valide dans la fenêtre (AIP/AIC non lus)");
    }
  }
  return L;
}

// Zone d'un SIGMET : polygone (WI), côtés de lignes (E OF LINE…), parallèles/méridiens (N OF N45…), FIR entière
const llp = (la, lo) => { const a = /^([NS])(\d{2})(\d{2})?$/.exec(la), b = /^([EW])(\d{3})(\d{2})?$/.exec(lo); if (!a || !b) return null;
  return { lat: (a[1] === "S" ? -1 : 1) * (+a[2] + (+(a[3] || 0)) / 60), lon: (b[1] === "W" ? -1 : 1) * (+b[2] + (+(b[3] || 0)) / 60) }; };
const pts = str => [...str.matchAll(/([NS]\d{2,4})\s*([EW]\d{3,5})/g)].map(m => llp(m[1], m[2])).filter(Boolean);
export function sigArea(txt) {
  if (/\bENTIRE (FIR|UIR|CTA)\b/.test(txt)) return { entire: true };
  const w = /\bWI ((?:[NS]\d{2,4}\s*[EW]\d{3,5}\s*-?\s*)+)/.exec(txt);
  if (w) { const P = pts(w[1]); if (P.length >= 3) return { poly: P }; }
  const sides = [];
  for (const m of txt.matchAll(/\b(N|S|E|W|NE|NW|SE|SW) OF LINE ((?:[NS]\d{2,4}\s*[EW]\d{3,5}\s*-?\s*)+)/g)) { const P = pts(m[2]); if (P.length >= 2) sides.push({ dir: m[1], line: P }); }
  for (const m of txt.matchAll(/\b(N|S) OF ([NS]\d{2,4})\b/g)) sides.push({ dir: m[1], lat: llp(m[2], "E000").lat });
  for (const m of txt.matchAll(/\b(E|W) OF ([EW]\d{3,5})\b/g)) sides.push({ dir: m[1], lon: llp("N00", m[2]).lon });
  return sides.length ? { sides } : null;
}
const DIRV = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0], NE: [1, 1], NW: [-1, 1], SE: [1, -1], SW: [-1, -1] };
function inArea(p, ar) {
  if (ar.poly) { let c = false; const P = ar.poly; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j];
      if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < (b.lon - a.lon) * (p.lat - a.lat) / (b.lat - a.lat) + a.lon) c = !c; } return c; }
  return ar.sides.every(sd => {
    if (sd.lat !== undefined) return sd.dir === "N" ? p.lat >= sd.lat : p.lat <= sd.lat;
    if (sd.lon !== undefined) return sd.dir === "E" ? p.lon >= sd.lon : p.lon <= sd.lon;
    const a = sd.line[0], b = sd.line.at(-1), v = DIRV[sd.dir], mid = { lon: (a.lon + b.lon) / 2 + v[0], lat: (a.lat + b.lat) / 2 + v[1] };
    const side = q => Math.sign((b.lon - a.lon) * (q.lat - a.lat) - (b.lat - a.lat) * (q.lon - a.lon));
    return side(p) === side(mid);
  });
}
// la route directe départ → destination traverse-t-elle la zone ? null si non calculable
export function sigCrossesRoute(ar, A, B) {
  if (!ar || ar.entire || !A || !B) return null;
  for (let k = 0; k <= 60; k++) { const t = k / 60, p = { lat: A.lat + (B.lat - A.lat) * t, lon: A.lon + (B.lon - A.lon) * t }; if (inArea(p, ar)) return true; }
  return false;
}
export function sigmetsInFlight(d, x) {
  const dof = Date.UTC(+d.dof.y, +d.dof.m - 1, +d.dof.d);
  const toMs = ddhhmm => {   // jour du mois relatif au jour du vol (gère le changement de mois)
    let day = +ddhhmm.slice(0, 2), base = new Date(dof), y = base.getUTCFullYear(), mo = base.getUTCMonth();
    if (day - +d.dof.d > 15) mo -= 1; else if (+d.dof.d - day > 15) mo += 1;
    return Date.UTC(y, mo, day, +ddhhmm.slice(2, 4), +ddhhmm.slice(4, 6));
  };
  const eobt = d.eobt ? dof + (+d.eobt.slice(0, 2) * 60 + +d.eobt.slice(3, 5)) * 60000 : null;
  const [eh, em] = (d.dur || "0:00").split(":").map(Number);
  const eta = eobt !== null ? eobt + (eh * 60 + em) * 60000 : null;
  const sg = x.sigmets.map(s => { const [a, b] = s.valid.split("/"); return { ...s, live: eobt === null || (toMs(a) <= eta && toMs(b) >= eobt) }; });
  const live = sg.filter(s => s.live);
  const fmt = s => `${s.fir} SIGMET ${s.num} ${s.valid} : ${s.phen.join(", ") || "phénomène non reconnu"}${s.levels ? " " + s.levels : ""}`;
  return { sg, live, fmt };
}

// Catégorie RFFS lue dans un texte de NOTAM (null si aucune catégorie chiffrée)
export function rffsCat(e) {
  const m = /\b(?:RFFS|RFF|FIRE(?: FIGHTING)?|RESCUE AND FIRE FIGHTING|AD)\b[^.]*?\bCAT(?:EGORY)?\s*(\d{1,2})\b/.exec(e) || /\bCAT(?:EGORY)?\s*(\d{1,2})\s*(?:RFFS|RFF|FIRE)/.exec(e);
  return m ? +m[1] : null;
}
// RFFS d'un terrain : catégorie de la fiche validée + NOTAM RFFS valides dans la fenêtre
export function rffsFor(icao, role, nb, FICHES) {
  const f = FICHES?.[icao]?.rffs || null;
  const notams = nb.res.filter(z => z.icao === icao && z.role === role && z.keep && z.why === "RFFS").map(z => ({ id: z.n.id, cat: rffsCat(z.n.e), e: z.n.e }));
  const cats = [f?.cat, ...notams.map(n => n.cat)].filter(c => typeof c === "number");
  const min = cats.length ? Math.min(...cats) : null;
  const text = [f ? `Catégorie ${f.cat} (fiche validée${f.src ? ", " + f.src : ""})${f.note ? " · " + f.note : ""}` : "Catégorie normale non renseignée : fiche terrain à valider (AIP AD 2.6)",
    ...notams.map(n => `NOTAM ${n.id} : ${n.cat !== null ? "catégorie " + n.cat : "catégorie non chiffrée, lire le texte"} · ${n.e.slice(0, 200)}`)].join(" | ");
  return { fiche: f, notams, min, text };
}

// Accessibilité des terrains : éléments NOTAM + RFFS par terrain et par rôle (la météo est ajoutée par la page)
export function accessBrief(d, x, nb, FICHES) {
  const R3 = ["départ", "destination", "dégagement 1", "dégagement 2", "dégagement décollage"];
  const T = { "terrain / ATC fermé ou restreint": "Ouverture / PPR", "piste fermée ou restreinte": "Piste", "distances déclarées": "Piste",
    "approche / moyen radio": "Approche", "approche / minima": "Approche", "balisage HS": "Approche", "moyen radio HS": "Moyens radio",
    "STAR": "Arrivée (STAR)", "SID": "Départ (SID)", "état de piste (SNOWTAM)": "Piste", "carburant": "Carburant", "faune": "Faune" };
  return nb.W.roles.map(r => {
    const kept = nb.res.filter(z => z.icao === r.icao && z.role === r.role && z.keep && z.why !== "RFFS");
    const items = {};
    for (const z of kept) (items[T[z.why] || z.why] ||= []).push(z);
    return { ...r, items, rffs: R3.includes(r.role) ? rffsFor(r.icao, r.role, nb, FICHES) : null, sched: kept.some(z => z.schedUnknown) };
  });
}

// ---------- Météo collée (format brut aviationweather.gov) ----------
export function wxStations(d, x, extraDiv) {
  const list = [];
  const add = (icao, role) => { if (!icao) return; const e = list.find(s => s.icao === icao); if (e) { if (!e.roles.includes(role)) e.roles.push(role); } else list.push({ icao, roles: [role] }); };
  add(d.dep, "départ"); add(d.dest, "destination"); add(d.alt1, "dégagement 1"); add(d.alt2, "dégagement 2"); add(d.fpl?.talt, "dégagement décollage");
  for (const a of x?.adequate || []) add(a, "adéquat");
  for (const a of x?.setImc?.diversions || d.setImc?.diversions || extraDiv || []) add(a, "SET-IMC");
  return list;
}
export function parseWxText(text) {
  const out = {};
  const lines = text.replace(/\r/g, "").split("\n");
  let cur = null;
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    const h = /^(METAR|SPECI|TAF)(?:\s+(?:AMD|COR))*\s+([A-Z][A-Z0-9]{3})\s+(\d{6})Z/.exec(l);
    // METAR sans le mot « METAR » devant (certains formats bruts) : OACI + heure + groupe vent
    if (!h && !/^\s/.test(raw)) { const b = /^([A-Z][A-Z0-9]{3})\s+(\d{6})Z\s+(?:AUTO\s+|COR\s+)?(?:\d{5}(?:G\d{2,3})?(?:KT|MPS)|VRB\d{2}(?:KT|MPS)|\/{5}KT)/.exec(l); if (b) { cur = { type: "metar", icao: b[1], time: b[2], text: l }; (out[b[1]] ||= { metar: [], taf: [] }).metar.push(cur); continue; } }
    if (h) {
      cur = { type: h[1] === "TAF" ? "taf" : "metar", icao: h[2], time: h[3], text: l };
      const o = out[h[2]] || (out[h[2]] = { metar: [], taf: [] });
      o[cur.type].push(cur);
    } else if (cur && /^\s/.test(raw) || (cur && /^(BECMG|TEMPO|PROB\d{2}|FM\d{6}|TL\d|RMK)/.test(l))) cur.text += " " + l;
  }
  return out;
}
export function ageMinutes(ddhhmm, now = new Date()) {
  const y = now.getUTCFullYear(), mo = now.getUTCMonth(), day = +ddhhmm.slice(0, 2);
  let t = Date.UTC(y, mo, day, +ddhhmm.slice(2, 4), +ddhhmm.slice(4, 6));
  if (t - now.getTime() > 2 * 864e5) t = Date.UTC(y, mo - 1, day, +ddhhmm.slice(2, 4), +ddhhmm.slice(4, 6));
  return Math.round((now.getTime() - t) / 60000);
}

// ---------- NOTAM : lecture, horaires (champ D) et filtre « essentiel » ----------
const WD = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const yymmddhhmm = v => Date.UTC(2000 + +v.slice(0, 2), +v.slice(2, 4) - 1, +v.slice(4, 6), +v.slice(6, 8), +v.slice(8, 10));

export function parseNotams(raws) {
  const r = raws.join("\n");
  const i0 = r.search(/NOTAMs\s+for flight/); if (i0 < 0) return [];
  let i1 = r.indexOf("NOTAMs excluded in accordance", i0); if (i1 < 0) i1 = r.length;
  const out = [];
  for (const blk of r.slice(i0, i1).split(/\n(?=[A-Z]\d{4}\/\d{2} NOTAM[NRC]\b)/)) {
    const b = blk.replace(/NOTAMs Page \d+ of \d+\n?/g, "").replace(/\|#\d+\|-+[^\n]*/g, "");
    const id = /([A-Z]\d{4}\/\d{2}) NOTAM([NRC])/.exec(b); if (!id) continue;
    const q = /Q\)\s*(\w{4})\/Q(\w{4})\//.exec(b);
    if (!q) continue;                                    // NOTAM cité dans le texte d'un autre
    const A = /A\)\s*((?:\w{4}\s*)+?)\s*B\)/.exec(b);
    const B = /B\)\s*(\d{10})/.exec(b), C = /C\)\s*(\d{10}|PERM)/.exec(b);
    const fld = k => { const m = new RegExp("\\n" + k + "\\)\\s*([\\s\\S]*?)(?=\\n[A-G]\\)|\\n\\[|\\n(?:Departure|Destination|Alternate|Adequate) airport |\\n[^\\n]*(?:Departure|Destination|Alternate|Adequate) airport\\s*(?:\\n|$)|\\nFIR(?:\\(s\\))? \\w{4}|\\nSNOWTAM|$)").exec(b); return m ? m[1].replace(/\s+/g, " ").trim() : null; };
    out.push({ id: id[1], type: id[2], fir: q?.[1] ?? null, q: q?.[2] ?? null, subj: q ? q[2].slice(0, 2) : null, cond: q ? q[2].slice(2, 4) : null,
      a: A ? A[1].trim().split(/\s+/) : [], b: B ? yymmddhhmm(B[1]) : null, c: C ? (C[1] === "PERM" ? Infinity : yymmddhhmm(C[1])) : null,
      d: fld("D"), e: (fld("E") || "").replace(/'{2,}/g, "'"), f: fld("F"), g: fld("G") });
  }
  // SNOWTAM (état de piste) : gardés tels quels pour le terrain concerné
  for (const s of r.slice(i0, i1).matchAll(/SNOWTAM (\d+)\s*\n\s*(\w{4})\s*\n\s*((\d{2})(\d{2})(\d{2})(\d{2})[^\n]*)/g)) {
    const ref = new Date();   // année : celle du vol (corrigée plus bas par notamBrief si besoin)
    out.push({ id: "SNOWTAM " + s[1], type: "S", fir: null, q: "SNOWTAM", subj: "SW", cond: null, a: [s[2]], b: null, c: null, d: null, e: s[3].trim(), f: null, g: null });
  }
  // une même NOTAM peut apparaître sous plusieurs FIR : on dédoublonne par identifiant
  return [...new Map(out.map(n => [n.id, n])).values()];
}

// Champ D -> fonction (début, fin) => true / false / null (null = horaire non interprété)
export function scheduleActive(d, refMs, start, end) {
  if (!d) return true;
  const ref = new Date(refMs), ry = ref.getUTCFullYear(), rm = ref.getUTCMonth();
  const yearOf = mo => (mo - rm > 6 ? ry - 1 : rm - mo > 6 ? ry + 1 : ry);
  const day = (mo, dd) => Date.UTC(yearOf(mo), mo, dd);
  const norm = d.toUpperCase().replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim();
  const segs = norm.split(",").map(s => s.trim()).filter(Boolean);
  let curMon = null;
  const rules = [];
  for (const seg of segs) {
    const [main, exc] = seg.split(" EXC ");
    const parseDays = (txt, rule) => {        // remplit rule.dates / rule.wd ; false si non compris
      const tk = txt.split(" ").filter(Boolean);
      for (let i = 0; i < tk.length; i++) {
        const t = tk[i]; let m;
        if (MON[t] !== undefined) { curMon = MON[t]; continue; }
        if ((m = /^(\d{2})-([A-Z]{3})$/.exec(t)) && MON[m[2]] !== undefined && /^\d{2}$/.test(tk[i + 1] || "")) {
          if (curMon === null) return false;
          rule.dates.push([day(curMon, +m[1]), day(MON[m[2]], +tk[i + 1])]); curMon = MON[m[2]]; i++; continue;
        }
        if ((m = /^(\d{2})-(\d{2})$/.exec(t))) { if (curMon === null) curMon = rm; rule.dates.push([day(curMon, +m[1]), day(curMon, +m[2])]); continue; }
        if (/^\d{2}$/.test(t)) { if (curMon === null) curMon = rm; rule.dates.push([day(curMon, +t), day(curMon, +t)]); continue; }
        if ((m = /^([A-Z]{3})-([A-Z]{3})$/.exec(t)) && WD[m[1]] !== undefined && WD[m[2]] !== undefined) {
          for (let w = WD[m[1]]; ; w = (w + 1) % 7) { rule.wd.add(w); if (w === WD[m[2]]) break; } continue;
        }
        if (WD[t] !== undefined) { rule.wd.add(WD[t]); continue; }
        if (t === "DAILY" || t === "H24") continue;
        return false;
      }
      return true;
    };
    const tm = [...main.matchAll(/\b(\d{4})-(\d{4})\b/g)];
    if (/\bSR\b|\bSS\b/.test(main)) return null;           // lever/coucher du soleil : non calculé
    const daysTxt = main.replace(/\b\d{4}-\d{4}\b/g, " ").trim();
    const rule = { dates: [], wd: new Set(), xdates: [], xwd: new Set(), times: tm.map(x => [x[1], x[2]]) };
    if (!rule.times.length && !/H24/.test(main)) return null;
    if (!rule.times.length) rule.times = [["0000", "2400"]];
    if (!parseDays(daysTxt, rule)) return null;
    if (exc) { const x = { dates: [], wd: new Set() }; if (!parseDays(exc, x)) return null; rule.xdates = x.dates; rule.xwd = x.wd; }
    rules.push(rule);
  }
  const D0 = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth(), new Date(start).getUTCDate()) - 864e5;
  for (let t = D0; t <= end; t += 864e5) {
    const wd = new Date(t).getUTCDay();
    for (const r of rules) {
      const inD = !r.dates.length || r.dates.some(([a, b]) => t >= a && t <= b);
      const inW = !r.wd.size || r.wd.has(wd);
      const ex = r.xdates.some(([a, b]) => t >= a && t <= b) || r.xwd.has(wd);
      if (!inD || !inW || ex) continue;
      for (const [s, e] of r.times) {
        const sm = (+s.slice(0, 2) * 60 + +s.slice(2)) * 6e4, em = (+e.slice(0, 2) * 60 + +e.slice(2)) * 6e4;
        const a = t + sm, z = em <= sm ? t + 864e5 + em : t + em + (e === "2359" ? 6e4 : 0);
        if (a < end && z > start) return true;
      }
    }
  }
  return false;
}

// Fenêtres de validité (choix de la pilote) : départ ETD −1h/+1h ; destination ETA −2h/+1h ;
// dégagements ETA −1h/+2h ; adéquats entre ETD et ETA
export function notamWindows(d, x) {
  const dof = Date.UTC(+d.dof.y, +d.dof.m - 1, +d.dof.d);
  const etd = dof + (+d.eobt.slice(0, 2) * 60 + +d.eobt.slice(3, 5)) * 6e4;
  const eet = d.fpl?.eet ? (+d.fpl.eet.slice(0, 2) * 60 + +d.fpl.eet.slice(2)) : (() => { const [h, m] = (d.dur || "0:00").split(":").map(Number); return h * 60 + m; })();
  const eta = etd + eet * 6e4, H = 36e5;
  const roles = [];
  const add = (icao, role, a, b) => { if (icao) roles.push({ icao, role, a, b }); };
  add(d.dep, "départ", etd - 24 * H, etd + 48 * H);            // fenêtres larges : ETD −24 h / +48 h
  add(d.dest, "destination", eta - 24 * H, eta + 48 * H);      // ETA −24 h / +48 h
  add(d.alt1, "dégagement 1", eta - H, eta + 2 * H);
  add(d.alt2, "dégagement 2", eta - H, eta + 2 * H);
  add(d.fpl?.talt, "dégagement décollage", etd - H, etd + H);
  for (const a of x?.adequate || []) add(a, "adéquat", etd, eta);
  return { etd, eta, roles };
}

const PC12_MTOW_KG = 4740;   // 10 450 lb
export function classifyNotam(n, role) {
  const e = n.e, s = n.subj || "";
  const has = re => re.test(e);
  const PROC = ["PI", "PO", "PA", "PK", "PD", "PU", "PM"];
  if (s === "SW") return role === "adéquat" ? [false, "SNOWTAM (adéquat)"] : [true, "état de piste (SNOWTAM)"];
  if (/^O[BL]/.test(s) || (!PROC.includes(s) && !/^I/.test(s) && has(/\b(CRANE|OBST)\b/))) return [false, "obstacle"];
  if (has(/\bTRAINING\b/)) return [false, "entraînement"];
  if (has(/\b(HELICOPTERS?|ROTARY|HEL)\b/) && !has(/FIXED WING|ALL ACFT|AEROPLANES?/)) return [false, "concerne les hélicoptères"];
  const mt = /MTOW (\d+) ?KG AND UNDER/.exec(e); if (mt && +mt[1] < PC12_MTOW_KG) return [false, "restriction pour avions plus légers que le PC-12"];
  if (has(/\b(DEER|BIRDS?|WILDLIFE|ANIMALS?)\b/)) return [true, "faune"];
  const DEST_ROLES = ["destination", "dégagement 1", "dégagement 2", "dégagement décollage", "adéquat"];
  if (["IC", "IG", "IL", "ID", "IM", "IS", "IT"].includes(s)) return [true, "approche / moyen radio"];
  if (/^N/.test(s)) {                     // moyens radio : retenus seulement s'ils sont hors service
    if (has(/REMOTE STATUS INDICATOR/)) return [false, "indicateur de statut à distance seulement"];
    if (s.startsWith("N") && (n.cond === "AS" || has(/\bU\/S\b|UNSERVICEABLE|OUT OF SERVICE|FUORI SERVIZIO|ON TEST|DO NOT USE/))) return [true, "moyen radio HS"];
    return [false, "moyen radio : limitation sans indisponibilité"];
  }
  if (["PI", "PO", "PK", "PU", "PM"].includes(s)) return DEST_ROLES.includes(role) ? [true, "approche / minima"] : [false, "procédure d'approche au départ"];
  if (s === "PA") return DEST_ROLES.includes(role) && role !== "dégagement décollage" ? [true, "STAR"] : [false, "STAR hors arrivée"];
  if (s === "PD") return role === "départ" || role === "dégagement décollage" ? [true, "SID"] : [false, "SID hors départ"];
  if (s === "FA" || /^A[ETZCRD]$/.test(s)) {
    if (has(/\b(AD|ATC|AERODROME|AIRPORT)\b.*\b(CLSD|CLOSED)\b|\bCLSD\b|\bONLY ACCEPTING\b|\bPPR\b|\bNOT AVBL FOR\b|\bOPR HR|\bHOURS? OF (OPERATION|SERVICE)|\bDEACTIVATED\b/)) return [true, "terrain / ATC fermé ou restreint"];
    return [false, "information aérodrome sans impact"];
  }
  if (s === "MR") return has(/\bCLSD\b|\bCLOSED\b|\bNOT AVBL\b|\bU\/S\b|\bREDUCED\b|\bSHORTENED\b|\bRESTRICTED\b/) ? [true, "piste fermée ou restreinte"] : [false, "information piste"];
  if (s === "MD") return ["départ", "destination", "dégagement 1", "dégagement 2"].includes(role) ? [true, "distances déclarées"] : [false, "distances déclarées (adéquat)"];
  if (["LA", "LR", "LE", "LC", "LT", "LZ", "LH"].includes(s)) return has(/U\/S|NOT AVBL|OUT OF SERVICE/) ? [true, "balisage HS"] : [false, "information balisage"];
  if (s === "FF" || has(/\bRFFS\b|FIRE FIGHTING/)) return ["départ", "destination", "dégagement 1", "dégagement 2"].includes(role) ? [true, "RFFS"] : [false, "RFFS (adéquat)"];
  if (s === "FU" || has(/\bFUEL\b|JET ?A-?1/)) return [true, "carburant"];
  return [false, "catégorie non retenue (" + (n.q || "sans Q-code") + ")"];
}

export function notamBrief(d, x, notams) {
  const W = notamWindows(d, x), res = [];
  for (const n of notams) {
    for (const r of W.roles.filter(r => n.a.includes(r.icao))) {
      let keep, why, sched = true;
      if (n.b !== null && n.c !== null && (n.b > r.b || n.c < r.a)) { keep = false; why = "hors créneau (validité B-C)"; }
      else {
        sched = scheduleActive(n.d, W.etd, r.a, r.b);
        if (sched === false) { keep = false; why = "hors créneau (horaire D)"; }
        else { [keep, why] = classifyNotam(n, r.role); }
      }
      res.push({ n, icao: r.icao, role: r.role, win: [r.a, r.b], keep, why, schedUnknown: sched === null });
    }
  }
  return { W, res };
}

// ---------- SET-IMC : aérodrome retenu comme landing site (OM-A 8.1.13.3, table 18) ----------
// Piste ≥ 1000 m ; avec TAF/METAR : visibilité ≥ 800 m et plafond ≥ 200 ft AAL ; sans TAF/METAR (ForeFlight « Daily ») : 1200 m et 300 ft.
export const SETIMC_MIN = { rwy: 1000, vis: 800, ceil: 200, visDaily: 1200, ceilDaily: 300 };
// visibilité dominante (m) et plafond (ft, première couche BKN/OVC/VV) d'une suite de groupes METAR/TAF
export function wxElems(tokens) {
  let vis = null, ceil = null, cavok = false, noCeil = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "CAVOK") { cavok = true; vis = 10000; noCeil = true; continue; }
    if (vis === null && /^\d{4}(NDV)?$/.test(t)) { vis = +t.slice(0, 4); continue; }
    if (vis === null && /^P?\d{1,2}SM$/.test(t)) { vis = Math.round(parseInt(t.replace("P", ""), 10) * 1609); continue; }
    if (vis === null && /^\d\/\dSM$/.test(t)) { const [a, b] = t.replace("SM", "").split("/"); vis = Math.round(a / b * 1609); continue; }
    const c = /^(BKN|OVC)(\d{3})/.exec(t) || /^(VV)(\d{3}|\/\/\/)/.exec(t);
    if (c) { const h = c[2] === "///" ? 0 : +c[2] * 100; if (ceil === null || h < ceil) ceil = h; continue; }
    if (/^(NSC|SKC|CLR|NCD|NSW)$/.test(t) && t !== "NSW") noCeil = true;
  }
  return { vis, ceil, cavok, noCeil };
}
// découpe un TAF en périodes : base, FM, BECMG, TEMPO, PROBxx (TEMPO), avec début/fin en ms (référence = date du vol)
export function tafPeriods(text, ref) {
  const R = new Date(ref);
  const at = (dd, hh, mm = 0) => {
    let best = null;
    for (const dm of [-1, 0, 1]) { const t = Date.UTC(R.getUTCFullYear(), R.getUTCMonth() + dm, +dd, +hh, +mm); if (best === null || Math.abs(t - ref) < Math.abs(best - ref)) best = t; }
    return best;
  };
  const tk = text.replace(/=\s*$/, "").split(/\s+/);
  let i = tk.findIndex(t => /^\d{4}\/\d{4}$/.test(t)); if (i < 0) return [];
  const span = t => { const [a, b] = t.split("/"); return [at(a.slice(0, 2), a.slice(2)), at(b.slice(0, 2), b.slice(2))]; };
  const [v0, v1] = span(tk[i]);
  const out = [{ kind: "base", a: v0, b: v1, tok: [] }];
  let cur = out[0];
  for (i = i + 1; i < tk.length; i++) {
    const t = tk[i];
    if (/^(RMK|TX|TN)/.test(t)) { if (t === "RMK") break; continue; }
    let m;
    if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(t))) { cur = { kind: "FM", a: at(m[1], m[2], m[3]), b: v1, tok: [] }; out.push(cur); continue; }
    if (/^(BECMG|TEMPO)$/.test(t) || /^PROB\d{2}$/.test(t)) {
      let kind = t; if (/^PROB/.test(t) && tk[i + 1] === "TEMPO") { kind = t + " TEMPO"; i++; }
      const s = /^\d{4}\/\d{4}$/.test(tk[i + 1]) ? span(tk[++i]) : [v0, v1];
      cur = { kind, a: s[0], b: kind === "BECMG" ? v1 : s[1], tok: [] }; out.push(cur); continue;   // BECMG : le changement reste acquis jusqu'à la fin du TAF
    }
    cur.tok.push(t);
  }
  return out.map(p => ({ ...p, ...wxElems(p.tok) }));
}
// m, t : METAR et TAF {text}; a, b : créneau (ms) ; runways : AIRPORTS[icao].r
export function setImcSite(icao, ap, m, t, a, b) {
  const M = SETIMC_MIN, lng = ap?.r?.length ? Math.max(...ap.r.map(r => r[2] || 0)) : null;
  const res = { icao, rwy: lng, rwyOk: lng === null ? null : lng >= M.rwy, parts: [], status: "ok" };
  const below = e => (e.vis !== null && e.vis < M.vis) || (e.ceil !== null && e.ceil < M.ceil);
  const fmt = e => `visi ${e.vis === null ? "n/d" : e.vis >= 9999 ? "≥ 10 km" : e.vis + " m"}, plafond ${e.ceil === null ? (e.noCeil ? "aucun" : "aucun BKN/OVC") : e.ceil + " ft"}`;
  if (!t && !m) {
    res.status = "manuel"; res.parts.push(`Pas de TAF ni de METAR : prévision ForeFlight « Daily », minima ${M.visDaily} m et ${M.ceilDaily} ft AAL`);
  }
  if (t) {
    const P = tafPeriods(t.text, a).filter(p => p.a < b && p.b > a);
    if (!P.length) { res.status = "manuel"; res.parts.push("TAF ne couvrant pas le créneau du vol"); }
    const firm = P.filter(p => !/TEMPO|PROB/.test(p.kind)), temp = P.filter(p => /TEMPO|PROB/.test(p.kind));
    const worst = L => L.reduce((w, p) => ({ vis: p.vis !== null && (w.vis === null || p.vis < w.vis) ? p.vis : w.vis, ceil: p.ceil !== null && (w.ceil === null || p.ceil < w.ceil) ? p.ceil : w.ceil, noCeil: w.noCeil && (p.noCeil || p.ceil === null) }), { vis: null, ceil: null, noCeil: true });
    if (firm.length) { const w = worst(firm); res.parts.push(`TAF (pire cas hors TEMPO) : ${fmt(w)}`); if (below(w)) res.status = "alerte"; }
    if (temp.length) { const w = worst(temp); if (below(w)) { res.parts.push(`${[...new Set(temp.filter(below).map(p => p.kind))].join(", ")} : ${fmt(w)}`); if (res.status === "ok") res.status = "manuel"; } }
  }
  if (m) {
    const e = wxElems(m.text.split(/\s+/).slice(2)); res.parts.push(`METAR : ${fmt(e)}`);
    if (below(e)) { if (!t) res.status = "alerte"; else if (res.status === "ok") res.status = "manuel"; }
  }
  if (res.rwyOk === false) res.status = "alerte";
  res.parts.unshift(lng === null ? "Piste : longueur inconnue (terrain absent de la base)" : `Piste la plus longue ${lng} m ${lng >= M.rwy ? "≥" : "<"} ${M.rwy} m (${RWY_SRC[ap?.src] || "OurAirports, non officiel"})`);
  if (lng === null && res.status === "ok") res.status = "manuel";
  return res;
}

// ---------- Accessibilité météo des terrains (OM-A 8.1.3.10 et table 8.1.6.1) ----------
// éléments d'une suite de groupes : vis (m) ou undefined si non donnée ; ceil (ft), Infinity si aucun BKN/OVC/VV, undefined si nuages non donnés
export function wxE(tokens) {
  let vis, ceil, cloud = false; const wx = [];
  for (const t of tokens) {
    if (t === "CAVOK") { vis = 10000; cloud = true; continue; }
    if (vis === undefined && /^\d{4}(NDV)?$/.test(t)) { vis = +t.slice(0, 4); continue; }
    if (vis === undefined && /^P?\d{1,2}SM$/.test(t)) { vis = Math.round(parseInt(t.replace("P", ""), 10) * 1609); continue; }
    const c = /^(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)/.exec(t);
    if (c) { cloud = true; if (c[1] === "BKN" || c[1] === "OVC" || c[1] === "VV") { const h = c[2] === "///" ? 0 : +c[2] * 100; if (ceil === undefined || h < ceil) ceil = h; } continue; }
    if (/^(NSC|SKC|CLR|NCD)$/.test(t)) { cloud = true; continue; }
    if (/^(\+|-|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ|RE)*(DZ|RA|SN|SG|PL|GR|GS|UP|IC|FG|BR|HZ|FU|VA|DU|SA|PY|PO|SQ|FC|SS|DS)+$/.test(t) || /^(\+|-)?TS$/.test(t)) wx.push(t);
  }
  if (cloud && ceil === undefined) ceil = Infinity;
  return { vis, ceil, wx };
}
// TEMPO / PROB : un phénomène passager (orage, averses, grains) n'est pas applicable ; brume, brouillard, précipitations continues le sont
const transient = wx => wx.length > 0 && wx.every(w => /TS|SH|SQ|FC/.test(w));
// Conditions applicables sur le créneau [a, b] selon la table 8.1.6.1 (visibilité et plafond)
export function tafApply(text, a, b) {
  const R = new Date(a);
  const at = (dd, hh, mm = 0) => { let best = null; for (const dm of [-1, 0, 1]) { const t = Date.UTC(R.getUTCFullYear(), R.getUTCMonth() + dm, +dd, +hh, +mm); if (best === null || Math.abs(t - a) < Math.abs(best - a)) best = t; } return best; };
  const tk = text.replace(/=\s*$/, "").split(/\s+/);
  let i = tk.findIndex(t => /^\d{4}\/\d{4}$/.test(t)); if (i < 0) return null;
  const span = t => { const [x, y] = t.split("/"); return [at(x.slice(0, 2), x.slice(2)), at(y.slice(0, 2), y.slice(2))]; };
  const [v0, v1] = span(tk[i]);
  const G = [{ kind: "base", a: v0, b: v1, tok: [] }]; let cur = G[0];
  for (i = i + 1; i < tk.length; i++) {
    const t = tk[i]; let m;
    if (t === "RMK") break;
    if (/^(TX|TN)/.test(t)) continue;
    if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(t))) { cur = { kind: "FM", a: at(m[1], m[2], m[3]), b: v1, tok: [] }; G.push(cur); continue; }
    if (/^(BECMG|TEMPO)$/.test(t) || /^PROB\d{2}$/.test(t)) {
      let kind = t; if (/^PROB/.test(t) && tk[i + 1] === "TEMPO") { kind = t + " TEMPO"; i++; }
      const s = /^\d{4}\/\d{4}$/.test(tk[i + 1]) ? span(tk[++i]) : [v0, v1];
      cur = { kind, a: s[0], b: s[1], tok: [] }; G.push(cur); continue;
    }
    cur.tok.push(t);
  }
  G.forEach(g => Object.assign(g, wxE(g.tok)));
  const hhmm = t => new Date(t).toISOString().slice(8, 10) + "/" + new Date(t).toISOString().slice(11, 13) + "h";
  const lab = g => g.kind === "base" ? "TAF (partie initiale)" : `${g.kind} ${hhmm(g.a)}–${hhmm(g.b)}`;
  const worse = (n, o) => n !== undefined && (o === undefined || n < o);
  let wv = { v: Infinity, by: null }, wc = { v: Infinity, by: null };
  const ignored = new Map();
  const covered = v0 <= a && v1 >= b;
  if (Math.max(a, v0) > Math.min(b, v1)) return { none: true, covered: false, ignored: [] };
  for (let T = Math.max(a, v0); T <= Math.min(b, v1); T += 10 * 6e4) {
    let st = { vis: G[0].vis, ceil: G[0].ceil ?? Infinity, sv: G[0], sc: G[0] };
    for (const g of G.slice(1)) {
      if (g.kind === "FM" && T >= g.a) st = { vis: g.vis ?? st.vis, ceil: g.ceil ?? Infinity, sv: g, sc: g };
      if (g.kind === "BECMG") {
        if (g.vis !== undefined && (T >= g.b || (T >= g.a && worse(g.vis, st.vis)))) { st.vis = g.vis; st.sv = g; }
        if (g.ceil !== undefined && (T >= g.b || (T >= g.a && worse(g.ceil, st.ceil)))) { st.ceil = g.ceil; st.sc = g; }
      }
    }
    let vis = st.vis, ceil = st.ceil, sv = st.sv, sc = st.sc;
    for (const g of G) {
      if (!/TEMPO|PROB/.test(g.kind) || T < g.a || T >= g.b) continue;
      const det = worse(g.vis, vis) || worse(g.ceil, ceil);
      if (!det) continue;
      const apply = !/PROB\d{2} TEMPO/.test(g.kind) && !transient(g.wx);
      if (!apply) { ignored.set(lab(g), /PROB\d{2} TEMPO/.test(g.kind) ? "PROB TEMPO : dégradation pouvant être ignorée" : "phénomène passager (orage, averses) : non applicable"); continue; }
      if (worse(g.vis, vis)) { vis = g.vis; sv = g; }
      if (worse(g.ceil, ceil)) { ceil = g.ceil; sc = g; }
    }
    if (vis !== undefined && vis < wv.v) wv = { v: vis, by: lab(sv) };
    if (ceil < wc.v) wc = { v: ceil, by: lab(sc) };
  }
  return { vis: wv.v, visBy: wv.by, ceil: wc.v, ceilBy: wc.by, covered, ignored: [...ignored].map(([k, v]) => `${k} (${v})`) };
}
// Minima saisis par la pilote pour un terrain : type d'approche, DA/MDA H (ft), RVR/VIS (m)
export const APPROACH = {
  B: { lab: "Type B (ILS CAT I, LPV, DH < 250 ft)", ceil: 200, vis: 550, typeA: false },
  A3: { lab: "3D Type A (système ≤ 200 ft)", ceil: 200, vis: 800, typeA: true },
  A2: { lab: "2 approches Type A ou plus, moyens séparés", ceil: 200, vis: 1000, typeA: true },
  A: { lab: "Autre Type A (LNAV, VOR, LOC, NDB)", ceil: 400, vis: 1500, typeA: true },
  C: { lab: "Circling", ceil: 400, vis: 1500, typeA: true }
};
// requis : minima d'atterrissage (départ, destination, TALT) ou minima de planification (dégagements, table 8.1.3.10.4, vol ≤ 6 h)
export function requiredMinima(mn, role) {
  const ap = APPROACH[mn?.type]; if (!ap || !Number.isFinite(mn.dh) || !Number.isFinite(mn.vis)) return null;
  const alt = /^dégagement [12]$/.test(role);
  return alt ? { ceil: mn.dh + ap.ceil, vis: mn.vis + ap.vis, rule: "minima de planification (OM-A 8.1.3.10.4)" }
    : { ceil: ap.typeA ? mn.dh : null, vis: mn.vis, rule: "minima d'atterrissage (OM-A 8.1.3.10." + (role === "départ" || role === "dégagement décollage" ? "2" : "3") + ")" };
}
// verdict pour un terrain : m, t = METAR / TAF {text, time} ; mObsMs = heure d'observation du METAR (ms)
export function accessVerdict(m, t, mObsMs, a, b, req) {
  const f = v => v === Infinity ? "aucun" : v + " ft", fv = v => v === Infinity || v >= 9999 ? "≥ 10 km" : v + " m";
  const out = { status: "ok", lines: [] };
  const below = (vis, ceil) => req && ((vis !== undefined && vis < req.vis) || (req.ceil !== null && ceil !== undefined && ceil < req.ceil));
  if (!t && !m) return { status: "alerte", nomet: true, lines: ["Aucun METAR ni TAF : pas d'information météo"] };
  if (t) {
    const r = tafApply(t.text, a, b);
    if (!r || !r.covered) { out.status = "manuel"; out.lines.push("Le TAF ne couvre pas tout le créneau"); }
    if (r && !r.none) {
      out.lines.push(`TAF applicable : visi mini ${fv(r.vis)}${r.visBy && r.vis !== Infinity ? " (" + r.visBy + ")" : ""}, plafond mini ${f(r.ceil)}${r.ceilBy && r.ceil !== Infinity ? " (" + r.ceilBy + ")" : ""}`);
      if (below(r.vis === Infinity ? undefined : r.vis, r.ceil)) out.status = "alerte";
      if (r.ignored.length) out.lines.push("Non retenu : " + r.ignored.join(" ; "));
    }
  } else { out.status = "manuel"; out.lines.push("Pas de TAF : verdict sur le seul METAR"); }
  if (m && mObsMs >= a - 36e5 && mObsMs <= b) {
    const e = wxE(m.text.split(/\s+/).slice(2));
    out.lines.push(`METAR (dans le créneau) : visi ${e.vis === undefined ? "n/d" : fv(e.vis)}, plafond ${f(e.ceil ?? Infinity)}`);
    if (below(e.vis, e.ceil)) out.status = "alerte";
  }
  if (!req) { if (out.status !== "alerte") out.status = "manuel"; out.noMin = true; }
  return out;
}

// ---------- Plan de vol : interprétation littérale des cases 8, 18 et 19 (OACI Doc 4444, appendice 2) ----------
const PBN = { A1: "RNAV 10 (RNP 10)", B1: "RNAV 5, tous capteurs", B2: "RNAV 5 GNSS", B3: "RNAV 5 DME/DME", B4: "RNAV 5 VOR/DME", B5: "RNAV 5 INS ou IRS", B6: "RNAV 5 LORAN C",
  C1: "RNAV 2, tous capteurs", C2: "RNAV 2 GNSS", C3: "RNAV 2 DME/DME", C4: "RNAV 2 DME/DME/IRU", D1: "RNAV 1, tous capteurs", D2: "RNAV 1 GNSS", D3: "RNAV 1 DME/DME", D4: "RNAV 1 DME/DME/IRU",
  L1: "RNP 4", O1: "RNP 1 de base, tous capteurs", O2: "RNP 1 de base GNSS", O3: "RNP 1 de base DME/DME", O4: "RNP 1 de base DME/DME/IRU",
  S1: "RNP APCH", S2: "RNP APCH avec BARO-VNAV", T1: "RNP AR APCH avec RF", T2: "RNP AR APCH sans RF" };
const STS = { ALTRV: "réservation d'altitude", ATFMX: "exempté de mesures ATFM", FFR: "lutte contre le feu", FLTCK: "calibration de moyens radio", HAZMAT: "matières dangereuses",
  HEAD: "chef d'État", HOSP: "vol sanitaire (déclaré par les autorités)", HUM: "mission humanitaire", MARSA: "séparation sous responsabilité militaire", MEDEVAC: "évacuation sanitaire (urgence vitale)",
  NONRVSM: "non approuvé RVSM", SAR: "recherche et sauvetage", STATE: "vol d'État" };
const F18 = ["PBN", "NAV", "COM", "DAT", "SUR", "DEP", "DEST", "DOF", "REG", "EET", "SEL", "TYP", "CODE", "DLE", "OPR", "ORGN", "PER", "ALTN", "RALT", "TALT", "RIF", "RMK", "STS", "RVR", "EUR", "IFP"];
export function fplItems(fpl) {
  if (!fpl?.f18) return null;
  const raw = fpl.f18.replace(/\s+/g, " ").trim();
  const i19 = raw.search(/(?:^|\s)-?E\/\d{4}\b/);
  const f18 = i19 >= 0 ? raw.slice(0, i19).trim() : raw, f19 = i19 >= 0 ? raw.slice(i19).replace(/^\s*-?/, "").trim() : "";
  const re = new RegExp(`(?:^|\\s)(${F18.join("|")})\\/`, "g"); const cut = [];
  for (const m of f18.matchAll(re)) cut.push({ k: m[1], at: m.index + m[0].length, from: m.index });
  const items = cut.map((c, j) => ({ k: c.k, v: f18.slice(c.at, j + 1 < cut.length ? cut[j + 1].from : undefined).trim() }));
  const date = v => /^\d{6}$/.test(v) ? `${v.slice(4, 6)}/${v.slice(2, 4)}/20${v.slice(0, 2)}` : v;
  const hhmm = v => /^\d{4}$/.test(v) ? `${v.slice(0, 2)} h ${v.slice(2)}` : v;
  const reg = v => v.replace(/^([A-Z]{1,2})([A-Z0-9]{3,4})$/, (m, a, b) => /^(N|C|B)$/.test(a) ? m : `${a}-${b}`);
  const lit = it => {
    const v = it.v;
    switch (it.k) {
      case "PBN": return "Capacités PBN : " + (v.match(/[A-Z]\d/g) || []).map(c => `${c} ${PBN[c] || "(code inconnu)"}`).join(" · ");
      case "NAV": return "Navigation (hors PBN) : " + v.replace(/\bSBAS\b/, "SBAS (EGNOS)").replace(/\bGBAS\b/, "GBAS");
      case "COM": return "Communications : " + v;
      case "DAT": return "Liaison de données : " + v;
      case "SUR": return "Surveillance : " + v;
      case "DEP": return "Terrain de départ (non OACI) : " + v;
      case "DEST": return "Destination (non OACI) : " + v;
      case "DOF": return "Date du vol : " + date(v);
      case "REG": return "Immatriculation : " + reg(v);
      case "EET": return "Temps estimés depuis le décollage jusqu'aux limites de FIR / points : " + v.split(" ").map(p => { const m = /^([A-Z0-9]+?)(\d{4})$/.exec(p); return m ? `${m[1]} ${hhmm(m[2])}` : p; }).join(" · ");
      case "SEL": return "SELCAL : " + v;
      case "TYP": return "Type d'avion : " + v;
      case "CODE": return "Adresse Mode S (24 bits, hexadécimal) : " + v;
      case "DLE": return "Retard en route ou attente : " + v;
      case "OPR": return "Exploitant : " + v + (v === "JFA" ? " (Jetfly)" : "");
      case "ORGN": return "Expéditeur du plan de vol : " + v;
      case "PER": return "Catégorie de performance (approche) : " + v;
      case "ALTN": return "Dégagement à destination (non OACI) : " + v;
      case "RALT": return "Dégagement(s) en route : " + v;
      case "TALT": return "Dégagement au décollage : " + v;
      case "RIF": return "Nouvelle destination (re-clairance en vol) : " + v;
      case "STS": return "Statut particulier : " + v.split(" ").map(s => `${s}${STS[s] ? " (" + STS[s] + ")" : ""}`).join(", ");
      case "RVR": return "RVR minimale exigée : " + v + " m";
      case "EUR": return "Information européenne : " + v + (/PROTECTED/.test(v) ? " (vol à diffusion restreinte)" : "");
      case "IFP": return "Erreurs IFPS acceptées : " + v;
      case "RMK": {
        const parts = []; let r = " " + v + " ";
        r = r.replace(/\s(\+\d{8,15})\s/g, (m, t) => { parts.push(`téléphone ${t}`); return " "; });
        r = r.replace(/\sCALLSIGN\s+([A-Z]+)\s/g, (m, c) => { parts.push(`indicatif radio « ${c} »`); return " "; });
        r = r.replace(/\sHANDLED BY\s+(.+?)\s+([A-Z]{4})(?=\s)/g, (m, h, ic) => { parts.push(`handling ${h} à ${ic}`); return " "; });
        r = r.replace(/\sTCAS\s/g, () => { parts.push("équipé TCAS"); return " "; });
        const rest = r.trim();
        return "Remarques : " + [...parts, rest ? `non interprété : « ${rest} »` : null].filter(Boolean).join(" ; ");
      }
    }
    return v;
  };
  const F19 = { E: v => `Autonomie : ${hhmm(v)}`, P: v => `Personnes à bord : ${+v || v}`, R: v => "Radio de secours : " + [...v].map(c => ({ U: "UHF 243 MHz", V: "VHF 121,5 MHz", E: "ELT" }[c] || c)).join(", "),
    S: v => "Matériel de survie : " + [...v].map(c => ({ P: "polaire", D: "désert", M: "maritime", J: "jungle" }[c] || c)).join(", "),
    J: v => "Gilets : " + [...v].map(c => ({ L: "avec lampes", F: "fluorescéine", U: "radio UHF", V: "radio VHF" }[c] || c)).join(", "),
    D: v => "Canots : " + v, A: v => "Couleur et marques de l'avion : " + v, N: v => "Remarques : " + v, C: v => "Commandant de bord : " + v };
  const items19 = [...f19.matchAll(/(?:^|\s)-?([EPRSJDANC])\/(.*?)(?=\s-?[EPRSJDANC]\/|$)/g)].map(m => ({ k: m[1], v: m[2].trim(), txt: F19[m[1]] ? F19[m[1]](m[2].trim()) : m[2] }));
  const rules = { I: "IFR", V: "VFR", Y: "IFR puis VFR", Z: "VFR puis IFR" }, type = { S: "transport régulier", N: "transport non régulier", G: "aviation générale", M: "militaire", X: "autre" };
  const rt = fpl.rulesType || "";
  return { f8: rt ? `${rt} : règles ${rules[rt[0]] || rt[0]}, vol ${type[rt[1]] || rt[1] || "?"}` : null,
    f18: items.map(it => ({ k: it.k, v: it.v, txt: lit(it) })), f19: items19 };
}

// SIGMET lisibles : regroupés (même phénomène, niveaux, validité), traduits, situés par rapport au vol
const PHEN = { "SEV TURB": "turbulence forte", "SEV ICE": "givrage fort", "SEV ICE (FZRA)": "givrage fort (pluie verglaçante)", "SEV MTW": "onde orographique forte",
  "EMBD TS": "orages noyés dans la masse", "OBSC TS": "orages masqués", "FRQ TS": "orages fréquents", "SQL TS": "ligne de grains orageuse",
  "EMBD TSGR": "orages noyés avec grêle", "OBSC TSGR": "orages masqués avec grêle", "FRQ TSGR": "orages fréquents avec grêle", "SQL TSGR": "ligne de grains orageuse avec grêle",
  "MOD TURB": "turbulence modérée", "MOD ICE": "givrage modéré", "MOD MTW": "onde orographique modérée",
  "EMBD CB": "CB noyés", "OBSC CB": "CB masqués", "FRQ CB": "CB fréquents", "ISOL CB": "CB isolés", "OCNL CB": "CB occasionnels", "ISOL TCU": "TCU isolés", "OCNL TCU": "TCU occasionnels", "FRQ TCU": "TCU fréquents",
  "ISOL TS": "orages isolés", "OCNL TS": "orages occasionnels", "ISOL TSGR": "orages isolés avec grêle", "OCNL TSGR": "orages occasionnels avec grêle", "HVY GR": "forte grêle",
  "MT OBSC": "relief masqué", "SFC WSPD": "vent fort en surface", "SFC VIS": "visibilité réduite en surface", "BKN CLD": "nuages bas fragmentés", "OVC CLD": "nuages bas couvrants", VA: "cendres volcaniques",
  "HVY DS": "forte tempête de poussière", "HVY SS": "forte tempête de sable", "RDOACT CLD": "nuage radioactif", "VA ERUPTION": "éruption volcanique", "VA CLD": "nuage de cendres volcaniques", TC: "cyclone tropical" };
export function sigmetBrief(d, x, AIRPORTS) {
  const { sg } = sigmetsInFlight(d, x), firs = new Set(x.routeFirs || []), A = AIRPORTS[d.dep], B = AIRPORTS[d.dest];
  const lv = s => { const m = /^(SFC|FL\d{3}|\d+FT)\/((?:FL)?\d{3}|\d+FT)$/.exec(s || ""); if (!m) return s ? { txt: s.replace("FL", "FL "), lo: null, hi: /FL(\d{3})/.test(s) ? +/FL(\d{3})/.exec(s)[1] : null } : { txt: "niveaux non lus", lo: null, hi: null };
    const f = v => v === "SFC" ? 0 : /FT$/.test(v) ? Math.round(parseInt(v, 10) / 100) : +v.replace("FL", "");
    return { txt: `${m[1] === "SFC" ? "sol" : m[1]} à ${/^\d{3}$/.test(m[2]) ? "FL" + m[2] : m[2]}`, lo: f(m[1]), hi: f(m[2]) }; };
  const hh = v => `${v.slice(2, 4)}:${v.slice(4, 6)}Z`;
  const G = new Map();
  for (const s of sg) {
    const key = [s.phen.join("+"), s.levels, s.valid, s.mov, s.chg].join("|");
    const g = G.get(key) || { ...s, firs: [], names: [], raws: [], cross: [], kinds: new Set() };
    g.firs.push(s.fir); if (s.kind) g.kinds.add(s.kind); if (s.name) g.names.push(s.name[0] + s.name.slice(1).toLowerCase()); g.raws.push(s.raw || "");
    g.cross.push(!firs.size ? null : !firs.has(s.fir) ? false : sigCrossesRoute(s.area, A, B));
    G.set(key, g);
  }
  return [...G.values()].map(g => {
    const L = lv(g.levels), crz = d.crzFl;
    const onLvl = crz !== null && L.hi !== null ? (crz >= (L.lo ?? 0) && crz <= L.hi ? "à ton niveau de croisière" : (L.lo ?? 0) < crz ? "traversé en montée / descente" : "au-dessus de ta croisière") : null;
    const inFir = g.firs.some(f => firs.has(f)), cross = g.cross.includes(true) ? true : g.cross.every(c => c === false) ? false : null;
    const where = !firs.size ? "position par rapport à la route non calculée" : !inFir ? "hors des FIR traversées" : cross === true ? "sur la route directe" : cross === false ? "FIR traversée, zone hors route directe" : "FIR traversée, zone à situer sur la carte";
    const threat = g.live && inFir && cross !== false && onLvl !== "au-dessus de ta croisière";
    const [a, b] = g.valid.split("/");
    return { threat, live: g.live,
      line: `${g.phen.map(p => PHEN[p] || (/^TC /.test(p) ? "cyclone tropical " + p.slice(3) : p)).join(", ") || "phénomène non reconnu (voir le texte brut)"} · ${L.txt} · ${g.kinds.size ? [...g.kinds].join(" et ") + " · " : ""}FIR ${[...new Set(g.names.length ? g.names : g.firs)].join(", ")} · ${hh(a)}–${hh(b)}${g.mov ? " · " + g.mov : ""}${g.chg ? ", " + g.chg : ""}`,
      verdict: `${g.live ? "pendant le vol" : "hors créneau du vol"} · ${where}${onLvl ? " · " + onLvl : ""}`, raws: g.raws };
  });
}
