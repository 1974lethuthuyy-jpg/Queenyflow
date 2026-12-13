// Kiểm thử kho API key (khoa-api.js) với safeStorage giả: key được mã hóa trước khi ghi, file không chứa key gốc, trạng
// thái chỉ có 4 ký tự cuối, key dạng lạ bị từ chối, máy không có kho mã hóa thì không lưu, giải mã hỏng coi như chưa có.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { taoKhoKhoa, chuanHoaKhoa, TEN_FILE } = require("../khoa-api");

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
