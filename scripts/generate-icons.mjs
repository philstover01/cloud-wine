// Regenerates the app icons from DESIGN.md's rules. The PNGs are committed, so
// this only needs running when the icon design changes.
//
// Playwright is deliberately not a project dependency. Run with:
//   npx --yes -p playwright node scripts/generate-icons.mjs
// (and `npx playwright install chromium` once, if no browser is installed).
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const font = readFileSync(
  join(root, "node_modules/@fontsource/parisienne/files/parisienne-latin-400-normal.woff2"),
).toString("base64");

const BURGUNDY = "#6B1F3A";
const CANVAS = "#F3F6FA";

/**
 * stacked: "Cloud" over "Wine" (above 32px). Otherwise the "CW" fallback.
 * rounded: rounded square on a transparent background. Full-bleed icons
 * (Apple touch, maskable) are left square because the platform masks them.
 * scale: text size as a fraction of the icon; smaller for the maskable safe zone.
 */
const icons = [
  { out: "app/icon.png", size: 32, stacked: false, rounded: true, scale: 0.58, stroke: 0.4 },
  { out: "app/apple-icon.png", size: 180, stacked: true, rounded: false, scale: 0.36 },
  { out: "public/icons/icon-192.png", size: 192, stacked: true, rounded: true, scale: 0.38 },
  { out: "public/icons/icon-512.png", size: 512, stacked: true, rounded: true, scale: 0.38 },
  { out: "public/icons/icon-maskable-512.png", size: 512, stacked: true, rounded: false, scale: 0.3 },
];

function html({ size, stacked, rounded, scale, stroke = 0 }) {
  const text = stacked ? "<span>Cloud</span><span>Wine</span>" : "<span>CW</span>";
  return `<!doctype html><html><head><style>
    @font-face { font-family: "Parisienne"; src: url(data:font/woff2;base64,${font}) format("woff2"); }
    html, body { margin: 0; background: transparent; }
    .icon {
      width: ${size}px; height: ${size}px; box-sizing: border-box;
      background: ${BURGUNDY}; color: ${CANVAS};
      border-radius: ${rounded ? Math.round(size * 0.22) : 0}px;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      font-family: "Parisienne"; font-size: ${Math.round(size * scale)}px; line-height: 0.95;
      padding-top: ${Math.round(size * 0.03)}px;
      /* A hairline stroke keeps the script legible at tab-icon size. */
      -webkit-text-stroke: ${stroke}px ${CANVAS};
    }
  </style></head><body><div class="icon">${text}</div></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const icon of icons) {
  await page.setViewportSize({ width: icon.size, height: icon.size });
  await page.setContent(html(icon));
  await page.evaluate(() => document.fonts.ready);
  const out = join(root, icon.out);
  await mkdir(dirname(out), { recursive: true });
  await page.locator(".icon").screenshot({ path: out, omitBackground: true });
  console.log(`wrote ${icon.out}`);
}
await browser.close();
