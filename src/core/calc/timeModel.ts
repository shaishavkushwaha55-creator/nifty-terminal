// "Kitni der rukna padega": TP/SL tak pahunchne ka average time.
// Model (Hypothesis, prediction nahi): NIFTY ko bina disha ka random walk maana,
// har minute ka sigma = pichhle 20 din ke 1-min data se (points mein).
// a = TP ki doori (pts), b = SL ki doori (pts), L = a + b, start = SL se b doori par.
//   P(TP pehle)            = b / L
//   avg time (koi bhi)     = a·b / σ²
//   avg time agar TP lage  = (L² − b²) / (3σ²)
//   avg time agar SL lage  = b·(2L − b) / (3σ²)
//   P(t minute tak dono mein se koi nahi) = Σ (4/(nπ)) sin(nπb/L) exp(−n²π²σ²t / (2L²)), n odd

export interface HitTimes { pTP: number; tAny: number; tTP: number; tSL: number }

export function hitTimes(a: number, b: number, sigmaPerMin: number): HitTimes {
  const L = a + b, s2 = sigmaPerMin * sigmaPerMin;
  return { pTP: b / L, tAny: a * b / s2, tTP: (L * L - b * b) / (3 * s2), tSL: b * (2 * L - b) / (3 * s2) };
}

/** t minute ke andar TP ya SL mein se koi lagne ka chance. */
export function pDecided(a: number, b: number, sigmaPerMin: number, t: number): number {
  const L = a + b; let stay = 0;
  for (let n = 1; n < 200; n += 2) stay += 4 / (n * Math.PI) * Math.sin(n * Math.PI * b / L) * Math.exp(-n * n * Math.PI * Math.PI * sigmaPerMin * sigmaPerMin * t / (2 * L * L));
  return 1 - stay;
}

/** 1-min closes se sigma (points): returns ka standard deviation. */
export function sigmaFromCloses(closes: number[]): number {
  const d: number[] = [];
  for (let i = 1; i < closes.length; i++) d.push(closes[i] - closes[i - 1]);
  if (d.length < 2) return 0;
  const mu = d.reduce((s, x) => s + x, 0) / d.length;
  return Math.sqrt(d.reduce((s, x) => s + (x - mu) ** 2, 0) / (d.length - 1));
}
