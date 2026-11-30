const { app, BrowserWindow, ipcMain, shell, nativeTheme, dialog, Menu } = require("electron");
const { exec } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

// App đổi tên "Phòng chat AI" → "Xóm Trọ AI": thư mục dữ liệu mặc định đi theo tên app (%APPDATA%\Xóm Trọ AI).
// Máy đã dùng bản cũ thì dùng tiếp thư mục cũ để giữ phòng chat, cài đặt, mô phỏng. Phải chạy trước mọi
// app.getPath("userData") và trước requestSingleInstanceLock (khóa một bản app nằm trong thư mục này).
(() => {
  try {
    const moi = app.getPath("userData");
    if (fs.existsSync(path.join(moi, "du-lieu.json"))) return;
    for (const ten of ["Phòng chat AI", "Phong chat AI"]) {
      const cu = path.join(app.getPath("appData"), ten);
      if (path.resolve(cu) !== path.resolve(moi) && fs.existsSync(path.join(cu, "du-lieu.json"))) {
        app.setPath("userData", cu);
        return;
      }
    }
    // Linux với bảng mã "C" bỏ mất tên có dấu → userData thành chính thư mục cấu hình gốc: dùng tên không dấu.
    if (path.resolve(moi) === path.resolve(app.getPath("appData"))) app.setPath("userData", path.join(app.getPath("appData"), "Xom Tro AI"));
  } catch {
    // không đọc được đường dẫn: dùng thư mục mặc định
  }
})();

const cli = require("./cli");
const moPhong = require("./main-mo-phong");

const hanMuc = require("./han-muc");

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
    giaoDien: { chuDe: "toi", mauNhan: "tim", mauNhanTuChon: "#8b7bff", nenToi: "#0b0d14", nenSang: "#f4f5fa", coChu: 15, matDo: "thoang", kieuTin: "bong-bong", thanhBen: true, banMau: 2 },
  },
};

const HEX_MAU = /^#[0-9a-f]{6}$/i;

function chuanHoaGiaoDien(cu) {
  const co = cu && typeof cu === "object" ? cu : null;
  const g = { ...DU_LIEU_MAC_DINH.caiDat.giaoDien, ...(co || {}) };
  // Bản 2.1 mặc định chủ đề tối, nền đen #0b0d14. Dữ liệu cũ còn để "Theo Windows" (mặc định cũ) thì chuyển một lần;
  // ai đã chọn Sáng/Tối giữ nguyên, và từ giờ chọn "Theo Windows" cũng được giữ (đã có banMau).
  if (co && !co.banMau && g.chuDe === "he-thong") g.chuDe = "toi";
  if (!["he-thong", "toi", "sang"].includes(g.chuDe)) g.chuDe = "toi";
  g.banMau = 2;
  for (const [k, macDinh] of [
    ["nenToi", "#0b0d14"],
    ["nenSang", "#f4f5fa"],
    ["mauNhanTuChon", "#8b7bff"],
  ]) {
    g[k] = typeof g[k] === "string" && HEX_MAU.test(g[k]) ? g[k].toLowerCase() : macDinh;
  }
  return g;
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
      giaoDien: chuanHoaGiaoDien(d.caiDat?.giaoDien),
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

function taoCuaSo() {
  const gd = docDuLieu().caiDat.giaoDien;
  const toi = apChuDeHeThong(gd.chuDe);
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 860,
    minHeight: 580,
    title: "Xóm Trọ AI",
    icon: path.join(__dirname, "renderer", "icon.png"),
    backgroundColor: toi ? gd.nenToi : gd.nenSang,
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#00000000", symbolColor: toi ? "#c9cede" : "#3a3f52", height: 40 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  cuaSoChinh = win;
  win.on("closed", () => {
    if (cuaSoChinh === win) cuaSoChinh = null;
  });
}

const guiLen = (kenh, duLieu) => {
  if (cuaSoChinh && !cuaSoChinh.isDestroyed()) cuaSoChinh.webContents.send(kenh, duLieu);
};

// ---------------------------------------------------------------- dữ liệu
ipcMain.handle("du-lieu:doc", () => {
  const d = docDuLieu();
  if (canhBaoDuLieu) {
    d.canhBaoDuLieu = canhBaoDuLieu;
    canhBaoDuLieu = null;
  }
  return d;
});
ipcMain.handle("du-lieu:luu", (_e, d) => {
  luuDuLieu(d);
  return true;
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
// phong: { id, thuMuc, thuMucThem, quyen, mayTinh, chiaAgent, phien } do giao diện gửi lên.
ipcMain.handle("ai:hoi", async (_e, { id, maYeuCau, phong, promptDayDu, promptTiep }) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  if (!cauHinh) return { ok: false, text: `Không biết AI "${id}".` };
  const onSuKien = (ev) => {
    if (ev.loai === "han-muc") ghiHanMuc(id, hanMuc.hopNhat(boNhoHanMuc[id], ev));
    guiLen("ai:su-kien", { maYeuCau, id, ...ev });
  };
  const chung = { id, cauHinh, phong: phong || {}, thuMucApp: thuMucApp(), maYeuCau, onSuKien };
  const phien = phong?.phien || null;
  let kq = await cli.hoi({ ...chung, phien, prompt: phien && promptTiep ? promptTiep : promptDayDu });
  if (!kq.ok && kq.loiPhien && !kq.daDung) {
    onSuKien({ loai: "ghi-chu", text: "Phiên cũ không mở lại được — bắt đầu phiên mới với toàn bộ lịch sử phòng." });
    kq = await cli.hoi({ ...chung, phien: null, prompt: promptDayDu });
    kq.phienMoi = true;
  }
  // Codex không phát hạn mức trong luồng exec → đọc nhật ký phiên ngay sau lượt.
  if (cauHinh.engine === "codex") {
    clearTimeout(henCodex);
    henCodex = setTimeout(() => {
      const nk = hanMuc.hanMucCodexNhatKy();
      if (nk.ok) ghiHanMuc(id, { ...nk, engine: "codex" });
    }, 1500);
  }
  return kq;
});
ipcMain.handle("ai:dung", (_e, maYeuCau) => {
  if (maYeuCau) cli.dung(maYeuCau);
  else cli.dungTatCa();
  return true;
});
ipcMain.handle("ai:kiem-tra", async (_e, id) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  return cauHinh ? cli.kiemTra(cauHinh) : { daCai: false, phienBan: "" };
});
ipcMain.handle("ai:engine", () => cli.moTaEngine());
ipcMain.handle("ai:cai-dat", (_e, id) => {
  const eng = cli.engineCua(docDuLieu().caiDat.ai[id]);
  moCuaSoLenh(eng.caiDat, `Cai ${eng.ten}`);
  return true;
});
ipcMain.handle("ai:dang-nhap", (_e, id) => {
  const cauHinh = docDuLieu().caiDat.ai[id];
  const eng = cli.engineCua(cauHinh);
  const lenh = (cauHinh?.lenh || "").trim();
  moCuaSoLenh(lenh && lenh !== eng.lenh ? lenh : eng.dangNhap, `Dang nhap ${eng.ten}`, cli.moiTruongChoLenh(cli.lenhCua(cauHinh)));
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
  moCuaSoLenh(cli.lenhCua(cauHinh), `${cli.engineCua(cauHinh).ten}`, cli.moiTruongChoLenh(cli.lenhCua(cauHinh)));
  return true;
});

// ---------------------------------------------------------------- thư mục & máy tính
ipcMain.handle("thu-muc:chon", async (_e, tieuDe) => {
  const kq = await dialog.showOpenDialog(cuaSoChinh, {
    title: tieuDe || "Chọn thư mục làm việc cho phòng",
    properties: ["openDirectory", "createDirectory"],
  });
  return kq.canceled ? null : kq.filePaths[0];
});
ipcMain.handle("thu-muc:mo", (_e, p) => (p && fs.existsSync(p) ? shell.openPath(p) : "Không tìm thấy thư mục"));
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
ipcMain.handle("giao-dien:chu-de", (e, { chuDe, nen } = {}) => {
  const toi = apChuDeHeThong(chuDe);
  const win = BrowserWindow.fromWebContents(e.sender);
  try {
    win?.setTitleBarOverlay({ color: "#00000000", symbolColor: toi ? "#c9cede" : "#3a3f52", height: 40 });
  } catch {
    // nền tảng không có thanh tiêu đề vẽ đè
  }
  if (typeof nen === "string" && HEX_MAU.test(nen)) win?.setBackgroundColor(nen);
  return toi;
});

// ---------------------------------------------------------------- dịch & tóm tắt trên máy
ipcMain.handle("dich:kiem-tra", (_e, diaChi) => dichVu().kiemTraOllama({ diaChi: diaChi || docDuLieu().caiDat.dich.diaChi }));
ipcMain.handle("dich:goi-y", () => dichVu().MODEL_GOI_Y || []);
ipcMain.handle("dich:cai-ollama", () => shell.openExternal("https://ollama.com/download"));
// Tải model (vài GB): giữ bộ hủy để nút "Hủy tải" dừng được; tải lại sau đó Ollama nối tiếp phần đã tải.
let boHuyTaiModel = null;
ipcMain.handle("dich:tai-model", async (_e, { model, diaChi }) => {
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
});
ipcMain.handle("dich:huy-tai-model", () => {
  boHuyTaiModel?.abort();
  return true;
});
ipcMain.handle("dich:la-tieng-anh", (_e, text) => !!dichVu().laTiengAnh?.(String(text || "")));
ipcMain.handle("dich:chay", (_e, { ma, loai, text, ngonNguCode }) => {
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
      const kq = await cli.hoi({
        id: aiId,
        cauHinh: { ...goc, model: modelDich || goc.model, effort: "low", thamSoThem: [] },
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
});
ipcMain.handle("dich:huy", (_e, ma) => {
  dichVu().huy(ma);
  cli.dung(`dich${String(ma || "").replace(/[^\w-]/g, "")}`);
  return true;
});

// ---------------------------------------------------------------- mô phỏng
moPhong.dangKy({ ipcMain, dialog, shell, app, cli, docDuLieu, thuMucApp, guiLen, layCuaSo: () => cuaSoChinh });

// File .bat chạy nhanh: "Xom Tro AI.exe" --mo-phong "<kịch bản>" [--chay] … — chỉ một bản app chạy.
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
  if (cuaSoChinh) {
    if (cuaSoChinh.isMinimized()) cuaSoChinh.restore();
    cuaSoChinh.focus();
  }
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
  taoCuaSo();
  // Hạn mức: đọc lúc mở app rồi mỗi 10 phút (không tốn lượt model).
  setTimeout(() => lamMoiTatCa().catch(() => {}), 4000);
  setInterval(() => lamMoiTatCa().catch(() => {}), 10 * 60_000).unref?.();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) taoCuaSo();
  });
});

app.on("before-quit", () => {
  moPhong.dungTatCa();
  cli.dungTatCa();
});

app.on("window-all-closed", () => {
  moPhong.dungTatCa();
  cli.dungTatCa();
  if (process.platform !== "darwin") app.quit();
});
