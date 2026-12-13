// Mô-đun tiến trình chính — xem phần "mô-đun tính năng" trong main.js.
// dangKy(ngCanh): ngCanh = { app, ipcMain, layCuaSo(), nguoiGuiHopLe(e), guiLen(kenh, duLieu), docDuLieu(), thuMucApp(),
//   khiDonDep: Set<() => void>, khiDoiCuaSo: Set<({ an, focus }) => void> }.
//
// Trình duyệt riêng của phòng (🌐): app tự mở Edge / Chrome / Cốc Cốc với HỒ SƠ RIÊNG theo phòng và một cổng điều khiển
// CDP cục bộ (cổng ngẫu nhiên), rồi đưa endpoint cho Playwright MCP (--cdp-endpoint, cli.js). Tiến trình chính cũng nối
// CDP vào đó để chiếu hình (Page.startScreencast) lên bảng "Trình duyệt" trong app và chuyển chuột / phím khi người dùng
// giành quyền điều khiển. Trình duyệt sống qua các lượt; đóng khi tắt 🌐, xóa phòng, thoát app hoặc rảnh 15 phút.
//
// AN TOÀN: cổng debug CHỈ thuộc về trình duyệt riêng này. Tuyệt đối không bật cho chính Electron — trang giao diện có
// window.api (ghi cấu hình lệnh rồi gọi AI = chạy file tùy ý), lộ qua CDP là mất máy. Không mở cổng cho origin từ xa,
// không đổi địa chỉ nghe (mặc định 127.0.0.1), không dùng hồ sơ mặc định của người dùng.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const cdpKetNoi = require("./cdp-ket-noi");
const cli = require("./cli");

// ---------------------------------------------------------------- phần thuần (có kiểm thử)

const LOAI = {
  edge: { ten: "Microsoft Edge", goc: ["PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"], duoi: ["Microsoft", "Edge", "Application", "msedge.exe"], hauTo: "" },
  chrome: { ten: "Google Chrome", goc: ["PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"], duoi: ["Google", "Chrome", "Application", "chrome.exe"], hauTo: "-chrome" },
  coccoc: { ten: "Cốc Cốc", goc: ["LOCALAPPDATA", "PROGRAMFILES"], duoi: ["CocCoc", "Browser", "Application", "browser.exe"], hauTo: "-coccoc" },
};

// caiDat.trinhDuyet: loại trình duyệt, "chỉ hiện trong app" (headless), tự đóng khi rảnh, bề rộng bảng xem (px).
const CAI_DAT_MAC_DINH = Object.freeze({ loai: "edge", an: false, tuDong: true, rong: 520 });
const RONG_BANG = [360, 900];

function chuanHoaCaiDat(cu) {
  const c = cu && typeof cu === "object" ? cu : {};
  const rong = Math.round(Number(c.rong));
  return {
    loai: Object.hasOwn(LOAI, c.loai) ? c.loai : CAI_DAT_MAC_DINH.loai,
    an: c.an === true,
    tuDong: c.tuDong !== false,
    rong: Number.isFinite(rong) ? Math.min(RONG_BANG[1], Math.max(RONG_BANG[0], rong)) : CAI_DAT_MAC_DINH.rong,
  };
}

// Biến môi trường Windows không phân biệt hoa thường ("ProgramFiles(x86)", "LocalAppData"…).
function bienMoiTruong(env, ten) {
  if (!env) return "";
  if (typeof env[ten] === "string") return env[ten];
  const k = Object.keys(env).find((x) => x.toUpperCase() === ten.toUpperCase());
  return k && typeof env[k] === "string" ? env[k] : "";
}

/**
 * File chạy của trình duyệt. Windows: Edge / Chrome ở Program Files (x86) → Program Files → %LOCALAPPDATA%; Cốc Cốc ở
 * %LOCALAPPDATA% → Program Files. Biến XTA_TRINH_DUYET_FILE (chỉ khi chạy từ mã nguồn, choPhepBienDev) dùng cho máy dev
 * Linux. Không thấy → null.
 */
function timFileChay(loai, env = process.env, tonTai = fs.existsSync, { nenTang = process.platform, choPhepBienDev = false } = {}) {
  const l = LOAI[loai];
  if (!l) return null;
  if (choPhepBienDev) {
    const f = bienMoiTruong(env, "XTA_TRINH_DUYET_FILE").trim();
    if (f && tonTai(f)) return f;
  }
  if (nenTang !== "win32") return null;
  const goc = l.goc.map((k) => bienMoiTruong(env, k)).filter(Boolean);
  // Thiếu biến môi trường (hiếm): thử thẳng thư mục Program Files của ổ hệ thống.
  const o = (bienMoiTruong(env, "SYSTEMDRIVE") || bienMoiTruong(env, "HOMEDRIVE")).replace(/[\\/]+$/, "");
  if (o) goc.push(...(loai === "coccoc" ? [`${o}\\Program Files`] : [`${o}\\Program Files (x86)`, `${o}\\Program Files`]));
  const daThu = new Set();
  for (const g of goc) {
    const f = path.win32.join(g, ...l.duoi);
    if (daThu.has(f.toLowerCase())) continue;
    daThu.add(f.toLowerCase());
    if (tonTai(f)) return f;
  }
  return null;
}

/** Tham số dòng lệnh khi app mở trình duyệt của phòng. */
function thamSo({ hoSo, an = false, loai = "edge" } = {}) {
  if (typeof hoSo !== "string" || !(path.isAbsolute(hoSo) || path.win32.isAbsolute(hoSo)) || /[\r\n\0]/.test(hoSo)) throw new Error("Thư mục hồ sơ không hợp lệ");
  const t = [
    `--user-data-dir=${hoSo}`,
    "--remote-debugging-port=0", // cổng ngẫu nhiên, ghi vào <hồ sơ>/DevToolsActivePort; chỉ nghe ở 127.0.0.1
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1280,800",
  ];
  if (loai === "edge") t.push("--edge-skip-compat-layer-relaunch");
  if (an) t.push("--headless=new");
  t.push("about:blank");
  return t;
}

const MA_PHONG = /^[\w-]{1,64}$/;
const laPhongId = (id) => typeof id === "string" && MA_PHONG.test(id);

// Hồ sơ của phòng: Edge dùng lại thư mục cũ (userData/trinh-duyet/<phòng>, nơi MCP tự mở Edge trước đây — giữ đăng nhập),
// Chrome / Cốc Cốc dùng thư mục riêng (<phòng>-chrome / <phòng>-coccoc): mỗi trình duyệt một định dạng hồ sơ.
function thuMucHoSo(thuMucApp, phongId, loai) {
  if (!laPhongId(phongId)) throw new Error("Mã phòng không hợp lệ");
  return path.join(thuMucApp, "trinh-duyet", `${phongId}${LOAI[loai]?.hauTo ?? ""}`);
}

// <hồ sơ>/DevToolsActivePort: dòng 1 = cổng, dòng 2 = /devtools/browser/<uuid>. Sai dạng / thiếu → null.
function docDevToolsActivePort(noiDung) {
  if (typeof noiDung !== "string") return null;
  const [dong1 = "", dong2 = ""] = noiDung.split(/\r?\n/);
  const cong = dong1.trim();
  const duong = dong2.trim();
  if (!/^\d{1,5}$/.test(cong)) return null;
  const ws = `ws://127.0.0.1:${Number(cong)}${duong}`;
  // laDiaChiCdp kiểm đường dẫn /devtools/browser/<uuid> lẫn cổng 1–65535 — một chỗ duy nhất, dùng chung với client CDP.
  return cdpKetNoi.laDiaChiCdp(ws) ? ws : null;
}

// Giao diện gửi cả object phong trong ai:hoi: bỏ mọi trinhDuyetCdp nó đưa lên — endpoint chỉ do tiến trình chính gán.
function lamSachPhong(phong) {
  const p = phong && typeof phong === "object" && !Array.isArray(phong) ? { ...phong } : {};
  delete p.trinhDuyetCdp;
  return p;
}

const QUYEN_CONG_CU = ["doc", "sua", "toan"];

// Lượt này có cần trình duyệt của phòng không: 🌐 bật, mức quyền trên Chỉ trò chuyện, engine nhận công cụ máy tính.
function canTrinhDuyet(phong, cauHinh) {
  if (!phong?.mayTinh?.trinhDuyet || !QUYEN_CONG_CU.includes(phong.quyen) || !laPhongId(phong.id)) return false;
  return !cli.khongMayTinhO(cli.engineCua(cauHinh), phong.quyen);
}

// Mở trình duyệt từ bảng (nút "Mở"): kiểm lại bằng dữ liệu ĐÃ LƯU, không tin giao diện. null = được mở.
function lyDoKhongMo(p, caiDat) {
  if (!p || typeof p !== "object" || (p.loai && p.loai !== "chat")) return "Không tìm thấy phòng chat này.";
  if (!p.mayTinh?.trinhDuyet) return "Phòng chưa bật 🌐 Trình duyệt.";
  if (!QUYEN_CONG_CU.includes(p.quyen)) return "Phòng đang ở mức 💬 Chỉ trò chuyện — chọn 👁 Chỉ đọc trở lên để AI dùng trình duyệt.";
  const ai = caiDat?.ai && typeof caiDat.ai === "object" ? caiDat.ai : {};
  const ds = p.rieng ? (ai[p.rieng]?.batDau ? [p.rieng] : []) : Object.keys(ai).filter((id) => ai[id]?.batDau && p.thanhVien?.[id] !== false);
  if (!ds.some((id) => !cli.khongMayTinhO(cli.engineCua(ai[id]), p.quyen)))
    return ds.some((id) => cli.engineCua(ai[id]).mayTinhChiToan) ? "Gemini (Antigravity CLI) chỉ điều khiển được trình duyệt ở mức ⚡ Toàn quyền." : "AI trong phòng chưa hỗ trợ điều khiển trình duyệt.";
  return null;
}

// Ô địa chỉ của bảng: chỉ http(s):// và about:blank (chặn javascript:, file:, data:, chrome:, edge:…). Sai → null.
function kiemDiaChi(s) {
  if (typeof s !== "string" || s.length > 4096 || /[\0-\x1f\x7f]/.test(s)) return null;
  const t = s.trim();
  if (t === "about:blank") return t;
  // Phải mở đầu đúng "http://" / "https://" (nên giao thức sau khi phân tích chắc chắn là http / https).
  if (!/^https?:\/\//i.test(t)) return null;
  try {
    return new URL(t).href;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- chuột / phím người dùng gửi qua bảng (Bước 21)
const NHAP_MOI_GIAY = 240;
const CHU_TOI_DA = 2000;
const DELTA_TOI_DA = 2000;
const LOAI_NHAP = new Set(["chuot", "cuon", "phim", "chu"]);

// Giới hạn tần suất mỗi phòng: thùng 240 lượt, nạp lại 240 lượt/giây.
const taoBoDem = (luc = Date.now()) => ({ token: NHAP_MOI_GIAY, luc });
function layLuot(xo, luc = Date.now()) {
  xo.token = Math.min(NHAP_MOI_GIAY, xo.token + (Math.max(0, luc - xo.luc) * NHAP_MOI_GIAY) / 1000);
  xo.luc = luc;
  if (xo.token < 1) return false;
  xo.token -= 1;
  return true;
}

const laSo = (v) => typeof v === "number" && Number.isFinite(v);
const kep = (v, a, b) => Math.min(b, Math.max(a, v));
const nguyen = (v, a, b, macDinh) => (laSo(v) ? kep(Math.trunc(v), a, b) : macDinh);

/**
 * Kiểm + kẹp một sự kiện nhập từ giao diện. su:
 *   { loai: "chuot", kieu: "nhan"|"tha"|"di", x, y (0–1 trong ảnh), nut, nutGiu, soLan, phimBo }
 *   { loai: "cuon", x, y, dx, dy, phimBo }
 *   { loai: "phim", kieu: "xuong"|"len", key, code, maPhim, phimBo }
 *   { loai: "chu", text }
 * xo: bộ đếm tần suất của phòng (taoBoDem). Sai / vượt tần suất → null.
 */
function chuanHoaNhap(su, xo, luc = Date.now()) {
  if (!su || typeof su !== "object" || !LOAI_NHAP.has(su.loai)) return null;
  if (xo && !layLuot(xo, luc)) return null;
  const phimBo = nguyen(su.phimBo, 0, 15, 0);
  if (su.loai === "chuot" || su.loai === "cuon") {
    if (!laSo(su.x) || !laSo(su.y)) return null;
    const x = kep(su.x, 0, 1);
    const y = kep(su.y, 0, 1);
    if (su.loai === "cuon") {
      const dx = su.dx === undefined ? 0 : su.dx;
      const dy = su.dy === undefined ? 0 : su.dy;
      if (!laSo(dx) || !laSo(dy)) return null;
      return { loai: "cuon", x, y, dx: kep(dx, -DELTA_TOI_DA, DELTA_TOI_DA), dy: kep(dy, -DELTA_TOI_DA, DELTA_TOI_DA), phimBo };
    }
    if (!["nhan", "tha", "di"].includes(su.kieu)) return null;
    const nutGiu = nguyen(su.nutGiu, 0, 7, 0);
    let nut = ["left", "middle", "right"].includes(su.nut) ? su.nut : "left";
    if (su.kieu === "di") nut = nutGiu & 1 ? "left" : nutGiu & 4 ? "middle" : nutGiu & 2 ? "right" : "none";
    return { loai: "chuot", kieu: su.kieu, x, y, nut, nutGiu, soLan: nguyen(su.soLan, 1, 3, 1), phimBo };
  }
  if (su.loai === "phim") {
    if (!["xuong", "len"].includes(su.kieu)) return null;
    if (typeof su.key !== "string" || !/^[^\0-\x1f\x7f]{1,24}$/.test(su.key)) return null;
    const code = typeof su.code === "string" && /^[A-Za-z0-9]{0,24}$/.test(su.code) ? su.code : "";
    return { loai: "phim", kieu: su.kieu, key: su.key, code, maPhim: nguyen(su.maPhim, 0, 255, 0), phimBo };
  }
  if (typeof su.text !== "string" || !su.text.length || su.text.length > CHU_TOI_DA) return null;
  const text = su.text.replace(/[\0-\x08\x0b-\x1f\x7f]/g, "");
  return text ? { loai: "chu", text } : null;
}

// Tọa độ chuẩn hóa (0–1 trong khung hình) → px CSS của trang, theo metadata của khung hình screencast gần nhất.
function doiToaDo(nx, ny, md) {
  if (!md || !laSo(md.deviceWidth) || !laSo(md.deviceHeight) || md.deviceWidth <= 0 || md.deviceHeight <= 0) return null;
  if (!laSo(nx) || !laSo(ny)) return null;
  return { x: Math.round(kep(nx, 0, 1) * md.deviceWidth), y: Math.round(kep(ny, 0, 1) * md.deviceHeight) };
}

// Sự kiện đã chuẩn hóa → tham số Input.dispatchMouseEvent (null nếu chưa có khung hình để quy đổi).
function lenhChuot(s, md) {
  const td = doiToaDo(s.x, s.y, md);
  if (!td) return null;
  if (s.loai === "cuon") return { type: "mouseWheel", x: td.x, y: td.y, deltaX: s.dx, deltaY: s.dy, modifiers: s.phimBo, pointerType: "mouse" };
  const type = { nhan: "mousePressed", tha: "mouseReleased", di: "mouseMoved" }[s.kieu];
  const p = { type, x: td.x, y: td.y, button: s.nut, buttons: s.nutGiu, modifiers: s.phimBo, pointerType: "mouse" };
  if (s.kieu !== "di") p.clickCount = s.soLan;
  return p;
}

// Phím không ra chữ / tổ hợp Ctrl-Alt → Input.dispatchKeyEvent. Enter phải kèm "\r" mới xuống dòng / gửi form.
function lenhPhim(s) {
  const p = { type: s.kieu === "len" ? "keyUp" : "rawKeyDown", key: s.key, code: s.code, windowsVirtualKeyCode: s.maPhim, nativeVirtualKeyCode: s.maPhim, modifiers: s.phimBo };
  if (s.kieu === "xuong" && s.key === "Enter" && !(s.phimBo & 7)) Object.assign(p, { type: "keyDown", text: "\r", unmodifiedText: "\r" });
  return p;
}

// ---------------------------------------------------------------- phần chạy (tiến trình chính)

const CHO_CONG_MS = 15_000;
const CHO_DONG_MS = 2_000;
const RANH_MS = 15 * 60_000;
const KHUNG_TOI_THIEU_MS = 33;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MA_TAB = /^[0-9A-Fa-f]{32}$/;
const boQua = () => {};
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));

let ngc = null; // ngCanh của main.js
let pt = null; // phụ thuộc: thật, hoặc giả khi kiểm thử
const chay = new Map(); // phongId → trình duyệt đang chạy (muc)
const conSong = new Set(); // mọi tiến trình trình duyệt app đã mở và chưa thoát (kể cả đang mở dở / đang đóng)
const dangMo = new Map(); // phongId → { hua, huy } đang mở
// Phòng đang có lượt chạy ở CHẾ ĐỘ CŨ (mở trình duyệt riêng không được → MCP tự mở Edge trên chính hồ sơ của phòng):
// trong lúc đó app không mở trình duyệt của mình trên hồ sơ ấy — không bao giờ chạy hai kiểu trên cùng một hồ sơ.
const dangDuPhong = new Map();
const boDemNhap = new Map(); // phongId → bộ đếm tần suất nhập
const dangDong = new Set(); // Promise đóng trình duyệt đang chờ
let xem = null; // bảng đang xem: { phongId, rong, cao, tiLe, theoAi, targetChon, muc, sessionId, targetId, chieu, ktChieu, choAck, metadata, soKhung }
let cuaSoAn = false;
let dangThoat = false;
let daChoThoat = false;
let hangXem = Promise.resolve();
let henDongBoXem = null;
let henRanh = null;
let henTabDinhKy = null;

function docCaiDat() {
  try {
    return chuanHoaCaiDat(ngc.docDuLieu()?.caiDat?.trinhDuyet);
  } catch {
    return chuanHoaCaiDat(null);
  }
}

const tonTaiFile = (f) => {
  try {
    return pt.fs.statSync(f).isFile();
  } catch {
    return false;
  }
};

function timTheoCaiDat(loai) {
  return timFileChay(loai, pt.env, tonTaiFile, { nenTang: pt.nenTang, choPhepBienDev: !ngc?.app?.isPackaged });
}

// Giết hẳn tiến trình trình duyệt và mọi tiến trình con: Windows taskkill /T /F (đường dẫn tuyệt đối, không tìm theo PATH),
// nơi khác SIGKILL cả nhóm tiến trình (mở với detached nên trình duyệt đứng đầu nhóm riêng).
function gietMacDinh(proc) {
  if (!proc?.pid) return;
  if (pt.nenTang === "win32") {
    const heThong = bienMoiTruong(pt.env, "SYSTEMROOT") || bienMoiTruong(pt.env, "WINDIR") || "C:\\Windows";
    try {
      pt.execFile(path.win32.join(heThong, "System32", "taskkill.exe"), ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true }, boQua);
    } catch {
      try {
        proc.kill();
      } catch {
        // đã thoát
      }
    }
    return;
  }
  try {
    process.kill(-proc.pid, "SIGKILL");
  } catch {
    try {
      proc.kill("SIGKILL");
    } catch {
      // đã thoát
    }
  }
}

// Bản đồng bộ cho lúc tiến trình app kết thúc (lưới an toàn cuối cùng: không để trình duyệt mồ côi).
function gietDongBoMacDinh(proc) {
  if (!proc?.pid) return;
  if (pt.nenTang === "win32") {
    const heThong = bienMoiTruong(pt.env, "SYSTEMROOT") || bienMoiTruong(pt.env, "WINDIR") || "C:\\Windows";
    try {
      childProcess.spawnSync(path.win32.join(heThong, "System32", "taskkill.exe"), ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true, timeout: 3000 });
    } catch {
      // bỏ qua
    }
    return;
  }
  gietMacDinh(proc);
}

function theoDoiTienTrinh(proc) {
  const tt = { daThoat: false, ma: null, loi: null, nghe: new Set() };
  const xong = (ma) => {
    if (tt.daThoat) return;
    tt.daThoat = true;
    tt.ma = ma;
    for (const f of [...tt.nghe]) f();
    tt.nghe.clear();
  };
  proc.on("exit", (code, signal) => xong(code ?? signal));
  proc.on("error", (e) => {
    tt.loi = e;
    if (!proc.pid) xong(-1); // không chạy được (ENOENT…): sẽ không có "exit"
  });
  tt.khiThoat = (f) => {
    if (tt.daThoat) f();
    else tt.nghe.add(f);
  };
  tt.choThoat = (ms) =>
    new Promise((ok) => {
      if (tt.daThoat) return ok(true);
      const f = () => {
        clearTimeout(hen);
        ok(true);
      };
      const hen = setTimeout(() => {
        tt.nghe.delete(f);
        ok(false);
      }, ms);
      tt.nghe.add(f);
    });
  return tt;
}

// Trình duyệt mồ côi của lần chạy trước (app bị tắt đột ngột) có thể còn giữ hồ sơ: mở mới lúc đó chỉ chuyển lời gọi
// sang nó rồi thoát. File cổng cũ còn nối được (đúng uuid của trình duyệt đó) thì bảo nó đóng; sau cùng xóa file cũ.
async function donMoCoi(fileCong) {
  let ws = null;
  try {
    ws = docDevToolsActivePort(pt.fs.readFileSync(fileCong, "utf8"));
  } catch {
    ws = null;
  }
  if (ws) {
    try {
      const c = await pt.noiCdp(ws, { thoiGianMs: 1500, thoiGianLenhMs: 1500 });
      await c.gui("Browser.close").catch(boQua);
      c.dong();
      await ngu(pt.choMoCoiMs ?? 1000);
    } catch {
      // không còn ai ở cổng đó
    }
  }
  try {
    pt.fs.rmSync(fileCong, { force: true });
  } catch {
    // bỏ qua
  }
}

// Mở dở thì bị hủy (tắt 🌐, Chỉ trò chuyện, xóa phòng, thoát app): lỗi có cờ huy — damBao KHÔNG coi là "mở không được"
// (không quay về kiểu cũ để AI tự mở Edge riêng ngay sau khi người dùng vừa tắt).
const loiHuy = (thongDiep = "Đã hủy mở trình duyệt") => Object.assign(new Error(thongDiep), { huy: true });

async function choCong(fileCong, tt, viec) {
  const den = Date.now() + (pt.choCongMs ?? CHO_CONG_MS);
  let thoatLuc = 0;
  for (;;) {
    if (viec.huy) throw loiHuy();
    if (tt.loi && !tt.daThoat) throw new Error(`Không chạy được trình duyệt: ${tt.loi.message}`);
    try {
      const ws = docDevToolsActivePort(pt.fs.readFileSync(fileCong, "utf8"));
      if (ws) return ws;
    } catch {
      // file chưa có
    }
    if (tt.daThoat) {
      if (tt.loi) throw new Error(`Không chạy được trình duyệt: ${tt.loi.message}`);
      if (tt.ma !== 0) throw new Error(`Trình duyệt thoát ngay khi mở (mã ${tt.ma})`);
      // Thoát với mã 0: có thể trình duyệt tự khởi động lại thành tiến trình khác — đợi thêm chút.
      thoatLuc ||= Date.now();
      if (Date.now() - thoatLuc > 3000) throw new Error("Trình duyệt thoát ngay khi mở (hồ sơ đang bị một trình duyệt khác dùng?)");
    }
    if (Date.now() >= den) throw new Error("Trình duyệt không mở cổng điều khiển sau 15 giây");
    await ngu(100);
  }
}

function trangThaiPhong(phongId) {
  const muc = chay.get(phongId);
  return { phongId, chay: !!muc, dangMo: dangMo.has(phongId), loai: muc?.loai || null, an: !!muc?.an, dsChay: [...chay.keys()], dsDangMo: [...dangMo.keys()] };
}

function guiTrangThai(phongId, them = {}) {
  ngc?.guiLen("trinh-duyet:trang-thai", { ...trangThaiPhong(phongId), ...them });
}

const dsTab = (muc) => [...muc.tabs.values()].map((t) => ({ targetId: t.targetId, tieuDe: t.tieuDe, url: t.url }));

function guiTab(muc) {
  clearTimeout(muc.henTab);
  muc.henTab = null;
  const x = xem;
  if (!x || x.muc !== muc) return;
  ngc?.guiLen("trinh-duyet:tab", { phongId: muc.phongId, tabs: dsTab(muc), dangXem: x.targetId, theoAi: x.theoAi });
}
function henGuiTab(muc) {
  if (!muc.henTab) muc.henTab = setTimeout(() => guiTab(muc), 150);
}

function capNhatTab(muc, info) {
  if (!info || info.type !== "page" || typeof info.targetId !== "string") return;
  const url = String(info.url || "").slice(0, 2048);
  if (/^(devtools|chrome-extension|extension):/i.test(url)) return;
  const tieuDe = String(info.title || "").slice(0, 300);
  const cu = muc.tabs.get(info.targetId);
  let doiUrl = !cu;
  if (!cu) muc.tabs.set(info.targetId, { targetId: info.targetId, tieuDe, url, lanDoi: Date.now() });
  else {
    if (cu.url === url && cu.tieuDe === tieuDe) return;
    if (cu.url !== url) {
      cu.lanDoi = Date.now();
      doiUrl = true;
    }
    cu.url = url;
    cu.tieuDe = tieuDe;
  }
  if (xem?.phongId === muc.phongId) {
    henGuiTab(muc);
    if (doiUrl && (xem.theoAi || !xem.targetId)) henDongBo();
  }
}

// Tiêu đề tab: trình duyệt chỉ báo targetInfoChanged khi điều hướng (lúc đó tiêu đề còn là địa chỉ), không báo khi trang
// đặt <title>. Đọc lại danh sách tab sau mỗi lần trang tải xong và định kỳ (2 giây) khi bảng đang được xem.
function lamMoiTab(muc) {
  if (muc.henLamMoi || muc.cdp.daDong) return;
  muc.henLamMoi = setTimeout(async () => {
    muc.henLamMoi = null;
    try {
      const { targetInfos } = await muc.cdp.gui("Target.getTargets", {});
      if (chay.get(muc.phongId) !== muc) return;
      for (const info of targetInfos || []) capNhatTab(muc, info);
    } catch {
      // trình duyệt vừa tắt
    }
  }, 150);
}

function xoaTab(muc, targetId) {
  if (!muc.tabs.delete(targetId)) return;
  if (xem?.phongId === muc.phongId) {
    if (xem.targetId === targetId) {
      xem.sessionId = null;
      xem.targetId = null;
      xem.chieu = false;
      xem.choAck = null;
    }
    henGuiTab(muc);
    henDongBo();
  }
}

// Tab nên xem: người dùng tự chọn thì giữ tab đó; không thì "theo AI" — tab vừa tạo hoặc vừa đổi địa chỉ gần nhất.
function chonTarget(muc, x) {
  if (!x.theoAi && x.targetChon && muc.tabs.has(x.targetChon)) return x.targetChon;
  let tot = null;
  for (const t of muc.tabs.values()) if (!tot || t.lanDoi >= tot.lanDoi) tot = t;
  return tot?.targetId || null;
}

function khiCoKhung(muc, p, sessionId) {
  const x = xem;
  if (!x || x.muc !== muc || sessionId !== x.sessionId || !x.chieu || cuaSoAn) return;
  const md = p?.metadata;
  if (typeof p?.data !== "string" || !BASE64.test(p.data) || !md) {
    muc.cdp.gui("Page.screencastFrameAck", { sessionId: p?.sessionId }, sessionId).catch(boQua);
    return;
  }
  x.soKhung++;
  x.metadata = md;
  x.lucKhung = Date.now();
  x.choAck = { frameId: x.soKhung, ackId: p.sessionId, sessionId };
  ngc?.guiLen("trinh-duyet:khung", { phongId: x.phongId, targetId: x.targetId, frameId: x.soKhung, src: `data:image/jpeg;base64,${p.data}`, rong: md.deviceWidth, cao: md.deviceHeight });
}

// Giao diện đã vẽ xong khung frameId: mới báo trình duyệt gửi khung kế (tối đa 1 khung đang trên đường). Trang có hoạt
// ảnh liên tục thì trình duyệt gửi theo nhịp ack — giữ tối đa ~30 khung/giây cho đỡ tốn CPU (mã hóa JPEG + IPC).
function daVe(phongId, frameId) {
  const x = xem;
  if (!x || x.phongId !== phongId || !x.choAck || x.choAck.frameId !== frameId || !x.muc) return;
  const { ackId, sessionId } = x.choAck;
  x.choAck = null;
  const muc = x.muc;
  const ack = () => {
    if (xem === x && x.muc === muc && x.sessionId === sessionId && x.chieu) muc.cdp.gui("Page.screencastFrameAck", { sessionId: ackId }, sessionId).catch(boQua);
  };
  const cho = (x.lucKhung || 0) + (pt.khungToiThieuMs ?? KHUNG_TOI_THIEU_MS) - Date.now();
  if (cho > 0) setTimeout(ack, cho);
  else ack();
}

function ganSuKienCdp(muc) {
  const c = muc.cdp;
  c.on("Target.targetCreated", (p) => capNhatTab(muc, p.targetInfo));
  c.on("Target.targetInfoChanged", (p) => capNhatTab(muc, p.targetInfo));
  c.on("Target.targetDestroyed", (p) => xoaTab(muc, p.targetId));
  c.on("Target.detachedFromTarget", (p) => {
    if (xem?.muc === muc && xem.sessionId === p.sessionId) {
      xem.sessionId = null;
      xem.chieu = false;
      xem.choAck = null;
      henDongBo();
    }
  });
  c.on("Page.screencastFrame", (p, sessionId) => khiCoKhung(muc, p, sessionId));
  const daTai = (_p, sessionId) => {
    if (xem?.muc === muc && sessionId === xem.sessionId) lamMoiTab(muc);
  };
  c.on("Page.domContentEventFired", daTai);
  c.on("Page.loadEventFired", daTai);
}

// Trình duyệt tắt ngoài ý app (người dùng đóng cửa sổ thật, trình duyệt sập) hoặc mất kết nối CDP.
function khiMat(muc) {
  if (chay.get(muc.phongId) === muc) {
    chay.delete(muc.phongId);
    datLaiXemCua(muc);
    guiTrangThai(muc.phongId, muc.dangDong ? {} : { lyDo: "Trình duyệt của phòng đã tắt." });
  }
  if (!muc.dangDong) dongMuc(muc);
}

function datLaiXemCua(muc) {
  if (xem?.muc !== muc) return;
  Object.assign(xem, { muc: null, sessionId: null, targetId: null, chieu: false, choAck: null, metadata: null });
}

/** Mở (hoặc dùng lại) trình duyệt của phòng. Trả về Promise<muc>; lỗi → reject với lý do tiếng Việt. */
function moTrinhDuyet(phongId) {
  if (!ngc) return Promise.reject(new Error("Mô-đun trình duyệt chưa sẵn sàng"));
  if (!laPhongId(phongId)) return Promise.reject(new Error("Mã phòng không hợp lệ"));
  if (dangThoat) return Promise.reject(loiHuy("App đang thoát"));
  const co = chay.get(phongId);
  if (co) return Promise.resolve(co);
  const dang = dangMo.get(phongId);
  if (dang) return dang.hua;
  if (dangDuPhong.get(phongId)) return Promise.reject(new Error("AI đang tự mở trình duyệt ở chế độ cũ cho phòng này — đợi lượt xong rồi thử lại"));
  const viec = { huy: false, hua: null };
  viec.hua = moThat(phongId, viec).finally(() => {
    if (dangMo.get(phongId) === viec) dangMo.delete(phongId);
    guiTrangThai(phongId);
  });
  dangMo.set(phongId, viec);
  guiTrangThai(phongId);
  return viec.hua;
}

async function moThat(phongId, viec) {
  const cd = docCaiDat();
  const loai = cd.loai;
  const file = timTheoCaiDat(loai);
  if (!file) throw new Error(`không tìm thấy ${LOAI[loai].ten} trên máy`);
  const hoSo = thuMucHoSo(ngc.thuMucApp(), phongId, loai);
  pt.fs.mkdirSync(hoSo, { recursive: true });
  const fileCong = path.join(hoSo, "DevToolsActivePort");
  await donMoCoi(fileCong);
  if (viec.huy) throw loiHuy();
  const proc = pt.spawn(file, thamSo({ hoSo, an: cd.an, loai }), { stdio: "ignore", detached: pt.nenTang !== "win32", windowsHide: false });
  const tt = theoDoiTienTrinh(proc);
  conSong.add(proc);
  tt.khiThoat(() => conSong.delete(proc));
  let cdp = null;
  try {
    const ws = await choCong(fileCong, tt, viec);
    cdp = await pt.noiCdp(ws, { thoiGianMs: 10_000 });
    const muc = { phongId, proc, tt, ws, loai, an: cd.an, hoSo, cdp, luot: 0, lanCuoi: Date.now(), tabs: new Map(), dangDong: null, henTab: null };
    ganSuKienCdp(muc);
    await cdp.gui("Target.setDiscoverTargets", { discover: true });
    if (viec.huy || dangThoat) throw loiHuy();
    chay.set(phongId, muc);
    tt.khiThoat(() => khiMat(muc));
    cdp.onDong(() => khiMat(muc));
    if (xem?.phongId === phongId) henDongBo(0);
    return muc;
  } catch (e) {
    cdp?.dong();
    if (!tt.daThoat) {
      pt.giet(proc);
      await tt.choThoat(3000);
    }
    throw e;
  }
}

// Đóng trình duyệt: Browser.close qua CDP → chờ 2 giây → giết cả cây tiến trình nếu còn.
function dongMuc(muc) {
  if (muc.dangDong) return muc.dangDong;
  clearTimeout(muc.henTab);
  clearTimeout(muc.henLamMoi);
  muc.dangDong = (async () => {
    if (!muc.tt.daThoat) {
      if (muc.cdp && !muc.cdp.daDong) muc.cdp.gui("Browser.close", {}, undefined, { thoiGianMs: CHO_DONG_MS }).catch(boQua);
      const thoat = await muc.tt.choThoat(pt.choDongMs ?? CHO_DONG_MS);
      if (!thoat) {
        pt.giet(muc.proc);
        await muc.tt.choThoat(3000);
      }
    }
    muc.cdp?.dong();
  })();
  const p = muc.dangDong;
  dangDong.add(p);
  p.finally(() => dangDong.delete(p));
  return p;
}

/** Đóng trình duyệt của phòng (tắt 🌐, xóa phòng, rảnh lâu, thoát). Đang mở dở thì hủy. */
function dongPhong(phongId, lyDo = "") {
  const viec = dangMo.get(phongId);
  if (viec) viec.huy = true;
  const muc = chay.get(phongId);
  if (!muc) return Promise.resolve(false);
  chay.delete(phongId);
  datLaiXemCua(muc);
  guiTrangThai(phongId, lyDo ? { lyDo } : {});
  return dongMuc(muc).then(() => true);
}

/**
 * Xóa phòng: đóng trình duyệt của phòng rồi xóa mọi thứ của nó trong dữ liệu app — hồ sơ Edge / Chrome / Cốc Cốc (cookie
 * đăng nhập, lịch sử) và thư mục ra (ảnh chụp, file AI xuất). Làm hết sức (file còn bị khóa thì thử lại vài lần rồi thôi).
 */
async function xoaDuLieuPhong(phongId) {
  if (!ngc || !laPhongId(phongId)) return { ok: false, loi: "Mã phòng không hợp lệ" };
  await dongPhong(phongId, "Đã xóa phòng").catch(() => {});
  // Thư mục ra của MCP (cli.js mayChuMcp): thường cạnh hồ sơ; AppData trên ổ mạng thì nằm ở thư mục tạm cục bộ.
  const gocChay = cli.thuMucChayTrinhDuyet(ngc.thuMucApp(), { nenTang: pt.nenTang, env: pt.env });
  const ds = [
    ...new Set([
      ...Object.keys(LOAI).map((loai) => thuMucHoSo(ngc.thuMucApp(), phongId, loai)),
      `${thuMucHoSo(ngc.thuMucApp(), phongId, "edge")}-ra`,
      ...(gocChay ? [path.join(gocChay, `${phongId}-ra`)] : []),
    ]),
  ];
  const rm = pt.fs.promises?.rm || fs.promises.rm;
  const loi = [];
  for (const d of ds) {
    try {
      await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch (e) {
      loi.push(`${path.basename(d)}: ${e.code || e.message}`);
    }
  }
  return loi.length ? { ok: false, loi: loi.join("; ") } : { ok: true };
}

/**
 * Gọi trong hoiAi TRƯỚC cli.hoi. Trả về { phong, cdp, xong() }:
 *  - phong: bản sao của phong giao diện gửi lên, đã bỏ mọi trinhDuyetCdp của nó; nếu lượt này cần trình duyệt và mở được
 *    thì trinhDuyetCdp = endpoint do chính tiến trình chính mở (cli.js kiểm lại bằng regex);
 *  - mở không được: không gán gì (cli.js quay về kiểu cũ — MCP tự mở Edge) và báo một ghi chú trong ô "đang làm";
 *  - xong(): gọi khi lượt kết thúc (đếm lượt để không tự đóng giữa chừng; nhả khóa chế độ cũ).
 */
async function damBao(phong, { cauHinh, onSuKien } = {}) {
  const sach = lamSachPhong(phong);
  if (!ngc || !canTrinhDuyet(sach, cauHinh)) return { phong: sach, cdp: null, xong: boQua };
  // cli.js sẽ không bật máy chủ trình duyệt lượt này (✏️ với thư mục làm việc chứa dữ liệu app…): khỏi mở trình duyệt.
  const chan = cli.lyDoChanTrinhDuyet({ quyen: sach.quyen, cwd: sach.thuMuc, thuMucThem: sach.thuMucThem, mayTinh: sach.mayTinh }, ngc.thuMucApp(), { nenTang: pt.nenTang, env: pt.env });
  if (chan) return { phong: sach, cdp: null, xong: boQua };
  const phongId = sach.id;
  try {
    const muc = await moTrinhDuyet(phongId);
    muc.luot++;
    muc.lanCuoi = Date.now();
    sach.trinhDuyetCdp = muc.ws;
    let daXong = false;
    return {
      phong: sach,
      cdp: muc.ws,
      xong: () => {
        if (daXong) return;
        daXong = true;
        muc.luot = Math.max(0, muc.luot - 1);
        muc.lanCuoi = Date.now();
      },
    };
  } catch (e) {
    // Bị hủy giữa chừng (người dùng vừa tắt 🌐 / đổi quyền / xóa phòng, hoặc app đang thoát): lượt này không có trình
    // duyệt — tuyệt đối không quay về kiểu cũ.
    if (e?.huy || dangThoat) return { phong: { ...sach, mayTinh: { ...(sach.mayTinh || {}), trinhDuyet: false } }, cdp: null, xong: boQua };
    dangDuPhong.set(phongId, (dangDuPhong.get(phongId) || 0) + 1);
    try {
      onSuKien?.({ loai: "ghi-chu", text: `Không mở được trình duyệt của phòng (${e.message}) — AI tự mở Edge riêng — không xem trong app được.` });
    } catch {
      // giao diện đã đóng
    }
    let daXong = false;
    return {
      phong: sach,
      cdp: null,
      xong: () => {
        if (daXong) return;
        daXong = true;
        const n = (dangDuPhong.get(phongId) || 1) - 1;
        if (n > 0) dangDuPhong.set(phongId, n);
        else dangDuPhong.delete(phongId);
      },
    };
  }
}

// ---------------------------------------------------------------- bảng xem (screencast)

function henDongBo(ms = 50) {
  clearTimeout(henDongBoXem);
  henDongBoXem = setTimeout(() => {
    henDongBoXem = null;
    hangXem = hangXem.then(dongBoXem).catch((e) => {
      if (xem) console.error("trinh-duyet:", e?.message || e);
    });
  }, ms);
}

function kichThuocChieu(x) {
  const w = Math.min(1600, Math.max(320, Math.ceil((x.rong * x.tiLe) / 64) * 64));
  const h = Math.min(1200, Math.max(240, Math.ceil((x.cao * x.tiLe) / 64) * 64));
  return { w, h, khoa: `${w}x${h}` };
}

// Đưa trạng thái thật (tab đang gắn, screencast) về đúng mong muốn của bảng. Chạy nối tiếp (hangXem).
async function dongBoXem() {
  const x = xem;
  if (!x) return;
  const muc = chay.get(x.phongId);
  if (!muc || muc.cdp.daDong) {
    if (x.muc) datLaiXemCua(x.muc);
    return;
  }
  const muon = chonTarget(muc, x);
  if (!muon) return;
  const c = muc.cdp;
  if (x.muc !== muc || x.targetId !== muon || !x.sessionId) {
    if (x.muc === muc && x.sessionId) {
      const cu = x.sessionId;
      if (x.chieu) c.gui("Page.stopScreencast", {}, cu).catch(boQua);
      c.gui("Target.detachFromTarget", { sessionId: cu }).catch(boQua);
    }
    Object.assign(x, { muc, sessionId: null, targetId: null, chieu: false, choAck: null, metadata: null });
    const { sessionId } = await c.gui("Target.attachToTarget", { targetId: muon, flatten: true });
    if (xem !== x || chay.get(x.phongId) !== muc) {
      c.gui("Target.detachFromTarget", { sessionId }).catch(boQua);
      return;
    }
    x.sessionId = sessionId;
    x.targetId = muon;
    await c.gui("Page.enable", {}, sessionId);
    // Trang coi như đang được focus (cửa sổ thật nằm sau app / chạy ẩn): chữ gõ qua Input.insertText vẫn vào ô đang chọn.
    c.gui("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId).catch(boQua);
    // Tab nằm sau không được vẽ nên không có khung hình: đưa tab đang xem lên trước trong cửa sổ của nó.
    c.gui("Target.activateTarget", { targetId: muon }).catch(boQua);
    guiTab(muc);
  }
  if (xem !== x || !x.sessionId) return;
  const kt = kichThuocChieu(x);
  if (!cuaSoAn && (!x.chieu || x.ktChieu !== kt.khoa)) {
    if (x.chieu) await c.gui("Page.stopScreencast", {}, x.sessionId).catch(boQua);
    x.choAck = null;
    x.chieu = true;
    x.ktChieu = kt.khoa;
    try {
      await c.gui("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: kt.w, maxHeight: kt.h, everyNthFrame: 1 }, x.sessionId);
    } catch (e) {
      x.chieu = false;
      throw e;
    }
  } else if (cuaSoAn && x.chieu) {
    x.chieu = false;
    x.choAck = null;
    await c.gui("Page.stopScreencast", {}, x.sessionId).catch(boQua);
  }
}

function thoiXem() {
  const x = xem;
  xem = null;
  clearTimeout(henDongBoXem);
  henDongBoXem = null;
  if (!x?.muc || !x.sessionId || x.muc.cdp.daDong) return;
  const c = x.muc.cdp;
  if (x.chieu) c.gui("Page.stopScreencast", {}, x.sessionId).catch(boQua);
  c.gui("Target.detachFromTarget", { sessionId: x.sessionId }).catch(boQua);
  x.muc.lanCuoi = Date.now();
}

const soTrong = (v, a, b, macDinh) => (laSo(v) ? kep(v, a, b) : macDinh);

function batDauXem(yc = {}) {
  const phongId = yc?.phongId;
  if (!laPhongId(phongId)) return { ok: false, loi: "Mã phòng không hợp lệ" };
  if (xem && xem.phongId !== phongId) thoiXem();
  if (!xem) xem = { phongId, theoAi: true, targetChon: null, muc: null, sessionId: null, targetId: null, chieu: false, ktChieu: "", choAck: null, metadata: null, soKhung: 0 };
  Object.assign(xem, { rong: soTrong(yc.rong, 100, 4000, 520), cao: soTrong(yc.cao, 100, 4000, 600), tiLe: soTrong(yc.tiLe, 0.5, 4, 1) });
  const muc = chay.get(phongId);
  if (muc) muc.lanCuoi = Date.now();
  henDongBo(0);
  return { ok: true, ...trangThaiPhong(phongId), tabs: muc ? dsTab(muc) : [], dangXem: xem.targetId, theoAi: xem.theoAi };
}

function chonTab({ phongId, targetId } = {}) {
  if (!laPhongId(phongId) || !xem || xem.phongId !== phongId) return { ok: false };
  if (targetId === "" || targetId === null || targetId === undefined) {
    xem.theoAi = true;
    xem.targetChon = null;
  } else {
    const muc = chay.get(phongId);
    if (typeof targetId !== "string" || !MA_TAB.test(targetId) || !muc?.tabs.has(targetId)) return { ok: false };
    xem.theoAi = false;
    xem.targetChon = targetId;
  }
  henDongBo(0);
  return { ok: true };
}

async function dieuHuong({ phongId, hanhDong, url } = {}) {
  if (!laPhongId(phongId)) return { ok: false, loi: "Mã phòng không hợp lệ" };
  if (!["url", "lui", "toi", "tai-lai"].includes(hanhDong)) return { ok: false, loi: "Thao tác không hợp lệ" };
  let diaChi = null;
  if (hanhDong === "url") {
    diaChi = kiemDiaChi(url);
    if (!diaChi) return { ok: false, loi: "Chỉ mở được địa chỉ http://, https:// hoặc about:blank." };
  }
  const x = xem;
  if (!x || x.phongId !== phongId || !x.muc || !x.sessionId) return { ok: false, loi: "Trình duyệt của phòng chưa mở." };
  x.muc.lanCuoi = Date.now();
  const s = x.muc.cdp.phien(x.sessionId);
  try {
    if (hanhDong === "url") {
      const kq = await s.gui("Page.navigate", { url: diaChi }, { thoiGianMs: 30_000 });
      return kq?.errorText ? { ok: false, loi: `Không mở được trang (${kq.errorText}).` } : { ok: true };
    }
    if (hanhDong === "tai-lai") {
      await s.gui("Page.reload", {});
      return { ok: true };
    }
    const ls = await s.gui("Page.getNavigationHistory", {});
    const muc = ls?.entries?.[ls.currentIndex + (hanhDong === "lui" ? -1 : 1)];
    if (!muc) return { ok: false, loi: "" };
    await s.gui("Page.navigateToHistoryEntry", { entryId: muc.id });
    return { ok: true };
  } catch (e) {
    return { ok: false, loi: e.message };
  }
}

// "Mở cửa sổ thật": đưa cửa sổ trình duyệt về trạng thái thường và tab đang xem lên trước (popup gốc như chọn file, menu
// chuột phải, hộp xin quyền không vào được khung hình).
async function cuaSoThat({ phongId } = {}) {
  if (!laPhongId(phongId)) return { ok: false, loi: "Mã phòng không hợp lệ" };
  const muc = chay.get(phongId);
  if (!muc) return { ok: false, loi: "Trình duyệt của phòng chưa mở." };
  if (muc.an) return { ok: false, loi: "Trình duyệt đang chạy ẩn (Chỉ hiện trong app) nên không có cửa sổ thật. Tắt tùy chọn đó trong Cài đặt → Trình duyệt rồi tắt / mở lại trình duyệt của phòng." };
  muc.lanCuoi = Date.now();
  const targetId = xem?.muc === muc && xem.targetId ? xem.targetId : chonTarget(muc, { theoAi: true });
  if (!targetId) return { ok: false, loi: "Trình duyệt không có tab nào." };
  try {
    const { windowId } = await muc.cdp.gui("Browser.getWindowForTarget", { targetId });
    await muc.cdp.gui("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await muc.cdp.gui("Target.activateTarget", { targetId });
    return { ok: true };
  } catch (e) {
    return { ok: false, loi: e.message };
  }
}

function nhap(phongId, su) {
  if (!laPhongId(phongId)) return false;
  const x = xem;
  if (!x || x.phongId !== phongId || !x.muc || !x.sessionId) return false;
  if (!boDemNhap.has(phongId)) boDemNhap.set(phongId, taoBoDem());
  const s = chuanHoaNhap(su, boDemNhap.get(phongId));
  if (!s) return false;
  const c = x.muc.cdp;
  x.muc.lanCuoi = Date.now();
  if (s.loai === "chu") {
    c.gui("Input.insertText", { text: s.text }, x.sessionId).catch(boQua);
    return true;
  }
  if (s.loai === "phim") {
    c.gui("Input.dispatchKeyEvent", lenhPhim(s), x.sessionId).catch(boQua);
    return true;
  }
  const lenh = lenhChuot(s, x.metadata);
  if (!lenh) return false;
  c.gui("Input.dispatchMouseEvent", lenh, x.sessionId).catch(boQua);
  return true;
}

function kiemTraMay() {
  const coSan = {};
  for (const loai of Object.keys(LOAI)) coSan[loai] = !!timTheoCaiDat(loai);
  return { coSan, dsChay: [...chay.keys()] };
}

async function moTuBang({ phongId } = {}) {
  if (!laPhongId(phongId)) return { ok: false, loi: "Mã phòng không hợp lệ" };
  let d;
  try {
    d = ngc.docDuLieu();
  } catch {
    return { ok: false, loi: "Không đọc được dữ liệu phòng." };
  }
  const p = Array.isArray(d?.phong) ? d.phong.find((x) => x?.id === phongId) : null;
  const ly = lyDoKhongMo(p, d?.caiDat);
  if (ly) return { ok: false, loi: ly };
  try {
    await moTrinhDuyet(phongId);
    return { ok: true, ...trangThaiPhong(phongId) };
  } catch (e) {
    return { ok: false, loi: `Không mở được trình duyệt: ${e.message}` };
  }
}

// Rảnh 15 phút (không có lượt AI nào, không ai xem bảng) → đóng, nếu người dùng bật "Tự đóng sau 15 phút rảnh".
function kiemRanh(luc = Date.now()) {
  if (!chay.size) return;
  if (!docCaiDat().tuDong) return;
  for (const [id, muc] of [...chay]) {
    if (muc.luot > 0 || (xem?.muc === muc && !cuaSoAn)) {
      muc.lanCuoi = luc;
      continue;
    }
    if (luc - muc.lanCuoi >= RANH_MS) dongPhong(id, "Đã tự đóng sau 15 phút rảnh.");
  }
}

function khiDoiCuaSo(tt) {
  const an = !!tt?.an;
  if (an === cuaSoAn) return;
  cuaSoAn = an;
  if (xem) {
    if (xem.muc) xem.muc.lanCuoi = Date.now();
    henDongBo(0);
  }
}

// Thoát thật / tắt máy: đóng mọi trình duyệt (Browser.close rồi giết nếu cần); will-quit chờ xong (tối đa ~5 giây).
function donDep() {
  dangThoat = true;
  thoiXem();
  for (const viec of dangMo.values()) viec.huy = true;
  for (const id of [...chay.keys()]) dongPhong(id);
}

function choKhiThoat(e) {
  if (daChoThoat) return;
  donDep();
  const cho = [...dangDong, ...[...dangMo.values()].map((v) => v.hua.catch(boQua))];
  if (!cho.length && !conSong.size) return;
  daChoThoat = true;
  e.preventDefault();
  Promise.race([Promise.allSettled(cho), ngu(5000)]).then(() => {
    // Còn sót (đóng không kịp): giết hẳn rồi mới thoát.
    for (const p of conSong) pt.giet(p);
    ngc.app.quit();
  });
}

function dangKy(ngCanh, phuThuoc = {}) {
  ngc = ngCanh;
  pt = {
    spawn: childProcess.spawn,
    execFile: childProcess.execFile,
    fs,
    noiCdp: cdpKetNoi.noiCdp,
    nenTang: process.platform,
    env: process.env,
    giet: gietMacDinh,
    gietDongBo: gietDongBoMacDinh,
    ...phuThuoc,
  };
  // Kiểm thử gọi lại dangKy: làm lại từ đầu.
  chay.clear();
  dangMo.clear();
  dangDuPhong.clear();
  boDemNhap.clear();
  dangDong.clear();
  xem = null;
  cuaSoAn = false;
  dangThoat = false;
  daChoThoat = false;
  hangXem = Promise.resolve();
  clearTimeout(henDongBoXem);
  henDongBoXem = null;
  clearInterval(henRanh);

  const { ipcMain } = ngCanh;
  const hopLe = (e) => {
    try {
      return !!ngCanh.nguoiGuiHopLe?.(e);
    } catch {
      return false;
    }
  };
  const tuChoi = { ok: false, loi: "Không được phép." };
  const xuLy = (kenh, f) => ipcMain.handle(kenh, (e, yc) => (hopLe(e) ? f(yc && typeof yc === "object" ? yc : {}) : tuChoi));
  xuLy("trinh-duyet:mo", (yc) => batDauXem(yc));
  xuLy("trinh-duyet:dong", () => {
    thoiXem();
    return { ok: true };
  });
  xuLy("trinh-duyet:mo-phong", (yc) => moTuBang(yc));
  xuLy("trinh-duyet:dong-phong", (yc) => (laPhongId(yc.phongId) ? dongPhong(yc.phongId).then((daDong) => ({ ok: true, daDong })) : { ok: false, loi: "Mã phòng không hợp lệ" }));
  xuLy("trinh-duyet:xoa-phong", (yc) => xoaDuLieuPhong(yc.phongId));
  xuLy("trinh-duyet:chon-tab", (yc) => chonTab(yc));
  xuLy("trinh-duyet:dieu-huong", (yc) => dieuHuong(yc));
  xuLy("trinh-duyet:cua-so-that", (yc) => cuaSoThat(yc));
  xuLy("trinh-duyet:kiem-tra", () => kiemTraMay());
  ipcMain.on("trinh-duyet:da-ve", (e, yc) => {
    if (hopLe(e) && laPhongId(yc?.phongId) && Number.isInteger(yc?.frameId)) daVe(yc.phongId, yc.frameId);
  });
  ipcMain.on("trinh-duyet:nhap", (e, yc) => {
    if (hopLe(e)) nhap(yc?.phongId, yc?.su);
  });

  ngCanh.khiDonDep?.add(donDep);
  ngCanh.khiDoiCuaSo?.add(khiDoiCuaSo);
  ngCanh.app?.on?.("will-quit", choKhiThoat);
  henRanh = setInterval(() => kiemRanh(), 60_000);
  henRanh.unref?.();
  clearInterval(henTabDinhKy);
  henTabDinhKy = setInterval(() => {
    if (xem?.muc && !cuaSoAn) lamMoiTab(xem.muc);
  }, 2000);
  henTabDinhKy.unref?.();
  conSong.clear();
  if (!phuThuoc.boQuaLuoiAnToan) {
    // Lưới an toàn cuối cùng (app kết thúc mà chưa kịp đóng): không để trình duyệt mồ côi giữ hồ sơ của phòng.
    process.once("exit", () => {
      for (const p of conSong) pt.gietDongBo(p);
    });
  }
}

module.exports = {
  dangKy,
  damBao,
  moTrinhDuyet,
  dongPhong,
  // phần thuần (kiểm thử)
  LOAI,
  CAI_DAT_MAC_DINH,
  RONG_BANG,
  NHAP_MOI_GIAY,
  chuanHoaCaiDat,
  timFileChay,
  thamSo,
  thuMucHoSo,
  xoaDuLieuPhong,
  docDevToolsActivePort,
  lamSachPhong,
  canTrinhDuyet,
  lyDoKhongMo,
  kiemDiaChi,
  taoBoDem,
  layLuot,
  chuanHoaNhap,
  doiToaDo,
  lenhChuot,
  lenhPhim,
  // trạng thái chạy (kiểm thử)
  _trangThai: () => ({ chay, dangMo, dangDuPhong, xem, cuaSoAn }),
  _kiemRanh: kiemRanh,
};
