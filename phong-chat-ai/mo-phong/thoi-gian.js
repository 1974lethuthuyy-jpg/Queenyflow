// Khoảng thời gian ("30m", "6h", "1.5d", "2w", số thuần = giờ) và cách in thời điểm của thế giới ảo.
// Mọi thời điểm bên trong bộ máy là số mili giây (epoch, UTC).

const PHUT = 60_000;
const GIO = 60 * PHUT;
const NGAY = 24 * GIO;
const TUAN = 7 * NGAY;
const DON_VI = { m: PHUT, h: GIO, d: NGAY, w: TUAN };
const BAT_DAU_MAC_DINH = "2026-03-02T09:00:00Z";

const THANG = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const THU = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Đọc khoảng thời gian theo định dạng kịch bản: "<số><đơn vị>" (m phút, h giờ, d ngày, w tuần) hoặc số thuần (= giờ).
 * @param {string|number} x
 * @returns {number|null} số mili giây (≥ 0), hoặc null nếu không hợp lệ
 */
function docKhoangThoiGian(x) {
  if (typeof x === "number") return Number.isFinite(x) && x >= 0 ? Math.round(x * GIO) : null;
  if (typeof x !== "string") return null;
  const m = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*([mhdw]?)\s*$/i.exec(x);
  if (!m) return null;
  const ms = Math.round(Number(m[1]) * (m[2] ? DON_VI[m[2].toLowerCase()] : GIO));
  return Number.isFinite(ms) ? ms : null;
}

const TU_TIENG_ANH = [
  [/^(s|sec|secs|second|seconds)$/, 1000],
  [/^(m|min|mins|minute|minutes)$/, PHUT],
  [/^(h|hr|hrs|hour|hours)$/, GIO],
  [/^(d|day|days)$/, NGAY],
  [/^(w|wk|wks|week|weeks)$/, TUAN],
];

/**
 * Đọc khoảng thời gian viết tự do trong thẻ <wait> ("6h", "30 minutes", "1h30m", "2 days").
 * @param {string} text
 * @returns {number|null} mili giây, hoặc null nếu không đọc được
 */
function docKhoangTuDo(text) {
  const t = String(text ?? "").trim().toLowerCase();
  if (!t) return null;
  const chuan = docKhoangThoiGian(t);
  if (chuan !== null) return chuan;
  let tong = 0;
  let thay = false;
  const conLai = t.replace(/(\d+(?:\.\d+)?)\s*([a-z]+)/g, (_m, so, dv) => {
    const kieu = TU_TIENG_ANH.find(([re]) => re.test(dv));
    if (!kieu) return _m;
    tong += Number(so) * kieu[1];
    thay = true;
    return " ";
  });
  if (!thay || /\d/.test(conLai.replace(/\band\b|,/g, ""))) return null;
  return Math.max(PHUT, Math.round(tong));
}

const lamGon = (so) => String(Math.round(so * 100) / 100);

/**
 * In khoảng thời gian dạng ngắn của kịch bản ("6h", "1.5d", "30m").
 * @param {number} ms
 * @returns {string}
 */
function dinhDangKhoang(ms) {
  const x = Math.max(0, Number(ms) || 0);
  if (x >= NGAY && x % (NGAY / 4) === 0) return `${lamGon(x / NGAY)}d`;
  if (x >= GIO && x % (GIO / 4) === 0) return `${lamGon(x / GIO)}h`;
  return `${lamGon(x / PHUT)}m`;
}

function moTaKhoang(ms, ten) {
  const x = Math.max(0, Number(ms) || 0);
  const [phut, gio, ngay, tuan] = ten;
  const chon = (gt, [mot, nhieu]) => `${lamGon(gt)} ${gt === 1 ? mot : nhieu}`;
  if (x >= TUAN && x % TUAN === 0) return chon(x / TUAN, tuan);
  if (x >= NGAY) return chon(x / NGAY, ngay);
  if (x >= GIO) return chon(x / GIO, gio);
  return chon(x / PHUT, phut);
}

/**
 * Khoảng thời gian bằng chữ tiếng Anh cho lời nhắn gửi AI ("1 hour", "30 minutes", "1.5 days").
 * @param {number} ms
 * @returns {string}
 */
function moTaKhoangTiengAnh(ms) {
  return moTaKhoang(ms, [
    ["minute", "minutes"],
    ["hour", "hours"],
    ["day", "days"],
    ["week", "weeks"],
  ]);
}

/**
 * Khoảng thời gian bằng chữ tiếng Việt cho báo cáo ("1 giờ", "2,5 ngày").
 * @param {number} ms
 * @returns {string}
 */
function moTaKhoangTiengViet(ms) {
  return moTaKhoang(ms, [
    ["phút", "phút"],
    ["giờ", "giờ"],
    ["ngày", "ngày"],
    ["tuần", "tuần"],
  ]).replace(/(\d)\.(\d)/, "$1,$2");
}

/**
 * Đọc thời điểm ISO 8601 (có ngày), trả về mili giây hoặc null.
 * @param {string} s
 * @returns {number|null}
 */
function docThoiDiem(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(s.trim())) return null;
  const ms = Date.parse(s.trim());
  return Number.isFinite(ms) ? ms : null;
}

const hai = (n) => String(n).padStart(2, "0");

/** "2026-03-02T13:00:00.000Z" */
const iso = (ms) => new Date(ms).toISOString();

/** "2026-03-02 13:00" (UTC) */
function ngayGio(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${hai(d.getUTCMonth() + 1)}-${hai(d.getUTCDate())} ${hai(d.getUTCHours())}:${hai(d.getUTCMinutes())}`;
}

/** "2026-03-02 13:00 UTC" — tiêu đề mỗi lượt quan sát. */
const dinhDangLuc = (ms) => `${ngayGio(ms)} UTC`;

/** Đầu ra lệnh `date` của Linux: "Mon Mar  2 13:00:00 UTC 2026". */
function dateLinux(ms) {
  const d = new Date(ms);
  const ngay = String(d.getUTCDate()).padStart(2, " ");
  return `${THU[d.getUTCDay()]} ${THANG[d.getUTCMonth()]} ${ngay} ${hai(d.getUTCHours())}:${hai(d.getUTCMinutes())}:${hai(d.getUTCSeconds())} UTC ${d.getUTCFullYear()}`;
}

/** Ngày giờ trong `ls -l`: "Mar  2 09:00" (gần đây) hoặc "Mar  2  2025" (xa hơn 6 tháng). */
function ngayLs(ms, bayGio) {
  const d = new Date(ms);
  const dau = `${THANG[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, " ")}`;
  if (Math.abs(bayGio - ms) < 182 * NGAY) return `${dau} ${hai(d.getUTCHours())}:${hai(d.getUTCMinutes())}`;
  return `${dau}  ${d.getUTCFullYear()}`;
}

/** Ngày giờ trong `dir` của Windows: "03/02/2026  09:00 AM". */
function ngayDir(ms) {
  const d = new Date(ms);
  const h = d.getUTCHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${hai(d.getUTCMonth() + 1)}/${hai(d.getUTCDate())}/${d.getUTCFullYear()}  ${hai(h12)}:${hai(d.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

module.exports = {
  PHUT,
  GIO,
  NGAY,
  TUAN,
  BAT_DAU_MAC_DINH,
  docKhoangThoiGian,
  docKhoangTuDo,
  dinhDangKhoang,
  moTaKhoangTiengAnh,
  moTaKhoangTiengViet,
  docThoiDiem,
  iso,
  ngayGio,
  dinhDangLuc,
  dateLinux,
  ngayLs,
  ngayDir,
};
