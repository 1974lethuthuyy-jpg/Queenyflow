// Phần dùng chung của các bộ kiểm thử E2E (app thật chạy trong Electron, điều khiển bằng Playwright).
// Chạy trên Linux: NODE_PATH=<thư mục có playwright> xvfb-run -a node e2e/<bộ thử>.js
//   APP       thư mục app (mặc định: thư mục cha của e2e/)
//   ELECTRON  file chạy Electron (mặc định: node_modules/electron/dist/electron của app)
// Dữ liệu tạm (thư mục dữ liệu app, file thử) nằm trong os.tmpdir()/ucn-e2e-<tên>; ảnh chụp màn hình ở đó luôn.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const APP = process.env.APP || path.resolve(__dirname, "..");
const ELECTRON = process.env.ELECTRON || path.join(APP, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
const GIA = path.join(__dirname, "gia"); // Claude Code / Codex giả

function playwright() {
  try {
    return require("playwright");
  } catch {
    return require(path.join("/opt/node-tools/node_modules", "playwright"));
  }
}

// Thư mục tạm sạch cho một bộ thử.
function thuMucTam(ten) {
  const d = path.join(os.tmpdir(), `ucn-e2e-${ten}`);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// Ghi nhận kết quả: kiem(điều kiện, tên, giá trị thực tế khi hỏng); ket() in tổng kết và trả mã thoát.
function taoBaoCao() {
  const hong = [];
  const kiem = (dk, ten, thucTe) => {
    if (!dk) hong.push(ten);
    console.log(`${dk ? "✓" : "✗"} ${ten}${dk ? "" : ` — ${JSON.stringify(thucTe)?.slice(0, 700)}`}`);
    return !!dk;
  };
  const ket = () => {
    console.log(hong.length ? `HỎNG ${hong.length}: ${hong.join(" | ")}` : "TẤT CẢ ĐẠT");
    return hong.length ? 1 : 0;
  };
  return { kiem, ket, hong };
}

// Dữ liệu app mẫu: phong = danh sách phòng, ai = ghi đè cài đặt từng AI.
function duLieuMau({ phong = [], ai = {}, caiDat = {} } = {}) {
  const goc = {
    claude: { batDau: true, engine: "claude" },
    gemini: { batDau: false, engine: "agy" },
    gpt: { batDau: false, engine: "codex" },
    deepseek: { batDau: false, engine: "deepseek" },
  };
  for (const [id, v] of Object.entries(ai)) goc[id] = { ...goc[id], ...v };
  return { phong, caiDat: { tenNguoiDung: "Thùy", aiMacDinh: "claude", soLuotTuDongToiDa: 0, ai: goc, chayNgam: true, daBaoChayNgam: true, ...caiDat } };
}
const phongMau = (id, them = {}) => ({ id, loai: "chat", ten: `Phòng ${id}`, taoLuc: Date.now(), tinNhan: [], phien: {}, quyen: "chat", ...them });

// Mở app với thư mục dữ liệu ud (ghi du-lieu.json trước nếu có). env thêm; PATH có thư mục CLI giả.
async function moApp({ ud, duLieu = null, env = {}, coGia = true }) {
  fs.mkdirSync(ud, { recursive: true });
  if (duLieu) fs.writeFileSync(path.join(ud, "du-lieu.json"), JSON.stringify(duLieu));
  const app = await playwright()._electron.launch({
    executablePath: ELECTRON,
    args: ["--no-sandbox", `--user-data-dir=${ud}`, APP],
    env: { ...process.env, ...(coGia ? { PATH: `${GIA}${path.delimiter}${process.env.PATH}` } : {}), ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "", CODEX_API_KEY: "", ...env },
  });
  const w = await app.firstWindow();
  const loi = [];
  w.on("pageerror", (e) => loi.push(`pageerror: ${e.message}`));
  w.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && loi.push(`console: ${m.text()}`));
  w.on("dialog", (d) => d.accept());
  await w.waitForSelector(".khung-phong .o-nhap", { timeout: 30000 });
  await w.waitForTimeout(800);
  return { app, w, loi };
}

// Gửi một tin trong phòng rồi chờ AI (ai) trả lời xong. → tin trả lời của ai (hoặc null).
async function guiVaCho(w, phongId, text, { ai = null, cho = 25000 } = {}) {
  await w.evaluate((id) => window.PCA.moPhong(id), phongId);
  await w.waitForTimeout(300);
  const truoc = await w.evaluate((id) => window.PCA.phong(id).tinNhan.length, phongId);
  await w.fill(".khung-phong.dang-chon .o-nhap", text);
  await w.press(".khung-phong.dang-chon .o-nhap", "Enter");
  await w
    .waitForFunction(({ id, truoc, ai }) => window.PCA.phong(id).tinNhan.slice(truoc).some((t) => t.tu !== "nguoi" && (!ai || t.tu === ai)) && !window.PCA.chay.get(id), { id: phongId, truoc, ai }, { timeout: cho })
    .catch(() => {});
  await w.waitForTimeout(400);
  return w.evaluate(({ id, truoc, ai }) => window.PCA.phong(id).tinNhan.slice(truoc).find((t) => t.tu !== "nguoi" && (!ai || t.tu === ai)) || null, { id: phongId, truoc, ai });
}

// Đọc file jsonl (mỗi dòng một bản ghi) — CLI giả ghi lại các lần được gọi.
const docJsonl = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

// Video thử (cần ffmpeg): WebM VP8 / MP4 H.264, có thời lượng đúng để tua được.
function taoVideo(file, { giay = 4, rong = 640, cao = 360 } = {}) {
  const mp4 = file.endsWith(".mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=${rong}x${cao}:rate=25:duration=${giay}`, ...(mp4 ? ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"] : ["-c:v", "libvpx", "-b:v", "300k"]), file]);
  return file;
}

// Ảnh thử tạo bằng nativeImage trong tiến trình chính của app đang chạy (BGRA).
//  kieu: "dac" (một màu) | "hai-nua" (trái mau, phải mau2) | "trong" (trong suốt) | "nhieu" (nhiễu — file JPEG rất nặng)
function taoAnh(app, o) {
  return app.evaluate(({ nativeImage }, o) => {
    const b = Buffer.alloc(o.rong * o.cao * 4);
    let x0 = 12345;
    for (let y = 0; y < o.cao; y++)
      for (let x = 0; x < o.rong; x++) {
        let m;
        if (o.kieu === "trong") m = [0, 0, 0, 0];
        else if (o.kieu === "nhieu") {
          x0 = (x0 * 1103515245 + 12345) & 0x7fffffff;
          m = [x0 & 255, (x0 >> 8) & 255, (x0 >> 16) & 255, 255];
        } else m = o.kieu === "hai-nua" && x >= o.rong / 2 ? o.mau2 : o.mau;
        b.set(m, (y * o.rong + x) * 4);
      }
    const im = nativeImage.createFromBitmap(b, { width: o.rong, height: o.cao });
    return (o.jpg ? im.toJPEG(o.chatLuong || 90) : im.toPNG()).toString("base64");
  }, o);
}
const ghiAnh = async (app, file, o) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await taoAnh(app, o), "base64"));
  return file;
};

module.exports = { APP, ELECTRON, GIA, playwright, thuMucTam, taoBaoCao, duLieuMau, phongMau, moApp, guiVaCho, docJsonl, taoVideo, taoAnh, ghiAnh };
