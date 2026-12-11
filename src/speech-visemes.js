const ORDER = 10;
const PROFILES = [
  {f1: 850, f2: 1450, open: 0.98, round: 0, spread: 0.18},
  {f1: 540, f2: 2250, open: 0.49, round: 0, spread: 0.81},
  {f1: 330, f2: 2850, open: 0.20, round: 0, spread: 1},
  {f1: 520, f2: 1000, open: 0.64, round: 0.87, spread: 0},
  {f1: 320, f2: 880, open: 0.27, round: 1, spread: 0},
  {f1: 515, f2: 1590, open: 0.42, round: 0.11, spread: 0.10},
];
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function createSpeechVisemes(sampleRate, size) {
  const stride = Math.max(1, Math.round(sampleRate / 8000)), rate = sampleRate / stride, count = Math.floor(size / stride);
  const signal = new Float64Array(count);
  const win = signal.map((_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (count - 1)));
  const corr = new Float64Array(ORDER + 1), lpc = new Float64Array(ORDER + 1), prev = new Float64Array(ORDER + 1);
  const freqs = Array.from({length: 82}, (_, i) => 190 + i * 35);
  const basis = freqs.map(hz => Array.from({length: ORDER}, (_, i) => {
    const a = (2 * Math.PI * hz / rate) * (i + 1);
    return [Math.cos(a), Math.sin(a)];
  }));
  const spec = new Float64Array(freqs.length);
  const silent = {open: 0, round: 0, spread: 0, energy: 0}, shape = {...silent};

  return samples => {
    let val = 0, rawE = 0, zc = 0;
    for (let j = 0; j < count; j++) {
      let sum = 0;
      for (let k = 0; k < stride; k++) sum += samples[j * stride + k];
      const inp = sum / stride;
      rawE += inp * inp;
      if (j && (inp > 0) !== (val > 0)) zc++;
      signal[j] = (inp - 0.94 * val) * win[j];
      val = inp;
    }
    const level = Math.sqrt(rawE / count);
    if (level < 0.012) return silent;
    const energy = clamp((level - 0.012) * 7.5), voiced = zc / count < 0.27;
    shape.open = energy * (voiced ? 0.53 : 0.22); shape.spread = voiced ? 0 : energy * 0.19; shape.round = 0; shape.energy = energy;
    if (!voiced) return shape;

    for (let lag = 0; lag <= ORDER; lag++) {
      let s = 0;
      for (let j = lag; j < count; j++) s += signal[j] * signal[j - lag];
      corr[lag] = s;
    }
    let err = corr[0] * 1.001;
    if (err < 1e-8) return shape;
    lpc.fill(0); lpc[0] = 1;
    for (let i = 1; i <= ORDER; i++) {
      let res = corr[i];
      for (let j = 1; j < i; j++) res += lpc[j] * corr[i - j];
      const k = clamp(-res / err, -0.99, 0.99);
      prev.set(lpc);
      for (let j = 1; j < i; j++) lpc[j] = prev[j] + k * prev[i - j];
      lpc[i] = k; err *= 1 - k * k;
    }
    for (let b = 0; b < basis.length; b++) {
      let re = 1, im = 0;
      for (let i = 1; i <= ORDER; i++) { re += lpc[i] * basis[b][i - 1][0]; im += lpc[i] * basis[b][i - 1][1]; }
      spec[b] = 1 / (re * re + im * im);
    }
    let f1 = 0, f2 = 0, p1 = 0;
    for (let i = 1; i < spec.length - 1; i++) {
      if (spec[i] < spec[i - 1] || spec[i] <= spec[i + 1]) continue;
      if (!f1 && freqs[i] <= 1100) { f1 = freqs[i]; p1 = spec[i]; continue; }
      if (f1 && freqs[i] > Math.max(690, f1 + 260) && spec[i] > 0.04 * p1) { f2 = freqs[i]; break; }
    }
    if (!f2) return shape;
    let best = Infinity, second = Infinity, v1, v2;
    for (const p of PROFILES) {
      const d = ((f1 - p.f1) / 225) ** 2 + ((f2 - p.f2) / 490) ** 2;
      if (d < best) { second = best; v2 = v1; best = d; v1 = p; }
      else if (d < second) { second = d; v2 = p; }
    }
    const mix = 0.35 * Math.exp(-0.75 * (second - best)), jaw = 0.58 + 0.42 * energy;
    for (const k of ['open', 'round', 'spread']) shape[k] = jaw * (v1[k] + mix * (v2[k] - v1[k]));
    return shape;
  };
}
