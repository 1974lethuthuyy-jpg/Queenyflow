// Tạo biểu tượng app từ build/logo.svg (chạy tay mỗi khi đổi logo; cần Playwright + Chromium trên máy):
//   build/icon.ico      — biểu tượng .exe, shortcut Desktop/Start, bộ cài (16…256 px, mỗi cỡ vẽ thẳng từ SVG nên nét)
//   build/icon.png      — 512 px
//   renderer/logo.svg   — logo ở thanh bên trong app
//   renderer/icon.png   — 256 px, biểu tượng cửa sổ
//   renderer/icon.ico   — bản sao build/icon.ico cho biểu tượng ở khay hệ thống (chạy ngầm)
// Có build/logo-nho.svg (bản giản lược cho cỡ nhỏ) thì dùng nó cho các cỡ ≤ 32 px.
// Cách chạy (trong thư mục phong-chat-ai):  node scripts/tao-icon.js
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const GOC = path.join(__dirname, "..");
const SVG = path.join(GOC, "build", "logo.svg");
const SVG_NHO = path.join(GOC, "build", "logo-nho.svg");
const CO_ICO = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// ICO chứa ảnh PNG cho mọi cỡ (Windows Vista trở lên đọc được).
function taoIco(anh) {
  const dau = Buffer.alloc(6 + 16 * anh.length);
  dau.writeUInt16LE(0, 0);
  dau.writeUInt16LE(1, 2);
  dau.writeUInt16LE(anh.length, 4);
  let viTri = dau.length;
  anh.forEach(({ co, png }, i) => {
    const o = 6 + 16 * i;
    dau.writeUInt8(co >= 256 ? 0 : co, o);
    dau.writeUInt8(co >= 256 ? 0 : co, o + 1);
    dau.writeUInt8(0, o + 2);
    dau.writeUInt8(0, o + 3);
    dau.writeUInt16LE(1, o + 4);
    dau.writeUInt16LE(32, o + 6);
    dau.writeUInt32LE(png.length, o + 8);
    dau.writeUInt32LE(viTri, o + 12);
    viTri += png.length;
  });
  return Buffer.concat([dau, ...anh.map((a) => a.png)]);
}

(async () => {
  const svg = fs.readFileSync(SVG, "utf8");
  const svgNho = fs.existsSync(SVG_NHO) ? fs.readFileSync(SVG_NHO, "utf8") : svg;
  const trinhDuyet = await chromium.launch();
  const trang = await trinhDuyet.newPage({ deviceScaleFactor: 1 });
  const ve = async (co) => {
    const nguon = (co <= 32 ? svgNho : svg).replace(/<svg\b/, `<svg width="${co}" height="${co}"`);
    await trang.setViewportSize({ width: co, height: co });
    await trang.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${nguon}</body></html>`);
    return trang.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: co, height: co } });
  };
  const anh = [];
  for (const co of CO_ICO) anh.push({ co, png: await ve(co) });
  const png512 = await ve(512);
  await trinhDuyet.close();

  const ico = taoIco(anh);
  fs.writeFileSync(path.join(GOC, "build", "icon.ico"), ico);
  fs.writeFileSync(path.join(GOC, "renderer", "icon.ico"), ico);
  fs.writeFileSync(path.join(GOC, "build", "icon.png"), png512);
  fs.writeFileSync(path.join(GOC, "renderer", "icon.png"), anh.find((a) => a.co === 256).png);
  fs.copyFileSync(SVG, path.join(GOC, "renderer", "logo.svg"));
  console.log(`Đã tạo build/icon.ico (${CO_ICO.join(", ")} px), build/icon.png, renderer/icon.png, renderer/icon.ico, renderer/logo.svg`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
