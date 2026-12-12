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
    : /^(motorway|trunk|primary)$/.test(t.highway || "") ? "route" : null;
  for (const e of els) {
    const k = e.tags ? kind(e.tags) : null; if (!k) continue;
    if (e.type === "way" && e.geometry) out.push({ k, pts: e.geometry, line: k === "route", tags: e.tags });
    else if (e.type === "relation" && e.members) for (const m of e.members) if (m.role === "outer" && m.geometry) out.push({ k, pts: m.geometry, line: false, tags: e.tags });
  }
  return out;
}

// analyse : chaque forme ramenée au repère « le long de l'axe / en travers » depuis l'extrémité de piste
export function landingZones(els, rw) {
  const L = local(rw.der), h = rad(rw.hdg), u = { x: Math.sin(h), y: Math.cos(h) }, v = { x: u.y, y: -u.x };
  const toAC = p => { const q = L.xy(p); return { a: q.x * u.x + q.y * u.y, c: q.x * v.x + q.y * v.y }; };
  const toLL = (a, c) => L.ll({ x: u.x * a + v.x * c, y: u.y * a + v.y * c });
  const tan = Math.tan(rad(SECTOR)), inSector = q => q.a >= 0 && q.a <= AHEAD && Math.abs(q.c) <= q.a * tan + 150;
  const cand = [];
  for (const s of shapes(els)) {
    const q0 = s.pts.map(toAC), q = [];   // points intermédiaires tous les 50 m (grands polygones, routes)
    q0.forEach((p, i) => { q.push(p); const n = q0[i + 1]; if (!n) return; const k = Math.floor(Math.hypot(n.a - p.a, n.c - p.c) / 50);
      for (let j = 1; j < k; j++) q.push({ a: p.a + (n.a - p.a) * j / k, c: p.c + (n.c - p.c) * j / k }); });
    const inn = q.filter(inSector);
    if (!inn.length) continue;
    const a0 = Math.max(0, Math.min(...inn.map(p => p.a))), a1 = Math.min(AHEAD, Math.max(...inn.map(p => p.a)));
    const c0 = Math.min(...inn.map(p => p.c)), c1 = Math.max(...inn.map(p => p.c));
    if (s.line) {   // route : portion dans le secteur, gardée si elle suit à peu près l'axe (≤ 30°) sur ≥ 300 m
      if (a1 - a0 < 300 || (c1 - c0) > (a1 - a0) * tan * 1.2 + 60) continue;
      const cc = (c0 + c1) / 2;
      cand.push({ kind: "route", prio: 3, len: Math.round(a1 - a0), wid: null, a0, a1: Math.min(a1, a0 + 600), c0: cc - 40, c1: cc + 40, name: s.tags.ref || s.tags.name || s.tags.highway });
      continue;
    }
    const len = a1 - a0, wid = c1 - c0;
    if (s.k === "champ" && (len < 300 || wid < 40)) continue;
    if (s.k === "eau" && (len < 150 || wid < 60)) continue;
    // petit carré : la partie la plus proche, longue de 300 à 600 m, centrée sur la portion la plus proche de l'axe
    const cc = Math.max(c0 + 60, Math.min(c1 - 60, 0)), half = Math.min(90, wid / 2);
    cand.push({ kind: s.k, prio: s.k === "champ" ? 1 : 2, len: Math.round(len), wid: Math.round(wid), a0, a1: Math.min(a1, a0 + 600), c0: cc - half, c1: cc + half,
      name: s.tags.name || s.tags.crop || s.tags.landuse || s.tags.natural || "" });
  }
  // classement : priorité (champ, eau, route), puis écart à l'axe, puis distance
  for (const z of cand) { const am = (z.a0 + z.a1) / 2, cm = (z.c0 + z.c1) / 2; z.dist = Math.round(z.a0); z.off = Math.round(Math.abs(deg(Math.atan2(cm, am)))); z.side = cm > 20 ? "droite" : cm < -20 ? "gauche" : "dans l'axe";
    z.box = [toLL(z.a0, z.c0), toLL(z.a1, z.c0), toLL(z.a1, z.c1), toLL(z.a0, z.c1)]; }
  cand.sort((p, q) => p.prio - q.prio || (p.off > 15) - (q.off > 15) || p.dist - q.dist || p.off - q.off);
  const pick = [...cand.filter(z => z.kind === "champ").slice(0, 3), ...cand.filter(z => z.kind === "eau").slice(0, 1), ...cand.filter(z => z.kind === "route").slice(0, 1)];
  return { zones: pick, total: cand.length, end: toLL(AHEAD, 0), sector: [toLL(AHEAD, -AHEAD * tan), toLL(AHEAD, AHEAD * tan)] };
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
