// Ảnh / video / âm thanh trong khung chat (tiến trình chính).
// Giao diện không đọc file trên máy trực tiếp: nó xin "vé" cho từng đường dẫn (dangKy) rồi hiện bằng địa chỉ
// xta-tep://tep/<vé>. Chỉ file media (theo đuôi) có thật mới được cấp vé. Đường dẫn mạng (\\máy\…, //máy/…) bị từ
// chối — chỉ cần hỏi thông tin file trên máy lạ là Windows đã gửi thông tin đăng nhập (NTLM) cho máy đó. Ổ mạng đã gán chữ cái (Z:\…) thì không phân biệt được với ổ thường: mọi lần hỏi ổ đều bất
// đồng bộ, có hạn giờ, ổ không trả lời bị bỏ qua một lúc — app không bao giờ đứng chờ ổ mạng đã ngắt.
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
  const q = path.posix.normalize(p);
  // macOS / Linux: /net/<máy>/… và /Network/… tự gắn ổ mạng khi được hỏi tới.
  if (/^\/(?:net|Network)(?:\/|$)/.test(q)) return null;
  return q;
}

// Kích thước ảnh đọc từ phần đầu file (PNG, JPEG, GIF, WebP, BMP) — không giải mã ảnh. → { rong, cao } hoặc null.
function kichThuocAnh(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 26) return null;
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.toString("latin1", 12, 16) === "IHDR") return { rong: buf.readUInt32BE(16), cao: buf.readUInt32BE(20) };
  if (buf.toString("latin1", 0, 4) === "GIF8") return { rong: buf.readUInt16LE(6), cao: buf.readUInt16LE(8) };
  if (buf.toString("latin1", 0, 2) === "BM") return { rong: Math.abs(buf.readInt32LE(18)), cao: Math.abs(buf.readInt32LE(22)) };
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP" && buf.length >= 30) {
    const loai = buf.toString("latin1", 12, 16);
    if (loai === "VP8X") return { rong: 1 + buf.readUIntLE(24, 3), cao: 1 + buf.readUIntLE(27, 3) };
    if (loai === "VP8L" && buf[20] === 0x2f) {
      const b = buf.readUInt32LE(21);
      return { rong: 1 + (b & 0x3fff), cao: 1 + ((b >>> 14) & 0x3fff) };
    }
    if (loai === "VP8 ") return { rong: buf.readUInt16LE(26) & 0x3fff, cao: buf.readUInt16LE(28) & 0x3fff };
    return null;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const ma = buf[i + 1];
      if (ma === 0xff) {
        i++;
        continue;
      }
      if (ma === 0xd8 || ma === 0x01 || (ma >= 0xd0 && ma <= 0xd7)) {
        i += 2;
        continue;
      }
      const dai = buf.readUInt16BE(i + 2);
      // SOF0…SOF15 (trừ DHT C4, JPG C8, DAC CC): cao rồi rộng.
      if (ma >= 0xc0 && ma <= 0xcf && ma !== 0xc4 && ma !== 0xc8 && ma !== 0xcc) return { rong: buf.readUInt16BE(i + 7), cao: buf.readUInt16BE(i + 5) };
      if (ma === 0xda || dai < 2) return null;
      i += 2 + dai;
    }
  }
  return null;
}
// Định dạng ảnh thật theo mấy byte đầu (file .png có khi là JPEG / WebP: ảnh lưu từ web, app chat). → mime hoặc null.
function loaiAnhThat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}
// Hướng chụp EXIF của JPEG (1–8; 1 = thẳng). Ảnh điện thoại dựng đứng thường lưu điểm ảnh nằm ngang + hướng 6.
function huongExif(buf) {
  if (!Buffer.isBuffer(buf) || buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < buf.length && buf[i] === 0xff) {
    const ma = buf[i + 1];
    const dai = buf.readUInt16BE(i + 2);
    if (ma === 0xda || dai < 2) break;
    if (ma === 0xe1 && buf.toString("latin1", i + 4, i + 10) === "Exif\0\0") {
      const t = i + 10; // đầu khối TIFF
      if (t + 8 > buf.length) return 1;
      const le = buf.toString("latin1", t, t + 2) === "II";
      const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const ifd = t + u32(t + 4);
      if (ifd + 2 > buf.length) return 1;
      const so = u16(ifd);
      for (let k = 0; k < so; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 12 > buf.length) return 1;
        if (u16(e) === 0x0112) {
          const h = u16(e + 8);
          return h >= 1 && h <= 8 ? h : 1;
        }
      }
      return 1;
    }
    i += 2 + dai;
  }
  return 1;
}
// Điểm ảnh BGRA (nativeImage.toBitmap): xoay / lật theo hướng EXIF và đặt lên nền trắng (JPEG không có trong suốt —
// phần trong suốt của PNG thành đen nếu để nguyên). → { buf, rong, cao }.
function xoayNenTrang(buf, rong, cao, huong = 1) {
  const doiChieu = huong >= 5 && huong <= 8;
  const R = doiChieu ? cao : rong;
  const C = doiChieu ? rong : cao;
  const ra = Buffer.alloc(R * C * 4);
  for (let y = 0; y < C; y++) {
    for (let x = 0; x < R; x++) {
      let sx = x;
      let sy = y;
      if (huong === 2 || huong === 3) sx = rong - 1 - x;
      if (huong === 3 || huong === 4) sy = cao - 1 - y;
      if (huong >= 5) {
        sx = huong === 5 || huong === 6 ? y : rong - 1 - y;
        sy = huong === 5 || huong === 8 ? x : cao - 1 - x;
      }
      const n = (sy * rong + sx) * 4;
      const d = (y * R + x) * 4;
      const a = buf[n + 3];
      ra[d] = Math.min(255, buf[n] + 255 - a);
      ra[d + 1] = Math.min(255, buf[n + 1] + 255 - a);
      ra[d + 2] = Math.min(255, buf[n + 2] + 255 - a);
      ra[d + 3] = 255;
    }
  }
  return { buf: ra, rong: R, cao: C };
}
// Đọc phần đầu file (tối đa n byte) để xem kích thước ảnh.
function docDau(duong, n = 1024 * 1024) {
  const fd = fs.openSync(duong, "r");
  try {
    const buf = Buffer.alloc(n);
    return buf.subarray(0, fs.readSync(fd, buf, 0, n, 0));
  } finally {
    fs.closeSync(fd);
  }
}
const TOI_DA_DIEM_ANH = 50_000_000; // 50 MP: lớn hơn thì không giải mã trong tiến trình chính (ảnh "bom giải nén")

// Kho vé của một lần chạy app. tuyChon (kiểm thử): { nenTang, fsp (fs.promises giả), hetGio, nghiO (ms) }.
function taoKhoTep(tuyChon = {}) {
  const nenTang = tuyChon.nenTang || process.platform;
  const fsp = tuyChon.fsp || fs.promises;
  const HET_GIO = tuyChon.hetGio ?? 4000;
  const NGHI_O = tuyChon.nghiO ?? 30_000; // ổ không trả lời: bỏ qua trong 30 giây
    const theoVe = new Map(); // vé → đường dẫn
  const theoDuong = new Map(); // đường dẫn → vé

  // Hỏi ổ đĩa bất đồng bộ, có hạn giờ, tối đa 2 lần hỏi cùng lúc. Lần hỏi quá hạn (ổ mạng đã ngắt…) trả chỗ ngay nhưng
  // vẫn giữ một luồng của libuv tới khi Windows bỏ cuộc: ổ đó bị bỏ qua NGHI_O, và khi đã có 2 lần hỏi treo thì chỉ
  // hỏi tiếp những ổ vừa trả lời tốt — phần còn lại của app (lưu dữ liệu, đọc file) không bao giờ hết luồng để chạy.
  const oCham = new Map(); // gốc ổ → hết hạn bỏ qua
  const oTot = new Map(); // gốc ổ → lần cuối trả lời đúng hạn
  const gocO = (p) => (nenTang === "win32" ? p.slice(0, 2).toLowerCase() : p.split("/").slice(0, 3).join("/"));
  const loiCham = () => Object.assign(new Error("Ổ đĩa không trả lời"), { code: "XTA_CHAM" });
  let dangHoi = 0;
  let treo = 0;
  const hangCho = [];
  const laySlot = () => (dangHoi < 2 ? (dangHoi++, Promise.resolve()) : new Promise((r) => hangCho.push(r)));
  const traSlot = () => {
    const r = hangCho.shift();
    if (r) r();
    else dangHoi--;
  };
  const kiem = (goc) => {
    if ((oCham.get(goc) || 0) > Date.now()) throw loiCham();
    if (treo >= 2 && !((oTot.get(goc) || 0) > Date.now() - 5 * 60_000)) throw loiCham();
  };
  async function hoiO(goc, viec) {
    kiem(goc);
    await laySlot();
    let daTra = false;
    const tra = () => {
      if (!daTra) {
        daTra = true;
        traSlot();
      }
    };
    try {
      kiem(goc);
    } catch (er) {
      tra();
      throw er;
    }
    let quaHanRoi = false;
    const lam = Promise.resolve().then(viec);
    const xong = () => {
      tra();
      if (quaHanRoi) treo--;
      else oTot.set(goc, Date.now());
    };
    lam.then(xong, xong);
    let hen;
    const quaHan = new Promise((_, loi) => {
      hen = setTimeout(() => {
        quaHanRoi = true;
        treo++;
        oCham.set(goc, Date.now() + NGHI_O);
        tra();
        loi(loiCham());
      }, HET_GIO);
    });
    try {
      return await Promise.race([lam, quaHan]);
    } finally {
      clearTimeout(hen);
    }
  }

  // → { ve, url, duong, ten, loai, mime, kichThuoc } hoặc { loi }
  async function dangKy(s) {
    const duong = chuanHoaDuong(s, nenTang);
    if (!duong) return { loi: "duong-dan" };
    const l = loaiCua(duong);
    if (!l) return { loi: "khong-phai-media", duong };
    const goc = gocO(duong);
    let st;
    try {
      st = await hoiO(goc, () => fsp.stat(duong));
    } catch (er) {
      return { loi: er?.code === "XTA_CHAM" ? "cham" : "khong-thay", duong, ten: path.basename(duong), loai: l.loai };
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
    // ?v=…: file bị ghi đè (AI vẽ lại biểu đồ) có địa chỉ mới — Chromium không dùng lại ảnh cũ đã tải. xuLy chỉ đọc vé.
    return { ve, url: `${SCHEME}://tep/${ve}?v=${Math.round(st.mtimeMs)}-${st.size}`, duong, ten: path.basename(duong), loai: l.loai, mime: l.mime, kichThuoc: st.size };
  }
  // File của vé còn trên máy không (hỏi ổ có hạn giờ như trên).
  async function conTon(duong) {
    try {
      return (await hoiO(gocO(duong), () => fsp.stat(duong))).isFile();
    } catch {
      return false;
    }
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

  return { dangKy, duongCuaVe, xuLy, conTon };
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
// gioiHan: tối đa số ảnh; toiDaByte: mỗi ảnh (API của Claude nhận tối đa 5 MB sau base64 ≈ 3,7 MB file); canhToiDa: cạnh
// dài hơn thì thu nhỏ dù file nhẹ (ảnh chụp cuộn trang 1080×9000 — API từ chối cạnh > 8000 px, > 2000 px khi nhiều ảnh).
// mime theo mấy byte đầu của file, không theo đuôi (API từ chối ảnh khai sai định dạng).
// thuNho(duong) (tiến trình chính, nativeImage của Electron): → { mime, buffer } nhỏ hơn, hoặc null.
function docAnhGuiAi(dsDuong, { gioiHan = 4, toiDaByte = 3_700_000, canhToiDa = 2000, nenTang = process.platform, thuNho = null } = {}) {
  const ra = [];
  const boQua = [];
  const daCo = new Set();
  for (const s of Array.isArray(dsDuong) ? dsDuong : []) {
    if (ra.length >= gioiHan) break;
    const duong = chuanHoaDuong(s, nenTang);
    if (!duong || daCo.has(duong)) continue;
    daCo.add(duong);
    if (!ANH_GUI_AI[duoiCua(duong)]) continue;
    try {
      const st = fs.statSync(duong);
      if (!st.isFile()) continue;
      const dau = docDau(duong, 256 * 1024);
      const mime = loaiAnhThat(dau);
      if (!mime) {
        boQua.push({ duong, lyDo: "dinh-dang" });
        continue;
      }
      const kt = kichThuocAnh(dau);
      const canh = kt ? Math.max(kt.rong, kt.cao) : 0;
      // JPEG chụp xoay (EXIF): cũng qua bước thu nhỏ để được xoay đúng chiều.
      if (st.size > toiDaByte || canh > canhToiDa || (mime === "image/jpeg" && huongExif(dau) !== 1)) {
        let nho = null;
        try {
          nho = typeof thuNho === "function" ? thuNho(duong) : null;
        } catch {
          nho = null;
        }
        if (nho?.buffer?.length && nho.buffer.length <= toiDaByte) {
          ra.push({ mime: nho.mime, base64: nho.buffer.toString("base64"), duong, ten: path.basename(duong), daThuNho: true });
          continue;
        }
        // Không thu nhỏ được (WebP / GIF — nativeImage không đọc): file đủ nhẹ, cạnh ≤ 8000 px thì gửi nguyên như cũ.
        if (st.size > toiDaByte || canh > 8000) {
          boQua.push({ duong, lyDo: "qua-lon" });
          continue;
        }
      }
      ra.push({ mime, base64: fs.readFileSync(duong).toString("base64"), duong, ten: path.basename(duong) });
    } catch {
      boQua.push({ duong, lyDo: "khong-thay" });
    }
  }
  return { anh: ra, boQua };
}

// File ảnh dán (Ctrl+V) do app lưu trong thư mục ảnh dán.
const MAU_DAN = /^anh-dan-\d{8}-\d{6}-[0-9a-f]{6}\.(?:png|jpg|gif|webp)$/;
const laAnhDan = (thuMuc, duong) => typeof duong === "string" && path.dirname(path.resolve(duong)) === path.resolve(thuMuc) && MAU_DAN.test(path.basename(duong));

module.exports = { SCHEME, LOAI, ANH_GUI_AI, loaiCua, chuanHoaDuong, taoKhoTep, luuAnhDan, docAnhGuiAi, TOI_DA_DAN, kichThuocAnh, docDau, TOI_DA_DIEM_ANH, laAnhDan, loaiAnhThat, huongExif, xoayNenTrang };
