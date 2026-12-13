// Kiểm thử hộp "Kết nối AI" (renderer/hop-thoai.js + core.js chạy trong vm với DOM giả, không cần Electron): dòng trạng
// thái của thẻ AI, nút "Chọn file…", chấm trạng thái ở thanh bên — nhất là khi lần kiểm tra CŨ trả kết quả sau lần MỚI.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const cli = require("../cli");

const RENDERER = path.join(__dirname, "..", "renderer");
const cho = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// Phần tử giả: querySelector(s) luôn trả cùng một phần tử con cho cùng bộ chọn (đủ cho cách hop-thoai.js dựng thẻ AI
// bằng innerHTML rồi lấy từng ô theo lớp); addEventListener ghi lại để bấm thử.
class PhanTu {
  constructor(tag = "div") {
    this.tagName = String(tag).toUpperCase();
    this.className = "";
    this.hidden = false;
    this.textContent = "";
    this.title = "";
    this.value = "";
    this.placeholder = "";
    this.disabled = false;
    this.style = {};
    this.dataset = {};
    this.con = [];
    this.theoBoChon = new Map();
    this.nghe = {};
    this.thuocTinh = {};
    this.isConnected = true;
    this.html = "";
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  set innerHTML(v) {
    this.html = String(v);
    this.theoBoChon.clear();
  }
  get innerHTML() {
    return this.html;
  }
  get firstChild() {
    return this.html || this.con.length ? {} : null;
  }
  querySelector(s) {
    if (!this.theoBoChon.has(s)) this.theoBoChon.set(s, new PhanTu());
    return this.theoBoChon.get(s);
  }
  querySelectorAll() {
    return [];
  }
  addEventListener(ten, fn) {
    (this.nghe[ten] ||= []).push(fn);
  }
  removeEventListener() {}
  appendChild(c) {
    this.con.push(c);
    return c;
  }
  remove() {
    this.isConnected = false;
  }
  setAttribute(k, v) {
    this.thuocTinh[k] = String(v);
  }
  getAttribute(k) {
    return this.thuocTinh[k] ?? null;
  }
  focus() {}
  scrollIntoView() {}
  async kichHoat(ten, e = {}) {
    for (const f of this.nghe[ten] || []) await f({ target: this, ...e });
  }
}

// Nạp core.js + hop-thoai.js, mở hộp Kết nối AI. window.api.kiemTra trả lời khi test gọi traLoi(...).
// khongEngineDeepseek: bỏ mô tả engine "deepseek" (cli.js chưa có / bản cũ) — thẻ DeepSeek phải tự dùng mặc định.
function moHop({ nenTang = "win32", claude = {}, gemini = {}, deepseek = {}, themApi = {}, khongEngineDeepseek = false, xacNhan = () => true } = {}) {
  const taiLieu = new PhanTu("html");
  taiLieu.body = new PhanTu("body");
  taiLieu.documentElement = new PhanTu("html");
  taiLieu.createElement = (t) => new PhanTu(t);
  taiLieu.getElementById = () => null;
  const dangCho = []; // { id, traLoi } các lần kiemTra chưa trả lời, theo thứ tự gọi
  const chonFile = []; // kết quả lần lượt cho nút "Chọn file…"
  const api = {
    nenTang,
    kiemTra: (id) => new Promise((traLoi) => dangCho.push({ id, traLoi })),
    kiemTraMayTinh: async () => ({ npx: true, uvx: true }),
    luuDuLieu: async () => true,
    chonLenh: async () => chonFile.shift() ?? null,
    chayNgam: { doc: async () => ({}), dat: async () => ({}) },
    ...themApi,
  };
  // Sự kiện của cửa sổ (focus…): ghi lại để kiểm thử bấm thử; { once: true } thì gỡ sau lần đầu.
  const ngheCuaSo = {};
  const win = {
    api,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(ten, fn, tc) {
      (ngheCuaSo[ten] ||= []).push({ fn, once: !!tc?.once });
    },
    innerWidth: 1200,
    innerHeight: 800,
  };
  const kichHoatCuaSo = async (ten) => {
    const ds = ngheCuaSo[ten] || [];
    ngheCuaSo[ten] = ds.filter((x) => !x.once);
    for (const x of ds) await x.fn({ type: ten });
  };
  const ngu = { window: win, document: taiLieu, console, setTimeout, clearTimeout, confirm: (...a) => xacNhan(...a) };
  win.document = taiLieu;
  vm.createContext(ngu);
  for (const f of ["giao-dien-chuan.js", "core.js", "bieu-tuong.js", "chon-model.js", "hop-thoai.js"]) vm.runInContext(fs.readFileSync(path.join(RENDERER, f), "utf8"), ngu, { filename: f });
  const PCA = win.PCA;
  PCA.TEN_EFFORT = {};
  PCA.GHI_ULTRACODE = "";
  PCA.engine = cli.moTaEngine();
  if (khongEngineDeepseek) delete PCA.engine.deepseek;
  PCA.duLieu = {
    phong: [],
    caiDat: {
      tenNguoiDung: "An",
      aiMacDinh: "claude",
      soLuotTuDongToiDa: 4,
      ai: {
        claude: { batDau: true, engine: "claude", lenh: "", model: "", effort: "", thamSoThem: [], ...claude },
        gemini: { batDau: false, engine: "agy", lenh: "", model: "", effort: "", thamSoThem: [], ...gemini },
        gpt: { batDau: false, engine: "codex", lenh: "", model: "", effort: "", thamSoThem: [] },
        deepseek: { batDau: false, engine: "deepseek", lenh: "", model: "", effort: "", thamSoThem: [], ...deepseek },
      },
    },
  };
  let noiDung = null;
  PCA.moHop = (o) => {
    noiDung = o.noiDung;
    return { dong() {} };
  };
  PCA.moHopKetNoi();
  // Con đầu tiên là hàng "Cập nhật tất cả"; các thẻ AI theo thứ tự DS_AI (claude, gemini, gpt, deepseek).
  const dsThe = noiDung.con.filter((x) => /(^| )the-ai( |$)/.test(x.className));
  const the = dsThe[0]; // thẻ Claude
  const traLoi = (so, kq) => dangCho.filter((x) => x.id === "claude")[so].traLoi(kq);
  const doc = () => {
    const tt = the.querySelector(".trang-thai");
    return { chu: tt.textContent, lop: tt.className, title: tt.title, anNut: the.querySelector(".chon-file").hidden, cham: taiLieu.querySelector("#cham-tong").className, trangThaiAi: PCA.trangThaiAi.claude };
  };
  const dau = noiDung.con[0];
  return { PCA, the, dsThe, dau, dangCho, traLoi, doc, chonFile, kichHoatCuaSo, soNghe: (ten) => (ngheCuaSo[ten] || []).length, soLanKiemTra: () => dangCho.filter((x) => x.id === "claude").length };
}

const TOT = { daCai: true, phienBan: "2.1.401 (Claude Code)", duongDan: "D:\\cc moi\\claude.exe", ngoaiPath: true, khongThay: false, loi: "" };
const HET_GIO = { daCai: false, phienBan: "", duongDan: "D:\\cc cu\\claude.exe", ngoaiPath: true, khongThay: false, loi: "Lệnh không trả lời sau 20 giây." };

test("Kết nối AI: lần kiểm tra cũ (file treo, hết giờ sau 20 giây) trả lời SAU lần mới không đè kết quả mới", async () => {
  const h = moHop({ claude: { lenh: "D:\\cc cu\\claude.exe" } });
  assert.equal(h.soLanKiemTra(), 1, "mở hộp thì kiểm tra một lần");
  // Đang kiểm tra file cũ (treo) thì người dùng bấm "Chọn file…" và chọn file đúng.
  h.chonFile.push({ lenh: '"D:\\cc moi\\claude.exe"' });
  await h.the.querySelector(".chon-file").kichHoat("click");
  await cho();
  assert.equal(h.soLanKiemTra(), 2, "chọn file xong thì kiểm tra lại");
  assert.equal(h.PCA.duLieu.caiDat.ai.claude.lenh, '"D:\\cc moi\\claude.exe"');
  h.traLoi(1, TOT);
  await cho();
  assert.equal(h.doc().chu, "Đã cài · 2.1.401 (Claude Code)");
  // 20 giây sau lần kiểm tra cũ mới hết giờ.
  h.traLoi(0, HET_GIO);
  await cho();
  const s = h.doc();
  assert.equal(s.chu, "Đã cài · 2.1.401 (Claude Code)");
  assert.equal(s.lop, "trang-thai tot");
  assert.equal(s.title, "Đang dùng: D:\\cc moi\\claude.exe");
  assert.equal(s.anNut, true, "lệnh đang dùng chạy tốt: nút Chọn file… ẩn");
  assert.equal(s.cham, "cham-trang-thai tot", "chấm trạng thái ở thanh bên");
  assert.equal(s.trangThaiAi.daCai, true, "PCA.trangThaiAi giữ kết quả của lệnh đang dùng");
  assert.equal(s.trangThaiAi.duongDan, "D:\\cc moi\\claude.exe");
});

test("Kết nối AI: sửa Lệnh (Nâng cao) khi lần kiểm tra cũ còn chạy — dòng trạng thái / nút theo lệnh HIỆN TẠI", async () => {
  const h = moHop({ claude: { lenh: "D:\\cc\\claude-cham.exe" } });
  const o = h.the.querySelector(".lenh");
  o.value = "D:\\khong-co\\claude.exe";
  await o.kichHoat("change");
  await cho();
  assert.equal(h.soLanKiemTra(), 2);
  h.traLoi(1, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  h.traLoi(0, { ...TOT, duongDan: "D:\\cc\\claude-cham.exe" }); // lần cũ (lệnh chậm 3 giây) về sau
  await cho();
  const s = h.doc();
  assert.equal(s.chu, 'Không thấy "D:\\khong-co\\claude.exe" trên máy — bấm Chọn file… để chọn lại, hoặc Cài đặt');
  assert.equal(s.lop, "trang-thai loi");
  assert.equal(s.anNut, false, "lệnh hiện tại không chạy được: nút Chọn file… hiện");
  assert.equal(s.cham, "cham-trang-thai loi");
  assert.equal(s.trangThaiAi.khongThay, true);
  // Kết quả về đúng thứ tự thì vẫn như cũ: lần sau cùng thắng.
  const h2 = moHop({ claude: { lenh: "D:\\cc\\claude.exe" } });
  h2.traLoi(0, HET_GIO);
  await cho();
  assert.match(h2.doc().chu, /^Tìm thấy Claude Code nhưng chạy lỗi: Lệnh không trả lời sau 20 giây\./);
  h2.chonFile.push({ lenh: "D:\\cc\\claude2.exe" });
  await h2.the.querySelector(".chon-file").kichHoat("click");
  await cho();
  h2.traLoi(h2.soLanKiemTra() - 1, TOT);
  await cho();
  assert.equal(h2.doc().chu, "Đã cài · 2.1.401 (Claude Code)");
});

test("Kết nối AI: công tắc bật/tắt AI lưu cài đặt, bật thì làm mới hạn mức — không ném lỗi", async () => {
  const lamMoi = [];
  const loi = [];
  const h = moHop({ themApi: { hanMuc: { lamMoi: (id) => lamMoi.push(id) } } });
  const bat = h.the.querySelector(".bat");
  assert.ok(bat.nghe.change?.length, "có bộ nghe change trên công tắc");
  for (const checked of [false, true]) {
    try {
      await bat.kichHoat("change", { target: { checked } });
    } catch (e) {
      loi.push(e.message);
    }
    assert.equal(h.PCA.duLieu.caiDat.ai.claude.batDau, checked);
  }
  assert.deepEqual(loi, []);
  assert.deepEqual(lamMoi, ["claude"], "chỉ lần bật mới làm mới hạn mức");
});

test("Kết nối AI: lệnh đã lưu dạng \"…có dấu cách…\" (Chọn file…) mà file không còn → chữ trạng thái chỉ một cặp ngoặc kép", async () => {
  const luu = '"C:\\Users\\Nguyễn Văn A\\cong cu\\claude.exe"';
  const h = moHop({ claude: { lenh: luu } });
  h.traLoi(0, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  assert.equal(h.doc().chu, `Không thấy ${luu} trên máy — bấm Chọn file… để chọn lại, hoặc Cài đặt`);
  assert.equal((h.doc().chu.match(/"/g) || []).length, 2);
  // Lệnh không có ngoặc kép thì app thêm một cặp.
  const h2 = moHop({ claude: { lenh: "D:\\cc\\claude.exe --verbose" } });
  h2.traLoi(0, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  assert.equal(h2.doc().chu, 'Không thấy "D:\\cc\\claude.exe --verbose" trên máy — bấm Chọn file… để chọn lại, hoặc Cài đặt');
});

test("Kết nối AI (Windows): 'Chưa thấy' gợi ý bản cài trong WSL không dùng được (rê chuột); Linux/macOS không nói tới WSL", async () => {
  const h = moHop({ nenTang: "win32" });
  h.traLoi(0, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  const s = h.doc();
  assert.equal(s.chu, "Chưa thấy Claude Code trên máy — bấm Cài đặt (cài xong bấm Thử kết nối). Đã cài ở chỗ khác thì bấm Chọn file… và chọn claude.exe");
  assert.match(s.title, /WSL/);
  assert.match(s.title, /Cài đặt/);
  const l = moHop({ nenTang: "linux" });
  l.traLoi(0, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  assert.doesNotMatch(l.doc().title, /WSL/);
  // Tìm thấy (đã cài / chạy lỗi) thì title là file đang dùng / đã thử, không phải lời gợi ý.
  const t = moHop({ nenTang: "win32" });
  t.traLoi(0, HET_GIO);
  await cho();
  assert.equal(t.doc().title, "File đã thử: D:\\cc cu\\claude.exe");
});

test("Kết nối AI: thẻ DeepSeek đứng CUỐI (Claude vẫn đầu), không có ô chọn công cụ, công tắc lưu đúng AI", async () => {
  const lamMoi = [];
  const h = moHop({ deepseek: { batDau: true }, themApi: { hanMuc: { lamMoi: (id) => lamMoi.push(id) } } });
  assert.deepEqual([...h.PCA.DS_AI], ["claude", "gemini", "gpt", "deepseek"]);
  assert.equal(h.dsThe.length, 4);
  assert.match(h.dsThe[0].html, /<div class="ten">Claude<\/div>/);
  const ds = h.dsThe[3];
  assert.match(ds.html, /<div class="ten">DeepSeek<\/div>/);
  assert.match(ds.html, /class="avatar av-deepseek ">DS</);
  assert.doesNotMatch(ds.html, /chon-engine/, "chỉ một công cụ: không có ô chọn");
  assert.ok(h.dangCho.some((x) => x.id === "deepseek"), "mở hộp thì kiểm tra cả DeepSeek");
  await ds.querySelector(".bat").kichHoat("change", { target: { checked: false } });
  assert.equal(h.PCA.duLieu.caiDat.ai.deepseek.batDau, false);
  assert.equal(h.PCA.duLieu.caiDat.ai.claude.batDau, true, "không đụng tới Claude");
  await ds.querySelector(".bat").kichHoat("change", { target: { checked: true } });
  assert.deepEqual(lamMoi, ["deepseek"]);
});

test("Kết nối AI: thiếu mô tả engine của DeepSeek (cli.js cũ) — thẻ vẫn vẽ với model 'Mặc định', không ném lỗi", async () => {
  const h = moHop({ deepseek: { batDau: true, model: "deepseek-flash" }, khongEngineDeepseek: true });
  assert.equal(h.PCA.engine.deepseek, undefined);
  const ds = h.dsThe[3];
  assert.match(ds.querySelector(".chon-model").innerHTML, /<option value="">Mặc định<\/option><option value="__khac">Khác… \(tự gõ\)<\/option>/);
  assert.equal(ds.querySelector(".chon-model").value, "__khac", "model đã lưu không có trong danh sách: hiện ô tự gõ");
  assert.equal(ds.querySelector(".model-khac").value, "deepseek-flash");
  const kiem = h.dangCho.find((x) => x.id === "deepseek");
  kiem.traLoi({ daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  assert.match(ds.querySelector(".trang-thai").textContent, /^Chưa thấy .*trên máy/);
});

// ---------------------------------------------------------------- Ultraconnector: cách kết nối + API key
function khoaGia(trangThaiDau = {}) {
  const goi = [];
  let tt = { anthropic: { co: false }, openai: { co: false }, google: { co: false }, deepseek: { co: false }, ...trangThaiDau };
  return {
    goi,
    datTrangThai: (o) => (tt = { ...tt, ...o }),
    api: {
      trangThai: async () => (goi.push(["trangThai"]), tt),
      dat: async (o) => {
        goi.push(["dat", o]);
        const cuoi = o.khoa.trim().slice(-4);
        tt = { ...tt, [o.ncc]: { co: true, cuoi } };
        return { ok: true, cuoi };
      },
      xoa: async (o) => (goi.push(["xoa", o]), (tt = { ...tt, [o.ncc]: { co: false } }), { ok: true }),
      kiemTra: async (o) => (goi.push(["kiemTra", o]), { ok: true, text: "Key dùng được." }),
      moTrangKhoa: async (ncc) => goi.push(["moTrangKhoa", ncc]),
    },
  };
}

test("Ultraconnector: thẻ Claude mặc định 'Gói tháng' — ẩn khung API key; đổi sang 'API key' lưu ketNoi và hiện khung", async () => {
  const k = khoaGia();
  const h = moHop({ themApi: { khoaApi: k.api } });
  const the = h.the;
  assert.match(the.html, /class="che-do"/);
  assert.match(the.html, /value="tu-dong">Tự động — API trước, hết tiền thì dùng gói tháng/);
  assert.equal(the.querySelector(".che-do").value, "goi");
  assert.equal(the.querySelector(".che-do").disabled, false);
  assert.equal(the.querySelector(".khung-api").hidden, true);
  assert.equal(the.querySelector(".khung-ket-noi").hidden, false);
  await the.querySelector(".che-do").kichHoat("change", { target: { value: "api" } });
  await cho();
  assert.equal(h.PCA.duLieu.caiDat.ai.claude.ketNoi, "api");
  assert.equal(the.querySelector(".khung-api").hidden, false);
  assert.match(the.querySelector(".tt-khoa").textContent, /^Chưa có key Claude API \(Anthropic\)/);
  assert.match(the.querySelector(".ghi-api").textContent, /Hết tiền thì AI báo lỗi/);
  await the.querySelector(".che-do").kichHoat("change", { target: { value: "tu-dong" } });
  assert.match(the.querySelector(".ghi-api").textContent, /tự trả lời bằng gói tháng/);
  assert.equal(h.PCA.nhanModel("claude"), "Opus 5.5 · API→gói", "chip model ghi rõ cách kết nối");
  h.PCA.duLieu.caiDat.ai.claude.ketNoi = "api";
  h.PCA.duLieu.caiDat.ai.claude.model = "fable";
  assert.match(h.PCA.nhanModel("claude"), / · API$/);
  h.PCA.duLieu.caiDat.ai.claude.ketNoi = "goi";
  assert.doesNotMatch(h.PCA.nhanModel("claude"), /API/);
});

test("Ultraconnector: Lưu key gửi đúng nhà cung cấp, XÓA ô nhập ngay (key không nằm lại trong giao diện), hiện 4 ký tự cuối", async () => {
  const k = khoaGia();
  const h = moHop({ claude: { ketNoi: "api" }, themApi: { khoaApi: k.api } });
  const the = h.the;
  const o = the.querySelector(".o-khoa");
  o.value = "  sk-ant-api03-THU-NGHIEM-abcd  ";
  await the.querySelector(".luu-khoa").kichHoat("click");
  await cho();
  assert.equal(o.value, "", "ô nhập bị xóa ngay khi bấm Lưu");
  const dat = k.goi.find((x) => x[0] === "dat");
  assert.equal(dat[1].ncc, "anthropic");
  assert.equal(dat[1].khoa, "  sk-ant-api03-THU-NGHIEM-abcd  ", "chuẩn hóa để tiến trình chính làm (khoa-api.js)");
  assert.match(the.querySelector(".ket-qua-khoa").textContent, /Đã lưu key …abcd/);
  assert.match(the.querySelector(".tt-khoa").textContent, /Đã lưu key Claude API \(Anthropic\) …abcd/);
  assert.equal(the.querySelector(".kiem-khoa").hidden, false);
  assert.equal(the.querySelector(".xoa-khoa").hidden, false);
  // Ô trống: không gọi tiến trình chính.
  await the.querySelector(".luu-khoa").kichHoat("click");
  assert.equal(k.goi.filter((x) => x[0] === "dat").length, 1);
  assert.match(the.querySelector(".ket-qua-khoa").textContent, /Chưa dán API key/);
  await the.querySelector(".kiem-khoa").kichHoat("click");
  assert.deepEqual(k.goi.find((x) => x[0] === "kiemTra")[1], { ncc: "anthropic" });
  await the.querySelector(".lay-khoa").kichHoat("click");
  assert.deepEqual(k.goi.find((x) => x[0] === "moTrangKhoa"), ["moTrangKhoa", "anthropic"]);
});

test("Ultraconnector: key đang tạm ngưng (hết tiền) hiện giờ mở lại; Gemini (agy) dùng key Google, GPT dùng key OpenAI", async () => {
  const k = khoaGia({ anthropic: { co: true, cuoi: "wxyz", tamNgung: { ma: "het-tien", den: Date.now() + 30 * 60_000 } } });
  const h = moHop({ claude: { ketNoi: "tu-dong" }, themApi: { khoaApi: k.api } });
  await cho();
  assert.match(h.the.querySelector(".tt-khoa").textContent, /…wxyz · đang tạm ngưng tới .* \(hết tiền\)/);
  assert.match(h.the.querySelector(".tt-khoa").className, /loi/);
  const [, gem, gpt] = h.dsThe;
  h.PCA.duLieu.caiDat.ai.gemini.ketNoi = "api";
  await gem.querySelector(".che-do").kichHoat("change", { target: { value: "api" } });
  gem.querySelector(".o-khoa").value = "AIzaSyTHU-NGHIEM-1234567";
  await gem.querySelector(".luu-khoa").kichHoat("click");
  assert.equal(k.goi.filter((x) => x[0] === "dat").at(-1)[1].ncc, "google");
  assert.match(gem.querySelector(".ghi-api").textContent, /Google AI Studio/);
  await gpt.querySelector(".che-do").kichHoat("change", { target: { value: "api" } });
  gpt.querySelector(".o-khoa").value = "sk-proj-THU-NGHIEM-5678";
  await gpt.querySelector(".luu-khoa").kichHoat("click");
  assert.equal(k.goi.filter((x) => x[0] === "dat").at(-1)[1].ncc, "openai");
});

test("Ultraconnector: DeepSeek chỉ có 'API key' (ô chọn bị khóa), không có nút Đăng nhập / Mở terminal; chưa cài Claude Code không báo lỗi đỏ", async () => {
  const k = khoaGia();
  const h = moHop({ deepseek: { batDau: true }, themApi: { khoaApi: k.api } });
  const ds = h.dsThe[3];
  assert.equal(ds.querySelector(".che-do").value, "api");
  assert.equal(ds.querySelector(".che-do").disabled, true);
  assert.equal(ds.querySelector(".khung-api").hidden, false);
  assert.equal(ds.querySelector(".dang-nhap").hidden, true);
  assert.equal(ds.querySelector(".mo-terminal").hidden, true);
  assert.match(ds.querySelector(".ghi-api").textContent, /Claude Code/);
  await cho();
  assert.match(ds.querySelector(".tt-khoa").textContent, /Chưa có key DeepSeek API/);
  h.dangCho.find((x) => x.id === "deepseek").traLoi({ daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  const tt = ds.querySelector(".trang-thai");
  assert.match(tt.textContent, /^Claude Code: chưa có trên máy — chỉ cần cho phòng có công cụ/);
  assert.equal(tt.className, "trang-thai chu-mo");
  assert.equal(h.PCA.nhanKetNoi("deepseek"), "", "DeepSeek luôn là API: chip không cần ghi thêm");
  assert.equal(h.PCA.nhanModel("deepseek"), "V4.1 Flash");
  // Claude ở chế độ gói tháng: nút Đăng nhập vẫn hiện.
  assert.equal(h.the.querySelector(".dang-nhap").hidden, false);
});

test("Ultraconnector: Xóa key hỏi xác nhận; bấm Hủy thì không xóa, đồng ý thì xóa đúng nhà cung cấp", async () => {
  const k = khoaGia({ openai: { co: true, cuoi: "9999" } });
  let traLoiXacNhan = false;
  const cauHoi = [];
  const h = moHop({ themApi: { khoaApi: k.api }, xacNhan: (c) => (cauHoi.push(c), traLoiXacNhan) });
  const gpt = h.dsThe[2];
  await gpt.querySelector(".che-do").kichHoat("change", { target: { value: "api" } });
  await cho();
  assert.equal(gpt.querySelector(".xoa-khoa").hidden, false);
  await gpt.querySelector(".xoa-khoa").kichHoat("click");
  assert.equal(k.goi.filter((x) => x[0] === "xoa").length, 0);
  assert.match(cauHoi[0], /Xóa key OpenAI API/);
  traLoiXacNhan = true;
  await gpt.querySelector(".xoa-khoa").kichHoat("click");
  await cho();
  assert.deepEqual(k.goi.find((x) => x[0] === "xoa")[1], { ncc: "openai" });
  assert.match(gpt.querySelector(".tt-khoa").textContent, /^Chưa có key OpenAI API/);
  assert.equal(gpt.querySelector(".xoa-khoa").hidden, true);
});

// ---------------------------------------------------------------- Ultracode / Chế độ nhanh / Cập nhật
test("Thẻ Claude: công tắc Ultracode và Chế độ nhanh (chỉ Claude Code); dữ liệu cũ effort 'ultracode' hiện Tối đa + Ultracode bật, không ghi lại 'ultracode'", async () => {
  const h = moHop({ claude: { effort: "ultracode" } });
  const q = (s) => h.the.querySelector(s);
  assert.match(h.the.html, /class="tuy-chon-claude"/);
  assert.match(h.the.html, />Ultracode</);
  assert.match(h.the.html, />Chế độ nhanh</);
  assert.equal(q(".tuy-chon-claude").hidden, false);
  assert.equal(q(".chon-effort").value, "max", "dữ liệu cũ: hiện mức Tối đa");
  assert.doesNotMatch(q(".chon-effort").innerHTML, /value="ultracode"/, "Ultracode không còn là một mức nỗ lực");
  assert.equal(q(".bat-ultracode").checked, true);
  assert.equal(q(".bat-nhanh").checked, false);
  assert.equal(q(".ghi-ultracode").hidden, false, "ghi chú + kiểm tra Ultracode vẫn chạy theo công tắc");
  // Thẻ Gemini / GPT / DeepSeek: không có hai công tắc này.
  for (const t of h.dsThe.slice(1)) assert.equal(t.querySelector(".tuy-chon-claude").hidden, true);
  // Đổi mức khi còn dữ liệu cũ: Ultracode vẫn bật, mức mới được lưu.
  await q(".chon-effort").kichHoat("change", { target: { value: "xhigh" } });
  const c = h.PCA.duLieu.caiDat.ai.claude;
  assert.deepEqual([c.effort, c.ultracode], ["xhigh", true]);
  // Tắt / bật Ultracode, bật Chế độ nhanh: chỉ đổi cờ, không đụng tới mức nỗ lực.
  await q(".bat-ultracode").kichHoat("change", { target: { checked: false } });
  assert.deepEqual([c.effort, c.ultracode], ["xhigh", false]);
  assert.equal(q(".ghi-ultracode").hidden, true);
  await q(".bat-nhanh").kichHoat("change", { target: { checked: true } });
  assert.equal(c.nhanh, true);
  // Công tắc Ultracode trên dữ liệu cũ: chuẩn hóa thành max + cờ.
  const h2 = moHop({ claude: { effort: "ultracode" } });
  await h2.the.querySelector(".bat-ultracode").kichHoat("change", { target: { checked: true } });
  assert.deepEqual([h2.PCA.duLieu.caiDat.ai.claude.effort, h2.PCA.duLieu.caiDat.ai.claude.ultracode], ["max", true]);
  // Cờ mới: hiện đúng mức đã chọn + công tắc bật.
  const h3 = moHop({ claude: { effort: "high", ultracode: true, nhanh: true } });
  assert.equal(h3.the.querySelector(".chon-effort").value, "high");
  assert.equal(h3.the.querySelector(".bat-ultracode").checked, true);
  assert.equal(h3.the.querySelector(".bat-nhanh").checked, true);
});

test("Nút Cập nhật cạnh Cài đặt: đã cài → Cập nhật (mở cửa sổ ở tiến trình chính), chưa cài → Cài đặt; quay lại app thì kiểm tra lại thẻ", async () => {
  const capNhat = [];
  const h = moHop({ nenTang: "linux", themApi: { capNhat: async (id) => (capNhat.push(id), true) } });
  const q = (s) => h.the.querySelector(s);
  assert.match(h.the.html, /class="nut-phu cai">Cài đặt<\/button><button type="button" class="nut-phu cap-nhat"/, "Cập nhật đứng ngay cạnh Cài đặt");
  h.traLoi(0, { ...TOT, duongDan: "claude" });
  await cho();
  assert.deepEqual([q(".cai").hidden, q(".cap-nhat").hidden], [true, false]);
  assert.match(q(".cap-nhat").title, /Claude Code.*2\.1\.401/);
  await q(".cap-nhat").kichHoat("click");
  assert.deepEqual(capNhat, ["claude"]);
  assert.equal(h.soNghe("focus"), 1, "chờ cửa sổ app được chọn lại");
  await q(".cap-nhat").kichHoat("click");
  assert.equal(h.soNghe("focus"), 1, "bấm nhiều lần vẫn chỉ kiểm tra lại một lần");
  const truoc = h.soLanKiemTra();
  await h.kichHoatCuaSo("focus");
  assert.equal(h.soLanKiemTra(), truoc + 1, "quay lại app: kiểm tra lại thẻ");
  h.traLoi(truoc, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  assert.deepEqual([q(".cai").hidden, q(".cap-nhat").hidden], [false, true]);
});

test("Cập nhật tất cả: một cửa sổ cho mỗi công cụ đã cài của các AI đang bật — Claude + DeepSeek dùng chung Claude Code chỉ mở một", async () => {
  const capNhat = [];
  const h = moHop({ nenTang: "linux", gemini: { batDau: true }, deepseek: { batDau: true }, themApi: { capNhat: async (id) => (capNhat.push(id), true) } });
  assert.match(h.dau.html, /Cập nhật tất cả/);
  assert.match(h.dau.className, /ket-noi-dau/);
  const tl = (id, kq) => h.dangCho.find((x) => x.id === id).traLoi(kq);
  tl("claude", { ...TOT, duongDan: "claude" });
  tl("deepseek", { ...TOT, duongDan: "claude" });
  tl("gemini", { daCai: true, phienBan: "1.2.0", duongDan: "agy", khongThay: false, loi: "" });
  tl("gpt", { daCai: true, phienBan: "0.180.0", duongDan: "codex", khongThay: false, loi: "" });
  await cho();
  await h.dau.querySelector(".cap-nhat-tat-ca").kichHoat("click");
  assert.deepEqual(capNhat, ["claude", "gemini"], "GPT đang tắt; DeepSeek trùng Claude Code");
  assert.match(h.dau.querySelector(".kq-cap-nhat").textContent, /^Đã mở 2 cửa sổ cập nhật: Claude Code, Antigravity CLI\./);
  // Quay lại app: kiểm tra lại mọi thẻ dùng công cụ vừa cập nhật (kể cả DeepSeek dùng chung Claude Code), không thẻ GPT đang tắt.
  const truocFocus = h.dangCho.length;
  await h.kichHoatCuaSo("focus");
  assert.deepEqual(
    h.dangCho.slice(truocFocus).map((x) => x.id).sort(),
    ["claude", "deepseek", "gemini"],
  );
  // Không có gì đã cài: báo rõ, không mở cửa sổ nào.
  const h2 = moHop({ nenTang: "linux", themApi: { capNhat: async (id) => (capNhat.push(id), true) } });
  h2.traLoi(0, { daCai: false, phienBan: "", khongThay: true, loi: "" });
  await cho();
  const truoc = capNhat.length;
  await h2.dau.querySelector(".cap-nhat-tat-ca").kichHoat("click");
  assert.equal(capNhat.length, truoc);
  assert.match(h2.dau.querySelector(".kq-cap-nhat").textContent, /Chưa có app AI nào đã cài/);
});

test("Tạm ngưng vì máy chủ API chỉ nhận app chính chủ (chan-may-khach): thẻ nói đúng lý do, không nói 'hết tiền'", async () => {
  const k = khoaGia({ openai: { co: true, cuoi: "abcd", diaChi: "https://api.xingchiapi.com/v1", tamNgung: { ma: "chan-may-khach", den: Date.now() + 6 * 3600_000 } } });
  const h = moHop({ themApi: { khoaApi: k.api } });
  const gpt = h.dsThe[2];
  h.PCA.duLieu.caiDat.ai.gpt.ketNoi = "tu-dong";
  await gpt.querySelector(".che-do").kichHoat("change", { target: { value: "tu-dong" } });
  await cho();
  const tt = gpt.querySelector(".tt-khoa").textContent;
  assert.match(tt, /đang tạm ngưng tới .* \(máy chủ API chỉ nhận app chính chủ của nó\)/);
  assert.doesNotMatch(tt, /hết tiền/);
});
