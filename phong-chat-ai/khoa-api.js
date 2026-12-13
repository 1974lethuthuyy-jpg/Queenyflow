// Kho API key (tiến trình chính) — mỗi nhà cung cấp một key: anthropic (Claude), openai (GPT / Codex), google (Gemini /
// Antigravity), deepseek. Key được mã hóa bằng Electron safeStorage (Windows: DPAPI — chỉ tài khoản Windows này giải mã
// được) và ghi vào file riêng <thư mục dữ liệu app>/khoa-api.json, KHÔNG nằm trong du-lieu.json (giao diện đọc file đó).
// Giao diện chỉ nhận trạng thái { co, cuoi } (4 ký tự cuối để nhận ra key), không bao giờ nhận key.
//
// Địa chỉ API tùy chỉnh (chỉ OpenAI: dịch vụ trung gian tương thích OpenAI) lưu CÙNG key, đặt cùng một lần: key chỉ được
// gửi tới đúng địa chỉ người dùng nhập kèm nó — đổi địa chỉ phải dán lại key.
//
// taoKhoKhoa({ thuMuc, safeStorage }) → { dat(ncc, khoa, diaChi), xoa(ncc), lay(ncc), diaChi(ncc), trangThai() }
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const NHA_CUNG_CAP = ["anthropic", "openai", "google", "deepseek"];
const TEN_FILE = "khoa-api.json";
const DAI_TOI_DA = 400;
const CO_DIA_CHI = ["openai"];
// Địa chỉ chính thức nhập vào ô địa chỉ: coi như để trống.
const CHINH_THUC = { openai: ["https://api.openai.com/v1", "https://api.openai.com"] };

// Địa chỉ API tùy chỉnh → { diaChi } ("" = máy chủ chính thức) hoặc { loi }. Chỉ https (http chỉ cho máy này: proxy
// chạy trên máy), không tên đăng nhập / mật khẩu, không ?query / #.
function chuanHoaDiaChi(s, ncc = "openai") {
  const v = String(s ?? "").trim();
  if (!v) return { diaChi: "" };
  if (!CO_DIA_CHI.includes(ncc)) return { loi: "Nhà cung cấp này không dùng địa chỉ API tùy chỉnh." };
  if (v.length > 300) return { loi: "Địa chỉ API dài quá." };
  let u;
  try {
    u = new URL(v);
  } catch {
    return { loi: "Địa chỉ API không hợp lệ — dạng https://ten-mien/v1." };
  }
  const mayNay = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (!(u.protocol === "https:" || (u.protocol === "http:" && mayNay))) return { loi: "Địa chỉ API phải bắt đầu bằng https:// (http:// chỉ dùng cho máy này)." };
  if (u.username || u.password) return { loi: "Không ghi tên đăng nhập / mật khẩu trong địa chỉ API — key nhập ở ô riêng." };
  if (u.search || u.hash) return { loi: "Địa chỉ API không được có phần ?… hoặc #…" };
  const diaChi = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  if ((CHINH_THUC[ncc] || []).includes(diaChi)) return { diaChi: "" };
  return { diaChi };
}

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
  const hong = new Set(); // ncc có key đã lưu nhưng không giải mã được (đổi tài khoản / mật khẩu Windows, chép từ máy khác)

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

  // Ghi bản MỚI ra đĩa trước, thành công mới nhận vào bộ nhớ: ghi lỗi (ổ đầy, phần mềm diệt virus đang giữ file…) thì
  // bộ nhớ và file vẫn khớp nhau — key "đã xóa" không quay lại sau khi mở lại app.
  async function ghi(moi) {
    const tam = `${file}.tmp`;
    fs.mkdirSync(thuMuc, { recursive: true });
    fs.writeFileSync(tam, JSON.stringify({ phienBan: 1, khoa: moi }, null, 1), { mode: 0o600 });
    for (let lan = 0; ; lan++) {
      try {
        fs.renameSync(tam, file);
        break;
      } catch (e) {
        // Windows: file đích đang bị chương trình khác mở (diệt virus, đồng bộ đám mây) — thử lại vài lần.
        if (lan >= 4 || !["EPERM", "EACCES", "EBUSY"].includes(e?.code)) {
          fs.rmSync(tam, { force: true });
          throw e;
        }
        await new Promise((r) => setTimeout(r, 120 * (lan + 1)));
      }
    }
    boNho = moi;
  }
  const loiGhi = (e) => ({ ok: false, loi: `Không ghi được file key (${e?.code || e?.message || e}) — thử lại.` });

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
    async dat(ncc, khoa, diaChi = "") {
      if (!NHA_CUNG_CAP.includes(ncc)) return { ok: false, loi: "Nhà cung cấp không hợp lệ." };
      const c = chuanHoaKhoa(khoa);
      if (c.loi) return { ok: false, loi: c.loi };
      const dc = chuanHoaDiaChi(diaChi, ncc);
      if (dc.loi) return { ok: false, loi: dc.loi };
      if (!(await coMaHoa())) return { ok: false, loi: "Máy này không có kho mã hóa của hệ điều hành — app không lưu API key ở dạng đọc được." };
      return xepHang(async () => {
        const buf = await safeStorage.encryptStringAsync(c.khoa);
        try {
          await ghi({ ...doc(), [ncc]: { maHoa: Buffer.from(buf).toString("base64"), cuoi: c.khoa.slice(-4), luc: Date.now(), ...(dc.diaChi ? { diaChi: dc.diaChi } : {}) } });
        } catch (e) {
          return loiGhi(e);
        }
        hong.delete(ncc);
        return { ok: true, cuoi: c.khoa.slice(-4), ...(dc.diaChi ? { diaChi: dc.diaChi } : {}) };
      });
    },
    xoa(ncc) {
      return xepHang(async () => {
        if (doc()[ncc]) {
          const moi = { ...doc() };
          delete moi[ncc];
          try {
            await ghi(moi);
          } catch (e) {
            return loiGhi(e);
          }
        }
        hong.delete(ncc);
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
          const cu = m.maHoa;
          xepHang(async () => {
            const buf = await safeStorage.encryptStringAsync(khoa);
            // Chỉ thay khi key chưa bị đổi / xóa trong lúc chờ.
            if (doc()[ncc]?.maHoa === cu) await ghi({ ...doc(), [ncc]: { ...doc()[ncc], maHoa: Buffer.from(buf).toString("base64") } });
          }).catch(() => {});
        }
        const k = chuanHoaKhoa(khoa).khoa || null;
        if (k) hong.delete(ncc);
        else hong.add(ncc);
        return k;
      } catch {
        // Không giải mã được (đổi tài khoản / mật khẩu Windows, chép file sang máy khác…): coi như chưa có key, và báo
        // cho giao diện biết để người dùng dán lại.
        hong.add(ncc);
        return null;
      }
    },
    // Địa chỉ API đã lưu cùng key ("" = máy chủ chính thức). Kiểm lại khi đọc (file bị sửa tay).
    diaChi(ncc) {
      const d = doc()[ncc]?.diaChi;
      return (typeof d === "string" && chuanHoaDiaChi(d, ncc).diaChi) || "";
    },
    // co: đã lưu; hong: đã lưu nhưng không giải mã được (biết sau lần dùng / kiểm tra đầu tiên).
    trangThai() {
      const d = doc();
      return Object.fromEntries(
        NHA_CUNG_CAP.map((k) => {
          if (!d[k]) return [k, { co: false }];
          const dc = typeof d[k].diaChi === "string" ? chuanHoaDiaChi(d[k].diaChi, k).diaChi || "" : "";
          return [k, { co: true, cuoi: String(d[k].cuoi || "").slice(-4), luc: d[k].luc || 0, ...(dc ? { diaChi: dc } : {}), ...(hong.has(k) ? { hong: true } : {}) }];
        }),
      );
    },
    laHong: (ncc) => hong.has(ncc),
  };
}

module.exports = { taoKhoKhoa, chuanHoaKhoa, chuanHoaDiaChi, NHA_CUNG_CAP, CO_DIA_CHI, TEN_FILE };
