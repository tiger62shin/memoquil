# memoquil のローカルライブラリ

JavaScript ライブラリと必要な CSS・フォントはこのフォルダに保存し、アプリから相対パスで読み込む。CDN へのフォールバックは設けない。npm から取得した配布ファイルは各バージョンの `dist.integrity`（SHA-512）と照合した。

| パッケージ | バージョン | 用途 | このフォルダからの相対パス |
| --- | --- | --- | --- |
| marked | 18.4.2 | Markdown 表示 | `marked/lib/marked.umd.js` |
| dompurify | 3.5.2 | Markdown から生成した HTML のサニタイズ | `dompurify/dist/purify.min.js` |
| easymde | 2.21.0 | Markdown 編集 | `easymde/dist/easymde.min.js`、`easymde/dist/easymde.min.css` |
| font-awesome | 4.7.0 | EasyMDE のアイコン | `font-awesome/css/font-awesome.min.css`、`font-awesome/fonts/` |
| mermaid | 13.0.0 | 図の描画 | `mermaid/dist/mermaid.min.js` |
| sweetalert2 | 11.26.28 | ダイアログ | `sweetalert2/dist/sweetalert2.all.min.js`（CSS 同梱） |
| pdfmake | 0.3.16（memoquil 用の変更あり） | PDF 生成 | `pdfmake/build/pdfmake.memoquil.min.js` |
| html-to-pdfmake | 3.0.0 | サニタイズ済みの HTML を PDF 用に変換 | `html-to-pdfmake/browser.js` |
| @fontsource/biz-udpgothic | 5.3.1 | PDF 用の日本語フォント | `biz-udpgothic/vfs.js` |
| BIZ UDGothic Regular | 1.05 | PDF のコードと本文用フォントにない文字を表示する等幅フォント | `biz-udgothic/vfs.js` |

最初の PDF 出力時に pdfmake、html-to-pdfmake、本文用の BIZ UDPゴシック、等幅の BIZ UDゴシックを読み込む。本文中の「※」や丸数字などにも等幅フォントを使用する。

pdfmake は元の配布ファイルを `pdfmake/build/pdfmake.min.js` に保持し、アプリでは変更版を使用する。文字幅の計算前に、本文用フォントで表示できない文字を含む文字列を `fallbackFont` で表示できるか判定する。同梱フォントには斜体がないため、斜体指定時は PDFKit の `oblique` で 12 度傾ける。変更版の再生成用に `pdfmake/prepare-memoquil.ps1` を同梱した。通常の利用時にスクリプトの実行は不要。pdfmake 更新時は `TextInlines.measure` と `Renderer.renderLine` の変更箇所を確認する。

`file://` でも利用できるように、次のフォントを変更せず Base64 で各 `vfs.js` の `pdfMake.addFontContainer` に格納した。

- BIZ UDPゴシックは npm パッケージ内の `files/biz-udpgothic-japanese-{400,700}-normal.woff` を使用。
- BIZ UDゴシックは [Google Fonts](https://github.com/google/fonts/tree/main/ofl/bizudgothic) の `BIZUDGothic-Regular.ttf`（Git blob `dd215603417e88b118d9e69fc1296e50bc764d34`）を使用。ライセンスは `biz-udgothic/OFL.txt` に同梱。

EasyMDE では上記の CSS を両方読み込む。外部のアイコンとスペルチェック辞書の自動取得を止めるため、初期化時に次のオプションを指定する。

```js
const editor = new EasyMDE({
  element: textarea,
  autoDownloadFontAwesome: false,
  spellChecker: false,
});
```
