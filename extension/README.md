# note Read Manager

note.com の指定クリエイター記事について、ローカルに既読・スキ状態をキャッシュする Chrome 拡張機能 (Manifest V3)。

## 主機能

- クリエイター slug 単位で管理対象を ON/OFF
- 記事リンクを note 各ページから受動収集
- `/{slug}/all` で「もっとみる」自動クリックパネル表示
- `/{slug}/likes` で記事一覧オーバーレイ (filter / sort / search)
- 記事詳細ページで openedAt / readAt / liked を更新
- 集中表示モード (拡張 UI から開いた記事のみ「こちらもおすすめ」を非表示)
- 既読・スキ状態は IndexedDB に永続化、focus mode 状態は `chrome.storage.session` で管理
- 拡張は note 非公式 API を叩かず、表示済み DOM のみを参照

## ディレクトリ構成

```
extension/
├── manifest.json
├── popup.html
├── options.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── background/index.ts
    ├── content/
    │   ├── index.ts
    │   ├── article.ts
    │   ├── autoload.ts
    │   ├── collect.ts
    │   ├── focus.ts
    │   ├── metadata.ts
    │   ├── overlay.ts
    │   └── spa.ts
    ├── db/index.ts
    ├── popup/{index.ts,style.css}
    ├── options/{index.ts,style.css}
    ├── shared/{types,url,time,messages,escape}.ts
    └── styles/content.css
```

## ビルド

```bash
cd extension
npm install
npm run build
```

`extension/dist/` に拡張一式が出力されます。

## Chrome への読み込み

1. Chrome の `chrome://extensions/` を開く
2. 右上の「デベロッパーモード」を有効化
3. 「パッケージ化されていない拡張機能を読み込む」で `extension/dist` を選択

## 使い方

1. `https://note.com/{slug}` を開いて拡張のポップアップから「管理対象にする」を押す
2. `/{slug}/all` を開くと「もっとみる」付近に自動読み込みパネルが表示される
3. `/{slug}/likes` を開くとオーバーレイが表示され、フィルタ・ソート・記事を集中表示で開く操作ができる
4. 記事詳細ページを開くと openedAt が記録され、ページ末尾のアクション領域が見えると readAt が記録される

## 設計上の制約

- note 非公式 API は叩かない / CORS 回避もしない
- 記事本文・画像本体は保存しない (cover image URL のみ保存)
- liked が DOM 上で確認できないときは `undefined` のまま (false にしない)
- 集中表示モードは URL ではなく `tabId + chrome.storage.session` で管理
