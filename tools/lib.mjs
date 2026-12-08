// export.mjs と snapshot.mjs が共通で使う部品（Chrome・ffmpeg を探す、作品の index.html を開く）
import { spawn, execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { prepareScene } from "./scene.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// 止めるときの後片付け（作りかけのファイルを消す・Chrome を閉じる）。onFail で足せる
const cleanups = [];
export const onFail = (fn) => cleanups.push(fn);
export function fail(msg) {
  console.error("エラー：" + msg);
  for (const fn of cleanups.splice(0).reverse()) { try { fn(); } catch {} }
  process.exit(1);
}

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  // OS ごとの探し方は、その OS のときだけ動かす（Linux 用のコマンドが Windows でエラー表示を出さないように）
  const env = process.env, list = ({
    win32: () => [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean).flatMap((b) => [
      join(b, "Google/Chrome/Application/chrome.exe"), join(b, "Microsoft/Edge/Application/msedge.exe")]),
    darwin: () => ["/Applications", join(homedir(), "Applications")].flatMap((b) => [
      join(b, "Google Chrome.app/Contents/MacOS/Google Chrome"), join(b, "Microsoft Edge.app/Contents/MacOS/Microsoft Edge")]),
    linux: () => ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"].map((c) => { try { return execSync(`command -v ${c}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } }),
  }[process.platform] || (() => []))();
  return list.find((p) => p && existsSync(p)) || fail("Chrome または Edge が見つかりません。インストールするか、環境変数 CHROME_PATH に場所を入れてください");
}

export function findFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try { const p = createRequire(import.meta.url)("ffmpeg-static"); if (p && existsSync(p)) return p; } catch {}
  return "ffmpeg";
}

// コマンドを動かし、終わったら stderr の文字を返す。
// feed に関数を渡すと、feed(p, write) の write(データ) で stdin に送れる。feed が失敗したらコマンドを止め、
// コマンドが先に止まったら feed 側の write が失敗する（どちらの失敗も、この Promise の失敗として返る）
export const run = (bin, a, feed) => new Promise((ok, ng) => {
  const p = spawn(bin, a, { stdio: [feed ? "pipe" : "ignore", "ignore", "pipe"] }); let err = "", feedErr = null, closed = false;
  p.stderr.on("data", (d) => (err += d)); p.on("error", ng);
  p.on("close", (c) => { closed = true; feedErr ? ng(feedErr) : c ? ng(new Error(err.trim() || `${bin} が止まりました（終了コード ${c}）`)) : ok(err); });
  if (!feed) return;
  p.stdin.on("error", () => {});   // コマンドが先に止まったときの書き込みエラーは、close の側で扱う
  const write = (buf) => new Promise((done, bad) => {
    if (closed) return bad(new Error(err.trim() || `${bin} が途中で止まりました`));
    if (p.stdin.write(buf)) return done();
    const onDrain = () => { p.off("close", onClose); done(); };
    const onClose = () => { p.stdin.off("drain", onDrain); bad(new Error(err.trim() || `${bin} が途中で止まりました`)); };
    p.stdin.once("drain", onDrain); p.once("close", onClose);
  });
  Promise.resolve().then(() => feed(p, write)).then(() => p.stdin.end(), (e) => { feedErr = e; p.kill(); });
});

// 作品フォルダ名を受け取り、ヘッドレスの Chrome で index.html を開いて、読み込みと書体を確かめる
// plain：ダブルクリックで開いた Chrome と同じ条件（file:// の読み取りの許可を足さない）で開く
// 返す page では window.__frame(t) で1コマ描ける（scene.json の motionBlur があればブラーをかけたコマ。なければ renderAt と同じ）
export async function openWork(name, { plain = false } = {}) {
  if (!name) fail("作品フォルダ名を指定してください（例：company_intro）");
  const dir = resolve(ROOT, name), html = join(dir, "index.html");
  if (!existsSync(html)) fail(`index.html が見つかりません：${html}`);
  let scene;
  try { scene = prepareScene(dir); } catch (e) { fail(e.message); }
  let puppeteer;
  try { puppeteer = (await import("puppeteer-core")).default; } catch { fail("道具が入っていません。motion_graphics_template フォルダで npm install を実行してください"); }
  const exe = findChrome();
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: exe, headless: true,
      args: ["--hide-scrollbars", "--force-color-profile=srgb", ...(plain ? [] : ["--allow-file-access-from-files"]), "--autoplay-policy=no-user-gesture-required", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : [])],
    });
  } catch (e) { fail(`Chrome（${exe}）を起動できませんでした。もう一度実行してください（続くときは、開いている Chrome・Edge を閉じてから）：` + e.message.split("\n")[0]); }
  onFail(() => browser.process()?.kill());
  const { page, info } = await openPage(browser, dir, scene, { plain });
  return { browser, page, info, dir, scene };
}

// 開いた Chrome に、作品のページをもう1枚開く（書き出しを分けて進めるときにも使う）。読み込み・書体を確かめ、__frame を用意する
// plain のときはモーションブラーを用意しない（ブラーは画素を読むので、ダブルクリックと同じ条件では画像入りの作品で失敗する）
export async function openPage(browser, dir, scene, { plain = false } = {}) {
  let step = "ページを開く";
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => fail("HTML のエラー：" + e.message));
    await page.goto(pathToFileURL(join(dir, "index.html")).href + "?t=0", { waitUntil: "load" });
    step = "読み込み";
    await page.evaluate(() => window.__motion.ready);
    step = "作品の設定を読む";
    const info = await page.evaluate(() => {
      const m = window.__motion, c = document.querySelector("canvas");
      const missing = (m.fonts || []).filter((f) => ![...document.fonts].some((x) => x.family.replace(/["']/g, "") === f && x.status === "loaded"));
      return { dur: m.duration, fps: m.fps || 30, w: c.width, h: c.height, fontsMissing: missing, missing: m.missing || [], canvasId: c.id };
    });
    if (info.fontsMissing.length) fail("フォントが読み込めていません：" + info.fontsMissing.join(", ") + "（fonts/ の読み込みを確かめてください）");
    await page.setViewport({ width: info.w, height: info.h });
    step = "コマの描き方の準備";
    info.motionBlur = scene?.motionBlur && !plain ? { samples: 8, shutter: 0.5, ...scene.motionBlur } : null;
    await page.evaluate(installFrame, info.canvasId, info.fps, info.dur, info.motionBlur);
    return { page, info };
  } catch (e) { fail(`${step}に失敗しました：` + e.message.split("\n")[0]); }
}

// ページの中で動く：window.__frame(t) を用意する。モーションブラーは、コマの前後（shutter：1コマのうちシャッターが開いている割合）を
// samples 回描いて平均する。平均は小数で足し合わせてから作品のキャンバスに戻すので、8bit の丸めの誤差がたまらない
function installFrame(id, fps, dur, mb) {
  const m = window.__motion;
  if (!mb) { window.__frame = (t) => m.renderAt(t); return; }
  const cv = document.getElementById(id), c = cv.getContext("2d"), W = cv.width, H = cv.height;
  const acc = new Float32Array(W * H * 4), out = new ImageData(W, H);
  // Chrome は画素を何度か読むと、そのキャンバスを途中で GPU から CPU の描き方に切り替え、縁のなめらかさが少し変わる。
  // 最初のコマから同じ描き方になるよう、先に何度か読んで切り替えを済ませておく（同じ t は必ず同じコマにするため）
  for (let i = 0; i < 20; i++) { m.renderAt(0); c.getImageData(0, 0, W, H); }
  window.__frame = (t) => {
    acc.fill(0);
    for (let i = 0; i < mb.samples; i++) {
      const ts = t + ((i + 0.5) / mb.samples - 0.5) * (mb.shutter / fps);
      m.renderAt(Math.min(Math.max(ts, 0), dur));
      const d = c.getImageData(0, 0, W, H).data;
      for (let k = 0; k < d.length; k++) acc[k] += d[k];
    }
    const o = out.data, n = mb.samples;
    for (let k = 0; k < o.length; k++) o[k] = acc[k] / n;   // Uint8ClampedArray は代入のときに四捨五入する
    c.putImageData(out, 0, 0);
  };
}
