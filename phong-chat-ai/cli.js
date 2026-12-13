// Gọi các công cụ AI chính chủ (Claude Code, Codex CLI, Gemini CLI / Antigravity CLI) ở chế độ không tương tác.
// Mỗi "engine" biết cách: dựng tham số (model, mức nỗ lực, quyền, thư mục, phiên, điều khiển máy tính)
// và đọc luồng sự kiện JSONL để báo tiến độ trực tiếp về giao diện.
const { spawn, execFile, execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
// Đọc/chuẩn hóa số agent con của phòng — dùng chung với giao diện.
const gioiHanAgent = require("./renderer/gioi-han-agent");
// Phân loại lỗi phía API khi công cụ chạy bằng API key (Ultraconnector).
const ketNoiApi = require("./ket-noi-api");

const LA_WINDOWS = process.platform === "win32";

// Biến môi trường khiến công cụ dùng API key / nhà cung cấp khác thay vì tài khoản gói tháng,
// hoặc làm công cụ tưởng đang chạy lồng trong công cụ khác.
const BIEN_XOA = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_PROFILE",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDE_CODE_EFFORT_LEVEL",
  // Người dùng từng làm theo hướng dẫn "DeepSeek / GLM trong Claude Code" (setx): tên model lạ gửi tới Anthropic → lỗi.
  // DeepSeek của app tự đặt lại các biến này cho riêng lượt của nó.
  "ANTHROPIC_MODEL",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "ANTHROPIC_SMALL_FAST_MODEL",
  "CLAUDE_CODE_SUBAGENT_MODEL",
  "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS",
  "CLAUDECODE",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GOOGLE_GEMINI_BASE_URL",
  "GEMINI_CLI_USE_COMPUTE_ADC",
  "GEMINI_CLI_IN_SHELL",
  "GEMINI_CLI_NESTED_SESSION",
  "GEMINI_CLI_SYSTEM_SETTINGS_PATH",
  "CLOUD_SHELL",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "CODEX_ACCESS_TOKEN",
];

const QUYEN = ["chat", "doc", "sua", "toan"];

// ---------------------------------------------------------------- tiện ích

function moiTruongSach(them = {}) {
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };
  for (const k of BIEN_XOA) delete env[k];
  // Windows: tiến trình con nhận thêm PATH mới nhất trong registry (git, node, uv… cài sau khi mở app).
  if (LA_WINDOWS) ghepPathRegistry(env);
  return { ...env, ...them };
}

function tachLenh(s) {
  const ra = [];
  String(s || "").replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (_m, a, b, c) => {
    ra.push(a ?? b ?? c);
    return "";
  });
  return ra;
}

function trichDanCmd(s) {
  const t = String(s);
  if (t && !/[\s"&|<>^%!()]/.test(t)) return t;
  return `"${t.replace(/"/g, '""')}"`;
}

// ---------------------------------------------------------------- tìm lệnh trên Windows
// Windows chỉ trao biến môi trường cho tiến trình MỘT lần lúc khởi động: cài công cụ khi app đang mở thì PATH của app
// vẫn là PATH cũ. Bộ cài gốc của Claude Code lại KHÔNG tự thêm %USERPROFILE%\.local\bin vào PATH. Vì vậy khi không
// thấy lệnh trong PATH hiện tại, app tìm tiếp trong PATH mới nhất ghi ở registry (máy + người dùng, đã mở rộng %BIẾN%)
// rồi ở các vị trí cài đặt chuẩn. reg.exe chạy bằng đường dẫn tuyệt đối với tham số cố định, không qua shell.
// Mọi thao tác với hệ thống đều tiêm được qua `tuyChon` để kiểm thử trên Linux/macOS.

const KHOA_ENV_MAY = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment";
const KHOA_ENV_NGUOI_DUNG = "HKCU\\Environment";
const HAN_BO_NHO_PATH_MS = 10_000;
// reg.exe lỗi hoặc bị chính sách chặn: không thử lại liên tục (mỗi lần có thể mất tới vài giây).
const HAN_BO_NHO_PATH_LOI_MS = 5 * 60_000;

// Lệnh trùng tên nhưng KHÔNG phải công cụ cần tìm.
// claude.exe trong ...\Microsoft\WindowsApps là alias của app Claude Desktop (chạy sẽ mở Desktop): bỏ hẳn. Chính app
// Claude Desktop cũng là claude.exe: %LOCALAPPDATA%\AnthropicClaude\… (bộ cài thường) hoặc C:\Program Files\WindowsApps\…
// (bản Microsoft Store) — cũng bỏ. (Claude Code mà Desktop tải về nằm trong thư mục dữ liệu của Desktop — %APPDATA%\Claude,
// %LOCALAPPDATA%\Claude-Data\…, %LOCALAPPDATA%\Packages\…\LocalCache — không bị bỏ; xem thuMucClaudeDesktop.)
// agy.exe trong ...\Programs\Antigravity là launcher của Antigravity IDE: chỉ dùng khi không còn chỗ nào khác.
const LOAI_TRU = { claude: /\\WindowsApps\\|\\AnthropicClaude\\/i };
const XEP_SAU = { agy: /\\Programs\\Antigravity\\/i };

// Đọc biến môi trường không phân biệt hoa thường (env giả trong kiểm thử là object thường).
function layBien(env, ten) {
  if (!env) return undefined;
  if (env[ten] !== undefined) return env[ten];
  const hoa = ten.toUpperCase();
  const k = Object.keys(env).find((x) => x.toUpperCase() === hoa);
  return k === undefined ? undefined : env[k];
}

// Đặt PATH vào một bản sao env: xóa mọi biến thể chữ hoa/thường trước, kẻo tiến trình con nhận cả "Path" cũ lẫn "PATH" mới.
function datPath(env, giaTri, nenTang = process.platform) {
  for (const k of Object.keys(env)) if (k.toUpperCase() === "PATH") delete env[k];
  env[nenTang === "win32" ? "Path" : "PATH"] = giaTri;
  return env;
}

function thuMucWindows(env) {
  return layBien(env, "SystemRoot") || layBien(env, "windir") || "C:\\Windows";
}

// reg.exe trong System32 (không tìm theo PATH hay thư mục hiện tại), cwd = thư mục Windows, ẩn cửa sổ, có hạn giờ.
function chayRegDongBo(thamSo, env) {
  const goc = thuMucWindows(env);
  try {
    return execFileSync(path.win32.join(goc, "System32", "reg.exe"), thamSo, {
      cwd: goc,
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

// "reg query <khóa>": dòng giá trị = 4 dấu cách, tên, 4 dấu cách, kiểu, 4 dấu cách, dữ liệu.
// Khi bị chuyển hướng, reg.exe ghi theo bảng mã OEM của console nên chữ có dấu bị hỏng: thành byte lạ, thành "?" hoặc
// thành chữ không dấu (vẫn là ASCII). Vì vậy chỉ dùng khi "reg export" không chạy được, và chỉ khi mọi byte là ASCII,
// không có "?" (ký tự không thể có trong đường dẫn Windows).
function phanTichRegQuery(buf) {
  if (buf.some((b) => b > 0x7f || b === 0x3f)) return null;
  const kq = new Map();
  for (const dong of buf.toString("latin1").split(/\r?\n/)) {
    const m = /^ {4}(.+?) {4}(REG_SZ|REG_EXPAND_SZ)(?: {4}(.*))?$/.exec(dong);
    if (m) kq.set(m[1].toLowerCase(), { ten: m[1], kieu: m[2], giaTri: m[3] ?? "" });
  }
  return kq;
}

// File .reg (REGEDIT5) của "reg export": UTF-16LE có BOM; REG_SZ là "…" (thoát \\ và \"), REG_EXPAND_SZ là hex(2):…
// (byte UTF-16LE, kết thúc 00,00), dòng dài nối bằng "\" cuối dòng. Chỉ đọc khóa đầu tiên, bỏ các khóa con.
// Không thấy dòng [khóa] nào (file hỏng / không phải file .reg): null.
function phanTichFileReg(buf) {
  const coBom = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
  const text = coBom ? buf.toString("utf16le", 2) : buf.toString("utf8");
  const kq = new Map();
  let soKhoa = 0;
  for (const dong of text.replace(/\\\r?\n[ \t]*/g, "").split(/\r?\n/)) {
    if (dong.startsWith("[")) {
      if (++soKhoa > 1) break;
      continue;
    }
    const m = soKhoa === 1 && /^"((?:[^"\\]|\\.)*)"=(.*)$/.exec(dong);
    if (!m) continue;
    const ten = m[1].replace(/\\(.)/g, "$1");
    const v = m[2];
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
      kq.set(ten.toLowerCase(), { ten, kieu: "REG_SZ", giaTri: v.slice(1, -1).replace(/\\(.)/g, "$1") });
    } else if (/^hex\(2\):/i.test(v)) {
      const bytes = v
        .slice(7)
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => Number.parseInt(h, 16));
      if (bytes.some((b) => !(b >= 0 && b <= 255))) continue;
      kq.set(ten.toLowerCase(), { ten, kieu: "REG_EXPAND_SZ", giaTri: Buffer.from(bytes).toString("utf16le").replace(/\0+$/, "") });
    }
  }
  return soKhoa ? kq : null;
}

// Đọc một khóa registry: "reg export" ra file .reg (UTF-16LE, không mất chữ có dấu) rồi đọc; không được thì mới dùng
// "reg query" (xem phanTichRegQuery). Tên file do app tự đặt; có "/y" để reg không hỏi ghi đè (hỏi là treo tới hết giờ).
function docKhoaReg(khoa, tc) {
  const tam = path.join(os.tmpdir(), `xom-tro-env-${process.pid}-${crypto.randomBytes(6).toString("hex")}.reg`);
  try {
    if (tc.chayReg(["export", khoa, tam, "/y"], tc.env)) {
      const kq = phanTichFileReg(fs.readFileSync(tam));
      if (kq) return kq;
    }
  } catch {
    // reg export lỗi: thử reg query
  } finally {
    try {
      fs.rmSync(tam, { force: true });
    } catch {
      // bỏ qua
    }
  }
  const ra = tc.chayReg(["query", khoa], tc.env);
  return ra ? phanTichRegQuery(ra) : null;
}

// Mở rộng %TÊN% một lượt, không phân biệt hoa thường; tên không có thì giữ nguyên (giống ExpandEnvironmentStrings).
function moRongBien(s, bang) {
  return String(s).replace(/%([^%]+)%/g, (goc, ten) => bang.get(ten.toLowerCase()) ?? goc);
}

// Bảng biến môi trường (tên viết thường → giá trị) cho moRongBien.
function bangBien(env) {
  const bang = new Map();
  for (const [k, v] of Object.entries(env || {})) if (typeof v === "string") bang.set(k.toLowerCase(), v);
  return bang;
}

function khoaSoSanh(muc) {
  return String(muc).replace(/[\\/]+$/, "").toLowerCase();
}

// Nối các danh sách thư mục, giữ thứ tự, bỏ trùng (không phân biệt hoa thường, bỏ qua "\" cuối).
function noiDs(...nhom) {
  const daCo = new Set();
  const ra = [];
  for (const ds of nhom) {
    for (const muc of ds || []) {
      const k = khoaSoSanh(muc);
      if (muc && !daCo.has(k)) {
        daCo.add(k);
        ra.push(muc);
      }
    }
  }
  return ra;
}

// PATH như Windows dựng cho tiến trình mới: biến máy rồi biến người dùng; PATH = PATH máy + PATH người dùng.
// Chỉ REG_EXPAND_SZ mới được mở rộng; mục rỗng, tương đối hoặc còn %…% bị bỏ.
function dungPathTuRegistry(may, nguoiDung, env) {
  const bang = new Map();
  for (const [k, v] of Object.entries(env || {})) if (typeof v === "string" && k.toLowerCase() !== "path") bang.set(k.toLowerCase(), v);
  for (const nhom of [may, nguoiDung]) {
    for (const [tenThuong, { kieu, giaTri }] of nhom || []) {
      if (tenThuong !== "path") bang.set(tenThuong, kieu === "REG_EXPAND_SZ" ? moRongBien(giaTri, bang) : giaTri);
    }
  }
  const ds = [];
  for (const nhom of [may, nguoiDung]) {
    const p = nhom?.get("path");
    if (!p) continue;
    const giaTri = p.kieu === "REG_EXPAND_SZ" ? moRongBien(p.giaTri, bang) : p.giaTri;
    for (let muc of giaTri.split(";")) {
      muc = muc.trim().replace(/^"(.*)"$/, "$1").trim();
      if (muc && !muc.includes("%") && path.win32.isAbsolute(muc)) ds.push(muc);
    }
  }
  return noiDs(ds);
}

let boNhoPathReg = { hetHan: 0, ds: null };

// Các thư mục trong PATH mới nhất của registry. Đọc thật (reg.exe) thì lưu đệm 10 giây.
function pathTuRegistry(tc) {
  const dungBoNho = tc.chayReg === chayRegDongBo;
  if (dungBoNho && boNhoPathReg.ds && Date.now() < boNhoPathReg.hetHan) return boNhoPathReg.ds;
  const may = docKhoaReg(KHOA_ENV_MAY, tc);
  const nguoiDung = docKhoaReg(KHOA_ENV_NGUOI_DUNG, tc);
  const ds = may || nguoiDung ? dungPathTuRegistry(may, nguoiDung, tc.env) : [];
  if (dungBoNho) boNhoPathReg = { ds, hetHan: Date.now() + (may || nguoiDung ? HAN_BO_NHO_PATH_MS : HAN_BO_NHO_PATH_LOI_MS) };
  return ds;
}

// Thêm vào cuối PATH của env các thư mục mới có trong registry (giữ nguyên PATH cũ và thứ tự của nó, kể cả mục trùng).
function ghepPathRegistry(env, tuyChon) {
  try {
    const tc = tuyChonTim({ ...(tuyChon || {}), env });
    const cu = String(layBien(env, "PATH") || "").split(";").filter(Boolean);
    const daCo = new Set(cu.map(khoaSoSanh));
    const them = pathTuRegistry(tc).filter((d) => !daCo.has(khoaSoSanh(d)));
    if (them.length) datPath(env, [...cu, ...them].join(";"), tc.nenTang);
  } catch {
    // giữ PATH cũ
  }
  return env;
}

// "prefix=" trong %USERPROFILE%\.npmrc (npm -g cài shim thẳng vào thư mục prefix trên Windows).
function prefixNpmrc(home, tc) {
  if (!home) return "";
  let nd;
  try {
    nd = String(tc.docChu(path.win32.join(home, ".npmrc")));
  } catch {
    return "";
  }
  const m = /^[ \t]*prefix[ \t]*=[ \t]*(.+?)[ \t\r]*$/m.exec(nd);
  if (!m) return "";
  const v = m[1].replace(/^(["'])(.*)\1$/, "$2").replace(/\$\{([^}]+)\}/g, (goc, k) => layBien(tc.env, k) ?? goc);
  return path.win32.isAbsolute(v) ? v : "";
}

// Thư mục cài đặt chuẩn (Windows) nơi có thể có lệnh `ten`, theo thứ tự ưu tiên. Chỉ những chỗ của riêng người dùng
// hoặc chỉ quản trị viên ghi được: KHÔNG có thư mục mà tài khoản khác tạo được (vd. %ProgramData%\chocolatey\bin khi
// chưa cài Chocolatey — cài thật thì thư mục đó đã nằm trong PATH máy, app đọc được qua registry).
function thuMucBietTruoc(ten, tc) {
  const P = path.win32;
  const b = (k) => layBien(tc.env, k) || "";
  const home = b("USERPROFILE") || (b("HOMEDRIVE") && b("HOMEPATH") ? b("HOMEDRIVE") + b("HOMEPATH") : "");
  const appData = b("APPDATA") || (home ? P.join(home, "AppData", "Roaming") : "");
  const local = b("LOCALAPPDATA") || (home ? P.join(home, "AppData", "Local") : "");
  const ds = [];
  const them = (...phan) => {
    if (phan.every(Boolean)) ds.push(P.join(...phan));
  };
  them(home, ".local", "bin"); // Claude Code (bộ cài gốc: irm https://claude.ai/install.ps1 | iex), uv/uvx
  const programFiles = b("ProgramFiles") || "C:\\Program Files";
  if (ten === "claude") {
    // Có biến HOME khác USERPROFILE (Cygwin/MSYS2, máy công ty…) thì bộ cài gốc của Claude Code cài vào %HOME%\.local\bin
    // (dù vẫn in ra %USERPROFILE%\.local\bin). Chỉ nhận HOME là đường dẫn Windows đầy đủ (C:\… hoặc \\máy\…).
    const homeRieng = b("HOME");
    if (/^(?:[a-z]:[\\/]|\\\\[^\\/])/i.test(homeRieng) && khoaSoSanh(P.normalize(homeRieng)) !== khoaSoSanh(P.normalize(home || "."))) them(homeRieng, ".local", "bin");
    // WinGet (gói portable): cài cho riêng người dùng, rồi cài cho cả máy (--scope machine).
    for (const goiWinget of [local ? P.join(local, "Microsoft", "WinGet", "Packages") : "", P.join(programFiles, "WinGet", "Packages")])
      if (goiWinget) for (const d of dsThuMucCon(goiWinget, tc)) if (/^Anthropic\.ClaudeCode_/i.test(d)) ds.push(P.join(goiWinget, d));
    them(home, ".claude", "local", "node_modules", ".bin"); // bản cài cục bộ đời cũ
  }
  if (ten === "agy") them(local, "agy", "bin"); // Antigravity CLI (irm https://antigravity.google/cli/install.ps1 | iex)
  if (ten === "codex") them(local, "Programs", "OpenAI", "Codex", "bin"); // Codex bộ cài độc lập
  if (ten === "uv" || ten === "uvx") them(home, ".cargo", "bin");
  // npm -g: prefix tự đặt (biến môi trường hoặc .npmrc), mặc định của bộ cài Node (%APPDATA%\npm), nvm-windows, Volta,
  // fnm (npm -g cài vào thư mục Node mặc định; thư mục fnm_multishells trong PATH chỉ có ở cửa sổ lệnh đã chạy fnm env).
  if (b("NPM_CONFIG_PREFIX")) ds.push(b("NPM_CONFIG_PREFIX"));
  const tuNpmrc = prefixNpmrc(home, tc);
  if (tuNpmrc) ds.push(tuNpmrc);
  them(appData, "npm");
  if (b("NVM_SYMLINK")) ds.push(b("NVM_SYMLINK"));
  them(programFiles, "nodejs");
  them(local, "Volta", "bin");
  them(b("FNM_DIR") || (appData ? P.join(appData, "fnm") : ""), "aliases", "default");
  // WinGet (cho riêng người dùng, rồi cho cả máy), Scoop (cài cho riêng người dùng)
  them(local, "Microsoft", "WinGet", "Links");
  them(programFiles, "WinGet", "Links");
  them(home, "scoop", "shims");
  // Công cụ cài bằng trình quản lý gói JavaScript khác: pnpm (pnpm 11: PNPM_HOME\bin; pnpm 10 trở về trước: PNPM_HOME),
  // bun (BUN_INSTALL_BIN nếu đặt), Yarn.
  if (ten === "claude" || ten === "codex" || ten === "gemini") {
    if (b("PNPM_HOME")) ds.push(P.join(b("PNPM_HOME"), "bin"), b("PNPM_HOME"));
    them(local, "pnpm", "bin");
    them(local, "pnpm");
    if (b("BUN_INSTALL_BIN")) ds.push(b("BUN_INSTALL_BIN"));
    them(home, ".bun", "bin");
    them(local, "Yarn", "bin");
  }
  // Cuối cùng: Claude Code do app Claude Desktop tải về và tự cập nhật (chỉ khi không có bản cài riêng nào), rồi bản riêng
  // của tiện ích Claude Code cho VS Code.
  if (ten === "claude") ds.push(...thuMucClaudeDesktop(appData, local, tc), ...thuMucClaudeVsCode(home, tc));
  return ds.filter((d) => P.isAbsolute(d));
}

// Danh sách thư mục con; thư mục không có / không đọc được → [].
function dsThuMucCon(thuMuc, tc) {
  try {
    return tc.dsThuMuc(thuMuc) || [];
  } catch {
    return [];
  }
}

// Claude Code mà app Claude Desktop tự tải về và tự cập nhật (tab Code, Cowork): <gốc>\claude-code\<phiên bản>\<build-id>\
// claude.exe — build-id là thư mục 12 ký tự, đổi theo từng bản dựng (Desktop từ khoảng 10/2026); Desktop đời trước để
// thẳng <gốc>\claude-code\<phiên bản>\claude.exe. <gốc> là thư mục dữ liệu của Desktop, tùy bộ cài và phiên bản:
//   %APPDATA%\Claude                                              bộ cài thường (và bản MSIX trên một số máy)
//   %LOCALAPPDATA%\Packages\<gói>\LocalCache\Roaming\Claude        bản MSIX (Roaming bị ảo hóa vào gói)
//   %LOCALAPPDATA%\Claude-Data\<tên gói, chữ thường>               bản MSIX 3.x trở đi
//   …\Claude-3p                                                    Desktop chạy chế độ 3P (%LOCALAPPDATA%, %APPDATA% đời
//                                                                  cũ, LocalCache\Local|Roaming của gói MSIX)
// <gói> là Claude_pzs8sxrjxfjjc (tải từ trang chủ) hoặc AnthropicPBC.Claude_fnn82j28hfe8t (Microsoft Store).
// Desktop có thể để lại bản cũ khi tự cập nhật / đổi bộ cài: bản mới nhất đứng trước, xét CHUNG mọi chỗ — chuyển từ bộ cài
// thường sang bản MSIX thì %APPDATA% còn sót bản cũ (app MSIX xóa file ở chỗ thật thì chỉ bị ẩn với chính nó), không được
// đứng trước bản Desktop đang dùng. Cùng phiên bản: thư mục build-id Desktop đã kiểm tra xong (có file .verified) trước,
// rồi build-id khác (có thể đang tải dở), rồi kiểu cũ; cùng hạng thì theo thứ tự gốc ở trên.
function thuMucClaudeDesktop(appData, local, tc) {
  const P = path.win32;
  const goi = local ? P.join(local, "Packages") : "";
  const dsGoi = goi ? dsThuMucCon(goi, tc).filter((d) => /^(?:AnthropicPBC\.)?Claude_/i.test(d)) : [];
  const duLieu = local ? P.join(local, "Claude-Data") : "";
  const goc = [];
  if (appData) goc.push(P.join(appData, "Claude", "claude-code"));
  for (const d of dsGoi) goc.push(P.join(goi, d, "LocalCache", "Roaming", "Claude", "claude-code"));
  if (duLieu) for (const d of dsThuMucCon(duLieu, tc)) if (/^(?:anthropicpbc\.)?claude_/i.test(d)) goc.push(P.join(duLieu, d, "claude-code"));
  if (local) goc.push(P.join(local, "Claude-3p", "claude-code"));
  if (appData) goc.push(P.join(appData, "Claude-3p", "claude-code"));
  for (const d of dsGoi) for (const r of ["Local", "Roaming"]) goc.push(P.join(goi, d, "LocalCache", r, "Claude-3p", "claude-code"));
  const ds = [];
  for (const g of goc) {
    for (const v of dsThuMucCon(g, tc)) {
      if (!/^\d+(\.\d+)*$/.test(v)) continue;
      const thuMucBan = P.join(g, v);
      for (const id of dsThuMucCon(thuMucBan, tc)) {
        if (!/^[0-9a-z]{12}$/i.test(id)) continue;
        const thuMuc = P.join(thuMucBan, id);
        ds.push({ phienBan: v, hang: tc.laFile(P.join(thuMuc, ".verified")) ? 0 : 1, thuMuc });
      }
      ds.push({ phienBan: v, hang: 2, thuMuc: thuMucBan });
    }
  }
  // sort của JavaScript giữ nguyên thứ tự các phần tử bằng nhau.
  return ds.sort((a, b2) => soSanhPhienBan(b2.phienBan, a.phienBan) || a.hang - b2.hang).map((x) => x.thuMuc);
}

// Bản Claude Code riêng của tiện ích Claude Code cho VS Code (dùng cho khung chat của tiện ích, không vào PATH):
// %USERPROFILE%\.vscode\extensions\anthropic.claude-code-<phiên bản>-win32-<kiến trúc>\resources\native-binary\claude.exe.
// VS Code có thể giữ bản cũ của tiện ích tới lần mở lại: bản mới nhất đứng trước.
function thuMucClaudeVsCode(home, tc) {
  if (!home) return [];
  const P = path.win32;
  const goc = P.join(home, ".vscode", "extensions");
  return dsThuMucCon(goc, tc)
    .map((d) => /^anthropic\.claude-code-(\d+(?:\.\d+)*)(?:-[a-z0-9_-]+)?$/i.exec(d))
    .filter(Boolean)
    .sort((a, b2) => soSanhPhienBan(b2[1], a[1]))
    .map((m) => P.join(goc, m[0], "resources", "native-binary"));
}

// So sánh "2.1.332" với "2.0.31" theo từng số (không theo chữ).
function soSanhPhienBan(a, b) {
  const x = String(a).split(".").map(Number);
  const y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

// File .exe thật bắt đầu bằng "MZ" (npm bỏ qua postinstall thì bin\claude.exe chỉ là file giữ chỗ vài trăm byte).
function laFileChuongTrinh(f, tc) {
  try {
    const b = tc.docDau(f, 2);
    return b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a;
  } catch {
    return false;
  }
}

const FS_THAT = {
  laFile: (p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  },
  docChu: (p) => fs.readFileSync(p, "utf8"),
  docDau: (p, n) => {
    const fd = fs.openSync(p, "r");
    try {
      const b = Buffer.alloc(n);
      return b.subarray(0, fs.readSync(fd, b, 0, n, 0));
    } finally {
      fs.closeSync(fd);
    }
  },
  dsThuMuc: (p) => {
    try {
      return fs.readdirSync(p);
    } catch {
      return [];
    }
  },
  // Có mục ở đường dẫn này, kể cả lối tắt App Execution Alias (…\Microsoft\WindowsApps\claude.exe): đó là reparse point
  // mà fs.stat không mở được (laFile = false) nhưng cmd.exe vẫn chạy được. lstat thì đọc được chính mục đó.
  coMuc: (p) => {
    try {
      fs.lstatSync(p);
      return true;
    } catch {
      return false;
    }
  },
};

// tuyChon (cho kiểm thử): { nenTang, env, chayReg, laFile, docChu, docDau, dsThuMuc, coMuc, pathChuoi }
function tuyChonTim(tuyChon) {
  return { nenTang: process.platform, env: process.env, chayReg: chayRegDongBo, ...FS_THAT, ...(tuyChon || {}) };
}

// Tìm file thực thi theo PATH × PATHEXT (giống where.exe nhưng không phụ thuộc bảng mã của console).
function timTrongPath(ten, tuyChon) {
  const tc = tuyChonTim(tuyChon);
  const win = tc.nenTang === "win32";
  const P = win ? path.win32 : path;
  const duoi = win ? ["", ...String(layBien(tc.env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)] : [""];
  const ds = [];
  const thu = (p) => {
    for (const d of duoi) {
      const f = p + d.toLowerCase();
      if (!ds.includes(f) && tc.laFile(f)) ds.push(f);
    }
  };
  if (/[\\/]/.test(ten)) thu(ten);
  else {
    const chuoi = tc.pathChuoi ?? layBien(tc.env, "PATH") ?? "";
    for (const thuMuc of String(chuoi).split(win ? ";" : path.delimiter).filter(Boolean)) thu(P.join(thuMuc.replace(/^"|"$/g, ""), ten));
  }
  return ds;
}

// node.exe để chạy script của shim npm: PATH hiện tại → PATH mới trong registry → chỗ cài Node chuẩn.
function timNode(tc) {
  const thu = (chuoi) => timTrongPath("node.exe", { ...tc, pathChuoi: chuoi })[0] || null;
  return thu(String(layBien(tc.env, "PATH") || "")) || thu(noiDs(pathTuRegistry(tc), thuMucBietTruoc("node", tc)).join(";"));
}

// Shim .cmd của npm: chạy thẳng file thật — script .js bằng node, hoặc .exe (Claude Code cài bằng npm) — để tham số
// (kể cả chuỗi rỗng, đường dẫn có dấu cách) đi nguyên vẹn, không qua cmd.exe.
function giaiShim(shim, thamSoDau, tc) {
  const P = path.win32;
  const thuMucShim = P.dirname(shim);
  let nd = "";
  try {
    nd = String(tc.docChu(shim));
  } catch {
    nd = "";
  }
  // Dòng chạy của cmd-shim: "%dp0%\…\cli.js" %*  hoặc  "%~dp0\…\claude.exe"   %*  (giống read-cmd-shim của npm).
  const m = /"%(?:~dp0|dp0%)\\([^"]+?)"\s+%\*/i.exec(nd) || /"%~?dp0%?\\([^"]+?\.(?:js|cjs|mjs))"/i.exec(nd);
  if (m) {
    const dich = P.join(thuMucShim, m[1]);
    if (/\.(?:js|cjs|mjs)$/i.test(dich) && tc.laFile(dich)) {
      const nodeCanh = P.join(thuMucShim, "node.exe");
      const node = tc.laFile(nodeCanh) ? nodeCanh : timNode(tc);
      return { file: node || "node", thamSoDau: [dich, ...thamSoDau], shell: false, thuMuc: [thuMucShim, ...(node ? [P.dirname(node)] : [])] };
    }
    if (/\.(?:exe|com)$/i.test(dich) && laFileChuongTrinh(dich, tc)) return { file: dich, thamSoDau, shell: false, thuMuc: [thuMucShim, P.dirname(dich)] };
  }
  return { file: shim, thamSoDau, shell: true, thuMuc: [thuMucShim] };
}

// Chọn trong các file tìm được (đã theo thứ tự thư mục; trong một thư mục theo PATHEXT): bỏ file trùng tên không phải
// công cụ, rồi lấy file ĐẦU TIÊN như cmd.exe — .exe/.com chạy thẳng, shim .cmd/.bat thì giải ra file thật. Không lấy
// .exe ở thư mục sau thay cho shim ở thư mục trước (file ở thư mục sau có thể do người khác đặt vào).
// xepSau = false: chỉ xét file bình thường; true: chỉ xét file "để dành" (XEP_SAU), dùng khi không còn chỗ nào khác.
function chonUngVien(ds, ten, thamSoDau, tc, xepSau = false) {
  const f = ds.find((x) => {
    const g = x.replace(/\//g, "\\");
    return /\.(exe|com|cmd|bat)$/i.test(g) && !LOAI_TRU[ten]?.test(g) && !!XEP_SAU[ten]?.test(g) === xepSau;
  });
  if (!f) return null;
  return /\.(exe|com)$/i.test(f) ? { file: f, thamSoDau, shell: false, thuMuc: [path.win32.dirname(f)] } : giaiShim(f, thamSoDau, tc);
}

// Đặt các thư mục của lệnh đã chọn vào danh sách PATH sao cho tìm `ten` theo PATH (như cmd.exe) ra đúng lệnh đó: thư
// mục chưa có thì nối vào cuối; chỉ khi một file trùng tên KHÁC đứng trước (claude.exe của Claude Desktop, launcher của
// Antigravity IDE…) mới chuyển thư mục của lệnh lên ngay trước thư mục đó. Không đẩy lên đầu PATH: System32 và các thư
// mục đứng trước giữ nguyên thứ tự, nên file lạ trong thư mục công cụ không che được lệnh hệ thống.
// Lối tắt App Execution Alias (…\Microsoft\WindowsApps\claude.exe của Claude Desktop đời cũ) là reparse point: fs.stat
// không mở được nên timTrongPath không thấy, nhưng cmd.exe vẫn chạy nó — thư mục có lối tắt trùng tên như vậy (xét bằng
// lstat: coMuc) đứng trước thư mục của lệnh cũng tính là file trùng tên.
function chenThuMucLenh(dsPath, thuMuc, ten, tc) {
  const P = path.win32;
  const bo = (d) => String(d).replace(/^"|"$/g, "");
  const k = (d) => khoaSoSanh(bo(d));
  const cua = new Set(thuMuc.map(k));
  const coSan = new Set(dsPath.map(k));
  const ds = [...dsPath, ...thuMuc.filter((d) => !coSan.has(k(d)))];
  const dau = timTrongPath(ten, { ...tc, pathChuoi: ds.join(";") }).find((f) => /\.(exe|com|cmd|bat)$/i.test(f));
  const tenAlias = /[\\/]/.test(ten) ? "" : /\.exe$/i.test(ten) ? ten : /\.[^.]+$/.test(ten) ? "" : `${ten}.exe`;
  const iCua = ds.findIndex((d) => cua.has(k(d)));
  const iAlias = tenAlias && tc.coMuc ? ds.findIndex((d, i) => i < iCua && !cua.has(k(d)) && tc.coMuc(P.join(bo(d), tenAlias))) : -1;
  let doiThu = dau && !cua.has(k(P.dirname(dau))) ? ds.findIndex((d) => k(d) === k(P.dirname(dau))) : -1;
  if (iAlias >= 0 && (doiThu < 0 || iAlias < doiThu)) doiThu = iAlias;
  if (doiThu < 0) return ds;
  const khac = ds.filter((d) => !cua.has(k(d)));
  const i = khac.findIndex((d) => k(d) === k(ds[doiThu]));
  return i < 0 ? ds : [...khac.slice(0, i), ...thuMuc, ...khac.slice(i)];
}

// Tìm file thực thi thật cho một lệnh. Linux/macOS: giữ nguyên tên lệnh (hệ điều hành tự tìm theo PATH).
// Windows: PATH hiện tại → PATH mới nhất trong registry → vị trí cài đặt chuẩn. Kết quả có `thuMuc` (các thư mục lệnh
// cần). Tìm thấy ngoài PATH hiện tại thì kèm `pathMoi` (PATH cũ + PATH mới + thư mục của lệnh) cho tiến trình con, để nó
// cũng thấy git, node… cài sau khi mở app.
// Không thấy ở đâu: { khongThay: true } — chayTienTrinh báo "chưa cài" thay vì đưa cho cmd.exe.
function giaiLenh(lenhDayDu, tuyChon) {
  const [lenhGoc, ...thamSoDau] = tachLenh(lenhDayDu);
  if (!lenhGoc) return null;
  const tc = tuyChonTim(tuyChon);
  if (tc.nenTang !== "win32") return { file: lenhGoc, thamSoDau, shell: false };
  const P = path.win32;
  // Lệnh tự đặt có thể viết kiểu cmd.exe (%USERPROFILE%\.local\bin\claude.exe): mở rộng biến môi trường rồi mới tìm.
  // Trừ khi chính đường dẫn nguyên văn là file có thật (file chọn bằng "Chọn file…" nằm trong thư mục tên có "%…%", vd.
  // thư mục "%APPDATA%" mà npm đặt prefix sai tạo ra): mở rộng thì thành đường dẫn khác, không còn là file đã chọn.
  const chuongTrinh = lenhGoc.includes("%") && P.isAbsolute(lenhGoc) && tc.laFile(lenhGoc) ? lenhGoc : moRongBien(lenhGoc, bangBien(tc.env));
  if (/\.(exe|com)$/i.test(chuongTrinh) && tc.laFile(chuongTrinh)) return { file: chuongTrinh, thamSoDau, shell: false, thuMuc: [P.dirname(chuongTrinh)] };
  const ten = P.basename(chuongTrinh)
    .replace(/\.(exe|com|cmd|bat)$/i, "")
    .toLowerCase();
  const dsCu = String(layBien(tc.env, "PATH") || "")
    .split(";")
    .filter(Boolean);
  const ds1 = timTrongPath(chuongTrinh, { ...tc, pathChuoi: dsCu.join(";") });
  const tot1 = chonUngVien(ds1, ten, thamSoDau, tc);
  if (tot1) return tot1;
  const khongThay = { file: chuongTrinh, thamSoDau, shell: false, khongThay: true };
  if (/[\\/]/.test(chuongTrinh)) return chonUngVien(ds1, ten, thamSoDau, tc, true) || khongThay;
  const daCo = new Set(dsCu.map(khoaSoSanh));
  const dsReg = pathTuRegistry(tc).filter((d) => !daCo.has(khoaSoSanh(d)));
  const dsThem = noiDs(dsReg, thuMucBietTruoc(ten, tc)).filter((d) => !daCo.has(khoaSoSanh(d)));
  const ds2 = timTrongPath(chuongTrinh, { ...tc, pathChuoi: dsThem.join(";") });
  const ngoaiPath = (kq) => ({ ...kq, pathMoi: chenThuMucLenh(noiDs(dsCu, dsReg), kq.thuMuc, chuongTrinh, tc).join(";") });
  const tot2 = chonUngVien(ds2, ten, thamSoDau, tc);
  if (tot2) return ngoaiPath(tot2);
  const sau1 = chonUngVien(ds1, ten, thamSoDau, tc, true);
  if (sau1) return sau1;
  const sau2 = chonUngVien(ds2, ten, thamSoDau, tc, true);
  return sau2 ? ngoaiPath(sau2) : khongThay;
}

// Biến môi trường cho cửa sổ lệnh app mở (Cài đặt, Đăng nhập, Mở terminal): PATH mới nhất trong registry để công cụ cài
// sau lúc mở app vẫn gõ được (vd. npm ngay sau khi cài Node), và thư mục của file app đã chọn được chen vào PATH để
// cmd.exe trong cửa sổ — vốn tìm theo PATH — chạy đúng file đó (không phải claude.exe của Claude Desktop…).
// lenhGiai: lệnh dùng để tìm file (mặc định chính `lenh`); cửa sổ gõ tên lệnh trần cho lệnh tự đặt trỏ tới file của công cụ
// (xem cuaSoLenh) thì đây là lệnh tự đặt đó.
function moiTruongChoLenh(lenh, tuyChon, lenhGiai = lenh) {
  const tc = tuyChonTim(tuyChon);
  const env = { ...tc.env };
  if (tc.nenTang !== "win32") return env;
  ghepPathRegistry(env, tuyChon);
  try {
    const giai = giaiLenh(lenhGiai, tuyChon);
    if (giai?.thuMuc?.length) {
      const dsPath = String(layBien(env, "PATH") || "")
        .split(";")
        .filter(Boolean);
      datPath(env, chenThuMucLenh(dsPath, giai.thuMuc, moRongBien(tachLenh(lenh)[0], bangBien(tc.env)), tc).join(";"), "win32");
    }
  } catch {
    // giữ env đã ghép PATH registry
  }
  return env;
}

// Windows: lệnh tự đặt là ĐƯỜNG DẪN tới chính file của công cụ (vd. "Chọn file…" lưu "C:\…\claude.exe"), có thể kèm tham
// số. Trả về phần sau đường dẫn (giữ nguyên chữ gốc; "" nếu không có) để cửa sổ cmd gõ tên lệnh trần ("claude …") — PATH
// của cửa sổ (moiTruongChoLenh) dẫn tới đúng file đó. Dán nguyên đường dẫn vào "cmd /k" thì thư mục có ( ) & ^ % bị
// cmd.exe cắt / mở rộng sai (vd. "C:\Program Files (x86)\…" thành "C:\Program"). null: không phải trường hợp này.
function thamSoSauFileCongCu(lenhRieng, eng, tc) {
  const P = path.win32;
  const m = /^(?:"([^"]+)"|([^\s"']+))(\s[\s\S]*)?$/.exec(String(lenhRieng || "").trim());
  if (!m) return null;
  const chuongTrinh = m[1] ?? m[2];
  if (!/[\\/]/.test(chuongTrinh) || !P.isAbsolute(chuongTrinh)) return null;
  const file = timTrongPath(chuongTrinh, tc).find((f) => /\.(exe|com|cmd|bat)$/i.test(f));
  if (!file || LOAI_TRU[eng.lenh]?.test(file.replace(/\//g, "\\"))) return null;
  if (P.basename(file).replace(/\.(exe|com|cmd|bat)$/i, "").toLowerCase() !== eng.lenh) return null;
  // Trong thư mục đó, tìm tên trần (như cmd.exe, theo PATHEXT) phải ra đúng file này: chọn claude.cmd mà cạnh nó có
  // claude.exe thì không đổi.
  const theoTen = timTrongPath(eng.lenh, { ...tc, pathChuoi: P.dirname(file) }).find((f) => /\.(exe|com|cmd|bat)$/i.test(f));
  if (!theoTen || khoaSoSanh(theoTen) !== khoaSoSanh(file)) return null;
  return m[3] || "";
}

// Cửa sổ lệnh app mở cho người dùng tự thao tác: "cai-dat" (Cài đặt), "cap-nhat" (Cập nhật), "dang-nhap" (Đăng nhập),
// "terminal" (Mở terminal). Trả về { lenh, tieuDe, env } để main.js mở (cửa sổ ở lại sau khi lệnh chạy xong, như Cài đặt).
// Cập nhật: công cụ tự cập nhật được (Claude Code, Codex, DeepSeek = Claude Code) chạy "<lệnh công cụ> update" — đúng lệnh
// Mở terminal dùng (file app tìm ra / Lệnh tự đặt); công cụ khác chạy lệnh cập nhật riêng (npm, bộ cài chính thức).
function cuaSoLenh(loai, cauHinh, tuyChon) {
  const eng = engineCua(cauHinh);
  const lenhRieng = (cauHinh?.lenh || "").trim();
  const tc = tuyChonTim(tuyChon);
  // Lệnh tự đặt trỏ thẳng tới file của công cụ: cửa sổ gõ tên lệnh trần, PATH tìm theo lệnh tự đặt (thamSoSauFileCongCu).
  const sau = tc.nenTang === "win32" && lenhRieng ? thamSoSauFileCongCu(lenhRieng, eng, tc) : null;
  const lenhCongCu = sau === null ? lenhCua(cauHinh) : `${eng.lenh}${sau}`;
  let lenh = lenhCongCu;
  let tieuDe = eng.ten;
  // Cửa sổ chạy chính công cụ (PATH tìm theo Lệnh tự đặt) hay một lệnh riêng (cài / cập nhật bằng npm, bộ cài).
  let chayCongCu = true;
  if (loai === "cai-dat") {
    lenh = eng.caiDat;
    tieuDe = `Cai ${eng.ten}`;
    chayCongCu = false;
  } else if (loai === "cap-nhat") {
    tieuDe = `Cap nhat ${eng.ten}`;
    if (eng.lenhCapNhat) lenh = `${lenhCongCu} ${eng.lenhCapNhat}`;
    else {
      lenh = eng.capNhat || eng.caiDat;
      chayCongCu = false;
    }
  } else if (loai === "dang-nhap") {
    // Lệnh tự đặt kiểu khác (kèm tham số riêng, chạy qua chương trình khác…): mở chính lệnh đó. Chỉ là file của công cụ
    // (vd. chọn bằng "Chọn file…"): dùng lệnh đăng nhập như mặc định.
    lenh = lenhRieng && lenhRieng !== eng.lenh && sau !== "" ? lenhCongCu : eng.dangNhap;
    tieuDe = `Dang nhap ${eng.ten}`;
    // Lệnh đăng nhập riêng chỉ có từ một bản (claude auth login: Claude Code 2.1.41). Biết chắc bản trên máy cũ hơn thì mở
    // chính công cụ: chưa đăng nhập thì nó tự hiện màn hình đăng nhập, đã đăng nhập mà hết hạn thì gõ /login.
    const pb = lenh === eng.dangNhap && eng.dangNhapTuBan ? phienBanDaBiet(lenhCua(cauHinh), tuyChon) : null;
    if (pb && !duPhienBan(pb, eng.dangNhapTuBan)) {
      lenh = lenhCongCu;
      tieuDe = `Dang nhap ${eng.ten} - go /login`;
    }
  }
  return { lenh, tieuDe, env: moiTruongChoLenh(lenh, tuyChon, sau !== null && chayCongCu ? lenhRieng : lenh) };
}

function chayTienTrinh(giai, thamSo, tuyChon = {}) {
  // Không tìm thấy lệnh ở đâu: báo như hệ điều hành (ENOENT) để giaiThichLoi nói "chưa cài".
  if (giai.khongThay) throw Object.assign(new Error(`Không tìm thấy lệnh "${giai.file}" trên máy (ENOENT).`), { code: "ENOENT" });
  const tatCa = [...giai.thamSoDau, ...thamSo];
  const tc = giai.pathMoi ? { ...tuyChon, env: datPath({ ...(tuyChon.env || process.env) }, giai.pathMoi) } : tuyChon;
  if (giai.shell) {
    // cmd.exe cắt dòng lệnh ở ký tự xuống dòng → các cờ phía sau bị mất. Không chạy kiểu này.
    if (tatCa.some((t) => /[\r\n]/.test(String(t))))
      throw new Error("Không chạy được qua cmd.exe với câu hỏi nhiều dòng. Vào Kết nối AI → Nâng cao, đặt Lệnh trỏ thẳng tới file .exe của công cụ.");
    const dong = [trichDanCmd(giai.file), ...tatCa.map(trichDanCmd)].join(" ");
    return spawn(dong, { ...tc, shell: true, windowsHide: true });
  }
  return spawn(giai.file, tatCa, { ...tc, shell: false, windowsHide: true, detached: !LA_WINDOWS });
}

function dungTienTrinh(child) {
  if (!child || child.pid === undefined) return;
  if (LA_WINDOWS) {
    if (child.exitCode === null) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {});
    return;
  }
  // POSIX: luôn gửi cho cả nhóm (cháu chắt còn giữ ống dẫn vẫn bị dừng), rồi SIGKILL nếu vẫn còn.
  const gui = (tinHieu) => {
    try {
      process.kill(-child.pid, tinHieu);
    } catch {
      try {
        if (child.exitCode === null) child.kill(tinHieu);
      } catch {
        // đã thoát
      }
    }
  };
  gui("SIGTERM");
  setTimeout(() => gui("SIGKILL"), 3000).unref?.();
}

function catNgan(s, n = 160) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

// Mô tả ngắn một lần gọi công cụ cho giao diện.
function moTaCongCu(ten, input) {
  const i = input && typeof input === "object" ? input : {};
  const giaTri =
    i.command ??
    i.cmd ??
    i.file_path ??
    i.absolute_path ??
    i.path ??
    i.notebook_path ??
    i.pattern ??
    i.url ??
    i.query ??
    i.description ??
    i.prompt ??
    (Object.keys(i).length ? JSON.stringify(i) : "");
  return catNgan(Array.isArray(giaTri) ? giaTri.join(" ") : giaTri);
}

const TEN_CONG_CU = {
  Read: "Đọc file",
  read_file: "Đọc file",
  read_many_files: "Đọc nhiều file",
  Write: "Tạo file",
  write_file: "Tạo file",
  Edit: "Sửa file",
  MultiEdit: "Sửa file",
  replace: "Sửa file",
  NotebookEdit: "Sửa notebook",
  Bash: "Chạy lệnh",
  PowerShell: "Chạy PowerShell",
  run_shell_command: "Chạy lệnh",
  Glob: "Tìm file",
  glob: "Tìm file",
  Grep: "Tìm trong file",
  grep_search: "Tìm trong file",
  list_directory: "Xem thư mục",
  LS: "Xem thư mục",
  WebFetch: "Mở trang web",
  web_fetch: "Mở trang web",
  WebSearch: "Tìm trên web",
  google_web_search: "Tìm trên web",
  Task: "Giao việc cho trợ lý phụ",
  Agent: "Giao việc cho trợ lý phụ",
  invoke_agent: "Giao việc cho trợ lý phụ", // Gemini CLI
  TodoWrite: "Lập danh sách việc",
};

function tenDep(ten) {
  if (TEN_CONG_CU[ten]) return TEN_CONG_CU[ten];
  const mcp = /^mcp__([^_]+(?:[-_][^_]+)*?)__(.+)$/.exec(ten || "");
  if (mcp) return `${tenMayChu(mcp[1])}: ${mcp[2]}`;
  return ten || "Công cụ";
}

function tenMayChu(ten) {
  if (ten === "trinh-duyet") return "Trình duyệt";
  if (ten === "man-hinh") return "Màn hình";
  return ten;
}

// ---------------------------------------------------------------- điều khiển máy tính (MCP)

// Endpoint CDP của trình duyệt riêng do tiến trình chính mở cho phòng (trinh-duyet.js, gán vào phong.trinhDuyetCdp sau
// khi bỏ mọi giá trị giao diện gửi lên). Kiểm lại ở đây: chỉ đúng cổng cục bộ của một trình duyệt, không gì khác.
const DIA_CHI_CDP = /^ws:\/\/127\.0\.0\.1:\d{1,5}\/devtools\/browser\/[0-9a-f-]{36}$/;
function diaChiCdpHopLe(s) {
  if (typeof s !== "string" || !DIA_CHI_CDP.test(s)) return null;
  const cong = Number(/:(\d+)\//.exec(s)[1]);
  return cong >= 1 && cong <= 65535 ? s : null;
}

// Ngưỡng dung lượng thư mục file tự đặt tên của mỗi phòng (Playwright MCP --output-max-size).
const RA_TOI_DA = 200 * 1024 * 1024;

// Gốc các thư mục chạy của máy chủ trình duyệt (thư mục ra của từng phòng, .npx-goc). Bình thường nằm trong dữ liệu app.
// Windows có AppData\Roaming chuyển hướng lên máy chủ (\\máy\chia-sẻ\…): cmd.exe không "cd" vào được đường dẫn mạng, nên
// dùng %LOCALAPPDATA% (không bao giờ bị chuyển hướng). KHÔNG dùng %TEMP%: sandbox ✏️ của Codex ghi được vào đó, mà npm đặt
// node_modules\.bin của MỌI thư mục cha của thư mục ra lên PATH. Không có thư mục cục bộ dùng được → null (tắt 🌐).
function thuMucChayTrinhDuyet(thuMucApp, tuyChon) {
  const tc = { nenTang: process.platform, env: process.env, ...(tuyChon || {}) };
  const laMang = (p) => /^[\\/]{2}/.test(p);
  const goc = path.join(thuMucApp, "trinh-duyet");
  if (tc.nenTang !== "win32" || !laMang(goc)) return goc;
  const cucBo = tc.env.LOCALAPPDATA;
  if (!cucBo || laMang(cucBo) || !path.win32.isAbsolute(cucBo)) return null;
  return path.win32.join(cucBo, "Xom Tro AI", "trinh-duyet");
}

// a là chính b hoặc thư mục cha của b (Windows: không phân biệt hoa thường).
function laChaHoacChinh(a, b, win) {
  const p = win ? path.win32 : path.posix;
  const rel = p.relative(p.resolve(a), p.resolve(b));
  return rel === "" || (!rel.startsWith("..") && !p.isAbsolute(rel));
}

// Thư mục ra = thư mục hiện tại và workspace của máy chủ trình duyệt ở 👁 / ✏️, nên AI ghi được file vào đây (tham số
// `filename`). npm (lúc chạy npx) đặt <thư mục hiện tại>/node_modules/.bin lên PATH trước PATH hệ thống rồi mới tìm "node":
// một node.cmd AI ghi vào ra/node_modules/.bin sẽ được chạy thay node thật ở lần khởi động sau. Chặn tận gốc:
//  - "node_modules" trong ra luôn là một FILE: không tạo được thư mục con nào dưới nó; công cụ trình duyệt ghi đè được nội
//    dung nhưng không xóa / đổi tên được;
//  - file tự đặt tên (ảnh chụp…) vào thư mục con "tep" (--output-dir): cơ chế dọn khi quá ngưỡng (--output-max-size) xóa
//    file cũ nhất TRONG thư mục output — file chặn nằm ngoài nên không bao giờ bị dọn;
//  - ".npmrc" luôn là một THƯ MỤC: npx.cmd (npm-prefix.js) đọc .npmrc của thư mục hiện tại khi tìm prefix — thư mục thì npm
//    bỏ qua, và công cụ trình duyệt không ghi file đè lên thư mục được; package.json lạ bỏ đi.
// Trả về thư mục "tep".
function chuanBiThuMucRa(ra) {
  fs.mkdirSync(ra, { recursive: true });
  const lstat = (f) => {
    try {
      return fs.lstatSync(f);
    } catch {
      return null;
    }
  };
  const chan = path.join(ra, "node_modules");
  const st = lstat(chan);
  if (st && !st.isFile()) fs.rmSync(chan, { recursive: true, force: true });
  if (!st || !st.isFile()) fs.writeFileSync(chan, "Xom Tro AI: file chan (khong xoa).\n");
  fs.rmSync(path.join(ra, "package.json"), { force: true, recursive: true });
  const laThuMuc = (ten) => {
    const f = path.join(ra, ten);
    const st2 = lstat(f);
    if (st2 && !st2.isDirectory()) fs.rmSync(f, { recursive: true, force: true });
    fs.mkdirSync(f, { recursive: true });
    return f;
  };
  laThuMuc(".npmrc");
  return laThuMuc("tep");
}

// Lý do lượt này KHÔNG được bật máy chủ trình duyệt dù phòng bật 🌐 ("" = được). ctx: { quyen, cwd, thuMucThem, mayTinh }.
// Dùng cả ở tiến trình chính (trinh-duyet.js damBao: khỏi mở trình duyệt vô ích).
//  - không có thư mục chạy cục bộ dùng được (AppData trên ổ mạng, không có %LOCALAPPDATA%);
//  - ✏️ Sửa file: AI ghi được vào thư mục làm việc (và thư mục phụ). Nếu đó là thư mục CHA của dữ liệu app (vd. thư mục
//    người dùng C:\Users\…), AI cắm được <thư mục>\node_modules\.bin\node.cmd — npm đặt node_modules\.bin của mọi thư mục
//    cha lên PATH khi chạy máy chủ trình duyệt → lệnh tùy ý ngoài sandbox.
function lyDoChanTrinhDuyet(ctx, thuMucApp, tuyChon) {
  if (!ctx?.mayTinh?.trinhDuyet || ctx.quyen === "chat") return "";
  const tc = { nenTang: process.platform, env: process.env, ...(tuyChon || {}) };
  const gocChay = thuMucChayTrinhDuyet(thuMucApp, tc);
  if (!gocChay) return "⚠️ Lượt này AI không có 🌐 Trình duyệt: thư mục dữ liệu của Windows nằm trên ổ mạng và không có thư mục cục bộ (%LOCALAPPDATA%) để chạy trình duyệt an toàn.";
  if (ctx.quyen !== "sua") return "";
  const win = tc.nenTang === "win32";
  const cha = [ctx.cwd, ...(ctx.thuMucThem || [])].find((d) => typeof d === "string" && d && laChaHoacChinh(d, gocChay, win));
  return cha
    ? `⚠️ Lượt này AI không có 🌐 Trình duyệt: thư mục làm việc (${cha}) chứa cả dữ liệu của app, nên ở ✏️ Sửa file AI có thể cài lệnh chạy lúc mở trình duyệt. Chọn một thư mục con (vd. Documents\\dự án), hoặc dùng 👁 Chỉ đọc / ⚡ Toàn quyền.`
    : "";
}

// Hai máy chủ MCP dùng chung cho mọi AI: Playwright (trình duyệt) và Windows-MCP (chuột, bàn phím, màn hình).
// tuyChon (cho kiểm thử): { nenTang, env }.
function mayChuMcp(ctx, thuMucApp, tuyChon) {
  const ds = {};
  if (ctx.quyen === "chat") return ds;
  const tc = { nenTang: process.platform, env: process.env, ...(tuyChon || {}) };
  const win = tc.nenTang === "win32";
  // Windows: npx là file .cmd nên chạy qua cmd.exe, mà cmd.exe (và việc tìm "cmd") mặc định tìm lệnh trong thư mục hiện
  // tại TRƯỚC PATH: gọi cmd.exe bằng đường dẫn tuyệt đối và đặt NoDefaultCurrentDirectoryInExePath (xem bên dưới).
  const gocChay = ctx.mayTinh?.trinhDuyet ? thuMucChayTrinhDuyet(thuMucApp, tc) : null;
  const vuongTd = lyDoChanTrinhDuyet(ctx, thuMucApp, tc);
  if (vuongTd) ctx.thongBao = ctx.thongBao ? `${ctx.thongBao}\n${vuongTd}` : vuongTd;
  if (ctx.mayTinh?.trinhDuyet && !vuongTd) {
    const maPhong = String(ctx.phongId || "chung").replace(/[^\w-]/g, "");
    const hoSo = path.join(thuMucApp, "trinh-duyet", maPhong);
    // Thư mục "ra" của phòng: ở 👁 / ✏️ là nơi DUY NHẤT máy chủ trình duyệt được ghi file (ảnh chụp, nhật ký, và mọi
    // tham số `filename` AI truyền vào). Xem chuanBiThuMucRa.
    const ra = path.join(gocChay, `${maPhong}-ra`);
    const tep = chuanBiThuMucRa(ra);
    // npx chạy với --prefix trỏ vào một thư mục rỗng của app (không phải thư mục ra, AI không ghi được): npx bỏ qua
    // node_modules / .npmrc ở thư mục hiện tại — gói "@playwright/mcp" giả cắm sẵn ở đó (repo tải về, hay AI ghi vào)
    // không được chạy. Tên có dấu chấm nên không trùng hồ sơ phòng nào (mã phòng chỉ có [\w-]).
    const goc = path.join(gocChay, ".npx-goc");
    fs.mkdirSync(goc, { recursive: true });
    // Có trình duyệt riêng của phòng (app tự mở, xem được trong app): MCP chỉ gắn vào qua CDP — không tự mở trình duyệt,
    // không đụng hồ sơ; thoát thì chỉ ngắt kết nối, trình duyệt và tab còn nguyên cho lượt sau.
    // Không có (mở không được): kiểu cũ — MCP tự mở Edge trên hồ sơ của phòng. Không bao giờ cả hai trên một hồ sơ.
    const cdp = diaChiCdpHopLe(ctx.trinhDuyetCdp);
    if (!cdp) fs.mkdirSync(hoSo, { recursive: true });
    const thamSo = [
      "--prefix",
      goc,
      "-y",
      "@playwright/mcp@0.0.86",
      // 👁 Chỉ đọc / ✏️ Sửa file: KHÔNG lấy thư mục phòng (roots của CLI) làm workspace — nếu không, tham số `filename`
      // của các công cụ trình duyệt (evaluate, network_request, snapshot…) ghi được .claude/settings.json, .git/hooks,
      // package.json… trong thư mục dự án, tức là chạy được lệnh tùy ý. Workspace = thư mục hiện tại = ra (bên dưới).
      // ⚡ Toàn quyền: AI vốn đã chạy được mọi lệnh, giữ workspace là thư mục phòng (lưu ảnh chụp vào dự án được).
      ...(ctx.quyen === "toan" ? [] : ["--ignore-roots"]),
      ...(cdp ? ["--cdp-endpoint", cdp, "--cdp-timeout", "15000"] : ["--browser", win ? "msedge" : "chromium", "--user-data-dir", hoSo]),
      // File tự đặt tên (ảnh chụp…) vào ra/tep: quá ngưỡng thì xóa file cũ nhất trong đó (không đụng file chặn).
      "--output-dir",
      tep,
      "--output-max-size",
      String(RA_TOI_DA),
    ];
    // 👁 / ✏️: chạy npx với thư mục hiện tại = ra (không phải thư mục phòng). ⚡ Toàn quyền: giữ thư mục hiện tại của CLI
    // (thư mục phòng) — CLI không khai roots (Codex) thì Playwright lấy thư mục hiện tại làm workspace. Ở ⚡ chỉ gói
    // @playwright/mcp và .npmrc được tách khỏi thư mục phòng (--prefix); node_modules\.bin của thư mục phòng và các thư mục
    // cha vẫn nằm trên PATH của npm — chấp nhận vì ở ⚡ AI vốn chạy được mọi lệnh trong thư mục đó.
    // Windows: qua cmd.exe theo đường dẫn tuyệt đối; /d bỏ AutoRun; NoDefaultCurrentDirectoryInExePath để cmd (và cmd con
    // của npx.cmd) không tìm lệnh trong thư mục hiện tại; npm_config_prefix (biến môi trường thắng .npmrc của dự án) để
    // npx.cmd không bị .npmrc lạ trỏ sang npx-cli.js khác.
    const vaoRa = ctx.quyen !== "toan";
    const env = { npm_config_prefix: goc };
    ds["trinh-duyet"] = win
      ? {
          command: path.win32.join(thuMucWindows(tc.env), "System32", "cmd.exe"),
          args: ["/d", "/c", ...(vaoRa ? ["cd", "/d", ra, "&&"] : []), "npx", ...thamSo],
          env: { ...env, NoDefaultCurrentDirectoryInExePath: "1" },
        }
      : vaoRa
        ? { command: "/bin/sh", args: ["-c", 'cd "$1" && shift && exec npx "$@"', "sh", ra, ...thamSo], env }
        : { command: "npx", args: thamSo, env };
  }
  if (ctx.mayTinh?.manHinh) {
    const env = { ANONYMIZED_TELEMETRY: "false" };
    // Chỉ đọc: chỉ được NHÌN màn hình. Sửa file: thêm chuột/bàn phím nhưng không mở chương trình, không tắt tiến trình,
    // không PowerShell/Registry/FileSystem (những thứ đó bỏ qua mọi giới hạn). Toàn quyền: đủ công cụ.
    if (ctx.quyen === "doc") env.WINDOWS_MCP_TOOLS = "Snapshot,Screenshot,Scrape,DisplayInventory,ControlStatus";
    else if (ctx.quyen !== "toan") env.WINDOWS_MCP_EXCLUDE_TOOLS = "PowerShell,Registry,FileSystem,App,Process,Shortcut";
    const uvx = win ? giaiLenh("uvx", tuyChon) : null;
    ds["man-hinh"] = { command: uvx && !uvx.khongThay && !uvx.shell ? uvx.file : "uvx", args: ["windows-mcp", "serve"], env };
  }
  return ds;
}

// Công cụ MCP vượt khỏi mức quyền của phòng: chỉ ⚡ Toàn quyền được dùng. "browser_run_code_unsafe" của Playwright MCP
// chạy JavaScript tùy ý trong chính tiến trình máy chủ MCP (tài liệu của nó ghi: tương đương chạy chương trình trên
// máy) — ở 👁 Chỉ đọc / ✏️ Sửa file mà để AI tự gọi thì mức quyền mất tác dụng.
const CONG_CU_MCP_CAM = { "trinh-duyet": ["browser_run_code_unsafe"] };

// [[máy chủ, [công cụ…]]…] phải chặn với phòng này (chỉ những máy chủ phòng đang bật).
function congCuMcpCam(ctx) {
  if (ctx.quyen === "toan") return [];
  return Object.keys(ctx.mcp || {})
    .filter((ten) => CONG_CU_MCP_CAM[ten])
    .map((ten) => [ten, CONG_CU_MCP_CAM[ten]]);
}

function tomlChuoi(s) {
  return JSON.stringify(String(s));
}

// File tạm của một lần chạy (cài đặt, cấu hình MCP, câu trả lời Codex…), xóa khi lần chạy kết thúc. Tên riêng cho MỖI lần
// chạy chứ không chỉ theo maYeuCau: main.js hỏi lại NGAY với cùng maYeuCau khi phiên cũ không mở lại được, và việc xóa
// (bất đồng bộ) file của lần trước không được trúng file lần sau vừa ghi.
function fileTamChay(ctx, tienTo, duoi) {
  const file = path.join(ctx.thuMucTam, `${tienTo}-${ctx.maYeuCau}-${ctx.maChay}${duoi}`);
  ctx.fileTam.push(file);
  return file;
}

// Mốc thời gian có thể là giây (epoch) hoặc mili-giây hoặc chuỗi ISO → mili-giây.
function thoiDiemMs(x) {
  if (x === null || x === undefined || x === "") return null;
  if (typeof x === "number") return x < 1e12 ? x * 1000 : x;
  const t = Date.parse(x);
  return Number.isFinite(t) ? t : null;
}

const TRANG_THAI_AGENT_CODEX = { pending_init: "dang", running: "dang", completed: "xong", errored: "loi", not_found: "loi", interrupted: "dung", shutdown: "dung" };

// Codex: mỗi agent con là một "thread"; collab_tool_call mang trạng thái của chúng. Agent đẻ agent: thread gọi spawn_agent
// (sender_thread_id) là cha của các thread được đẻ ra, trừ khi đó là thread chính của lượt (tt.threadChinh, từ
// thread.started) — agent cấp một không có cha. wait / send_input / close_agent không đổi cha (người gọi chưa chắc là cha).
function phatAgentCodex(it, phat, tt) {
  const states = it.agents_states || {};
  const ids = new Set([...(it.receiver_thread_ids || []), ...Object.keys(states)]);
  const nguoiGoi = it.sender_thread_id;
  const cha = it.tool === "spawn_agent" && nguoiGoi && nguoiGoi !== tt?.threadChinh ? nguoiGoi : undefined;
  for (const id of ids) {
    const st = states[id];
    const trangThai = st ? TRANG_THAI_AGENT_CODEX[st.status] || "dang" : it.status === "failed" ? "loi" : "dang";
    phat({ loai: "agent", id, ten: it.tool === "spawn_agent" && it.prompt ? catNgan(it.prompt, 120) : undefined, kieu: "codex", ...(cha && cha !== id ? { cha } : {}), trangThai, tomTat: st?.message ? catNgan(st.message, 300) : "" });
  }
}

// ---------------------------------------------------------------- Ultracode (Claude Code)
// Ultracode = Claude tự dựng "dynamic workflow": lập kế hoạch rồi chia việc cho nhiều agent chạy song song. Là công tắc
// riêng (caiDat.ai.claude.ultracode), dùng kèm MỌI mức nỗ lực — như khóa "ultracode" trong cài đặt của Claude Code. Dữ liệu
// cũ lưu nó như một mức nỗ lực (effort "ultracode") = mức Tối đa + bật Ultracode. App bật nó bằng file cài đặt riêng cho
// lần chạy (--settings <file>: {"ultracode":true}). Không truyền JSON thẳng trong dòng lệnh vì shim .cmd đi qua cmd.exe
// làm hỏng dấu ngoặc kép. Workflow phải được cho phép rõ ràng (--allowedTools … Workflow), nếu không Claude chỉ được nhắc
// dùng một công cụ nó không gọi được.

const MA_HOI_ULTRACODE = "pca-ultracode";

// Việc nền mà Claude Code chờ xong rồi tự chạy thêm một lượt (workflow của Ultracode, agent con chạy nền).
// Lệnh shell chạy nền (dev server…) không tính: có thể chạy mãi.
const VIEC_NEN_CHO = new Set(["local_workflow", "local_agent"]);
function laViecNenPhaiCho(x) {
  return !!x && VIEC_NEN_CHO.has(x.task_type) && !x.off_host && !x.ambient;
}

const TRANG_THAI_AGENT_WF = { done: "xong", completed: "xong", error: "loi", failed: "loi", killed: "dung", stopped: "dung", cancelled: "dung" };

// Câu trả lời của một lượt Claude Code từ các "result" ({ text } hoặc { loi }), theo thứ tự nhận: chỉ có một → chính nó;
// có lượt tự chạy tiếp (mỗi workflow / agent nền xong là một lượt) → ghép các result thành công SAU result đầu (result
// đầu thường chỉ là "đã khởi chạy workflow…"), bỏ trùng, để không mất kết quả của agent nào.
function ghepKetQua(ds) {
  const tot = ds.map((k, i) => ({ ...k, i })).filter((k) => !k.loi && String(k.text ?? "").trim());
  const sau = tot.filter((k) => k.i > 0);
  const ra = [];
  for (const k of sau.length ? sau : tot) if (!ra.includes(k.text.trim())) ra.push(k.text.trim());
  return ra.join("\n\n");
}

// account của initialize (Claude Code mới): đăng nhập bằng tài khoản Claude thì có email / tokenSource / apiKeySource
// hoặc gói Pro/Max/Team/Enterprise; chưa đăng nhập thì không có gì ngoài gói mặc định "Claude API".
// Không có account (bản cũ) hoặc dùng nhà cung cấp khác: không kết luận (false).
function chuaDangNhap(tk) {
  if (!tk || typeof tk !== "object") return false;
  if (tk.apiProvider && tk.apiProvider !== "firstParty") return false;
  return !tk.email && !tk.tokenSource && !tk.apiKeySource && (!tk.subscriptionType || tk.subscriptionType === "Claude API");
}

function lyDoUltracode(lyDo, model) {
  if (lyDo === "cu") return "Claude Code trên máy là bản cũ, chưa có Ultracode. Bấm Cập nhật trong Kết nối AI (hoặc chạy lệnh: claude update)";
  if (lyDo === "model") return `model ${model || "đang chọn"} không hỗ trợ Ultracode — hãy chọn Opus 5.5 hoặc Sonnet 5.5`;
  return "gói hoặc tổ chức của tài khoản Claude này đang tắt dynamic workflows (tính năng Ultracode cần)";
}

// effort: mức nỗ lực lượt này chạy ("" = mặc định của model).
function thongBaoUltracode(lyDo, model, effort = "max") {
  const muc = effort ? `mức nỗ lực ${TEN_NO_LUC[effort] || effort}` : "mức nỗ lực mặc định";
  return `⚠️ Ultracode chưa bật được: ${lyDoUltracode(lyDo, model)}. Lượt này Claude vẫn làm việc bình thường ở ${muc}.`;
}

// Xét Ultracode có thật sự chạy không, từ hai nguồn: danh sách công cụ của system/init (không có "Workflow" = dynamic
// workflows đang tắt) và get_settings (applied.ultracode / ultracodeAvailable). Chỉ báo MỘT lần mỗi lượt, không coi là lỗi.
function xetUltracode(tt, phat) {
  if (!tt.ultracode || tt.thongBao) return;
  const a = tt.ucApplied;
  const congCu = tt.congCuInit;
  let lyDo = null;
  if (a && (a.loi || !("ultracodeAvailable" in a) || a.ultracodeRequested === false)) lyDo = "cu";
  else if (congCu && !congCu.includes("Workflow")) lyDo = "workflow";
  else if (a && a.ultracodeAvailable === false && congCu) lyDo = "model";
  if (!lyDo) {
    if (a?.ultracode === true) tt.ultracodeBat = true;
    return;
  }
  tt.ultracodeBat = false;
  tt.thongBao = thongBaoUltracode(lyDo, a?.model || tt.model, tt.effortChay ?? "max");
  phat({ loai: "ghi-chu", text: tt.thongBao });
}

// ---------------------------------------------------------------- Chế độ nhanh (Claude Code)
// caiDat.ai.claude.nhanh → khóa "fastMode": true trong file --settings của lần chạy (mọi mức quyền; không phải công cụ).
// Claude Code báo trạng thái thật trong system/init và result: fast_mode_state ("on" | "off" | "cooldown") và
// fast_mode_disabled_reason. Đã bật mà không "on": báo MỘT lần mỗi lượt kèm lý do (không coi là lỗi).
const LY_DO_NHANH = {
  free: "gói hiện tại không có chế độ nhanh",
  extra_usage_disabled: "tài khoản chưa bật dùng thêm (extra usage) — chế độ nhanh tính vào phần dùng thêm",
  model_not_allowed: "model này không có chế độ nhanh (chọn Opus 5.5 hoặc Fable 5.2)",
  sdk_opt_in_required: "Claude Code chưa cho bật chế độ nhanh khi app chạy nền",
  preference: "cài đặt của Claude Code đang tắt chế độ nhanh",
  not_first_party: "chế độ nhanh chỉ có khi Claude Code dùng tài khoản / API của Anthropic",
  disabled_by_env: "biến môi trường trên máy đang tắt chế độ nhanh",
  network_error: "Claude Code không kiểm tra được chế độ nhanh (lỗi mạng)",
};
function xetCheDoNhanh(tt, o, phat) {
  if (!tt.nhanh || tt.daBaoNhanh) return;
  const st = o?.fast_mode_state;
  if (typeof st !== "string" || st === "on") return;
  const lyDo = o.fast_mode_disabled_reason;
  // "pending": Claude Code còn đang xét — chờ trạng thái ở result.
  if (lyDo === "pending") return;
  tt.daBaoNhanh = true;
  // Claude Code báo "off" không kèm lý do khi model không có chế độ nhanh (Sonnet, Haiku…): nói đúng lý do đó.
  if (o.model) tt.modelNhanh = o.model;
  const khongHoTro = !lyDo && st === "off" && /sonnet|haiku/i.test(String(o.model || tt.modelNhanh || tt.model || ""));
  const chu =
    st === "cooldown" ? "chế độ nhanh đang tạm nghỉ sau khi chạm giới hạn tốc độ" : LY_DO_NHANH[khongHoTro ? "model_not_allowed" : lyDo] || (lyDo ? `lý do: ${lyDo}` : "chưa rõ lý do");
  phat({ loai: "ghi-chu", text: `⚡ Chế độ nhanh chưa bật được: ${chu}. Lượt này Claude trả lời ở tốc độ thường.` });
}

// Kết quả get_settings → { hoTro, lyDo, model, text } cho hộp Kết nối AI. dsModel = models của initialize: model có
// mức nỗ lực "xhigh" thì hỗ trợ Ultracode (khi đó "không dùng được" nghĩa là dynamic workflows đang tắt).
// taiKhoan = account của initialize: get_settings chỉ nói về cài đặt + model, không nói đã đăng nhập chưa.
function ketQuaUltracode(r, dsModel, modelChon, taiKhoan) {
  const a = r?.subtype === "success" ? r.response?.applied || {} : null;
  if (!a || !("ultracodeAvailable" in a)) return { hoTro: false, lyDo: "cu", model: "", text: `${lyDoUltracode("cu")}.` };
  const model = a.model || "";
  if (chuaDangNhap(taiKhoan)) return { hoTro: false, lyDo: "dang-nhap", model, text: "Claude Code chưa đăng nhập tài khoản Claude nên chưa dùng được Ultracode — bấm Đăng nhập, xong bấm Thử kết nối." };
  if (a.ultracodeAvailable === true) return { hoTro: true, lyDo: "", model, text: `Tài khoản này dùng được Ultracode${model ? ` với ${model}` : ""}.` };
  const muc = (Array.isArray(dsModel) ? dsModel : []).find((m) => m && (m.value === (modelChon || "default") || (model && (m.value === model || m.resolvedModel === model))));
  const doi = /claude-(?:opus|sonnet|haiku|fable)-(\d+)/i.exec(model);
  const modelHoTro = Array.isArray(muc?.supportedEffortLevels) ? muc.supportedEffortLevels.includes("xhigh") : !!doi && Number(doi[1]) >= 5;
  const lyDo = modelHoTro ? "workflow" : "model";
  const chu = lyDoUltracode(lyDo, model);
  return { hoTro: false, lyDo, model, text: `${chu[0].toUpperCase()}${chu.slice(1)}.` };
}

// ---------------------------------------------------------------- số agent con chạy song song
// Phòng đặt "Tối đa N agent chạy song song" (số nguyên dương bất kỳ) hoặc "Không giới hạn" trong "⚙ Tác vụ nền".
// App chỉ truyền xuống công cụ khi phòng thật sự cho chạy agent con (bật 🧩 Chia agent, hoặc Claude ở mức Ultracode),
// KHÔNG BAO GIỜ ở Chỉ trò chuyện; phòng chưa đặt gì thì giữ mặc định của công cụ.
//  - Claude Code: khối env của file --settings (lớp cờ: thắng env trong ~/.claude/settings.json; chính sách của tổ chức
//    vẫn thắng tất cả). CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS = trần của công cụ Agent (chỉ nhận dãy chữ số ≥ 1, không có
//    mức tối đa; Ultracode bỏ qua trần này). CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS = agent() chạy cùng lúc trong MỘT
//    workflow (chỉ nhận 1..256 — lớn hơn là bị BỎ QUA và quay về mặc định theo số CPU, nên app kẹp ở 256).
//    workflowSizeGuideline chỉ là lời khuyên cỡ workflow và CHỈ nhận 4 giá trị: sai một giá trị là Claude Code lặng lẽ
//    bỏ CẢ file --settings (mất luôn Ultracode và env).
//  - Codex CLI ≥ 0.145: -c agents.max_threads=N (bộ agent V1) và
//    -c features.multi_agent_v2.max_concurrent_threads_per_session=N+1 (bộ V2 mà GPT-6.x tự chọn, tính cả agent gốc).
//    Codex không có giá trị "vô hạn": dùng 1000.
//  - Gemini CLI / Antigravity: không có nút giới hạn — con số chỉ nằm trong lời nhắn.
const CLAUDE_AGENT_VO_HAN = "1000000";
const CODEX_AGENT_VO_HAN = 1000;
// Codex 0.145 mới có agents.enabled và mới áp agents.max_threads cho cả bộ V2. Bản ≤ 0.144 coi khóa lạ trong [agents]
// là tên một "vai" agent → lỗi cấu hình, codex thoát trước khi chạy lượt nào: với bản cũ hoặc chưa rõ bản, không truyền.
const CODEX_BAN_AGENT = [0, 145, 0];

function envGioiHanClaude(gh) {
  const tran = gioiHanAgent.CLAUDE_WORKFLOW_TOI_DA;
  return gh.khongGioiHan
    ? { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: CLAUDE_AGENT_VO_HAN, CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS: String(tran) }
    : { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: String(gh.so), CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS: String(Math.min(gh.so, tran)) };
}

// Cỡ workflow Claude nên nhắm tới ("small" < 5, "medium" < 10, "large" < 50 agent mỗi workflow, "unrestricted" = không
// khuyên gì): chỉ NÂNG lên cho khớp số người dùng cho phép, không bao giờ hạ. null = để mặc định của Claude Code.
function coWorkflowClaude(gh) {
  if (gh.khongGioiHan || gh.so >= 50) return "unrestricted";
  if (gh.so >= 10) return "large";
  if (gh.so >= 5) return "medium";
  return null;
}

function thamSoGioiHanCodex(gh) {
  const so = gh.khongGioiHan ? CODEX_AGENT_VO_HAN : gh.so;
  return ["-c", `agents.max_threads=${so}`, "-c", `features.multi_agent_v2.max_concurrent_threads_per_session=${so + 1}`];
}

// ---------------------------------------------------------------- phiên bản công cụ
// Cờ mới chỉ được truyền khi biết chắc bản trên máy hiểu nó. Đọc "<lệnh> --version" một lần cho mỗi file thật rồi lưu
// đệm; "Thử kết nối" (kiemTra) cũng ghi vào đây. Không đọc được → null (chưa rõ bản: không truyền cờ mới).
const HAN_PHIEN_BAN_MS = 10 * 60_000;
const HAN_PHIEN_BAN_LOI_MS = 60_000;
const QUA_GIO_PHIEN_BAN_MS = 10_000;
// Lượt chat chờ đọc phiên bản tối đa chừng này; quá thì chạy luôn như chưa rõ bản (việc đọc vẫn chạy tiếp để lần sau dùng).
const CHO_PHIEN_BAN_MS = 5_000;
const boNhoPhienBan = new Map(); // khóa lệnh → { hetHan, hua: Promise<[chính, phụ, vá] | null> }
// Phiên bản đọc được gần nhất của từng lệnh, cho chỗ cần biết NGAY mà không chờ đọc (nút Đăng nhập). Đọc lỗi → bỏ (chưa rõ).
const phienBanDaDoc = new Map(); // khóa lệnh → [chính, phụ, vá]

function nhoPhienBan(khoa, pb) {
  if (pb) phienBanDaDoc.set(khoa, pb);
  else phienBanDaDoc.delete(khoa);
}

// Phiên bản đã biết của lệnh (không chạy gì): null nếu chưa đọc lần nào / đọc lỗi / không tìm thấy lệnh.
function phienBanDaBiet(lenh, tuyChon) {
  try {
    const giai = giaiLenh(lenh, tuyChon);
    return giai && !giai.khongThay ? phienBanDaDoc.get(khoaPhienBan(giai)) || null : null;
  } catch {
    return null;
  }
}

function soPhienBan(chu) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(chu || ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// pb ≥ toiThieu? Chưa rõ bản (null) → false.
function duPhienBan(pb, toiThieu) {
  if (!pb) return false;
  for (let i = 0; i < 3; i++) if (pb[i] !== toiThieu[i]) return pb[i] > toiThieu[i];
  return true;
}

function khoaPhienBan(giai) {
  return JSON.stringify([giai.file, ...giai.thamSoDau]);
}

function ghiPhienBan(giai, pb) {
  boNhoPhienBan.set(khoaPhienBan(giai), { hetHan: Date.now() + (pb ? HAN_PHIEN_BAN_MS : HAN_PHIEN_BAN_LOI_MS), hua: Promise.resolve(pb) });
  nhoPhienBan(khoaPhienBan(giai), pb);
}

// "<lệnh> --version": số phiên bản ở dòng đầu (dòng đầu không có số = không phải câu trả lời của --version).
// Có kết quả là dừng tiến trình nếu nó chưa tự thoát.
function chayPhienBan(giai, cwd) {
  return new Promise((resolve) => {
    let child;
    try {
      child = chayTienTrinh(giai, ["--version"], { cwd, env: moiTruongSach() });
    } catch {
      return resolve(null);
    }
    let ra = "";
    let xong = false;
    const ket = (pb) => {
      if (xong) return;
      xong = true;
      clearTimeout(hen);
      if (child.exitCode === null && child.signalCode === null) dungTienTrinh(child);
      resolve(pb);
    };
    const hen = setTimeout(() => ket(null), QUA_GIO_PHIEN_BAN_MS);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      ra += String(d);
      const i = ra.indexOf("\n");
      if (i >= 0) ket(soPhienBan(ra.slice(0, i)));
    });
    child.on("error", () => ket(null));
    child.on("close", () => ket(soPhienBan(ra)));
    child.stdin.on("error", () => {});
    child.stdin.end();
  });
}

// Phiên bản của lệnh (đã giải): lấy từ bộ đệm, hoặc dùng chung lần đọc đang chạy, hoặc đọc mới.
function phienBanLenh(giai, cwd) {
  const khoa = khoaPhienBan(giai);
  const cu = boNhoPhienBan.get(khoa);
  if (cu && Date.now() < cu.hetHan) return cu.hua;
  const muc = { hetHan: Infinity, hua: null };
  muc.hua = chayPhienBan(giai, cwd).then((pb) => {
    if (boNhoPhienBan.get(khoa) === muc) {
      muc.hetHan = Date.now() + (pb ? HAN_PHIEN_BAN_MS : HAN_PHIEN_BAN_LOI_MS);
      nhoPhienBan(khoa, pb);
    }
    return pb;
  });
  boNhoPhienBan.set(khoa, muc);
  return muc.hua;
}

// ---------------------------------------------------------------- các engine

const ENGINE = {
  // ------------------------------------------------------------ Claude Code
  claude: {
    ten: "Claude Code",
    lenh: "claude",
    // File chạy để chỉ cho người dùng khi app không tự tìm ra (nút "Chọn file…" trên Windows).
    tenFileWindows: "claude.exe",
    caiDat: 'powershell -NoExit -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex"',
    dangNhap: "claude auth login",
    dangNhapTuBan: [2, 1, 41], // "claude auth login" có từ 2.1.41 (bản cũ hơn: mở claude rồi gõ /login)
    // Nút Cập nhật: "<lệnh công cụ> update" (chính file app đang dùng, kể cả Lệnh tự đặt).
    lenhCapNhat: "update",
    // Gói Pro / Max / Ultra (Max 20x đổi tên thành Ultra từ 30/10/2026). Fable 5.2 mạnh nhất nhưng Max/Ultra chỉ được dùng
    // Fable tới 50% hạn mức tuần, quá thì tính vào usage credits; Pro thì Fable luôn tính vào usage credits. Ở chế độ -p
    // (cách app chạy) Claude Code tính credits luôn, không hỏi lại → nhãn phải ghi rõ.
    models: [
      ["", "Mặc định của gói (Opus 5.5)"],
      ["opus", "Opus 5.5 — khuyên dùng, giỏi code"],
      ["sonnet", "Sonnet 5.5 — cân bằng, nhanh"],
      ["haiku", "Haiku 5.5 — nhanh, tiết kiệm"],
      ["fable", "Fable 5.2 — mạnh nhất, việc khó và dài (Max/Ultra: tới 50% hạn mức tuần rồi tính usage credits; Pro: chỉ usage credits)"],
      ["opusplan", "Opus lập kế hoạch + Sonnet làm"],
      ["claude-fable-5-1", "Fable 5.1 — đời trước (tính như Fable 5.2)"],
      ["claude-opus-5", "Opus 5 — đời trước"],
      ["claude-sonnet-5", "Sonnet 5 — đời trước"],
      ["claude-opus-4-8", "Opus 4.8 — đời cũ"],
      ["claude-haiku-4-5", "Haiku 4.5 — đời cũ, rẻ"],
    ],
    // Ultracode là công tắc riêng (ctx.chonUltracode), không phải mức nỗ lực; dữ liệu cũ effort "ultracode" vẫn nhận (= max).
    efforts: ["", "low", "medium", "high", "xhigh", "max"],
    xay(ctx) {
      const t = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
      if (ctx.model && ctx.model !== "default") t.push("--model", ctx.model);
      const cuUltracode = ctx.effort === "ultracode";
      const chonUltracode = ctx.chonUltracode === true || cuUltracode;
      // Chỉ trò chuyện = không công cụ nào (lời hứa an toàn), nên không có Workflow: giữ Ultracode tắt.
      ctx.ultracode = chonUltracode && ctx.quyen !== "chat";
      const effort = cuUltracode ? "max" : ctx.effort;
      ctx.effortChay = effort || "";
      if (effort) t.push("--effort", effort);
      // Ultracode cần Workflow (và Agent) được phép — như khi bật "Chia agent".
      const chiaAgent = ctx.chiaAgent || ctx.ultracode;
      const choPhep = [];
      const mcp = Object.keys(ctx.mcp);
      if (ctx.quyen === "chat") {
        // Không công cụ nào, kể cả MCP người dùng tự cài (--strict-mcp-config không kèm --mcp-config = không có máy chủ MCP).
        t.push("--tools", "", "--disallowedTools", "mcp__*", "--strict-mcp-config", "--permission-mode", "dontAsk");
      } else if (ctx.quyen === "doc") {
        const congCu = ["Read", "Glob", "Grep", "WebFetch", "WebSearch", "TodoWrite", "Agent", "Skill", ...(chiaAgent ? ["Workflow"] : [])];
        t.push("--tools", congCu.join(","), "--permission-mode", "dontAsk");
        choPhep.push(...congCu);
      } else if (ctx.quyen === "sua") {
        // Bật "Plugin & kết nối": chế độ auto — Claude tự đánh giá an toàn từng thao tác (kể cả gọi plugin/MCP/kết nối claude.ai).
        t.push("--permission-mode", ctx.dungKetNoi ? "auto" : "acceptEdits");
        choPhep.push("WebFetch", "WebSearch", "TodoWrite", "Agent", "Skill", ...(chiaAgent ? ["Workflow"] : []));
      } else {
        t.push("--permission-mode", "bypassPermissions");
      }
      // Lớp cài đặt từ cờ (--settings <file>: một file riêng cho mỗi lần chạy, xóa khi xong) chỉ áp dụng cho phiên này và
      // đè lên settings.json của người dùng; chính sách của tổ chức (managed settings) vẫn thắng.
      const caiDat = {};
      // Ultracode — enableWorkflows: gói Pro mặc định tắt dynamic workflows. Chỉ trò chuyện: tắt hẳn.
      if (chonUltracode) Object.assign(caiDat, ctx.ultracode ? { ultracode: true, enableWorkflows: true } : { ultracode: false });
      // Chế độ nhanh (mọi mức quyền — không phải công cụ). Claude Code báo trạng thái thật trong system/init / result.
      ctx.nhanhBat = ctx.nhanh === true;
      if (ctx.nhanhBat) caiDat.fastMode = true;
      // Số agent con chạy song song của phòng (xem phần "số agent con" ở trên). "Chia agent" còn bật từ lúc phòng ở mức
      // cao hơn thì ở Chỉ trò chuyện vẫn không truyền gì.
      const gh = ctx.quyen !== "chat" && chiaAgent ? ctx.gioiHanAgent : null;
      if (gh) {
        caiDat.env = envGioiHanClaude(gh);
        const co = coWorkflowClaude(gh);
        if (co) caiDat.workflowSizeGuideline = co;
      }
      if (Object.keys(caiDat).length) {
        const file = fileTamChay(ctx, "cai-dat", ".json");
        fs.writeFileSync(file, JSON.stringify(caiDat));
        t.push("--settings", file);
      }
      if (ctx.quyen !== "toan") for (const ten of mcp) choPhep.push(`mcp__${ten}__*`);
      // Luật chặn thắng luật cho phép: "mcp__trinh-duyet__*" ở trên không mở được công cụ chạy code tùy ý.
      const cam = congCuMcpCam(ctx).flatMap(([ten, ds]) => ds.map((c) => `mcp__${ten}__${c}`));
      if (cam.length) t.push("--disallowedTools", ...cam);
      if (choPhep.length) t.push("--allowedTools", ...choPhep);
      for (const d of ctx.thuMucThem) t.push("--add-dir", d);
      if (mcp.length) {
        const file = fileTamChay(ctx, "mcp", ".json");
        fs.writeFileSync(file, JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(ctx.mcp).map(([k, v]) => [k, { type: "stdio", ...v }])) }));
        t.push("--mcp-config", file);
      }
      if (ctx.motLan) t.push("--no-session-persistence");
      else if (ctx.phien) t.push("--resume", ctx.phien);
      else t.push("--session-id", ctx.phienMoi);
      // Ảnh người dùng gửi kèm: khối image (base64) trong tin stream-json — Claude xem được cả ở 💬 Chỉ trò chuyện.
      const anh = (ctx.anh || []).filter((a) => a?.base64 && /^image\/(png|jpeg|gif|webp)$/.test(a.mime));
      const noiDung = anh.length ? [...anh.map((a) => ({ type: "image", source: { type: "base64", media_type: a.mime, data: a.base64 } })), { type: "text", text: ctx.prompt }] : ctx.prompt;
      let stdin = `${JSON.stringify({ type: "user", message: { role: "user", content: noiDung }, parent_tool_use_id: null })}\n`;
      // Hỏi lại Ultracode có thật sự bật không (control request, không tốn lượt; trả lời qua control_response).
      if (ctx.ultracode) stdin += `${JSON.stringify({ type: "control_request", request_id: MA_HOI_ULTRACODE, request: { subtype: "get_settings" } })}\n`;
      // Kết nối bằng API key (Ultraconnector): ở chế độ -p Claude Code luôn dùng ANTHROPIC_API_KEY khi có (thay đăng nhập
      // gói tháng) — chỉ cho lần chạy này. Gói tháng: biến đã bị moiTruongSach xóa.
      const env = {};
      if (ctx.khoaApi?.ncc === "anthropic" && ctx.khoaApi.khoa) {
        env.ANTHROPIC_API_KEY = ctx.khoaApi.khoa;
        if (ctx.khoaApi.baseURL) env.ANTHROPIC_BASE_URL = ctx.khoaApi.baseURL;
      }
      return { thamSo: t, stdin, giuStdin: true, env };
    },
    doc(o, tt, phat) {
      if (o.type === "system" && o.subtype === "init") {
        tt.phien = o.session_id || tt.phien;
        // system/init mở đầu mỗi lượt. Có lại sau "result" khi đã có việc nền = lượt tiếp theo CLI tự chạy khi
        // workflow/agent nền xong: lượt chưa kết thúc.
        if (tt.coViecNen) tt.xong = false;
        if (Array.isArray(o.tools)) tt.congCuInit = o.tools;
        if (o.model) tt.model = o.model;
        xetUltracode(tt, phat);
        xetCheDoNhanh(tt, o, phat);
        // Nhãn mức nỗ lực: "<mức> · ultracode" khi Ultracode đang bật (mức nào cũng được).
        const nhanEffort = tt.ultracode && tt.ultracodeBat !== false ? [o.effort, "ultracode"].filter(Boolean).join(" · ") : o.effort;
        phat({ loai: "thong-tin", model: o.model, effort: nhanEffort, quyen: o.permissionMode, mcp: o.mcp_servers });
      } else if (o.type === "control_response" && o.response?.request_id === MA_HOI_ULTRACODE) {
        tt.ucApplied = o.response.subtype === "success" ? o.response.response?.applied || {} : { loi: true };
        xetUltracode(tt, phat);
      } else if (o.type === "system" && o.subtype === "background_tasks_changed") {
        // Danh sách ĐẦY ĐỦ việc nền còn sống (thay hẳn danh sách cũ).
        const ds = Array.isArray(o.tasks) ? o.tasks : [];
        tt.viecNen = new Set(ds.filter(laViecNenPhaiCho).map((x) => x.task_id));
        if (tt.viecNen.size) tt.coViecNen = true;
        tt.dsViecCho ??= new Set();
        for (const id of tt.viecNen) tt.dsViecCho.add(id);
        for (const x of ds) if (x?.ambient === true && x.task_id) (tt.viecAmbient ??= new Set()).add(x.task_id);
        // Bảng Agents: agent từng chạy nền mà biến mất khỏi danh sách này khi vẫn "đang chạy" là agent kẹt — giao diện đóng.
        phat({ loai: "agent-nen", ids: ds.map((x) => x?.task_id).filter(Boolean) });
      } else if (o.type === "stream_event") {
        const e = o.event || {};
        if (!o.parent_tool_use_id && e.type === "content_block_delta" && e.delta?.type === "text_delta") {
          tt.nhap += e.delta.text || "";
          phat({ loai: "chu", text: tt.daXong + tt.nhap });
        }
      } else if (o.type === "assistant") {
        const noiDung = o.message?.content || [];
        let chu = "";
        for (const b of noiDung) {
          if (b.type === "text") chu += b.text || "";
          // cha = công cụ Agent (tool_use_id) đã đẻ ra agent con đang gọi công cụ này — khớp với maCongCu của agent đó.
          if (b.type === "tool_use") phat({ loai: "buoc", id: b.id, ten: tenDep(b.name), moTa: moTaCongCu(b.name, b.input), trangThai: "dang", phu: !!o.parent_tool_use_id, cha: o.parent_tool_use_id || null });
        }
        if (!o.parent_tool_use_id) {
          if (chu) tt.daXong += `${chu}\n\n`;
          tt.nhap = "";
          phat({ loai: "chu", text: tt.daXong });
        }
      } else if (o.type === "user") {
        for (const b of o.message?.content || []) {
          if (b?.type === "tool_result") {
            const kq = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((x) => x.text || "").join(" ") : "";
            phat({ loai: "buoc", id: b.tool_use_id, trangThai: b.is_error ? "loi" : "xong", ketQua: catNgan(kq, 200) });
          }
        }
      } else if (o.type === "system" && o.subtype === "permission_denied") {
        phat({ loai: "buoc", id: o.tool_use_id || `tu-choi-${Math.random()}`, ten: tenDep(o.tool_name), moTa: "Bị chặn vì mức quyền của phòng", trangThai: "loi" });
      } else if (o.type === "system" && o.subtype === "api_retry") {
        phat({ loai: "ghi-chu", text: `Máy chủ bận, đang thử lại (${o.error || o.error_status})…` });
      } else if (o.type === "rate_limit_event" && o.rate_limit_info) {
        const r = o.rate_limit_info;
        const khoa = { five_hour: "5h", seven_day: "tuan", seven_day_opus: "tuan-opus", seven_day_sonnet: "tuan-sonnet" }[r.rateLimitType] || r.rateLimitType || "khac";
        // utilization trong sự kiện là tỉ lệ 0–1 (khác get_usage là 0–100).
        const u = typeof r.utilization === "number" ? (r.utilization <= 1 ? r.utilization * 100 : r.utilization) : null;
        phat({ loai: "han-muc", nguon: "su-kien", trangThai: r.status, cuaSo: [{ khoa, phanTram: u, datLaiLuc: thoiDiemMs(r.resetsAt) }] });
      } else if (o.type === "system" && /^task_(started|progress|updated|notification)$/.test(o.subtype || "")) {
        // Workflow / agent nền xong SAU câu trả lời tạm: CLI sẽ tự chạy thêm một lượt để trả lời tiếp — tới result của
        // lượt đó mới có câu trả lời cuối.
        if (o.subtype === "task_notification" && tt.daCoKetQua && tt.dsViecCho?.has(o.task_id)) tt.choKetQuaCuoi = true;
        // Việc "ambient" (theo dõi, dọn dẹp… — không phải hoạt động thật): không hiện, không đếm. Cờ chỉ có ở task_started /
        // task_notification / danh sách nền, nên nhớ id để bỏ cả task_progress / task_updated của nó.
        if (o.ambient === true && o.task_id) (tt.viecAmbient ??= new Set()).add(o.task_id);
        if (tt.viecAmbient?.has(o.task_id)) return;
        const trangThai = { task_started: "dang", task_progress: "dang" }[o.subtype] || { completed: "xong", failed: "loi", killed: "dung", stopped: "dung", paused: "dung", running: "dang", pending: "dang" }[o.status || o.patch?.status] || "dang";
        phat({
          loai: "agent",
          id: o.task_id,
          ten: o.description || o.patch?.description,
          kieu: o.workflow_name ? `workflow: ${o.workflow_name}` : o.subagent_type || o.task_type || "",
          cha: o.parent_task_id || null,
          // tool_use_id của công cụ Agent / Workflow đã chạy việc này: khớp với 'cha' của các bước do agent này gọi.
          maCongCu: o.tool_use_id,
          loaiViec: o.task_type, // local_agent | local_workflow | local_bash | …
          trangThai,
          tokens: o.usage?.total_tokens,
          congCu: o.usage?.tool_uses,
          thoiGianMs: o.usage?.duration_ms,
          congCuCuoi: o.last_tool_name,
          tomTat: o.summary || o.patch?.error || "",
        });
        // Từng agent bên trong một workflow (Ultracode): hiện như agent con của workflow trong "Tác vụ nền". Khóa theo
        // index (CLI cũng gộp theo type:index): agent phải xếp hàng được báo trước khi có agentId, rồi mới có agentId.
        for (const w of Array.isArray(o.workflow_progress) ? o.workflow_progress : []) {
          if (w?.type !== "workflow_agent") continue;
          phat({
            loai: "agent",
            id: `${o.task_id}/${w.index ?? w.agentId}`,
            ten: w.label || catNgan(w.promptPreview, 120) || "Agent",
            kieu: w.model ? `workflow · ${w.model}` : "workflow",
            cha: o.task_id,
            trangThai: TRANG_THAI_AGENT_WF[w.state] || "dang",
            tokens: w.tokens,
            congCu: w.toolCalls,
            thoiGianMs: w.durationMs,
            tomTat: w.resultPreview ? catNgan(w.resultPreview, 300) : "",
          });
        }
      } else if (o.type === "result") {
        // Có thể có nhiều "result": workflow/agent chạy nền xong thì CLI tự chạy thêm lượt và trả lời lại (mỗi việc nền
        // một lượt). Câu trả lời ghép từ các result (ghepKetQua); tt.loi = result CUỐI bị lỗi.
        tt.xong = true;
        tt.daCoKetQua = true;
        tt.choKetQuaCuoi = false;
        tt.phien = o.session_id || tt.phien;
        const loi = o.is_error || (o.subtype && o.subtype !== "success") ? o.result || (o.errors || []).join("\n") || o.subtype || "Lỗi" : null;
        (tt.dsKetQua ??= []).push(loi ? { loi } : { text: String(o.result ?? "") });
        tt.loi = loi;
        tt.cuoi = ghepKetQua(tt.dsKetQua);
        tt.dongStdin?.();
        xetUltracode(tt, phat);
        xetCheDoNhanh(tt, o, phat);
        if (tt.viecNen?.size) phat({ loai: "ghi-chu", text: "Workflow / agent con đang chạy nền — Claude sẽ trả lời tiếp khi chúng xong…" });
      }
    },
  },

  // ------------------------------------------------------------ Codex CLI (ChatGPT)
  codex: {
    ten: "Codex CLI",
    lenh: "codex",
    tenFileWindows: "codex.cmd hoặc codex.exe", // cài bằng npm (nút Cài đặt) là codex.cmd; bộ cài độc lập là codex.exe
    caiDat: "npm install -g @openai/codex",
    dangNhap: "codex login",
    lenhCapNhat: "update", // "codex update": Codex CLI tự cập nhật theo cách nó được cài (npm / bộ cài độc lập)
    // Gói ChatGPT Plus / Pro: mặc định là GPT-6.2 Sol (từ Codex 0.171.0). GPT-6.3 Astra (11/12/2026) cần Codex 0.177.1 trở
    // lên khi đăng nhập bằng ChatGPT. Mức "ultra" (suy nghĩ tối đa + tự chia agent con) chỉ có ở gói Pro, model hỗ trợ;
    // Luna không có. GPT-5.5 đã bị gỡ khỏi Codex đăng nhập bằng ChatGPT (14/10/2026), chỉ còn chạy bằng API key.
    models: [
      ["", "Mặc định của gói (GPT-6.2 Sol)"],
      ["gpt-6.3-astra", "GPT-6.3 Astra — mạnh nhất (mới, cần Codex 0.177.1 trở lên)"],
      ["gpt-6.2-sol", "GPT-6.2 Sol — nhanh, dùng hằng ngày"],
      ["gpt-6.2-astra", "GPT-6.2 Astra — Astra đời trước"],
      ["gpt-6.1-terra", "GPT-6.1 Terra — rẻ, giỏi hình ảnh và điều khiển máy tính"],
      ["gpt-6-luna", "GPT-6 Luna — nhanh, tiết kiệm (không có mức Siêu cao)"],
      ["gpt-5.5", "GPT-5.5 — đời cũ, chỉ chạy bằng API key (gói ChatGPT không còn)"],
    ],
    efforts: ["", "low", "medium", "high", "xhigh", "max", "ultra"],
    // Cần biết bản Codex trên máy trước khi dựng lệnh: Chỉ trò chuyện (agents.enabled), phòng đã đặt số agent con, và
    // phòng bật 🌐 ở 👁 / ✏️ (disabled_tools chặn công cụ chạy code tùy ý — bản chưa rõ thì phải bỏ hẳn máy chủ trình duyệt).
    canPhienBan: (phong) =>
      !QUYEN.includes(phong.quyen) ||
      phong.quyen === "chat" ||
      (!!phong.chiaAgent && !!gioiHanAgent.gioiHanCongCu(phong)) ||
      (!!phong.mayTinh?.trinhDuyet && (phong.quyen === "doc" || phong.quyen === "sua")),
    xay(ctx) {
      const t = ["exec", "--json", "--skip-git-repo-check", "-C", ctx.cwd];
      for (const d of ctx.thuMucThem) t.push("--add-dir", d);
      const banMoi = duPhienBan(ctx.phienBan, CODEX_BAN_AGENT);
      if (ctx.quyen === "chat") {
        // Chỉ trò chuyện: bỏ cấu hình người dùng (MCP, plugin, profile) và tắt mọi tính năng có công cụ.
        t.push("--ignore-user-config", "-s", "read-only", "-c", 'web_search="disabled"');
        for (const f of ["shell_tool", "unified_exec", "js_repl", "apps", "plugins", "browser_use", "computer_use", "image_generation", "multi_agent"]) t.push("-c", `features.${f}=false`);
        // features.multi_agent=false không tắt được bộ agent V2 mà GPT-6.x tự chọn: agents.enabled=false mới tắt hẳn agent
        // con. Chỉ thêm khi biết chắc bản ≥ 0.145 (bản cũ không hiểu khóa này và không chạy được lượt nào).
        if (banMoi) t.push("-c", "agents.enabled=false");
      }
      else if (ctx.quyen === "doc") t.push("-s", "read-only", "-c", 'web_search="live"');
      else if (ctx.quyen === "sua") {
        t.push("-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "-c", 'web_search="live"');
        if (LA_WINDOWS) t.push("-c", 'windows.sandbox="unelevated"');
      } else t.push("--dangerously-bypass-approvals-and-sandbox", "-c", 'web_search="live"');
      if (ctx.motLan) t.push("--ephemeral");
      // Cờ không "toàn cục" (-C, -s, --add-dir) phải đứng trước "resume".
      else if (ctx.phien) t.push("resume", ctx.phien);
      if (ctx.model) t.push("-m", ctx.model);
      if (ctx.effort) t.push("-c", `model_reasoning_effort=${tomlChuoi(ctx.effort)}`);
      t.push("-c", 'model_reasoning_summary="auto"');
      const choAgent = ctx.chiaAgent && ctx.quyen !== "chat";
      const datSoAgent = choAgent && !!ctx.gioiHanAgent;
      if (choAgent) {
        t.push("-c", "features.multi_agent=true");
        // Số agent con chạy song song của phòng: cả hai khóa, vì bộ V2 bỏ qua agents.max_threads khi config.toml của người
        // dùng có khóa riêng của V2.
        if (datSoAgent && banMoi) t.push(...thamSoGioiHanCodex(ctx.gioiHanAgent));
      }
      if ((ctx.quyen === "chat" || datSoAgent) && ctx.phienBan && !banMoi) {
        const cu = `⚠️ Codex CLI trên máy là bản cũ (${ctx.phienBan.join(".")}) nên ${
          ctx.quyen === "chat" ? "app chưa tắt hẳn được agent con của nó ở 💬 Chỉ trò chuyện" : "chưa nhận số agent chạy song song của phòng"
        } (cần bản 0.145 trở lên). Vào Kết nối AI, bấm Cập nhật.`;
        ctx.thongBao = ctx.thongBao ? `${ctx.thongBao}\n${cu}` : cu;
      }
      const cam = new Map(congCuMcpCam(ctx));
      const boMayChu = [];
      for (const [ten, v] of Object.entries(ctx.mcp)) {
        // disabled_tools chỉ chắc có ở bản mới; bản cũ / chưa rõ bản không chặn được công cụ cấm → bỏ cả máy chủ này.
        if (cam.has(ten) && !banMoi) {
          boMayChu.push(ten);
          continue;
        }
        t.push("-c", `mcp_servers.${ten}.command=${tomlChuoi(v.command)}`);
        t.push("-c", `mcp_servers.${ten}.args=[${v.args.map(tomlChuoi).join(",")}]`);
        const env = Object.entries(v.env || {});
        if (env.length) t.push("-c", `mcp_servers.${ten}.env={${env.map(([k, x]) => `${k}=${tomlChuoi(x)}`).join(",")}}`);
        t.push("-c", `mcp_servers.${ten}.default_tools_approval_mode="approve"`, "-c", `mcp_servers.${ten}.startup_timeout_sec=120`);
        if (cam.has(ten)) t.push("-c", `mcp_servers.${ten}.disabled_tools=[${cam.get(ten).map(tomlChuoi).join(",")}]`);
      }
      if (boMayChu.length) {
        const ban = ctx.phienBan ? `là bản cũ (${ctx.phienBan.join(".")})` : "chưa rõ phiên bản";
        const loi = `⚠️ Codex CLI trên máy ${ban} nên lượt này AI không có 🌐 Trình duyệt: bản cũ không chặn được công cụ chạy code tùy ý của trình duyệt ở mức 👁 Chỉ đọc / ✏️ Sửa file. Vào Kết nối AI, bấm Cập nhật để lên bản mới của Codex (cần bản 0.145 trở lên).`;
        ctx.thongBao = ctx.thongBao ? `${ctx.thongBao}\n${loi}` : loi;
      }
      // Ảnh người dùng gửi kèm: --image=<file> (dạng có "=" để không nuốt tham số sau; đứng trước "resume" hay không đều
      // được — Codex gộp ảnh ở gốc vào lượt nối phiên). Đường dẫn có dấu phẩy bị Codex tách đôi: bỏ qua.
      for (const a of ctx.anh || []) if (a?.duong && !a.duong.includes(",")) t.push(`--image=${a.duong}`);
      const fileRa = fileTamChay(ctx, "codex", ".txt");
      ctx.fileRa = fileRa;
      t.push("-o", fileRa, "-");
      // API key: CODEX_API_KEY thắng mọi cách đăng nhập khác (kể cả tài khoản ChatGPT) nhưng chỉ ở "codex exec", và không ghi
      // gì vào ~/.codex/auth.json. OPENAI_API_KEY không được Codex dùng để gọi model.
      // Địa chỉ API tùy chỉnh (dịch vụ trung gian tương thích OpenAI): nhà cung cấp riêng của lượt này (-c model_providers…,
      // Responses API), key đọc từ biến môi trường XTA_OPENAI_API_KEY — key không nằm trong tham số dòng lệnh hay file
      // config.toml. Hai biến chứa key không được truyền xuống các lệnh AI chạy (mặc định Codex truyền hết biến môi trường).
      const k = ctx.khoaApi?.ncc === "openai" && ctx.khoaApi.khoa ? ctx.khoaApi : null;
      let env = {};
      if (k) t.splice(t.indexOf("-o"), 0, "-c", 'shell_environment_policy.exclude=["XTA_OPENAI_API_KEY","CODEX_API_KEY"]');
      if (k?.baseURL) {
        t.splice(
          t.indexOf("-o"),
          0,
          "-c",
          'model_provider="ultraconnector"',
          "-c",
          'model_providers.ultraconnector.name="Ultraconnector"',
          "-c",
          `model_providers.ultraconnector.base_url=${tomlChuoi(k.baseURL)}`,
          "-c",
          'model_providers.ultraconnector.env_key="XTA_OPENAI_API_KEY"',
          "-c",
          'model_providers.ultraconnector.wire_api="responses"',
        );
        env = { XTA_OPENAI_API_KEY: k.khoa };
      } else if (k) env = { CODEX_API_KEY: k.khoa };
      return { thamSo: t, stdin: ctx.prompt, giuStdin: false, env };
    },
    doc(o, tt, phat) {
      const it = o.item || {};
      if (o.type === "thread.started") {
        tt.phien = o.thread_id || tt.phien;
        tt.threadChinh = o.thread_id || tt.threadChinh; // agent con do thread này đẻ ra là agent cấp một (không có cha)
      } else if (o.type === "item.started" || o.type === "item.updated") {
        if (it.type === "command_execution") phat({ loai: "buoc", id: it.id, ten: "Chạy lệnh", moTa: catNgan(it.command), trangThai: "dang" });
        else if (it.type === "mcp_tool_call") phat({ loai: "buoc", id: it.id, ten: `${tenMayChu(it.server)}: ${it.tool}`, moTa: moTaCongCu(it.tool, it.arguments), trangThai: "dang" });
        else if (it.type === "web_search") phat({ loai: "buoc", id: it.id, ten: "Tìm trên web", moTa: catNgan(it.query || it.action?.query || it.action?.url || ""), trangThai: "dang" });
        else if (it.type === "todo_list") phat({ loai: "viec", ds: (it.items || []).map((x) => ({ text: x.text, xong: !!x.completed })) });
        else if (it.type === "collab_tool_call") phatAgentCodex(it, phat, tt);
      } else if (o.type === "item.completed") {
        if (it.type === "collab_tool_call") phatAgentCodex(it, phat, tt);
        if (it.type === "agent_message") {
          tt.cuoi = it.text || "";
          tt.daXong += `${it.text || ""}\n\n`;
          phat({ loai: "chu", text: tt.daXong });
        } else if (it.type === "reasoning") phat({ loai: "suy-nghi", text: catNgan(it.text, 300) });
        else if (it.type === "command_execution")
          phat({ loai: "buoc", id: it.id, ten: "Chạy lệnh", moTa: catNgan(it.command), trangThai: it.status === "completed" && !it.exit_code ? "xong" : "loi", ketQua: catNgan(it.aggregated_output, 200) });
        else if (it.type === "file_change")
          phat({ loai: "buoc", id: it.id, ten: "Sửa file", moTa: catNgan((it.changes || []).map((c) => `${c.kind === "add" ? "+" : c.kind === "delete" ? "−" : "~"} ${c.path}`).join(", ")), trangThai: it.status === "failed" ? "loi" : "xong" });
        else if (it.type === "mcp_tool_call")
          phat({ loai: "buoc", id: it.id, ten: `${tenMayChu(it.server)}: ${it.tool}`, moTa: moTaCongCu(it.tool, it.arguments), trangThai: it.error || it.status === "failed" ? "loi" : "xong" });
        else if (it.type === "web_search") phat({ loai: "buoc", id: it.id, ten: "Tìm trên web", moTa: catNgan(it.query || it.action?.query || it.action?.url || ""), trangThai: "xong" });
        else if (it.type === "todo_list") phat({ loai: "viec", ds: (it.items || []).map((x) => ({ text: x.text, xong: !!x.completed })) });
        else if (it.type === "error") phat({ loai: "ghi-chu", text: catNgan(it.message, 300) });
      } else if (o.type === "turn.failed") tt.loi = o.error?.message || "Lượt làm việc thất bại";
      else if (o.type === "error") {
        // Có thể là lỗi tạm (vd. "Reconnecting... 1/5"): ghi chú, chỉ coi là lỗi nếu lượt không hoàn thành.
        tt.canhBao = o.message || "Lỗi";
        // Chạy bằng API key mà máy chủ API chỉ nhận app tương tác chính chủ (403): nói bằng tiếng Việt, một lần — không
        // hiện nguyên văn lời báo (thường tiếng Trung) làm ghi chú.
        const pl = tt.nccApi ? ketNoiApi.phanLoaiLoiCli(tt.nccApi, o.message, { baseURL: tt.diaChiApi }) : null;
        if (pl?.ma === "chan-may-khach") {
          if (!tt.daBaoChanMayKhach) phat({ loai: "ghi-chu", text: catNgan(pl.text, 400) });
          tt.daBaoChanMayKhach = true;
        } else phat({ loai: "ghi-chu", text: catNgan(o.message, 300) });
      } else if (o.type === "turn.completed") tt.xong = true;
    },
    ketThuc(ctx, tt) {
      if (!tt.cuoi && ctx.fileRa) {
        try {
          tt.cuoi = fs.readFileSync(ctx.fileRa, "utf8").trim();
        } catch {
          // không có file
        }
      }
    },
  },

  // ------------------------------------------------------------ Gemini CLI (API key / Vertex / Code Assist)
  // Từ 18/06/2026 Gemini CLI KHÔNG còn nhận đăng nhập tài khoản Google cá nhân (Free, Google AI Pro, Google AI Ultra):
  // gói cá nhân (kể cả Ultra) dùng Antigravity CLI (engine agy). Gemini CLI chỉ còn cho API key Gemini trả phí, Vertex AI /
  // Agent Platform, hoặc giấy phép Gemini Code Assist Standard/Enterprise. Gemini CLI chưa tối ưu cho Gemini 4: tên model
  // Gemini 4 được truyền nguyên văn (-m), chỉ chạy với API key / Vertex.
  "gemini-cli": {
    ten: "Gemini CLI",
    lenh: "gemini",
    tenFileWindows: "gemini.cmd", // chỉ cài bằng npm: không có gemini.exe
    caiDat: "npm install -g @google/gemini-cli",
    capNhat: "npm install -g @google/gemini-cli@latest",
    baoKhiTrong: true, // như Antigravity CLI
    dangNhap: "gemini",
    models: [
      ["", "Mặc định (auto)"],
      ["pro", "Pro"],
      ["flash", "Flash — nhanh"],
      ["flash-lite", "Flash-Lite — tiết kiệm"],
      ["gemini-3.1-pro-preview", "Gemini 3.1 Pro — bản xem trước"],
      ["gemini-3.8-flash", "Gemini 3.8 Flash — nhanh"],
      ["gemini-3.5-flash", "Gemini 3.5 Flash — đời trước"],
      ["gemini-4-neon", "Gemini 4 Neon — mạnh, cần API key trả phí (Gemini CLI chưa tối ưu cho Gemini 4)"],
      ["gemini-4-carbon", "Gemini 4 Carbon — suy luận sâu, cần API key / Vertex"],
      ["gemini-4-hydrogen", "Gemini 4 Hydrogen — đa dụng, cần API key / Vertex"],
    ],
    efforts: ["", "low", "high"],
    xay(ctx) {
      const t = ["-p", "", "-o", "stream-json", "--skip-trust"];
      if (ctx.model) t.push("-m", ctx.model);
      t.push("--approval-mode", { chat: "default", doc: "default", sua: "auto_edit", toan: "yolo" }[ctx.quyen]);
      if (ctx.thuMucThem.length) t.push("--include-directories", ctx.thuMucThem.join(","));
      if (ctx.phien && !ctx.motLan) t.push("--resume", ctx.phien);
      else if (!ctx.motLan) t.push("--session-id", ctx.phienMoi);
      // Cài đặt riêng cho lần chạy: mức nghĩ, tắt công cụ ở chế độ chat, máy chủ MCP.
      const caiDat = {};
      if (ctx.effort) {
        const muc = ctx.effort === "low" ? "LOW" : "HIGH";
        const ids = ["auto", "pro", "flash", "gemini-3-pro-preview", "gemini-3.1-pro-preview", "gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.8-flash"];
        caiDat.modelConfigs = { overrides: ids.map((m) => ({ match: { model: m }, modelConfig: { generateContentConfig: { thinkingConfig: { thinkingLevel: muc } } } })) };
      }
      if (ctx.quyen === "chat") {
        caiDat.tools = { core: [] };
        // Agent con (invoke_agent) tắt hẳn ở Chỉ trò chuyện. Gemini CLI không có nút giới hạn số agent chạy song song —
        // ở các mức khác giữ mặc định, con số của phòng chỉ nằm trong lời nhắn.
        caiDat.experimental = { enableAgents: false };
      }
      const mcp = Object.entries(ctx.mcp);
      if (mcp.length) {
        // trust = không hỏi lại từng công cụ; excludeTools gỡ hẳn công cụ vượt mức quyền khỏi danh sách AI thấy.
        const cam = new Map(congCuMcpCam(ctx));
        caiDat.mcpServers = Object.fromEntries(mcp.map(([k, v]) => [k, { ...v, trust: true, timeout: 120000, ...(cam.has(k) ? { excludeTools: cam.get(k) } : {}) }]));
        t.push("--allowed-mcp-server-names", mcp.map(([k]) => k).join(","));
      } else if (ctx.quyen === "chat") {
        // Chỉ cho phép một máy chủ không tồn tại → không nạp MCP nào của người dùng.
        t.push("--allowed-mcp-server-names", "__phong_chat_khong_mcp__");
      }
      const env = {};
      if (Object.keys(caiDat).length) {
        const file = fileTamChay(ctx, "gemini", ".json");
        fs.writeFileSync(file, JSON.stringify(caiDat));
        env.GEMINI_CLI_SYSTEM_SETTINGS_PATH = file;
      }
      // API key: Gemini CLI chỉ dùng GEMINI_API_KEY khi settings không chọn cách đăng nhập khác → chạy với thư mục nhà riêng
      // của app (GEMINI_CLI_HOME, mỗi phòng một thư mục để phiên nối tiếp được) có settings.json chọn "gemini-api-key". Cài
      // đặt của lượt (MCP, khóa công cụ ở Chỉ trò chuyện…) cũng ghi vào đó: file cài đặt ở cấp người dùng luôn được đọc.
      if (ctx.khoaApi?.ncc === "google" && ctx.khoaApi.khoa) {
        const nha = path.join(ctx.thuMucApp, "gemini-cli-api", String(ctx.phongId || "chung").replace(/[^\w-]/g, "_").slice(0, 80) || "chung");
        fs.mkdirSync(path.join(nha, ".gemini"), { recursive: true });
        fs.writeFileSync(path.join(nha, ".gemini", "settings.json"), JSON.stringify({ ...caiDat, security: { auth: { selectedType: "gemini-api-key" } } }, null, 1));
        env.GEMINI_CLI_HOME = nha;
        env.GEMINI_API_KEY = ctx.khoaApi.khoa;
        // Ghi rõ máy chủ chính chủ: file .env lạ trong thư mục dự án (repo tải về) không đổi được nơi nhận key.
        env.GOOGLE_GEMINI_BASE_URL = ctx.khoaApi.baseURL || "https://generativelanguage.googleapis.com";
      }
      return { thamSo: t, stdin: ctx.prompt, giuStdin: false, env };
    },
    doc(o, tt, phat) {
      if (o.type === "init") {
        tt.phien = o.session_id || tt.phien;
        phat({ loai: "thong-tin", model: o.model });
      } else if (o.type === "message" && o.role === "assistant") {
        tt.nhap += o.content || "";
        tt.sauCongCu += o.content || "";
        phat({ loai: "chu", text: tt.nhap });
      } else if (o.type === "tool_use") {
        tt.sauCongCu = "";
        if (tt.nhap && !tt.nhap.endsWith("\n\n")) tt.nhap += "\n\n";
        phat({ loai: "buoc", id: o.tool_id, ten: tenDep(o.tool_name), moTa: moTaCongCu(o.tool_name, o.parameters), trangThai: "dang" });
        // Agent con của Gemini CLI là công cụ invoke_agent { agent_name, prompt }: chỉ biết lúc bắt đầu, lúc xong và kết
        // quả — không có tiến độ, token hay số công cụ theo từng agent.
        if (o.tool_name === "invoke_agent" && o.tool_id) {
          const ts = o.parameters && typeof o.parameters === "object" ? o.parameters : {};
          (tt.agentGemini ??= new Map()).set(o.tool_id, Date.parse(o.timestamp));
          phat({ loai: "agent", id: o.tool_id, ten: [ts.agent_name, catNgan(ts.prompt, 100)].filter(Boolean).join(": ") || "Agent con", kieu: ts.agent_name || "", trangThai: "dang" });
        }
      } else if (o.type === "tool_result") {
        phat({ loai: "buoc", id: o.tool_id, trangThai: o.status === "success" ? "xong" : "loi", ketQua: catNgan(o.error?.message || o.output || "", 200) });
        if (tt.agentGemini?.has(o.tool_id)) {
          const batDau = tt.agentGemini.get(o.tool_id);
          const xong = Date.parse(o.timestamp);
          phat({
            loai: "agent",
            id: o.tool_id,
            trangThai: o.status === "success" ? "xong" : "loi",
            tomTat: catNgan(o.output || o.error?.message || "", 300),
            // thời gian thật từ timestamp của hai sự kiện (khi có đủ)
            ...(Number.isFinite(batDau) && Number.isFinite(xong) && xong >= batDau ? { thoiGianMs: xong - batDau } : {}),
          });
        }
      } else if (o.type === "error") {
        if (o.severity === "error") tt.canhBao = o.message;
        phat({ loai: "ghi-chu", text: catNgan(o.message, 300) });
      } else if (o.type === "result") {
        tt.xong = true;
        if (o.status === "error") tt.loi = o.error?.message || tt.canhBao || "Lỗi";
        else tt.cuoi = (tt.sauCongCu || tt.nhap).trim();
      }
    },
  },

  // ------------------------------------------------------------ Antigravity CLI (Google AI Pro / Ultra cá nhân)
  // Từ 18/06/2026 tài khoản Google cá nhân dùng agy thay cho Gemini CLI.
  // Lưu ý: agy chạy song song có thể "nhảy" vào hội thoại đang chạy khác (issue #1884) → app cho chạy lần lượt (xepHang).
  agy: {
    ten: "Antigravity CLI",
    lenh: "agy",
    tenFileWindows: "agy.exe",
    caiDat: 'powershell -NoExit -ExecutionPolicy Bypass -Command "irm https://antigravity.google/cli/install.ps1 | iex"',
    // Không có capNhat: nút Cập nhật chạy lại bộ cài chính thức ở trên (cài đè bản mới nhất).
    dangNhap: "agy",
    gioiHanPrompt: 24000,
    xepHang: true,
    // agy không có cờ nạp MCP cho riêng một lần chạy: app gắn 🌐 / 🖥 vào cấu hình MCP của người dùng bằng "agy mcp add"
    // ngay trước lượt và gỡ ngay sau (voiMcpAgy). Chỉ ở ⚡ Toàn quyền: chỉ ở đó agy -p tự cho gọi công cụ MCP
    // (--dangerously-skip-permissions); ở mức khác agy từ chối công cụ MCP chưa có luật cho phép. Thử nghiệm.
    mayTinhChiToan: true,
    mcpQuaLenh: true,
    // Không đọc được chữ trả lời nào: báo rõ (stdout thuần / lời báo ở stderr / vài dòng cuối), không nói "xong".
    baoKhiTrong: true,
    // Model không có biến thể mức nỗ lực với tài khoản này (vd. Gemini 4 Neon ở gói cá nhân): agy từ chối ngay lúc khởi động
    // — 'invalid model selection (--model "gemini-4-neon" --effort "high"): --effort is not supported for model …' — chưa
    // tốn lượt. Nhớ model + mức đó (tới khi app mở lại) và xin chạy lại ngay không kèm --effort. Nhớ theo cả mức: model chỉ
    // thiếu biến thể Max (vd. Gemini 4 Hydrogen, tới "xhigh") từ chối "max" nhưng vẫn phải nhận "high".
    thuLaiKhongEffort(kq, cauHinh) {
      const model = (cauHinh?.model || "").trim();
      const effort = (cauHinh?.effort || "").trim();
      // Orchestrator: lần chạy đầu đã không kèm --effort (xem khongEffort) → chạy lại cũng vô ích.
      if (!effort || ENGINE.agy.boEffort(model, effort)) return false;
      // Chỉ khi LÝ DO là --effort (phần sau "): "), không phải khi --effort chỉ nằm trong phần nhắc lại tham số của một lỗi
      // khác (vd. model không có trong gói).
      if (!/\):\s*--effort\b[^\n]*\bnot (?:supported|available)|--effort is not supported for model|\beffort "?[\w-]+"? is not (?:supported|available) for model/i.test(`${kq?.chiTietLoi || ""}\n${kq?.text || ""}`))
        return false;
      effortBiTuChoi.add(`${model}\n${effort}`);
      return true;
    },
    // Lượt chạy không kèm mức nỗ lực đã chọn (model đã từ chối --effort, hoặc Orchestrator): nhãn tin không ghi mức đó và
    // app báo một dòng.
    daBoEffort: (cauHinh) => {
      const effort = (cauHinh?.effort || "").trim();
      return !!effort && ENGINE.agy.boEffort((cauHinh?.model || "").trim(), effort);
    },
    // Lượt này có bỏ --effort không: Orchestrator luôn bỏ; model khác bỏ khi agy đã từ chối đúng mức đó.
    boEffort: (model, effort) => ENGINE.agy.khongEffort(model) || effortBiTuChoi.has(`${model}\n${effort}`),
    // Orchestrator (Carbon lập kế hoạch, Hydrogen làm) là cấu hình cố định, không có mức nỗ lực: agy chạy không đầu sẽ
    // thoát lỗi nếu nhận --effort, nên app không bao giờ gửi. Nhận cả mã "gemini-pro-orchestrator" lẫn tên ở bảng chọn
    // của agy "Orchestrator (Carbon)" (người dùng tự gõ ở "Khác…").
    khongEffort: (model) => /orchestrator/i.test(String(model || "")),
    // Gói Google AI Pro / Ultra. Khoảng 30/11/2026 Gemini 4 Argon, Gemini 3.8 Flash và các model Claude 4.6 bị gỡ khỏi
    // Antigravity (Argon trên API chuyển sang Carbon từ 15/12/2026). Mặc định của gói là Gemini 4 Neon. Claude trong
    // Antigravity chỉ có ở gói Pro trả phí (không phải dùng thử) và Ultra. Danh sách thật theo từng tài khoản: "agy models".
    models: [
      ["", "Mặc định của gói (Gemini 4 Neon)"],
      ["gemini-4-neon", "Gemini 4 Neon — mặc định của gói, model chủ lực"],
      ["gemini-4-carbon", "Gemini 4 Carbon — suy luận sâu (thay Gemini 4 Argon)"],
      ["gemini-4-hydrogen", "Gemini 4 Hydrogen — nhanh, đa dụng, có ở mọi gói"],
      ["claude-opus-5-5", "Claude Opus 5.5 — chạy trong Antigravity (gói Pro trả phí / Ultra)"],
      ["claude-sonnet-5-5", "Claude Sonnet 5.5 — chạy trong Antigravity (gói Pro trả phí / Ultra)"],
      ["gemini-pro-orchestrator", "Orchestrator — Carbon lập kế hoạch, Hydrogen làm (không chọn được mức nỗ lực)"],
    ],
    // "max" chỉ model có biến thể Max mới nhận (vd. model Claude Opus trong Antigravity); model nào agy từ chối mức đã chọn
    // thì app tự chạy lại không kèm --effort (thuLaiKhongEffort).
    efforts: ["", "low", "medium", "high", "xhigh", "max"],
    xay(ctx) {
      // Câu hỏi đi qua tham số -p (agy không đọc stdin khi đã có -p); stdin đóng ngay.
      // Các cờ hạn chế đặt TRƯỚC câu hỏi, để không bao giờ bị mất.
      const t = ["--output-format", "stream-json"];
      if (ctx.model) t.push("--model", ctx.model);
      if (ctx.effort && !ENGINE.agy.boEffort(ctx.model, ctx.effort)) t.push("--effort", ctx.effort);
      if (ctx.quyen === "toan") t.push("--dangerously-skip-permissions");
      else t.push("--mode", { chat: "plan", doc: "plan", sua: "accept-edits" }[ctx.quyen] || "plan");
      if (ctx.phien && !ctx.motLan) t.push("--conversation", ctx.phien);
      // API key (agy ≥ 1.1.13): modelProvider "gemini" + GEMINI_API_KEY. Ghi vào file --settings riêng của lần chạy.
      const env = {};
      if (ctx.khoaApi?.ncc === "google" && ctx.khoaApi.khoa) {
        const file = fileTamChay(ctx, "agy-api", ".json");
        fs.writeFileSync(file, JSON.stringify({ modelProvider: "gemini" }));
        t.push("--settings", file);
        env.GEMINI_API_KEY = ctx.khoaApi.khoa;
        // Ghi rõ máy chủ chính chủ: file .env lạ trong thư mục dự án (repo tải về) không đổi được nơi nhận key.
        env.GOOGLE_GEMINI_BASE_URL = ctx.khoaApi.baseURL || "https://generativelanguage.googleapis.com";
      }
      t.push("-p", ctx.prompt);
      return { thamSo: t, stdin: null, giuStdin: false, env };
    },
    // stream-json của agy (từ 1.1.8; khớp output thật): khóa "event" là loại sự kiện, phần dữ liệu LỒNG dưới khóa cùng tên:
    //   {"event":"init","conversation_id":"…","init":{"model":"…","cwd":"…","tools":[…]}}
    //   {"event":"step_update","step_update":{"conversation_id":"…","step_index":1,"state":"ACTIVE|DONE|ERROR",
    //     "step_type":"agent_response|tool|subagent|user_input|system_message|…","text_delta":"…","tool_name":"…",
    //     "tool_info":{"name","parameters","output","error":{"message"}},"subagent_info":{…}}}
    //   {"event":"result","result":{"conversation_id":"…","status":"SUCCESS|ERROR|…","response":"…","error":"…",
    //     "finished_reason":"print_timeout|interrupted|error"}}
    // Chữ trả lời đến dần qua text_delta của bước agent_response. Bước của agent con mang conversation_id khác: hiện tiến độ
    // nhưng không gộp chữ của nó vào câu trả lời. Vẫn đọc các kiểu cũ app từng đoán (trường nằm thẳng ở ngoài, khóa "type",
    // text / delta). Trước đây app chỉ đọc kiểu cũ → mọi câu trả lời thật thành "(xong, không có lời nhắn)".
    doc(o, tt, phat) {
      const loai = String(o.type || o.event || o.kind || "");
      const trong = loai && o[loai] && typeof o[loai] === "object" && !Array.isArray(o[loai]) ? o[loai] : null;
      const p = trong ? { ...o, ...trong } : o;
      const phienCua = typeof p.conversation_id === "string" ? p.conversation_id : "";
      // Hội thoại chính = hội thoại đầu tiên xuất hiện (init / bước user_input); agent con có hội thoại riêng.
      if (phienCua && !tt.phienChinh) tt.phienChinh = phienCua;
      const cuaChinh = !phienCua || phienCua === tt.phienChinh;
      if (phienCua && (cuaChinh || loai === "result")) tt.phien = phienCua;
      if (loai === "init") {
        phat({ loai: "thong-tin", model: p.model });
        return;
      }
      if (loai === "result" || (typeof p.response === "string" && p.status)) {
        tt.xong = true;
        const trangThai = String(p.status || "").toUpperCase();
        const lyDo = String(p.finished_reason || "").toLowerCase();
        const traLoi = typeof p.response === "string" ? p.response : "";
        const daCo = (tt.sauCongCu || "").trim() ? tt.sauCongCu : tt.nhap;
        const chu = traLoi.trim() ? traLoi : daCo;
        const loiCua = typeof p.error === "string" ? p.error : typeof p.error?.message === "string" ? p.error.message : "";
        if (/^(ERROR|FAILED|FAILURE|INVALID|CANCEL+ED|INTERRUPTED)$/.test(trangThai) || lyDo === "error" || lyDo === "interrupted") {
          tt.loi = loiCua || traLoi || (lyDo === "interrupted" || /CANCEL|INTERRUPT/.test(trangThai) ? "Antigravity CLI bị dừng giữa chừng." : "Lỗi");
        } else if (lyDo === "print_timeout") {
          if (chu.trim()) tt.cuoi = `${chu.trim()}\n\n⚠️ Câu trả lời bị cắt giữa chừng vì Antigravity CLI hết giờ.`;
          else tt.loi = "Antigravity CLI hết giờ mà chưa trả lời.";
        } else if (trangThai && trangThai !== "SUCCESS" && !chu.trim()) {
          tt.loi = loiCua || `Antigravity CLI kết thúc ở trạng thái ${trangThai} mà chưa có câu trả lời.`;
        } else tt.cuoi = chu;
        return;
      }
      const kieu = String(p.step_type || "").toLowerCase();
      const trangThaiBuoc = String(p.state || p.step_status || p.status || "").toUpperCase();
      const loiBuoc = /ERROR|FAIL|CANCEL/.test(trangThaiBuoc);
      const xongBuoc = /DONE|COMPLETE|FINISH|SUCCESS/.test(trangThaiBuoc);
      const viTri = p.step_index ?? p.step_id;
      const sa = p.subagent_info || p.subagentInfo;
      const ti = p.tool_info || p.toolInfo;
      if ((sa && typeof sa === "object") || kieu === "subagent") {
        const ts = ti?.parameters || {};
        const id = sa?.conversation_id || `${phienCua}:${viTri ?? ""}`;
        const ten = sa?.role || sa?.name || ts.task || ts.prompt || ts.description || "Subagent";
        phat({ loai: "agent", id, ten: catNgan(ten, 120), kieu: sa?.model || ts.agent || ts.model || "", trangThai: loiBuoc ? "loi" : xongBuoc ? "xong" : "dang" });
        if (cuaChinh) tt.mocCongCu = tt.chuBuoc?.size || 0;
        return;
      }
      if (ti || kieu === "tool") {
        const t = ti || {};
        const ten = t.canonical_name || t.name || p.tool_name || "tool";
        const id = t.id || t.call_id || (viTri !== undefined ? `${phienCua}:${viTri}` : `${ten}-`);
        const loiCongCu = loiBuoc || !!t.error;
        const xongChua = loiCongCu || t.output !== undefined || xongBuoc;
        const ketQua = loiCongCu ? catNgan(String(t.error?.message || t.error || t.output || ""), 200) : "";
        phat({ loai: "buoc", id, ten: tenDep(ten), moTa: moTaCongCu(ten, t.parameters || t.args), trangThai: loiCongCu ? "loi" : xongChua ? "xong" : "dang", ...(ketQua ? { ketQua } : {}) });
        // Chữ viết sau công cụ cuối cùng mới là câu trả lời (như Gemini CLI); phần trước vẫn giữ trong bản nháp.
        if (cuaChinh) tt.mocCongCu = tt.chuBuoc?.size || 0;
        return;
      }
      // Bước không mang chữ trả lời (câu hỏi của người dùng, lời nhắn hệ thống, điểm lưu…) và chữ của agent con: bỏ.
      if (kieu && kieu !== "agent_response") return;
      if (!cuaChinh) return;
      const doan = typeof p.text_delta === "string" ? p.text_delta : typeof p.delta === "string" ? p.delta : typeof p.delta?.text === "string" ? p.delta.text : null;
      const toanBo = typeof p.text === "string" ? p.text : null;
      if (!doan && !toanBo) return;
      tt.chuBuoc ||= new Map();
      // Mỗi bước agent_response là một đoạn; kiểu cũ không có số bước thì gom theo đoạn giữa hai lần dùng công cụ.
      const khoa = viTri !== undefined ? `${phienCua}:${viTri}` : `doan:${tt.mocCongCu || 0}`;
      const cu = tt.chuBuoc.get(khoa) ?? "";
      // text_delta / delta: nối thêm. text: kiểu cũ là từng mẩu (nối thêm); ở bước có số thứ tự mà là toàn bộ chữ của bước
      // (bắt đầu bằng phần đã có) thì thay, không nhân đôi.
      const thay = !doan && viTri !== undefined && !!cu && toanBo.startsWith(cu);
      tt.chuBuoc.set(khoa, thay ? toanBo : cu + (doan ?? toanBo));
      const ds = [...tt.chuBuoc.values()];
      tt.nhap = ds.filter((s) => s).join("\n\n");
      tt.sauCongCu = ds
        .slice(tt.mocCongCu || 0)
        .filter((s) => s)
        .join("\n\n");
      phat({ loai: "chu", text: tt.nhap });
    },
    ketThuc(_ctx, tt, stdoutThuan) {
      if (tt.cuoi !== null || tt.loi) return;
      try {
        const j = JSON.parse(String(stdoutThuan || "").trim());
        if (j && typeof j.response === "string") {
          tt.phien = j.conversation_id || tt.phien;
          if (String(j.status || "").toUpperCase() === "ERROR") tt.loi = j.response || "Lỗi";
          else tt.cuoi = j.response;
        }
      } catch {
        // không phải một khối JSON
      }
    },
  },
};

// ------------------------------------------------------------ DeepSeek (Ultraconnector)
// DeepSeek không có app CLI riêng: phòng có công cụ chạy Claude Code trỏ tới cổng tương thích Anthropic của DeepSeek
// (ANTHROPIC_BASE_URL + ANTHROPIC_AUTH_TOKEN = key DeepSeek) — đủ công cụ, agent con, 🌐 trình duyệt như Claude. Thư mục
// cấu hình riêng (CLAUDE_CONFIG_DIR): không trộn với đăng nhập / phiên / cài đặt Claude của người dùng, và không bao giờ
// gửi token đăng nhập claude.ai tới DeepSeek. Phòng 💬 Chỉ trò chuyện gọi API DeepSeek thẳng (ket-noi-api.js).
const URL_DEEPSEEK_ANTHROPIC = "https://api.deepseek.com/anthropic";
ENGINE.deepseek = {
  ten: "DeepSeek (qua Claude Code)",
  lenh: "claude",
  tenFileWindows: "claude.exe",
  caiDat: ENGINE.claude.caiDat,
  lenhCapNhat: ENGINE.claude.lenhCapNhat, // cập nhật Claude Code
  chiApi: true, // không có gói tháng / đăng nhập: chỉ API key
  models: [
    ["", "Mặc định (DeepSeek V4.1 Flash)"],
    ["deepseek-flash", "DeepSeek V4.1 Flash — nhanh, rẻ, đọc được ảnh"],
    ["deepseek-v4-pro", "DeepSeek V4 Pro — mạnh hơn, không đọc ảnh"],
  ],
  // DeepSeek chỉ phân biệt rõ high / max (thấp hơn high coi như high).
  efforts: ["", "high", "max"],
  xay(ctx) {
    const k = ctx.khoaApi;
    if (k?.ncc !== "deepseek" || !k.khoa) throw new Error("chưa có API key DeepSeek — Cài đặt → Kết nối AI → DeepSeek → nhập key");
    const model = String(ctx.model || "deepseek-flash")
      .trim()
      .replace(/\[1m\]$/i, "");
    // Model / mức nỗ lực đi qua biến môi trường (Claude Code đổi tên model của Anthropic sang model DeepSeek); "Plugin &
    // kết nối" (chế độ auto cần model Claude để tự đánh giá) không áp cho DeepSeek.
    // Cổng Anthropic của DeepSeek không nhận ảnh: chỉ gửi chữ (đường dẫn ảnh vẫn nằm trong tin).
    // Không Ultracode, không chế độ nhanh (fastMode là của Anthropic).
    const r = ENGINE.claude.xay({ ...ctx, model: "", effort: "", chonUltracode: false, nhanh: false, dungKetNoi: false, khoaApi: null, anh: [] });
    const nha = path.join(ctx.thuMucApp, "deepseek-claude");
    fs.mkdirSync(nha, { recursive: true });
    r.env = {
      ...(r.env || {}),
      ANTHROPIC_BASE_URL: k.baseURL || URL_DEEPSEEK_ANTHROPIC,
      ANTHROPIC_AUTH_TOKEN: k.khoa,
      ANTHROPIC_MODEL: `${model}[1m]`,
      ANTHROPIC_DEFAULT_OPUS_MODEL: `${model}[1m]`,
      ANTHROPIC_DEFAULT_SONNET_MODEL: `${model}[1m]`,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "deepseek-flash",
      CLAUDE_CODE_SUBAGENT_MODEL: "deepseek-flash",
      CLAUDE_CONFIG_DIR: nha,
      CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      // Header / token riêng người dùng đặt cho cổng khác (vd. "Helicone-Auth: Bearer …") không được gửi sang DeepSeek.
      ANTHROPIC_CUSTOM_HEADERS: "",
      ANTHROPIC_BETAS: "",
      CLAUDE_CODE_OAUTH_TOKEN: "",
      ...(ctx.effort ? { CLAUDE_CODE_EFFORT_LEVEL: ctx.effort === "max" ? "max" : "high" } : {}),
    };
    return r;
  },
  doc: (...a) => ENGINE.claude.doc(...a),
};

// agy: model + mức nỗ lực đã bị từ chối trong lần chạy này của app (khóa: "<tên model như trong cấu hình>\n<mức>", tên
// model "" = model mặc định).
const effortBiTuChoi = new Set();
const TEN_NO_LUC = { low: "Thấp", medium: "Vừa", high: "Cao", xhigh: "Rất cao", max: "Tối đa" };

// ketNoi: "goi" (gói tháng qua app) | "api" (API key) | "tu-dong" (API trước, hết thì gói tháng) — xem dinh-tuyen.js.
const AI_MAC_DINH = {
  claude: { ten: "Claude", engine: "claude", lenh: "", model: "", effort: "", thamSoThem: [], ketNoi: "goi" },
  gemini: { ten: "Gemini", engine: "agy", lenh: "", model: "", effort: "", thamSoThem: [], ketNoi: "goi" },
  gpt: { ten: "GPT", engine: "codex", lenh: "", model: "", effort: "", thamSoThem: [], ketNoi: "goi" },
  deepseek: { ten: "DeepSeek", engine: "deepseek", lenh: "", model: "", effort: "", thamSoThem: [], ketNoi: "api" },
};

function engineCua(cauHinh) {
  return ENGINE[cauHinh?.engine] || ENGINE.claude;
}

// Nút "Chọn file…" ở Kết nối AI: người dùng tự chỉ file chạy của công cụ (cài ở chỗ app không tự tìm ra). Trả về
// { lenh } để lưu vào cấu hình (có khoảng trắng thì bọc ngoặc kép cho tachLenh), hoặc { loi }.
function lenhTuFileChon(cauHinh, file, nenTang = process.platform) {
  const f = String(file || "").trim();
  if (!f) return { loi: "Chưa chọn file." };
  const eng = engineCua(cauHinh);
  if (nenTang === "win32") {
    if (LOAI_TRU[eng.lenh]?.test(f.replace(/\//g, "\\")))
      return { loi: `File này là app Claude Desktop (hoặc lối tắt mở nó), không phải ${eng.ten}. Chọn file ${eng.lenh}.exe của ${eng.ten} (vd. trong %USERPROFILE%\\.local\\bin).` };
    if (!/\.(exe|com|cmd|bat)$/i.test(f)) return { loi: "Hãy chọn file chương trình (.exe, .cmd hoặc .bat)." };
  }
  if (/"/.test(f)) return { loi: "Đường dẫn có dấu ngoặc kép — đổi tên thư mục rồi chọn lại." };
  return { lenh: /\s/.test(f) ? `"${f}"` : f };
}

function lenhCua(cauHinh) {
  return (cauHinh?.lenh || "").trim() || engineCua(cauHinh).lenh;
}

// ---------------------------------------------------------------- giải thích lỗi

// Vài dòng đầu (có chữ) của lời công cụ nói, bỏ mã màu, gộp một dòng — để người dùng thấy nguyên văn (vd. model hợp lệ).
function chiTietCongCu(t) {
  const dong = String(t || "")
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .split(/\r?\n/)
    .map((d) => d.trim())
    .filter(Boolean)
    .slice(0, 6)
    .join(" · ");
  return dong ? `\n\nCông cụ báo: ${catNgan(dong, 600)}` : "";
}

// tuyChon.daChay: chính file công cụ đã chạy được (không qua cmd.exe) — lỗi là do công cụ nói ra, nên chữ "not recognized",
// "ENOENT"… trong đó KHÔNG có nghĩa là công cụ chưa cài (vd. agy báo model không hợp lệ, hook / MCP của nó thiếu lệnh).
// tuyChon.chiLuat: không khớp luật nào thì trả "" (người gọi tự báo kèm dòng gốc).
function giaiThichLoi(tenAi, text, maThoat, tuyChon = {}) {
  let t = String(text || "");
  // Antigravity CLI ghi lỗi có cấu trúc ra stderr: "AGY_ERROR: {…}" (trạng thái, mã HTTP/gRPC, lời báo…). Đưa lời báo
  // trong đó lên đầu để các luật dưới (chưa đăng nhập, hết lượt…) nhận ra, và để phần hiện cho người dùng dễ đọc.
  const mAgy = /AGY_ERROR:\s*(\{.*\})/.exec(t);
  if (mAgy) {
    try {
      const j = JSON.parse(mAgy[1]);
      const cac = [j.message, j.error?.message ?? j.error, j.status, j.code].filter((x) => (typeof x === "string" && x.trim()) || typeof x === "number");
      if (cac.length) t = `${[...new Set(cac.map(String))].join(" · ")}\n${t}`;
    } catch {
      // không phải JSON trọn vẹn: giữ nguyên dòng gốc
    }
  }
  // Shell của Claude Code trên Windows. Từ 2.1.120 Git for Windows là tùy chọn (không có Git Bash thì dùng PowerShell): lỗi
  // chỉ còn khi không thấy shell nào. Bản cũ hơn bắt buộc Git Bash. Biến CLAUDE_CODE_GIT_BASH_PATH trỏ tới file không có
  // thì bản trước 2.1.219 dừng hẳn (bản mới bỏ qua biến, chỉ ghi cảnh báo khi --debug).
  if (/requires either Git for Windows/i.test(t)) {
    return `${tenAi}: Claude Code không tìm thấy PowerShell lẫn Git Bash trên máy. Thêm C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\ vào PATH, hoặc cài PowerShell 7 (https://aka.ms/powershell) hay Git for Windows (https://git-scm.com/downloads/win), rồi bấm **Thử kết nối**.`;
  }
  if (/requires git-bash/i.test(t)) {
    return `${tenAi}: bản Claude Code này cũ (trước 2.1.120) nên còn đòi Git for Windows. Bấm **Cài đặt** để lên bản mới (không cần Git), hoặc cài Git for Windows (https://git-scm.com/downloads/win), rồi bấm **Thử kết nối** — không cần mở lại app.`;
  }
  if (/unable to find CLAUDE_CODE_GIT_BASH_PATH/i.test(t)) {
    return `${tenAi}: biến CLAUDE_CODE_GIT_BASH_PATH trỏ tới file không có. Sửa cho đúng đường dẫn bash.exe hoặc xóa biến đó — trong khối "env" của %USERPROFILE%\\.claude\\settings.json thì bấm **Thử kết nối** ngay; trong Biến môi trường của Windows thì tắt hẳn app rồi mở lại.`;
  }
  // Model / mức nỗ lực đang chọn không dùng được với tài khoản (agy: 'invalid model selection (--model "…"): …', in print mode
  // agy liệt kê model hợp lệ). Kèm nguyên câu của công cụ để thấy model nào dùng được.
  if (/--effort is not supported for model|\):\s*--effort\b[^\n]*\bnot (?:supported|available)|\beffort "?[\w-]+"? is not (?:supported|available) for model/i.test(t)) {
    return `${tenAi}: model đang chọn không cho chọn mức nỗ lực. Vào **Kết nối AI** → ${tenAi} → Nỗ lực, chọn "Mặc định" rồi bấm **Thử kết nối**.${chiTietCongCu(t)}`;
  }
  // Shim npm (Codex / Gemini CLI cài bằng npm) tìm thấy nhưng không có node.exe để chạy script của nó (gỡ Node.js sau khi
  // cài công cụ…): bấm Cài đặt (npm) cũng không được khi chưa có Node.js.
  if (/spawn node(?:\.exe)? ENOENT/i.test(t)) {
    return `${tenAi}: máy chưa có Node.js — công cụ này cài bằng npm nên cần Node.js để chạy. Cài Node.js bản LTS (https://nodejs.org) rồi bấm **Thử kết nối**.`;
  }
  if (/native binary not installed/i.test(t) || (!tuyChon.daChay && (/not recognized|command not found|ENOENT|is not recognized as an internal/i.test(t) || maThoat === 9009 || maThoat === 127))) {
    return `${tenAi} chưa được cài trên máy (hoặc lệnh không đúng). Vào **Kết nối AI**, bấm **Cài đặt**, cài xong bấm **Thử kết nối**${
      LA_WINDOWS ? " (không cần mở lại app: app tự tìm công cụ ở chỗ bộ cài đặt nó)" : " (nếu vẫn báo lỗi, tắt hẳn app rồi mở lại)"
    }.`;
  }
  if (/not logged in|please run \/login|\/login|auth.*(login|required)|unauthenticated|sign in|not signed in|signed out|authentication failed|not authenticated|401|FatalAuthenticationError|credentials/i.test(t)) {
    return `${tenAi} chưa đăng nhập (hoặc phiên đăng nhập đã hết hạn). Vào **Kết nối AI** và bấm **Đăng nhập**.`;
  }
  if (/IneligibleTier|not eligible|ineligible/i.test(t)) {
    return `${tenAi}: tài khoản này không dùng được Gemini CLI nữa. Gói Google AI Pro cá nhân phải dùng **Antigravity CLI** — đổi trong Kết nối AI.`;
  }
  if (/usage limit|rate limit|quota|limit reached|429|too many requests|RESOURCE_EXHAUSTED/i.test(t)) {
    return `${tenAi} đã hết lượt dùng trong gói của bạn. Chờ hạn mức reset rồi thử lại.`;
  }
  // Model không dùng được (xét sau đăng nhập / hết lượt: lời báo của hai lỗi đó cũng hay nhắc tới model).
  if (/invalid model selection|unknown model|unrecognized model|available models|valid models|\bmodel\b[^\n]{0,80}\b(?:not (?:recognized|available|found|supported)|unavailable|does not exist)/i.test(t)) {
    return `${tenAi}: model đang chọn không dùng được với tài khoản (hoặc bản công cụ) này. Vào **Kết nối AI** → ${tenAi} → Model, chọn "Mặc định của gói" (luôn dùng được) hoặc model khác, rồi bấm **Thử kết nối**.${chiTietCongCu(t)}`;
  }
  if (/cannot be used with root/i.test(t)) return `${tenAi}: không chạy được chế độ toàn quyền khi app chạy bằng quyền root/admin.`;
  if (tuyChon.chiLuat) return "";
  return t.trim().slice(0, 1500) || `Lỗi không rõ (mã ${maThoat}).`;
}

// Codex: phiên cũ tạo bằng nhà cung cấp model khác (đổi model_provider trong config.toml, chuyển gói tháng ↔ API key /
// địa chỉ API tùy chỉnh) không nối tiếp được — "Cannot change this thread's model provider from openai to … on resume".
const LOI_PHIEN =
  /no conversation found|invalid session|error resuming|no rollout found|is archived|(conversation|thread|session)\b.{0,60}\b(not found|archived)|no (saved )?session|already exists. use --resume|already in use|cannot change (this|the) (thread|session|conversation)'?s? model provider/i;

// ---------------------------------------------------------------- 🌐 / 🖥 cho Antigravity CLI (thử nghiệm)

// Engine này có dùng được công cụ điều khiển máy tính (🌐 Trình duyệt, 🖥 Màn hình) ở mức quyền này không.
function khongMayTinhO(eng, quyen) {
  return !!eng?.khongMayTinh || (!!eng?.mayTinhChiToan && quyen !== "toan");
}

// Chạy một lệnh ngắn của công cụ (vd. "agy mcp add …") tới khi xong, quá giờ thì dừng. → { ma, ra, loi } (ma < 0: không
// chạy được / quá giờ).
function chayLenhCho(giai, thamSo, { cwd, thoiGian = 20_000 } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = chayTienTrinh(giai, thamSo, { cwd, env: moiTruongSach() });
    } catch (e) {
      resolve({ ma: -1, ra: "", loi: String(e?.message || e) });
      return;
    }
    let ra = "";
    let loi = "";
    let xong = false;
    const ket = (ma) => {
      if (xong) return;
      xong = true;
      clearTimeout(hen);
      if (child.exitCode === null && child.signalCode === null) dungTienTrinh(child);
      resolve({ ma, ra: ra.slice(0, 4000), loi: loi.slice(0, 4000) });
    };
    const hen = setTimeout(() => ket(-2), thoiGian);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (d) => (ra += d));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (d) => (loi += d));
    child.on("error", (e) => {
      loi += String(e?.message || e);
      ket(-1);
    });
    child.on("close", (c) => ket(typeof c === "number" ? c : -1));
    child.stdin?.on("error", () => {});
    child.stdin?.end();
  });
}

// Tên máy chủ MCP app gắn tạm vào cấu hình của agy (cố định để lần mở app sau dọn được nếu app tắt ngang giữa lượt).
const TEN_MCP_AGY = { "trinh-duyet": "xtai-trinh-duyet", "man-hinh": "xtai-man-hinh" };
const FILE_DAU_MCP_AGY = "agy-mcp-dang-gan.json";
const QUA_GIO_MCP_AGY_MS = 20_000;

function ghiDauMcpAgy(thuMucApp, ds) {
  const f = path.join(thuMucApp, FILE_DAU_MCP_AGY);
  try {
    if (ds.length) fs.writeFileSync(f, JSON.stringify({ ten: ds, luc: Date.now() }));
    else fs.rmSync(f, { force: true });
  } catch {
    // không ghi được dấu: lần sau không tự dọn được, không sao
  }
}

async function goMcpAgy(giai, thuMucApp, dsTen) {
  const conLai = [];
  for (const ten of dsTen) {
    const kq = await chayLenhCho(giai, ["mcp", "remove", ten], { cwd: thuMucApp, thoiGian: QUA_GIO_MCP_AGY_MS });
    // Đã không còn (gỡ rồi / chưa từng gắn): coi như xong. Lỗi khác (agy không chạy được…): giữ dấu để lần sau thử lại.
    if (kq.ma !== 0 && !/not found|no such|does not exist|unknown server|không tìm thấy/i.test(`${kq.ra}\n${kq.loi}`)) conLai.push(ten);
  }
  return conLai;
}

// Lần mở app: lượt trước bị tắt ngang (mất điện, tắt app khi đang chạy) còn để lại máy chủ app gắn tạm → gỡ.
async function donMcpAgySot(thuMucApp, cauHinh) {
  const f = path.join(thuMucApp, FILE_DAU_MCP_AGY);
  let dau = null;
  try {
    dau = JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return false;
  }
  const dsTen = (Array.isArray(dau?.ten) ? dau.ten : []).filter((t) => Object.values(TEN_MCP_AGY).includes(t));
  const eng = engineCua(cauHinh);
  let giai = null;
  try {
    giai = eng.mcpQuaLenh ? giaiLenh(lenhCua(cauHinh)) : null;
  } catch {
    giai = null;
  }
  if (!dsTen.length || !giai || giai.khongThay) {
    if (!dsTen.length) ghiDauMcpAgy(thuMucApp, []);
    return false;
  }
  const conLai = await xepHangEngine(eng, () => goMcpAgy(giai, thuMucApp, dsTen));
  ghiDauMcpAgy(thuMucApp, conLai);
  return !conLai.length;
}

// Bọc một lượt agy: phòng ⚡ Toàn quyền bật 🌐 / 🖥 → "agy mcp add" các máy chủ của phòng (giống hệt máy chủ các AI khác
// dùng, gắn vào trình duyệt riêng của phòng qua CDP), chạy lượt, rồi "agy mcp remove" (cả khi lỗi / bị dừng). Gắn không
// được thì lượt vẫn chạy, không có công cụ đó, kèm một dòng thông báo. Chạy trong hàng chờ của agy (một lượt một lúc).
// Tên app đang gắn (theo dấu trên đĩa) — dấu là một TẬP HỢP: tên chỉ rời khỏi dấu khi đã gỡ được thật.
function docDauMcpAgy(thuMucApp) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(thuMucApp, FILE_DAU_MCP_AGY), "utf8"));
    return (Array.isArray(d?.ten) ? d.ten : []).filter((t) => Object.values(TEN_MCP_AGY).includes(t));
  } catch {
    return [];
  }
}

async function voiMcpAgy(thamSo, chay) {
  const eng = engineCua(thamSo.cauHinh);
  if (!eng.mcpQuaLenh || !thamSo.thuMucApp) return chay();
  const phong = thamSo.phong || {};
  const thuMucApp = thamSo.thuMucApp;
  const ma = String(thamSo.maYeuCau || "").replace(/[^\w-]/g, "");
  const daHuy = () => !!ma && huyTruoc.has(ma);
  let giai = null;
  try {
    giai = giaiLenh(lenhCua(thamSo.cauHinh));
  } catch {
    giai = null;
  }
  if (!giai || giai.khongThay) return chay();
  // Mọi lượt agy (mọi mức quyền): còn máy chủ app gắn sót (lần gỡ trước lỗi) → gỡ trước, để lượt này (kể cả lượt
  // không bật 🌐 / 🖥, hay không phải ⚡) không bao giờ chạy với công cụ máy tính của lượt cũ.
  const sot = docDauMcpAgy(thuMucApp);
  if (sot.length) ghiDauMcpAgy(thuMucApp, await goMcpAgy(giai, thuMucApp, sot));
  if (phong.quyen !== "toan" || !(phong.mayTinh?.trinhDuyet || phong.mayTinh?.manHinh) || daHuy()) return chay();
  const ctx = { phongId: phong.id, quyen: "toan", cwd: phong.thuMuc || null, thuMucThem: phong.thuMucThem || [], mayTinh: phong.mayTinh || {}, trinhDuyetCdp: phong.trinhDuyetCdp };
  let ds = {};
  try {
    ds = mayChuMcp(ctx, thuMucApp);
  } catch {
    ds = {};
  }
  const bao = (text) => {
    try {
      thamSo.onSuKien?.({ loai: "ghi-chu", text });
    } catch {
      // giao diện đóng
    }
  };
  const daThu = []; // mọi tên đã thử gắn (add lỗi / quá giờ vẫn có thể đã ghi vào cấu hình) — đều phải gỡ sau lượt
  const daGan = [];
  const loi = [];
  for (const [ten, v] of Object.entries(ds)) {
    const tenAgy = TEN_MCP_AGY[ten];
    if (!tenAgy || !v?.command) continue;
    // Bấm Dừng trong lúc đang gắn: không gắn tiếp (phần đã gắn được gỡ ở finally).
    if (daHuy()) break;
    daThu.push(tenAgy);
    ghiDauMcpAgy(thuMucApp, [...new Set([...docDauMcpAgy(thuMucApp), tenAgy])]);
    // Còn sót từ lần trước (app tắt ngang): gỡ trước, không thì "add" báo trùng tên.
    await chayLenhCho(giai, ["mcp", "remove", tenAgy], { cwd: thuMucApp, thoiGian: QUA_GIO_MCP_AGY_MS });
    const thamSoAdd = ["mcp", "add", ...Object.entries(v.env || {}).flatMap(([k, x]) => ["--env", `${k}=${x}`]), tenAgy, "--", v.command, ...(v.args || [])];
    const kq = await chayLenhCho(giai, thamSoAdd, { cwd: thuMucApp, thoiGian: QUA_GIO_MCP_AGY_MS });
    if (kq.ma === 0) daGan.push(tenAgy);
    else loi.push(`${ten === "trinh-duyet" ? "🌐 Trình duyệt" : "🖥 Màn hình"}: ${catNgan((kq.loi || kq.ra || `mã ${kq.ma}`).trim().split("\n")[0], 200)}`);
  }
  if (daGan.length && !daHuy()) bao(`Đã gắn tạm ${daGan.length === 2 ? "🌐 Trình duyệt và 🖥 Màn hình" : daGan[0] === TEN_MCP_AGY["trinh-duyet"] ? "🌐 Trình duyệt" : "🖥 Màn hình"} cho Antigravity CLI (thử nghiệm) — gỡ ngay sau lượt này.`);
  try {
    const kq = await chay();
    if (loi.length && kq && typeof kq === "object" && !kq.daDung) {
      const ghi = `⚠️ Antigravity CLI chưa nhận công cụ máy tính (thử nghiệm) — ${loi.join("; ")}. Lượt này chạy không có công cụ đó.`;
      return { ...kq, thongBao: kq.thongBao ? `${kq.thongBao}\n${ghi}` : ghi };
    }
    return kq;
  } finally {
    if (daThu.length) {
      const conLai = await goMcpAgy(giai, thuMucApp, daThu);
      const khac = docDauMcpAgy(thuMucApp).filter((t) => !daThu.includes(t));
      ghiDauMcpAgy(thuMucApp, [...new Set([...khac, ...conLai])]);
    }
  }
}

// ---------------------------------------------------------------- hỏi một AI

const dangChay = new Map();

/**
 * Hỏi một AI.
 * cauHinh: { engine, lenh, model, effort, thamSoThem }
 * phong:   { id, thuMuc, thuMucThem, quyen, mayTinh: { trinhDuyet, manHinh }, chiaAgent, dungKetNoi,
 *            soAgentToiDa, agentKhongGioiHan }
 * Trả về { ok, text, phien, daDung?, loiPhien?, model?, thongBao?, ultracode? }
 */
// Engine có cờ xepHang (agy) chạy lần lượt từng yêu cầu; yêu cầu đang chờ vẫn hủy được bằng dung().
const hangCho = new Map();
const huyTruoc = new Set();
const choTrongHang = new Map(); // maYeuCau -> { huy, traLoi } của yêu cầu đang nằm trong hàng chờ

function hoi(thamSo) {
  const eng = engineCua(thamSo.cauHinh);
  if (!eng.xepHang) return voiMcpAgy(thamSo, () => hoiVaThuLai(thamSo));
  const ma = String(thamSo.maYeuCau || "").replace(/[^\w-]/g, "");
  const truoc = hangCho.get(eng) || Promise.resolve();
  if (hangCho.has(eng)) {
    try {
      thamSo.onSuKien?.({ loai: "ghi-chu", text: `Đang chờ lượt: ${eng.ten} chỉ chạy một yêu cầu một lúc…` });
    } catch {
      // bỏ qua
    }
  }
  let traLoi;
  const ketQua = new Promise((r) => (traLoi = r));
  const muc = { huy: false, traLoi };
  if (ma) choTrongHang.set(ma, muc);
  const viec = truoc.then(async () => {
    if (ma && choTrongHang.get(ma) === muc) choTrongHang.delete(ma);
    if (muc.huy) return; // đã bị Dừng khi còn trong hàng chờ
    traLoi(await voiMcpAgy(thamSo, () => hoiVaThuLai(thamSo)));
  });
  const sau = viec.catch(() => traLoi({ ok: false, text: "Lỗi hàng chờ." }));
  hangCho.set(eng, sau);
  sau.then(() => {
    if (hangCho.get(eng) === sau) hangCho.delete(eng);
  });
  return ketQua;
}

// Một lượt hỏi, kèm một lần chạy lại ngay khi công cụ từ chối mức nỗ lực của app lúc khởi động (agy: model không có biến thể
// mức nỗ lực — chưa tốn lượt). Lượt nào chạy không kèm mức nỗ lực đã chọn thì báo effortBoQua (nhãn tin không ghi mức đó)
// và một dòng thông báo (giao diện chỉ hiện một lần mỗi phòng).
async function hoiVaThuLai(thamSo) {
  const eng = engineCua(thamSo.cauHinh);
  let kq = await hoiNgay(thamSo);
  if (kq && !kq.ok && !kq.daDung && eng.thuLaiKhongEffort?.(kq, thamSo.cauHinh)) kq = await hoiNgay(thamSo);
  if (!kq || typeof kq !== "object") return kq;
  const ra = { ...kq };
  delete ra.chiTietLoi; // chỉ dùng để quyết định chạy lại, không đưa ra giao diện
  if (eng.daBoEffort?.(thamSo.cauHinh)) {
    const cd = thamSo.cauHinh || {};
    const model = (cd.model || "").trim();
    const tenModel = model ? (eng.models || []).find(([v]) => v === model)?.[1].split(" — ")[0] || model : "Model mặc định của gói";
    const mucNoLuc = TEN_NO_LUC[(cd.effort || "").trim()] || cd.effort;
    const tenAi = AI_MAC_DINH[thamSo.id]?.ten ?? thamSo.id;
    ra.effortBoQua = true;
    if (!ra.thongBao)
      ra.thongBao = `ℹ️ ${tenModel} không cho chọn mức nỗ lực "${mucNoLuc}" với tài khoản của bạn, nên app chạy với mức mặc định của model. Muốn tắt thông báo này: Kết nối AI → ${tenAi} → Nỗ lực → Mặc định.`;
  }
  return ra;
}

// Chạy một việc bất kỳ trong hàng chờ của engine (vd. đọc hạn mức agy) để không chạy chồng lên lượt AI.
function xepHangEngine(eng, viec) {
  if (!eng?.xepHang) return viec();
  const truoc = hangCho.get(eng) || Promise.resolve();
  const p = truoc.then(viec);
  const sau = p.catch(() => {});
  hangCho.set(eng, sau);
  sau.then(() => {
    if (hangCho.get(eng) === sau) hangCho.delete(eng);
  });
  return p;
}

// Engine cần biết phiên bản công cụ (canPhienBan) thì đọc trước — chờ tối đa CHO_PHIEN_BAN_MS. Trong lúc chờ, yêu cầu
// nằm trong choTrongHang nên "Dừng" trả lời ngay.
function hoiNgay(thamSo) {
  const eng = engineCua(thamSo.cauHinh);
  const ma = String(thamSo.maYeuCau || "").replace(/[^\w-]/g, "");
  if (!eng.canPhienBan?.(thamSo.phong || {}) || (ma && huyTruoc.has(ma))) return hoiNgayThat(thamSo);
  let giai = null;
  try {
    giai = giaiLenh(lenhCua(thamSo.cauHinh));
  } catch {
    giai = null;
  }
  if (!giai || giai.khongThay) return hoiNgayThat(thamSo);
  const thuMucTam = path.join(thamSo.thuMucApp || os.tmpdir(), "tam");
  try {
    fs.mkdirSync(thuMucTam, { recursive: true });
  } catch {
    // hoiNgayThat sẽ báo lỗi thư mục
  }
  return new Promise((resolve, reject) => {
    const muc = { huy: false, traLoi: resolve };
    if (ma) choTrongHang.set(ma, muc);
    let henCho = null;
    new Promise((xong) => {
      henCho = setTimeout(() => xong(null), CHO_PHIEN_BAN_MS);
      phienBanLenh(giai, thuMucTam).then(xong, () => xong(null));
    }).then((phienBan) => {
      clearTimeout(henCho);
      if (ma && choTrongHang.get(ma) === muc) choTrongHang.delete(ma);
      if (!muc.huy) hoiNgayThat(thamSo, phienBan).then(resolve, reject);
    });
  });
}

function hoiNgayThat({ id, cauHinh, phong = {}, phien = null, prompt, thuMucApp, maYeuCau, thoiGianToiDaMs, motLan = false, onSuKien = () => {}, khoaApi = null, anh = [] }, phienBan = null) {
  return new Promise((resolve) => {
    const maSach = String(maYeuCau || "").replace(/[^\w-]/g, "");
    if (maSach && huyTruoc.delete(maSach)) {
      resolve({ ok: false, text: "Đã dừng.", daDung: true });
      return;
    }
    const eng = engineCua(cauHinh);
    const tenAi = AI_MAC_DINH[id]?.ten ?? id;
    const quyen = QUYEN.includes(phong.quyen) ? phong.quyen : "chat";
    const thuMucTam = path.join(thuMucApp, "tam");
    fs.mkdirSync(thuMucTam, { recursive: true });
    let cwd = phong.thuMuc;
    if (!cwd) {
      cwd = path.join(thuMucApp, "phong-trong");
      fs.mkdirSync(cwd, { recursive: true });
    } else if (!fs.existsSync(cwd)) {
      resolve({ ok: false, text: `Thư mục làm việc không còn tồn tại: ${cwd}` });
      return;
    }
    const ma = String(maYeuCau || crypto.randomUUID()).replace(/[^\w-]/g, "");
    const ctx = {
      phongId: phong.id,
      quyen,
      cwd,
      thuMucThem: (phong.thuMucThem || []).filter((d) => d && fs.existsSync(d)),
      mayTinh: phong.mayTinh || {},
      // Endpoint CDP của trình duyệt riêng (chỉ tiến trình chính gán; mayChuMcp kiểm lại dạng).
      trinhDuyetCdp: phong.trinhDuyetCdp,
      chiaAgent: !!phong.chiaAgent,
      // { khongGioiHan, so } — số agent con chạy song song người dùng đã tự đặt cho phòng; null = chưa đặt (giữ mặc định
      // của công cụ).
      gioiHanAgent: gioiHanAgent.gioiHanCongCu(phong),
      phienBan, // [chính, phụ, vá] của công cụ nếu engine cần (canPhienBan) và đọc được; null = chưa rõ
      dungKetNoi: !!phong.dungKetNoi,
      model: (cauHinh.model || "").trim(),
      effort: (cauHinh.effort || "").trim(),
      // Công tắc riêng của Claude Code (engine claude): Ultracode (dùng kèm mọi mức nỗ lực) và chế độ nhanh.
      chonUltracode: cauHinh.ultracode === true,
      nhanh: cauHinh.nhanh === true,
      phien: motLan ? null : phien,
      motLan,
      phienMoi: crypto.randomUUID(),
      prompt,
      maYeuCau: ma,
      maChay: crypto.randomBytes(4).toString("hex"),
      thuMucTam,
      thuMucApp,
      fileTam: [],
      // { ncc, khoa, baseURL } khi lượt chạy bằng API key (dinh-tuyen.js); null = gói tháng.
      khoaApi: khoaApi && typeof khoaApi === "object" && khoaApi.khoa ? khoaApi : null,
      // [{ mime, base64, duong }] ảnh người dùng gửi kèm (tep-media.docAnhGuiAi ở tiến trình chính).
      anh: Array.isArray(anh) ? anh.slice(0, 4) : [],
    };
    ctx.mcp = mayChuMcp(ctx, thuMucApp);
    let dung;
    try {
      dung = eng.xay(ctx);
    } catch (e) {
      resolve({ ok: false, text: `Không dựng được lệnh: ${e.message}` });
      return;
    }
    const thamSoThem = Array.isArray(cauHinh.thamSoThem) ? cauHinh.thamSoThem.filter((x) => typeof x === "string") : [];
    const giai = giaiLenh(lenhCua(cauHinh));
    if (!giai) {
      resolve({ ok: false, text: `${tenAi}: chưa đặt lệnh.` });
      return;
    }
    // Ultracode: workflow nhiều agent có thể chạy rất lâu — cắt giữa chừng là mất cả hạn mức đã tốn.
    const thoiGian = thoiGianToiDaMs ?? (quyen === "chat" ? 10 * 60_000 : ctx.ultracode ? 240 * 60_000 : 120 * 60_000);
    let child;
    try {
      child = chayTienTrinh(giai, [...dung.thamSo, ...thamSoThem], { cwd, env: moiTruongSach(dung.env) });
    } catch (e) {
      for (const f of ctx.fileTam) fs.rm(f, { force: true }, () => {});
      resolve({ ok: false, text: giaiThichLoi(tenAi, e.message, -1) });
      return;
    }

    const tt = {
      phien: null,
      nhap: "",
      daXong: "",
      sauCongCu: "",
      cuoi: null,
      loi: null,
      xong: false,
      model: null,
      dongStdin: null,
      ultracode: !!ctx.ultracode,
      effortChay: ctx.effortChay,
      nhanh: !!ctx.nhanhBat,
      // Lượt chạy bằng API key: nhà cung cấp + địa chỉ API (đọc lời báo lỗi của máy chủ API ngay trong luồng sự kiện).
      nccApi: ctx.khoaApi?.ncc || null,
      diaChiApi: ctx.khoaApi?.baseURL || undefined,
      thongBao: ctx.thongBao || null,
    };
    let stdoutThuan = "";
    let stderr = "";
    let dem = "";
    let xong = false;
    const phat = (e) => {
      if (e.loai === "thong-tin" && e.model) tt.model = e.model;
      if (e.loai === "buoc" || e.loai === "agent") tt.coBuoc = true;
      try {
        onSuKien(e);
      } catch {
        // giao diện đã đóng
      }
    };
    const ketThuc = (kqGoc) => {
      if (xong) return;
      xong = true;
      let kq = kqGoc;
      // Chạy bằng API key mà lỗi do phía API (hết tiền, key sai, giới hạn…): nói đúng lý do (giaiThichLoi chỉ biết lỗi gói
      // tháng — "chưa đăng nhập", "hết lượt dùng trong gói") và báo cho dinh-tuyen.js để chuyển sang gói tháng nếu được.
      // Chỉ xét lỗi CUỐI của chính công cụ (không quét cả stderr: nhật ký máy chủ MCP của người dùng hay có "401" của
      // dịch vụ khác). Chưa có lỗi có cấu trúc thì mới xét vài dòng stderr cuối, bỏ dòng nhật ký MCP.
      if (ctx.khoaApi && kq && !kq.ok && !kq.daDung) {
        // Lỗi có cấu trúc của công cụ (sự kiện lỗi / cảnh báo cuối); kq.chiTietLoi KHÔNG tính vào đây — ở đường thoát mã
        // lỗi nó là phần ĐẦU stderr thô (có thể chỉ là nhật ký MCP, còn lỗi thật nằm cuối). Không xếp loại được thì xét
        // các dòng stderr cuối (đã bỏ dòng nhật ký MCP).
        const coCauTruc = [tt.loi, tt.canhBao].filter(Boolean).join("\n");
        const duoiStderr = String(stderr)
          .split(/\r?\n/)
          .filter((d) => d.trim() && !/\bMCP\b|mcp[_-]?(server|client)|rmcp|\bplaywright\b|windows-mcp/i.test(d))
          .slice(-12)
          .join("\n");
        // Chữ lỗi chung chung do app tự đặt (không phải lời của công cụ): coi như chưa có lỗi có cấu trúc.
        const chung = /^(?:Lỗi|Lượt làm việc thất bại|Antigravity CLI bị dừng giữa chừng\.|Antigravity CLI hết giờ mà chưa trả lời\.)$/;
        const xetStderr = !coCauTruc || chung.test(String(tt.loi || "").trim());
        const tc = { baseURL: ctx.khoaApi.baseURL || undefined };
        const loiApi = (coCauTruc && ketNoiApi.phanLoaiLoiCli(ctx.khoaApi.ncc, coCauTruc, tc)) || (xetStderr ? ketNoiApi.phanLoaiLoiCli(ctx.khoaApi.ncc, duoiStderr, tc) : null);
        if (loiApi) kq = { ...kq, loiApi, text: `${tenAi}: ${loiApi.text}` };
      }
      // Lượt đã dùng công cụ (đọc / sửa file, chạy lệnh…): dinh-tuyen.js không chạy lại cả lượt bằng gói tháng ở ✏️ / ⚡.
      if (kq && !kq.ok && tt.coBuoc) kq = { ...kq, daChayCongCu: true };
      clearTimeout(hen);
      clearTimeout(henAnHan);
      dangChay.delete(ma);
      for (const f of ctx.fileTam) fs.rm(f, { force: true }, () => {});
      const them = {};
      if (tt.thongBao) them.thongBao = tt.thongBao;
      // Chỉ báo Ultracode bật / không khi đã biết chắc (lượt lỗi trước khi Claude Code kịp báo thì không nói gì).
      if (ctx.ultracode && tt.ultracodeBat !== undefined) them.ultracode = tt.ultracodeBat;
      // Lượt kết thúc khi việc nền chưa xong: giao diện ghi agent còn "đang chạy" là "đã dừng", không phải "xong".
      if (tt.viecNen?.size || tt.choKetQuaCuoi) them.chuaXong = true;
      resolve({ phien: tt.phien || phien || null, model: tt.model, ...them, ...kq });
    };
    dangChay.set(ma, { child, ketThuc });
    // Claude Code: đã có câu trả lời tạm mà workflow / agent nền chưa xong (hoặc xong rồi nhưng CLI chưa trả lời tiếp).
    const viecNenDo = () => !!tt.daCoKetQua && !!(tt.viecNen?.size || tt.choKetQuaCuoi);
    // Lượt kết thúc giữa chừng khi việc nền chưa xong: phần đã có chỉ là trả lời tạm — ghi rõ, không coi là câu trả lời xong.
    // Chưa có câu trả lời thành công nào (result chỉ toàn lỗi): vẫn là lỗi, kèm lý do.
    const ketQuaDoDang = (lyDo) => {
      const ghi = `⚠️ Workflow / agent nền chưa xong: ${lyDo}.`;
      const tam = String(tt.cuoi ?? "").trim() || (tt.loi ? "" : tt.daXong.trim());
      if (tam) return { ok: true, text: `${tam}\n\n${ghi} Phần trên chỉ là trả lời tạm, chưa phải kết quả cuối.` };
      return { ok: false, text: tt.loi ? `${giaiThichLoi(tenAi, tt.loi, -1, { daChay: true })}\n\n${ghi}` : ghi };
    };
    // Lượt CLI tự chạy tiếp (sau khi việc nền xong) bị lỗi mà trước đó đã có câu trả lời thành công: giữ câu trả lời đó kèm
    // lỗi, vẫn ok để phòng lưu phiên (đã chứa kết quả của workflow) — hỏi tiếp không phải chạy lại cả workflow.
    const ketQuaLoiLuotSau = (maThoat) => {
      const tot = String(tt.cuoi ?? "").trim();
      if (!tt.loi || !tot || !tt.dsKetQua?.some((k) => !k.loi)) return null;
      return {
        ok: true,
        text: `${tot}\n\n⚠️ Lượt trả lời tiếp sau khi workflow / agent nền xong bị lỗi: ${giaiThichLoi(tenAi, tt.loi, maThoat, { daChay: true })} Phiên vẫn được giữ — nhắn "tiếp tục" để ${tenAi} trả lời tiếp, không phải chạy lại.`,
      };
    };
    // Câu trả lời đã nhận (sự kiện kết thúc) — dùng khi CLI không tự thoát hoặc bị dừng vì quá giờ.
    // lyDo: vì sao lượt dừng, dùng khi việc nền chưa xong.
    const ketQuaDaNhan = (lyDo) => {
      eng.ketThuc?.(ctx, tt, stdoutThuan);
      if (viecNenDo()) return ketQuaDoDang(lyDo);
      if (tt.loi) return ketQuaLoiLuotSau(-1);
      const cuoi = String(tt.cuoi ?? "").trim() || tt.daXong.trim() || tt.nhap.trim();
      return cuoi ? { ok: true, text: cuoi } : null;
    };
    const hen = setTimeout(() => {
      dungTienTrinh(child);
      const quaGio = thoiGian >= 60_000 ? `quá ${Math.round(thoiGian / 60000)} phút` : `quá ${Math.round(thoiGian / 1000)} giây`;
      const daNhan = tt.xong || tt.daCoKetQua ? ketQuaDaNhan(`${tenAi} làm ${quaGio} nên app đã dừng`) : null;
      ketThuc(daNhan || { ok: false, text: `${tenAi} làm quá lâu (${quaGio}) nên app đã dừng.` });
    }, thoiGian);
    let henAnHan = null;
    const henKetThucSom = () => {
      // Đã có sự kiện kết thúc mà tiến trình chưa đóng (con cháu còn giữ ống dẫn…): đợi 15 giây rồi tự dừng.
      // Trừ khi lượt tiếp theo đã bắt đầu, hoặc còn chờ workflow/agent nền và lượt CLI tự chạy tiếp khi chúng xong —
      // chờ chỉ khi chính CLI còn sống.
      if (xong) return;
      if (!tt.xong || (!tt.daThoat && (tt.viecNen?.size || tt.choKetQuaCuoi))) {
        clearTimeout(henAnHan);
        henAnHan = null;
        return;
      }
      if (henAnHan) return;
      henAnHan = setTimeout(() => {
        if (xong) return;
        dungTienTrinh(child);
        ketThuc(ketQuaDaNhan(`${eng.ten} đã thoát (mã ${tt.maThoat ?? "?"})`) || { ok: false, text: giaiThichLoi(tenAi, tt.loi || tt.canhBao || "Không có câu trả lời.", -1, { daChay: true }) });
      }, Number(process.env.PCA_CHO_THOAT_MS) || 15_000);
      henAnHan.unref?.();
    };

    const xuLyDong = (dong) => {
      const s = dong.trim();
      if (!s) return;
      if (s.startsWith("{")) {
        try {
          const o = JSON.parse(s);
          // Vài dòng JSON cuối (đã cắt ngắn) — chỉ để báo rõ khi lượt kết thúc mà không đọc được chữ trả lời nào.
          tt.jsonCuoi = [...(tt.jsonCuoi || []).slice(-2), catNgan(s, 300)];
          eng.doc(o, tt, phat);
          henKetThucSom();
          return;
        } catch {
          // không phải JSON
        }
      }
      stdoutThuan += `${dong}\n`;
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      const chu = String(d);
      if (dung.chuThuong) {
        stdoutThuan += chu;
        phat({ loai: "chu", text: stdoutThuan });
        return;
      }
      dem += chu;
      let i;
      while ((i = dem.indexOf("\n")) >= 0) {
        xuLyDong(dem.slice(0, i));
        dem = dem.slice(i + 1);
      }
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", (e) => ketThuc({ ok: false, text: giaiThichLoi(tenAi, e.message, -1) }));
    child.on("exit", (maThoat, tinHieu) => {
      // Chính CLI đã thoát (ống dẫn có thể còn bị con cháu giữ): không còn lượt tự chạy tiếp nào để chờ.
      tt.daThoat = true;
      tt.maThoat = maThoat ?? tinHieu;
      henKetThucSom();
    });
    child.on("close", (maThoat) => {
      if (dem) xuLyDong(dem);
      eng.ketThuc?.(ctx, tt, stdoutThuan);
      if (viecNenDo()) {
        // CLI thoát (lỗi, hết bộ nhớ, bị tắt…) khi workflow / agent nền chưa xong.
        const dongLoi = catNgan(stderr.trim().split(/\r?\n/).pop() || "", 160);
        return ketThuc(ketQuaDoDang(`${eng.ten} đã thoát (mã ${maThoat ?? tt.maThoat ?? "?"}${dongLoi ? `: ${dongLoi}` : ""})`));
      }
      if (tt.loi) {
        return ketThuc(ketQuaLoiLuotSau(maThoat) || { ok: false, text: giaiThichLoi(tenAi, tt.loi, maThoat, { daChay: true }), loiPhien: !!phien && LOI_PHIEN.test(tt.loi), chiTietLoi: catNgan(String(tt.loi), 4000) });
      }
      const cuoi = (dung.chuThuong ? stdoutThuan : (tt.cuoi ?? "")).trim();
      if (cuoi) return ketThuc({ ok: true, text: cuoi });
      if (maThoat === 0 || tt.xong || tt.daCoKetQua) {
        const daLam = tt.daXong.trim() || tt.nhap.trim();
        if (daLam) return ketThuc({ ok: true, text: daLam });
        // Antigravity / Gemini CLI không gửi chữ nào trong luồng JSON: không được nói "xong" khi thật ra app không đọc được
        // câu trả lời. CLI in thẳng câu trả lời ra stdout → lấy; chỉ có lời báo ở stderr (chưa đăng nhập, hết lượt,
        // AGY_ERROR, thao tác bị chặn…) → giải thích lời đó; không có gì → báo rõ kèm vài dòng cuối để người hỗ trợ xem.
        if (eng.baoKhiTrong && !tt.coBuoc) {
          const thuan = stdoutThuan.trim();
          if (thuan && !/^[[{]/.test(thuan)) return ketThuc({ ok: true, text: thuan });
          const loiRa = stderr.trim();
          const giaiThich = loiRa ? giaiThichLoi(tenAi, loiRa, maThoat, { daChay: !giai.shell, chiLuat: true }) : "";
          if (giaiThich) return ketThuc({ ok: false, text: giaiThich });
          const dong = [...(tt.jsonCuoi || []), ...(thuan ? [catNgan(thuan, 300)] : [])].slice(-3);
          return ketThuc({
            ok: false,
            text: `${tenAi}: ${eng.ten} chạy xong nhưng app không nhận được chữ trả lời nào. Bấm ↻ Thử lại; nếu vẫn vậy, chụp màn hình tin này gửi người hỗ trợ.${chiTietCongCu(loiRa)}${
              dong.length ? `\n\n\`\`\`\n${dong.join("\n")}\n\`\`\`` : ""
            }`,
          });
        }
        return ketThuc({ ok: true, text: "_(xong, không có lời nhắn)_" });
      }
      const chiTiet = `${stderr}\n${stdoutThuan}`.trim();
      ketThuc({ ok: false, text: giaiThichLoi(tenAi, tt.canhBao || chiTiet, maThoat, { daChay: !giai.shell }), loiPhien: !!phien && LOI_PHIEN.test(chiTiet), chiTietLoi: catNgan(chiTiet, 4000) });
    });
    child.stdin.on("error", () => {});
    if (dung.stdin === null || dung.stdin === undefined) child.stdin.end();
    else if (dung.giuStdin) {
      // Claude (stream-json vào): giữ stdin mở tới khi có kết quả rồi mới đóng.
      tt.dongStdin = () => child.stdin.end();
      child.stdin.write(dung.stdin, "utf8");
    } else child.stdin.end(dung.stdin, "utf8");
  });
}

function dung(maYeuCau) {
  const ma = String(maYeuCau || "").replace(/[^\w-]/g, "");
  const cho = choTrongHang.get(ma);
  if (cho) {
    // Đang chờ lượt: trả "Đã dừng" ngay, khi tới lượt thì bỏ qua.
    choTrongHang.delete(ma);
    cho.huy = true;
    cho.traLoi({ ok: false, text: "Đã dừng.", daDung: true });
    return;
  }
  const viec = dangChay.get(ma);
  if (!viec) {
    // Có thể đang nằm trong hàng chờ: đánh dấu để khi tới lượt thì bỏ qua.
    if (ma) {
      huyTruoc.add(ma);
      setTimeout(() => huyTruoc.delete(ma), 30 * 60_000).unref?.();
    }
    return;
  }
  dungTienTrinh(viec.child);
  viec.ketThuc({ ok: false, text: "Đã dừng.", daDung: true });
}

function dungTatCa() {
  for (const k of [...choTrongHang.keys()]) dung(k);
  for (const k of [...dangChay.keys()]) dung(k);
}

// Kiểm tra công cụ đã cài chưa ("<lệnh> --version").
// Trả về { daCai, phienBan, duongDan, ngoaiPath, khongThay, loi }: khongThay = không tìm thấy lệnh ở đâu cả; còn tìm
// thấy mà chạy không được thì loi là dòng lỗi ngắn (để giao diện nói "tìm thấy … nhưng chạy lỗi", không nói "chưa cài").
function kiemTra(cauHinh) {
  return new Promise((resolve) => {
    const giai = giaiLenh(lenhCua(cauHinh));
    if (!giai || giai.khongThay) return resolve({ daCai: false, phienBan: "", khongThay: true, loi: "" });
    const xong = (kq) => resolve({ daCai: false, phienBan: "", duongDan: giai.file, ngoaiPath: !!giai.pathMoi, khongThay: false, loi: "", ...kq });
    // ENOENT mà file vẫn có thật (Linux/macOS: trình thông dịch trong dòng #! hay bộ nạp của file chạy không có) là tìm
    // thấy mà chạy lỗi, không phải "không thấy".
    // Shim npm (Codex / Gemini CLI) tìm thấy nhưng không có node.exe để chạy script của nó: tìm thấy mà thiếu Node.js.
    const thieuNode = (e) => e?.code === "ENOENT" && giai.file === "node" && /\.[cm]?js$/i.test(String(giai.thamSoDau?.[0] || ""));
    const khongCoFile = (e) => e?.code === "ENOENT" && !(path.isAbsolute(giai.file) && FS_THAT.laFile(giai.file));
    const loiChay = (e) =>
      thieuNode(e)
        ? { khongThay: false, duongDan: giai.thamSoDau[0], loi: "Máy chưa có Node.js (công cụ cài bằng npm cần Node.js để chạy)." }
        : { khongThay: khongCoFile(e), loi: dongLoiNgan(e?.message) };
    let child;
    try {
      child = chayTienTrinh(giai, ["--version"], { env: moiTruongSach() });
    } catch (e) {
      return xong(loiChay(e));
    }
    let ra = "";
    let loiRa = "";
    const hen = setTimeout(() => {
      dungTienTrinh(child);
      xong({ loi: "Lệnh không trả lời sau 20 giây." });
    }, 20_000);
    // Chỉ cần dòng đầu: giữ tối đa ~4000 ký tự mỗi luồng ("Chọn file…" chọn nhầm chương trình in không ngừng thì bộ nhớ
    // của app không phình theo).
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      if (ra.length < 4000) ra += String(d);
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (d) => {
      if (loiRa.length < 4000) loiRa += String(d);
    });
    child.on("error", (e) => {
      clearTimeout(hen);
      xong(loiChay(e));
    });
    child.on("close", (ma) => {
      clearTimeout(hen);
      const daCai = ma === 0 && !!ra.trim();
      const phienBan = ra.trim().split(/\r?\n/)[0].slice(0, 80);
      // Ghi luôn vào bộ đệm phiên bản (vd. vừa cập nhật Codex rồi bấm Thử kết nối: lượt sau dùng ngay bản mới).
      ghiPhienBan(giai, daCai ? soPhienBan(phienBan) : null);
      // duongDan: file thật đang dùng (cho người dùng biết app tìm thấy công cụ ở đâu khi nó không nằm trong PATH).
      // Đã chạy được file là đã tìm thấy: mã 9009 (cmd.exe) / 127 ở đây là lệnh BÊN TRONG không có (shim gọi node mà máy
      // chưa có Node.js, file .bat gọi chương trình đã gỡ…) — báo "tìm thấy mà chạy lỗi" kèm dòng lỗi, không nói "chưa thấy".
      xong({ daCai, phienBan, khongThay: false, loi: daCai ? "" : dongLoiNgan(loiRa || ra) || `Lệnh thoát với mã ${ma}.` });
    });
  });
}

// Dòng lỗi đầu tiên có chữ, tối đa ~200 ký tự (bỏ mã màu ANSI).
function dongLoiNgan(text) {
  const dong = String(text || "")
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .split(/\r?\n/)
    .map((d) => d.trim())
    .find(Boolean);
  return dong ? (dong.length > 200 ? `${dong.slice(0, 199)}…` : dong) : "";
}

// Hỏi Claude Code — không chạy lượt AI, không tốn hạn mức — xem tài khoản + model đang chọn có bật được Ultracode không.
// Trả về { hoTro: true | false | null (không rõ), lyDo, model, text }.
function kiemTraUltracode(cauHinh, { thuMucApp, thoiGianMs = 30_000 } = {}) {
  return new Promise((resolve) => {
    const tenAi = AI_MAC_DINH.claude.ten;
    const giai = giaiLenh(lenhCua(cauHinh));
    if (!giai || giai.khongThay) return resolve({ hoTro: null, lyDo: "chua-cai", model: "", text: "Chưa thấy Claude Code trên máy — bấm Cài đặt, cài xong bấm Thử kết nối." });
    const thuMucTam = path.join(thuMucApp || os.tmpdir(), "tam");
    const file = path.join(thuMucTam, `uc-${crypto.randomUUID()}.json`);
    try {
      fs.mkdirSync(thuMucTam, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ultracode: true, enableWorkflows: true }));
    } catch (e) {
      return resolve({ hoTro: null, lyDo: "loi", model: "", text: e.message });
    }
    const model = String(cauHinh.model || "").trim();
    // Không nạp MCP của người dùng (--strict-mcp-config): chỉ cần đọc cài đặt, không cần khởi động máy chủ nào.
    const t = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--strict-mcp-config", "--settings", file];
    if (model && model !== "default") t.push("--model", model);
    let child;
    try {
      child = chayTienTrinh(giai, t, { cwd: thuMucTam, env: moiTruongSach() });
    } catch (e) {
      fs.rm(file, { force: true }, () => {});
      return resolve({ hoTro: null, lyDo: "chua-cai", model: "", text: giaiThichLoi(tenAi, e.message, -1) });
    }
    let xong = false;
    let dem = "";
    let loiRa = "";
    let dsModel = null;
    let taiKhoan = null;
    const ket = (kq) => {
      if (xong) return;
      xong = true;
      clearTimeout(hen);
      try {
        child.stdin.end();
      } catch {
        // đã đóng
      }
      dungTienTrinh(child);
      fs.rm(file, { force: true }, () => {});
      resolve(kq);
    };
    const hen = setTimeout(() => ket({ hoTro: null, lyDo: "qua-gio", model: "", text: "Claude Code trả lời chậm nên chưa kiểm tra được Ultracode. Cứ chat thử: nếu không bật được, app sẽ báo ngay trong phòng." }), thoiGianMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      dem += String(d);
      let i;
      while ((i = dem.indexOf("\n")) >= 0) {
        const dong = dem.slice(0, i).trim();
        dem = dem.slice(i + 1);
        if (!dong.startsWith("{")) continue;
        let o;
        try {
          o = JSON.parse(dong);
        } catch {
          continue;
        }
        if (o.type !== "control_response") continue;
        const r = o.response || {};
        if (r.request_id === "pca-uc-khoi-tao" && r.subtype === "success") {
          dsModel = r.response?.models ?? null;
          taiKhoan = r.response?.account ?? null;
        } else if (r.request_id === MA_HOI_ULTRACODE) return ket(ketQuaUltracode(r, dsModel, model, taiKhoan));
      }
    });
    child.stderr.on("data", (d) => {
      loiRa = (loiRa + String(d)).slice(-4000);
    });
    child.on("error", (e) => ket({ hoTro: null, lyDo: "loi", model: "", text: giaiThichLoi(tenAi, e.message, -1) }));
    child.on("close", (ma) => ket({ hoTro: null, lyDo: "loi", model: "", text: giaiThichLoi(tenAi, loiRa || `Claude Code thoát (mã ${ma}) mà không trả lời.`, ma, { daChay: !giai.shell }) }));
    child.stdin.on("error", () => {});
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "pca-uc-khoi-tao", request: { subtype: "initialize" } })}\n`);
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: MA_HOI_ULTRACODE, request: { subtype: "get_settings" } })}\n`);
  });
}

// Kiểm tra công cụ phụ cho điều khiển máy tính: npx (trình duyệt) và uvx (màn hình).
async function kiemTraMayTinh() {
  const co = (lenh) => kiemTra({ engine: "claude", lenh });
  const [npx, uvx] = await Promise.all([co("npx"), co("uvx")]);
  return { npx: npx.daCai, uvx: uvx.daCai };
}

// Thông tin cho giao diện: danh sách model / mức nỗ lực / lệnh cài đặt theo engine.
function moTaEngine() {
  return Object.fromEntries(
    Object.entries(ENGINE).map(([k, e]) => [
      k,
      {
        ten: e.ten,
        lenh: e.lenh,
        tenFileWindows: e.tenFileWindows,
        models: e.models,
        efforts: e.efforts,
        gioiHanPrompt: e.gioiHanPrompt || 0,
        khongMayTinh: !!e.khongMayTinh,
        mayTinhChiToan: !!e.mayTinhChiToan,
        // Ultraconnector: nhà cung cấp API của công cụ (key nào dùng được), công cụ chỉ chạy bằng API key (DeepSeek).
        ncc: ketNoiApi.NCC_CUA_ENGINE[k] || null,
        chiApi: !!e.chiApi,
        coDangNhap: !!e.dangNhap,
        // Nút Cập nhật: lenhCapNhat = lệnh con của chính công cụ ("update"); không có thì capNhat là lệnh riêng (npm / bộ cài).
        // "Cập nhật tất cả" gộp các AI dùng chung một công cụ (Claude + DeepSeek = Claude Code) thành một cửa sổ.
        lenhCapNhat: e.lenhCapNhat || "",
        capNhat: e.lenhCapNhat ? "" : e.capNhat || e.caiDat || "",
        // Tên máy chủ MCP 🌐 / 🖥 mà AI thấy (agy: app gắn tạm với tên riêng).
        tenMcp: e.mcpQuaLenh ? { ...TEN_MCP_AGY } : { "trinh-duyet": "trinh-duyet", "man-hinh": "man-hinh" },
        // Chạy với thư mục cấu hình riêng của app (không nạp plugin / MCP / kết nối của người dùng): DeepSeek luôn.
        cauHinhRieng: !!e.chiApi,
      },
    ]),
  );
}

module.exports = {
  LOI_PHIEN,
  timTrongPath,
  AI_MAC_DINH,
  ENGINE,
  QUYEN,
  hoi,
  dung,
  dungTatCa,
  kiemTra,
  kiemTraMayTinh,
  kiemTraUltracode,
  moTaEngine,
  moiTruongSach,
  moiTruongChoLenh,
  cuaSoLenh,
  giaiLenh,
  tachLenh,
  chayTienTrinh,
  dungTienTrinh,
  mayChuMcp,
  thuMucChayTrinhDuyet,
  lyDoChanTrinhDuyet,
  lenhCua,
  engineCua,
  lenhTuFileChon,
  thoiDiemMs,
  xepHangEngine,
  khongMayTinhO,
  donMcpAgySot,
  TEN_MCP_AGY,
  FILE_DAU_MCP_AGY,
  // tìm lệnh trên Windows (xuất ra để kiểm thử)
  phanTichRegQuery,
  phanTichFileReg,
  dungPathTuRegistry,
  thuMucBietTruoc,
  datPath,
  ghepPathRegistry,
  // số agent con chạy song song & phiên bản công cụ (xuất ra để kiểm thử)
  envGioiHanClaude,
  coWorkflowClaude,
  thamSoGioiHanCodex,
  soPhienBan,
  duPhienBan,
};
