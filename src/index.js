import fs from 'node:fs/promises';
import path from 'node:path';
import 'dotenv/config';

import { fetchRows, STATUS, updateStatus, writeResult } from './sheets.js';
import { downloadFile, uploadPng } from './drive.js';
import { Composer } from './composer.js';

function requireEnv(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`環境変数 ${name} が設定されていません。`);
  }
  return v.trim();
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(
    d.getUTCHours(),
  )}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function safeIdForFilename(id) {
  const s = String(id ?? '').trim();
  if (!s) return 'row';
  return s.replace(/[^\w\-.]/g, '_').slice(0, 40);
}

async function processRow({ row, spreadsheetId, sheetName, outputFolderId, composer, debugDir }) {
  const { rowNumber, id, position } = row;
  const label = `[row ${rowNumber}${id ? ` / id=${id}` : ''}]`;
  console.log(`${label} 処理開始 (position=${position})`);

  // 入力バリデーション
  const missing = [];
  if (!row.sourceImage1) missing.push('元画像1(B列)');
  if (!row.sourceImage2) missing.push('元画像2(C列)');
  if (!row.overlayImage1) missing.push('被せ画像1(D列)');
  if (!row.overlayImage2) missing.push('被せ画像2(E列)');
  if (missing.length) {
    throw new Error(`必須セルが空です: ${missing.join(', ')}`);
  }

  // 「処理中」に更新（他の並列実行・重複処理を防ぐ）
  await updateStatus({ spreadsheetId, sheetName, rowNumber, status: STATUS.PROCESSING });

  // 4枚ダウンロード（並列）
  console.log(`${label} Drive からダウンロード中...`);
  const [base1, base2, overlay1, overlay2] = await Promise.all([
    downloadFile(row.sourceImage1),
    downloadFile(row.sourceImage2),
    downloadFile(row.overlayImage1),
    downloadFile(row.overlayImage2),
  ]);

  // 合成（シリアル実行の方がメモリ安定）
  console.log(`${label} 合成中...`);
  const out1 = await composer.compose({
    baseImageBuffer: base1,
    overlayImageBuffer: overlay1,
    position,
  });
  const out2 = await composer.compose({
    baseImageBuffer: base2,
    overlayImageBuffer: overlay2,
    position,
  });

  // デバッグ用にローカルにも落としたい場合（DEBUG_OUTPUT_DIR を設定した時のみ）
  if (debugDir) {
    await fs.mkdir(debugDir, { recursive: true });
    await fs.writeFile(path.join(debugDir, `row${rowNumber}_1.png`), out1);
    await fs.writeFile(path.join(debugDir, `row${rowNumber}_2.png`), out2);
  }

  // Drive にアップロード
  console.log(`${label} Drive にアップロード中...`);
  const ts = timestamp();
  const idPart = safeIdForFilename(id || `row${rowNumber}`);
  const [uploaded1, uploaded2] = await Promise.all([
    uploadPng({
      buffer: out1,
      folderId: outputFolderId,
      name: `${idPart}_${ts}_1.png`,
    }),
    uploadPng({
      buffer: out2,
      folderId: outputFolderId,
      name: `${idPart}_${ts}_2.png`,
    }),
  ]);

  // スプシ更新（H, I, G）
  await writeResult({
    spreadsheetId,
    sheetName,
    rowNumber,
    output1Url: uploaded1.url,
    output2Url: uploaded2.url,
    status: STATUS.DONE,
  });
  console.log(`${label} 完了: ${uploaded1.url} , ${uploaded2.url}`);
}

async function main() {
  const spreadsheetId = requireEnv('SPREADSHEET_ID');
  const inputFolderId = process.env.INPUT_FOLDER_ID?.trim() ?? ''; // 現状は参照情報としてログにだけ出す
  const outputFolderId = requireEnv('OUTPUT_FOLDER_ID');
  const sheetName = process.env.SHEET_NAME?.trim() || undefined;
  const debugDir = process.env.DEBUG_OUTPUT_DIR?.trim() || null;

  console.log('=== SNS Image Generator ===');
  console.log(`SPREADSHEET_ID: ${spreadsheetId}`);
  console.log(`INPUT_FOLDER_ID: ${inputFolderId || '(未設定)'}`);
  console.log(`OUTPUT_FOLDER_ID: ${outputFolderId}`);
  console.log(`SHEET_NAME: ${sheetName ?? '(先頭シート)'}`);

  const rows = await fetchRows({ spreadsheetId, sheetName });
  const pending = rows.filter((r) => r.status === STATUS.PENDING);
  console.log(`取得: 全 ${rows.length} 行 / 未処理 ${pending.length} 行`);

  if (pending.length === 0) {
    console.log('処理対象がありません。終了します。');
    return;
  }

  const composer = new Composer();
  await composer.init();

  let okCount = 0;
  let ngCount = 0;
  try {
    for (const row of pending) {
      try {
        await processRow({
          row,
          spreadsheetId,
          sheetName,
          outputFolderId,
          composer,
          debugDir,
        });
        okCount += 1;
      } catch (err) {
        ngCount += 1;
        console.error(`[row ${row.rowNumber}] エラー: ${err.message}`);
        if (err.stack) console.error(err.stack);
        // エラー時も他の行を止めない
        try {
          await writeResult({
            spreadsheetId,
            sheetName,
            rowNumber: row.rowNumber,
            output1Url: row.output1Url ?? '',
            output2Url: row.output2Url ?? '',
            status: STATUS.ERROR,
          });
        } catch (inner) {
          console.error(`[row ${row.rowNumber}] エラー状態の書き込みにも失敗: ${inner.message}`);
        }
      }
    }
  } finally {
    await composer.close();
  }

  console.log(`=== 結果: 成功 ${okCount} 件 / 失敗 ${ngCount} 件 ===`);
  if (ngCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('致命的エラー:', err);
  process.exit(1);
});
