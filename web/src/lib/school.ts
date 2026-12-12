// Deterministic school colours. Hues are tuned so the .hue helper in
// globals.css yields readable pairs in both themes.
const hues = [212, 262, 328, 4, 26, 44, 142, 172, 192, 292];

// Seeded NUST schools get fixed, well separated hues; others are hashed.
const known: Record<string, number> = {
  SEECS: 212, SMME: 26, NBS: 328, SNS: 142, S3H: 262, SCME: 172, SADA: 44, SCEE: 192, NICE: 192, ASAB: 142,
};

export function schoolHue(key?: string | null) {
  const seed = (key ?? "").trim().toUpperCase();
  if (!seed) return 212;
  if (seed in known) return known[seed];
  let hash = 0;
  for (const character of seed) hash = (hash * 33 + character.charCodeAt(0)) >>> 0;
  return hues[hash % hues.length];
}

/** Inline style that feeds a school hue to elements using the .hue class. */
export function hueStyle(key?: string | null) {
  return { ["--hue" as string]: String(schoolHue(key)) } as React.CSSProperties;
}
