// TFORDEC – vue satellite du départ et zones d'atterrissage forcé (panne moteur sous la TOSA)
// Données : OpenStreetMap (champs, eau, grandes routes, géométrie de piste) via le relais ; image : Mapbox Satellite.
// Aide à la préparation uniquement : OSM ne montre ni lignes électriques, ni clôtures, ni fossés, ni cultures hautes.

export const NM = 1852, AHEAD = 2 * NM, SECTOR = 30;   // 2 NM devant l'extrémité de piste, ±30° de l'axe
const R = 6371008.8, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

// repère local (mètres) autour d'un point
export function local(o) {
  const kx = R * Math.cos(rad(o.lat)) * Math.PI / 180, ky = R * Math.PI / 180;
  return { xy: p => ({ x: (p.lon - o.lon) * kx, y: (p.lat - o.lat) * ky }), ll: q => ({ lat: o.lat + q.y / ky, lon: o.lon + q.x / kx }) };
}
export const bearing = (a, b) => { const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
  return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; };
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// zone à interroger (s, w, n, e) : piste + 2 NM devant, ±1,2 NM de chaque côté
export function queryBox(arp, hdg, lenM) {
  const L = local(arp), u = { x: Math.sin(rad(hdg)), y: Math.cos(rad(hdg)) }, v = { x: u.y, y: -u.x };
  const pts = [];
  for (const a of [-(lenM / 2 + 300), lenM / 2 + AHEAD + 300]) for (const c of [-1.2 * NM, 1.2 * NM]) pts.push(L.ll({ x: u.x * a + v.x * c, y: u.y * a + v.y * c }));
  const la = pts.map(p => p.lat), lo = pts.map(p => p.lon);
  return [Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)].map(x => +x.toFixed(4));
}

// piste OSM correspondant à la désignation : seuil de départ (thr) et extrémité (der) dans le sens du décollage
export function osmRunway(els, rwy, hdg) {
  const n = parseInt(rwy, 10), side = rwy.slice(2);
  const ways = els.filter(e => e.type === "way" && e.tags?.aeroway === "runway" && e.geometry?.length >= 2);
  const fit = w => (w.tags.ref || "").split(/[\/\s;]+/).some(r => parseInt(r, 10) === n && r.replace(/^\d+/, "") === side);
  const w = ways.find(fit) || ways.find(x => { const g = x.geometry, b = bearing(g[0], g[g.length - 1]); return angDiff(b, hdg) < 10 || angDiff(b, hdg + 180) < 10; });
  if (!w) return null;
  const a = w.geometry[0], b = w.geometry[w.geometry.length - 1], fwd = angDiff(bearing(a, b), hdg) < 90;
  const thr = fwd ? a : b, der = fwd ? b : a;
  return { thr: { lat: thr.lat, lon: thr.lon }, der: { lat: der.lat, lon: der.lon }, hdg: bearing(thr, der), ref: w.tags.ref || "" };
}

// polygones fermés (chemins et membres extérieurs des relations) et lignes, avec leur nature
function shapes(els) {
  const out = [];
  const kind = t => /^(farmland|meadow|grass)$/.test(t.landuse || "") ? "champ"
    : t.natural === "water" || t.waterway === "riverbank" || t.natural === "coastline" ? "eau"
    : /^(motorway|trunk|primary)$/.test(t.highway || "") ? "route" : t.aeroway === "aerodrome" || t.landuse === "airport" ? "aerodrome" : null;
  for (const e of els) {
    const k = e.tags ? kind(e.tags) : null; if (!k) continue;
    if (e.type === "way" && e.geometry) out.push({ k, pts: e.geometry, line: k === "route", tags: e.tags });
    else if (e.type === "relation" && e.members) for (const m of e.members) if (m.role === "outer" && m.geometry) out.push({ k, pts: m.geometry, line: false, tags: e.tags });
  }
  return out;
}

// analyse : chaque forme ramenée au repère « le long de l'axe / en travers » depuis l'extrémité de piste
// enveloppe convexe et plus petit rectangle orienté (côtés de l'enveloppe) : longueur, largeur, orientation de la forme
function hull(P) {
  const p = [...P].sort((a, b) => a.a - b.a || a.c - b.c), cr = (o, a, b) => (a.a - o.a) * (b.c - o.c) - (a.c - o.c) * (b.a - o.a), lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
export function minRect(pts) {
  const H = hull(pts); if (H.length < 3) return null; let best = null;
  for (let i = 0; i < H.length; i++) {
    const p = H[i], q = H[(i + 1) % H.length], ang = Math.atan2(q.c - p.c, q.a - p.a), ca = Math.cos(ang), sa = Math.sin(ang);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const r of H) { const x = r.a * ca + r.c * sa, y = -r.a * sa + r.c * ca; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const area = (x1 - x0) * (y1 - y0); if (best && area >= best.area) continue;
    let L = x1 - x0, W = y1 - y0, phi = ang; if (W > L) { [L, W] = [W, L]; phi += Math.PI / 2; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    best = { area, L, W, phi, ca: cx * ca - cy * sa, cc: cx * sa + cy * ca };
  }
  // orientation ramenée à ±90° autour de l'axe de décollage
  let d = deg(best.phi); d = ((d + 90) % 180 + 180) % 180 - 90; best.rel = d; best.phi = rad(d);
  return best;
}
export const NEAR_MIN = 550;   // on cherche au-delà de 0,3 NM après l'extrémité de piste (et au-delà de l'emprise de l'aérodrome)
export const MAX_REL = 35;     // écart maximal entre l'orientation d'un champ (ou d'une route, d'un fleuve) et l'axe de décollage
export function landingZones(els, rw, wind = null) {
  const L = local(rw.der), h = rad(rw.hdg), u = { x: Math.sin(h), y: Math.cos(h) }, v = { x: u.y, y: -u.x };
  const toAC = p => { const q = L.xy(p); return { a: q.x * u.x + q.y * u.y, c: q.x * v.x + q.y * v.y }; };
  const toLL = (a, c) => L.ll({ x: u.x * a + v.x * c, y: u.y * a + v.y * c });
  const tan = Math.tan(rad(SECTOR));
  const dens = q0 => { const q = []; q0.forEach((p, i) => { q.push(p); const n = q0[i + 1]; if (!n) return; const k = Math.floor(Math.hypot(n.a - p.a, n.c - p.c) / 40);
    for (let j = 1; j < k; j++) q.push({ a: p.a + (n.a - p.a) * j / k, c: p.c + (n.c - p.c) * j / k }); }); return q; };
  const S = shapes(els);
  let start = NEAR_MIN;
  for (const s of S.filter(x => x.k === "aerodrome")) for (const p of dens(s.pts.map(toAC))) if (Math.abs(p.c) < 300 && p.a > start && p.a < 2000) start = p.a;
  start = Math.min(start + 50, 2000);
  const inSector = q => q.a >= start && q.a <= AHEAD && Math.abs(q.c) <= q.a * tan + 150;
  // vent de face pour un atterrissage dans l'orientation de la zone (sens vers l'avant)
  const headw = relDeg => wind && wind.dir !== null && wind.kt ? Math.round(wind.kt * Math.cos(rad(wind.dir - (rw.hdg + relDeg)))) : null;
  const cand = [];
  for (const s of S) {
    if (s.k === "aerodrome") continue;
    const inn = dens(s.pts.map(toAC)).filter(inSector);
    if (inn.length < 2) continue;
    let R;
    if (s.line) {   // route : direction de la portion dans le secteur
      const a = inn[0], b = inn[inn.length - 1], len = Math.hypot(b.a - a.a, b.c - a.c); if (len < 300) continue;
      let d = deg(Math.atan2(b.c - a.c, b.a - a.a)); d = ((d + 90) % 180 + 180) % 180 - 90;
      R = { L: len, W: 60, rel: d, phi: rad(d), ca: (a.a + b.a) / 2, cc: (a.c + b.c) / 2 };
    } else R = minRect(inn);
    if (!R) continue;
    const kind = s.line ? "route" : s.k, squarish = R.L < 2 * R.W;
    const usable = Math.abs(R.rel) <= MAX_REL ? R.L : squarish ? R.W : 0;   // longueur utilisable dans un sens proche de l'axe
    if (usable < 300) continue;
    if (kind === "champ" && R.W < 40) continue;
    if (kind === "eau" && R.W < 50) continue;
    // carré dessiné : la zone elle-même (orientée), limitée à 1000 m de long côté piste
    const Lb = Math.min(R.L, 1000), ex = { a: Math.cos(R.phi), c: Math.sin(R.phi) }, ey = { a: -ex.c, c: ex.a };
    let ca = R.ca, cc = R.cc;
    if (R.L > 1000) { const sgn = ex.a >= 0 ? -1 : 1; ca += sgn * ex.a * (R.L - Lb) / 2; cc += sgn * ex.c * (R.L - Lb) / 2; }
    const Wb = kind === "route" ? 60 : R.W, corner = (i, j) => ({ a: ca + ex.a * i * Lb / 2 + ey.a * j * Wb / 2, c: cc + ex.c * i * Lb / 2 + ey.c * j * Wb / 2 });
    const C = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    const relUse = Math.abs(R.rel) <= MAX_REL ? R.rel : 0;
    const z = { kind, prio: kind === "champ" ? 1 : kind === "eau" ? 2 : 3, len: Math.round(usable), wid: kind === "route" ? null : Math.round(R.W), rel: Math.round(relUse),
      a0: Math.min(...C.map(p => p.a)), a1: Math.max(...C.map(p => p.a)), c0: Math.min(...C.map(p => p.c)), c1: Math.max(...C.map(p => p.c)),
      C, box: C.map(p => toLL(p.a, p.c)), name: kind === "route" ? (s.tags.ref ? (/^\d/.test(s.tags.ref) ? "route " + s.tags.ref : s.tags.ref) : s.tags.name || s.tags.highway) : s.tags.name || s.tags.landuse || s.tags.natural || "",
      head: headw(relUse) };
    const am = ca, cm = cc; z.dist = Math.max(0, Math.round(z.a0)); z.off = Math.round(Math.abs(deg(Math.atan2(cm, am)))); z.side = cm > 20 ? "droite" : cm < -20 ? "gauche" : "dans l'axe";
    // note : longueur (jusqu'à 1000 m) − 8 par degré d'orientation − 6 par degré d'écart à l'axe + 4 par kt de vent de face (± 15 kt)
    z.score = Math.min(z.len, 1000) - 8 * Math.abs(z.rel) - 6 * z.off + 4 * Math.max(-15, Math.min(15, z.head ?? 0));
    cand.push(z);
  }
  cand.sort((p, q) => p.prio - q.prio || q.score - p.score || p.dist - q.dist);
  // recouvrement réel de deux rectangles orientés (axes séparateurs)
  const over = (p, q) => { for (const P of [p.C, q.C]) for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], n = { a: b.c - a.c, c: a.a - b.a };
      const pr = X => X.C.map(k => k.a * n.a + k.c * n.c); const x = pr(p), y = pr(q);
      if (Math.max(...x) < Math.min(...y) || Math.max(...y) < Math.min(...x)) return false; } return true; };
  const pick = [];
  for (const [k, n] of [["champ", 3], ["eau", 1], ["route", 1]]) { let c = 0; for (const z of cand) if (z.kind === k && c < n && !pick.some(p => over(p, z))) { pick.push(z); c++; } }
  return { zones: pick, total: cand.length, start: Math.round(start), end: toLL(AHEAD, 0), sector: [toLL(AHEAD, -AHEAD * tan), toLL(AHEAD, AHEAD * tan)], near: [toLL(start, -start * tan - 150), toLL(start, start * tan + 150)] };
}

// image Mapbox (monde de 512 px au zoom 0) : centre et zoom pour contenir les points
const mx = lon => (lon + 180) / 360, my = lat => { const s = Math.sin(rad(lat)); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
export function frame(points, W, H, pad = 40) {
  const xs = points.map(p => mx(p.lon)), ys = points.map(p => my(p.lat));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const z = Math.min(16, Math.floor(Math.log2(Math.min((W - 2 * pad) / ((x1 - x0) * 512), (H - 2 * pad) / ((y1 - y0) * 512))) * 4) / 4);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, S = 512 * 2 ** z;
  const lon = cx * 360 - 180, lat = deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))));
  return { lat: +lat.toFixed(6), lon: +lon.toFixed(6), z, px: p => ({ x: W / 2 + (mx(p.lon) - cx) * S, y: H / 2 + (my(p.lat) - cy) * S }) };
}

// ---------- Cartes vectorielles Mapbox Streets v8 (tuiles MVT) : même données qu'OpenStreetMap, serveurs Mapbox ----------
// lecteur protobuf minimal
function pbf(buf) {
  let p = 0; const b = buf;
  const varint = () => { let r = 0, s = 1, c; do { c = b[p++]; r += (c & 0x7f) * s; s *= 128; } while (c >= 0x80); return r; };
  const skip = w => { if (w === 0) varint(); else if (w === 1) p += 8; else if (w === 2) { const l = varint(); p += l; } else if (w === 5) p += 4; else throw new Error("protobuf"); };
  return { get pos() { return p; }, set pos(v) { p = v; }, varint, skip, end: () => p >= b.length,
    bytes: () => { const l = varint(), s = b.subarray(p, p + l); p += l; return s; },
    f32: () => { const v = new DataView(b.buffer, b.byteOffset + p, 4).getFloat32(0, true); p += 4; return v; },
    f64: () => { const v = new DataView(b.buffer, b.byteOffset + p, 8).getFloat64(0, true); p += 8; return v; } };
}
const td = new TextDecoder(), zz = n => (n % 2 ? -(n + 1) / 2 : n / 2);
const packed = r => { const s = r.bytes(), q = pbf(s), out = []; while (!q.end()) out.push(q.varint()); return out; };
export function decodeMvt(buf) {
  const r = pbf(buf), layers = {};
  while (!r.end()) {
    const k = r.varint(), f = k >> 3, w = k & 7;
    if (f !== 3 || w !== 2) { r.skip(w); continue; }
    const L = pbf(r.bytes()), lay = { name: "", extent: 4096, keys: [], vals: [], feats: [] };
    while (!L.end()) {
      const k2 = L.varint(), f2 = k2 >> 3, w2 = k2 & 7;
      if (f2 === 1 && w2 === 2) lay.name = td.decode(L.bytes());
      else if (f2 === 3 && w2 === 2) lay.keys.push(td.decode(L.bytes()));
      else if (f2 === 5 && w2 === 0) lay.extent = L.varint();
      else if (f2 === 4 && w2 === 2) { const V = pbf(L.bytes()); let v = null;
        while (!V.end()) { const k3 = V.varint(), f3 = k3 >> 3, w3 = k3 & 7;
          if (f3 === 1) v = td.decode(V.bytes()); else if (f3 === 2) v = V.f32(); else if (f3 === 3) v = V.f64(); else if (f3 === 4 || f3 === 5) v = V.varint(); else if (f3 === 6) v = zz(V.varint()); else if (f3 === 7) v = !!V.varint(); else V.skip(w3); }
        lay.vals.push(v); }
      else if (f2 === 2 && w2 === 2) { const F = pbf(L.bytes()), ft = { id: null, type: 0, tags: [], geom: [] };
        while (!F.end()) { const k4 = F.varint(), f4 = k4 >> 3, w4 = k4 & 7;
          if (f4 === 1 && w4 === 0) ft.id = F.varint(); else if (f4 === 2 && w4 === 2) ft.tags = packed(F); else if (f4 === 3 && w4 === 0) ft.type = F.varint(); else if (f4 === 4 && w4 === 2) ft.geom = packed(F); else F.skip(w4); }
        lay.feats.push(ft); }
      else L.skip(w2);
    }
    layers[lay.name] = { extent: lay.extent, features: lay.feats.map(ft => {
      const props = {}; for (let i = 0; i + 1 < ft.tags.length; i += 2) props[lay.keys[ft.tags[i]]] = lay.vals[ft.tags[i + 1]];
      const rings = []; let x = 0, y = 0, cur = null;
      for (let i = 0; i < ft.geom.length;) { const c = ft.geom[i++], cmd = c & 7, n = c >> 3;
        if (cmd === 7) { if (cur && cur.length) cur.push(cur[0]); continue; }
        for (let j = 0; j < n; j++) { x += zz(ft.geom[i++]); y += zz(ft.geom[i++]); if (cmd === 1) rings.push(cur = []); cur.push([x, y]); } }
      return { id: ft.id, type: ft.type, props, rings }; }) };
  }
  return layers;
}
// tuiles z/x/y couvrant la zone [s, w, n, e]
const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z), lat2y = (lat, z) => Math.floor((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2 * 2 ** z);
export function tilesFor(b, z = 14) { const out = []; for (let x = lon2x(b[1], z); x <= lon2x(b[3], z); x++) for (let y = lat2y(b[2], z); y <= lat2y(b[0], z); y++) out.push({ z, x, y }); return out; }
const t2ll = (z, tx, ty, px, py, ext) => { const n = 2 ** z, X = (tx + px / ext) / n, Y = (ty + py / ext) / n;
  return { lat: deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * Y)))), lon: X * 360 - 180 }; };
// éléments au format Overpass (champs, eau, grandes routes, pistes), morceaux d'un même objet réunis d'une tuile à l'autre
export function mvtElements(tiles) {
  const parts = [];
  for (const t of tiles) for (const [lname, L] of Object.entries(t.layers)) for (const f of L.features) {
    const P = f.props; let tags = null;
    if (lname === "landuse") { const ty = String(P.type || ""), cl = String(P.class || "");
      if (cl === "airport" || ty === "aerodrome") tags = { aeroway: "aerodrome" };
      else if (/^(farmland|meadow|grass|grassland)$/.test(ty) || (!ty && /^(agriculture|grass)$/.test(cl))) tags = { landuse: ty === "grassland" ? "meadow" : ty || (cl === "grass" ? "grass" : "farmland") }; }
    else if (lname === "water" && f.type === 3) tags = { natural: "water" };
    else if (lname === "road" && f.type === 2 && /^(motorway|trunk|primary)$/.test(P.class || "")) tags = { highway: P.class, ref: P.ref || undefined, name: P.name || undefined };
    else if (lname === "aeroway" && P.type === "runway") tags = { aeroway: "runway", ref: P.ref || undefined };
    if (!tags) continue;
    const ll = r => r.map(([x, y]) => t2ll(t.z, t.x, t.y, x, y, L.extent));
    if (f.type === 3 && !tags.aeroway?.startsWith("runway")) {
      // un objet peut regrouper plusieurs polygones : chaque anneau extérieur (aire positive) devient une forme
      for (const r of f.rings) { let A = 0; for (let i = 0; i + 1 < r.length; i++) A += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
        if (A > 0) parts.push({ lname, id: f.id, tile: `${t.x}/${t.y}`, tags, geometry: ll(r), poly: true }); }
    } else parts.push({ lname, id: f.id, tile: `${t.x}/${t.y}`, tags, geometry: ll(f.rings.flat()), poly: f.type === 3 });
  }
  // morceaux d'un même polygone coupé par le bord des tuiles : même identifiant, tuiles différentes, emprises qui se touchent
  const bb = g => { const la = g.map(p => p.lat), lo = g.map(p => p.lon); return [Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)]; };
  const up = parts.map((_, i) => i), find = i => up[i] === i ? i : (up[i] = find(up[i]));
  const boxes = parts.map(p => bb(p.geometry)), eps = 0.0003;
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if (!a.id || a.id !== b.id || a.lname !== b.lname || a.tile === b.tile) continue;
    const A = boxes[i], B = boxes[j];
    if (A[0] - eps <= B[2] && B[0] - eps <= A[2] && A[1] - eps <= B[3] && B[1] - eps <= A[3]) up[find(i)] = find(j);
  }
  const groups = new Map();
  parts.forEach((p, i) => { const r = find(i), g = groups.get(r); if (g) g.geometry.push(...p.geometry); else groups.set(r, { type: "way", tags: p.tags, geometry: [...p.geometry], poly: p.poly }); });
  const out = [...groups.values()];
  for (const e of out) if (e.tags.aeroway === "runway" && e.geometry.length > 2) {   // piste en surface : les deux points les plus éloignés = les extrémités
    let best = [e.geometry[0], e.geometry[1]], dm = -1; const L = local(e.geometry[0]);
    for (const a of e.geometry) for (const c of e.geometry) { const p = L.xy(a), q = L.xy(c), dd = (p.x - q.x) ** 2 + (p.y - q.y) ** 2; if (dd > dm) { dm = dd; best = [a, c]; } }
    e.geometry = best; }
  return out;
}
