import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVisual } from './visual.mjs';
import { checkSchema } from './schema.mjs';
import { createRequire } from 'node:module';
import { checkTextPaths, staleTextPaths } from './text_paths.mjs';
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 音の設定の、スキーマでは書けない確認（秒が動画の長さに収まるか・ファイル名が files にあるか）
export function checkAudio(a, duration) {
  const errors = [], files = new Set(a.files || []), list = a.music ? [].concat(a.music) : [];
  if (a.score) {
    try {
      createRequire(import.meta.url)('../kits/sound_kit.js');
      const score = globalThis.SoundKit.scorePlan(a.score);
      if (score.to > duration + 1e-9) errors.push('scene.audio.score.to：楽譜が動画の長さを超えています');
    } catch (e) { errors.push('scene.audio.score：' + e.message); }
  }
  list.forEach((m, i) => {
    const at = list.length > 1 || Array.isArray(a.music) ? `scene.audio.music[${i}]` : 'scene.audio.music';
    if (!m.style === !m.file) errors.push(`${at}：style（自動で作る曲）か file（用意した曲）のどちらか1つを書いてください`);
    if (m.type && !m.style) errors.push(`${at}.type：曲の型は style（自動で作る曲）と一緒に書いてください（用意した曲には使えません）`);
    if (m.style && !(m.to > (m.from ?? 0))) errors.push(`${at}.to：曲を終える秒を from より後にしてください`);
    else if (m.style) {   // 曲の設計図を実際に作り、短すぎる曲・読めない和音などをここで止める
      try {
        createRequire(import.meta.url)('../kits/sound_kit.js');
        const P = globalThis.SoundKit.plan(m);
        if (P.endAt > m.to + 1e-6) errors.push(`${at}：曲の終わり（${P.endAt.toFixed(2)}秒）が to を超えます`);
      } catch (e) { errors.push(`${at}：${e.message}`); }
    }
    if (m.to > duration + 1e-9) errors.push(`${at}.to：動画の長さ（${duration}秒）以内にしてください`);
    if ((m.from ?? 0) >= duration) errors.push(`${at}.from：動画の長さ（${duration}秒）より前にしてください`);
    if (m.file && !files.has(m.file)) errors.push(`${at}.file：「${m.file}」を scene.audio.files にも書いてください`);
    for (const k of ['hits', 'sections']) for (const x of m[k] || []) { const t = typeof x === 'number' ? x : x.at; if (t > duration) errors.push(`${at}.${k}：${t}秒は動画の長さ（${duration}秒）を超えています`); }
  });
  (a.cues || []).forEach((c, i) => {
    if (!c.sfx === !c.file) errors.push(`scene.audio.cues[${i}]：sfx（効果音の名前）か file（用意した音）のどちらか1つを書いてください`);
    if (c.t > duration) errors.push(`scene.audio.cues[${i}].t：${c.t}秒は動画の長さ（${duration}秒）を超えています`);
    if (c.file && !files.has(c.file)) errors.push(`scene.audio.cues[${i}].file：「${c.file}」を scene.audio.files にも書いてください`);
  });
  return errors;
}

// textPaths：false のときは文字のパスが古いかを確かめない（validate.mjs が作り直す前に呼ぶとき）
export function prepareScene(dir, { textPaths = true } = {}) {
  const file = join(dir, 'scene.json');
  if (!existsSync(file)) return; // 従来の作品もそのまま開ける
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); }
  catch { throw new Error('scene.json：JSONの書き方が正しくありません。引用符・カンマ・括弧を確認してください'); }
  const schema = JSON.parse(readFileSync(join(root, 'scene.schema.json'), 'utf8'));
  const errors = checkSchema(data, schema, 'scene');
  if (!errors.length) {
    const frames = data.duration * data.fps;
    if (Math.abs(frames - Math.round(frames)) >= 1e-6) errors.push('scene.duration：尺×コマ数が整数になる秒数にしてください');
    if (!data.fonts[data.style.fontFamily]?.includes(data.style.fontWeight)) errors.push('scene.style.fontWeight：指定の書体と太さをfontsにも登録してください');
    readVisual(dir, data);
    const seen = new Set();
    for (const [i, item] of (data.intent || []).entries()) {
      const label = 'scene.intent[' + i + ']';
      if ((item.kind === 'mark') !== (item.id !== undefined)) errors.push(label + '：mark のときだけ id を必ず指定してください');
      if (item.at >= data.duration) errors.push(label + '：予定秒は動画の終わりより前にしてください');
      const key = item.kind + ':' + (item.id ?? '');
      if (seen.has(key)) errors.push(label + '：同じ検査が重複しています');
      seen.add(key);
    }
    if (data.audio) errors.push(...checkAudio(data.audio, data.duration));
    if (data.audio?.score) {
      const kit = join(dir, 'sound_kit.js');
      if (!existsSync(kit) || !readFileSync(kit,'utf8').includes('function scorePlan('))
        errors.push('scene.audio.score：この作品は自由作曲に未対応です。docs/sound.md の旧作品の移行手順を確認してください');
    }
    for (const [k, v] of Object.entries(data.timeline || {})) for (const s of [].concat(v)) if (s > data.duration) errors.push(`scene.timeline.${k}：${s}秒は動画の長さ（${data.duration}秒）を超えています`);
    if (data.textPaths) errors.push(...checkTextPaths(data));
  }
  if (!errors.length && textPaths) { const stale = staleTextPaths(dir, data); if (stale) errors.push(stale); }
  if (errors.length) throw new Error(errors.join('\n'));
  const output = `// scene.jsonから自動生成。直接編集しない。\nwindow.SCENE = ${JSON.stringify(data)};\n`;
  const target = join(dir, 'scene_data.js');
  if (!existsSync(target) || readFileSync(target, 'utf8') !== output) writeFileSync(target, output);
  return data;
}
