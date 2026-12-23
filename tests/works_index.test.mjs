import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { parseWorkReadme, parseIndexTable, collectWorks, renderData, buildIndex, OUT_HTML, OUT_DATA, renderMarkdown, ratioOf, statusKey } from '../tools/works_index.mjs';

function temporary(fn) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'motion_works_index_'));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const put = (p, text) => { fs.mkdirSync(join(p, '..'), { recursive: true }); fs.writeFileSync(p, text); };
const readme = (title, rows) => `# x — ${title}\n\n<!-- AI向け：メモ -->\n> 作業記録です\n\n${title}の説明文。\n\n| 項目 | 内容 |\n|---|---|\n${Object.entries(rows).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}\n`;

test('作品の README から作品名・説明・項目の表・作成日を読む', () => {
  const r = parseWorkReadme(readme('春の新商品', { '長さ・比率': '15秒・9:16', '状態': 'MP4済み', 'ユーザー': 'a', '作成日': '2026-10-15' }));
  assert.equal(r.title, '春の新商品');
  assert.equal(r.desc, '春の新商品の説明文。');
  assert.deepEqual(r.fields, { '長さ・比率': '15秒・9:16', '状態': 'MP4済み', 'ユーザー': 'a', '作成日': '2026-10-15' });
  assert.equal(r.date, '2026-10-15');
  // 見出しに作品名がなく、説明文の中に作成日がある古い書き方
  const old = parseWorkReadme('# old_work\n\n会社紹介のデモです（2026-09-28 作成）。\n');
  assert.equal(old.title, ''); assert.equal(old.date, '2026-09-28');
  assert.deepEqual(parseWorkReadme(null).fields, {});
});

test('作業場所の README は「作品一覧」の節の表だけを読み、書き方の例は読まない', () => {
  const t = parseIndexTable([
    '## 配置', '| `docs/` | 説明 |', '| `<作品名>/` | 例 |',
    '## 作品一覧', '| フォルダ | 内容 | 状態 | 作成日 |', '|---|---|---|---|',
    '| <!-- `sample_project/` --> | <!-- 説明 --> | <!-- 状態 --> | <!-- YYYY-MM-DD --> |',
    '| `complete/a/` | Aの内容 | MP4済み | 2026-10-01 |', '| `b/` | Bの内容 | HTML確認中 | — |',
    '## その他', '| `tools/` | 道具 |'].join('\n'));
  assert.deepEqual([...t.keys()], ['complete/a', 'b']);
  assert.deepEqual(t.get('complete/a'), { desc: 'Aの内容', status: 'MP4済み', date: '2026-10-01' });
  assert.equal(t.get('b').date, '');
});

test('比率と状態の見出しをそろえる', () => {
  assert.equal(ratioOf(1920, 1080), '16:9'); assert.equal(ratioOf(1080, 1920), '9:16'); assert.equal(ratioOf(1000, 300), '3.33'); assert.equal(ratioOf(0, 0), '');
  assert.equal(statusKey('MP4済み（5本）'), 'MP4済み'); assert.equal(statusKey('HTML確認中（試験）'), 'HTML確認中'); assert.equal(statusKey(''), '不明');
  for (const value of ['完成', '**MP4済み**', '**MP4済み**（再修正後）', '`MP4済み`', 'MP4済み・ユーザー確認済み']) assert.equal(statusKey(value), 'MP4済み');
  assert.equal(statusKey('検証のみ。作品化には承認が必要'), '検証のみ');
  assert.equal(statusKey('絵コンテ確認中（5本）'), '絵コンテ確認中');
  assert.equal(statusKey('改修終了（MP4を書き出さない）'), '改修終了');
  assert.equal(statusKey('独自の未対応状態'), '不明');
});

test('完成・制作中の作品を集め、足りない情報は推定し、README の作品一覧とのずれを知らせる', () => temporary((base) => {
  // 完成：scene.json と MP4 が2本（latest.json が指す方を最新とする）
  const a = join(base, 'complete', 'done_work');
  put(join(a, 'README.md'), readme('完成した作品', { '状態': 'MP4済み', '長さ・比率': '10秒・16:9' }));
  put(join(a, 'index.html'), '');
  put(join(a, 'scene.json'), JSON.stringify({ width: 1080, height: 1920, duration: 12, design: { style: 'pop', motion: 'bounce' } }));
  put(join(a, 'export', '20261001_pop_bounce.mp4'), ''); put(join(a, 'export', '20261003_pop_bounce.mp4'), '');
  put(join(a, 'export', 'latest.json'), JSON.stringify({ file: '20261001_pop_bounce.mp4' }));
  put(join(a, 'thumbnail.png'), '');
  // 手で complete/ へ移したが、作品一覧の表は古い場所のまま。状態は表から補う
  const m = join(base, 'complete', 'moved_work');
  put(join(m, 'README.md'), '# moved_work — 移した作品\n'); put(join(m, 'index.html'), '');
  // 制作中：情報がほとんどない（日付はフォルダの更新日を推定として使う）。確認画像は MP4 から切り出したものを優先
  const w = join(base, 'wip_work');
  put(join(w, 'index.html'), '');
  for (const f of ['t_001.00.png', 'mp4_002.00.png', 'mp4_004.00.png', 'mp4_006.00.png', 'sheet.png']) put(join(w, 'review', 'frames', f), '');
  // 作品ではないもの
  for (const d of ['tools', 'docs', '_project_template', 'works_index']) put(join(base, d, 'index.html'), '');
  put(join(base, 'complete', '.DS_Store'), '');
  put(join(base, 'README.md'), ['## 作品一覧', '| フォルダ | 内容 | 状態 | 作成日 |', '|---|---|---|---|',
    '| `complete/done_work/` | 表の説明 | HTML確認中 | 2026-09-30 |', '| `moved_work/` | 移した作品の説明 | MP4済み | 2026-10-05 |', '| `gone_work/` | 消えた | MP4済み | 2026-10-06 |'].join('\n'));

  const { works, warnings } = collectWorks(base);
  assert.deepEqual(works.map((x) => x.path).sort(), ['complete/done_work', 'complete/moved_work', 'wip_work']);
  const done = works.find((x) => x.name === 'done_work');
  assert.equal(done.complete, true);
  assert.equal(done.status, 'MP4済み', '作品の README の状態を、作業場所の表より優先する');
  assert.equal(done.desc, '完成した作品の説明文。', '作品の README の説明を、旧方式の表より優先する');
  assert.equal(done.date, '2026-09-30', '作品の README に作成日がなければ表から補う');
  assert.equal(done.duration, 12); assert.equal(done.ratio, '9:16'); assert.equal(done.style, 'pop × bounce');
  assert.equal(done.mp4, '20261001_pop_bounce.mp4'); assert.equal(done.mp4Count, 2);
  assert.equal(done.thumbSrc.kind, 'image'); assert.match(done.thumbSrc.file, /thumbnail\.png$/);
  const moved = works.find((x) => x.name === 'moved_work');
  assert.equal(moved.title, '移した作品'); assert.equal(moved.status, 'MP4済み'); assert.equal(moved.date, '2026-10-05');
  const wip = works.find((x) => x.name === 'wip_work');
  assert.equal(wip.complete, false); assert.equal(wip.statusKey, '不明'); assert.equal(wip.dateGuess, true);
  assert.match(wip.thumbSrc.file, /mp4_004\.00\.png$/);
  assert.ok(warnings.includes('README の作品一覧の `moved_work/` は、実際は `complete/moved_work/` にあります'));
  assert.ok(warnings.includes('README の作品一覧の `gone_work/` が見つかりません'));
  assert.ok(warnings.includes('`wip_work/` が README の作品一覧にありません'));
  assert.ok(warnings.includes('`wip_work/` に README.md がありません'));
  assert.ok(warnings.some((x) => x.startsWith('`wip_work/` の作成日が見つからないため')));
  assert.ok(!warnings.some((x) => x.includes('moved_work/` が README の作品一覧にありません')), '置き場所のずれは1回だけ知らせる');
  assert.ok(works.every((x, i) => i === 0 || works[i - 1].date >= x.date), '新しい順');
}));

test('旧方式の表がなければ、表についての注意は出さない。作品の README の作成日を使う', () => temporary((base) => {
  const a = join(base, 'complete', 'new_work');
  put(join(a, 'README.md'), readme('新方式の作品', { '状態': 'MP4済み', '作成日': '2026-11-05' })); put(join(a, 'index.html'), '');
  put(join(base, 'README.md'), '# 作業場所\n\n## 作品一覧\n\n作品は works_index.html で探す。\n');
  const { works, warnings } = collectWorks(base);
  assert.equal(works[0].date, '2026-11-05'); assert.equal(works[0].dateGuess, false);
  assert.deepEqual(warnings, []);
}));

test('一覧のデータと表：同じ入力なら同じ出力で、説明文の中の </script> や | で壊れない', () => {
  const works = [{ name: 'a', path: 'complete/a', complete: true, title: 'T', desc: '危ない</script><b>|文字', status: 'MP4済み', statusKey: 'MP4済み', user: '', use: '', duration: 10, ratio: '16:9', style: 's', html: true, mp4: 'a.mp4', mp4Count: 1, readme: true, date: '2026-10-01', dateGuess: false, thumb: '', thumbSrc: { file: '/x' } }];
  const h1 = renderData(works, ['注意'], '2026-11-05 10:00'), h2 = renderData(works, ['注意'], '2026-11-05 10:00');
  assert.equal(h1, h2);
  assert.ok(!h1.includes('</script>'), 'データの中で script が閉じない');
  const context = { window: {} }; vm.runInNewContext(h1, context);
  assert.equal(context.window.WORKS_INDEX.works[0].desc, works[0].desc);
  assert.ok(!h1.includes('thumbSrc'), '手元のファイルの場所は埋め込まない');
  const md = renderMarkdown(works, [], '2026-11-05 10:00');
  assert.match(md, /\| `complete\/a\/` \| T：危ない<\/script><b>／文字 \| MP4済み \| 2026-10-01 \| 10秒・16:9 \| s \| `export\/a\.mp4` \|/);
});

test('一覧の画面は固定のファイルを使い、作品の情報はデータの側だけに書く', async () => {
  const base = fs.mkdtempSync(join(tmpdir(), 'motion_works_index_'));
  try {
    put(join(base, 'secret_work', 'README.md'), readme('社外秘の作品', { '状態': 'HTML確認中', '作成日': '2026-10-01' }));
    for (const d of ['kits', 'libs']) put(join(base, d, 'README.md'), '# 道具\n');
    const { works } = await buildIndex(base, { thumbs: false });
    assert.deepEqual(works.map((w) => w.name), ['secret_work'], '部品のフォルダを作品に数えない');
    const page = fs.readFileSync(join(base, OUT_HTML), 'utf8');
    assert.equal(page, fs.readFileSync(fileURLToPath(new URL('../works_index.html', import.meta.url)), 'utf8'));
    assert.ok(!page.includes('社外秘'));
    assert.match(fs.readFileSync(join(base, OUT_DATA), 'utf8'), /社外秘の作品/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('保存場所・MP4の有無と制作段階を分け、旧形式と未記入の状態を扱う', () => temporary((base) => {
  const add = (name, status, mp4 = false) => {
    const d = join(base, name);
    put(join(d, 'README.md'), readme(name, { ...(status == null ? {} : { '状態': status }), '作成日': '2026-10-01' }));
    put(join(d, 'index.html'), '');
    if (mp4) put(join(d, 'export', 'video.mp4'), '');
    return d;
  };
  add('root_export', '**MP4済み**（root_export は移動保留）', true);
  add('complete/draft', 'HTML確認中');
  add('complete/stopped', '改修終了（利用者の判断）');
  add('revision', 'HTML確認中', true);
  add('legacy', null, true);
  const old = add('bullet', null);
  put(join(old, 'README.md'), '# old\n\n- 状態：検証のみ。注文書の承認が必要\n\n| 作成日 | 2026-10-01 |\n');
  add('unrecognized', '勝手な完了表記');
  const { works, warnings } = collectWorks(base);
  const w = Object.fromEntries(works.map((w) => [w.name, w]));
  assert.equal(w.root_export.status, 'MP4済み');
  assert.equal(w.root_export.complete, false);
  assert.equal(w.root_export.statusDetail, 'MP4済み（root_export は移動保留）');
  assert.equal(w.draft.status, 'HTML確認中');
  assert.equal(w.draft.complete, true);
  assert.equal(w.stopped.status, '改修終了');
  assert.equal(w.revision.status, 'HTML確認中', '旧MP4があっても現在の改修段階を優先');
  assert.equal(w.legacy.status, 'MP4済み');
  assert.ok(warnings.some((v) => v.includes('legacy/` の状態が README')));
  assert.equal(w.bullet.status, '検証のみ');
  assert.match(w.bullet.statusDetail, /注文書の承認が必要/);
  assert.equal(w.unrecognized.status, '不明');
  assert.ok(warnings.some((v) => v.includes('分類できません')));
}));
