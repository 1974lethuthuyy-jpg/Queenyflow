// Kiểm thử tep-media.js: chỉ file media có thật trên ổ máy này mới được cấp vé hiện trong khung chat (không đường dẫn
// mạng), phục vụ có Range để tua video, ảnh dán được lưu vào thư mục của app, ảnh gửi kèm lượt hỏi cho AI.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const tm = require("../tep-media");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-tep-media-"));
test.after(() => fs.rmSync(tam, { recursive: true, force: true }));
const ghi = (ten, noiDung) => {
  const f = path.join(tam, ten);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, noiDung);
  return f;
};

test("chuanHoaDuong: Windows — ổ đĩa / file:///; từ chối đường dẫn mạng, tương đối, \\\\?\\", () => {
  const w = (s) => tm.chuanHoaDuong(s, "win32");
  assert.equal(w("C:\\Users\\An\\Desktop\\a.png"), "C:\\Users\\An\\Desktop\\a.png");
  assert.equal(w("c:/Users/An/a b.png"), "c:\\Users\\An\\a b.png");
  assert.equal(w("  <C:\\Ảnh của tôi\\x.jpg>  "), "C:\\Ảnh của tôi\\x.jpg");
  assert.equal(w('"D:\\v.mp4"'), "D:\\v.mp4");
  assert.equal(w("file:///C:/Users/An/%E1%BA%A2nh.png"), "C:\\Users\\An\\Ảnh.png");
  assert.equal(w("C:\\a\\..\\b\\c.png"), "C:\\b\\c.png");
  for (const sai of ["\\\\may-la\\chia-se\\a.png", "//may-la/chia-se/a.png", "\\\\?\\C:\\a.png", "\\\\.\\pipe\\x.png", "file://may-la/c/a.png", "a.png", ".\\a.png", "C:a.png", "", null, 5, "C:\\a\nb.png"])
    assert.equal(w(sai), null, String(sai));
});

test("chuanHoaDuong: Linux/macOS — đường dẫn tuyệt đối, file:///", () => {
  const p = (s) => tm.chuanHoaDuong(s, "linux");
  assert.equal(p("/home/an/a.png"), "/home/an/a.png");
  assert.equal(p("file:///home/an/a%20b.png"), "/home/an/a b.png");
  assert.equal(p("//may/a.png"), null);
  assert.equal(p("a.png"), null);
  assert.equal(p("~/a.png"), null);
});

test("taoKhoTep.dangKy: chỉ file media có thật; vé ổn định theo đường dẫn; vé khác nhau giữa hai kho", () => {
  const kho = tm.taoKhoTep({ nenTang: "linux" });
  const anh = ghi("a.png", Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const kq = kho.dangKy(anh);
  assert.match(kq.ve, /^[0-9a-f]{32}$/);
  assert.equal(kq.url, `xta-tep://tep/${kq.ve}`);
  assert.deepEqual([kq.loai, kq.mime, kq.ten, kq.kichThuoc], ["anh", "image/png", "a.png", 4]);
  assert.equal(kho.dangKy(anh).ve, kq.ve, "cùng đường dẫn → cùng vé");
  assert.equal(kho.duongCuaVe(kq.ve), anh);
  assert.notEqual(tm.taoKhoTep({ nenTang: "linux" }).dangKy(anh).ve, kq.ve);
  assert.equal(kho.dangKy(ghi("v.MP4", "x")).loai, "video");
  assert.equal(kho.dangKy(ghi("n.mp3", "x")).loai, "am-thanh");
  assert.equal(kho.dangKy(ghi("bi-mat.txt", "x")).loi, "khong-phai-media");
  assert.equal(kho.dangKy(ghi("chay.exe", "x")).loi, "khong-phai-media");
  assert.equal(kho.dangKy(path.join(tam, "khong-co.png")).loi, "khong-thay");
  fs.mkdirSync(path.join(tam, "thu-muc.png"));
  assert.equal(kho.dangKy(path.join(tam, "thu-muc.png")).loi, "khong-phai-file");
  assert.equal(kho.dangKy("tuong-doi.png").loi, "duong-dan");
  assert.equal(kho.duongCuaVe("../../etc/passwd"), null);
  assert.equal(kho.duongCuaVe("0".repeat(32)), null);
});

test("taoKhoTep.xuLy: 200 cả file, Range 206 (a-b, a-, -n), 416, vé lạ 404, file bị xóa 404", async () => {
  const kho = tm.taoKhoTep({ nenTang: "linux" });
  const f = ghi("phim.webm", Buffer.from("0123456789"));
  const { url } = kho.dangKy(f);
  const lay = async (u, range) => {
    const r = await kho.xuLy(new Request(u, range ? { headers: { range } } : {}));
    return { st: r.status, h: Object.fromEntries(r.headers), than: r.status < 300 ? await r.text() : "" };
  };
  let r = await lay(url);
  assert.deepEqual([r.st, r.than, r.h["content-type"], r.h["content-length"], r.h["accept-ranges"], r.h["x-content-type-options"]], [200, "0123456789", "video/webm", "10", "bytes", "nosniff"]);
  r = await lay(url, "bytes=2-5");
  assert.deepEqual([r.st, r.than, r.h["content-range"], r.h["content-length"]], [206, "2345", "bytes 2-5/10", "4"]);
  r = await lay(url, "bytes=7-");
  assert.deepEqual([r.st, r.than, r.h["content-range"]], [206, "789", "bytes 7-9/10"]);
  r = await lay(url, "bytes=-3");
  assert.deepEqual([r.st, r.than], [206, "789"]);
  r = await lay(url, "bytes=4-100");
  assert.deepEqual([r.st, r.than, r.h["content-range"]], [206, "456789", "bytes 4-9/10"]);
  assert.equal((await lay(url, "bytes=10-")).st, 416);
  assert.equal((await lay(url, "bytes=5-2")).st, 416);
  assert.equal((await lay(url, "items=0-1")).st, 416);
  assert.equal((await lay("xta-tep://tep/" + "a".repeat(32))).st, 404);
  assert.equal((await lay("xta-tep://khac/" + url.split("/").pop())).st, 404);
  fs.rmSync(f);
  assert.equal((await lay(url)).st, 404);
});

test("luuAnhDan: chỉ PNG/JPEG/GIF/WebP, tên không trùng, không ghi đè; quá lớn / rỗng bị từ chối", () => {
  const thuMuc = path.join(tam, "anh-dan");
  const a = tm.luuAnhDan(thuMuc, new Uint8Array([1, 2, 3]), "image/png");
  assert.ok(a.duong.startsWith(thuMuc) && /anh-dan-\d{8}-\d{6}-[0-9a-f]{6}\.png$/.test(a.duong), a.duong);
  assert.deepEqual([...fs.readFileSync(a.duong)], [1, 2, 3]);
  const b = tm.luuAnhDan(thuMuc, Buffer.from([9]), "image/jpeg");
  assert.match(b.duong, /\.jpg$/);
  assert.notEqual(a.duong, b.duong);
  assert.match(tm.luuAnhDan(thuMuc, Buffer.from([1]), "image/svg+xml").loi, /Chỉ dán được ảnh/);
  assert.match(tm.luuAnhDan(thuMuc, Buffer.alloc(0), "image/png").loi, /Không đọc được/);
  assert.match(tm.luuAnhDan(thuMuc, "chuoi", "image/png").loi, /Không đọc được/);
  assert.match(tm.luuAnhDan(thuMuc, Buffer.alloc(tm.TOI_DA_DAN + 1), "image/png").loi, /lớn quá/);
});

test("docAnhGuiAi: chỉ ảnh AI đọc được, tối đa N ảnh, bỏ trùng, ảnh quá lớn thì thu nhỏ (nếu có hàm) hoặc bỏ qua", () => {
  const a = ghi("g/1.png", Buffer.from("anh1"));
  const b = ghi("g/2.JPG", Buffer.from("anh2"));
  const c = ghi("g/3.webp", Buffer.from("anh3"));
  const lon = ghi("g/lon.jpg", Buffer.alloc(100));
  const svg = ghi("g/v.svg", "<svg/>");
  const kq = tm.docAnhGuiAi([a, a, svg, b, path.join(tam, "g/mat.png"), c, lon], { gioiHan: 3, nenTang: "linux" });
  assert.deepEqual(
    kq.anh.map((x) => [x.ten, x.mime, Buffer.from(x.base64, "base64").toString()]),
    [
      ["1.png", "image/png", "anh1"],
      ["2.JPG", "image/jpeg", "anh2"],
      ["3.webp", "image/webp", "anh3"],
    ],
    "bỏ trùng, bỏ SVG, đủ 3 ảnh thì dừng (lon.jpg không được xét)",
  );
  assert.deepEqual(kq.boQua, [{ duong: path.join(tam, "g/mat.png"), lyDo: "khong-thay" }]);
  const nho = tm.docAnhGuiAi([lon], { toiDaByte: 50, nenTang: "linux", thuNho: () => ({ mime: "image/jpeg", buffer: Buffer.from("nho") }) });
  assert.deepEqual([nho.anh[0].daThuNho, Buffer.from(nho.anh[0].base64, "base64").toString()], [true, "nho"]);
  const khongThuNho = tm.docAnhGuiAi([lon], { toiDaByte: 50, nenTang: "linux" });
  assert.deepEqual([khongThuNho.anh.length, khongThuNho.boQua[0].lyDo], [0, "qua-lon"]);
  const thuNhoVanLon = tm.docAnhGuiAi([lon], { toiDaByte: 50, nenTang: "linux", thuNho: () => ({ mime: "image/jpeg", buffer: Buffer.alloc(60) }) });
  assert.equal(thuNhoVanLon.anh.length, 0);
  const thuNhoNem = tm.docAnhGuiAi([lon], { toiDaByte: 50, nenTang: "linux", thuNho: () => { throw new Error("x"); } });
  assert.equal(thuNhoNem.anh.length, 0);
  assert.deepEqual(tm.docAnhGuiAi("khong-phai-mang").anh, []);
});
