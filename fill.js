// Remplit la CAT NOTE SHEET PC12 Rev 4 (842 x 595 pt). Coordonnées mesurées sur le modèle.
// PDFLib est passé en paramètre (UMD dans le navigateur, module dans Node).
const H = 595;
const TYPE_BOX = { POS: [173.1, 56.7, 184.8, 68.4], OWNER: [253.7, 56.7, 265.3, 68.4], CHT: [348.7, 56.7, 360.4, 68.4] };
const TYPE_MAP = { positioning: "POS", owner: "OWNER", charter: "CHT" };
// Options à entourer : [x0, x1, top, bottom]
const OPT = {
  toFlaps: { 15: [108.6, 116.5, 340.6, 348.4], 30: [133.9, 141.7, 340.6, 348.4] },
  toPim: { YES: [106.7, 118.1, 361.0, 368.7], NO: [135.8, 145.9, 361.0, 368.7] },
  destFlaps: { 0: [505.4, 509.3, 462.8, 470.6], 15: [519.0, 526.8, 462.8, 470.6], 30: [536.4, 544.2, 462.8, 470.6], 40: [553.9, 561.7, 462.8, 470.6] },
  altFlaps: { 0: [591.7, 595.6, 462.8, 470.6], 15: [605.3, 613.1, 462.8, 470.6], 30: [622.7, 630.6, 462.8, 470.6], 40: [640.2, 648.0, 462.8, 470.6] },
  destPim: { YES: [516.0, 527.5, 483.2, 491.0], NO: [543.2, 553.3, 483.2, 491.0] },
  altPim: { YES: [602.4, 613.8, 483.2, 491.0], NO: [629.5, 639.6, 483.2, 491.0] },
};

export async function fillNoteSheet(PDFLib, templateBytes, d, c, g, opts = {}) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.load(templateBytes);
  const page = doc.getPage(0);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const blue = rgb(0, 0, 0), green = rgb(0.05, 0.5, 0.15);   // encre noire (« blue » gardé comme nom)
  const txt = (x, top, s, size = 9) => { if (s !== null && s !== undefined && s !== "") page.drawText(String(s), { x, y: H - top, size, font: bold, color: blue }); };
  const ring = (box) => {
    const [x0, x1, t0, t1] = box;
    page.drawEllipse({ x: (x0 + x1) / 2, y: H - (t0 + t1) / 2, xScale: (x1 - x0) / 2 + 4, yScale: (t1 - t0) / 2 + 3, borderColor: blue, borderWidth: 1.3 });
  };
  const choose = (set, v, fallbackX, fallbackTop) => {
    if (v === null || v === undefined) return;
    if (set[v]) ring(set[v]); else txt(fallbackX, fallbackTop, v, 8);
  };

  // Code OACI suivi de « EU » en exposant si le terrain est dans la liste ReFuelEU
  const icao = (x, top, s, size = 9) => {
    if (!s) return;
    txt(x, top, s, size);
    if (opts.refuel && opts.refuel.has(s)) {
      const w = bold.widthOfTextAtSize(s, size);
      page.drawText("EU", { x: x + w + 1, y: H - top + size * 0.45, size: size * 0.55, font: bold, color: blue });
    }
  };
  // En-tête
  const num = d.callsign?.startsWith("JFA") ? d.callsign.slice(3) : d.callsign;
  txt(65.5, 58.5, num, 11);
  icao(120, 47.5, d.dep); icao(120, 66.5, d.dest);
  icao(120, 105.5, d.alt1); icao(120, 124.5, d.alt2);
  if (d.fpl?.talt) icao(120, 86.0, d.fpl.talt);
  // Coin haut droit : règles/type de vol (case 8 du FPL), EOBT, durée
  if (d.fpl) {
    const eet = d.fpl.eet ? `${Number(d.fpl.eet.slice(0, 2))}:${d.fpl.eet.slice(2)}` : d.dur;
    const s = `${d.fpl.rulesType}   EOBT ${d.fpl.eobt.slice(0, 2)}:${d.fpl.eobt.slice(2)}Z   ${eet}`;
    // au-dessus du titre CAT NOTE SHEET de la moitié gauche, calé sur le bord droit de cette moitié
    page.drawText(s, { x: 403 - bold.widthOfTextAtSize(s, 10.5), y: H - 26, size: 10.5, font: bold, color: blue });
  }
  txt(43.6, 88.0, d.date, 7.5);
  txt(43.6, 120.0, d.reg || d.regOfp, 9.5);
  const key = TYPE_MAP[(d.flightType || "").toLowerCase()];
  if (key) {
    const [x0, t0, x1, t1] = TYPE_BOX[key];
    page.drawLine({ start: { x: x0 + 2, y: H - t0 - 2 }, end: { x: x1 - 2, y: H - t1 + 2 }, thickness: 1.4, color: blue });
    page.drawLine({ start: { x: x0 + 2, y: H - t1 + 2 }, end: { x: x1 - 2, y: H - t0 - 2 }, thickness: 1.4, color: blue });
  }
  txt(160.0, 119.8, c.fob ?? d.blockFuel, 7.5);                 // FOB : recalculé par Guru2 si la carte est chargée
  // CREW NOTE : minimum d'avitaillement ReFuelEU si le départ est un terrain de l'Union (valeur du dossier, sinon 90 % de taxi + trip)
  if (opts.refuel?.has(d.dep)) {
    const v = d.refuelEuLb ?? (Number.isFinite(d.taxi) && Number.isFinite(d.trip) ? Math.ceil(0.9 * (d.taxi + d.trip)) : null);
    if (v !== null) txt(462.0, 337.0, `Mini refuel ReFuelEU ${d.dep} : ${v} lb${d.refuelEuLb == null ? " (90 % taxi + trip)" : ""}`, 9);
  }
  // Fréquences (OurAirports) : ATIS départ, clairance départ (DEL, sinon GND, sinon TWR), ATIS arrivée
  const fq = opts.freq || {};
  if (fq.dep?.atis) txt(86.0, 139.0, fq.dep.atis, 9);
  if (fq.dep?.clr) txt(232.0, 139.0, `${fq.dep.clr.kind} ${fq.dep.clr.mhz}`, 9);
  if (fq.dest?.atis) txt(496.0, 62.5, fq.dest.atis, 9);
  // ATC CLEARANCE (départ) : premier point de la route du plan de vol
  if (d.firstPoint) txt(170.0, 153.0, d.firstPoint, 9);
  // ATC CLEARANCE (arrivée, page de droite) : dernier point de la route, coin bas gauche de la case
  if (d.lastPoint) txt(581.0, 305.0, d.lastPoint, 9);
  txt(178.0, 128.0, d.minReq, 7.5);

  // Bandeau grisé TAKE-OFF DATA : passagers
  if (d.pax) {
    let s = `${d.paxTotal} PAX - ${d.pax.m} M ${d.pax.f} F ${d.pax.c} C`;
    if (d.pax.i) s += ` ${d.pax.i} I`;
    // poids moyen d'un passager : PAX load / (M + F + C) (OM-A 8.1.8.3 : la masse d'un bébé est comprise dans celle de l'adulte)
    const seated = d.pax.m + d.pax.f + d.pax.c;
    s += seated > 0 && Number.isFinite(d.paxLoad) ? ` - moy. ${Math.round(d.paxLoad / seated)} lb` : " - moy. \u2013 lb";
    let size = 8.5; while (size > 6.5 && bold.widthOfTextAtSize(s, size) > 150) size -= 0.5;   // reste à gauche de « TAKE-OFF DATA »
    txt(44.0, 331.0, s, size);
  }
  // TOW / LW : celles de Guru2 (recalculées avec le carburant réel), sinon celles du dossier
  const tow = g?.pages?.takeoff?.atom ?? d.tow;
  const lw = g?.pages?.landing?.lm ?? d.ldw;
  txt(97.0, 388.5, tow !== null ? `${tow} lb` : null, 9);
  // TOSA (IFSD) = altitude du terrain de départ + 1000 ft (OFP, sinon Guru2)
  const depElev = opts.depElev ?? g?.pages?.takeoff?.elev ?? null;
  if (depElev !== null) txt(340.0, 369.5, `${Math.ceil((depElev + 1000) / 10) * 10} ft`, 9);   // arrondi à la dizaine supérieure
  // MSA 25 NM du terrain de départ (eAIP France, carte d'approche initiale)
  if (opts.msa) txt(340.0, 389.8, `${opts.msa} ft`, 9);

  // SET OPS
  const fl = v => "FL" + String(v).padStart(3, "0");
  let y = 428;
  const si = d.setImc || (opts.setImcManual?.fl ? { level: opts.setImcManual.fl, diversions: opts.setImcManual.div || [] } : null);
  const lvl = d.setopsFl ?? si?.level ?? null;
  for (const s of [d.crzFl !== null ? "CRZ : " + fl(d.crzFl) : null, lvl !== null ? "SET-IMC : " + fl(lvl) : "SET-IMC : n/d", "Terrains :"]) { txt(302, y, s, 8.5); y += 12; }
  const divs = si?.diversions || [];
  const cols = divs.length > 4 ? 2 : 1;                         // au-delà de 4 terrains : 2 colonnes
  // vert : terrain SETOPS dont NOTAM et météo sont bons (opts.siteOk), bleu sinon
  divs.forEach((ap, k) => { const s = String(ap); if (!s) return; page.drawText(s, { x: 310 + (k % cols) * 42, y: H - (y + Math.floor(k / cols) * 11), size: 8.5, font: bold, color: opts.siteOk?.[ap] ? green : blue }); });

  // LANDING DATA
  txt(494.0, 511.0, lw !== null ? `${lw} lb` : null, 9);
  if (lw !== null) txt(580.0, 511.0, `${Math.floor(lw / 100) * 100} lb`, 9);      // dégagement : LW arrondie à la centaine inférieure

  // HOLDING
  if (c.fuelAtLdg !== undefined) {
    txt(739, 450.5, `${c.fuelAtLdg} lb`); txt(739, 470.5, `${c.reqDivert} lb`);
    txt(739, 491.0, `${c.extraHoldFuel} lb`);
    txt(739, 511.0, `${Math.floor(c.extraHoldMin / 60)}:${String(c.extraHoldMin % 60).padStart(2, "0")}`);
  }

  // Performances Guru2 (seulement si la flight card est celle de ce vol)
  if (g) {
    const to = g.pages.takeoff, ld = g.pages.landing;
    const als = g.pages.alternates || (g.pages.alternate ? [g.pages.alternate] : []);
    const al = als.find(a => a.airport === d.alt1) || als[0] || null;   // case ALT : dégagement 1 du dossier
    if (to?.rwy) txt(258.0, 328.5, `RWY ${to.rwy}`, 9);                        // à droite de TAKE-OFF DATA
    if (ld?.rwy) txt(470.0, 430.5, `RWY ${ld.rwy}`, 9);                        // à gauche de LANDING DATA : destination
    if (al?.rwy) txt(600.0, 430.5, `RWY ${al.rwy}`, 9);                        // à droite : dégagement 1
    if (to) {
      choose(OPT.toFlaps, to.flaps, 122, 348);
      choose(OPT.toPim, to.icing, 122, 368.5);
      txt(199, 349.5, to.vr !== null ? `${to.vr} kt` : null);
      txt(199, 369.5, to.torque !== null ? `${to.torque} psi` : null);
      txt(199, 389.5, to.todr !== null ? `${to.todr} m` : null);
    }
    if (ld) {
      choose(OPT.destFlaps, ld.flaps, 566, 470);
      choose(OPT.destPim, ld.icing, 556, 490.5);
      txt(494, 531.5, ld.ldr !== null ? `${ld.ldr} m` : null);
      txt(494, 552.5, ld.vapp !== null ? `${ld.vapp} kt` : null, 8.5);
    }
    if (al) {
      txt(636, 450.5, al.airport, 7);
      choose(OPT.altFlaps, al.flaps, 651, 470);
      choose(OPT.altPim, al.icing, 642, 490.5);
      txt(580, 531.5, al.ldr !== null ? `${al.ldr} m` : null);
      txt(580, 552.5, al.vapp !== null ? `${al.vapp} kt` : null, 8.5);
    }
  }
  // Le modèle est rogné juste au-dessus du cadre : on ouvre la marge du haut pour y écrire
  const cb = page.getCropBox();
  page.setCropBox(cb.x, cb.y, cb.width, Math.max(cb.height, H - 8 - cb.y));
  return await doc.save();
}
