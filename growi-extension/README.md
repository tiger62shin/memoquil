# memoquil for GROWI

> 現在の memoquil は直接接続のみを使用します。このフォルダは旧版用です。以下の手順は現行版には適用されません。

`index.html` を直接開いて使う場合に、GROWI がブラウザの CORS 事前確認を受け付けないときのための Chrome・Edge 用拡張機能です。memoquil のメモは元のブラウザとプロファイルで引き続き利用できます。

## 初回の設定

1. 普段 memoquil を使っているブラウザで `chrome://extensions` または `edge://extensions` を開きます。
2. デベロッパーモードをオンにし、「パッケージ化されていない拡張機能を読み込む」でこの `growi-extension` フォルダを選択します。
3. 「memoquil for GROWI」の詳細で「ファイルの URL へのアクセスを許可する」をオンにします。
4. 編集中のメモの保存を確認し、いつもの memoquil の `index.html` を再読み込みします。
5. memoquil のタブを開いた状態で、ブラウザの拡張機能メニューから「memoquil for GROWI」を開きます。表示されたファイルの場所を確認し、GROWI の HTTPS サイト URL を入力します。末尾に `/_api/v3` は付けません。
6. 「Connect」を押し、指定したサイトへのアクセスを許可します。
7. memoquil の歯車から雲のボタンを押します。「Connected via memoquil for GROWI」と URL を確認し、API key にアクセストークンだけを入力します。

## 利用と解除

Print の右にある雲のボタンで、現在のメモを `/memoquil/ファイル名` に送信します。添付画像も送信されます。初回はテスト用のメモで公開範囲も確認してください。

拡張機能が保存するのは連携するファイルの URL と GROWI の URL です。memoquil は GROWI の URL を `localStorage` に、接続先と対応する API キーを `sessionStorage` に保存します。同じタブで再読み込みしてもキーを再入力する必要はありません。連携を解除するときは memoquil の GROWI 設定で「Forget API key」を押し、拡張機能の「Disconnect」を押します。

拡張機能を更新したときは拡張機能の管理画面で再読み込みしてから、memoquil 側も再読み込みしてください。

## 送信元検査で HTTP 400 が返ったとき

v1.0.3 以降では、拡張機能経由の書き込みが `origin check failed and no access token` で拒否された場合、URL にアクセストークンを付けて再試行するかを確認します。サーバーやプロキシのアクセスログにキーが残る可能性があります。許容できない場合は「Cancel」で中止してください。

「Retry this upload」を選択した場合も、対象は今回のアップロードで同じ理由で拒否された書き込みだけです。各リクエストの再試行は 1 回までです。次のアップロードには許可を引き継ぎません。

## 接続できない場合

- 「GROWI extension not detected」が出た場合は、拡張機能が有効か、ファイル URL へのアクセスが許可されているかを確認し、memoquil のタブを再読み込みします。
- 「Connect this file to GROWI」が出た場合は、同じタブでブラウザの拡張機能から「Connect」を押し、memoquil に戻って「Check again」を押します。ファイルを移動した場合も再接続してください。
- 「Use direct access」は、サーバーがファイル URL からの CORS 通信を許可している場合のみ使用します。CORS エラーが出ている場合は選択しないでください。
- 開発者ツールの Console で `[memoquil] GROWI upload failed` の次に `extension` と表示されれば拡張機能経由、`direct` なら直接接続です。
