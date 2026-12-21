/* sound_kit.js — motion_graphics_template の音づくり部品（Web Audio だけで作る・外部ファイルなし・毎回同じ音）
 *
 * 使い方（index.html）：
 *   <script src="sound_kit.js"></script> を scene_data.js の後に足す
 *   const MUSIC = SoundKit.plan({ style: "corporate", from: 0, to: 28, sections: [...] });   // 映像と音で共有する拍の表
 *   function buildAudio(ac, t0) {
 *     const S = SoundKit.create(ac, t0, { key: MUSIC.key });
 *     S.song(MUSIC);
 *     S.whoosh(2.0); S.impact(4.0); S.pop(5.2);
 *   }
 * 曲の型：SoundKit.plan({ style: "corporate", type: "b", ... })（スタイルごとに a・b・c。書かなければ基本の曲）
 * 一覧：SoundKit.styles（曲のスタイル。.types に型）・SoundKit.sfx（効果音）・SoundKit.instruments（楽器）
 */
(function (root) {
"use strict";
const VERSION = "1.2.0";
const TAU = Math.PI * 2;
const dB = (v) => Math.pow(10, v / 20);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ---------------------------------------------------------------- 決まった乱数
function rngOf(seed) {
  let a = (seed >>> 0) || 1;
  return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(...xs) { let h = 2166136261; for (const c of xs.join("|")) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------------------------------------------------------------- 音名・調・和音
const PCS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function noteToMidi(n) {
  if (typeof n === "number") return n;
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(n).trim());
  if (!m) throw new Error(`音名が読めません：${n}（例：C4・F#3・Bb2）`);
  return 12 * (Number(m[3]) + 1) + PCS[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
function parseKey(k) {
  const m = /^([A-Ga-g])([#b]?)\s*(major|maj|minor|min|m)?$/.exec(String(k || "C").trim());
  if (!m) throw new Error(`調が読めません：${k}（例：C・F#・Am・Bb minor）`);
  const tonic = (PCS[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12) % 12;
  const minor = !!m[3] && m[3].toLowerCase().startsWith("m") && !m[3].toLowerCase().startsWith("maj");
  return { tonic, minor, scale: minor ? SCALES.minor : SCALES.major, name: m[1].toUpperCase() + m[2] + (minor ? "m" : "") };
}
const ROMAN = ["VII", "VI", "V", "IV", "III", "II", "I"];
const ROMAN_DEG = { I: 0, II: 1, III: 2, IV: 3, V: 4, VI: 5, VII: 6 };
// "I" "vi7" "IVmaj7" "bVII" "ii9" "Vsus4" "vii°" → { root: 0..11, iv: [0,4,7,...] }
function parseChord(sym, key) {
  const m = /^([b#]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/.exec(String(sym).trim());
  if (!m) throw new Error(`和音が読めません：${sym}（例：I・vi7・IVmaj7・bVII）`);
  const up = m[2] === m[2].toUpperCase(), suf = m[3] || "";
  const deg = ROMAN_DEG[m[2].toUpperCase()];
  const root = (key.tonic + key.scale[deg] + (m[1] === "b" ? -1 : m[1] === "#" ? 1 : 0) + 24) % 12;
  let iv = up ? [0, 4, 7] : [0, 3, 7];
  if (/°|dim/.test(suf)) iv = [0, 3, 6];
  if (/\+|aug/.test(suf)) iv = [0, 4, 8];
  if (/sus4/.test(suf)) iv = [0, 5, 7];
  if (/sus2/.test(suf)) iv = [0, 2, 7];
  if (/maj9/.test(suf)) iv.push(11, 14);
  else if (/maj7/.test(suf)) iv.push(11);
  else if (/add9/.test(suf)) iv.push(14);
  else if (/9/.test(suf)) iv.push(10, 14);
  else if (/7/.test(suf)) iv.push(/°|dim/.test(suf) ? 9 : 10);
  if (/6/.test(suf) && !/[79]/.test(suf)) iv.push(9);
  return { sym, root, iv };
}
// 前の和音から動きが少ない並び（転回）を選ぶ
function voice(ch, prev, center = 62) {
  let pcs = ch.iv.map((i) => (ch.root + i) % 12);
  if (pcs.length > 4) pcs = pcs.filter((_, i) => i !== 2);   // 5音以上は5度を抜く
  let best = null, bestCost = Infinity;
  for (let r = 0; r < pcs.length; r++) {
    const order = pcs.slice(r).concat(pcs.slice(0, r));
    for (let lo = center - 12; lo <= center - 1; lo++) {
      if ((lo % 12 + 12) % 12 !== order[0]) continue;
      const v = [lo]; for (let i = 1; i < order.length; i++) { let n = v[i - 1] + 1; while ((n % 12 + 12) % 12 !== order[i]) n++; v.push(n); }
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      let cost = Math.abs(mean - center) * 0.6;
      if (prev && prev.length === v.length) cost += v.reduce((a, n, i) => a + Math.abs(n - prev[i]), 0) * 0.5;
      else if (prev) cost += Math.abs(mean - prev.reduce((a, b) => a + b, 0) / prev.length);
      if (cost < bestCost) { bestCost = cost; best = v; }
    }
  }
  return best;
}
function bassNote(root, lo = 36) { let n = lo; while ((n % 12) !== root) n++; return n; }
// 型の和音の積み方：close（詰める）・open（2番目に高い音を1オクターブ下げる）・spread（根音を省いて上の音だけ）
// 前の和音から動きが少なく、低い所で音が詰まって濁らない並びを選ぶ
function voiceShape(ch, prev, mode = "close", center = 62) {
  let pcs = [...new Set(ch.iv.map((i) => (ch.root + i) % 12))];
  if (mode === "spread" && pcs.length >= 4) pcs = pcs.filter((p) => p !== ch.root);   // 根音はベースに任せる
  if (pcs.length > (mode === "open" ? 4 : 5)) pcs = pcs.filter((_, i) => i !== 2);    // 音が多いときは5度を抜く
  let best = null, bestCost = Infinity;
  for (let r = 0; r < pcs.length; r++) {
    const order = pcs.slice(r).concat(pcs.slice(0, r));
    for (let lo = center - 12; lo <= center - 1; lo++) {
      if ((lo % 12 + 12) % 12 !== order[0]) continue;
      let v = [lo]; for (let i = 1; i < order.length; i++) { let n = v[i - 1] + 1; while ((n % 12 + 12) % 12 !== order[i]) n++; v.push(n); }
      if (mode === "open" && v.length >= 4) { v[v.length - 2] -= 12; v = v.sort((a, b) => a - b); }
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      let cost = Math.abs(mean - center) * 0.6;
      if (prev && prev.length === v.length) cost += v.reduce((a, n, i) => a + Math.abs(n - prev[i]), 0) * 0.5;
      else if (prev) cost += Math.abs(mean - prev.reduce((a, b) => a + b, 0) / prev.length);
      for (let i = 1; i < v.length; i++) { const d = v[i] - v[i - 1]; if (d === 1) cost += 10; if (d <= 2 && v[i - 1] < 60) cost += 30; }
      if (cost < bestCost) { bestCost = cost; best = v; }
    }
  }
  return best;
}
// ユークリッド・リズム：n 拍に k 個を均等に散らし、rot だけ後ろへずらす（1＝鳴らす）
function euclid(n, k, rot = 0) {
  const p = []; let d = -1;
  for (let i = 0; i < n; i++) { const v = Math.floor(i * (k / n)); p.push(v !== d ? 1 : 0); d = v; }
  return p.map((_, i) => p[((i - rot) % n + n) % n]);
}

// ---------------------------------------------------------------- JS で波形を作る（打楽器・撥弦・ベル）
function Biquad(type, f, q, sr) {
  let b0, b1, b2, a1, a2, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const set = (ff, qq = q) => {
    const w = TAU * clamp(ff, 10, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * qq);
    let n0, n1, n2, d0 = 1 + al, d1 = -2 * cs, d2 = 1 - al;
    if (type === "lowpass") { n0 = (1 - cs) / 2; n1 = 1 - cs; n2 = n0; }
    else if (type === "highpass") { n0 = (1 + cs) / 2; n1 = -(1 + cs); n2 = n0; }
    else { n0 = al; n1 = 0; n2 = -al; }   // bandpass（ピーク0dB）
    b0 = n0 / d0; b1 = n1 / d0; b2 = n2 / d0; a1 = d1 / d0; a2 = d2 / d0;
  };
  set(f);
  return { set, run(x) { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; } };
}
function newBuf(K, sec, fill) {
  const len = Math.max(1, Math.ceil(sec * K.sr)); let b = K.ac.createBuffer(2, len, K.sr);
  fill(b.getChannelData(0), b.getChannelData(1), K.sr, len);
  // 聞こえない後ろの部分を切る（鳴らす部品の数と計算を減らす）
  let peak = 1e-9, last = 0; const L0 = b.getChannelData(0), R0 = b.getChannelData(1);
  for (let i = 0; i < len; i++) { const a = Math.max(Math.abs(L0[i]), Math.abs(R0[i])); if (a > peak) peak = a; }
  for (let i = len - 1; i >= 0; i--) if (Math.abs(L0[i]) > peak * 3e-4 || Math.abs(R0[i]) > peak * 3e-4) { last = i; break; }
  const keep = Math.min(len, last + Math.round(K.sr * 0.01));
  if (keep < len * 0.9) { const nb = K.ac.createBuffer(2, keep, K.sr); nb.getChannelData(0).set(L0.subarray(0, keep)); nb.getChannelData(1).set(R0.subarray(0, keep)); b = nb; }
  // 終わりを短くフェードして、プツッという音を防ぐ
  const n = b.length, f = Math.min(n, Math.round(K.sr * 0.004));
  for (const d of [b.getChannelData(0), b.getChannelData(1)]) for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
  return b;
}
function normalize(L, R, peak = 0.9) {
  let m = 1e-9; for (let i = 0; i < L.length; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  const k = peak / m; for (let i = 0; i < L.length; i++) { L[i] *= k; R[i] *= k; }
}
const sat = (x, d) => Math.tanh(x * d) / Math.tanh(d);

// 打楽器
const DRUM = {
  kick(K, o) {
    const p = Object.assign({ f0: 160, f1: 54, pd: 0.028, decay: 0.2, click: 0.7, drive: 1.7, sub: 0 }, o);
    return newBuf(K, p.decay * 5 + 0.05, (L, R, sr, n) => {
      const r = rngOf(hash("kick", p.f0, p.decay)), hp = Biquad("highpass", 3000, 0.7, sr); let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, f = p.f1 + (p.f0 - p.f1) * Math.exp(-t / p.pd);
        ph += TAU * f / sr;
        const env = t < 0.004 ? t / 0.004 : Math.exp(-(t - 0.004) / p.decay);
        let y = Math.sin(ph) * env + p.sub * Math.sin(ph * 0.5) * Math.exp(-t / (p.decay * 1.5));
        y += p.click * (hp.run(r() * 2 - 1) * Math.exp(-t / 0.0025) * 0.7 + Math.sin(TAU * 1800 * t) * Math.exp(-t / 0.005) * 0.25);
        L[i] = R[i] = sat(y, p.drive) * 0.95;
      }
    });
  },
  snare(K, o) {
    const p = Object.assign({ tone: 190, snappy: 0.16, body: 0.55, bright: 7000 }, o);
    return newBuf(K, 0.6, (L, R, sr, n) => {
      const r = rngOf(hash("snare", p.tone)), hpL = Biquad("highpass", 1400, 0.7, sr), hpR = Biquad("highpass", 1400, 0.7, sr), lpL = Biquad("lowpass", p.bright, 0.7, sr), lpR = Biquad("lowpass", p.bright, 0.7, sr);
      let p1 = 0, p2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr; p1 += TAU * (p.tone + 70 * Math.exp(-t / 0.012)) / sr; p2 += TAU * (p.tone * 1.75) / sr;
        const body = (Math.sin(p1) * Math.exp(-t / 0.08) + 0.4 * Math.sin(p2) * Math.exp(-t / 0.04)) * p.body;
        const ne = (t < 0.002 ? t / 0.002 : 1) * Math.exp(-t / p.snappy);
        L[i] = sat(body + lpL.run(hpL.run(r() * 2 - 1)) * ne, 1.4); R[i] = sat(body + lpR.run(hpR.run(r() * 2 - 1)) * ne, 1.4);
      }
      normalize(L, R, 0.9);
    });
  },
  clap(K, o) {
    const p = Object.assign({ f: 1150, tail: 0.11 }, o);
    return newBuf(K, 0.5, (L, R, sr, n) => {
      const r = rngOf(hash("clap", p.f)), bL = Biquad("bandpass", p.f, 0.9, sr), bR = Biquad("bandpass", p.f * 1.07, 0.9, sr), bursts = [0, 0.0105, 0.021, 0.0305];
      for (let i = 0; i < n; i++) {
        const t = i / sr; let e = 0;
        for (const b of bursts) if (t >= b) e = Math.max(e, Math.exp(-(t - b) / 0.0055));
        if (t >= 0.0305) e = Math.max(e, 0.6 * Math.exp(-(t - 0.0305) / p.tail));
        L[i] = bL.run(r() * 2 - 1) * e * 3; R[i] = bR.run(r() * 2 - 1) * e * 3;
      }
      normalize(L, R, 0.9);
    });
  },
  hat(K, o) {
    const p = Object.assign({ decay: 0.045, open: false }, o), dec = p.open ? 0.32 : p.decay;
    return newBuf(K, dec * 6 + 0.02, (L, R, sr, n) => {
      const fr = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.6), ph = fr.map(() => 0), r = rngOf(hash("hat", dec));
      const bp = Biquad("bandpass", 10000, 1.2, sr), hp = Biquad("highpass", 7000, 0.7, sr), hp2 = Biquad("highpass", 8000, 0.7, sr);
      for (let i = 0; i < n; i++) {
        const t = i / sr; let m = 0;
        for (let k = 0; k < 6; k++) { ph[k] += fr[k] / sr; m += (ph[k] % 1) < 0.5 ? 1 : -1; }
        const env = (t < 0.0008 ? t / 0.0008 : 1) * Math.exp(-t / dec);
        const y = (hp.run(bp.run(m / 6)) * 0.8 + hp2.run(r() * 2 - 1) * 0.35) * env;
        L[i] = y; R[i] = y;
      }
      normalize(L, R, 0.85);
    });
  },
  crash(K, o) {
    const p = Object.assign({ decay: 1.6 }, o);
    return newBuf(K, p.decay * 3.5, (L, R, sr, n) => {
      const fr = [205.3, 304.4, 369.6, 522.7, 540, 800, 1003, 1237].map((f) => f * 2.3), ph = fr.map(() => 0), r = rngOf(hash("crash", p.decay));
      const hpL = Biquad("highpass", 3500, 0.6, sr), hpR = Biquad("highpass", 3600, 0.6, sr), lp = Biquad("lowpass", 9000, 0.6, sr);
      for (let i = 0; i < n; i++) {
        const t = i / sr; let m = 0;
        for (let k = 0; k < fr.length; k++) { ph[k] += fr[k] * (1 + 0.02 * Math.sin(t * 7 + k)) / sr; m += (ph[k] % 1) < 0.5 ? 1 : -1; }
        const env = (t < 0.002 ? t / 0.002 : 1) * (0.55 * Math.exp(-t / p.decay) + 0.45 * Math.exp(-t / 0.15));
        const met = lp.run(m / fr.length) * 0.5;
        L[i] = (hpL.run(r() * 2 - 1) * 0.7 + met) * env; R[i] = (hpR.run(r() * 2 - 1) * 0.7 + met) * env;
      }
      normalize(L, R, 0.8);
    });
  },
  shaker(K) {
    return newBuf(K, 0.14, (L, R, sr, n) => {
      const r = rngOf(7), bp = Biquad("bandpass", 6500, 1.3, sr);
      for (let i = 0; i < n; i++) { const t = i / sr, e = t < 0.012 ? t / 0.012 : Math.exp(-(t - 0.012) / 0.035); L[i] = R[i] = bp.run(r() * 2 - 1) * e * 2.5; }
      normalize(L, R, 0.8);
    });
  },
  rim(K) {
    return newBuf(K, 0.12, (L, R, sr, n) => {
      const r = rngOf(9), bp = Biquad("bandpass", 2200, 3, sr);
      for (let i = 0; i < n; i++) { const t = i / sr; L[i] = R[i] = Math.sin(TAU * 1650 * t) * Math.exp(-t / 0.012) * 0.7 + bp.run(r() * 2 - 1) * Math.exp(-t / 0.006) * 2; }
      normalize(L, R, 0.85);
    });
  },
  snap(K) {
    return newBuf(K, 0.2, (L, R, sr, n) => {
      const r = rngOf(11), bp = Biquad("bandpass", 2600, 1.6, sr), bp2 = Biquad("bandpass", 2700, 1.6, sr);
      for (let i = 0; i < n; i++) { const t = i / sr, e = (t < 0.001 ? t / 0.001 : 1) * Math.exp(-t / 0.03); L[i] = bp.run(r() * 2 - 1) * e * 3; R[i] = bp2.run(r() * 2 - 1) * e * 3; }
      normalize(L, R, 0.85);
    });
  },
  tom(K, o) {
    const p = Object.assign({ f: 110 }, o);
    return newBuf(K, 0.9, (L, R, sr, n) => {
      const r = rngOf(hash("tom", p.f)), lp = Biquad("lowpass", 1200, 0.7, sr); let ph = 0;
      for (let i = 0; i < n; i++) { const t = i / sr; ph += TAU * (p.f * (1 + 0.6 * Math.exp(-t / 0.03))) / sr; L[i] = R[i] = sat(Math.sin(ph) * Math.exp(-t / 0.28) + lp.run(r() * 2 - 1) * Math.exp(-t / 0.02) * 0.5, 1.8); }
      normalize(L, R, 0.9);
    });
  },
  // 8bit の音（LFSR ノイズ）
  chipnoise(K, o) {
    const p = Object.assign({ decay: 0.12, period: 8, short: false }, o);
    return newBuf(K, p.decay * 4, (L, R, sr, n) => {
      let reg = 1, v = 1, c = 0;
      for (let i = 0; i < n; i++) {
        if (++c >= p.period) { c = 0; const bit = (reg ^ (reg >> (p.short ? 6 : 1))) & 1; reg = (reg >> 1) | (bit << 14); v = reg & 1 ? 1 : -1; }
        L[i] = R[i] = v * Math.exp(-(i / sr) / p.decay) * 0.6;
      }
    });
  },
};
// 撥弦（Karplus-Strong）：ギター・ハープ・琴のような音
function karplus(K, midi, o) {
  const p = Object.assign({ decay: 1.4, bright: 0.6, len: 2.2, body: 0.3 }, o), f = mtof(midi);
  return newBuf(K, p.len, (L, R, sr, n) => {
    const r = rngOf(hash("ks", midi, p.bright)), s = 0.5 - 0.42 * p.bright, N = sr / f - s, g = Math.pow(10, -3 / (f * p.decay)), y = new Float32Array(n);
    const ex = Math.ceil(N) + 2; let lp = 0; const a = 0.25 + 0.7 * p.bright;
    for (let i = 0; i < Math.min(ex, n); i++) { lp += a * (r() * 2 - 1 - lp); y[i] = lp; }
    const at = (x) => { const i = Math.floor(x), fr = x - i; return i < 0 ? 0 : y[i] * (1 - fr) + y[i + 1] * fr; };
    for (let i = ex; i < n; i++) y[i] = g * ((1 - s) * at(i - N) + s * at(i - N - 1));
    const lpf = Biquad("lowpass", Math.min(9000, f * 14), 0.6, sr), hp = Biquad("highpass", 60, 0.7, sr);
    for (let i = 0; i < n; i++) { const v = hp.run(lpf.run(y[i])); L[i] = v; R[i] = v; }
    normalize(L, R, 0.8);
  });
}
// FM（周波数変調）：ベル・エレピ・ガラス
function fmTone(K, midi, o) {
  const p = Object.assign({ ratio: 3.5, index: 3, idec: 0.35, decay: 1.6, dur: 9, rel: 0.15, tine: 0, len: 2.5, detune: 0.0008, ratio2: 0, mix2: 0 }, o), f = mtof(midi);
  return newBuf(K, p.len, (L, R, sr, n) => {
    for (let c = 0; c < 2; c++) {
      const d = c ? R : L, ff = f * (1 + (c ? p.detune : -p.detune));
      let pc = 0, pm = 0, p2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr; pc += TAU * ff / sr; pm += TAU * ff * p.ratio / sr; p2 += TAU * ff * p.ratio2 / sr;
        const I = p.index * (Math.exp(-t / p.idec) * 0.85 + 0.15);
        let amp = (t < 0.002 ? t / 0.002 : 1) * Math.exp(-t / p.decay);
        if (t > p.dur) amp *= Math.exp(-(t - p.dur) / p.rel);
        let y = Math.sin(pc + I * Math.sin(pm)) * amp;
        if (p.mix2) y += Math.sin(p2) * Math.exp(-t / (p.decay * 0.3)) * p.mix2 * amp;
        if (p.tine) y += Math.sin(TAU * ff * 14 * t) * Math.exp(-t / 0.012) * p.tine;
        d[i] = y;
      }
    }
    normalize(L, R, 0.8);
  });
}
function mallet(K, midi, o) {
  const p = Object.assign({ decay: 0.5, parts: [[1, 1, 1], [3.93, 0.35, 0.14], [9.2, 0.12, 0.05]] }, o), f = mtof(midi);
  return newBuf(K, p.decay * 4 + 0.05, (L, R, sr, n) => {
    const r = rngOf(hash("mallet", midi)), bp = Biquad("bandpass", Math.min(f * 4, 9000), 2, sr);
    for (let i = 0; i < n; i++) {
      const t = i / sr; let y = 0;
      for (const [k, a, dd] of p.parts) if (f * k < sr * 0.45) y += Math.sin(TAU * f * k * t) * a * Math.exp(-t / (p.decay * dd));
      y += bp.run(r() * 2 - 1) * Math.exp(-t / 0.004) * 0.4;
      L[i] = R[i] = y * (t < 0.001 ? t / 0.001 : 1);
    }
    normalize(L, R, 0.8);
  });
}
// 効果音用の「打った」ベル・ガラス（曲の FM ベルとは別）。少し外れた倍音が早く消え、打った瞬間の「コッ」が入るので、電子的な通知音に聞こえにくい
const STRUCK = {
  bell: { decay: 1.0, hit: 0.25, hitF: 3.5, parts: [[1, 1, 1], [1.0025, 0.35, 0.8], [2.0, 0.2, 0.45], [2.76, 0.12, 0.28], [5.4, 0.045, 0.12], [8.93, 0.02, 0.06]] },
  glass: { decay: 0.4, hit: 0.15, hitF: 2, parts: [[1, 1, 1], [2.76, 0.16, 0.25], [5.4, 0.05, 0.1]] },
  soft: { decay: 0.65, hit: 0.08, hitF: 1.5, parts: [[1, 1, 1], [2.0, 0.12, 0.4], [3.0, 0.04, 0.2]] },
};
function struck(K, midi, kind) {
  const p = STRUCK[kind] || STRUCK.bell, f = mtof(midi);
  return newBuf(K, p.decay * 4 + 0.05, (L, R, sr, n) => {
    for (let c = 0; c < 2; c++) {
      const d = c ? R : L, r = rngOf(hash("struck", kind, midi, c)), bp = Biquad("bandpass", Math.min(f * p.hitF, 9000), 1.5, sr), det = c ? 1.0009 : 0.9991;
      for (let i = 0; i < n; i++) {
        const t = i / sr; let y = 0;
        for (const [k, a, dd] of p.parts) if (f * k < sr * 0.45) y += Math.sin(TAU * f * k * det * t) * a * Math.exp(-t / (p.decay * dd));
        y += bp.run(r() * 2 - 1) * Math.exp(-t / 0.003) * p.hit;
        d[i] = y * (t < 0.0015 ? t / 0.0015 : 1);
      }
    }
    normalize(L, R, 0.8);
  });
}

// ---------------------------------------------------------------- 残響（部屋の響き）を作る
const SPACES = {
  room: { decay: 0.75, pre: 0.008, damp: 0.65, er: 0.6 },
  plate: { decay: 1.7, pre: 0.012, damp: 0.25, er: 0.2 },
  hall: { decay: 2.8, pre: 0.028, damp: 0.5, er: 0.35 },
  big: { decay: 5, pre: 0.04, damp: 0.55, er: 0.25 },
};
function makeIR(K, kind) {
  const p = SPACES[kind] || SPACES.hall;
  return newBuf(K, p.pre + p.decay * 1.25, (L, R, sr, n) => {
    const kEnv = Math.exp(-6.9 / p.decay / sr), kFc = Math.exp(-p.damp * 3 / sr), s0 = Math.round(p.pre * sr), fade = Math.round(0.01 * sr);
    for (const [c, d] of [[0, L], [1, R]]) {
      const r = rngOf(hash("ir", kind, c)); let lp = 0, e = 0, env = 1, fcx = 12000;
      for (let i = 0; i < s0 && i < n; i++) d[i] = 0;
      for (let i = s0, j = 0; i < n; i++, j++) {
        const a = TAU * (fcx + 600) / sr; lp += (a / (1 + a)) * (r() * 2 - 1 - lp);
        d[i] = lp * env * (j < fade ? j / fade : 1); env *= kEnv; fcx *= kFc;
      }
      for (let k = 0; k < 10; k++) { const i = Math.floor((p.pre + 0.003 + r() * 0.07) * sr); if (i < n) d[i] += (r() < 0.5 ? -1 : 1) * p.er * (1 - k / 12); }
      for (let i = 0; i < n; i++) e += d[i] * d[i];
      const g = 1 / Math.sqrt(e); for (let i = 0; i < n; i++) d[i] *= g;
    }
  });
}

// ---------------------------------------------------------------- 曲のスタイル
// パターン：16文字＝1小節（16分音符）。x＝強く・o＝弱く・r＝連打・.＝休み・-＝前の音を伸ばす
// ベースの数字：1＝根音・3＝3度・5＝5度・7＝7度・8＝1オクターブ上
// e＝この元気さ（energy 0〜3）から鳴らす
const STYLES = {
  corporate: {
    name: "明るい企業紹介", summary: "さわやかで前向き。会社紹介・サービス紹介の定番", bpm: 112, range: [100, 120], key: "D", space: "hall",
    prog: ["I", "V", "vi", "IV"], pump: 0.18,
    parts: {
      pad: { e: 0, inst: "warmpad", vol: -13 },
      arp: { e: 1, inst: "pluck", rate: 8, seq: [0, 2, 1, 3, 2, 1, 3, 2], oct: 0, vol: -9, gate: 1.2 },
      kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
      snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -9 },
      hat: { e: 2, pat: { 2: "..x...x...x...x.", 3: "o.x.o.x.o.x.o.x." }, drum: "hat", vol: -15 },
      bass: { e: 2, pat: "1...1...1...1.5.", inst: "pluckbass", vol: -8 },
      chords: { e: 3, pat: "x..x..x...x..x..", inst: "ep", vol: -14, len: 2 },
      perc: { e: 3, pat: "oxoxoxoxoxoxoxox", drum: "shaker", vol: -21 },
    },
  },
  pop: {
    name: "元気なポップ", summary: "明るく弾む。商品紹介・SNS向け", bpm: 122, range: [114, 128], key: "E", space: "plate",
    prog: ["vi", "IV", "I", "V"], pump: 0.3,
    parts: {
      pad: { e: 0, inst: "supersaw", vol: -18, cutoff: 0.6 },
      chords: { e: 1, pat: "x..x..x...x..x..", inst: "pluck", vol: -10, len: 2 },
      kick: { e: 2, pat: { 2: "x...x...x...x...", 3: "x...x...x...x.x." }, drum: "kick", vol: -3 },
      snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -7 },
      hat: { e: 2, pat: "o.x.o.x.o.x.o.x.", drum: "hat", vol: -15 },
      bass: { e: 2, pat: "1..1..1...1..1.8", inst: "pluckbass", vol: -7 },
      arp: { e: 3, inst: "bell", rate: 16, seq: [0, 1, 2, 3, 4, 3, 2, 1], oct: 12, vol: -18 },
      perc: { e: 3, pat: "............x...", drum: "ohat", vol: -17 },
    },
  },
  lofi: {
    name: "ゆったりローファイ", summary: "くつろいだ、少しなつかしい音。日常・カフェ・作業風景", bpm: 82, range: [72, 90], key: "F", space: "room",
    prog: ["ii9", "V9", "Imaj7", "vi7"], swing: 0.28, human: 0.012, lofi: true,
    parts: {
      chords: { e: 0, pat: { 0: "x---------------", 1: "x-------x--x----" }, inst: "ep", vol: -8 },
      kick: { e: 2, pat: "x.....x...x....x", drum: "softkick", vol: -4 },
      snare: { e: 2, pat: "....x.......x...", drum: "snare", vol: -9 },
      hat: { e: 2, pat: "x.o.x.o.x.o.x.oo", drum: "hat", vol: -18 },
      bass: { e: 1, pat: "1-------1--1-5--", inst: "sub", vol: -6 },
      lead: { e: 3, inst: "bell", vol: -17 },
    },
  },
  house: {
    name: "都会的ハウス", summary: "おしゃれでスタイリッシュ。ファッション・新商品・イベント", bpm: 124, range: [118, 128], key: "Am", space: "plate",
    prog: ["i7", "VImaj7", "III", "VII"], pump: 0.55,
    parts: {
      pad: { e: 0, inst: "supersaw", vol: -19, cutoff: 0.45 },
      chords: { e: 1, pat: "..x...x...x..x..", inst: "stab", vol: -12 },
      kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -2 },
      snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -9 },
      hat: { e: 2, pat: { 2: "..x...x...x...x.", 3: "o.x.ooxoo.x.ooxo" }, drum: "hat", vol: -14 },
      bass: { e: 2, pat: "..1...1...1..1.8", inst: "sub", vol: -5 },
      perc: { e: 3, pat: "..x...x...x...x.", drum: "ohat", vol: -20 },
      arp: { e: 3, inst: "pluck", rate: 16, seq: [0, 2, 3, 1, 2, 4, 3, 2], oct: 12, vol: -18 },
    },
  },
  cinematic: {
    name: "壮大シネマティック", summary: "ドラマチックで感動的。周年・ブランド・決意表明", bpm: 90, range: [80, 100], key: "Dm", space: "big",
    prog: ["i", "VI", "III", "VII"], chordBars: 2, crash: false,
    parts: {
      pad: { e: 0, inst: "strings", vol: -9 },
      arp: { e: 1, inst: "pluck", rate: 8, seq: [0, 1, 2, 1], oct: 0, vol: -12, bright: 0.35 },
      bass: { e: 1, pat: "1---------------", inst: "sub", vol: -11 },
      perc: { e: 2, pat: { 2: "x...............", 3: "x..x..x.x...x..." }, drum: "tom", vol: -6 },
      kick: { e: 3, pat: "x.......x.......", drum: "boom", vol: -3 },
      lead: { e: 3, inst: "brass", vol: -14 },
    },
  },
  ambient: {
    name: "静かなアンビエント", summary: "広がりのある落ち着いた音。上品・高級感・技術紹介", bpm: 70, range: [60, 80], key: "E", space: "big",
    prog: ["Imaj7", "IVmaj7", "vi9", "IVmaj9"], chordBars: 2,
    parts: {
      pad: { e: 0, inst: "airpad", vol: -9 },
      arp: { e: 1, inst: "bell", rate: 8, seq: [0, 2, 4, 3, 1, 3, 2, 4], oct: 12, vol: -17, prob: 0.55 },
      bass: { e: 2, pat: "1---------------", inst: "sub", vol: -10 },
      perc: { e: 3, pat: "o.ox.oo.o.oxo.o.", drum: "shaker", vol: -22 },
      chords: { e: 3, pat: "x---------------", inst: "glass", vol: -16 },
    },
  },
  future: {
    name: "派手なフューチャーベース", summary: "キラキラして勢いがある。ゲーム・テック・若者向け", bpm: 145, range: [136, 152], key: "F", space: "plate",
    prog: ["IVmaj7", "V", "iii7", "vi"], pump: 0.75, half: true,
    parts: {
      pad: { e: 0, inst: "supersaw", vol: -17, cutoff: 0.5 },
      chords: { e: 2, pat: { 2: "x-----x-----x---", 3: "x..x..x...x.x..x" }, inst: "supersaw", vol: -11, len: 2 },
      kick: { e: 2, pat: "x.........x.....", drum: "kick", vol: -2 },
      snare: { e: 2, pat: "........x.......", drum: "snare", vol: -5 },
      hat: { e: 2, pat: { 2: "x.x.x.x.x.x.x.x.", 3: "x.x.x.x.x.x.xrxr" }, drum: "hat", vol: -16 },
      bass: { e: 2, pat: "1-----1-----1---", inst: "b808", vol: -6 },
      arp: { e: 1, inst: "bell", rate: 16, seq: [0, 2, 4, 2, 3, 1, 4, 2], oct: 12, vol: -17 },
    },
  },
  funk: {
    name: "楽しいファンク", summary: "ノリがよく陽気。イベント告知・人物紹介", bpm: 106, range: [98, 114], key: "Em", space: "room",
    prog: ["i7", "IV9"], swing: 0.12, human: 0.006,
    parts: {
      chords: { e: 1, pat: "..x..x....x..x.x", inst: "ep", vol: -11, len: 1 },
      kick: { e: 2, pat: "x..x..x...x.x...", drum: "kick", vol: -3 },
      snare: { e: 2, pat: "....x.......x..o", drum: "snare", vol: -7 },
      hat: { e: 2, pat: "xoxoxoxoxoxoxoxo", drum: "hat", vol: -16 },
      bass: { e: 1, pat: { 1: "1-..1...1-..1...", 2: "1..18.1.1.5.7.81" }, inst: "funkbass", vol: -6 },
      perc: { e: 3, pat: "..x.......x..x..", drum: "rim", vol: -17 },
      lead: { e: 3, inst: "sawlead", vol: -15 },
    },
  },
  chiptune: {
    name: "レトロゲーム（8bit）", summary: "ピコピコした懐かしいゲームの音", bpm: 150, range: [132, 168], key: "C", space: "room", spaceAmt: 0.06,
    prog: ["I", "vi", "IV", "V"],
    parts: {
      arp: { e: 0, inst: "chip", rate: 16, seq: [0, 1, 2, 3], oct: 12, vol: -17 },
      bass: { e: 1, pat: "1.1.5.1.1.1.5.8.", inst: "chipbass", vol: -8 },
      kick: { e: 2, pat: "x.....x.x.......", drum: "chipkick", vol: -6 },
      snare: { e: 2, pat: "....x.......x...", drum: "chipsnare", vol: -9 },
      hat: { e: 2, pat: "x.x.x.x.x.x.x.x.", drum: "chiphat", vol: -18 },
      lead: { e: 3, inst: "chiplead", vol: -14 },
    },
  },
  trap: {
    name: "かっこいいヒップホップ", summary: "重低音でクール。ストリート・スポーツ・挑戦", bpm: 140, range: [130, 150], key: "Cm", space: "hall",
    prog: ["i", "VI", "iv", "V"], half: true,
    parts: {
      pad: { e: 0, inst: "darkpad", vol: -15 },
      arp: { e: 1, inst: "bell", rate: 8, seq: [0, 2, 1, 2, 0, 2, 1, 3], oct: 12, vol: -15 },
      kick: { e: 2, pat: "x......x..x.....", drum: "kick808", vol: -4 },
      snare: { e: 2, pat: "........x.......", drum: "clap", vol: -5 },
      hat: { e: 2, pat: { 2: "x.x.x.x.x.x.x.x.", 3: "xxx.x.xrx.xxx.rr" }, drum: "hat", vol: -16 },
      bass: { e: 2, pat: "1------1--1-----", inst: "b808", vol: -5, glide: true },
    },
  },
  tech: {
    name: "クールなテック", summary: "近未来・サイバー・精密。IT・AI・データ", bpm: 128, range: [120, 132], key: "F#m", space: "plate", echo: true,
    prog: ["i", "i", "VI", "VII"],
    parts: {
      pad: { e: 0, inst: "darkpad", vol: -15 },
      chords: { e: 1, pat: "x.....x.....x...", inst: "glass", vol: -16 },
      kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
      perc: { e: 2, pat: "..x..x....x..x.x", drum: "rim", vol: -16 },
      hat: { e: 2, pat: "..x...x...x...x.", drum: "hat", vol: -15 },
      bass: { e: 2, pat: "1.1.1..11..1.1..", inst: "fmbass", vol: -8 },
      snare: { e: 3, pat: "....x.......x...", drum: "snap", vol: -12 },
      arp: { e: 3, inst: "pluck", rate: 16, seq: [0, 3, 1, 4, 2, 3, 1, 4], oct: 12, vol: -18, bright: 0.85 },
    },
  },
  acoustic: {
    name: "やさしいアコースティック", summary: "温かく手づくり感。人・暮らし・食べ物", bpm: 96, range: [86, 106], key: "G", space: "room",
    prog: ["I", "V", "vi", "IV"], human: 0.008,
    parts: {
      chords: { e: 0, pat: { 0: "x---------------", 1: "x..x..x.x.x..x.." }, inst: "guitar", vol: -8 },
      bass: { e: 2, pat: "1-------5-------", inst: "sub", vol: -9 },
      kick: { e: 2, pat: "x.......x.......", drum: "softkick", vol: -6 },
      snare: { e: 2, pat: "....x.......x...", drum: "snap", vol: -12 },
      perc: { e: 1, pat: "oxoxoxoxoxoxoxox", drum: "shaker", vol: -20 },
      arp: { e: 3, inst: "marimba", rate: 8, seq: [2, 1, 3, 2, 4, 3, 2, 1], oct: 12, vol: -14 },
    },
  },
};

// ---------------------------------------------------------------- 曲の型（スタイルごとに3つ。plan の type："a"・"b"・"c"）
// スタイルと同じ書き方。違うのは：voicing（和音の積み方）・center（和音の高さの中心・MIDI）・melody（音階の上を歩く旋律）。
// voicing：close＝詰める・open＝2番目に高い音を1オクターブ下げて広げる・spread＝根音はベースに任せ上の音だけで積む
// melody：scale（音階）・lo〜hi（音域・MIDI）・hits（2小節の句のうち1小節目の音数）・rot（リズムをずらす）・gate（音の長さ）
// 型を指定しないときは、上のスタイルがそのまま鳴る（今までの作品の音は変わらない）。
const eu = (k, rot = 0, ch = "x", n = 16) => euclid(n, k, rot).map((v) => (v ? ch : ".")).join("");
const TYPES = {
  corporate: {
    a: { name: "アコースティック", summary: "ギターとマリンバ。手づくり感のある会社・サービス紹介", bpm: 104, key: "G", space: "room",
      prog: ["I", "V7sus4", "vi7", "IVadd9"], voicing: "open", center: 60,
      parts: {
        pad: { e: 0, inst: "warmpad", vol: -16 },
        chords: { e: 1, pat: "x..x..x.x.x..x..", inst: "guitar", vol: -8 },
        arp: { e: 2, inst: "marimba", rate: 8, seq: [0, 2, 1, 3, 2, 4, 3, 1], oct: 12, vol: -14 },
        kick: { e: 2, pat: "x.....x.x.......", drum: "softkick", vol: -3 },
        snare: { e: 2, pat: "....x.......x...", drum: "rim", vol: -9 },
        perc: { e: 2, pat: eu(11, 0, "o"), drum: "shaker", vol: -18 },
        bass: { e: 2, pat: "1...5...1...3.5.", inst: "pluckbass", vol: -9 },
        melody: { e: 3, inst: "guitar", scale: "majorPenta", lo: 67, hi: 83, hits: 5, rot: 2, vol: -10, gate: 1.4 },
      } },
    b: { name: "ピアノと弦の感動系", summary: "あたたかく前向き。採用・周年・社員紹介", bpm: 100, key: "C", space: "hall",
      prog: ["vi7", "IVmaj7", "Iadd9", "V"], voicing: "spread", center: 66,
      parts: {
        pad: { e: 1, inst: "strings", vol: -13 },
        chords: { e: 0, pat: "x-------x---x---", inst: "ep", vol: -11, len: 4 },
        arp: { e: 1, inst: "ep", rate: 8, seq: [0, 1, 2, 3, 4, 3, 2, 1], oct: 0, vol: -16 },
        kick: { e: 2, pat: "x.......x.x.....", drum: "softkick", vol: -3 },
        snare: { e: 3, pat: "....x.......x...", drum: "snare", vol: -12 },
        hat: { e: 3, pat: "..x...x...x...x.", drum: "hat", vol: -18 },
        bass: { e: 1, pat: "1-------1---5---", inst: "sub", vol: -10 },
        melody: { e: 2, inst: "bell", scale: "majorPenta", lo: 72, hi: 88, hits: 3, rot: 0, vol: -15, gate: 2 },
      } },
    c: { name: "テック寄りの軽快系", summary: "すっきり軽快。IT企業・アプリ・サービス説明", bpm: 118, key: "E", space: "plate", pump: 0.3,
      prog: ["Imaj7", "iii7", "vi7", "IVmaj7"], voicing: "spread", center: 66,
      parts: {
        pad: { e: 0, inst: "airpad", vol: -16 },
        chords: { e: 1, pat: "..x...x...x..x.x", inst: "stab", vol: -9 },
        arp: { e: 2, inst: "pluck", rate: 16, seq: [0, 2, 1, 3, 2, 4, 3, 5], oct: 12, vol: -17, prob: 0.7 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -9 },
        hat: { e: 2, pat: { 2: "..x...x...x...x.", 3: "x.xxx.xxx.xxx.xx" }, drum: "hat", vol: -17 },
        perc: { e: 3, pat: eu(5, 1), drum: "snap", vol: -15 },
        bass: { e: 2, pat: "1.8.1.8.1.8.1.8.", inst: "pluckbass", vol: -9 },
      } },
  },
  pop: {
    a: { name: "王道ポップ（ピアノ）", summary: "J-POP の王道進行。明るく覚えやすい", bpm: 120, key: "G", space: "plate", pump: 0.2,
      prog: ["IVmaj7", "V", "iii7", "vi"], voicing: "open", center: 64,
      parts: {
        pad: { e: 1, inst: "warmpad", vol: -17 },
        chords: { e: 0, pat: { 0: "x-------x-------", 2: "x..x..x.x..x..x." }, inst: "ep", vol: -10, len: 2 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -7 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "hat", vol: -15 },
        bass: { e: 1, pat: "1...1...1...1.5.", inst: "pluckbass", vol: -7 },
        melody: { e: 2, inst: "bell", scale: "majorPenta", lo: 71, hi: 86, hits: 6, rot: 0, vol: -14, gate: 1 },
      } },
    b: { name: "キュートに跳ねる", summary: "かわいく弾む。食品・雑貨・子ども向け", bpm: 112, key: "A", space: "room", swing: 0.22,
      prog: ["I", "vi", "ii7", "V7"], voicing: "close", center: 66,
      parts: {
        chords: { e: 0, pat: "x...x.x...x.x...", inst: "marimba", vol: -8 },
        kick: { e: 2, pat: "x.....x.x.......", drum: "softkick", vol: -3 },
        snare: { e: 2, pat: "....x.......x...", drum: "snap", vol: -8 },
        hat: { e: 2, pat: "x.x.x.x.x.x.x.x.", drum: "hat", vol: -18 },
        bass: { e: 1, pat: "1...5...1...5.3.", inst: "pluckbass", vol: -8 },
        arp: { e: 3, inst: "glass", rate: 8, seq: [0, 2, 4, 2, 3, 1, 4, 2], oct: 12, vol: -18 },
        melody: { e: 2, inst: "chiplead", scale: "majorPenta", lo: 72, hi: 88, hits: 7, rot: 1, vol: -18, gate: 0.6 },
      } },
    c: { name: "エレクトロ・ポップ", summary: "4つ打ちでキラキラ。新商品・イベント・SNS", bpm: 126, key: "Bb", space: "plate", pump: 0.5,
      prog: ["I", "V", "vi", "iii", "IV", "I", "IV", "V"], voicing: "spread", center: 65,
      parts: {
        pad: { e: 0, inst: "supersaw", vol: -18, cutoff: 0.5 },
        chords: { e: 1, pat: "..x...x...x...x.", inst: "stab", vol: -10 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -8 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "ohat", vol: -16 },
        bass: { e: 2, pat: "1.1.1.1.1.1.1.8.", inst: "sub", vol: -6 },
        melody: { e: 3, inst: "sawlead", scale: "major", lo: 70, hi: 84, hits: 6, rot: 2, vol: -14, gate: 0.9 },
      } },
  },
  lofi: {
    a: { name: "雨の日のピアノ", summary: "しっとり静か。読書・夜・振り返り", bpm: 76, key: "Db", space: "room", swing: 0.25, human: 0.012, lofi: true,
      prog: ["IVmaj7", "iii7", "vi9", "ii7"], voicing: "spread", center: 65,
      parts: {
        chords: { e: 0, pat: { 0: "x---------------", 1: "x-------x-x-----" }, inst: "ep", vol: -8 },
        kick: { e: 2, pat: "x.......x.x.....", drum: "softkick", vol: -4 },
        snare: { e: 2, pat: "....x.......x...", drum: "rim", vol: -9 },
        hat: { e: 2, pat: "x.x.x.x.x.x.x.xo", drum: "hat", vol: -19 },
        bass: { e: 1, pat: "1-------1-----5-", inst: "sub", vol: -6 },
        melody: { e: 3, inst: "bell", scale: "majorPenta", lo: 70, hi: 84, hits: 3, rot: 1, vol: -16, gate: 1.5 },
      } },
    b: { name: "ジャジーなギター", summary: "おしゃれで温かい。カフェ・暮らし・料理", bpm: 86, key: "Bb", space: "room", swing: 0.3, human: 0.01, lofi: true,
      prog: ["ii7", "V7", "Imaj7", "VI7"], voicing: "close", center: 64,
      parts: {
        chords: { e: 0, pat: { 0: "x---------------", 1: "x.....x...x....." }, inst: "guitar", vol: -8 },
        kick: { e: 2, pat: "x.....x...x.....", drum: "softkick", vol: -4 },
        snare: { e: 2, pat: "....x.......x...", drum: "snare", vol: -9 },
        hat: { e: 2, pat: "x.ox.ox.x.ox.oxo", drum: "hat", vol: -19 },
        perc: { e: 3, pat: "oxoxoxoxoxoxoxox", drum: "shaker", vol: -22 },
        bass: { e: 1, pat: "1---3---5---3---", inst: "sub", vol: -7 },
        melody: { e: 2, inst: "guitar", scale: "majorPenta", lo: 65, hi: 79, hits: 4, rot: 2, vol: -10, gate: 1.2 },
      } },
    c: { name: "夜のチルホップ", summary: "少し暗く落ち着く。夜景・都会・集中", bpm: 80, key: "Cm", space: "hall", swing: 0.24, human: 0.012, lofi: true,
      prog: ["i9", "iv7", "VImaj7", "V7"], voicing: "spread", center: 64,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -16 },
        chords: { e: 1, pat: "x-------..x-----", inst: "ep", vol: -10 },
        kick: { e: 2, pat: "x......x..x.....", drum: "softkick", vol: -4 },
        snare: { e: 2, pat: "....x.......x...", drum: "snare", vol: -9 },
        hat: { e: 2, pat: "x.x.x.x.x.x.x.x.", drum: "hat", vol: -19 },
        bass: { e: 1, pat: "1-------1--1----", inst: "sub", vol: -6 },
        melody: { e: 3, inst: "glass", scale: "minorPenta", lo: 72, hi: 86, hits: 3, rot: 0, vol: -15, gate: 1.6 },
      } },
  },
  house: {
    a: { name: "ディープハウス", summary: "大人っぽく渋い。高級感・夜・ブランド", bpm: 122, key: "Fm", space: "plate", pump: 0.5,
      prog: ["i9", "VImaj7", "iv9", "v7"], voicing: "spread", center: 65,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -15 },
        chords: { e: 1, pat: "..x..x....x..x..", inst: "stab", vol: -12 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -10 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "hat", vol: -14 },
        perc: { e: 3, pat: "oxoxoxoxoxoxoxox", drum: "shaker", vol: -21 },
        bass: { e: 2, pat: "1..1..1...1..1..", inst: "sub", vol: -5 },
      } },
    b: { name: "ピアノハウス", summary: "明るく華やか。新生活・オープン・お祝い", bpm: 124, key: "G", space: "plate", pump: 0.4,
      prog: ["I", "V", "vi7", "IVmaj7"], voicing: "open", center: 64,
      parts: {
        pad: { e: 0, inst: "warmpad", vol: -16 },
        chords: { e: 1, pat: "x..x..x...x..x..", inst: "ep", vol: -8, len: 2 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -9 },
        hat: { e: 2, pat: { 2: "..x...x...x...x.", 3: "o.x.ooxoo.x.ooxo" }, drum: "hat", vol: -14 },
        bass: { e: 2, pat: "..1...1...1..1.8", inst: "pluckbass", vol: -7 },
        melody: { e: 3, inst: "bell", scale: "majorPenta", lo: 74, hi: 88, hits: 5, rot: 1, vol: -16, gate: 1 },
      } },
    c: { name: "ニューディスコ", summary: "きらびやかで踊れる。ファッション・パーティ", bpm: 118, key: "Dm", space: "room", pump: 0.35,
      prog: ["i7", "iv7", "VII", "III"], voicing: "close", center: 63,
      parts: {
        pad: { e: 1, inst: "strings", vol: -16 },
        chords: { e: 0, pat: "..x...x...x...x.", inst: "guitar", vol: -9 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -8 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "ohat", vol: -16 },
        bass: { e: 1, pat: "1.8.1.8.1.8.1.8.", inst: "funkbass", vol: -6 },
        melody: { e: 3, inst: "sawlead", scale: "minorPenta", lo: 69, hi: 81, hits: 5, rot: 0, vol: -16, gate: 0.8 },
      } },
  },
  cinematic: {
    a: { name: "エピック・ハイブリッド", summary: "力強く迫力がある。決意・挑戦・ブランドの宣言", bpm: 96, key: "Cm", space: "big", crash: false,
      prog: ["i", "VI", "iv", "V"], voicing: "open", center: 60,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -10 },
        arp: { e: 1, inst: "pluck", rate: 16, seq: [0, 0, 2, 0, 1, 0, 2, 1], oct: -12, vol: -11, bright: 0.3 },
        bass: { e: 2, pat: "1.1.1.1.1.1.1.1.", inst: "sub", vol: -10 },
        perc: { e: 2, pat: eu(7, 0), drum: "tom", vol: -8 },
        kick: { e: 2, pat: "x.....x...x.....", drum: "boom", vol: -3 },
        snare: { e: 3, pat: "........x.......", drum: "snare", vol: -6 },
        chords: { e: 3, pat: "x.....x.....x...", inst: "brass", vol: -14, len: 3 },
        melody: { e: 3, inst: "strings", scale: "harmonicMinor", lo: 67, hi: 82, hits: 4, rot: 0, vol: -10, gate: 1.8 },
      } },
    b: { name: "感動のピアノと弦", summary: "やさしく胸を打つ。感謝・周年・物語", bpm: 84, key: "Eb", space: "big", crash: false,
      prog: ["vi7", "IVmaj7", "Iadd9", "V7sus4"], voicing: "spread", center: 65,
      parts: {
        pad: { e: 1, inst: "strings", vol: -11 },
        arp: { e: 0, inst: "ep", rate: 8, seq: [0, 2, 4, 1, 3, 2, 4, 3], oct: 0, vol: -12 },
        bass: { e: 1, pat: "1---------------", inst: "sub", vol: -12 },
        kick: { e: 3, pat: "x.......x.......", drum: "boom", vol: -4 },
        perc: { e: 3, pat: "....x.......x...", drum: "tom", vol: -12 },
        melody: { e: 2, inst: "glass", scale: "majorPenta", lo: 74, hi: 89, hits: 3, rot: 1, vol: -13, gate: 2 },
      } },
    c: { name: "緊張感・サスペンス", summary: "張りつめた空気。謎・問題提起・ビフォー", bpm: 100, key: "Em", space: "big", crash: false,
      prog: ["i", "bIImaj7", "i", "VI"], voicing: "close", center: 58,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -9 },
        bass: { e: 1, pat: "1.1.1.1.1.1.1.1.", inst: "fmbass", vol: -12 },
        arp: { e: 2, inst: "glass", rate: 16, seq: [4, 2, 5, 1, 3, 0, 5, 2], oct: 12, vol: -21, prob: 0.55 },
        perc: { e: 2, pat: eu(5, 0), drum: "rim", vol: -13 },
        kick: { e: 3, pat: "x.........x.....", drum: "boom", vol: -3 },
        snare: { e: 3, pat: eu(3, 4), drum: "tom", vol: -8 },
      } },
  },
  ambient: {
    a: { name: "水の中（ピアノとベル）", summary: "透きとおって静か。美容・水・やすらぎ", bpm: 66, key: "Db", space: "big", chordBars: 2,
      prog: ["Imaj9", "vi9", "IVmaj7", "V7sus4"], voicing: "spread", center: 66,
      parts: {
        pad: { e: 0, inst: "airpad", vol: -11 },
        arp: { e: 1, inst: "ep", rate: 8, seq: [0, 2, 4, 3, 1, 3, 2, 4], oct: 0, vol: -15, prob: 0.7 },
        bass: { e: 2, pat: "1---------------", inst: "sub", vol: -11 },
        melody: { e: 2, inst: "glass", scale: "majorPenta", lo: 76, hi: 91, hits: 2, rot: 3, vol: -15, gate: 2 },
      } },
    b: { name: "夜明けの弦", summary: "ゆっくり光が差す。始まり・希望・理念", bpm: 72, key: "D", space: "big", chordBars: 2,
      prog: ["IVadd9", "I", "V", "vi7"], voicing: "open", center: 62,
      parts: {
        pad: { e: 0, inst: "strings", vol: -11 },
        arp: { e: 1, inst: "bell", rate: 8, seq: [0, 2, 4, 3, 1, 3, 2, 4], oct: 12, vol: -18, prob: 0.5 },
        bass: { e: 2, pat: "1---------------", inst: "sub", vol: -10 },
        chords: { e: 3, pat: "x-------x-------", inst: "warmpad", vol: -16 },
        perc: { e: 3, pat: "o.......o.......", drum: "tom", vol: -16 },
      } },
    c: { name: "電子音の粒", summary: "静かで知的。研究・データ・技術の解説", bpm: 76, key: "Am", space: "big", chordBars: 2, echo: true,
      prog: ["i9", "VImaj7", "III", "VII6"], voicing: "spread", center: 64,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -12 },
        arp: { e: 1, inst: "glass", rate: 16, seq: [0, 3, 1, 4, 2, 5, 3, 1], oct: 12, vol: -20, prob: 0.6 },
        bass: { e: 2, pat: "1-------1-------", inst: "sub", vol: -11 },
        perc: { e: 2, pat: eu(5, 2), drum: "rim", vol: -19 },
        chords: { e: 3, pat: "x.......x.......", inst: "pluck", vol: -16 },
      } },
  },
  future: {
    a: { name: "キラキラ系", summary: "明るくまぶしい。ゲーム・アイドル・お祝い", bpm: 150, key: "Ab", space: "plate", pump: 0.75,
      prog: ["IVmaj9", "V7sus4", "iii7", "vi9"], voicing: "spread", center: 67,
      parts: {
        pad: { e: 0, inst: "airpad", vol: -15 },
        chords: { e: 2, pat: { 2: "x--x--x---x-x---", 3: "x..x..x...x.x.x." }, inst: "supersaw", vol: -11, len: 2 },
        kick: { e: 2, pat: "x.........x.....", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "........x.......", drum: "snare", vol: -5 },
        hat: { e: 2, pat: { 2: "x.x.x.x.x.x.x.x.", 3: "xrx.x.xrx.x.x.xr" }, drum: "hat", vol: -16 },
        bass: { e: 2, pat: "1-----1-----1-5-", inst: "b808", vol: -6 },
        arp: { e: 1, inst: "glass", rate: 16, seq: [0, 2, 4, 3, 5, 4, 2, 1], oct: 12, vol: -20 },
        melody: { e: 3, inst: "chiplead", scale: "majorPenta", lo: 72, hi: 86, hits: 7, rot: 1, vol: -14, gate: 0.8 },
      } },
    b: { name: "メロウ・ダーク", summary: "切なく深い。夜・ストーリー・大人向けテック", bpm: 140, key: "Fm", space: "hall", pump: 0.6,
      prog: ["i9", "VImaj7", "IIImaj7", "VII6"], voicing: "open", center: 66,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -12 },
        chords: { e: 2, pat: "x-------x---x---", inst: "supersaw", vol: -13, len: 4, cutoff: 0.35 },
        kick: { e: 2, pat: "x......x..x.....", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "........x.......", drum: "snare", vol: -5 },
        hat: { e: 2, pat: { 2: "..x...x...x...x.", 3: "x.xx..x.x.xx..x." }, drum: "hat", vol: -17 },
        perc: { e: 3, pat: eu(3, 2), drum: "rim", vol: -14 },
        bass: { e: 2, pat: "1-------1---5---", inst: "sub", vol: -7 },
        melody: { e: 2, inst: "sawlead", scale: "minorPenta", lo: 65, hi: 80, hits: 4, rot: 0, vol: -15, gate: 1.6 },
      } },
    c: { name: "アップリフト", summary: "4つ打ちで高揚する。発表・カウントダウン・達成", bpm: 152, key: "D", space: "plate", pump: 0.5,
      prog: ["vi7", "IVmaj7", "I", "V7sus4"], voicing: "close", center: 64,
      parts: {
        pad: { e: 1, inst: "supersaw", vol: -19, cutoff: 0.4 },
        chords: { e: 2, pat: "..x...x...x...x.", inst: "stab", vol: -9 },
        kick: { e: 2, pat: { 2: "x.......x.......", 3: "x...x...x...x..." }, drum: "kick", vol: -2 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -8 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "ohat", vol: -16 },
        bass: { e: 2, pat: "1.1.1.1.1.1.1.8.", inst: "pluckbass", vol: -8 },
        arp: { e: 1, inst: "pluck", rate: 16, seq: [0, 1, 2, 3, 4, 3, 2, 1], oct: 12, vol: -15 },
      } },
  },
  funk: {
    a: { name: "ディスコ・ファンク", summary: "陽気でにぎやか。セール・イベント・お祭り", bpm: 112, key: "A", space: "room", swing: 0.08, human: 0.006,
      prog: ["I7", "I7", "IV7", "IV7"], voicing: "close", center: 62,
      parts: {
        chords: { e: 0, pat: "..x..x.x..x..x.x", inst: "guitar", vol: -9 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -7 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "ohat", vol: -17 },
        bass: { e: 1, pat: "1.8.1.8.1.8.1.87", inst: "funkbass", vol: -6 },
        melody: { e: 3, inst: "brass", scale: "majorPenta", lo: 69, hi: 81, hits: 6, rot: 2, vol: -14, gate: 0.6 },
      } },
    b: { name: "ネオソウル", summary: "ゆるく大人っぽい。人物インタビュー・夜のお店", bpm: 92, range: [86, 100], key: "Eb", space: "room", swing: 0.2, human: 0.01,
      prog: ["IVmaj9", "iii7", "ii9", "Imaj7"], voicing: "spread", center: 65,
      parts: {
        chords: { e: 0, pat: { 0: "x---------------", 1: "x-----x---x-----" }, inst: "ep", vol: -8 },
        kick: { e: 2, pat: "x......x..x.....", drum: "softkick", vol: -3 },
        snare: { e: 2, pat: "....x.......x..o", drum: "snare", vol: -8 },
        hat: { e: 2, pat: "x.xox.xox.xox.xo", drum: "hat", vol: -18 },
        bass: { e: 1, pat: "1-----1---5-----", inst: "sub", vol: -6 },
        melody: { e: 3, inst: "glass", scale: "majorPenta", lo: 70, hi: 84, hits: 4, rot: 1, vol: -16, gate: 1.4 },
      } },
    c: { name: "ブラス・ファンク", summary: "パワフルで派手。スポーツ・勝負・決めの場面", bpm: 108, key: "Gm", space: "room", swing: 0.1, human: 0.006,
      prog: ["i7", "i7", "IV7", "IV7"], voicing: "close", center: 64,
      parts: {
        chords: { e: 1, pat: "x..x......x..x..", inst: "brass", vol: -12 },
        kick: { e: 2, pat: "x..x..x...x.x...", drum: "kick", vol: -3 },
        snare: { e: 2, pat: "....x..o....x..o", drum: "snare", vol: -7 },
        hat: { e: 2, pat: "xoxoxoxoxoxoxoxo", drum: "hat", vol: -17 },
        perc: { e: 3, pat: "......x.......x.", drum: "tomhi", vol: -14 },
        bass: { e: 1, pat: { 1: "1-..1...1-..1...", 2: "1..18.1.1.5.7.81" }, inst: "funkbass", vol: -6 },
        melody: { e: 3, inst: "sawlead", scale: "minorPenta", lo: 67, hi: 79, hits: 5, rot: 0, vol: -16, gate: 0.7 },
      } },
  },
  chiptune: {
    a: { name: "冒険のダンジョン", summary: "少し不思議で勇ましい。挑戦・探検・RPG風", bpm: 140, range: [132, 150], key: "Am", space: "room",
      prog: ["i", "VI", "III", "VII"], voicing: "close", center: 64,
      parts: {
        arp: { e: 0, inst: "chip", rate: 16, seq: [0, 1, 2, 1], oct: 12, vol: -18 },
        bass: { e: 1, pat: "1.1.1.1.5.5.1.1.", inst: "chipbass", vol: -8 },
        kick: { e: 2, pat: "x.......x.x.....", drum: "chipkick", vol: -6 },
        snare: { e: 2, pat: "....x.......x...", drum: "chipsnare", vol: -9 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "chiphat", vol: -18 },
        melody: { e: 2, inst: "chiplead", scale: "harmonicMinor", lo: 69, hi: 84, hits: 6, rot: 0, vol: -15, gate: 0.8 },
      } },
    b: { name: "ゆかいなパズル", summary: "コミカルで軽い。クイズ・ハウツー・子ども向け", bpm: 128, range: [120, 136], key: "F", space: "room", swing: 0.25,
      prog: ["I", "vi", "ii", "V7"], voicing: "close", center: 66,
      parts: {
        arp: { e: 1, inst: "chip", rate: 8, seq: [0, 2, 1, 3], oct: 12, vol: -18 },
        bass: { e: 0, pat: "1...5...1...5...", inst: "chipbass", vol: -8 },
        kick: { e: 2, pat: "x.......x.......", drum: "chipkick", vol: -6 },
        snare: { e: 2, pat: "....x.......x...", drum: "chipsnare", vol: -10 },
        hat: { e: 3, pat: "x.x.x.x.x.x.x.x.", drum: "chiphat", vol: -19 },
        melody: { e: 1, inst: "chiplead", scale: "majorPenta", lo: 72, hi: 86, hits: 5, rot: 2, vol: -15, gate: 0.5 },
      } },
    c: { name: "ラストバトル", summary: "速くて熱い。カウントダウン・対決・クライマックス", bpm: 168, range: [160, 176], key: "Dm", space: "room",
      prog: ["i", "VII", "VI", "V"], voicing: "close", center: 62,
      parts: {
        arp: { e: 0, inst: "chip", rate: 16, seq: [0, 1, 2, 3, 2, 1], oct: 12, vol: -18 },
        bass: { e: 1, pat: "1.8.1.8.1.8.1.8.", inst: "chipbass", vol: -8 },
        kick: { e: 2, pat: "x...x...x...x.x.", drum: "chipkick", vol: -6 },
        snare: { e: 2, pat: "....x.......x.x.", drum: "chipsnare", vol: -9 },
        hat: { e: 2, pat: "x.x.x.x.x.x.x.x.", drum: "chiphat", vol: -18 },
        melody: { e: 2, inst: "chiplead", scale: "harmonicMinor", lo: 69, hi: 86, hits: 9, rot: 0, vol: -15, gate: 0.7 },
      } },
  },
  trap: {
    a: { name: "ダーク・トラップ", summary: "重く不穏。ストリート・夜・強いメッセージ", bpm: 145, key: "F#m", space: "hall",
      prog: ["i", "VI", "i", "V"], voicing: "close", center: 62,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -14 },
        arp: { e: 1, inst: "bell", rate: 8, seq: [0, 1, 2, 1, 0, 2, 1, 0], oct: 12, vol: -16 },
        kick: { e: 2, pat: "x.........x..x..", drum: "kick808", vol: -4 },
        snare: { e: 2, pat: "........x.......", drum: "clap", vol: -5 },
        hat: { e: 2, pat: { 2: "x.x.x.x.x.x.x.x.", 3: "x.xrx.x.xrx.xxrr" }, drum: "hat", vol: -16 },
        bass: { e: 2, pat: "1---------1--1--", inst: "b808", vol: -5, glide: true },
      } },
    b: { name: "メロディック・トラップ", summary: "エモーショナルで切ない。若者・挑戦・成長", bpm: 135, key: "Ab", space: "hall",
      prog: ["vi7", "IVmaj7", "I", "V"], voicing: "spread", center: 64,
      parts: {
        pad: { e: 0, inst: "strings", vol: -16 },
        arp: { e: 0, inst: "guitar", rate: 8, seq: [0, 2, 1, 3, 2, 1, 3, 2], oct: 0, vol: -12 },
        kick: { e: 2, pat: "x......x..x.....", drum: "kick808", vol: -4 },
        snare: { e: 2, pat: "........x.......", drum: "clap", vol: -6 },
        hat: { e: 2, pat: { 2: "x.x.x.x.x.x.x.x.", 3: "x.x.xrx.x.x.xrrr" }, drum: "hat", vol: -17 },
        bass: { e: 2, pat: "1------1--1-----", inst: "b808", vol: -5, glide: true },
        melody: { e: 3, inst: "glass", scale: "majorPenta", lo: 72, hi: 86, hits: 4, rot: 1, vol: -15, gate: 1.4 },
      } },
    c: { name: "ドリル", summary: "すべるベースと刻むハイハット。スポーツ・ファッション", bpm: 142, key: "Ebm", space: "hall",
      prog: ["i", "VI", "iv", "V"], voicing: "open", center: 61,
      parts: {
        pad: { e: 0, inst: "strings", vol: -14 },
        kick: { e: 2, pat: "x.........x.....", drum: "kick808", vol: -4 },
        snare: { e: 2, pat: "......x........x", drum: "snare", vol: -6 },
        hat: { e: 2, pat: "x..x..x.x..x..x.", drum: "hat", vol: -16 },
        perc: { e: 3, pat: "...x.......x..x.", drum: "rim", vol: -16 },
        bass: { e: 2, pat: "1-----1--1--1---", inst: "b808", vol: -5, glide: true },
        melody: { e: 3, inst: "strings", scale: "harmonicMinor", lo: 66, hi: 78, hits: 3, rot: 0, vol: -13, gate: 1.8 },
      } },
  },
  tech: {
    a: { name: "ミニマル・データ", summary: "淡々と正確。データ・分析・仕組みの説明", bpm: 124, range: [118, 130], key: "Dm", space: "plate", echo: true, chordBars: 2,
      prog: ["i7", "VImaj7"], voicing: "open", center: 60,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -16 },
        arp: { e: 0, inst: "pluck", rate: 16, seq: [0, 2, 1, 3, 0, 4, 1, 2], oct: 12, vol: -17, bright: 0.85 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
        perc: { e: 2, pat: eu(5, 2), drum: "rim", vol: -16 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "hat", vol: -15 },
        bass: { e: 1, pat: "1...1...1...1...", inst: "fmbass", vol: -9 },
        chords: { e: 3, pat: "x.....x.....x...", inst: "glass", vol: -17 },
      } },
    b: { name: "AI・明るい未来", summary: "クリーンで前向き。AI・新サービス・DX", bpm: 126, key: "B", space: "plate", echo: true, pump: 0.3,
      prog: ["Imaj7", "V", "vi7", "IVmaj9"], voicing: "spread", center: 65,
      parts: {
        pad: { e: 0, inst: "airpad", vol: -14 },
        chords: { e: 1, pat: "x.....x.....x...", inst: "stab", vol: -11 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -3 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -10 },
        hat: { e: 2, pat: "..x...x...x...x.", drum: "hat", vol: -15 },
        bass: { e: 2, pat: "1.1.1.1.1.1.1.1.", inst: "pluckbass", vol: -9 },
        melody: { e: 3, inst: "glass", scale: "majorPenta", lo: 74, hi: 88, hits: 5, rot: 1, vol: -16, gate: 1 },
      } },
    c: { name: "サイバー（重い）", summary: "攻撃的で暗い。セキュリティ・ゲーム・近未来", bpm: 132, range: [126, 138], key: "Cm", space: "plate", echo: true, pump: 0.4,
      prog: ["i", "bII", "i", "VII"], voicing: "close", center: 60,
      parts: {
        pad: { e: 0, inst: "darkpad", vol: -14 },
        chords: { e: 1, pat: "x..x..x...x..x..", inst: "stab", vol: -11 },
        kick: { e: 2, pat: "x...x...x...x...", drum: "kick", vol: -2 },
        snare: { e: 2, pat: "....x.......x...", drum: "clap", vol: -9 },
        hat: { e: 2, pat: "xoxoxoxoxoxoxoxo", drum: "hat", vol: -17 },
        bass: { e: 1, pat: "1111.1111.111.11", inst: "fmbass", vol: -9 },
        arp: { e: 3, inst: "pluck", rate: 16, seq: [0, 3, 1, 4, 2, 5, 1, 3], oct: 12, vol: -18, bright: 0.9 },
      } },
  },
  acoustic: {
    a: { name: "ほのぼのウクレレ風", summary: "のんびり明るい。日常・動物・こども", bpm: 104, range: [96, 112], key: "C", space: "room", human: 0.008,
      prog: ["I", "vi7", "ii7", "V7"], voicing: "close", center: 66,
      parts: {
        chords: { e: 0, pat: "x.xx.xx.x.xx.xx.", inst: "pluck", vol: -10 },
        bass: { e: 2, pat: "1.......5.......", inst: "sub", vol: -9 },
        kick: { e: 2, pat: "x.......x.......", drum: "softkick", vol: -6 },
        snare: { e: 2, pat: "....x.......x...", drum: "snap", vol: -11 },
        perc: { e: 1, pat: "oxoxoxoxoxoxoxox", drum: "shaker", vol: -20 },
        melody: { e: 3, inst: "bell", scale: "majorPenta", lo: 72, hi: 86, hits: 5, rot: 0, vol: -16, gate: 1 },
      } },
    b: { name: "ピアノの弾き語り", summary: "素朴でまっすぐ。想い・手紙・お客様の声", bpm: 88, range: [80, 96], key: "Eb", space: "hall", human: 0.008,
      prog: ["I", "V", "vi7", "iii7", "IV", "I", "ii7", "V"], voicing: "open", center: 62,
      parts: {
        chords: { e: 0, pat: "x...x...x...x...", inst: "ep", vol: -9, len: 3 },
        bass: { e: 1, pat: "1-------1-------", inst: "sub", vol: -10 },
        kick: { e: 2, pat: "x.......x.......", drum: "softkick", vol: -6 },
        snare: { e: 2, pat: "....x.......x...", drum: "rim", vol: -12 },
        pad: { e: 3, inst: "strings", vol: -16 },
      } },
    c: { name: "マリンバと木の音", summary: "コロコロ軽やか。暮らし・食・ナチュラル", bpm: 100, key: "D", space: "room", human: 0.008,
      prog: ["I", "IVadd9", "vi7", "V"], voicing: "open", center: 64,
      parts: {
        chords: { e: 1, pat: "x-------x-------", inst: "guitar", vol: -11 },
        arp: { e: 0, inst: "marimba", rate: 8, seq: [0, 2, 1, 3, 2, 4, 3, 1], oct: 0, vol: -11 },
        bass: { e: 2, pat: "1...5...1...5...", inst: "pluckbass", vol: -10 },
        kick: { e: 2, pat: "x.......x.......", drum: "softkick", vol: -6 },
        snare: { e: 2, pat: "....x.......x...", drum: "rim", vol: -11 },
        perc: { e: 3, pat: eu(7, 1, "o"), drum: "shaker", vol: -19 },
        melody: { e: 3, inst: "marimba", scale: "majorPenta", lo: 74, hi: 88, hits: 5, rot: 1, vol: -12, gate: 0.9 },
      } },
  },
};
const MEL_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], majorPenta: [0, 2, 4, 7, 9], minorPenta: [0, 3, 5, 7, 10], harmonicMinor: [0, 2, 3, 5, 7, 8, 11], dorian: [0, 2, 3, 5, 7, 9, 10] };
// 型の音量の較正値（dB）。型を足したら測り直す
const CAL_TYPE = { "corporate.a": 0.9, "corporate.b": -3.2, "corporate.c": -1.8, "pop.a": 0.1, "pop.b": 0.5, "pop.c": -0.7, "lofi.a": 2.4, "lofi.b": 3.2, "lofi.c": 2.7, "house.a": 0.6, "house.b": 0, "house.c": -0.5, "cinematic.a": -2.5, "cinematic.b": 1.6, "cinematic.c": 3, "ambient.a": 3.2, "ambient.b": 2.2, "ambient.c": 3.2, "future.a": 0.5, "future.b": 0.2, "future.c": 1, "funk.a": -1.5, "funk.b": -1.9, "funk.c": 0.6, "chiptune.a": 2, "chiptune.b": 5.3, "chiptune.c": 1.7, "trap.a": 1.1, "trap.b": 1, "trap.c": 1.7, "tech.a": 0.8, "tech.b": 0.6, "tech.c": -1.4, "acoustic.a": 0.5, "acoustic.b": 1.6, "acoustic.c": 5.1 };
const MIX_TYPE = { "corporate.a": { pad: 2.2, chords: -1.6, arp: 2.1, melody: 5.3 }, "corporate.b": { arp: 5.4, snare: 2.7, melody: 5.5 }, "corporate.c": { pad: 2.6, arp: 4.4 }, "pop.b": { melody: 3.6 }, "pop.c": { melody: 2.6 }, "lofi.a": { hat: 1.8, melody: 4.5 }, "lofi.b": { perc: 1.6, melody: 3.6 }, "lofi.c": { hat: 2, melody: 5.1 }, "house.b": { melody: 2.6 }, "house.c": { melody: 3.5 }, "cinematic.a": { bass: 1.9, chords: 2.9 }, "cinematic.c": { pad: -1.9 }, "ambient.a": { melody: 2.4 }, "future.a": { melody: 2.8 }, "future.b": { bass: -1.7, melody: 3.5 }, "future.c": { pad: 1.5 }, "funk.a": { melody: 4.2 }, "funk.b": { melody: 5.4 }, "funk.c": { melody: 3.4 }, "trap.b": { melody: 3 }, "trap.c": { melody: 2.5 }, "tech.b": { melody: 1.7 }, "acoustic.a": { bass: 2.8, melody: 2.3 }, "acoustic.b": { pad: 1.5 }, "acoustic.c": { arp: -2.3, bass: 2.1 } };
// スタイルと型から、曲の定義を1つにまとめる
function styleDef(style, type) {
  const base = STYLES[style];
  if (!base) throw new Error(`曲のスタイル「${style}」はありません。使えるもの：${Object.keys(STYLES).join("・")}`);
  if (type === undefined || type === null || type === "") return base;
  const ty = TYPES[style] && TYPES[style][type];
  if (!ty) throw new Error(`曲の型「${type}」は ${style} にありません。使えるもの：${Object.keys(TYPES[style] || {}).join("・")}（型を使わないときは type を書かない）`);
  return { ...base, chordBars: 1, swing: 0, human: undefined, lofi: false, pump: undefined, range: [ty.bpm - 8, ty.bpm + 8], ...ty };
}

// ---------------------------------------------------------------- 曲の設計図（映像と音で共有する）
function plan(opts = {}) {
  const style = opts.style || "corporate", type = opts.type || null, st = styleDef(style, type), typeId = type ? `${style}.${type}` : null;
  const from = opts.from ?? 0;
  if (!(opts.to > from)) throw new Error("SoundKit.plan：to（曲を終える秒）を from より後にしてください");
  const to = opts.to, key = parseKey(opts.key || st.key);
  // hits（大事な瞬間の秒）が拍に乗るテンポを、スタイルの範囲から探す
  let bpm = opts.bpm ?? st.bpm, hitReport = [];
  const fit = (b) => (opts.hits || []).reduce((a, h) => { const x = (h - from) / (60 / b); return a + Math.abs(x - Math.round(x)) * (60 / b); }, 0);
  if (!opts.bpm && opts.hits && opts.hits.length) {
    const [lo, hi] = opts.range || st.range; let best = bpm, bc = Infinity;
    for (let b = lo; b <= hi + 1e-9; b += 0.25) { const c = fit(b) + Math.abs(b - st.bpm) * 0.0004; if (c < bc) { bc = c; best = b; } }
    bpm = best;
  }
  const beat = 60 / bpm, bar = beat * 4, step = beat / 4;
  for (const h of opts.hits || []) { const n = Math.round((h - from) / beat); hitReport.push({ hit: h, beat: n, at: +(from + n * beat).toFixed(4), off: +(h - from - n * beat).toFixed(4) }); }
  const end = opts.end || "ring";
  const nBars = Math.floor((to - from) / bar + 1e-6);
  if (nBars < 1) throw new Error(`曲が短すぎます：${style}（${+bpm.toFixed(2)} BPM）は1小節 ${bar.toFixed(2)} 秒なので、to − from を ${bar.toFixed(2)} 秒以上にしてください（今：${+(to - from).toFixed(2)} 秒）`);
  const endAt = end === "ring" ? from + nBars * bar : to;
  const playBars = end === "fade" ? Math.ceil((to - from) / bar - 1e-6) : nBars;
  // 場面ごとの元気さ（0：静か … 3：いちばん盛り上がる、-1：無音）
  let sec = opts.sections;
  if (!sec) {
    sec = [{ at: from, energy: nBars >= 6 ? 1 : 2 }];
    if (nBars >= 6) sec.push({ at: from + 2 * bar, energy: 2 });
    if (nBars >= 10) sec.push({ at: from + Math.round(nBars * 0.5) * bar, energy: 3 });
  }
  const sections = sec.map((s) => ({ ...s, bar: Math.max(0, Math.round((s.at - from) / bar)) })).sort((a, b) => a.bar - b.bar)
    .map((s) => ({ bar: s.bar, at: +(from + s.bar * bar).toFixed(4), want: s.at, energy: clamp(Math.round(s.energy ?? 2), -1, 3) }));
  if (sections[0]?.bar > 0) sections.unshift({ bar: 0, at: from, want: from, energy: 2 });
  const energyAtBar = (b) => { let e = 2; for (const s of sections) if (s.bar <= b) e = s.energy; return e; };
  // 和音（小節ごと）
  const prog = opts.progression || st.prog, cb = opts.chordBars || st.chordBars || 1;
  const chords = []; let prev = null;
  for (let b = 0; b <= playBars; b++) {
    const sym = b === nBars && end === "ring" ? (key.minor ? "i" : "I") : prog[Math.floor(b / cb) % prog.length];
    const c = parseChord(sym, key), v = st.voicing ? voiceShape(c, prev, st.voicing, st.center ?? 62) : voice(c, prev); prev = v;
    chords.push({ bar: b, at: from + b * bar, sym, root: c.root, iv: c.iv, notes: v, bass: bassNote(c.root) });
  }
  const P = {
    _isPlan: true, style, type, typeId, st, name: st.name, from, to, end, endAt, key: key.name, keyInfo: key, bpm, beat, bar, step, nBars, playBars, chordBars: cb, sections, chords, hits: hitReport,
    vol: opts.vol ?? 0, seed: opts.seed ?? 1, fade: opts.fade, swing: opts.swing ?? st.swing ?? 0, opts,
    energyAtBar, energyAt: (t) => energyAtBar(Math.floor((t - from) / bar)),
    beatAt: (n) => from + n * beat, barAt: (n) => from + n * bar,
    nearestBeat: (t) => from + Math.round((t - from) / beat) * beat,
    // 映像を拍に合わせるとき：beatPhase(t) → { n: 何拍目, phase: 0〜1（拍の頭で0） }
    beatPhase: (t) => { const x = (t - from) / beat; return { n: Math.floor(x), phase: x - Math.floor(x) }; },
    // 映像を音に合わせるとき：キックの鳴る秒の一覧（パターンから計算）
    kicks: () => { const out = [], pt = st.parts.kick; if (!pt) return out; for (let b = 0; b < playBars; b++) { const e = energyAtBar(b); if (e < (pt.e ?? 2)) continue; const pat = pickPat(pt.pat, e); for (let s = 0; s < 16; s++) if ("xXo".includes(pat[(b * 16 + s) % pat.length])) out.push(from + b * bar + s * step); } return out.filter((t) => t < to); },
    summary() { return `${st.name}（${typeId || style}）・${bpm} BPM・${key.name}・${nBars}小節（1小節 ${bar.toFixed(3)} 秒）・場面 ${sections.map((s) => `${s.at.toFixed(2)}秒→${s.energy}`).join(" / ")}・終わり ${end} ${endAt.toFixed(2)}秒`; },
  };
  return P;
}
function pickPat(pat, e) { if (typeof pat === "string") return pat; let best = null; for (const k of Object.keys(pat).map(Number).sort((a, b) => a - b)) if (k <= e) best = pat[k]; return best ?? pat[Object.keys(pat)[0]]; }

// ---------------------------------------------------------------- 較正表（どの部品も vol 0 で決まった大きさになるよう、測って合わせた値・dB）
const CAL_SFX = { impact: -6.6, logo: -3.3, subDrop: -4.7, whoosh: 3.1, swipe: 3.9, riser: 1.9, reverse: -6.4, downlifter: 2.9, pop: -2.3, drop: -5.2, click: 8.0, tick: 2.9, type: 7.1, ding: -3.5, chime: -5.6, notify: -6.7, success: -5.0, error: -3.5, sparkle: 0.3, kira: -4.3, glitch: -0.3, stamp: -1.8, shutter: 6.0, paper: 2.9, slide: -3.7, boing: 4.5 };
const CAL_INST = { warmpad: -2.1, airpad: -1.7, darkpad: -3.5, supersaw: 0.6, strings: -2.0, stab: 7.5, ep: -4.8, pluck: -1.0, guitar: -1.7, bell: -6.8, glass: -8.6, marimba: -5.5, sub: -9.4, pluckbass: -5.0, funkbass: -5.9, fmbass: -1.5, b808: -11.7, chipbass: -3.3, sawlead: 2.8, chiplead: 2.8, brass: 2.0, chip: 6.0 };
const CAL_DRUM = { kick: -14.9, softkick: -12.5, kick808: -16.4, boom: -15.3, snare: -8.7, clap: -3.6, hat: -0.2, ohat: -7.9, crash: -9.1, shaker: 1.6, rim: 1.7, snap: 0.2, tom: -14.9, tomhi: -16.2, chipkick: -1.3, chipsnare: -8.4, chiphat: 0.1 };
const MIX = { corporate: { pad: 2.1, arp: 2.0, kick: 1.5, snare: 1.7, hat: -0.4, bass: 2.7, chords: 6.7, perc: 3.0 }, pop: { pad: 6.8, chords: 1.2, kick: 0.9, snare: -0.2, hat: -0.8, bass: 0.6, arp: 2.5, perc: 4.0 }, lofi: { chords: 0.8, kick: 1.3, snare: 2.6, hat: 8, bass: -5.6, lead: 9.4 }, house: { pad: 4.1, chords: 2.2, kick: -0.2, snare: 1.8, hat: -2.8, bass: -2.6, perc: 4.1, arp: 8.9 }, cinematic: { pad: 2.9, arp: 6.6, bass: -2.2, perc: 1.5, kick: -0.8, lead: 8.9 }, ambient: { pad: 2.1, arp: 9, bass: -4.9, perc: 8.5, chords: 9.1 }, future: { pad: 2.9, chords: 2.7, kick: 1.8, snare: -1.9, hat: -3.3, bass: 2.2, arp: 0.7 }, funk: { chords: 2.5, kick: 1.0, snare: 0.6, hat: -2.2, bass: -1.5, perc: 2.9, lead: 7.4 }, chiptune: { arp: 11.3, bass: -1.9, kick: -3.7, snare: 0.7, hat: -0.5, lead: 8.7 }, trap: { pad: 3.4, arp: 3.3, kick: -1.4, snare: -2.3, hat: -3.9, bass: 2.9 }, tech: { pad: 2.3, chords: 4.2, kick: 1.5, perc: 1.2, hat: 0.1, bass: 0.8, snare: 2.7, arp: 7.7 }, acoustic: { chords: 3.1, bass: -4.2, kick: 2.5, snare: 2.8, perc: 2.6, arp: 5.6 } };
const CAL_STYLE = { corporate: 0.1, pop: 0.3, lofi: 1.2, house: 0.3, cinematic: -0.5, ambient: 1.6, future: 0.9, funk: 0.1, chiptune: 0.7, trap: 1.4, tech: 0.4, acoustic: 1.0 };

// ---------------------------------------------------------------- 本体
function create(ac, t0 = 0, opts = {}) {
  const sr = ac.sampleRate, T = (s) => t0 + s;
  const K = { ac, t0, sr, version: VERSION, key: parseKey(opts.key || "C"), log: [], _cache: new Map(), _rr: {} };
  let depth = 0;   // 効果音の中から別の効果音を呼んだ深さ（記録と較正は一番外側だけ）
  K.rng = rngOf(hash("kit", opts.seed ?? 1));
  const cached = (k, make) => { if (!K._cache.has(k)) K._cache.set(k, make()); return K._cache.get(k); };
  K.cached = cached;

  // ---- マスター：低い雑音を切る → まとめる → 頭を抑える → 上限で丸める（音割れしない）
  const master = ac.createGain(); master.gain.value = dB(opts.master ?? 0);
  const fader = ac.createGain();
  const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 40; hp.Q.value = 0.7;   // スマホ等で鳴らない 40Hz 未満を切る
  const glue = ac.createDynamicsCompressor(); glue.threshold.value = -18; glue.knee.value = 8; glue.ratio.value = 2.5; glue.attack.value = 0.015; glue.release.value = 0.2;
  // DynamicsCompressor は自動で音を持ち上げる（glue +5.1 dB・lim +2.5 dB）ので、その分を差し引く
  const makeup = ac.createGain(); makeup.gain.value = dB(-5);
  const lim = ac.createDynamicsCompressor(); lim.threshold.value = -5; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
  const clip = ac.createWaveShaper(); { const n = 4096, c = new Float32Array(n), ceil = 0.84; for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = ceil * Math.tanh(x * 1.6) / Math.tanh(1.6); } clip.curve = c; clip.oversample = "4x"; }
  if (opts.raw) { master.connect(fader); fader.connect(ac.destination); } else master.connect(fader); if (!opts.raw) fader.connect(hp); hp.connect(glue); glue.connect(makeup); makeup.connect(lim); lim.connect(clip); clip.connect(ac.destination);
  K.master = master;
  const bus = (name, v) => { const g = ac.createGain(); g.gain.value = dB(v); g.connect(master); return g; };
  K.music = bus("music", opts.music ?? -2); K.sfx = bus("sfx", opts.sfxVol ?? 0); K.voice = bus("voice", opts.voiceVol ?? 0);
  // BGM を下げる仕組み（効果音・声の下で曲を小さくする）
  let duckTail = K.music; K.music.disconnect(); const duckOut = ac.createGain(); K.music.connect(duckOut); duckOut.connect(master); duckTail = duckOut;
  K.duck = (at, o = {}) => {
    const depth = clamp(o.depth ?? 0.5, 0, 1), a = o.attack ?? 0.02, hold = o.hold ?? 0.15, rel = o.release ?? 0.5, x = T(at);
    const g = ac.createGain(); duckTail.disconnect(); duckTail.connect(g); g.connect(master); duckTail = g;
    g.gain.setValueAtTime(1, Math.max(0, x - a)); g.gain.linearRampToValueAtTime(1 - depth, Math.max(0, x)); g.gain.setValueAtTime(1 - depth, x + hold); g.gain.setTargetAtTime(1, x + hold, rel / 3);
  };
  // 声やナレーションの区間ずっと曲を下げる
  K.duckRange = (from, to, o = {}) => {
    const depth = clamp(o.depth ?? 0.45, 0, 1), f = o.fade ?? 0.25;
    const g = ac.createGain(); duckTail.disconnect(); duckTail.connect(g); g.connect(master); duckTail = g;
    g.gain.setValueAtTime(1, Math.max(0, T(from) - f)); g.gain.linearRampToValueAtTime(1 - depth, Math.max(0, T(from))); g.gain.setValueAtTime(1 - depth, T(to)); g.gain.linearRampToValueAtTime(1, T(to) + f);
  };
  K.fadeIn = (at, len = 1) => { fader.gain.setValueAtTime(0, T(at)); fader.gain.linearRampToValueAtTime(1, T(at + len)); };
  K.fadeOut = (at, len = 1.5) => { fader.gain.setValueAtTime(1, T(at)); fader.gain.linearRampToValueAtTime(0, T(at + len)); };

  // ---- 響き・こだま（bus ごとに作り、同じ bus に戻す）
  const busNode = (b) => (b === "music" ? K.music : b === "voice" ? K.voice : typeof b === "object" && b ? b : K.sfx);
  let nodeId = 0;
  const busName = (b) => (typeof b === "string" ? b : b === K.music ? "music" : b === K.voice ? "voice" : b === K.sfx || !b ? "sfx" : (b._skId ??= "node" + ++nodeId));
  K.spaceIn = (b, kind) => cached(`space|${busName(b)}|${kind}`, () => {
    const c = ac.createConvolver(); c.normalize = false; c.buffer = cached(`ir|${kind}`, () => makeIR(K, kind));
    const inG = ac.createGain(), out = ac.createGain(); out.gain.value = dB(-6); inG.connect(c); c.connect(out); out.connect(busNode(b)); return inG;
  });
  K.echoIn = (b, time = 0.375, fb = 0.35) => cached(`echo|${busName(b)}|${time}|${fb}`, () => {
    const inG = ac.createGain(), dL = ac.createDelay(4), dR = ac.createDelay(4), fL = ac.createGain(), fR = ac.createGain(), lp = ac.createBiquadFilter(), hp2 = ac.createBiquadFilter();
    const pL = ac.createStereoPanner(), pR = ac.createStereoPanner(), out = ac.createGain();
    dL.delayTime.value = time; dR.delayTime.value = time; fL.gain.value = fb; fR.gain.value = fb; lp.type = "lowpass"; lp.frequency.value = 4500; hp2.type = "highpass"; hp2.frequency.value = 300;
    pL.pan.value = -0.7; pR.pan.value = 0.7; out.gain.value = dB(-4);
    inG.connect(lp); lp.connect(hp2); hp2.connect(dL); dL.connect(pL); dL.connect(fL); fL.connect(dR); dR.connect(pR); dR.connect(fR); fR.connect(dL);
    pL.connect(out); pR.connect(out); out.connect(busNode(b)); return inG;
  });

  // 音の出口：音量（dB）・左右・響き・こだま
  K.out = (node, o = {}) => {
    const g = ac.createGain(); g.gain.value = dB((o.vol ?? 0) + (K._cal || 0)) * (o.amp ?? 1); node.connect(g);
    let last = g;
    if (o.pan || o.panTo !== undefined) {
      const p = ac.createStereoPanner(); p.pan.value = clamp(o.pan || 0, -1, 1);
      if (o.panTo !== undefined) { p.pan.setValueAtTime(clamp(o.pan || 0, -1, 1), Math.max(0, o.panAt ?? 0)); p.pan.linearRampToValueAtTime(clamp(o.panTo, -1, 1), Math.max(0, o.panEnd ?? 0)); }
      g.connect(p); last = p;
    }
    const b = o.bus || "sfx";
    last.connect(busNode(b));
    if (o.space && o.space !== "dry") { const s = ac.createGain(); s.gain.value = o.spaceAmt ?? 0.25; last.connect(s); s.connect(K.spaceIn(b, o.space)); }
    if (o.echo) { const s = ac.createGain(); s.gain.value = o.echoAmt ?? 0.25; last.connect(s); s.connect(K.echoIn(b, o.echo === true ? 0.375 : o.echo)); }
    return { gain: g, last };
  };
  // 作っておいた波形を鳴らす（at は映像の秒ではなく ac の時刻）
  const playAbs = (buf, at, o = {}) => {
    const s = ac.createBufferSource(); s.buffer = buf; if (o.rate) s.playbackRate.value = o.rate;
    K.out(s, o); const off = Math.max(0, -at) * (o.rate || 1); if (off < buf.duration) s.start(Math.max(0, at), off); return s;
  };
  K.playBuffer = (buf, at, o = {}) => playAbs(buf, T(at), o);
  // 同じ音の連続で、少しずつ高さ・音量を変える（機械的に聞こえないように）
  const rr = (name, n = 5) => { const i = (K._rr[name] = (K._rr[name] ?? -1) + 1); const r = rngOf(hash(name, i, opts.seed ?? 1)); return { i, k: i % n, pitch: (r() - 0.5) * 0.6, vol: (r() - 0.5) * 2, r }; };
  const semi = (s) => Math.pow(2, s / 12);
  const note = (n) => (typeof n === "number" && n < 20 ? K.key.tonic + 72 + n : noteToMidi(n));
  const log = (name, at, extra) => { if (depth === 0) K.log.push({ t: +at.toFixed(3), name, ...(extra || {}) }); };

  // 雑音（ピンクノイズ：自然な「サー」）
  const pink = cached("pink", () => newBuf(K, 4, (L, R, sr2, n) => {
    for (const [c, d] of [[0, L], [1, R]]) { const r = rngOf(hash("pink", c)); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < n; i++) { const w = r() * 2 - 1; b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; } }
  }));
  const noiseSrc = (at, dur) => { const s = ac.createBufferSource(); s.buffer = pink; s.loop = true; s.start(Math.max(0, at), K.rng() * 3); s.stop(at + dur + 0.05); return s; };
  const filt = (type, f, q = 0.8) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const env = (param, at, pts) => { let last = Math.max(0, at + pts[0][0]); param.setValueAtTime(pts[0][1], last); for (let i = 1; i < pts.length; i++) { const [dt, v, kind] = pts[i], x = Math.max(last, at + dt); kind === "exp" ? param.exponentialRampToValueAtTime(Math.max(v, 1e-4), x) : param.linearRampToValueAtTime(v, x); last = x; } };

  // ================================================================ 効果音
  const drumCal = (name) => dB(CAL_DRUM[name] || 0);
  const drumBuf = (name) => cached(`drum|${name}`, () => ({
    kick: () => DRUM.kick(K, {}), softkick: () => DRUM.kick(K, { f0: 115, f1: 55, decay: 0.17, click: 0.25, drive: 1.1 }),
    kick808: () => DRUM.kick(K, { f0: 120, f1: 48, pd: 0.05, decay: 0.7, click: 0.4, drive: 2.2 }), boom: () => DRUM.kick(K, { f0: 95, f1: 48, pd: 0.08, decay: 0.9, click: 0.3, drive: 1.8, sub: 0 }),
    snare: () => DRUM.snare(K, {}), clap: () => DRUM.clap(K, {}), hat: () => DRUM.hat(K, {}), ohat: () => DRUM.hat(K, { open: true }), crash: () => DRUM.crash(K, {}),
    shaker: () => DRUM.shaker(K), rim: () => DRUM.rim(K), snap: () => DRUM.snap(K), tom: () => DRUM.tom(K, { f: 85 }), tomhi: () => DRUM.tom(K, { f: 140 }),
    chipkick: () => DRUM.chipnoise(K, { decay: 0.06, period: 40 }), chipsnare: () => DRUM.chipnoise(K, { decay: 0.1, period: 6 }), chiphat: () => DRUM.chipnoise(K, { decay: 0.025, period: 1, short: true }),
  }[name] || (() => { throw new Error(`打楽器「${name}」はありません`); }))());
  K.drum = (name, at, o = {}) => { const v = rr("drum" + name, 4); log("drum:" + name, at); return playAbs(drumBuf(name), T(at), { rate: semi((o.pitch ?? 0) + v.pitch * 0.3), vol: (o.vol ?? 0) + v.vol * 0.5 + (CAL_DRUM[name] || 0), pan: o.pan, bus: o.bus, space: o.space, spaceAmt: o.spaceAmt }); };

  // シュッ・ヒュン：at が「いちばん速い瞬間」。dir：lr・rl・up・down・center、size：s・m・l、tone：air・dark・bright
  K.whoosh = (at, o = {}) => {
    const size = o.size || "m", len = o.len ?? { s: 0.3, m: 0.6, l: 1.1 }[size], x = T(at), st = x - len * 0.6, en = x + len * 0.4, v = rr("whoosh");
    const [lo, hi] = { air: [500, 3200], dark: [180, 1100], bright: [1500, 9000] }[o.tone || "air"].map((f) => f * semi(v.pitch * 2));
    const up = o.dir === "up", down = o.dir === "down";
    const pan0 = o.dir === "lr" ? -0.85 : o.dir === "rl" ? 0.85 : 0, pan1 = -pan0;
    const layer = (f0, f1, f2, q, amp, type = "bandpass") => {
      const n = noiseSrc(st, len), b = filt(type, f0, q), g = ac.createGain();
      env(b.frequency, x, [[-len * 0.6, f0], [0, f1, "exp"], [len * 0.4, f2, "exp"]]);
      env(g.gain, x, [[-len * 0.6, 1e-4], [-len * 0.15, amp * 0.6, "exp"], [0, amp, "exp"], [len * 0.4, 1e-4, "exp"]]);
      n.connect(b); b.connect(g); K.out(g, { vol: o.vol ?? 0, pan: pan0, panTo: pan1, panAt: st, panEnd: en, space: o.space ?? "room", spaceAmt: 0.22, bus: o.bus });
    };
    layer(up ? lo : down ? hi : lo, up ? hi * 1.3 : down ? lo : hi, up ? hi * 1.6 : down ? lo * 0.6 : lo * 1.2, 1.1, 1.6);
    layer(6000, 9000, 6500, 0.7, 0.25, "highpass");
    if (size === "l" || o.body) layer(120, 380, 140, 0.7, 1.2, "lowpass");
    log("whoosh", at);
  };
  K.swipe = (at, o = {}) => K.whoosh(at, Object.assign({ size: "s", tone: "bright" }, o));
  // ドーン：weight：light・mid・heavy
  K.impact = (at, o = {}) => {
    const w = o.weight || "mid";
    const buf = cached(`impact|${w}`, () => newBuf(K, w === "heavy" ? 2.4 : w === "mid" ? 1.3 : 0.5, (L, R, sr2, n) => {
      const P = { light: { s: 0, f0: 220, f1: 85, d: 0.12, c: 0.45, r: 0 }, mid: { s: 0.7, f0: 170, f1: 55, d: 0.22, c: 0.6, r: 0.15 }, heavy: { s: 1, f0: 150, f1: 50, d: 0.3, c: 0.75, r: 0.35 } }[w];
      const r = rngOf(hash("impact", w)), hpf = Biquad("highpass", 1800, 0.7, sr2), hpf2 = Biquad("highpass", 1900, 0.7, sr2), lpf = Biquad("lowpass", 220, 0.7, sr2), rhp = Biquad("highpass", 50, 0.7, sr2);
      let p1 = 0, p2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr2; p1 += TAU * (P.f1 + (P.f0 - P.f1) * Math.exp(-t / 0.03)) / sr2; p2 += TAU * (47 + 30 * Math.exp(-t / 0.15)) / sr2;
        const punch = Math.sin(p1) * Math.exp(-t / P.d), sub = P.s * Math.sin(p2) * Math.exp(-t / (w === "heavy" ? 0.9 : 0.5)) * (t < 0.01 ? t / 0.01 : 1);
        const rumble = P.r * rhp.run(lpf.run(r() * 2 - 1)) * 4 * Math.exp(-t / 0.6);
        const ce = Math.exp(-t / 0.035) * P.c;
        L[i] = sat(punch + sub + rumble + hpf.run(r() * 2 - 1) * ce, 2); R[i] = sat(punch + sub + rumble + hpf2.run(r() * 2 - 1) * ce, 2);
      }
      normalize(L, R, 0.95);
    }));
    playAbs(buf, T(at), { vol: (o.vol ?? 0) - 1, pan: o.pan, space: o.space ?? (w === "light" ? "room" : "hall"), spaceAmt: w === "heavy" ? 0.35 : 0.2, bus: o.bus });
    if (o.duck !== false) K.duck(at, { depth: { light: 0.25, mid: 0.45, heavy: 0.65 }[w], hold: 0.1, release: w === "heavy" ? 1.2 : 0.6 });
    log("impact", at, { weight: w });
  };
  // ギュイーン（盛り上げ）：endAt で最高潮になって切れる。type：noise・tone・both
  K.riser = (endAt, o = {}) => {
    const len = o.len ?? 2, x = T(endAt), st = x - len, type = o.type || "both", amp = dB(o.vol ?? 0);
    const out = ac.createGain(); env(out.gain, x, [[-len, 1], [-0.004, 1], [0.012, o.cut === false ? 0.3 : 0]]); if (o.cut === false) out.gain.setTargetAtTime(0, x + 0.012, 0.15);
    K.out(out, { space: o.space ?? "hall", spaceAmt: 0.3, bus: o.bus });
    if (type !== "tone") {
      const n = noiseSrc(st, len + 0.6), b = filt("bandpass", 300, 1.6), g = ac.createGain();
      env(b.frequency, x, [[-len, 300], [0, 7500, "exp"]]); env(g.gain, x, [[-len, 1e-4], [0, 1.4 * amp, "exp"]]);
      n.connect(b); b.connect(g); g.connect(out);
    }
    if (type !== "noise") {
      const base = mtof(K.key.tonic + 48), lp = filt("lowpass", 400, 1.2), g = ac.createGain(), trem = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
      env(lp.frequency, x, [[-len, 400], [0, 9000, "exp"]]); env(g.gain, x, [[-len, 1e-4], [0, 0.22 * amp, "exp"]]);
      lfo.frequency.setValueAtTime(3, Math.max(0, st)); lfo.frequency.exponentialRampToValueAtTime(18, x); lg.gain.value = 0.45; trem.gain.value = 0.55; lfo.connect(lg); lg.connect(trem.gain);
      for (const d of [-14, 0, 13]) { const os = ac.createOscillator(); os.type = "sawtooth"; os.detune.value = d; os.frequency.setValueAtTime(base, Math.max(0, st)); os.frequency.exponentialRampToValueAtTime(base * 4, x); os.connect(lp); os.start(Math.max(0, st)); os.stop(x + 0.1); }
      lp.connect(trem); trem.connect(g); g.connect(out); lfo.start(Math.max(0, st)); lfo.stop(x + 0.1);
    }
    log("riser", endAt, { len });
  };
  // スゥーッ（シンバルの逆再生）：endAt で終わる
  K.reverse = (endAt, o = {}) => {
    const len = o.len ?? 1.4;
    const buf = cached(`rev|${len}`, () => { const c = DRUM.crash(K, { decay: len * 0.55 }), n = Math.min(c.length, Math.round(len * sr)); return newBuf(K, n / sr, (L, R) => { const a = c.getChannelData(0), b = c.getChannelData(1); for (let i = 0; i < n; i++) { L[i] = a[n - 1 - i]; R[i] = b[n - 1 - i]; } }); });
    playAbs(buf, T(endAt) - buf.duration, { vol: (o.vol ?? 0) - 2, space: o.space ?? "hall", spaceAmt: 0.25, bus: o.bus });
    log("reverse", endAt, { len });
  };
  // シューン（下がっていく）
  K.downlifter = (at, o = {}) => {
    const len = o.len ?? 1.2, x = T(at), n = noiseSrc(x, len), b = filt("bandpass", 6000, 1.4), g = ac.createGain();
    env(b.frequency, x, [[0, 7000], [len, 250, "exp"]]); env(g.gain, x, [[0, 1.3 * dB(o.vol ?? 0)], [len, 1e-4, "exp"]]);
    n.connect(b); b.connect(g); K.out(g, { space: "hall", spaceAmt: 0.3, bus: o.bus });
    const os = ac.createOscillator(), og = ac.createGain(); os.frequency.setValueAtTime(900, x); os.frequency.exponentialRampToValueAtTime(60, x + len);
    env(og.gain, x, [[0, 0.12 * dB(o.vol ?? 0)], [len, 1e-4, "exp"]]); os.connect(og); K.out(og, { space: "hall", spaceAmt: 0.2, bus: o.bus }); os.start(x); os.stop(x + len + 0.05);
    log("downlifter", at);
  };
  // ズーン（重低音が落ちる）
  K.subDrop = (at, o = {}) => {
    const len = o.len ?? 1.2, x = T(at), os = ac.createOscillator(), g = ac.createGain(), sh = ac.createWaveShaper();
    { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) c[i] = Math.tanh((i / 511.5 - 1) * 2.5); sh.curve = c; }
    os.frequency.setValueAtTime(100, x); os.frequency.exponentialRampToValueAtTime(46, x + len);
    env(g.gain, x, [[0, 1e-4], [0.01, 0.7 * dB(o.vol ?? 0), "exp"], [len, 1e-4, "exp"]]);
    os.connect(sh); sh.connect(g); K.out(g, { bus: o.bus }); os.start(x); os.stop(x + len + 0.05);
    if (o.duck !== false) K.duck(at, { depth: 0.5, hold: len * 0.4, release: 0.6 });
    log("subDrop", at);
  };
  // ポン：kind：bubble（泡）・soft（やわらか）・drop（しずく）。連続で鳴らすと少しずつ高さが変わる
  K.pop = (at, o = {}) => {
    const kind = o.kind || "bubble", v = rr("pop" + kind, 6), pent = [0, 2, 4, 7, 9];
    const buf = cached(`pop|${kind}`, () => newBuf(K, 0.25, (L, R, sr2, n) => {
      const f0 = { bubble: 520, soft: 440, drop: 900 }[kind]; let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr2, f = kind === "drop" ? f0 * (1 + 1.2 * (1 - Math.exp(-t / 0.012))) : f0 * (1 + 0.9 * (1 - Math.exp(-t / 0.022)));
        ph += TAU * f / sr2;
        const e = (t < 0.0015 ? t / 0.0015 : 1) * Math.exp(-t / (kind === "soft" ? 0.07 : 0.045));
        L[i] = R[i] = Math.sin(ph) * e + (kind === "soft" ? 0 : Math.sin(TAU * 2600 * t) * Math.exp(-t / 0.002) * 0.15);
      }
    }));
    const p = (o.pitch ?? 0) + (o.vary === false ? 0 : pent[v.k % 5] * (o.climb ? 1 : 0.4));
    playAbs(buf, T(at), { rate: semi(p), vol: (o.vol ?? 0) - 6 + v.vol * 0.5, pan: o.pan ?? (v.r() - 0.5) * 0.5, space: o.space ?? "room", spaceAmt: 0.18, bus: o.bus });
    log("pop", at);
  };
  K.drop = (at, o = {}) => K.pop(at, Object.assign({ kind: "drop" }, o));
  // カチッ：tone：ui・soft・mech
  K.click = (at, o = {}) => {
    const tone = o.tone || "ui", v = rr("click" + tone, 4);
    const buf = cached(`click|${tone}`, () => newBuf(K, 0.08, (L, R, sr2, n) => {
      const r = rngOf(hash("click", tone)), hpf = Biquad("highpass", tone === "soft" ? 1500 : 3500, 0.7, sr2), bp = Biquad("bandpass", tone === "mech" ? 900 : 1800, 2, sr2);
      for (let i = 0; i < n; i++) { const t = i / sr2, w = r() * 2 - 1; L[i] = R[i] = hpf.run(w) * Math.exp(-t / (tone === "soft" ? 0.003 : 0.0015)) * 1.2 + bp.run(w) * Math.exp(-t / 0.01) * (tone === "mech" ? 2.2 : 0.8) + Math.sin(TAU * (tone === "soft" ? 1300 : 2100) * t) * Math.exp(-t / 0.004) * 0.35; }
      normalize(L, R, 0.85);
    }));
    playAbs(buf, T(at), { rate: semi(v.pitch + (o.pitch ?? 0)), vol: (o.vol ?? 0) - 9 + v.vol * 0.5, pan: o.pan, space: o.space ?? "room", spaceAmt: 0.1, bus: o.bus });
    log("click", at);
  };
  // コツッ（木の音）
  K.tick = (at, o = {}) => {
    const v = rr("tick", 3), buf = cached("tick", () => mallet(K, 84, { decay: 0.06, parts: [[1, 1, 1], [2.72, 0.5, 0.5]] }));
    playAbs(buf, T(at), { rate: semi(v.pitch + (o.pitch ?? 0)), vol: (o.vol ?? 0) - 10, pan: o.pan, space: o.space ?? "room", spaceAmt: 0.12, bus: o.bus });
    log("tick", at);
  };
  // カタカタ（キーボード）：at から count 回、1秒に cps 回
  K.type = (at, count, o = {}) => {
    const cps = o.cps ?? 12, r = rngOf(hash("type", at, count));
    for (let k = 0; k < 6; k++) cached(`key|${k}`, () => newBuf(K, 0.09, (L, R, sr2, n) => {
      const rr2 = rngOf(hash("key", k)), bp = Biquad("bandpass", k === 5 ? 380 : 520 + k * 90, 2.5, sr2), hpf = Biquad("highpass", 4000, 0.7, sr2);
      for (let i = 0; i < n; i++) { const t = i / sr2, w = rr2() * 2 - 1; L[i] = R[i] = bp.run(w) * Math.exp(-t / (k === 5 ? 0.03 : 0.018)) * 3 + hpf.run(w) * Math.exp(-t / 0.0025) * 0.8 + Math.sin(TAU * (k === 5 ? 140 : 210) * t) * Math.exp(-t / 0.012) * 0.3; }
      normalize(L, R, 0.85);
    }));
    let t = at;
    for (let i = 0; i < count; i++) {
      const k = r() < 0.12 ? 5 : Math.floor(r() * 5);
      playAbs(K._cache.get(`key|${k}`), T(t), { rate: semi((r() - 0.5) * 0.8), vol: (o.vol ?? 0) - 12 + (r() - 0.5) * 3, pan: (o.pan ?? 0) + (r() - 0.5) * 0.3, space: "room", spaceAmt: 0.08, bus: o.bus });
      t += (1 / cps) * (0.75 + r() * 0.5);
    }
    log("type", at, { count });
  };
  // 曲の楽器（bell・glass）が使う FM ベル
  const bellBuf = (midi, kind = "bell") => cached(`bell|${kind}|${midi}`, () => kind === "glass" ? fmTone(K, midi, { ratio: 2.0, index: 1.2, idec: 0.15, decay: 1.4, len: 2.2 }) : kind === "soft" ? fmTone(K, midi, { ratio: 1.0, index: 0.8, idec: 0.2, decay: 1.1, len: 1.8 }) : fmTone(K, midi, { ratio: 3.5, index: 2.4, idec: 0.25, decay: 1.8, len: 2.6, ratio2: 2.0, mix2: 0.25 }));
  // 効果音のベル系（チーン・キラーン）：打った音（struck）。pan・space・spaceAmt・bus は呼び出しの指定を引き継ぐ
  const struckBuf = (midi, kind = "bell") => cached(`struck|${kind}|${midi}`, () => struck(K, midi, kind));
  const bell = (midi, at, o = {}) => playAbs(struckBuf(midi, o.kind), T(at), { vol: o.vol ?? -8, pan: o.pan, space: o.space ?? "plate", spaceAmt: o.spaceAmt ?? 0.2, bus: o.bus });
  const pass = (o) => ({ space: o.space, spaceAmt: o.spaceAmt, bus: o.bus });
  K.ding = (at, o = {}) => { const m = note(o.note ?? 4); bell(m, at, { ...pass(o), vol: (o.vol ?? 0) - 7, kind: o.kind, pan: o.pan }); bell(m + 12, at + 0.004, { ...pass(o), vol: (o.vol ?? 0) - 22, kind: "glass", pan: o.pan }); log("ding", at); };
  // spread：和音を左右に広げる幅（0〜1）。pan はその中心
  K.chime = (at, o = {}) => { const ns = (o.notes || [0, 4, 7, 12]).map(note), gap = o.gap ?? 0.07, sp = o.spread ?? 0.4; ns.forEach((m, i) => bell(m, at + i * gap, { ...pass(o), vol: (o.vol ?? 0) - 10, pan: clamp((o.pan ?? 0) + (i / Math.max(1, ns.length - 1) - 0.5) * sp, -1, 1), kind: o.kind })); log("chime", at); };
  K.notify = (at, o = {}) => K.chime(at, Object.assign({ notes: [7, 12], gap: 0.11, kind: "soft" }, o));
  K.success = (at, o = {}) => { K.chime(at, Object.assign({ notes: [0, 4, 7, 12], gap: 0.06 }, o)); K.sparkle(at + 0.2, { len: 0.5, count: 3, vol: (o.vol ?? 0) - 8, pan: o.pan, bus: o.bus }); };
  K.error = (at, o = {}) => {
    for (const [dt, f] of [[0, 330], [0.13, 262]]) {
      const x = T(at + dt), os = ac.createOscillator(), os2 = ac.createOscillator(), lp = filt("lowpass", 1400, 1), g = ac.createGain();
      os.type = "square"; os2.type = "sawtooth"; os.frequency.value = f; os2.frequency.value = f * 1.005;
      env(g.gain, x, [[0, 1e-4], [0.006, 0.16 * dB(o.vol ?? 0), "exp"], [0.09, 0.12 * dB(o.vol ?? 0)], [0.12, 1e-4, "exp"]]);
      os.connect(lp); os2.connect(lp); lp.connect(g); K.out(g, { space: "room", spaceAmt: 0.15, bus: o.bus }); os.start(x); os2.start(x); os.stop(x + 0.15); os2.stop(x + 0.15);
    }
    log("error", at);
  };
  // キラキラ：len 秒のあいだ、小さなガラスの音が散らばる（1秒に約7粒。余韻は len の後に約0.5秒残る）
  K.sparkle = (at, o = {}) => {
    const len = o.len ?? 1.2, cnt = o.count ?? Math.round(len * 7), r = rngOf(hash("sparkle", at)), pent = [0, 2, 4, 7, 9];
    for (let i = 0; i < cnt; i++) {
      const tt = at + Math.pow(r(), 1.4) * len, m = K.key.tonic + 84 + pent[Math.floor(r() * 5)] + (r() < 0.1 ? 12 : 0);
      playAbs(struckBuf(m, "glass"), T(tt), { vol: (o.vol ?? 0) - 18 - (tt - at) / len * 8, pan: clamp((o.pan ?? 0) + (r() - 0.5) * 1.2, -1, 1), space: o.space ?? "plate", spaceAmt: o.spaceAmt ?? 0.3, bus: o.bus });
    }
    const n = noiseSrc(T(at), len), b = filt("highpass", 9000, 0.7), g = ac.createGain();
    env(g.gain, T(at), [[0, 1e-4], [0.05, 0.05 * dB(o.vol ?? 0), "exp"], [len, 1e-4, "exp"]]); n.connect(b); b.connect(g); K.out(g, { pan: o.pan, space: o.space ?? "plate", spaceAmt: 0.2, bus: o.bus });
    log("sparkle", at, { len });
  };
  // キラッ（一瞬の光）
  K.kira = (at, o = {}) => { [0, 7].forEach((s, i) => bell(K.key.tonic + 84 + s, at + i * 0.035, { ...pass(o), kind: "glass", vol: (o.vol ?? 0) - 12, pan: clamp((o.pan ?? 0) + (i - 0.5) * 0.3, -1, 1) })); K.sparkle(at + 0.05, { ...pass(o), len: 0.3, count: 2, vol: (o.vol ?? 0) - 6, pan: o.pan }); };
  // ザザッ（デジタルの乱れ）
  K.glitch = (at, o = {}) => {
    const len = o.len ?? 0.4, seed = o.variant ?? rr("glitch", 99).i;
    const buf = cached(`glitch|${len}|${seed}`, () => newBuf(K, len, (L, R, sr2, n) => {
      const r = rngOf(hash("glitch", seed)); let i = 0;
      while (i < n) {
        const segLen = Math.floor((0.012 + r() * 0.05) * sr2), kind = r(), f = 80 + r() * 1800, hold = 1 + Math.floor(r() * 24), rep = Math.floor((0.003 + r() * 0.012) * sr2), pan = r();
        let v = 0, ph = 0;
        for (let j = 0; j < segLen && i < n; j++, i++) {
          let y = 0;
          if (kind < 0.35) { if (j % hold === 0) v = r() * 2 - 1; y = v * 0.8; }
          else if (kind < 0.7) { ph += f / sr2; y = ((ph % 1) < 0.5 ? 0.6 : -0.6) * (j % rep < rep / 2 ? 1 : 0.2); }
          else if (kind < 0.85) { y = Math.sin(TAU * f * 3 * j / sr2) * Math.round(r() * 3) / 3 * 0.6; }
          const e = Math.min(1, j / 40, (segLen - j) / 40);
          L[i] = y * e * (0.4 + pan * 0.6); R[i] = y * e * (1 - pan * 0.6);
        }
      }
    }));
    playAbs(buf, T(at), { vol: (o.vol ?? 0) - 12, bus: o.bus });
    log("glitch", at);
  };
  // ドン（判子・置く）
  K.stamp = (at, o = {}) => {
    const buf = cached("stamp", () => newBuf(K, 0.5, (L, R, sr2, n) => {
      const r = rngOf(3), bp = Biquad("bandpass", 1100, 1.2, sr2); let ph = 0;
      for (let i = 0; i < n; i++) { const t = i / sr2; ph += TAU * (55 + 45 * Math.exp(-t / 0.02)) / sr2; L[i] = R[i] = sat(Math.sin(ph) * Math.exp(-t / 0.12) + bp.run(r() * 2 - 1) * Math.exp(-t / 0.025) * 2.4, 1.6); }
      normalize(L, R, 0.9);
    }));
    playAbs(buf, T(at), { vol: (o.vol ?? 0) - 4, pan: o.pan, space: "room", spaceAmt: 0.2, bus: o.bus });
    if (o.duck !== false) K.duck(at, { depth: 0.3, hold: 0.05, release: 0.3 });
    log("stamp", at);
  };
  // カシャ（カメラ）
  K.shutter = (at, o = {}) => {
    const buf = cached("shutter", () => newBuf(K, 0.25, (L, R, sr2, n) => {
      const r = rngOf(5), hpf = Biquad("highpass", 3000, 0.7, sr2), bp = Biquad("bandpass", 1800, 2, sr2);
      for (let i = 0; i < n; i++) { const t = i / sr2, w = r() * 2 - 1; let e = Math.exp(-t / 0.004); if (t > 0.07) e += 0.8 * Math.exp(-(t - 0.07) / 0.006); L[i] = R[i] = hpf.run(w) * e + bp.run(w) * e * 2 + Math.sin(TAU * 700 * t) * Math.exp(-t / 0.02) * 0.2; }
      normalize(L, R, 0.85);
    }));
    playAbs(buf, T(at), { vol: (o.vol ?? 0) - 8, pan: o.pan, space: "room", spaceAmt: 0.15, bus: o.bus }); log("shutter", at);
  };
  // パサッ（紙）
  K.paper = (at, o = {}) => {
    const v = rr("paper", 4), buf = cached(`paper|${v.k}`, () => newBuf(K, 0.3, (L, R, sr2, n) => {
      const r = rngOf(hash("paper", v.k)), bp = Biquad("bandpass", 3200, 0.8, sr2); let g = 0;
      for (let i = 0; i < n; i++) { const t = i / sr2; if (i % 200 === 0) g = 0.3 + r() * 0.7; const e = (t < 0.03 ? t / 0.03 : 1) * Math.exp(-t / 0.07); L[i] = R[i] = bp.run(r() * 2 - 1) * e * g * 2.5; }
      normalize(L, R, 0.8);
    }));
    playAbs(buf, T(at), { vol: (o.vol ?? 0) - 10, pan: o.pan, space: "room", spaceAmt: 0.12, bus: o.bus }); log("paper", at);
  };
  // ヒューイ（すべる音）：from から to の高さへ
  K.slide = (at, o = {}) => {
    const len = o.len ?? 0.5, x = T(at), os = ac.createOscillator(), g = ac.createGain(), vib = ac.createOscillator(), vg = ac.createGain();
    os.type = "sine"; os.frequency.setValueAtTime(mtof(note(o.from ?? "C5")), x); os.frequency.exponentialRampToValueAtTime(mtof(note(o.to ?? "C6")), x + len);
    vib.frequency.value = 6; vg.gain.value = 18; vib.connect(vg); vg.connect(os.detune);
    env(g.gain, x, [[0, 1e-4], [0.03, 0.18 * dB(o.vol ?? 0), "exp"], [len * 0.8, 0.15 * dB(o.vol ?? 0)], [len, 1e-4, "exp"]]);
    os.connect(g); K.out(g, { pan: o.pan, space: "room", spaceAmt: 0.2, bus: o.bus }); os.start(x); vib.start(x); os.stop(x + len + 0.05); vib.stop(x + len + 0.05);
    log("slide", at);
  };
  // ビヨーン（ばね）
  K.boing = (at, o = {}) => {
    const len = o.len ?? 0.6, x = T(at), os = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
    os.type = "triangle"; os.frequency.setValueAtTime(160, x); os.frequency.exponentialRampToValueAtTime(330, x + len);
    lfo.frequency.value = 13; lg.gain.setValueAtTime(70, x); lg.gain.exponentialRampToValueAtTime(3, x + len); lfo.connect(lg); lg.connect(os.frequency);
    env(g.gain, x, [[0, 1e-4], [0.01, 0.3 * dB(o.vol ?? 0), "exp"], [len, 1e-4, "exp"]]);
    os.connect(g); K.out(g, { pan: o.pan, space: "room", spaceAmt: 0.15, bus: o.bus }); os.start(x); lfo.start(x); os.stop(x + len + 0.05); lfo.stop(x + len + 0.05);
    log("boing", at);
  };
  // ロゴ登場の決め音：mood：bright（明るい）・epic（壮大）・tech（テック）・soft（やさしい）
  K.logo = (at, o = {}) => {
    const mood = o.mood || "bright", v = o.vol ?? 0, k = K.key.tonic;
    if (mood === "bright") { K.riser(at, { len: 1.0, type: "noise", vol: v - 4 }); K.impact(at, { weight: "light", vol: v - 2 }); K.chime(at, { notes: [0, 7, 14, 16], gap: 0.025, vol: v + 2 }); K.sparkle(at + 0.1, { len: 1.0, vol: v - 3 }); }
    else if (mood === "epic") { K.reverse(at, { len: 1.6, vol: v }); K.impact(at, { weight: "heavy", vol: v }); K.subDrop(at, { len: 1.6, vol: v - 3, duck: false }); K.chord("strings", at, [k + 38, k + 45, k + 50, k + 53, k + 57].map((m) => m), 2.6, { vol: v - 6, bus: "sfx" }); }
    else if (mood === "tech") { K.glitch(at - 0.32, { len: 0.3, vol: v - 2 }); K.impact(at, { weight: "mid", vol: v - 2 }); K.chord("glass", at, [k + 60, k + 67, k + 71, k + 74], 2.0, { vol: v - 6, bus: "sfx" }); K.downlifter(at + 0.15, { len: 1.4, vol: v - 8 }); }
    else { K.reverse(at, { len: 1.0, vol: v - 6 }); K.chime(at, { notes: [0, 7, 11, 16], gap: 0.09, kind: "soft", vol: v }); K.sparkle(at + 0.15, { len: 0.8, vol: v - 6 }); }
    log("logo", at, { mood });
  };

  // ================================================================ 楽器
  // 共通：Web Audio の発振器で作る声（帯域制限つきで、きつく聞こえない）
  // 共通：シンセの音符を JS で波形に描く（のこぎり波などは PolyBLEP で折り返し雑音を抑える）。同じ音符は使い回す
  const blep = (t, dt) => { if (t < dt) { const x = t / dt; return x + x - x * x - 1; } if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; } return 0; };
  const renderSynth = (midi, dur, p) => newBuf(K, Math.max(dur, p.a ?? 0.005) + (p.r ?? 0.2) * 2.3 + 0.02, (L, R, sr2, n) => {
    const f = mtof(midi), A = p.a ?? 0.005, D = p.d ?? 0.2, S = p.s ?? 0.7, RL = p.r ?? 0.2, on = Math.max(dur, A), rg = rngOf(hash("syn", midi));
    const kD = Math.exp(-1 / (D / 3) / sr2), kR = Math.exp(-1 / (RL / 3) / sr2), nA = Math.round(A * sr2), nOn = Math.round(on * sr2); let amp = 0;
    const W = p.waves.map((w) => { const pan = clamp(w.pan || 0, -1, 1), ang = (pan + 1) * Math.PI / 4; return { ...w, ff: f * Math.pow(2, w.oct ?? 0) * Math.pow(2, (w.detune ?? 0) / 1200), ph: rg(), mph: 0, gl: Math.cos(ang) * (w.gain ?? 1), gr: Math.sin(ang) * (w.gain ?? 1) }; });
    const fl = p.filter, svf = [{ a: 0, b: 0 }, { a: 0, b: 0 }];
    let g = 0, kq = 1 / (fl?.q ?? 0.7), a1 = 0, a2 = 0, a3 = 0;
    const glideMul = p.glideFrom !== undefined ? mtof(p.glideFrom) / f : 1, gT = p.glide ?? 0.08;
    for (let i = 0; i < n; i++) {
      const t = i / sr2;
      let mul = glideMul !== 1 && t < gT ? Math.pow(glideMul, 1 - t / gT) : 1;
      if (p.vib) mul *= Math.pow(2, (p.vib.depth ?? 10) * Math.min(1, t / (p.vib.delay ?? 0.25)) * Math.sin(TAU * (p.vib.rate ?? 5.5) * t) / 1200);
      let sl = 0, sr3 = 0;
      for (const w of W) {
        let inc = w.ff * mul / sr2;
        if (w.fm) { w.mph += w.ff * mul * w.fm.ratio / sr2; const idx = w.fm.sustain + (w.fm.index - w.fm.sustain) * Math.exp(-t / (w.fm.decay / 3)); inc += idx * w.ff * Math.sin(TAU * w.mph) / sr2; }
        w.ph += inc; w.ph -= Math.floor(w.ph);
        const ph = w.ph, dt = Math.min(0.5, Math.abs(inc)); let v;
        switch (w.type) {
          case "sine": v = Math.sin(TAU * ph); break;
          case "triangle": v = 1 - 4 * Math.abs(ph - 0.5); break;
          case "square": case "pulse": { const d = w.type === "square" ? 0.5 : (w.duty ?? 0.25); v = (ph < d ? 1 : -1) + blep(ph, dt) - blep((ph - d + 1) % 1, dt); if (w.type === "pulse") v -= 2 * d - 1; break; }
          default: v = 2 * ph - 1 - blep(ph, dt);
        }
        sl += v * w.gl; sr3 += v * w.gr;
      }
      if (fl) {
        if ((i & 7) === 0) {
          let fc = fl.f;
          if (fl.env) { const peak = Math.min(18000, fl.f * fl.env), fa = fl.a ?? 0.005, ft = fl.f * (fl.s ?? 1); fc = t < fa ? fl.f + (peak - fl.f) * t / fa : ft + (peak - ft) * Math.exp(-(t - fa) / ((fl.d ?? 0.15) / 3)); }
          g = Math.tan(Math.PI * clamp(fc, 20, sr2 * 0.45) / sr2); a1 = 1 / (1 + g * (g + kq)); a2 = g * a1; a3 = g * a2;
        }
        const io = [sl, sr3];
        for (let c = 0; c < 2; c++) { const st = svf[c], v3 = io[c] - st.b, v1 = a1 * st.a + a2 * v3, v2 = st.b + a2 * st.a + a3 * v3; st.a = 2 * v1 - st.a; st.b = 2 * v2 - st.b; io[c] = fl.type === "highpass" ? io[c] - kq * v1 - v2 : fl.type === "bandpass" ? v1 : v2; }
        sl = io[0]; sr3 = io[1];
      }
      if (i < nOn) amp = i < nA ? i / nA : S + (amp - S) * kD; else amp *= kR;
      L[i] = sl * amp; R[i] = sr3 * amp;
    }
  });
  const synth = (dest, at, midi, dur, vel, p) => {
    const q = Math.round(dur * 50) / 50, key = `syn|${p.id}|${midi}|${q}|${p.glideFrom ?? ""}|${p.a}|${p.r}|${JSON.stringify(p.filter || 0)}`;
    return sampleNote(cached(key, () => renderSynth(midi, q, p)), dest, at, vel);
  };
  const sampleNote = (buf, dest, at, vel, rate = 1) => { if (dest.add) return dest.add(buf, at, vel, rate); const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; const g = ac.createGain(); g.gain.value = vel; s.connect(g); g.connect(dest); s.start(Math.max(0, at)); return s; };
  // 楽器の一覧：play(dest, at, midi, dur, vel, opt)
  const INST = {
    warmpad: (d, at, m, dur, v, o) => synth(d, at, m, dur, v * 0.16, { id: "warmpad", a: 0.6, d: 1, s: 0.85, r: 1.2, filter: { f: 700 + 500 * (o.energy ?? 1), q: 0.5 }, waves: [{ type: "sawtooth", detune: -9, pan: -0.5 }, { type: "sawtooth", detune: 8, pan: 0.5 }, { type: "triangle", oct: 0, gain: 0.8 }] }),
    airpad: (d, at, m, dur, v, o) => synth(d, at, m, dur, v * 0.14, { id: "airpad", a: 1.2, d: 1, s: 0.9, r: 2, vib: { rate: 0.3, depth: 6, delay: 1 }, filter: { f: 1600 + 600 * (o.energy ?? 1), q: 0.4 }, waves: [{ type: "sawtooth", detune: -12, pan: -0.7 }, { type: "sawtooth", detune: 11, pan: 0.7 }, { type: "sine", oct: 1, gain: 0.5 }, { type: "triangle", gain: 0.6 }] }),
    darkpad: (d, at, m, dur, v, o) => synth(d, at, m - 12, dur, v * 0.18, { id: "darkpad", a: 0.8, d: 1, s: 0.9, r: 1.5, filter: { f: 450 + 250 * (o.energy ?? 1), q: 1.2 }, waves: [{ type: "sawtooth", detune: -15, pan: -0.6 }, { type: "sawtooth", detune: 14, pan: 0.6 }, { type: "square", oct: 1, gain: 0.25 }] }),
    supersaw: (d, at, m, dur, v, o) => synth(d, at, m, dur, v * 0.1, { id: "supersaw", a: o.short ? 0.004 : 0.03, d: 0.3, s: 0.8, r: o.short ? 0.12 : 0.5, filter: { f: 2000 + 4000 * (o.cutoff ?? 0.7) * ((o.energy ?? 2) / 3 + 0.3), q: 0.6 }, waves: [-24, -11, 0, 12, 23].map((dt, i) => ({ type: "sawtooth", detune: dt, pan: (i - 2) * 0.35, gain: i === 2 ? 1 : 0.8 })) }),
    strings: (d, at, m, dur, v) => synth(d, at, m, dur, v * 0.16, { id: "strings", a: 0.45, d: 0.6, s: 0.9, r: 0.9, vib: { rate: 5, depth: 9, delay: 0.4 }, filter: { f: 2400, q: 0.5 }, waves: [{ type: "sawtooth", detune: -7, pan: -0.5 }, { type: "sawtooth", detune: 6, pan: 0.5 }, { type: "sawtooth", oct: -1, gain: 0.5 }] }),
    brass: (d, at, m, dur, v) => synth(d, at, m, dur, v * 0.15, { id: "brass", a: 0.06, d: 0.3, s: 0.8, r: 0.3, vib: { rate: 5, depth: 8, delay: 0.3 }, filter: { f: 700, env: 4, a: 0.08, d: 0.4, s: 1.4, q: 0.8 }, waves: [{ type: "sawtooth", detune: -5 }, { type: "sawtooth", detune: 5 }] }),
    stab: (d, at, m, dur, v) => synth(d, at, m, Math.min(dur, 0.12), v * 0.13, { id: "stab", a: 0.003, d: 0.12, s: 0.3, r: 0.12, filter: { f: 500, env: 7, a: 0.003, d: 0.14, s: 1, q: 1.6 }, waves: [{ type: "sawtooth", detune: -12, pan: -0.4 }, { type: "sawtooth", detune: 12, pan: 0.4 }, { type: "square", oct: -1, gain: 0.5 }] }),
    sawlead: (d, at, m, dur, v, o) => synth(d, at, m, dur, v * 0.12, { id: "sawlead", a: 0.01, d: 0.2, s: 0.75, r: 0.15, glideFrom: o.glideFrom, vib: { rate: 5.5, depth: 14, delay: 0.2 }, filter: { f: 1500, env: 3, d: 0.25, s: 1.4, q: 1 }, waves: [{ type: "sawtooth", detune: -6 }, { type: "sawtooth", detune: 6 }, { type: "square", oct: -1, gain: 0.3 }] }),
    chiplead: (d, at, m, dur, v) => synth(d, at, m, dur, v * 0.1, { id: "chiplead", a: 0.002, d: 0.1, s: 0.8, r: 0.04, vib: { rate: 6, depth: 25, delay: 0.25 }, waves: [{ type: "pulse", duty: 0.5 }] }),
    chip: (d, at, m, dur, v) => synth(d, at, m, Math.min(dur, 0.09), v * 0.09, { id: "chip", a: 0.001, d: 0.05, s: 0.6, r: 0.02, waves: [{ type: "pulse", duty: 0.25 }] }),
    sub: (d, at, m, dur, v) => synth(d, at, m, dur, v * 0.55, { id: "sub", a: 0.006, d: 0.3, s: 0.85, r: 0.08, filter: { f: 420, q: 0.7 }, waves: [{ type: "sine" }, { type: "triangle", gain: 0.45 }] }),
    pluckbass: (d, at, m, dur, v) => synth(d, at, m, dur, v * 0.3, { id: "pluckbass", a: 0.003, d: 0.25, s: 0.55, r: 0.07, filter: { f: 260, env: 7, a: 0.003, d: 0.12, s: 1.2, q: 2.2 }, waves: [{ type: "sawtooth" }, { type: "sine", gain: 0.9 }] }),
    funkbass: (d, at, m, dur, v) => synth(d, at, m, Math.min(dur, 0.22), v * 0.28, { id: "funkbass", a: 0.002, d: 0.1, s: 0.6, r: 0.05, filter: { f: 300, env: 9, a: 0.002, d: 0.07, s: 1.3, q: 5 }, waves: [{ type: "square", gain: 0.6 }, { type: "sawtooth" }, { type: "sine", gain: 0.7 }] }),
    fmbass: (d, at, m, dur, v) => synth(d, at, m, Math.min(dur, 0.18), v * 0.32, { id: "fmbass", a: 0.002, d: 0.15, s: 0.5, r: 0.06, filter: { f: 1400, q: 0.8 }, waves: [{ type: "sine", fm: { ratio: 1, index: 3, decay: 0.12, sustain: 0.4 } }, { type: "sine", oct: -1, gain: 0.5 }] }),
    b808: (d, at, m, dur, v, o) => synth(d, at, m, dur, v * 0.6, { id: "b808", a: 0.004, d: 0.6, s: 0.6, r: 0.18, glideFrom: o.glideFrom, glide: 0.07, waves: [{ type: "sine" }, { type: "sine", oct: 1, gain: 0.12 }] }),
    chipbass: (d, at, m, dur, v) => synth(d, at, m, Math.min(dur, 0.13), v * 0.4, { id: "chipbass", a: 0.002, d: 0.05, s: 0.9, r: 0.02, waves: [{ type: "triangle" }] }),
    // 波形で作る楽器（同じ高さは使い回す）
    pluck: (d, at, m, dur, v, o) => sampleNote(cached(`ks|${m}|${o.bright ?? 0.6}`, () => karplus(K, m, { bright: o.bright ?? 0.6, decay: 1.2, len: 1.8 })), d, at, v * 0.5),
    guitar: (d, at, m, dur, v) => sampleNote(cached(`gtr|${m}`, () => karplus(K, m, { bright: 0.45, decay: 2.2, len: 2.6 })), d, at, v * 0.42),
    ep: (d, at, m, dur, v) => { const q = Math.min(8, Math.max(0.25, Math.round(dur * 4) / 4)); return sampleNote(cached(`ep|${m}|${q}`, () => fmTone(K, m, { ratio: 1, index: 1.6, idec: 0.5, decay: 1.4 + 120 / mtof(m), dur: q, rel: 0.12, tine: 0.09, len: q + 0.5, detune: 0.0012 })), d, at, v * 0.32); },
    bell: (d, at, m, dur, v) => sampleNote(bellBuf(m, "bell"), d, at, v * 0.32),
    glass: (d, at, m, dur, v) => sampleNote(bellBuf(m, "glass"), d, at, v * 0.32),
    marimba: (d, at, m, dur, v) => sampleNote(cached(`mar|${m}`, () => mallet(K, m, { decay: 0.5 })), d, at, v * 0.45),
  };
  for (const k of Object.keys(INST)) { const f = INST[k], c = dB(CAL_INST[k] || 0); INST[k] = (d, at, m, dur, v, o) => f(d, at, m, dur, v * c, o || {}); }
  K.instruments = Object.keys(INST);
  const instDest = (o) => { const g = ac.createGain(); K.out(g, { vol: o.vol ?? 0, pan: o.pan, bus: o.bus || "music", space: o.space ?? "hall", spaceAmt: o.spaceAmt ?? 0.25, echo: o.echo, echoAmt: o.echoAmt }); return g; };
  // 好きな音を1つ鳴らす：S.note("ep", 3.0, "E4", 0.5, { vol: -6 })
  K.note = (inst, at, n, dur = 0.5, o = {}) => { if (!INST[inst]) throw new Error(`楽器「${inst}」はありません。使えるもの：${K.instruments.join("・")}`); INST[inst](instDest(o), T(at), note(n), dur, o.vel ?? 1, o); };
  // 和音：notes に音名の配列か、"IVmaj7" のような記号（その場合は key を使う）
  K.chord = (inst, at, notes, dur = 1, o = {}) => {
    const ns = typeof notes === "string" ? voice(parseChord(notes, o.key ? parseKey(o.key) : K.key), null, o.center ?? 62) : notes.map(note);
    const d = instDest(o); ns.forEach((m, i) => INST[inst](d, T(at) + i * (o.strum ?? 0), m, dur, (o.vel ?? 1) * 0.8, o));
  };
  // 旋律：[[秒, 音名, 長さ], ...]
  K.notes = (inst, list, o = {}) => { const d = instDest(o); let prev = null; for (const [at, n, dur = 0.25, vel = 1] of list) { const m = note(n); INST[inst](d, T(at), m, dur, vel, Object.assign({}, o, { glideFrom: o.glide ? prev : undefined })); prev = m; } };

  // ================================================================ 曲
  K.song = (p) => {
    const P = p && p._isPlan ? p : plan(p), st = P.st, r = rngOf(hash("song", P.typeId || P.style, P.seed)), parts = st.parts;
    log("song", P.from, P.typeId ? { style: P.style, type: P.type, bpm: P.bpm } : { style: P.style, bpm: P.bpm });
    const songBus = ac.createGain(), songLv = dB(P.vol + ((P.typeId ? CAL_TYPE[P.typeId] : CAL_STYLE[P.style]) || 0)); songBus.gain.value = songLv;
    let head = songBus;
    if (st.lofi) {   // ローファイ：こもらせ、テープのゆらぎを足す
      const lp = filt("lowpass", 5200, 0.5), wow = ac.createDelay(0.1), lfo = ac.createOscillator(), lg = ac.createGain();
      wow.delayTime.value = 0.012; lfo.frequency.value = 0.45; lg.gain.value = 0.0012; lfo.connect(lg); lg.connect(wow.delayTime); lfo.start(T(P.from)); lfo.stop(T(P.endAt) + 4);
      songBus.connect(lp); lp.connect(wow); head = wow;
      const crackle = cached("crackle", () => newBuf(K, 6, (L, R, sr2, n) => { const rc = rngOf(77), lpf = Biquad("lowpass", 3000, 0.7, sr2); let hiss = 0; for (let i = 0; i < n; i++) { hiss = lpf.run(rc() * 2 - 1) * 0.02; const c = rc() < 0.0004 ? (rc() - 0.5) * 0.9 : 0; L[i] = hiss + c; R[i] = hiss + (rc() < 0.0002 ? (rc() - 0.5) * 0.7 : 0); } }));
      const cs = ac.createBufferSource(); cs.buffer = crackle; cs.loop = true; const cg = ac.createGain(); cg.gain.value = dB(-16); cs.connect(cg); cg.connect(songBus); cs.start(T(P.from)); cs.stop(T(Math.max(P.to, P.endAt + 2)));
    }
    // 曲単位で残響・ノイズも止める。同じ小節に丸めた指定は最後の値が有効。
    if (P.sections.some(s => s.energy < 0)) {
      const gate = ac.createGain();
      head.connect(gate);
      head = gate;
      let silent = false;
      for (const bar of new Set(P.sections.map(s => s.bar))) {
        const next = P.energyAtBar(bar) < 0;
        if (next === silent || bar > P.playBars) continue;
        const at = T(P.barAt(bar));
        if (next && bar > 0) {
          gate.gain.setValueAtTime(1, at - 0.01);
          gate.gain.linearRampToValueAtTime(0, at);
        } else gate.gain.setValueAtTime(next ? 0 : 1, at);
        silent = next;
      }
    }
    head.connect(K.music);
    // 楽器ごとのまとまり。pump：キックに合わせて伴奏が息をする
    const pump = ac.createGain(); pump.connect(songBus);
    const sub = (name, pumped, o = {}) => { const g = ac.createGain(); g.connect(pumped ? pump : songBus); if (o.space) { const s = ac.createGain(); s.gain.value = o.spaceAmt ?? 0.25; g.connect(s); s.connect(K.spaceIn(songBus, o.space)); } if (o.echo) { const s = ac.createGain(); s.gain.value = 0.22; g.connect(s); s.connect(K.echoIn(songBus, P.beat * 0.75, 0.35)); } return g; };
    const space = st.space || "hall", sAmt = st.spaceAmt ?? 1;
    const B = {
      drums: sub("drums", false, { space: "room", spaceAmt: 0.12 * sAmt }),
      bass: sub("bass", true),
      chords: sub("chords", true, { space, spaceAmt: 0.3 * sAmt, echo: st.echo }),
      pad: sub("pad", true, { space, spaceAmt: 0.45 * sAmt }),
      arp: sub("arp", true, { space, spaceAmt: 0.3 * sAmt, echo: true }),
      lead: sub("lead", false, { space, spaceAmt: 0.3 * sAmt, echo: true }),
    };
    // 低音は少し歪ませて、小さいスピーカーでも聞こえるようにする
    { const sh = ac.createWaveShaper(), c = new Float32Array(1024); for (let i = 0; i < 1024; i++) c[i] = Math.tanh((i / 511.5 - 1) * 1.8) / Math.tanh(1.8); sh.curve = c; B.bass.disconnect(); B.bass.connect(sh); sh.connect(pump); }
    const busOf = (name, pt) => (pt.drum ? "drums" : name === "melody" ? "lead" : name);
    // まとめ書き：楽器のまとまりごとに長い波形を1本用意し、音符を JS で足し込む（鳴らす部品が数個で済む）
    const span0 = T(P.from), spanLen = Math.ceil((Math.max(P.to, P.endAt) + 6 - P.from) * sr), stems = {};
    const stem = (bn) => stems[bn] ??= (() => {
      const buf = ac.createBuffer(2, spanLen, sr), L = buf.getChannelData(0), R = buf.getChannelData(1);
      return { buf, add(b, at, vel, rate = 1) {
        const off = (at - span0) * sr, bl = b.getChannelData(0), br = b.getChannelData(1);
        if (rate === 1) { const s0 = Math.round(off), n = Math.min(bl.length, spanLen - s0); for (let i = Math.max(0, -s0); i < n; i++) { L[s0 + i] += bl[i] * vel; R[s0 + i] += br[i] * vel; } }
        else { for (let j = Math.max(0, Math.ceil(off)); j < spanLen; j++) { const x = (j - off) * rate, i = x | 0; if (i + 1 >= bl.length) break; const fr = x - i; L[j] += (bl[i] + (bl[i + 1] - bl[i]) * fr) * vel; R[j] += (br[i] + (br[i + 1] - br[i]) * fr) * vel; } }
      } };
    })();
    const partDest = (bn, v) => ({ add: (b, at, vel, rate) => stem(bn).add(b, at, vel * dB(v), rate) });
    const mix = P.typeId ? { ...(MIX[P.style] || {}), ...(MIX_TYPE[P.typeId] || {}) } : MIX[P.style] || {}, vols = {}; for (const [k, pt] of Object.entries(parts)) vols[k] = partDest(busOf(k, pt), (pt.vol ?? 0) + (mix[k] ?? 0));
    const stepT = (b, s) => { let t = P.from + b * P.bar + s * P.step; if (s % 2 === 1) t += P.swing * P.step; if (st.human) t += (r() - 0.5) * st.human; return T(Math.max(P.from, t)); };
    const kicks = [], toAbs = T(P.to);
    const drumHit = (name, at, vel, part) => { if (at >= toAbs && P.end !== "ring") return; const v = vel * (st.human ? 0.88 + r() * 0.24 : 0.94 + r() * 0.12); sampleNote(drumBuf(name), vols[part], at, v * drumCal(name)); };
    // 旋律（lead）：2小節の動機を作って、和音に合わせて動かす
    const motif = []; { const rm = rngOf(hash("motif", P.style, P.seed)), slots = [0, 3, 6, 8, 10, 12, 14, 16, 19, 22, 24, 26, 28]; let c = 2; for (const s of slots) if (rm() < 0.62 || s === 0 || s === 16) { c = clamp(c + Math.round((rm() - 0.5) * 3), 0, 5); motif.push({ s, c }); } }
    // 型の旋律（melody）：音階の上を、ユークリッド・リズムで歩く2小節の句。小節の頭は和音の音に寄せ、4小節目の終わりは下がって落ち着く
    const melody = [[], []]; let melodyNote = null;
    if (parts.melody) {
      const m = parts.melody, sc = MEL_SCALES[m.scale || "majorPenta"], tonic = P.keyInfo.tonic, pool = [];
      if (!sc) throw new Error(`旋律の音階「${m.scale}」はありません。使えるもの：${Object.keys(MEL_SCALES).join("・")}`);
      for (let n = m.lo ?? 72; n <= (m.hi ?? 86); n++) if (sc.includes(((n - tonic) % 12 + 12) % 12)) pool.push(n);
      const rm = rngOf(hash("melody", P.typeId || P.style, P.seed)), hits = m.hits ?? 4;
      const rh = [euclid(16, hits, m.rot || 0), euclid(16, Math.max(2, hits - 1), (m.rot || 0) + 2)];
      let idx = Math.floor(pool.length / 2);
      for (let h = 0; h < 2; h++) for (let s = 0; s < 16; s++) if (rh[h][s]) { idx = clamp(idx + [-2, -1, -1, 1, 1, 2, 0][Math.floor(rm() * 7)], 0, pool.length - 1); melody[h].push({ st: s, idx }); }
      for (const ph of melody) ph.forEach((n, i) => { n.i = i; n.last = ph.length; n.len = (ph[i + 1] ? ph[i + 1].st : 16) - n.st; });
      melodyNote = (n, b) => {
        let k = n.idx; if (b % 4 === 3 && n.i >= n.last - 2) k = Math.max(0, k - 2 - n.i % 2);
        let note = pool[k];
        if (n.st === 0 || n.i === 0) { const ch = P.chords[b], tones = ch.iv.map((i) => (ch.root + i) % 12); let bd = 99, bn = note; for (const q of pool) if (tones.includes(q % 12) && Math.abs(q - note) < bd) { bd = Math.abs(q - note); bn = q; } note = bn; }
        return note;
      };
    }
    let prevBass = null;
    for (let b = 0; b < P.playBars; b++) {
      const e = P.energyAtBar(b); if (e < 0) continue;
      const ch = P.chords[b], first = b === 0 || P.chords[b - 1].sym !== ch.sym || P.energyAtBar(b - 1) < 0 || (b % P.chordBars === 0);
      const barAbs = T(P.from + b * P.bar), cb = P.chordBars;
      for (const [name, pt] of Object.entries(parts)) {
        if (e < (pt.e ?? 0) || (pt.max !== undefined && e > pt.max)) continue;
        if (pt.drum) {
          const pat = pickPat(pt.pat, e);
          for (let s = 0; s < 16; s++) {
            const c = pat[(b * 16 + s) % pat.length]; if (c === "." || c === "-") continue;
            const at = stepT(b, s), vel = c === "o" ? 0.55 : 1;
            if (c === "r") { for (let k = 0; k < 3; k++) drumHit(pt.drum, at + k * P.step / 3, 0.45 + k * 0.1, name); continue; }
            drumHit(pt.drum, at, vel, name); if (name === "kick") kicks.push(at);
          }
        } else if (name === "bass") {
          const pat = pickPat(pt.pat, e);
          for (let s = 0; s < 16; s++) {
            const c = pat[(b * 16 + s) % pat.length]; if (!"13578x".includes(c)) continue;
            let len = 1; while (s + len < 16 && pat[(b * 16 + s + len) % pat.length] === "-") len++;
            const iv = { 1: 0, x: 0, 3: ch.iv[1], 5: ch.iv[2], 7: ch.iv[3] ?? 12, 8: 12 }[c];
            const m = ch.bass + iv + (pt.inst === "b808" && ch.bass + iv - 12 >= 30 ? -12 : 0) + (pt.inst === "chipbass" ? 12 : 0);
            INST[pt.inst](vols.bass, stepT(b, s), m, len * P.step * 0.92, 1, { glideFrom: pt.glide && prevBass !== null && prevBass !== m ? prevBass : undefined });
            prevBass = m;
          }
        } else if (name === "pad") {
          if (!first) continue;
          let bars = Math.min(cb - b % cb, P.playBars - b);
          for (let j = 1; j < bars; j++) if (P.energyAtBar(b + j) < 0) bars = j;
          const len = bars * P.bar;
          ch.notes.forEach((m) => INST[pt.inst](vols.pad, barAbs, m, len * 0.98, 1, { energy: e, cutoff: pt.cutoff }));
        } else if (name === "chords") {
          const pat = pickPat(pt.pat, e);
          for (let s = 0; s < 16; s++) {
            const c = pat[(b * 16 + s) % pat.length]; if (c !== "x" && c !== "o") continue;
            let len = 1; while (s + len < 16 && pat[(b * 16 + s + len) % pat.length] === "-") len++;
            len = Math.max(len, pt.len ?? 1);
            const at = stepT(b, s), strum = pt.inst === "guitar" ? (s % 4 === 2 ? -0.011 : 0.013) : 0;
            const ns = strum < 0 ? [...ch.notes].reverse() : ch.notes;
            ns.forEach((m, i) => INST[pt.inst](vols.chords, at + i * Math.abs(strum), m, len * P.step * 0.95, (c === "o" ? 0.6 : 1) * (0.9 + r() * 0.1), { energy: e, cutoff: pt.cutoff, short: pt.inst === "supersaw" && pat.includes(".") }));
          }
        } else if (name === "arp") {
          const every = 16 / (pt.rate ?? 8), tones = [...ch.notes, ...ch.notes.map((m) => m + 12)];
          for (let s = 0, k = b * (16 / every); s < 16; s += every, k++) {
            if (pt.prob !== undefined && r() > pt.prob) continue;
            const m = tones[pt.seq[k % pt.seq.length] % tones.length] + (pt.oct ?? 0);
            INST[pt.inst](vols.arp, stepT(b, s), m, every * P.step * (pt.gate ?? 0.9), 0.85 + r() * 0.15, { bright: pt.bright });
          }
        } else if (name === "melody") {
          for (const n of melody[b % 2]) INST[pt.inst](vols.melody, stepT(b, n.st), melodyNote(n, b), n.len * P.step * (pt.gate ?? 0.9) > P.beat * 2 ? P.beat * 2 : n.len * P.step * (pt.gate ?? 0.9), 0.85, {});
        } else if (name === "lead") {
          const tones = [...ch.notes.map((m) => m + 12), ...ch.notes.map((m) => m + 24)].sort((a, c) => a - c);
          const half = b % 2, ms = motif.filter((n) => Math.floor(n.s / 16) === half);
          ms.forEach((n, i) => {
            const next = motif[motif.indexOf(n) + 1], len = ((next ? next.s : 32) - n.s) * P.step;
            INST[pt.inst](vols.lead, stepT(b, n.s % 16), tones[Math.min(tones.length - 1, n.c)], Math.min(len * 0.9, P.beat * 1.5), 0.9, {});
          });
        }
      }
      // 場面の変わり目：前の小節の終わりにフィル、頭にシンバル、大きく上がるときはライザー
      const nextE = b + 1 < P.playBars ? P.energyAtBar(b + 1) : e;
      if (nextE > e && nextE >= 2) {
        const fillDrum = parts.snare ? parts.snare.drum : parts.perc ? parts.perc.drum : null;
        if (fillDrum && e >= 1) for (let s = 12; s < 16; s++) drumHit(fillDrum, stepT(b, s), 0.45 + (s - 12) * 0.15, parts.snare ? "snare" : "perc");
        if (nextE - e >= 2 || nextE === 3) K.riser(P.from + (b + 1) * P.bar, { len: P.bar, type: "noise", vol: -10, bus: songBus, space: space, label: "曲の盛り上げ" });
        if (st.crash !== false) sampleNote(drumBuf("crash"), partDest("drums", 0), T(P.from + (b + 1) * P.bar), dB(-8) * drumCal("crash"));
        else sampleNote(drumBuf("boom"), partDest("drums", 0), T(P.from + (b + 1) * P.bar), dB(-4) * drumCal("boom"));
      }
    }
    // 終わり方：ring（最後の和音が響いて終わる）・fade（だんだん小さく）・cut（ぴたっと止める）
    if (P.end === "ring") {
      const ch = P.chords[P.nBars], at = T(P.endAt), ringLen = Math.max(2.5, P.bar);
      const instC = parts.pad ? parts.pad.inst : parts.chords ? parts.chords.inst : parts.arp ? parts.arp.inst : "warmpad";
      ch.notes.forEach((m) => INST[instC](partDest("pad", parts.pad ? parts.pad.vol ?? 0 : parts.chords ? parts.chords.vol ?? 0 : -12), at, m, ringLen, 0.8, { energy: 2 }));
      if (parts.chords && parts.chords.inst !== instC) ch.notes.forEach((m) => INST[parts.chords.inst](vols.chords, at, m, ringLen, 0.8, { energy: 2 }));
      if (parts.bass) INST[parts.bass.inst === "funkbass" || parts.bass.inst === "fmbass" ? "sub" : parts.bass.inst](vols.bass, at, ch.bass + (parts.bass.inst === "b808" && ch.bass - 12 >= 30 ? -12 : 0), ringLen * 0.6, 1, {});
      if (parts.kick) sampleNote(drumBuf(parts.kick.drum), vols.kick, at, drumCal(parts.kick.drum));
      if (st.crash !== false && parts.hat) sampleNote(drumBuf("crash"), partDest("drums", 0), at, dB(-7) * drumCal("crash"));
      songBus.gain.setValueAtTime(songLv, at); songBus.gain.setTargetAtTime(0, at + ringLen * 0.6, ringLen * 0.25);
    } else if (P.end === "fade") {
      const fl = P.fade ?? Math.min(4, P.bar * 2);
      songBus.gain.setValueAtTime(songLv, T(Math.max(P.from, P.to - fl))); songBus.gain.linearRampToValueAtTime(0, T(P.to));
    } else {
      songBus.gain.setValueAtTime(songLv, T(P.to) - 0.04); songBus.gain.linearRampToValueAtTime(0, T(P.to));
    }
    for (const [bn, st2] of Object.entries(stems)) { const src = ac.createBufferSource(); src.buffer = st2.buf; src.connect(B[bn]); src.start(span0); }
    // キックに合わせて伴奏を一瞬小さくする（サイドチェイン）
    if (st.pump) {
      kicks.sort((a, c) => a - c); pump.gain.setValueAtTime(1, 0);
      for (const k of kicks) { pump.gain.setValueAtTime(1 - st.pump, k); pump.gain.setTargetAtTime(1, k + 0.01, P.beat * 0.22); }
    }
    return P;
  };

  // 効果音は外側の呼び出しだけ較正値を使う（logo の中の impact などは二重にしない）
  for (const name of Object.keys(SFX)) { const f = K[name]; K[name] = (...a) => { if (typeof a[0] === "number" && a[0] < 0) a[0] = 0; if (depth++ === 0) { K._cal = CAL_SFX[name] || 0; if (typeof a[0] === "number") K.log.push({ t: +a[0].toFixed(3), name: (a[1] && a[1].label) || name }); } try { return f(...a); } finally { if (--depth === 0) K._cal = 0; } }; }
  K.summary = () => K.log.map((x) => `${x.t.toFixed(2)}s ${x.name}`).join("\n");
  root.SoundKit.last = K;
  return K;
}

// ---------------------------------------------------------------- 一覧（聞き取り・試聴ページ・AI 向け）
const SFX = {
  whoosh: "シュッ・ヒュン（動き・場面転換）。at＝いちばん速い瞬間。dir：lr/rl/up/down、size：s/m/l、tone：air/dark/bright",
  swipe: "シュッ（短く明るい。文字・カードが横切る）",
  impact: "ドーン（着地・強調）。weight：light/mid/heavy。曲は自動で一瞬下がる",
  riser: "ギュイーン（盛り上げ）。endAt で最高潮になって切れる。len＝長さ、type：noise/tone/both",
  reverse: "スゥーッ（シンバルの逆再生）。endAt で終わる。場面転換の直前に",
  downlifter: "シューン（下がっていく。盛り上がりの後の落ち着き）",
  subDrop: "ズーン（重低音が沈む）",
  pop: "ポン（出現・吹き出し）。kind：bubble/soft/drop。climb:true で連打が音階で上がる",
  drop: "ぽちゃ（しずく）",
  click: "カチッ（ボタン・UI）。tone：ui/soft/mech",
  tick: "コツッ（木の音。カウント・小さな出現）",
  type: "カタカタ（キーボード入力）。type(秒, 文字数, {cps})",
  ding: "チーン（気づき・正解）",
  chime: "キラーン（和音のベル）。notes で音を選べる",
  notify: "ピロン（通知）",
  success: "ピロリン（成功・完了）",
  error: "ブブッ（失敗・NG）",
  sparkle: "キラキラ（光・魔法）。len＝長さ",
  kira: "キラッ（一瞬の光）",
  glitch: "ザザッ（デジタルの乱れ）",
  stamp: "ドン（判子・物を置く）",
  shutter: "カシャ（カメラ）",
  paper: "パサッ（紙・ページ）",
  slide: "ヒューイ（すべる。from→to の高さ）",
  boing: "ビヨーン（ばね・コミカル）",
  logo: "ロゴ登場の決め音（盛り上げ→ドン→響き）。mood：bright/epic/tech/soft",
};
// ---------------------------------------------------------------- scene.json の audio から作る
// audio = { key, master, music: {style…} か [{…}, …] か {file…}, cues: [{ t, sfx, …オプション }], files: ["名前"] }
// 自由作曲。映像、検証、音声合成で同じ発音時刻を使う。拍・小節は0始まり。
function scorePlan(score) {
  const { from = 0, to, bpm = 120, meter = 4, tracks } = score;
  if (!(to > from)) throw new Error("to（楽譜の終了秒）は from より後にしてください");
  const beat = 60 / bpm;
  const beatAt = n => from + n * beat;
  const events = [];
  for (const [i, track] of tracks.entries()) {
    const { instrument } = track;
    const drum = Object.hasOwn(CAL_DRUM, instrument);
    if (!drum && !Object.hasOwn(CAL_INST, instrument)) throw new Error(`tracks[${i}]：楽器「${instrument}」はありません`);
    for (const [j, event] of track.events.entries()) {
      const error = msg => { throw new Error(`tracks[${i}].events[${j}]：${msg}`); };
      if ((event.at == null) === (event.beat == null)) error("at（映像の秒）か beat（拍）の片方だけを指定してください");
      const at = event.at ?? beatAt(event.beat);
      const duration = event.length * beat;
      if (at < from || at >= to || at + duration > to + 1e-8) error("発音と音の長さを楽譜の from〜to に収めてください");
      if (drum === !!event.notes) error(drum ? "打楽器に notes は不要です" : "音名の一覧 notes が必要です");
      const notes = (event.notes || []).map(n => {
        const midi = noteToMidi(n);
        if (midi < 0 || midi > 127) error(`音域外です：${n}`);
        return n;
      });
      events.push({ track:i, at, duration, notes, drum, velocity:event.velocity ?? 1 });
    }
  }
  events.sort((a,b) => a.at - b.at);
  return { from, to, bpm, meter, beat, beatAt, barAt:n => beatAt(n * meter), events,
    beatPhase(t) { const x = (t - from) / beat; return { n:Math.floor(x), phase:x - Math.floor(x) }; }
  };
}

function playScore(K, score) {
  const { ac, t0 } = K;
  const plan = scorePlan(score);
  const bus = ac.createGain();
  bus.connect(K.music);
  // 反響も楽譜の終端で閉じる。別の曲・効果音はそのまま。
  bus.gain.value = dB(score.vol ?? 0);
  bus.gain.setValueAtTime(bus.gain.value, t0 + Math.max(plan.from, plan.to - 0.01));
  bus.gain.linearRampToValueAtTime(0, t0 + plan.to);
  const outputs = score.tracks.map(track => {
    const input = ac.createGain();
    let output = input;
    if (track.cutoff != null) {
      output = ac.createBiquadFilter();
      output.type = "lowpass";
      output.frequency.value = track.cutoff;
      input.connect(output);
    }
    K.out(output, { bus, vol:track.vol, pan:track.pan, space:track.space });
    return input;
  });
  for (const e of plan.events) {
    const { instrument } = score.tracks[e.track];
    // サンプル音源にも音価を適用。自然減衰の短い音は引き伸ばさない。
    const gate = ac.createGain();
    const end = t0 + e.at + e.duration;
    gate.gain.value = e.velocity;
    gate.gain.setValueAtTime(e.velocity, end - Math.min(0.015, e.duration / 2));
    gate.gain.linearRampToValueAtTime(0, end);
    gate.connect(outputs[e.track]);
    if (e.drum) K.drum(instrument, e.at, { bus:gate });
    else for (const n of e.notes) K.note(instrument, e.at, n, e.duration, { bus:gate, space:"dry" });
  }
}

function musicList(audio) { const m = audio && audio.music; return !m ? [] : Array.isArray(m) ? m : [m]; }
// 映像と音で共有する曲の設計図（ファイルの曲は含まない）。render(t) で MUSIC[0].beatPhase(t) などに使う
function plans(audio) { return musicList(audio).filter((m) => !m.file).map((m) => plan(m)); }
const CUE_KEYS = new Set(["t", "sfx", "file"]);
function fromScene(ac, t0, audio, sounds = {}) {
  if (!audio) return null;
  const first = musicList(audio).find((m) => !m.file);
  const K = create(ac, t0, { key: audio.key || (first && (first.key || styleDef(first.style || "corporate", first.type).key)) || "C", master: audio.master ?? 0, seed: audio.seed ?? 1 });
  for (const m of musicList(audio)) {
    if (m.file) {   // 用意した曲のファイル（tools/video_to_js.mjs で js にしたもの）
      const buf = sounds[m.file]; if (!buf) throw new Error(`音「${m.file}」が読み込まれていません（load() で loadSound してください）`);
      const g = ac.createGain(), from = m.from ?? 0, to = Math.min(m.to ?? from + buf.duration - (m.offset ?? 0), from + buf.duration - (m.offset ?? 0)), lv = dB(m.vol ?? -3);
      g.gain.setValueAtTime(m.fadeIn ? 0 : lv, t0 + from); if (m.fadeIn) g.gain.linearRampToValueAtTime(lv, t0 + from + m.fadeIn);
      const fo = m.fadeOut ?? 1.5; g.gain.setValueAtTime(lv, t0 + Math.max(from, to - fo)); g.gain.linearRampToValueAtTime(0, t0 + to);
      const s = ac.createBufferSource(); s.buffer = buf; s.connect(g); g.connect(K.music); s.start(t0 + from, m.offset ?? 0); s.stop(t0 + to + 0.05);
    } else K.song(plan(m));
  }
  if (audio.score) playScore(K, audio.score);
  for (const c of audio.cues || []) {
    const o = {}; for (const [k, v] of Object.entries(c)) if (!CUE_KEYS.has(k)) o[k] = v;
    if (c.file) { const buf = sounds[c.file]; if (!buf) throw new Error(`音「${c.file}」が読み込まれていません`); K.playBuffer(buf, c.t, o); continue; }
    if (c.sfx === "type") K.type(c.t, c.count ?? 10, o);
    else if (c.sfx === "drum") K.drum(c.name, c.t, o);
    else if (c.sfx === "note") K.note(c.name || "bell", c.t, c.note ?? "C5", o.len ?? 0.5, o);
    else if (c.sfx === "chord") K.chord(c.name || "warmpad", c.t, c.notes ?? "I", o.len ?? 1.5, o);
    else if (typeof K[c.sfx] === "function" && SFX[c.sfx]) K[c.sfx](c.t, o);
    else throw new Error(`効果音「${c.sfx}」はありません。使えるもの：${Object.keys(SFX).join("・")}`);
  }
  return K;
}
const styleList = Object.fromEntries(Object.entries(STYLES).map(([id, s]) => [id, { name: s.name, summary: s.summary, bpm: s.bpm, key: s.key,
  types: Object.fromEntries(Object.entries(TYPES[id] || {}).map(([t, ty]) => [t, { name: ty.name, summary: ty.summary, bpm: ty.bpm, key: ty.key }])) }]));
root.SoundKit = { version: VERSION, create, plan, plans, scorePlan, fromScene, styles: styleList, sfx: SFX, noteToMidi, mtof, _STYLES: STYLES, _TYPES: TYPES, _CAL: { sfx: CAL_SFX, inst: CAL_INST, drum: CAL_DRUM, style: CAL_STYLE, mix: MIX, type: CAL_TYPE, mixType: MIX_TYPE } };
})(typeof window !== "undefined" ? window : globalThis);
