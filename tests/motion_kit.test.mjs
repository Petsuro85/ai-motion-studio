// 動きの部品（正本 kits/motion_kit.js）の値を確かめる（ひな形の写しが正本と同じかは kits.test.mjs）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../kits/motion_kit.js');
const M = globalThis.MotionKit;
const near = (a, b, e = 1e-6, msg) => assert.ok(Math.abs(a - b) <= e, msg || `${a} ≒ ${b}`);

test('イージングはすべて 0→0・1→1、範囲外は切り詰め', () => {
  for (const [name, f] of Object.entries(M.ease)) {
    if (typeof f !== 'function' || ['bezier', 'back', 'steps', 'reverse'].includes(name)) continue;
    near(f(0), 0, 1e-9, `${name}(0)`); near(f(1), 1, 1e-9, `${name}(1)`);
    assert.equal(f(-1), 0, `${name}(-1)`); assert.equal(f(2), 1, `${name}(2)`);
    for (let x = 0; x <= 1; x += 0.01) assert.ok(Number.isFinite(f(x)), `${name}(${x})`);
  }
  near(M.ease.inOutCubic(0.5), 0.5); near(M.ease.smooth(0.25), 0.15625);
  assert.ok(M.ease.outBack(0.7) > 1, 'outBack は行き過ぎる');
  assert.ok(M.ease.back(3)(0.7) > M.ease.outBack(0.7), 'back(s) は s が大きいほど行き過ぎる');
  assert.equal(M.ease.steps(4)(0.6), 0.5);
  near(M.ease.reverse(M.ease.inCubic)(0.3), M.ease.outCubic(0.3));
});

test('bezier は CSS の ease・linear と同じ', () => {
  const lin = M.bezier(0, 0, 1, 1), css = M.bezier(0.25, 0.1, 0.25, 1);
  for (let x = 0; x <= 1; x += 0.05) near(lin(x), x, 1e-5);
  near(css(0.5), 0.8024033877399112, 1e-4);   // ブラウザの ease の 50% 地点
  assert.throws(() => M.bezier(-0.1, 0, 1, 1));
});

test('seg・lerp・remap・interp', () => {
  assert.equal(M.seg(1.5, 1, 2), 0.5); assert.equal(M.seg(0, 1, 2), 0); assert.equal(M.seg(3, 1, 2), 1);
  assert.equal(M.seg(1, 1, 1), 1); assert.equal(M.seg(0.9, 1, 1), 0);
  assert.equal(M.remap(5, 0, 10, 100, 200), 150);
  assert.equal(M.interp(1.5, [0, 1, 2], [0, 100, 40]), 70);
  assert.equal(M.interp(-1, [0, 1, 2], [0, 100, 40]), 0); assert.equal(M.interp(9, [0, 1, 2], [0, 100, 40]), 40);
  assert.deepEqual(M.interp(0.5, [0, 1], [[0, 10], [10, 30]]), [5, 20]);
  near(M.interp(0.5, [0, 1, 2], [0, 1, 2], { ease: [M.ease.inCubic, M.ease.linear] }), 0.125);
  assert.throws(() => M.interp(0, [0, 0], [1, 2])); assert.throws(() => M.interp(0, [0, 1], [1]));
});

test('spring：始まり・止まり・行き過ぎ・名前', () => {
  assert.equal(M.spring(0), 0); assert.equal(M.spring(-1, 'bouncy'), 0);
  for (const name of Object.keys(M.springs)) {
    near(M.spring(10, name), 1, 1e-3, `${name} は止まる`);
    const T = M.springTime(name);
    assert.ok(T > 0.05 && T < 6, `${name} の止まるまでの秒 ${T}`);
    for (let t = T + 0.01; t < T + 2; t += 0.05) assert.ok(Math.abs(1 - M.spring(t, name)) < 0.005, `${name} は ${T}秒後に止まっている`);
  }
  let peak = 0; for (let t = 0; t < 2; t += 0.01) peak = Math.max(peak, M.spring(t, 'bouncy'));
  assert.ok(peak > 1.2, 'bouncy は大きく行き過ぎる');
  peak = 0; for (let t = 0; t < 5; t += 0.01) peak = Math.max(peak, M.spring(t, { stiffness: 100, damping: 40 }));
  assert.ok(peak <= 1 + 1e-9, '減衰が強いばねは行き過ぎない');
  near(M.spring(0.3, { stiffness: 100, damping: 20 }), 1 - Math.exp(-3) * (1 + 3), 1e-9);   // ちょうど臨界減衰
  assert.equal(M.spring(5, { from: 10, to: 20, stiffness: 300, damping: 30 }).toFixed(3), '20.000');
  assert.throws(() => M.spring(1, 'nope')); assert.throws(() => M.spring(1, { stiffness: 0 }));
});

test('win・stagger・hit・cycle', () => {
  assert.equal(M.win(0, 1, 3), 0); assert.equal(M.win(2, 1, 3), 1); assert.equal(M.win(3, 1, 3), 0);
  near(M.win(1.15, 1, 3), 0.5); assert.equal(M.win(1, 1, 3, 0, 0), 1); assert.equal(M.win(3, 1, 3, 0, 0), 0);
  near(M.stagger(1.25, 2, 1, 0.5, 0.1), 0.1);
  assert.equal(M.hit(0.9, [1, 2]), 0); assert.equal(M.hit(1, [1, 2]), 1); assert.equal(M.hit(1.5, [1, 2]), 0);
  assert.ok(M.hit(2.1, [1, 2]) > 0.2);
  near(M.cycle(2.5, 1), 0.5); near(M.cycle(-0.25, 1), 0.75);
});

test('scenes：場面の中の秒と切り替え', () => {
  const S = M.scenes([0, 4, 8], 10);
  assert.deepEqual(S.at(5), { i: 1, start: 4, end: 8, dur: 4, local: 1, p: 0.25 });
  assert.equal(S.at(10).i, 2); assert.equal(S.at(-1).i, 0);
  assert.equal(S.cut(3.7, 1), 0); assert.equal(S.cut(4, 1), 0.5); assert.equal(S.cut(4.3, 1), 1);
  assert.equal(S.list.length, 3);
  assert.throws(() => M.scenes([0, 4], 4)); assert.throws(() => S.cut(4, 0));
  assert.equal(S.cut(4, 1, 0.6, 'start'), 0); near(S.cut(4.3, 1, 0.6, 'start'), 0.5);
  near(S.cut(3.7, 1, 0.6, 'end'), 0.5); assert.equal(S.cut(4, 1, 0.6, 'end'), 1);
  assert.throws(() => S.cut(4, 1, 0.6, 'middle'), /align/);
});

test('scenes.render：切り替えの外はその場面だけを描き、場面から見た秒を渡す', () => {
  const S = M.scenes([0, 4, 8], 10), log = [];
  const ctx = { save() {}, restore() {} };
  const draws = [0, 1, 2].map((n) => (c, s) => log.push([n, c === ctx, +s.local.toFixed(3), s.i]));
  for (const t of [0, 3.69, 4.31, 7.5, 9.9]) S.render(ctx, t, draws, ['fade', null]);
  assert.deepEqual(log, [[0, true, 0, 0], [0, true, 3.69, 0], [1, true, 0.31, 1], [1, true, 3.5, 1], [2, true, 1.9, 2]]);
  log.length = 0; S.render(ctx, 8.1, draws, ['fade', null]); assert.deepEqual(log[0].slice(0, 1), [2], '切り替えなし（null）の区切りはぱっと替わる');
  // 切り替えの最中（ブラウザの外）は、別のキャンバスが作れないことを知らせる
  assert.throws(() => S.render({ ...ctx, canvas: { width: 8, height: 8 } }, 4, draws, ['fade']), /ブラウザ/);
});

test('scenes.render・transition の誤りを日本語で知らせる', () => {
  const S = M.scenes([0, 4, 8], 10), f = () => {}, ctx = { save() {}, restore() {} };
  assert.throws(() => S.render(ctx, 1, [f, f]), /場面の数（3）/);
  assert.throws(() => S.render(ctx, 1, [f, f, f], 'fade'), /配列/);
  assert.throws(() => S.render(ctx, 1, [f, f, f], ['fade', 'fade', 'fade']), /区切りの数（2）/);
  assert.throws(() => S.render(ctx, 1, [f, f, f], [{ kind: 'fade', dur: 9 }]), /はみ出し/);
  assert.throws(() => S.render(ctx, 1, [f, f, f], [{ kind: 'fade', align: 'mid' }]), /align/);
  assert.throws(() => M.transition(ctx, 0.5, f, f, { kind: 'spin' }), /切り替え「spin」/);
  assert.throws(() => M.transition(ctx, 0.5, f, f, { kind: 'slide', dir: 'diagonal' }), /dir/);
  // 端（0 と 1）と cut は、ブラウザの外でも前か後の絵をそのまま描く
  const log = [], A = () => log.push('A'), B = () => log.push('B');
  M.transition(ctx, 0, A, B, 'wipe'); M.transition(ctx, 1, A, B, 'wipe'); M.transition(ctx, 0.49, A, B, 'cut'); M.transition(ctx, 0.5, A, B, 'cut');
  assert.deepEqual(log, ['A', 'B', 'A', 'B']);
  assert.equal(Object.keys(M.transitions).length, 10);
});

test('mixColor', () => {
  assert.equal(M.mixColor('#000', '#ffffff', 0.5), 'rgb(128,128,128)');
  assert.equal(M.mixColor('#ff000080', 'rgb(0, 0, 255)', 0), 'rgba(255,0,0,0.502)');
  assert.equal(M.mixColor('#102030', '#102030', 9), 'rgb(16,32,48)');
  assert.throws(() => M.mixColor('red', '#000', 0));
});

test('rand・noise・wiggle は毎回同じ値で、範囲に収まる', () => {
  assert.equal(M.rand(5), M.rand(5)); assert.notEqual(M.rand(5), M.rand(6)); assert.notEqual(M.rand(5), M.rand(5, 1));
  let sum = 0; for (let i = 0; i < 5000; i++) { const r = M.rand(i); assert.ok(r >= 0 && r < 1); sum += r; }
  near(sum / 5000, 0.5, 0.02, '乱数の平均が 0.5 付近');
  for (let x = -3; x < 3; x += 0.07) { const n = M.noise(x); assert.ok(n >= -1 && n <= 1); assert.equal(M.noise(x), n); }
  assert.ok(Math.abs(M.noise(1.001) - M.noise(1)) < 0.01, 'noise はなめらか');
  for (let t = 0; t < 5; t += 0.1) assert.ok(Math.abs(M.wiggle(t, 2, 10)) <= 10);
});
