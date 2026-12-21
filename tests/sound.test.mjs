import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { root, checkAudio } from '../tools/scene.mjs';
import { checkSchema } from '../tools/schema.mjs';
createRequire(import.meta.url)('../kits/sound_kit.js');
const { SoundKit } = globalThis;
const schema = JSON.parse(readFileSync(join(root, 'scene.schema.json'), 'utf8'));
const base = JSON.parse(readFileSync(join(root, '_project_template/scene.json'), 'utf8'));

test('曲のスタイルと効果音の一覧が scene.schema.json の選択肢と一致する', () => {
  assert.deepEqual(schema.$defs.music.properties.style.enum, Object.keys(SoundKit.styles));
  for (const k of Object.keys(SoundKit.sfx)) assert.ok(schema.$defs.cue.properties.sfx.enum.includes(k), k);
});

test('hits が拍に乗るテンポをスタイルの範囲から選ぶ', () => {
  const P = SoundKit.plan({ style: 'corporate', from: 0, to: 20, hits: [3.2, 8.6] });
  const [lo, hi] = SoundKit._STYLES.corporate.range;
  assert.ok(P.bpm >= lo && P.bpm <= hi);
  for (const h of P.hits) assert.ok(Math.abs(h.off) < 0.03, `${h.hit}秒のずれ ${h.off}`);
  assert.ok(Math.abs(P.nearestBeat(3.2) - 3.2) < 0.03);
});

test('場面は小節の頭にそろい、元気さを秒から引ける', () => {
  const P = SoundKit.plan({ style: 'pop', from: 1, to: 21, bpm: 120, sections: [{ at: 1, energy: 1 }, { at: 5.1, energy: 3 }] });
  assert.equal(P.bar, 2);
  assert.equal(P.sections[1].at, 5);
  assert.equal(P.energyAt(4.9), 1);
  assert.equal(P.energyAt(5.0), 3);
  assert.ok(P.endAt <= 21 + 1e-9);
  assert.equal(P.beatPhase(1.25).phase, 0.5);
});

test('和音は調に沿い、前の和音から近い並びを選ぶ', () => {
  const P = SoundKit.plan({ style: 'corporate', key: 'C', from: 0, to: 16, bpm: 120, progression: ['I', 'V', 'vi', 'IVmaj7'] });
  const pcs = (c) => c.notes.map((m) => m % 12).sort((a, b) => a - b);
  assert.deepEqual(pcs(P.chords[0]), [0, 4, 7]);
  assert.deepEqual(pcs(P.chords[1]), [2, 7, 11]);
  assert.deepEqual(pcs(P.chords[2]), [0, 4, 9]);
  assert.deepEqual(pcs(P.chords[3]), [0, 4, 5, 9]);
  const move = P.chords[0].notes.reduce((a, n, i) => a + Math.abs(n - P.chords[1].notes[i]), 0);
  assert.ok(move <= 6, `動きが大きすぎる：${move}`);
});

test('短調・借用和音・音名を読める', () => {
  const pcs = (c) => c.notes.map((m) => m % 12).sort((a, b) => a - b);
  // 短調のローマ数字は、その調の音階（自然短音階）が基準：Am の VII＝G
  const P = SoundKit.plan({ style: 'house', key: 'Am', from: 0, to: 8, bpm: 120, progression: ['i', 'VII', 'VI'] });
  assert.deepEqual(pcs(P.chords[0]), [0, 4, 9]);
  assert.deepEqual(pcs(P.chords[1]), [2, 7, 11]);
  // 長調の bVII（借用和音）：C の bVII＝Bb
  const Q = SoundKit.plan({ style: 'pop', key: 'C', from: 0, to: 4, bpm: 120, progression: ['bVII'] });
  assert.deepEqual(pcs(Q.chords[0]), [2, 5, 10]);
  assert.equal(SoundKit.noteToMidi('C4'), 60);
  assert.equal(SoundKit.noteToMidi('F#3'), 54);
  assert.throws(() => SoundKit.plan({ style: 'jazz', to: 4 }), /スタイル「jazz」/);
  assert.throws(() => SoundKit.plan({ style: 'pop', to: 4, progression: ['X'] }), /和音が読めません/);
});

test('scene.json の audio：正しい書き方は通り、誤りは日本語で止める', () => {
  const ok = { ...base, duration: 12, audio: { music: { style: 'lofi', from: 0, to: 9, end: 'fade' }, cues: [{ t: 1, sfx: 'whoosh', dir: 'lr' }, { t: 2, sfx: 'type', count: 8 }] } };
  assert.deepEqual(checkSchema(ok, schema, 'scene'), []);
  assert.deepEqual(checkAudio(ok.audio, 12), []);
  const bad = [
    [{ music: { style: 'pop', from: 0, to: 20 } }, /動画の長さ/],
    [{ music: { style: 'pop', file: 'bgm', to: 5 } }, /どちらか1つ/],
    [{ music: { file: 'bgm', to: 5 } }, /files にも書いて/],
    [{ cues: [{ t: 13, sfx: 'pop' }] }, /超えています/],
    [{ cues: [{ t: 1 }] }, /どちらか1つ/],
    [{ music: { style: 'pop', bpm: 120, from: 0, to: 1, end: 'ring' } }, /曲が短すぎます/],
  ];
  for (const [a, re] of bad) assert.match(checkAudio(a, 12).join('\n'), re);
  assert.match(checkSchema({ ...base, audio: { cues: [{ t: 1, sfx: 'boom' }] } }, schema, 'scene').join(), /から選んでください/);
});

test('1小節に満たない曲は止め、ring の終わりは to を超えない', () => {
  assert.throws(() => SoundKit.plan({ style: 'pop', bpm: 120, from: 0, to: 1, end: 'ring' }), /曲が短すぎます/);
  for (const to of [2, 3.9, 7.5, 21]) assert.ok(SoundKit.plan({ style: 'pop', bpm: 120, from: 0, to, end: 'ring' }).endAt <= to + 1e-9);
});

// ---------------------------------------------------------------- 曲の型（type："a"・"b"・"c"）
const TYPE_IDS = ['a', 'b', 'c'];
const eachType = (fn) => { for (const s of Object.keys(SoundKit.styles)) for (const t of TYPE_IDS) fn(s, t, SoundKit._TYPES[s][t]); };

test('型を指定しない曲は、型を足す前と同じ設計図になる（今ある作品の音を変えない）', () => {
  // 型を足す前の sound_kit.js で作った 12 スタイルのテンポ・調・和音の並びの指紋
  const fp = Object.keys(SoundKit.styles).map((s) => { const P = SoundKit.plan({ style: s, from: 0, to: 40, end: 'ring' }); return `${s}:${P.bpm}:${P.key}:${P.chords.map((c) => c.notes.join('.')).join('/')}`; }).join('|');
  let h = 2166136261; for (const c of fp) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  assert.equal(h >>> 0, 3716693095);
});

test('どのスタイルにも型が3つあり、一覧・scene.schema.json・較正表がそろう', () => {
  assert.deepEqual(schema.$defs.music.properties.type.enum, TYPE_IDS);
  const inst = Object.keys(SoundKit._CAL.inst), drum = Object.keys(SoundKit._CAL.drum);
  eachType((s, t, ty) => {
    const id = `${s}.${t}`;
    assert.ok(ty, id);
    assert.equal(SoundKit.styles[s].types[t].name, ty.name);
    assert.ok(ty.name && ty.summary && ty.bpm && ty.key && ty.prog.length, `${id}：名前・説明・テンポ・調・進行`);
    assert.ok(['close', 'open', 'spread'].includes(ty.voicing), `${id}：voicing`);
    assert.equal(typeof SoundKit._CAL.type[id], 'number', `${id}：音量の較正値がない（測り直す）`);
    for (const p of Object.keys(SoundKit._CAL.mixType[id] || {})) assert.ok(ty.parts[p], `${id}：較正表のパート ${p} が型にない`);
    for (const [name, pt] of Object.entries(ty.parts)) {
      if (pt.drum) assert.ok(drum.includes(pt.drum), `${id}.${name}：打楽器 ${pt.drum}`);
      else assert.ok(inst.includes(pt.inst), `${id}.${name}：楽器 ${pt.inst}`);
      for (const p of pt.pat ? (typeof pt.pat === 'string' ? [pt.pat] : Object.values(pt.pat)) : []) assert.equal(p.length, 16, `${id}.${name}：パターンは16文字`);
    }
  });
});

test('型を指定すると、型のテンポ・調・和音で曲を作る', () => {
  const P = SoundKit.plan({ style: 'future', type: 'b', from: 0, to: 20 });
  assert.equal(P.typeId, 'future.b');
  assert.equal(P.bpm, SoundKit._TYPES.future.b.bpm);
  assert.equal(P.key, 'Fm');
  // Fm9（F・Ab・Eb・G。5度は省く）
  assert.deepEqual([...new Set(P.chords[0].notes.map((m) => m % 12))].sort((a, b) => a - b), [3, 5, 7, 8]);
  // 調・テンポは上書きできる。hits は型のテンポの近くで合わせる
  const Q = SoundKit.plan({ style: 'corporate', type: 'a', key: 'A', from: 0, to: 20, hits: [3.1, 7.3] });
  assert.equal(Q.key, 'A');
  assert.ok(Math.abs(Q.bpm - SoundKit._TYPES.corporate.a.bpm) <= 8);
  assert.match(Q.summary(), /corporate\.a/);
  assert.throws(() => SoundKit.plan({ style: 'pop', type: 'z', to: 8 }), /曲の型「z」/);
});

test('型の和音は、低い所で詰まらず、半音でぶつからない', () => {
  eachType((s, t) => {
    const P = SoundKit.plan({ style: s, type: t, from: 0, to: 60, end: 'ring' });
    for (const c of P.chords) {
      const v = c.notes, at = `${s}.${t} ${c.sym} [${v.join(',')}]`;
      assert.ok(v[0] >= 48 && v[v.length - 1] <= 84, `${at}：音域`);
      for (let i = 1; i < v.length; i++) {
        const d = v[i] - v[i - 1];
        assert.ok(d !== 1, `${at}：隣り合う音が半音`);
        assert.ok(!(d <= 2 && v[i - 1] < 60), `${at}：低い所の2度`);
      }
    }
  });
});

test('scene.json の audio：型は style と一緒にだけ書ける', () => {
  const ok = { ...base, duration: 12, audio: { music: { style: 'house', type: 'c', from: 0, to: 10, end: 'fade' } } };
  assert.deepEqual(checkSchema(ok, schema, 'scene'), []);
  assert.deepEqual(checkAudio(ok.audio, 12), []);
  assert.match(checkAudio({ files: ['bgm'], music: { file: 'bgm', type: 'a', to: 5 } }, 12).join('\n'), /style（自動で作る曲）と一緒に/);
  assert.match(checkSchema({ ...base, audio: { music: { style: 'pop', type: 'd', from: 0, to: 5 } } }, schema, 'scene').join(), /から選んでください/);
});

test('途中から無音を指定しても冒頭の演奏を消さない', () => {
  const p = SoundKit.plan({style:'corporate', bpm:120, to:8, end:'cut', sections:[{at:6,energy:-1}]});
  assert.equal(p.energyAt(0), 2);
  assert.equal(p.energyAt(6), -1);
  assert.ok(p.kicks().every(t => t < 6));
  assert.ok(p.kicks().length);
});

const score = {
  from:1, to:5, bpm:120, meter:3,
  tracks:[
    { instrument:'ep', events:[{beat:3,length:1,notes:['C4','G4']}] },
    { instrument:'kick', events:[{at:1.12,length:0.5}] }
  ]
};
test('自由作曲：3拍子の小節と秒指定を同じ時間軸に並べる', () => {
  assert.deepEqual(checkSchema({...base,audio:{score}},schema),[]);
  assert.deepEqual(checkAudio({score},5),[]);
  const p = SoundKit.scorePlan(score);
  assert.equal(p.barAt(1),2.5);
  assert.equal(p.beatAt(3),p.barAt(1));
  assert.deepEqual(p.beatPhase(2.75),{n:3,phase:0.5});
  assert.deepEqual(p.events.map(e=>e.at),[1.12,2.5]);
  assert.equal(p.events[1].duration,0.5);
  assert.deepEqual(p.events[1].notes,['C4','G4']);
});
test('楽譜の誤りを制作前に止める', () => {
  const event = score.tracks[0].events[0];
  for (const [instrument, changes, message] of [
    ['ep',{at:2},/片方/], ['ep',{beat:8},/収め/], ['ep',{length:6},/収め/],
    ['ep',{notes:['C9#']},/音名/], ['ep',{notes:undefined},/必要/],
    ['kick',{},/打楽器/], ['toString',{},/楽器/]
  ]) {
    const tracks = [{instrument,events:[{...event,...changes}]}];
    assert.match(checkAudio({score:{...score,tracks}},5).join(),message);
  }
  assert.match(checkAudio({score},4).join(),/動画の長さ/);
  for (const patch of [{bpm:0},{tracks:[]},{meter:1.5}])
    assert.ok(checkSchema({...base,audio:{score:{...score,...patch}}},schema).length);
});
