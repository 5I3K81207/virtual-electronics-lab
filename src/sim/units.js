// Engineering-notation helpers: parse "4.7k", "4k7", "10u", "100nF", "2.2 MΩ"; format back.

const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

export function parseValue(input) {
  if (typeof input === 'number') return input;
  let s = String(input).trim().replace(/\s+/g, '').replace(/(ohms?|Ω|Hz|F|H|V|A|s)$/i, '');
  if (s === '') return NaN;
  // "4k7" style
  const mid = s.match(/^(\d+)([pnuµmkKMG])(\d+)$/);
  if (mid) return parseFloat(mid[1] + '.' + mid[3]) * PREFIX[mid[2]];
  const m = s.match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)([pnuµmkKMG]?)$/);
  if (!m) return NaN;
  return parseFloat(m[1]) * (m[2] ? PREFIX[m[2]] : 1);
}

export function formatValue(v, unit = '', digits = 3) {
  if (!isFinite(v)) return '---';
  if (v === 0) return '0 ' + unit;
  const a = Math.abs(v);
  const table = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  for (const [scale, p] of table) {
    if (a >= scale * 0.9995) {
      const n = v / scale;
      return trimNum(n.toPrecision(digits)) + ' ' + p + unit;
    }
  }
  return trimNum((v / 1e-12).toPrecision(digits)) + ' p' + unit;
}

function trimNum(s) {
  if (s.includes('e')) return String(parseFloat(s));
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

// 1-2-5 sequence helpers for knobs
export function seq125(min, max) {
  const out = [];
  for (let e = -12; e <= 12; e++) for (const m of [1, 2, 5]) {
    const v = m * Math.pow(10, e);
    if (v >= min * 0.999 && v <= max * 1.001) out.push(parseFloat(v.toPrecision(3)));
  }
  return out;
}
