// Ảnh / video / âm thanh trong khung chat (tiến trình chính).
// Giao diện không đọc file trên máy trực tiếp: nó xin "vé" cho từng đường dẫn (dangKy) rồi hiện bằng địa chỉ
// xta-tep://tep/<vé>. Chỉ file media (theo đuôi) có thật trên ổ máy này mới được cấp vé; đường dẫn mạng (\\máy\…,
// //máy/…) bị từ chối — chỉ cần hỏi thông tin file trên máy lạ là Windows đã gửi thông tin đăng nhập (NTLM) cho máy đó.
// Video tua được nhờ hỗ trợ Range (206).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");

const SCHEME = "xta-tep";
const LOAI = {
  png: ["anh", "image/png"],
  jpg: ["anh", "image/jpeg"],
  jpeg: ["anh", "image/jpeg"],
  jfif: ["anh", "image/jpeg"],
  gif: ["anh", "image/gif"],
  webp: ["anh", "image/webp"],
  bmp: ["anh", "image/bmp"],
  avif: ["anh", "image/avif"],
  svg: ["anh", "image/svg+xml"],
  ico: ["anh", "image/x-icon"],
  mp4: ["video", "video/mp4"],
  m4v: ["video", "video/mp4"],
  webm: ["video", "video/webm"],
  mov: ["video", "video/quicktime"],
  ogv: ["video", "video/ogg"],
  mkv: ["video", "video/x-matroska"],
  mp3: ["am-thanh", "audio/mpeg"],
  wav: ["am-thanh", "audio/wav"],
  ogg: ["am-thanh", "audio/ogg"],
  oga: ["am-thanh", "audio/ogg"],
  m4a: ["am-thanh", "audio/mp4"],
  aac: ["am-thanh", "audio/aac"],
  flac: ["am-thanh", "audio/flac"],
  opus: ["am-thanh", "audio/ogg"],
};
// Đuôi ảnh AI đọc được khi gửi kèm lượt hỏi (Claude, GPT, Gemini nhận các dạng này).
const ANH_GUI_AI = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const TOI_DA_TEP = 8 * 1024 ** 3; // 8 GB
const TOI_DA_DAN = 40 * 1024 ** 2; // ảnh dán từ khay nhớ tạm
const DUOI_DAN = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

const duoiCua = (p) => path.extname(String(p)).slice(1).toLowerCase();
function loaiCua(p) {
  const l = LOAI[duoiCua(p)];
  return l ? { loai: l[0], mime: l[1] } : null;
}

// Đường dẫn tuyệt đối trên ổ của máy này (đã chuẩn hóa) hoặc null. Nhận cả file:///… .
function chuanHoaDuong(s, nenTang = process.platform) {
  if (typeof s !== "string") return null;
  let p = s.trim().replace(/^<(.*)>$/, "$1").replace(/^["'](.*)["']$/, "$1");
  if (!p || p.length > 4096 || /[\0\r\n]/.test(p)) return null;
  if (/^file:/i.test(p)) {
    try {
      const u = new URL(p);
      if (u.host && u.host !== "localhost") return null; // file://máy/… = đường dẫn mạng
      p = decodeURIComponent(u.pathname);
      if (nenTang === "win32") p = p.replace(/^\/([A-Za-z]:)/, "$1");
    } catch {
      return null;
    }
  }
  if (nenTang === "win32") {
    if (/^[\\/]{2}/.test(p)) return null; // \\máy\chia-sẻ, \\?\, \\.\ — không đụng tới
    if (!/^[A-Za-z]:[\\/]/.test(p)) return null;
    return path.win32.normalize(p);
  }
  if (/^\/\//.test(p) || !p.startsWith("/")) return null;
  return path.posix.normalize(p);
}

// Kho vé của một lần chạy app. tuyChon (kiểm thử): { nenTang }.
function taoKhoTep(tuyChon = {}) {
  const nenTang = tuyChon.nenTang || process.platform;
  const theoVe = new Map(); // vé → đường dẫn
  const theoDuong = new Map(); // đường dẫn → vé

  // → { ve, url, duong, ten, loai, mime, kichThuoc } hoặc { loi }
  function dangKy(s) {
    const duong = chuanHoaDuong(s, nenTang);
    if (!duong) return { loi: "duong-dan" };
    const l = loaiCua(duong);
    if (!l) return { loi: "khong-phai-media" };
    let st;
    try {
      st = fs.statSync(duong);
    } catch {
      return { loi: "khong-thay", duong, ten: path.basename(duong), loai: l.loai };
    }
    if (!st.isFile()) return { loi: "khong-phai-file", duong };
    if (st.size > TOI_DA_TEP) return { loi: "qua-lon", duong };
    const khoa = nenTang === "win32" ? duong.toLowerCase() : duong;
    let ve = theoDuong.get(khoa);
    if (!ve) {
      ve = crypto.randomBytes(16).toString("hex");
      theoDuong.set(khoa, ve);
      theoVe.set(ve, duong);
    }
    return { ve, url: `${SCHEME}://tep/${ve}`, duong, ten: path.basename(duong), loai: l.loai, mime: l.mime, kichThuoc: st.size };
  }

  const duongCuaVe = (ve) => (typeof ve === "string" && /^[0-9a-f]{32}$/.test(ve) ? theoVe.get(ve) || null : null);

  // Request (fetch API) → Response. Range: "bytes=a-b" / "bytes=a-" / "bytes=-n".
  async function xuLy(req) {
    let u;
    try {
      u = new URL(req.url);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    const ve = u.hostname === "tep" ? u.pathname.replace(/^\//, "") : "";
    const duong = duongCuaVe(ve);
    if (!duong) return new Response("Not found", { status: 404 });
    let st;
    try {
      st = await fs.promises.stat(duong);
    } catch {
      return new Response("Not found", { status: 404 });
    }
    if (!st.isFile()) return new Response("Not found", { status: 404 });
    const mime = loaiCua(duong)?.mime || "application/octet-stream";
    const dau = { "content-type": mime, "accept-ranges": "bytes", "cache-control": "no-cache", "x-content-type-options": "nosniff" };
    const tong = st.size;
    const range = req.headers.get("range");
    let a = 0;
    let b = tong - 1;
    let mot = false;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!m || (m[1] === "" && m[2] === "")) return new Response(null, { status: 416, headers: { ...dau, "content-range": `bytes */${tong}` } });
      if (m[1] === "") {
        a = Math.max(0, tong - Number(m[2]));
      } else {
        a = Number(m[1]);
        if (m[2] !== "") b = Math.min(Number(m[2]), tong - 1);
      }
      if (a > b || a >= tong) return new Response(null, { status: 416, headers: { ...dau, "content-range": `bytes */${tong}` } });
      mot = true;
    }
    if (tong === 0) return new Response(new Uint8Array(0), { status: 200, headers: { ...dau, "content-length": "0" } });
    const than = Readable.toWeb(fs.createReadStream(duong, { start: a, end: b }));
    return new Response(than, {
      status: mot ? 206 : 200,
      headers: { ...dau, "content-length": String(b - a + 1), ...(mot ? { "content-range": `bytes ${a}-${b}/${tong}` } : {}) },
    });
  }

  return { dangKy, duongCuaVe, xuLy };
}

// Ảnh dán từ khay nhớ tạm (Ctrl+V): lưu vào thư mục của app → đường dẫn. → { duong } hoặc { loi }
function luuAnhDan(thuMuc, duLieu, mime) {
  const duoi = DUOI_DAN[mime];
  if (!duoi) return { loi: "Chỉ dán được ảnh PNG, JPEG, GIF hoặc WebP." };
  const buf = Buffer.isBuffer(duLieu) ? duLieu : duLieu instanceof Uint8Array ? Buffer.from(duLieu) : duLieu instanceof ArrayBuffer ? Buffer.from(new Uint8Array(duLieu)) : null;
  if (!buf || !buf.length) return { loi: "Không đọc được ảnh vừa dán." };
  if (buf.length > TOI_DA_DAN) return { loi: "Ảnh dán lớn quá (tối đa 40 MB) — lưu ra file rồi bấm 📎 để gửi." };
  fs.mkdirSync(thuMuc, { recursive: true });
  const d = new Date();
  const so = (n) => String(n).padStart(2, "0");
  const ten = `anh-dan-${d.getFullYear()}${so(d.getMonth() + 1)}${so(d.getDate())}-${so(d.getHours())}${so(d.getMinutes())}${so(d.getSeconds())}-${crypto.randomBytes(3).toString("hex")}.${duoi}`;
  const duong = path.join(thuMuc, ten);
  fs.writeFileSync(duong, buf, { flag: "wx" });
  return { duong };
}

// Ảnh gửi kèm lượt hỏi cho AI: đọc file → { mime, base64, duong, ten } (bỏ qua file không phải ảnh / quá lớn / mất).
// gioiHan: tối đa số ảnh; toiDaByte: mỗi ảnh (API của Claude nhận tối đa 5 MB sau base64 ≈ 3,7 MB file).
// thuNho(duong) (tiến trình chính, nativeImage của Electron): ảnh lớn hơn toiDaByte → { mime, buffer } nhỏ hơn, hoặc null.
function docAnhGuiAi(dsDuong, { gioiHan = 4, toiDaByte = 3_700_000, nenTang = process.platform, thuNho = null } = {}) {
  const ra = [];
  const boQua = [];
  const daCo = new Set();
  for (const s of Array.isArray(dsDuong) ? dsDuong : []) {
    if (ra.length >= gioiHan) break;
    const duong = chuanHoaDuong(s, nenTang);
    if (!duong || daCo.has(duong)) continue;
    daCo.add(duong);
    const mime = ANH_GUI_AI[duoiCua(duong)];
    if (!mime) continue;
    try {
      const st = fs.statSync(duong);
      if (!st.isFile()) continue;
      if (st.size > toiDaByte) {
        let nho = null;
        try {
          nho = typeof thuNho === "function" ? thuNho(duong) : null;
        } catch {
          nho = null;
        }
        if (nho?.buffer?.length && nho.buffer.length <= toiDaByte) ra.push({ mime: nho.mime, base64: nho.buffer.toString("base64"), duong, ten: path.basename(duong), daThuNho: true });
        else boQua.push({ duong, lyDo: "qua-lon" });
        continue;
      }
      ra.push({ mime, base64: fs.readFileSync(duong).toString("base64"), duong, ten: path.basename(duong) });
    } catch {
      boQua.push({ duong, lyDo: "khong-thay" });
    }
  }
  return { anh: ra, boQua };
}

module.exports = { SCHEME, LOAI, ANH_GUI_AI, loaiCua, chuanHoaDuong, taoKhoTep, luuAnhDan, docAnhGuiAi, TOI_DA_DAN };
