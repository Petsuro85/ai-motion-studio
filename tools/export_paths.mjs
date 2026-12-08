import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export function exportFilename(dir, design, now = new Date()) {
  if (!design) return basename(dir) + '.mp4'; // 未移行の既存作品は従来の名前
  const slug=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  const styles=Array.isArray(design.style)?design.style:[design.style];
  if(!styles.length || !styles.every(id=>slug.test(id)) || !slug.test(design.motion)) throw new Error('書き出し名：スタイルと動きのidを確認してください');
  // 各PCの現地日付。設定値だけで描くrender(t)には現在時刻を渡さない。
  const date=String(now.getFullYear())+String(now.getMonth()+1).padStart(2,'0')+String(now.getDate()).padStart(2,'0');
  const stem=`${date}_${styles.join('+')}_${design.motion}`; // 掛け合わせは+でつなぐ
  let file=`${stem}.mp4`, n=2;
  while(existsSync(join(dir,'export',file))) file=`${stem}_${String(n++).padStart(2,'0')}.mp4`;
  return file;
}

export function latestExportPath(dir) {
  const manifest=join(dir,'export','latest.json');
  if(existsSync(manifest)) {
    let data;
    try {data=JSON.parse(readFileSync(manifest,'utf8'));} catch {throw new Error('書き出し記録：latest.jsonの書き方を確認してください');}
    if(typeof data.file!=='string' || !/^[a-z0-9_+-]+\.mp4$/.test(data.file)) throw new Error('書き出し記録：MP4のファイル名を確認してください');
    return join(dir,'export',data.file);
  }
  return join(dir,'export',basename(dir)+'.mp4');
}
