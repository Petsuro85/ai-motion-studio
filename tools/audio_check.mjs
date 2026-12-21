// 作品の音を書き出して確かめる（--listen で試聴用の listen.wav も残す）
// 使い方（motion_graphics_template フォルダで）：node tools/audio_check.mjs <作品フォルダ名>
// 出力：<作品>/review/audio/overview.png（波形・きっかけ・場面）・spectrum.png（周波数）・report.txt
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openWork, findFfmpeg, run, fail, onFail } from "./lib.mjs";

const listen = process.argv.includes("--listen");
const name = process.argv.slice(2).find(arg => arg !== "--listen");
const FF = findFfmpeg();
const { browser, page, info, dir } = await openWork(name);
const out = join(dir, "review", "audio"); mkdirSync(out, { recursive: true });
const wav = join(out, listen ? "listen.wav" : "audio.wav");
onFail(() => rmSync(wav, { force: true }));

let r;
try {
  r = await page.evaluate(async () => {
    const m = window.__motion, sr = 48000, dur = m.duration, len = Math.ceil(dur * sr), ac = new OfflineAudioContext(2, len, sr);
    m.buildAudio?.(ac, 0);
    const buf = await ac.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0, over = 0, nan = 0;
    for (const ch of [L, R]) for (let i = 0; i < len; i++) { const a = Math.abs(ch[i]); if (!Number.isFinite(a)) nan++; else { if (a > peak) peak = a; if (a > 1) over++; } }
    const rms = (a, b) => { let s = 0, n = 0; for (let i = Math.max(0, a); i < Math.min(len, b); i++) { s += L[i] * L[i] + R[i] * R[i]; n += 2; } return n ? 20 * Math.log10(Math.sqrt(s / n) + 1e-12) : -240; };
    const head = rms(0, sr * 0.03), tail = rms(len - sr * 0.05, len);
    // 重低音の偏り：約0.7秒ごとに周波数を分析し、45Hz 未満と 45〜90Hz の大きさを比べる（スマホ等で鳴らない帯域に音量を使っていないか）
    const N = 32768, re = new Float64Array(N), im = new Float64Array(N), subWin = []; let eLo = 0, eMid = 0;
    const fft = () => {
      for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
      for (let size = 2; size <= N; size <<= 1) { const h = size >> 1, ang = -2 * Math.PI / size;
        for (let k = 0; k < N; k += size) for (let m = 0; m < h; m++) { const wr = Math.cos(ang * m), wi = Math.sin(ang * m), a = k + m, b = a + h, tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } } };
    const bin = (f) => Math.round(f * N / sr);
    for (let s0 = 0; s0 + N <= len || (s0 === 0 && len > 0); s0 += N) {
      for (let i = 0; i < N; i++) { const k = s0 + i, x = k < len ? (L[k] + R[k]) / 2 : 0; re[i] = x * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
      fft(); let lo = 0, mi = 0;
      for (let k = bin(20); k < bin(45); k++) lo += re[k] * re[k] + im[k] * im[k];
      for (let k = bin(45); k < bin(90); k++) mi += re[k] * re[k] + im[k] * im[k];
      subWin.push({ t: +(s0 / sr).toFixed(1), lo, mid: mi }); eLo += lo; eMid += mi;
      if (s0 + N > len) break;
    }
    const dbr = (a, b) => 10 * Math.log10((a + 1e-12) / (b + 1e-12));
    const loud = subWin.filter((w) => w.lo + w.mid > (eLo + eMid) / subWin.length * 0.25);
    const worst = loud.reduce((m, w) => (dbr(w.lo, w.mid) > dbr(m.lo, m.mid) ? w : m), loud[0] || { t: 0, lo: 0, mid: 1 });
    const sub = { all: dbr(eLo, eMid), worst: dbr(worst.lo, worst.mid), worstAt: worst.t };
    // 曲と効果音のきっかけ
    const audio = window.SCENE && window.SCENE.audio, K = window.SoundKit && window.SoundKit.last;
    const plans = audio && window.SoundKit ? window.SoundKit.plans(audio) : [];
    const score = audio?.score ? window.SoundKit.scorePlan(audio.score) : null;
    const grids = score ? [...plans, score] : plans;
    const songs = plans.map((P) => ({ summary: P.summary(), endAt: P.endAt, end: P.end, to: P.to, from: P.from, beat: P.beat, bar: P.bar, sections: P.sections, hits: P.hits }));
    if (score) songs.push({summary: `自由作曲・${score.bpm} BPM・${score.meter}拍子・${audio.score.tracks.length}パート・${score.events.length}回の発音`, sections:[], hits:[]});
    const cues = (audio && audio.cues || []).map((c) => {
      const near = grids.filter((P) => c.t >= P.from && c.t <= P.to).map((P) => +(c.t - P.beatAt(Math.round((c.t - P.from) / P.beat))).toFixed(3));
      return { t: c.t, what: c.sfx || "file:" + c.file, beatOff: near.length ? near[0] : null };
    });
    // 全体図（波形・音量・きっかけ・場面・拍）
    const W = 1600, H = 470 + (score ? audio.score.tracks.length * 16 : 0), cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
    g.fillStyle = "#16161a"; g.fillRect(0, 0, W, H);
    const x = (t) => 40 + (t / dur) * (W - 60), mid = 170, amp = 120;
    g.strokeStyle = "#2c2c33"; g.fillStyle = "#888"; g.font = "12px sans-serif";
    for (let s = 0; s <= dur; s += dur > 40 ? 5 : 1) { g.beginPath(); g.moveTo(x(s), 30); g.lineTo(x(s), 310); g.stroke(); g.fillText(s + "s", x(s) - 6, 326); }
    for (const P of grids) { g.strokeStyle = "rgba(120,160,255,.3)"; for (let t = P.from; t <= P.to; t += P.beat) { g.beginPath(); g.moveTo(x(t), 40); g.lineTo(x(t), 300); g.stroke(); } }
    // 波形（ピークと実効値）
    const spp = len / (W - 60);
    for (let px = 0; px < W - 60; px++) {
      let pk = 0, s = 0; const a = Math.floor(px * spp), b = Math.floor((px + 1) * spp);
      for (let i = a; i < b; i++) { const v = (Math.abs(L[i]) + Math.abs(R[i])) / 2; if (v > pk) pk = v; s += v * v; }
      const rm = Math.sqrt(s / Math.max(1, b - a));
      g.fillStyle = pk > 0.97 ? "#ff5a5a" : "#4b6b8f"; g.fillRect(40 + px, mid - pk * amp, 1, pk * amp * 2);
      g.fillStyle = "#9fd0ff"; g.fillRect(40 + px, mid - rm * amp, 1, rm * amp * 2);
    }
    // 場面（曲の元気さ）
    if (score) {
      audio.score.tracks.forEach((track, i) => {
        g.fillStyle = "#8ca6b4";
        g.fillText(track.instrument, 40, 443 + i * 16);
      });
      for (const e of score.events) {
        g.fillStyle = e.drum ? "#ffb86b" : "#76e0b8";
        const y = 445 + e.track * 16, h = 5 * e.velocity;
        g.fillRect(x(e.at), y, Math.max(1,x(e.at + e.duration)-x(e.at)), h);
      }
    }
    for (const P of plans) P.sections.forEach((s, i) => { const nx = P.sections[i + 1] ? P.sections[i + 1].at : P.to; g.fillStyle = ["#333", "#3d4a3a", "#56703f", "#8a8a2a", "#a0622a"][s.energy + 1]; g.fillRect(x(s.at), 6, x(nx) - x(s.at), 14); g.fillStyle = "#ddd"; g.fillText(s.energy < 0 ? "無音" : "元気さ " + s.energy, x(s.at) + 4, 17); });
    // きっかけ
    const lab = (K && K.log || []).filter((e) => e.name !== "song" && !e.name.startsWith("drum:")).sort((a, b) => a.t - b.t);
    lab.forEach((e, i) => { const xx = x(e.t); g.strokeStyle = "#ffcf5a"; g.beginPath(); g.moveTo(xx, 300); g.lineTo(xx, 340 + (i % 5) * 18); g.stroke(); g.fillStyle = "#ffcf5a"; g.fillText(e.name, xx + 3, 352 + (i % 5) * 18); });
    g.fillStyle = "#aaa"; g.fillText("青：波形（明るい青＝平均の大きさ・赤＝上限近く）　縦線（薄い青）：拍　黄：効果音のきっかけ　上の帯：曲の場面", 40, H - 6);
    // WAV
    const v = new DataView(new ArrayBuffer(44 + len * 4)), st = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    st(0, "RIFF"); v.setUint32(4, 36 + len * 4, true); st(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); st(36, "data"); v.setUint32(40, len * 4, true);
    for (let i = 0; i < len; i++) { v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
    const b = new Uint8Array(v.buffer); let s64 = ""; for (let i = 0; i < b.length; i += 0x8000) s64 += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return { sub, b64: btoa(s64), png: cv.toDataURL("image/png").split(",")[1], peak, over, nan, head, tail, dur, songs, cues, log: lab, hasAudio: peak > 1e-5 };
  });
} catch (e) { fail("音の書き出しに失敗しました：" + String(e.message || e).split("\n")[0]); }
await browser.close();
writeFileSync(wav, Buffer.from(r.b64, "base64"));
writeFileSync(join(out, "overview.png"), Buffer.from(r.png, "base64"));

const lines = [], warn = [], note = [];
if (!r.hasAudio) { console.log("この作品には音がありません（scene.json の audio が空、または buildAudio が空です）"); rmSync(wav, { force: true }); process.exit(0); }
if (r.nan) warn.push(`音に異常な値（NaN など）が ${r.nan} 個あります`);
// 音の大きさ（ラウドネス）と真のピーク：ffmpeg の ebur128 で測る
let I = NaN, TP = NaN, LRA = NaN;
try {
  const log = await run(FF, ["-hide_banner", "-nostats", "-i", wav, "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const sum = log.slice(log.lastIndexOf("Summary"));
  I = parseFloat(sum.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]); LRA = parseFloat(sum.match(/LRA:\s+(-?[\d.]+) LU/)?.[1]); TP = parseFloat(sum.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1]);
  await run(FF, ["-loglevel", "error", "-y", "-i", wav, "-lavfi", "showspectrumpic=s=1400x500:legend=1:scale=log:fscale=log:color=intensity", join(out, "spectrum.png")]);
} catch (e) { note.push("ffmpeg で測れませんでした：" + String(e.message).split("\n")[0]); }
if (listen) console.log("試聴用：" + wav);
else rmSync(wav, { force: true });

lines.push(`作品：${name}（${r.dur}秒）`);
lines.push(`音の大きさ：${Number.isFinite(I) ? I.toFixed(1) : "?"} LUFS（目安 -16〜-12。YouTube・SNS は -14 前後）／真のピーク ${Number.isFinite(TP) ? TP.toFixed(1) : "?"} dBFS（-1 以下）／大小の幅 ${Number.isFinite(LRA) ? LRA.toFixed(1) : "?"} LU`);
if (Number.isFinite(I) && (I < -16.5 || I > -11.5)) warn.push(`全体の音量が${I < -16.5 ? "小さい" : "大きい"}です。scene.json の audio.master を ${(-14 - I) > 0 ? "+" : ""}${(-14 - I).toFixed(1)} 前後変えてください（今の値に足す）`);
if (TP > -1) warn.push(`ピークが上限に近いです（${TP.toFixed(1)} dBFS）。audio.master を 1〜2 下げてください`);
if (r.over) warn.push(`音割れしています（上限を超えた点 ${r.over} 個）`);
if (r.tail > -45) warn.push(`最後の瞬間に音が鳴ったまま切れています（最後0.05秒の大きさ ${r.tail.toFixed(0)} dB）。曲の end を "ring"・"fade" にするか、to・きっかけを早めてください`);
lines.push(`重低音：45Hz 未満は 45〜90Hz より ${r.sub.all.toFixed(1)} dB（目安 -6 dB 以下。いちばん強い所 ${r.sub.worstAt}秒 ${r.sub.worst.toFixed(1)} dB）`);
if (r.sub.all > -6 || r.sub.worst > 0) warn.push(`45Hz 未満の重低音が強すぎます（全体 ${r.sub.all.toFixed(1)} dB・${r.sub.worstAt}秒付近 ${r.sub.worst.toFixed(1)} dB）。スマホやノートPCでは鳴らず、ほかの音が小さく聞こえます。作品の sound_kit.js がひな形と同じか確かめ、buildAudio に足した低い音（30〜45Hz）を 50Hz 以上にしてください`);
if (r.head > -25) note.push(`始まりで、いきなり大きな音が鳴ります（最初0.03秒 ${r.head.toFixed(0)} dB）。意図どおりか確かめてください`);
for (const s of r.songs) {
  lines.push(`曲：${s.summary}`);
  if (s.end === "ring" && s.endAt + 1.5 > r.dur) warn.push(`曲の最後の和音（${s.endAt.toFixed(2)}秒）の余韻が動画の終わりで切れます。to を ${(r.dur - 2).toFixed(1)} 秒くらいまでにするか、end を "fade" にしてください`);
  for (const h of s.hits || []) if (Math.abs(h.off) > 0.03) note.push(`hits の ${h.hit}秒は拍から ${(h.off * 1000).toFixed(0)}ms ずれています（いちばん近い拍：${h.at}秒）`);
}
const offBeat = r.cues.filter((c) => c.beatOff !== null && Math.abs(c.beatOff) > 0.06);
if (offBeat.length) note.push(`拍から離れたきっかけ：${offBeat.map((c) => `${c.t}秒 ${c.what}（${c.beatOff > 0 ? "+" : ""}${(c.beatOff * 1000).toFixed(0)}ms）`).join("、")}。映像の動きが拍に合っているなら、映像側の秒を MUSIC[0].nearestBeat(秒) に寄せると気持ちよく揃います`);
const late = r.log.filter((e) => e.t > r.dur - 0.05);
if (late.length) warn.push(`動画の終わり以降のきっかけ：${late.map((e) => `${e.t}秒 ${e.name}`).join("、")}`);
lines.push(`きっかけ（${r.log.length}）：${r.log.map((e) => `${e.t}s ${e.name}`).join(" / ") || "なし"}`);
lines.push("");
lines.push(warn.length ? "直すこと：\n" + warn.map((w) => "- " + w).join("\n") : "直すこと：なし");
if (note.length) lines.push("気づいたこと：\n" + note.map((w) => "- " + w).join("\n"));
lines.push(`\n画像：${join(name, "review", "audio", "overview.png")}（波形ときっかけ）・spectrum.png（周波数。低音が強すぎないか・高音が刺さらないか）`);
const text = lines.join("\n");
writeFileSync(join(out, "report.txt"), text + "\n");
console.log(text);
