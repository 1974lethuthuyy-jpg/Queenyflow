// Cầu nối giữa tiến trình chính và bộ máy mô phỏng (mo-phong/).
// AN TOÀN: mọi lần gọi AI trong mô phỏng đều ở mức quyền "chat" (không công cụ, không MCP, thư mục trống,
// bỏ cả tham số thêm của người dùng). Lệnh của nhân vật chỉ được giả lập, không bao giờ chạy thật.
// File người dùng nhập (.json/.zip/.bat/…) chỉ được ĐỌC làm dữ liệu, không bao giờ được thực thi.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

let moPhong = null;
function boMay() {
  if (!moPhong) moPhong = require("./mo-phong");
  return moPhong;
}

// Bản đóng gói: mẫu + hướng dẫn nằm cạnh file .exe (thư mục "kich-ban-mau"), người dùng thả thêm kịch bản vào đó
// là hiện trong "Mẫu có sẵn". Khi chạy từ mã nguồn: thư mục mau-kich-ban của dự án.
const laThuMuc = (d) => {
  try {
    return fs.statSync(d).isDirectory();
  } catch {
    return false;
  }
};
const canhExe = path.dirname(process.execPath);
const THU_MUC_MAU = [path.join(canhExe, "kich-ban-mau"), path.join(__dirname, "mau-kich-ban")].find(laThuMuc) || path.join(__dirname, "mau-kich-ban");
const FILE_HUONG_DAN = [path.join(canhExe, "HUONG-DAN-KICH-BAN.txt"), path.join(__dirname, "HUONG-DAN-KICH-BAN.txt")].find((f) => fs.existsSync(f)) || path.join(__dirname, "HUONG-DAN-KICH-BAN.txt");
const CO_TOI_DA = 60 * 1024 * 1024;
const CO_TEP_VAN_BAN = 1024 * 1024;

const dangChay = new Map(); // phongId -> { phien, tuyChon, kichBan, dangGoi:Set, henLuu, dangLap, chayLai, dangHuy }
const dangHuyViet = new Set();
let soDangViet = 0; // số yêu cầu "AI viết giúp kịch bản" đang chạy
let ctx = null;

// Móc của tiến trình chính (chạy ngầm ở khay): onDoiViec() khi số việc đang chạy đổi, onKetThuc({...}) khi một mô phỏng
// kết thúc hẳn. Lỗi trong móc không được làm hỏng vòng lặp mô phỏng.
function goiMoc(ten, ...thamSo) {
  try {
    ctx?.[ten]?.(...thamSo);
  } catch {
    // bỏ qua
  }
}
const baoDoiViec = () => goiMoc("onDoiViec");

// Việc đang chạy của mô phỏng: vòng lặp đang chạy (tạm dừng rồi thì không tính) + AI đang viết kịch bản.
function demViec() {
  let soMoPhong = 0;
  for (const v of dangChay.values()) if (v.dangLap && !v.dangHuy) soMoPhong++;
  return { moPhong: soMoPhong, vietKichBan: soDangViet };
}

const thuMucMoPhong = () => path.join(ctx.thuMucApp(), "mo-phong");
const fileCua = (phongId) => path.join(thuMucMoPhong(), `${String(phongId).replace(/[^\w-]/g, "")}.json`);

function docFile(phongId) {
  try {
    return JSON.parse(fs.readFileSync(fileCua(phongId), "utf8"));
  } catch {
    return null;
  }
}

function ghiFile(phongId, d) {
  fs.mkdirSync(thuMucMoPhong(), { recursive: true });
  const f = fileCua(phongId);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(d));
  fs.renameSync(`${f}.tmp`, f);
}

function tomTat(kb) {
  if (!kb) return null;
  const nv = Array.isArray(kb.nhanVat) ? kb.nhanVat : [];
  return {
    ten: kb.ten,
    moTa: kb.moTa || "",
    nhanVat: nv.map((n) => ({ id: n.id, ten: n.ten, aiGoiY: n.aiGoiY || "claude" })),
    vaiTro: kb.nguoiDung?.vaiTro || "",
    tenQuanSat: kb.nguoiDung?.tenQuanSat || "Observer",
    cheDo: kb.thoiGian?.cheDo || "ao",
    tocDo: kb.thoiGian?.tocDo || 1,
    ketThucSau: kb.thoiGian?.ketThucSau,
    may: (Array.isArray(kb.may) ? kb.may : [kb.may]).filter(Boolean).map((m) => ({ id: m.id, hostname: m.hostname, thuMucNha: m.thuMucNha })),
  };
}

// Đọc một file kịch bản từ đĩa: .json / .zip trực tiếp; .bat thì chỉ ĐỌC chữ để tìm đường dẫn kịch bản + tùy chọn.
function docDuongDan(p, doSau = 0) {
  try {
    const st = fs.statSync(p);
    if (st.size > CO_TOI_DA) return { ok: false, loi: ["File lớn hơn 60 MB."], canhBao: [], duongDan: p };
    const ten = path.basename(p);
    if (/\.(bat|cmd)$/i.test(ten)) {
      if (doSau > 0) return { ok: false, loi: ["File .bat trỏ tới một file .bat khác."], canhBao: [], duongDan: p };
      // Đưa nguyên byte: .bat lưu bằng Notepad cũ (ANSI / Windows-1258) vẫn giữ được dấu tiếng Việt trong đường dẫn.
      const bat = boMay().phanTichBat(fs.readFileSync(p), { thuMucBat: path.dirname(p) });
      if (!bat?.duongDanKichBan) return { ok: false, loi: ["Không tìm thấy tham số --mo-phong \"<file kịch bản>\" trong file .bat.", ...(bat?.loi || [])], canhBao: bat?.canhBao || [], duongDan: p };
      const dich = path.isAbsolute(bat.duongDanKichBan) ? bat.duongDanKichBan : path.join(path.dirname(p), bat.duongDanKichBan);
      const kq = docDuongDan(dich, doSau + 1);
      // Lỗi ở các tùy chọn của .bat: báo cho người dùng thay vì lặng lẽ dùng mặc định.
      const canhBaoBat = [...(bat.loi || []).map((l) => `File .bat: ${l} (đã bỏ qua tùy chọn này)`), ...(bat.canhBao || []).map((l) => `File .bat: ${l}`)];
      return { ...kq, canhBao: [...(kq.canhBao || []), ...canhBaoBat], tuyChonTuBat: bat.tuyChon || {} };
    }
    const kq = boMay().docGoi(fs.readFileSync(p), ten);
    return { ok: !!kq.ok, loi: kq.loi || [], canhBao: kq.canhBao || [], kichBan: kq.kichBan, soTep: kq.soTep, duongDan: p, tomTat: tomTat(kq.kichBan) };
  } catch (e) {
    return { ok: false, loi: [e.message], canhBao: [], duongDan: p };
  }
}

// Lấy object JSON từ câu trả lời của AI. Không cắt theo ``` ở giữa (kịch bản có thể chứa markdown có rào code).
function tachJson(text) {
  const t = String(text || "").trim();
  const thu = (x) => {
    try {
      JSON.parse(x);
      return true;
    } catch {
      return false;
    }
  };
  const ungVien = [t];
  const boRao = /^```(?:json)?\s*\n([\s\S]*)\n```\s*$/i.exec(t);
  if (boRao) ungVien.push(boRao[1].trim());
  const dau = t.indexOf("{");
  const cuoi = t.lastIndexOf("}");
  if (dau >= 0 && cuoi > dau) ungVien.push(t.slice(dau, cuoi + 1));
  return ungVien.find(thu) || ungVien.at(-1);
}

// Cắt bớt phần giữa prompt quá dài cho công cụ nhận prompt qua dòng lệnh (Antigravity: giới hạn của Windows).
function vuaGioiHan(prompt, gioiHan) {
  const t = String(prompt || "");
  if (!gioiHan || t.length <= gioiHan) return t;
  const giu = Math.floor((gioiHan - 200) / 2);
  return `${t.slice(0, giu)}\n\n[… ${t.length - 2 * giu} characters omitted to fit the length limit …]\n\n${t.slice(-giu)}`;
}

// Gọi AI cho mô phỏng — luôn ở chế độ chỉ trò chuyện. Gắn với đúng một phiên: phiên đã bị bỏ (làm lại/xóa/tắt app)
// thì không bao giờ được gọi AI nữa.
async function goiAiChoPhong(viec, phongId, { vaiTro, nhanVat, ai, prompt, phien }) {
  if (viec.dangHuy || dangChay.get(phongId) !== viec) return { ok: false, text: "Đã dừng.", daDung: true };
  const tc = viec.tuyChon || {};
  const laNhanVat = vaiTro !== "gia-lap";
  const id = laNhanVat ? ai || tc.ai?.[nhanVat] || "claude" : tc.aiGiaLap || "claude";
  const goc = ctx.docDuLieu().caiDat.ai[id];
  if (!goc) return { ok: false, text: `Không biết AI "${id}".` };
  // Model giả lập chỉ áp dụng cho đúng AI đã chọn nó (tránh "haiku" bị gửi cho Codex/Gemini).
  const modelGiaLap = tc.modelGiaLap && (!tc.modelGiaLapAi || tc.modelGiaLapAi === id) ? tc.modelGiaLap : "";
  const cauHinh = laNhanVat ? { ...goc, thamSoThem: [] } : { ...goc, model: modelGiaLap, effort: tc.effortGiaLap ?? "low", ultracode: false, nhanh: false, thamSoThem: [] };
  const ma = `mp${crypto.randomUUID().replace(/-/g, "")}`;
  viec.dangGoi.add(ma);
  try {
    return await ctx.cli.hoi({
      id,
      cauHinh,
      phong: { id: `mo-phong-${phongId}`, quyen: "chat" },
      phien: laNhanVat ? phien || null : null,
      motLan: !laNhanVat,
      prompt: vuaGioiHan(prompt, ctx.cli.engineCua(cauHinh).gioiHanPrompt),
      thuMucApp: ctx.thuMucApp(),
      maYeuCau: ma,
      thoiGianToiDaMs: 15 * 60_000,
      onSuKien: laNhanVat
        ? (ev) => {
            if (ev.loai === "chu") ctx.guiLen("mo-phong:dang-viet", { phongId, nhanVat, text: ev.text });
          }
        : undefined,
    });
  } finally {
    viec.dangGoi.delete(ma);
  }
}

function luuNgay(phongId) {
  const viec = dangChay.get(phongId);
  if (!viec) return;
  clearTimeout(viec.henLuu);
  viec.henLuu = null;
  try {
    ghiFile(phongId, { kichBan: viec.kichBan, tuyChon: viec.tuyChon, anhChup: viec.phien.anhChup() });
  } catch {
    // ổ đĩa đầy / bị khóa: thử lại lần sau
  }
}

function henLuu(phongId) {
  const viec = dangChay.get(phongId);
  if (!viec || viec.henLuu) return;
  viec.henLuu = setTimeout(() => luuNgay(phongId), 2500);
}

function dungGoi(viec) {
  for (const ma of viec.dangGoi) ctx.cli.dung(ma);
}

// Bỏ hẳn một phiên (làm lại / xóa / tắt app): không còn sự kiện nào đi ra, không gọi AI nào nữa.
function huyPhien(phongId, viec, { dung = true } = {}) {
  viec.dangHuy = true;
  if (dangChay.get(phongId) === viec) dangChay.delete(phongId);
  clearTimeout(viec.henLuu);
  try {
    if (dung) viec.phien?.dung();
  } catch {
    // bỏ qua
  }
  dungGoi(viec);
  viec.phien?.removeAllListeners?.();
  baoDoiViec();
}

// Chạy (hoặc chạy tiếp) vòng lặp của phòng; không bao giờ chạy hai vòng lặp cùng lúc.
function chayVongLap(phongId, viec) {
  if (viec.dangLap) {
    // Bấm "Tiếp tục" khi lần tạm dừng trước chưa xong: chạy lại ngay khi vòng lặp cũ kết thúc.
    viec.chayLai = true;
    return;
  }
  viec.dangLap = true;
  baoDoiViec();
  Promise.resolve()
    .then(() => viec.phien.batDau())
    .catch((e) => ctx.guiLen("mo-phong:su-kien", { phongId, suKien: { loai: "loi", noiDung: String(e?.message || e) } }))
    .finally(() => {
      viec.dangLap = false;
      try {
        if (viec.dangHuy || dangChay.get(phongId) !== viec) return;
        const s = safeTrangThai(viec);
        if (viec.chayLai && !s?.ketQua && !s?.tamDung) {
          viec.chayLai = false;
          chayVongLap(phongId, viec);
          return;
        }
        viec.chayLai = false;
        // Tạm dừng thì giữ phiên trong bộ nhớ để bấm ▶ chạy tiếp; kết thúc/dừng hẳn thì giải phóng.
        luuNgay(phongId);
        if (!s?.tamDung) dangChay.delete(phongId);
        ctx.guiLen("mo-phong:ngung", { phongId, tamDung: !!s?.tamDung });
        // Kết thúc hẳn (không phải tạm dừng, không phải làm lại/xóa/tắt app): app đang ẩn thì tiến trình chính báo.
        if (s?.ketQua) goiMoc("onKetThuc", { phongId, ketQua: s.ketQua, lyDo: viec.trangThaiCuoi?.lyDoKetThuc || "", ten: viec.kichBan?.ten || "" });
      } finally {
        baoDoiViec();
      }
    });
}

function chay(phongId) {
  const dang = dangChay.get(phongId);
  if (dang) {
    dang.phien.tiepTuc();
    chayVongLap(phongId, dang);
    return { ok: true };
  }
  const f = docFile(phongId);
  if (!f?.kichBan) return { ok: false, text: "Phòng này chưa có kịch bản." };
  const kt = boMay().kiemTraKichBan(f.kichBan);
  if (!kt.ok) return { ok: false, text: `Kịch bản lỗi: ${(kt.loi || []).join("; ")}` };
  const tuyChon = { aiGiaLap: "claude", ...f.tuyChon };
  const viec = { tuyChon, kichBan: kt.kichBan, dangGoi: new Set(), henLuu: null, phien: null, dangLap: false, chayLai: false, dangHuy: false };
  const P = boMay().PhienMoPhong;
  try {
    viec.phien = new P({
      kichBan: kt.kichBan,
      tuyChon: { cheDo: tuyChon.cheDo, tocDo: tuyChon.tocDo, ai: tuyChon.ai || {} },
      goiAi: (yc) => goiAiChoPhong(viec, phongId, yc),
      trangThai: f.anhChup || undefined,
    });
  } catch (e) {
    // Ảnh chụp cũ không khôi phục được (vd. sau khi cập nhật app): không lưu phiên hỏng.
    return { ok: false, text: `Không khôi phục được trạng thái mô phỏng (${e.message}). Bấm ⋯ → "Làm lại từ đầu" để chạy mới.` };
  }
  viec.phien.on("su-kien", (e) => {
    if (viec.dangHuy) return;
    ctx.guiLen("mo-phong:su-kien", { phongId, suKien: e });
    henLuu(phongId);
  });
  viec.phien.on("trang-thai", (s) => {
    if (viec.dangHuy) return;
    viec.trangThaiCuoi = s;
    ctx.guiLen("mo-phong:trang-thai", { phongId, trangThai: s });
    henLuu(phongId);
  });
  dangChay.set(phongId, viec);
  chayVongLap(phongId, viec);
  return { ok: true };
}

// Dựa vào sự kiện "trang-thai" cuối cùng bộ máy phát ra (không đoán cấu trúc ảnh chụp).
function safeTrangThai(viec) {
  const s = viec.trangThaiCuoi;
  if (!s) return null;
  return { tamDung: !!s.tamDung && !s.ketQua, ketQua: s.ketQua || null };
}

function docTepNguoiDung(p) {
  const ten = path.basename(p);
  const st = fs.statSync(p);
  if (!st.isFile()) throw new Error("Chỉ thả được file (không phải thư mục).");
  // File lớn: không đọc vào bộ nhớ, chỉ ghi chỗ giữ chỗ nhị phân.
  if (st.size > CO_TEP_VAN_BAN) return `<binary: ${ten}, ${st.size} bytes>`;
  const buf = fs.readFileSync(p);
  if (buf.includes(0)) return `<binary: ${ten}, ${buf.length} bytes>`;
  const text = buf.toString("utf8");
  if (text.includes("�")) return `<binary: ${ten}, ${buf.length} bytes>`;
  return text.replace(/^﻿/, "");
}

function dangKy(c) {
  ctx = c;
  const { ipcMain, dialog, shell } = c;

  ipcMain.handle("mo-phong:ds-mau", () => {
    let ds = [];
    try {
      ds = fs.readdirSync(THU_MUC_MAU).filter((f) => /\.kichban\.(json|zip)$/i.test(f));
    } catch {
      ds = [];
    }
    return ds.map((file) => {
      const kq = docDuongDan(path.join(THU_MUC_MAU, file));
      return { file, ok: kq.ok, loi: kq.loi, ...(kq.tomTat || {}) };
    });
  });

  ipcMain.handle("mo-phong:doc-mau", (_e, file) => docDuongDan(path.join(THU_MUC_MAU, path.basename(String(file || "")))));
  ipcMain.handle("mo-phong:doc-duong-dan", (_e, p) => (p ? docDuongDan(String(p)) : null));

  ipcMain.handle("mo-phong:mo-file", async () => {
    const kq = await dialog.showOpenDialog(c.layCuaSo(), {
      title: "Mở kịch bản mô phỏng (.json, .zip hoặc .bat chạy nhanh)",
      filters: [
        { name: "Kịch bản mô phỏng", extensions: ["json", "zip", "bat", "cmd"] },
        { name: "Mọi file", extensions: ["*"] },
      ],
      properties: ["openFile"],
    });
    return kq.canceled ? null : docDuongDan(kq.filePaths[0]);
  });

  ipcMain.handle("mo-phong:kiem-tra-text", (_e, text) => {
    const kq = boMay().docGoi(Buffer.from(String(text || ""), "utf8"), "kich-ban.json");
    return { ok: !!kq.ok, loi: kq.loi || [], canhBao: kq.canhBao || [], kichBan: kq.kichBan, tomTat: tomTat(kq.kichBan) };
  });

  // AI viết kịch bản từ mô tả của người dùng (chế độ chỉ trò chuyện). Đang viết = một việc AI đang chạy (khay hệ thống).
  ipcMain.handle("mo-phong:viet", async (_e, yeuCau) => {
    soDangViet++;
    baoDoiViec();
    try {
      return await vietKichBan(yeuCau || {});
    } finally {
      soDangViet--;
      baoDoiViec();
    }
  });
  async function vietKichBan({ moTa, ai, maYeuCau }) {
    const id = ai || "claude";
    const goc = c.docDuLieu().caiDat.ai[id];
    if (!goc) return { ok: false, loi: [`Không biết AI "${id}".`] };
    const huongDan = boMay().MO_TA_DINH_DANG;
    let prompt = `You write scenario files for a sandbox simulation app. Output ONLY one JSON object (no prose, no code fences) that follows this format exactly:\n\n${huongDan}\n\nThe user's description of the scenario (may be in Vietnamese; keep names as given; write in-world texts in English unless the user asks otherwise):\n"""\n${String(moTa || "").slice(0, 30000)}\n"""`;
    let cuoi = null;
    const gioiHan = c.cli.engineCua(goc).gioiHanPrompt;
    for (let lan = 0; lan < 2; lan++) {
      if (dangHuyViet.delete(String(maYeuCau || ""))) return { ok: false, loi: ["Đã hủy."], daDung: true };
      const kq = await c.cli.hoi({
        id,
        cauHinh: { ...goc, thamSoThem: [] },
        phong: { id: "viet-kich-ban", quyen: "chat" },
        motLan: true,
        prompt: vuaGioiHan(prompt, gioiHan),
        thuMucApp: c.thuMucApp(),
        maYeuCau: `${maYeuCau || "vkb"}${lan}`,
        thoiGianToiDaMs: 15 * 60_000,
        onSuKien: (ev) => {
          if (ev.loai === "chu") c.guiLen("mo-phong:viet-tien-do", { text: ev.text });
        },
      });
      if (!kq.ok) return { ok: false, loi: [kq.text], daDung: kq.daDung };
      const json = tachJson(kq.text);
      const kt = boMay().docGoi(Buffer.from(json, "utf8"), "kich-ban.json");
      cuoi = { ok: !!kt.ok, loi: kt.loi || [], canhBao: kt.canhBao || [], kichBan: kt.kichBan, tomTat: tomTat(kt.kichBan), text: json };
      if (cuoi.ok) {
        try {
          cuoi.text = JSON.stringify(JSON.parse(json), null, 2);
        } catch {
          // giữ nguyên
        }
        return cuoi;
      }
      prompt = `${prompt}\n\nYour previous attempt was rejected by the validator with these errors:\n- ${cuoi.loi.join("\n- ")}\n\nPrevious attempt:\n${json.slice(0, 60000)}\n\nOutput the corrected full JSON object only.`;
    }
    return cuoi;
  }

  // Hủy "AI viết giúp" (đóng hộp thoại giữa chừng).
  ipcMain.handle("mo-phong:huy-viet", (_e, maYeuCau) => {
    const ma = String(maYeuCau || "");
    if (!ma) return false;
    dangHuyViet.add(ma);
    c.cli.dung(`${ma}0`);
    c.cli.dung(`${ma}1`);
    setTimeout(() => dangHuyViet.delete(ma), 60_000).unref?.();
    return true;
  });

  ipcMain.handle("mo-phong:luu-file", async (_e, { noiDung, tenGoiY, loai }) => {
    const bo = { md: [{ name: "Markdown", extensions: ["md"] }], json: [{ name: "Kịch bản mô phỏng", extensions: ["json"] }] };
    const kq = await dialog.showSaveDialog(c.layCuaSo(), { defaultPath: tenGoiY || "kich-ban.kichban.json", filters: bo[loai] || bo.json });
    if (kq.canceled || !kq.filePath) return null;
    fs.writeFileSync(kq.filePath, String(noiDung ?? ""), "utf8");
    return kq.filePath;
  });

  ipcMain.handle("mo-phong:xuat-mau", async () => {
    const kq = await dialog.showOpenDialog(c.layCuaSo(), { title: "Chọn nơi lưu file mẫu", properties: ["openDirectory", "createDirectory"] });
    if (kq.canceled) return null;
    // Không ghi đè bộ mẫu đã xuất (có thể đã được sửa): chọn tên thư mục chưa có.
    let dich = path.join(kq.filePaths[0], "kich-ban-mau");
    for (let i = 2; fs.existsSync(dich); i++) dich = path.join(kq.filePaths[0], `kich-ban-mau (${i})`);
    fs.mkdirSync(dich, { recursive: true });
    const chep = (nguon, den) => {
      const st = fs.statSync(nguon);
      if (st.isDirectory()) {
        fs.mkdirSync(den, { recursive: true });
        for (const f of fs.readdirSync(nguon)) chep(path.join(nguon, f), path.join(den, f));
      } else fs.writeFileSync(den, fs.readFileSync(nguon));
    };
    for (const f of fs.readdirSync(THU_MUC_MAU)) {
      if (f === "tao-zip-mau.js" || f.startsWith(".")) continue;
      chep(path.join(THU_MUC_MAU, f), path.join(dich, f));
    }
    if (fs.existsSync(FILE_HUONG_DAN)) fs.writeFileSync(path.join(dich, path.basename(FILE_HUONG_DAN)), fs.readFileSync(FILE_HUONG_DAN));
    shell.openPath(dich);
    return dich;
  });

  // Xuất kịch bản của phòng thành gói .zip (kèm file trong máy ảo).
  ipcMain.handle("mo-phong:xuat-goi", async (_e, phongId) => {
    const f = dangChay.get(phongId) || docFile(phongId);
    if (!f?.kichBan) return null;
    const kq = await dialog.showSaveDialog(c.layCuaSo(), {
      defaultPath: `${String(f.kichBan.ten || "kich-ban").replace(/[\\/:*?"<>|]/g, "-")}.kichban.zip`,
      filters: [{ name: "Gói kịch bản", extensions: ["zip"] }],
    });
    if (kq.canceled || !kq.filePath) return null;
    fs.writeFileSync(kq.filePath, boMay().taoGoi(f.kichBan));
    return kq.filePath;
  });

  // Tạo file .bat bấm-đúp-là-chạy: lưu kịch bản + .bat vào thư mục người dùng chọn.
  ipcMain.handle("mo-phong:tao-bat", async (_e, phongId) => {
    const f = dangChay.get(phongId) || docFile(phongId);
    if (!f?.kichBan) return null;
    const kq = await dialog.showOpenDialog(c.layCuaSo(), { title: "Chọn thư mục để lưu file .bat chạy nhanh", properties: ["openDirectory", "createDirectory"] });
    if (kq.canceled) return null;
    const goc = String(f.kichBan.ten || "kich-ban").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "kich-ban";
    const thuMuc = kq.filePaths[0];
    // Tên chưa có (Windows không phân biệt hoa thường).
    const coSan = new Set(fs.readdirSync(thuMuc).map((x) => x.toLowerCase()));
    let ten = goc;
    for (let i = 2; coSan.has(`${ten}.kichban.json`.toLowerCase()) || coSan.has(`chay-${ten}.bat`.toLowerCase()); i++) ten = `${goc}-${i}`;
    const fileKb = path.join(thuMuc, `${ten}.kichban.json`);
    fs.writeFileSync(fileKb, JSON.stringify(f.kichBan, null, 2), "utf8");
    const tc = f.tuyChon || {};
    const bat = boMay().taoBat({
      duongDanApp: process.execPath,
      thamSoApp: c.app.isPackaged ? [] : [c.app.getAppPath()],
      duongDanKichBan: fileKb,
      thuMucBat: thuMuc,
      ten: f.kichBan.ten,
      tuyChon: { chay: true, cheDo: tc.cheDo, tocDo: tc.tocDo, ai: tc.ai, giaLap: tc.aiGiaLap },
    });
    const fileBat = path.join(thuMuc, `CHAY-${ten}.bat`);
    fs.writeFileSync(fileBat, bat, "utf8");
    shell.showItemInFolder(fileBat);
    return fileBat;
  });

  ipcMain.handle("mo-phong:tao", (_e, { phongId, kichBan, tuyChon }) => {
    const kt = boMay().kiemTraKichBan(kichBan);
    if (!kt.ok) return { ok: false, loi: kt.loi };
    ghiFile(phongId, { kichBan: kt.kichBan, tuyChon: tuyChon || {}, anhChup: null });
    return { ok: true, tomTat: tomTat(kt.kichBan) };
  });

  ipcMain.handle("mo-phong:thong-tin", (_e, phongId) => {
    const viec = dangChay.get(phongId);
    const f = viec ? { kichBan: viec.kichBan, tuyChon: viec.tuyChon, anhChup: viec.phien.anhChup() } : docFile(phongId);
    if (!f) return null;
    return { dangChay: !!viec, tuyChon: f.tuyChon || {}, tomTat: tomTat(f.kichBan), anhChup: f.anhChup || null };
  });

  ipcMain.handle("mo-phong:chay", (_e, phongId) => chay(phongId));

  ipcMain.handle("mo-phong:dieu-khien", (_e, { phongId, lenh }) => {
    const viec = dangChay.get(phongId);
    if (!viec) return false;
    if (lenh === "tam-dung") {
      // Không giết các lượt AI đang chạy: để chúng xong rồi mới dừng (đỡ tốn lượt, đúng đặc tả).
      viec.phien.tamDung();
    } else if (lenh === "tiep-tuc") {
      viec.phien.tiepTuc();
      chayVongLap(phongId, viec);
    } else if (lenh === "dung") {
      viec.phien.dung();
      dungGoi(viec);
    }
    henLuu(phongId);
    return true;
  });

  ipcMain.handle("mo-phong:tuy-chon", (_e, { phongId, tuyChon }) => {
    const viec = dangChay.get(phongId);
    const f = viec ? null : docFile(phongId);
    const cu = viec ? viec.tuyChon : f?.tuyChon || {};
    const moi = { ...cu, ...tuyChon, ai: { ...(cu.ai || {}), ...(tuyChon.ai || {}) } };
    if (tuyChon.modelGiaLap !== undefined) moi.modelGiaLapAi = moi.aiGiaLap || "claude";
    else if (tuyChon.aiGiaLap !== undefined && tuyChon.aiGiaLap !== cu.aiGiaLap) {
      moi.modelGiaLap = "";
      moi.modelGiaLapAi = tuyChon.aiGiaLap;
    }
    if (viec) {
      viec.tuyChon = moi;
      if (tuyChon.cheDo !== undefined || tuyChon.tocDo !== undefined) viec.phien.doiCheDo({ cheDo: moi.cheDo, tocDo: moi.tocDo });
      if (tuyChon.ai) viec.phien.doiAi(tuyChon.ai);
      luuNgay(phongId);
    } else if (f) {
      ghiFile(phongId, { ...f, tuyChon: moi });
    }
    return moi;
  });

  ipcMain.handle("mo-phong:gui-tin", (_e, { phongId, kenh, den, text, tuCach }) => {
    const viec = dangChay.get(phongId);
    if (!viec) return false;
    viec.phien.guiTin({ kenh: kenh || "nhom", den, text: String(text || ""), tuCach: tuCach || "quan-sat" });
    return true;
  });

  // Người dùng kéo file vào máy ảo: chỉ đọc nội dung làm dữ liệu.
  ipcMain.handle("mo-phong:them-tep", (_e, { phongId, duongDanThat, may, duongDanAo }) => {
    const viec = dangChay.get(phongId);
    if (!viec) return { ok: false, text: "Hãy bấm ▶ chạy (hoặc tạm dừng) mô phỏng trước khi thả file vào máy ảo." };
    try {
      const noiDung = docTepNguoiDung(String(duongDanThat));
      viec.phien.themTep({ may, duongDan: duongDanAo, noiDung });
      return { ok: true };
    } catch (e) {
      return { ok: false, text: e.message };
    }
  });

  ipcMain.handle("mo-phong:bao-cao", (_e, phongId) => {
    const viec = dangChay.get(phongId);
    if (viec) return viec.phien.baoCao();
    const f = docFile(phongId);
    if (!f?.kichBan) return "";
    const P = boMay().PhienMoPhong;
    const tam = new P({ kichBan: f.kichBan, tuyChon: f.tuyChon || {}, goiAi: async () => ({ ok: false, text: "" }), trangThai: f.anhChup || undefined });
    return tam.baoCao();
  });

  ipcMain.handle("mo-phong:lam-lai", (_e, phongId) => {
    const viec = dangChay.get(phongId);
    if (viec) huyPhien(phongId, viec);
    const f = docFile(phongId);
    if (f) ghiFile(phongId, { ...f, anhChup: null });
    return true;
  });

  ipcMain.handle("mo-phong:xoa", (_e, phongId) => {
    const viec = dangChay.get(phongId);
    if (viec) huyPhien(phongId, viec);
    fs.rm(fileCua(phongId), { force: true }, () => {});
    return true;
  });
}

// Khi tắt app: tạm dừng (không kết thúc) để lần sau chạy tiếp được.
function dungTatCa() {
  for (const [phongId, viec] of [...dangChay]) {
    try {
      viec.phien.tamDung();
    } catch {
      // bỏ qua
    }
    luuNgay(phongId);
    huyPhien(phongId, viec, { dung: false });
  }
}

// Tham số dòng lệnh (--mo-phong "<file>" …) từ file .bat chạy nhanh.
function thamSoKhoiDong(argv, thuMucChay = process.cwd()) {
  try {
    const kq = boMay().phanTichThamSo(argv);
    if (!kq?.duongDanKichBan) return null;
    return { ...kq, duongDanKichBan: path.resolve(thuMucChay || process.cwd(), kq.duongDanKichBan) };
  } catch {
    return null;
  }
}

module.exports = { dangKy, dungTatCa, demViec, thamSoKhoiDong, tachJson, docDuongDan };
