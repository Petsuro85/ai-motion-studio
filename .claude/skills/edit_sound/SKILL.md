---
name: edit_sound
description: 動画に音（曲・効果音）を付けるとき、または既存動画の曲のスタイル・盛り上がり・効果音・音量・タイミングを変更するときに使う。
---

作品のscene.jsonのaudioとリポジトリ直下docs/sound.mdを読む。音の設定はscene.jsonのaudioが正本で、sound_kit.jsは変更しない。
利用者の言葉はdocs/sound.mdの「言い換え」で直す所に置き換える。曲を変えるときは2〜3候補を名前と一言で示し、styles/sound_samples.htmlで聞けることを伝える。
変更後はAIが検証（npm run validate -- <作品名>）と node tools/audio_check.mjs <作品名> を行い、「直すこと」を0にしてからindex.htmlで聞いてもらう。
利用者の操作を増やさない。記録を更新し、MP4は現在の内容への明示承認後のみ。