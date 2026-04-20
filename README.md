# SNS画像自動生成システム

Googleスプレッドシートの「未処理」行を読み取り、
Driveから元画像・被せ画像をダウンロード → 重ね合わせ → DriveにPNGアップロード → スプシに出力URLを書き戻す、
というパイプラインを **GitHub Actions で30分おきに自動実行** します。

完全無料（パブリックリポジトリ、またはプライベートでも月2000分以内）で運用できます。

---

## 📦 このリポジトリでできること

- 1行あたり `元画像1+被せ画像1` / `元画像2+被せ画像2` の **2枚** のカルーセル画像を合成
- 被せ位置は `top-left` / `top-right` / `bottom-left` / `bottom-right` / `center` から選択
- 出力は 1080×1080 の PNG、Driveに自動アップロードして共有URLをスプシに記入
- エラー時は該当行のみ「エラー」でマークし、他の行の処理は続行
- 同じ行を重複処理しないよう、処理開始時に「処理中」、完了後に「完了」と状態管理

---

## 🗂 ファイル構成

```
.
├── .github/
│   └── workflows/
│       └── generate.yml       # 30分おきの定期実行 + 手動実行
├── src/
│   ├── index.js               # エントリーポイント
│   ├── auth.js                # Google認証（Sheets / Drive）
│   ├── sheets.js              # スプシ読み書き
│   ├── drive.js               # Drive ダウンロード / アップロード
│   └── composer.js            # 画像合成（Playwright）
├── templates/
│   └── base.html              # 合成用HTMLテンプレ（拡張ポイント）
├── .env.example               # ローカル実行用の環境変数サンプル
├── .gitignore
├── package.json
└── README.md                  ← このファイル
```

---

## 📋 スプシの構造

1行目はヘッダー（空でもよい）、2行目以降がデータ。

| 列 | 内容 | 例 |
|---|---|---|
| A | ID（自動採番 or 手動入力） | `post-001` |
| B | 元画像1のDrive URL or ID | `https://drive.google.com/file/d/xxx/view` |
| C | 元画像2のDrive URL or ID | 〃 |
| D | 被せ画像1のDrive URL or ID | 〃 |
| E | 被せ画像2のDrive URL or ID | 〃 |
| F | 被せ位置（プルダウン） | `bottom-right` |
| G | 状態 | `未処理` / `処理中` / `完了` / `エラー` |
| H | 出力1URL（処理後に自動記入） | 〃 |
| I | 出力2URL（処理後に自動記入） | 〃 |

> 💡 F列(被せ位置)が空の場合は `bottom-right` として扱われます。
> 💡 G列が「未処理」の行だけが処理対象です。それ以外（空含む）の行はスキップされます。

---

## 🚀 セットアップ手順

初見でも迷わないよう、コマンドは**1つずつ**コピペしてください。

### 0. 前提

- Googleアカウント（Workspace でも個人でも可）
- GitHub アカウント
- ローカルで動作確認したい場合のみ：Node.js 20 以上

### 1. Google 側の準備（Phase 1）

以下4つをメモしておく：

1. **サービスアカウントを作成して JSON キーをダウンロード**
   - [Google Cloud Console](https://console.cloud.google.com/) → 新規プロジェクト作成
   - `APIとサービス` → `ライブラリ` で以下を有効化：
     - Google Sheets API
     - Google Drive API
   - `IAMと管理` → `サービスアカウント` → `サービスアカウントを作成`
   - 作成後、該当アカウントを開き `キー` タブ → `鍵を追加` → `新しい鍵を作成` → `JSON`
   - ダウンロードされた JSON ファイルを厳重に保管

2. **管理用スプレッドシートを作り、ID をメモ**
   - URL の `https://docs.google.com/spreadsheets/d/【ここがID】/edit`
   - 上記「スプシの構造」どおりに列ヘッダーを入れておく
   - **サービスアカウントのメールアドレス**（`xxx@yyy.iam.gserviceaccount.com`）に **編集権限** で共有

3. **Driveに `sns-input` フォルダを作り、ID をメモ**
   - URL の `https://drive.google.com/drive/folders/【ここがID】`
   - サービスアカウントに **閲覧権限** で共有

4. **Driveに `sns-output` フォルダを作り、ID をメモ**
   - 同上だが、こちらはサービスアカウントに **編集権限** で共有

### 2. リポジトリを用意

新しい GitHub リポジトリを作成し、このディレクトリの中身を push します。

```bash
cd ~/Documents/sns-image-generator
git init
git add .
git commit -m "Initial: SNS画像自動生成システム"
git branch -M main
git remote add origin https://github.com/【あなたのユーザー名】/【リポジトリ名】.git
git push -u origin main
```

### 3. GitHub Secrets に認証情報を登録

GitHub のリポジトリページで:

`Settings` → `Secrets and variables` → `Actions` → `New repository secret`

以下 4 つを登録します。

| Secret 名 | 値 |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | ダウンロードした JSON ファイルの **中身全部**（テキストエディタで開いて丸ごとコピペ） |
| `SPREADSHEET_ID` | 手順1でメモしたスプシID |
| `INPUT_FOLDER_ID` | 手順1でメモした `sns-input` のフォルダID |
| `OUTPUT_FOLDER_ID` | 手順1でメモした `sns-output` のフォルダID |

### 4. 動作確認

1. Drive の `sns-input` に画像を4枚アップロード（元×2、被せ×2）
2. スプシの2行目に
   - A: 任意のID（例: `test-001`）
   - B/C: 元画像のDrive URL
   - D/E: 被せ画像のDrive URL
   - F: 例えば `bottom-right`
   - G: `未処理`
3. GitHub の `Actions` タブ → `Generate SNS Images` → `Run workflow` で手動実行
4. ログを見て成功していればスプシの G列が「完了」、H/I列 に Drive URL が書き込まれている

---

## 🧪 ローカルで動作確認したい場合

> GitHub Actions だけで運用するなら、この節は読み飛ばして OK。

```bash
# 依存インストール
npm install

# Playwright の Chromium を用意
npx playwright install chromium

# 環境変数を設定
cp .env.example .env
# → .env を編集して SPREADSHEET_ID / OUTPUT_FOLDER_ID を記入
# → ダウンロードしたサービスアカウントJSONを `service-account.json` としてこのフォルダに置く
#   （.gitignore で除外済みなので安全）

# 実行
npm run dev
```

デバッグ用に、合成結果をローカルにも保存したい場合:

```bash
DEBUG_OUTPUT_DIR=./output npm run dev
```

---

## 🔧 運用・トラブルシューティング

### 「処理中」のまま止まっている行がある

実行が中断されたケースです。スプシで該当行の **G列を手動で「未処理」に戻す** と次回再処理されます。

### Actions のログで `必須セルが空です` と出る

スプシの B〜E 列のどれかが空欄です。画像URLを入れ直して G列 を `未処理` に戻してください。

### `DriveのファイルID/URLとして解釈できませんでした` と出る

URL の形式が想定外、または空文字が入っている可能性があります。
Drive の「リンクを取得」で発行される URL（例: `https://drive.google.com/file/d/XXXX/view?usp=sharing`）を貼り付けてください。

### 画像が真っ黒／崩れる

- 元画像がアニメーションGIF等の場合、初フレームのみ使われます
- 画像が巨大（10MB以上）の場合は事前に軽量化を推奨

### サービスアカウントに共有していない

Drive のファイル/フォルダとスプシは、**サービスアカウントのメールアドレス** に
明示的に共有する必要があります。忘れがち。

### Actions が動かない

- `Settings` → `Actions` → `General` で Actions が有効になっているか確認
- プライベートリポジトリの場合、月 2000 分の無料枠を使い切っていないか確認

---

## 🧩 拡張のヒント

### テキストオーバーレイを追加したい

1. スプシに列（例: J列「訴求文」）を追加
2. `src/sheets.js` の `fetchRows` に該当列を取り込む
3. `templates/base.html` に `<div class="text-overlay">{{TEXT}}</div>` を追加し、CSSで位置指定
4. `src/composer.js` の `renderTemplate` で `{{TEXT}}` を置換

### 複数テンプレートを切り替えたい

- スプシに「テンプレート種別」列を追加
- `templates/template-a.html` `templates/template-b.html` のようにファイルを増やし、`Composer` に `templatePath` を渡せるようにする

### Slack通知を入れたい

- `src/index.js` の `main()` の末尾で、成功/失敗件数をまとめて Incoming Webhook に POST
- Webhook URL は `SLACK_WEBHOOK_URL` として GitHub Secrets に追加

### 被せ画像のサイズ・透明度をスプシで指定したい

- スプシに列を追加し、`fetchRows` で取り込む
- `templates/base.html` の CSS 変数（`--overlay-scale`, `--overlay-opacity`）を `renderTemplate` で差し替え

---

## 🔐 セキュリティ上の注意

- `service-account.json` は絶対にコミットしない（`.gitignore` 済）
- GitHub Secrets は一度登録すると表示はできないので、元JSONはローカルに安全に保管
- パブリックリポジトリでもSecretsはログに出ない（`***` でマスクされる）が、`console.log` で値をそのまま吐かないこと
- Drive の出力ファイルは「リンクを知っている全員が閲覧可能」で共有しているので、機密画像は扱わない

---

## 📜 ライセンス

社内運用想定。必要に応じて追記してください。
