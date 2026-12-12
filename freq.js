// Fréquences des terrains (OurAirports, airport-frequencies.csv) : ATIS et clairance (Delivery, sinon Ground, sinon Tower)
export const FREQ_URL = "https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv";
const cells = line => { const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) { const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out; };
export function parseFreqCsv(text, wanted) {
  const res = {}, lines = text.split(/\r?\n/), head = cells(lines[0] || "");
  const iI = head.indexOf("airport_ident"), iT = head.indexOf("type"), iD = head.indexOf("description"), iF = head.indexOf("frequency_mhz");
  for (let k = 1; k < lines.length; k++) {
    const l = lines[k]; if (!l) continue;
    const id = l.slice(l.indexOf(",", l.indexOf(",") + 1) + 1).replace(/^"/, "").slice(0, 4);   // filtre rapide
    if (wanted && !wanted.has(id)) continue;
    const c = cells(l), ic = c[iI]; if (wanted && !wanted.has(ic)) continue;
    const mhz = parseFloat(c[iF]); if (!Number.isFinite(mhz)) continue;
    (res[ic] ||= []).push({ type: (c[iT] || "").toUpperCase(), desc: c[iD] || "", mhz });
  }
  return res;
}
const fmt = m => m.toFixed(3);
export function pickFreq(list) {
  if (!list?.length) return null;
  const has = (f, re) => re.test(f.type) || re.test(f.desc.toUpperCase());
  const atis = list.find(f => /^D?-?ATIS$/.test(f.type) || /\bATIS\b/.test(f.desc.toUpperCase()));
  const del = list.find(f => /^(DEL|CLD|CLNC|CLR)$/.test(f.type) || has(f, /DELIVERY|CLEARANCE|\bDEL\b/));
  const gnd = list.find(f => /^(GND|GRD|GROUND)$/.test(f.type) || /GROUND|\bGND\b/.test(f.desc.toUpperCase()));
  const twr = list.find(f => /^TWR$/.test(f.type) || /TOWER|\bTWR\b/.test(f.desc.toUpperCase()));
  const clr = del ? { kind: "DEL", mhz: fmt(del.mhz) } : gnd ? { kind: "GND", mhz: fmt(gnd.mhz) } : twr ? { kind: "TWR", mhz: fmt(twr.mhz) } : null;
  return { atis: atis ? fmt(atis.mhz) : null, clr };
}
