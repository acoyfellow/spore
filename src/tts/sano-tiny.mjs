const HDR_BYTES = 64;
const N_HARM = 80;
const THETA_BYTES = 4 * N_HARM;
const N_OUT = 66;
const SAMPLE_RATE = 24000;
const HOP = 256;
const TABLE = 1024;
const TABW = TABLE + 3;
const MP_FFT = 1024;
const MP_BINS = MP_FFT / 2 + 1;
const DEFAULT_SEED = 7n;
const DEFAULT_MAX_FRAMES = 5625;
const TWO_PI = Math.PI * 2;
const INV_SQRT2 = Math.SQRT1_2;

const QSIN = new Float32Array(257);
for (let m = 0; m <= 256; m++) {
  QSIN[m] = Math.fround(Math.sin((TWO_PI * m) / 1024));
}

function h2f(h) {
  const sign = (h & 0x8000) << 16;
  const ex = (h >> 10) & 0x1f;
  const man = h & 0x3ff;
  if (ex === 0) {
    const v = man * (1 / 16777216);
    return sign ? -v : v;
  }
  const buf = new ArrayBuffer(4);
  const dv = new DataView(buf);
  dv.setUint32(0, (sign | ((ex + 112) << 23) | (man << 13)) >>> 0, true);
  return dv.getFloat32(0, true);
}

function erfApprox(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function gelu(x) {
  return 0.5 * x * (1 + erfApprox(x * INV_SQRT2));
}

function roundHalfEven(v) {
  const r = Math.floor(v);
  const diff = v - r;
  if (diff > 0.5) {
    return r + 1;
  }
  if (diff === 0.5 && r % 2 !== 0) {
    return r + 1;
  }
  return r;
}

function tw1024Cos(m) {
  const q = (m >> 8) & 3;
  const r = m & 255;
  if (q === 0) return QSIN[256 - r];
  if (q === 1) return -QSIN[r];
  if (q === 2) return -QSIN[256 - r];
  return QSIN[r];
}

function tw1024Sin(m) {
  const q = (m >> 8) & 3;
  const r = m & 255;
  if (q === 0) return QSIN[r];
  if (q === 1) return QSIN[256 - r];
  if (q === 2) return -QSIN[r];
  return -QSIN[256 - r];
}

function cfft(z, M, inverse) {
  for (let i = 1, j = 0; i < M; i++) {
    let bit = M >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = z[2 * i];
      const ti = z[2 * i + 1];
      z[2 * i] = z[2 * j];
      z[2 * i + 1] = z[2 * j + 1];
      z[2 * j] = tr;
      z[2 * j + 1] = ti;
    }
  }
  for (let len = 2; len <= M; len <<= 1) {
    const half = len >> 1;
    const stride = 1024 / len;
    for (let k = 0; k < half; k++) {
      const wr = tw1024Cos(k * stride);
      let wi = tw1024Sin(k * stride);
      if (!inverse) wi = -wi;
      for (let s = k; s < M; s += len) {
        const ai = 2 * s;
        const bi = 2 * (s + half);
        const tr = wr * z[bi] - wi * z[bi + 1];
        const ti = wr * z[bi + 1] + wi * z[bi];
        z[bi] = z[ai] - tr;
        z[bi + 1] = z[ai + 1] - ti;
        z[ai] += tr;
        z[ai + 1] += ti;
      }
    }
  }
}

function rfft(x, n) {
  const M = n >>> 1;
  const step = 1024 / n;
  cfft(x, M, false);
  const z0r = x[0];
  const z0i = x[1];
  x[0] = z0r + z0i;
  x[1] = z0r - z0i;
  for (let k = 1; k <= M >>> 1; k++) {
    const mk = M - k;
    const ar = x[2 * k];
    const ai = x[2 * k + 1];
    const br = x[2 * mk];
    const bi = x[2 * mk + 1];
    const er = 0.5 * (ar + br);
    const ei = 0.5 * (ai - bi);
    const dr = 0.5 * (ar - br);
    const di = 0.5 * (ai + bi);
    const or_ = di;
    const oi = -dr;
    const wr = tw1024Cos(k * step);
    const wi = -tw1024Sin(k * step);
    const tr = wr * or_ - wi * oi;
    const ti = wr * oi + wi * or_;
    x[2 * k] = er + tr;
    x[2 * k + 1] = ei + ti;
    x[2 * mk] = er - tr;
    x[2 * mk + 1] = -(ei - ti);
  }
}

function irfft(x, n) {
  const M = n >>> 1;
  const step = 1024 / n;
  const x0 = x[0];
  const xn = x[1];
  x[0] = 0.5 * (x0 + xn);
  x[1] = 0.5 * (x0 - xn);
  for (let k = 1; k <= M >>> 1; k++) {
    const mk = M - k;
    const ar = x[2 * k];
    const ai = x[2 * k + 1];
    const br = x[2 * mk];
    const bi = x[2 * mk + 1];
    const er = 0.5 * (ar + br);
    const ei = 0.5 * (ai - bi);
    const dr = 0.5 * (ar - br);
    const di = 0.5 * (ai + bi);
    const wr = tw1024Cos(k * step);
    const wi = tw1024Sin(k * step);
    const or_ = wr * dr - wi * di;
    const oi = wr * di + wi * dr;
    x[2 * k] = er - oi;
    x[2 * k + 1] = ei + or_;
    x[2 * mk] = er + oi;
    x[2 * mk + 1] = -ei + or_;
  }
  cfft(x, M, true);
  const inv = 1 / M;
  for (let k = 0; k < n; k++) x[k] *= inv;
}

const MASK64 = 0xffffffffffffffffn;
function splitmix64(x) {
  let z = (x + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

function whiteNoise(seed, frame, slot, out, off) {
  const twoM53 = 1 / 9007199254740992;
  const key = (((seed * 0x9e3779b97f4a7c15n) & MASK64) ^ (frame << 20n) ^ slot) & MASK64;
  const a = Number(splitmix64(key) >> 11n);
  const b = Number(splitmix64(key ^ 0xd1b54a32d192ed03n) >> 11n);
  const r =
    a < 4503599627370496
      ? Math.sqrt(-2 * Math.log1p(-a * twoM53))
      : Math.sqrt(-2 * Math.log((9007199254740992 - a) * twoM53));
  const ang = TWO_PI * (Math.floor(b / 536870912) * (1 / 16777216));
  out[off] = r * Math.cos(ang);
  out[off + 1] = r * Math.sin(ang);
}

function mel(f) {
  return 2595 * Math.log10(1 + (f > 0 ? f : 0) / 700);
}

function bandPositions(bins, nFft, bands) {
  const mmax = mel(SAMPLE_RATE / 2);
  const pos = new Float32Array(bins);
  for (let i = 0; i < bins; i++) {
    let v = (mel((i * SAMPLE_RATE) / nFft) / mmax) * (bands - 1);
    if (v < 0) v = 0;
    if (v > bands - 1) v = bands - 1;
    pos[i] = v;
  }
  return pos;
}

function bandAt(bands, bandsOff, nb, pos) {
  let lo = Math.floor(pos);
  if (lo > nb - 2) lo = nb - 2;
  const a = pos - lo;
  return bands[bandsOff + lo] * (1 - a) + bands[bandsOff + lo + 1] * a;
}

function cubic(row, rowOff, i, f) {
  const p0 = row[rowOff + i];
  const p1 = row[rowOff + i + 1];
  const p2 = row[rowOff + i + 2];
  const p3 = row[rowOff + i + 3];
  return (
    p1 +
    0.5 *
      f *
      (p2 -
        p0 +
        f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)))
  );
}

export function parseSanoTinyModel(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < HDR_BYTES + THETA_BYTES) {
    throw new Error("sano_tiny_size_error");
  }
  if (bytes[0] !== 83 || bytes[1] !== 78 || bytes[2] !== 84 || bytes[3] !== 49) {
    throw new Error("sano_tiny_magic_error");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint16(4, true);
  const hdrBytes = dv.getUint16(6, true);
  if (version !== 1 || hdrBytes !== HDR_BYTES) {
    throw new Error("sano_tiny_version_error");
  }
  const vocab = dv.getUint16(8, true);
  const e = dv.getUint16(10, true);
  const d = dv.getUint16(12, true);
  const nTok = dv.getUint16(14, true);
  const nFrm = dv.getUint16(16, true);
  const kern = dv.getUint16(18, true);
  const mult = dv.getUint16(20, true);
  const nOut = dv.getUint16(22, true);
  const harmBands = dv.getUint16(24, true);
  const noiseBands = dv.getUint16(26, true);
  const noiseFft = dv.getUint16(28, true);
  const flags = dv.getUint16(30, true);
  const nWeights = dv.getUint32(32, true);
  if (nOut !== N_OUT || harmBands + noiseBands + 2 !== N_OUT) {
    throw new Error("sano_tiny_header_error");
  }
  const expect = HDR_BYTES + THETA_BYTES + 2 * nWeights;
  if (bytes.byteLength !== expect) {
    throw new Error("sano_tiny_length_mismatch");
  }
  const theta = new Float32Array(N_HARM);
  for (let k = 0; k < N_HARM; k++) {
    const v = dv.getFloat32(HDR_BYTES + 4 * k, true);
    if (!Number.isFinite(v)) {
      throw new Error("sano_tiny_nonfinite_theta");
    }
    theta[k] = v;
  }
  const weights = new Float32Array(nWeights);
  const wOff = HDR_BYTES + THETA_BYTES;
  for (let i = 0; i < nWeights; i++) {
    const raw = dv.getUint16(wOff + 2 * i, true);
    if ((raw & 0x7c00) === 0x7c00) {
      throw new Error("sano_tiny_nonfinite_weight");
    }
    weights[i] = h2f(raw);
  }
  let pos = 0;
  const take = (n) => {
    const at = pos;
    pos += n;
    if (pos > nWeights) throw new Error("sano_tiny_cursor_overflow");
    return at;
  };
  const takeBlock = () => {
    const dm = d * mult;
    return {
      dwW: take(d * kern),
      dwB: take(d),
      nW: take(d),
      nB: take(d),
      p1W: take(dm * d),
      p1B: take(dm),
      p2W: take(d * dm),
      p2B: take(d),
      gamma: take(d),
    };
  };
  const emb = take(vocab * e);
  const projW = take(d * e);
  const projB = take(d);
  const tok = [];
  for (let k = 0; k < nTok; k++) tok.push(takeBlock());
  const durW = take(d);
  const durB = take(1);
  const posW = take(d * 3);
  const posB = take(d);
  const frm = [];
  for (let k = 0; k < nFrm; k++) frm.push(takeBlock());
  const headW = take(N_OUT * d);
  const headB = take(N_OUT);
  if (pos !== nWeights) {
    throw new Error("sano_tiny_unused_weights");
  }
  return {
    vocab,
    e,
    d,
    nTok,
    nFrm,
    kern,
    mult,
    harmBands,
    noiseBands,
    noiseFft,
    minphase: (flags & 1) !== 0,
    mpNoclamp: (flags & 2) !== 0,
    nWeights,
    theta,
    weights,
    emb,
    projW,
    projB,
    tok,
    durW,
    durB,
    posW,
    posB,
    frm,
    headW,
    headB,
  };
}

function blockRow(m, b, tapBufs, tapOffs, resBuf, resOff, outBuf, outOff, y, h, o) {
  const { d, kern, mult, weights: W } = m;
  const dm = d * mult;
  let mu = 0;
  for (let c = 0; c < d; c++) {
    let acc = 0;
    const dwBase = b.dwW + c * kern;
    for (let j = 0; j < kern; j++) {
      const tb = tapBufs[j];
      if (tb !== null) {
        acc += tb[tapOffs[j] + c] * W[dwBase + j];
      }
    }
    const v = acc + W[b.dwB + c];
    y[c] = v;
    mu += v;
  }
  mu /= d;
  let variance = 0;
  for (let c = 0; c < d; c++) {
    const t = y[c] - mu;
    variance += t * t;
  }
  const inv = 1 / Math.sqrt(variance / d + 1e-5);
  for (let c = 0; c < d; c++) {
    y[c] = (y[c] - mu) * inv * W[b.nW + c] + W[b.nB + c];
  }
  for (let r = 0; r < dm; r++) {
    const row = b.p1W + r * d;
    let acc = W[b.p1B + r];
    for (let c = 0; c < d; c++) acc += W[row + c] * y[c];
    h[r] = gelu(acc);
  }
  for (let c = 0; c < d; c++) {
    const row = b.p2W + c * dm;
    let acc = W[b.p2B + c];
    for (let r = 0; r < dm; r++) acc += W[row + r] * h[r];
    o[c] = acc;
  }
  for (let c = 0; c < d; c++) {
    outBuf[outOff + c] = resBuf[resOff + c] + W[b.gamma + c] * o[c];
  }
}

export function synthesizeSanoTiny(model, phonemeIds, opts = {}) {
  const tStart = Date.now();
  const n = phonemeIds.length;
  if (n < 1) {
    throw new Error("sano_tiny_empty_ids");
  }
  const lengthScale = typeof opts.lengthScale === "number" && opts.lengthScale > 0 ? opts.lengthScale : 1.0;
  const maxFrames = typeof opts.maxFrames === "number" && opts.maxFrames >= 2 ? opts.maxFrames : DEFAULT_MAX_FRAMES;
  const seed = opts.seed !== undefined ? BigInt(opts.seed) : DEFAULT_SEED;
  const { d, e, kern, mult, nTok, nFrm, weights: W } = model;
  const half = kern >>> 1;
  const x = new Float32Array(n * d);
  const ring = new Float32Array(Math.max(1, half) * d);
  const y = new Float32Array(d);
  const h = new Float32Array(d * mult);
  const o = new Float32Array(d);
  const tapBufs = new Array(kern);
  const tapOffs = new Int32Array(kern);

  for (let t = 0; t < n; t++) {
    const id = phonemeIds[t];
    if (id < 0 || id >= model.vocab) {
      throw new Error(`sano_tiny_id_out_of_range:${id}`);
    }
    const er = model.emb + id * e;
    const xOff = t * d;
    for (let c = 0; c < d; c++) {
      const row = model.projW + c * e;
      let acc = W[model.projB + c];
      for (let i = 0; i < e; i++) acc += W[row + i] * W[er + i];
      x[xOff + c] = acc;
    }
  }
  for (let blk = 0; blk < nTok; blk++) {
    for (let t = 0; t < n; t++) {
      for (let j = 0; j < kern; j++) {
        const r = t - half + j;
        if (r < 0 || r >= n) {
          tapBufs[j] = null;
          tapOffs[j] = 0;
        } else if (r < t) {
          tapBufs[j] = ring;
          tapOffs[j] = (r % half) * d;
        } else {
          tapBufs[j] = x;
          tapOffs[j] = r * d;
        }
      }
      blockRow(model, model.tok[blk], tapBufs, tapOffs, x, t * d, o, 0, y, h, o);
      if (half > 0) {
        const ringOff = (t % half) * d;
        const xOff = t * d;
        for (let c = 0; c < d; c++) ring[ringOff + c] = x[xOff + c];
      }
      const xOff = t * d;
      for (let c = 0; c < d; c++) x[xOff + c] = o[c];
    }
  }

  const dur = new Int32Array(n);
  let T = 0;
  for (let t = 0; t < n; t++) {
    let logd = W[model.durB];
    const xOff = t * d;
    for (let c = 0; c < d; c++) logd += x[xOff + c] * W[model.durW + c];
    const v = Math.expm1(logd) * lengthScale;
    if (!Number.isFinite(v)) throw new Error("sano_tiny_nonfinite_dur");
    const r = roundHalfEven(v);
    dur[t] = r < 1 ? 1 : r;
    T += dur[t];
    if (T > maxFrames) throw new Error("sano_tiny_too_long");
  }
  if (T < 2) {
    throw new Error("sano_tiny_too_short");
  }

  const totalSamples = (T - 1) * HOP;
  const pcm = new Float32Array(totalSamples);
  let pcmPos = 0;
  const nfft = model.noiseFft;
  const nnb = (nfft >>> 1) + 1;
  const P = nfft / 512;
  const R = P + 1;
  const fftBuf = new Float32Array(MP_FFT);
  const tab = new Float32Array(R * TABW);
  const f0Ring = new Float32Array(R);
  const amp = new Float32Array(N_HARM);
  const th = new Float32Array(N_HARM);
  const acc = new Float32Array(nfft);
  const win = new Float32Array(nfft);
  for (let i = 0; i < nfft; i++) {
    win[i] = 0.5 - 0.5 * tw1024Cos(i * (1024 / nfft));
  }
  const hpos = model.minphase ? bandPositions(MP_BINS, MP_FFT, model.harmBands) : null;
  const npos = bandPositions(nnb, nfft, model.noiseBands);
  const melScale = (model.harmBands - 1) / Math.log(1 + SAMPLE_RATE / 2 / 700);
  const noisePair = new Float32Array(2);
  let phase = 0;

  const emitBlock = (b) => {
    const M = nfft / HOP;
    const tlOff = (b % R) * TABW;
    const thOff = ((b + 1) % R) * TABW;
    const fLo = f0Ring[b % R];
    const fHi = f0Ring[(b + 1) % R];
    const base = fLo / SAMPLE_RATE;
    const slope = (fHi - fLo) / (HOP * SAMPLE_RATE);
    for (let j = 0; j < HOP; j++) {
      const inc = base + j * slope;
      phase = (phase + inc) % 1;
      if (phase < 0) phase += 1;
      const posF = phase * TABLE;
      const idx = Math.floor(posF) & 1023;
      const fr = posF - Math.floor(posF);
      const a = j / HOP;
      const clo = cubic(tab, tlOff, idx, fr);
      const harm = clo + (cubic(tab, thOff, idx, fr) - clo) * a;
      let norm = 0;
      for (let q = 0; q < M; q++) {
        const f = b + P - q;
        if (f >= 0 && f < T) {
          const w = win[j + HOP * q];
          norm += w * w;
        }
      }
      const noise = norm > 1e-11 ? acc[j] / norm : acc[j];
      pcm[pcmPos++] = harm + noise;
    }
  };

  const olaPop = () => {
    acc.copyWithin(0, HOP, nfft);
    acc.fill(0, nfft - HOP, nfft);
  };

  const synthFrame = (t, ctl) => {
    const hb = model.harmBands;
    const nb = model.noiseBands;
    const slot = t % R;
    const f0 = 200 * Math.exp(0.5 * ctl[0]);
    const voiced = 1 / (1 + Math.exp(-ctl[1]));
    f0Ring[slot] = f0;
    for (let k = 0; k < N_HARM; k++) {
      const kf = f0 * (k + 1);
      let pos = Math.log1p(kf / 700) * melScale;
      if (pos > hb - 1) pos = hb - 1;
      let lo = Math.floor(pos);
      if (lo > hb - 2) lo = hb - 2;
      const a = pos - lo;
      const la = ctl[2 + lo] + (ctl[2 + lo + 1] - ctl[2 + lo]) * a;
      let fade = (0.95 * (SAMPLE_RATE / 2) - kf) / (0.05 * (SAMPLE_RATE / 2));
      if (fade < 0) fade = 0;
      if (fade > 1) fade = 1;
      amp[k] = Math.exp(la < 4 ? la : 4) * fade * voiced;
    }
    if (model.minphase) {
      for (let i = 0; i < MP_BINS; i++) {
        let v = bandAt(ctl, 2, hb, hpos[i]);
        if (!model.mpNoclamp && v > 4) v = 4;
        if (i === 0) fftBuf[0] = v;
        else if (i === MP_BINS - 1) fftBuf[1] = v;
        else {
          fftBuf[2 * i] = v;
          fftBuf[2 * i + 1] = 0;
        }
      }
      irfft(fftBuf, MP_FFT);
      for (let i = 1; i < MP_FFT / 2; i++) fftBuf[i] *= 2;
      for (let i = MP_FFT / 2 + 1; i < MP_FFT; i++) fftBuf[i] = 0;
      rfft(fftBuf, MP_FFT);
      const mpPhase = (bin) => (bin <= 0 || bin >= MP_BINS - 1 ? 0 : fftBuf[2 * bin + 1]);
      for (let k = 0; k < N_HARM; k++) {
        let p2 = f0 * (k + 1) * (MP_FFT / SAMPLE_RATE);
        if (p2 > MP_BINS - 1) p2 = MP_BINS - 1;
        let l2 = Math.floor(p2);
        if (l2 > MP_BINS - 2) l2 = MP_BINS - 2;
        const a2 = p2 - l2;
        const g = mpPhase(l2);
        th[k] = g + (mpPhase(l2 + 1) - g) * a2 + model.theta[k];
      }
    } else {
      for (let k = 0; k < N_HARM; k++) th[k] = model.theta[k];
    }
    fftBuf.fill(0, 0, TABLE);
    for (let k = 0; k < N_HARM; k++) {
      const g = 0.5 * TABLE * amp[k];
      fftBuf[2 * (k + 1)] = g * Math.sin(th[k]);
      fftBuf[2 * (k + 1) + 1] = -g * Math.cos(th[k]);
    }
    irfft(fftBuf, TABLE);
    const rowOff = slot * TABW;
    tab[rowOff] = fftBuf[TABLE - 1];
    tab.set(fftBuf.subarray(0, TABLE), rowOff + 1);
    tab[rowOff + TABLE + 1] = fftBuf[0];
    tab[rowOff + TABLE + 2] = fftBuf[1];

    const tBig = BigInt(t);
    for (let i = 0; i < nnb; i++) {
      const v = bandAt(ctl, 2 + hb, nb, npos[i]);
      const env = Math.exp(v < 4 ? v : 4);
      whiteNoise(seed, tBig, BigInt(i), noisePair, 0);
      if (i === 0) fftBuf[0] = env * noisePair[0];
      else if (i === nnb - 1) fftBuf[1] = env * noisePair[0];
      else {
        fftBuf[2 * i] = env * noisePair[0];
        fftBuf[2 * i + 1] = env * noisePair[1];
      }
    }
    irfft(fftBuf, nfft);
    for (let i = 0; i < nfft; i++) acc[i] += fftBuf[i] * win[i];

    if (t - P >= 0) {
      emitBlock(t - P);
    }
    olaPop();
    if (t === T - 1) {
      for (let b = Math.max(0, t - P + 1); b <= T - 2; b++) {
        emitBlock(b);
        olaPop();
      }
    }
  };

  const lv = new Float32Array((nFrm + 1) * kern * d);
  const cnt = new Int32Array(nFrm + 1);
  const ctl = new Float32Array(N_OUT);
  const lvOff = (level, row) => (level * kern + (row % kern)) * d;

  const runHead = (t) => {
    const inOff = lvOff(nFrm, t);
    for (let i = 0; i < N_OUT; i++) {
      const row = model.headW + i * d;
      let accV = W[model.headB + i];
      for (let c = 0; c < d; c++) accV += W[row + c] * lv[inOff + c];
      ctl[i] = accV;
    }
    synthFrame(t, ctl);
  };

  const pump = () => {
    for (;;) {
      let moved = false;
      for (let l = nFrm - 1; l >= 0; l--) {
        const t = cnt[l + 1];
        if (t >= T) continue;
        if (!(cnt[l] === T || t + half < cnt[l])) continue;
        for (let j = 0; j < kern; j++) {
          const r = t - half + j;
          if (r < 0 || r >= T) {
            tapBufs[j] = null;
            tapOffs[j] = 0;
          } else {
            tapBufs[j] = lv;
            tapOffs[j] = lvOff(l, r);
          }
        }
        blockRow(model, model.frm[l], tapBufs, tapOffs, lv, lvOff(l, t), lv, lvOff(l + 1, t), y, h, o);
        cnt[l + 1]++;
        if (l + 1 === nFrm) {
          runHead(t);
        }
        moved = true;
        break;
      }
      if (!moved) break;
    }
  };

  let tIdx = 0;
  for (let i = 0; i < n; i++) {
    const D = dur[i];
    const xOff = i * d;
    const lg = Math.log(D) / 3;
    for (let pp = 0; pp < D; pp++, tIdx++) {
      const a = (pp + 0.5) / D;
      const rOff = lvOff(0, tIdx);
      for (let c = 0; c < d; c++) {
        const w = model.posW + 3 * c;
        lv[rOff + c] = x[xOff + c] + a * W[w] + (1 - a) * W[w + 1] + lg * W[w + 2] + W[model.posB + c];
      }
      cnt[0] = tIdx + 1;
      if (nFrm === 0) runHead(tIdx);
      else pump();
    }
  }

  return {
    sampleRate: SAMPLE_RATE,
    frames: T,
    samples: pcm,
    durationMs: Math.round((pcm.length / SAMPLE_RATE) * 1000),
    synthMs: Date.now() - tStart,
  };
}

export function encodeWav16(samples, sampleRate = SAMPLE_RATE) {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const dv = new DataView(out.buffer);
  out.set([82, 73, 70, 70], 0);
  dv.setUint32(4, 36 + dataBytes, true);
  out.set([87, 65, 86, 69, 102, 109, 116, 32], 8);
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  out.set([100, 97, 116, 97], 36);
  dv.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    let s = samples[i];
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    dv.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return out;
}
