const { app, BrowserWindow, ipcMain, shell, nativeTheme, dialog, Menu, Tray, Notification, nativeImage, powerMonitor, session, safeStorage, protocol, clipboard, ClipboardItem } = require("electron");
const { exec, execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const chayNgam = require("./renderer/chay-ngam"); // chạy ngầm ở khay hệ thống (logic thuần, có kiểm thử)
const gdChuan = require("./renderer/giao-dien-chuan"); // mặc định + chuẩn hóa caiDat.giaoDien (logic thuần, có kiểm thử)

// Thông báo Windows (toast) cần AppUserModelId trùng lối tắt Start/Desktop do bộ cài tạo (= build.appId); đặt thật sớm,
// trước khi có cửa sổ / thông báo nào.
if (process.platform === "win32") app.setAppUserModelId(chayNgam.APP_USER_MODEL_ID);

// App đổi tên "Phòng chat AI" → "Xóm Trọ AI" → "Ultraconnector" (2.5): thư mục dữ liệu mặc định đi theo tên app
// (%APPDATA%\Ultraconnector). Máy đã dùng bản cũ thì dùng tiếp thư mục cũ để giữ phòng chat, cài đặt, API key, mô phỏng,
// model giọng nói. Phải chạy trước mọi app.getPath("userData") và trước requestSingleInstanceLock (khóa một bản app nằm
// trong thư mục này).
(() => {
  try {
    const moi = app.getPath("userData");
    if (fs.existsSync(path.join(moi, "du-lieu.json"))) return;
    for (const ten of ["Xóm Trọ AI", "Xom Tro AI", "Phòng chat AI", "Phong chat AI"]) {
      const cu = path.join(app.getPath("appData"), ten);
      if (path.resolve(cu) !== path.resolve(moi) && fs.existsSync(path.join(cu, "du-lieu.json"))) {
        app.setPath("userData", cu);
        // Chromium tạo sẵn thư mục mặc định theo tên mới trước khi main.js chạy: còn rỗng thì dọn (rmdir không xóa
        // thư mục có file).
        try {
          fs.rmdirSync(moi);
        } catch {
          // không rỗng / không có: để yên
        }
        return;
      }
    }
    // Linux với bảng mã "C" bỏ mất tên có dấu → userData thành chính thư mục cấu hình gốc: dùng tên không dấu.
    if (path.resolve(moi) === path.resolve(app.getPath("appData"))) app.setPath("userData", path.join(app.getPath("appData"), "Ultraconnector"));
  } catch {
    // không đọc được đường dẫn: dùng thư mục mặc định
  }
})();

const cli = require("./cli");
// Ultraconnector: mỗi lượt hỏi AI đi qua dinh-tuyen.js (gói tháng qua app / API key / API trước rồi gói tháng).
const dinhTuyen = require("./dinh-tuyen");
const ketNoiApi = require("./ket-noi-api");
const { taoKhoKhoa } = require("./khoa-api");
const tepMedia = require("./tep-media"); // ảnh / video trong khung chat (vé xta-tep://), ảnh dán, ảnh gửi kèm cho AI
// Phải khai báo trước khi app sẵn sàng: stream (tua video), fetch, secure (không bị coi là nội dung hỗn hợp).
protocol.registerSchemesAsPrivileged([{ scheme: tepMedia.SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const khoTep = tepMedia.taoKhoTep();
const moPhong = require("./main-mo-phong");
const trinhDuyet = require("./trinh-duyet"); // trình duyệt riêng của phòng (🌐): mở, xem trong app, giành quyền

const hanMuc = require("./han-muc");
const { chuanHoaCaiDatNhac } = require("./nhac-windows"); // caiDat.nhac: trình phát nhạc Chrome / Cốc Cốc
const giongNoi = require("./giong-noi"); // caiDat.giongNoi: nói thay gõ (Whisper chạy trên máy)

let dich = null;
function dichVu() {
  if (!dich) dich = require("./dich");
  return dich;
}

const thuMucApp = () => app.getPath("userData");
const fileDuLieu = () => path.join(thuMucApp(), "du-lieu.json");

const DU_LIEU_MAC_DINH = {
  phong: [],
  caiDat: {
    ai: Object.fromEntries(Object.entries(cli.AI_MAC_DINH).map(([id, c]) => [id, { ...structuredClone(c), batDau: id === "claude" }])),
    aiMacDinh: "claude",
    soLuotTuDongToiDa: 4,
    tenNguoiDung: "Bạn",
    dich: { nguon: "ollama", diaChi: "http://127.0.0.1:11434", model: "qwen3:8b", ai: "claude", modelAi: "", dichTrongCode: false, tuDong: false },
    giaoDien: { ...gdChuan.MAC_DINH },
    // Nhạc: { bat, nguon: { chrome, coccoc, edge, pwa, khac }, ghim: { <AUMID>: "chrome" | "coccoc" } } (nhac-windows.js).
    nhac: chuanHoaCaiDatNhac(null),
    // Trình duyệt của AI: { loai: edge|chrome|coccoc, an (chỉ hiện trong app), tuDong (tự đóng khi rảnh), rong (bảng xem) }.
    trinhDuyet: trinhDuyet.chuanHoaCaiDat(null),
    // Giọng nói: { bat (hiện nút micro), model, ngonNgu (vi | tu-dong), micro (deviceId) } (giong-noi.js).
    giongNoi: giongNoi.chuanHoaCaiDat(null),
    // Chạy ngầm: chayNgam, thongBaoKhiAn, moCungWindows, daBaoChayNgam (tiến trình chính giữ bản gốc, xem "chạy ngầm").
    ...chayNgam.MAC_DINH,
  },
};

// Thanh tiêu đề do Windows vẽ đè (nút ─ □ ✕): trong suốt, màu ký hiệu đủ tương phản trên nền mặc định của từng chủ đề
// (≈ 11:1). Cao bằng đầu khung (--cao-dau 48px); chất liệu Kính: khung nổi cách mép trên 8px nên đầu khung kéo tới 56px
// (nội dung có tâm ở 28px, styles.css) → lớp nút cao 56px, tâm 28, và thân khung bắt đầu ngay dưới lớp nút.
function lopPhuTieuDe(toi, kinh = false) {
  return { color: "#00000000", symbolColor: toi ? "#c9c8c2" : "#3d3c38", height: kinh ? 56 : 48 };
}

// Chất liệu Kính (backdrop-filter) chỉ đẹp khi có tăng tốc đồ họa; giao diện tự tắt kính khi người dùng bật "Tự tắt"
// và máy không tăng tốc / chạy pin / Windows bật giảm trong suốt hoặc tương phản cao. Chưa có số liệu GPU (trước sự
// kiện "gpu-info-update") thì coi như có, tránh tắt nhầm lúc mở app.
function trangThaiHieuUng() {
  let gpu = true;
  try {
    const v = app.getGPUFeatureStatus()?.gpu_compositing;
    if (v !== undefined && v !== null) gpu = String(v).startsWith("enabled");
  } catch {
    // chưa đọc được
  }
  let pin = false;
  try {
    pin = powerMonitor.isOnBatteryPower();
  } catch {
    // nền tảng không hỗ trợ
  }
  return { gpu, pin, giamTrongSuot: !!nativeTheme.prefersReducedTransparency, tuongPhan: !!(nativeTheme.inForcedColorsMode || nativeTheme.shouldUseHighContrastColors) };
}

// Chủ đề của app quyết định cả phần do Windows vẽ (nút thu nhỏ/đóng, thanh cuộn, hộp chọn màu…).
function apChuDeHeThong(chuDe) {
  nativeTheme.themeSource = chuDe === "toi" ? "dark" : chuDe === "sang" ? "light" : "system";
  return nativeTheme.shouldUseDarkColors;
}

function chuanHoaAi(id, cu) {
  const macDinh = { ...structuredClone(cli.AI_MAC_DINH[id]), batDau: id === "claude" };
  if (!cu || typeof cu !== "object") return macDinh;
  // Dữ liệu bản 1.0 (có "thamSo" đầy đủ, không có "engine"): chỉ giữ công tắc bật/tắt.
  if (!cu.engine) return { ...macDinh, batDau: !!cu.batDau };
  const ra = { ...macDinh, ...cu };
  if (!cli.ENGINE[ra.engine]) ra.engine = macDinh.engine;
  if (!Array.isArray(ra.thamSoThem)) ra.thamSoThem = [];
  // Cách kết nối: gói tháng (app) / API key / API trước rồi gói tháng. DeepSeek không có gói tháng → luôn API.
  if (!dinhTuyen.CHE_DO.includes(ra.ketNoi)) ra.ketNoi = macDinh.ketNoi || "goi";
  if (!dinhTuyen.coGoiThang(ra)) ra.ketNoi = "api";
  delete ra.khoa; // key KHÔNG BAO GIỜ nằm trong du-lieu.json (khoa-api.js)
  return ra;
}

// Lỗi đọc dữ liệu (file hỏng): cất bản hỏng sang tên khác rồi báo cho giao diện, KHÔNG để lần lưu sau ghi đè mất.
let canhBaoDuLieu = null;

function docDuLieu() {
  let tho;
  try {
    tho = fs.readFileSync(fileDuLieu(), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return structuredClone(DU_LIEU_MAC_DINH);
    tho = null;
  }
  try {
    if (tho === null) throw new Error("không đọc được file");
    const d = JSON.parse(tho);
    const caiDat = {
      ...DU_LIEU_MAC_DINH.caiDat,
      ...d.caiDat,
      dich: { ...DU_LIEU_MAC_DINH.caiDat.dich, ...(d.caiDat?.dich || {}) },
      giaoDien: gdChuan.chuanHoaGiaoDien(d.caiDat?.giaoDien),
      nhac: chuanHoaCaiDatNhac(d.caiDat?.nhac),
      trinhDuyet: trinhDuyet.chuanHoaCaiDat(d.caiDat?.trinhDuyet),
      giongNoi: giongNoi.chuanHoaCaiDat(d.caiDat?.giongNoi),
      // Dữ liệu cũ chưa có (hoặc hỏng): chạy ngầm bật, thông báo bật, mở cùng Windows tắt.
      ...chayNgam.chuanHoaCaiDat(d.caiDat),
      ai: {},
    };
    for (const id of Object.keys(cli.AI_MAC_DINH)) caiDat.ai[id] = chuanHoaAi(id, d.caiDat?.ai?.[id]);
    return { phong: Array.isArray(d.phong) ? d.phong : [], caiDat, bocCuc: d.bocCuc || null };
  } catch (e) {
    const banHong = `${fileDuLieu()}.hong-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    try {
      fs.renameSync(fileDuLieu(), banHong);
    } catch {
      // không đổi tên được: vẫn dùng mặc định nhưng có cảnh báo
    }
    let goi = null;
    try {
      goi = JSON.parse(fs.readFileSync(`${fileDuLieu()}.bak`, "utf8"));
    } catch {
      goi = null;
    }
    canhBaoDuLieu = `File dữ liệu bị hỏng (${e.message}). Đã cất bản hỏng: ${banHong}.${goi ? " Đã khôi phục từ bản sao lưu gần nhất." : ""}`;
    if (goi) {
      fs.writeFileSync(fileDuLieu(), JSON.stringify(goi, null, 2));
      return docDuLieu();
    }
    return structuredClone(DU_LIEU_MAC_DINH);
  }
}

function luuDuLieu(d) {
  fs.mkdirSync(thuMucApp(), { recursive: true });
  const f = fileDuLieu();
  // Giữ một bản sao lưu của lần lưu tốt trước đó.
  try {
    if (fs.existsSync(f)) {
      JSON.parse(fs.readFileSync(f, "utf8"));
      fs.copyFileSync(f, `${f}.bak`);
    }
  } catch {
    // file hiện tại hỏng: không chép đè lên bản sao lưu tốt
  }
  const tam = `${f}.tmp`;
  fs.writeFileSync(tam, JSON.stringify(d, null, 2));
  fs.renameSync(tam, f);
}

// Mở cửa sổ dòng lệnh để người dùng tự cài đặt / đăng nhập (cần tương tác: trình duyệt, mã xác nhận…).
// env: biến môi trường cho cửa sổ đó (Windows: kèm PATH mới nhất để gõ "claude"… chạy được dù cài sau khi mở app).
function moCuaSoLenh(lenh, tieuDe, env) {
  if (process.platform === "win32") {
    exec(`start "${tieuDe}" cmd /k ${lenh}`, { windowsHide: false, ...(env ? { env } : {}) });
  } else if (process.platform === "darwin") {
    exec(`osascript -e 'tell app "Terminal" to do script "${lenh.replace(/"/g, '\\"')}"'`);
  } else {
    exec(`x-terminal-emulator -e bash -lc ${JSON.stringify(`${lenh}; exec bash`)}`);
  }
}

let cuaSoChinh = null;

// an: tạo cửa sổ ẩn (mở cùng Windows với "--an": chỉ có biểu tượng ở khay).
function taoCuaSo({ an = false, giaoDien = null } = {}) {
  const gd = giaoDien || docDuLieu().caiDat.giaoDien;
  const toi = apChuDeHeThong(gd.chuDe);
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 860,
    minHeight: 580,
    show: !an,
    title: "Ultraconnector",
    icon: path.join(__dirname, "renderer", "icon.png"),
    backgroundColor: toi ? gd.nenToi : gd.nenSang,
    titleBarStyle: "hidden",
    titleBarOverlay: lopPhuTieuDe(toi, gd.chatLieu === "kinh"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Giao diện điều phối chat nhóm (AI gọi nhau), lưu dữ liệu và tiến độ trực tiếp: không được bị hãm khi cửa sổ
      // ẩn xuống khay / thu nhỏ. (Kéo theo: document.hidden luôn false — trạng thái ẩn lấy từ "chay-ngam:cua-so".)
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  cuaSoChinh = win;
  ganChayNgamChoCuaSo(win);
  win.on("closed", () => {
    if (cuaSoChinh === win) cuaSoChinh = null;
  });
}

const guiLen = (kenh, duLieu) => {
  if (cuaSoChinh && !cuaSoChinh.isDestroyed()) cuaSoChinh.webContents.send(kenh, duLieu);
};

// ---------------------------------------------------------------- chạy ngầm (khay hệ thống)
// Bấm ✕ chỉ ẩn cửa sổ: lượt AI, mô phỏng, dịch, tải model vẫn chạy; biểu tượng ở khay để mở lại / Thoát hẳn.
// Mọi đường thoát thật (Thoát hẳn, app.quit, Windows tắt máy / khởi động lại / đăng xuất, bộ cài đóng app để cập nhật)
// đi qua cờ dangThoat nên không bao giờ bị ẩn hay bị hỏi lại. Dọn dẹp (dừng mô phỏng, dừng CLI) chỉ khi thoát thật.
const TEN_APP = chayNgam.TEN_APP;
let caiDatCN = chayNgam.chuanHoaCaiDat(null); // bản gốc của caiDat.chayNgam/thongBaoKhiAn/moCungWindows/daBaoChayNgam
let khay = null;
// Đang thoát thật: chỉ đặt khi chắc chắn thoát (before-quit, session-end, powerMonitor "shutdown", Thoát hẳn, chương
// trình khác đóng app). KHÔNG đặt ở "query-session-end": Windows chỉ hỏi, việc tắt máy còn có thể bị hủy (app khác
// chặn, người dùng bấm Cancel) — khi đó bấm ✕ vẫn phải ẩn như thường, không được thoát giết lượt AI đang chạy.
let dangThoat = false;
const boNhanDong = chayNgam.taoBoNhanDong();
const boHanCheThongBao = chayNgam.taoBoHanChe();
const hopThoaiDangMo = new Set(); // AbortController của các hộp thoại hỏi: đóng hết khi thoát thật
const dangThoatApp = () => dangThoat;
// Biểu tượng có nhìn thấy được không: Windows / macOS luôn có vùng khay; Linux phải dò (null = đang dò, xem doKhayLinux).
let khayHienDuoc = process.platform === "win32" || process.platform === "darwin" ? true : null;
const coBieuTuongKhay = () => !!khay && !khay.isDestroyed();
// Ẩn xuống khay được: có biểu tượng và nó hiện ở đâu đó. Không thì bấm ✕ không bao giờ ẩn (hỏi / thu nhỏ / thoát).
const coKhay = () => coBieuTuongKhay() && khayHienDuoc === true;

// Việc đang chạy: lượt AI (ai:hoi, kể cả lượt hỏi lại khi mất phiên), tải model, dịch; mô phỏng + AI viết kịch bản
// do main-mo-phong.js đếm.
const viecDangChay = { luotAi: 0, taiModel: 0, dich: 0 };
// Phòng chat đang chạy chuỗi lượt (giao diện điều phối chat nhóm, báo qua "chay-ngam:phong-chay"): giữa hai lượt —
// giao diện lưu dữ liệu rồi mới gọi AI kế — không có ai:hoi nào đang chạy nhưng phòng vẫn đang làm, nên vẫn tính.
let soPhongChat = 0;
function demViec() {
  const mp = moPhong.demViec();
  return { luotAi: Math.max(viecDangChay.luotAi, soPhongChat) + mp.vietKichBan, moPhong: mp.moPhong, taiModel: viecDangChay.taiModel, dich: viecDangChay.dich };
}
async function demTrong(loai, viec) {
  viecDangChay[loai]++;
  baoDoiViec();
  try {
    return await viec();
  } finally {
    viecDangChay[loai]--;
    baoDoiViec();
  }
}
let henKhay = null;
function baoDoiViec() {
  if (henKhay) return;
  henKhay = setTimeout(() => {
    henKhay = null;
    capNhatKhay();
  }, 120);
}

// Windows: file .ico nhiều cỡ (Windows tự chọn cỡ theo DPI). macOS / Linux: ảnh PNG nhỏ lấy từ chính file .ico.
function taoAnhKhay() {
  const fileIco = path.join(__dirname, "renderer", "icon.ico");
  if (process.platform === "win32") return nativeImage.createFromPath(fileIco);
  try {
    const [mot, hai] = process.platform === "darwin" ? [16, 32] : [32, 64];
    const ico = fs.readFileSync(fileIco);
    const anh = nativeImage.createFromBuffer(Buffer.from(chayNgam.anhTuIco(ico, mot)), { scaleFactor: 1 });
    const lon = chayNgam.anhTuIco(ico, hai);
    if (lon) anh.addRepresentation({ scaleFactor: 2, buffer: Buffer.from(lon) });
    if (!anh.isEmpty()) return anh;
  } catch {
    // .ico hỏng: dùng ảnh PNG lớn thu nhỏ
  }
  return nativeImage.createFromPath(path.join(__dirname, "renderer", "icon.png")).resize({ width: 32, height: 32 });
}
let anhKhayDem = null;
const anhKhay = () => (anhKhayDem ??= taoAnhKhay());
let anhThongBaoDem = null;
const anhThongBao = () => (anhThongBaoDem ??= nativeImage.createFromPath(path.join(__dirname, "renderer", "icon.png")));

function taoKhay() {
  try {
    const anh = anhKhay();
    if (anh.isEmpty()) throw new Error("không đọc được biểu tượng");
    khay = new Tray(anh);
    khay.on("click", () => hienCuaSo());
    khay.on("double-click", () => hienCuaSo());
    khay.on("balloon-click", () => {
      const f = khiBamBongKhay;
      khiBamBongKhay = null;
      (f || hienCuaSo)();
    });
    capNhatKhay();
    doKhayLinux();
  } catch {
    // Không có khay hệ thống (vd. Linux không có vùng thông báo): bấm ✕ sẽ không ẩn mà hỏi / thu nhỏ.
    khay = null;
  }
}

// Linux: new Tray() thành công cả khi màn hình không có vùng khay — biểu tượng không hiện ở đâu, Electron không báo gì.
// Chỉ coi là có khay khi DBus phiên có chủ khay StatusNotifierWatcher (chayNgam.LENH_HOI_KHAY_LINUX). Không có DBus /
// không có chủ khay / không hỏi được → như máy không có khay. Khay XEmbed kiểu cũ (i3bar, tint2…) không dò được nên
// cũng vậy: ✕ thu nhỏ thay vì ẩn — kém tiện chút nhưng không bao giờ mất cửa sổ.
function doKhayLinux() {
  if (khayHienDuoc !== null) return;
  const diaChi = chayNgam.diaChiDbusPhien(process.env, (f) => fs.existsSync(f));
  if (!diaChi) {
    khayHienDuoc = false;
    return;
  }
  const env = { ...process.env, DBUS_SESSION_BUS_ADDRESS: diaChi };
  const xong = (co) => {
    khayHienDuoc = co;
    if (!co) hienNeuAnVaoHuKhong();
  };
  const thu = (ds) => {
    if (!ds.length) return xong(false);
    const [lenh, thamSo] = ds[0];
    execFile(lenh, thamSo, { env, timeout: 4000, windowsHide: true }, (loi, ra) => {
      const co = loi ? null : chayNgam.docCoChuKhay(ra);
      if (co === null) thu(ds.slice(1));
      else xong(co);
    });
  };
  thu(chayNgam.LENH_HOI_KHAY_LINUX);
}
// Mở "--an" lúc còn đang dò khay mà dò ra không có khay: hiện cửa sổ lại (thu nhỏ), không để nó ẩn vào hư không.
function hienNeuAnVaoHuKhong() {
  const win = cuaSoChinh;
  if (dangThoat || coKhay() || !win || win.isDestroyed() || win.isVisible()) return;
  win.showInactive();
  win.minimize();
}

let kyKhay = "";
function capNhatKhay() {
  if (!coBieuTuongKhay()) return;
  const dem = demViec();
  const chuThich = chayNgam.chuChuThich(dem);
  const trangThai = chayNgam.dongTrangThai(dem);
  const ky = `${chuThich}|${trangThai}|${caiDatCN.chayNgam}`;
  if (ky === kyKhay) return;
  kyKhay = ky;
  khay.setToolTip(chuThich);
  khay.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Mở ${TEN_APP}`, click: () => hienCuaSo() },
      { type: "separator" },
      { label: trangThai, enabled: false },
      { type: "separator" },
      { label: "Bấm ✕ thì chạy ngầm", type: "checkbox", checked: caiDatCN.chayNgam, click: (muc) => datCaiDatCN({ chayNgam: muc.checked }) },
      { type: "separator" },
      { label: "Thoát hẳn", click: () => thoatHanCoHoi() },
    ]),
  );
}

function hienCuaSo() {
  if (dangThoat) return;
  if (!cuaSoChinh || cuaSoChinh.isDestroyed()) {
    if (app.isReady()) taoCuaSo();
    return;
  }
  if (cuaSoChinh.isMinimized()) cuaSoChinh.restore();
  if (!cuaSoChinh.isVisible()) cuaSoChinh.show();
  cuaSoChinh.focus();
}

// Ẩn xuống khay (không có khay thì thu nhỏ — không bao giờ ẩn vào hư không). Không dừng việc gì.
function anCuaSo() {
  const win = cuaSoChinh;
  if (!win || win.isDestroyed()) return;
  if (!coKhay()) {
    win.minimize();
    return;
  }
  win.hide();
  if (!caiDatCN.daBaoChayNgam && baoLanDau()) datCaiDatCN({ daBaoChayNgam: true });
}

const dangXemCuaSo = () => !!cuaSoChinh && !cuaSoChinh.isDestroyed() && cuaSoChinh.isVisible() && !cuaSoChinh.isMinimized() && cuaSoChinh.isFocused();
function trangThaiCuaSo() {
  const win = cuaSoChinh;
  if (!win || win.isDestroyed()) return { an: true, focus: false };
  return { an: !win.isVisible() || win.isMinimized(), focus: win.isFocused() };
}
// Giao diện ngừng vẽ trực tiếp khi tin là cửa sổ đang ẩn, nên không được kẹt ở "ẩn". Lúc thu nhỏ / khôi phục, Windows có
// thể báo sự kiện khi trạng thái chưa đổi xong (vd. focus trước khi hết thu nhỏ): gửi lại một lần sau khi đã ổn định.
let henBaoCuaSo = null;
function baoTrangThaiCuaSo() {
  const tt = trangThaiCuaSo();
  guiLen("chay-ngam:cua-so", tt);
  baoMoDunCuaSo(tt);
  clearTimeout(henBaoCuaSo);
  henBaoCuaSo = setTimeout(() => {
    henBaoCuaSo = null;
    const sau = trangThaiCuaSo();
    guiLen("chay-ngam:cua-so", sau);
    baoMoDunCuaSo(sau);
  }, 300);
}

// ---------------------------------------------------------------- mô-đun tính năng (nhạc, trình duyệt của AI)
// Mỗi mô-đun (nhac-windows.js, trinh-duyet.js) tự đăng ký IPC và tự dọn tiến trình con của nó; main.js chỉ báo vòng đời
// qua hai tập móc dưới đây. IPC của mô-đun phải kiểm người gửi bằng nguoiGuiHopLe(e).
const khiDonDepMoDun = new Set(); // () — thoát thật / tắt máy / đóng hết cửa sổ
const khiDoiCuaSoMoDun = new Set(); // ({ an, focus }) — cửa sổ ẩn / hiện / thu nhỏ / được chọn
function goiMocMoDun(tap, ...thamSo) {
  for (const f of tap) {
    try {
      f(...thamSo);
    } catch (e) {
      console.error(e);
    }
  }
}
function baoMoDunCuaSo(tt) {
  goiMocMoDun(khiDoiCuaSoMoDun, tt);
}
function donDepMoDun() {
  goiMocMoDun(khiDonDepMoDun);
}
const ngCanhMoDun = {
  app,
  ipcMain,
  layCuaSo: () => cuaSoChinh,
  nguoiGuiHopLe: (e) => !!cuaSoChinh && !cuaSoChinh.isDestroyed() && e?.sender === cuaSoChinh.webContents,
  guiLen: (...a) => guiLen(...a),
  docDuLieu: () => docDuLieu(),
  thuMucApp: () => thuMucApp(),
  demTrong: (loai, viec) => demTrong(loai, viec), // việc dài của mô-đun (vd. tải model giọng nói): ✕ / Thoát hẳn hỏi lại
  khiDonDep: khiDonDepMoDun,
  khiDoiCuaSo: khiDoiCuaSoMoDun,
};
for (const moDun of [require("./nhac-windows"), require("./trinh-duyet"), giongNoi]) moDun.dangKy(ngCanhMoDun);

// Hộp thoại gốc của hệ điều hành. Cửa sổ đang ẩn / thu nhỏ thì hiện hộp riêng (không gắn vào cửa sổ không nhìn thấy);
// thoát thật thì tự đóng.
async function hopThoai(tuyChon) {
  const bo = new AbortController();
  hopThoaiDangMo.add(bo);
  try {
    const cha = cuaSoChinh && !cuaSoChinh.isDestroyed() && cuaSoChinh.isVisible() && !cuaSoChinh.isMinimized() ? cuaSoChinh : null;
    const opts = { title: TEN_APP, noLink: true, ...tuyChon, signal: bo.signal };
    return cha ? await dialog.showMessageBox(cha, opts) : await dialog.showMessageBox(opts);
  } finally {
    hopThoaiDangMo.delete(bo);
  }
}
const dongHopThoai = () => {
  for (const bo of hopThoaiDangMo) bo.abort();
};

// Bấm ✕ khi tắt chạy ngầm (hoặc không có khay) mà đang có việc: Chạy ngầm / Thoát hẳn / Hủy.
let dangHoiDong = false;
async function hoiTruocKhiDong() {
  if (dangHoiDong) return;
  dangHoiDong = true;
  try {
    const h = chayNgam.cauHoiDong(demViec(), { coKhay: coKhay(), nenTang: process.platform });
    const { response } = await hopThoai({ type: "warning", message: h.message, detail: h.detail, buttons: h.buttons, defaultId: h.defaultId, cancelId: h.cancelId });
    if (dangThoatApp()) return;
    if (response === 0) anCuaSo();
    else if (response === 1) thoatHan();
  } catch {
    // hộp thoại lỗi: giữ nguyên cửa sổ
  } finally {
    dangHoiDong = false;
  }
}

function thoatHan() {
  dangThoat = true;
  dongHopThoai();
  app.quit();
}

// "Thoát hẳn" ở khay: đang có việc thì xác nhận trước.
let dangHoiThoat = false;
async function thoatHanCoHoi() {
  if (dangThoat || dangHoiThoat) return;
  const dem = demViec();
  if (chayNgam.tongViec(dem) > 0) {
    const h = chayNgam.cauHoiThoat(dem);
    let response = h.cancelId;
    dangHoiThoat = true;
    try {
      ({ response } = await hopThoai({ type: "warning", message: h.message, detail: h.detail, buttons: h.buttons, defaultId: h.defaultId, cancelId: h.cancelId }));
    } catch {
      return;
    } finally {
      dangHoiThoat = false;
    }
    if (response !== 0 || dangThoat) return;
  }
  thoatHan();
}

// Thông báo của hệ điều hành; bấm vào thì chạy khiBam. Windows: thông báo toast hỏng (vd. thiếu lối tắt có
// AppUserModelId) thì dùng bóng thông báo của biểu tượng khay.
let khiBamBongKhay = null;
const thongBaoDangGiu = []; // giữ tham chiếu để còn nhận được "click" khi thông báo đã vào Trung tâm thông báo
function hienThongBao({ title, body, khiBam = null }) {
  const quaKhay = () => {
    if (process.platform !== "win32" || !coKhay()) return false;
    try {
      khiBamBongKhay = khiBam;
      khay.displayBalloon({ title: chayNgam.catKyTu(title, chayNgam.TOI_DA_TIEU_DE), content: chayNgam.catKyTu(body, chayNgam.TOI_DA_NOI_DUNG), iconType: "custom", icon: anhKhay() });
      return true;
    } catch {
      return false;
    }
  };
  let hoTro = false;
  try {
    hoTro = Notification.isSupported();
  } catch {
    hoTro = false;
  }
  if (!hoTro) return quaKhay();
  try {
    const n = new Notification({ title, body, icon: anhThongBao() });
    n.on("click", () => khiBam?.());
    n.on("failed", () => quaKhay());
    thongBaoDangGiu.push(n);
    if (thongBaoDangGiu.length > 20) thongBaoDangGiu.shift();
    n.show();
    return true;
  } catch {
    return quaKhay();
  }
}

// Lần đầu bấm ✕ ẩn app: báo app vẫn chạy ở khay. Windows dùng bóng thông báo của chính biểu tượng khay (chỉ đúng chỗ,
// không cần lối tắt); nơi khác dùng thông báo thường.
function baoLanDau() {
  const { title, body } = chayNgam.thongBaoLanDau(process.platform);
  if (process.platform === "win32" && coKhay()) {
    try {
      khiBamBongKhay = hienCuaSo;
      khay.displayBalloon({ title, content: body, iconType: "custom", icon: anhKhay() });
      return true;
    } catch {
      // thử thông báo thường
    }
  }
  return hienThongBao({ title, body, khiBam: hienCuaSo });
}

// Lượt AI xong / mô phỏng kết thúc mà người dùng không xem cửa sổ: báo một lần, mỗi phòng tối đa một lần mỗi ~10 giây.
// Bấm vào thông báo: hiện cửa sổ và mở đúng phòng.
function thongBaoKhiAn(tt) {
  if (dangThoatApp() || !caiDatCN.thongBaoKhiAn || dangXemCuaSo()) return false;
  if (!boHanCheThongBao.duoc(String(tt.phongId))) return false;
  const { title, body } = chayNgam.noiDungThongBao(tt);
  return hienThongBao({
    title,
    body,
    khiBam: () => {
      hienCuaSo();
      guiLen("chay-ngam:mo-phong", { phongId: tt.phongId });
    },
  });
}

function trangThaiChayNgam() {
  return { ...caiDatCN, coKhay: coKhay(), nenTang: process.platform, moCungMayDuoc: process.platform === "win32", cuaSo: trangThaiCuaSo() };
}

// Đổi cài đặt chạy ngầm (từ hộp thoại hoặc từ khay): tiến trình chính giữ bản gốc, mọi lần lưu du-lieu.json đều mang
// theo bản này, giao diện được báo để cập nhật + lưu ngay.
function datCaiDatCN(moi = {}) {
  const truoc = caiDatCN;
  const tron = { ...caiDatCN };
  for (const k of Object.keys(chayNgam.MAC_DINH)) if (typeof moi?.[k] === "boolean") tron[k] = moi[k];
  caiDatCN = chayNgam.chuanHoaCaiDat(tron);
  if (caiDatCN.moCungWindows !== truoc.moCungWindows) apDungMoCungMay();
  capNhatKhay();
  guiLen("chay-ngam:cai-dat", { ...caiDatCN });
  return trangThaiChayNgam();
}

// Mở cùng Windows (chỉ Windows): khóa Run của người dùng chạy "Ultraconnector.exe --an".
const thamSoMoCung = () => chayNgam.thamSoMoCungMay({ daDongGoi: app.isPackaged, duongDanApp: app.getAppPath() });
function apDungMoCungMay() {
  if (process.platform !== "win32") return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!caiDatCN.moCungWindows, args: thamSoMoCung() });
  } catch {
    // không ghi được registry: bỏ qua
  }
}
// Lúc mở app: khóa Run khác cài đặt (mất, hoặc app đổi chỗ cài) thì ghi lại; đã có đúng thì để yên (người dùng có thể
// đã tắt nó trong Task Manager — không tự bật lại).
function dongBoMoCungMay() {
  if (process.platform !== "win32") return;
  try {
    if (!!app.getLoginItemSettings({ args: thamSoMoCung() }).openAtLogin !== !!caiDatCN.moCungWindows) apDungMoCungMay();
  } catch {
    // bỏ qua
  }
}

// Gắn vào cửa sổ chính: bấm ✕, Windows tắt máy / đăng xuất, báo trạng thái ẩn/hiện cho giao diện.
function ganChayNgamChoCuaSo(win) {
  // Windows: nút ✕ của app không đi qua thông điệp nào; Alt+F4 / thanh tác vụ có SC_CLOSE trước WM_CLOSE. WM_CLOSE
  // không kèm SC_CLOSE = chương trình khác đóng app (bộ cài/gỡ app khi cập nhật, taskkill, Task Manager): thoát thật.
  if (process.platform === "win32" && typeof win.hookWindowMessage === "function") {
    try {
      win.hookWindowMessage(chayNgam.WM_SYSCOMMAND, (wParam) => {
        if (chayNgam.laLenhDong(wParam)) boNhanDong.lenhDong();
      });
      win.hookWindowMessage(chayNgam.WM_CLOSE, () => boNhanDong.wmClose());
    } catch {
      // bỏ qua: chỉ mất khả năng phân biệt
    }
  }
  win.on("close", (e) => {
    if (dangThoatApp()) return;
    if (boNhanDong.dongTuNgoai()) {
      dangThoat = true; // đóng cửa sổ → window-all-closed → thoát, có dọn dẹp
      return;
    }
    const qd = chayNgam.quyetDinhDong({ chayNgam: caiDatCN.chayNgam, dangThoat: false, soViec: chayNgam.tongViec(demViec()), coKhay: coKhay() });
    if (qd === "thoat") return;
    e.preventDefault();
    if (qd === "an") anCuaSo();
    else hoiTruocKhiDong();
  });
  // Windows tắt máy / khởi động lại / đăng xuất: không bao giờ chặn ("query-session-end" không được gọi preventDefault,
  // cũng không coi là đang thoát vì còn có thể bị hủy). "session-end" là chắc chắn: dọn dẹp ngay (Windows sẽ đóng app
  // ngay sau đó).
  win.on("session-end", () => {
    dangThoat = true;
    dongHopThoai();
    moPhong.dungTatCa();
    dinhTuyen.dungTatCa();
    donDepMoDun();
    app.quit();
  });
  for (const ten of ["show", "hide", "minimize", "restore", "maximize", "unmaximize", "focus", "blur"]) win.on(ten, baoTrangThaiCuaSo);
  win.webContents.on("did-finish-load", baoTrangThaiCuaSo);
  win.webContents.on("did-finish-load", () => guiLen("giao-dien:hieu-ung", trangThaiHieuUng()));
  // Giao diện tải lại / sập / bị hủy: các chuỗi lượt nó điều phối không còn nữa.
  const boPhongChat = () => {
    soPhongChat = 0;
    baoDoiViec();
  };
  for (const ten of ["did-navigate", "render-process-gone", "destroyed"]) win.webContents.on(ten, boPhongChat);
}

// ---------------------------------------------------------------- dữ liệu
ipcMain.handle("du-lieu:doc", () => {
  const d = docDuLieu();
  Object.assign(d.caiDat, caiDatCN);
  if (canhBaoDuLieu) {
    d.canhBaoDuLieu = canhBaoDuLieu;
    canhBaoDuLieu = null;
  }
  return d;
});
ipcMain.handle("du-lieu:luu", (_e, d) => {
  // Cài đặt chạy ngầm: bản của tiến trình chính là bản đúng (có thể vừa đổi ở khay mà giao diện chưa kịp nhận).
  if (d?.caiDat && typeof d.caiDat === "object") Object.assign(d.caiDat, caiDatCN);
  luuDuLieu(d);
  return true;
});

// ---------------------------------------------------------------- chạy ngầm
ipcMain.handle("chay-ngam:doc", () => trangThaiChayNgam());
ipcMain.handle("chay-ngam:dat", (_e, moi) => datCaiDatCN(moi));
ipcMain.handle("chay-ngam:hien", () => {
  hienCuaSo();
  return true;
});
ipcMain.on("chay-ngam:phong-chay", (e, n) => {
  if (!cuaSoChinh || cuaSoChinh.isDestroyed() || e.sender !== cuaSoChinh.webContents) return;
  soPhongChat = Math.max(0, Math.floor(Number(n)) || 0);
  baoDoiViec();
});

// ---------------------------------------------------------------- hạn mức gói (5 giờ / tuần)
const fileHanMuc = () => path.join(thuMucApp(), "han-muc.json");
let boNhoHanMuc = {};
try {
  boNhoHanMuc = JSON.parse(fs.readFileSync(fileHanMuc(), "utf8")) || {};
} catch {
  boNhoHanMuc = {};
}
let henGhiHanMuc = null;
function ghiHanMuc(id, duLieu) {
  boNhoHanMuc[id] = duLieu;
  guiLen("han-muc:cap-nhat", { id, duLieu });
  clearTimeout(henGhiHanMuc);
  henGhiHanMuc = setTimeout(() => {
    try {
      fs.writeFileSync(fileHanMuc(), JSON.stringify(boNhoHanMuc));
    } catch {
      // bỏ qua
    }
  }, 1000);
}
const dangLamMoi = new Map();
function lamMoiHanMuc(id) {
  if (dangLamMoi.has(id)) return dangLamMoi.get(id);
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh) return Promise.resolve(null);
  const p = hanMuc
    .layHanMuc(cauHinh)
    .then((kq) => {
      const cu = boNhoHanMuc[id];
      // Lỗi tạm thời: giữ số liệu cũ, chỉ ghi chú lỗi.
      ghiHanMuc(id, kq.ok ? kq : { ...(cu || {}), loi: kq.loi, thuLaiLuc: Date.now(), engine: kq.engine });
      return boNhoHanMuc[id];
    })
    .finally(() => dangLamMoi.delete(id));
  dangLamMoi.set(id, p);
  return p;
}
function lamMoiTatCa() {
  const d = docDuLieu();
  return Promise.all(Object.keys(d.caiDat.ai).filter((id) => d.caiDat.ai[id].batDau).map((id) => lamMoiHanMuc(id)));
}
ipcMain.handle("han-muc:doc", () => boNhoHanMuc);
ipcMain.handle("han-muc:lam-moi", (_e, id) => (id ? lamMoiHanMuc(id) : lamMoiTatCa()));
let henCodex = null;

// ---------------------------------------------------------------- AI
// phong: { id, ten, thuMuc, thuMucThem, quyen, mayTinh, chiaAgent, soAgentToiDa, agentKhongGioiHan, agentDaDat, dungKetNoi,
// phien } do giao diện gửi lên. Mỗi lượt là một việc đang chạy (khay hệ thống) tới khi xong hẳn, kể cả lượt hỏi lại khi
// mất phiên; xong mà người dùng không xem cửa sổ thì báo (chỉ lượt của phòng chat thật — có tên phòng).
ipcMain.handle("ai:hoi", (_e, yeuCau) =>
  demTrong("luotAi", async () => {
    const kq = await hoiAi(yeuCau || {});
    const phong = yeuCau?.phong;
    if (kq && !kq.daDung && phong?.ten) thongBaoKhiAn({ loai: "chat", phongId: phong.id, tenPhong: phong.ten, ai: yeuCau.id, ok: !!kq.ok, text: kq.text });
    return kq;
  }),
);
async function hoiAi({ id, maYeuCau, phong, promptDayDu, promptTiep, promptApi, anh: anhGui, anhLichSu }) {
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh) return { ok: false, text: `Không biết AI "${id}".` };
  const onSuKien = (ev) => {
    if (ev.loai === "han-muc") ghiHanMuc(id, hanMuc.hopNhat(boNhoHanMuc[id], ev));
    guiLen("ai:su-kien", { maYeuCau, id, ...ev });
  };
  // 🌐 Trình duyệt riêng của phòng: mở (hoặc dùng lại) TRƯỚC khi chạy CLI. luotTd.phong là bản sao của phong đã BỎ mọi
  // trinhDuyetCdp giao diện gửi lên; endpoint CDP chỉ do tiến trình chính gán (trinh-duyet.js), cli.js kiểm lại.
  const luotTd = await trinhDuyet.damBao(phong, { cauHinh, onSuKien });
  try {
    // Người dùng vừa bấm Thoát hẳn trong lúc chờ trình duyệt mở: không chạy CLI sau lần dọn dẹp cuối.
    if (dangThoat) return { ok: false, text: "Đã dừng.", daDung: true };
    // promptDayDu / promptApi: đường API không có phiên — luôn gửi toàn bộ lịch sử phòng (promptApi tách khối để cache).
    // Ảnh người dùng gửi (đường dẫn do giao diện chọn từ tin của người dùng): đọc ở đây, gửi kèm cho AI xem được.
    //  anhMoi: ảnh từ sau câu trả lời gần nhất của AI này — cho phiên đang nối tiếp (CLI có phiên đã thấy ảnh cũ).
    //  anhDayDu: ảnh gần nhất trong lịch sử — cho đường không có phiên (API key, phiên mới gửi cả lịch sử).
    const dsMoi = Array.isArray(anhGui) ? anhGui.filter((x) => typeof x === "string").slice(-4) : [];
    const dsLichSu = Array.isArray(anhLichSu) ? anhLichSu.filter((x) => typeof x === "string").slice(-4) : [];
    const { anh: daDoc, boQua } = tepMedia.docAnhGuiAi([...new Set([...dsMoi, ...dsLichSu])], { gioiHan: 8, thuNho: thuNhoAnh });
    const theoDuong = new Map(daDoc.map((a) => [a.duong, a]));
    const chon = (ds) => ds.map((d) => theoDuong.get(tepMedia.chuanHoaDuong(d))).filter(Boolean);
    const anhMoi = chon(dsMoi);
    const anhDayDu = chon([...new Set([...dsLichSu, ...dsMoi])]).slice(-4);
    const lyDoBo = { "qua-lon": "quá lớn, không thu nhỏ được", "dinh-dang": "không phải ảnh PNG / JPEG / GIF / WebP thật", "khong-thay": "không còn trên máy" };
    for (const b of boQua.filter((x) => dsMoi.some((d) => tepMedia.chuanHoaDuong(d) === x.duong)))
      onSuKien({ loai: "ghi-chu", text: `Ảnh ${path.basename(b.duong)} không gửi được cho AI (${lyDoBo[b.lyDo] || b.lyDo}).` });
    const chung = { id, cauHinh, phong: luotTd.phong, thuMucApp: thuMucApp(), maYeuCau, onSuKien, promptDayDu, promptApi, anhDayDu };
    const phien = phong?.phien || null;
    const noiTiep = !!(phien && promptTiep);
    let kq = await dinhTuyen.hoi({ ...chung, phien, prompt: noiTiep ? promptTiep : promptDayDu, anh: noiTiep ? anhMoi : anhDayDu });
    if (!kq.ok && kq.loiPhien && !kq.daDung) {
      onSuKien({ loai: "ghi-chu", text: "Phiên cũ không mở lại được — bắt đầu phiên mới với toàn bộ lịch sử phòng." });
      kq = await dinhTuyen.hoi({ ...chung, phien: null, prompt: promptDayDu, anh: anhDayDu });
      kq.phienMoi = true;
    }
    // Codex (gói tháng) không phát hạn mức trong luồng exec → đọc nhật ký phiên ngay sau lượt.
    if (cauHinh.engine === "codex" && kq.duongKetNoi !== "api") {
      clearTimeout(henCodex);
      henCodex = setTimeout(() => {
        const nk = hanMuc.hanMucCodexNhatKy();
        if (nk.ok) ghiHanMuc(id, { ...nk, engine: "codex" });
      }, 1500);
    }
    return kq;
  } finally {
    luotTd.xong();
  }
}
ipcMain.handle("ai:dung", (_e, maYeuCau) => {
  if (maYeuCau) dinhTuyen.dung(maYeuCau);
  else dinhTuyen.dungTatCa();
  return true;
});
ipcMain.handle("ai:kiem-tra", async (_e, id) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  return cauHinh ? cli.kiemTra(cauHinh) : { daCai: false, phienBan: "" };
});
// "Chọn file…": người dùng tự chỉ file chạy của công cụ (cài ở chỗ app không tự tìm ra). Lưu vào Lệnh của AI đó.
ipcMain.handle("ai:chon-lenh", async (_e, id) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh) return null;
  const eng = cli.engineCua(cauHinh);
  const win = process.platform === "win32";
  const kq = await dialog.showOpenDialog(cuaSoChinh, {
    title: `Chọn file chạy ${eng.ten}${win ? ` (${eng.tenFileWindows || `${eng.lenh}.exe`})` : ""}`,
    defaultPath: app.getPath("home"),
    properties: ["openFile", "dontAddToRecent"],
    filters: win
      ? [
          { name: `${eng.ten} (${eng.lenh}.exe, ${eng.lenh}.cmd)`, extensions: ["exe", "cmd", "bat", "com"] },
          { name: "Mọi file", extensions: ["*"] },
        ]
      : [],
  });
  if (kq.canceled || !kq.filePaths?.[0]) return null;
  return cli.lenhTuFileChon(cauHinh, kq.filePaths[0]);
});
ipcMain.handle("ai:engine", () => cli.moTaEngine());
// Cài đặt / Cập nhật / Đăng nhập / Mở terminal: lệnh, tiêu đề và biến môi trường (PATH mới nhất, đúng file công cụ) do
// cli.js dựng.
function moCuaSoCongCu(loai, cauHinh) {
  const { lenh, tieuDe, env } = cli.cuaSoLenh(loai, cauHinh);
  moCuaSoLenh(lenh, tieuDe, env);
}
ipcMain.handle("ai:cai-dat", (_e, id) => {
  moCuaSoCongCu("cai-dat", docDuLieu().caiDat.ai[id]);
  return true;
});
ipcMain.handle("ai:dang-nhap", (_e, id) => {
  moCuaSoCongCu("dang-nhap", docDuLieu().caiDat.ai[id]);
  return true;
});
// Cập nhật app của AI này (Claude Code / Codex: "<lệnh> update"; Gemini CLI: npm; Antigravity: bộ cài chính thức) trong một
// cửa sổ lệnh — cửa sổ ở lại để người dùng đọc kết quả. Chỉ cửa sổ chính được gọi.
ipcMain.handle("ai:cap-nhat", (e, id) => {
  if (!hopLe(e)) return false;
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh) return false;
  moCuaSoCongCu("cap-nhat", cauHinh);
  return true;
});
// Hỏi Claude Code tài khoản + model đang chọn có bật được Ultracode không (không tốn lượt).
ipcMain.handle("ai:kiem-tra-ultracode", (_e, id) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh || cli.engineCua(cauHinh) !== cli.ENGINE.claude) return { hoTro: null, lyDo: "khong-ap-dung", model: "", text: "" };
  return cli.kiemTraUltracode(cauHinh, { thuMucApp: thuMucApp() });
});
ipcMain.handle("ai:mac-dinh", (_e, id) => (cli.AI_MAC_DINH[id] ? structuredClone(cli.AI_MAC_DINH[id]) : null));
// Mở công cụ ở chế độ tương tác (để tự cài/quản lý plugin, skill, MCP: /plugin, /mcp, /skills…).
ipcMain.handle("ai:mo-terminal", (_e, id) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh) return false;
  moCuaSoCongCu("terminal", cauHinh);
  return true;
});

// ---------------------------------------------------------------- API key (Ultraconnector)
// Key mã hóa bằng safeStorage trong khoa-api.json (không nằm trong du-lieu.json). Giao diện chỉ được đặt / xóa / kiểm tra
// và xem trạng thái (4 ký tự cuối) — không có kênh nào trả key về giao diện.
let khoKhoaApi = null;
const khoKhoa = () => (khoKhoaApi ??= taoKhoKhoa({ thuMuc: thuMucApp(), safeStorage }));
dinhTuyen.datNguonKhoa((ncc) => khoKhoa().lay(ncc));
// Chạy từ mã nguồn (kiểm thử): cho trỏ API tới máy chủ giả lập. Bản đóng gói luôn gọi máy chủ thật của hãng.
const nguonApiThu = () =>
  app.isPackaged ? {} : Object.fromEntries(["anthropic", "openai", "google", "deepseek"].map((n) => [n, process.env[`XTA_API_NGUON_${n.toUpperCase()}`]]).filter(([, v]) => v));
dinhTuyen.datNguonApi(nguonApiThu());
// Địa chỉ API tùy chỉnh (dịch vụ trung gian tương thích OpenAI) người dùng lưu cùng key.
dinhTuyen.datNguonDiaChi((ncc) => khoKhoa().diaChi(ncc));
const hopLe = (e) => !!cuaSoChinh && !cuaSoChinh.isDestroyed() && e?.sender === cuaSoChinh.webContents;
function trangThaiApi() {
  const tt = khoKhoa().trangThai();
  for (const ncc of Object.keys(tt)) {
    const tn = ketNoiApi.layTamNgung(ncc);
    if (tn) tt[ncc].tamNgung = { den: tn.den, ma: tn.ma, text: tn.text };
  }
  return tt;
}
ipcMain.handle("api:trang-thai", (e) => (hopLe(e) ? trangThaiApi() : null));
ipcMain.handle("api:dat-khoa", async (e, yc) => {
  if (!hopLe(e)) return { ok: false, loi: "Không được phép." };
  const kq = await khoKhoa().dat(String(yc?.ncc || ""), yc?.khoa, yc?.diaChi);
  if (kq.ok) ketNoiApi.boTamNgung(yc.ncc);
  return kq;
});
ipcMain.handle("api:xoa-khoa", async (e, yc) => {
  if (!hopLe(e)) return { ok: false, loi: "Không được phép." };
  ketNoiApi.boTamNgung(String(yc?.ncc || ""));
  return khoKhoa().xoa(String(yc?.ncc || ""));
});
ipcMain.handle("api:kiem-tra", async (e, yc) => {
  if (!hopLe(e)) return { ok: false, text: "Không được phép." };
  const ncc = String(yc?.ncc || "");
  if (!ketNoiApi.NCC[ncc]) return { ok: false, text: "Nhà cung cấp không hợp lệ." };
  const khoa = await khoKhoa().lay(ncc);
  if (!khoa && khoKhoa().laHong(ncc)) return { ok: false, text: "Không giải mã được key đã lưu (đổi tài khoản / mật khẩu Windows, hoặc dữ liệu chép từ máy khác) — dán lại key rồi bấm Lưu key." };
  return ketNoiApi.kiemTraKhoa({ ncc, khoa, baseURL: nguonApiThu()[ncc] || khoKhoa().diaChi(ncc) || undefined, tuyChinh: !!khoKhoa().diaChi(ncc) });
});
ipcMain.handle("api:mo-trang-khoa", (e, ncc) => {
  if (!hopLe(e)) return false;
  const url = { anthropic: "https://platform.claude.com/settings/keys", openai: "https://platform.openai.com/api-keys", google: "https://aistudio.google.com/apikey", deepseek: "https://platform.deepseek.com/api_keys" }[ncc];
  if (url) shell.openExternal(url);
  return !!url;
});

// ---------------------------------------------------------------- thư mục & máy tính
ipcMain.handle("thu-muc:chon", async (_e, tieuDe) => {
  const kq = await dialog.showOpenDialog(cuaSoChinh, {
    title: tieuDe || "Chọn thư mục làm việc cho phòng",
    properties: ["openDirectory", "createDirectory"],
  });
  return kq.canceled ? null : kq.filePaths[0];
});
// Chỉ mở THƯ MỤC (thư mục làm việc của phòng) — không mở / chạy file.
ipcMain.handle("thu-muc:mo", (e, p) => {
  if (!hopLe(e) || typeof p !== "string" || !p) return "Không tìm thấy thư mục";
  try {
    return fs.statSync(p).isDirectory() ? shell.openPath(p) : "Không tìm thấy thư mục";
  } catch {
    return "Không tìm thấy thư mục";
  }
});
ipcMain.handle("may-tinh:kiem-tra", () => cli.kiemTraMayTinh());
ipcMain.handle("may-tinh:cai", (_e, loai) => {
  if (loai === "uv") {
    moCuaSoLenh(
      process.platform === "win32"
        ? 'powershell -NoExit -ExecutionPolicy ByPass -Command "irm https://astral.sh/uv/install.ps1 | iex"'
        : "curl -LsSf https://astral.sh/uv/install.sh | sh",
      "Cai uv",
    );
  } else if (loai === "node") {
    shell.openExternal("https://nodejs.org/");
  }
  return true;
});

// ---------------------------------------------------------------- giao diện
// ---------------------------------------------------------------- ảnh / video trong khung chat
// Giao diện chỉ nhận vé (xta-tep://tep/<vé>) cho file media có thật trên ổ máy này; hành động trên file (hiện trong thư
// mục, mở, sao chép, lưu) đều đi qua vé — giao diện không đưa đường dẫn tùy ý cho tiến trình chính mở.
const tenHienThuMuc = () => (process.platform === "win32" ? "Hiện trong thư mục (Show in Explorer)" : process.platform === "darwin" ? "Hiện trong Finder" : "Mở thư mục chứa file");
ipcMain.handle("tep:dang-ky", (e, ds) => {
  if (!hopLe(e) || !Array.isArray(ds)) return [];
  return Promise.all(ds.slice(0, 64).map((d) => (typeof d === "string" ? khoTep.dangKy(d) : { loi: "duong-dan" })));
});
const DUOI_MEDIA = Object.keys(tepMedia.LOAI);
ipcMain.handle("tep:chon", async (e) => {
  if (!hopLe(e)) return [];
  const kq = await dialog.showOpenDialog(cuaSoChinh, {
    title: "Gửi ảnh / video / file vào chat",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Ảnh, video, âm thanh", extensions: DUOI_MEDIA },
      { name: "Mọi file", extensions: ["*"] },
    ],
  });
  if (kq.canceled) return [];
  // File không phải media (mã nguồn, PDF…): giao diện chèn đường dẫn vào ô soạn cho AI tự đọc — kể cả trên ổ mạng.
  return Promise.all(kq.filePaths.slice(0, 20).map(async (d) => (tepMedia.loaiCua(d) ? { ...(await khoTep.dangKy(d)), duong: d } : { loi: "khong-phai-media", duong: d })));
});
const thuMucAnhDan = () => path.join(thuMucApp(), "anh-dan");
ipcMain.handle("tep:luu-dan", async (e, yc) => {
  if (!hopLe(e)) return { loi: "Không được phép." };
  try {
    const kq = tepMedia.luuAnhDan(thuMucAnhDan(), yc?.duLieu, String(yc?.mime || ""));
    return kq.loi ? kq : { ...(await khoTep.dangKy(kq.duong)), dan: true };
  } catch (er) {
    return { loi: `Không lưu được ảnh: ${er.message}` };
  }
});
// Bỏ ảnh dán khỏi khay trước khi gửi: xóa luôn file ảnh dán đó (chỉ file trong thư mục ảnh dán, chưa tin nào nhắc tới).
ipcMain.handle("tep:bo-dan", (e, ve) => {
  if (!hopLe(e)) return false;
  const duong = khoTep.duongCuaVe(String(ve || ""));
  if (!duong || !tepMedia.laAnhDan(thuMucAnhDan(), duong)) return false;
  try {
    if (fs.readFileSync(fileDuLieu(), "utf8").includes(path.basename(duong))) return false;
  } catch {
    // chưa có dữ liệu: không tin nào nhắc tới
  }
  fs.rm(duong, { force: true }, () => {});
  return true;
});
// Phần đầu file ảnh (đủ để đọc kích thước, kể cả JPEG có EXIF / ICC dài).
async function docDauAnh(duong) {
  const fh = await fs.promises.open(duong, "r");
  try {
    const buf = Buffer.alloc(1024 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}
// Electron 45: khay nhớ tạm là API bất đồng bộ kiểu W3C (writeText / write([ClipboardItem])), không còn writeImage.
async function hanhDongTep(ve, hd) {
  const duong = khoTep.duongCuaVe(ve);
  if (!duong) return { loi: "File không còn trong danh sách." };
  if (!(await khoTep.conTon(duong))) return { loi: "File không còn trên máy (đã xóa, đổi tên, hoặc ổ đĩa không trả lời)." };
  if (hd === "thu-muc") shell.showItemInFolder(duong);
  else if (hd === "mo") shell.openPath(duong).then((loi) => loi && dialog.showErrorBox("Không mở được file", loi));
  else if (hd === "chep-duong") await clipboard.writeText(duong);
  else if (hd === "chep-anh") {
    // Xem kích thước từ phần đầu file trước khi giải mã: ảnh cố tình rất lớn ("bom giải nén") không làm đơ / tràn bộ nhớ.
    const kt = tepMedia.kichThuocAnh(await docDauAnh(duong));
    if (!kt) return { loi: "Không sao chép được ảnh định dạng này — dùng “Sao chép đường dẫn”." };
    if (kt.rong * kt.cao > tepMedia.TOI_DA_DIEM_ANH) return { loi: `Ảnh quá lớn để sao chép (${kt.rong}×${kt.cao}) — dùng “Sao chép đường dẫn”.` };
    const anh = nativeImage.createFromPath(duong);
    if (anh.isEmpty()) return { loi: "Không sao chép được ảnh định dạng này." };
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([anh.toPNG()], { type: "image/png" }) })]);
  } else if (hd === "luu") {
    dialog.showSaveDialog(cuaSoChinh, { title: "Lưu một bản sao", defaultPath: path.join(app.getPath("downloads"), path.basename(duong)) }).then((kq) => {
      if (!kq.canceled && kq.filePath && path.resolve(kq.filePath) !== path.resolve(duong))
        fs.copyFile(duong, kq.filePath, (loi) => loi && dialog.showErrorBox("Không lưu được", loi.message));
    });
  } else return { loi: "Hành động không hợp lệ." };
  return { ok: true };
}
ipcMain.handle("tep:hanh-dong", (e, yc) => (hopLe(e) ? hanhDongTep(String(yc?.ve || ""), String(yc?.hd || "")) : { loi: "Không được phép." }));
ipcMain.handle("tep:menu", (e, ve) => {
  if (!hopLe(e)) return false;
  const duong = khoTep.duongCuaVe(String(ve || ""));
  if (!duong) return false;
  // "Sao chép ảnh": nativeImage của Electron chỉ đọc PNG / JPEG.
  const laAnh = /\.(?:png|jpe?g|jfif)$/i.test(duong);
  const lam = (hd) => () =>
    hanhDongTep(String(ve), hd)
      .then((kq) => kq?.loi && dialog.showErrorBox("Không làm được", kq.loi))
      .catch((er) => dialog.showErrorBox("Không làm được", er.message));
  Menu.buildFromTemplate([
    { label: tenHienThuMuc(), click: lam("thu-muc") },
    { label: "Mở bằng ứng dụng mặc định", click: lam("mo") },
    { type: "separator" },
    ...(laAnh ? [{ label: "Sao chép ảnh", click: lam("chep-anh") }] : []),
    { label: "Sao chép đường dẫn", click: lam("chep-duong") },
    { label: "Lưu một bản sao…", click: lam("luu") },
  ]).popup({ window: cuaSoChinh });
  return true;
});
// Ảnh gửi kèm lượt hỏi cho AI: ảnh lớn (ảnh chụp điện thoại…) thu nhỏ về cạnh dài 1568 px, JPEG.
function thuNhoAnh(duong) {
  let kt = null;
  let dau;
  try {
    dau = tepMedia.docDau(duong);
    kt = tepMedia.kichThuocAnh(dau);
  } catch {
    return null;
  }
  if (!kt || kt.rong * kt.cao > tepMedia.TOI_DA_DIEM_ANH) return null; // không đọc được kích thước / quá lớn: bỏ qua ảnh
  const anh = nativeImage.createFromPath(duong);
  if (anh.isEmpty()) return null; // nativeImage chỉ đọc PNG / JPEG
  const { width, height } = anh.getSize();
  const tiLe = Math.min(1, 1568 / Math.max(width, height, 1));
  const nho = tiLe < 1 ? anh.resize({ width: Math.round(width * tiLe), height: Math.round(height * tiLe), quality: "good" }) : anh;
  // nativeImage không theo hướng EXIF (ảnh điện thoại dựng đứng thành nằm ngang) và JPEG không có trong suốt: xoay theo
  // EXIF, đặt lên nền trắng rồi mới nén.
  const kn = nho.getSize();
  const x = tepMedia.xoayNenTrang(nho.toBitmap(), kn.width, kn.height, tepMedia.huongExif(dau));
  return { mime: "image/jpeg", buffer: nativeImage.createFromBitmap(x.buf, { width: x.rong, height: x.cao }).toJPEG(85) };
}

// Tên của bản phát hành (hiện ở Cài đặt → Giới thiệu).
const TEN_BAN = "Ultraconnector";
ipcMain.handle("app:thong-tin", () => ({ phienBan: app.getVersion(), tenBan: TEN_BAN, tenHienThuMuc: tenHienThuMuc(), electron: process.versions.electron, chrome: process.versions.chrome }));
ipcMain.handle("giao-dien:chu-de", (e, { chuDe, nen, kinh } = {}) => {
  const toi = apChuDeHeThong(chuDe);
  const win = BrowserWindow.fromWebContents(e.sender);
  try {
    win?.setTitleBarOverlay(lopPhuTieuDe(toi, kinh === true));
  } catch {
    // nền tảng không có thanh tiêu đề vẽ đè
  }
  if (typeof nen === "string" && gdChuan.HEX.test(nen)) win?.setBackgroundColor(nen);
  return toi;
});

// ---------------------------------------------------------------- dịch & tóm tắt trên máy
ipcMain.handle("dich:kiem-tra", (_e, diaChi) => dichVu().kiemTraOllama({ diaChi: diaChi || docDuLieu().caiDat.dich.diaChi }));
ipcMain.handle("dich:goi-y", () => dichVu().MODEL_GOI_Y || []);
ipcMain.handle("dich:cai-ollama", () => shell.openExternal("https://ollama.com/download"));
// Tải model (vài GB): giữ bộ hủy để nút "Hủy tải" dừng được; tải lại sau đó Ollama nối tiếp phần đã tải.
// Đang tải = một việc đang chạy (bấm ✕ chỉ ẩn app, tải vẫn tiếp).
let boHuyTaiModel = null;
ipcMain.handle("dich:tai-model", (_e, { model, diaChi }) =>
  demTrong("taiModel", async () => {
    boHuyTaiModel?.abort();
    const bo = new AbortController();
    boHuyTaiModel = bo;
    try {
      return await dichVu().taiModel({
        diaChi: diaChi || docDuLieu().caiDat.dich.diaChi,
        model,
        signal: bo.signal,
        onTienDo: (t) => guiLen("dich:tai-tien-do", { model, ...t }),
      });
    } finally {
      if (boHuyTaiModel === bo) boHuyTaiModel = null;
    }
  }),
);
ipcMain.handle("dich:huy-tai-model", () => {
  boHuyTaiModel?.abort();
  return true;
});
ipcMain.handle("dich:la-tieng-anh", (_e, text) => !!dichVu().laTiengAnh?.(String(text || "")));
ipcMain.handle("dich:chay", (_e, yeuCau) => demTrong("dich", () => chayDich(yeuCau || {})));
function chayDich({ ma, loai, text, ngonNguCode }) {
  const d = docDuLieu().caiDat;
  const cauHinh = { ...d.dich, ngonNguCode };
  return dichVu().chay({
    ma,
    loai,
    text,
    cauHinh,
    onChu: (t) => guiLen("dich:tien-do", { ma, text: t }),
    goiAiCli: async ({ id, prompt, onChu }) => {
      const aiId = id || d.dich.ai || "claude";
      const goc = d.ai[aiId];
      if (!goc) return { ok: false, text: `Không biết AI "${aiId}".` };
      // Model riêng cho việc dịch (rẻ, nhanh) nếu người dùng chọn; để trống = model đang dùng để chat.
      const modelDich = String(d.dich.modelAi || "").trim();
      const kq = await dinhTuyen.hoi({
        id: aiId,
        // Dịch: nỗ lực thấp, không Ultracode (như khi Ultracode còn là một mức nỗ lực).
        cauHinh: { ...goc, model: modelDich || goc.model, effort: "low", ultracode: false, nhanh: false, thamSoThem: [] },
        phong: { id: "dich", quyen: "chat" },
        motLan: true,
        prompt,
        thuMucApp: thuMucApp(),
        maYeuCau: `dich${String(ma || "").replace(/[^\w-]/g, "")}`,
        thoiGianToiDaMs: 10 * 60_000,
        onSuKien: (ev) => {
          if (ev.loai === "chu") onChu?.(ev.text);
        },
      });
      return { ok: kq.ok, text: kq.text };
    },
  });
}
ipcMain.handle("dich:huy", (_e, ma) => {
  dichVu().huy(ma);
  dinhTuyen.dung(`dich${String(ma || "").replace(/[^\w-]/g, "")}`);
  return true;
});

// ---------------------------------------------------------------- mô phỏng
// Tên phòng mô phỏng do người dùng đặt (nằm trong du-lieu.json của giao diện).
function tenPhongDaLuu(phongId) {
  try {
    return docDuLieu().phong.find((p) => p?.id === phongId)?.ten || "";
  } catch {
    return "";
  }
}
moPhong.dangKy({
  ipcMain,
  dialog,
  shell,
  app,
  // Mô phỏng hỏi AI qua cùng lớp định tuyến (API / gói tháng) như phòng chat.
  cli: { ...cli, hoi: dinhTuyen.hoi, dung: dinhTuyen.dung, dungTatCa: dinhTuyen.dungTatCa },
  docDuLieu,
  thuMucApp,
  guiLen,
  layCuaSo: () => cuaSoChinh,
  onDoiViec: baoDoiViec,
  // Mô phỏng chạy xong lúc app đang ẩn: báo (người dùng tự bấm Dừng thì thôi).
  onKetThuc: ({ phongId, ketQua, lyDo, ten }) => {
    if (ketQua !== "nguoi-dung-dung") thongBaoKhiAn({ loai: "mo-phong", phongId, tenPhong: tenPhongDaLuu(phongId) || ten, ketQua, lyDo });
  },
});

// File .bat chạy nhanh: "Ultraconnector.exe" --mo-phong "<kịch bản>" [--chay] … — chỉ một bản app chạy.
let thamSoCho = moPhong.thamSoKhoiDong(process.argv, process.cwd());
let giaoDienSanSang = false;
ipcMain.handle("khoi-dong:tham-so", () => {
  giaoDienSanSang = true;
  const t = thamSoCho;
  thamSoCho = null;
  return t;
});
const coKhoa = app.requestSingleInstanceLock();
if (!coKhoa) app.quit();
app.on("second-instance", (_e, argv, thuMucChay) => {
  // Mở lại app (menu Start, Desktop, file .bat) trong lúc app đang chạy ngầm: hiện lại cửa sổ đang ẩn.
  // Lần chạy "--an" (mở cùng Windows) thì để yên ở khay.
  if (!chayNgam.moAn(argv)) hienCuaSo();
  // Đường dẫn tương đối tính theo thư mục của lần chạy thứ hai (thư mục chứa file .bat).
  const t = moPhong.thamSoKhoiDong(argv, thuMucChay);
  if (!t) return;
  if (giaoDienSanSang && cuaSoChinh) guiLen("khoi-dong:tham-so-moi", t);
  else thamSoCho = t;
});

app.whenReady().then(() => {
  if (!coKhoa) return;
  // Bỏ menu mặc định của Electron: Ctrl+W không đóng app, Ctrl+R không tải lại giữa lúc AI đang chạy.
  Menu.setApplicationMenu(null);
  protocol.handle(tepMedia.SCHEME, (req) => khoTep.xuLy(req));
  // Kết nối API (SDK chạy trên fetch của Node): tin cả chứng chỉ gốc của Windows — máy có phần mềm diệt virus quét HTTPS
  // (Kaspersky, ESET, Avast, Bkav…) hay mạng công ty kiểm tra TLS cài chứng chỉ riêng vào kho của Windows.
  try {
    const tls = require("node:tls");
    if (tls.setDefaultCACertificates && tls.getCACertificates)
      tls.setDefaultCACertificates([...new Set([...tls.getCACertificates("default"), ...tls.getCACertificates("system")])]);
  } catch {
    // Node cũ / không đọc được kho hệ thống: giữ mặc định
  }
  // Máy đi Internet qua proxy hệ thống: gọi API bằng fetch của Electron (theo proxy, PAC, kho chứng chỉ của Windows).
  session.defaultSession
    .resolveProxy("https://api.anthropic.com")
    .then((p) => {
      // XTA_DUNG_NET_FETCH=1 (chỉ khi chạy từ mã nguồn): ép đường này để kiểm thử.
      const ep = !app.isPackaged && process.env.XTA_DUNG_NET_FETCH === "1";
      if (ep || (p && !/^DIRECT$/i.test(p.trim()))) ketNoiApi.datFetch((url, init) => require("electron").net.fetch(url, init));
    })
    .catch(() => {});
  // Micro (nói thay gõ): chỉ cửa sổ chính, chỉ âm thanh — không bao giờ camera / chia sẻ màn hình. Các quyền khác giữ như
  // mặc định của Electron.
  session.defaultSession.setPermissionRequestHandler((wc, quyen, xong, chiTiet) => {
    if (quyen !== "media") return xong(true);
    const loai = chiTiet?.mediaTypes || [];
    xong(!!cuaSoChinh && !cuaSoChinh.isDestroyed() && wc === cuaSoChinh.webContents && loai.length > 0 && loai.every((t) => t === "audio"));
  });
  const duLieu = docDuLieu();
  caiDatCN = chayNgam.chuanHoaCaiDat(duLieu.caiDat);
  // Mở cùng Windows ("--an") hoặc macOS mở lúc đăng nhập: chỉ có biểu tượng ở khay, cửa sổ ẩn.
  let moAn = chayNgam.moAn(process.argv);
  if (process.platform === "darwin") {
    try {
      moAn ||= !!app.getLoginItemSettings().wasOpenedAtLogin;
    } catch {
      // bỏ qua
    }
  }
  taoKhay();
  const taoAn = chayNgam.taoAnLucMo({ moAn, coBieuTuong: coBieuTuongKhay(), khayHien: khayHienDuoc });
  taoCuaSo({ an: taoAn, giaoDien: duLieu.caiDat.giaoDien });
  // Không có khay: không bao giờ ẩn vào hư không — mở cửa sổ ở dạng thu nhỏ.
  if (moAn && !taoAn) cuaSoChinh?.minimize();
  dongBoMoCungMay();
  // Lần trước app tắt ngang giữa lượt Gemini (Antigravity CLI) ⚡ có 🌐 / 🖥: gỡ máy chủ MCP app đã gắn tạm vào cấu hình agy.
  setTimeout(() => {
    const cd = docDuLieu().caiDat.ai;
    const cauHinh = Object.values(cd || {}).find((c) => c?.engine === "agy") || { engine: "agy", lenh: "" };
    cli.donMcpAgySot(thuMucApp(), cauHinh).catch(() => {});
  }, 3000).unref?.();
  // Linux / macOS tắt máy: thoát thật, không hỏi, không chặn (Windows: "session-end" của cửa sổ).
  try {
    require("electron").powerMonitor.on("shutdown", () => {
      dangThoat = true;
      dongHopThoai();
      app.quit();
    });
  } catch {
    // nền tảng không hỗ trợ
  }
  // Kính tự tắt: báo lại khi GPU / nguồn điện / cài đặt trong suốt, tương phản của Windows đổi.
  const baoHieuUng = () => guiLen("giao-dien:hieu-ung", trangThaiHieuUng());
  app.on("gpu-info-update", baoHieuUng);
  nativeTheme.on("updated", baoHieuUng);
  try {
    powerMonitor.on("on-battery", baoHieuUng);
    powerMonitor.on("on-ac", baoHieuUng);
  } catch {
    // nền tảng không hỗ trợ
  }
  // Hạn mức: đọc lúc mở app rồi mỗi 10 phút (không tốn lượt model).
  setTimeout(() => lamMoiTatCa().catch(() => {}), 4000);
  setInterval(() => lamMoiTatCa().catch(() => {}), 10 * 60_000).unref?.();
  // macOS: bấm biểu tượng ở Dock khi cửa sổ đang ẩn / đã đóng.
  app.on("activate", () => hienCuaSo());
});

// Thoát thật (Thoát hẳn, app.quit(), Cmd+Q, tắt máy): đánh dấu trước khi cửa sổ đóng để sự kiện "close" không ẩn / hỏi,
// rồi mới dọn dẹp. Ẩn xuống khay thì không bao giờ tới đây.
app.on("before-quit", () => {
  dangThoat = true;
  dongHopThoai();
  moPhong.dungTatCa();
  dinhTuyen.dungTatCa();
  donDepMoDun();
});

app.on("will-quit", () => {
  clearTimeout(henKhay);
  clearTimeout(henBaoCuaSo);
  if (coBieuTuongKhay()) khay.destroy(); // Windows: không để lại biểu tượng "ma" ở khay
  khay = null;
});

// Chỉ xảy ra khi cửa sổ đóng thật (đang thoát, hoặc tắt chạy ngầm và không có việc gì): ẩn xuống khay không đóng cửa sổ.
app.on("window-all-closed", () => {
  moPhong.dungTatCa();
  dinhTuyen.dungTatCa();
  donDepMoDun();
  if (process.platform !== "darwin") app.quit();
});
