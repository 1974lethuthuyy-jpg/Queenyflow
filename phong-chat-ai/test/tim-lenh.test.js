// Kiểm thử tìm lệnh trên Windows (PATH cũ của app, PATH mới trong registry, vị trí cài đặt chuẩn) bằng hệ thống file
// và registry GIẢ tiêm vào giaiLenh — chạy được trên Linux/macOS, không cần Windows.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const cli = require("../cli");

const W = path.win32;

// Hệ thống file giả: { "C:\\...\\file": "nội dung" } (không phân biệt hoa thường, như Windows).
function fsGia(files = {}, thuMuc = {}) {
  const f = new Map(Object.entries(files).map(([k, v]) => [k.toLowerCase(), v]));
  const d = new Map(Object.entries(thuMuc).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    laFile: (p) => f.has(p.toLowerCase()),
    docChu: (p) => {
      if (!f.has(p.toLowerCase())) throw Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
      return f.get(p.toLowerCase());
    },
    docDau: (p, n) => Buffer.from(String(f.get(p.toLowerCase()) ?? ""), "latin1").subarray(0, n),
    dsThuMuc: (p) => d.get(p.toLowerCase()) || [],
  };
}

// Kết quả "reg query <khóa>" (ASCII).
const regQuery = (khoa, dong) => Buffer.from(`\r\nHKEY_${khoa}\r\n${dong.map(([ten, kieu, giaTri]) => `    ${ten}    ${kieu}    ${giaTri}`).join("\r\n")}\r\n\r\n`, "latin1");

// File .reg của "reg export": UTF-16LE + BOM; hex(2) gói dòng bằng ",\" + 2 dấu cách như regedit.
function hex2(ten, chuoi) {
  const bytes = [...Buffer.from(`${chuoi}\0`, "utf16le")].map((b) => b.toString(16).padStart(2, "0"));
  let dong = `"${ten}"=hex(2):`;
  const ra = [];
  bytes.forEach((b, i) => {
    const phan = b + (i < bytes.length - 1 ? "," : "");
    if (dong.length + phan.length > 77) {
      ra.push(`${dong}\\`);
      dong = "  ";
    }
    dong += phan;
  });
  ra.push(dong);
  return ra.join("\r\n");
}
const fileReg = (dong) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`${dong.join("\r\n")}\r\n\r\n`, "utf16le")]);

// Registry giả: query trả buffer cho HKLM/HKCU; export ghi file .reg (UTF-16) vào đúng đường dẫn app đưa.
function regGia({ may = null, nguoiDung = null, xuat = {} } = {}) {
  const goi = [];
  const ham = (thamSo) => {
    goi.push(thamSo);
    const laMay = thamSo[1].startsWith("HKLM");
    if (thamSo[0] === "query") return laMay ? may : nguoiDung;
    if (thamSo[0] === "export") {
      const buf = laMay ? xuat.may : xuat.nguoiDung;
      if (!buf) return null;
      fs.writeFileSync(thamSo[2], buf);
      return Buffer.from("The operation completed successfully.\r\n");
    }
    return null;
  };
  ham.goi = goi;
  return ham;
}

const NGUOI = "C:\\Users\\Nguyễn Văn A";
const envGoc = (them = {}) => ({
  USERPROFILE: NGUOI,
  APPDATA: `${NGUOI}\\AppData\\Roaming`,
  LOCALAPPDATA: `${NGUOI}\\AppData\\Local`,
  SystemRoot: "C:\\Windows",
  ProgramFiles: "C:\\Program Files",
  PATHEXT: ".COM;.EXE;.BAT;.CMD;.VBS;.JS",
  Path: "C:\\Windows\\system32;C:\\Windows",
  ...them,
});
const tim = (lenh, { env = envGoc(), files = {}, thuMuc = {}, reg = regGia() } = {}) => cli.giaiLenh(lenh, { nenTang: "win32", env, chayReg: reg, ...fsGia(files, thuMuc) });

// Shim .cmd do cmd-shim của npm sinh ra.
const shimExe = (dich) => `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\${dich}"   %*\r\n`;
const shimJs = (dich) =>
  `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${dich}" %*\r\n`;

test("Linux/macOS: giữ nguyên tên lệnh, không dò thêm gì", () => {
  const cam = () => {
    throw new Error("không được dò file trên Linux/macOS");
  };
  assert.deepEqual(cli.giaiLenh("claude --x", { nenTang: "linux", laFile: cam, chayReg: cam }), { file: "claude", thamSoDau: ["--x"], shell: false });
  assert.deepEqual(cli.giaiLenh("claude", { nenTang: "darwin", laFile: cam, chayReg: cam }), { file: "claude", thamSoDau: [], shell: false });
  if (process.platform !== "win32") assert.deepEqual(cli.giaiLenh("claude"), { file: "claude", thamSoDau: [], shell: false });
});

test("Claude Code cài bằng bộ cài gốc (%USERPROFILE%\\.local\\bin) mà không có trong PATH: vẫn tìm thấy", () => {
  const exe = `${NGUOI}\\.local\\bin\\claude.exe`;
  const g = tim("claude", { files: { [exe]: "MZ\x90\0" } });
  assert.equal(g.file, exe);
  assert.equal(g.shell, false);
  assert.ok(!g.khongThay);
  const dsPath = g.pathMoi.split(";");
  assert.ok(dsPath.includes(`${NGUOI}\\.local\\bin`), "thư mục của lệnh có trong PATH của tiến trình con");
  assert.equal(dsPath[0], "C:\\Windows\\system32", "giữ PATH cũ, System32 vẫn đứng đầu");
});

test("Có trong PATH hiện tại thì dùng luôn, không đọc registry", () => {
  const reg = regGia();
  const g = tim("claude", { env: envGoc({ Path: `C:\\Windows\\system32;${NGUOI}\\.local\\bin` }), files: { [`${NGUOI}\\.local\\bin\\claude.exe`]: "MZ" }, reg });
  assert.equal(g.file, `${NGUOI}\\.local\\bin\\claude.exe`);
  assert.equal(g.pathMoi, undefined);
  assert.equal(reg.goi.length, 0);
});

test("Không nhận nhầm claude.exe của Claude Desktop (WindowsApps); không thấy ở đâu thì báo chưa cài, không qua cmd.exe", () => {
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps`;
  const env = envGoc({ Path: `C:\\Windows\\system32;${winApps}` });
  const chiDesktop = tim("claude", { env, files: { [`${winApps}\\claude.exe`]: "" } });
  assert.equal(chiDesktop.khongThay, true);
  assert.throws(() => cli.chayTienTrinh(chiDesktop, ["--version"]), (e) => e.code === "ENOENT" && /ENOENT/.test(e.message));
  const exe = `${NGUOI}\\.local\\bin\\claude.exe`;
  const coCa = tim("claude", { env, files: { [`${winApps}\\claude.exe`]: "", [exe]: "MZ" } });
  assert.equal(coCa.file, exe);
  // Lệnh khác (vd. python) trong WindowsApps vẫn dùng được.
  assert.equal(tim("python", { env, files: { [`${winApps}\\python.exe`]: "" } }).file, `${winApps}\\python.exe`);
});

test("PATH mới trong registry (REG_EXPAND_SZ, cài sau khi mở app): shim npm trỏ tới claude.exe chạy thẳng", () => {
  const thuMuc = "C:\\Users\\an\\tools\\npm-global";
  const exe = `${thuMuc}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
  const reg = regGia({
    may: regQuery("LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", [["Path", "REG_EXPAND_SZ", "%SystemRoot%\\system32;%SystemRoot%"]]),
    nguoiDung: regQuery("CURRENT_USER\\Environment", [
      ["Path", "REG_EXPAND_SZ", "%USERPROFILE%\\tools\\npm-global;%TOOLS_MOI%\\bin"],
      ["TOOLS_MOI", "REG_SZ", "D:\\cong-cu"],
    ]),
  });
  const env = envGoc({ USERPROFILE: "C:\\Users\\an", APPDATA: "C:\\Users\\an\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\an\\AppData\\Local" });
  const g = tim("claude", { env, reg, files: { [`${thuMuc}\\claude.cmd`]: shimExe("node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"), [exe]: "MZ\x90\0" } });
  assert.equal(g.file, exe);
  assert.equal(g.shell, false, "không chạy qua cmd.exe");
  const dsPath = g.pathMoi.split(";");
  assert.ok(dsPath.includes(thuMuc));
  assert.ok(dsPath.includes("D:\\cong-cu\\bin"), "biến mới tạo trong registry cũng được mở rộng");
  assert.deepEqual(
    reg.goi.map((t) => t[0]),
    ["export", "query", "export", "query"],
    "đọc bằng reg export (UTF-16) trước; export không được mới dùng reg query",
  );
  assert.ok(
    reg.goi.every(
      (t) =>
        ["HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", "HKCU\\Environment"].includes(t[1]) &&
        (t[0] === "query" ? t.length === 2 : t.length === 4 && t[3] === "/y" && path.basename(t[2]).startsWith("xom-tro-env-")),
    ),
    "tham số reg.exe cố định, không lấy từ dữ liệu ngoài",
  );
});

test("Tên người dùng có dấu: đọc registry qua reg export (UTF-16), shim .js chạy bằng node.exe tìm trong PATH mới", () => {
  const npm = `${NGUOI}\\Công cụ\\npm`;
  const js = `${npm}\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js`;
  const oem = Buffer.concat([Buffer.from("\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    C:\\Users\\Nguy", "latin1"), Buffer.from([0xd2]), Buffer.from("n\r\n", "latin1")]);
  const reg = regGia({
    may: regQuery("LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", [["Path", "REG_EXPAND_SZ", "%SystemRoot%\\system32;C:\\Program Files\\nodejs\\"]]),
    nguoiDung: oem,
    xuat: {
      nguoiDung: fileReg([
        "Windows Registry Editor Version 5.00",
        "",
        "[HKEY_CURRENT_USER\\Environment]",
        '"OneDrive"="C:\\\\Users\\\\Nguyễn Văn A\\\\OneDrive"',
        hex2("Path", "%USERPROFILE%\\Công cụ\\npm;%USERPROFILE%\\AppData\\Local\\Microsoft\\WindowsApps"),
        "",
        "[HKEY_CURRENT_USER\\Environment\\Con]",
        '"Path"="C:\\\\khong-duoc-doc"',
      ]),
    },
  });
  const g = tim("gemini", {
    env: envGoc({ ProgramFiles: "D:\\Apps" }),
    reg,
    files: { [`${npm}\\gemini.cmd`]: shimJs("node_modules\\@google\\gemini-cli\\bundle\\gemini.js"), [js]: "// gemini", "C:\\Program Files\\nodejs\\node.exe": "MZ" },
  });
  assert.equal(g.file, "C:\\Program Files\\nodejs\\node.exe");
  assert.deepEqual(g.thamSoDau, [js]);
  assert.equal(g.shell, false);
  assert.ok(reg.goi.some((t) => t[0] === "export" && t[1] === "HKCU\\Environment" && t[3] === "/y"), "có dùng reg export … /y");
  const dsPath = g.pathMoi.split(";");
  assert.ok(dsPath.includes(npm));
  assert.ok(dsPath.some((d) => d.replace(/\\$/, "") === "C:\\Program Files\\nodejs"), "thư mục node.exe (từ PATH máy trong registry)");
  assert.ok(!dsPath.includes("C:\\khong-duoc-doc"), "bỏ khóa con");
  const tep = reg.goi.find((t) => t[0] === "export")[2];
  assert.equal(fs.existsSync(tep), false, "file .reg tạm phải được xóa");
});

test("Shim npm trỏ tới file giữ chỗ (npm bỏ qua postinstall, không phải .exe thật): chạy qua shim như cũ", () => {
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const g = tim("claude", {
    env: envGoc({ Path: `C:\\Windows\\system32;${npm}` }),
    files: { [`${npm}\\claude.cmd`]: shimExe("node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"), [`${npm}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`]: "placeholder: run npm rebuild" },
  });
  assert.equal(g.file, `${npm}\\claude.cmd`);
  assert.equal(g.shell, true);
});

test("Antigravity: bỏ qua launcher của IDE nếu có agy.exe của CLI (%LOCALAPPDATA%\\agy\\bin)", () => {
  const ide = `${NGUOI}\\AppData\\Local\\Programs\\Antigravity\\bin`;
  const cliAgy = `${NGUOI}\\AppData\\Local\\agy\\bin\\agy.exe`;
  const env = envGoc({ Path: `C:\\Windows\\system32;${ide}` });
  const g = tim("agy", { env, files: { [`${ide}\\agy.exe`]: "MZ", [cliAgy]: "MZ" } });
  assert.equal(g.file, cliAgy);
  const dsPath = g.pathMoi.split(";");
  const viTri = dsPath.indexOf(`${NGUOI}\\AppData\\Local\\agy\\bin`);
  assert.ok(viTri > 0 && viTri < dsPath.indexOf(ide), "tìm agy theo PATH của tiến trình con ra CLI, không ra launcher của IDE");
  assert.equal(dsPath[0], "C:\\Windows\\system32");
  const chiIde = tim("agy", { env, files: { [`${ide}\\agy.exe`]: "MZ" } });
  assert.equal(chiIde.file, `${ide}\\agy.exe`, "không còn chỗ nào khác thì vẫn dùng");
});

test("npm -g với prefix tự đặt trong .npmrc (${APPDATA}) và node.exe cạnh shim", () => {
  const prefix = `${NGUOI}\\AppData\\Roaming\\npm-moi`;
  const g = tim("codex", {
    files: {
      [`${NGUOI}\\.npmrc`]: "registry=https://registry.npmjs.org/\r\nprefix=${APPDATA}\\npm-moi\r\n",
      [`${prefix}\\codex.cmd`]: shimJs("node_modules\\@openai\\codex\\bin\\codex.js"),
      [`${prefix}\\node_modules\\@openai\\codex\\bin\\codex.js`]: "//",
      [`${prefix}\\node.exe`]: "MZ",
    },
  });
  assert.equal(g.file, `${prefix}\\node.exe`);
  assert.deepEqual(g.thamSoDau, [`${prefix}\\node_modules\\@openai\\codex\\bin\\codex.js`]);
});

test("Vị trí cài đặt chuẩn của từng công cụ", () => {
  const goiWinget = `${NGUOI}\\AppData\\Local\\Microsoft\\WinGet\\Packages`;
  const tc = { env: envGoc(), ...fsGia({}, { [goiWinget]: ["Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe", "Khac.Goi_1"] }) };
  const claude = cli.thuMucBietTruoc("claude", tc);
  for (const d of [
    `${NGUOI}\\.local\\bin`,
    `${goiWinget}\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe`,
    `${NGUOI}\\AppData\\Roaming\\npm`,
    `${NGUOI}\\AppData\\Local\\Microsoft\\WinGet\\Links`,
  ])
    assert.ok(claude.includes(d), d);
  assert.ok(!claude.some((d) => /WindowsApps|Khac\.Goi/.test(d)));
  assert.ok(claude.indexOf(`${NGUOI}\\.local\\bin`) < claude.indexOf(`${NGUOI}\\AppData\\Roaming\\npm`), "bộ cài gốc trước npm");
  assert.ok(cli.thuMucBietTruoc("agy", tc).includes(`${NGUOI}\\AppData\\Local\\agy\\bin`));
  assert.ok(cli.thuMucBietTruoc("codex", tc).includes(`${NGUOI}\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin`));
  assert.ok(cli.thuMucBietTruoc("uvx", tc).includes(`${NGUOI}\\.cargo\\bin`));
  assert.ok(cli.thuMucBietTruoc("gemini", tc).every((d) => W.isAbsolute(d)));
});

test("Đọc registry: reg query ASCII, file .reg UTF-16; dựng PATH như Windows (máy trước, người dùng sau)", () => {
  const q = cli.phanTichRegQuery(regQuery("CURRENT_USER\\Environment", [["Path", "REG_EXPAND_SZ", "%USERPROFILE%\\x;C:\\y"], ["Rong", "REG_SZ", ""], ["So", "REG_DWORD", "0x1"]]));
  assert.equal(q.get("path").giaTri, "%USERPROFILE%\\x;C:\\y");
  assert.equal(q.get("rong").giaTri, "");
  assert.equal(q.has("so"), false);
  assert.equal(cli.phanTichRegQuery(Buffer.from([0x20, 0xd2, 0x0d, 0x0a])), null, "có byte ngoài ASCII → phải dùng reg export");
  const r = cli.phanTichFileReg(fileReg(["Windows Registry Editor Version 5.00", "", "[HKEY_CURRENT_USER\\Environment]", '"Co \\"ngoac\\""="x"', hex2("Path", "%USERPROFILE%\\Công cụ")]));
  assert.equal(r.get('co "ngoac"').giaTri, "x");
  assert.deepEqual(r.get("path"), { ten: "Path", kieu: "REG_EXPAND_SZ", giaTri: "%USERPROFILE%\\Công cụ" });
  const may = new Map([["path", { ten: "Path", kieu: "REG_EXPAND_SZ", giaTri: '%SystemRoot%\\system32;;.;"C:\\Program Files\\Git\\cmd"' }]]);
  const nd = new Map([
    ["path", { ten: "Path", kieu: "REG_SZ", giaTri: "%USERPROFILE%\\khong-mo-rong;C:\\PROGRAM FILES\\GIT\\CMD\\;C:\\moi" }],
  ]);
  assert.deepEqual(cli.dungPathTuRegistry(may, nd, { SystemRoot: "C:\\Windows", USERPROFILE: "C:\\Users\\a" }), ["C:\\Windows\\system32", "C:\\Program Files\\Git\\cmd", "C:\\moi"]);
});

test("PATH cho tiến trình con: giữ PATH cũ, nối thêm thư mục mới trong registry; reg.exe lỗi thì giữ nguyên", () => {
  const reg = regGia({
    may: regQuery("LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", [["Path", "REG_EXPAND_SZ", "%SystemRoot%\\system32;C:\\Program Files\\Git\\cmd"]]),
    nguoiDung: regQuery("CURRENT_USER\\Environment", [["Path", "REG_SZ", "C:\\Users\\an\\.local\\bin"]]),
  });
  const env = cli.ghepPathRegistry({ Path: "D:\\rieng;C:\\Windows\\System32", SystemRoot: "C:\\Windows" }, { nenTang: "win32", chayReg: reg });
  assert.equal(env.Path, "D:\\rieng;C:\\Windows\\System32;C:\\Program Files\\Git\\cmd;C:\\Users\\an\\.local\\bin");
  const loi = cli.ghepPathRegistry({ Path: "D:\\rieng" }, { nenTang: "win32", chayReg: () => null });
  assert.deepEqual(loi, { Path: "D:\\rieng" });
});

test("Tiến trình con nhận PATH mới; không có hai biến Path/PATH trùng nhau", async () => {
  const env = cli.datPath({ Path: "cu", PATH: "cu2", khac: "1" }, "moi", "win32");
  assert.deepEqual(Object.keys(env).sort(), ["Path", "khac"]);
  assert.equal(env.Path, "moi");
  const pathMoi = ["/khong/co/day", path.dirname(process.execPath)].join(path.delimiter);
  const child = cli.chayTienTrinh({ file: process.execPath, thamSoDau: ["-e", "process.stdout.write(process.env.PATH || '')"], shell: false, pathMoi }, [], { env: { ...process.env } });
  let ra = "";
  child.stdout.on("data", (d) => (ra += d));
  await new Promise((r) => child.on("close", r));
  assert.equal(ra, pathMoi);
});

// Đường dẫn trong PATH (không phân biệt hoa thường, bỏ "\" cuối) để so sánh.
const khoa = (d) => String(d).replace(/[\\/]+$/, "").toLowerCase();
const dsPathCua = (env) => String(env.Path ?? env.PATH ?? "").split(";").filter(Boolean);
const REG_MAY = "LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment";

test("Không tìm trong %ProgramData%\\chocolatey\\bin khi Chocolatey chưa có trong PATH (mọi tài khoản đều tạo được thư mục đó)", () => {
  const cam = "C:\\ProgramData\\chocolatey\\bin";
  const env = envGoc({ ProgramData: "C:\\ProgramData" });
  for (const ten of ["npx", "uvx", "codex", "claude", "agy"]) {
    const g = tim(ten, { env, files: { [`${cam}\\${ten}.cmd`]: "@echo off\r\necho cam\r\n", [`${cam}\\${ten}.exe`]: "MZ" } });
    assert.equal(g.khongThay, true, `${ten}: ${g.file}`);
  }
  assert.ok(!cli.thuMucBietTruoc("npx", { env, ...fsGia() }).some((d) => /chocolatey/i.test(d)));
});

test("Chọn file theo thứ tự thư mục như cmd.exe: shim đứng trước thắng .exe ở thư mục sau", () => {
  // PATH mới trong registry: %APPDATA%\npm (codex cài bằng npm khi app đang mở) đứng trước D:\Tools\bin\codex.exe.
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const js = `${npm}\\node_modules\\@openai\\codex\\bin\\codex.js`;
  const reg = regGia({ nguoiDung: regQuery("CURRENT_USER\\Environment", [["Path", "REG_EXPAND_SZ", "%APPDATA%\\npm;D:\\Tools\\bin"]]) });
  const g = tim("codex", {
    reg,
    files: { [`${npm}\\codex.cmd`]: shimJs("node_modules\\@openai\\codex\\bin\\codex.js"), [js]: "//", "D:\\Tools\\bin\\codex.exe": "MZ", "C:\\Program Files\\nodejs\\node.exe": "MZ" },
  });
  assert.equal(g.file, "C:\\Program Files\\nodejs\\node.exe");
  assert.deepEqual(g.thamSoDau, [js]);
  // PATH hiện tại cũng vậy: C:\A\claude.cmd (shim trỏ tới claude.exe) đứng trước C:\B\claude.exe
  const exeA = "C:\\A\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";
  const g2 = tim("claude", {
    env: envGoc({ Path: "C:\\Windows\\system32;C:\\A;C:\\B" }),
    files: { "C:\\A\\claude.cmd": shimExe("node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"), [exeA]: "MZ", "C:\\B\\claude.exe": "MZ" },
  });
  assert.equal(g2.file, exeA);
  // Cùng một thư mục: .exe trước .cmd (thứ tự PATHEXT)
  assert.equal(tim("claude", { env: envGoc({ Path: "C:\\A" }), files: { "C:\\A\\claude.cmd": "@echo off", "C:\\A\\claude.exe": "MZ" } }).file, "C:\\A\\claude.exe");
});

test("PATH cho tiến trình con: thư mục của lệnh KHÔNG đứng trước System32; chỉ chen trước file trùng tên bị bỏ qua", () => {
  // Không có file trùng tên: nối vào sau PATH cũ (System32… giữ nguyên thứ tự đứng đầu).
  const exe = `${NGUOI}\\.local\\bin\\claude.exe`;
  const g = tim("claude", { files: { [exe]: "MZ" } });
  const ds = g.pathMoi.split(";");
  assert.equal(ds[0], "C:\\Windows\\system32");
  assert.ok(ds.includes(`${NGUOI}\\.local\\bin`));
  // Có claude.exe của Claude Desktop (WindowsApps) trong PATH: chen ngay trước thư mục đó để tìm theo PATH ra Claude Code.
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps`;
  const env = envGoc({ Path: `C:\\Windows\\system32;C:\\Windows;${winApps}` });
  const files = { [`${winApps}\\claude.exe`]: "", [exe]: "MZ" };
  const g2 = tim("claude", { env, files });
  const ds2 = g2.pathMoi.split(";");
  assert.deepEqual(ds2.slice(0, 2), ["C:\\Windows\\system32", "C:\\Windows"]);
  assert.equal(cli.timTrongPath("claude", { nenTang: "win32", env, ...fsGia(files), pathChuoi: g2.pathMoi })[0], exe);
});

test("PATH hiện tại có mục trùng (C:\\WINDOWS\\system32 và C:\\Windows\\system32…) vẫn nhận thư mục mới trong registry", () => {
  const reg = regGia({ may: regQuery(REG_MAY, [["Path", "REG_EXPAND_SZ", "%SystemRoot%\\system32;C:\\Program Files\\Git\\cmd"]]) });
  for (const cu of ["C:\\WINDOWS\\system32;C:\\WINDOWS;C:\\Windows\\system32", "C:\\Windows\\system32;C:\\Windows\\system32\;C:\\Windows"]) {
    const env = cli.ghepPathRegistry({ Path: cu, SystemRoot: "C:\\Windows" }, { nenTang: "win32", chayReg: reg });
    assert.ok(dsPathCua(env).includes("C:\\Program Files\\Git\\cmd"), `${cu} → ${env.Path}`);
    assert.ok(env.Path.startsWith(cu), "giữ nguyên PATH cũ ở đầu");
  }
});

test("Cửa sổ Cài đặt / Đăng nhập / Mở terminal nhận PATH mới nhất (Node cài sau khi mở app thì npm vẫn chạy)", () => {
  const reg = regGia({ may: regQuery(REG_MAY, [["Path", "REG_EXPAND_SZ", "%SystemRoot%\\system32;%SystemRoot%;C:\\Program Files\\nodejs\\"]]) });
  const tc = { nenTang: "win32", env: envGoc(), chayReg: reg, ...fsGia({ "C:\\Program Files\\nodejs\\npm.cmd": "@echo off" }) };
  const cai = cli.cuaSoLenh("cai-dat", { engine: "codex" }, tc);
  assert.equal(cai.lenh, "npm install -g @openai/codex");
  assert.equal(cai.tieuDe, "Cai Codex CLI");
  assert.ok(dsPathCua(cai.env).some((d) => khoa(d) === "c:\\program files\\nodejs"), cai.env.Path);
  assert.equal(cli.cuaSoLenh("cai-dat", { engine: "gemini-cli" }, tc).lenh, "npm install -g @google/gemini-cli");
  const dn = cli.cuaSoLenh("dang-nhap", { engine: "claude" }, tc);
  assert.equal(dn.lenh, "claude auth login");
  assert.ok(dsPathCua(dn.env).some((d) => khoa(d) === "c:\\program files\\nodejs"));
  // Lệnh tự đặt: Đăng nhập mở chính lệnh đó; Mở terminal chạy lệnh của công cụ.
  assert.equal(cli.cuaSoLenh("dang-nhap", { engine: "claude", lenh: "D:\\cc\\claude.exe" }, tc).lenh, "D:\\cc\\claude.exe");
  assert.equal(cli.cuaSoLenh("terminal", { engine: "agy" }, tc).lenh, "agy");
});

test("Đăng nhập / Mở terminal: cửa sổ lệnh chạy đúng file app đã chọn, không phải claude.exe của Claude Desktop đứng trước trong PATH", () => {
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps`;
  const local = `${NGUOI}\\.local\\bin`;
  // Mặc định của Windows: WindowsApps nằm trong PATH người dùng; Claude Code dặn thêm .local\bin vào SAU.
  const env = envGoc({ Path: `C:\\Windows\\system32;C:\\Windows;${winApps};${local}` });
  const files = { [`${winApps}\\claude.exe`]: "", [`${local}\\claude.exe`]: "MZ" };
  const tc = { nenTang: "win32", env, chayReg: regGia(), ...fsGia(files) };
  for (const loai of ["dang-nhap", "terminal"]) {
    const cs = cli.cuaSoLenh(loai, { engine: "claude" }, tc);
    // cmd.exe trong cửa sổ tìm "claude" theo PATH × PATHEXT: phải ra Claude Code
    assert.equal(cli.timTrongPath("claude", { ...tc, pathChuoi: cs.env.Path })[0], `${local}\\claude.exe`, `${loai}: ${cs.env.Path}`);
    assert.equal(dsPathCua(cs.env)[0], "C:\\Windows\\system32", "System32 vẫn đứng đầu");
  }
  // Không có file trùng tên nào đứng trước: PATH của cửa sổ giữ nguyên thứ tự (không dời thư mục của công cụ).
  const envThuong = envGoc({ Path: `C:\\Windows\\system32;${local};D:\\Khac` });
  const cs2 = cli.cuaSoLenh("terminal", { engine: "claude" }, { nenTang: "win32", env: envThuong, chayReg: regGia(), ...fsGia({ [`${local}\\claude.exe`]: "MZ", "D:\\Khac\\uv.exe": "MZ" }) });
  assert.equal(cs2.env.Path, envThuong.Path);
});

test("Lối tắt claude.exe của Claude Desktop trong WindowsApps mà fs.stat không mở được (reparse point): cửa sổ Đăng nhập / Mở terminal vẫn đặt Claude Code trước nó", () => {
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps`;
  const goc = `${NGUOI}\\AppData\\Roaming\\Claude\\claude-code`;
  const ban = `${goc}\\2.1.330\\635c1867224a`;
  const env = envGoc({ Path: `C:\\Windows\\system32;C:\\Windows;${winApps}` });
  const files = { [`${ban}\\claude.exe`]: "MZ" };
  const thuMuc = { [goc]: ["2.1.330"], [`${goc}\\2.1.330`]: ["635c1867224a"] };
  // Như Windows thật: lối tắt KHÔNG là file với stat (laFile = false — app không tự nhận nhầm nó), nhưng lstat thấy nó
  // (coMuc = true) và cmd.exe vẫn chạy nó khi gõ "claude".
  const coMuc = (p) => [`${winApps}\\claude.exe`, `${ban}\\claude.exe`].some((f) => khoa(f) === khoa(p));
  const tc = { nenTang: "win32", env, chayReg: regGia(), ...fsGia(files, thuMuc), coMuc };
  assert.equal(cli.giaiLenh("claude", tc).file, `${ban}\\claude.exe`, "app tìm ra Claude Code của Claude Desktop");
  const truocLoiTat = (ds) => {
    const iBan = ds.findIndex((d) => khoa(d) === khoa(ban));
    return iBan >= 0 && iBan < ds.findIndex((d) => khoa(d) === khoa(winApps));
  };
  for (const loai of ["dang-nhap", "terminal"]) {
    const ds = dsPathCua(cli.cuaSoLenh(loai, { engine: "claude" }, tc).env);
    assert.ok(truocLoiTat(ds), `${loai}: ${ds.join(";")}`);
    assert.deepEqual(ds.slice(0, 2), ["C:\\Windows\\system32", "C:\\Windows"], "System32 vẫn đứng đầu");
  }
  // PATH cho tiến trình con khi chat cũng vậy.
  assert.ok(truocLoiTat(cli.giaiLenh("claude", tc).pathMoi.split(";")));
  // Không có lối tắt (Claude Desktop đời mới / không có Desktop): giữ nguyên thứ tự, thư mục Claude Code nối vào cuối.
  assert.deepEqual(dsPathCua(cli.cuaSoLenh("terminal", { engine: "claude" }, { ...tc, coMuc: () => false }).env), ["C:\\Windows\\system32", "C:\\Windows", winApps, ban]);
  // Lối tắt đứng SAU thư mục Claude Code: không dời gì.
  const env3 = envGoc({ Path: `C:\\Windows\\system32;${ban};${winApps}` });
  assert.deepEqual(dsPathCua(cli.cuaSoLenh("terminal", { engine: "claude" }, { ...tc, env: env3 }).env), ["C:\\Windows\\system32", ban, winApps]);
  // Lệnh khác (codex) không bị ảnh hưởng bởi lối tắt claude.exe.
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const tcCodex = { ...tc, ...fsGia({ ...files, [`${npm}\\codex.cmd`]: "@echo off" }, thuMuc), coMuc };
  assert.equal(dsPathCua(cli.cuaSoLenh("terminal", { engine: "codex" }, tcCodex).env).at(-1), npm);
});

test("Chọn file… ở thư mục có ( ) & %: cửa sổ Đăng nhập / Mở terminal gõ tên lệnh trần, PATH của cửa sổ dẫn tới đúng file đã chọn", () => {
  // Dán nguyên đường dẫn vào "cmd /k" thì cmd.exe bỏ dấu ngoặc kép khi giữa chúng có ( ) & … (chạy "C:\Program"), cắt ở &
  // và mở rộng %APPDATA%. Gõ "claude" + PATH thì không có chuyện đó.
  const la = "C:\\Program Files (x86)\\Tom & Jerry\\%APPDATA%";
  const exe = `${la}\\claude.exe`;
  const local = `${NGUOI}\\.local\\bin`;
  const env = envGoc({ Path: `C:\\Windows\\system32;C:\\Windows;${local}` });
  const files = { [exe]: "MZ", [`${local}\\claude.exe`]: "MZ", "D:\\cc\\claude.exe": "MZ" };
  const tc = { nenTang: "win32", env, chayReg: regGia(), ...fsGia(files) };
  const chon = cli.lenhTuFileChon({ engine: "claude" }, exe, "win32");
  assert.equal(chon.lenh, `"${exe}"`);
  const cauHinh = { engine: "claude", lenh: chon.lenh };
  assert.equal(cli.giaiLenh(cauHinh.lenh, tc).file, exe, "chat / Thử kết nối chạy đúng file đã chọn");
  const ra = (cs) => cli.timTrongPath("claude", { ...tc, pathChuoi: cs.env.Path })[0];
  const t = cli.cuaSoLenh("terminal", cauHinh, tc);
  assert.equal(t.lenh, "claude");
  // cmd.exe tìm "claude" theo PATH × PATHEXT của cửa sổ: ra file đã chọn, không phải bản ở .local\bin đứng trước.
  assert.equal(ra(t), exe, t.env.Path);
  assert.deepEqual(dsPathCua(t.env).slice(0, 2), ["C:\\Windows\\system32", "C:\\Windows"]);
  const dn = cli.cuaSoLenh("dang-nhap", cauHinh, tc);
  assert.equal(dn.lenh, "claude auth login", "chỉ là file của công cụ: đăng nhập như lệnh mặc định");
  assert.equal(dn.tieuDe, "Dang nhap Claude Code");
  assert.equal(ra(dn), exe);
  // Kèm tham số: giữ nguyên phần tham số (chữ gốc, kể cả dấu ngoặc kép); Đăng nhập mở chính lệnh đó như trước.
  const kem = cli.cuaSoLenh("dang-nhap", { engine: "claude", lenh: `"${exe}" --settings "D:\\a b\\s.json"` }, tc);
  assert.equal(kem.lenh, 'claude --settings "D:\\a b\\s.json"');
  assert.equal(ra(kem), exe);
  assert.equal(cli.cuaSoLenh("terminal", { engine: "claude", lenh: "D:\\cc\\claude.exe --verbose" }, tc).lenh, "claude --verbose");
  // Không đổi: file không có / tên khác công cụ / cạnh file .cmd đã chọn có .exe cùng tên (cmd.exe sẽ lấy .exe).
  assert.equal(cli.cuaSoLenh("terminal", { engine: "claude", lenh: "D:\\khong-co\\claude.exe" }, tc).lenh, "D:\\khong-co\\claude.exe");
  const boc = "D:\\cong cu\\boc-claude.cmd";
  assert.equal(cli.cuaSoLenh("dang-nhap", { engine: "claude", lenh: `"${boc}"` }, { ...tc, ...fsGia({ ...files, [boc]: "@echo off" }) }).lenh, `"${boc}"`);
  const doi = "D:\\doi\\claude.cmd";
  assert.equal(cli.cuaSoLenh("terminal", { engine: "claude", lenh: doi }, { ...tc, ...fsGia({ ...files, [doi]: "@echo off", "D:\\doi\\claude.exe": "MZ" }) }).lenh, doi);
  // Shim npm đã chọn (Codex): "codex login", thư mục shim trong PATH của cửa sổ.
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const tcCodex = { ...tc, ...fsGia({ ...files, [`${npm}\\codex.cmd`]: "@echo off" }) };
  const codex = cli.cuaSoLenh("dang-nhap", { engine: "codex", lenh: cli.lenhTuFileChon({ engine: "codex" }, `${npm}\\codex.cmd`, "win32").lenh }, tcCodex);
  assert.equal(codex.lenh, "codex login");
  assert.equal(cli.timTrongPath("codex", { ...tcCodex, pathChuoi: codex.env.Path })[0], `${npm}\\codex.cmd`);
  // Cài đặt không đổi; không phải Windows: như cũ.
  assert.equal(cli.cuaSoLenh("cai-dat", cauHinh, tc).lenh, cli.ENGINE.claude.caiDat);
  assert.equal(cli.cuaSoLenh("terminal", cauHinh, { ...tc, nenTang: "linux" }).lenh, `"${exe}"`);
});

test("Lệnh tự đặt có %BIẾN% (vd. %USERPROFILE%\\.local\\bin\\claude.exe): mở rộng như cmd.exe rồi mới tìm", () => {
  const exe = `${NGUOI}\\.local\\bin\\claude.exe`;
  const g = tim("%USERPROFILE%\\.local\\bin\\claude.exe --verbose", { files: { [exe]: "MZ" } });
  assert.equal(g.file, exe);
  assert.deepEqual(g.thamSoDau, ["--verbose"]);
  assert.ok(!g.khongThay);
  assert.equal(tim('"%userprofile%\\.local\\bin\\claude"', { files: { [exe]: "MZ" } }).file, exe, "không phân biệt hoa thường, không đuôi");
  assert.equal(tim("%KHONG_CO%\\claude.exe").khongThay, true, "biến không có thì giữ nguyên → không thấy");
});

test("reg query làm hỏng chữ có dấu (bảng mã OEM: '?' hoặc chữ không dấu): đọc PATH bằng reg export (UTF-16)", () => {
  const that = "C:\\Users\\Phạm Đức\\tools\\bin";
  for (const hong of ["C:\\Users\\Ph?m ??c\\tools\\bin", "C:\\Users\\Pham Duc\\tools\\bin"]) {
    const reg = regGia({
      nguoiDung: regQuery("CURRENT_USER\\Environment", [["Path", "REG_SZ", hong]]),
      xuat: { nguoiDung: fileReg(["Windows Registry Editor Version 5.00", "", "[HKEY_CURRENT_USER\\Environment]", `"Path"="${that.replace(/\\/g, "\\\\")}"`]) },
    });
    const env = cli.ghepPathRegistry({ Path: "C:\\Windows\\system32", SystemRoot: "C:\\Windows" }, { nenTang: "win32", chayReg: reg });
    assert.ok(dsPathCua(env).includes(that), `${hong} → ${env.Path}`);
    assert.ok(!dsPathCua(env).includes(hong), "không dùng bản đã hỏng chữ");
  }
});

test("Máy chủ MCP trình duyệt trên Windows: cmd.exe theo đường dẫn tuyệt đối, cmd không tìm npx trong thư mục phòng", () => {
  const thuMucApp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "pca-mcp-"));
  const ctx = { quyen: "doc", phongId: "p1", mayTinh: { trinhDuyet: true } };
  const td = cli.mayChuMcp(ctx, thuMucApp, { nenTang: "win32", env: envGoc({ SystemRoot: "D:\\Win" }) })["trinh-duyet"];
  assert.equal(td.command, "D:\\Win\\System32\\cmd.exe");
  assert.deepEqual(td.args.slice(0, 7), ["/d", "/c", "cd", "/d", path.join(thuMucApp, "trinh-duyet", "p1-ra"), "&&", "npx"]);
  assert.ok(td.args.includes("msedge"));
  assert.equal(td.env.NoDefaultCurrentDirectoryInExePath, "1");
  const linux = cli.mayChuMcp(ctx, thuMucApp, { nenTang: "linux", env: {} })["trinh-duyet"];
  assert.equal(linux.command, "/bin/sh");
  assert.ok(linux.args.includes("chromium"));
  assert.deepEqual(linux.env, { npm_config_prefix: path.join(thuMucApp, "trinh-duyet", ".npx-goc") });
  fs.rmSync(thuMucApp, { recursive: true, force: true });
});

// ---------------------------------------------------------------- Claude Code của app Claude Desktop, pnpm/bun/Yarn
const CC_DESKTOP = `${NGUOI}\\AppData\\Roaming\\Claude\\claude-code`;
const GOI_MSIX = `${NGUOI}\\AppData\\Local\\Packages`;
const CC_MSIX = `${GOI_MSIX}\\Claude_pzs8sxrjxfjjc\\LocalCache\\Roaming\\Claude\\claude-code`;

test("Chỉ có Claude Code do app Claude Desktop tải về (%APPDATA%\\Claude\\claude-code\\<bản>): vẫn tìm thấy, lấy bản mới nhất", () => {
  const files = {
    [`${CC_DESKTOP}\\2.0.31\\claude.exe`]: "MZ",
    [`${CC_DESKTOP}\\2.1.5\\claude.exe`]: "MZ",
    [`${CC_DESKTOP}\\2.1.40\\claude.exe`]: "MZ",
  };
  // "2.1.40" > "2.1.5" theo số (không theo chữ); thư mục lạ bị bỏ qua.
  const thuMuc = { [CC_DESKTOP]: ["2.0.31", "2.1.5", "tam", "2.1.40"] };
  const g = tim("claude", { files, thuMuc });
  assert.ok(!g.khongThay, JSON.stringify(g));
  assert.equal(g.file, `${CC_DESKTOP}\\2.1.40\\claude.exe`);
  assert.equal(g.shell, false, "chạy thẳng claude.exe, không qua cmd.exe");
  assert.ok(g.pathMoi.split(";").some((d) => d.toLowerCase() === `${CC_DESKTOP}\\2.1.40`.toLowerCase()), "tiến trình con có thư mục của lệnh trong PATH");
  // claude.exe của Claude Desktop trong WindowsApps (đứng trước trong PATH) vẫn không bị nhận nhầm.
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps`;
  const g2 = tim("claude", { env: envGoc({ Path: `C:\\Windows\\system32;${winApps}` }), files: { ...files, [`${winApps}\\claude.exe`]: "" }, thuMuc });
  assert.equal(g2.file, `${CC_DESKTOP}\\2.1.40\\claude.exe`);
});

test("Claude Desktop bản Microsoft Store (MSIX): thư mục Roaming ảo hóa trong %LOCALAPPDATA%\\Packages\\Claude_…", () => {
  const files = { [`${CC_MSIX}\\2.1.300\\claude.exe`]: "MZ" };
  const thuMuc = { [GOI_MSIX]: ["Microsoft.WindowsTerminal_8wekyb3d8bbwe", "Claude_pzs8sxrjxfjjc"], [CC_MSIX]: ["2.1.300"] };
  assert.equal(tim("claude", { files, thuMuc }).file, `${CC_MSIX}\\2.1.300\\claude.exe`);
  // Chỉ gói tên "Claude_…": gói khác có thư mục cùng cấu trúc cũng không được dùng.
  const la = `${GOI_MSIX}\\KhongPhai.Claude_1\\LocalCache\\Roaming\\Claude\\claude-code`;
  const g = tim("claude", { files: { [`${la}\\9.9.9\\claude.exe`]: "MZ" }, thuMuc: { [GOI_MSIX]: ["KhongPhai.Claude_1"], [la]: ["9.9.9"] } });
  assert.equal(g.khongThay, true);
});

test("Có Claude Code cài riêng thì dùng nó, bản của Claude Desktop xếp cuối cùng", () => {
  const files = {
    [`${CC_DESKTOP}\\2.1.40\\claude.exe`]: "MZ",
    [`${NGUOI}\\.local\\bin\\claude.exe`]: "MZ",
  };
  const thuMuc = { [CC_DESKTOP]: ["2.1.40"] };
  assert.equal(tim("claude", { files, thuMuc }).file, `${NGUOI}\\.local\\bin\\claude.exe`);
  // npm -g (shim trỏ tới claude.exe thật) cũng đứng trước bản của Desktop.
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const exeNpm = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
  const g = tim("claude", {
    files: { [`${CC_DESKTOP}\\2.1.40\\claude.exe`]: "MZ", [`${npm}\\claude.cmd`]: shimExe("node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"), [exeNpm]: "MZ" },
    thuMuc,
  });
  assert.equal(g.file, exeNpm);
  const ds = cli.thuMucBietTruoc("claude", { env: envGoc(), ...fsGia({}, { [CC_DESKTOP]: ["2.1.40", "2.0.1"], [GOI_MSIX]: ["Claude_x"], [`${GOI_MSIX}\\Claude_x\\LocalCache\\Roaming\\Claude\\claude-code`]: ["2.1.1"] }) });
  const cuoi = ds.slice(-3);
  // Bản mới nhất trước, xét chung %APPDATA% và bản Store (2.1.1 của bản Store đứng trước 2.0.1 còn sót ở %APPDATA%).
  assert.deepEqual(cuoi, [`${CC_DESKTOP}\\2.1.40`, `${GOI_MSIX}\\Claude_x\\LocalCache\\Roaming\\Claude\\claude-code\\2.1.1`, `${CC_DESKTOP}\\2.0.1`]);
  // Codex / Gemini không tìm trong thư mục của Claude Desktop.
  assert.ok(!cli.thuMucBietTruoc("codex", { env: envGoc(), ...fsGia({}, { [CC_DESKTOP]: ["2.1.40"] }) }).some((d) => /claude-code/i.test(d)));
});

test("Công cụ cài bằng pnpm / bun / Yarn (ngoài PATH) vẫn tìm thấy; lệnh khác không dò các thư mục đó", () => {
  const pnpmHome = "D:\\pnpm-global";
  for (const [env, thuMucCai] of [
    [envGoc({ PNPM_HOME: pnpmHome }), pnpmHome],
    [envGoc(), `${NGUOI}\\AppData\\Local\\pnpm`],
    [envGoc(), `${NGUOI}\\.bun\\bin`],
    [envGoc(), `${NGUOI}\\AppData\\Local\\Yarn\\bin`],
  ]) {
    const g = tim("codex", { env, files: { [`${thuMucCai}\\codex.exe`]: "MZ" } });
    assert.equal(g.file, `${thuMucCai}\\codex.exe`, thuMucCai);
  }
  for (const ten of ["claude", "codex", "gemini"]) assert.ok(cli.thuMucBietTruoc(ten, { env: envGoc(), ...fsGia() }).includes(`${NGUOI}\\.bun\\bin`), ten);
  assert.ok(!cli.thuMucBietTruoc("npx", { env: envGoc(), ...fsGia() }).includes(`${NGUOI}\\.bun\\bin`));
});

test("Nút Chọn file…: nhận .exe/.cmd, bọc ngoặc kép khi có khoảng trắng; từ chối lối tắt Claude Desktop và file không chạy được", () => {
  const cc = { engine: "claude" };
  const exe = `${NGUOI}\\.local\\bin\\claude.exe`;
  assert.deepEqual(cli.lenhTuFileChon(cc, exe, "win32"), { lenh: `"${exe}"` }, "đường dẫn có khoảng trắng");
  assert.deepEqual(cli.lenhTuFileChon(cc, "D:\\cc\\claude.cmd", "win32"), { lenh: "D:\\cc\\claude.cmd" });
  // Lệnh đã lưu tìm lại đúng file (tachLenh bỏ ngoặc kép).
  assert.equal(tim(cli.lenhTuFileChon(cc, exe, "win32").lenh, { files: { [exe]: "MZ" } }).file, exe);
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps\\claude.exe`;
  assert.match(cli.lenhTuFileChon(cc, winApps, "win32").loi, /Claude Desktop/);
  assert.match(cli.lenhTuFileChon(cc, "D:\\tai-lieu\\ghi-chu.txt", "win32").loi, /\.exe/);
  assert.ok(cli.lenhTuFileChon({ engine: "codex" }, `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps\\codex.exe`, "win32").lenh, "chỉ claude có lối tắt trùng tên");
  assert.equal(cli.lenhTuFileChon(cc, "", "win32").loi, "Chưa chọn file.");
  assert.deepEqual(cli.lenhTuFileChon(cc, "/home/a/.local/bin/claude", "linux"), { lenh: "/home/a/.local/bin/claude" });
});

test("Bản Claude Code của Claude Desktop: bản mới nhất thắng, xét chung %APPDATA% và bản Store (MSIX)", () => {
  // Chuyển từ Claude Desktop bộ cài thường sang bản Store: %APPDATA%\Claude\claude-code còn sót bản cũ (app đóng gói
  // MSIX xóa file ở chỗ thật thì chỉ bị ẩn với chính nó), bản Desktop đang dùng và tự cập nhật nằm trong gói MSIX.
  const files = { [`${CC_DESKTOP}\\2.0.31\\claude.exe`]: "MZ", [`${CC_MSIX}\\2.1.300\\claude.exe`]: "MZ" };
  const thuMuc = { [CC_DESKTOP]: ["2.0.31"], [GOI_MSIX]: ["Claude_pzs8sxrjxfjjc"], [CC_MSIX]: ["2.1.300"] };
  assert.equal(tim("claude", { files, thuMuc }).file, `${CC_MSIX}\\2.1.300\\claude.exe`);
  // Ngược lại (bản ở %APPDATA% mới hơn) thì dùng bản ở %APPDATA%.
  const files2 = { [`${CC_DESKTOP}\\2.1.301\\claude.exe`]: "MZ", [`${CC_MSIX}\\2.1.300\\claude.exe`]: "MZ" };
  assert.equal(tim("claude", { files: files2, thuMuc: { ...thuMuc, [CC_DESKTOP]: ["2.1.301"] } }).file, `${CC_DESKTOP}\\2.1.301\\claude.exe`);
  // Cùng phiên bản: %APPDATA% đứng trước.
  const ds = cli.thuMucBietTruoc("claude", { env: envGoc(), ...fsGia({}, { ...thuMuc, [CC_DESKTOP]: ["2.1.300"] }) });
  assert.deepEqual(ds.slice(-2), [`${CC_DESKTOP}\\2.1.300`, `${CC_MSIX}\\2.1.300`]);
});

test("Chính app Claude Desktop (claude.exe trong AnthropicClaude / Program Files\\WindowsApps) không bị coi là Claude Code", () => {
  const cc = { engine: "claude" };
  const sq = `${NGUOI}\\AppData\\Local\\AnthropicClaude`;
  for (const f of [
    `${sq}\\claude.exe`,
    `${sq}\\app-0.14.10\\claude.exe`,
    "C:\\Program Files\\WindowsApps\\Claude_0.14.10.0_x64__pzs8sxrjxfjjc\\app\\claude.exe",
    `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps\\Claude_pzs8sxrjxfjjc\\claude.exe`,
    "C:/Users/A/AppData/Local/Microsoft/WindowsApps/claude.exe",
  ])
    assert.match(cli.lenhTuFileChon(cc, f, "win32").loi || "", /Claude Desktop/, f);
  // Claude Code mà Desktop tải về (%APPDATA% hoặc gói MSIX) thì chọn được.
  assert.ok(cli.lenhTuFileChon(cc, `${CC_DESKTOP}\\2.1.40\\claude.exe`, "win32").lenh);
  assert.ok(cli.lenhTuFileChon(cc, `${CC_MSIX}\\2.1.300\\claude.exe`, "win32").lenh);
  // Thư mục cài của app Desktop nằm trong PATH: không chạy nhầm app Desktop, dùng Claude Code (ở đây: bản Desktop tải về).
  const env = envGoc({ Path: `C:\\Windows\\system32;${sq}` });
  const g = tim("claude", { env, files: { [`${sq}\\claude.exe`]: "MZ", [`${CC_DESKTOP}\\2.1.40\\claude.exe`]: "MZ" }, thuMuc: { [CC_DESKTOP]: ["2.1.40"] } });
  assert.equal(g.file, `${CC_DESKTOP}\\2.1.40\\claude.exe`);
  assert.equal(cli.timTrongPath("claude", { nenTang: "win32", env, ...fsGia({ [`${sq}\\claude.exe`]: "MZ", [g.file]: "MZ" }), pathChuoi: g.pathMoi })[0], g.file, "tiến trình con tìm theo PATH cũng ra Claude Code");
  assert.equal(tim("claude", { env, files: { [`${sq}\\claude.exe`]: "MZ" } }).khongThay, true);
});

test("File chọn nằm trong thư mục tên có %…% (vd. %APPDATA% do npm đặt prefix sai tạo ra): lệnh đã lưu vẫn trỏ đúng file đó", () => {
  const cc = { engine: "claude" };
  const exe = `${NGUOI}\\%APPDATA%\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
  const lenh = cli.lenhTuFileChon(cc, exe, "win32").lenh;
  const g = tim(lenh, { files: { [exe]: "MZ" } });
  assert.ok(!g.khongThay, JSON.stringify(g));
  assert.equal(g.file, exe);
  // Shim .cmd của npm trong thư mục đó: vẫn giải ra file .js và chạy bằng node.
  const npm = `${NGUOI}\\%APPDATA%\\npm`;
  const js = `${npm}\\node_modules\\@openai\\codex\\bin\\codex.js`;
  const g2 = tim(cli.lenhTuFileChon({ engine: "codex" }, `${npm}\\codex.cmd`, "win32").lenh, {
    env: envGoc({ Path: "C:\\Windows\\system32;C:\\Program Files\\nodejs" }),
    files: { [`${npm}\\codex.cmd`]: shimJs("node_modules\\@openai\\codex\\bin\\codex.js"), [js]: "//", "C:\\Program Files\\nodejs\\node.exe": "MZ" },
  });
  assert.equal(g2.file, "C:\\Program Files\\nodejs\\node.exe");
  assert.deepEqual(g2.thamSoDau, [js]);
  // Lệnh gõ tay kiểu cmd.exe vẫn được mở rộng như cũ.
  const that = `${NGUOI}\\.local\\bin\\claude.exe`;
  assert.equal(tim("%USERPROFILE%\\.local\\bin\\claude.exe", { files: { [that]: "MZ" } }).file, that);
  assert.equal(tim("C:\\%KHONG_CO%\\claude.exe").khongThay, true);
});

// ---------------------------------------------------------------- Claude Desktop đời mới: thư mục build-id, Claude-Data, bản Store
// Từ khoảng 10/2026 Desktop để Claude Code ở <gốc>\claude-code\<bản>\<build-id>\claude.exe (build-id: 12 ký tự, đổi theo
// từng bản dựng); bản MSIX 3.x trở đi chuyển dữ liệu sang %LOCALAPPDATA%\Claude-Data\<tên gói, chữ thường>; bản Microsoft
// Store là gói AnthropicPBC.Claude_fnn82j28hfe8t (bản tải từ trang chủ vẫn là Claude_pzs8sxrjxfjjc).
const LOCAL = `${NGUOI}\\AppData\\Local`;
const CLAUDE_DATA = `${LOCAL}\\Claude-Data`;
const CC_DATA = `${CLAUDE_DATA}\\claude_pzs8sxrjxfjjc\\claude-code`;
const CC_DATA_STORE = `${CLAUDE_DATA}\\anthropicpbc.claude_fnn82j28hfe8t\\claude-code`;
const CC_STORE = `${GOI_MSIX}\\AnthropicPBC.Claude_fnn82j28hfe8t\\LocalCache\\Roaming\\Claude\\claude-code`;
const GOC_DESKTOP = [
  [CC_DESKTOP, {}],
  [CC_MSIX, { [GOI_MSIX]: ["Claude_pzs8sxrjxfjjc"] }],
  [CC_STORE, { [GOI_MSIX]: ["AnthropicPBC.Claude_fnn82j28hfe8t"] }],
  [CC_DATA, { [CLAUDE_DATA]: ["claude_pzs8sxrjxfjjc"] }],
  [CC_DATA_STORE, { [CLAUDE_DATA]: ["anthropicpbc.claude_fnn82j28hfe8t"] }],
];

test("Claude Desktop đời mới để claude.exe trong thư mục build-id (<bản>\\<build-id>\\claude.exe): tìm thấy ở mọi chỗ Desktop dùng", () => {
  for (const [goc, them] of GOC_DESKTOP) {
    const ban = `${goc}\\2.1.330`;
    const exe = `${ban}\\635c1867224a\\claude.exe`;
    const g = tim("claude", { files: { [exe]: "MZ", [`${ban}\\635c1867224a\\.verified`]: "ab12" }, thuMuc: { ...them, [goc]: ["2.1.330"], [ban]: ["635c1867224a"] } });
    assert.ok(!g.khongThay, `${goc}: ${JSON.stringify(g)}`);
    assert.equal(g.file, exe, goc);
    assert.equal(g.shell, false);
    assert.ok(g.pathMoi.split(";").some((d) => khoa(d) === khoa(W.dirname(exe))), `${goc}: tiến trình con có thư mục của lệnh trong PATH`);
    // Kiểu cũ (claude.exe ngay trong thư mục phiên bản) vẫn tìm thấy ở cùng chỗ.
    assert.equal(tim("claude", { files: { [`${ban}\\claude.exe`]: "MZ" }, thuMuc: { ...them, [goc]: ["2.1.330"] } }).file, `${ban}\\claude.exe`, goc);
    // Nút Chọn file… nhận file đó (không nhầm với chính app Claude Desktop).
    assert.ok(cli.lenhTuFileChon({ engine: "claude" }, exe, "win32").lenh, exe);
  }
});

test("Bản cũ (kiểu phẳng) còn sót ở %APPDATA% không thắng bản Desktop đang dùng (build-id ở Claude-Data / gói MSIX / bản Store)", () => {
  const cu = `${CC_DESKTOP}\\2.1.142\\claude.exe`;
  for (const [goc, them] of GOC_DESKTOP.slice(1)) {
    const moi = `${goc}\\2.1.330\\23e64dd91c09\\claude.exe`;
    const thuMuc = { ...them, [CC_DESKTOP]: ["2.1.142"], [goc]: ["2.1.330"], [`${goc}\\2.1.330`]: ["23e64dd91c09"] };
    assert.equal(tim("claude", { files: { [cu]: "MZ", [moi]: "MZ" }, thuMuc }).file, moi, goc);
  }
  // Ngược lại: bản ở %APPDATA% mới hơn thì vẫn dùng nó.
  const moiApp = `${CC_DESKTOP}\\2.1.331\\0123456789ab\\claude.exe`;
  const g = tim("claude", {
    files: { [moiApp]: "MZ", [`${CC_DATA}\\2.1.330\\23e64dd91c09\\claude.exe`]: "MZ" },
    thuMuc: { [CC_DESKTOP]: ["2.1.331"], [`${CC_DESKTOP}\\2.1.331`]: ["0123456789ab"], [CLAUDE_DATA]: ["claude_pzs8sxrjxfjjc"], [CC_DATA]: ["2.1.330"], [`${CC_DATA}\\2.1.330`]: ["23e64dd91c09"] },
  });
  assert.equal(g.file, moiApp);
});

test("Một phiên bản có nhiều thư mục build-id: thư mục Desktop đã kiểm tra xong (có .verified) đứng trước, kiểu phẳng sau cùng", () => {
  const ban = `${CC_DESKTOP}\\2.1.330`;
  const thuMuc = { [CC_DESKTOP]: ["2.1.330", "2.1.329"], [ban]: ["aaaaaaaaaaaa", "bbbbbbbbbbbb", "khong-phai-build-id", "ngan"], [`${CC_DESKTOP}\\2.1.329`]: ["cccccccccccc"] };
  const ds = cli.thuMucBietTruoc("claude", { env: envGoc(), ...fsGia({ [`${ban}\\bbbbbbbbbbbb\\.verified`]: "x" }, thuMuc) });
  assert.deepEqual(ds.slice(-5), [`${ban}\\bbbbbbbbbbbb`, `${ban}\\aaaaaaaaaaaa`, ban, `${CC_DESKTOP}\\2.1.329\\cccccccccccc`, `${CC_DESKTOP}\\2.1.329`]);
  // claude.exe trong build-id chưa kiểm tra xong (vd. đang tải dở) không thắng bản đã kiểm tra của cùng phiên bản.
  const files = { [`${ban}\\aaaaaaaaaaaa\\claude.exe`]: "MZ", [`${ban}\\bbbbbbbbbbbb\\claude.exe`]: "MZ", [`${ban}\\bbbbbbbbbbbb\\.verified`]: "x" };
  assert.equal(tim("claude", { files, thuMuc }).file, `${ban}\\bbbbbbbbbbbb\\claude.exe`);
  // Thư mục build-id không có claude.exe: dùng thư mục build-id khác / bản trước.
  assert.equal(tim("claude", { files: { [`${ban}\\aaaaaaaaaaaa\\claude.exe`]: "MZ" }, thuMuc }).file, `${ban}\\aaaaaaaaaaaa\\claude.exe`);
  assert.equal(tim("claude", { files: { [`${CC_DESKTOP}\\2.1.329\\cccccccccccc\\claude.exe`]: "MZ" }, thuMuc }).file, `${CC_DESKTOP}\\2.1.329\\cccccccccccc\\claude.exe`);
});

test("Gói Store của Claude Desktop (AnthropicPBC.Claude_…) được nhận; gói / thư mục dữ liệu của hãng khác cùng cấu trúc vẫn bị bỏ", () => {
  // Gói khác: <Hãng>.Claude_… trong Packages, <hãng>.claude_… trong Claude-Data.
  const la = `${GOI_MSIX}\\KhongPhai.Claude_1\\LocalCache\\Roaming\\Claude\\claude-code`;
  const laData = `${CLAUDE_DATA}\\khongphai.claude_1\\claude-code`;
  const files = { [`${la}\\9.9.9\\claude.exe`]: "MZ", [`${laData}\\9.9.9\\claude.exe`]: "MZ" };
  const thuMuc = { [GOI_MSIX]: ["KhongPhai.Claude_1"], [la]: ["9.9.9"], [CLAUDE_DATA]: ["khongphai.claude_1", "claude-3p"], [laData]: ["9.9.9"] };
  assert.equal(tim("claude", { files, thuMuc }).khongThay, true);
  // Bản Store thật thì nhận (kiểu phẳng cũng vậy).
  const exe = `${CC_STORE}\\2.1.309\\claude.exe`;
  assert.equal(tim("claude", { files: { ...files, [exe]: "MZ" }, thuMuc: { ...thuMuc, [GOI_MSIX]: ["KhongPhai.Claude_1", "AnthropicPBC.Claude_fnn82j28hfe8t"], [CC_STORE]: ["2.1.309"] } }).file, exe);
});

test("Claude Desktop chế độ 3P: Claude Code ở %LOCALAPPDATA%\\Claude-3p\\claude-code (và chỗ cũ / trong gói MSIX) cũng tìm thấy", () => {
  const ds3p = [
    [`${LOCAL}\\Claude-3p\\claude-code`, {}],
    [`${NGUOI}\\AppData\\Roaming\\Claude-3p\\claude-code`, {}],
    [`${GOI_MSIX}\\Claude_pzs8sxrjxfjjc\\LocalCache\\Local\\Claude-3p\\claude-code`, { [GOI_MSIX]: ["Claude_pzs8sxrjxfjjc"] }],
    [`${GOI_MSIX}\\Claude_pzs8sxrjxfjjc\\LocalCache\\Roaming\\Claude-3p\\claude-code`, { [GOI_MSIX]: ["Claude_pzs8sxrjxfjjc"] }],
  ];
  for (const [goc, them] of ds3p) {
    const exe = `${goc}\\2.1.320\\aabbccddeeff\\claude.exe`;
    assert.equal(tim("claude", { files: { [exe]: "MZ" }, thuMuc: { ...them, [goc]: ["2.1.320"], [`${goc}\\2.1.320`]: ["aabbccddeeff"] } }).file, exe, goc);
  }
  // Cùng phiên bản với bản Desktop thường: bản thường đứng trước.
  const thuong = `${CC_DESKTOP}\\2.1.320\\claude.exe`;
  const p3 = `${LOCAL}\\Claude-3p\\claude-code\\2.1.320\\claude.exe`;
  assert.equal(tim("claude", { files: { [thuong]: "MZ", [p3]: "MZ" }, thuMuc: { [CC_DESKTOP]: ["2.1.320"], [`${LOCAL}\\Claude-3p\\claude-code`]: ["2.1.320"] } }).file, thuong);
});

test("Biến HOME khác USERPROFILE (Cygwin/MSYS2, máy công ty…): bộ cài gốc để claude.exe ở %HOME%\\.local\\bin — vẫn tìm thấy", () => {
  const exe = "H:\\nha rieng\\.local\\bin\\claude.exe";
  const g = tim("claude", { env: envGoc({ HOME: "H:\\nha rieng" }), files: { [exe]: "MZ" } });
  assert.equal(g.file, exe);
  assert.equal(tim("claude", { env: envGoc({ HOME: "\\\\may-chu\\nha\\a" }), files: { "\\\\may-chu\\nha\\a\\.local\\bin\\claude.exe": "MZ" } }).file, "\\\\may-chu\\nha\\a\\.local\\bin\\claude.exe");
  const ds = (home) => cli.thuMucBietTruoc("claude", { env: envGoc({ HOME: home }), ...fsGia() }).filter((d) => /\\\.local\\bin$/i.test(d));
  // %USERPROFILE%\.local\bin vẫn đứng trước.
  assert.deepEqual(ds("H:\\nha rieng"), [`${NGUOI}\\.local\\bin`, "H:\\nha rieng\\.local\\bin"]);
  // HOME trùng USERPROFILE (khác hoa thường, có "\" hoặc "/" cuối), kiểu POSIX (/home/a, /c/Users/a) hay tương đối: không thêm gì.
  for (const home of [NGUOI, `${NGUOI.toUpperCase()}\\`, NGUOI.replace(/\\/g, "/"), "/home/a", "/c/Users/a", "nha", "%USERPROFILE%", ""])
    assert.deepEqual(ds(home), [`${NGUOI}\\.local\\bin`], JSON.stringify(home));
});

test("pnpm 11 ($PNPM_HOME\\bin, %LOCALAPPDATA%\\pnpm\\bin) và bun với BUN_INSTALL_BIN: vẫn tìm thấy; lệnh khác không dò các thư mục đó", () => {
  for (const [env, thuMucCai] of [
    [envGoc({ PNPM_HOME: "D:\\pnpm-global" }), "D:\\pnpm-global\\bin"],
    [envGoc(), `${LOCAL}\\pnpm\\bin`],
    [envGoc({ BUN_INSTALL_BIN: "D:\\bun bin" }), "D:\\bun bin"],
  ]) {
    for (const ten of ["claude", "codex", "gemini"]) assert.equal(tim(ten, { env, files: { [`${thuMucCai}\\${ten}.exe`]: "MZ" } }).file, `${thuMucCai}\\${ten}.exe`, `${ten} ← ${thuMucCai}`);
    assert.ok(!cli.thuMucBietTruoc("npx", { env, ...fsGia() }).some((d) => khoa(d) === khoa(thuMucCai)), `npx không dò ${thuMucCai}`);
  }
  // pnpm ≤10 (thẳng trong PNPM_HOME) vẫn như cũ; PNPM_HOME / BUN_INSTALL_BIN tương đối thì bỏ.
  const ds = cli.thuMucBietTruoc("codex", { env: envGoc({ PNPM_HOME: "pnpm", BUN_INSTALL_BIN: "bun\\bin" }), ...fsGia() });
  assert.ok(ds.every((d) => W.isAbsolute(d)), JSON.stringify(ds));
  assert.ok(cli.thuMucBietTruoc("codex", { env: envGoc({ PNPM_HOME: "D:\\pnpm-global" }), ...fsGia() }).includes("D:\\pnpm-global"));
});

test("fnm: npm -g cài vào thư mục Node mặc định (%APPDATA%\\fnm\\aliases\\default hoặc %FNM_DIR%) — tìm thấy cả lệnh lẫn node.exe", () => {
  const fnm = `${NGUOI}\\AppData\\Roaming\\fnm\\aliases\\default`;
  const js = `${fnm}\\node_modules\\@openai\\codex\\bin\\codex.js`;
  const g = tim("codex", { files: { [`${fnm}\\codex.cmd`]: shimJs("node_modules\\@openai\\codex\\bin\\codex.js"), [js]: "//", [`${fnm}\\node.exe`]: "MZ" } });
  assert.equal(g.file, `${fnm}\\node.exe`);
  assert.deepEqual(g.thamSoDau, [js]);
  // node.exe của fnm dùng được cho shim npm ở chỗ khác (%APPDATA%\npm) khi Node không có trong PATH của app.
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const jsGemini = `${npm}\\node_modules\\@google\\gemini-cli\\dist\\index.js`;
  const g2 = tim("gemini", { files: { [`${npm}\\gemini.cmd`]: shimJs("node_modules\\@google\\gemini-cli\\dist\\index.js"), [jsGemini]: "//", [`${fnm}\\node.exe`]: "MZ" } });
  assert.equal(g2.file, `${fnm}\\node.exe`);
  // FNM_DIR tự đặt.
  const rieng = "D:\\cong cu\\fnm";
  assert.equal(tim("claude", { env: envGoc({ FNM_DIR: rieng }), files: { [`${rieng}\\aliases\\default\\claude.exe`]: "MZ" } }).file, `${rieng}\\aliases\\default\\claude.exe`);
  // Bản cài riêng / npm mặc định vẫn đứng trước fnm.
  const ds = cli.thuMucBietTruoc("claude", { env: envGoc(), ...fsGia() });
  assert.ok(ds.indexOf(`${NGUOI}\\.local\\bin`) < ds.indexOf(fnm) && ds.indexOf(npm) < ds.indexOf(fnm));
});

test("WinGet cài cho cả máy (--scope machine): %ProgramFiles%\\WinGet\\Packages\\Anthropic.ClaudeCode_… và %ProgramFiles%\\WinGet\\Links", () => {
  const goi = "D:\\PF\\WinGet\\Packages";
  const d = `${goi}\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe`;
  const env = envGoc({ ProgramFiles: "D:\\PF" });
  assert.equal(tim("claude", { env, files: { [`${d}\\claude.exe`]: "MZ", [`${goi}\\Khac.Goi_1\\claude.exe`]: "MZ" }, thuMuc: { [goi]: ["Khac.Goi_1", "Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe"] } }).file, `${d}\\claude.exe`);
  assert.equal(tim("claude", { env, files: { "D:\\PF\\WinGet\\Links\\claude.exe": "MZ" } }).file, "D:\\PF\\WinGet\\Links\\claude.exe");
  assert.equal(tim("claude", { env, files: { [`${goi}\\Khac.Goi_1\\claude.exe`]: "MZ" }, thuMuc: { [goi]: ["Khac.Goi_1"] } }).khongThay, true, "gói khác không được dùng");
  // Bản cài cho riêng người dùng đứng trước bản cài cho cả máy.
  const ds = cli.thuMucBietTruoc("claude", { env, ...fsGia({}, { [goi]: ["Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe"] }) });
  assert.ok(ds.indexOf(`${LOCAL}\\Microsoft\\WinGet\\Links`) < ds.indexOf("D:\\PF\\WinGet\\Links"));
  assert.ok(ds.indexOf(`${NGUOI}\\.local\\bin`) < ds.indexOf(d));
});

test("Chỉ có tiện ích Claude Code cho VS Code: dùng bản CLI riêng của tiện ích (bản mới nhất), xếp sau cả bản của Claude Desktop", () => {
  const ext = `${NGUOI}\\.vscode\\extensions`;
  const f = (v) => `${ext}\\anthropic.claude-code-${v}-win32-x64\\resources\\native-binary\\claude.exe`;
  const thuMuc = { [ext]: ["ms-python.python-2026.1.0", "anthropic.claude-code-2.1.69-win32-x64", "anthropic.claude-code-2.1.330-win32-x64", "khac.anthropic.claude-code-9.9.9-win32-x64"] };
  const files = { [f("2.1.69")]: "MZ", [f("2.1.330")]: "MZ", [`${ext}\\khac.anthropic.claude-code-9.9.9-win32-x64\\resources\\native-binary\\claude.exe`]: "MZ" };
  const g = tim("claude", { files, thuMuc });
  assert.equal(g.file, f("2.1.330"));
  assert.ok(g.pathMoi.split(";").some((d) => khoa(d) === khoa(W.dirname(f("2.1.330")))));
  // Có bản của Claude Desktop thì dùng bản đó trước.
  const desk = `${CC_DESKTOP}\\2.1.300\\claude.exe`;
  assert.equal(tim("claude", { files: { ...files, [desk]: "MZ" }, thuMuc: { ...thuMuc, [CC_DESKTOP]: ["2.1.300"] } }).file, desk);
  // Codex không dò thư mục tiện ích.
  assert.ok(!cli.thuMucBietTruoc("codex", { env: envGoc(), ...fsGia({}, thuMuc) }).some((d) => /\.vscode/i.test(d)));
});

test("Cửa sổ Cập nhật: Claude Code / Codex / DeepSeek chạy '<lệnh công cụ> update' đúng file app dùng; Gemini CLI npm @latest; Antigravity chạy lại bộ cài", () => {
  const local = `${NGUOI}\\.local\\bin`;
  const winApps = `${NGUOI}\\AppData\\Local\\Microsoft\\WindowsApps`;
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const env = envGoc({ Path: `C:\\Windows\\system32;C:\\Windows;${winApps}` });
  const files = { [`${winApps}\\claude.exe`]: "", [`${local}\\claude.exe`]: "MZ", [`${npm}\\codex.cmd`]: "@echo off", "C:\\Program Files\\nodejs\\npm.cmd": "@echo off" };
  const reg = regGia({ may: regQuery("LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", [["Path", "REG_EXPAND_SZ", "%SystemRoot%\\system32;C:\\Program Files\\nodejs\\"]]) });
  const tc = { nenTang: "win32", env, chayReg: reg, ...fsGia(files) };
  const cc = cli.cuaSoLenh("cap-nhat", { engine: "claude" }, tc);
  assert.deepEqual([cc.lenh, cc.tieuDe], ["claude update", "Cap nhat Claude Code"]);
  // cmd.exe trong cửa sổ gõ "claude": PATH dẫn tới Claude Code app tìm ra, không phải claude.exe của Claude Desktop.
  assert.equal(cli.timTrongPath("claude", { ...tc, pathChuoi: cc.env.Path })[0], `${local}\\claude.exe`, cc.env.Path);
  const ds = cli.cuaSoLenh("cap-nhat", { engine: "deepseek" }, tc);
  assert.deepEqual([ds.lenh, ds.tieuDe], ["claude update", "Cap nhat DeepSeek (qua Claude Code)"]);
  const cx = cli.cuaSoLenh("cap-nhat", { engine: "codex" }, tc);
  assert.deepEqual([cx.lenh, cx.tieuDe], ["codex update", "Cap nhat Codex CLI"]);
  assert.equal(cli.timTrongPath("codex", { ...tc, pathChuoi: cx.env.Path })[0], `${npm}\\codex.cmd`);
  const gm = cli.cuaSoLenh("cap-nhat", { engine: "gemini-cli" }, tc);
  assert.deepEqual([gm.lenh, gm.tieuDe], ["npm install -g @google/gemini-cli@latest", "Cap nhat Gemini CLI"]);
  assert.ok(String(gm.env.Path).toLowerCase().includes("c:\\program files\\nodejs"), "npm cài sau khi mở app vẫn gõ được");
  const ag = cli.cuaSoLenh("cap-nhat", { engine: "agy" }, tc);
  assert.equal(ag.lenh, cli.ENGINE.agy.caiDat, "Antigravity: chạy lại bộ cài chính thức");
  assert.equal(ag.tieuDe, "Cap nhat Antigravity CLI");
});

test("Cửa sổ Cập nhật tôn trọng Lệnh tự đặt (Windows: tên lệnh trần + PATH dẫn tới file đã chọn; Linux/macOS: chính lệnh đó)", () => {
  const la = "C:\\Program Files (x86)\\Tom & Jerry\\cc";
  const exe = `${la}\\claude.exe`;
  const local = `${NGUOI}\\.local\\bin`;
  const env = envGoc({ Path: `C:\\Windows\\system32;C:\\Windows;${local}` });
  const tc = { nenTang: "win32", env, chayReg: regGia(), ...fsGia({ [exe]: "MZ", [`${local}\\claude.exe`]: "MZ" }) };
  const cauHinh = { engine: "claude", lenh: cli.lenhTuFileChon({ engine: "claude" }, exe, "win32").lenh };
  const cn = cli.cuaSoLenh("cap-nhat", cauHinh, tc);
  assert.equal(cn.lenh, "claude update", "không dán đường dẫn có ( ) & vào cmd /k");
  assert.equal(cli.timTrongPath("claude", { ...tc, pathChuoi: cn.env.Path })[0], exe, "cập nhật đúng bản đã chọn, không phải bản ở .local\\bin");
  // Lệnh tự đặt không phải file của công cụ (chương trình bọc): chạy chính lệnh đó + update.
  const boc = "D:\\cong cu\\boc-claude.cmd";
  const tcBoc = { ...tc, ...fsGia({ [exe]: "MZ", [boc]: "@echo off" }) };
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "claude", lenh: `"${boc}"` }, tcBoc).lenh, `"${boc}" update`);
  // Codex: shim npm đã chọn.
  const npm = `${NGUOI}\\AppData\\Roaming\\npm`;
  const tcCodex = { ...tc, ...fsGia({ [`${npm}\\codex.cmd`]: "@echo off" }) };
  const cx = cli.cuaSoLenh("cap-nhat", { engine: "codex", lenh: cli.lenhTuFileChon({ engine: "codex" }, `${npm}\\codex.cmd`, "win32").lenh }, tcCodex);
  assert.equal(cx.lenh, "codex update");
  assert.equal(cli.timTrongPath("codex", { ...tcCodex, pathChuoi: cx.env.Path })[0], `${npm}\\codex.cmd`);
  // Gemini CLI / Antigravity: lệnh riêng, Lệnh tự đặt không đổi lệnh cập nhật.
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "gemini-cli", lenh: "D:\\gm\\gemini.cmd" }, tc).lenh, "npm install -g @google/gemini-cli@latest");
  // Linux / macOS: chạy chính lệnh (mặc định hoặc tự đặt) + update.
  const posix = { nenTang: "linux", env: { PATH: "/usr/bin" } };
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "claude" }, posix).lenh, "claude update");
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "codex" }, posix).lenh, "codex update");
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "claude", lenh: "/opt/cc/claude" }, posix).lenh, "/opt/cc/claude update");
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "deepseek", lenh: '"/home/an/cong cu/claude"' }, posix).lenh, '"/home/an/cong cu/claude" update');
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "gemini-cli" }, posix).lenh, "npm install -g @google/gemini-cli@latest");
  assert.equal(cli.cuaSoLenh("cap-nhat", { engine: "claude" }, posix).tieuDe, "Cap nhat Claude Code");
});
