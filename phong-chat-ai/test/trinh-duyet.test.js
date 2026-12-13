// Kiểm thử trình duyệt riêng của phòng (trinh-duyet.js, cdp-ket-noi.js): tìm file chạy, cờ khởi động, đọc
// DevToolsActivePort, làm sạch phong giao diện gửi lên, client CDP với transport giả, chuẩn hóa chuột / phím, đổi tọa độ,
// vòng đời (mở, dùng lại, đóng, rảnh) và IPC với tiến trình / CDP giả — không mở trình duyệt thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const td = require("../trinh-duyet");
const cdp = require("../cdp-ket-noi");

const W = path.win32;
const UUID = "0b9c6a2e-1f3d-4c5b-8a7e-9d0f1e2a3b4c";
const WS = `ws://127.0.0.1:45678/devtools/browser/${UUID}`;
const CO_CAM = ["--remote-allow-origins", "--remote-debugging-address", "--remote-debugging-pipe"];

// ---------------------------------------------------------------- tìm file chạy
const ENV_WIN = { "ProgramFiles(x86)": "C:\\Program Files (x86)", ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\An\\AppData\\Local", SystemDrive: "C:" };
const tim = (loai, coSan, them = {}) => {
  const daThu = [];
  const f = td.timFileChay(
    loai,
    them.env || ENV_WIN,
    (p) => {
      daThu.push(p);
      return coSan.includes(p);
    },
    { nenTang: "win32", ...them },
  );
  return { f, daThu };
};

test("timFileChay: Edge theo thứ tự Program Files (x86) → Program Files → LocalAppData", () => {
  const x86 = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  const x64 = "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe";
  const local = "C:\\Users\\An\\AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe";
  assert.equal(tim("edge", [x86, x64, local]).f, x86);
  assert.equal(tim("edge", [x64, local]).f, x64);
  assert.equal(tim("edge", [local]).f, local);
  const { daThu } = tim("edge", []);
  assert.deepEqual(daThu.slice(0, 3), [x86, x64, local], "đúng thứ tự thử");
  assert.equal(tim("edge", []).f, null);
});

test("timFileChay: Chrome, hai đường Cốc Cốc, biến môi trường không phân biệt hoa thường, không thấy → null", () => {
  assert.equal(tim("chrome", ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"]).f, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
  assert.equal(tim("chrome", ["C:\\Users\\An\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"]).f, "C:\\Users\\An\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe");
  const ccLocal = "C:\\Users\\An\\AppData\\Local\\CocCoc\\Browser\\Application\\browser.exe";
  const ccPf = "C:\\Program Files\\CocCoc\\Browser\\Application\\browser.exe";
  assert.equal(tim("coccoc", [ccLocal, ccPf]).f, ccLocal, "Cốc Cốc: LocalAppData trước");
  assert.equal(tim("coccoc", [ccPf]).f, ccPf);
  assert.deepEqual(tim("coccoc", []).daThu.slice(0, 2), [ccLocal, ccPf]);
  // Biến viết hoa / thường kiểu khác vẫn đọc được.
  const envHoa = { "PROGRAMFILES(X86)": "D:\\PF86", PROGRAMFILES: "D:\\PF", localappdata: "D:\\L" };
  assert.equal(tim("edge", ["D:\\L\\Microsoft\\Edge\\Application\\msedge.exe"], { env: envHoa }).f, "D:\\L\\Microsoft\\Edge\\Application\\msedge.exe");
  // Thiếu biến: thử thẳng Program Files của ổ hệ thống.
  assert.equal(tim("edge", ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"], { env: { SystemDrive: "C:" } }).f, "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe");
  assert.equal(tim("khong-co", ["x"]).f, null);
  assert.equal(tim("chrome", []).f, null);
});

test("timFileChay: XTA_TRINH_DUYET_FILE chỉ dùng khi chạy từ mã nguồn; Linux không có biến → null", () => {
  const env = { XTA_TRINH_DUYET_FILE: "/usr/bin/google-chrome" };
  const coSan = (p) => p === "/usr/bin/google-chrome";
  assert.equal(td.timFileChay("edge", env, coSan, { nenTang: "linux", choPhepBienDev: true }), "/usr/bin/google-chrome");
  assert.equal(td.timFileChay("edge", env, coSan, { nenTang: "linux", choPhepBienDev: false }), null, "bản đóng gói không nhận biến dev");
  assert.equal(td.timFileChay("edge", { ...ENV_WIN, ...env }, coSan, { nenTang: "win32", choPhepBienDev: false }), null);
  assert.equal(td.timFileChay("edge", { XTA_TRINH_DUYET_FILE: "/khong/co" }, coSan, { nenTang: "linux", choPhepBienDev: true }), null);
  assert.equal(td.timFileChay("edge", {}, () => true, { nenTang: "linux" }), null);
});

// ---------------------------------------------------------------- cờ khởi động
test("thamSo: đúng danh sách cờ, Edge thêm cờ riêng, chế độ ẩn thêm --headless=new, không có cờ cấm", () => {
  const hoSo = W.join("C:\\Users\\An\\AppData\\Roaming\\Xóm Trọ AI", "trinh-duyet", "p1");
  const chung = [
    `--user-data-dir=${hoSo}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1280,800",
  ];
  assert.deepEqual(td.thamSo({ hoSo, loai: "edge" }), [...chung, "--edge-skip-compat-layer-relaunch", "about:blank"]);
  assert.deepEqual(td.thamSo({ hoSo, loai: "chrome" }), [...chung, "about:blank"]);
  assert.deepEqual(td.thamSo({ hoSo, loai: "coccoc", an: true }), [...chung, "--headless=new", "about:blank"]);
  assert.deepEqual(td.thamSo({ hoSo: "/home/an/.config/x/trinh-duyet/p1", loai: "edge", an: true }).slice(-3), ["--edge-skip-compat-layer-relaunch", "--headless=new", "about:blank"]);
  for (const loai of ["edge", "chrome", "coccoc"]) {
    for (const an of [false, true]) {
      const t = td.thamSo({ hoSo, loai, an });
      for (const co of CO_CAM) assert.ok(!t.some((x) => x.startsWith(co)), `${loai}/${an}: không có ${co}`);
      assert.equal(t.filter((x) => x.startsWith("--user-data-dir=")).length, 1, "luôn có đúng một hồ sơ riêng");
      assert.equal(t.filter((x) => x.startsWith("--remote-debugging-port")).join(), "--remote-debugging-port=0", "cổng ngẫu nhiên");
    }
  }
  assert.throws(() => td.thamSo({ hoSo: "tuong-doi", loai: "edge" }), /hồ sơ/);
  assert.throws(() => td.thamSo({ loai: "edge" }), /hồ sơ/, "thiếu hồ sơ = sẽ dùng hồ sơ mặc định của người dùng → cấm");
  assert.throws(() => td.thamSo({ hoSo: "/a\n--remote-allow-origins=*", loai: "edge" }));
});

test("thuMucHoSo: Edge dùng lại thư mục cũ, Chrome / Cốc Cốc thư mục riêng; mã phòng lạ bị từ chối", () => {
  assert.equal(td.thuMucHoSo("/u", "p1", "edge"), path.join("/u", "trinh-duyet", "p1"));
  assert.equal(td.thuMucHoSo("/u", "p1", "chrome"), path.join("/u", "trinh-duyet", "p1-chrome"));
  assert.equal(td.thuMucHoSo("/u", "p1", "coccoc"), path.join("/u", "trinh-duyet", "p1-coccoc"));
  for (const id of ["../x", "a/b", "", "x".repeat(65), null, "p 1"]) assert.throws(() => td.thuMucHoSo("/u", id, "edge"), /Mã phòng/, String(id));
});

// ---------------------------------------------------------------- DevToolsActivePort + regex endpoint
test("docDevToolsActivePort: hợp lệ / sai / thiếu; regex endpoint", () => {
  assert.equal(td.docDevToolsActivePort(`45678\n/devtools/browser/${UUID}`), WS);
  assert.equal(td.docDevToolsActivePort(`45678\r\n/devtools/browser/${UUID}\r\n`), WS, "CRLF + dòng trống cuối");
  for (const sai of [
    undefined,
    null,
    "",
    "45678",
    `0\n/devtools/browser/${UUID}`,
    `70000\n/devtools/browser/${UUID}`,
    `abc\n/devtools/browser/${UUID}`,
    `-1\n/devtools/browser/${UUID}`,
    `45678\n/devtools/page/${UUID}`,
    `45678\n/devtools/browser/${UUID.toUpperCase()}`,
    `45678\n/devtools/browser/${UUID}/x`,
    `45678\n/devtools/browser/abc`,
    `45678 \n/devtools/browser/${UUID}?x=1`,
  ]) {
    assert.equal(td.docDevToolsActivePort(sai), null, JSON.stringify(sai));
  }
  assert.ok(cdp.laDiaChiCdp(WS));
  for (const sai of [
    `ws://0.0.0.0:45678/devtools/browser/${UUID}`,
    `ws://localhost:45678/devtools/browser/${UUID}`,
    `wss://127.0.0.1:45678/devtools/browser/${UUID}`,
    `ws://127.0.0.1:0/devtools/browser/${UUID}`,
    `ws://127.0.0.1:99999/devtools/browser/${UUID}`,
    `ws://127.0.0.1:45678/devtools/page/${UUID}`,
    `${WS}?a=1`,
    `${WS}/`,
    ` ${WS}`,
    `ws://127.0.0.1:45678@evil.com/devtools/browser/${UUID}`,
  ]) {
    assert.equal(cdp.laDiaChiCdp(sai), false, sai);
  }
});

// ---------------------------------------------------------------- cài đặt, làm sạch phong, điều kiện mở
test("chuanHoaCaiDat: mặc định, loại lạ, kẹp bề rộng 360–900", () => {
  assert.deepEqual(td.chuanHoaCaiDat(null), { loai: "edge", an: false, tuDong: true, rong: 520 });
  assert.deepEqual(td.chuanHoaCaiDat({ loai: "coccoc", an: true, tuDong: false, rong: 700 }), { loai: "coccoc", an: true, tuDong: false, rong: 700 });
  assert.equal(td.chuanHoaCaiDat({ loai: "firefox" }).loai, "edge");
  assert.equal(td.chuanHoaCaiDat({ loai: "__proto__" }).loai, "edge");
  assert.equal(td.chuanHoaCaiDat({ rong: 50 }).rong, 360);
  assert.equal(td.chuanHoaCaiDat({ rong: 5000 }).rong, 900);
  assert.equal(td.chuanHoaCaiDat({ rong: "abc" }).rong, 520);
  assert.equal(td.chuanHoaCaiDat({ an: "true" }).an, false, "chỉ nhận đúng true");
});

test("lamSachPhong: bỏ trinhDuyetCdp giao diện gửi lên, không đụng bản gốc", () => {
  const goc = { id: "p1", quyen: "doc", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: `ws://10.0.0.1:9222/devtools/browser/${UUID}` };
  const s = td.lamSachPhong(goc);
  assert.equal("trinhDuyetCdp" in s, false);
  assert.equal(s.id, "p1");
  assert.equal(goc.trinhDuyetCdp.startsWith("ws://10"), true, "bản gốc giữ nguyên");
  assert.deepEqual(td.lamSachPhong(null), {});
  assert.deepEqual(td.lamSachPhong(["x"]), {});
  assert.deepEqual(td.lamSachPhong("p"), {});
});

test("canTrinhDuyet / lyDoKhongMo: 🌐 bật, quyền trên Chỉ trò chuyện, engine nhận công cụ máy tính", () => {
  const p = { id: "p1", loai: "chat", quyen: "doc", mayTinh: { trinhDuyet: true }, thanhVien: {} };
  assert.equal(td.canTrinhDuyet(p, { engine: "claude" }), true);
  assert.equal(td.canTrinhDuyet(p, { engine: "codex" }), true);
  assert.equal(td.canTrinhDuyet(p, { engine: "agy" }), false, "Antigravity: chỉ ở ⚡ Toàn quyền");
  assert.equal(td.canTrinhDuyet({ ...p, quyen: "sua" }, { engine: "agy" }), false);
  assert.equal(td.canTrinhDuyet({ ...p, quyen: "toan" }, { engine: "agy" }), true, "⚡ Toàn quyền: agy được gắn trình duyệt (thử nghiệm)");
  assert.equal(td.canTrinhDuyet({ ...p, quyen: "chat" }, { engine: "claude" }), false);
  assert.equal(td.canTrinhDuyet({ ...p, quyen: "la" }, { engine: "claude" }), false);
  assert.equal(td.canTrinhDuyet({ ...p, mayTinh: {} }, { engine: "claude" }), false);
  assert.equal(td.canTrinhDuyet({ ...p, id: "../x" }, { engine: "claude" }), false);
  const caiDat = { ai: { claude: { batDau: true, engine: "claude" }, gemini: { batDau: true, engine: "agy" }, gpt: { batDau: false, engine: "codex" } } };
  assert.equal(td.lyDoKhongMo(p, caiDat), null);
  assert.match(td.lyDoKhongMo(null, caiDat), /Không tìm thấy/);
  assert.match(td.lyDoKhongMo({ ...p, loai: "mo-phong" }, caiDat), /Không tìm thấy/);
  assert.match(td.lyDoKhongMo({ ...p, mayTinh: { trinhDuyet: false } }, caiDat), /chưa bật/);
  assert.match(td.lyDoKhongMo({ ...p, quyen: "chat" }, caiDat), /Chỉ trò chuyện/);
  assert.match(td.lyDoKhongMo({ ...p, thanhVien: { claude: false } }, caiDat), /chỉ điều khiển được trình duyệt ở mức ⚡ Toàn quyền/, "chỉ còn Gemini qua agy");
  assert.match(td.lyDoKhongMo({ ...p, rieng: "gemini" }, caiDat), /⚡ Toàn quyền/);
  assert.equal(td.lyDoKhongMo({ ...p, quyen: "toan", rieng: "gemini" }, caiDat), null);
  assert.equal(td.lyDoKhongMo({ ...p, rieng: "claude" }, caiDat), null);
});

test("kiemDiaChi: chỉ http(s):// và about:blank", () => {
  assert.equal(td.kiemDiaChi("https://example.com"), "https://example.com/");
  assert.equal(td.kiemDiaChi("  http://127.0.0.1:8080/a?b=1 "), "http://127.0.0.1:8080/a?b=1");
  assert.equal(td.kiemDiaChi("about:blank"), "about:blank");
  for (const sai of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "file:///C:/Windows/win.ini",
    "data:text/html,<script>alert(1)</script>",
    "chrome://settings",
    "edge://settings",
    "about:config",
    "view-source:https://x.com",
    "blob:https://x.com/abc",
    "https://exa\nmple.com",
    "https:",
    "https:example.com",
    "http:/example.com",
    "https:\\\\example.com",
    "",
    null,
    42,
    `https://x.com/${"a".repeat(5000)}`,
  ]) {
    assert.equal(td.kiemDiaChi(sai), null, String(sai));
  }
});

// ---------------------------------------------------------------- chuẩn hóa chuột / phím, tần suất, tọa độ
test("chuanHoaNhap: loại sai, NaN, vượt biên, chữ quá dài, phím lạ", () => {
  const c = (su) => td.chuanHoaNhap(su, null);
  for (const sai of [null, "x", {}, { loai: "khac" }, { loai: "chuot", kieu: "nhan", x: NaN, y: 0.5 }, { loai: "chuot", kieu: "nhan", x: 0.5, y: Infinity }, { loai: "chuot", kieu: "bay", x: 0.5, y: 0.5 }, { loai: "chuot", kieu: "nhan", x: "0.5", y: 0.5 }, { loai: "cuon", x: 0.5, y: 0.5, dy: NaN }, { loai: "phim", kieu: "xuong", key: "" }, { loai: "phim", kieu: "xuong", key: "\u0007" }, { loai: "phim", kieu: "nhan", key: "Enter" }, { loai: "phim", kieu: "xuong", key: "x".repeat(25) }, { loai: "chu", text: "" }, { loai: "chu", text: 5 }, { loai: "chu", text: "a".repeat(2001) }, { loai: "chu", text: "\u0000\u0001" }]) {
    assert.equal(c(sai), null, JSON.stringify(sai));
  }
  assert.deepEqual(c({ loai: "chuot", kieu: "nhan", x: 1.7, y: -3, nut: "right", nutGiu: 99, soLan: 9, phimBo: 99 }), { loai: "chuot", kieu: "nhan", x: 1, y: 0, nut: "right", nutGiu: 7, soLan: 3, phimBo: 15 });
  assert.deepEqual(c({ loai: "chuot", kieu: "tha", x: 0.25, y: 0.5, nut: "la", soLan: 0 }), { loai: "chuot", kieu: "tha", x: 0.25, y: 0.5, nut: "left", nutGiu: 0, soLan: 1, phimBo: 0 });
  assert.equal(c({ loai: "chuot", kieu: "di", x: 0.5, y: 0.5, nutGiu: 1 }).nut, "left", "kéo giữ chuột trái");
  assert.equal(c({ loai: "chuot", kieu: "di", x: 0.5, y: 0.5 }).nut, "none");
  assert.deepEqual(c({ loai: "cuon", x: 0.5, y: 0.5, dx: -9999, dy: 9999 }), { loai: "cuon", x: 0.5, y: 0.5, dx: -2000, dy: 2000, phimBo: 0 });
  assert.deepEqual(c({ loai: "phim", kieu: "xuong", key: "Enter", code: "Enter", maPhim: 13, phimBo: 8 }), { loai: "phim", kieu: "xuong", key: "Enter", code: "Enter", maPhim: 13, phimBo: 8 });
  assert.equal(c({ loai: "phim", kieu: "len", key: "a", code: "Key A!", maPhim: 999 }).code, "", "code lạ bị bỏ");
  assert.equal(c({ loai: "phim", kieu: "len", key: "a", maPhim: 999 }).maPhim, 255);
  assert.deepEqual(c({ loai: "chu", text: "Xin chào – ơ ư ạ\n" }), { loai: "chu", text: "Xin chào – ơ ư ạ\n" });
  assert.deepEqual(c({ loai: "chu", text: "a\u0000b\u001bc" }), { loai: "chu", text: "abc" }, "bỏ ký tự điều khiển");
  assert.equal(c({ loai: "chu", text: "ạ".repeat(2000) }).text.length, 2000);
});

test("chuanHoaNhap: tối đa 240 sự kiện/giây mỗi phòng, nạp lại theo thời gian", () => {
  const xo = td.taoBoDem(0);
  const su = { loai: "chuot", kieu: "di", x: 0.5, y: 0.5 };
  let duoc = 0;
  for (let i = 0; i < 300; i++) if (td.chuanHoaNhap(su, xo, 0)) duoc++;
  assert.equal(duoc, td.NHAP_MOI_GIAY);
  assert.equal(td.chuanHoaNhap(su, xo, 500) !== null, true, "nửa giây sau được thêm");
  let them = 1;
  while (td.chuanHoaNhap(su, xo, 500)) them++;
  assert.equal(them, 120);
  assert.ok(td.chuanHoaNhap(su, td.taoBoDem(0), 0), "phòng khác có bộ đếm riêng");
});

test("doiToaDo / lenhChuot / lenhPhim: theo metadata khung hình", () => {
  const md = { deviceWidth: 1280, deviceHeight: 800, pageScaleFactor: 1, offsetTop: 0 };
  assert.deepEqual(td.doiToaDo(0.5, 0.25, md), { x: 640, y: 200 });
  assert.deepEqual(td.doiToaDo(2, -1, md), { x: 1280, y: 0 }, "kẹp trong trang");
  assert.equal(td.doiToaDo(0.5, 0.5, null), null);
  assert.equal(td.doiToaDo(0.5, 0.5, { deviceWidth: 0, deviceHeight: 800 }), null);
  assert.equal(td.doiToaDo(NaN, 0.5, md), null);
  const nhan = td.chuanHoaNhap({ loai: "chuot", kieu: "nhan", x: 0.1, y: 0.2, nut: "left", nutGiu: 1, soLan: 2, phimBo: 2 }, null);
  assert.deepEqual(td.lenhChuot(nhan, md), { type: "mousePressed", x: 128, y: 160, button: "left", buttons: 1, modifiers: 2, pointerType: "mouse", clickCount: 2 });
  const di = td.chuanHoaNhap({ loai: "chuot", kieu: "di", x: 1, y: 1 }, null);
  assert.deepEqual(td.lenhChuot(di, md), { type: "mouseMoved", x: 1280, y: 800, button: "none", buttons: 0, modifiers: 0, pointerType: "mouse" });
  const cuon = td.chuanHoaNhap({ loai: "cuon", x: 0.5, y: 0.5, dy: 120 }, null);
  assert.deepEqual(td.lenhChuot(cuon, md), { type: "mouseWheel", x: 640, y: 400, deltaX: 0, deltaY: 120, modifiers: 0, pointerType: "mouse" });
  assert.equal(td.lenhChuot(nhan, undefined), null, "chưa có khung hình: không đoán tọa độ");
  const enter = td.lenhPhim(td.chuanHoaNhap({ loai: "phim", kieu: "xuong", key: "Enter", code: "Enter", maPhim: 13 }, null));
  assert.equal(enter.type, "keyDown");
  assert.equal(enter.text, "\r");
  const ctrlEnter = td.lenhPhim(td.chuanHoaNhap({ loai: "phim", kieu: "xuong", key: "Enter", code: "Enter", maPhim: 13, phimBo: 2 }, null));
  assert.equal(ctrlEnter.type, "rawKeyDown");
  const bs = td.lenhPhim(td.chuanHoaNhap({ loai: "phim", kieu: "xuong", key: "Backspace", code: "Backspace", maPhim: 8 }, null));
  assert.deepEqual(bs, { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8, modifiers: 0 });
  assert.equal(td.lenhPhim(td.chuanHoaNhap({ loai: "phim", kieu: "len", key: "a", code: "KeyA", maPhim: 65, phimBo: 2 }, null)).type, "keyUp");
});

// ---------------------------------------------------------------- client CDP với transport giả
function socketGia() {
  const s = { gui: [], dong: false, send: (x) => s.gui.push(JSON.parse(x)), close: () => (s.dong = true) };
  s.nhan = (o) => s.onmessage({ data: JSON.stringify(o) });
  return s;
}

test("cdp-ket-noi: gửi / nhận theo id, lỗi của trình duyệt, sự kiện theo sessionId (flatten), đóng thì hủy lệnh chờ", async () => {
  let s = null;
  const hua = cdp.noiCdp(WS, { taoSocket: (u) => (assert.equal(u, WS), (s = socketGia())) });
  s.onopen();
  const c = await hua;
  const p1 = c.gui("Browser.getVersion");
  const p2 = c.gui("Page.enable", {}, "S1");
  assert.deepEqual(s.gui[0], { id: 1, method: "Browser.getVersion", params: {} });
  assert.deepEqual(s.gui[1], { id: 2, method: "Page.enable", params: {}, sessionId: "S1" });
  s.nhan({ id: 2, result: { ok: 1 }, sessionId: "S1" });
  s.nhan({ id: 1, result: { product: "Chrome/153" } });
  assert.deepEqual(await p1, { product: "Chrome/153" });
  assert.deepEqual(await p2, { ok: 1 });
  const p3 = c.gui("Page.navigate", { url: "x" }, "S1");
  s.nhan({ id: 3, error: { code: -32000, message: "Cannot navigate to invalid URL" } });
  await assert.rejects(p3, /Cannot navigate to invalid URL/);
  // Sự kiện: phiên S1 chỉ nhận của S1; on() chung nhận tất cả kèm sessionId.
  const s1 = [];
  const chung = [];
  c.phien("S1").on("Page.screencastFrame", (p) => s1.push(p.n));
  c.on("Page.screencastFrame", (p, sid) => chung.push(`${sid}:${p.n}`));
  s.nhan({ method: "Page.screencastFrame", params: { n: 1 }, sessionId: "S1" });
  s.nhan({ method: "Page.screencastFrame", params: { n: 2 }, sessionId: "S2" });
  s.nhan({ method: "Page.screencastFrame", params: { n: 3 } });
  s.onmessage({ data: "không phải json" });
  assert.deepEqual(s1, [1]);
  assert.deepEqual(chung, ["S1:1", "S2:2", ":3"]);
  // phien().gui gắn sessionId.
  const p4 = c.phien("S9").gui("Input.insertText", { text: "ơ" });
  assert.deepEqual(s.gui.at(-1), { id: 4, method: "Input.insertText", params: { text: "ơ" }, sessionId: "S9" });
  let lyDo = null;
  c.onDong((l) => (lyDo = l));
  const cho = c.gui("Page.reload");
  s.onclose();
  await assert.rejects(cho, /đã đóng/);
  await assert.rejects(p4, /đã đóng/, "lệnh còn chờ cũng bị hủy");
  assert.ok(lyDo);
  assert.equal(c.daDong, true);
  await assert.rejects(c.gui("X"), /đã đóng/);
});

test("cdp-ket-noi: từ chối địa chỉ không phải cổng cục bộ của trình duyệt (không tạo socket), hết giờ chờ lệnh / chờ nối", async () => {
  let tao = 0;
  for (const sai of [`ws://192.168.1.5:9222/devtools/browser/${UUID}`, "ws://127.0.0.1:9222/devtools/page/abc", "http://127.0.0.1:9222/json"]) {
    await assert.rejects(
      cdp.noiCdp(sai, { taoSocket: () => tao++ }),
      /không hợp lệ/,
    );
  }
  assert.equal(tao, 0);
  let s = null;
  const hua = cdp.noiCdp(WS, { taoSocket: () => (s = socketGia()), thoiGianLenhMs: 30 });
  s.onopen();
  const c = await hua;
  await assert.rejects(c.gui("Page.navigate"), /Hết giờ chờ Page.navigate/);
  c.dong();
  assert.equal(s.dong, true);
  await assert.rejects(cdp.noiCdp(WS, { taoSocket: () => socketGia(), thoiGianMs: 30 }), /Hết giờ chờ nối/);
  const loi = cdp.noiCdp(WS, { taoSocket: () => (s = socketGia()) });
  s.onerror(new Error("ECONNREFUSED"));
  await assert.rejects(loi, /Không nối được/);
});

// ---------------------------------------------------------------- vòng đời với tiến trình / CDP giả
function cdpGia(moiTruong) {
  const nghe = new Map();
  const ngheDong = new Set();
  const c = {
    daDong: false,
    lenh: [],
    gui(method, params = {}, sessionId) {
      c.lenh.push({ method, params, sessionId });
      if (method === "Target.setDiscoverTargets") setTimeout(() => c.phat("Target.targetCreated", { targetInfo: { targetId: "A".repeat(32), type: "page", title: "", url: "about:blank" } }), 0);
      if (method === "Target.attachToTarget") return Promise.resolve({ sessionId: `S-${params.targetId.slice(0, 4)}` });
      if (method === "Browser.close" && moiTruong.thoatKhiDong) setTimeout(() => moiTruong.proc?.emit("exit", 0, null), 5);
      if (method === "Page.getNavigationHistory") return Promise.resolve({ currentIndex: 1, entries: [{ id: 10 }, { id: 11 }] });
      return Promise.resolve({});
    },
    on(method, cb) {
      if (!nghe.has(method)) nghe.set(method, new Set());
      nghe.get(method).add(cb);
      return () => nghe.get(method).delete(cb);
    },
    phien(sessionId) {
      return { sessionId, gui: (m, p, tc) => c.gui(m, p, sessionId, tc), on: (m, cb) => c.on(m, (p, s) => s === sessionId && cb(p)) };
    },
    onDong(cb) {
      ngheDong.add(cb);
      return () => ngheDong.delete(cb);
    },
    dong() {
      if (c.daDong) return;
      c.daDong = true;
      for (const f of ngheDong) f("dong");
    },
    phat(method, params, sessionId = "") {
      for (const cb of nghe.get(method) || []) cb(params, sessionId);
    },
  };
  return c;
}

// Thư mục tạm của các môi trường giả: xóa cả khi test đỏ giữa chừng.
const thuMucTam = [];
test.after(() => {
  for (const d of thuMucTam) fs.rmSync(d, { recursive: true, force: true });
});

function dungMoiTruong({ coFile = true, thoatKhiDong = true, phong = null, caiDat = null } = {}) {
  const thuMucApp = fs.mkdtempSync(path.join(os.tmpdir(), "pca-td-"));
  thuMucTam.push(thuMucApp);
  const fileGia = path.join(thuMucApp, "trinh-duyet-gia");
  fs.writeFileSync(fileGia, "");
  const m = {
    thuMucApp,
    thoatKhiDong,
    xuLy: new Map(),
    nghe: new Map(),
    guiLen: [],
    tienTrinh: [],
    daGiet: [],
    client: [],
    proc: null,
    khiDonDep: new Set(),
    khiDoiCuaSo: new Set(),
    duLieu: {
      phong: phong || [{ id: "p1", loai: "chat", ten: "Phòng 1", quyen: "doc", mayTinh: { trinhDuyet: true }, thanhVien: {} }],
      caiDat: { ai: { claude: { batDau: true, engine: "claude" } }, trinhDuyet: caiDat || { loai: "edge", an: false, tuDong: true } },
    },
  };
  m.ngCanh = {
    app: { isPackaged: false, on() {}, quit() {} },
    ipcMain: { handle: (k, f) => m.xuLy.set(k, f), on: (k, f) => m.nghe.set(k, f) },
    layCuaSo: () => null,
    nguoiGuiHopLe: (e) => e?.sender === "cua-so-chinh",
    guiLen: (k, d) => m.guiLen.push([k, d]),
    docDuLieu: () => structuredClone(m.duLieu),
    thuMucApp: () => thuMucApp,
    khiDonDep: m.khiDonDep,
    khiDoiCuaSo: m.khiDoiCuaSo,
  };
  td.dangKy(m.ngCanh, {
    env: coFile ? { XTA_TRINH_DUYET_FILE: fileGia } : {},
    nenTang: "linux",
    boQuaLuoiAnToan: true,
    choMoCoiMs: 0,
    choDongMs: 60,
    khungToiThieuMs: 0,
    choCongMs: 2000,
    spawn: (file, args) => {
      const p = new EventEmitter();
      p.pid = 900000 + m.tienTrinh.length;
      p.kill = () => {};
      m.proc = p;
      m.tienTrinh.push({ file, args, p });
      const hoSo = args.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
      setTimeout(() => fs.writeFileSync(path.join(hoSo, "DevToolsActivePort"), `45678\n/devtools/browser/${UUID}`), 15);
      return p;
    },
    giet: (p) => {
      m.daGiet.push(p.pid);
      setTimeout(() => p.emit("exit", null, "SIGKILL"), 1);
    },
    noiCdp: (ws) => {
      assert.equal(ws, WS, "client của app chỉ nối tới endpoint đọc từ DevToolsActivePort");
      const c = cdpGia(m);
      m.client.push(c);
      return Promise.resolve(c);
    },
  });
  m.goi = (kenh, yc, sender = "cua-so-chinh") => m.xuLy.get(kenh)({ sender }, yc);
  m.gui = (kenh, yc, sender = "cua-so-chinh") => m.nghe.get(kenh)({ sender }, yc);
  m.don = () => fs.rmSync(thuMucApp, { recursive: true, force: true });
  return m;
}

const choDen = async (dk, ms = 2000) => {
  const den = Date.now() + ms;
  while (!dk()) {
    if (Date.now() > den) throw new Error("hết giờ chờ");
    await new Promise((r) => setTimeout(r, 5));
  }
};

test("damBao: bỏ endpoint giao diện gửi lên; chỉ mở khi 🌐 + quyền + engine hợp; endpoint lấy từ DevToolsActivePort; lượt sau dùng lại", async () => {
  const m = dungMoiTruong();
  const gia = `ws://127.0.0.1:9222/devtools/browser/${UUID.replace(/0/g, "f")}`;
  // 🌐 tắt / Chỉ trò chuyện / Antigravity: không mở, và không giữ endpoint lạ.
  for (const [phong, cauHinh] of [
    [{ id: "p1", quyen: "doc", mayTinh: { trinhDuyet: false }, trinhDuyetCdp: gia }, { engine: "claude" }],
    [{ id: "p1", quyen: "chat", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: gia }, { engine: "claude" }],
    [{ id: "p1", quyen: "doc", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: gia }, { engine: "agy" }],
  ]) {
    const kq = await td.damBao(phong, { cauHinh });
    assert.equal(kq.cdp, null);
    assert.equal("trinhDuyetCdp" in kq.phong, false);
    kq.xong();
  }
  assert.equal(m.tienTrinh.length, 0);
  const kq = await td.damBao({ id: "p1", quyen: "sua", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: gia }, { cauHinh: { engine: "claude" } });
  assert.equal(kq.cdp, WS);
  assert.equal(kq.phong.trinhDuyetCdp, WS, "endpoint do tiến trình chính gán, không phải của giao diện");
  assert.equal(m.tienTrinh.length, 1);
  const { args } = m.tienTrinh[0];
  assert.ok(args.includes(`--user-data-dir=${path.join(m.thuMucApp, "trinh-duyet", "p1")}`), "hồ sơ riêng của phòng (Edge)");
  assert.ok(args.includes("--remote-debugging-port=0"));
  assert.ok(m.client[0].lenh.some((l) => l.method === "Target.setDiscoverTargets"));
  const lan2 = await td.damBao({ id: "p1", quyen: "doc", mayTinh: { trinhDuyet: true } }, { cauHinh: { engine: "codex" } });
  assert.equal(lan2.cdp, WS);
  assert.equal(m.tienTrinh.length, 1, "lượt 2 dùng lại đúng trình duyệt đó");
  kq.xong();
  lan2.xong();
  assert.ok(m.guiLen.some(([k, d]) => k === "trinh-duyet:trang-thai" && d.phongId === "p1" && d.chay === true));
  // Tắt 🌐: Browser.close rồi trình duyệt tự thoát → không phải giết.
  assert.equal(await td.dongPhong("p1"), true);
  assert.ok(m.client[0].lenh.some((l) => l.method === "Browser.close"));
  assert.deepEqual(m.daGiet, []);
  assert.equal(td._trangThai().chay.size, 0);
  m.don();
});

test("damBao: mở không được → không gán endpoint (cả khi giao diện gửi), ghi chú 'AI tự mở Edge riêng', khóa chế độ cũ tới khi lượt xong", async () => {
  const m = dungMoiTruong({ coFile: false });
  const suKien = [];
  const kq = await td.damBao({ id: "p1", quyen: "doc", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: WS }, { cauHinh: { engine: "claude" }, onSuKien: (e) => suKien.push(e) });
  assert.equal(kq.cdp, null);
  assert.equal("trinhDuyetCdp" in kq.phong, false, "giao diện không đưa được endpoint vào kể cả khi trùng dạng");
  assert.equal(suKien.length, 1);
  assert.equal(suKien[0].loai, "ghi-chu");
  assert.match(suKien[0].text, /AI tự mở Edge riêng — không xem trong app được/);
  assert.match(suKien[0].text, /không tìm thấy Microsoft Edge/);
  // Trong lúc lượt chế độ cũ đang chạy (MCP tự mở Edge trên hồ sơ của phòng), bảng không được mở trình duyệt trên hồ sơ ấy.
  m.ngCanh.docDuLieu = () => structuredClone(m.duLieu);
  const moKhiDuPhong = await m.goi("trinh-duyet:mo-phong", { phongId: "p1" });
  assert.equal(moKhiDuPhong.ok, false);
  assert.match(moKhiDuPhong.loi, /chế độ cũ/);
  kq.xong();
  kq.xong();
  assert.equal(td._trangThai().dangDuPhong.size, 0);
  m.don();
});

test("damBao: tắt 🌐 (đóng phòng) hay app thoát trong lúc trình duyệt còn đang mở → lượt chạy KHÔNG có trình duyệt, không quay về kiểu cũ", async () => {
  for (const cach of ["dong-phong", "thoat"]) {
    const m = dungMoiTruong();
    const suKien = [];
    const hua = td.damBao({ id: "p1", quyen: "sua", mayTinh: { trinhDuyet: true, manHinh: true } }, { cauHinh: { engine: "claude" }, onSuKien: (e) => suKien.push(e) });
    // Ngay lúc đang mở (DevToolsActivePort chưa có): người dùng bỏ 🌐 / bấm Thoát hẳn.
    if (cach === "dong-phong") td.dongPhong("p1");
    else for (const f of m.khiDonDep) f();
    const kq = await hua;
    assert.equal(kq.cdp, null, cach);
    assert.equal(kq.phong.mayTinh.trinhDuyet, false, `${cach}: cli.js không dựng máy chủ trình duyệt kiểu cũ`);
    assert.equal(kq.phong.mayTinh.manHinh, true, `${cach}: các công cụ khác giữ nguyên`);
    assert.deepEqual(suKien, [], `${cach}: không có ghi chú "AI tự mở Edge riêng"`);
    assert.equal(td._trangThai().dangDuPhong.size, 0, `${cach}: không khóa chế độ cũ`);
    kq.xong();
    m.don();
  }
});

test("damBao: ✏️ với thư mục làm việc là thư mục cha của dữ liệu app → không mở trình duyệt (cli.js cũng không bật máy chủ)", async () => {
  const m = dungMoiTruong();
  const cha = path.dirname(m.thuMucApp);
  for (const [quyen, thuMuc, thuMucThem, moi] of [
    ["sua", cha, [], false],
    ["sua", m.thuMucApp, [], false],
    ["sua", path.join(m.thuMucApp, "phong-trong"), [cha], false],
    ["sua", path.join(m.thuMucApp, "phong-trong"), [], true],
    ["doc", cha, [], true],
  ]) {
    const truoc = m.tienTrinh.length;
    const kq = await td.damBao({ id: "p1", quyen, thuMuc, thuMucThem, mayTinh: { trinhDuyet: true } }, { cauHinh: { engine: "claude" } });
    assert.equal(m.tienTrinh.length > truoc || td._trangThai().chay.size > 0, moi, `${quyen} ${thuMuc} ${thuMucThem}`);
    assert.equal(!!kq.cdp, moi);
    kq.xong();
  }
  m.don();
});

test("xóa phòng: đóng trình duyệt của phòng rồi xóa hồ sơ Edge / Chrome / Cốc Cốc và thư mục ra; phòng khác không đụng", async () => {
  const m = dungMoiTruong();
  const goc = path.join(m.thuMucApp, "trinh-duyet");
  for (const d of ["p1", "p1-chrome", "p1-coccoc", "p1-ra", "p2", "p2-ra"]) {
    fs.mkdirSync(path.join(goc, d, "Default"), { recursive: true });
    fs.writeFileSync(path.join(goc, d, "Default", "Cookies"), "x");
  }
  fs.writeFileSync(path.join(goc, "p1-ra", "node_modules"), "");
  await td.moTrinhDuyet("p1");
  assert.equal(td._trangThai().chay.size, 1);
  assert.deepEqual(await m.goi("trinh-duyet:xoa-phong", { phongId: "../p2" }), { ok: false, loi: "Mã phòng không hợp lệ" });
  assert.deepEqual(await m.goi("trinh-duyet:xoa-phong", { phongId: "p1" }, "la"), { ok: false, loi: "Không được phép." });
  const kq = await m.goi("trinh-duyet:xoa-phong", { phongId: "p1" });
  assert.deepEqual(kq, { ok: true });
  assert.equal(td._trangThai().chay.size, 0, "trình duyệt của phòng đã đóng");
  for (const d of ["p1", "p1-chrome", "p1-coccoc", "p1-ra"]) assert.equal(fs.existsSync(path.join(goc, d)), false, d);
  for (const d of ["p2", "p2-ra"]) assert.ok(fs.existsSync(path.join(goc, d, "Default", "Cookies")), d);
  m.don();
});

test("đóng: trình duyệt không tự thoát sau Browser.close → giết cả cây sau 2 giây (giả lập rút ngắn)", async () => {
  const m = dungMoiTruong({ thoatKhiDong: false });
  await td.moTrinhDuyet("p1");
  const pid = m.proc.pid;
  await td.dongPhong("p1", "thử");
  assert.ok(m.client[0].lenh.some((l) => l.method === "Browser.close"));
  assert.deepEqual(m.daGiet, [pid]);
  assert.ok(m.guiLen.some(([k, d]) => k === "trinh-duyet:trang-thai" && d.phongId === "p1" && d.chay === false && d.lyDo === "thử"));
  m.don();
});

test("trình duyệt tự tắt (người dùng đóng cửa sổ thật) → bỏ khỏi danh sách, báo giao diện; mở lại được", async () => {
  const m = dungMoiTruong();
  await td.moTrinhDuyet("p1");
  m.proc.emit("exit", 0, null);
  assert.equal(td._trangThai().chay.size, 0);
  assert.ok(m.guiLen.some(([k, d]) => k === "trinh-duyet:trang-thai" && d.chay === false && /đã tắt/.test(d.lyDo || "")));
  await td.moTrinhDuyet("p1");
  assert.equal(m.tienTrinh.length, 2);
  await td.dongPhong("p1");
  m.don();
});

test("rảnh 15 phút (không lượt, không ai xem) thì tự đóng — trừ khi tắt 'Tự đóng'", async () => {
  const m = dungMoiTruong();
  const muc = await td.moTrinhDuyet("p1");
  td._kiemRanh(muc.lanCuoi + 14 * 60_000);
  assert.equal(td._trangThai().chay.size, 1);
  muc.luot = 1;
  td._kiemRanh(muc.lanCuoi + 60 * 60_000);
  assert.equal(td._trangThai().chay.size, 1, "đang có lượt AI: không đóng");
  muc.luot = 0;
  m.duLieu.caiDat.trinhDuyet.tuDong = false;
  td._kiemRanh(muc.lanCuoi + 60 * 60_000);
  assert.equal(td._trangThai().chay.size, 1, "tắt Tự đóng: giữ");
  m.duLieu.caiDat.trinhDuyet.tuDong = true;
  td._kiemRanh(muc.lanCuoi + 16 * 60_000);
  await choDen(() => !td._trangThai().chay.size);
  assert.ok(m.guiLen.some(([k, d]) => k === "trinh-duyet:trang-thai" && /15 phút/.test(d.lyDo || "")));
  m.don();
});

test("IPC: người gửi lạ bị từ chối; mã phòng sai; mở từ bảng kiểm lại dữ liệu đã lưu", async () => {
  const m = dungMoiTruong({ phong: [{ id: "p1", loai: "chat", quyen: "chat", mayTinh: { trinhDuyet: true } }, { id: "p2", loai: "chat", quyen: "doc", mayTinh: { trinhDuyet: true } }] });
  for (const kenh of ["trinh-duyet:mo", "trinh-duyet:mo-phong", "trinh-duyet:dong-phong", "trinh-duyet:dieu-huong", "trinh-duyet:cua-so-that", "trinh-duyet:kiem-tra", "trinh-duyet:chon-tab", "trinh-duyet:dong"]) {
    assert.deepEqual(await m.goi(kenh, { phongId: "p2" }, "trang-web-la"), { ok: false, loi: "Không được phép." }, kenh);
  }
  assert.equal(m.tienTrinh.length, 0);
  assert.match((await m.goi("trinh-duyet:mo-phong", { phongId: "../p2" })).loi, /Mã phòng/);
  assert.match((await m.goi("trinh-duyet:mo-phong", { phongId: "p1" })).loi, /Chỉ trò chuyện/, "dữ liệu đã lưu: p1 đang ở Chỉ trò chuyện");
  assert.match((await m.goi("trinh-duyet:mo-phong", { phongId: "p9" })).loi, /Không tìm thấy/);
  assert.equal(m.tienTrinh.length, 0);
  const ok = await m.goi("trinh-duyet:mo-phong", { phongId: "p2" });
  assert.equal(ok.ok, true, ok.loi);
  assert.equal(m.tienTrinh.length, 1);
  const kt = await m.goi("trinh-duyet:kiem-tra", {});
  assert.deepEqual(kt.dsChay, ["p2"]);
  assert.equal(kt.coSan.edge, true);
  // Dọn dẹp khi thoát: đóng hết.
  for (const f of m.khiDonDep) f();
  await choDen(() => !td._trangThai().chay.size);
  m.don();
});

test("bảng xem: gắn tab, screencast có cỡ theo bảng, chỉ ack khi giao diện vẽ xong, cửa sổ ẩn thì ngừng chiếu, nhập chuyển đúng tọa độ", async () => {
  const m = dungMoiTruong();
  await td.moTrinhDuyet("p1");
  const c = m.client[0];
  await choDen(() => td._trangThai().chay.get("p1").tabs.size === 1);
  const kq = await m.goi("trinh-duyet:mo", { phongId: "p1", rong: 500, cao: 400, tiLe: 2 });
  assert.equal(kq.ok, true);
  await choDen(() => c.lenh.some((l) => l.method === "Page.startScreencast"));
  const gan = c.lenh.find((l) => l.method === "Target.attachToTarget");
  assert.deepEqual(gan.params, { targetId: "A".repeat(32), flatten: true });
  const sc = c.lenh.find((l) => l.method === "Page.startScreencast");
  assert.deepEqual(sc.params, { format: "jpeg", quality: 60, maxWidth: 1024, maxHeight: 832, everyNthFrame: 1 });
  assert.equal(sc.sessionId, "S-AAAA");
  assert.ok(c.lenh.some((l) => l.method === "Page.enable" && l.sessionId === "S-AAAA"));
  // Khung hình → giao diện; chưa ack tới khi giao diện báo đã vẽ.
  const md = { deviceWidth: 1280, deviceHeight: 800, pageScaleFactor: 1, offsetTop: 0 };
  c.phat("Page.screencastFrame", { data: "QUJD", metadata: md, sessionId: 7 }, "S-AAAA");
  c.phat("Page.screencastFrame", { data: "QUJD", metadata: md, sessionId: 8 }, "S-KHAC");
  const khung = m.guiLen.filter(([k]) => k === "trinh-duyet:khung");
  assert.equal(khung.length, 1, "khung của phiên khác bị bỏ");
  assert.equal(khung[0][1].src, "data:image/jpeg;base64,QUJD");
  assert.equal(khung[0][1].phongId, "p1");
  assert.ok(!c.lenh.some((l) => l.method === "Page.screencastFrameAck"));
  m.gui("trinh-duyet:da-ve", { phongId: "p1", frameId: khung[0][1].frameId + 5 });
  assert.ok(!c.lenh.some((l) => l.method === "Page.screencastFrameAck"), "frameId sai: không ack");
  m.gui("trinh-duyet:da-ve", { phongId: "p1", frameId: khung[0][1].frameId }, "la");
  assert.ok(!c.lenh.some((l) => l.method === "Page.screencastFrameAck"), "người gửi lạ: không ack");
  m.gui("trinh-duyet:da-ve", { phongId: "p1", frameId: khung[0][1].frameId });
  const ack = c.lenh.filter((l) => l.method === "Page.screencastFrameAck");
  assert.deepEqual(ack, [{ method: "Page.screencastFrameAck", params: { sessionId: 7 }, sessionId: "S-AAAA" }]);
  // Nhập: tọa độ theo metadata; người gửi lạ / kiểu sai không đi tới trình duyệt.
  const truoc = c.lenh.length;
  m.gui("trinh-duyet:nhap", { phongId: "p1", su: { loai: "chuot", kieu: "nhan", x: 0.5, y: 0.5, nut: "left", nutGiu: 1, soLan: 1 } }, "la");
  m.gui("trinh-duyet:nhap", { phongId: "p1", su: { loai: "chay-lenh", lenh: "rm -rf" } });
  m.gui("trinh-duyet:nhap", { phongId: "p2", su: { loai: "chu", text: "x" } });
  assert.equal(c.lenh.length, truoc);
  m.gui("trinh-duyet:nhap", { phongId: "p1", su: { loai: "chuot", kieu: "nhan", x: 0.5, y: 0.25, nut: "left", nutGiu: 1, soLan: 1 } });
  m.gui("trinh-duyet:nhap", { phongId: "p1", su: { loai: "chu", text: "Xin chào Việt Nam – ơ ư ạ" } });
  m.gui("trinh-duyet:nhap", { phongId: "p1", su: { loai: "phim", kieu: "xuong", key: "Backspace", code: "Backspace", maPhim: 8 } });
  const moi = c.lenh.slice(truoc);
  assert.deepEqual(
    moi.map((l) => [l.method, l.sessionId]),
    [
      ["Input.dispatchMouseEvent", "S-AAAA"],
      ["Input.insertText", "S-AAAA"],
      ["Input.dispatchKeyEvent", "S-AAAA"],
    ],
  );
  assert.equal(moi[0].params.x, 640);
  assert.equal(moi[0].params.y, 200);
  assert.equal(moi[1].params.text, "Xin chào Việt Nam – ơ ư ạ");
  // Ô địa chỉ: javascript: bị chặn trước khi tới trình duyệt.
  const js = await m.goi("trinh-duyet:dieu-huong", { phongId: "p1", hanhDong: "url", url: "javascript:alert(1)" });
  assert.equal(js.ok, false);
  assert.ok(!c.lenh.some((l) => l.method === "Page.navigate"));
  assert.equal((await m.goi("trinh-duyet:dieu-huong", { phongId: "p1", hanhDong: "url", url: "https://example.com" })).ok, true);
  assert.deepEqual(c.lenh.find((l) => l.method === "Page.navigate").params, { url: "https://example.com/" });
  assert.equal((await m.goi("trinh-duyet:dieu-huong", { phongId: "p1", hanhDong: "lui" })).ok, true);
  assert.deepEqual(c.lenh.find((l) => l.method === "Page.navigateToHistoryEntry").params, { entryId: 10 });
  assert.equal((await m.goi("trinh-duyet:dieu-huong", { phongId: "p1", hanhDong: "xoa-het" })).ok, false);
  // Cửa sổ ẩn: ngừng chiếu, khung tới muộn không gửi lên; hiện lại: chiếu tiếp.
  for (const f of m.khiDoiCuaSo) f({ an: true, focus: false });
  await choDen(() => c.lenh.some((l) => l.method === "Page.stopScreencast"));
  const soKhung = m.guiLen.filter(([k]) => k === "trinh-duyet:khung").length;
  c.phat("Page.screencastFrame", { data: "QUJD", metadata: md, sessionId: 9 }, "S-AAAA");
  assert.equal(m.guiLen.filter(([k]) => k === "trinh-duyet:khung").length, soKhung, "ẩn: không gửi khung");
  for (const f of m.khiDoiCuaSo) f({ an: true, focus: false }); // báo lặp (main gửi lại sau 300 ms): không làm gì thêm
  const soBatDau = c.lenh.filter((l) => l.method === "Page.startScreencast").length;
  for (const f of m.khiDoiCuaSo) f({ an: false, focus: true });
  await choDen(() => c.lenh.filter((l) => l.method === "Page.startScreencast").length === soBatDau + 1);
  // Đóng bảng: ngừng chiếu, bỏ gắn.
  await m.goi("trinh-duyet:dong", {});
  assert.ok(c.lenh.some((l) => l.method === "Target.detachFromTarget"));
  await td.dongPhong("p1");
  m.don();
});

// ---------------------------------------------------------------- kiểm tĩnh: không bật cổng debug cho chính Electron
test("kiểm tĩnh: chỉ trinh-duyet.js có '--remote-debugging-port'; không ai gọi appendSwitch remote-debugging; không có cờ cấm", () => {
  const goc = path.join(__dirname, "..");
  const ds = [];
  const duyet = (thuMuc) => {
    for (const f of fs.readdirSync(thuMuc, { withFileTypes: true })) {
      if (["node_modules", "dist", "test", ".git"].includes(f.name)) continue;
      const p = path.join(thuMuc, f.name);
      if (f.isDirectory()) duyet(p);
      else if (/\.(js|json|html|cjs|mjs)$/.test(f.name)) ds.push(p);
    }
  };
  duyet(goc);
  assert.ok(ds.some((p) => p.endsWith(`${path.sep}main.js`)) && ds.some((p) => p.endsWith(`${path.sep}preload.js`)));
  const coCong = ds.filter((p) => fs.readFileSync(p, "utf8").includes("--remote-debugging-port"));
  assert.deepEqual(coCong.map((p) => path.relative(goc, p)), ["trinh-duyet.js"]);
  for (const p of ds) {
    const s = fs.readFileSync(p, "utf8");
    assert.ok(!/appendSwitch\s*\(\s*["'`]remote-debugging/.test(s), `${p}: không được bật cổng debug cho Electron`);
    assert.ok(!/remote-debugging-(address|pipe)|remote-allow-origins/.test(s), `${p}: cờ cấm`);
  }
  for (const f of ["main.js", "cli.js", "preload.js"]) assert.ok(!/remote-debugging/.test(fs.readFileSync(path.join(goc, f), "utf8")), f);
  // Trong trinh-duyet.js, chuỗi đó chỉ nằm trong danh sách cờ của thamSo (trình duyệt riêng), đúng một lần.
  const nguon = fs.readFileSync(path.join(goc, "trinh-duyet.js"), "utf8");
  assert.equal(nguon.match(/--remote-debugging-port/g).length, 1);
  const pkg = JSON.parse(fs.readFileSync(path.join(goc, "package.json"), "utf8"));
  assert.ok(!JSON.stringify(pkg.scripts).includes("remote-debugging"));
  assert.ok(pkg.build.files.includes("trinh-duyet.js") && pkg.build.files.includes("cdp-ket-noi.js"), "đóng gói cả hai mô-đun");
});

test("kiểm tĩnh main.js: hoiAi đưa cho dinhTuyen.hoi (→ cli.hoi) đúng phong đã làm sạch của trinhDuyet.damBao, xong lượt thì nhả", () => {
  const s = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  const ham = s.slice(s.indexOf("async function hoiAi("), s.indexOf('ipcMain.handle("ai:dung"'));
  assert.ok(ham.length > 200);
  assert.match(ham, /const luotTd = await trinhDuyet\.damBao\(phong, \{ cauHinh, onSuKien \}\);/);
  assert.match(ham, /const chung = \{[^}]*phong: luotTd\.phong[^}]*\}/);
  assert.ok(!/phong: phong\b|\.\.\.phong\b|phong\.trinhDuyetCdp/.test(ham), "cli.hoi không được nhận phong thô của giao diện");
  // 2.5: lượt hỏi đi qua lớp định tuyến (gói tháng / API) — vẫn phải sau khi mở trình duyệt.
  assert.ok(ham.indexOf("dinhTuyen.hoi(") > 0, "hỏi qua dinhTuyen.hoi");
  assert.equal(ham.indexOf("trinhDuyet.damBao") < ham.indexOf("dinhTuyen.hoi("), true, "mở trình duyệt TRƯỚC khi chạy CLI");
  assert.match(ham, /finally \{\s*luotTd\.xong\(\);\s*\}/);
});
