// Kiểm thử kho API key (khoa-api.js) với safeStorage giả: key được mã hóa trước khi ghi, file không chứa key gốc, trạng
// thái chỉ có 4 ký tự cuối, key dạng lạ bị từ chối, máy không có kho mã hóa thì không lưu, giải mã hỏng coi như chưa có.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { taoKhoKhoa, chuanHoaKhoa, chuanHoaDiaChi, TEN_FILE } = require("../khoa-api");

const tam = () => fs.mkdtempSync(path.join(os.tmpdir(), "pca-khoa-"));
// "Mã hóa" giả: đảo byte + tiền tố — đủ để chứng minh file không chứa chuỗi gốc.
const safeGia = (coMa = true) => ({
  isAsyncEncryptionAvailable: async () => coMa,
  encryptStringAsync: async (s) => Buffer.concat([Buffer.from("ENC:"), Buffer.from(s, "utf8").reverse()]),
  decryptStringAsync: async (b) => {
    const buf = Buffer.from(b);
    if (buf.subarray(0, 4).toString() !== "ENC:") throw new Error("hỏng");
    return { result: Buffer.from(buf.subarray(4)).reverse().toString("utf8"), shouldReEncrypt: false };
  },
});

test("chuanHoaKhoa: cắt khoảng trắng hai đầu; từ chối rỗng, quá ngắn, có khoảng trắng / dấu tiếng Việt", () => {
  assert.deepEqual(chuanHoaKhoa("  sk-ant-api03-abcdefghijklmnop \n"), { khoa: "sk-ant-api03-abcdefghijklmnop" });
  assert.match(chuanHoaKhoa("").loi, /Chưa nhập/);
  assert.match(chuanHoaKhoa("sk-ngan").loi, /độ dài/);
  assert.match(chuanHoaKhoa("sk-ant abc defghijklmnopqrs").loi, /ký tự lạ/);
  assert.match(chuanHoaKhoa("khóa-bí-mật-0123456789").loi, /ký tự lạ/);
});

test("đặt / lấy / xóa key: file chỉ chứa bản mã hóa, trạng thái chỉ có 4 ký tự cuối, ghi đè an toàn", async () => {
  const d = tam();
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.deepEqual(kho.trangThai().anthropic, { co: false });
  const kq = await kho.dat("anthropic", "sk-ant-api03-BIMAT-0123456789wxyz");
  assert.deepEqual(kq, { ok: true, cuoi: "wxyz" });
  const tho = fs.readFileSync(path.join(d, TEN_FILE), "utf8");
  assert.ok(!tho.includes("BIMAT"), "không lưu key gốc");
  assert.equal(await kho.lay("anthropic"), "sk-ant-api03-BIMAT-0123456789wxyz");
  const tt = kho.trangThai();
  assert.equal(tt.anthropic.co, true);
  assert.equal(tt.anthropic.cuoi, "wxyz");
  assert.ok(!JSON.stringify(tt).includes("BIMAT"));
  assert.deepEqual(tt.openai, { co: false });
  // mở lại từ đĩa (khởi động lại app)
  const kho2 = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.equal(await kho2.lay("anthropic"), "sk-ant-api03-BIMAT-0123456789wxyz");
  await kho2.xoa("anthropic");
  assert.equal(await kho2.lay("anthropic"), null);
  assert.equal(taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() }).trangThai().anthropic.co, false);
  assert.ok(!fs.existsSync(path.join(d, `${TEN_FILE}.tmp`)));
});

test("nhà cung cấp lạ / key dạng lạ bị từ chối; máy không có kho mã hóa thì không lưu", async () => {
  const d = tam();
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.equal((await kho.dat("la", "sk-0123456789abcdefgh")).ok, false);
  assert.equal((await kho.dat("openai", "sk ngắn")).ok, false);
  const khong = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia(false) });
  const kq = await khong.dat("openai", "sk-proj-0123456789abcdefgh");
  assert.equal(kq.ok, false);
  assert.match(kq.loi, /kho mã hóa/);
  assert.ok(!fs.existsSync(path.join(d, TEN_FILE)));
});

test("file hỏng / bản mã không giải được (đổi tài khoản Windows) → coi như chưa có key, không lỗi", async () => {
  const d = tam();
  fs.writeFileSync(path.join(d, TEN_FILE), "{ hỏng");
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.equal(kho.trangThai().google.co, false);
  fs.writeFileSync(path.join(d, TEN_FILE), JSON.stringify({ phienBan: 1, khoa: { google: { maHoa: Buffer.from("rac").toString("base64"), cuoi: "abcd" }, la: { maHoa: "x" } } }));
  const kho2 = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.equal(kho2.trangThai().google.co, true);
  assert.equal(kho2.trangThai().la, undefined, "bỏ mục lạ");
  assert.equal(await kho2.lay("google"), null);
});

test("ghi đồng thời nhiều key: không mất key nào", async () => {
  const d = tam();
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  await Promise.all([kho.dat("anthropic", "sk-ant-0123456789abcd1"), kho.dat("openai", "sk-oai-0123456789abcd2"), kho.dat("google", "AIza0123456789abcdef3"), kho.dat("deepseek", "sk-ds-0123456789abcd4")]);
  const kho2 = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.deepEqual(
    await Promise.all(["anthropic", "openai", "google", "deepseek"].map((n) => kho2.lay(n))),
    ["sk-ant-0123456789abcd1", "sk-oai-0123456789abcd2", "AIza0123456789abcdef3", "sk-ds-0123456789abcd4"],
  );
});

test("ghi file lỗi (ổ đầy / file bị khóa): bộ nhớ không đổi, báo lỗi — key 'đã xóa' không quay lại sau khi mở lại app", async () => {
  const d = tam();
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  await kho.dat("openai", "sk-proj-THU-0123456789abcd");
  const goc = fs.renameSync;
  let lan = 0;
  fs.renameSync = () => {
    lan++;
    throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
  };
  try {
    const x = await kho.xoa("openai");
    assert.deepEqual([x.ok, /Không ghi được file key \(EIO\)/.test(x.loi)], [false, true]);
    assert.equal(kho.trangThai().openai.co, true, "xóa không thành: vẫn còn key (khớp với file)");
    const y = await kho.dat("openai", "sk-proj-MOI-0123456789efgh");
    assert.equal(y.ok, false);
    assert.equal(kho.trangThai().openai.cuoi, "abcd", "lưu không thành: giữ key cũ");
    assert.equal(lan, 2, "lỗi không phải EPERM / EBUSY: không thử lại");
  } finally {
    fs.renameSync = goc;
  }
  assert.equal(fs.existsSync(path.join(d, `${TEN_FILE}.tmp`)), false, "dọn file tạm");
  // Windows: file đích bị giữ tạm (EBUSY) rồi nhả → thử lại được.
  let lanBan = 0;
  fs.renameSync = (...a) => {
    if (lanBan++ < 2) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
    return goc(...a);
  };
  try {
    assert.deepEqual(await kho.xoa("openai"), { ok: true });
  } finally {
    fs.renameSync = goc;
  }
  assert.equal(kho.trangThai().openai.co, false);
  assert.equal(taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() }).trangThai().openai.co, false, "mở lại app: đã xóa thật");
});

test("key đã lưu nhưng không giải mã được: trạng thái báo hong (để giao diện bảo dán lại); lưu key mới thì hết", async () => {
  const d = tam();
  await taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() }).dat("google", "AIzaTHU-0123456789abcdef");
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: { ...safeGia(), decryptStringAsync: async () => { throw new Error("DPAPI"); } } });
  assert.deepEqual(kho.trangThai().google.hong, undefined, "chưa thử giải mã thì chưa biết");
  assert.equal(await kho.lay("google"), null);
  assert.equal(kho.trangThai().google.hong, true);
  assert.equal(kho.laHong("google"), true);
  const kho2 = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  await kho2.lay("google");
  assert.equal(kho2.trangThai().google.hong, undefined);
});

test("chuanHoaDiaChi: https (http chỉ máy này), bỏ / cuối; từ chối đăng nhập trong URL, ?query, #, giao thức lạ; địa chỉ chính thức = để trống", () => {
  assert.deepEqual(chuanHoaDiaChi(""), { diaChi: "" });
  assert.deepEqual(chuanHoaDiaChi("  https://api.trung-gian.com/v1/  "), { diaChi: "https://api.trung-gian.com/v1" });
  assert.deepEqual(chuanHoaDiaChi("https://API.Trung-Gian.com/v1"), { diaChi: "https://api.trung-gian.com/v1" });
  assert.deepEqual(chuanHoaDiaChi("http://127.0.0.1:4000/v1"), { diaChi: "http://127.0.0.1:4000/v1" });
  assert.deepEqual(chuanHoaDiaChi("http://localhost:8080"), { diaChi: "http://localhost:8080" });
  assert.deepEqual(chuanHoaDiaChi("https://api.openai.com/v1/"), { diaChi: "" });
  assert.match(chuanHoaDiaChi("http://api.trung-gian.com/v1").loi, /https:\/\//);
  assert.match(chuanHoaDiaChi("https://u:p@api.trung-gian.com/v1").loi, /đăng nhập/);
  assert.match(chuanHoaDiaChi("https://api.trung-gian.com/v1?key=abc").loi, /\?/);
  assert.match(chuanHoaDiaChi("file:///C:/a").loi, /https/);
  assert.match(chuanHoaDiaChi("api.trung-gian.com/v1").loi, /không hợp lệ/);
  assert.match(chuanHoaDiaChi("https://x.com/v1", "anthropic").loi, /không dùng địa chỉ/);
});

test("địa chỉ API lưu CÙNG key (OpenAI): trạng thái có địa chỉ; lưu key mới không kèm địa chỉ → về máy chủ chính thức", async () => {
  const d = tam();
  const kho = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  const kq = await kho.dat("openai", "sk-relay-0123456789abcd", "https://api.trung-gian.com/v1/");
  assert.deepEqual(kq, { ok: true, cuoi: "abcd", diaChi: "https://api.trung-gian.com/v1" });
  assert.equal(kho.diaChi("openai"), "https://api.trung-gian.com/v1");
  assert.equal(kho.trangThai().openai.diaChi, "https://api.trung-gian.com/v1");
  // Mở lại app: đọc từ file.
  const kho2 = taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() });
  assert.equal(kho2.diaChi("openai"), "https://api.trung-gian.com/v1");
  assert.equal(await kho2.lay("openai"), "sk-relay-0123456789abcd");
  // Địa chỉ sai: không lưu gì (key cũ + địa chỉ cũ giữ nguyên).
  assert.match((await kho2.dat("openai", "sk-khac-0123456789wxyz", "http://xa.com/v1")).loi, /https/);
  assert.equal(await kho2.lay("openai"), "sk-relay-0123456789abcd");
  await kho2.dat("openai", "sk-chinh-thuc-0123456789zz");
  assert.equal(kho2.diaChi("openai"), "");
  assert.equal(kho2.trangThai().openai.diaChi, undefined);
  // Nhà cung cấp khác không nhận địa chỉ; file bị sửa tay thành địa chỉ không hợp lệ → bỏ qua.
  assert.match((await kho2.dat("anthropic", "sk-ant-0123456789abcd", "https://x.com")).loi, /không dùng địa chỉ/);
  const f = path.join(d, TEN_FILE);
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  j.khoa.openai.diaChi = "http://xa.com/v1";
  fs.writeFileSync(f, JSON.stringify(j));
  assert.equal(taoKhoKhoa({ thuMuc: d, safeStorage: safeGia() }).diaChi("openai"), "");
});
