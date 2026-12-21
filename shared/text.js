// Text utilities for accent removal, cleanup, and similarity matching.

const STOPWORDS = new Set([
  'a', 'az', 'es', 'egy', 'is', 'meg', 'de', 'hogy', 'vagy', 'ra', 're', 'ba', 'be',
  'on', 'en', 'ban', 'ben', 'nal', 'nel', 'tol', 'tól', 'program', 'rendezveny',
  'kalocsa', 'kalocsai', 'kalocsan',
]);

export function stripAccents(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalize(s) {
  return stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function tokens(s) {
  return normalize(s).split(' ').filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function bigrams(s) {
  const n = normalize(s).replace(/ /g, '');
  const out = new Map();
  for (let i = 0; i < n.length - 1; i++) {
    const g = n.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

// Sørensen-Dice coefficient over character bigrams; tolerant of typos and inflections.
export function similarity(a, b) {
  if (!a || !b) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  let total = 0;
  for (const [g, c] of A) {
    total += c;
    if (B.has(g)) inter += Math.min(c, B.get(g));
  }
  for (const c of B.values()) total += c;
  return total === 0 ? 0 : (2 * inter) / total;
}

// Token overlap: the fraction of the shorter title's words present in the longer title.
export function tokenOverlap(a, b) {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / Math.min(A.size, B.size);
}

// Clean text by removing HTML and control characters and limiting its length.
export function clean(s, max = 500) {
  if (s == null) return '';
  return String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
