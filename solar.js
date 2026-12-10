// Hauteur du soleil (formules NOAA « General Solar Position », précision ~0,1°) et crépuscule civil
export function sunElevation(lat, lon, ms) {
  const d = new Date(ms), y = d.getUTCFullYear();
  const doy = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 1)) / 864e5) + 1;
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const g = 2 * Math.PI / (leap ? 366 : 365) * (doy - 1 + (hr - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = hr * 60 + eqt + 4 * lon;                  // temps solaire vrai (min)
  const ha = (tst / 4 - 180) * Math.PI / 180, la = lat * Math.PI / 180;
  const cz = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha);
  return 90 - Math.acos(Math.max(-1, Math.min(1, cz))) * 180 / Math.PI;
}
// Nuit (EASA) : entre la fin du crépuscule civil du soir et le début de celui du matin (soleil à 6° sous l'horizon)
export function isNight(lat, lon, ms) { return sunElevation(lat, lon, ms) < -6; }
// Instants où le soleil passe −6° le jour UTC de ms (matin, soir), à la minute près
export function civilTwilight(lat, lon, ms) {
  const d0 = Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate());
  let dawn = null, dusk = null, prev = sunElevation(lat, lon, d0);
  for (let m = 1; m <= 1440; m++) {
    const e = sunElevation(lat, lon, d0 + m * 6e4);
    if (prev < -6 && e >= -6 && dawn === null) dawn = d0 + m * 6e4;
    if (prev >= -6 && e < -6) dusk = d0 + m * 6e4;
    prev = e;
  }
  return { dawn, dusk };
}
