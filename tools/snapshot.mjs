// 作品の index.html から、指定した秒のコマを画像にする（Windows / Mac / Linux 共通）
// 使い方（motion_graphics_template フォルダで）：node tools/snapshot.mjs <作品フォルダ名> [秒 秒 …] [--around=N] [--compare]
//   --around=N：指定した秒とその前後Nコマ離れた時点を撮る。範囲外と重複は省く。
//   秒を省くと、最初・1/4・半分・3/4・最後の5コマ。秒はいちばん近いコマの区切り（n / fps 秒）にそろえる
//   <作品>/review/frames/t_002.50.png（1コマずつ・実寸）と sheet.png（全コマを並べた一覧・秒入り）ができる。前回のコマ画像は消える
//   --compare：書き出した MP4 の同じコマと比べ、ずれ（コマの番号ちがい）がないか確かめる（MP4 の書き出し後に使う）
//   --plain：ダブルクリックで開いた Chrome と同じ条件で開き、読み込みと指定した秒の描画でエラーが出ないかだけを確かめる（画像は作らない）
//            画像・動画・3D の作品で、作品の中で画素を読む（getImageData など）と利用者の PC だけで失敗することがあるため
import { mkdirSync, writeFileSync, existsSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { openWork, findFfmpeg, run, fail } from "./lib.mjs";
import { latestExportPath } from "./export_paths.mjs";

import { checkIntent } from "./intent.mjs";
const args = process.argv.slice(2);
const [name, ...rest] = args.filter((a) => !a.startsWith("--"));
const around = args.filter((a) => a.startsWith("--around"));
const step = around.length ? Number(around[0].split("=")[1]) : 0;
if (around.length && (around.length > 1 || !/^--around=[1-9]\d*$/.test(around[0]) || !Number.isSafeInteger(step) || !rest.length))
  fail("見せ場の秒と前後の間隔を指定してください（例：2.5 --around=3、間隔は正の整数で1回だけ）");
if (args.includes("--plain") && args.includes("--strict")) fail("--strict と --plain は同時に使えません。画素検査と通常再生の確認を別々に実行してください");
const compare = args.includes("--compare");
const { browser, page, info, dir, scene } = await openWork(name, { plain: args.includes("--plain") });
try { await checkIntent({ page, info, scene, dir, strict: args.includes("--strict"), plain: args.includes("--plain") }); }
catch (e) { fail(e.message); }
if (info.missing.length) console.log("注意：仮の表示になっている画像：" + info.missing.join("、"));
// 指定した秒は、MP4 のコマの区切り（n / fps 秒）にそろえる。HTML も MP4 も同じ時刻で比べるため
const total = Math.round(info.dur * info.fps);
const asked = rest.length ? rest.map(Number) : [0, 0.25, 0.5, 0.75, 1].map((r) => r * info.dur);
if (asked.some((t) => !(t >= 0 && t <= info.dur))) fail(`秒は 0〜${info.dur} の数で指定してください`);
const centers = asked.map((t) => Math.min(total - 1, Math.round(t * info.fps)));
const frameNo = [...new Set(step
  ? centers.flatMap((n) => [n - step, n, n + step]).filter((n) => n >= 0 && n < total).sort((a, b) => a - b)
  : centers)];
if (args.includes("--plain")) {   // 描くだけ（エラーは openWork の pageerror で止まる）
  for (const n of frameNo) {
    try { await page.evaluate((t) => window.__motion.renderAt(t), n / info.fps); }
    catch (e) { fail(`ダブルクリックと同じ条件で、${(n / info.fps).toFixed(2)} 秒の描画に失敗しました：${e.message.split("\n")[0]}（画像を描いたキャンバスの画素を読んでいないか確かめる。docs/threejs.md の 7.）`); }
  }
  console.log(`ダブルクリックと同じ条件：読み込みと ${frameNo.length} コマの描画でエラーはありませんでした`);
  await browser.close(); process.exit(0);
}
const times = frameNo.map((n) => n / info.fps);
const moved = asked.filter((t) => !times.some((x) => Math.abs(x - t) < 1e-9));
if (rest.length && moved.length) console.log(`メモ：${moved.join("・")} 秒は、いちばん近いコマの区切りにそろえました（1コマ＝${(1 / info.fps).toFixed(3)}秒。最後のコマは ${((total - 1) / info.fps).toFixed(2)}秒）`);
const outDir = join(dir, "review", "frames"); mkdirSync(outDir, { recursive: true });
// 前回のコマ画像（t_・mp4_）を消してから作る。残すと sheet.png と食い違い、古いコマを見てしまう
for (const f of readdirSync(outDir)) if (/^(t|mp4)_\d+\.\d{2}\.png$/.test(f)) rmSync(join(outDir, f));
const file = (t, pre = "t") => join(outDir, `${pre}_${t.toFixed(2).padStart(6, "0")}.png`);

// 1コマずつ実寸で保存し、同時に一覧画像（3列・秒入り）を作る
const sheet = await page.evaluate(async (times, id) => {
  const cv = document.getElementById(id), out = [];
  const cols = Math.min(3, times.length), tw = 640, th = Math.round(tw * cv.height / cv.width), gap = 8;
  const s = document.createElement("canvas"); s.width = cols * (tw + gap) + gap; s.height = Math.ceil(times.length / cols) * (th + gap) + gap;
  const x = s.getContext("2d"); x.fillStyle = "#888"; x.fillRect(0, 0, s.width, s.height);
  times.forEach((t, i) => {
    window.__frame(t); out.push(cv.toDataURL("image/png").split(",")[1]);   // motionBlur があればブラーをかけたコマ（書き出しと同じ）
    const px = gap + (i % cols) * (tw + gap), py = gap + Math.floor(i / cols) * (th + gap);
    x.drawImage(cv, px, py, tw, th);
    x.font = "bold 22px sans-serif"; const label = `${t.toFixed(2)}s`, lw = x.measureText(label).width + 16;
    x.fillStyle = "rgba(0,0,0,.7)"; x.fillRect(px, py, lw, 32); x.fillStyle = "#fff"; x.fillText(label, px + 8, py + 24);
  });
  // 同じ秒なら同じコマになるか：逆の順番でもう一度描いて比べる
  // 文字の影（shadowBlur）付近などで 1/255 だけ違うことがあるので、1/255 を超えて違うピクセルが 0.01% を超えたときだけ注意する
  // （画像は data: URL から読み直して比べる。作品のキャンバスを直接読むと、file:// では画像入りの作品で失敗するため）
  const pixels = (b64) => new Promise((ok, ng) => {
    const im = new Image(); im.onerror = ng;
    im.onload = () => { const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const x = c.getContext("2d"); x.drawImage(im, 0, 0); ok(x.getImageData(0, 0, c.width, c.height).data); };
    im.src = "data:image/png;base64," + b64;
  });
  const differ = [];
  for (const [t, i] of times.map((t, i) => [t, i]).reverse()) {
    window.__frame(t);
    const again = cv.toDataURL("image/png").split(",")[1];
    if (again === out[i]) continue;
    const [a, b] = await Promise.all([pixels(out[i]), pixels(again)]);
    let n = 0;
    for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k] - b[k]) > 1 || Math.abs(a[k + 1] - b[k + 1]) > 1 || Math.abs(a[k + 2] - b[k + 2]) > 1 || Math.abs(a[k + 3] - b[k + 3]) > 1) n++;
    if (n > (a.length / 4) * 0.0001) differ.push(t);
  }
  return { frames: out, sheet: s.toDataURL("image/png").split(",")[1], differ: differ.reverse() };
}, times, info.canvasId);
await browser.close();
sheet.frames.forEach((b, i) => writeFileSync(file(times[i]), Buffer.from(b, "base64")));
writeFileSync(join(outDir, "sheet.png"), Buffer.from(sheet.sheet, "base64"));
console.log(`完成：${outDir}\n  sheet.png（一覧）と ${times.length} コマ：${times.map((t) => t.toFixed(2) + "s").join(" ")}`);
if (sheet.differ.length) console.log(`注意：${sheet.differ.map((t) => t.toFixed(2) + "s").join("・")} は、描く順番で見た目が変わりました。render(t) が前のコマの状態・Math.random()・現在時刻に頼っていないか確かめてください（書き出しと HTML の見た目がずれる原因になります）`);

// MP4 と比べる：HTML のコマと、MP4 の n−1・n・n+1 番目を比べ、n 番目がいちばん近ければずれていない
if (compare) {
  const FF = findFfmpeg();
  let mp4;
  try { mp4 = latestExportPath(dir); } catch (e) { fail(e.message); }
  if (!existsSync(mp4)) fail("MP4 がまだありません。先に node tools/export.mjs " + name + " で書き出してください");
  // blur：軽くぼかしてから比べる（粒状ノイズ・細かい粒の圧縮による違いを数えず、形や位置のずれだけを見る）
  const psnr = async (a, b, blur) => { const log = await run(FF, ["-hide_banner", "-i", a, "-i", b, "-lavfi", blur ? "[0]gblur=sigma=2[a];[1]gblur=sigma=2[b];[a][b]psnr" : "psnr", "-f", "null", "-"]); const m = log.match(/average:(\S+)/)?.[1]; return m === "inf" ? 99 : parseFloat(m); };
  const grab = (n, out) => run(FF, ["-loglevel", "error", "-y", "-i", mp4, "-vf", `select=eq(n\\,${n})`, "-vsync", "0", "-frames:v", "1", out]);
  let ok = true;
  console.log("\nMP4 との比較（数字が大きいほど似ている。ふつう 35dB 以上）");
  // 45dB 以上は目で見て区別できない（圧縮のされ方の違いで数字が少し揺れる）。それより低いときは、0.5dB 以内を同じとみなす
  const SAME = 0.5, IDENTICAL = 45, alike = (a, b) => (a >= IDENTICAL && b >= IDENTICAL) || Math.abs(a - b) <= SAME;
  for (const [i, t] of times.entries()) {
    const n = frameNo[i], raw = {}, soft = {};
    for (const k of [n, n - 1, n + 1].filter((k) => k >= 0 && k < total)) {
      const out = k === n ? file(t, "mp4") : join(outDir, `_tmp_${k}.png`);
      await grab(k, out); raw[k] = await psnr(file(t), out);
      if (raw[n] < 35) soft[k] = await psnr(file(t), out, true);   // n 番目が低いときだけ、ぼかして比べ直す
      if (k !== n) rmSync(out);
    }
    // 35dB 未満でも、ぼかすと 35dB 以上なら細かい粒の違いだけ。そのときは前後のコマとの比べもぼかした値で行う
    const fine = raw[n] < 35 && soft[n] >= 35;
    const res = fine ? soft : raw;
    const others = Object.keys(res).map(Number).filter((k) => k !== n);
    const better = others.filter((k) => res[k] > res[n] && !alike(res[k], res[n]));   // n 番目よりはっきり近いコマ
    const tie = others.length && others.every((k) => alike(res[k], res[n]));          // 前後も同じ見た目（止まっている場面）
    const good = res[n] >= 30 && !better.length; ok &&= good;
    const msg = !good ? `← ずれ・違いの疑い（${better.length ? `いちばん近いのは ${better[0]}コマ目` : "似ている度合いが低い"}）`
      : tie ? "OK（見た目は一致。前後のコマも同じ見た目なので、時刻のずれは判定できません）" : "OK";
    const note = fine ? `（ぼかすと ${soft[n].toFixed(1)}dB：粒状ノイズや細かい粒の圧縮による違いで、ずれではありません）` : "";
    console.log(`  ${t.toFixed(2)}s（${n}コマ目）：${raw[n].toFixed(1)}dB${note} ${msg}`);
  }
  console.log(ok ? "すべて HTML と同じ見た目でした（MP4 のコマは mp4_*.png）" : "注意：HTML と違うコマがあります。mp4_*.png と t_*.png を見比べてください");
}
