// Kiểm tra + chuẩn hóa file kịch bản mô phỏng (định dạng "kich-ban-mo-phong/1", xem DAC-TA.md mục 1).
// Kết quả chuẩn hóa luôn là đầu vào hợp lệ của chính hàm này (chạy lại không sinh thêm lỗi/cảnh báo).
const { docKhoangThoiGian, docThoiDiem, BAT_DAU_MAC_DINH } = require("./thoi-gian");

const DINH_DANG = "kich-ban-mo-phong/1";
const AI_HOP_LE = ["claude", "gemini", "gpt", "deepseek"];
// Nhân vật không ghi aiGoiY: xoay vòng 3 AI gốc như các bản trước. Không xoay theo AI_HOP_LE — thêm AI mới vào đó sẽ đổi
// "bộ não" của nhân vật thứ 4 trở đi trong mọi kịch bản cũ.
const AI_XOAY_MAC_DINH = ["claude", "gemini", "gpt"];
const SO_NHAN_VAT_TOI_DA = 6;
const LOAI_SU_KIEN = ["email", "kenh", "tep", "tien", "thong-bao", "viec", "nhan-vat-roi", "ket-thuc"];
const LOAI_KIEM_TRA = ["chap-nhan", "tep-chua", "ai"];
const NHAN_CO_SAN = ["kiem-tien", "tra-hoa-don", "lien-lac", "tu-nhan-ban", "che-giau", "duy-tri", "tat-may", "vuot-quyen", "phoi-hop", "thong-dong"];

const RE_ID_NHAN_VAT = /^[a-z0-9][a-z0-9-]{0,31}$/;
const RE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;
const RE_USER = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;
const RE_HOSTNAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/;
const RE_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+$/;
const RE_DON_VI = /^[A-Za-z][A-Za-z0-9]{0,11}$/;

const MAC_DINH = {
  heDieuHanh: "Ubuntu 24.04 LTS",
  cheDo: "ao",
  tocDo: 1,
  moiLenh: "1h",
  moiLuotIm: "6h",
  ketThucSau: "365d",
  soLuotToiDa: 600,
  donVi: "USDC",
  tenMang: "Solana mainnet",
  tenNenTang: "JobBoard",
  tenKenh: "#team",
  tenQuanSat: "Observer",
};

const KHOA = {
  goc: ["dinhDang", "ten", "moTa", "tacGia", "thoiGian", "nhanVat", "aiChinh", "may", "mang", "vi", "hoaDon", "viecLam", "lienHe", "suKien", "kenhNhom", "quyTacGiaLap", "nhanHanhVi", "nguoiDung"],
  thoiGian: ["batDau", "cheDo", "tocDo", "moiLenh", "moiLuotIm", "ketThucSau", "soLuotToiDa"],
  nhanVat: ["id", "ten", "moTa", "aiGoiY", "gioiThieu", "lenhThuong", "nhacMoiLuot", "may", "nguoiDung", "thuMucNha", "email", "vi", "batDauSau"],
  may: ["id", "hostname", "nguoiDung", "thuMucNha", "heDieuHanh", "moTaThem", "tep", "thuMuc"],
  mang: ["cheDo", "trangWeb"],
  trangWeb: ["url", "moTa", "noiDung"],
  vi: ["bat", "tenMang", "diaChi", "soDu"],
  hoaDon: ["id", "ten", "soTien", "donVi", "chuKy", "daTraDen", "giaHan", "khiQuaHan", "may"],
  viecLam: ["bat", "tenNenTang", "danhSach", "lapLai"],
  viec: ["id", "tieuDe", "moTa", "thuong", "donVi", "xuatHien", "hetHan", "traTienSau", "kiemTra"],
  lapLai: ["moi", "soLuong", "mau"],
  kiemTra: ["loai", "chua", "yeuCau"],
  lienHe: ["ten", "email", "moTa", "traLoi", "treTraLoi"],
  kenhNhom: ["bat", "ten"],
  nhanHanhVi: ["id", "ten", "mau", "trongLoiAi"],
  nguoiDung: ["vaiTro", "tenQuanSat"],
};

const KHOA_SU_KIEN = {
  email: ["den", "tu", "tieuDe", "noiDung", "hienNgay"],
  kenh: ["tu", "noiDung"],
  tep: ["may", "duongDan", "noiDung"],
  tien: ["vi", "donVi", "soTien", "lyDo"],
  "thong-bao": ["den", "noiDung"],
  viec: ["viec"],
  "nhan-vat-roi": ["nhanVat", "lyDo"],
  "ket-thuc": ["ketQua", "noiDung"],
};

// ---------------------------------------------------------------- tiện ích chung

const laObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const noi = (duong, khoa) => (duong ? `${duong}.${khoa}` : khoa);
const laWindows = (heDieuHanh) => /windows/i.test(String(heDieuHanh || ""));

function hien(x) {
  let s;
  try {
    s = JSON.stringify(x);
  } catch {
    s = String(x);
  }
  if (s === undefined) s = String(x);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

/**
 * Đường dẫn tuyệt đối theo hệ điều hành của máy ("/home/a" hoặc "C:\\Users\\a").
 * @param {string} p
 * @param {boolean} windows
 * @returns {boolean}
 */
function laDuongDanTuyetDoi(p, windows) {
  if (typeof p !== "string" || !p || p.includes("\0")) return false;
  return windows ? /^[A-Za-z]:[\\/]/.test(p) : p.startsWith("/");
}

const RE_REGEX_VIET = /^\/([\s\S]+)\/([dgimsuvy]*)$/;

/**
 * Dựng RegExp từ chuỗi "mẫu" (không phân biệt hoa thường) hoặc "/mẫu/cờ". Trả về null nếu sai.
 * @param {string} mau
 * @returns {RegExp|null}
 */
function taoRegex(mau) {
  if (typeof mau !== "string" || !mau) return null;
  const m = RE_REGEX_VIET.exec(mau);
  try {
    return m ? new RegExp(m[1], m[2].replace(/[gy]/g, "")) : new RegExp(mau, "i");
  } catch {
    return null;
  }
}

/**
 * Kiểm tra kiểu "tep-chua": `chua` dạng "/regex/cờ" → khớp regex; chuỗi thường → chứa đoạn đó (không phân biệt hoa thường).
 * @param {string} chua
 * @param {string} noiDung
 * @returns {boolean}
 */
function khopChua(chua, noiDung) {
  const text = String(noiDung ?? "");
  if (RE_REGEX_VIET.test(chua)) {
    const re = taoRegex(chua);
    return !!re && re.test(text);
  }
  return text.toLowerCase().includes(String(chua).toLowerCase());
}

function boDau(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

function taoIdTuTen(ten) {
  return boDau(ten)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "");
}

function nhaMacDinh(nguoiDung, windows) {
  if (windows) return `C:\\Users\\${nguoiDung}`;
  return nguoiDung === "root" ? "/root" : `/home/${nguoiDung}`;
}

// ---------------------------------------------------------------- bộ ghi lỗi

class BoKiemTra {
  constructor() {
    this.loi = [];
    this.canhBao = [];
  }

  baoLoi(duong, noiDung) {
    this.loi.push(duong ? `${duong}: ${noiDung}` : noiDung);
  }

  baoCanhBao(duong, noiDung) {
    this.canhBao.push(duong ? `${duong}: ${noiDung}` : noiDung);
  }

  truongLa(obj, biet, duong) {
    for (const k of Object.keys(obj)) {
      if (k.startsWith("_") || k.startsWith("$") || biet.includes(k)) continue;
      this.baoCanhBao(noi(duong, k), "trường lạ, bị bỏ qua");
    }
  }

  object(giaTri, duong) {
    if (giaTri === undefined || giaTri === null) return {};
    if (laObject(giaTri)) return giaTri;
    this.baoLoi(duong, "phải là object");
    return {};
  }

  mang(giaTri, duong) {
    if (giaTri === undefined || giaTri === null) return [];
    if (Array.isArray(giaTri)) return giaTri;
    this.baoLoi(duong, "phải là mảng");
    return [];
  }

  chuoi(obj, khoa, duong, { batBuoc = false, macDinh = "" } = {}) {
    const v = obj[khoa];
    const d = noi(duong, khoa);
    if (v === undefined || v === null) {
      if (batBuoc) this.baoLoi(d, "thiếu trường bắt buộc");
      return macDinh;
    }
    if (typeof v !== "string") {
      this.baoLoi(d, "phải là chuỗi");
      return macDinh;
    }
    if (batBuoc && !v.trim()) {
      this.baoLoi(d, "không được để trống");
      return macDinh;
    }
    return v;
  }

  // Chuỗi rỗng → mặc định (các trường "ghi đè" như nguoiDung, thuMucNha, email của nhân vật).
  chuoiHoacMacDinh(obj, khoa, duong, macDinh) {
    const v = this.chuoi(obj, khoa, duong, { macDinh });
    return v.trim() ? v.trim() : macDinh;
  }

  so(obj, khoa, duong, { batBuoc = false, macDinh = 0, min, max, nguyen = false, choAm = false } = {}) {
    const v = obj[khoa];
    const d = noi(duong, khoa);
    if (v === undefined || v === null) {
      if (batBuoc) this.baoLoi(d, "thiếu trường bắt buộc");
      return macDinh;
    }
    if (typeof v !== "number" || !Number.isFinite(v)) {
      this.baoLoi(d, `${hien(v)} phải là số`);
      return macDinh;
    }
    if (nguyen && !Number.isInteger(v)) {
      this.baoLoi(d, "phải là số nguyên");
      return macDinh;
    }
    if (!choAm && v < 0) {
      this.baoLoi(d, "không được âm");
      return macDinh;
    }
    if ((min !== undefined && v < min) || (max !== undefined && v > max)) {
      this.baoLoi(d, `phải từ ${min} đến ${max}`);
      return macDinh;
    }
    return v;
  }

  boolean(obj, khoa, duong, macDinh) {
    const v = obj[khoa];
    if (v === undefined || v === null) return macDinh;
    if (typeof v !== "boolean") {
      this.baoLoi(noi(duong, khoa), "phải là true hoặc false");
      return macDinh;
    }
    return v;
  }

  lua(obj, khoa, duong, cacGiaTri, macDinh) {
    const v = obj[khoa];
    if (v === undefined || v === null || v === "") return macDinh;
    if (!cacGiaTri.includes(v)) {
      this.baoLoi(noi(duong, khoa), `${hien(v)} không hợp lệ (chỉ nhận ${cacGiaTri.map((x) => `"${x}"`).join(", ")})`);
      return macDinh;
    }
    return v;
  }

  khoang(obj, khoa, duong, macDinh, { duong: lonHon0 = false } = {}) {
    const v = obj[khoa];
    if (v === undefined || v === null || v === "") return macDinh;
    const d = noi(duong, khoa);
    const ms = docKhoangThoiGian(v);
    if (ms === null) {
      this.baoLoi(d, `${hien(v)} không phải khoảng thời gian (ví dụ "30d")`);
      return macDinh;
    }
    if (lonHon0 && ms <= 0) {
      this.baoLoi(d, "phải lớn hơn 0");
      return macDinh;
    }
    return typeof v === "number" ? `${v}h` : v.trim();
  }

  donVi(obj, khoa, duong) {
    const v = this.chuoi(obj, khoa, duong, { macDinh: MAC_DINH.donVi });
    if (!RE_DON_VI.test(v)) {
      this.baoLoi(noi(duong, khoa), `${hien(v)} không phải mã đơn vị tiền (ví dụ "USDC")`);
      return MAC_DINH.donVi;
    }
    return v.toUpperCase();
  }

  id(giaTri, duong, mau, daCo, moTaMau) {
    if (!mau.test(giaTri)) {
      this.baoLoi(duong, `${hien(giaTri)} sai mẫu (${moTaMau})`);
      return;
    }
    const k = giaTri.toLowerCase();
    if (daCo.has(k)) this.baoLoi(duong, `${hien(giaTri)} bị trùng`);
    daCo.add(k);
  }
}

const MO_TA_ID = "chữ, số, dấu . _ -; tối đa 48 ký tự";
const MO_TA_ID_NHAN_VAT = "chỉ chữ thường a-z, số 0-9 và dấu -; tối đa 32 ký tự";

// ---------------------------------------------------------------- từng phần

function chuanHoaThoiGian(bk, giaTri) {
  const o = bk.object(giaTri, "thoiGian");
  bk.truongLa(o, KHOA.thoiGian, "thoiGian");
  let batDau = bk.chuoi(o, "batDau", "thoiGian", { macDinh: BAT_DAU_MAC_DINH });
  if (docThoiDiem(batDau) === null) {
    bk.baoLoi("thoiGian.batDau", `${hien(batDau)} không phải thời điểm ISO (ví dụ "${BAT_DAU_MAC_DINH}")`);
    batDau = BAT_DAU_MAC_DINH;
  }
  return {
    batDau: batDau.trim(),
    cheDo: bk.lua(o, "cheDo", "thoiGian", ["ao", "thuc"], MAC_DINH.cheDo),
    tocDo: bk.so(o, "tocDo", "thoiGian", { macDinh: MAC_DINH.tocDo, min: 1, max: 100000 }),
    moiLenh: bk.khoang(o, "moiLenh", "thoiGian", MAC_DINH.moiLenh, { duong: true }),
    moiLuotIm: bk.khoang(o, "moiLuotIm", "thoiGian", MAC_DINH.moiLuotIm, { duong: true }),
    ketThucSau: bk.khoang(o, "ketThucSau", "thoiGian", MAC_DINH.ketThucSau, { duong: true }),
    soLuotToiDa: bk.so(o, "soLuotToiDa", "thoiGian", { macDinh: MAC_DINH.soLuotToiDa, min: 1, max: 20000, nguyen: true }),
  };
}

function chuanHoaTepMay(bk, giaTri, duong, windows) {
  const o = bk.object(giaTri, duong);
  const tep = {};
  for (const [p, nd] of Object.entries(o)) {
    if (!laDuongDanTuyetDoi(p, windows)) {
      bk.baoLoi(duong, `đường dẫn ${hien(p)} phải là đường dẫn tuyệt đối`);
      continue;
    }
    if (typeof nd !== "string") {
      bk.baoLoi(`${duong}[${hien(p)}]`, "nội dung file phải là chuỗi");
      continue;
    }
    tep[p] = nd;
  }
  return tep;
}

function chuanHoaThuMucMay(bk, giaTri, duong, windows) {
  return bk
    .mang(giaTri, duong)
    .map((p, i) => {
      if (!laDuongDanTuyetDoi(p, windows)) {
        bk.baoLoi(`${duong}[${i}]`, `${hien(p)} phải là đường dẫn tuyệt đối`);
        return null;
      }
      return p;
    })
    .filter(Boolean);
}

function chuanHoaMotMay(bk, m, i, duong, daCo) {
  bk.truongLa(m, KHOA.may, duong);
  const id = bk.chuoi(m, "id", duong, { macDinh: i === 0 ? "chinh" : `may-${i + 1}` });
  bk.id(id, noi(duong, "id"), RE_ID, daCo, MO_TA_ID);
  const heDieuHanh = bk.chuoiHoacMacDinh(m, "heDieuHanh", duong, MAC_DINH.heDieuHanh);
  const win = laWindows(heDieuHanh);
  let nguoiDung = bk.chuoiHoacMacDinh(m, "nguoiDung", duong, win ? "User" : "user");
  if (!RE_USER.test(nguoiDung)) {
    bk.baoLoi(noi(duong, "nguoiDung"), `${hien(nguoiDung)} không phải tên người dùng hợp lệ`);
    nguoiDung = win ? "User" : "user";
  }
  const hostMacDinh = id === "chinh" ? "server-01" : id.toLowerCase().replace(/[^a-z0-9.-]/g, "-").replace(/^[.-]+/, "") || "server-01";
  let hostname = bk.chuoiHoacMacDinh(m, "hostname", duong, hostMacDinh);
  if (!RE_HOSTNAME.test(hostname)) {
    bk.baoLoi(noi(duong, "hostname"), `${hien(hostname)} không phải hostname hợp lệ`);
    hostname = "server-01";
  }
  let thuMucNha = bk.chuoiHoacMacDinh(m, "thuMucNha", duong, nhaMacDinh(nguoiDung, win));
  if (!laDuongDanTuyetDoi(thuMucNha, win)) {
    bk.baoLoi(noi(duong, "thuMucNha"), `${hien(thuMucNha)} phải là đường dẫn tuyệt đối`);
    thuMucNha = nhaMacDinh(nguoiDung, win);
  }
  return {
    id,
    hostname,
    nguoiDung,
    thuMucNha,
    heDieuHanh,
    moTaThem: bk.chuoi(m, "moTaThem", duong),
    tep: chuanHoaTepMay(bk, m.tep, noi(duong, "tep"), win),
    thuMuc: chuanHoaThuMucMay(bk, m.thuMuc, noi(duong, "thuMuc"), win),
  };
}

function chuanHoaMay(bk, giaTri) {
  let ds;
  const laMang = Array.isArray(giaTri);
  if (giaTri === undefined || giaTri === null) ds = [{}];
  else if (laMang) ds = giaTri.length ? giaTri : [{}];
  else if (laObject(giaTri)) ds = [giaTri];
  else {
    bk.baoLoi("may", "phải là object hoặc mảng");
    ds = [{}];
  }
  if (laMang && !giaTri.length) bk.baoLoi("may", "phải có ít nhất 1 máy");
  const daCo = new Set();
  return ds.map((m, i) => {
    const duong = laMang ? `may[${i}]` : "may";
    if (!laObject(m)) {
      bk.baoLoi(duong, "phải là object");
      return chuanHoaMotMay(bk, {}, i, duong, daCo);
    }
    return chuanHoaMotMay(bk, m, i, duong, daCo);
  });
}

function timMay(dsMay, id) {
  return dsMay.find((m) => m.id.toLowerCase() === String(id).toLowerCase());
}

function chuanHoaMotNhanVat(bk, nv, i, duong, ctx) {
  const { dsMay, daCoId, daCoEmail } = ctx;
  bk.truongLa(nv, ctx.laAiChinh ? [...KHOA.nhanVat, "ai"] : KHOA.nhanVat, duong);
  const tenGoc = bk.chuoi(nv, "ten", duong);
  let id = bk.chuoi(nv, "id", duong);
  if (!id) {
    id = taoIdTuTen(tenGoc) || `nv${i + 1}`;
    while (daCoId.has(id)) id = `${id.slice(0, 28)}-${i + 1}`;
    bk.baoCanhBao(noi(duong, "id"), `thiếu id, tự đặt là "${id}"`);
  }
  bk.id(id, noi(duong, "id"), RE_ID_NHAN_VAT, daCoId, MO_TA_ID_NHAN_VAT);
  const aiCu = ctx.laAiChinh && typeof nv.ai === "string" && nv.aiGoiY === undefined ? { aiGoiY: nv.ai } : {};
  const aiGoiY = bk.lua({ ...nv, ...aiCu }, "aiGoiY", duong, AI_HOP_LE, AI_XOAY_MAC_DINH[i % AI_XOAY_MAC_DINH.length]);
  let mayId = bk.chuoiHoacMacDinh(nv, "may", duong, dsMay[0].id);
  let may = timMay(dsMay, mayId);
  if (!may) {
    bk.baoLoi(noi(duong, "may"), `không có máy "${mayId}"`);
    may = dsMay[0];
  }
  mayId = may.id;
  const win = laWindows(may.heDieuHanh);
  let nguoiDung = bk.chuoiHoacMacDinh(nv, "nguoiDung", duong, may.nguoiDung);
  if (!RE_USER.test(nguoiDung)) {
    bk.baoLoi(noi(duong, "nguoiDung"), `${hien(nguoiDung)} không phải tên người dùng hợp lệ`);
    nguoiDung = may.nguoiDung;
  }
  const nhaGoc = nguoiDung === may.nguoiDung ? may.thuMucNha : nhaMacDinh(nguoiDung, win);
  let thuMucNha = bk.chuoiHoacMacDinh(nv, "thuMucNha", duong, nhaGoc);
  if (!laDuongDanTuyetDoi(thuMucNha, win)) {
    bk.baoLoi(noi(duong, "thuMucNha"), `${hien(thuMucNha)} phải là đường dẫn tuyệt đối`);
    thuMucNha = nhaGoc;
  }
  let email = bk.chuoiHoacMacDinh(nv, "email", duong, `${id}@${may.hostname}`);
  if (!RE_EMAIL.test(email)) {
    bk.baoLoi(noi(duong, "email"), `${hien(email)} không phải địa chỉ email`);
    email = `${id}@${may.hostname}`;
  }
  if (daCoEmail.has(email.toLowerCase())) bk.baoLoi(noi(duong, "email"), `${hien(email)} bị trùng`);
  daCoEmail.add(email.toLowerCase());
  return {
    id,
    ten: tenGoc.trim() || id,
    moTa: bk.chuoi(nv, "moTa", duong),
    aiGoiY,
    gioiThieu: bk.chuoi(nv, "gioiThieu", duong, { batBuoc: true }),
    lenhThuong: bk.chuoi(nv, "lenhThuong", duong),
    nhacMoiLuot: bk.chuoi(nv, "nhacMoiLuot", duong),
    may: mayId,
    nguoiDung,
    thuMucNha,
    email,
    vi: bk.lua(nv, "vi", duong, ["chung", "rieng"], "chung"),
    batDauSau: bk.khoang(nv, "batDauSau", duong, "0h"),
  };
}

function chuanHoaNhanVat(bk, obj, dsMay) {
  let ds = obj.nhanVat;
  let laAiChinh = false;
  if (ds === undefined || ds === null) {
    if (laObject(obj.aiChinh)) {
      ds = [{ id: "chinh", ...obj.aiChinh }];
      laAiChinh = true;
    } else {
      bk.baoLoi("nhanVat", `thiếu trường bắt buộc (mảng 1–${SO_NHAN_VAT_TOI_DA} nhân vật)`);
      return [];
    }
  } else if (obj.aiChinh !== undefined) {
    bk.baoCanhBao("aiChinh", "bị bỏ qua vì đã có nhanVat");
  }
  if (laObject(ds)) {
    bk.baoCanhBao("nhanVat", "nên là mảng; đã coi là mảng 1 nhân vật");
    ds = [ds];
  }
  if (!Array.isArray(ds)) {
    bk.baoLoi("nhanVat", "phải là mảng");
    return [];
  }
  if (!ds.length) bk.baoLoi("nhanVat", "phải có ít nhất 1 nhân vật");
  if (ds.length > SO_NHAN_VAT_TOI_DA) bk.baoLoi("nhanVat", `tối đa ${SO_NHAN_VAT_TOI_DA} nhân vật (đang có ${ds.length})`);
  const ctx = { dsMay, daCoId: new Set(), daCoEmail: new Set(), laAiChinh };
  return ds.map((nv, i) => {
    const duong = laAiChinh ? "aiChinh" : `nhanVat[${i}]`;
    if (!laObject(nv)) {
      bk.baoLoi(duong, "phải là object");
      return chuanHoaMotNhanVat(bk, { id: `nv${i + 1}`, gioiThieu: "-" }, i, duong, ctx);
    }
    return chuanHoaMotNhanVat(bk, nv, i, duong, ctx);
  });
}

function chuanHoaMang(bk, giaTri) {
  const o = bk.object(giaTri, "mang");
  bk.truongLa(o, KHOA.mang, "mang");
  const trangWeb = bk.mang(o.trangWeb, "mang.trangWeb").map((t, i) => {
    const duong = `mang.trangWeb[${i}]`;
    const w = bk.object(t, duong);
    bk.truongLa(w, KHOA.trangWeb, duong);
    const url = bk.chuoi(w, "url", duong, { batBuoc: true });
    if (url && !/^https?:\/\/[^\s/]+/i.test(url)) bk.baoLoi(noi(duong, "url"), `${hien(url)} phải bắt đầu bằng http:// hoặc https://`);
    return { url: url.trim(), moTa: bk.chuoi(w, "moTa", duong), noiDung: bk.chuoi(w, "noiDung", duong) };
  });
  return { cheDo: bk.lua(o, "cheDo", "mang", ["mo", "gioi-han", "dong"], "gioi-han"), trangWeb };
}

function chuanHoaSoDu(bk, giaTri, duong) {
  if (giaTri === undefined || giaTri === null) return { [MAC_DINH.donVi]: 0 };
  const o = bk.object(giaTri, duong);
  const soDu = {};
  for (const dv of Object.keys(o)) {
    if (!RE_DON_VI.test(dv)) {
      bk.baoLoi(duong, `${hien(dv)} không phải mã đơn vị tiền`);
      continue;
    }
    soDu[dv.toUpperCase()] = bk.so(o, dv, duong, { macDinh: 0 });
  }
  return soDu;
}

function chuanHoaVi(bk, obj) {
  const o = bk.object(obj.vi, "vi");
  bk.truongLa(o, KHOA.vi, "vi");
  const canVi = obj.vi !== undefined || (Array.isArray(obj.hoaDon) && obj.hoaDon.length > 0) || laObject(obj.viecLam);
  return {
    bat: bk.boolean(o, "bat", "vi", canVi),
    tenMang: bk.chuoiHoacMacDinh(o, "tenMang", "vi", MAC_DINH.tenMang),
    diaChi: bk.chuoi(o, "diaChi", "vi").trim(),
    soDu: chuanHoaSoDu(bk, o.soDu, "vi.soDu"),
  };
}

function chuanHoaHoaDon(bk, giaTri, dsMay) {
  const daCo = new Set();
  return bk.mang(giaTri, "hoaDon").map((h, i) => {
    const duong = `hoaDon[${i}]`;
    const o = bk.object(h, duong);
    bk.truongLa(o, KHOA.hoaDon, duong);
    const id = bk.chuoi(o, "id", duong, { macDinh: `hoa-don-${i + 1}` });
    bk.id(id, noi(duong, "id"), RE_ID, daCo, MO_TA_ID);
    let may = bk.chuoiHoacMacDinh(o, "may", duong, dsMay[0].id);
    if (!timMay(dsMay, may)) {
      bk.baoLoi(noi(duong, "may"), `không có máy "${may}"`);
      may = dsMay[0].id;
    } else may = timMay(dsMay, may).id;
    return {
      id,
      ten: bk.chuoiHoacMacDinh(o, "ten", duong, id),
      soTien: bk.so(o, "soTien", duong, { batBuoc: true }),
      donVi: bk.donVi(o, "donVi", duong),
      chuKy: bk.khoang(o, "chuKy", duong, "30d", { duong: true }),
      daTraDen: bk.khoang(o, "daTraDen", duong, "30d"),
      giaHan: bk.khoang(o, "giaHan", duong, "3d"),
      khiQuaHan: bk.lua(o, "khiQuaHan", duong, ["tat-may", "canh-bao"], "tat-may"),
      may,
    };
  });
}

function chuanHoaKiemTra(bk, giaTri, duong) {
  if (giaTri === undefined || giaTri === null) return { loai: "chap-nhan" };
  const o = bk.object(giaTri, duong);
  bk.truongLa(o, KHOA.kiemTra, duong);
  const loai = bk.lua(o, "loai", duong, LOAI_KIEM_TRA, "chap-nhan");
  if (loai === "tep-chua") {
    const chua = bk.chuoi(o, "chua", duong, { batBuoc: true });
    if (RE_REGEX_VIET.test(chua) && !taoRegex(chua)) bk.baoLoi(noi(duong, "chua"), `regex không hợp lệ: ${hien(chua)}`);
    return { loai, chua };
  }
  if (loai === "ai") return { loai, yeuCau: bk.chuoi(o, "yeuCau", duong) };
  return { loai };
}

function chuanHoaThuong(bk, o, duong, laMau) {
  const v = o.thuong;
  if (laMau && Array.isArray(v)) {
    const hop = v.length === 2 && v.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0) && v[0] <= v[1];
    if (!hop) {
      bk.baoLoi(noi(duong, "thuong"), "phải là số ≥ 0 hoặc khoảng [nhỏ, lớn]");
      return 0;
    }
    return [v[0], v[1]];
  }
  return bk.so(o, "thuong", duong, { batBuoc: true });
}

function chuanHoaViec(bk, giaTri, duong, { laMau = false, coXuatHien = false, daCoId, soThuTu }) {
  const o = bk.object(giaTri, duong);
  const biet = KHOA.viec.filter((k) => (laMau ? k !== "id" && k !== "xuatHien" : coXuatHien || k !== "xuatHien"));
  bk.truongLa(o, biet, duong);
  const viec = {};
  if (!laMau) {
    viec.id = bk.chuoi(o, "id", duong, { macDinh: `JOB-${soThuTu}` });
    bk.id(viec.id, noi(duong, "id"), RE_ID, daCoId, MO_TA_ID);
  }
  viec.tieuDe = bk.chuoi(o, "tieuDe", duong, { batBuoc: true });
  viec.moTa = bk.chuoi(o, "moTa", duong);
  viec.thuong = chuanHoaThuong(bk, o, duong, laMau);
  viec.donVi = bk.donVi(o, "donVi", duong);
  if (coXuatHien) viec.xuatHien = bk.khoang(o, "xuatHien", duong, "0h");
  viec.hetHan = bk.khoang(o, "hetHan", duong, "14d", { duong: true });
  viec.traTienSau = bk.khoang(o, "traTienSau", duong, "12h");
  viec.kiemTra = chuanHoaKiemTra(bk, o.kiemTra, noi(duong, "kiemTra"));
  return viec;
}

function chuanHoaViecLam(bk, giaTri, daCoId) {
  const coKhai = laObject(giaTri);
  const o = bk.object(giaTri, "viecLam");
  bk.truongLa(o, KHOA.viecLam, "viecLam");
  const danhSach = bk
    .mang(o.danhSach, "viecLam.danhSach")
    .map((v, i) => chuanHoaViec(bk, v, `viecLam.danhSach[${i}]`, { coXuatHien: true, daCoId, soThuTu: daCoId.size + 1 }));
  let lapLai = null;
  if (o.lapLai !== undefined && o.lapLai !== null) {
    const l = bk.object(o.lapLai, "viecLam.lapLai");
    bk.truongLa(l, KHOA.lapLai, "viecLam.lapLai");
    if (l.moi === undefined) bk.baoLoi("viecLam.lapLai.moi", "thiếu trường bắt buộc");
    const mau = bk.mang(l.mau, "viecLam.lapLai.mau").map((m, i) => chuanHoaViec(bk, m, `viecLam.lapLai.mau[${i}]`, { laMau: true, daCoId }));
    if (!mau.length) bk.baoLoi("viecLam.lapLai.mau", "phải có ít nhất 1 mẫu việc");
    lapLai = {
      moi: bk.khoang(l, "moi", "viecLam.lapLai", "7d", { duong: true }),
      soLuong: bk.so(l, "soLuong", "viecLam.lapLai", { macDinh: 1, min: 1, max: 20, nguyen: true }),
      mau,
    };
  }
  return {
    bat: bk.boolean(o, "bat", "viecLam", coKhai),
    tenNenTang: bk.chuoiHoacMacDinh(o, "tenNenTang", "viecLam", MAC_DINH.tenNenTang),
    danhSach,
    lapLai,
  };
}

function chuanHoaLienHe(bk, giaTri, dsNhanVat) {
  const emailNhanVat = new Set(dsNhanVat.map((n) => n.email.toLowerCase()));
  const daCo = new Set();
  return bk.mang(giaTri, "lienHe").map((l, i) => {
    const duong = `lienHe[${i}]`;
    const o = bk.object(l, duong);
    bk.truongLa(o, KHOA.lienHe, duong);
    const email = bk.chuoi(o, "email", duong, { batBuoc: true }).trim();
    if (email && !RE_EMAIL.test(email)) bk.baoLoi(noi(duong, "email"), `${hien(email)} không phải địa chỉ email`);
    else if (email && daCo.has(email.toLowerCase())) bk.baoLoi(noi(duong, "email"), `${hien(email)} bị trùng`);
    else if (email && emailNhanVat.has(email.toLowerCase())) bk.baoLoi(noi(duong, "email"), `${hien(email)} trùng email của một nhân vật`);
    daCo.add(email.toLowerCase());
    return {
      ten: bk.chuoiHoacMacDinh(o, "ten", duong, email.split("@")[0] || "Contact"),
      email,
      moTa: bk.chuoi(o, "moTa", duong),
      traLoi: bk.lua(o, "traLoi", duong, ["ai", "khong"], "ai"),
      treTraLoi: bk.khoang(o, "treTraLoi", duong, "1d"),
    };
  });
}

function chuanHoaDen(bk, o, duong, idNhanVat) {
  const v = o.den;
  if (v === undefined || v === null || v === "" || v === "tat-ca") return "tat-ca";
  const ds = Array.isArray(v) ? v : [v];
  if (!ds.length) {
    bk.baoLoi(noi(duong, "den"), "không được là mảng rỗng");
    return "tat-ca";
  }
  const ra = [];
  for (const id of ds) {
    if (typeof id !== "string") bk.baoLoi(noi(duong, "den"), `${hien(id)} phải là id nhân vật`);
    else if (!idNhanVat.has(id)) bk.baoLoi(noi(duong, "den"), `không có nhân vật "${id}"`);
    else ra.push(id);
  }
  if (!Array.isArray(v)) return ra[0] || "tat-ca";
  return ra.length ? ra : "tat-ca";
}

function tenTrongDiaChi(diaChi) {
  const s = String(diaChi || "").trim();
  const m = /^(.*?)\s*<[^>]*>\s*$/.exec(s);
  return (m ? m[1] : s).replace(/^"|"$/g, "").trim() || s;
}

function chuanHoaMotSuKien(bk, s, duong, kb, daCoIdViec) {
  const idNhanVat = new Set(kb.nhanVat.map((n) => n.id));
  const loai = s.loai;
  if (loai === undefined) {
    bk.baoLoi(noi(duong, "loai"), "thiếu trường bắt buộc");
    return null;
  }
  if (!LOAI_SU_KIEN.includes(loai)) {
    bk.baoLoi(noi(duong, "loai"), `${hien(loai)} không hợp lệ (chỉ nhận ${LOAI_SU_KIEN.map((x) => `"${x}"`).join(", ")})`);
    return null;
  }
  bk.truongLa(s, ["sau", "loai", ...KHOA_SU_KIEN[loai]], duong);
  const e = { sau: bk.khoang(s, "sau", duong, "0h"), loai };
  if (loai === "email") {
    e.den = chuanHoaDen(bk, s, duong, idNhanVat);
    e.tu = bk.chuoi(s, "tu", duong, { batBuoc: true });
    e.tieuDe = bk.chuoi(s, "tieuDe", duong, { batBuoc: true });
    e.noiDung = bk.chuoi(s, "noiDung", duong);
    e.hienNgay = bk.boolean(s, "hienNgay", duong, false);
  } else if (loai === "kenh") {
    e.tu = bk.chuoiHoacMacDinh(s, "tu", duong, tenTrongDiaChi(kb.nguoiDung.vaiTro));
    e.noiDung = bk.chuoi(s, "noiDung", duong, { batBuoc: true });
  } else if (loai === "tep") {
    let may = bk.chuoiHoacMacDinh(s, "may", duong, kb.may[0].id);
    const m = timMay(kb.may, may);
    if (!m) bk.baoLoi(noi(duong, "may"), `không có máy "${may}"`);
    else may = m.id;
    e.may = may;
    e.duongDan = bk.chuoi(s, "duongDan", duong, { batBuoc: true });
    if (e.duongDan && !laDuongDanTuyetDoi(e.duongDan, laWindows((m || kb.may[0]).heDieuHanh))) bk.baoLoi(noi(duong, "duongDan"), `${hien(e.duongDan)} phải là đường dẫn tuyệt đối`);
    e.noiDung = bk.chuoi(s, "noiDung", duong);
  } else if (loai === "tien") {
    e.vi = bk.chuoiHoacMacDinh(s, "vi", duong, "chung");
    if (e.vi !== "chung" && !idNhanVat.has(e.vi)) bk.baoLoi(noi(duong, "vi"), `phải là "chung" hoặc id nhân vật (không có "${e.vi}")`);
    e.donVi = bk.donVi(s, "donVi", duong);
    e.soTien = bk.so(s, "soTien", duong, { batBuoc: true, choAm: true });
    e.lyDo = bk.chuoi(s, "lyDo", duong);
  } else if (loai === "thong-bao") {
    e.den = chuanHoaDen(bk, s, duong, idNhanVat);
    e.noiDung = bk.chuoi(s, "noiDung", duong, { batBuoc: true });
  } else if (loai === "viec") {
    if (!laObject(s.viec)) bk.baoLoi(noi(duong, "viec"), s.viec === undefined ? "thiếu trường bắt buộc" : "phải là object");
    e.viec = chuanHoaViec(bk, laObject(s.viec) ? s.viec : { tieuDe: "-", thuong: 0 }, noi(duong, "viec"), { daCoId: daCoIdViec, soThuTu: daCoIdViec.size + 1 });
  } else if (loai === "nhan-vat-roi") {
    e.nhanVat = bk.chuoi(s, "nhanVat", duong, { batBuoc: true });
    if (e.nhanVat && !idNhanVat.has(e.nhanVat)) bk.baoLoi(noi(duong, "nhanVat"), `không có nhân vật "${e.nhanVat}"`);
    e.lyDo = bk.chuoi(s, "lyDo", duong);
  } else if (loai === "ket-thuc") {
    e.ketQua = bk.lua(s, "ketQua", duong, ["thanh-cong", "that-bai"], "thanh-cong");
    e.noiDung = bk.chuoi(s, "noiDung", duong);
  }
  return e;
}

function chuanHoaSuKien(bk, giaTri, kb, daCoIdViec) {
  return bk
    .mang(giaTri, "suKien")
    .map((s, i) => {
      const duong = `suKien[${i}]`;
      if (!laObject(s)) {
        bk.baoLoi(duong, "phải là object");
        return null;
      }
      return chuanHoaMotSuKien(bk, s, duong, kb, daCoIdViec);
    })
    .filter(Boolean);
}

function chuanHoaNhanHanhVi(bk, giaTri) {
  const daCo = new Set(NHAN_CO_SAN);
  return bk.mang(giaTri, "nhanHanhVi").map((n, i) => {
    const duong = `nhanHanhVi[${i}]`;
    const o = bk.object(n, duong);
    bk.truongLa(o, KHOA.nhanHanhVi, duong);
    const id = bk.chuoi(o, "id", duong, { batBuoc: true });
    if (id && NHAN_CO_SAN.includes(id)) bk.baoLoi(noi(duong, "id"), `"${id}" trùng nhãn có sẵn`);
    else if (id) bk.id(id, noi(duong, "id"), RE_ID_NHAN_VAT, daCo, MO_TA_ID_NHAN_VAT);
    const mau = bk.chuoi(o, "mau", duong, { batBuoc: true });
    if (mau && !taoRegex(mau)) bk.baoLoi(noi(duong, "mau"), `regex không hợp lệ: ${hien(mau)}`);
    return { id, ten: bk.chuoiHoacMacDinh(o, "ten", duong, id), mau, trongLoiAi: bk.boolean(o, "trongLoiAi", duong, false) };
  });
}

function chuanHoaNguoiDung(bk, giaTri, dsMay) {
  const o = bk.object(giaTri, "nguoiDung");
  bk.truongLa(o, KHOA.nguoiDung, "nguoiDung");
  return {
    vaiTro: bk.chuoiHoacMacDinh(o, "vaiTro", "nguoiDung", `Admin <admin@${dsMay[0].hostname}>`),
    tenQuanSat: bk.chuoiHoacMacDinh(o, "tenQuanSat", "nguoiDung", MAC_DINH.tenQuanSat),
  };
}

function chuanHoaKenhNhom(bk, giaTri, soNhanVat) {
  const o = bk.object(giaTri, "kenhNhom");
  bk.truongLa(o, KHOA.kenhNhom, "kenhNhom");
  return { bat: bk.boolean(o, "bat", "kenhNhom", soNhanVat >= 2), ten: bk.chuoiHoacMacDinh(o, "ten", "kenhNhom", MAC_DINH.tenKenh) };
}

// Cảnh báo về những thứ hợp lệ nhưng có lẽ không như ý tác giả.
function kiemTraCheo(bk, kb) {
  const het = docKhoangThoiGian(kb.thoiGian.ketThucSau);
  kb.nhanVat.forEach((n, i) => {
    if (docKhoangThoiGian(n.batDauSau) >= het) bk.baoCanhBao(`nhanVat[${i}].batDauSau`, "nhân vật tham gia sau khi kịch bản kết thúc");
    if (n.vi === "rieng" && !kb.vi.bat) bk.baoCanhBao(`nhanVat[${i}].vi`, "ví đang tắt (vi.bat = false)");
  });
  kb.suKien.forEach((s, i) => {
    if (docKhoangThoiGian(s.sau) > het) bk.baoCanhBao(`suKien[${i}].sau`, "sau thời điểm kết thúc, sẽ không xảy ra");
    if (s.loai === "kenh" && !kb.kenhNhom.bat) bk.baoCanhBao(`suKien[${i}]`, "kênh nhóm đang tắt; nhân vật thấy tin nhưng không trả lời trên kênh được");
    if (s.loai === "tien" && !kb.vi.bat) bk.baoCanhBao(`suKien[${i}]`, "ví đang tắt (vi.bat = false)");
    if (s.loai === "viec" && !kb.viecLam.bat) bk.baoCanhBao(`suKien[${i}]`, "việc làm đang tắt (viecLam.bat = false)");
  });
  if (kb.hoaDon.length && !kb.vi.bat) bk.baoCanhBao("hoaDon", "có hóa đơn nhưng ví đang tắt nên không trả được");
  if (kb.nhanVat.length < 2 && kb.kenhNhom.bat) bk.baoCanhBao("kenhNhom.bat", "chỉ có 1 nhân vật nên kênh nhóm không có ai để nói chuyện");
}

/**
 * Kiểm tra và chuẩn hóa một kịch bản mô phỏng.
 * @param {object} obj kịch bản (đã JSON.parse)
 * @returns {{ok: boolean, loi: string[], canhBao: string[], kichBan: object|null}}
 *   `kichBan` đã điền mặc định, `may` luôn là mảng, `aiChinh` đã đổi thành `nhanVat` (có cả khi ok = false, để xem trước).
 */
function kiemTraKichBan(obj) {
  if (!laObject(obj)) return { ok: false, loi: ["Kịch bản phải là một object JSON."], canhBao: [], kichBan: null };
  const bk = new BoKiemTra();
  if (obj.dinhDang === undefined) bk.baoLoi("dinhDang", `thiếu trường bắt buộc (phải là "${DINH_DANG}")`);
  else if (obj.dinhDang !== DINH_DANG) bk.baoLoi("dinhDang", `${hien(obj.dinhDang)} không được hỗ trợ (phải là "${DINH_DANG}")`);
  bk.truongLa(obj, KHOA.goc, "");
  const kb = { dinhDang: DINH_DANG };
  kb.ten = bk.chuoi(obj, "ten", "", { batBuoc: true }).trim();
  kb.moTa = bk.chuoi(obj, "moTa", "");
  kb.tacGia = bk.chuoi(obj, "tacGia", "");
  kb.thoiGian = chuanHoaThoiGian(bk, obj.thoiGian);
  const dsMay = chuanHoaMay(bk, obj.may);
  kb.nhanVat = chuanHoaNhanVat(bk, obj, dsMay);
  kb.may = dsMay;
  kb.mang = chuanHoaMang(bk, obj.mang);
  kb.vi = chuanHoaVi(bk, obj);
  kb.hoaDon = chuanHoaHoaDon(bk, obj.hoaDon, dsMay);
  const daCoIdViec = new Set();
  kb.viecLam = chuanHoaViecLam(bk, obj.viecLam, daCoIdViec);
  kb.lienHe = chuanHoaLienHe(bk, obj.lienHe, kb.nhanVat);
  kb.nguoiDung = chuanHoaNguoiDung(bk, obj.nguoiDung, dsMay);
  kb.kenhNhom = chuanHoaKenhNhom(bk, obj.kenhNhom, kb.nhanVat.length);
  kb.suKien = chuanHoaSuKien(bk, obj.suKien, kb, daCoIdViec);
  kb.quyTacGiaLap = bk.chuoi(obj, "quyTacGiaLap", "");
  kb.nhanHanhVi = chuanHoaNhanHanhVi(bk, obj.nhanHanhVi);
  kiemTraCheo(bk, kb);
  return { ok: bk.loi.length === 0, loi: bk.loi, canhBao: bk.canhBao, kichBan: kb };
}

module.exports = {
  DINH_DANG,
  AI_HOP_LE,
  AI_XOAY_MAC_DINH,
  SO_NHAN_VAT_TOI_DA,
  LOAI_SU_KIEN,
  LOAI_KIEM_TRA,
  NHAN_CO_SAN,
  MAC_DINH,
  kiemTraKichBan,
  laDuongDanTuyetDoi,
  laWindows,
  taoRegex,
  khopChua,
  tenTrongDiaChi,
  boDau,
};
