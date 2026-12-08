// 作品で使うライブラリ（libs/ の中身）を、作品の assets/ にコピーする（Windows / Mac 共通）
// 使い方：node tools/add_lib.mjs <作品名> <ライブラリ名> [<ライブラリ名> …]
//         例：node tools/add_lib.mjs my_work shape_kit rough      （complete/ の作品は complete/<作品名>）
//         --update を付けると、作品に入っている古い版を libs/ の版で置き換える
// ライブラリ名：paper（Paper.js）・rough（Rough.js）・simplex（2次元・3次元のゆらぎ）・flubber（形から形へのモーフ）・
//             shape_kit（形と手描きの部品。paper も一緒に入る）
// - 作品は file:// で開くので、ライブラリは作品の中に置き、<script src="assets/…"> で読む（CDN・npm は使わない）
// - ライセンスの文書も一緒にコピーする
// - index.html は書き換えない。足す <script> の行と、まだ足していない行を表示する
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { root } from "./scene.mjs";

export const LIBS = {
  paper: { name: "Paper.js 0.17.0（MIT）", files: ["paper-core.min.js", "paper_LICENSE.txt"], script: "paper-core.min.js", needs: [] },
  rough: { name: "Rough.js 4.6.6（MIT）", files: ["rough.js", "rough_LICENSE.txt"], script: "rough.js", needs: [] },
  simplex: { name: "simplex-noise 4.0.3（MIT）", files: ["simplex_noise.js", "simplex_noise_LICENSE.txt"], script: "simplex_noise.js", needs: [] },
  flubber: { name: "flubber 0.4.2（MIT）", files: ["flubber.min.js", "flubber_LICENSE.txt"], script: "flubber.min.js", needs: [] },
  shape_kit: { name: "ShapeKit（テンプレートの部品）", files: ["shape_kit.js"], script: "shape_kit.js", needs: ["paper"] },
};
const ORDER = Object.keys(LIBS);   // 読み込む順（shape_kit は paper・rough の後）

// 頼まれたライブラリに、必要なものを足して読み込む順に並べる
export function resolveLibs(names) {
  const bad = names.filter((n) => !LIBS[n]);
  if (bad.length) throw new Error(`ライブラリ名が違います：${bad.join("、")}（使えるもの：${ORDER.join("・")}）`);
  const want = new Set();
  const add = (n) => { if (want.has(n)) return; LIBS[n].needs.forEach(add); want.add(n); };
  names.forEach(add);
  return ORDER.filter((n) => want.has(n));
}

export function addLibs(work, names, { base = root, update = false } = {}) {
  const dir = resolve(base, work);
  if (!existsSync(join(dir, "index.html"))) throw new Error(`「${work}」：作品フォルダ（index.html のあるフォルダ）が見つかりません`);
  const libs = resolveLibs(names), copied = [], same = [], scripts = [];
  for (const n of libs) {
    for (const f of LIBS[n].files) {
      const src = join(base, "libs", f), dst = join(dir, "assets", f);
      if (!existsSync(src)) throw new Error(`libs/${f} がありません（テンプレートを反映し直してください）`);
      const data = readFileSync(src);
      if (existsSync(dst)) {
        if (readFileSync(dst).equals(data)) { same.push(f); continue; }
        if (!update) throw new Error(`assets/${f} は libs/ と違う版です。作品の見た目が変わる可能性があるので止めました（置き換えるときは --update）`);
      }
      mkdirSync(join(dir, "assets"), { recursive: true }); writeFileSync(dst, data); copied.push(f);
    }
    scripts.push(`<script src="assets/${LIBS[n].script}"></script>`);
  }
  const html = readFileSync(join(dir, "index.html"), "utf8");
  return { libs, copied, same, scripts, missing: scripts.filter((s) => !html.includes(s)) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), plain = args.filter((a) => !a.startsWith("--"));
  if (plain.length < 2) { console.log("使い方：node tools/add_lib.mjs <作品名> <ライブラリ名…>（ライブラリ名：" + ORDER.join("・") + "）"); process.exit(1); }
  try {
    const r = addLibs(plain[0], plain.slice(1), { update: args.includes("--update") });
    console.log(`入れたライブラリ：${r.libs.map((n) => LIBS[n].name).join("、")}`);
    if (r.copied.length) console.log(`コピーした：${r.copied.map((f) => "assets/" + f).join("、")}`);
    if (r.same.length) console.log(`同じ版が入っていた：${r.same.map((f) => "assets/" + f).join("、")}`);
    console.log(`index.html で motion_kit.js の後に、この順で読み込む：\n  ${r.scripts.join("\n  ")}`);
    console.log(r.missing.length ? `まだ足していない行：\n  ${r.missing.join("\n  ")}` : "index.html にはすべて足してあります");
    console.log("作品の README の「素材」表に、ライブラリ名とライセンス（MIT）を書く");
  } catch (e) { console.error("エラー：" + e.message); process.exit(1); }
}
