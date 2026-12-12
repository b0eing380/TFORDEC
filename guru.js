// Préparation Guru2 PC-X : valeurs à saisir et lien d'import « App to App »
// Format du lien lu dans le code de Guru2 PC-X 3.14 (voir guru/guru2-url-spec.md) :
//   guru2-PC-X://?clé=valeur&… sans décodage (pas d'espace ni de %xx), dates YYYY-MM-DDTHH:mmZ.
// Règles Jetfly :
//   - LDG Dispatch : pire cas ETA −1 h/+1 h pour le vent et l'état de piste, tous groupes du TAF (OM-A 8.1.2.4.6, note [1])
//   - volets 40 si LDA < 1200 m et travers ≤ 15 kt, sinon 15 (OM-B 1.11 ; rafales appliquées : OM-A 8.1.6 table TAF)
//   - vent arrière max 10 kt, travers max 25 kt en volets 15 (OM-B 1.11)
//   - masse dégagement = masse atterrissage destination arrondie à la centaine inférieure

export const GURU_SCHEME = "guru2-PC-X://";
const KT = { KT: 1, MPS: 1.94384, KMH: 0.539957 };
const WIND = /^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/;
const PRECIP = /(?:^|[+\-]|VC|SH|TS|FZ|BL|DR|MI|BC|PR)*(DZ|RA|SN|SG|PL|GR|GS|UP)/;
const CONTAM = /(SN|SG|PL|GR|GS|FZ)/;

export function parseWind(tok) {
  const m = WIND.exec(tok || ""); if (!m) return null;
  const f = KT[m[4]];
  return { dir: m[1] === "VRB" ? "VRB" : +m[1], spd: Math.round(+m[2] * f), gust: m[3] ? Math.round(+m[3] * f) : null };
}
export const fmtWind = w => !w ? "—" : `${w.dir === "VRB" ? "VRB" : String(w.dir).padStart(3, "0")}/${String(w.spd).padStart(2, "0")}${w.gust ? "G" + w.gust : ""}`;

// METAR : vent, OAT (°C), QNH (hPa)
export function metarValues(text) {
  const tk = String(text || "").replace(/=\s*$/, "").split(/\s+/);
  let wind = null, oat = null, qnh = null;
  for (const t of tk) {
    if (!wind && WIND.test(t)) wind = parseWind(t);
    let m;
    if (oat === null && (m = /^(M?\d{2})\/(M?\d{2})?$/.exec(t))) oat = m[1][0] === "M" ? -+m[1].slice(1) : +m[1];
    if (qnh === null && (m = /^Q(\d{4})$/.exec(t))) qnh = +m[1];
    if (qnh === null && (m = /^A(\d{4})$/.exec(t))) qnh = Math.round(+m[1] / 100 * 33.8639);
  }
  return { wind, oat, qnh };
}

// TAF : tous les vents possibles entre a et b (ms UTC), avec le groupe qui les annonce,
// et le temps significatif (précipitations → piste mouillée ; neige, grêle, verglaçant → piste contaminée possible)
export function tafWinds(text, a, b) {
  const R = new Date(a);
  const at = (dd, hh, mm = 0) => { let best = null; for (const dm of [-1, 0, 1]) { const t = Date.UTC(R.getUTCFullYear(), R.getUTCMonth() + dm, +dd, +hh, +mm); if (best === null || Math.abs(t - a) < Math.abs(best - a)) best = t; } return best; };
  const tk = String(text || "").replace(/=\s*$/, "").split(/\s+/);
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
  for (const g of G) { g.wind = g.tok.map(parseWind).find(Boolean) || null; g.wx = g.tok.filter(t => PRECIP.test(t) && !/^(NSW|CAVOK)$/.test(t)); }
  const hh = t => new Date(t).toISOString().slice(8, 10) + "/" + new Date(t).toISOString().slice(11, 13) + "h";
  const lab = g => g.kind === "base" ? "TAF (partie initiale)" : g.kind === "FM" ? `FM ${hh(g.a)}` : `${g.kind} ${hh(g.a)}–${hh(g.b)}`;
  const out = new Map(), wx = new Map();
  const addW = (w, g) => { if (!w) return; const k = fmtWind(w); if (!out.has(k)) out.set(k, { ...w, by: lab(g) }); };
  const addX = g => { for (const t of g.wx) if (!wx.has(t)) wx.set(t, lab(g)); };
  const lo = Math.max(a, v0), hi = Math.min(b, v1);
  if (lo > hi) return { none: true, covered: false, winds: [], wx: [], v0, v1 };
  for (let T = lo; T <= hi; T += 5 * 6e4) {
    // conditions établies : partie initiale, puis FM (remplace tout) et BECMG (pendant le changement : ancien et nouveau)
    let cw = { w: G[0].wind, g: G[0] }, cx = { x: G[0], wx: G[0].wx }, trans = [];
    for (const g of G.slice(1)) {
      if (g.kind === "FM" && T >= g.a) { cw = { w: g.wind ?? cw.w, g }; cx = { x: g, wx: g.wx }; trans = []; }
      if (g.kind === "BECMG" && T >= g.a) {
        if (T >= g.b) { if (g.wind) cw = { w: g.wind, g }; if (g.wx.length || g.tok.some(t => /^(NSW|CAVOK)$/.test(t))) cx = { x: g, wx: g.wx }; }
        else { if (g.wind) trans.push({ w: g.wind, g }); addX(g); }
      }
    }
    addW(cw.w, cw.g); trans.forEach(t => addW(t.w, t.g)); cx.wx.forEach(t => { if (!wx.has(t)) wx.set(t, lab(cx.x)); });
    for (const g of G) if (/TEMPO|PROB/.test(g.kind) && T >= g.a && T < g.b) { addW(g.wind, g); addX(g); }
  }
  const wet = [...wx.keys()];
  return { v0, v1, covered: v0 <= a && v1 >= b, winds: [...out.values()], wx: wet.map(t => `${t} (${wx.get(t)})`), wet: wet.length > 0, contam: wet.some(t => CONTAM.test(t)) };
}

// Heure d'un groupe JJHHMM, ramenée au mois le plus proche de l'heure de référence
export function ddhhmmMs(s, ref) {
  const R = new Date(ref); let best = null;
  for (const dm of [-1, 0, 1]) { const t = Date.UTC(R.getUTCFullYear(), R.getUTCMonth() + dm, +s.slice(0, 2), +s.slice(2, 4), +s.slice(4, 6)); if (best === null || Math.abs(t - ref) < Math.abs(best - ref)) best = t; }
  return best;
}
const dh = t => { const x = new Date(t).toISOString(); return `${x.slice(8, 10)}/${x.slice(5, 7)} ${x.slice(11, 16)}Z`; };
const dur = ms => { const m = Math.round(Math.abs(ms) / 6e4), h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} j ${h % 24} h` : h ? `${h} h ${String(m % 60).padStart(2, "0")}` : `${m} min`; };
// Météo hors de la période du vol : TAF qui ne couvre pas le créneau, METAR trop ancien ou postérieur au vol
// METAR : signalé s'il est observé plus de 2 h avant l'ETD, ou plus d'1 h après l'heure du terrain (ETD ou ETA)
export function timingNotes(icao, w, tw, a, b, etd, t0, landing) {
  const out = [];
  if (w.m?.time) {
    const o = ddhhmmMs(w.m.time, t0);
    if (o < etd - 2 * 36e5) out.push(`METAR ${icao} du ${dh(o)} : ${dur(etd - o)} avant le départ prévu (${dh(etd)})`);
    else if (o > t0 + 36e5) out.push(`METAR ${icao} du ${dh(o)} : ${dur(o - t0)} après l'heure prévue au terrain (${dh(t0)})`);
  }
  if (landing) {
    if (!w.t) out.push(`Pas de TAF ${icao}`);
    else if (!tw) out.push(`TAF ${icao} illisible (pas de période de validité)`);
    else if (tw.none) out.push(tw.v1 < a ? `TAF ${icao} trop ancien : valable ${dh(tw.v0)} → ${dh(tw.v1)}, il se termine ${dur(a - tw.v1)} avant le créneau ${dh(a)} → ${dh(b)}`
      : `TAF ${icao} trop en avance : valable ${dh(tw.v0)} → ${dh(tw.v1)}, il commence ${dur(tw.v0 - b)} après le créneau ${dh(a)} → ${dh(b)}`);
    else if (!tw.covered) out.push(`TAF ${icao} valable ${dh(tw.v0)} → ${dh(tw.v1)} : ne couvre pas ${tw.v0 > a ? `le début du créneau (${dh(a)} → ${dh(tw.v0)})` : ""}${tw.v0 > a && tw.v1 < b ? " ni " : ""}${tw.v1 < b ? `la fin du créneau (${dh(tw.v1)} → ${dh(b)})` : ""}`);
  }
  return out;
}

// Composantes d'un vent sur un cap vrai de piste (VRB : tout est pris défavorable)
export function comps(w, hdg) {
  if (w.dir === "VRB") return { head: -w.spd, cross: w.spd, crossG: w.gust ?? w.spd };
  const a = ((w.dir - hdg + 540) % 360 - 180) * Math.PI / 180;
  const r1 = x => Math.round(x * 10) / 10;
  return { head: r1(w.spd * Math.cos(a)), cross: r1(Math.abs(w.spd * Math.sin(a))), crossG: r1(Math.abs((w.gust ?? w.spd) * Math.sin(a))) };
}

const SOFT = /GR(A)?S|GRASS|TURF|GRV|GRAVEL|DIRT|SAND|SOIL|WATER|SNOW|ICE/i;
// Seuils de piste utilisables : dur, avec cap connu (vrai), LDA de l'AIP si l'app l'a, sinon longueur
export function runwayEnds(ap) {
  const out = [];
  for (const r of ap?.r || []) {
    if (SOFT.test(String(r[4] || ""))) continue;
    if (/G$/.test(r[0]) || /G$/.test(r[1])) continue;   // pistes en herbe d'OurAirports (07G…)
    const x = r[7] || null;
    const h1 = r[6] ?? (parseInt(r[0], 10) * 10 % 360), h2 = x?.he ?? (r[6] !== null && r[6] !== undefined ? (r[6] + 180) % 360 : parseInt(r[1], 10) * 10 % 360);
    const src = r[6] === null || r[6] === undefined ? "désignation" : x?.src ? "AIP" : "OurAirports";
    const lda1 = x?.le?.lda ?? null, lda2 = x?.hd?.lda ?? null;
    if (r[0]) out.push({ rwy: r[0], hdg: h1, hsrc: src, lda: lda1 ?? r[2], ldaSrc: lda1 ? "LDA AIP" : "longueur de piste" });
    if (r[1]) out.push({ rwy: r[1], hdg: h2, hsrc: src, lda: lda2 ?? r[2], ldaSrc: lda2 ? "LDA AIP" : "longueur de piste" });
  }
  return out.filter(e => Number.isFinite(e.hdg) && e.lda);
}

// Choix de piste au pire cas : pour chaque seuil, le vent le plus défavorable (moins de vent de face, puis plus de travers)
// ambiguë si vent variable, ou si le meilleur seuil n'a pas plus de 2 kt de vent de face au pire cas
export function pickRunway(ends, winds, pick = null) {
  if (!ends.length) return { none: true, why: "pas de piste connue dans l'app" };
  const c = ends.map(e => {
    const cs = winds.map(w => ({ w, ...comps(w, e.hdg) }));
    const worst = cs.length ? cs.reduce((p, q) => q.head < p.head || (q.head === p.head && q.cross > p.cross) ? q : p) : null;
    const tail = cs.length ? Math.max(0, ...cs.map(x => -x.head)) : 0, cross = cs.length ? Math.max(...cs.map(x => x.cross)) : 0, crossG = cs.length ? Math.max(...cs.map(x => x.crossG)) : 0;
    const ok = tail <= 10 && cross <= 25;
    return { ...e, worst, head: worst ? worst.head : 0, tail, cross, crossG, ok,
      lim: [tail > 10 ? `vent arrière ${tail} kt > 10 kt` : null, cross > 25 ? `travers ${cross} kt > 25 kt (volets 15)` : null].filter(Boolean) };
  });
  const usable = c.filter(x => x.ok), pool = usable.length ? usable : c;
  const sorted = [...pool].sort((p, q) => q.head - p.head || p.cross - q.cross || q.lda - p.lda);
  const best = sorted[0], second = sorted.find(x => x.rwy !== best.rwy && x.hdg !== best.hdg);
  const allVrb = winds.length > 0 && winds.every(w => w.dir === "VRB");
  let ambiguous = false, why;
  if (!winds.length) { ambiguous = true; why = "pas de vent prévu lisible"; }
  else if (allVrb) { ambiguous = true; why = "vent variable"; }
  else if (best.head <= 2) { ambiguous = true; why = `au mieux ${best.head} kt de face au pire cas (travers ou vent faible)`; }
  else if (second && best.head - second.head <= 2) { ambiguous = true; why = `${best.rwy} et ${second.rwy} à moins de 2 kt d'écart`; }
  else why = `${best.head} kt de face au pire cas`;
  const chosen = (pick && c.find(x => x.rwy === pick)) || best;
  return { rwy: chosen.rwy, sel: chosen, auto: best.rwy, ambiguous, why, picked: !!(pick && c.find(x => x.rwy === pick)), cands: c, noneOk: !usable.length };
}

export const flapsFor = r => r && r.lda < 1200 && r.crossG <= 15 ? 40 : 15;
export const flapsWhy = r => !r ? "" : r.lda >= 1200 ? `${r.ldaSrc} ${r.lda} m ≥ 1200 m` : r.crossG > 15 ? `travers ${r.crossG} kt > 15 kt (limite volets 40)` : `${r.ldaSrc} ${r.lda} m < 1200 m et travers ${r.crossG} kt ≤ 15 kt`;
export const altMass = lm => Number.isFinite(lm) ? Math.floor(lm / 100) * 100 : null;

const iso = ms => new Date(ms).toISOString().slice(0, 16) + "Z";
const clean = v => String(v ?? "").replace(/[^A-Za-z0-9,\-:.]/g, "");
// Lien d'import Guru2 : seuls les champs connus sont ajoutés
export function guruUrl(p) {
  const q = [["flightId", p.flightId], ["tailNo", p.tailNo], ["dep_icao", p.dep], ["dest_icao", p.dest], ["std", iso(p.std)], ["sta", iso(p.sta)]];
  if (Number.isFinite(p.tow)) q.push(["to_weight", Math.round(p.tow)]);
  if (p.toWind) q.push(["to_wv_w", p.toWind.dir === "VRB" ? "VRB" : String(p.toWind.dir).padStart(3, "0")], ["to_wv_v", p.toWind.spd]);
  if (Number.isFinite(p.toOat)) q.push(["to_temp_value", p.toOat]);
  if (Number.isFinite(p.toQnh)) q.push(["to_qnh_value", p.toQnh]);
  if (Number.isFinite(p.ldw)) q.push(["disp_ld_weight", Math.round(p.ldw)]);
  if (p.ldWind) q.push(["disp_ld_wv_w", p.ldWind.dir === "VRB" ? "VRB" : String(p.ldWind.dir).padStart(3, "0")], ["disp_ld_wv_v", p.ldWind.spd]);
  if (Number.isFinite(p.ldOat)) q.push(["disp_ld_temp_value", p.ldOat]);
  if (Number.isFinite(p.ldQnh)) q.push(["disp_ld_qnh_value", p.ldQnh]);
  if (p.altns?.length) q.push(["altns", p.altns.join(",")]);
  return GURU_SCHEME + "?" + q.map(([k, v]) => `${k}=${clean(v)}`).join("&");
}

// Plan complet : d = dossier, wxOf(icao) -> {m:{text}, t:{text}, src}, AIRPORTS, etd/eta (ms), masses {tow, ldw}, picks {icao: rwy}
export function guruPlan(d, wxOf, AIRPORTS, etd, eta, masses, picks = {}) {
  const H = 36e5, rows = [];
  const station = (icao, role, t0, landing) => {
    const w = wxOf(icao), mv = metarValues(w.m?.text), ends = runwayEnds(AIRPORTS[icao]);
    let winds = [], wsrc, tw = null, wet = null;
    if (landing) {
      tw = w.t ? tafWinds(w.t.text, t0 - H, t0 + H) : null;
      if (tw && !tw.none && tw.winds.length) { winds = tw.winds; wsrc = `TAF, pire cas ${iso(t0 - H).slice(11, 16)}–${iso(t0 + H).slice(11, 16)} UTC${tw.covered ? "" : " (TAF ne couvre pas tout le créneau)"}`; wet = tw.wet; }
      else if (mv.wind) { winds = [{ ...mv.wind, by: "METAR" }]; wsrc = w.t ? "METAR (TAF hors créneau ou sans vent lisible)" : "METAR (pas de TAF)"; }
      else wsrc = "aucun vent lisible";
    } else if (mv.wind) { winds = [{ ...mv.wind, by: "METAR" }]; wsrc = "dernier METAR"; }
    else wsrc = "pas de METAR";
    const pr = pickRunway(ends, winds, picks[icao]);
    const timing = timingNotes(icao, w, tw, t0 - H, t0 + H, etd, t0, landing);
    const sel = pr.sel || null;
    return { icao, role, t0, w, mv, winds, wsrc, tw, timing, wet: landing ? (tw && !tw.none ? tw.wet : null) : null, contam: tw?.contam || false,
      pr, rwy: pr.rwy, sel, wind: sel?.worst?.w || winds[0] || null, flaps: landing ? flapsFor(sel) : null, flapsWhy: landing ? flapsWhy(sel) : "" };
  };
  const dep = station(d.dep, "Takeoff", etd, false);
  const dest = station(d.dest, "LDG Dispatch destination", eta, true);
  const alts = [[d.alt1, d.altn1Min], [d.alt2, d.altn2Min]].filter(([ic]) => ic && ic !== d.dest).filter((x, i, a) => a.findIndex(y => y[0] === x[0]) === i)
    .map(([ic, mn], i) => ({ ...station(ic, `LDG Dispatch dégagement ${i + 1}`, eta + (mn || 0) * 6e4, true), mass: altMass(masses.ldw) }));
  const sta = eta;
  const url = guruUrl({ flightId: d.ppsId || d.callsign, tailNo: d.reg || d.regOfp, dep: d.dep, dest: d.dest, std: etd, sta,
    tow: masses.tow, toWind: dep.mv.wind, toOat: dep.mv.oat, toQnh: dep.mv.qnh,
    ldw: masses.ldw, ldWind: dest.wind, ldOat: dest.mv.oat, ldQnh: dest.mv.qnh, altns: alts.map(a => a.icao) });
  // même vol sans aucune donnée météo (quand la météo ne couvre pas la période du vol)
  const urlNoWx = guruUrl({ flightId: d.ppsId || d.callsign, tailNo: d.reg || d.regOfp, dep: d.dep, dest: d.dest, std: etd, sta, tow: masses.tow, ldw: masses.ldw, altns: alts.map(a => a.icao) });
  return { dep, dest, alts, url, urlNoWx, std: etd, sta };
}
