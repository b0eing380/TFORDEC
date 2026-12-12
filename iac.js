// Lecture des cartes IAC du SIA (France) : texte décodé depuis la liste d'opérations pdf.js.
// Les polices des cartes SIA n'ont pas de table Unicode ; leurs glyphes s'appellent « MTnn » (nn = code du caractère).
export async function iacGlyphs(pdfjsLib, data) {
  const pdf = await pdfjsLib.getDocument({ data, fontExtraProperties: true, verbosity: 0 }).promise;
  const pg = await pdf.getPage(1), vp = pg.getViewport({ scale: 1 }), O = pdfjsLib.OPS;
  const ol = await pg.getOperatorList();
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
  let ts = { font: null, size: 1, tc: 0, tw: 0, th: 1, tl: 0, rise: 0 }, tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0];
  const out = [];
  const dec = (font, code, uni) => { const n = font?.differences?.[code]; const m = /^MT(\d+)$/.exec(n || ""); return m ? String.fromCharCode(+m[1]) : (uni || ""); };
  const show = glyphs => {
    const font = ts.font ? pg.commonObjs.get(ts.font) : null;
    for (const g of glyphs) {
      if (typeof g === "number") { tm = mul([1, 0, 0, 1, -g / 1000 * ts.size * ts.th, 0], tm); continue; }
      if (!g) continue;
      const trm = mul(mul([ts.size * ts.th, 0, 0, ts.size, 0, ts.rise], tm), ctm);
      const ch = dec(font, g.originalCharCode, g.unicode);
      const w = (g.width || 0) / 1000 * ts.size;
      out.push({ ch, x: trm[4], y: vp.height - trm[5], h: Math.hypot(trm[2], trm[3]), rot: Math.abs(trm[1]) > 1e-3 || trm[0] < 0, w: w * Math.hypot(trm[0], trm[1]) / ts.size || 0 });
      const adv = (w + ts.tc + (g.isSpace ? ts.tw : 0)) * ts.th;
      tm = mul([1, 0, 0, 1, adv, 0], tm);
    }
  };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    switch (fn) {
      case O.save: stack.push({ ctm, ts: { ...ts } }); break;
      case O.restore: { const s = stack.pop(); if (s) { ctm = s.ctm; ts = s.ts; } break; }
      case O.transform: ctm = mul(a.length === 6 ? [...a] : Array.from(a[0]), ctm); break;
      case O.paintFormXObjectBegin: stack.push({ ctm, ts: { ...ts } }); if (a[0]) ctm = mul(Array.from(a[0]), ctm); break;
      case O.paintFormXObjectEnd: { const s = stack.pop(); if (s) { ctm = s.ctm; ts = s.ts; } break; }
      case O.beginText: tm = [1, 0, 0, 1, 0, 0]; tlm = [1, 0, 0, 1, 0, 0]; break;
      case O.setFont: ts.font = a[0]; ts.size = a[1]; break;
      case O.setCharSpacing: ts.tc = a[0]; break;
      case O.setWordSpacing: ts.tw = a[0]; break;
      case O.setHScale: ts.th = a[0] / 100; break;
      case O.setLeading: ts.tl = a[0]; break;
      case O.setTextRise: ts.rise = a[0]; break;
      case O.setTextMatrix: { const m = a.length === 6 ? [...a] : Array.from(a[0]); tm = m; tlm = [...m]; break; }
      case O.moveText: tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = [...tlm]; break;
      case O.setLeadingMoveText: ts.tl = -a[1]; tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = [...tlm]; break;
      case O.nextLine: tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); tm = [...tlm]; break;
      case O.showText: show(a[0]); break;
      case O.showSpacedText: show(a[0]); break;
      case O.nextLineShowText: tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); tm = [...tlm]; show(a[0]); break;
      case O.nextLineSetSpacingShowText: ts.tw = a[0]; ts.tc = a[1]; tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); tm = [...tlm]; show(a[2]); break;
    }
  }
  return { glyphs: out, width: vp.width, height: vp.height };
}
// regroupe les caractères en mots (même ligne, espacement < 1/3 de hauteur), en supprimant les doublons du gras simulé
export function iacWords(glyphs) {
  const seen = new Set(), G = glyphs.filter(g => !g.rot && g.ch.trim()).filter(g => { const k = g.ch + Math.round(g.x * 2) + "|" + Math.round(g.y * 2); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => Math.round(a.y * 2) - Math.round(b.y * 2) || a.x - b.x);
  const words = []; let cur = null;
  for (const g of G) {
    if (cur && Math.abs(g.y - cur.y) < 1 && g.x - cur.x1 < Math.max(1.2, g.h * 0.3) && g.x >= cur.x1 - 0.8) { cur.s += g.ch; cur.x1 = g.x + g.w; }
    else { cur = { s: g.ch, x: g.x, x1: g.x + g.w, y: g.y, h: g.h }; words.push(cur); }
  }
  return words;
}
// Tableau « MNM AD » d'une carte IAC : minima publiés pour une catégorie d'avion (PC-12 = A, OM-B)
const GROUP = /^(ILS|LOC|LOC\/DME|LPV|LNAV-VNAV|LNAV\/VNAV|LNAV|MVL\/Circling|MVL|VOR|VOR\/DME|NDB|NDB\/DME|DME|SRA|PAR|GLS|RNP|RNAV)/;
const VAL = /^(\d{3,5})(\((\d{2,5})\))?$/;
export function iacMinima(words, cat = "A") {
  const mnm = words.find(w => /^MNMAD/.test(w.s)); if (!mnm) return { err: "tableau MNM AD introuvable" };
  const hdr = words.filter(w => /^(M?DA\(H\)|RVR|VIS)$/.test(w.s) && w.y > mnm.y && w.y < mnm.y + 60);
  if (!hdr.length) return { err: "en-têtes du tableau introuvables" };
  const hy = Math.max(...hdr.map(w => w.y));
  // colonnes : DA(H) / MDA(H) / RVR / VIS de la ligne d'en-tête, plus les colonnes OCH (sur une ou plusieurs lignes) pour y ranger leurs valeurs
  const och = words.filter(w => w.s === "OCH" && w.y > mnm.y && w.y < hy + 3);
  const cols = [...hdr.filter(w => Math.abs(w.y - hy) < 3), ...och].sort((a, b) => a.x - b.x);
  const right = Math.max(...cols.map(c => c.x1)) + 12;
  const groups = words.filter(w => GROUP.test(w.s) && w.y > mnm.y + 3 && w.y < hy - 3 && w.x < right).sort((a, b) => a.x - b.x);
  const rows = words.filter(w => /^(A|B|C|D|D\/DL|DL)$/.test(w.s) && w.y > hy && w.y < hy + 60 && w.x < mnm.x + 12).sort((a, b) => a.y - b.y);
  const row = rows.find(r => r.s === cat); if (!row || !groups.length) return { err: "ligne de catégorie ou groupes introuvables" };
  const yTop = rows[0].y - 3, yBot = rows.at(-1).y + 3;
  const vals = words.filter(w => VAL.test(w.s) && w.y > yTop && w.y < yBot && w.x1 < right + 4);
  const cx = w => (w.x + w.x1) / 2;
  // une colonne = un en-tête ; une valeur appartient à la colonne dont l'en-tête est le plus proche horizontalement
  const colOf = v => cols.reduce((b, c) => Math.abs(cx(c) - cx(v)) < Math.abs(cx(b) - cx(v)) ? c : b, cols[0]);
  const cell = c => {
    const inCol = vals.filter(v => colOf(v) === c && Math.abs(cx(c) - cx(v)) < 22);
    const here = inCol.find(v => Math.abs(v.y - row.y) < 2.5);
    if (here) return { v: here, merged: false };
    // cellule fusionnée sur plusieurs catégories : une seule valeur, placée entre les lignes
    const others = inCol.filter(v => !rows.some(r => Math.abs(v.y - r.y) < 2.5));
    return others.length === 1 ? { v: others[0], merged: true } : null;
  };
  const grpOf = c => groups.reduce((b, g) => Math.abs(cx(g) - cx(c)) < Math.abs(cx(b) - cx(c)) ? g : b, groups[0]);
  const out = [];
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i]; if (!/DA\(H\)/.test(c.s)) continue;
    const nxt = cols[i + 1] && /^(RVR|VIS)$/.test(cols[i + 1].s) ? cols[i + 1] : null;   // l'OCH n'est pas une RVR
    const a = cell(c), b = nxt ? cell(nxt) : null, g = grpOf(c);
    if (!a) continue;
    const m = VAL.exec(a.v.s), r = b ? VAL.exec(b.v.s) : null;
    out.push({ app: g.s.replace(/^MVL.*/, "Circling"), mda: /^MDA/.test(c.s), alt: +m[1], h: m[3] ? +m[3] : null, vis: r ? +r[1] : null, visKind: nxt?.s || null });
  }
  return { cat, list: out };
}

// ---------- Choix de l'approche et minima retenus (OM-A 8.1.3.7) ----------
const SYSMIN = { ILS: 200, GLS: 200, PAR: 200, LPV: 200, "LNAV-VNAV": 250, "LNAV/VNAV": 250, LNAV: 250, RNP: 250, RNAV: 250, LOC: 250, "LOC/DME": 250, "VOR/DME": 250, SRA: 250, VOR: 300, "NDB/DME": 300, NDB: 350, DME: 300, Circling: 400 };
const THREE_D = /^(ILS|GLS|PAR|LPV|LNAV-VNAV|LNAV\/VNAV)$/;
// type de la table de planification 8.1.3.10.4 : B (DH < 250 ft), A3 (3D type A), A (2D), C (circling)
export function omType(app, dh) { if (app === "Circling") return "C"; if (THREE_D.test(app)) return dh < 250 ? "B" : "A3"; return "A"; }
const KEY = { ILS: /\b(ILS|GP|GLIDE ?PATH|LLZ|LOC)\b/, GLS: /\bGLS\b/, LOC: /\b(LOC|LLZ)\b/, "LOC/DME": /\b(LOC|LLZ)\b/,
  LPV: /\b(RNP|RNAV|GNSS|LPV|EGNOS|SBAS)\b/, "LNAV-VNAV": /\b(RNP|RNAV|GNSS|LNAV|BARO)\b/, LNAV: /\b(RNP|RNAV|GNSS|LNAV)\b/,
  VOR: /\bVOR\b/, "VOR/DME": /\bVOR\b/, NDB: /\bNDB\b/, "NDB/DME": /\bNDB\b/ };
const OUT = /\b(U\/S|NOT AVBL|UNSERVICEABLE|OUT OF SERVICE|WITHDRAWN|SUSPENDED|NOT AVAILABLE|UNUSABLE)\b/;
// charts : [{file, rwy, list}] ; rwy : piste visée ; notams : textes E) retenus pour ce terrain
export function pickApproach(charts, rwy, notams = []) {
  const norm = r => String(r || "").replace(/^0(?=\d)/, "").toUpperCase(), R = norm(rwy);
  const cand = [], dropped = [];
  for (const c of charts) {
    if (norm(c.rwy) !== R) continue;
    for (const a of c.list || []) {
      if (a.vis === null || a.h === null) continue;
      const dh = Math.max(a.h, SYSMIN[a.app] ?? 250, a.dh || 0);
      const k = KEY[a.app];
      const hit = t => /^LOC/.test(a.app) ? (/\b(LOC|LLZ)\b/.test(t) || (/\bILS\b/.test(t) && !/\b(GP|GLIDE ?PATH)\b/.test(t))) : k.test(t);
      const n = k ? notams.find(t => hit(t) && OUT.test(t) && (new RegExp(`RWY ?0?${R}\\b`).test(t) || !/RWY ?\d/.test(t))) : null;
      if (n) { dropped.push({ app: a.app, file: c.file, why: n.slice(0, 120) }); continue; }
      const raised = notams.find(t => /MINIMA|OCA|OCH|MDA|DA\b/.test(t) && (new RegExp(`RWY ?0?${R}\\b`).test(t)));
      cand.push({ app: a.app, file: c.file, src: c.src || "eAIP", alt: a.alt, h: a.h, dh, vis: a.vis, why: a.why, check: a.check, name: a.name, type: omType(a.app, dh), raised: raised ? raised.slice(0, 120) : null });
    }
  }
  // minima les plus bas : hauteur d'abord, puis visibilité ; l'approche indirecte seulement si rien d'autre
  const straight = cand.filter(c => c.app !== "Circling"), pool = straight.length ? straight : cand;
  pool.sort((a, b) => a.dh - b.dh || a.vis - b.vis);
  return { best: pool[0] || null, all: cand, dropped };
}
// piste face au vent parmi celles qui ont une carte ; ambigu si vent < 5 kt, variable, ou deux pistes à moins de 3 kt d'écart
export function windRunway(rwys, wind, hdgOf) {
  const m = /^(\d{3}|VRB)(\d{2,3})(G\d{2,3})?KT$/.exec(wind || "");
  if (!m) return { rwy: null, ambiguous: true, why: "vent inconnu" };
  const spd = +m[2];
  if (m[1] === "VRB") return { rwy: null, ambiguous: true, why: `vent variable ${spd} kt` };
  const sc = rwys.map(r => { const h = hdgOf(r); return { r, h, head: h === null ? null : spd * Math.cos(((+m[1] - h + 540) % 360 - 180) * Math.PI / 180) }; }).filter(x => x.head !== null).sort((a, b) => b.head - a.head);
  if (!sc.length) return { rwy: null, ambiguous: true, why: "cap de piste inconnu" };
  // piste retenue dès qu'elle a plus de 2 kt de vent de face ; deux pistes au même cap (parallèles) ne sont pas un doute
  const best = sc[0];
  if (best.head > 2) return { rwy: best.r, ambiguous: false, why: `vent ${m[1]}°/${spd} kt, ${Math.round(best.head)} kt de face` };
  return { rwy: best.r, ambiguous: true, why: spd < 3 ? `vent faible (${spd} kt)` : `vent travers (${Math.round(Math.max(best.head, 0))} kt de face au mieux)` };
}

// MSA 25 NM d'une carte IAC (cartouche « MSA ») : plus haute altitude des secteurs, en ft
export function iacMsa(words) {
  const m = words.find(w => /^MSA/.test(w.s)); if (!m) return null;
  const near = words.filter(w => w !== m && Math.abs(w.y - m.y) < 70 && Math.abs((w.x + w.x1) / 2 - (m.x + m.x1) / 2) < 70);
  const has25 = /25/.test(m.s) || near.some(w => /^25(NM)?$/.test(w.s) || /25NM/.test(w.s));
  const alts = near.map(w => /^(\d{4,5})(ft)?$/.exec(w.s)).filter(Boolean).map(r => +r[1]).filter(v => v >= 1000 && v <= 20000);
  if (!alts.length) return null;
  return { msa: Math.max(...alts), sectors: [...new Set(alts)].sort((a, b) => a - b), r25: has25 };
}

// ---------- Pistes depuis la page AD 2 de l'eAIP France : AD 2.12 (QFU vrai, dimensions) et AD 2.13 (distances déclarées) ----------
const clean = h => h.replace(/<(del|s|strike)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/<(\w+)\b[^>]*class="[^"]*(?:Deleted|deleted)[^"]*"[^>]*>[\s\S]*?<\/\1>/g, " ");
const cellsOf = tr => tr.split(/<t[dh]\b[^>]*>/i).slice(1).map(c => c.split(/<\/t[dh]>/i)[0].replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&deg;/g, "°").replace(/\s+/g, " ").trim());
function section(html, ic, n) {
  // la rubrique « AD 2.n » suivie d'un tableau (on saute les occurrences du sommaire)
  const re = new RegExp(`${ic}\\s*AD\\s*2\\.${n}\\b|AD\\s*2\\.${n}\\b`, "g"); let m;
  while ((m = re.exec(html))) {
    const rest = html.slice(m.index), next = rest.slice(10).search(new RegExp(`AD\\s*2\\.${n + 1}\\b`));
    const seg = next > 0 ? rest.slice(0, next + 10) : rest.slice(0, 60000);
    if (/<table\b/i.test(seg) && /<tr\b/i.test(seg)) return seg;
  }
  return "";
}
export function aipRunways(html0, ic) {
  const html = clean(html0), D = /^(\d{2}[LRC]?)$/;
  const rows12 = section(html, ic, 12).split(/<tr\b/i).slice(1).map(cellsOf);
  const ends = {};
  for (const c of rows12) {
    const k = c.findIndex(x => D.test(x)); if (k < 0) continue;
    const txt = c.slice(k + 1).join(" | ");
    const b = /(\d{3}(?:[.,]\d{1,2})?)\s*°/.exec(txt), dm = /(\d{3,4})\s*[x×X]\s*(\d{2,3})\b/.exec(txt);
    if (!b || !dm || ends[c[k]]) continue;
    ends[c[k]] = { rwy: c[k], brg: +b[1].replace(",", "."), len: +dm[1], wid: +dm[2] };
  }
  for (const c of section(html, ic, 13).split(/<tr\b/i).slice(1).map(cellsOf)) {
    const k = c.findIndex(x => D.test(x)); if (k < 0 || !ends[c[k]] || ends[c[k]].tora) continue;
    const v = c.slice(k + 1).map(x => /^(\d{3,4})$/.exec(x) ? +x : /^(NIL|-|–)$/i.test(x) ? null : undefined).filter(x => x !== undefined);
    if (v.length >= 4) Object.assign(ends[c[k]], { tora: v[0], toda: v[1], asda: v[2], lda: v[3] });
  }
  // paires de seuils opposés, vérifiées : désignations à 18 d'écart, QFU à 180° ± 3°, même longueur
  const num = r => parseInt(r, 10), side = r => r.slice(2), opp = { L: "R", R: "L", C: "C", "": "" };
  const pairs = [], used = new Set();
  for (const a of Object.values(ends)) {
    if (used.has(a.rwy)) continue;
    const b = Object.values(ends).find(e => !used.has(e.rwy) && e !== a && (num(e.rwy) - num(a.rwy) + 36) % 36 === 18 && side(e.rwy) === opp[side(a.rwy)]);
    if (!b) continue;
    const d = Math.abs((((b.brg - a.brg) % 360) + 360) % 360 - 180);   // écart à 180°
    if (d > 3 || a.len !== b.len) continue;
    const [lo, hi] = num(a.rwy) < num(b.rwy) ? [a, b] : [b, a];
    used.add(a.rwy); used.add(b.rwy);
    pairs.push({ le: lo, he: hi });
  }
  return pairs.length ? pairs : null;
}

// ---------- Allemagne : jeux de données AIXM de la DFS (de-data.js) → minima cat. A selon l'OM-A ----------
// OM-A 8.1.3.3 Table 8 : classe de balisage d'approche
export function alsClass(e) {
  const a = e?.als;
  if (!a) return { cls: "NALS", why: "aucune rampe d'approche dans les données DFS" };
  const [type, len, int] = a, hi = /LIH/.test(int || "");
  if (len !== null && len !== undefined) {
    if (len >= 720 && hi) return { cls: "FALS", why: `rampe ${type} ${len} m HI` };
    if (len >= 420 && hi) return { cls: "IALS", why: `rampe ${type} ${len} m HI` };
    if (len >= 210) return { cls: "BALS", why: `rampe ${type} ${len} m` };
    return { cls: "NALS", why: `rampe ${type} ${len} m (< 210 m)` };
  }
  if (type === "ALSAF" && hi) return { cls: "FALS", why: "rampe ALSAF HI (rampe complète), longueur non publiée : à vérifier", check: true };
  return { cls: "NALS", why: `rampe ${type || "?"} de longueur non publiée : NALS retenu par prudence`, check: true };
}
// OM-A Table 14 : RVR selon DH/MDH et classe de balisage
const T14 = [[210, 550, 750, 1000, 1200], [220, 550, 800, 1000, 1200], [230, 550, 800, 1000, 1200], [240, 550, 800, 1000, 1200], [250, 550, 800, 1000, 1300],
  [260, 600, 800, 1100, 1300], [280, 600, 900, 1100, 1300], [300, 650, 900, 1200, 1300], [320, 700, 1000, 1200, 1400], [340, 800, 1100, 1300, 1500],
  [360, 900, 1200, 1400, 1600], [380, 1000, 1300, 1500, 1700], [400, 1100, 1400, 1600, 1800], [420, 1200, 1500, 1700, 1900], [440, 1300, 1600, 1800, 2000],
  [460, 1400, 1700, 1900, 2100], [480, 1500, 1800, 2000, 2200], [500, 1500, 1800, 2000, 2300], [520, 1600, 1900, 2100, 2400], [540, 1700, 2000, 2200, 2400],
  [560, 1800, 2100, 2300, 2400], [580, 1900, 2200, 2400, 2400], [600, 2000, 2300, 2400, 2400], [620, 2100, 2400, 2400, 2400], [640, 2200, 2400, 2400, 2400],
  [660, 2300, 2400, 2400, 2400]];
export function table14(dh, cls) {
  const k = { FALS: 1, IALS: 2, BALS: 3, NALS: 4 }[cls];
  const row = T14.find(r => Math.ceil(dh) <= r[0]);
  return row ? row[k] : 2400;
}
const DE3D = /^(ILS|LPV|LNAV-VNAV)$/;
// e : entrée DE (app, alt, h, off, via) ; end : sens de piste DE ; elev : altitude terrain ; list : toutes les entrées de la piste
export function deMinima(e, end, elev, list = []) {
  const why = [];
  if (e.app === "Circling") {
    const prev = list.filter(x => x.app === e.via).map(x => deMinima(x, end, elev).dh)[0] || 0;
    const dh = Math.max(e.h, SYSMIN.Circling, prev);   // OM-A 8.1.3.8.1 : OCH, Table 16 (cat. A 400 ft), DH/MDH de l'approche initiale
    why.push(`MDH = max(OCH ${e.h}, Table 16 : 400${prev ? `, approche ${e.via} ${prev}` : ""}) ; VIS Table 16 cat. A 1500 m`);
    return { app: "Circling", alt: e.alt, h: e.h, dh, vis: 1500, why };
  }
  const pa = /^ILS_PRECISION/.test(end?.pa || "");
  const dh = Math.max(e.h, SYSMIN[e.app] ?? 250, pa ? 200 : 250);   // OM-A 8.1.3.7.1 (Tables 12 et 13)
  const L = alsClass(end), t131 = pa ? 550 : 750, t14 = table14(dh, L.cls);
  const off = e.off ?? 99, t15 = DE3D.test(e.app) ? (off <= 15 ? 0 : 800) : (off <= 15 ? 750 : 1000);   // Table 15, multipilote
  let vis = Math.max(t131, t14, t15);
  why.push(`DH ${dh} = max(OCH ${e.h}, système ${SYSMIN[e.app] ?? 250}, piste ${pa ? "PA cat. I 200" : "NPA 250"})`);
  why.push(`RVR = max(Table 13.1 ${t131}, Table 14 ${L.cls} ${t14}, Table 15 ${t15 || (end?.tdz && end?.cl ? "sans limite (TDZ + axe)" : "sans limite (FD/AP jusqu'à la DH)")}${off > 15 && off !== 99 ? `, décalage ${off}°` : ""})${vis > 1500 ? " limité à 1500 m (cat. A)" : ""} ; ${L.why}`);
  if (vis > 1500) vis = 1500;
  return { app: e.app, alt: e.alt, h: e.h, dh, vis, why, check: !!L.check };
}
// cartes au format de pickApproach à partir des données DFS d'un terrain
export function deCharts(ad, airportsElev) {
  if (!ad?.c) return [];
  const ends = {}; for (const r of ad.r || []) for (const e of r.ends) ends[e.d] = e;
  return Object.entries(ad.c).map(([rwy, list]) => ({ rwy, file: null, src: "DFS",
    list: list.map(e => { const m = deMinima(e, ends[rwy], ad.e ?? airportsElev, list); return { app: m.app, alt: m.alt, h: m.h, dh: m.dh, vis: m.vis, why: m.why, check: m.check, name: e.name }; }) }));
}

// ---------- Espagne : fiche AD 2 HTML de l'AIP ENAIRE (pistes, distances déclarées, balisage d'approche) ----------
const esText = h => h.replace(/<span[^>]*class="[^"]*\bdeletion\b[^"]*"[^>]*>[\s\S]*?<\/span>/g, "")   // valeurs supprimées (barrées)
  .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const esSection = (h, cls) => { const m = new RegExp(`<section class="${cls}"[\\s\\S]*?</section>`).exec(h); return m ? m[0] : ""; };
const esRows = sec => [...sec.replace(/<tfoot[\s\S]*?<\/tfoot>/g, "").matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map(r => [...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map(c => esText(c[1])));
// classe de balisage d'approche (OM-A Table 8) à partir du texte « Approach » de la fiche
export function esAlsClass(txt) {
  const t = (txt || "").toUpperCase(), m = /(\d{3,4})\s*M\b/.exec(t), len = m ? +m[1] : null, hi = /\bLIH\b/.test(t);
  if (!t || /^NO\.?$|THRESHOLD IDENTIFICATION|^NIL/.test(t) && !len) return { cls: "NALS", why: `balisage d'approche : ${txt || "aucun"}` };
  if (len === null) return { cls: "NALS", why: `balisage d'approche « ${txt} » sans longueur : NALS retenu par prudence`, check: true };
  if (len >= 720 && hi) return { cls: "FALS", why: `balisage d'approche ${len} m HI (${txt})` };
  if (len >= 420 && hi) return { cls: "IALS", why: `balisage d'approche ${len} m HI (${txt})` };
  if (len >= 210) return { cls: "BALS", why: `balisage d'approche ${len} m (${txt})` };
  return { cls: "NALS", why: `balisage d'approche ${len} m (< 210 m)` };
}
export function esRunways(html) {
  const ends = {};
  for (const c of esRows(esSection(html, "caracteristicas_fisicas_pista"))) {
    const d = /^(\d{2}[LRC]?)\b/.exec(c[0] || ""), b = /(\d{3}(?:\.\d+)?)\s*°\s*GEO/.exec(c[1] || ""), dm = /(\d{3,4})\s*x\s*(\d{2,3})/.exec(c[2] || ""), th = /\/\s*(\d+)\s*ft/.exec(c[4] || "");
    if (d && b && dm) ends[d[1]] = { rwy: d[1], brg: +b[1], len: +dm[1], wid: +dm[2], thr: th ? +th[1] : null };
  }
  for (const c of esRows(esSection(html, "distancias_declaradas"))) {
    const d = /^(\d{2}[LRC]?)$/.exec((c[0] || "").replace(/\s*\(\d+\)/g, "").trim()); if (!d || !ends[d[1]]) continue;
    const n = c.slice(1, 5).map(x => { const v = /^(\d{3,4})\b/.exec(x); return v ? +v[1] : null; });
    Object.assign(ends[d[1]], { tora: n[0], toda: n[1], asda: n[2], lda: n[3] });
  }
  for (const tb of esSection(html, "iluminacion_aproximacion_pista").match(/<table[\s\S]*?<\/table>/g) || []) {
    const rows = esRows(tb), r = rows.find(x => x[1] === "Runway" || x[1] === "Pista"), a = rows.find(x => x[1] === "Approach" || x[1] === "Aproximación");
    const tz = rows.find(x => /Touchdown zone|Zona de toma de contacto/.test(x[1] || "")), cl = rows.find(x => /centre line|eje de pista/i.test(x[1] || ""));
    const e = r && ends[r[2]]; if (!e) continue;
    e.alsTxt = a ? a[2] : ""; e.als = esAlsClass(e.alsTxt);
    e.tdz = !!tz && !/^No\.?$/i.test(tz[2]); e.cl = !!cl && !/^No\.?$/i.test(cl[2]);
    e.pa = /PRECI?SS?ION CAT/i.test(e.alsTxt) ? "ILS_PRECISION_CAT_I" : null;
  }
  // paires de seuils opposés vérifiées (désignations à 18 d'écart, QFU à 180° ± 3°)
  const num = r => parseInt(r, 10), pairs = [], used = new Set();
  for (const a of Object.values(ends)) {
    if (used.has(a.rwy)) continue;
    const b = Object.values(ends).find(e => e !== a && !used.has(e.rwy) && (num(e.rwy) - num(a.rwy) + 36) % 36 === 18);
    if (!b || Math.abs((((b.brg - a.brg) % 360) + 360) % 360 - 180) > 3) continue;
    const [lo, hi] = num(a.rwy) < num(b.rwy) ? [a, b] : [b, a]; used.add(a.rwy); used.add(b.rwy); pairs.push({ le: lo, he: hi });
  }
  const el = /Elevation\s*\|?\s*[\d.]+\s*m\s*\/\s*(\d+)\s*ft/.exec(esText(esSection(html, "datos_geograficos")).replace(/\s+/g, " "));
  return pairs.length ? { pairs, elev: el ? +el[1] : null } : null;
}

// ---------- Royaume-Uni : tableau OCA(OCH) des cartes d'approche NATS (PDF en texte) ----------
// lignes de texte reconstituées (éléments pdf.js regroupés par hauteur puis triés de gauche à droite)
export function textLines(items) {
  const rows = [];
  for (const it of items) { if (!it.str?.trim()) continue; const y = it.transform[5], x = it.transform[4];
    let r = rows.find(r => Math.abs(r.y - y) < 2.5); if (!r) rows.push(r = { y, it: [] }); r.it.push({ x, s: it.str }); }
  return rows.sort((a, b) => b.y - a.y).map(r => r.it.sort((a, b) => a.x - b.x).map(i => i.s).join(" ").replace(/\s+/g, " ").trim());
}
const UK_APP = [[/LNAV\s*\/\s*VNAV/, "LNAV-VNAV"], [/\bLPV\b/, "LPV"], [/\bLNAV\b/, "LNAV"], [/\bILS\b/, "ILS"], [/\bLOC\b/, "LOC"], [/\bVOR\b/, "VOR"], [/\bNDB\b/, "NDB"],
  [/Total Area|VM\s*\(C\)|CIRCLING/i, "Circling"]];
// thr : altitude du seuil, ad : altitude du terrain (contrôles OCA − OCH)
export function ukMinima(lines, thr, ad) {
  const out = [], why = [];
  for (const l of lines) {
    const vals = [...l.matchAll(/\b(\d{3,4})\s*\((\d{2,4})\)/g)]; if (!vals.length) continue;
    const label = l.slice(0, vals[0].index), app = UK_APP.find(([re]) => re.test(label))?.[1]; if (!app) continue;
    if (/GP\s*(INOP|U\/S)|GLIDE ?PATH (INOP|U\/S)/i.test(label)) continue;
    const alt = +vals[0][1], h = +vals[0][2], ref = app === "Circling" ? ad : thr;   // colonne A = première valeur de la ligne
    const ok = ref === null || ref === undefined ? null : Math.abs(alt - h - ref) <= 1;
    if (ok === false) { why.push(`${app} : ${alt}(${h}) incohérent avec l'altitude ${app === "Circling" ? "du terrain" : "du seuil"} ${ref} ft, ignoré`); continue; }
    if (!out.some(o => o.app === app)) out.push({ app, alt, h, checked: ok === true });
  }
  return { list: out, why };
}
// fiche AD 2 de l'eAIP NATS : valeurs suivies de balises cachées « TABLE;CHAMP;id » (AD 2.12, 2.13, 2.14, 2.24)
const ukTokens = h => h.split(/<[^>]+>/).map(t => t.replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()).filter(Boolean);
const UK_TAG = /^(T[A-Z_]+);([A-Za-z_:0-9.]+);(\d+)$/;
function ukPairs(toks) { const out = []; toks.forEach((t, i) => { const m = UK_TAG.exec(t); if (m && i > 0 && !UK_TAG.test(toks[i - 1])) out.push({ v: toks[i - 1], t: m[1], f: m[2], id: m[3] }); }); return out; }
const ukSect = (h, ic, n) => { const a = h.indexOf(`id="${ic}-AD-2.${n}"`); if (a < 0) return "";   // bloc <div id="EGAA-AD-2.12">
  const b = h.indexOf(`id="${ic}-AD-2.`, a + 10); return h.slice(a, b > 0 ? b : a + 200000); };
export function ukAd2(html, ic) {
  const ends = {}; let cur = null;
  for (const p of ukPairs(ukTokens(ukSect(html, ic, 12)))) {
    if (p.t === "TRWY_DIRECTION" && p.f === "TXT_DESIG") { cur = ends[p.v] = ends[p.v] || { rwy: p.v }; continue; }
    if (!cur) continue;
    if (p.f === "VAL_TRUE_BRG" && cur.brg === undefined) cur.brg = parseFloat(p.v);
    else if (p.t === "TRWY" && p.f === "VAL_LEN" && !cur.len) cur.len = +p.v;
    else if (p.t === "TRWY" && p.f === "VAL_WID" && !cur.wid) cur.wid = +p.v;
    else if (p.t === "TRWY_CLINE_POINT" && p.f === "VAL_ELEV" && cur.thr === undefined) cur.thr = Math.round(parseFloat(p.v));
  }
  cur = null;
  for (const p of ukPairs(ukTokens(ukSect(html, ic, 13)))) {
    if (p.t === "TRWY_DIRECTION" && p.f === "TXT_DESIG") { cur = ends[p.v] && !ends[p.v].dd ? (ends[p.v].dd = [], ends[p.v]) : null; continue; }   // 1re ligne = pleine longueur
    if (cur && p.t === "TRWY_DIRECTION_DECL_DIST" && p.f === "VAL_DIST" && cur.dd.length < 4) cur.dd.push(+p.v || null);
  }
  for (const e of Object.values(ends)) if (e.dd?.length === 4) [e.tora, e.toda, e.asda, e.lda] = e.dd;
  cur = null;
  for (const p of ukPairs(ukTokens(ukSect(html, ic, 14)))) {
    if (p.t === "TRWY_DIRECTION" && p.f === "TXT_DESIG") { cur = ends[p.v] || null; continue; }
    if (!cur || p.t !== "TRWY_DIRECTION_ALS") continue;
    if (p.f === "VAL_LEN") cur.alsLen = +p.v; else if (p.f === "CODE_INTST") cur.alsHi = /high/i.test(p.v); else if (/^ANNOTATION/.test(p.f)) cur.alsTxt = p.v;
  }
  for (const e of Object.values(ends)) e.als = e.alsLen ? ["UK", e.alsLen, e.alsHi ? "LIH" : ""] : null;
  // cartes d'approche (AD 2.24) : titre et fichier PDF
  const charts = [];
  let last = null;   // une ligne pour le titre, la suivante pour le lien
  for (const tr of ukSect(html, ic, 24).match(/<tr\b[\s\S]*?<\/tr>/g) || []) {
    const f = /href="[^"]*?(graphics\/\d+\.pdf)"/.exec(tr), t = ukTokens(tr).join(" ");
    if (!f) { last = /^(.*?)\s*-\s*ICAO$/.exec(t)?.[1] || t; continue; }
    const name = /^INSTRUMENT APPROACH CHART\s+(.+)$/.exec(last || "")?.[1]; last = null;
    if (!name || /\bSRA\b|CODING/.test(name)) continue;
    const rwy = /RWY\s*(\d{2}[LRC]?)/.exec(name); charts.push({ name, rwy: rwy ? rwy[1] : null, file: f[1] });
  }
  const num = r => parseInt(r, 10), pairs = [], used = new Set();
  for (const a of Object.values(ends)) {
    if (used.has(a.rwy) || a.brg === undefined || !a.len) continue;
    const b = Object.values(ends).find(e => e !== a && !used.has(e.rwy) && e.brg !== undefined && (num(e.rwy) - num(a.rwy) + 36) % 36 === 18);
    if (!b || Math.abs((((b.brg - a.brg) % 360) + 360) % 360 - 180) > 3) continue;
    const [lo, hi] = num(a.rwy) < num(b.rwy) ? [a, b] : [b, a]; used.add(a.rwy); used.add(b.rwy); pairs.push({ le: lo, he: hi });
  }
  const ev = ukPairs(ukTokens(html)).find(p => p.t === "TAD_HP" && p.f === "VAL_ELEV");
  return { pairs, elev: ev ? Math.round(parseFloat(ev.v)) : null, charts };
}
