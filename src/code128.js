// Code 128 (set B) barcodes as SVG, for printing shelf and product labels. No dependencies.
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
];
const START_B = 104;
const STOP = 106;

/** Returns the module widths for a printable ASCII string, or null if it has other characters. */
export function encode128(text) {
  const s = String(text);
  if (!s || [...s].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) > 126)) return null;
  const codes = [START_B, ...[...s].map((c) => c.charCodeAt(0) - 32)];
  const check = codes.reduce((sum, c, i) => sum + c * (i || 1), 0) % 103;
  return [...codes, check, STOP].map((c) => PATTERNS[c]).join('');
}

export function barcodeSvg(text, { height = 50, module = 2, label = true } = {}) {
  const safeH = Number.isFinite(Number(height)) && Number(height) > 0 ? Math.min(400, Number(height)) : 50;
  const safeMod = Number.isFinite(Number(module)) && Number(module) > 0 ? Math.min(20, Number(module)) : 2;
  const widths = encode128(text);
  if (!widths) return null;
  let x = 10 * safeMod;
  let bars = '';
  [...widths].forEach((w, i) => {
    const width = Number(w) * safeMod;
    if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${width}" height="${safeH}"/>`;
    x += width;
  });
  const total = x + 10 * safeMod;
  const esc = String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${safeH + (label ? 16 : 0)}" width="${total}" height="${safeH + (label ? 16 : 0)}"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${bars}</g>${label ? `<text x="${total / 2}" y="${safeH + 13}" font-family="monospace" font-size="12" text-anchor="middle">${esc}</text>` : ''}</svg>`;
}
