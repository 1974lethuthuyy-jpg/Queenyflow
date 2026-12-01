// Kiểm thử điều khiển nhạc Chrome / Cốc Cốc (nhac-windows.js + nhac-windows.ps1 + phần thuần của renderer/nhac-ui.js),
// không cần Windows: phân loại nguồn theo AUMID, đọc dòng JSON (BOM, CRLF, rác, \u tiếng Việt + emoji), danh sách trắng
// lệnh, vòng đời tiến trình con với tiến trình giả (EventEmitter + PassThrough, hẹn giờ giả), cầu giả thật
// (test/gia/nhac-gia.js) qua dangKy, kiểm tĩnh file .ps1, đóng gói.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const n = require("../nhac-windows");
const ui = require("../renderer/nhac-ui");

const GOC = path.join(__dirname, "..");
const H = n.HANG;
const nhuong = () => new Promise((r) => setImmediate(r));
async function nhuongNhieu(lan = 4) {
  for (let i = 0; i < lan; i++) await nhuong();
}
async function choDen(dieuKien, ms = 8000) {
  const het = Date.now() + ms;
  while (!dieuKien()) {
    if (Date.now() > het) throw new Error("hết giờ chờ");
    await new Promise((r) => setTimeout(r, 20));
  }
}

// ---------------------------------------------------------------- phân loại nguồn
test("phanLoaiNguon: Chrome (máy / một người dùng / Beta-Dev-Canary / chrome.exe), PWA, Cốc Cốc, Edge, Chromium ≠ Chrome, app này", () => {
  const loai = (id) => n.phanLoaiNguon(id).loai;
  for (const id of [
    "Chrome",
    "Chrome.UB6YLLMCCD7QRVBAMBDDC3V7VM", // cài cho một người dùng: "." + base32(MD5(SID)), 26 ký tự
    "chrome",
    "ChromeBeta",
    "ChromeDev",
    "ChromeCanary",
    "ChromeBeta.UB6YLLMCCD7QRVBAMBDDC3V7VM",
    "chrome.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ])
    assert.equal(loai(id), "chrome", id);
  assert.equal(n.phanLoaiNguon("Chrome").ten, "Google Chrome");
  assert.equal(loai("Chrome._crx_cinhimbnkkghhklpknlkffjgod"), "pwa");
  assert.equal(n.phanLoaiNguon("Chrome._crx_cinhimbnkkghhklpknlkffjgod").ten, "Ứng dụng web (Chrome)");
  assert.equal(loai("_crx_cinhimbnkkghhklpknlkffjgod"), "pwa");
  assert.equal(loai("MSEdge._crx_abcdef"), "pwa");
  for (const id of ["CocCoc", "CocCoc.ABCDEF", "Coc Coc", "C:\\Users\\an\\AppData\\Local\\CocCoc\\Browser\\Application\\browser.exe"]) {
    assert.equal(loai(id), "coccoc", id);
    assert.notEqual(n.phanLoaiNguon(id).chacChan, false, id);
  }
  // Cốc Cốc chưa đặt AUMID → tên file browser.exe (trùng Yandex): chỉ là "Cốc Cốc (?)"
  assert.deepEqual(n.phanLoaiNguon("browser.exe"), { loai: "coccoc", ten: "Cốc Cốc (?)", chacChan: false });
  assert.equal(n.phanLoaiNguon("BROWSER.EXE").chacChan, false);
  assert.deepEqual(n.phanLoaiNguon("C:\\Users\\an\\AppData\\Local\\Yandex\\YandexBrowser\\Application\\browser.exe"), { loai: "khac", ten: "Yandex" });
  for (const id of ["MSEdge", "MSEdgeDev", "msedge.exe", "MSEdge.ABC"]) assert.equal(loai(id), "edge", id);
  // Chromium (Playwright đóng gói) không phải Chrome
  for (const id of ["Chromium", "chromium.exe", "ChromeX", "Chrome2", "MyChrome"]) assert.equal(loai(id), "khac", id);
  assert.equal(n.phanLoaiNguon("Spotify.exe").ten, "Spotify");
  assert.equal(n.phanLoaiNguon("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify").ten, "Spotify");
  // phiên của chính app bị loại (không phân biệt hoa thường)
  assert.equal(loai("vn.queenyflow.xomtroai"), "app-nay");
  assert.equal(loai("VN.Queenyflow.XomTroAI"), "app-nay");
  assert.equal(n.APP_AUMID, JSON.parse(fs.readFileSync(path.join(GOC, "package.json"), "utf8")).build.appId);
  assert.equal(loai(""), "khac");
  assert.equal(loai(null), "khac");
});

// ---------------------------------------------------------------- đọc dòng
test("docDong: BOM, CRLF, dòng rác, \\u tiếng Việt + emoji (stdout chỉ ASCII)", () => {
  const tieuDe = "Nơi này có anh – Sơn Tùng M-TP 🎵";
  const ascii = JSON.stringify({ t: "trang-thai", phien: [{ id: "Chrome", tieuDe }] }).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  assert.ok(/^[\x20-\x7e]+$/.test(ascii));
  assert.ok(ascii.includes("\\ud83c\\udfb5")); // emoji = cặp surrogate
  const o = n.docDong(`\uFEFF${ascii}\r`);
  assert.equal(o.phien[0].tieuDe, tieuDe);
  assert.equal(n.docDong('  {"t":"san-sang","pid":1}  ').pid, 1);
  assert.equal(n.docDong("PS C:\\> lỗi gì đó"), null);
  assert.equal(n.docDong("At C:\\x\\nhac-windows.ps1:12 char:3"), null);
  assert.equal(n.docDong("{hong"), null);
  assert.equal(n.docDong("{}"), null);
  assert.equal(n.docDong('{"khong":"co t"}'), null);
  assert.equal(n.docDong('{"t":5}'), null);
  assert.equal(n.docDong('["t"]'), null);
  assert.equal(n.docDong(""), null);
  assert.equal(n.docDong(undefined), null);
});

test("taoBoTachDong: gom mảnh, nhiều dòng một mảnh, dòng dài quá giới hạn bị bỏ trọn (cả phần sau)", () => {
  const ra = [];
  const tach = n.taoBoTachDong((d) => ra.push(d), 20);
  tach('{"t":"a"}\n{"t":');
  tach('"b"}\r\n');
  assert.deepEqual(ra, ['{"t":"a"}', '{"t":"b"}\r']);
  tach("x".repeat(15));
  tach("y".repeat(15)); // vượt 20 khi chưa hết dòng: bỏ
  tach("z".repeat(50)); // vẫn là dòng đó: bỏ tiếp
  tach('zzz\n{"t":"c"}\n');
  assert.deepEqual(ra.slice(2), ['{"t":"c"}']);
  tach(`${"w".repeat(30)}\n{"t":"d"}\n`); // dòng dài trọn trong một mảnh
  assert.deepEqual(ra.slice(3), ['{"t":"d"}']);
  tach("\n\n");
  assert.deepEqual(ra.slice(4), ["", ""]);
});

// ---------------------------------------------------------------- lệnh
test("chuanHoaLenh: danh sách trắng, chặn 'Remove-Item' / lệnh điều khiển / id dài hơn 512, bỏ trường lạ", () => {
  assert.deepEqual(n.chuanHoaLenh({ lenh: "tam-dung", phien: "Chrome" }), { lenh: "tam-dung", phien: "Chrome" });
  for (const lenh of ["phat", "tam-dung", "doi", "tiep", "lui"]) assert.deepEqual(n.chuanHoaLenh({ lenh, phien: "CocCoc" }), { lenh, phien: "CocCoc" });
  assert.deepEqual(n.chuanHoaLenh({ lenh: "phat", phien: "Chrome", ma: "Remove-Item C:\\", lenhPs: "iex" }), { lenh: "phat", phien: "Chrome" });
  assert.equal(n.chuanHoaLenh({ lenh: "Remove-Item", phien: "Chrome" }), null);
  for (const lenh of ["nghi", "tiep-tuc", "nhip", "dat-lai", "thoat", "", "PHAT", "doi "]) assert.equal(n.chuanHoaLenh({ lenh, phien: "Chrome" }), null, lenh);
  assert.equal(n.chuanHoaLenh({ lenh: "doi" }), null);
  assert.equal(n.chuanHoaLenh({ lenh: "doi", phien: "" }), null);
  assert.equal(n.chuanHoaLenh({ lenh: "doi", phien: 5 }), null);
  assert.equal(n.chuanHoaLenh({ lenh: "doi", phien: "x".repeat(513) }), null);
  assert.deepEqual(n.chuanHoaLenh({ lenh: "doi", phien: "x".repeat(512) }), { lenh: "doi", phien: "x".repeat(512) });
  for (const x of [null, undefined, "doi", 5, []]) assert.equal(n.chuanHoaLenh(x), null);
  assert.deepEqual(n.chuanHoaLenh({ lenh: "tam-dung-het", chiId: ["Chrome", 5, "", "x".repeat(513), "CocCoc", "Chrome", null] }), { lenh: "tam-dung-het", chiId: ["Chrome", "CocCoc"] });
  assert.equal(n.chuanHoaLenh({ lenh: "tam-dung-het", chiId: [] }), null);
  assert.equal(n.chuanHoaLenh({ lenh: "tam-dung-het", chiId: "Chrome" }), null);
  assert.equal(n.chuanHoaLenh({ lenh: "tam-dung-het", chiId: Array.from({ length: 40 }, (_, i) => `A${i}`) }).chiId.length, 16);
});

test("Đường dẫn và tham số PowerShell: tuyệt đối, chỉ -File, bỏ PSModulePath", () => {
  assert.equal(n.buildTuRelease("10.0.22631"), 22631);
  assert.equal(n.buildTuRelease("10.0.17763"), 17763);
  assert.equal(n.buildTuRelease("10.0.17134"), 17134);
  assert.equal(n.buildTuRelease("6.3.9600"), 9600);
  assert.equal(n.buildTuRelease(""), 0);
  assert.equal(n.buildTuRelease("abc"), 0);
  assert.equal(n.thuMucWindows({ SystemRoot: "D:\\Win" }), "D:\\Win");
  assert.equal(n.thuMucWindows({ SYSTEMROOT: "E:\\W" }), "E:\\W");
  assert.equal(n.thuMucWindows({ windir: "F:\\W" }), "F:\\W");
  assert.equal(n.thuMucWindows({}), "C:\\Windows");
  assert.equal(n.duongDanPowerShell("C:\\Windows"), "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  const ts = n.thamSoPowerShell("C:\\App\\resources\\nhac-windows.ps1");
  assert.deepEqual(ts, ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "C:\\App\\resources\\nhac-windows.ps1"]);
  for (const cam of ["-Command", "-c", "-EncodedCommand", "-enc", "-e", "-WindowStyle"]) assert.ok(!ts.some((x) => x.toLowerCase() === cam.toLowerCase()), cam);
  const env = { Path: "C:\\x", PSModulePath: "C:\\Program Files\\PowerShell\\7\\Modules", psmodulepath: "y", SystemRoot: "C:\\Windows" };
  assert.deepEqual(n.moiTruongCon(env), { Path: "C:\\x", SystemRoot: "C:\\Windows" });
  assert.equal(env.PSModulePath, "C:\\Program Files\\PowerShell\\7\\Modules"); // không sửa bản gốc
});

// ---------------------------------------------------------------- cài đặt
test("chuanHoaCaiDatNhac: mặc định, dữ liệu hỏng, ghim ≤ 512 ký tự chỉ chrome / coccoc; renderer chuẩn hóa giống hệt", () => {
  const md = { bat: true, nguon: { chrome: true, coccoc: true, edge: false, pwa: false, khac: false }, ghim: {} };
  for (const x of [undefined, null, "hỏng", 5, [], { bat: "co" }]) assert.deepEqual(n.chuanHoaCaiDatNhac(x), md);
  const cu = {
    bat: false,
    nguon: { chrome: false, edge: true, pwa: "co", la: true },
    ghim: { "browser.exe": "coccoc", Chrome: "chrome", MSEdge: "edge", ["x".repeat(513)]: "coccoc", "": "coccoc", Spotify: 1 },
  };
  const ra = n.chuanHoaCaiDatNhac(cu);
  assert.deepEqual(ra, { bat: false, nguon: { chrome: false, coccoc: true, edge: true, pwa: false, khac: false }, ghim: { "browser.exe": "coccoc", Chrome: "chrome" } });
  assert.equal(cu.nguon.la, true); // không sửa bản gốc
  const doc = n.chuanHoaCaiDatNhac(JSON.parse('{"ghim":{"__proto__":"coccoc","a":"coccoc"}}'));
  assert.deepEqual(Object.keys(doc.ghim), ["a"]);
  assert.equal(Object.getPrototypeOf(doc.ghim), Object.prototype);
  assert.equal(n.chuanHoaCaiDatNhac({ ghim: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`id${i}`, "coccoc"])) }).ghim.id70, undefined); // tối đa 64
  for (const x of [undefined, cu, { nguon: [], ghim: [] }, { bat: true, nguon: { khac: true }, ghim: { a: "chrome" } }]) assert.deepEqual(ui.chuanHoaCaiDat(x), n.chuanHoaCaiDatNhac(x));
  assert.deepEqual(n.CAI_DAT_NHAC_MAC_DINH, md);
});

test("chuanHoaPhien / chuanHoaAnh: lọc giá trị, bỏ phiên của app, bỏ id trùng, ảnh chỉ base64 (an toàn trong CSS url())", () => {
  const ds = n.chuanHoaPhien([
    { id: "Chrome", tieuDe: "A".repeat(900), ngheSi: 5, trangThai: "Playing", phat: true, dung: "true", tiep: true, lui: false, hienTai: true },
    { id: "vn.queenyflow.xomtroai", trangThai: "Playing" },
    { id: "Chrome", tieuDe: "trùng" },
    { id: "x".repeat(513) },
    { id: "CocCoc", trangThai: "Rewinding" },
    null,
    "rác",
  ]);
  assert.equal(ds.length, 2);
  assert.equal(ds[0].tieuDe.length, 500);
  assert.equal(ds[0].ngheSi, "");
  assert.equal(ds[0].dung, false);
  assert.equal(ds[0].nguon.loai, "chrome");
  assert.equal(ds[1].trangThai, "Khac");
  assert.deepEqual(n.chuanHoaPhien("rác"), []);
  const a = n.chuanHoaAnh({ id: "Chrome", tieuDe: "Bài", ngheSi: "Ca sĩ", mime: "image/png", b64: "iVBORw0KGgo=" });
  assert.deepEqual(a, { id: "Chrome", khoa: "Bài|Ca sĩ", src: "data:image/png;base64,iVBORw0KGgo=" });
  assert.ok(ui.ANH_HOP_LE.test(a.src));
  assert.equal(n.chuanHoaAnh({ id: "Chrome", mime: "image/svg+xml", b64: "PHN2Zz4=" }), null);
  assert.equal(n.chuanHoaAnh({ id: "Chrome", mime: "image/png", b64: 'AAAA") ; background:url("http://x' }), null);
  assert.equal(n.chuanHoaAnh({ id: "Chrome", mime: "image/png", b64: "A".repeat(1024 * 1024 + 4) }), null);
  assert.equal(n.chuanHoaAnh({ id: "", mime: "image/png", b64: "AAAA" }), null);
  assert.ok(!ui.ANH_HOP_LE.test('data:image/png;base64,AA")'));
});

// ---------------------------------------------------------------- vòng đời với tiến trình giả
test("Các con số của thiết kế (các test dưới dùng hằng số này, nên ghim giá trị ở đây)", () => {
  assert.equal(H.BUILD_TOI_THIEU, 17763);
  assert.equal(H.GIOI_HAN_DONG, 4 * 1024 * 1024);
  assert.equal(H.HET_GIO_LENH_MS, 8000);
  assert.deepEqual(H.CHO_CHAY_LAI_MS, [2000, 10000, 60000]);
  assert.equal(H.CHO_THOAT_MS, 1500);
  assert.equal(H.AN_LAU_MS, 10 * 60_000);
  assert.equal(H.NHIP_FOCUS_MS, 1000);
  assert.equal(H.NHIP_NEN_MS, 3000);
  assert.equal(H.VONG_TAT_HET, 3);
  assert.equal(H.CHO_VONG_TAT_HET_MS, 500);
});

function conGia(pid = 4000) {
  const c = new EventEmitter();
  c.stdin = new PassThrough();
  c.stdout = new PassThrough();
  c.stderr = new PassThrough();
  c.pid = pid;
  c.exitCode = null;
  c.signalCode = null;
  c.daGhi = [];
  c.stdinDong = false;
  let dem = "";
  c.stdin.on("data", (b) => {
    dem += b;
    let i;
    while ((i = dem.indexOf("\n")) >= 0) {
      c.daGhi.push(JSON.parse(dem.slice(0, i)));
      dem = dem.slice(i + 1);
    }
  });
  c.stdin.on("finish", () => (c.stdinDong = true));
  c.ra = (s) => c.stdout.write(s);
  c.thoat = (ma = 0) => {
    c.exitCode = ma;
    c.emit("exit", ma, null);
    c.emit("close", ma, null);
  };
  c.kill = () => {
    c.daKill = true;
    return true;
  };
  c.lenh = () => c.daGhi.filter((x) => x.lenh).map((x) => x.lenh);
  return c;
}
function taoBo(them = {}) {
  const guiDi = [];
  const con = [];
  const bo = n.taoBoNhac({
    nenTang: "win32",
    release: "10.0.22631",
    thuMucWindows: "C:\\Windows",
    fileKichBan: "C:\\App\\resources\\nhac-windows.ps1",
    coFile: () => true,
    env: { SystemRoot: "C:\\Windows", PSModulePath: "C:\\Program Files\\PowerShell\\7\\Modules", Path: "C:\\x" },
    guiLen: (k, d) => guiDi.push([k, d]),
    spawn: (file, args, opt) => {
      const c = conGia(4000 + con.length);
      Object.assign(c, { file, args, opt });
      con.push(c);
      return c;
    },
    dungTienTrinh: (c) => (c.taskkill = (c.taskkill || 0) + 1),
    ...them,
  });
  const su = (kenh) => guiDi.filter(([k]) => k === kenh).map(([, d]) => d);
  return { bo, guiDi, con, cuoi: () => con.at(-1), su, tt: () => su("nhac:tinh-trang").at(-1) };
}
const SAN_SANG = '{"t":"san-sang","pid":4000,"ps":"5.1.22621.4391","build":22631,"anh":true}\r\n';

test("Windows cũ (build < 17763) / không phải Windows / thiếu file .ps1: không spawn, báo lý do", () => {
  const spawn = () => assert.fail("không được spawn");
  const cu = taoBo({ release: "10.0.17134", spawn });
  assert.deepEqual(cu.bo.batDau(), { hoTro: false, ly: "windows-cu" });
  assert.equal(cu.tt().tinhTrang, "khong-ho-tro");
  assert.equal(cu.tt().ma, "windows-cu");
  assert.deepEqual(cu.bo.batDau({ thuLai: true }), { hoTro: false, ly: "windows-cu" }); // thử lại vẫn không spawn
  assert.deepEqual(taoBo({ nenTang: "linux", spawn }).bo.batDau(), { hoTro: false, ly: "khong-phai-windows" });
  assert.deepEqual(taoBo({ coFile: () => false, spawn }).bo.batDau(), { hoTro: false, ly: "thieu-kich-ban" });
  assert.equal(taoBo({ release: "10.0.17763" }).bo.batDau().hoTro, true); // đúng 1809 thì được
});

test("Tiến trình giả: san-sang → trang-thai → lệnh → ket-qua; spawn đúng powershell.exe, -File, ẩn cửa sổ", async () => {
  const { bo, cuoi, su, tt } = taoBo();
  assert.deepEqual(bo.batDau(), { hoTro: true, ly: null });
  const c = cuoi();
  assert.equal(c.file, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.deepEqual(c.args, ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "C:\\App\\resources\\nhac-windows.ps1"]);
  assert.equal(c.opt.windowsHide, true);
  assert.equal(c.opt.cwd, "C:\\Windows");
  assert.equal(c.opt.shell, undefined);
  assert.equal(c.opt.env.PSModulePath, undefined);
  assert.equal(c.opt.env.Path, "C:\\x");
  assert.equal(tt().tinhTrang, "dang-mo");
  c.ra(`\uFEFF${SAN_SANG}PS rác không phải JSON\r\n`);
  c.ra('{"t":"trang-thai","phien":[{"id":"Chrome","tieuDe":"N\\u01a1i n\\u00e0y c\\u00f3 anh \\u2013 S\\u01a1n T\\u00f9ng M-TP \\ud83c\\udfb5","trangThai":"Playing","hienTai":true},{"id":"vn.queenyflow.xomtroai","trangThai":"Playing"}]}\r\n');
  await nhuongNhieu();
  assert.equal(tt().tinhTrang, "san-sang");
  const ds = su("nhac:trang-thai").at(-1).phien;
  assert.equal(ds.length, 1);
  assert.equal(ds[0].tieuDe, "Nơi này có anh – Sơn Tùng M-TP 🎵");
  assert.equal(ds[0].nguon.loai, "chrome");
  const p = bo.lenh({ lenh: "doi", phien: "Chrome" });
  await nhuong();
  const gui = c.daGhi.at(-1);
  assert.deepEqual(gui, { id: gui.id, lenh: "doi", phien: "Chrome" });
  c.ra(`{"t":"ket-qua","id":${gui.id},"ok":true,"loi":null}\n`);
  assert.deepEqual(await p, { ok: true, loi: null });
  // lệnh lạ không tới stdin
  const truoc = c.daGhi.length;
  assert.deepEqual(await bo.lenh({ lenh: "Remove-Item", phien: "Chrome" }), { ok: false, loi: "lenh-khong-hop-le" });
  assert.deepEqual(await bo.lenh({ lenh: "doi", phien: "y".repeat(600) }), { ok: false, loi: "lenh-khong-hop-le" });
  await nhuong();
  assert.equal(c.daGhi.length, truoc);
  // kết quả lỗi từ script
  const p2 = bo.lenh({ lenh: "tiep", phien: "Chrome" });
  await nhuong();
  c.ra(`{"t":"ket-qua","id":${c.daGhi.at(-1).id},"ok":false,"loi":"phien-tu-choi"}\n`);
  assert.deepEqual(await p2, { ok: false, loi: "phien-tu-choi" });
  // ảnh bìa
  c.ra('{"t":"anh","id":"Chrome","tieuDe":"B","ngheSi":"C","mime":"image/png","b64":"iVBORw0KGgo="}\n{"t":"anh","id":"Chrome","mime":"image/svg+xml","b64":"PHN2Zz4="}\n');
  await nhuongNhieu();
  assert.deepEqual(su("nhac:anh"), [{ id: "Chrome", khoa: "B|C", src: "data:image/png;base64,iVBORw0KGgo=" }]);
  // giao diện tải lại: batDau gửi lại trạng thái đang có, không spawn thêm
  const soTruoc = su("nhac:trang-thai").length;
  assert.deepEqual(bo.batDau(), { hoTro: true, ly: null });
  assert.equal(su("nhac:trang-thai").length, soTruoc + 1);
  assert.equal(su("nhac:anh").length, 2);
  bo.donDep();
});

test("Lệnh quá 8 giây → 'het-gio' (hẹn giờ giả)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, cuoi } = taoBo();
  bo.batDau();
  cuoi().ra(SAN_SANG);
  await nhuongNhieu();
  let kq = null;
  bo.lenh({ lenh: "tam-dung", phien: "Chrome" }).then((x) => (kq = x));
  await nhuong();
  t.mock.timers.tick(H.HET_GIO_LENH_MS - 1);
  await nhuongNhieu();
  assert.equal(kq, null);
  t.mock.timers.tick(1);
  await nhuongNhieu();
  assert.deepEqual(kq, { ok: false, loi: "het-gio" });
  // kết quả tới muộn: bỏ qua, không lỗi
  cuoi().ra(`{"t":"ket-qua","id":${cuoi().daGhi.at(-1).id},"ok":true}\n`);
  await nhuongNhieu();
  bo.donDep();
});

test("Lệnh đang chờ được trả khi tiến trình thoát; lệnh khi chưa chạy → 'chua-chay'", async () => {
  const { bo, cuoi } = taoBo();
  assert.deepEqual(await bo.lenh({ lenh: "doi", phien: "Chrome" }), { ok: false, loi: "chua-chay" });
  bo.batDau();
  const c = cuoi();
  c.ra(SAN_SANG);
  await nhuongNhieu();
  const p1 = bo.lenh({ lenh: "doi", phien: "Chrome" });
  const p2 = bo.lenh({ lenh: "tiep", phien: "CocCoc" });
  await nhuong();
  c.thoat(1);
  assert.deepEqual(await p1, { ok: false, loi: "tien-trinh-da-dung" });
  assert.deepEqual(await p2, { ok: false, loi: "tien-trinh-da-dung" });
  bo.donDep();
});

test("Sập liên tục: chạy lại sau 2 s / 10 s / 60 s rồi 'sap-lien-tuc' (kèm stderr); Thử lại thì chạy lại", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, tt, su } = taoBo();
  bo.batDau();
  assert.equal(con.length, 1);
  for (const [lan, cho] of H.CHO_CHAY_LAI_MS.entries()) {
    const c = cuoi();
    c.ra(SAN_SANG); // đã sẵn sàng rồi mới sập (chưa ổn định 60 s) vẫn tính
    c.ra('{"t":"trang-thai","phien":[{"id":"Chrome","tieuDe":"Bài","trangThai":"Playing"}]}\n');
    c.stderr.write(`Exception lan ${lan}\n`);
    await nhuongNhieu();
    assert.equal(su("nhac:trang-thai").at(-1).phien.length, 1);
    c.thoat(3221225477);
    assert.deepEqual({ ...tt() }, { tinhTrang: "cho-chay-lai", lan: lan + 1, sauMs: cho, lyDo: null });
    assert.equal(su("nhac:trang-thai").at(-1).phien.length, 0, "tiến trình chết: không giữ trạng thái cũ (nút bấm sẽ không chạy)");
    t.mock.timers.tick(cho - 1);
    assert.equal(con.length, lan + 1, `chưa chạy lại trước ${cho} ms`);
    t.mock.timers.tick(1);
    assert.equal(con.length, lan + 2, `chạy lại sau ${cho} ms`);
  }
  cuoi().stderr.write("Exception cuoi\n");
  await nhuongNhieu();
  cuoi().thoat(1);
  assert.equal(tt().tinhTrang, "loi");
  assert.equal(tt().ma, "sap-lien-tuc");
  assert.match(tt().chiTiet, /Exception cuoi/);
  t.mock.timers.tick(10 * 60_000);
  assert.equal(con.length, 4, "không chạy lại nữa");
  assert.deepEqual(bo.batDau(), { hoTro: true, ly: "sap-lien-tuc" });
  assert.equal(con.length, 4);
  assert.deepEqual(bo.batDau({ thuLai: true }), { hoTro: true, ly: null });
  assert.equal(con.length, 5);
  bo.donDep();
});

test("Chạy ổn 60 s thì quên các lần sập trước", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, tt } = taoBo();
  bo.batDau();
  cuoi().thoat(1);
  t.mock.timers.tick(2000);
  cuoi().thoat(1);
  t.mock.timers.tick(10000);
  assert.equal(con.length, 3);
  cuoi().ra(SAN_SANG);
  await nhuongNhieu();
  t.mock.timers.tick(H.ON_DINH_MS);
  cuoi().thoat(1);
  assert.equal(tt().sauMs, 2000);
  bo.donDep();
});

test("Dòng stdout dài hơn 4 MB bị bỏ, dòng sau vẫn đọc được", async () => {
  const { bo, cuoi, su } = taoBo();
  bo.batDau();
  const c = cuoi();
  c.ra(SAN_SANG);
  const dai = `{"t":"anh","id":"Chrome","mime":"image/png","b64":"${"A".repeat(H.GIOI_HAN_DONG + 10)}"}`;
  for (let i = 0; i < dai.length; i += 1024 * 1024) c.ra(dai.slice(i, i + 1024 * 1024));
  c.ra('\n{"t":"trang-thai","phien":[{"id":"CocCoc","trangThai":"Paused"}]}\n');
  await nhuongNhieu(8);
  assert.equal(su("nhac:anh").length, 0);
  assert.equal(su("nhac:trang-thai").at(-1).phien[0].id, "CocCoc");
  bo.donDep();
});

test("Cửa sổ ẩn → 'nghi'; hiện → 'nhip' + 'tiep-tuc'; đổi focus → nhịp 1 s / 3 s; ẩn quá 10 phút → dừng, hiện lại → chạy lại", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, su, tt } = taoBo();
  bo.batDau();
  const c = cuoi();
  c.ra(SAN_SANG);
  c.ra('{"t":"trang-thai","phien":[{"id":"Chrome","tieuDe":"Bài","trangThai":"Playing"}]}\n');
  await nhuongNhieu();
  bo.doiCuaSo({ an: false, focus: true }); // không đổi gì
  await nhuong();
  assert.deepEqual(c.lenh(), []);
  bo.doiCuaSo({ an: true, focus: false });
  bo.doiCuaSo({ an: true, focus: false }); // báo lặp (main gửi lại sau 300 ms): không gửi thêm
  await nhuong();
  assert.deepEqual(c.lenh(), ["nghi"]);
  bo.doiCuaSo({ an: false, focus: true });
  await nhuong();
  assert.deepEqual(c.daGhi.slice(1), [{ lenh: "nhip", ms: H.NHIP_FOCUS_MS }, { lenh: "tiep-tuc" }]);
  bo.doiCuaSo({ an: false, focus: false });
  await nhuong();
  assert.deepEqual(c.daGhi.at(-1), { lenh: "nhip", ms: H.NHIP_NEN_MS });
  // ẩn lâu
  bo.doiCuaSo({ an: true, focus: false });
  t.mock.timers.tick(H.AN_LAU_MS - 1);
  assert.equal(bo.dangChay(), true);
  t.mock.timers.tick(1);
  await nhuong();
  assert.equal(bo.dangChay(), false);
  assert.equal(c.daGhi.at(-1).lenh, "thoat");
  assert.equal(c.stdinDong, true);
  assert.equal(tt().tinhTrang, "da-dung");
  assert.deepEqual(su("nhac:trang-thai").at(-1), { phien: [] }); // quên tên bài
  c.thoat(0);
  t.mock.timers.tick(H.CHO_THOAT_MS);
  assert.equal(c.taskkill, undefined, "đã tự thoát: không taskkill");
  bo.doiCuaSo({ an: false, focus: true });
  assert.equal(con.length, 2, "hiện lại thì chạy lại");
  bo.donDep();
});

test("Dọn dẹp (thoát app): gửi 'thoat', đóng stdin, sau 1,5 s còn sống thì taskkill; không chạy lại; gọi lặp không sao", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, tt } = taoBo();
  bo.batDau();
  const c = cuoi();
  c.ra(SAN_SANG);
  await nhuongNhieu();
  bo.donDep();
  bo.donDep();
  await nhuong();
  assert.deepEqual(c.lenh(), ["thoat"]);
  assert.equal(c.stdinDong, true);
  assert.equal(tt().tinhTrang, "da-dung");
  t.mock.timers.tick(H.CHO_THOAT_MS - 1);
  assert.equal(c.taskkill, undefined);
  t.mock.timers.tick(1);
  assert.equal(c.taskkill, 1);
  bo.gietNgay(); // lúc tiến trình chính kết thúc: còn sống thì giết đồng bộ
  assert.equal(c.daKill, true);
  c.thoat(1);
  t.mock.timers.tick(5 * 60_000);
  assert.equal(con.length, 1);
  assert.deepEqual(bo.batDau(), { hoTro: false, ly: "dang-thoat" });
  assert.equal(con.length, 1);
});

test("Người dùng tắt (dung): dừng, quên trạng thái, không chạy lại; bật lại thì chạy", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, su } = taoBo();
  bo.batDau();
  cuoi().ra(SAN_SANG);
  cuoi().ra('{"t":"trang-thai","phien":[{"id":"Chrome","tieuDe":"Bí mật","trangThai":"Playing"}]}\n');
  await nhuongNhieu();
  bo.dung();
  assert.equal(cuoi().daGhi.at(-1).lenh, "thoat");
  assert.deepEqual(su("nhac:trang-thai").at(-1), { phien: [] });
  cuoi().thoat(0);
  t.mock.timers.tick(5 * 60_000);
  bo.doiCuaSo({ an: true });
  bo.doiCuaSo({ an: false });
  assert.equal(con.length, 1);
  assert.deepEqual(await bo.lenh({ lenh: "doi", phien: "Chrome" }), { ok: false, loi: "chua-chay" });
  bo.batDau();
  assert.equal(con.length, 2);
  bo.donDep();
});

test("'Tắt hết': tạm dừng → chờ 500 ms → làm lại tới khi không còn phiên phát, tối đa 3 vòng", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, cuoi } = taoBo();
  bo.batDau();
  const c = cuoi();
  c.ra(SAN_SANG);
  await nhuongNhieu();
  const traLoi = (soDung) => c.ra(`{"t":"ket-qua","id":${c.daGhi.at(-1).id},"ok":true,"loi":null,"soDung":${soDung}}\n`);
  const chay = async (dsSoDung) => {
    let kq = null;
    bo.lenh({ lenh: "tam-dung-het", chiId: ["Chrome", "CocCoc"] }).then((x) => (kq = x));
    for (const [i, so] of dsSoDung.entries()) {
      await nhuongNhieu();
      assert.deepEqual(c.daGhi.at(-1), { id: c.daGhi.at(-1).id, lenh: "tam-dung-het", chiId: ["Chrome", "CocCoc"] }, `vòng ${i + 1}`);
      const truoc = c.daGhi.length;
      traLoi(so);
      await nhuongNhieu();
      if (kq) break;
      t.mock.timers.tick(H.CHO_VONG_TAT_HET_MS - 1);
      await nhuongNhieu();
      assert.equal(c.daGhi.length, truoc, "chờ đủ 500 ms mới quét lại");
      t.mock.timers.tick(1);
    }
    await nhuongNhieu();
    return kq;
  };
  // Chrome + Cốc Cốc dừng ở vòng 1, tab khác của Chrome nổi lên → vòng 2 dừng nốt, vòng 3 không còn gì
  const truoc = c.daGhi.length;
  assert.deepEqual(await chay([2, 1, 0]), { ok: true, loi: null, soDung: 3, vong: 3 });
  assert.equal(c.daGhi.length - truoc, 3);
  // không có gì đang phát: một vòng là xong
  const truoc2 = c.daGhi.length;
  assert.deepEqual(await chay([0]), { ok: true, loi: null, soDung: 0, vong: 1 });
  assert.equal(c.daGhi.length - truoc2, 1);
  // vẫn còn phát sau 3 vòng: dừng ở vòng 3, không lặp mãi
  const truoc3 = c.daGhi.length;
  assert.deepEqual(await chay([1, 1, 1]), { ok: true, loi: null, soDung: 3, vong: 3 });
  assert.equal(c.daGhi.length - truoc3, 3);
  t.mock.timers.tick(5000);
  await nhuongNhieu();
  assert.equal(c.daGhi.length - truoc3, 3);
  bo.donDep();
});

test("Script báo không hỗ trợ (ngôn ngữ hạn chế…) / Group Policy chặn script / không có powershell.exe: không chạy lại, không lách", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // dòng khong-ho-tro của script (Constrained Language): báo đúng mã rồi thôi
  const a = taoBo();
  a.bo.batDau();
  a.cuoi().ra('{"t":"khong-ho-tro","ma":"ngon-ngu-han-che","chiTiet":"ConstrainedLanguage"}\n');
  await nhuongNhieu();
  a.cuoi().thoat(2);
  assert.deepEqual({ ...a.tt() }, { tinhTrang: "khong-ho-tro", ma: "ngon-ngu-han-che", chiTiet: "ConstrainedLanguage" });
  t.mock.timers.tick(10 * 60_000);
  assert.equal(a.con.length, 1);
  assert.deepEqual(a.bo.batDau(), { hoTro: false, ly: "ngon-ngu-han-che" });
  // Group Policy AllSigned/Restricted: script không nạp, chỉ có stderr (OEM, có thể đã dịch, mã lỗi vẫn là ASCII)
  const b = taoBo();
  b.bo.batDau();
  b.cuoi().stderr.write("File C:\\App\\resources\\nhac-windows.ps1 cannot be loaded because running scripts is disabled on this system.\r\n    + CategoryInfo          : SecurityError: (:) [], PSSecurityException\r\n    + FullyQualifiedErrorId : UnauthorizedAccess\r\n");
  await nhuongNhieu();
  b.cuoi().thoat(1);
  assert.equal(b.tt().ma, "chinh-sach-chan");
  t.mock.timers.tick(10 * 60_000);
  assert.equal(b.con.length, 1);
  // không có powershell.exe: spawn báo ENOENT
  const c = taoBo({
    spawn: () => {
      const x = conGia();
      x.pid = undefined;
      setImmediate(() => {
        x.emit("error", Object.assign(new Error("spawn powershell.exe ENOENT"), { code: "ENOENT", syscall: "spawn C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" }));
        x.emit("close", -2, null);
      });
      return x;
    },
  });
  c.bo.batDau();
  await nhuongNhieu();
  assert.equal(c.tt().tinhTrang, "khong-ho-tro");
  assert.equal(c.tt().ma, "ENOENT");
  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual(c.bo.batDau(), { hoTro: false, ly: "ENOENT" });
});

test("Dịch vụ media không trả lời: thử lại thưa (3 phút), tối đa 5 lần", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, tt } = taoBo();
  bo.batDau();
  for (let lan = 1; lan <= 6; lan++) {
    cuoi().ra('{"t":"khong-ho-tro","ma":"dich-vu-khong-tra-loi","chiTiet":"het-gio"}\n');
    await nhuongNhieu();
    cuoi().thoat(4);
    assert.equal(tt().ma, "dich-vu-khong-tra-loi");
    t.mock.timers.tick(H.THU_LAI_DICH_VU_MS);
    assert.equal(con.length, Math.min(lan + 1, 6), `lần ${lan}`);
  }
  bo.donDep();
});

test("Canh treo: im lặng quá 25 s sau khi sẵn sàng, hoặc 30 s chưa sẵn sàng → giết và chạy lại; lúc nghỉ thì không canh", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bo, con, cuoi, tt } = taoBo();
  bo.batDau();
  t.mock.timers.tick(H.CHO_SAN_SANG_MS - 1);
  assert.equal(cuoi().taskkill, undefined);
  t.mock.timers.tick(1);
  assert.equal(cuoi().taskkill, 1);
  cuoi().thoat(1);
  assert.equal(tt().lyDo, "khong-san-sang");
  t.mock.timers.tick(2000);
  assert.equal(con.length, 2);
  const c = cuoi();
  c.ra(SAN_SANG);
  await nhuongNhieu();
  t.mock.timers.tick(H.IM_LANG_TOI_DA_MS - 5000);
  c.ra('{"t":"song"}\n'); // còn sống: hẹn lại
  await nhuongNhieu();
  t.mock.timers.tick(H.IM_LANG_TOI_DA_MS - 1);
  assert.equal(c.taskkill, undefined);
  bo.doiCuaSo({ an: true }); // nghỉ: script không gửi gì là bình thường
  t.mock.timers.tick(5 * H.IM_LANG_TOI_DA_MS);
  assert.equal(c.taskkill, undefined);
  bo.doiCuaSo({ an: false });
  t.mock.timers.tick(H.IM_LANG_TOI_DA_MS);
  assert.equal(c.taskkill, 1);
  c.thoat(1);
  assert.equal(tt().lyDo, "treo");
  bo.donDep();
});

test("Cửa sổ đang ẩn lúc batDau (mở cùng Windows): chưa spawn, hiện lên mới chạy; spawn lúc không focus thì nhịp 3 s", async () => {
  const { bo, con, cuoi } = taoBo({ cuaSo: { an: true, focus: false } });
  assert.deepEqual(bo.batDau(), { hoTro: true, ly: null });
  assert.equal(con.length, 0);
  bo.doiCuaSo({ an: false, focus: false });
  assert.equal(con.length, 1);
  await nhuong();
  assert.deepEqual(cuoi().daGhi, [{ lenh: "nhip", ms: H.NHIP_NEN_MS }]);
  bo.donDep();
});

test("dangKy: IPC kiểm người gửi; không phải Windows → không spawn; cầu giả chỉ khi chưa đóng gói", async () => {
  const lam = ({ isPackaged = false, nenTang = "linux", env = {} } = {}) => {
    const xuLy = new Map();
    const sender = {};
    const suKienApp = {};
    const pm = new EventEmitter();
    const ngCanh = {
      app: { isPackaged, on: (ten, f) => (suKienApp[ten] = f), whenReady: () => Promise.resolve() },
      ipcMain: { handle: (k, f) => xuLy.set(k, f) },
      layCuaSo: () => null,
      nguoiGuiHopLe: (e) => e?.sender === sender,
      guiLen: () => {},
      docDuLieu: () => ({}),
      thuMucApp: () => os.tmpdir(),
      khiDonDep: new Set(),
      khiDoiCuaSo: new Set(),
    };
    const spawn = [];
    n.dangKy(ngCanh, {
      nenTang,
      env,
      powerMonitor: pm,
      boNhac: {
        spawn: (lenh, thamSo, tuyChon) => {
          const con = conGia();
          spawn.push({ lenh, thamSo, tuyChon, con });
          return con;
        },
      },
    });
    return { xuLy, sender, spawn, ngCanh, suKienApp, pm };
  };
  const a = lam();
  assert.deepEqual([...a.xuLy.keys()].sort(), ["nhac:bat-dau", "nhac:dung", "nhac:lenh"]);
  assert.equal(a.ngCanh.khiDonDep.size, 1);
  assert.equal(a.ngCanh.khiDoiCuaSo.size, 1);
  assert.deepEqual(await a.xuLy.get("nhac:bat-dau")({ sender: {} }), { hoTro: false, ly: "nguoi-gui-la" });
  assert.deepEqual(await a.xuLy.get("nhac:lenh")({ sender: {} }, { lenh: "doi", phien: "Chrome" }), { ok: false, loi: "nguoi-gui-la" });
  assert.equal(await a.xuLy.get("nhac:dung")({}), false);
  assert.deepEqual(await a.xuLy.get("nhac:bat-dau")({ sender: a.sender }), { hoTro: false, ly: "khong-phai-windows" });
  assert.deepEqual(await a.xuLy.get("nhac:lenh")({ sender: a.sender }, { lenh: "doi", phien: "Chrome" }), { ok: false, loi: "chua-chay" });
  assert.equal(a.spawn.length, 0);
  // bản đã đóng gói: biến XTA_NHAC_GIA bị bỏ qua
  const b = lam({ isPackaged: true, env: { XTA_NHAC_GIA: "1" } });
  assert.deepEqual(await b.xuLy.get("nhac:bat-dau")({ sender: b.sender }), { hoTro: false, ly: "khong-phai-windows" });
  assert.equal(b.spawn.length, 0);
  // chạy dev + XTA_NHAC_GIA: chạy test/gia/nhac-gia.js bằng chính Electron ở chế độ Node
  const c = lam({ env: { XTA_NHAC_GIA: "1", PATH: "/usr/bin" } });
  assert.deepEqual(await c.xuLy.get("nhac:bat-dau")({ sender: c.sender }), { hoTro: true, ly: null });
  assert.equal(c.spawn.length, 1);
  assert.equal(c.spawn[0].lenh, process.execPath);
  assert.deepEqual(c.spawn[0].thamSo, [path.join(GOC, "test", "gia", "nhac-gia.js")]);
  assert.equal(c.spawn[0].tuyChon.env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(c.spawn[0].tuyChon.windowsHide, true);
  // máy thức dậy sau khi ngủ (powerMonitor "resume"): script lấy lại manager
  await nhuong();
  c.pm.emit("resume");
  await nhuong();
  assert.deepEqual(c.spawn[0].con.daGhi.at(-1), { lenh: "dat-lai" });
  // tiến trình chính sắp kết thúc ("quit"): cái còn sống bị giết ngay, không chờ hẹn giờ
  for (const f of c.ngCanh.khiDonDep) f();
  assert.equal(c.spawn[0].con.daKill, undefined);
  c.suKienApp.quit();
  assert.equal(c.spawn[0].con.daKill, true);
});

test("Cầu giả thật (test/gia/nhac-gia.js) qua dangKy: tên có dấu + emoji, ảnh bìa, lệnh, nghỉ / tiếp tục, thoát không mồ côi", async () => {
  const log = path.join(os.tmpdir(), `nhac-gia-test-${process.pid}-${Date.now()}.log`);
  const xuLy = new Map();
  const guiDi = [];
  const sender = {};
  const ngCanh = {
    app: { isPackaged: false, on() {}, whenReady: () => Promise.resolve() },
    ipcMain: { handle: (k, f) => xuLy.set(k, f) },
    layCuaSo: () => null,
    nguoiGuiHopLe: (e) => e?.sender === sender,
    guiLen: (k, d) => guiDi.push([k, d]),
    docDuLieu: () => ({}),
    thuMucApp: () => os.tmpdir(),
    khiDonDep: new Set(),
    khiDoiCuaSo: new Set(),
  };
  n.dangKy(ngCanh, { nenTang: "linux", env: { ...process.env, XTA_NHAC_GIA: "1", XTA_NHAC_GIA_LOG: log }, powerMonitor: new EventEmitter() });
  const e = { sender };
  const su = (k) => guiDi.filter(([x]) => x === k).map(([, d]) => d);
  const docLog = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((x) => JSON.parse(x)) : []);
  try {
    assert.deepEqual(await xuLy.get("nhac:bat-dau")(e), { hoTro: true, ly: null });
    await choDen(() => su("nhac:trang-thai").some((d) => d.phien.length));
    const ds = su("nhac:trang-thai").at(-1).phien;
    const chrome = ds.find((p) => p.id === "Chrome");
    assert.equal(chrome.tieuDe, "Nơi này có anh – Sơn Tùng M-TP 🎵");
    assert.equal(chrome.trangThai, "Playing");
    assert.equal(chrome.nguon.loai, "chrome");
    assert.equal(ds.find((p) => p.id === "browser.exe").nguon.chacChan, false);
    assert.ok(!ds.some((p) => p.id === "vn.queenyflow.xomtroai"), "phiên của chính app bị bỏ");
    await choDen(() => su("nhac:anh").length > 0);
    assert.match(su("nhac:anh")[0].src, /^data:image\/png;base64,iVBORw0KGgo/);
    assert.deepEqual(await xuLy.get("nhac:lenh")(e, { lenh: "doi", phien: "Chrome" }), { ok: true, loi: null });
    await choDen(() => su("nhac:trang-thai").at(-1).phien.find((p) => p.id === "Chrome").trangThai === "Paused");
    assert.deepEqual(await xuLy.get("nhac:lenh")(e, { lenh: "Remove-Item", phien: "Chrome" }), { ok: false, loi: "lenh-khong-hop-le" });
    await xuLy.get("nhac:lenh")(e, { lenh: "phat", phien: "Chrome" });
    await xuLy.get("nhac:lenh")(e, { lenh: "phat", phien: "CocCoc" });
    const kq = await xuLy.get("nhac:lenh")(e, { lenh: "tam-dung-het", chiId: ["Chrome", "CocCoc"] });
    assert.equal(kq.ok, true);
    assert.equal(kq.soDung, 2);
    for (const f of ngCanh.khiDoiCuaSo) f({ an: true, focus: false });
    for (const f of ngCanh.khiDoiCuaSo) f({ an: false, focus: true });
    await choDen(() => docLog().some((x) => x.lenh === "tiep-tuc"));
    const pid = docLog()[0].batDau;
    assert.ok(pid > 0);
    for (const f of ngCanh.khiDonDep) f();
    await choDen(() => docLog().some((x) => x.lenh === "thoat"));
    await choDen(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    });
    const lenh = docLog()
      .filter((x) => x.lenh)
      .map((x) => x.lenh);
    assert.deepEqual(lenh.slice(lenh.indexOf("nghi")), ["nghi", "nhip", "tiep-tuc", "thoat"]);
    assert.ok(!lenh.includes("Remove-Item"));
  } finally {
    for (const f of ngCanh.khiDonDep) f();
    fs.rmSync(log, { force: true });
  }
});

// ---------------------------------------------------------------- phần thuần của giao diện (renderer/nhac-ui.js)
test("Giao diện: chọn phiên để hiện, nguồn được phép, ghim, 'Tắt hết' khi ≥ 2 nguồn đang phát", () => {
  const cd = ui.chuanHoaCaiDat(null);
  const p = (id, trangThai, them = {}) => ({ id, trangThai, tieuDe: id, nguon: n.phanLoaiNguon(id), ...them });
  const ds = [p("MSEdge", "Playing", { hienTai: true }), p("CocCoc", "Paused"), p("Chrome", "Playing"), p("Spotify.exe", "Playing")];
  // Edge / Spotify không được phép theo mặc định: chỉ Chrome / Cốc Cốc
  assert.equal(ui.chonPhien(ds, cd, new Map()).id, "Chrome");
  assert.equal(ui.demDangPhat(ds, cd), 1);
  // Playing + hiện tại thắng phiên vừa đổi
  const ds2 = [p("CocCoc", "Paused"), p("Chrome", "Playing", { hienTai: true })];
  assert.equal(ui.chonPhien(ds2, cd, new Map([["CocCoc", 9], ["Chrome", 1]])).id, "Chrome");
  // không có phiên Playing + hiện tại: phiên đổi trạng thái gần nhất (vd. vừa bấm tạm dừng)
  const ds3 = [p("Chrome", "Paused"), p("CocCoc", "Playing")];
  assert.equal(ui.chonPhien(ds3, cd, new Map([["Chrome", 9], ["CocCoc", 1]])).id, "Chrome");
  assert.equal(ui.chonPhien(ds3, cd, new Map()).id, "CocCoc"); // ngang nhau: phiên đang phát
  assert.equal(ui.chonPhien([p("MSEdge", "Playing")], cd, new Map()), null);
  assert.equal(ui.chonPhien(null, cd), null);
  // ghim: phiên lạ thành Cốc Cốc → được phép
  const la = p("CocCocBrowser.Unknown!App", "Playing", { nguon: { loai: "khac", ten: "App" } });
  assert.equal(ui.chonPhien([la], cd, new Map()), null);
  const cdGhim = { ...cd, ghim: { "CocCocBrowser.Unknown!App": "coccoc" } };
  assert.equal(ui.chonPhien([la], cdGhim, new Map()).id, la.id);
  assert.equal(ui.tenNguon(la, cdGhim), "Cốc Cốc");
  assert.equal(ui.tenNguon(la, cd), "App");
  assert.equal(ui.tenNguon(p("browser.exe", "Paused"), cd), "Cốc Cốc (?)");
  assert.equal(ui.tenNguon(p("Chrome.UB6YLLMCCD7QRVBAMBDDC3V7VM", "Paused"), cd), "Chrome");
  assert.equal(ui.tenNguon(p("MSEdge", "Paused"), cd), "Edge");
  // phiên của chính app không bao giờ được phép, kể cả khi bật "khác"
  assert.equal(ui.duocPhep(p("vn.queenyflow.xomtroai", "Playing"), { ...cd, nguon: { ...cd.nguon, khac: true } }), false);
  // ghim không lẫn với thuộc tính của Object.prototype
  assert.equal(ui.loaiCua(p("toString", "Playing", { nguon: { loai: "khac" } }), cd), "khac");
  // bật Edge
  assert.equal(ui.demDangPhat(ds, { ...cd, nguon: { ...cd.nguon, edge: true } }), 2);
  assert.equal(ui.chonPhien(ds, { ...cd, nguon: { ...cd.nguon, edge: true } }, new Map()).id, "MSEdge");
});

test("Giao diện: dòng tình trạng dịch mã lỗi sang tiếng Việt, có Thử lại khi sập liên tục / dịch vụ không trả lời", () => {
  const tt = (tinhTrang, them = {}) => ui.chuTinhTrang({ bat: true, tinhTrang, ...them });
  assert.equal(ui.chuTinhTrang({ bat: false }).loai, "tat");
  const loi = (ma) => tt({ tinhTrang: "khong-ho-tro", ma });
  assert.equal(loi("windows-cu").chu, "Cần Windows 10 bản 1809 trở lên");
  assert.equal(loi("ENOENT").chu, "Không tìm thấy Windows PowerShell");
  assert.equal(loi("ngon-ngu-han-che").chu, "Chính sách quản trị đặt PowerShell ở chế độ hạn chế — tính năng nhạc tắt");
  assert.equal(loi("dich-vu-khong-tra-loi").chu, "Dịch vụ phát media của Windows không trả lời, thử lại sau");
  assert.equal(loi("dich-vu-khong-tra-loi").thuLai, true);
  for (const ma of ["khong-co-api", "powershell-core", "chinh-sach-chan", "thieu-kich-ban"]) {
    assert.ok(loi(ma).chu && !loi(ma).chu.includes(ma), ma);
    assert.equal(loi(ma).thuLai, false, ma);
  }
  assert.equal(loi("ma-la").chu, "Không dùng được (ma-la)");
  const sap = tt({ tinhTrang: "loi", ma: "sap-lien-tuc" });
  assert.equal(sap.loai, "loi");
  assert.equal(sap.thuLai, true);
  assert.equal(ui.chuTinhTrang({ bat: true, batDau: { hoTro: false, ly: "khong-phai-windows" } }).chu, "Chỉ có trên Windows 10 bản 1809 trở lên");
  assert.equal(tt({ tinhTrang: "san-sang" }, { soPhien: 3, soHopLe: 2 }).chu, "Đang chạy · 2 phiên từ nguồn đã chọn");
  assert.equal(tt({ tinhTrang: "san-sang" }, { soPhien: 1, soHopLe: 0 }).loai, "tot");
  assert.equal(tt({ tinhTrang: "dang-mo" }).loai, "cho");
  assert.equal(tt({ tinhTrang: "cho-chay-lai" }).loai, "cho");
});

// ---------------------------------------------------------------- kiểm tĩnh, riêng tư, đóng gói
test("nhac-windows.ps1: chỉ ASCII, không chạy chuỗi lệnh động / tải mạng / mở tiến trình, kiểm Constrained Language trước khi gọi .NET", () => {
  const buf = fs.readFileSync(path.join(GOC, "nhac-windows.ps1"));
  assert.ok(
    buf.every((b) => b < 0x80),
    "nhac-windows.ps1 phải thuần ASCII (Windows PowerShell 5.1 đọc file không BOM theo bảng mã ANSI)",
  );
  assert.notEqual(buf[0], 0xef, "không BOM");
  const s = buf.toString("ascii");
  const ma = s
    .split("\n")
    .map((d) => d.replace(/(^|\s)#.*$/, ""))
    .join("\n"); // bỏ chú thích: chỉ xét mã
  for (const cam of [/Invoke-Expression/i, /\biex\b/i, /EncodedCommand/i, /DownloadString/i, /DownloadFile/i, /Start-Process/i, /Invoke-WebRequest/i, /Invoke-RestMethod/i, /Net\.WebClient/i, /Set-ExecutionPolicy/i, /TypeDefinition/i, /\[ScriptBlock\]::Create/i, /Invoke-Command/i])
    assert.ok(!cam.test(s), `không được có ${cam}`);
  // Constrained Language: kiểm và báo trước mọi lời gọi .NET (New-Object / [Console]…)
  const viTriCheDo = s.indexOf("LanguageMode");
  assert.ok(viTriCheDo > 0 && viTriCheDo < s.indexOf("New-Object") && viTriCheDo < s.indexOf("[Console]"));
  // giao thức hai bên khớp nhau: mọi lệnh Node cho phép đều có trong script, cùng các lệnh điều khiển
  for (const lenh of ["phat", "tam-dung", "doi", "tiep", "lui", "tam-dung-het", "nghi", "tiep-tuc", "nhip", "dat-lai", "thoat"]) assert.ok(s.includes(`'${lenh}'`), lenh);
  for (const t of ["san-sang", "trang-thai", "anh", "ket-qua", "loi", "song", "khong-ho-tro"]) assert.ok(s.includes(`t = '${t}'`) || s.includes(`"t":"${t}"`), t);
  assert.match(s, /\[\^\\x20-\\x7E\]/, "stdout chỉ ASCII: đổi mọi ký tự ngoài 0x20–0x7E thành \\uXXXX");
  assert.match(ma, /OpenStandardInput/);
  assert.ok(!/\[Console\]::In\b/.test(ma), "không đọc stdin bằng [Console]::In (đồng bộ)");
  assert.ok(!/Register-ObjectEvent/i.test(ma), "PowerShell không đăng ký được sự kiện WinRT: phải quét");
  // mọi lần chờ WinRT đều có hạn giờ
  assert.ok(!/\.Wait\(\s*-1\s*\)/.test(ma));
  assert.ok(!/\.GetAwaiter\(\)/.test(ma));
  assert.ok(!/\.Result\b/.test(ma.replace(/\$task\.Result/g, "").replace(/\$cho\.Result/g, "")), "chỉ đọc .Result sau Wait có hạn");
  assert.match(ma, /if \(-not \$task\.Wait\(\$ms\)\) \{ throw/);
});

test("Riêng tư: mô-đun nhạc không log, không ghi đĩa, không lưu trình duyệt, không đưa tên bài ra PCA", () => {
  const main = fs.readFileSync(path.join(GOC, "nhac-windows.js"), "utf8");
  const ren = fs.readFileSync(path.join(GOC, "renderer", "nhac-ui.js"), "utf8");
  for (const [ten, s] of [
    ["nhac-windows.js", main],
    ["renderer/nhac-ui.js", ren],
  ]) {
    for (const cam of [/console\./, /localStorage/, /sessionStorage/, /indexedDB/, /writeFile/, /appendFile/, /createWriteStream/]) assert.ok(!cam.test(s), `${ten}: ${cam}`);
  }
  // giao diện chỉ móc vào các móc có sẵn của PCA, không gán thêm gì (tên bài nằm trong closure)
  assert.deepEqual(ren.match(/PCA\.[\w$]+\s*=(?!=)/g), null);
  // không <img>: ảnh bìa là background-image của div
  assert.ok(!/<img/i.test(ren));
  assert.ok(!/createElement\(\s*["']img["']\s*\)/i.test(ren));
});

test("Đóng gói: mọi require('./…') của main.js nằm trong build.files, nhac-windows.ps1 ở extraResources, cầu giả không đóng gói", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(GOC, "package.json"), "utf8"));
  const files = pkg.build.files;
  const coTrongFiles = (f) =>
    files.some((m) => {
      if (m === f) return true;
      if (m.endsWith("/**")) return f.startsWith(m.slice(0, -2));
      if (m.endsWith("/**/*.js")) return f.startsWith(m.slice(0, -7)) && f.endsWith(".js");
      return false;
    });
  for (const file of ["main.js", "nhac-windows.js"]) {
    const s = fs.readFileSync(path.join(GOC, file), "utf8");
    for (const [, r] of s.matchAll(/require\(\s*"\.\/([^"]+)"\s*\)/g)) {
      const f = r.endsWith(".js") ? r : `${r}.js`;
      assert.ok(fs.existsSync(path.join(GOC, f)), f);
      assert.ok(coTrongFiles(f), `${file} cần ${f}: phải có trong build.files`);
    }
  }
  assert.ok(files.includes("nhac-windows.js"));
  assert.deepEqual(
    pkg.build.extraResources.filter((x) => x.from === "nhac-windows.ps1"),
    [{ from: "nhac-windows.ps1", to: "nhac-windows.ps1" }],
  );
  assert.ok(fs.existsSync(path.join(GOC, "nhac-windows.ps1")));
  assert.ok(!files.some((m) => m.startsWith("test")), "test/ (cả cầu giả) không được đóng gói");
  const html = fs.readFileSync(path.join(GOC, "renderer", "index.html"), "utf8");
  assert.match(html, /<script src="nhac-ui\.js"><\/script>/);
  assert.match(html, /href="nhac\.css"/);
  assert.match(html, /id="khe-nhac" class="khe"><\/div>/);
  const preload = fs.readFileSync(path.join(GOC, "preload.js"), "utf8");
  for (const k of ["nhac:bat-dau", "nhac:lenh", "nhac:dung", "nhac:trang-thai", "nhac:anh", "nhac:tinh-trang"]) assert.ok(preload.includes(`"${k}"`), k);
});
