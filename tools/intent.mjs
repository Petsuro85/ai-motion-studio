import { readVisual, startQuality, reviewVisual } from './visual.mjs';

// ブラウザ内だけで計測する。作品やプレイヤーに検査用コードを残さない。
function startProbe() {
  const restore = [], first = new Map(), issues = new Map();
  let frame = 0;
  const record = (method, value) => {
    if (issues.has(method)) return;
    const where = new Error().stack.split('\n').find(line => line.includes('index.html:') || line.includes('index.html?'));
    issues.set(method, { frame, method, value: String(value), where: where?.trim() });
  };
  const proto = CanvasRenderingContext2D.prototype;
  // Path2D に蓄積した座標は、fill/stroke 時には読み出せないため構築時に調べる。
  const methods = 'moveTo lineTo arc arcTo ellipse rect roundRect quadraticCurveTo bezierCurveTo fillRect strokeRect clearRect translate rotate scale transform setTransform drawImage fillText strokeText createLinearGradient createRadialGradient createConicGradient putImageData'.split(' ');
  // 省略できる引数の位置。undefined は省略と同じ意味で、正しく描ける（ほかの位置では NaN 扱いになり描画が欠ける）
  const optional = { arc: 5, ellipse: 7, fillText: 3, strokeText: 3, roundRect: 4 };
  for (const target of [proto, Path2D.prototype]) {
    for (const name of methods) {
      const original = target[name];
      if (!original) continue;
      target[name] = function (...args) {
        for (let i = 0; i < args.length; i++) {
          if (i === 0 && ['fillText','strokeText','drawImage','putImageData'].includes(name)) continue;
          const x = args[i];
          if (x === undefined && i === optional[name]) continue;
          if (x === undefined || (typeof x === 'number' && !Number.isFinite(x))) {
            record(name + ' 引数' + (i + 1), x);
          }
        }
        return original.apply(this, args);
      };
      restore.push(() => { target[name] = original; });
    }
  }
  for (const name of ['globalAlpha','lineWidth','shadowBlur','shadowOffsetX','shadowOffsetY','lineDashOffset']) {
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc?.configurable || !desc.set) continue;
    Object.defineProperty(proto, name, { ...desc, set(x) {
      if (!Number.isFinite(Number(x))) record(name, x);
      desc.set.call(this, x);
    } });
    restore.push(() => Object.defineProperty(proto, name, desc));
  }
  const previous = window.motionMark;
  window.motionMark = (id, active = true) => {
    if (active && !first.has(id)) first.set(id, frame);
  };
  window.__intentProbe = {
    scan(start, end, fps) {
      for (frame = start; frame < end; frame++) {
        try { window.__motion.renderAt(frame / fps); window.__quality?.(frame); }
        catch (err) { throw new Error(frame + 'コマ目の描画失敗 ' + err.message); }
      }
    },
    finish() {
      for (const reset of restore) reset();
      if (previous === undefined) delete window.motionMark;
      else window.motionMark = previous;
      delete window.__intentProbe;
      return { marks: [...first], issues: [...issues.values()] };
    }
  };
}

// 効果音を含む最終音と、SoundKit に渡された曲・楽譜だけの音を別々に測る。
async function onset(musicOnly) {
  const sr = 48000, m = window.__motion;
  const make = () => new OfflineAudioContext(2, Math.ceil(sr * m.duration), sr);
  const ac = make();
  if (musicOnly) {
    const kit = window.SoundKit, original = kit?.fromScene;
    if (!original) throw new Error('musicStart は SoundKit.fromScene が必要です');
    const dry = make();
    try {
      kit.fromScene = (context, t0, audio, sounds) => {
        if (audio) original(ac, t0, { ...audio, cues: [] }, sounds);
        return original(context, t0, audio, sounds);
      };
      m.buildAudio?.(dry, 0);
    } finally { kit.fromScene = original; }
  } else m.buildAudio?.(ac, 0);
  const buffer = await ac.startRendering();
  const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
  for (let i = 0; i < l.length; i++) {
    if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) throw new Error('音声に異常な値があります');
    if (Math.max(Math.abs(l[i]), Math.abs(r[i])) >= 0.001) return i / sr;
  }
  return null;
}

export async function checkIntent({ page, info, scene, dir, plain = false, strict = false }) {
  const { fps, dur } = info, total = Math.round(fps * dur);
  const intent = scene?.intent || [];
  const rows = readVisual(dir, { width: info.w, height: info.h, fps, duration: dur });
  if (!plain) await page.evaluate(startQuality, info.canvasId, fps, total);
  let result;
  await page.evaluate(startProbe);
  try {
    for (let i = 0; i < total; i += 60) {
      await page.evaluate((a, b, rate) => window.__intentProbe.scan(a, b, rate), i, Math.min(i + 60, total), fps);
    }
  } finally { result = await page.evaluate(() => window.__intentProbe.finish()); }
  const marks = new Map(result.marks);
  const errors = result.issues.map(({ frame, method, value, where }) =>
    `描画異常 ${(frame / fps).toFixed(3)}秒（${frame}コマ目） ${method} = ${value} ${where || ''}`);
  const audio = new Map();
  for (const { kind, id, at, toleranceFrames = 1 } of intent) {
    if (kind !== 'mark' && !audio.has(kind)) audio.set(kind, await page.evaluate(onset, kind === 'musicStart'));
    const actual = kind === 'mark' ? marks.get(id) / fps : audio.get(kind);
    const name = kind === 'mark' ? id : kind === 'musicStart' ? '曲の開始' : '最初の音';
    const found = Number.isFinite(actual);
    const diff = actual - at;
    const detail = found ? `実測 ${actual.toFixed(3)}秒（差 ${diff.toFixed(3)}秒）` : '未検出';
    const line = `${name} 予定 ${at}秒、${detail}、許容 ±${toleranceFrames}コマ`;
    if (!found || Math.abs(diff) * fps > toleranceFrames + 1e-7) errors.push(line);
    else console.log('一致 ' + line);
  }
  if (!intent.length) console.log('演出時刻は未検証（scene.intent 未設定）');
  if (plain) console.log('通常のブラウザ条件では画素検査を省略。通常の snapshot または check で確認してください');
  else {
    if (strict && !rows.length) errors.push('visual.json に見せ場を1件以上指定してください');
    const samples = await page.evaluate(() => window.__quality(-1));
    await reviewVisual({ page, dir, info, rows, samples, errors });
  }
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`Canvas 2D の描画検査 ${total}コマ、演出時刻 ${intent.length}件 OK`);
}
