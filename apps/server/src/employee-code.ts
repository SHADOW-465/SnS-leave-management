/**
 * Employee IDs. Company codes look like SnS139: a prefix and a number. New codes continue the
 * dominant format and never reuse a number, so a former employee's ID is never re-issued.
 */
const FORMAT = /^([A-Za-z]+-?)(\d+)$/;
/** A jump larger than this ends the run, so a one-off like SnS555 does not drag new IDs up. */
const OUTLIER_GAP = 50;
const FALLBACK_FIRST = 'SNS-1001';

interface Parsed {
  prefix: string;
  num: number;
  width: number;
}

function parse(code: string): Parsed | null {
  const m = FORMAT.exec(code.trim());
  if (!m || /^placeholder/i.test(code.trim())) return null;
  return { prefix: m[1]!, num: Number(m[2]), width: m[2]!.length };
}

function mostCommon<T>(items: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1);
  let best: T | undefined;
  let bestN = 0;
  for (const [k, n] of counts) {
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return best;
}

interface Dominant {
  prefix: string;
  width: number;
  nums: number[];
}

function dominant(codes: string[]): Dominant | null {
  const parsed = codes.map(parse).filter((p): p is Parsed => p !== null);
  const key = mostCommon(parsed.map((p) => p.prefix.toLowerCase()));
  if (key === undefined) return null;
  const group = parsed.filter((p) => p.prefix.toLowerCase() === key);
  return {
    prefix: mostCommon(group.map((p) => p.prefix))!,
    width: mostCommon(group.map((p) => p.width))!,
    nums: [...new Set(group.map((p) => p.num))].sort((a, b) => a - b),
  };
}

/** The next free codes after the main run of IDs (`n` of them, in order). */
export function proposeCodes(codes: string[], n: number): string[] {
  const d = dominant(codes);
  if (!d) {
    const m = FORMAT.exec(FALLBACK_FIRST)!;
    const first = Number(m[2]);
    return Array.from({ length: n }, (_, i) => `${m[1]}${first + i}`);
  }
  let base = d.nums[0]!;
  for (const x of d.nums) {
    if (x - base > OUTLIER_GAP) break;
    base = x;
  }
  const taken = new Set(codes.map((c) => c.trim().toLowerCase()));
  const out: string[] = [];
  for (let next = base + 1; out.length < n; next += 1) {
    const code = `${d.prefix}${String(next).padStart(d.width, '0')}`;
    if (!taken.has(code.toLowerCase())) out.push(code);
  }
  return out;
}

export function nextEmployeeCode(codes: string[]): string {
  return proposeCodes(codes, 1)[0]!;
}

/**
 * True for temporary codes (PLACEHOLDER-…) and anything that is not letters + a number. Other
 * prefixes (ADM-0001) are legitimate and left alone.
 */
export function isNonStandardCode(code: string): boolean {
  return parse(code) === null;
}

/** A code to show people: temporary codes are "not assigned yet", never the internal value. */
export function displayCode(code: string | null | undefined): string | null {
  if (!code || /^\s*placeholder/i.test(code)) return null;
  return code;
}
