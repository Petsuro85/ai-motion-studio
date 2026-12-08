// tools/beat_detect.mjs：決まったテンポのクリック音から、テンポと拍の頭が分かるか
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { findFfmpeg, ROOT } from '../tools/lib.mjs';

test('116BPM・最初の拍0.31秒のクリック音', () => {
  const dir = mkdtempSync(join(tmpdir(), 'beat_')), wav = join(dir, 'click.wav'), p = 60 / 116;
  try {
    // 拍ごとに短い音（低い音＋高い音）。拍の間に弱い音も入れて、半分のテンポと間違えないかも見る
    const expr = `0.8*sin(2*PI*90*t)*exp(-40*mod(t-0.31+${p * 4},${p}))+0.15*sin(2*PI*2000*t)*exp(-80*mod(t-0.31+${p * 4.5},${p}))`;
    execFileSync(findFfmpeg(), ['-v', 'error', '-f', 'lavfi', '-i', `aevalsrc=${expr.replaceAll(",", "\\,")}:s=44100:d=20`, wav]);
    const out = execFileSync(process.execPath, [join(ROOT, 'tools/beat_detect.mjs'), wav]).toString();
    const bpm = Number(out.match(/テンポ：([\d.]+)/)[1]), b0 = Number(out.match(/曲の ([\d.]+) 秒/)[1]);
    assert.ok(Math.abs(bpm - 116) < 0.3, out);
    const d = ((b0 - 0.31) % p + p) % p;
    assert.ok(Math.min(d, p - d) < 0.03, out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
