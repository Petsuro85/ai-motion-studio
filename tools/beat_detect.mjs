// 用意した曲（MP3 など）のテンポ（BPM）と拍の頭の秒、盛り上がりが変わる小節を調べる（Windows / Mac 共通）
// 使い方（motion_graphics_template フォルダで）：
//   node tools/beat_detect.mjs <音のファイル> [--from 秒] [--to 秒] [--work <作品名>]
//   例：node tools/beat_detect.mjs my_work/assets/song.mp3 --work my_work
//       → 結果を表示し、作品の scene.json の timeline に beat0（最初の拍の秒）と beat（1拍の秒）を書く
//   作品の scene.json の audio.music に file・from・offset があれば、映像の秒に直して書く
// 自動の音（scene.audio.music.style）の拍は MUSIC[0].beatPhase(t) などで分かるので、この道具は要らない
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { ROOT, findFfmpeg, fail } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const src = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
if (!src || !existsSync(src)) fail("音のファイルを指定してください（例：node tools/beat_detect.mjs my_work/assets/song.mp3）");
const from = Number(opt("--from") ?? 0), to = Number(opt("--to") ?? from + 60), work = opt("--work");
const SR = 11025;

// 1. ffmpeg で1チャンネル・11025Hz の数の並びにする
const pcm = await new Promise((ok, ng) => {
  const p = spawn(findFfmpeg(), ["-v", "error", "-ss", String(from), "-t", String(to - from), "-i", src, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"], { stdio: ["ignore", "pipe", "pipe"] });
  const chunks = []; let err = "";
  p.stdout.on("data", (d) => chunks.push(d)); p.stderr.on("data", (d) => (err += d)); p.on("error", ng);
  p.on("close", (c) => (c ? ng(new Error(err.trim() || "ffmpeg が止まりました")) : ok(Buffer.concat(chunks))));
}).catch((e) => fail("音を読めませんでした：" + e.message));
const x = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 4));
if (x.length < SR * 4) fail("音が短すぎます（4秒以上にしてください）");

// 2. 音の立ち上がり（スペクトルの増え方）を 64 サンプルごとに求める
const N = 512, HOP = 64, FR = SR / HOP, half = N / 2;
const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const rev = new Uint16Array(N); for (let i = 0, b = Math.log2(N); i < N; i++) { let r = 0; for (let k = 0; k < b; k++) r |= ((i >> k) & 1) << (b - 1 - k); rev[i] = r; }
function mag(off, out) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[rev[i]] = (x[off + i] || 0) * win[i];
  for (let s = 2; s <= N; s *= 2) {
    const a = (-2 * Math.PI) / s;
    for (let k = 0; k < N; k += s) for (let j = 0; j < s / 2; j++) {
      const wr = Math.cos(a * j), wi = Math.sin(a * j), u = k + j, v = u + s / 2;
      const tr = wr * re[v] - wi * im[v], ti = wr * im[v] + wi * re[v];
      re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti;
    }
  }
  for (let i = 0; i < half; i++) out[i] = Math.log1p(10 * Math.hypot(re[i], im[i]));
}
const nF = Math.floor((x.length - N) / HOP);
const flux = new Float64Array(nF); let prev = new Float64Array(half), cur = new Float64Array(half);
for (let f = 0; f < nF; f++) { mag(f * HOP, cur); let s = 0; for (let i = 0; i < half; i++) s += Math.max(0, cur[i] - prev[i]); flux[f] = f ? s : 0; [prev, cur] = [cur, prev]; }
const onset = new Float64Array(nF);
for (let f = 0, acc = 0, W = 64; f < nF; f++) { acc += flux[f] - (f >= W ? flux[f - W] : 0); onset[f] = Math.max(0, flux[f] - acc / Math.min(f + 1, W)); }

// 3. テンポと拍の頭：拍の位置の立ち上がりの平均がいちばん大きい組み合わせを探す
const dur = nF / FR;
function best(lo, hi, step) {
  let top = { s: -1 };
  for (let bpm = lo; bpm <= hi + 1e-9; bpm += step) {
    const p = 60 / bpm;
    for (let k = 0; k < 120; k++) {
      const ph = (k / 120) * p; let s = 0, n = 0;
      for (let t = ph; t < dur; t += p) { s += onset[Math.floor(t * FR)]; n++; }
      if (s / n > top.s) top = { s: s / n, bpm, ph };
    }
  }
  return top;
}
const coarse = best(70, 180, 0.5), fine = best(coarse.bpm - 0.6, coarse.bpm + 0.6, 0.02);
// 窓の真ん中の時刻に直す（窓の始まりの時刻のままだと、拍の頭が約0.03秒早く出る）
const beat = 60 / fine.bpm, beat0File = from + fine.ph + (N / 2 + HOP) / SR;

// 4. 小節（4拍）ごとの音の大きさ：大きく変わる小節を「盛り上がりの変わり目」の候補にする
const bars = [];
for (let t = fine.ph; t + 4 * beat <= dur; t += 4 * beat) {
  let s = 0; const a = Math.floor(t * SR), b = Math.floor((t + 4 * beat) * SR);
  for (let i = a; i < b; i++) s += x[i] * x[i];
  bars.push({ t: from + t, db: 10 * Math.log10(s / (b - a) + 1e-12) });
}
const jumps = bars.slice(1).map((b, i) => ({ t: b.t, d: b.db - bars[i].db })).filter((j) => Math.abs(j.d) >= 3);

console.log(`テンポ：${fine.bpm.toFixed(2)} BPM（1拍 ${beat.toFixed(4)} 秒・1小節 ${(4 * beat).toFixed(3)} 秒）`);
console.log(`拍の頭：曲の ${beat0File.toFixed(3)} 秒（ここから1拍ごと。小節の頭かどうかは、盛り上がりの変わり目や耳で確かめる）`);
console.log("半分・倍のテンポに聞こえる曲もあるので、" + `${(fine.bpm / 2).toFixed(2)}・${(fine.bpm * 2).toFixed(2)} BPM の可能性も耳で確かめる`);
console.log("盛り上がりの変わり目の候補（曲の秒）：" + (jumps.length ? jumps.map((j) => `${j.t.toFixed(3)}（${j.d > 0 ? "+" : ""}${j.d.toFixed(1)}dB）`).join("、") : "なし"));

// 5. 作品の scene.json に書く（映像の秒に直す）
if (work) {
  const file = join(resolve(ROOT, work), "scene.json");
  if (!existsSync(file)) fail(`scene.json が見つかりません：${file}`);
  const sc = JSON.parse(readFileSync(file, "utf8"));
  const m = [].concat(sc.audio?.music || []).find((v) => v.file);
  const start = m?.from ?? 0, offset = m?.offset ?? 0;
  let b0 = start + (beat0File - offset); b0 -= Math.floor((b0 - start) / beat) * beat;   // 映像の中で最初の拍
  sc.timeline = { ...(sc.timeline || {}), beat0: Number(b0.toFixed(4)), beat: Number(beat.toFixed(5)) };
  writeFileSync(file, JSON.stringify(sc, null, 2) + "\n");
  console.log(`書きました：${file} の timeline.beat0 = ${sc.timeline.beat0}・timeline.beat = ${sc.timeline.beat}（映像の秒。index.html では TL.beat0 + n * TL.beat が n 拍目）`);
}
