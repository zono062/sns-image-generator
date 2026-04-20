import { Readable } from 'node:stream';
import { getDrive } from './auth.js';

/**
 * Google Drive の「ファイルURL」または「ファイルID」から、ファイルIDだけを抽出する。
 * 対応する形式の例:
 *   - https://drive.google.com/file/d/{ID}/view?usp=sharing
 *   - https://drive.google.com/open?id={ID}
 *   - https://drive.google.com/uc?id={ID}&export=download
 *   - {ID} そのまま
 */
export function extractFileId(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (!s) return null;

  // /file/d/{ID}/... 形式
  const m1 = s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m1) return m1[1];

  // ?id={ID} or &id={ID} 形式
  const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m2) return m2[1];

  // /d/{ID}/ 形式（Google Docsなど）
  const m3 = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m3) return m3[1];

  // URLでなく、IDそのものと思われる
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;

  return null;
}

/**
 * Drive からファイルをダウンロードして Buffer で返す。
 */
export async function downloadFile(fileIdOrUrl) {
  const fileId = extractFileId(fileIdOrUrl);
  if (!fileId) {
    throw new Error(`DriveのファイルID/URLとして解釈できませんでした: ${fileIdOrUrl}`);
  }
  const drive = getDrive();
  const res = await drive.files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'arraybuffer' },
  );
  return Buffer.from(res.data);
}

/**
 * PNG の Buffer を Drive の指定フォルダにアップロードし、URLを返す。
 */
export async function uploadPng({ buffer, folderId, name }) {
  const drive = getDrive();
  const fileMetadata = {
    name,
    parents: [folderId],
    mimeType: 'image/png',
  };
  const media = {
    mimeType: 'image/png',
    body: Readable.from(buffer),
  };
  const created = await drive.files.create({
    requestBody: fileMetadata,
    media,
    fields: 'id, webViewLink, webContentLink',
    supportsAllDrives: true,
  });

  const fileId = created.data.id;

  // 閲覧用の共有リンクを有効化（リンクを知っている全員が閲覧可能）
  try {
    await drive.permissions.create({
      fileId,
      requestBody: { role: 'reader', type: 'anyone' },
      supportsAllDrives: true,
    });
  } catch (err) {
    console.warn(`[drive] 共有権限の付与に失敗（処理は続行）: ${err.message}`);
  }

  // webViewLink がなければ従来形式のURLを組み立てる
  const url = created.data.webViewLink ?? `https://drive.google.com/file/d/${fileId}/view`;
  return { id: fileId, url };
}
