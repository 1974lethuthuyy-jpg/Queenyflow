// Gói kịch bản của chế độ Mô phỏng: đọc/ghi .kichban.json và .kichban.zip, tạo/đọc file chạy nhanh .bat,
// đọc tham số dòng lệnh của app.
// AN TOÀN: mọi file người dùng đưa vào chỉ là DỮ LIỆU. Module này không chạy tiến trình, không mở mạng, không ghi đĩa:
// zip chỉ được giải nén trong bộ nhớ (có giới hạn), .bat chỉ được đọc chữ để tìm tham số — không bao giờ được chạy.
const path = require("node:path");
const { unzipSync, zipSync } = require("fflate");

/** Giới hạn khi đọc gói (byte / số file). */
const GIOI_HAN = Object.freeze({
  tepKichBan: 5 * 1024 * 1024, // file kịch bản .json
  tepVanBan: 1024 * 1024, // file văn bản lớn hơn → "<binary: …>"
  tongGiaiNen: 50 * 1024 * 1024, // tổng dung lượng giải nén của gói
  soTep: 2000, // số file trong gói
});
const SO_MUC_TOI_DA = 5000; // kể cả thư mục và file rác: chặn zip dị dạng làm vòng lặp quá dài
const SO_CANH_BAO_MOI_LOAI = 8;
const AI_HOP_LE = ["claude", "gemini", "gpt"];
const RE_ID = /^[a-z0-9-]+$/; // id nhân vật
const RE_ID_MAY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/; // id máy (như mo-phong/kich-ban.js) — dùng được làm tên thư mục
const RE_TEN_KICH_BAN = /^(kich-ban\.json|.+\.kichban\.json)$/i;
const RE_RAC = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)|(^|\/)\._[^/]*$/i;
const DP0 = "\u0001DP0\u0001"; // đánh dấu %~dp0 (thư mục chứa file .bat) trong lúc phân tích

class LoiGoi extends Error {}

const boGiaiMa = new TextDecoder("utf-8", { fatal: true }); // tự bỏ BOM đầu file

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

const coKyTuDieuKhien = (s) => [...String(s)].some((c) => c.charCodeAt(0) < 32);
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

// Bytes → object kịch bản. Trả về { obj } hoặc { loi }.
function docJson(u8, ten) {
  if (u8.length > GIOI_HAN.tepKichBan) return { loi: `${ten}: file lớn hơn ${mb(GIOI_HAN.tepKichBan)}.` };
  if ((u8[0] === 0xff && u8[1] === 0xfe) || (u8[0] === 0xfe && u8[1] === 0xff)) {
    return { loi: `${ten}: file đang lưu dạng UTF-16. Hãy lưu lại dạng UTF-8 (Notepad: File → Save As → Encoding: UTF-8).` };
  }
  const text = giaiMaUtf8(u8);
  if (text === null) return { loi: `${ten}: file không phải văn bản UTF-8.` };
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

// Đường dẫn trong máy ảo → đường dẫn tương đối trong gói (ngược của duongDanAo); null nếu không tuyệt đối/không an toàn.
function duongDanTrongGoi(p) {
  const s = String(p);
  const win = /^([a-z]):[\\/]/i.exec(s);
  let doan;
  if (win) doan = [win[1].toUpperCase(), ...s.slice(3).split(/[\\/]/)];
  else if (s.startsWith("/")) doan = s.slice(1).split("/");
  else return null;
  doan = doan.filter((x) => x && x !== ".");
  if (!doan.length || doan.includes("..") || coKyTuDieuKhien(s)) return null;
  return doan.join("/");
}

// ---------------------------------------------------------------- đọc zip

// Lượt 1: liệt kê các mục (không giải nén gì).
function lietKeZip(u8) {
  const ds = [];
  unzipSync(u8, {
    filter(f) {
      if (ds.length >= SO_MUC_TOI_DA) throw new LoiGoi(`Gói có quá nhiều mục (hơn ${SO_MUC_TOI_DA}).`);
      ds.push({ goc: f.name, coThat: f.compression === 0 ? f.size : f.originalSize, kieuNen: f.compression });
      return false;
    },
  });
  return ds;
}

// Tên trong zip → { doan, thuMuc } hoặc { loi }. Không chấp nhận "..", đường dẫn tuyệt đối, ký tự điều khiển.
function chuanHoaTenMuc(ten) {
  const s = String(ten).replace(/\\/g, "/");
  if (coKyTuDieuKhien(s)) return { loi: "tên có ký tự điều khiển" };
  if (s.startsWith("/") || /^[a-z]:/i.test(s)) return { loi: "đường dẫn tuyệt đối" };
  const doan = s.split("/").filter((x) => x && x !== ".");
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

// Mục trong gói thuộc phần nào: tep/ (máy đầu), may-<id>/, nhan-vat/<id>.md, hoặc không dùng.
function phanLoaiMuc(m) {
  const dau = m.doan[0];
  if (/^tep$/i.test(dau)) return { loai: "may", may: null, con: m.doan.slice(1) };
  const mm = /^may-(.+)$/i.exec(dau);
  if (mm) return { loai: "may", may: mm[1], con: m.doan.slice(1) };
  const mn = /^(.+)\.(md|txt)$/i.exec(m.doan[1] || "");
  if (/^nhan-vat$/i.test(dau) && m.doan.length === 2 && !m.thuMuc && mn) return { loai: "nhan-vat", id: mn[1] };
  return { loai: "khac" };
}

function ganGioiThieu(obj, id, text) {
  if (Array.isArray(obj.nhanVat)) {
    const nv = obj.nhanVat.find((n) => n && n.id === id);
    if (nv) nv.gioiThieu = text;
    return !!nv;
  }
  if (obj.aiChinh && typeof obj.aiChinh === "object" && (obj.aiChinh.id || "chinh") === id) {
    obj.aiChinh.gioiThieu = text;
    return true;
  }
  return false;
}

// Ghi một file/thư mục của gói vào máy ảo trong kịch bản gốc. Trả về true nếu đã ghi file.
function ganVaoMay(obj, muc, noiDung, cb) {
  const may = muc.phan.may === null ? mayDauTien(obj) : timMay(obj, muc.phan.may);
  if (!may) {
    const thieu = muc.phan.may === null ? "kịch bản không có máy nào" : `kịch bản không có máy id "${muc.phan.may}"`;
    cb.them("máy không tồn tại", `${muc.goc}: ${thieu} — bỏ qua.`);
    return false;
  }
  if (laMayWindows(may) && !/^[a-z]$/i.test(muc.phan.con[0])) {
    cb.them("ổ đĩa Windows", `${muc.goc}: máy Windows cần thư mục ổ đĩa ở đầu (ví dụ .../C/Users/...) — bỏ qua.`);
    return false;
  }
  const p = duongDanAo(muc.phan.con, may);
  if (muc.thuMuc) {
    if (may.thuMuc === undefined) may.thuMuc = [];
    if (Array.isArray(may.thuMuc) && !may.thuMuc.includes(p)) may.thuMuc.push(p);
    return false;
  }
  if (may.tep === undefined) may.tep = {};
  if (!may.tep || typeof may.tep !== "object" || Array.isArray(may.tep)) {
    cb.them("tep sai kiểu", `${muc.goc}: "tep" của máy không phải object — không thêm được file từ gói.`);
    return false;
  }
  if (Object.hasOwn(may.tep, p) && may.tep[p] !== noiDung) {
    cb.them("ghi đè", `${muc.goc}: thay nội dung "${p}" khai báo trong file kịch bản bằng file trong gói.`);
  }
  may.tep[p] = noiDung;
  return true;
}

// Đọc gói .zip → { obj, soTep, loi: [], canhBao: [] } (obj chưa qua bộ kiểm tra).
function docZip(u8) {
  const cb = boCanhBao();
  const that = (loi) => ({ loi: [loi], canhBao: cb.ketThuc(), soTep: 0 });
  let muc;
  try {
    muc = lietKeZip(u8);
  } catch (e) {
    return that(e instanceof LoiGoi ? e.message : "File zip bị hỏng hoặc không phải zip.");
  }

  let ds = [];
  for (const m of muc) {
    if (RE_RAC.test(String(m.goc).replace(/\\/g, "/"))) continue;
    const t = chuanHoaTenMuc(m.goc);
    if (t.loi) cb.them("đường dẫn độc", `Bỏ "${m.goc}" (${t.loi}).`);
    else if (t.doan.length) ds.push({ ...m, ...t });
  }
  if (!ds.length) return that("Gói zip trống.");

  const goc = timGoc(ds);
  if (goc.boc) {
    cb.them("thư mục bọc", `Gói có thư mục bọc ngoài "${goc.boc}/" — đã dùng thư mục đó làm gốc.`);
    for (const m of ds) m.doan = m.doan.slice(1); // sửa tại chỗ: goc.kichBan vẫn trỏ đúng mục
    ds = ds.filter((m) => m.doan.length);
  }
  const soFile = ds.filter((m) => !m.thuMuc).length;
  if (soFile > GIOI_HAN.soTep) return that(`Gói có ${soFile} file, vượt giới hạn ${GIOI_HAN.soTep} file.`);
  const tong = ds.reduce((s, m) => s + (m.thuMuc ? 0 : m.coThat), 0);
  if (tong > GIOI_HAN.tongGiaiNen) return that(`Gói giải nén ra ${mb(tong)}, vượt giới hạn ${mb(GIOI_HAN.tongGiaiNen)}.`);
  if (!goc.kichBan.length) return that("Gói không có file kịch bản ở gốc (kich-ban.json hoặc <tên>.kichban.json).");
  if (goc.kichBan.length > 1) {
    return that(`Gói có ${goc.kichBan.length} file kịch bản ở gốc (${goc.kichBan.map((m) => m.goc).join(", ")}) — chỉ được một.`);
  }
  const fileKichBan = goc.kichBan[0];
  if (fileKichBan.coThat > GIOI_HAN.tepKichBan) return that(`${fileKichBan.goc}: file lớn hơn ${mb(GIOI_HAN.tepKichBan)}.`);
  if (fileKichBan.kieuNen !== 0 && fileKichBan.kieuNen !== 8) {
    return that(`${fileKichBan.goc}: nén bằng kiểu không hỗ trợ — hãy nén zip thông thường (Deflate).`);
  }

  // Lượt 2: chỉ giải nén những file cần, mỗi file đã biết trước cỡ (fflate cấp đúng cỡ khai báo).
  const khac = [];
  const canGiaiNen = new Set([fileKichBan.goc]);
  for (const m of ds) {
    if (m === fileKichBan) continue;
    m.phan = phanLoaiMuc(m);
    if (m.phan.loai === "khac") {
      if (!m.thuMuc) khac.push(m.goc);
      continue;
    }
    if (m.phan.loai === "may" && !m.phan.con.length) continue;
    const kieuNenDuoc = m.kieuNen === 0 || m.kieuNen === 8;
    if (!m.thuMuc && !kieuNenDuoc) cb.them("kiểu nén", `${m.goc}: nén bằng kiểu không hỗ trợ — đưa vào máy ảo dạng <binary>.`);
    m.docDuoc = !m.thuMuc && m.coThat <= GIOI_HAN.tepVanBan && kieuNenDuoc;
    if (m.docDuoc) canGiaiNen.add(m.goc);
  }
  let duLieu;
  try {
    duLieu = unzipSync(u8, { filter: (f) => canGiaiNen.has(f.name) && (f.compression === 0 || f.compression === 8) });
  } catch {
    return that("File zip bị hỏng: không giải nén được.");
  }

  const doc = docJson(duLieu[fileKichBan.goc] || new Uint8Array(0), fileKichBan.goc);
  if (doc.loi) return that(doc.loi);
  const obj = doc.obj;

  let soTep = 0;
  for (const m of ds) {
    if (!m.phan || m.phan.loai === "khac" || (m.phan.loai === "may" && !m.phan.con.length)) continue;
    const bytes = m.docDuoc ? duLieu[m.goc] : null;
    if (m.phan.loai === "nhan-vat") {
      const text = bytes ? noiDungTep(bytes, m.goc) : null;
      if (text === null || text.startsWith("<binary: ")) cb.them("nhân vật", `${m.goc}: không phải văn bản UTF-8 ≤ 1 MB — bỏ qua.`);
      else if (!ganGioiThieu(obj, m.phan.id, text.replace(/\r\n/g, "\n").trimEnd())) {
        cb.them("nhân vật", `${m.goc}: kịch bản không có nhân vật id "${m.phan.id}" — bỏ qua.`);
      }
      continue;
    }
    const noiDung = m.thuMuc ? null : bytes ? noiDungTep(bytes, m.goc) : moTaNhiPhan(tenNgan(m.goc), m.coThat);
    if (ganVaoMay(obj, m, noiDung, cb)) soTep++;
  }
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
    const bat = phanTichBat(giaiMaUtf8(u8) ?? Buffer.from(u8).toString("latin1"));
    const goiY = bat.duongDanKichBan ? ` Nó trỏ tới: ${bat.duongDanKichBan}` : "";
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
 * (UTF-8, thụt 2 dấu cách). Không đổi object đầu vào. Đọc lại bằng docGoi cho ra cùng các file.
 * @param {object} kichBan kịch bản (đã chuẩn hóa hoặc nguyên gốc)
 * @param {{mtime?: Date|string|number}} [tuyChon] thời điểm ghi trong zip (mặc định: bây giờ)
 * @returns {Buffer}
 */
function taoGoi(kichBan, tuyChon = {}) {
  if (!kichBan || typeof kichBan !== "object" || Array.isArray(kichBan)) throw new TypeError("taoGoi: kịch bản phải là một object.");
  const kb = structuredClone(kichBan);
  const tep = {};
  dsMay(kb).forEach(({ may, i }) => {
    if (!may.tep || typeof may.tep !== "object" || Array.isArray(may.tep)) return;
    const id = idCuaMay(may, i);
    const thuMuc = i === 0 ? "tep" : RE_ID_MAY.test(id) ? `may-${id}` : null;
    if (!thuMuc) return;
    for (const [p, noiDung] of Object.entries(may.tep)) {
      const con = duongDanTrongGoi(p);
      const ten = con && `${thuMuc}/${con}`;
      if (!ten || typeof noiDung !== "string" || tep[ten]) continue;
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
        kq.loi.push(`--ai: "${cap}" phải có dạng <id nhân vật>=claude|gemini|gpt (ví dụ neon7=claude).`);
      } else {
        kq.tuyChon.ai = { ...kq.tuyChon.ai, [id]: chuanAi(m[2]) };
      }
    }
  } else if (co === "gia-lap") {
    if (chuanAi(giaTri)) kq.tuyChon.aiGiaLap = chuanAi(giaTri);
    else kq.loi.push(`--gia-lap phải là claude, gemini hoặc gpt (đang là "${giaTri}").`);
  }
}

// Đọc các cờ của app từ danh sách tham số. nghiemNgat: báo cờ lạ (file .bat); argv thì bỏ qua cờ của Chromium.
function docCo(thamSo, { nghiemNgat }) {
  const kq = { duongDanKichBan: null, tuyChon: {}, loi: [], canhBao: [] };
  const thieu = [];
  const roi = [];
  for (let i = 0; i < thamSo.length; i++) {
    const t = String(thamSo[i]);
    const m = /^--([a-z][a-z-]*)(?:=([\s\S]*))?$/i.exec(t);
    if (!m) {
      roi.push(t);
      continue;
    }
    const co = m[1].toLowerCase();
    if (co === "chay") {
      kq.tuyChon.chay = true;
    } else if (!CO_CAN_GIA_TRI.has(co)) {
      if (nghiemNgat) kq.canhBao.push(`Bỏ qua tham số lạ: ${t}`);
    } else if (m[2] !== undefined) {
      ganCo(kq, co, m[2]);
    } else if (thamSo[i + 1] !== undefined && !String(thamSo[i + 1]).startsWith("--")) {
      ganCo(kq, co, thamSo[++i]);
    } else {
      thieu.push(co);
    }
  }
  // Chromium đưa mọi cờ lên trước, giá trị tách rời ra sau ("--toc-do --chay 60"): ghép lại theo kiểu giá trị.
  for (const co of thieu) {
    const j = roi.findIndex(KHOP_KIEU[co]);
    if (j >= 0) ganCo(kq, co, roi.splice(j, 1)[0]);
    else kq.loi.push(`--${co} thiếu giá trị.`);
  }
  // Mở thẳng một file .kichban.json / .kichban.zip bằng app (không có --mo-phong).
  if (!kq.duongDanKichBan) kq.duongDanKichBan = roi.find((x) => /\.kichban\.(json|zip)$/i.test(x)) || null;
  return kq;
}

/**
 * Đọc tham số dòng lệnh của app (process.argv hoặc argv của sự kiện "second-instance"):
 * `--mo-phong "<file>" [--chay] [--thoi-gian ao|thuc] [--toc-do N] [--ai id=claude,…] [--gia-lap gpt]`.
 * Nhận cả dạng `--co=giá-trị`, argv bị Chromium xếp lại thứ tự, và một đường dẫn .kichban.json/.zip đứng riêng.
 * Bỏ qua mọi cờ khác.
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
function bungBien(dong, bien) {
  return dong.replace(/%%|%~dp0|%([^%\s]+)%/gi, (m, ten) => {
    if (m === "%%") return "%";
    if (m.toLowerCase() === "%~dp0") return DP0;
    return bien.get(String(ten).toUpperCase()) || m;
  });
}

// Tách một dòng lệnh cmd thành các từ (ngoặc kép gom từ, ^ thoát ký tự; dừng ở & | < > ngoài ngoặc).
function tachTu(dong) {
  const ds = [];
  let s = "";
  let coNhay = false;
  let co = false;
  let trongNhay = false;
  const xong = () => {
    if (co) ds.push({ s, coNhay });
    s = "";
    coNhay = false;
    co = false;
  };
  for (let i = 0; i < dong.length; i++) {
    const c = dong[i];
    if (trongNhay) {
      if (c === '"') trongNhay = false;
      else s += c;
    } else if (c === '"') {
      trongNhay = true;
      coNhay = true;
      co = true;
    } else if (c === "^" && i + 1 < dong.length) {
      s += dong[++i];
      co = true;
    } else if (c === " " || c === "\t") {
      xong();
    } else if ("&|<>".includes(c)) {
      break;
    } else {
      s += c;
      co = true;
    }
  }
  xong();
  return ds;
}

// Trong các từ của một dòng: chương trình được mở và tham số của nó (hiểu `start "tiêu đề" /d … prog`, `call prog`).
function timLenhMo(tu) {
  const k = tu.findIndex((t) => /^--mo-phong(=|$)/i.test(t.s));
  if (k < 0) return null;
  const dau = tu[0].coNhay ? "" : tu[0].s.toLowerCase();
  if (KHONG_PHAI_LENH_MO.has(dau)) return null;
  let i = tu.findIndex((t, j) => j < k && !t.coNhay && /^(start|call)$/i.test(t.s));
  if (i >= 0 && tu[i].s.toLowerCase() === "start") {
    i++;
    if (i < k - 1 && tu[i].coNhay) i++; // tiêu đề cửa sổ
    while (i < k && !tu[i].coNhay && tu[i].s.startsWith("/")) i += /^\/(d|node|affinity)$/i.test(tu[i].s) ? 2 : 1;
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
 * Đọc file chạy nhanh .bat (chỉ ĐỌC chữ, không bao giờ chạy): tìm dòng mở app có `--mo-phong`
 * (`start "" "<app>" …`, `call "<app>" …` hoặc gọi thẳng exe), hiểu %%, %~dp0, biến đã `set`, dòng nối bằng ^.
 * @param {string|Buffer} text nội dung file .bat
 * @param {{thuMucBat?: string}} [tuyChon] thư mục chứa .bat — có thì đường dẫn tương đối được đổi thành tuyệt đối
 * @returns {{ok:boolean, loi:string[], canhBao:string[], duongDanApp:string|null, duongDanKichBan:string|null,
 *   tuongDoi:boolean, tuyChon:object}} `duongDanKichBan` của "%~dp0x.json" là "x.json" (tuongDoi=true) nếu không có thuMucBat.
 */
function phanTichBat(text, { thuMucBat } = {}) {
  const kq = { ok: false, loi: [], canhBao: [], duongDanApp: null, duongDanKichBan: null, tuongDoi: false, tuyChon: {} };
  let chu = "";
  if (typeof text === "string") chu = text;
  else if (text instanceof Uint8Array || text instanceof ArrayBuffer) chu = giaiMaUtf8(thanhU8(text)) ?? Buffer.from(thanhU8(text)).toString("latin1");
  const bien = new Map();
  for (const goc of noiDongTiep(chu.replace(/^\uFEFF/, "").split(/\r?\n/))) {
    const d = goc.trim().replace(/^@+/, "").trim();
    if (!d || /^rem(\s|$)/i.test(d) || d.startsWith(":")) continue;
    const dong = bungBien(d, bien);
    const gan = /^set\s+(?!\/)(?:"([^"=]+)=(.*)"|([^\s"=]+)=(.*))$/i.exec(dong);
    if (gan) {
      const ten = (gan[1] ?? gan[3]).trim().toUpperCase();
      const giaTri = gan[1] !== undefined ? gan[2] : gan[4];
      if (giaTri) bien.set(ten, giaTri);
      else bien.delete(ten);
      continue;
    }
    const lenh = timLenhMo(tachTu(dong));
    if (!lenh) continue;
    const co = docCo(lenh.thamSo, { nghiemNgat: true });
    kq.loi.push(...co.loi);
    kq.canhBao.push(...co.canhBao);
    kq.tuyChon = co.tuyChon;
    if (lenh.chuongTrinh !== null) {
      const app = lenh.chuongTrinh;
      kq.duongDanApp = thuMucBat && app.startsWith(DP0) ? giaiDuongDanBat(app, thuMucBat).p : app.split(DP0).join("%~dp0");
    }
    if (co.duongDanKichBan) {
      const g = giaiDuongDanBat(co.duongDanKichBan, thuMucBat);
      kq.duongDanKichBan = g.p;
      kq.tuongDoi = g.tuongDoi;
    }
    break;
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
    if (!RE_ID.test(id) || !chuanAi(v)) throw new Error(`taoBat: ai.${id} = "${v}" không hợp lệ (claude, gemini hoặc gpt).`);
  }
  if (ai.length) co.push(`--ai=${ai.map(([id, v]) => `${id}=${chuanAi(v)}`).join(",")}`);
  const giaLap = tc.aiGiaLap ?? tc.giaLap;
  if (coGiaTri(giaLap)) {
    if (!chuanAi(giaLap)) throw new Error(`taoBat: aiGiaLap phải là claude, gemini hoặc gpt (đang là "${giaLap}").`);
    co.push(`--gia-lap=${chuanAi(giaLap)}`);
  }
  return co;
}

// Khi không biết app ở đâu: tìm "Phong chat AI.exe" cạnh .bat, ở thư mục cha, rồi ở nơi cài mặc định.
// Chữ trong .bat (rem, echo) cố ý không dấu: cmd cũ đọc lệch dòng sau những dòng UTF-8 nhiều byte.
const KHOI_TIM_APP = [
  'set "APP="',
  'for %%A in ("%~dp0Phong chat AI.exe" "%~dp0..\\Phong chat AI.exe" "%LOCALAPPDATA%\\Programs\\Phong chat AI\\Phong chat AI.exe") do if not defined APP if exist "%%~A" set "APP=%%~A"',
  "if not defined APP (",
  '  echo Khong tim thay "Phong chat AI.exe" canh file nay hoac o thu muc cha.',
  "  echo Hay chep file .bat vao thu muc co app, hoac mo no bang Notepad va sua dong start cho dung duong dan app.",
  "  pause",
  "  exit /b 1",
  ")",
];

/**
 * Tạo nội dung file chạy nhanh .bat (CRLF, `chcp 65001`, `start "" "<app>" --mo-phong="<kịch bản>" …`).
 * Kịch bản nằm trong thư mục chứa .bat (hoặc đường dẫn tương đối) → ghi "%~dp0…" để mang cả thư mục đi nơi khác vẫn chạy.
 * Giá trị cờ ghi dạng `--co=giá-trị` để Chromium không tách rời khi app đang mở sẵn. Lưu file dạng UTF-8 không BOM.
 * @param {object} p
 * @param {string} [p.duongDanApp] "…\Phong chat AI.exe"; bỏ trống → .bat tự tìm app cạnh nó / thư mục cha / nơi cài mặc định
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
  const them = (Array.isArray(thamSoApp) ? thamSoApp : []).map((t) => `"${chuoiBat(t, "thamSoApp")}"`);
  const co = [`--mo-phong="${kichBan}"`, ...coTuTuyChon(tuyChon || {})];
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
    tenSach ? `rem Chay nhanh mo phong "${tenSach}" trong Phong chat AI.` : "rem Chay nhanh mot mo phong trong Phong chat AI.",
    "rem File nay chi MO APP kem tham so; moi lenh trong mo phong deu la gia lap. Sua duoc bang Notepad.",
    ...(coGiaTri(duongDanApp) ? [] : KHOI_TIM_APP),
    `start "" ${[app, ...them, ...co].join(" ")}`,
  ];
  return `${dong.join("\r\n")}\r\n`;
}

module.exports = { docGoi, taoGoi, taoBat, phanTichBat, phanTichThamSo, noiDungTep, GIOI_HAN };
