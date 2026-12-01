// Cầu nhạc GIẢ — thay nhac-windows.ps1 khi chạy thử trên máy không phải Windows (E2E Linux). Nói đúng giao thức của
// script thật (JSON từng dòng; stdout chỉ ASCII, ký tự khác viết \uXXXX). KHÔNG đóng gói (build.files không có test/);
// nhac-windows.js chỉ dùng khi app chưa đóng gói và có biến XTA_NHAC_GIA, chạy bằng process.execPath + ELECTRON_RUN_AS_NODE.
//
//   XTA_NHAC_GIA=1                    kịch bản chuẩn: Chrome đang phát "Nơi này có anh – Sơn Tùng M-TP 🎵" (có ảnh bìa),
//                                     Cốc Cốc tạm dừng, Edge tạm dừng, "browser.exe" tạm dừng, phiên của chính app
//   XTA_NHAC_GIA=khong-ho-tro:<mã>    báo không hỗ trợ (vd. windows-cu) rồi thoát như script thật
//   XTA_NHAC_GIA_LOG=<file>           ghi mọi lệnh nhận được (mỗi dòng một JSON), thêm {"batDau":pid} lúc mở và
//                                     {"hetStdin":true} khi stdin đóng
//   XTA_NHAC_GIA_DIEU_KHIEN=<file>    E2E ghi hành động vào đây (mỗi dòng một JSON):
//        {"phatNen":"Chrome"}   một tab nền của Chrome bắt đầu phát (Chrome chỉ có MỘT phiên cho mọi tab: tạm dừng tab
//                               đang hiện thì tab nền nổi lên thay — đúng lý do "Tắt hết" phải lặp)
//        {"doiBai":"Chrome"}    phiên chuyển sang bài kế
//      Hành động từ file này gửi trạng thái NGAY, kể cả khi đang nghỉ (giả một lần quét tới muộn sau khi cửa sổ ẩn) —
//      để E2E kiểm giao diện không vẽ gì khi cửa sổ ẩn.
"use strict";
const fs = require("node:fs");
const zlib = require("node:zlib");

const KICH_BAN = String(process.env.XTA_NHAC_GIA || "1");
const LOG = process.env.XTA_NHAC_GIA_LOG || "";
const DIEU_KHIEN = process.env.XTA_NHAC_GIA_DIEU_KHIEN || "";

const ghiLog = (o) => {
  if (!LOG) return;
  try {
    fs.appendFileSync(LOG, `${JSON.stringify(o)}\n`);
  } catch {
    // không ghi được log: vẫn chạy
  }
};
let lucGui = Date.now();
const gui = (o) => {
  // JSON.stringify để nguyên chữ có dấu / emoji: đổi mọi đơn vị UTF-16 ngoài 0x20–0x7E thành \uXXXX như script thật.
  const s = JSON.stringify(o).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  process.stdout.write(`${s}\n`);
  lucGui = Date.now();
};

ghiLog({ batDau: process.pid, kichBan: KICH_BAN });

if (KICH_BAN.startsWith("khong-ho-tro:")) {
  gui({ t: "khong-ho-tro", ma: KICH_BAN.slice("khong-ho-tro:".length) || "windows-cu", chiTiet: "cau gia" });
  process.exit(2);
}

// ---------------------------------------------------------------- ảnh bìa PNG tự vẽ (không cần file)
const BANG_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = BANG_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function anhPng([r1, g1, b1], [r2, g2, b2], co = 96) {
  const hang = co * 3 + 1;
  const tho = Buffer.alloc(hang * co);
  for (let y = 0; y < co; y++) {
    tho[y * hang] = 0;
    for (let x = 0; x < co; x++) {
      const t = (x + y) / (2 * co - 2);
      const tron = (x - co * 0.62) ** 2 + (y - co * 0.38) ** 2 < (co * 0.2) ** 2 ? 0.35 : 0; // một vầng sáng
      const o = y * hang + 1 + x * 3;
      tho[o] = Math.min(255, Math.round(r1 + (r2 - r1) * t + 255 * tron * 0.5));
      tho[o + 1] = Math.min(255, Math.round(g1 + (g2 - g1) * t + 255 * tron * 0.5));
      tho[o + 2] = Math.min(255, Math.round(b1 + (b2 - b1) * t + 255 * tron * 0.5));
    }
  }
  const khoi = (loai, duLieu) => {
    const dai = Buffer.alloc(4);
    dai.writeUInt32BE(duLieu.length);
    const td = Buffer.concat([Buffer.from(loai, "ascii"), duLieu]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([dai, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(co, 0);
  ihdr.writeUInt32BE(co, 4);
  ihdr[8] = 8; // 8 bit
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), khoi("IHDR", ihdr), khoi("IDAT", zlib.deflateSync(tho)), khoi("IEND", Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- các phiên giả
const bai = (tieuDe, ngheSi, mau) => ({ tieuDe, ngheSi, mau });
const PHIEN = [
  {
    id: "Chrome",
    trangThai: "Playing",
    hienTai: true,
    i: 0,
    ds: [
      bai("Nơi này có anh – Sơn Tùng M-TP 🎵", "Sơn Tùng M-TP", [
        [124, 92, 255],
        [255, 110, 160],
      ]),
      bai("Hãy trao cho anh", "Sơn Tùng M-TP ft. Snoop Dogg", [
        [255, 150, 60],
        [220, 40, 90],
      ]),
      bai("Chúng ta của tương lai", "Sơn Tùng M-TP", [
        [40, 170, 220],
        [30, 60, 160],
      ]),
    ],
    // tab nền (cùng một phiên Chrome): bắt đầu phát khi E2E ghi {"phatNen":"Chrome"}
    nen: { bai: bai("Lạc trôi", "Sơn Tùng M-TP", [
      [30, 200, 150],
      [20, 90, 120],
    ]), trangThai: "Paused" },
  },
  { id: "CocCoc", trangThai: "Paused", hienTai: false, i: 0, ds: [bai("Chúng ta của hiện tại", "Sơn Tùng M-TP", null), bai("Muộn rồi mà sao còn", "Sơn Tùng M-TP", null)] },
  { id: "MSEdge", trangThai: "Paused", hienTai: false, i: 0, ds: [bai("Bản tin buổi sáng", "VTV24", null)] },
  { id: "browser.exe", trangThai: "Paused", hienTai: false, i: 0, ds: [bai("Video không tên", "", null)] },
  { id: "vn.queenyflow.xomtroai", trangThai: "Paused", hienTai: false, i: 0, ds: [bai("Phiên của chính app (phải bị bỏ)", "", null)] },
];
const timPhien = (id) => PHIEN.find((p) => p.id === id);
const baiCua = (p) => p.ds[p.i];

function trangThai() {
  return PHIEN.map((p) => ({
    id: p.id,
    tieuDe: baiCua(p).tieuDe,
    ngheSi: baiCua(p).ngheSi,
    album: "",
    trangThai: p.trangThai,
    phat: true,
    dung: true,
    tiep: p.ds.length > 1,
    lui: p.ds.length > 1,
    hienTai: p.hienTai,
  }));
}

let cu = "";
const khoaAnh = new Map();
function guiTrangThai(ep = false) {
  const ds = trangThai();
  const j = JSON.stringify(ds);
  if (j !== cu || ep) {
    cu = j;
    gui({ t: "trang-thai", phien: ds });
  }
  for (const p of PHIEN) {
    const b = baiCua(p);
    const khoa = `${b.tieuDe}|${b.ngheSi}`;
    if (!b.mau || khoaAnh.get(p.id) === khoa) continue;
    khoaAnh.set(p.id, khoa);
    gui({ t: "anh", id: p.id, tieuDe: b.tieuDe, ngheSi: b.ngheSi, mime: "image/png", b64: anhPng(b.mau[0], b.mau[1]).toString("base64") });
  }
}

// Chrome: tạm dừng tab đang hiện mà tab nền còn phát → phiên chuyển sang tab nền (đang phát).
function tamDung(p) {
  if (p.trangThai !== "Playing") return false;
  p.trangThai = "Paused";
  if (p.nen && p.nen.trangThai === "Playing") {
    const cuBai = baiCua(p);
    p.ds[p.i] = p.nen.bai;
    p.nen = { bai: cuBai, trangThai: "Paused" };
    p.trangThai = "Playing";
  }
  return true;
}

function thucHien(l) {
  if (l.lenh === "tam-dung-het") {
    let soDung = 0;
    for (const id of Array.isArray(l.chiId) ? l.chiId : []) {
      const p = timPhien(id);
      if (p && tamDung(p)) soDung++;
    }
    return { ok: true, loi: null, soDung };
  }
  const p = timPhien(l.phien);
  if (!p) return { ok: false, loi: "khong-thay-phien" };
  switch (l.lenh) {
    case "phat":
      p.trangThai = "Playing";
      break;
    case "tam-dung":
      tamDung(p);
      break;
    case "doi":
      if (p.trangThai === "Playing") tamDung(p);
      else p.trangThai = "Playing";
      break;
    case "tiep":
      p.i = (p.i + 1) % p.ds.length;
      break;
    case "lui":
      p.i = (p.i - 1 + p.ds.length) % p.ds.length;
      break;
    default:
      return { ok: false, loi: "lenh-la" };
  }
  for (const x of PHIEN) x.hienTai = x === p;
  return { ok: true, loi: null };
}

// ---------------------------------------------------------------- vòng lặp
let nghi = false;
let henQuet = null;
const quetSau = (ms) => {
  clearTimeout(henQuet);
  henQuet = setTimeout(() => {
    if (!nghi) guiTrangThai();
  }, ms);
};
gui({ t: "san-sang", pid: process.pid, ps: "gia", build: 22631, anh: true });
guiTrangThai();
setInterval(() => {
  if (!nghi && Date.now() - lucGui >= 10_000) gui({ t: "song" });
}, 1000);

let dem = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (manh) => {
  dem += manh;
  let i;
  while ((i = dem.indexOf("\n")) >= 0) {
    const dong = dem.slice(0, i).trim();
    dem = dem.slice(i + 1);
    if (!dong) continue;
    let l;
    try {
      l = JSON.parse(dong);
    } catch {
      ghiLog({ hong: dong.slice(0, 200) });
      continue;
    }
    ghiLog(l);
    if (l.lenh === "thoat") process.exit(0);
    else if (l.lenh === "nghi") nghi = true;
    else if (l.lenh === "tiep-tuc") {
      nghi = false;
      quetSau(0);
    } else if (l.lenh === "nhip" || l.lenh === "dat-lai") quetSau(0);
    else {
      gui({ t: "ket-qua", id: l.id, ...thucHien(l) });
      quetSau(100); // script thật quét lại 300 ms sau lệnh
    }
  }
});
process.stdin.on("end", () => {
  ghiLog({ hetStdin: true });
  process.exit(0);
});

// Hành động kịch bản từ E2E (file điều khiển): gửi trạng thái ngay, kể cả khi đang nghỉ.
if (DIEU_KHIEN) {
  let daDoc = 0;
  try {
    daDoc = fs.readFileSync(DIEU_KHIEN, "utf8").split("\n").filter(Boolean).length;
  } catch {
    daDoc = 0;
  }
  fs.watchFile(DIEU_KHIEN, { interval: 150 }, () => {
    let dong = [];
    try {
      dong = fs.readFileSync(DIEU_KHIEN, "utf8").split("\n").filter(Boolean);
    } catch {
      return;
    }
    for (const d of dong.slice(daDoc)) {
      let hd;
      try {
        hd = JSON.parse(d);
      } catch {
        continue;
      }
      ghiLog({ dieuKhien: hd });
      if (hd.phatNen && timPhien(hd.phatNen)?.nen) timPhien(hd.phatNen).nen.trangThai = "Playing";
      if (hd.doiBai && timPhien(hd.doiBai)) {
        const p = timPhien(hd.doiBai);
        p.i = (p.i + 1) % p.ds.length;
      }
      guiTrangThai(true);
    }
    daDoc = dong.length;
  });
}
