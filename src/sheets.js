import { getSheets } from './auth.js';

export const STATUS = {
  PENDING: '未処理',
  PROCESSING: '処理中',
  DONE: '完了',
  ERROR: 'エラー',
};

const COLUMN_RANGE = 'A:I';

/**
 * ヘッダー行(1行目)を飛ばして、A〜I列を全部読み込む。
 * 返り値は行番号(1-indexed, スプシ上の行番号)と値を持つオブジェクト配列。
 */
export async function fetchRows({ spreadsheetId, sheetName }) {
  const sheets = getSheets();
  const range = sheetName ? `${sheetName}!${COLUMN_RANGE}` : COLUMN_RANGE;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });

  const values = res.data.values ?? [];
  if (values.length <= 1) return [];

  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const raw = values[i] ?? [];
    rows.push({
      rowNumber: i + 1,
      id: raw[0] ?? '',
      sourceImage1: raw[1] ?? '',
      sourceImage2: raw[2] ?? '',
      overlayImage1: raw[3] ?? '',
      overlayImage2: raw[4] ?? '',
      position: (raw[5] ?? '').toString().trim() || 'bottom-right',
      status: (raw[6] ?? '').toString().trim(),
      output1Url: raw[7] ?? '',
      output2Url: raw[8] ?? '',
    });
  }
  return rows;
}

function cellRange({ sheetName, column, rowNumber }) {
  const cell = `${column}${rowNumber}`;
  return sheetName ? `${sheetName}!${cell}` : cell;
}

export async function updateStatus({ spreadsheetId, sheetName, rowNumber, status }) {
  const sheets = getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: cellRange({ sheetName, column: 'G', rowNumber }),
    valueInputOption: 'RAW',
    requestBody: { values: [[status]] },
  });
}

export async function writeResult({
  spreadsheetId,
  sheetName,
  rowNumber,
  output1Url,
  output2Url,
  status,
}) {
  const sheets = getSheets();
  const range = sheetName ? `${sheetName}!G${rowNumber}:I${rowNumber}` : `G${rowNumber}:I${rowNumber}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'RAW',
    requestBody: { values: [[status, output1Url ?? '', output2Url ?? '']] },
  });
}
