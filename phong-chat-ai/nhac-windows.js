// Mô-đun tiến trình chính — xem phần "mô-đun tính năng" trong main.js.
// dangKy(ngCanh): ngCanh = { app, ipcMain, layCuaSo(), nguoiGuiHopLe(e), guiLen(kenh, duLieu), docDuLieu(), thuMucApp(),
//   khiDonDep: Set<() => void>, khiDoiCuaSo: Set<({ an, focus }) => void> }.
//
// Điều khiển nhanh nhạc đang phát trên Chrome / Cốc Cốc (Windows 10 1809+): một tiến trình con Windows PowerShell 5.1
// chạy nhac-windows.ps1, đọc và điều khiển các phiên phát media của Windows (GSMTC) bằng JSON từng dòng trên
// stdin/stdout. Không native module, không -Command / -EncodedCommand, không lách Group Policy hay Constrained
// Language: gặp chính sách chặn thì báo và tắt tính năng.
//
// IPC (renderer → main, đều kiểm người gửi bằng nguoiGuiHopLe):
//   nhac:bat-dau ({ thuLai }) → { hoTro, ly }   khởi động lười (chỉ Windows; hoặc cầu giả khi chạy dev)
//   nhac:lenh ({ lenh, phien | chiId }) → { ok, loi, soDung? }   lệnh qua danh sách trắng chuanHoaLenh
//   nhac:dung () → true                          người dùng tắt tính năng: dừng tiến trình, xóa trạng thái
// Sự kiện (main → renderer): nhac:trang-thai { phien: [...] }, nhac:anh { id, khoa, src }, nhac:tinh-trang { tinhTrang, ma, … }
//
// Riêng tư: tên bài / nghệ sĩ / ảnh bìa chỉ nằm trong bộ nhớ — không ghi log, không lưu, không đưa vào prompt AI.
// Mô-đun này không ghi log gì cả.
"use strict";
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const childProcess = require("node:child_process");

const APP_AUMID = "vn.queenyflow.xomtroai"; // = renderer/chay-ngam.js APP_USER_MODEL_ID: bỏ phiên của chính app
const BUILD_TOI_THIEU = 17763; // Windows 10 1809: GSMTC có từ bản này
const TOI_DA_ID = 512;
const GIOI_HAN_DONG = 4 * 1024 * 1024; // một dòng stdout dài hơn (ảnh hỏng…) thì bỏ
const GIOI_HAN_ANH_B64 = 1024 * 1024; // ảnh bìa ≤ 600 KB ở script → base64 ≤ 800 KB
const HET_GIO_LENH_MS = 8000;
const CHO_CHAY_LAI_MS = [2000, 10000, 60000]; // sập bất ngờ: chạy lại sau 2 s, 10 s, 60 s; lần sau nữa thì thôi
const CHO_THOAT_MS = 1500; // dừng: gửi "thoat" + đóng stdin, quá hạn mà còn sống thì taskkill /T /F
const AN_LAU_MS = 10 * 60_000; // cửa sổ ẩn quá lâu: dừng hẳn tiến trình (hiện lại thì chạy lại)
const NHIP_FOCUS_MS = 1000;
const NHIP_NEN_MS = 3000; // cửa sổ hiện nhưng không được chọn
const CHO_SAN_SANG_MS = 30_000; // chưa "san-sang" sau chừng này (AV quét, treo lúc nạp): coi như sập
const IM_LANG_TOI_DA_MS = 25_000; // đang quét mà im lặng quá lâu (script gửi "song" mỗi 10 s): coi như treo
const ON_DINH_MS = 60_000; // chạy ổn chừng này thì quên các lần sập trước
const THU_LAI_DICH_VU_MS = 3 * 60_000; // NPSMSvc không trả lời: thử lại thưa
const SO_LAN_THU_DICH_VU = 5;
const VONG_TAT_HET = 3;
const CHO_VONG_TAT_HET_MS = 500;

const LENH_HOP_LE = new Set(["phat", "tam-dung", "doi", "tiep", "lui", "tam-dung-het"]);
const TRANG_THAI_HOP_LE = new Set(["Closed", "Opened", "Changing", "Stopped", "Playing", "Paused"]);
const MIME_ANH = /^image\/(png|jpeg|gif|bmp|webp)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// stderr của powershell.exe theo bảng mã OEM và có thể đã dịch, nhưng các mã lỗi này luôn là chữ ASCII.
const DAU_HIEU_CHINH_SACH = /UnauthorizedAccess|PSSecurityException|AuthorizationManager/i;

// ---------------------------------------------------------------- phần thuần (kiểm thử không cần Windows)

// AUMID (SourceAppUserModelId) → nguồn. Chrome: "Chrome" (cài cho máy), "Chrome.<26 ký tự base32>" (cài cho một người
// dùng), kênh "ChromeBeta" / "ChromeDev" / "ChromeCanary", bản cũ có thể là "chrome.exe"; PWA cài từ trình duyệt có
// "_crx_" ("Chrome._crx_<id>"). Cốc Cốc: AUMID CHƯA kiểm chứng — nhận "CocCoc…" hoặc tên file "browser.exe" (trùng
// Yandex nên chỉ là "Cốc Cốc (?)"; người dùng ghim được trong Cài đặt → Nhạc). "Chromium" (Playwright) không phải Chrome.
function phanLoaiNguon(aumid) {
  const id = String(aumid ?? "");
  if (!id) return { loai: "khac", ten: "?" };
  if (id.toLowerCase() === APP_AUMID) return { loai: "app-nay", ten: "Ultraconnector" };
  const goc = id.split(/[\\/]/).pop();
  if (/_crx_/i.test(id)) return { loai: "pwa", ten: /^chrome/i.test(id) ? "Ứng dụng web (Chrome)" : "Ứng dụng web" };
  if (/^chrome(beta|dev|canary)?(\.|$)/i.test(id) || /^chrome\.exe$/i.test(goc)) return { loai: "chrome", ten: "Google Chrome" };
  if (/coc\s*coc/i.test(id)) return { loai: "coccoc", ten: "Cốc Cốc" };
  if (/yandex/i.test(id)) return { loai: "khac", ten: "Yandex" };
  if (/^browser\.exe$/i.test(goc)) return { loai: "coccoc", ten: "Cốc Cốc (?)", chacChan: false };
  if (/^msedge(beta|dev|canary)?(\.|$)/i.test(id) || /^msedge\.exe$/i.test(goc)) return { loai: "edge", ten: "Microsoft Edge" };
  return { loai: "khac", ten: goc.replace(/^.*!/, "").replace(/\.exe$/i, "") || id };
}

// Một dòng stdout của tiến trình con → object có trường t, hoặc null (dòng rác: banner, lỗi chữ thường, BOM…).
function docDong(dong) {
  const s = String(dong ?? "")
    .replace(/^\uFEFF/, "")
    .trim();
  if (!s.startsWith("{") || !s.endsWith("}")) return null;
  try {
    const o = JSON.parse(s);
    return o && typeof o === "object" && !Array.isArray(o) && typeof o.t === "string" ? o : null;
  } catch {
    return null;
  }
}

// Bộ tách dòng cho stdout: gom các mảnh, gọi onDong(dong) cho từng dòng đủ; một dòng dài quá toiDa bị bỏ trọn (cả
// phần còn lại tới hết dòng), không làm hỏng các dòng sau.
function taoBoTachDong(onDong, toiDa = GIOI_HAN_DONG) {
  let dem = "";
  let boQua = false;
  return (manh) => {
    const s = String(manh);
    let dau = 0;
    for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", dau)) {
      const phan = s.slice(dau, i);
      dau = i + 1;
      if (boQua) {
        boQua = false;
        dem = "";
        continue;
      }
      const dong = dem + phan;
      dem = "";
      if (dong.length > toiDa) continue;
      onDong(dong);
    }
    if (dau < s.length && !boQua) {
      dem += s.slice(dau);
      if (dem.length > toiDa) {
        dem = "";
        boQua = true;
      }
    }
  };
}

// Lệnh từ giao diện (IPC) → lệnh gửi xuống PowerShell (chưa có id). Chỉ danh sách trắng; không bao giờ ghép chuỗi vào
// mã PowerShell (script chỉ so sánh chuỗi). null = từ chối.
function chuanHoaLenh(dau) {
  if (!dau || typeof dau !== "object" || !LENH_HOP_LE.has(dau.lenh)) return null;
  if (dau.lenh === "tam-dung-het") {
    const chiId = Array.isArray(dau.chiId) ? [...new Set(dau.chiId.filter((x) => typeof x === "string" && x && x.length <= TOI_DA_ID))].slice(0, 16) : [];
    return chiId.length ? { lenh: "tam-dung-het", chiId } : null;
  }
  if (typeof dau.phien !== "string" || !dau.phien || dau.phien.length > TOI_DA_ID) return null;
  return { lenh: dau.lenh, phien: dau.phien };
}

// os.release() trên Windows: "10.0.22631" → 22631.
function buildTuRelease(release) {
  const m = /^\d+\.\d+\.(\d+)/.exec(String(release || ""));
  return m ? Number(m[1]) : 0;
}

// Thư mục Windows (như cli.js thuMucWindows): biến môi trường không phân biệt hoa thường.
function thuMucWindows(env = process.env) {
  const lay = (ten) => {
    const k = Object.keys(env || {}).find((x) => x.toUpperCase() === ten);
    return k ? env[k] : undefined;
  };
  return lay("SYSTEMROOT") || lay("WINDIR") || "C:\\Windows";
}

// Luôn gọi Windows PowerShell 5.1 bằng đường dẫn tuyệt đối (pwsh 7 không có WinRT; file lạ trong PATH hay thư mục hiện
// tại không chiếm chỗ được).
function duongDanPowerShell(thuMucWin) {
  return path.win32.join(thuMucWin, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

// Chỉ -File (không -Command / -EncodedCommand). -ExecutionPolicy Bypass chỉ áp cho phiên này, không thắng Group Policy.
function thamSoPowerShell(fileKichBan) {
  return ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", fileKichBan];
}

// Môi trường cho powershell.exe: bỏ PSModulePath (mở app từ cửa sổ PowerShell 7 thì biến này trỏ tới module của
// pwsh, Windows PowerShell 5.1 tự nạp nhầm ConvertTo-Json bản 7 và hỏng). Không đụng biến nào khác.
function moiTruongCon(env = process.env) {
  const ra = { ...env };
  for (const k of Object.keys(ra)) if (k.toUpperCase() === "PSMODULEPATH") delete ra[k];
  return ra;
}

// caiDat.nhac = { bat, nguon: { chrome, coccoc, edge, pwa, khac }, ghim: { <AUMID ≤ 512 ký tự>: "chrome" | "coccoc" } }.
const CAI_DAT_NHAC_MAC_DINH = Object.freeze({
  bat: true,
  nguon: Object.freeze({ chrome: true, coccoc: true, edge: false, pwa: false, khac: false }),
  ghim: Object.freeze({}),
});
function chuanHoaCaiDatNhac(cu) {
  const c = cu && typeof cu === "object" && !Array.isArray(cu) ? cu : {};
  const nguonCu = c.nguon && typeof c.nguon === "object" && !Array.isArray(c.nguon) ? c.nguon : {};
  const nguon = {};
  for (const [k, md] of Object.entries(CAI_DAT_NHAC_MAC_DINH.nguon)) nguon[k] = typeof nguonCu[k] === "boolean" ? nguonCu[k] : md;
  const ghim = {};
  if (c.ghim && typeof c.ghim === "object" && !Array.isArray(c.ghim)) {
    for (const [id, loai] of Object.entries(c.ghim).slice(0, 64)) {
      if (!id || id.length > TOI_DA_ID || id === "__proto__") continue;
      if (loai === "chrome" || loai === "coccoc") ghim[id] = loai;
    }
  }
  return { bat: typeof c.bat === "boolean" ? c.bat : true, nguon, ghim };
}

const chuoi = (x, toiDa) => (typeof x === "string" ? x.slice(0, toiDa) : "");

// Danh sách phiên từ script → bản gửi giao diện: lọc giá trị, gắn nguồn, bỏ phiên của chính app, bỏ id trùng.
function chuanHoaPhien(ds) {
  const ra = [];
  const thay = new Set();
  for (const p of Array.isArray(ds) ? ds.slice(0, 32) : []) {
    if (!p || typeof p !== "object") continue;
    const id = typeof p.id === "string" ? p.id : "";
    if (!id || id.length > TOI_DA_ID || thay.has(id)) continue;
    const nguon = phanLoaiNguon(id);
    if (nguon.loai === "app-nay") continue;
    thay.add(id);
    ra.push({
      id,
      tieuDe: chuoi(p.tieuDe, 500),
      ngheSi: chuoi(p.ngheSi, 300),
      album: chuoi(p.album, 300),
      trangThai: TRANG_THAI_HOP_LE.has(p.trangThai) ? p.trangThai : "Khac",
      phat: p.phat === true,
      dung: p.dung === true,
      tiep: p.tiep === true,
      lui: p.lui === true,
      hienTai: p.hienTai === true,
      nguon,
    });
  }
  return ra;
}

// Ảnh bìa từ script → { id, khoa, src } (data: URL chỉ gồm ký tự base64, an toàn khi đặt vào CSS url(…)), hoặc null.
function chuanHoaAnh(o) {
  const id = typeof o?.id === "string" ? o.id : "";
  if (!id || id.length > TOI_DA_ID || !MIME_ANH.test(String(o.mime))) return null;
  if (typeof o.b64 !== "string" || !o.b64 || o.b64.length > GIOI_HAN_ANH_B64 || !BASE64.test(o.b64)) return null;
  return { id, khoa: `${chuoi(o.tieuDe, 500)}|${chuoi(o.ngheSi, 300)}`, src: `data:${o.mime};base64,${o.b64}` };
}

// ---------------------------------------------------------------- vòng đời tiến trình con
// tc: { guiLen(kenh, duLieu), nenTang, release, fileKichBan, thuMucWindows, env, spawn, dungTienTrinh(c), coFile(f),
//       gia: null | { lenh, thamSo, env } (cầu giả khi chạy dev), cuaSo: { an, focus } lúc tạo }
function taoBoNhac(tc = {}) {
  const guiLen = tc.guiLen || (() => {});
  const nenTang = tc.nenTang ?? process.platform;
  const thuMucWin = tc.thuMucWindows || thuMucWindows(tc.env);
  const spawnFn = tc.spawn || childProcess.spawn;
  const coFile = tc.coFile || ((f) => fs.existsSync(f));
  const dungTienTrinh =
    tc.dungTienTrinh ||
    ((c) => {
      if (!c || c.pid === undefined) return;
      if (nenTang === "win32") childProcess.execFile(path.win32.join(thuMucWin, "System32", "taskkill.exe"), ["/pid", String(c.pid), "/T", "/F"], { windowsHide: true }, () => {});
      else {
        try {
          c.kill("SIGKILL");
        } catch {
          // đã thoát
        }
      }
    });

  let con = null; // tiến trình đang dùng
  let ttCon = null; // { c, henSanSang, lyDoGiet, loiChu }
  let sanSang = false;
  let nghi = false; // đã bảo script nghỉ quét (cửa sổ ẩn)
  let daYeuCau = false; // giao diện muốn chạy (đã batDau, chưa dung)
  let daDonDep = false; // app đang thoát: không chạy lại nữa
  let an = !!tc.cuaSo?.an;
  let focus = tc.cuaSo?.focus !== false;
  let khongHoTro = null; // { ma, chiTiet }: không tự chạy lại (trừ dịch vụ không trả lời: thử lại thưa)
  let loi = null; // { ma: "sap-lien-tuc", … }: chờ người dùng bấm Thử lại
  let soLanSap = 0;
  let soLanThuDichVu = 0;
  let henLai = null;
  let henAnLau = null;
  let henOnDinh = null;
  let henCanh = null;
  let henThuDichVu = null;
  let maLenh = 0;
  const choKetQua = new Map(); // id → { c, xong }
  const dangDung = new Set(); // tiến trình đã được bảo dừng (chờ thoát / taskkill)
  let phien = []; // trạng thái mới nhất — chỉ trong bộ nhớ
  const anh = new Map(); // AUMID → { id, khoa, src }
  let tinhTrang = { tinhTrang: "chua-chay" };

  const baoTinhTrang = (tt) => {
    tinhTrang = tt;
    guiLen("nhac:tinh-trang", { ...tt });
  };
  const nhip = () => (focus ? NHIP_FOCUS_MS : NHIP_NEN_MS);
  const ghi = (c, obj) => {
    try {
      if (c && c.stdin && c.stdin.writable && !c.stdin.destroyed) {
        c.stdin.write(`${JSON.stringify(obj)}\n`);
        return true;
      }
    } catch {
      // ống đã đóng
    }
    return false;
  };
  const xoaBoNho = () => {
    const coGi = phien.length > 0 || anh.size > 0;
    phien = [];
    anh.clear();
    if (coGi) guiLen("nhac:trang-thai", { phien: [] });
  };
  const huyCanh = () => {
    clearTimeout(henCanh);
    henCanh = null;
  };
  const datCanh = () => {
    huyCanh();
    if (!con || !sanSang || nghi) return;
    const c = con;
    henCanh = setTimeout(() => {
      henCanh = null;
      if (c === con && ttCon) {
        ttCon.lyDoGiet = "treo";
        dungTienTrinh(c);
      }
    }, IM_LANG_TOI_DA_MS);
  };

  function lyDoKhongHoTro() {
    if (tc.gia) return null; // cầu giả khi chạy dev: bỏ qua kiểm tra nền tảng
    if (nenTang !== "win32") return { ma: "khong-phai-windows" };
    const release = tc.release ?? os.release();
    if (buildTuRelease(release) < BUILD_TOI_THIEU) return { ma: "windows-cu", chiTiet: String(release) };
    if (!tc.fileKichBan || !coFile(tc.fileKichBan)) return { ma: "thieu-kich-ban" };
    return null;
  }

  function khoiDongNeuDuoc() {
    if (con || !daYeuCau || daDonDep || khongHoTro || loi || henLai || an) return;
    khoiDongCon();
  }

  function khoiDongCon() {
    let lenh;
    let thamSo;
    let tuyChon;
    if (tc.gia) {
      lenh = tc.gia.lenh;
      thamSo = tc.gia.thamSo;
      tuyChon = { env: tc.gia.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] };
    } else {
      lenh = duongDanPowerShell(thuMucWin);
      thamSo = thamSoPowerShell(tc.fileKichBan);
      tuyChon = { cwd: thuMucWin, env: moiTruongCon(tc.env ?? process.env), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] };
    }
    let c;
    try {
      c = spawnFn(lenh, thamSo, tuyChon);
    } catch (e) {
      khongHoTro = { ma: e?.code || "khong-chay-duoc", chiTiet: "" };
      baoTinhTrang({ tinhTrang: "khong-ho-tro", ...khongHoTro });
      return;
    }
    const tt = { c, lyDoGiet: null, loiChu: "", henSanSang: null };
    con = c;
    ttCon = tt;
    sanSang = false;
    nghi = false;
    baoTinhTrang({ tinhTrang: "dang-mo" });
    const tach = taoBoTachDong((dong) => {
      const o = docDong(dong);
      if (o) xuLy(c, o);
    });
    c.stdout?.setEncoding?.("utf8");
    c.stdout?.on("data", tach);
    c.stderr?.setEncoding?.("utf8");
    c.stderr?.on("data", (s) => {
      tt.loiChu = (tt.loiChu + s).slice(-4000);
    });
    c.stdin?.on?.("error", () => {}); // EPIPE khi tiến trình đã thoát
    let daKetThuc = false;
    const ketThuc = (maThoat, loiSpawn) => {
      if (daKetThuc) return;
      daKetThuc = true;
      clearTimeout(tt.henSanSang);
      ketThucCon(tt, maThoat, loiSpawn);
    };
    c.on("error", (e) => {
      if (c.pid === undefined || String(e?.syscall || "").startsWith("spawn")) ketThuc(null, e);
    });
    c.on("close", (ma) => ketThuc(ma, null));
    tt.henSanSang = setTimeout(() => {
      if (c === con && !sanSang) {
        tt.lyDoGiet = "khong-san-sang";
        dungTienTrinh(c);
      }
    }, CHO_SAN_SANG_MS);
    // Script mặc định quét 1 s/lần; cửa sổ không được chọn thì thưa hơn (script đọc lệnh này sau khi sẵn sàng).
    if (!focus) ghi(c, { lenh: "nhip", ms: NHIP_NEN_MS });
  }

  function ketThucCon(tt, maThoat, loiSpawn) {
    const c = tt.c;
    for (const [id, cho] of choKetQua) {
      if (cho.c !== c) continue;
      choKetQua.delete(id);
      cho.xong({ ok: false, loi: "tien-trinh-da-dung" });
    }
    const coY = dangDung.delete(c);
    if (con !== c) return; // tiến trình cũ, đã được thay
    con = null;
    ttCon = null;
    sanSang = false;
    nghi = false;
    huyCanh();
    clearTimeout(henOnDinh);
    henOnDinh = null;
    xoaBoNho();
    if (loiSpawn) {
      khongHoTro = { ma: loiSpawn.code === "ENOENT" ? "ENOENT" : loiSpawn.code || "khong-chay-duoc", chiTiet: "" };
      baoTinhTrang({ tinhTrang: "khong-ho-tro", ...khongHoTro });
      return;
    }
    if (khongHoTro) {
      // đã báo khi nhận dòng "khong-ho-tro"; dịch vụ media không trả lời thì vài phút sau thử lại
      if (khongHoTro.ma === "dich-vu-khong-tra-loi" && daYeuCau && !daDonDep && soLanThuDichVu < SO_LAN_THU_DICH_VU) {
        clearTimeout(henThuDichVu);
        henThuDichVu = setTimeout(() => {
          henThuDichVu = null;
          if (khongHoTro?.ma !== "dich-vu-khong-tra-loi") return;
          soLanThuDichVu++;
          khongHoTro = null;
          khoiDongNeuDuoc();
        }, THU_LAI_DICH_VU_MS);
      }
      return;
    }
    if (DAU_HIEU_CHINH_SACH.test(tt.loiChu)) {
      // Group Policy (AllSigned / Restricted…) chặn nạp script: không chạy lại, không lách.
      khongHoTro = { ma: "chinh-sach-chan", chiTiet: tt.loiChu.slice(-500) };
      baoTinhTrang({ tinhTrang: "khong-ho-tro", ...khongHoTro });
      return;
    }
    if (coY || daDonDep || !daYeuCau) {
      baoTinhTrang({ tinhTrang: "da-dung" });
      return;
    }
    // Sập / treo bất ngờ: chạy lại có giãn cách; quá số lần thì thôi và báo (kèm cuối stderr để chẩn đoán).
    soLanSap++;
    if (soLanSap > CHO_CHAY_LAI_MS.length) {
      loi = { ma: "sap-lien-tuc", maThoat: maThoat ?? null, lyDo: tt.lyDoGiet, chiTiet: tt.loiChu.slice(-1000) };
      baoTinhTrang({ tinhTrang: "loi", ...loi });
      return;
    }
    const cho = CHO_CHAY_LAI_MS[soLanSap - 1];
    baoTinhTrang({ tinhTrang: "cho-chay-lai", lan: soLanSap, sauMs: cho, lyDo: tt.lyDoGiet });
    henLai = setTimeout(() => {
      henLai = null;
      khoiDongNeuDuoc();
    }, cho);
  }

  function xuLy(c, o) {
    if (c !== con) return; // dòng muộn của tiến trình cũ
    if (sanSang && !nghi) datCanh();
    switch (o.t) {
      case "san-sang":
        sanSang = true;
        clearTimeout(ttCon?.henSanSang);
        clearTimeout(henOnDinh);
        henOnDinh = setTimeout(() => {
          henOnDinh = null;
          soLanSap = 0;
          soLanThuDichVu = 0;
        }, ON_DINH_MS);
        if (an && !nghi) {
          ghi(c, { lenh: "nghi" });
          nghi = true;
        }
        datCanh();
        baoTinhTrang({ tinhTrang: "san-sang", ps: chuoi(o.ps, 40), build: Number(o.build) || 0, anh: o.anh !== false });
        break;
      case "trang-thai": {
        phien = chuanHoaPhien(o.phien);
        const conId = new Set(phien.map((p) => p.id));
        for (const id of anh.keys()) if (!conId.has(id)) anh.delete(id);
        guiLen("nhac:trang-thai", { phien });
        break;
      }
      case "anh": {
        const a = chuanHoaAnh(o);
        if (!a || phanLoaiNguon(a.id).loai === "app-nay") break;
        anh.set(a.id, a);
        guiLen("nhac:anh", a);
        break;
      }
      case "ket-qua": {
        const cho = choKetQua.get(o.id);
        if (!cho) break;
        choKetQua.delete(o.id);
        const kq = { ok: o.ok === true, loi: o.ok === true ? null : chuoi(o.loi, 200) || "loi" };
        if (Number.isInteger(o.soDung) && o.soDung >= 0) kq.soDung = o.soDung;
        cho.xong(kq);
        break;
      }
      case "khong-ho-tro":
        khongHoTro = { ma: chuoi(o.ma, 64) || "khong-ho-tro", chiTiet: chuoi(o.chiTiet, 500) };
        baoTinhTrang({ tinhTrang: "khong-ho-tro", ...khongHoTro });
        break;
      case "loi":
        // lỗi một lần quét (script tự lấy lại manager); chỉ để chẩn đoán, không có tên bài
        baoTinhTrang({ ...tinhTrang, loiQuet: chuoi(o.chiTiet, 300) || chuoi(o.ma, 64) });
        break;
      default:
        break; // "song" và loại lạ
    }
  }

  // Dừng tiến trình đang chạy (giữ hay bỏ daYeuCau là việc của nơi gọi).
  function dungCon() {
    const c = con;
    if (!c) return;
    dangDung.add(c);
    con = null;
    ttCon = null;
    sanSang = false;
    nghi = false;
    huyCanh();
    clearTimeout(henOnDinh);
    henOnDinh = null;
    for (const [id, cho] of choKetQua) {
      if (cho.c !== c) continue;
      choKetQua.delete(id);
      cho.xong({ ok: false, loi: "tien-trinh-da-dung" });
    }
    ghi(c, { lenh: "thoat" });
    try {
      c.stdin?.end();
    } catch {
      // đã đóng
    }
    xoaBoNho();
    baoTinhTrang({ tinhTrang: "da-dung" });
    const hen = setTimeout(() => {
      if (c.exitCode === null && c.signalCode == null) dungTienTrinh(c); // taskkill /T /F như cli.js dungTienTrinh
    }, CHO_THOAT_MS);
    hen.unref?.();
  }

  function guiVaCho(l) {
    const c = con;
    if (!c) return Promise.resolve({ ok: false, loi: "chua-chay" });
    const id = ++maLenh;
    return new Promise((xong) => {
      const hen = setTimeout(() => {
        choKetQua.delete(id);
        xong({ ok: false, loi: "het-gio" });
      }, HET_GIO_LENH_MS);
      const cho = {
        c,
        xong: (kq) => {
          clearTimeout(hen);
          xong(kq);
        },
      };
      choKetQua.set(id, cho);
      if (!ghi(c, { id, ...l })) {
        choKetQua.delete(id);
        cho.xong({ ok: false, loi: "chua-chay" });
      }
    });
  }

  // "Tắt hết": tạm dừng → chờ 500 ms → quét lại (lệnh mới đọc trạng thái thật) → còn phiên Playing thì lặp, tối đa 3
  // vòng. Chrome chỉ có MỘT phiên cho mọi tab: dừng tab này, tab khác đang phát có thể nổi lên thay.
  async function tatHet(l) {
    let tong = 0;
    for (let vong = 1; vong <= VONG_TAT_HET; vong++) {
      const kq = await guiVaCho(l);
      if (!kq.ok) return { ok: tong > 0, loi: kq.loi, soDung: tong, vong };
      const n = kq.soDung || 0;
      tong += n;
      if (n === 0 || vong === VONG_TAT_HET) return { ok: true, loi: null, soDung: tong, vong };
      await new Promise((r) => setTimeout(r, CHO_VONG_TAT_HET_MS));
      if (!con) return { ok: tong > 0, loi: "tien-trinh-da-dung", soDung: tong, vong };
    }
    return { ok: true, loi: null, soDung: tong, vong: VONG_TAT_HET };
  }

  function guiLaiTrangThai() {
    guiLen("nhac:tinh-trang", { ...tinhTrang });
    guiLen("nhac:trang-thai", { phien });
    for (const a of anh.values()) guiLen("nhac:anh", a);
  }

  return {
    // Giao diện muốn chạy (cài đặt bật, cửa sổ hiện). Gọi nhiều lần cũng được (giao diện tải lại: gửi lại trạng thái).
    batDau({ thuLai = false } = {}) {
      if (daDonDep) return { hoTro: false, ly: "dang-thoat" };
      daYeuCau = true;
      if (thuLai) {
        khongHoTro = null;
        loi = null;
        soLanSap = 0;
        soLanThuDichVu = 0;
        clearTimeout(henLai);
        henLai = null;
        clearTimeout(henThuDichVu);
        henThuDichVu = null;
      }
      if (!khongHoTro) khongHoTro = lyDoKhongHoTro();
      if (khongHoTro) {
        baoTinhTrang({ tinhTrang: "khong-ho-tro", ...khongHoTro });
        return { hoTro: false, ly: khongHoTro.ma };
      }
      if (con) {
        guiLaiTrangThai();
        return { hoTro: true, ly: null };
      }
      if (loi) {
        baoTinhTrang({ tinhTrang: "loi", ...loi });
        return { hoTro: true, ly: loi.ma };
      }
      khoiDongNeuDuoc();
      if (!con) guiLen("nhac:tinh-trang", { ...tinhTrang });
      return { hoTro: true, ly: null };
    },
    lenh(dau) {
      const l = chuanHoaLenh(dau);
      if (!l) return Promise.resolve({ ok: false, loi: "lenh-khong-hop-le" });
      if (!con) return Promise.resolve({ ok: false, loi: "chua-chay" });
      return l.lenh === "tam-dung-het" ? tatHet(l) : guiVaCho(l);
    },
    // Người dùng tắt tính năng: dừng tiến trình, quên trạng thái.
    dung() {
      daYeuCau = false;
      clearTimeout(henLai);
      henLai = null;
      clearTimeout(henAnLau);
      henAnLau = null;
      clearTimeout(henThuDichVu);
      henThuDichVu = null;
      loi = null;
      soLanSap = 0;
      if (khongHoTro?.ma === "dich-vu-khong-tra-loi") khongHoTro = null;
      if (con) dungCon();
      else {
        xoaBoNho();
        if (!khongHoTro) baoTinhTrang({ tinhTrang: "da-dung" });
      }
    },
    // App thoát thật / tắt máy / đóng hết cửa sổ (gọi nhiều lần cũng được).
    donDep() {
      daDonDep = true;
      daYeuCau = false;
      for (const h of [henLai, henAnLau, henThuDichVu, henOnDinh]) clearTimeout(h);
      henLai = henAnLau = henThuDichVu = henOnDinh = null;
      dungCon();
    },
    // Cửa sổ ẩn / hiện / được chọn: ẩn thì script nghỉ quét (chỉ chờ stdin, gần như 0 CPU), ẩn quá 10 phút thì dừng
    // hẳn; hiện lại thì quét ngay (1 s khi được chọn, 3 s khi không) hoặc chạy lại.
    doiCuaSo(tt) {
      const anMoi = !!tt?.an;
      const focusMoi = tt?.focus !== false;
      const anTruoc = an;
      const focusTruoc = focus;
      an = anMoi;
      focus = focusMoi;
      if (anMoi && !anTruoc) {
        if (con && !nghi) {
          ghi(con, { lenh: "nghi" });
          nghi = true;
          huyCanh();
        }
        if (!henAnLau) {
          henAnLau = setTimeout(() => {
            henAnLau = null;
            if (an && con) dungCon();
          }, AN_LAU_MS);
        }
      } else if (!anMoi && anTruoc) {
        clearTimeout(henAnLau);
        henAnLau = null;
        if (con) {
          ghi(con, { lenh: "nhip", ms: nhip() });
          if (nghi) {
            ghi(con, { lenh: "tiep-tuc" });
            nghi = false;
            datCanh();
          }
        } else khoiDongNeuDuoc();
      } else if (!anMoi && focusMoi !== focusTruoc && con) {
        ghi(con, { lenh: "nhip", ms: nhip() });
      }
    },
    // Máy thức dậy sau khi ngủ: bảo script lấy lại manager (dịch vụ media có thể đã khởi động lại).
    datLai() {
      if (con) ghi(con, { lenh: "dat-lai" });
    },
    // Lúc tiến trình chính sắp kết thúc: hẹn giờ không còn chạy nữa, giết ngay tiến trình còn sống (không mồ côi).
    gietNgay() {
      for (const c of [con, ...dangDung]) {
        if (!c || c.exitCode !== null || c.signalCode != null) continue;
        try {
          c.kill();
        } catch {
          // đã thoát
        }
      }
    },
    tinhTrang: () => ({ ...tinhTrang }),
    dangChay: () => !!con,
  };
}

// ---------------------------------------------------------------- gắn vào app
function dangKy(ngCanh, tuyChon = {}) {
  const { app, ipcMain } = ngCanh;
  const env = tuyChon.env ?? process.env;
  const nenTang = tuyChon.nenTang ?? process.platform;
  let bo = null;
  let cuaSo = { an: false, focus: true };
  const cuaSoLucNay = () => {
    const w = ngCanh.layCuaSo?.();
    if (!w || w.isDestroyed?.()) return cuaSo;
    try {
      return { an: !w.isVisible() || w.isMinimized(), focus: w.isFocused() };
    } catch {
      return cuaSo;
    }
  };
  const layBo = () => {
    if (bo) return bo;
    // Cầu giả cho E2E trên Linux: chỉ khi chạy dev (chưa đóng gói) và có biến XTA_NHAC_GIA.
    const gia =
      !app.isPackaged && env.XTA_NHAC_GIA
        ? { lenh: process.execPath, thamSo: [path.join(__dirname, "test", "gia", "nhac-gia.js")], env: { ...env, ELECTRON_RUN_AS_NODE: "1" } }
        : null;
    if (!gia && nenTang !== "win32") return null;
    bo = taoBoNhac({
      guiLen: (kenh, duLieu) => ngCanh.guiLen(kenh, duLieu),
      nenTang,
      env,
      gia,
      // powershell.exe không đọc được file nằm trong app.asar → nhac-windows.ps1 ở resources (build.extraResources).
      fileKichBan: app.isPackaged ? path.join(process.resourcesPath || __dirname, "nhac-windows.ps1") : path.join(__dirname, "nhac-windows.ps1"),
      cuaSo: cuaSoLucNay(),
      ...tuyChon.boNhac,
    });
    return bo;
  };

  ipcMain.handle("nhac:bat-dau", (e, yc) => {
    if (!ngCanh.nguoiGuiHopLe(e)) return { hoTro: false, ly: "nguoi-gui-la" };
    const b = layBo();
    if (!b) return { hoTro: false, ly: "khong-phai-windows" };
    return b.batDau({ thuLai: yc?.thuLai === true });
  });
  ipcMain.handle("nhac:lenh", (e, dau) => {
    if (!ngCanh.nguoiGuiHopLe(e)) return { ok: false, loi: "nguoi-gui-la" };
    if (!bo) return { ok: false, loi: "chua-chay" };
    return bo.lenh(dau);
  });
  ipcMain.handle("nhac:dung", (e) => {
    if (!ngCanh.nguoiGuiHopLe(e)) return false;
    bo?.dung();
    return true;
  });
  ngCanh.khiDonDep.add(() => bo?.donDep());
  ngCanh.khiDoiCuaSo.add((tt) => {
    cuaSo = { an: !!tt?.an, focus: tt?.focus !== false };
    bo?.doiCuaSo(cuaSo);
  });
  // Lúc tiến trình chính kết thúc thật: hẹn giờ 1,5 s của donDep có thể không kịp chạy → giết đồng bộ cái còn sống.
  app.on?.("quit", () => bo?.gietNgay());
  // Máy thức dậy: dịch vụ media của Windows có thể đã khởi động lại.
  Promise.resolve(app.whenReady?.())
    .then(() => {
      const pm = tuyChon.powerMonitor ?? require("electron").powerMonitor;
      pm?.on?.("resume", () => bo?.datLai());
    })
    .catch(() => {});
}

module.exports = {
  dangKy,
  taoBoNhac,
  phanLoaiNguon,
  docDong,
  taoBoTachDong,
  chuanHoaLenh,
  chuanHoaPhien,
  chuanHoaAnh,
  chuanHoaCaiDatNhac,
  buildTuRelease,
  thuMucWindows,
  duongDanPowerShell,
  thamSoPowerShell,
  moiTruongCon,
  APP_AUMID,
  CAI_DAT_NHAC_MAC_DINH,
  HANG: {
    BUILD_TOI_THIEU,
    GIOI_HAN_DONG,
    HET_GIO_LENH_MS,
    CHO_CHAY_LAI_MS,
    CHO_THOAT_MS,
    AN_LAU_MS,
    NHIP_FOCUS_MS,
    NHIP_NEN_MS,
    CHO_SAN_SANG_MS,
    IM_LANG_TOI_DA_MS,
    ON_DINH_MS,
    THU_LAI_DICH_VU_MS,
    VONG_TAT_HET,
    CHO_VONG_TAT_HET_MS,
  },
};
