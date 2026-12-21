// 作品の index.html を1コマずつ描いて MP4 にする（Windows / Mac / Linux 共通）
// 使い方（motion_graphics_template フォルダで）：node tools/export.mjs <作品フォルダ名> [--crf 23] [--tail 0] [--jobs 自動]
//   --jobs：いくつのページで手分けしてコマを描くか（初期値は CPU の数から自動。動画素材を使う作品は 1）。1 にすると今までどおり1枚ずつ
import { mkdirSync, writeFileSync, statSync, rmSync, renameSync, readFileSync } from "node:fs";
import { cpus } from "node:os";
import { join, basename } from "node:path";
import { openWork, openPage, findFfmpeg, run, fail, onFail } from "./lib.mjs";
import { prepareScene } from "./scene.mjs";
import { exportFilename } from "./export_paths.mjs";

import { checkIntent } from "./intent.mjs";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const name = args.find((a, i) => !a.startsWith("--") && !String(args[i - 1]).startsWith("--"));
const CRF = opt("--crf", 23), TAIL = opt("--tail", 0), JOBS = args.includes("--jobs") ? opt("--jobs", 1) : null;
if (!(Number.isInteger(CRF) && CRF >= 0 && CRF <= 51)) fail("--crf は 0〜51 の整数にしてください");
if (!(TAIL >= 0 && Number.isFinite(TAIL))) fail("--tail は 0 以上の秒数にしてください");
if (JOBS !== null && !(Number.isInteger(JOBS) && JOBS >= 1 && JOBS <= 16)) fail("--jobs は 1〜16 の整数にしてください");
const FF = findFfmpeg();
const { browser, page, info, dir, scene } = await openWork(name);
const FPS = info.fps;
try { await checkIntent({ page, info, scene, dir, strict: args.includes("--strict") }); }
catch (e) { fail(e.message); }
if (info.missing.length) console.log("注意：仮の表示のまま書き出します（読み込めなかった画像）：" + info.missing.join("、") + "\n  承認時に仮の表示のままでよいと記録されているか、作品の README を確かめてください");
const outDir = join(dir, "export"); mkdirSync(outDir, { recursive: true });
// MP4 は仮の名前で作り、うまくいったときだけ正式な名前にする（失敗しても前回の完成版が残る）
const design = prepareScene(dir)?.design;
const filename = exportFilename(dir, design);
const mp4 = join(outDir, filename), tmp = join(outDir, basename(dir) + ".tmp.mp4"), wav = join(outDir, basename(dir) + ".wav");
const manifestTmp = join(outDir, 'latest.tmp.json');
onFail(() => { rmSync(tmp, { force: true }); rmSync(wav, { force: true }); });   // 途中で止まっても、作りかけのファイルを残さない
onFail(() => rmSync(manifestTmp, { force: true }));

let audio;
try {
  // ---- 音：buildAudio を OfflineAudioContext で WAV にする。切り詰める前の音で、音割れと異常な値を調べる
  audio = await page.evaluate(async (tail) => {
    const sr = 48000, len = Math.ceil((window.__motion.duration + tail) * sr), ac = new OfflineAudioContext(2, len, sr);
    window.__motion.buildAudio?.(ac, 0);
    const buf = await ac.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0, over = 0, nan = 0;
    for (const ch of [L, R]) for (let i = 0; i < len; i++) { const a = Math.abs(ch[i]); if (!Number.isFinite(a)) nan++; else { if (a > peak) peak = a; if (a > 1) over++; } }
    const v = new DataView(new ArrayBuffer(44 + len * 4)), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, "RIFF"); v.setUint32(4, 36 + len * 4, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, len * 4, true);
    for (let i = 0; i < len; i++) { v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
    const b = new Uint8Array(v.buffer); let r = "";
    for (let i = 0; i < b.length; i += 0x8000) r += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return { b64: btoa(r), peak, over, nan };
  }, TAIL);
  audio.peakDb = audio.peak > 0 ? 20 * Math.log10(audio.peak) : -Infinity;
  if (audio.nan) throw new Error(`音に異常な値（NaN など）が ${audio.nan} 個あります。buildAudio を確かめてください`);
  if (audio.over) throw new Error(`音割れしています（切り詰める前の最大音量 +${audio.peakDb.toFixed(1)} dB・上限を超えた点 ${audio.over} 個）。buildAudio の音量を下げてください`);
  writeFileSync(wav, Buffer.from(audio.b64, "base64"));

  // ---- 映像：1コマずつ PNG にして ffmpeg へ。ページを何枚か開いて手分けして描き、出来たコマを順番どおりに渡す
  const total = Math.round((info.dur + TAIL) * FPS);
  // 動画素材の作品は全コマをメモリに持つので、ページを増やすとメモリが足りなくなる。初期値は 1 枚
  const video = /loadVideoFrames\s*\(/.test(readFileSync(join(dir, "index.html"), "utf8"));
  const jobs = Math.min(JOBS ?? (video ? 1 : Math.max(1, Math.min(4, Math.floor(cpus().length / 2)))), total);
  const pages = [page];
  for (let i = 1; i < jobs; i++) pages.push((await openPage(browser, dir, scene)).page);
  const blur = info.motionBlur ? `・モーションブラー（${info.motionBlur.samples}回重ね）` : "";
  console.log(`書き出し：${total} コマを ${jobs} 枚のページで描きます${blur}${video && JOBS === null ? "（動画素材があるので 1 枚）" : ""}`);
  const frame = (pg, f) => pg.evaluate((t, id) => { window.__frame(t); return document.getElementById(id).toDataURL("image/png").split(",")[1]; }, Math.min(f / FPS, info.dur), info.canvasId);
  // 先に描きすぎてメモリを使わないよう、ffmpeg に渡す前のコマは jobs × 4 枚まで
  const ready = new Map(), wait = [], WINDOW = jobs * 4;
  let next = 0, written = 0, broken = null;
  const notify = () => wait.splice(0).forEach((fn) => fn());
  const until = (ok) => new Promise((res) => { const check = () => (broken || ok() ? res() : wait.push(check)); check(); });
  const workers = pages.map(async (pg) => {
    try {
      for (;;) {
        await until(() => next >= total || next - written < WINDOW);
        if (broken || next >= total) return;
        const f = next++;
        ready.set(f, await frame(pg, f)); notify();
      }
    } catch (e) { broken = e; notify(); }
  });
  await run(FF, ["-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-i", wav,
    "-c:v", "libx264", "-preset", "slow", "-crf", String(CRF), "-tune", "grain", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "-c:a", "aac", "-b:a", "256k", "-shortest", "-f", "mp4", tmp], async (p, write) => {
    for (let f = 0; f < total; f++) {
      await until(() => ready.has(f));
      if (broken) throw broken;
      const data = ready.get(f); ready.delete(f);
      await write(Buffer.from(data, "base64"));
      written = f + 1; notify();
      if (f % 150 === 0) console.log(`書き出し中 ${f}/${total} コマ`);
    }
  });
  await Promise.all(workers);
  renameSync(tmp, mp4);
  // 成功した出力だけを記録。確認ツールは日付や名前を推測せずこの記録を使う。
  writeFileSync(manifestTmp, JSON.stringify({ file: filename, design: design || null }, null, 2) + '\n');
  renameSync(manifestTmp, join(outDir, 'latest.json'));
} catch (e) {
  fail("書き出しに失敗しました：" + String(e.message || e).trim().split("\n")[0]);
}
rmSync(wav, { force: true });
await browser.close();

// ---- 確かめる：長さ・解像度・音割れ・容量
const log = await run(FF, ["-hide_banner", "-i", mp4, "-af", "volumedetect", "-f", "null", "-"]);
const dur = log.match(/Duration: ([\d:.]+)/)?.[1], size = log.match(/, (\d{3,5}x\d{3,5})/)?.[1], maxv = parseFloat(log.match(/max_volume: (-?[\d.]+) dB/)?.[1] ?? "NaN");
const mb = statSync(mp4).size / 1048576;
const pre = Number.isFinite(audio.peakDb) ? audio.peakDb.toFixed(1) + " dB" : "無音";
console.log(`\n完成：${mp4}\n長さ ${dur} ／ 解像度 ${size} ／ 最大音量 ${maxv} dB（MP4）・${pre}（書き出し前の音） ／ 容量 ${mb.toFixed(1)} MB`);
if (maxv >= 0) console.log("注意：MP4 で音が上限に届いています（音の圧縮で大きくなることがあります）。buildAudio の音量を少し下げて書き出し直してください");
if (mb > 20) console.log("注意：20MB を超えています（Cowork ではフォルダに保存できない大きさです）。--crf 27 などで小さくできます");
