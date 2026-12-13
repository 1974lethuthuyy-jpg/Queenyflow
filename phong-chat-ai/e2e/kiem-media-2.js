// E2E ảnh / video (phần 2 — các lỗi sửa sau vòng rà soát 2.5.0), app thật + Claude Code giả:
//  A) Dán ô Excel (khay nhớ tạm có cả chữ lẫn ảnh) bằng Ctrl+V thật → dán CHỮ, không thành ảnh.
//  B) Dán ảnh chụp màn hình (chỉ có ảnh) → vào khay + lưu file; bấm ✕ → file ảnh dán bị xóa.
//  C) Video AI gửi đang phát: vẽ lại phòng / tin mới → vẫn là phần tử cũ, vẫn phát; luồng tin đứng ở cuối.
//  D) AI ghi đè file ảnh (vẽ lại biểu đồ): lần vẽ sau ảnh mới hiện (không dùng lại ảnh cũ).
//  E) Nút trong khung xem lớn dùng đúng nhãn "Hiện trong thư mục" của hệ điều hành.
//  F) Ảnh gửi cho AI: ảnh điện thoại có EXIF xoay 90° → AI nhận ảnh đã xoay đúng; ảnh .png thật ra là JPEG → khai
//     image/jpeg; PNG trong suốt cạnh dài → thu nhỏ, nền trắng; lượt sau (phiên nối tiếp) không gửi lại ảnh cũ.
//  G) Không lỗi JS.
// Cần ffmpeg (tạo video thử). Dùng: xvfb-run -a node e2e/kiem-media-2.js
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { thuMucTam, taoBaoCao, duLieuMau, phongMau, moApp, guiVaCho, docJsonl, taoVideo, taoAnh, ghiAnh } = require("./chung");

const D = thuMucTam("media-2");
const TEP = path.join(D, "tep");
const BIEU_DO = path.join(TEP, "bieu do.png");
const VIDEO = path.join(TEP, "clip.webm");
const GHI = path.join(D, "luot.jsonl");
const { kiem, ket } = taoBaoCao();

// Đoạn APP1 EXIF chỉ có thẻ Orientation.
function doanExif(huong) {
  const tiff = Buffer.alloc(26);
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(huong, 18);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), Buffer.from("Exif\0\0", "latin1"), tiff]);
  app1.writeUInt16BE(app1.length - 2, 2);
  return app1;
}

(async () => {
  fs.mkdirSync(TEP, { recursive: true });
  taoVideo(VIDEO);
  const ud = path.join(D, "ud");
  const { app, w, loi } = await moApp({
    ud,
    duLieu: duLieuMau({ phong: [phongMau("p1", { ten: "Phòng media 2", quyen: "doc", thuMuc: TEP })] }),
    env: { XTA_GIA_GHI: GHI, XTA_GIA_ANH: path.join(D, "nhan"), XTA_BIEU_DO: BIEU_DO, XTA_VIDEO: VIDEO },
  });
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: globalThis.__chonFile || [] });
  });
  await ghiAnh(app, BIEU_DO, { rong: 800, cao: 500, kieu: "dac", mau: [200, 120, 40, 255] });
  await w.evaluate(() => window.PCA.moPhong("p1"));
  await w.waitForTimeout(400);
  const O = ".khung-phong.dang-chon .o-nhap";

  // ---------------------------------------------------------------- A) Dán ô Excel
  const tsv = "Tên\tĐiểm\nAn\t9\nBình\t7";
  const png64 = await taoAnh(app, { rong: 160, cao: 60, kieu: "dac", mau: [255, 255, 255, 255] });
  await app.evaluate(
    async ({ clipboard, ClipboardItem }, { tsv, png64 }) => {
      await clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([tsv], { type: "text/plain" }),
          "text/html": new Blob(["<table><tr><td>Tên</td></tr></table>"], { type: "text/html" }),
          "image/png": new Blob([Buffer.from(png64, "base64")], { type: "image/png" }),
        }),
      ]);
    },
    { tsv, png64 },
  );
  await w.fill(O, "");
  await w.focus(O);
  await w.keyboard.press("Control+V");
  await w.waitForTimeout(700);
  const sauExcel = await w.evaluate((O) => ({ o: document.querySelector(O).value, khay: document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc").length }), O);
  const thuMucDan = path.join(ud, "anh-dan");
  const fileDan = () => (fs.existsSync(thuMucDan) ? fs.readdirSync(thuMucDan) : []);
  kiem(sauExcel.o.includes("Tên\tĐiểm") && sauExcel.khay === 0 && fileDan().length === 0, "A) dán ô Excel (chữ + ảnh của vùng chọn): dán CHỮ, không thêm ảnh", { ...sauExcel, file: fileDan() });

  // ---------------------------------------------------------------- B) Dán ảnh chụp màn hình rồi ✕
  await app.evaluate(async ({ clipboard, ClipboardItem }, png64) => {
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([Buffer.from(png64, "base64")], { type: "image/png" }) })]);
  }, png64);
  await w.fill(O, "");
  await w.focus(O);
  await w.keyboard.press("Control+V");
  await w.waitForTimeout(900);
  const sauDan = { khay: await w.evaluate(() => document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc").length), file: fileDan() };
  kiem(sauDan.khay === 1 && sauDan.file.length === 1, "B) dán ảnh chụp màn hình: vào khay, lưu 1 file ảnh dán", sauDan);
  await w.click(".khung-phong.dang-chon .khay-tep-bo");
  await w.waitForTimeout(700);
  const sauBo = { khay: await w.evaluate(() => document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc").length), file: fileDan() };
  kiem(sauBo.khay === 0 && sauBo.file.length === 0, "B) bấm ✕ bỏ ảnh dán: file ảnh dán bị xóa", sauBo);

  // ---------------------------------------------------------------- C) Video đang phát qua các lần vẽ lại
  const t1 = await guiVaCho(w, "p1", "@claude GUI-VIDEO");
  kiem(t1 && !t1.loi, "Claude giả trả lời (ảnh + video)", t1);
  await w.waitForFunction(() => document.querySelector(".khung-phong.dang-chon .tin-claude video")?.readyState >= 1, null, { timeout: 10000 }).catch(() => {});
  const cachDay = () =>
    w.evaluate(() => {
      const l = document.querySelector(".khung-phong.dang-chon .luong-tin");
      return Math.round(l.scrollHeight - l.scrollTop - l.clientHeight);
    });
  await w.evaluate(() => {
    const p = window.PCA.phong("p1");
    for (let i = 0; i < 30; i++) p.tinNhan.unshift({ id: `cu${i}`, tu: "nguoi", text: `tin cũ ${i}\n\ndòng hai`, luc: Date.now() - 1e6 });
    window.PCA.capNhatPhong("p1", "tin");
  });
  await w.waitForTimeout(1200);
  const cach1 = await cachDay();
  await w.evaluate(() => window.PCA.capNhatPhong("p1", "tin"));
  await w.waitForTimeout(800);
  const cach2 = await cachDay();
  kiem(cach1 < 50 && cach2 < 50, "C) luồng tin có ảnh + video: vẽ (lần đầu và vẽ lại) vẫn đứng ở cuối", { cach1, cach2 });
  const batDau = await w.evaluate(async () => {
    const v = document.querySelector(".khung-phong.dang-chon .tin-claude video");
    window.__v = v;
    v.muted = true;
    v.loop = true; // clip thử chỉ dài 4 s
    v.currentTime = 1;
    await v.play().catch((e) => e.message);
    await new Promise((r) => setTimeout(r, 400));
    return { phat: !v.paused, tg: v.currentTime };
  });
  await w.evaluate(() => window.PCA.capNhatPhong("p1", "tin"));
  await w.waitForTimeout(500);
  const sauVe = await w.evaluate(() => {
    const v = document.querySelector(".khung-phong.dang-chon .tin-claude video");
    return { cungPhanTu: v === window.__v, trongTrang: document.contains(window.__v), phat: !window.__v.paused, tg: window.__v.currentTime };
  });
  kiem(batDau.phat && sauVe.cungPhanTu && sauVe.trongTrang && sauVe.phat && sauVe.tg >= 1, "C) vẽ lại phòng: video vẫn là phần tử cũ, vẫn phát, không về 0:00", { batDau, sauVe });
  const t2 = await guiVaCho(w, "p1", "@claude câu khác");
  const sauTin = await w.evaluate(() => {
    const v = document.querySelector(".khung-phong.dang-chon .tin-claude video");
    return { cungPhanTu: v === window.__v, phat: !window.__v.paused };
  });
  // (clip lặp vòng nên thời điểm có thể đã quay vòng; bị tạo lại thì là phần tử khác và đang dừng)
  kiem(t2 && sauTin.cungPhanTu && sauTin.phat, "C) gửi tin mới, AI trả lời (phòng vẽ lại nhiều lần): video vẫn phát tiếp", sauTin);
  await w.evaluate(() => window.__v.pause());

  // ---------------------------------------------------------------- D) Ảnh bị ghi đè
  const rongDau = await w.evaluate(() => document.querySelector(".khung-phong.dang-chon .tin-claude .media-anh img")?.naturalWidth);
  await ghiAnh(app, BIEU_DO, { rong: 300, cao: 200, kieu: "dac", mau: [40, 200, 40, 255] });
  await w.waitForTimeout(4500);
  await w.evaluate(() => window.PCA.capNhatPhong("p1", "tin"));
  await w.waitForFunction(() => [...document.querySelectorAll(".khung-phong.dang-chon .tin-claude .media-anh img")].every((i) => i.complete && i.naturalWidth === 300), null, { timeout: 6000 }).catch(() => {});
  const sauGhiDe = await w.evaluate(() => [...document.querySelectorAll(".khung-phong.dang-chon .tin-claude .media-anh img")].map((i) => ({ rong: i.naturalWidth, src: i.getAttribute("src") })));
  kiem(rongDau === 800 && sauGhiDe.length >= 1 && sauGhiDe.every((x) => x.rong === 300), "D) AI ghi đè file ảnh: lần vẽ sau hiện ảnh mới (300 px), không dùng lại ảnh cũ", { rongDau, sauGhiDe });

  // ---------------------------------------------------------------- E) Nhãn nút trong khung xem lớn
  await w.click(".khung-phong.dang-chon .tin-claude .media-anh img");
  await w.waitForSelector(".xem-media", { timeout: 4000 }).catch(() => {});
  const nhan = await w.evaluate(async () => ({ nut: document.querySelector('.xem-media [data-hd="thu-muc"]')?.textContent, ten: (await window.api.thongTinApp()).tenHienThuMuc }));
  kiem(nhan.nut && nhan.nut === nhan.ten, "E) khung xem lớn: nút dùng đúng nhãn của hệ điều hành", nhan);
  await w.keyboard.press("Escape");

  // ---------------------------------------------------------------- F) Ảnh gửi cho AI
  const DT = path.join(TEP, "dien-thoai.jpg");
  const jpg = Buffer.from(await taoAnh(app, { rong: 2400, cao: 1200, kieu: "hai-nua", mau: [0, 0, 255, 255], mau2: [255, 0, 0, 255], jpg: true }), "base64");
  fs.writeFileSync(DT, Buffer.concat([jpg.subarray(0, 2), doanExif(6), jpg.subarray(2)]));
  const SAI_DUOI = path.join(TEP, "that-ra-jpeg.png");
  fs.writeFileSync(SAI_DUOI, Buffer.from(await taoAnh(app, { rong: 64, cao: 64, kieu: "dac", mau: [10, 20, 30, 255], jpg: true }), "base64"));
  const TRONG = await ghiAnh(app, path.join(TEP, "trong-suot.png"), { rong: 600, cao: 2400, kieu: "trong" });
  await app.evaluate((_e, ds) => (globalThis.__chonFile = ds), [DT, SAI_DUOI, TRONG]);
  await w.click(".khung-phong.dang-chon .nut-dinh-kem");
  await w.waitForTimeout(900);
  const truocLuot = docJsonl(GHI).length;
  const t3 = await guiVaCho(w, "p1", "@claude xem 3 ảnh này");
  const l3 = docJsonl(GHI).slice(truocLuot).at(-1);
  const giai = l3
    ? await app.evaluate(
        ({ nativeImage }, ds) =>
          ds.map((a) => {
            const im = nativeImage.createFromPath(a.file);
            const { width, height } = im.getSize();
            const bmp = im.toBitmap();
            const px = (x, y) => [...bmp.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
            return { mime: a.mime, width, height, tren: px(width >> 1, 4), duoi: px(width >> 1, height - 5), giua: px(width >> 1, height >> 1) };
          }),
        l3.anh,
      )
    : [];
  const [dt, sd, ts] = giai;
  const gan = (a, b) => a && a.every((v, i) => Math.abs(v - b[i]) < 60);
  kiem(t3 && !t3.loi && giai.length === 3, "F) Claude nhận đủ 3 ảnh", { t3, giai });
  kiem(dt && dt.mime === "image/jpeg" && dt.height === 1568 && dt.width === 784 && gan(dt.tren, [0, 0, 255]) && gan(dt.duoi, [255, 0, 0]), "F) ảnh điện thoại EXIF xoay 90°: AI nhận ảnh đứng 784×1568, đã xoay đúng", dt);
  kiem(sd && sd.mime === "image/jpeg" && sd.width === 64, "F) file .png thật ra là JPEG: khai image/jpeg", sd);
  kiem(ts && ts.mime === "image/jpeg" && ts.height === 1568 && gan(ts.giua, [255, 255, 255]), "F) PNG trong suốt cạnh dài 2400: thu nhỏ còn 1568, nền trắng (không đen)", ts);
  const t4 = await guiVaCho(w, "p1", "@claude còn gì nữa không");
  const l4 = docJsonl(GHI).at(-1);
  kiem(t4 && l4 && l4.anh.length === 0 && l4.a.includes("--resume"), "F) lượt sau (phiên nối tiếp): không gửi lại ảnh cũ", l4 && { anh: l4.anh.length, resume: l4.a.includes("--resume") });

  kiem(loi.length === 0, "G) không có lỗi JS trong giao diện", loi);
  await w.screenshot({ path: path.join(D, "cuoi.png") });
  await app.close().catch(() => {});
  process.exit(ket());
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
