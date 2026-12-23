import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { root, prepareScene } from '../tools/scene.mjs';

const dir = mkdtempSync(join(root, 'intent_test_'));
try {
  cpSync(join(root, '_project_template'), dir, { recursive: true });
  const json = join(dir, 'scene.json'), html = join(dir, 'index.html');
  const scene = JSON.parse(readFileSync(json, 'utf8'));
  const save = () => writeFileSync(json, JSON.stringify(scene));
  const run = (cmd, code, ...args) => {
    const r = spawnSync(process.execPath, ['tools/' + cmd + '.mjs', basename(dir), ...args],
      { cwd: root, encoding: 'utf8', timeout: 90000 });
    assert.equal(r.status, code, r.stdout + r.stderr);
    return r.stdout + r.stderr;
  };
  scene.width = 160; scene.height = 90; scene.duration = 15;
  scene.intent = [{ kind: 'mark', at: 12 }];
  save(); assert.throws(() => prepareScene(dir), /id/);
  scene.intent = [{ kind: 'soundStart', at: 15 }];
  save(); assert.throws(() => prepareScene(dir), /予定秒/);
  scene.intent = [{ kind: 'musicStart', at: 12 }, { kind: 'musicStart', at: 4 }];
  save(); assert.throws(() => prepareScene(dir), /重複/);
  scene.audio = { music: { style: 'acoustic', type: 'c', from: 4.8, to: 14.4 }, cues: [{ t: 4.6, sfx: 'click', tone: 'mech' }] };
  scene.intent = [{ kind: 'mark', id: '全部品', at: 12 }, { kind: 'musicStart', at: 12 },
    { kind: 'soundStart', at: 4.6 }, { kind: 'mark', id: '秒針', at: 12 }, { kind: 'mark', id: '未実装', at: 9 }];
  save();
  const input = readFileSync(html, 'utf8').replace('function render(t) {', `function render(t) {
    window.motionMark?.('全部品', t >= 11.65);
    window.motionMark?.('秒針', t > 12);
    ctx.arc(9, 9, 3, 0, 7, undefined); new Path2D().ellipse(9, 9, 3, 2, 0, 0, 7, undefined);
    ctx.fillText('A', 9, 9, undefined); ctx.strokeText('A', 9, 9, undefined); ctx.roundRect(1, 1, 5, 5, undefined);
    if (Math.round(t * 30) === 262) {
      ctx.arc(9, undefined, 3, 0, 7);
      const spring = { r: 46 };
      ctx.moveTo(Math.cos(1 / spring.n), 0);
      new Path2D().lineTo(0, Infinity);
      ctx.globalAlpha = NaN;
    }`);
  writeFileSync(html, input);
  const report = run('snapshot', 1, '0', '--plain');
  for (const pattern of [/262コマ目.*moveTo.*NaN/, /lineTo.*Infinity/, /globalAlpha.*NaN/, /arc 引数2 = undefined/,
    /全部品.*11\.667秒/, /曲の開始.*4\.8/, /未実装.*未検出/, /一致 最初の音/, /一致 秒針/]) assert.match(report, pattern);
  assert.doesNotMatch(report, /arc 引数6|ellipse|fillText|strokeText|roundRect/, '省略できる引数の undefined は異常としない');
  delete scene.intent; save();
  assert.match(run('export', 1), /262コマ目.*NaN/);
  assert.equal(existsSync(join(dir, 'export', 'latest.json')), false);
  writeFileSync(html, input.replace('r: 46', 'r: 46, n: 12').replace('9, undefined, 3', '9, 9, 3').replace('0, Infinity', '0, 2').replace('globalAlpha = NaN', 'globalAlpha = 1'));
  scene.intent = [{ kind: 'mark', id: '全部品', at: 11.65 }, { kind: 'musicStart', at: 4.8 }, { kind: 'soundStart', at: 4.6 }];
  save();
  assert.match(run('check', 0), /450コマ、演出時刻 3件 OK/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
