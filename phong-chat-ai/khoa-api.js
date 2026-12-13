// Kho API key (tiến trình chính) — mỗi nhà cung cấp một key: anthropic (Claude), openai (GPT / Codex), google (Gemini /
// Antigravity), deepseek. Key được mã hóa bằng Electron safeStorage (Windows: DPAPI — chỉ tài khoản Windows này giải mã
// được) và ghi vào file riêng <thư mục dữ liệu app>/khoa-api.json, KHÔNG nằm trong du-lieu.json (giao diện đọc file đó).
// Giao diện chỉ nhận trạng thái { co, cuoi } (4 ký tự cuối để nhận ra key), không bao giờ nhận key.
//
// taoKhoKhoa({ thuMuc, safeStorage }) → { dat(ncc, khoa), xoa(ncc), lay(ncc), trangThai() }
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const NHA_CUNG_CAP = ["anthropic", "openai", "google", "deepseek"];
const TEN_FILE = "khoa-api.json";
const DAI_TOI_DA = 400;

// Dạng key hợp lệ (chặn dán nhầm cả đoạn văn / khoảng trắng / ký tự lạ). Không kiểm tiền tố riêng từng hãng: hãng đổi
// dạng key thì app vẫn nhận; "Kiểm tra key" mới là chỗ xác nhận.
function chuanHoaKhoa(khoa) {
  const k = String(khoa ?? "").trim();
  if (!k) return { loi: "Chưa nhập API key." };
  if (k.length < 16 || k.length > DAI_TOI_DA) return { loi: "API key không đúng độ dài." };
  if (!/^[\x21-\x7e]+$/.test(k)) return { loi: "API key có ký tự lạ (khoảng trắng, dấu tiếng Việt…) — dán lại đúng key." };
  return { khoa: k };
}

function taoKhoKhoa({ thuMuc, safeStorage }) {
  const file = path.join(thuMuc, TEN_FILE);
  let boNho = null; // { ncc: { maHoa: base64, cuoi, luc } }
  let hang = Promise.resolve(); // ghi lần lượt

  function doc() {
    if (boNho) return boNho;
    try {
      const d = JSON.parse(fs.readFileSync(file, "utf8"));
      boNho = d && typeof d.khoa === "object" && !Array.isArray(d.khoa) ? d.khoa : {};
    } catch {
      boNho = {};
    }
    for (const k of Object.keys(boNho)) if (!NHA_CUNG_CAP.includes(k) || typeof boNho[k]?.maHoa !== "string") delete boNho[k];
    return boNho;
  }

  function ghi() {
    const tam = `${file}.tmp`;
    fs.mkdirSync(thuMuc, { recursive: true });
    fs.writeFileSync(tam, JSON.stringify({ phienBan: 1, khoa: boNho }, null, 1), { mode: 0o600 });
    fs.renameSync(tam, file);
  }

  const xepHang = (viec) => {
    const p = hang.then(viec);
    hang = p.catch(() => {});
    return p;
  };

  async function coMaHoa() {
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch {
      return false;
    }
  }

  return {
    NHA_CUNG_CAP,
    async dat(ncc, khoa) {
      if (!NHA_CUNG_CAP.includes(ncc)) return { ok: false, loi: "Nhà cung cấp không hợp lệ." };
      const c = chuanHoaKhoa(khoa);
      if (c.loi) return { ok: false, loi: c.loi };
      if (!(await coMaHoa())) return { ok: false, loi: "Máy này không có kho mã hóa của hệ điều hành — app không lưu API key ở dạng đọc được." };
      return xepHang(async () => {
        const buf = await safeStorage.encryptStringAsync(c.khoa);
        doc()[ncc] = { maHoa: Buffer.from(buf).toString("base64"), cuoi: c.khoa.slice(-4), luc: Date.now() };
        ghi();
        return { ok: true, cuoi: c.khoa.slice(-4) };
      });
    },
    xoa(ncc) {
      return xepHang(async () => {
        if (doc()[ncc]) {
          delete boNho[ncc];
          ghi();
        }
        return { ok: true };
      });
    },
    // Key gốc — CHỈ dùng trong tiến trình chính (gọi API / truyền cho công cụ khi chạy).
    async lay(ncc) {
      const m = doc()[ncc];
      if (!m) return null;
      try {
        const kq = await safeStorage.decryptStringAsync(Buffer.from(m.maHoa, "base64"));
        const khoa = typeof kq === "string" ? kq : kq?.result;
        if (kq?.shouldReEncrypt && khoa) {
          xepHang(async () => {
            const buf = await safeStorage.encryptStringAsync(khoa);
            if (doc()[ncc]) {
              boNho[ncc].maHoa = Buffer.from(buf).toString("base64");
              ghi();
            }
          }).catch(() => {});
        }
        return chuanHoaKhoa(khoa).khoa || null;
      } catch {
        return null; // không giải mã được (đổi tài khoản Windows, chép file sang máy khác…): coi như chưa có key
      }
    },
    trangThai() {
      const d = doc();
      return Object.fromEntries(NHA_CUNG_CAP.map((k) => [k, d[k] ? { co: true, cuoi: String(d[k].cuoi || "").slice(-4), luc: d[k].luc || 0 } : { co: false }]));
    },
  };
}

module.exports = { taoKhoKhoa, chuanHoaKhoa, NHA_CUNG_CAP, TEN_FILE };
