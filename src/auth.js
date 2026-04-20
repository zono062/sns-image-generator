import fs from 'node:fs';
import { google } from 'googleapis';

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
];

function loadCredentials() {
  const inline = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (inline && inline.trim().length > 0) {
    try {
      return JSON.parse(inline);
    } catch (err) {
      throw new Error(
        'GOOGLE_SERVICE_ACCOUNT_JSON のJSONパースに失敗しました。値を確認してください。: ' + err.message,
      );
    }
  }

  const path = process.env.SERVICE_ACCOUNT_JSON_PATH;
  if (path && path.trim().length > 0) {
    if (!fs.existsSync(path)) {
      throw new Error(`サービスアカウントJSONが見つかりません: ${path}`);
    }
    return JSON.parse(fs.readFileSync(path, 'utf8'));
  }

  throw new Error(
    'GOOGLE_SERVICE_ACCOUNT_JSON または SERVICE_ACCOUNT_JSON_PATH のいずれかを設定してください。',
  );
}

let cachedAuth = null;

export function getAuth() {
  if (cachedAuth) return cachedAuth;
  const creds = loadCredentials();
  cachedAuth = new google.auth.GoogleAuth({
    credentials: creds,
    scopes: SCOPES,
  });
  return cachedAuth;
}

export function getSheets() {
  return google.sheets({ version: 'v4', auth: getAuth() });
}

export function getDrive() {
  return google.drive({ version: 'v3', auth: getAuth() });
}
