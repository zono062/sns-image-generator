import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.resolve(__dirname, '../templates/base.html');

const VALID_POSITIONS = new Set([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
]);

const CANVAS_SIZE = 1080;

/**
 * 画像バッファを data URL に変換（HTML 内に埋め込むため）。
 * 画像形式は PNG/JPEG どちらでも表示側で問題ないので image/png を仮に指定しておく。
 * ブラウザは magic bytes で実形式を判定するので問題ない。
 */
function toDataUrl(buffer) {
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function loadTemplate() {
  return fs.readFile(TEMPLATE_PATH, 'utf8');
}

function renderTemplate(template, { baseImageBuffer, overlayImageBuffer, position }) {
  const pos = VALID_POSITIONS.has(position) ? position : 'bottom-right';
  return template
    .replaceAll('{{BASE_IMAGE_DATA_URL}}', toDataUrl(baseImageBuffer))
    .replaceAll('{{OVERLAY_IMAGE_DATA_URL}}', toDataUrl(overlayImageBuffer))
    .replaceAll('{{OVERLAY_POSITION}}', pos);
}

/**
 * Composer クラス。
 * 同じ Playwright ブラウザインスタンスを使い回すため、
 * `const composer = new Composer(); await composer.init();` して
 * 複数回 compose() した後に `await composer.close()` する想定。
 */
export class Composer {
  constructor() {
    this.browser = null;
    this.template = null;
  }

  async init() {
    if (!this.browser) {
      this.browser = await chromium.launch({ args: ['--no-sandbox'] });
    }
    if (!this.template) {
      this.template = await loadTemplate();
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  /**
   * 元画像 + 被せ画像を合成した PNG を Buffer で返す。
   */
  async compose({ baseImageBuffer, overlayImageBuffer, position }) {
    if (!this.browser) await this.init();

    const html = renderTemplate(this.template, {
      baseImageBuffer,
      overlayImageBuffer,
      position,
    });

    const context = await this.browser.newContext({
      viewport: { width: CANVAS_SIZE, height: CANVAS_SIZE },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    try {
      await page.setContent(html, { waitUntil: 'networkidle' });
      // 画像デコードの完了を保険として待つ
      await page.evaluate(async () => {
        const imgs = Array.from(document.images);
        await Promise.all(
          imgs.map((img) =>
            img.complete && img.naturalWidth > 0
              ? Promise.resolve()
              : new Promise((resolve, reject) => {
                  img.onload = () => resolve();
                  img.onerror = () => reject(new Error('image failed to load'));
                }),
          ),
        );
      });
      const buffer = await page.screenshot({
        type: 'png',
        omitBackground: false,
        clip: { x: 0, y: 0, width: CANVAS_SIZE, height: CANVAS_SIZE },
      });
      return buffer;
    } finally {
      await page.close();
      await context.close();
    }
  }
}
