const { app, BrowserWindow, ipcMain, shell, nativeTheme } = require("electron");
const { exec } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const cli = require("./cli");

const thuMucApp = () => app.getPath("userData");
const fileDuLieu = () => path.join(thuMucApp(), "du-lieu.json");

const DU_LIEU_MAC_DINH = {
  phong: [],
  caiDat: {
    ai: Object.fromEntries(
      Object.entries(cli.AI_MAC_DINH).map(([id, c]) => [id, { batDau: id === "claude", lenh: c.lenh, thamSo: c.thamSo, model: c.model, docKetQua: c.docKetQua }]),
    ),
    aiMacDinh: "claude",
    soLuotTuDongToiDa: 4,
    tenNguoiDung: "Bạn",
  },
};

function docDuLieu() {
  try {
    const d = JSON.parse(fs.readFileSync(fileDuLieu(), "utf8"));
    const caiDat = { ...DU_LIEU_MAC_DINH.caiDat, ...d.caiDat, ai: { ...DU_LIEU_MAC_DINH.caiDat.ai } };
    for (const id of Object.keys(caiDat.ai)) caiDat.ai[id] = { ...caiDat.ai[id], ...(d.caiDat?.ai?.[id] ?? {}) };
    return { phong: Array.isArray(d.phong) ? d.phong : [], caiDat };
  } catch {
    return structuredClone(DU_LIEU_MAC_DINH);
  }
}

function luuDuLieu(d) {
  fs.mkdirSync(thuMucApp(), { recursive: true });
  const tam = `${fileDuLieu()}.tmp`;
  fs.writeFileSync(tam, JSON.stringify(d, null, 2));
  fs.renameSync(tam, fileDuLieu());
}

function moCuaSoLenh(lenh, tieuDe) {
  if (process.platform === "win32") {
    exec(`start "${tieuDe}" cmd /k ${lenh}`, { windowsHide: false });
  } else if (process.platform === "darwin") {
    exec(`osascript -e 'tell app "Terminal" to do script "${lenh.replace(/"/g, '\\"')}"'`);
  } else {
    exec(`x-terminal-emulator -e bash -lc ${JSON.stringify(`${lenh}; exec bash`)}`);
  }
}

function taoCuaSo() {
  const toi = nativeTheme.shouldUseDarkColors;
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 820,
    minHeight: 560,
    title: "Phòng chat AI",
    backgroundColor: toi ? "#0b0d14" : "#f6f7fb",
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
}

ipcMain.handle("du-lieu:doc", () => docDuLieu());
ipcMain.handle("du-lieu:luu", (_e, d) => {
  luuDuLieu(d);
  return true;
});
ipcMain.handle("ai:hoi", (_e, { id, prompt, maYeuCau }) => {
  const d = docDuLieu();
  const cauHinh = d.caiDat.ai[id];
  if (!cauHinh) return { ok: false, text: `Không biết AI "${id}".` };
  return cli.hoi({ id, cauHinh, prompt, thuMucApp: thuMucApp(), maYeuCau });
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
ipcMain.handle("ai:cai-dat", (_e, id) => {
  const c = cli.AI_MAC_DINH[id];
  if (c) moCuaSoLenh(c.caiDat, `Cai ${c.ten}`);
  return true;
});
ipcMain.handle("ai:dang-nhap", (_e, id) => {
  const c = cli.AI_MAC_DINH[id];
  if (c) moCuaSoLenh(docDuLieu().caiDat.ai[id]?.lenh === c.lenh ? c.dangNhap : docDuLieu().caiDat.ai[id].lenh, `Dang nhap ${c.ten}`);
  return true;
});
ipcMain.handle("ai:mac-dinh", (_e, id) => {
  const c = cli.AI_MAC_DINH[id];
  return c ? { lenh: c.lenh, thamSo: c.thamSo, model: c.model, docKetQua: c.docKetQua } : null;
});

app.whenReady().then(() => {
  taoCuaSo();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) taoCuaSo();
  });
});

app.on("window-all-closed", () => {
  cli.dungTatCa();
  if (process.platform !== "darwin") app.quit();
});
