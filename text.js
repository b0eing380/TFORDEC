// Reconstruit des lignes de texte (une chaîne par page) à partir de pdf.js
export async function pdfPagesText(pdf) {
  const pages = [], raws = [], flows = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items
      .filter(it => it.str && it.str.trim() !== "")
      .map(it => ({ x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || 8, s: it.str }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const tol = Math.max(2, it.h * 0.35);
      let line = lines.find(l => Math.abs(l.y - it.y) <= tol);
      if (!line) { line = { y: it.y, items: [] }; lines.push(line); }
      line.items.push(it);
    }
    lines.sort((a, b) => b.y - a.y);
    const out = lines.map(l => {
      l.items.sort((a, b) => a.x - b.x);
      let s = "", end = null;
      for (const it of l.items) {
        if (end !== null) {
          const gap = it.x - end;
          s += gap > 12 ? "   " : gap > 0.8 ? " " : "";
        }
        s += it.s;
        end = it.x + it.w;
      }
      return s;
    });
    pages.push(out.join("\n"));
    raws.push(tc.items.map(it => it.str).filter(s => s.trim() !== "").join("\n"));
    flows.push(tc.items.map(it => it.str + (it.hasEOL ? "\n" : "")).join(""));
  }
  return { pages, raws, flows };
}
