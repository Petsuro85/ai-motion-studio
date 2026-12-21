import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { root } from '../tools/scene.mjs';

const dir = mkdtempSync(join(root, 'snapshot_test_'));
try {
  cpSync(join(root, '_project_template'), dir, { recursive: true });
  const snapshot = (...args) => spawnSync(process.execPath,
    ['tools/snapshot.mjs', basename(dir), ...args], { cwd: root, encoding: 'utf8' });
  for (const args of [['--around=3'], ['1', '--around=0'], ['1', '--around=1.5']]) {
    const result = snapshot(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /間隔/);
  }
  const result = snapshot('10', '0.201', '0', '--around=3');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes('0.00s 0.10s 0.20s 0.30s 9.87s 9.97s'));
  assert.equal(readdirSync(join(dir, 'review', 'frames')).filter(f => f.startsWith('t_')).length, 6);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
