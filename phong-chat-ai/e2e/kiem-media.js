// E2E ảnh / video trong khung chat (phần 1), app thật + Claude Code giả:
//  1) AI gửi ảnh (![…](đường dẫn có dấu cách, tiếng Việt)) và video (đường dẫn trần): hiện ngay trong tin, ảnh tải được,
//     video đọc được thời lượng, tua được (Range 206); ảnh không có thật → "không tìm thấy file".
//  2) Bấm ảnh: xem lớn, Esc đóng. Chuột phải: menu "Hiện trong thư mục" (chạy shell.showItemInFolder), Mở, Sao chép ảnh,
//     Sao chép đường dẫn; video có menu riêng.
//  3) Người dùng gửi ảnh: nút 📎 (hộp chọn file giả), dán ảnh, bỏ một tệp bằng ✕; file không phải media → chèn đường
//     dẫn; Claude Code nhận khối image (ảnh rất nặng được thu nhỏ); tin của người dùng hiện ảnh.
//  4) Ảnh trên mạng không tự tải (thành liên kết); trang không fetch được xta-tep: (CSP). Không lỗi JS.
// Cần ffmpeg. Dùng: xvfb-run -a node e2e/kiem-media.js
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { thuMucTam, taoBaoCao, duLieuMau, phongMau, moApp, guiVaCho, docJsonl, taoVideo, ghiAnh } = require("./chung");

const D = thuMucTam("media");
const TEP = path.join(D, "tep");
const ANH_AI = path.join(TEP, "Ảnh của tôi", "anh ai.png");
const VIDEO_AI = path.join(TEP, "clip thu.webm");
const ANH_MAT = path.join(TEP, "khong-co-that.png");
const GHI = path.join(D, "luot.jsonl");
const { kiem, ket } = taoBaoCao();

(async () => {
  fs.mkdirSync(TEP, { recursive: true });
  taoVideo(VIDEO_AI);
  taoVideo(path.join(TEP, "video.mp4"), { giay: 2 });
  fs.writeFileSync(path.join(TEP, "ghi-chu.txt"), "ghi chú");
  const ud = path.join(D, "ud");
  const { app, w, loi } = await moApp({
    ud,
    duLieu: duLieuMau({ phong: [phongMau("p1", { ten: "Phòng media", quyen: "doc", thuMuc: TEP }), phongMau("p2", { ten: "Chỉ trò chuyện", taoLuc: Date.now() - 1000 })] }),
    env: { XTA_GIA_GHI: GHI, XTA_GIA_ANH: path.join(D, "nhan"), XTA_ANH_AI: ANH_AI, XTA_VIDEO_AI: VIDEO_AI, XTA_ANH_MAT: ANH_MAT },
  });
  await ghiAnh(app, ANH_AI, { rong: 800, cao: 500, kieu: "dac", mau: [200, 120, 40, 255] });
  await ghiAnh(app, path.join(TEP, "nguoi.png"), { rong: 320, cao: 200, kieu: "dac", mau: [40, 160, 220, 255] });
  await ghiAnh(app, path.join(TEP, "lon.jpg"), { rong: 2600, cao: 2000, kieu: "nhieu", jpg: true, chatLuong: 95 });
  const coLon = fs.statSync(path.join(TEP, "lon.jpg")).size;
  // Theo dõi tiến trình chính: menu chuột phải, hiện trong thư mục, mở, hộp chọn file.
  await app.evaluate(({ Menu, shell, dialog }) => {
    globalThis.__ghi = { menu: [], thuMuc: [], mo: [] };
    Menu.buildFromTemplate = ((goc) => (tpl) => {
      globalThis.__ghi.menu.push(tpl.map((m) => m.label || m.type));
      globalThis.__tplCuoi = tpl;
      const m = goc.call(Menu, tpl);
      m.popup = () => {};
      return m;
    })(Menu.buildFromTemplate);
    shell.showItemInFolder = (p) => globalThis.__ghi.thuMuc.push(p);
    shell.openPath = async (p) => (globalThis.__ghi.mo.push(p), "");
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: globalThis.__chonFile || [] });
  });

  // ---------------------------------------------------------------- 1) AI gửi ảnh + video
  const t1 = await guiVaCho(w, "p1", "@claude GUI-ANH cho mình xem");
  kiem(t1 && !t1.loi, "Claude giả trả lời", t1);
  await w.waitForFunction(() => document.querySelectorAll(".khung-phong.dang-chon .tin-claude .media-tin").length >= 2, null, { timeout: 8000 }).catch(() => {});
  await w.waitForFunction(() => [...document.querySelectorAll(".khung-phong.dang-chon .tin-claude .media-anh img")].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 }).catch(() => {});
  await w.waitForFunction(() => [...document.querySelectorAll(".khung-phong.dang-chon .tin-claude video")].every((v) => v.readyState >= 1), null, { timeout: 10000 }).catch(() => {});
  const m1 = await w.evaluate(() => {
    const tin = [...document.querySelectorAll(".khung-phong.dang-chon .tin-claude")].at(-1);
    const img = tin.querySelector(".media-anh img");
    const vid = tin.querySelector(".media-video video");
    return {
      img: img && { src: img.getAttribute("src"), rong: img.naturalWidth, cao: img.naturalHeight, chuThich: img.closest("figure").querySelector("figcaption").textContent },
      video: vid && { src: vid.getAttribute("src"), readyState: vid.readyState, thoiLuong: vid.duration, rong: vid.videoWidth, trongDai: !!vid.closest(".media-dai") },
      thieu: tin.querySelector(".media-thieu")?.textContent || null,
      choConLai: tin.querySelectorAll(".media-cho").length,
    };
  });
  kiem(m1.img?.rong === 800 && m1.img.cao === 500 && /^xta-tep:\/\/tep\/[0-9a-f]{32}\?v=\d+-\d+$/.test(m1.img.src) && /ảnh chụp màn hình · anh ai\.png/.test(m1.img.chuThich), "1) ảnh AI gửi (đường dẫn có dấu cách + tiếng Việt) hiện ngay, đúng kích thước, chú thích", m1.img);
  kiem(m1.video?.readyState >= 1 && Math.abs(m1.video.thoiLuong - 4) < 0.6 && m1.video.rong === 640 && m1.video.trongDai, "1) video AI nhắc bằng đường dẫn trần: trình phát, thời lượng 4 s, 640 px", m1.video);
  kiem(/mất — không tìm thấy file/.test(m1.thieu || "") && m1.choConLai === 0, "1) ảnh không có thật: báo 'không tìm thấy file', không còn chỗ chờ", m1);
  const tua = await w.evaluate(async () => {
    const v = [...document.querySelectorAll(".khung-phong.dang-chon .tin-claude video")].at(-1);
    v.muted = true;
    v.currentTime = 3;
    await new Promise((r) => {
      const t = setTimeout(r, 6000);
      v.addEventListener("seeked", () => (clearTimeout(t), r()), { once: true });
    });
    return { tg: v.currentTime, src: v.src };
  });
  Object.assign(
    tua,
    await app.evaluate(async ({ net }, src) => {
      const r = await net.fetch(src, { headers: { range: "bytes=100-199" } });
      return { st: r.status, cr: r.headers.get("content-range"), dai: (await r.arrayBuffer()).byteLength };
    }, tua.src),
  );
  kiem(tua.tg >= 2.9 && tua.st === 206 && tua.dai === 100 && /^bytes 100-199\/\d+$/.test(tua.cr), "1) tua video được; xta-tep trả 206 đúng đoạn", tua);
  await w.screenshot({ path: path.join(D, "1-ai-gui-anh-video.png") });

  // ---------------------------------------------------------------- 2) Xem lớn, chuột phải
  await w.click(".khung-phong.dang-chon .tin-claude .media-anh img");
  await w.waitForSelector(".xem-media", { timeout: 4000 }).catch(() => {});
  const xem = await w.evaluate(() => ({ co: !!document.querySelector(".xem-media img"), nut: [...document.querySelectorAll(".xem-media-thanh button")].map((b) => b.textContent) }));
  kiem(xem.co && xem.nut.some((t) => /Hiện trong|Mở thư mục|Finder/.test(t)), "2) bấm ảnh: mở xem lớn, có nút hiện trong thư mục", xem);
  await w.click('.xem-media [data-hd="thu-muc"]');
  await w.waitForTimeout(300);
  await w.keyboard.press("Escape");
  await w.waitForTimeout(200);
  kiem(await w.evaluate(() => !document.querySelector(".xem-media")), "2) Esc đóng khung xem lớn", null);
  await w.click(".khung-phong.dang-chon .tin-claude .media-anh img", { button: "right" });
  await w.waitForTimeout(400);
  const menu = await app.evaluate(() => globalThis.__ghi.menu.at(-1));
  kiem(Array.isArray(menu) && /Hiện trong thư mục|Mở thư mục chứa file|Finder/.test(menu[0]) && menu.includes("Sao chép ảnh") && menu.includes("Sao chép đường dẫn") && menu.includes("Mở bằng ứng dụng mặc định"), "2) chuột phải ảnh: Hiện trong thư mục / Mở / Sao chép ảnh / Sao chép đường dẫn", menu);
  await app.evaluate(() => globalThis.__tplCuoi[0].click());
  await app.evaluate(() => globalThis.__tplCuoi.find((m) => m.label === "Sao chép đường dẫn").click());
  await w.waitForTimeout(300);
  const hd = await app.evaluate(async ({ clipboard }) => ({ thuMuc: globalThis.__ghi.thuMuc, chep: await clipboard.readText() }));
  await app.evaluate(() => globalThis.__tplCuoi.find((m) => m.label === "Sao chép ảnh").click());
  await w.waitForTimeout(600);
  const chepAnh = await app.evaluate(async ({ clipboard }) => {
    const ds = await clipboard.read();
    const it = ds.find((x) => x.types.includes("image/png"));
    return { dai: it ? (await (await it.getType("image/png")).arrayBuffer()).byteLength : 0 };
  });
  kiem(chepAnh.dai > 1000, "2) Sao chép ảnh: khay nhớ tạm có ảnh PNG", chepAnh);
  kiem(hd.thuMuc.length === 2 && hd.thuMuc.every((p) => p === hd.chep) && hd.chep.endsWith(path.join("Ảnh của tôi", "anh ai.png")), "2) Hiện trong thư mục (nút + menu) mở đúng file; sao chép đúng đường dẫn", hd);
  await w.click(".khung-phong.dang-chon .tin-claude .media-video video", { button: "right", position: { x: 40, y: 20 } });
  await w.waitForTimeout(300);
  const menuVideo = await app.evaluate(() => globalThis.__ghi.menu.at(-1));
  kiem(Array.isArray(menuVideo) && !menuVideo.includes("Sao chép ảnh") && menuVideo.includes("Lưu một bản sao…"), "2) chuột phải video: menu riêng (không có Sao chép ảnh)", menuVideo);

  // ---------------------------------------------------------------- 3) Người dùng gửi ảnh
  const KHAC = path.join(TEP, "ghi-chu.txt");
  await app.evaluate((_e, ds) => (globalThis.__chonFile = ds), [path.join(TEP, "nguoi.png"), path.join(TEP, "lon.jpg"), path.join(TEP, "video.mp4"), KHAC]);
  kiem(await w.evaluate(() => (document.querySelector(".khung-phong.dang-chon .hang-nut .nut-dinh-kem")?.getBoundingClientRect().width || 0) > 0), "3) có nút 📎 đính kèm trong ô soạn", null);
  await w.click(".khung-phong.dang-chon .nut-dinh-kem");
  await w.waitForTimeout(900);
  const khay = await w.evaluate(() => ({
    muc: [...document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc")].map((m) => ({ img: !!m.querySelector("img"), video: !!m.querySelector("video") })),
    oNhap: document.querySelector(".khung-phong.dang-chon .o-nhap").value,
  }));
  kiem(khay.muc.length === 3 && khay.muc.filter((m) => m.img).length === 2 && khay.muc.filter((m) => m.video).length === 1 && khay.oNhap.includes("ghi-chu.txt"), "3) 📎: 2 ảnh + 1 video vào khay; file .txt chèn đường dẫn vào ô soạn", khay);
  await w.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 120;
    c.height = 80;
    const g = c.getContext("2d");
    g.fillStyle = "#e76f51";
    g.fillRect(0, 0, 120, 80);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "image.png", { type: "image/png" }));
    document.querySelector(".khung-phong.dang-chon .o-nhap").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await w.waitForTimeout(900);
  const thuMucDan = path.join(ud, "anh-dan");
  const fileDan = fs.existsSync(thuMucDan) ? fs.readdirSync(thuMucDan) : [];
  const sauDan = await w.evaluate(() => document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc").length);
  kiem(sauDan === 4 && fileDan.length === 1 && /^anh-dan-.*\.png$/.test(fileDan[0]), "3) dán ảnh: lưu vào thư mục app, thêm vào khay", { khay: sauDan, file: fileDan });
  await w.evaluate(() => [...document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc")].find((m) => m.querySelector("video"))?.querySelector(".khay-tep-bo")?.click());
  await w.waitForTimeout(300);
  kiem((await w.evaluate(() => document.querySelectorAll(".khung-phong.dang-chon .khay-tep-muc").length)) === 3, "3) ✕ bỏ video khỏi khay", null);
  await w.fill(".khung-phong.dang-chon .o-nhap", "@claude xem ảnh nhé");
  const truocLuot = docJsonl(GHI).length;
  const t2 = await guiVaCho(w, "p1", "@claude xem ảnh nhé");
  const l2 = docJsonl(GHI).slice(truocLuot).at(-1);
  kiem(t2 && !t2.loi && /Đã nhận 3 ảnh/.test(t2.text), "3) Claude Code nhận 3 khối ảnh", { t2: t2?.text, anh: l2?.anh });
  const anhLon = l2?.anh?.find((a) => a.file && fs.statSync(a.file).size < coLon && a.mime === "image/jpeg" && a.dai < 3_700_000 * 1.4);
  kiem(coLon > 3_700_000 && !!anhLon, "3) ảnh rất nặng được thu nhỏ trước khi gửi (JPEG, dưới giới hạn)", { coLon, anh: l2?.anh?.map((a) => ({ mime: a.mime, dai: a.dai })) });
  kiem(/\(Attached image: .*nguoi\.png\)/.test(l2?.chu || ""), "3) lời gửi AI ghi đường dẫn ảnh đính kèm", l2?.chu?.slice(-400));
  const tinNguoi = await w.evaluate(() => {
    const t = [...document.querySelectorAll(".khung-phong.dang-chon .tin-nguoi")].at(-1);
    return { anh: t?.querySelectorAll(".media-dinh-kem .media-anh img").length || 0 };
  });
  kiem(tinNguoi.anh === 3, "3) tin của người dùng hiện 3 ảnh đính kèm", tinNguoi);
  await w.screenshot({ path: path.join(D, "3-nguoi-gui.png") });

  // ---------------------------------------------------------------- 4) Ảnh trên mạng, CSP
  const mang = await w.evaluate(async () => {
    const md = window.markdown.render("![x](https://example.com/a.png)");
    let fetchDuoc = true;
    try {
      await fetch(document.querySelector(".media-tin img")?.src || "xta-tep://tep/x");
    } catch {
      fetchDuoc = false;
    }
    return { laLienKet: /<a href="https:\/\/example\.com\/a\.png"/.test(md) && !/<img/.test(md), fetchDuoc };
  });
  kiem(mang.laLienKet, "4) ảnh trên mạng (https) thành liên kết, không tự tải", mang);
  kiem(!mang.fetchDuoc, "4) trang không fetch được xta-tep: (CSP connect-src 'none')", mang);
  kiem(loi.filter((l) => !/Content Security Policy|Refused to connect/.test(l)).length === 0, "4) không có lỗi JS", loi);
  await app.close().catch(() => {});
  process.exit(ket());
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
