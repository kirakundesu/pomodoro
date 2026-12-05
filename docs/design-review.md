# デザインの見直し（2026-12-06）

## 参考にしたサイト

1. Nielsen Norman Group「10 Usability Heuristics for User Interface Design」 https://www.nngroup.com/articles/ten-usability-heuristics/
2. Laws of UX https://lawsofux.com/
3. Smashing Magazine「Inclusive Dark Mode: Designing Accessible Dark Themes」 https://www.smashingmagazine.com/2025/04/inclusive-dark-mode-designing-accessible-dark-themes/
4. Learn UI Design「7 Rules for Creating Gorgeous UI」 https://www.learnui.design/blog/7-rules-for-creating-gorgeous-ui-part-1.html
5. web.dev「Learn Responsive Design: Typography」 https://web.dev/learn/design/typography

（Refactoring UI と Material Design のページは、取得できなかったので外した）

## 見直し前の悪い所

| # | 悪い所 | 根拠 | 直し方 |
|---|---|---|---|
| 1 | 彩度の高い赤・緑を、ボタン・リング・背景の光に大きく使っていて目が疲れる | Smashing（暗い背景で彩度の高い色は目に負担） | 色の彩度を落とし、明るめのトーンにそろえる。背景の色付きの光はやめる |
| 2 | メインボタンが「白文字＋赤」で、コントラストが約 3.3:1 しかない | Smashing（4.5:1 以上） | 暗い背景では「明るい色のボタン＋濃い文字」にする |
| 3 | 統計のタイルやカレンダーのマスが、外側のカードより暗く、へこんで見える。重なりの順と明るさが逆 | Learn UI（上にある面ほど明るく） | 面を 3 段階の明るさに分け、手前ほど明るくする |
| 4 | 累計の数字が赤で、エラーのように見える | Laws of UX：フォン・レストルフ効果（目立たせるのは 1 か所だけ） | 色は今のモードの 1 色だけにし、数字は本文色にする |
| 5 | 次に何が来るか（次は休憩 5 分、長い休憩まであと何回）が点でしか分からない | NN/g #6（覚えさせずに見せる）、#1（状態を見せる） | 「次は 休憩 5分」「長い休憩まで あと 2 回」と文字で出す |
| 6 | 「作業（停止中）」が硬く、状態がかっこ書きになっている | NN/g #2（ふだんの言葉で） | 「一時停止中」「準備OK」のように状態だけを短く出す |
| 7 | スタートにアイコンがなく、やり直し・次への丸ボタンはアイコンだけで意味が分かりにくい | Laws of UX：ヤコブの法則、NN/g #4 | 再生／一時停止のアイコンを付け、丸ボタンの下に文字を添える |
| 8 | ショートカットの説明が常に出ていてノイズになる | NN/g #8（最小限のデザイン）、ヒックの法則 | 設定画面の下に移す |
| 9 | 統計のタイル・カレンダー・同期状態が 1 枚のカードに詰め込まれ、見出しもない | Laws of UX：共通領域、近接 | 「勉強の記録」と「カレンダー」に分け、見出しを付ける |
| 10 | 余白が狭い（タイルの間 8px）。カレンダーの数字が 10px と小さい | Learn UI（余白を倍に） | 余白を広げ、最小の文字を 12px にする |
| 11 | 文字の大きさに `vw` だけを使っていて、ブラウザで文字を大きくしても追従しない | web.dev（`clamp(rem, rem + vw, rem)` にする） | rem と vw を組み合わせた clamp にする |
| 12 | ライトモードがなく、OS の設定に合わせられない | Smashing（`prefers-color-scheme` に合わせる） | ライトモードを用意し、OS の設定で切り替える |
| 13 | カレンダーで「今日」の白枠と「選択中」の枠が二重になり、紛らわしい | NN/g #4（一貫性） | 今日は数字に下線、選択中は枠、と役割を分ける |
| 14 | PC の広い画面でも縦 1 列で、記録がスクロールしないと見えない | NN/g #8、Laws of UX：近接 | 広い画面では、左にタイマー・右に記録の 2 列にする |
| 15 | ゴールが見えず、続ける動機になりにくい | Laws of UX：ゴール勾配効果 | 試験日までのカウントダウンを上に出す |
