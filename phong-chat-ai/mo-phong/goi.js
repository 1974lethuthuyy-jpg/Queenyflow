// Gói kịch bản của chế độ Mô phỏng: đọc/ghi .kichban.json và .kichban.zip, tạo/đọc file chạy nhanh .bat,
// đọc tham số dòng lệnh của app.
// AN TOÀN: mọi file người dùng đưa vào chỉ là DỮ LIỆU. Module này không chạy tiến trình, không mở mạng, không ghi đĩa:
// zip chỉ được giải nén trong bộ nhớ (có giới hạn), .bat chỉ được đọc chữ để tìm tham số — không bao giờ được chạy.
const path = require("node:path");
const zlib = require("node:zlib");
const { zipSync } = require("fflate");

/** Giới hạn khi đọc gói (byte / số file). */
const GIOI_HAN = Object.freeze({
  tepKichBan: 5 * 1024 * 1024, // file kịch bản .json
  tepVanBan: 1024 * 1024, // file văn bản lớn hơn → "<binary: …>"
  tongGiaiNen: 50 * 1024 * 1024, // tổng dung lượng giải nén của gói
  soTep: 2000, // số file trong gói
});
const SO_MUC_TOI_DA = 5000; // kể cả thư mục và file rác: chặn zip dị dạng làm vòng lặp quá dài
const DUONG_DAN_TOI_DA = { kyTu: 1024, cap: 64 }; // đường dẫn trong gói: số ký tự, số cấp thư mục
const DONG_BAT_TOI_DA = 8191; // cmd không chạy được dòng dài hơn (kể cả sau khi mở rộng %BIẾN%)
const SO_CANH_BAO_MOI_LOAI = 8;
const AI_HOP_LE = ["claude", "gemini", "gpt", "deepseek"]; // như mo-phong/kich-ban.js (file này không require nó lúc nạp)
const AI_LIET_KE = `${AI_HOP_LE.slice(0, -1).join(", ")} hoặc ${AI_HOP_LE.at(-1)}`; // "claude, gemini, gpt hoặc deepseek"
const RE_ID = /^[a-z0-9-]+$/; // id nhân vật
const RE_ID_MAY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/; // id máy (như mo-phong/kich-ban.js) — dùng được làm tên thư mục
const RE_TEN_KICH_BAN = /^(kich-ban\.json|.+\.kichban\.json)$/i;
const RE_RAC = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)|(^|\/)\._[^/]*$/i;
// Tên file/thư mục Windows không tạo được (ký tự cấm, tên thiết bị, chấm/cách ở cuối): không ghi vào zip.
const RE_TEN_CAM_WINDOWS = /[<>:"|?*\\\u0000-\u001f]|[. ]$|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const DP0 = "\u0001DP0\u0001"; // đánh dấu %~dp0 (thư mục chứa file .bat) trong lúc phân tích
const HUONG_DAN_UTF8 = "Hãy lưu lại dạng UTF-8 (Notepad: File → Save As → Encoding: UTF-8).";

class LoiGoi extends Error {
  constructor(message, ma = "") {
    super(message);
    this.ma = ma;
  }
}

const boGiaiMa = new TextDecoder("utf-8", { fatal: true }); // tự bỏ BOM đầu file
let boGiaiMaCu; // windows-1258 (bảng mã Windows tiếng Việt), tạo khi cần

// ---------------------------------------------------------------- tiện ích

function thanhU8(d) {
  if (d instanceof Uint8Array) return d;
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  if (typeof d === "string") return Buffer.from(d, "utf8");
  throw new TypeError("Nội dung file phải là Buffer, Uint8Array hoặc chuỗi.");
}

function giaiMaUtf8(u8) {
  try {
    return boGiaiMa.decode(u8).replace(/^\uFEFF/, "");
  } catch {
    return null;
  }
}

// Chữ không phải UTF-8: đoán là bảng mã Windows tiếng Việt (zip, .bat cũ của máy tiếng Việt); không có thì latin1.
function giaiMaCu(u8) {
  if (boGiaiMaCu === undefined) {
    try {
      boGiaiMaCu = new TextDecoder("windows-1258");
    } catch {
      boGiaiMaCu = null;
    }
  }
  return (boGiaiMaCu ? boGiaiMaCu.decode(u8) : Buffer.from(u8).toString("latin1")).normalize("NFC");
}

const coKyTuDieuKhien = (s) => [...String(s)].some((c) => c.charCodeAt(0) < 32);
// Tên lấy từ file người dùng để in trong cảnh báo: thay ký tự điều khiển, rút gọn tên quá dài.
const hienTen = (s) => {
  const t = String(s).replace(/[\u0000-\u001f\u007f]/g, "?");
  return t.length > 120 ? `${t.slice(0, 70)}…${t.slice(-40)}` : t;
};
const mb = (n) => `${Math.round((n / 1024 / 1024) * 10) / 10} MB`;
const moTaNhiPhan = (ten, soByte) => `<binary: ${ten}, ${soByte} bytes>`;
const tenNgan = (ten) => path.posix.basename(String(ten || "").replace(/\\/g, "/")) || "file";

// Thêm cảnh báo nhưng không quá SO_CANH_BAO_MOI_LOAI dòng cho mỗi loại; phần dư gộp thành một dòng cuối.
function boCanhBao() {
  const ds = [];
  const dem = new Map();
  return {
    ds,
    them(loai, text) {
      const n = (dem.get(loai) || 0) + 1;
      dem.set(loai, n);
      if (n <= SO_CANH_BAO_MOI_LOAI) ds.push(text);
    },
    ketThuc() {
      for (const [loai, n] of dem) if (n > SO_CANH_BAO_MOI_LOAI) ds.push(`… và ${n - SO_CANH_BAO_MOI_LOAI} cảnh báo "${loai}" khác.`);
      return ds;
    },
  };
}

/**
 * Nội dung một file để đưa vào máy ảo: văn bản UTF-8 hợp lệ, không có byte NUL, ≤ 1 MB → nguyên văn
 * (bỏ BOM, giữ nguyên CRLF); còn lại → "<binary: TÊN, N bytes>".
 * @param {Buffer|Uint8Array|ArrayBuffer|string} bytes nội dung file
 * @param {string} ten tên hoặc đường dẫn file (chỉ lấy phần tên)
 * @returns {string}
 */
function noiDungTep(bytes, ten) {
  const u8 = thanhU8(bytes);
  if (u8.length > GIOI_HAN.tepVanBan || u8.includes(0)) return moTaNhiPhan(tenNgan(ten), u8.length);
  const text = giaiMaUtf8(u8);
  return text === null ? moTaNhiPhan(tenNgan(ten), u8.length) : text;
}

// ---------------------------------------------------------------- đọc JSON

function viTriLoiJson(text, e) {
  const m = /position (\d+)/i.exec(e?.message || "");
  if (!m) return "";
  const truoc = text.slice(0, Number(m[1]));
  return ` (dòng ${truoc.split("\n").length}, cột ${truoc.length - truoc.lastIndexOf("\n")})`;
}

// UTF-16: có BOM FF FE / FE FF, hoặc không BOM nhưng có byte 0 ở hai byte đầu (JSON UTF-8 không bao giờ có).
const laUtf16 = (u8) => u8.length >= 2 && ((u8[0] === 0xff && u8[1] === 0xfe) || (u8[0] === 0xfe && u8[1] === 0xff) || u8[0] === 0 || u8[1] === 0);

// Bytes → object kịch bản. Trả về { obj } hoặc { loi }.
function docJson(u8, ten) {
  if (!u8.length) return { loi: `${ten}: file trống.` };
  if (u8.length > GIOI_HAN.tepKichBan) return { loi: `${ten}: file lớn hơn ${mb(GIOI_HAN.tepKichBan)}.` };
  if (laUtf16(u8)) return { loi: `${ten}: file đang lưu dạng UTF-16. ${HUONG_DAN_UTF8}` };
  const text = giaiMaUtf8(u8);
  if (text === null) return { loi: `${ten}: file không phải văn bản UTF-8 (có thể đang lưu dạng ANSI). ${HUONG_DAN_UTF8}` };
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    const chiTiet = String(e?.message || e).replace(/\s*\(line \d+ column \d+\)/i, "");
    return { loi: `${ten}: không phải JSON hợp lệ${viTriLoiJson(text, e)}: ${chiTiet}` };
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { loi: `${ten}: kịch bản phải là một object JSON { … }.` };
  return { obj };
}

// ---------------------------------------------------------------- máy & đường dẫn trong máy ảo

// Các máy của kịch bản gốc (một object hoặc mảng), giữ vị trí để suy ra id mặc định như bộ kiểm tra.
function dsMay(obj) {
  const ds = Array.isArray(obj.may) ? obj.may : obj.may && typeof obj.may === "object" ? [obj.may] : [];
  return ds.map((may, i) => ({ may, i })).filter(({ may }) => may && typeof may === "object" && !Array.isArray(may));
}

// id máy như bộ kiểm tra: thiếu id → "chinh" (máy đầu) hoặc "may-<số thứ tự>".
const idCuaMay = (may, i) => (typeof may.id === "string" && may.id ? may.id : i === 0 ? "chinh" : `may-${i + 1}`);
const laMayWindows = (may) => /windows/i.test(String(may?.heDieuHanh || ""));

// Máy nhận file của tep/ (máy đầu tiên); tạo máy mặc định nếu kịch bản chưa khai báo máy nào.
function mayDauTien(obj) {
  if (obj.may === undefined || obj.may === null) obj.may = {};
  const dau = dsMay(obj)[0];
  return dau?.i === 0 ? dau.may : null;
}

function timMay(obj, id) {
  const k = String(id).toLowerCase();
  return dsMay(obj).find(({ may, i }) => idCuaMay(may, i).toLowerCase() === k)?.may || null;
}

// Đoạn đường dẫn trong gói → đường dẫn trong máy ảo. Máy Windows: "C/Users/a.txt" → "C:\Users\a.txt".
function duongDanAo(doan, may) {
  if (laMayWindows(may) && /^[a-z]$/i.test(doan[0])) return `${doan[0].toUpperCase()}:\\${doan.slice(1).join("\\")}`;
  return `/${doan.join("/")}`;
}

// Đường dẫn trong máy ảo → đường dẫn tương đối trong gói (ngược của duongDanAo); null nếu không tuyệt đối, hoặc có
// đoạn tên không tạo được trên Windows (\ : ? * … trong tên file Linux): giải nén bằng Windows sẽ hỏng hoặc thoát ra
// ngoài thư mục ("a\..\..\x"), nên file đó ở lại trong kich-ban.json.
function duongDanTrongGoi(p) {
  const s = String(p);
  const win = /^([a-z]):[\\/]/i.exec(s);
  let doan;
  if (win) doan = [win[1].toUpperCase(), ...s.slice(3).split(/[\\/]/)];
  else if (s.startsWith("/")) doan = s.slice(1).split("/");
  else return null;
  doan = doan.filter((x) => x && x !== ".");
  if (!doan.length || doan.includes("..") || doan.some((x) => RE_TEN_CAM_WINDOWS.test(x))) return null;
  return doan.join("/");
}

// ---------------------------------------------------------------- đọc zip
// Không dùng unzipSync của fflate để ĐỌC: nó lặp vô tận với zip ZIP64 dị dạng (cỡ 0xFFFFFFFF mà thiếu trường ZIP64)
// và luôn giải nén hết luồng deflate dù cỡ khai báo nhỏ (zip bomb làm treo tiến trình chính). Ở đây mục lục được đọc
// có kiểm tra biên từng trường, và mỗi file chỉ được giải nén tối đa đúng cỡ đã khai báo.

const KY_HIEU = { cuoi: 0x06054b50, dinhVi64: 0x07064b50, cuoi64: 0x06064b50, trungTam: 0x02014b50, cucBo: 0x04034b50 };
const HET_32 = 0xffffffff;

// Đọc số little-endian có kiểm tra biên (vượt biên → LoiGoi "zip bị hỏng").
function boDocSo(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const can = (o, n) => {
    if (!Number.isSafeInteger(o) || o < 0 || o + n > u8.length) throw new LoiGoi("File zip bị hỏng (đọc quá cuối file).", "hong");
  };
  return {
    can,
    u16: (o) => (can(o, 2), dv.getUint16(o, true)),
    u32: (o) => (can(o, 4), dv.getUint32(o, true)),
    u64: (o) => (can(o, 8), dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 2 ** 32),
  };
}

// Trường "extra" của một mục: vị trí trường ZIP64 (id 1) và tên Unicode Path của Info-ZIP (id 0x7075), nếu có.
function docTruongThem(u8, d, batDau, doDai) {
  const ra = { z64: null, tenUnicode: null };
  for (let x = batDau, het = batDau + doDai; x + 4 <= het; ) {
    const id = d.u16(x);
    const than = x + 4;
    const n = d.u16(x + 2);
    if (than + n > het) break;
    if (id === 0x0001) ra.z64 = { p: than, het: than + n };
    else if (id === 0x7075 && n > 5 && u8[than] === 1) ra.tenUnicode = giaiMaUtf8(u8.subarray(than + 5, than + n));
    x = than + n;
  }
  return ra;
}

// Tên trong zip: trường Unicode Path, hoặc UTF-8 (có cờ, hoặc không cờ nhưng là UTF-8 hợp lệ như zip của Linux,
// macOS, 7-Zip cũ), còn lại là bảng mã cũ của Windows. Chuẩn hóa NFC (macOS ghi tên dạng tổ hợp NFD).
function tenTrongZip(byte, tenUnicode) {
  if (tenUnicode) return tenUnicode.normalize("NFC");
  const utf8 = giaiMaUtf8(byte);
  return utf8 !== null ? utf8.normalize("NFC") : giaiMaCu(byte);
}

// Mục lục của zip (không giải nén gì) → [{ goc, kieuNen, maHoa, coNen, coThat, cucBo }]. Hỏng → throw LoiGoi.
function docMucLuc(u8) {
  const d = boDocSo(u8);
  let e = -1;
  for (let o = u8.length - 22; o >= Math.max(0, u8.length - 22 - 0xffff); o--) {
    if (d.u32(o) === KY_HIEU.cuoi) {
      e = o;
      break;
    }
  }
  if (e < 0) throw new LoiGoi("File zip bị hỏng hoặc không phải zip.", "hong");
  let soMuc = d.u16(e + 10);
  let viTri = d.u32(e + 16);
  if ((soMuc === 0xffff || viTri === HET_32) && e >= 20 && d.u32(e - 20) === KY_HIEU.dinhVi64) {
    const r = d.u64(e - 12);
    if (d.u32(r) === KY_HIEU.cuoi64) {
      soMuc = d.u64(r + 32);
      viTri = d.u64(r + 48);
    }
  }
  if (soMuc > SO_MUC_TOI_DA) throw new LoiGoi(`Gói có quá nhiều mục (hơn ${SO_MUC_TOI_DA}).`);
  const ds = [];
  for (let i = 0, o = viTri; i < soMuc; i++) {
    if (d.u32(o) !== KY_HIEU.trungTam) throw new LoiGoi("File zip bị hỏng (mục lục sai định dạng).", "hong");
    const co = d.u16(o + 8);
    let coNen = d.u32(o + 20);
    let coThat = d.u32(o + 24);
    let cucBo = d.u32(o + 42);
    const dTen = d.u16(o + 28);
    const dThem = d.u16(o + 30);
    const dGhiChu = d.u16(o + 32);
    d.can(o + 46, dTen + dThem + dGhiChu);
    const them = docTruongThem(u8, d, o + 46 + dTen, dThem);
    if (coThat === HET_32 || coNen === HET_32 || cucBo === HET_32) {
      // Trường ZIP64 chỉ chứa (theo thứ tự) những giá trị bị ghi 0xFFFFFFFF ở header.
      let p = them.z64?.p ?? 0;
      const lay = () => {
        if (!them.z64 || p + 8 > them.z64.het) throw new LoiGoi("File zip bị hỏng (thiếu trường ZIP64).", "hong");
        const v = d.u64(p);
        p += 8;
        return v;
      };
      if (coThat === HET_32) coThat = lay();
      if (coNen === HET_32) coNen = lay();
      if (cucBo === HET_32) cucBo = lay();
    }
    const goc = tenTrongZip(u8.subarray(o + 46, o + 46 + dTen), them.tenUnicode);
    ds.push({ goc, kieuNen: d.u16(o + 10), maHoa: (co & 1) !== 0, coNen, coThat, cucBo });
    o += 46 + dTen + dThem + dGhiChu;
  }
  return ds;
}

const LY_DO_MUC = {
  "mat-khau": "file trong zip có mật khẩu",
  "kieu-nen": "nén bằng kiểu không hỗ trợ",
  hong: "dữ liệu trong zip bị hỏng",
  bom: "giải nén ra lớn hơn cỡ khai báo",
};

// Bytes của một mục — giải nén tối đa đúng cỡ khai báo (lớn hơn → LoiGoi mã "bom"). Lỗi → LoiGoi có mã trong LY_DO_MUC.
function layDuLieuMuc(u8, m) {
  const loi = (ma) => new LoiGoi(LY_DO_MUC[ma], ma);
  if (m.maHoa) throw loi("mat-khau");
  if (m.kieuNen !== 0 && m.kieuNen !== 8) throw loi("kieu-nen");
  const d = boDocSo(u8);
  let nen = null;
  try {
    if (d.u32(m.cucBo) === KY_HIEU.cucBo) {
      const batDau = m.cucBo + 30 + d.u16(m.cucBo + 26) + d.u16(m.cucBo + 28);
      d.can(batDau, m.coNen);
      nen = u8.subarray(batDau, batDau + m.coNen);
    }
  } catch {
    // header cục bộ hoặc dữ liệu nằm ngoài file: như header sai
  }
  if (!nen) throw loi("hong");
  if (m.kieuNen === 0) return nen;
  let ra;
  try {
    ra = zlib.inflateRawSync(nen, { maxOutputLength: Math.max(1, m.coThat) });
  } catch (e) {
    throw loi(e?.code === "ERR_BUFFER_TOO_LARGE" ? "bom" : "hong");
  }
  if (ra.length > m.coThat) throw loi("bom");
  return ra;
}

// Tên trong zip → { doan, thuMuc } hoặc { loi }. Không chấp nhận "..", đường dẫn tuyệt đối, ký tự điều khiển,
// đường dẫn quá dài/quá sâu (chặn cả zip dị dạng làm tốn bộ nhớ theo độ sâu).
function chuanHoaTenMuc(ten) {
  const s = String(ten).replace(/\\/g, "/");
  if (s.length > DUONG_DAN_TOI_DA.kyTu) return { loi: `đường dẫn quá dài, hơn ${DUONG_DAN_TOI_DA.kyTu} ký tự` };
  if (coKyTuDieuKhien(s)) return { loi: "tên có ký tự điều khiển" };
  if (s.startsWith("/") || /^[a-z]:/i.test(s)) return { loi: "đường dẫn tuyệt đối" };
  const doan = s.split("/").filter((x) => x && x !== ".");
  if (doan.length > DUONG_DAN_TOI_DA.cap) return { loi: `đường dẫn quá dài, hơn ${DUONG_DAN_TOI_DA.cap} cấp thư mục` };
  if (doan.includes("..")) return { loi: 'đường dẫn có ".."' };
  return { doan, thuMuc: s.endsWith("/") };
}

// Tìm file kịch bản ở gốc; nếu cả gói nằm trong một thư mục bọc ngoài thì dùng thư mục đó làm gốc.
function timGoc(ds) {
  const oGoc = ds.filter((m) => !m.thuMuc && m.doan.length === 1 && RE_TEN_KICH_BAN.test(m.doan[0]));
  if (oGoc.length) return { boc: null, kichBan: oGoc };
  const dau = new Set(ds.map((m) => m.doan[0]));
  if (dau.size === 1) {
    const trong = ds.filter((m) => !m.thuMuc && m.doan.length === 2 && RE_TEN_KICH_BAN.test(m.doan[1]));
    if (trong.length) return { boc: [...dau][0], kichBan: trong };
  }
  return { boc: null, kichBan: [] };
}

// Mục trong gói thuộc phần nào: tep/ (máy đầu), may-<id>/, nhan-vat/<id>.md, nhan-vat sai chỗ, hoặc không dùng.
function phanLoaiMuc(m) {
  const dau = m.doan[0];
  if (/^tep$/i.test(dau)) return { loai: "may", may: null, con: m.doan.slice(1) };
  const mm = /^may-(.+)$/i.exec(dau);
  if (mm) return { loai: "may", may: mm[1], con: m.doan.slice(1) };
  if (!/^nhan-vat$/i.test(dau)) return { loai: "khac" };
  const mn = /^(.+)\.(md|txt)$/i.exec(m.doan[1] || "");
  if (m.doan.length === 2 && !m.thuMuc && mn) return { loai: "nhan-vat", id: mn[1].toLowerCase() };
  return { loai: m.thuMuc ? "bo-qua" : "nhan-vat-sai" };
}

function ganGioiThieu(obj, id, text) {
  if (Array.isArray(obj.nhanVat)) {
    const nv = obj.nhanVat.find((n) => n && typeof n.id === "string" && n.id.toLowerCase() === id);
    if (nv) nv.gioiThieu = text;
    return !!nv;
  }
  if (obj.aiChinh && typeof obj.aiChinh === "object" && String(obj.aiChinh.id || "chinh").toLowerCase() === id) {
    obj.aiChinh.gioiThieu = text;
    return true;
  }
  return false;
}

// Một mục tep/… hoặc may-<id>/… → { may, p, doan } (máy và đường dẫn trong máy ảo), hoặc null kèm cảnh báo.
function viTriTrongMay(obj, muc, cb) {
  const may = muc.phan.may === null ? mayDauTien(obj) : timMay(obj, muc.phan.may);
  if (!may) {
    const thieu = muc.phan.may === null ? "kịch bản không có máy nào" : `kịch bản không có máy id "${muc.phan.may}"`;
    cb.them("máy không tồn tại", `${muc.goc}: ${thieu} — bỏ qua.`);
    return null;
  }
  const doan = muc.phan.con;
  if (laMayWindows(may) && !/^[a-z]$/i.test(doan[0])) {
    cb.them("ổ đĩa Windows", `${muc.goc}: máy Windows cần thư mục ổ đĩa ở đầu (ví dụ .../C/Users/...) — bỏ qua.`);
    return null;
  }
  return { may, p: duongDanAo(doan, may), doan: laMayWindows(may) ? doan.map((x) => x.toLowerCase()) : doan };
}

// Cây thư mục của các mục trong gói: mỗi đường dẫn là một nút (số), tìm theo từng đoạn nên chi phí tỉ lệ với độ dài
// đường dẫn (không dựng chuỗi cho mọi thư mục cha). coCon: nút có mục con.
function boCayDuongDan() {
  const con = new Map(); // "<nút cha>\0<tên đoạn>" → nút
  const coCon = new Set();
  let soNut = 1; // 0 = gốc
  return {
    nut(doan) {
      let n = 0;
      for (const ten of doan) {
        coCon.add(n);
        const k = `${n}\u0000${ten}`;
        let c = con.get(k);
        if (c === undefined) con.set(k, (c = soNut++));
        n = c;
      }
      return n;
    },
    coCon: (n) => coCon.has(n),
  };
}

// Đưa file và thư mục của gói vào máy ảo trong kịch bản gốc (sửa obj tại chỗ). Trả về số file đã đưa vào.
// Thư mục chỉ được khai báo (may.thuMuc) khi RỖNG; mục trùng đường dẫn thì mục sau thắng (như khi giải nén).
function ganCacMucVaoMay(obj, cacMuc, cb) {
  const cay = new Map(); // may → { nut, coCon, daGhi: Set(nút file đã ghi từ gói) }
  const cayCua = (may) => cay.get(may) || cay.set(may, { ...boCayDuongDan(), daGhi: new Set() }).get(may);
  const thuMuc = [];
  let soTep = 0;
  for (const muc of cacMuc) {
    const vt = viTriTrongMay(obj, muc, cb);
    if (!vt) continue;
    const c = cayCua(vt.may);
    const nut = c.nut(vt.doan);
    if (muc.thuMuc) {
      thuMuc.push({ ...vt, nut });
      continue;
    }
    if (vt.may.tep === undefined) vt.may.tep = {};
    if (!vt.may.tep || typeof vt.may.tep !== "object" || Array.isArray(vt.may.tep)) {
      cb.them("tep sai kiểu", `${muc.goc}: "tep" của máy không phải object — không thêm được file từ gói.`);
      continue;
    }
    const trung = c.daGhi.has(nut);
    if (trung) cb.them("trùng", `${muc.goc}: trùng đường dẫn "${vt.p}" với một file khác trong gói — dùng file đến sau.`);
    else if (Object.hasOwn(vt.may.tep, vt.p) && vt.may.tep[vt.p] !== muc.noiDung) {
      cb.them("ghi đè", `${muc.goc}: thay nội dung "${vt.p}" khai báo trong file kịch bản bằng file trong gói.`);
    }
    vt.may.tep[vt.p] = muc.noiDung;
    if (!trung) soTep++;
    c.daGhi.add(nut);
  }
  for (const d of thuMuc) {
    const c = cayCua(d.may);
    if (c.coCon(d.nut) || c.daGhi.has(d.nut)) continue;
    if (d.may.thuMuc === undefined) d.may.thuMuc = [];
    if (Array.isArray(d.may.thuMuc) && !d.may.thuMuc.includes(d.p)) d.may.thuMuc.push(d.p);
  }
  return soTep;
}

// Đọc gói .zip → { obj, soTep, loi: [], canhBao: [] } (obj chưa qua bộ kiểm tra).
function docZip(u8) {
  const cb = boCanhBao();
  const that = (loi) => ({ loi: [loi], canhBao: cb.ketThuc(), soTep: 0 });
  let muc;
  try {
    muc = docMucLuc(u8);
  } catch (e) {
    return that(e instanceof LoiGoi ? e.message : "File zip bị hỏng hoặc không phải zip.");
  }

  let ds = [];
  for (const m of muc) {
    if (RE_RAC.test(m.goc.replace(/\\/g, "/"))) continue;
    const t = chuanHoaTenMuc(m.goc);
    if (t.loi) cb.them("đường dẫn độc", `Bỏ "${hienTen(m.goc)}" (${t.loi}).`);
    else if (t.doan.length) ds.push({ ...m, ...t });
  }
  if (!ds.length) return that("Gói zip trống.");

  const goc = timGoc(ds);
  if (goc.boc) {
    cb.them("thư mục bọc", `Gói có thư mục bọc ngoài "${goc.boc}/" — đã dùng thư mục đó làm gốc.`);
    for (const m of ds) m.doan = m.doan.slice(1); // sửa tại chỗ: goc.kichBan vẫn trỏ đúng mục
    ds = ds.filter((m) => m.doan.length);
  }
  // Giới hạn tính theo cỡ khai báo (file nén: cỡ sau giải nén; file không nén: cỡ thật); giải nén không bao giờ vượt cỡ đó.
  const coMuc = (m) => (m.kieuNen === 0 ? m.coNen : m.coThat);
  const soFile = ds.filter((m) => !m.thuMuc).length;
  if (soFile > GIOI_HAN.soTep) return that(`Gói có ${soFile} file, vượt giới hạn ${GIOI_HAN.soTep} file.`);
  const tong = ds.reduce((s, m) => s + (m.thuMuc ? 0 : coMuc(m)), 0);
  if (tong > GIOI_HAN.tongGiaiNen) return that(`Gói giải nén ra ${mb(tong)}, vượt giới hạn ${mb(GIOI_HAN.tongGiaiNen)}.`);
  if (!goc.kichBan.length) return that("Gói không có file kịch bản ở gốc (kich-ban.json hoặc <tên>.kichban.json).");
  if (goc.kichBan.length > 1) {
    return that(`Gói có ${goc.kichBan.length} file kịch bản ở gốc (${goc.kichBan.map((m) => m.goc).join(", ")}) — chỉ được một.`);
  }
  const fileKichBan = goc.kichBan[0];
  if (coMuc(fileKichBan) > GIOI_HAN.tepKichBan) return that(`${fileKichBan.goc}: file lớn hơn ${mb(GIOI_HAN.tepKichBan)}.`);
  let byteKichBan;
  try {
    byteKichBan = layDuLieuMuc(u8, fileKichBan);
  } catch (e) {
    if (e.ma === "bom") return that(`Gói zip khai báo sai cỡ file "${fileKichBan.goc}": ${e.message} (có thể là zip bomb) — không đọc gói này.`);
    const goiY = { "mat-khau": " — hãy nén lại, không đặt mật khẩu", "kieu-nen": " — hãy nén zip thông thường (Deflate)" }[e.ma] || "";
    return that(`${fileKichBan.goc}: ${e.message}${goiY}.`);
  }
  const doc = docJson(byteKichBan, fileKichBan.goc);
  if (doc.loi) return that(doc.loi);
  const obj = doc.obj;

  const khac = [];
  const cacMuc = [];
  for (const m of ds) {
    if (m === fileKichBan) continue;
    m.phan = phanLoaiMuc(m);
    if (m.phan.loai === "bo-qua" || (m.phan.loai === "may" && !m.phan.con.length)) continue;
    if (m.phan.loai === "khac") {
      if (!m.thuMuc) khac.push(m.goc);
      continue;
    }
    if (m.phan.loai === "nhan-vat-sai") {
      cb.them("nhân vật", `${m.goc}: chỉ đọc file <id>.md hoặc <id>.txt nằm ngay trong thư mục nhan-vat/ — bỏ qua.`);
      continue;
    }
    let bytes = null;
    if (!m.thuMuc && coMuc(m) <= GIOI_HAN.tepVanBan) {
      try {
        bytes = layDuLieuMuc(u8, m);
      } catch (e) {
        if (e.ma === "bom") return that(`Gói zip khai báo sai cỡ file "${m.goc}": ${e.message} (có thể là zip bomb) — không đọc gói này.`);
        cb.them("không đọc được", `${m.goc}: ${e.message} — ${m.phan.loai === "nhan-vat" ? "bỏ qua" : "đưa vào máy ảo dạng <binary>"}.`);
      }
    }
    if (m.phan.loai === "nhan-vat") {
      const text = bytes ? noiDungTep(bytes, m.goc) : null;
      if (text === null || text.startsWith("<binary: ")) {
        if (bytes || coMuc(m) > GIOI_HAN.tepVanBan) cb.them("nhân vật", `${m.goc}: không phải văn bản UTF-8 ≤ 1 MB — bỏ qua.`);
      } else if (!ganGioiThieu(obj, m.phan.id, text.replace(/\r\n/g, "\n").trimEnd())) {
        cb.them("nhân vật", `${m.goc}: kịch bản không có nhân vật id "${m.phan.id}" — bỏ qua.`);
      }
      continue;
    }
    m.noiDung = m.thuMuc ? null : bytes ? noiDungTep(bytes, m.goc) : moTaNhiPhan(tenNgan(m.goc), coMuc(m));
    cacMuc.push(m);
  }
  const soTep = ganCacMucVaoMay(obj, cacMuc, cb);
  if (khac.length) {
    cb.them("không dùng", `Bỏ qua ${khac.length} file không nằm trong tep/, may-<id>/ hay nhan-vat/: ${khac.slice(0, 5).join(", ")}${khac.length > 5 ? ", …" : ""}.`);
  }
  return { obj, soTep, loi: [], canhBao: cb.ketThuc() };
}

// ---------------------------------------------------------------- docGoi / taoGoi

const coDauZip = (u8) => u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 3 || u8[2] === 5) && (u8[3] === 4 || u8[3] === 6);

function kiemTraBang(obj, tuyChon) {
  let ham = tuyChon.kiemTraKichBan;
  if (typeof ham !== "function") {
    try {
      ham = require("./kich-ban").kiemTraKichBan;
    } catch {
      return { ok: false, loi: ["Thiếu bộ kiểm tra kịch bản (mo-phong/kich-ban.js)."], canhBao: [], kichBan: obj };
    }
  }
  try {
    const kq = ham(obj) || {};
    return { ok: !!kq.ok, loi: kq.loi || [], canhBao: kq.canhBao || [], kichBan: kq.kichBan ?? obj };
  } catch (e) {
    return { ok: false, loi: [`Lỗi khi kiểm tra kịch bản: ${e?.message || e}`], canhBao: [], kichBan: obj };
  }
}

/**
 * Đọc kịch bản từ một file người dùng đưa vào: `.json` / `.kichban.json`, hoặc gói `.zip` / `.kichban.zip`
 * (kich-ban.json + tep/ + may-<id>/ + nhan-vat/<id>.md). Chỉ xử lý trong bộ nhớ, không bao giờ throw.
 * Zip được đọc có kiểm tra biên; mỗi file giải nén tối đa đúng cỡ khai báo (khai báo sai → từ chối gói).
 * @param {Buffer|Uint8Array|ArrayBuffer|string} buffer nội dung file
 * @param {string} [tenFile] tên file (nhận loại theo đuôi, hiện trong thông báo)
 * @param {{kiemTraKichBan?: (obj: object) => {ok:boolean, loi:string[], canhBao:string[], kichBan:object}}} [tuyChon]
 *   tiêm bộ kiểm tra (mặc định `require("./kich-ban").kiemTraKichBan`)
 * @returns {{ok:boolean, loi:string[], canhBao:string[], kichBan:object|null, soTep:number, loai:"json"|"zip"|null}}
 *   `kichBan` đã chuẩn hóa khi ok; khi lỗi là bản đọc được (để sửa) hoặc null. `soTep`: số file gói đưa vào máy ảo.
 */
function docGoi(buffer, tenFile = "", tuyChon = {}) {
  const ten = String(tenFile || "");
  const ra = (loai, loi, canhBao = [], kichBan = null, soTep = 0) => ({ ok: false, loi, canhBao, kichBan, soTep, loai });
  let u8;
  try {
    u8 = thanhU8(buffer);
  } catch (e) {
    return ra(null, [e.message]);
  }
  if (/\.(bat|cmd)$/i.test(ten)) {
    let goiY = "";
    try {
      const bat = phanTichBat(u8);
      if (bat.duongDanKichBan) goiY = ` Nó trỏ tới: ${bat.duongDanKichBan}`;
    } catch {
      // chỉ để gợi ý; không đọc được thì thôi
    }
    return ra(null, [`${ten} là file chạy nhanh, không chứa kịch bản — hãy mở file kịch bản mà nó trỏ tới.${goiY}`]);
  }
  const laZip = coDauZip(u8);
  if (/\.zip$/i.test(ten) && !laZip) return ra("zip", [`${ten}: file zip bị hỏng hoặc không phải zip.`]);
  const loai = laZip ? "zip" : "json";
  let doc;
  if (laZip) doc = docZip(u8);
  else {
    const j = docJson(u8, ten || "kich-ban.json");
    doc = { obj: j.obj, loi: j.loi ? [j.loi] : [], canhBao: [], soTep: 0 };
  }
  if (doc.loi.length || !doc.obj) return ra(loai, doc.loi, doc.canhBao, null, doc.soTep);
  const kt = kiemTraBang(doc.obj, tuyChon || {});
  return { ok: kt.ok, loi: kt.loi, canhBao: [...doc.canhBao, ...kt.canhBao], kichBan: kt.kichBan, soTep: doc.soTep, loai };
}

/**
 * Tạo gói .zip từ một kịch bản: file của máy đầu tiên → tep/, máy khác → may-<id>/, phần còn lại → kich-ban.json
 * (UTF-8, thụt 2 dấu cách). File có tên không tạo được trên Windows (\ : ? * … , CON, chấm ở cuối) ở lại trong
 * kich-ban.json để giải nén ở đâu cũng an toàn. Không đổi object đầu vào. Đọc lại bằng docGoi cho ra cùng các file.
 * @param {object} kichBan kịch bản (đã chuẩn hóa hoặc nguyên gốc)
 * @param {{mtime?: Date|string|number}} [tuyChon] thời điểm ghi trong zip (mặc định: bây giờ)
 * @returns {Buffer}
 */
function taoGoi(kichBan, tuyChon = {}) {
  if (!kichBan || typeof kichBan !== "object" || Array.isArray(kichBan)) throw new TypeError("taoGoi: kịch bản phải là một object.");
  const kb = structuredClone(kichBan);
  const tep = {};
  const daCo = new Set(); // tên trong zip (không phân biệt hoa thường: Windows coi là một)
  dsMay(kb).forEach(({ may, i }) => {
    if (!may.tep || typeof may.tep !== "object" || Array.isArray(may.tep)) return;
    const id = idCuaMay(may, i);
    const thuMuc = i === 0 ? "tep" : RE_ID_MAY.test(id) ? `may-${id}` : null;
    if (!thuMuc) return;
    for (const [p, noiDung] of Object.entries(may.tep)) {
      const con = duongDanTrongGoi(p);
      const ten = con && `${thuMuc}/${con}`;
      if (!ten || typeof noiDung !== "string" || daCo.has(ten.toLowerCase())) continue;
      daCo.add(ten.toLowerCase());
      tep[ten] = Buffer.from(noiDung, "utf8");
      delete may.tep[p];
    }
    if (!Object.keys(may.tep).length) delete may.tep;
  });
  const vao = { "kich-ban.json": Buffer.from(`${JSON.stringify(kb, null, 2)}\n`, "utf8"), ...tep };
  const tc = { level: 6 };
  if (tuyChon?.mtime !== undefined) tc.mtime = tuyChon.mtime;
  return Buffer.from(zipSync(vao, tc));
}

// ---------------------------------------------------------------- tham số --mo-phong … (dùng chung cho .bat và argv)

const CO_CAN_GIA_TRI = new Set(["mo-phong", "thoi-gian", "toc-do", "ai", "gia-lap"]);
const boDau = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const chuanCheDo = (s) => ({ ao: "ao", thuc: "thuc" })[boDau(s).trim().toLowerCase()] || null;
const chuanAi = (s) => (AI_HOP_LE.includes(String(s).trim().toLowerCase()) ? String(s).trim().toLowerCase() : null);

// Giá trị rời (argv bị Chromium xếp cờ lên trước) có hợp với cờ này không.
const KHOP_KIEU = {
  "mo-phong": (x) => /\.(json|zip)$/i.test(x),
  "thoi-gian": (x) => !!chuanCheDo(x),
  "toc-do": (x) => /^\d+(\.\d+)?$/.test(x),
  ai: (x) => /^[a-z0-9-]+=/i.test(x),
  "gia-lap": (x) => !!chuanAi(x),
};

function ganCo(kq, co, giaTriGoc) {
  const giaTri = String(giaTriGoc).trim();
  if (co === "mo-phong") {
    if (!giaTri) kq.loi.push("--mo-phong thiếu đường dẫn file kịch bản.");
    else if (kq.duongDanKichBan) kq.canhBao.push(`Có nhiều --mo-phong — dùng cái đầu (${kq.duongDanKichBan}).`);
    else kq.duongDanKichBan = giaTri;
  } else if (co === "thoi-gian") {
    if (chuanCheDo(giaTri)) kq.tuyChon.cheDo = chuanCheDo(giaTri);
    else kq.loi.push(`--thoi-gian phải là "ao" hoặc "thuc" (đang là "${giaTri}").`);
  } else if (co === "toc-do") {
    const n = Number(giaTri);
    if (giaTri && Number.isFinite(n) && n >= 1 && n <= 100000) kq.tuyChon.tocDo = n;
    else kq.loi.push(`--toc-do phải là số từ 1 đến 100000 (đang là "${giaTri}").`);
  } else if (co === "ai") {
    for (const cap of giaTri.split(",").map((x) => x.trim()).filter(Boolean)) {
      const m = /^([^=\s]+)=(.*)$/.exec(cap);
      const id = m?.[1].toLowerCase();
      if (!m || !RE_ID.test(id) || !chuanAi(m[2])) {
        kq.loi.push(`--ai: "${cap}" phải có dạng <id nhân vật>=${AI_HOP_LE.join("|")} (ví dụ neon7=claude).`);
      } else {
        kq.tuyChon.ai = { ...kq.tuyChon.ai, [id]: chuanAi(m[2]) };
      }
    }
  } else if (co === "gia-lap") {
    if (chuanAi(giaTri)) kq.tuyChon.aiGiaLap = chuanAi(giaTri);
    else kq.loi.push(`--gia-lap phải là ${AI_LIET_KE} (đang là "${giaTri}").`);
  }
}

const laCo = (t) => String(t).startsWith("--");

// Đọc các cờ của app từ danh sách tham số. nghiemNgat (file .bat): báo cờ lạ, giá trị là từ ngay sau cờ.
// Không nghiêm ngặt (argv): bỏ qua cờ của Chromium/Electron; cờ mà từ ngay sau không đúng kiểu giá trị thì ghép
// với giá trị rời đúng kiểu ở sau — Chromium đưa mọi cờ lên trước, giá trị tách rời ra cuối ("--toc-do --chay a.json 60").
function docCo(thamSo, { nghiemNgat }) {
  const kq = { duongDanKichBan: null, tuyChon: {}, loi: [], canhBao: [] };
  const cho = []; // { co, sau: chỉ số của từ ngay sau cờ (-1 nếu không có) }
  const roi = []; // { s, i, dung }
  for (let i = 0; i < thamSo.length; i++) {
    const t = String(thamSo[i]);
    const m = /^--([a-z][a-z0-9_-]*)(?:=([\s\S]*))?$/i.exec(t);
    if (!m) {
      if (t !== "--") roi.push({ s: t, i, dung: false });
      continue;
    }
    const co = m[1].toLowerCase();
    if (co === "chay") {
      kq.tuyChon.chay = true;
    } else if (!CO_CAN_GIA_TRI.has(co)) {
      if (nghiemNgat) kq.canhBao.push(`Bỏ qua tham số lạ: ${t}`);
    } else if (m[2] !== undefined) {
      ganCo(kq, co, m[2]);
    } else {
      const sau = thamSo[i + 1] !== undefined && !laCo(thamSo[i + 1]) ? i + 1 : -1;
      if (sau >= 0 && (nghiemNgat || KHOP_KIEU[co](String(thamSo[sau])))) ganCo(kq, co, thamSo[++i]);
      else cho.push({ co, sau });
    }
  }
  for (const c of cho) {
    let j = roi.findIndex((r) => !r.dung && KHOP_KIEU[c.co](r.s));
    if (j < 0 && c.sau >= 0) j = roi.findIndex((r) => !r.dung && r.i === c.sau); // không có giá trị đúng kiểu: báo lỗi theo từ ngay sau cờ
    if (j < 0) {
      kq.loi.push(`--${c.co} thiếu giá trị.`);
      continue;
    }
    roi[j].dung = true;
    ganCo(kq, c.co, roi[j].s);
  }
  // Mở thẳng một file .kichban.json / .kichban.zip bằng app (không có --mo-phong).
  if (!kq.duongDanKichBan) kq.duongDanKichBan = roi.find((r) => !r.dung && /\.kichban\.(json|zip)$/i.test(r.s))?.s || null;
  return kq;
}

/**
 * Đọc tham số dòng lệnh của app (process.argv hoặc argv của sự kiện "second-instance"):
 * `--mo-phong "<file>" [--chay] [--thoi-gian ao|thuc] [--toc-do N] [--ai id=claude,…] [--gia-lap gpt]`.
 * Nhận cả dạng `--co=giá-trị`, argv bị Chromium xếp lại thứ tự (cờ trước, giá trị rời ở cuối — ghép theo kiểu giá trị),
 * và một đường dẫn .kichban.json/.zip đứng riêng (kể cả sau "--"). Bỏ qua mọi cờ khác.
 * @param {string[]} argv phần tử đầu là file chạy của app
 * @returns {{ok:boolean, loi:string[], canhBao:string[], duongDanKichBan:string|null,
 *   tuyChon:{chay?:boolean, cheDo?:"ao"|"thuc", tocDo?:number, ai?:Object<string,string>, aiGiaLap?:string}}}
 */
function phanTichThamSo(argv) {
  const ds = Array.isArray(argv) ? argv.slice(1).map((x) => String(x ?? "")) : [];
  const kq = docCo(ds, { nghiemNgat: false });
  return { ok: !kq.loi.length, loi: kq.loi, canhBao: kq.canhBao, duongDanKichBan: kq.duongDanKichBan, tuyChon: kq.tuyChon };
}

// ---------------------------------------------------------------- file .bat

const KHONG_PHAI_LENH_MO = new Set(["echo", "rem", "set", "title", "chcp", "pause", "exit", "goto", "cls", "cd", "chdir", "pushd", "popd", "for", "setlocal", "endlocal", "timeout"]);
const MO_KHOI = new Set(["if", "else", "for", "do"]); // sau các từ này, "(" mở một khối lệnh

// Nối dòng kết thúc bằng ^ (xuống dòng tiếp) với dòng sau.
function noiDongTiep(dong) {
  const kq = [];
  let cho = "";
  for (const d of dong) {
    if (d.endsWith("^") && !d.endsWith("^^")) cho += d.slice(0, -1);
    else {
      kq.push(cho + d);
      cho = "";
    }
  }
  if (cho) kq.push(cho);
  return kq;
}

// Mở rộng biến như cmd: %% → %, %~dp0 → dấu đánh dấu, %TEN% → giá trị đã `set` (chưa biết thì giữ nguyên).
// %CD% chưa `set` được coi như thư mục của .bat (bấm đúp file .bat thì thư mục hiện tại là thư mục đó).
// Dòng dài quá DONG_BAT_TOI_DA sau khi mở rộng → null (cmd cũng không chạy được): chặn .bat kiểu "set A=%A%%A%"
// lặp lại làm chuỗi dài gấp đôi mỗi dòng tới hết bộ nhớ.
function bungBien(dong, bien) {
  let dai = dong.length;
  const ra = dong.replace(/%%|%~dp0|%([^%\s]+)%/gi, (m, ten) => {
    if (dai > DONG_BAT_TOI_DA) return "";
    let v = m;
    if (m === "%%") v = "%";
    else if (m.toLowerCase() === "%~dp0") v = DP0;
    else if (bien.has(String(ten).toUpperCase())) v = bien.get(String(ten).toUpperCase());
    else if (String(ten).toUpperCase() === "CD") v = DP0;
    dai += v.length - m.length;
    return dai > DONG_BAT_TOI_DA ? "" : v;
  });
  return dai > DONG_BAT_TOI_DA ? null : ra;
}

// Tách một dòng (đã mở rộng biến) thành các lệnh { tu: [{ s, dauNhay }], tho } như cmd: ngoặc kép gom từ, ^ thoát ký tự,
// & && | || nối lệnh, chuyển hướng (> >> < 2>&1, bỏ cả đích), khối "( … )" sau if/else/for/do (khoi.sau giữ độ sâu qua
// các dòng). `tho`: chữ gốc của lệnh (để đọc lệnh set). dauNhay: từ bắt đầu bằng dấu ngoặc kép.
function tachLenh(dong, khoi) {
  const lenh = [];
  let tu = [];
  let dau = 0;
  let s = "";
  let co = false;
  let dauNhay = false;
  let trongNhay = false;
  let boDich = false;
  const xongTu = () => {
    if (co && !tu.length && !dauNhay) s = s.replace(/^@+/, "");
    if (co && !boDich && (s || dauNhay)) tu.push({ s, dauNhay });
    if (co) boDich = false;
    s = "";
    co = false;
    dauNhay = false;
  };
  const xongLenh = (cuoi, tiep) => {
    xongTu();
    boDich = false;
    if (tu.length) lenh.push({ tu, tho: dong.slice(dau, cuoi).trim() });
    tu = [];
    dau = tiep;
  };
  for (let i = 0; i < dong.length; i++) {
    const c = dong[i];
    if (trongNhay) {
      if (c === '"') trongNhay = false;
      else s += c;
    } else if (c === '"') {
      if (!co) dauNhay = true;
      trongNhay = true;
      co = true;
    } else if (c === "^" && i + 1 < dong.length) {
      s += dong[++i];
      co = true;
    } else if (c === " " || c === "\t") {
      xongTu();
    } else if (c === "&" || c === "|") {
      const cuoi = i;
      if (dong[i + 1] === c) i++;
      xongLenh(cuoi, i + 1);
    } else if (c === ">" || c === "<") {
      if (co && !dauNhay && /^\d$/.test(s)) co = false; // số hiệu luồng của "2>nul"
      xongTu();
      while (dong[i + 1] === ">") i++;
      if (dong[i + 1] === "&" && /\d/.test(dong[i + 2] ?? "")) i += 2; // 2>&1
      else boDich = true;
    } else if (c === "(" && !co && (!tu.length || (!tu[0].dauNhay && MO_KHOI.has(tu[0].s.toLowerCase())))) {
      xongLenh(i, i + 1);
      khoi.sau++;
    } else if (c === ")" && khoi.sau > 0) {
      xongLenh(i, i + 1);
      khoi.sau--;
    } else {
      s += c;
      co = true;
    }
  }
  xongLenh(dong.length, dong.length);
  return lenh;
}

// Lệnh `set TEN=giá trị` / `set "TEN=giá trị"` (không phải set /a, /p): ghi nhớ biến. Trả về true nếu là lệnh set.
// Dạng không ngoặc kép giữ nguyên giá trị như cmd (kể cả dấu ngoặc kép bên trong: set APP="C:\a b\x.exe").
function ganBien(lenh, bien) {
  if (lenh.tu[0].dauNhay || lenh.tu[0].s.toLowerCase() !== "set") return false;
  const gan = /^@*set\s+(?!\/)(?:"([^"=]+)=(.*)"|([^\s"=]+)=(.*))$/i.exec(lenh.tho);
  if (gan) {
    const ten = (gan[1] ?? gan[3]).trim().toUpperCase();
    const giaTri = gan[1] !== undefined ? gan[2] : gan[4].replace(/\^(.)/g, "$1");
    if (giaTri) bien.set(ten, giaTri);
    else bien.delete(ten);
  }
  return true;
}

// Trong các từ của một lệnh: chương trình được mở và tham số của nó (hiểu `start "tiêu đề" /d … prog`, `call prog`).
function timLenhMo(tu) {
  const k = tu.findIndex((t) => /^--mo-phong(=|$)/i.test(t.s));
  if (k < 0) return null;
  const dau = tu[0].dauNhay ? "" : tu[0].s.toLowerCase();
  if (KHONG_PHAI_LENH_MO.has(dau)) return null;
  let i = tu.findIndex((t, j) => j < k && !t.dauNhay && /^(start|call)$/i.test(t.s));
  if (i >= 0 && tu[i].s.toLowerCase() === "start") {
    i++;
    if (i < k - 1 && tu[i].dauNhay) i++; // tiêu đề cửa sổ
    while (i < k && !tu[i].dauNhay && tu[i].s.startsWith("/")) i += /^\/(d|node|affinity)$/i.test(tu[i].s) ? 2 : 1;
  } else if (i >= 0) i++;
  else i = dau === "if" ? k - 1 : 0;
  if (i >= k) return { chuongTrinh: null, thamSo: tu.slice(k).map((t) => t.s) };
  return { chuongTrinh: tu[i].s, thamSo: tu.slice(i + 1).map((t) => t.s) };
}

const laTuyetDoi = (s) => /^[a-z]:[\\/]/i.test(s) || /^[\\/]/.test(s);

// Đường dẫn đọc từ .bat → { p, tuongDoi }. "%~dp0x" hoặc đường dẫn tương đối → tính từ thư mục chứa .bat.
function giaiDuongDanBat(p, thuMucBat) {
  let s = String(p).trim();
  const coDp0 = s.startsWith(DP0);
  if (coDp0) s = s.slice(DP0.length);
  s = s.split(DP0).join("%~dp0");
  if (!coDp0 && laTuyetDoi(s)) return { p: s, tuongDoi: false };
  const rel = s.replace(/\\/g, "/").replace(/^\/+/, "");
  return { p: thuMucBat ? path.resolve(String(thuMucBat), rel) : rel, tuongDoi: true };
}

/**
 * Đọc file chạy nhanh .bat (chỉ ĐỌC chữ, không bao giờ chạy): tìm lệnh mở app có `--mo-phong`
 * (`start "" "<app>" …`, `call "<app>" …` hoặc gọi thẳng exe), hiểu %%, %~dp0, %CD%, biến đã `set`, dòng nối bằng ^,
 * lệnh nối bằng & / && / ||, chuyển hướng (>nul 2>&1) và khối `if … ( … ) else ( … )`.
 * @param {string|Buffer|Uint8Array} text nội dung file .bat (bytes: UTF-8, không phải UTF-8 thì đọc theo windows-1258)
 * @param {{thuMucBat?: string}} [tuyChon] thư mục chứa .bat — có thì đường dẫn tương đối được đổi thành tuyệt đối
 * @returns {{ok:boolean, loi:string[], canhBao:string[], duongDanApp:string|null, duongDanKichBan:string|null,
 *   tuongDoi:boolean, tuyChon:object}} `duongDanKichBan` của "%~dp0x.json" là "x.json" (tuongDoi=true) nếu không có thuMucBat.
 */
function phanTichBat(text, { thuMucBat } = {}) {
  const kq = { ok: false, loi: [], canhBao: [], duongDanApp: null, duongDanKichBan: null, tuongDoi: false, tuyChon: {} };
  let chu = "";
  if (typeof text === "string") chu = text;
  else if (text instanceof Uint8Array || text instanceof ArrayBuffer) chu = giaiMaUtf8(thanhU8(text)) ?? giaiMaCu(thanhU8(text));
  const bien = new Map();
  const khoi = { sau: 0 };
  let thay = null;
  for (const goc of noiDongTiep(chu.replace(/^\uFEFF/, "").split(/\r?\n/))) {
    const d = goc.trim().replace(/^@+/, "").trim();
    if (!d || /^rem(\s|$)/i.test(d) || d.startsWith(":")) continue;
    const dong = d.length > DONG_BAT_TOI_DA ? null : bungBien(d, bien);
    if (dong === null) {
      const bao = `B\u1ECF qua d\u00F2ng d\u00E0i h\u01A1n ${DONG_BAT_TOI_DA} k\u00FD t\u1EF1 (cmd c\u0169ng kh\u00F4ng ch\u1EA1y \u0111\u01B0\u1EE3c nh\u1EEFng d\u00F2ng n\u00E0y).`;
      if (!kq.canhBao.includes(bao)) kq.canhBao.push(bao);
      continue;
    }
    for (const lenh of tachLenh(dong, khoi)) {
      if (ganBien(lenh, bien)) continue;
      thay = timLenhMo(lenh.tu);
      if (thay) break;
    }
    if (thay) break;
  }
  if (thay) {
    const co = docCo(thay.thamSo, { nghiemNgat: true });
    kq.loi.push(...co.loi);
    kq.canhBao.push(...co.canhBao);
    kq.tuyChon = co.tuyChon;
    if (thay.chuongTrinh !== null) {
      const app = thay.chuongTrinh;
      kq.duongDanApp = thuMucBat && app.startsWith(DP0) ? giaiDuongDanBat(app, thuMucBat).p : app.split(DP0).join("%~dp0");
    }
    if (co.duongDanKichBan) {
      const g = giaiDuongDanBat(co.duongDanKichBan, thuMucBat);
      kq.duongDanKichBan = g.p;
      kq.tuongDoi = g.tuongDoi;
    }
  }
  if (!kq.duongDanKichBan && !kq.loi.length) kq.loi.push('Không tìm thấy dòng mở app có tham số --mo-phong "<file kịch bản>" trong file .bat.');
  kq.ok = !kq.loi.length && !!kq.duongDanKichBan;
  return kq;
}

// Ghi chuỗi vào .bat trong ngoặc kép: cấm " và ký tự điều khiển, nhân đôi % (cmd mở rộng % cả trong ngoặc).
function chuoiBat(s, ten) {
  const t = String(s ?? "");
  if (!t || t.includes('"') || coKyTuDieuKhien(t)) throw new Error(`taoBat: ${ten} không hợp lệ (trống, có dấu " hoặc ký tự điều khiển).`);
  return t.replace(/%/g, "%%");
}

// Tham số của chương trình trong ngoặc kép. Dấu \ ở cuối phải nhân đôi: theo luật tách tham số của Windows
// (CommandLineToArgvW), \" là dấu ngoặc kép thường chứ không phải dấu đóng.
const thamSoBat = (s, ten) => `"${chuoiBat(s, ten).replace(/\\+$/, (m) => m + m)}"`;

// Đường dẫn kịch bản ghi trong .bat: nằm trong thư mục chứa .bat (hoặc tương đối) → "%~dp0…".
function duongDanKichBanTrongBat(p, thuMucBat) {
  const w = path.win32;
  if (!laTuyetDoi(p)) return `%~dp0${chuoiBat(p.replace(/\//g, "\\").replace(/^(\.\\)+/, ""), "duongDanKichBan")}`;
  if (thuMucBat) {
    const rel = w.relative(w.resolve(String(thuMucBat)), w.resolve(p));
    if (rel && !rel.startsWith("..") && !w.isAbsolute(rel)) return `%~dp0${chuoiBat(rel, "duongDanKichBan")}`;
  }
  return chuoiBat(p, "duongDanKichBan");
}

const coGiaTri = (v) => v !== undefined && v !== null && v !== "";

function coTuTuyChon(tc) {
  const co = [];
  if (tc.chay) co.push("--chay");
  if (coGiaTri(tc.cheDo)) {
    if (!chuanCheDo(tc.cheDo)) throw new Error(`taoBat: cheDo phải là "ao" hoặc "thuc" (đang là "${tc.cheDo}").`);
    co.push(`--thoi-gian=${chuanCheDo(tc.cheDo)}`);
  }
  if (coGiaTri(tc.tocDo)) {
    const n = Number(tc.tocDo);
    if (!Number.isFinite(n) || n < 1 || n > 100000) throw new Error(`taoBat: tocDo phải từ 1 đến 100000 (đang là "${tc.tocDo}").`);
    co.push(`--toc-do=${n}`);
  }
  const ai = Object.entries(tc.ai && typeof tc.ai === "object" ? tc.ai : {}).filter(([, v]) => coGiaTri(v));
  for (const [id, v] of ai) {
    if (!RE_ID.test(id) || !chuanAi(v)) throw new Error(`taoBat: ai.${id} = "${v}" không hợp lệ (${AI_LIET_KE}).`);
  }
  if (ai.length) co.push(`--ai=${ai.map(([id, v]) => `${id}=${chuanAi(v)}`).join(",")}`);
  const giaLap = tc.aiGiaLap ?? tc.giaLap;
  if (coGiaTri(giaLap)) {
    if (!chuanAi(giaLap)) throw new Error(`taoBat: aiGiaLap phải là ${AI_LIET_KE} (đang là "${giaLap}").`);
    co.push(`--gia-lap=${chuanAi(giaLap)}`);
  }
  return co;
}

// Khi không biết app ở đâu: tìm "Ultraconnector.exe" (rồi tên cũ "Xom Tro AI.exe") cạnh .bat, ở thư mục cha, rồi ở nơi cài mặc định.
// Chữ trong .bat (rem, echo) cố ý không dấu: cmd cũ đọc lệch dòng sau những dòng UTF-8 nhiều byte.
const KHOI_TIM_APP = [
  'set "APP="',
  'for %%A in ("%~dp0Ultraconnector.exe" "%~dp0..\\Ultraconnector.exe" "%LOCALAPPDATA%\\Programs\\xom-tro-ai\\Ultraconnector.exe" "%~dp0Xom Tro AI.exe" "%~dp0..\\Xom Tro AI.exe" "%LOCALAPPDATA%\\Programs\\xom-tro-ai\\Xom Tro AI.exe") do if not defined APP if exist "%%~A" set "APP=%%~A"',
  "if not defined APP (",
  '  echo Khong tim thay "Ultraconnector.exe" canh file nay hoac o thu muc cha.',
  "  echo Hay chep file .bat vao thu muc co app, hoac mo no bang Notepad va sua dong start cho dung duong dan app.",
  "  pause",
  "  exit /b 1",
  ")",
];

/**
 * Tạo nội dung file chạy nhanh .bat (CRLF, `chcp 65001`, `start "" "<app>" --mo-phong="<kịch bản>" …`).
 * Kịch bản nằm trong thư mục chứa .bat (hoặc đường dẫn tương đối) → ghi "%~dp0…" để mang cả thư mục đi nơi khác vẫn chạy.
 * Giá trị cờ ghi dạng `--co=giá-trị` để Chromium không tách rời khi app đang mở sẵn. Tắt delayed expansion để dấu !
 * trong đường dẫn không bị nuốt. Lưu file dạng UTF-8 không BOM.
 * @param {object} p
 * @param {string} [p.duongDanApp] "…\Ultraconnector.exe"; bỏ trống → .bat tự tìm app cạnh nó / thư mục cha / nơi cài mặc định
 * @param {string[]} [p.thamSoApp] tham số đặt ngay sau exe (vd. thư mục mã nguồn khi chạy bằng electron.exe)
 * @param {string} p.duongDanKichBan file .json/.zip kịch bản (tuyệt đối, hoặc tương đối so với .bat)
 * @param {string} [p.thuMucBat] thư mục sẽ lưu .bat (hoặc truyền `duongDanBat`)
 * @param {string} [p.duongDanBat] đường dẫn file .bat sẽ lưu
 * @param {string} [p.ten] tên kịch bản, ghi vào dòng chú thích
 * @param {{chay?:boolean, cheDo?:string, tocDo?:number, ai?:Object<string,string>, aiGiaLap?:string, giaLap?:string}} [p.tuyChon]
 * @returns {string}
 * @throws {Error} khi đường dẫn/tùy chọn không hợp lệ (thông báo tiếng Việt)
 */
function taoBat({ duongDanApp, thamSoApp = [], duongDanKichBan, thuMucBat, duongDanBat, ten, tuyChon = {} } = {}) {
  if (!coGiaTri(duongDanKichBan)) throw new Error("taoBat: thiếu duongDanKichBan.");
  const thuMuc = thuMucBat || (duongDanBat ? path.win32.dirname(String(duongDanBat)) : "");
  const kichBan = duongDanKichBanTrongBat(String(duongDanKichBan), thuMuc);
  const app = coGiaTri(duongDanApp) ? `"${chuoiBat(duongDanApp, "duongDanApp")}"` : '"%APP%"';
  const them = (Array.isArray(thamSoApp) ? thamSoApp : []).map((t) => thamSoBat(t, "thamSoApp"));
  const co = [`--mo-phong=${`"${kichBan.replace(/\\+$/, (m) => m + m)}"`}`, ...coTuTuyChon(tuyChon || {})];
  // Chú thích `rem`: không dấu (xem KHOI_TIM_APP); cmd vẫn mở rộng % và nối dòng bằng ^ nên làm sạch cho chắc.
  const tenSach = [...boDau(String(ten || "").replace(/\s+/g, " "))]
    .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) < 127 && !"^<>|&".includes(c))
    .join("")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 100)
    .replace(/%/g, "%%");
  const dong = [
    "@echo off",
    "chcp 65001 >nul",
    tenSach ? `rem Chay nhanh mo phong "${tenSach}" trong Ultraconnector.` : "rem Chay nhanh mot mo phong trong Ultraconnector.",
    "rem File nay chi MO APP kem tham so; moi lenh trong mo phong deu la gia lap. Sua duoc bang Notepad.",
    "setlocal DisableDelayedExpansion",
    ...(coGiaTri(duongDanApp) ? [] : KHOI_TIM_APP),
    `start "" ${[app, ...them, ...co].join(" ")}`,
  ];
  return `${dong.join("\r\n")}\r\n`;
}

module.exports = { docGoi, taoGoi, taoBat, phanTichBat, phanTichThamSo, noiDungTep, GIOI_HAN };
