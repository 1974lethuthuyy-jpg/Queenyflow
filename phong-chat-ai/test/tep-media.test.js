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

test("taoKhoTep.dangKy: chỉ file media có thật; vé ổn định theo đường dẫn; vé khác nhau giữa hai kho", async () => {
  const kho = tm.taoKhoTep({ nenTang: "linux" });
  const anh = ghi("a.png", Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const kq = await kho.dangKy(anh);
  assert.match(kq.ve, /^[0-9a-f]{32}$/);
  assert.match(kq.url, new RegExp(`^xta-tep://tep/${kq.ve}\\?v=\\d+-4$`), "địa chỉ có phiên bản theo thời gian sửa + kích thước");
  fs.writeFileSync(anh, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]));
  const sau = await kho.dangKy(anh);
  assert.equal(sau.ve, kq.ve, "ghi đè: vẫn vé cũ");
  assert.notEqual(sau.url, kq.url, "ghi đè: địa chỉ mới (Chromium không dùng lại ảnh cũ)");
  fs.writeFileSync(anh, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  assert.deepEqual([kq.loai, kq.mime, kq.ten, kq.kichThuoc], ["anh", "image/png", "a.png", 4]);
  assert.equal(((await kho.dangKy(anh))).ve, kq.ve, "cùng đường dẫn → cùng vé");
  assert.equal(kho.duongCuaVe(kq.ve), anh);
  assert.notEqual((await tm.taoKhoTep({ nenTang: "linux" }).dangKy(anh)).ve, kq.ve);
  assert.equal((await kho.dangKy(ghi("v.MP4", "x"))).loai, "video");
  assert.equal((await kho.dangKy(ghi("n.mp3", "x"))).loai, "am-thanh");
  assert.equal((await kho.dangKy(ghi("bi-mat.txt", "x"))).loi, "khong-phai-media");
  assert.equal((await kho.dangKy(ghi("chay.exe", "x"))).loi, "khong-phai-media");
  assert.equal((await kho.dangKy(path.join(tam, "khong-co.png"))).loi, "khong-thay");
  fs.mkdirSync(path.join(tam, "thu-muc.png"));
  assert.equal((await kho.dangKy(path.join(tam, "thu-muc.png"))).loi, "khong-phai-file");
  assert.equal((await kho.dangKy("tuong-doi.png")).loi, "duong-dan");
  assert.equal(kho.duongCuaVe("../../etc/passwd"), null);
  assert.equal(kho.duongCuaVe("0".repeat(32)), null);
});

test("taoKhoTep.xuLy: 200 cả file, Range 206 (a-b, a-, -n), 416, vé lạ 404, file bị xóa 404", async () => {
  const kho = tm.taoKhoTep({ nenTang: "linux" });
  const f = ghi("phim.webm", Buffer.from("0123456789"));
  const { url } = await kho.dangKy(f);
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

// Đầu file ảnh thật (đủ để nhận định dạng) + nội dung đánh dấu.
const DAU = {
  png: () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
  jpg: () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]),
  webp: () => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]),
};
const anhGia = (loai, chu) => Buffer.concat([DAU[loai](), Buffer.from(chu)]);

test("docAnhGuiAi: chỉ ảnh AI đọc được, tối đa N ảnh, bỏ trùng, ảnh quá lớn thì thu nhỏ (nếu có hàm) hoặc bỏ qua", () => {
  const a = ghi("g/1.png", anhGia("png", "anh1"));
  const b = ghi("g/2.JPG", anhGia("jpg", "anh2"));
  const c = ghi("g/3.webp", anhGia("webp", "anh3"));
  const lon = ghi("g/lon.jpg", Buffer.concat([DAU.jpg(), Buffer.alloc(100)]));
  const svg = ghi("g/v.svg", "<svg/>");
  const kq = tm.docAnhGuiAi([a, a, svg, b, path.join(tam, "g/mat.png"), c, lon], { gioiHan: 3, nenTang: "linux" });
  assert.deepEqual(
    kq.anh.map((x) => [x.ten, x.mime, Buffer.from(x.base64, "base64").subarray(-4).toString()]),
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

test("docAnhGuiAi: định dạng theo nội dung file (file .png thật ra là JPEG / WebP); file không phải ảnh bị bỏ, có lý do", () => {
  const jpgDoiTen = ghi("h/that-ra-jpeg.png", anhGia("jpg", "x"));
  const webpDoiTen = ghi("h/that-ra-webp.jpg", anhGia("webp", "y"));
  const rac = ghi("h/rac.png", "khong phai anh");
  const kq = tm.docAnhGuiAi([jpgDoiTen, webpDoiTen, rac], { nenTang: "linux" });
  assert.deepEqual(
    kq.anh.map((x) => [x.ten, x.mime]),
    [
      ["that-ra-jpeg.png", "image/jpeg"],
      ["that-ra-webp.jpg", "image/webp"],
    ],
  );
  assert.deepEqual(kq.boQua, [{ duong: rac, lyDo: "dinh-dang" }]);
});

test("docAnhGuiAi: ảnh nhẹ nhưng cạnh quá dài (chụp cuộn trang) cũng được thu nhỏ", () => {
  const png = DAU.png();
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1080, 0);
  ihdr.writeUInt32BE(5000, 4);
  const dai = ghi("h/cuon.png", Buffer.concat([png, Buffer.from("IHDR"), ihdr, Buffer.alloc(50)]));
  let goi = 0;
  const kq = tm.docAnhGuiAi([dai], { nenTang: "linux", thuNho: () => (goi++, { mime: "image/jpeg", buffer: Buffer.from("nho") }) });
  assert.equal(goi, 1);
  assert.deepEqual([kq.anh[0].daThuNho, kq.anh[0].mime], [true, "image/jpeg"]);
  // Không thu nhỏ được (WebP / GIF): cạnh ≤ 8000 và file nhẹ → gửi nguyên; cạnh > 8000 → bỏ.
  const khongThuNho = tm.docAnhGuiAi([dai], { nenTang: "linux", thuNho: () => null });
  assert.deepEqual([khongThuNho.anh.length, khongThuNho.anh[0]?.daThuNho, khongThuNho.anh[0]?.mime], [1, undefined, "image/png"]);
  ihdr.writeUInt32BE(9000, 4);
  const quaDai = ghi("h/qua-dai.png", Buffer.concat([png, Buffer.from("IHDR"), ihdr, Buffer.alloc(50)]));
  assert.deepEqual(tm.docAnhGuiAi([quaDai], { nenTang: "linux", thuNho: () => null }).boQua, [{ duong: quaDai, lyDo: "qua-lon" }]);
});

test("huongExif + xoayNenTrang: đọc hướng chụp EXIF của JPEG; xoay / lật đúng; phần trong suốt thành nền trắng", () => {
  const exif = (huong, le = true) => {
    const tiff = Buffer.alloc(26);
    tiff.write(le ? "II" : "MM", 0, "latin1");
    const u16 = (v, o) => (le ? tiff.writeUInt16LE(v, o) : tiff.writeUInt16BE(v, o));
    const u32 = (v, o) => (le ? tiff.writeUInt32LE(v, o) : tiff.writeUInt32BE(v, o));
    u16(42, 2);
    u32(8, 4);
    u16(1, 8);
    u16(0x0112, 10);
    u16(3, 12);
    u32(1, 14);
    u16(huong, 18);
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), Buffer.from("Exif\0\0", "latin1"), tiff]);
    app1.writeUInt16BE(app1.length - 2, 2);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, Buffer.from([0xff, 0xda, 0, 2])]);
  };
  assert.equal(tm.huongExif(exif(6)), 6);
  assert.equal(tm.huongExif(exif(8, false)), 8);
  assert.equal(tm.huongExif(Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2])), 1);
  assert.equal(tm.huongExif(DAU.png()), 1);
  // Ảnh 2×1: điểm A (đỏ, đục) | điểm B (trong suốt). BGRA, alpha nhân sẵn.
  const nguon = Buffer.from([0, 0, 200, 255, 0, 0, 0, 0]);
  const px = (r, i) => [...r.buf.subarray(i * 4, i * 4 + 4)];
  let r = tm.xoayNenTrang(nguon, 2, 1, 1);
  assert.deepEqual([r.rong, r.cao, px(r, 0), px(r, 1)], [2, 1, [0, 0, 200, 255], [255, 255, 255, 255]], "trong suốt → trắng");
  r = tm.xoayNenTrang(nguon, 2, 1, 6); // xoay 90° theo chiều kim đồng hồ: 1×2, A ở trên
  assert.deepEqual([r.rong, r.cao, px(r, 0), px(r, 1)], [1, 2, [0, 0, 200, 255], [255, 255, 255, 255]]);
  r = tm.xoayNenTrang(nguon, 2, 1, 8); // xoay 90° ngược chiều: 1×2, A ở dưới
  assert.deepEqual([r.rong, r.cao, px(r, 0), px(r, 1)], [1, 2, [255, 255, 255, 255], [0, 0, 200, 255]]);
  r = tm.xoayNenTrang(nguon, 2, 1, 3); // xoay 180°: A sang phải
  assert.deepEqual([px(r, 0), px(r, 1)], [[255, 255, 255, 255], [0, 0, 200, 255]]);
  r = tm.xoayNenTrang(nguon, 2, 1, 2); // lật ngang
  assert.deepEqual([px(r, 0), px(r, 1)], [[255, 255, 255, 255], [0, 0, 200, 255]]);
});

test("chuanHoaDuong: macOS / Linux — /net/… và /Network/… (tự gắn ổ mạng) bị từ chối", () => {
  const p = (x) => tm.chuanHoaDuong(x, "linux");
  assert.equal(p("/net/may-la/chia-se/a.png"), null);
  assert.equal(p("/Network/Servers/may/a.png"), null);
  assert.equal(p("/netflix/a.png"), "/netflix/a.png");
});

test("dangKy: ổ không trả lời → 'cham' đúng hạn, ổ đó bị bỏ qua; ổ khác vẫn chạy; tối đa 2 lần hỏi treo", async () => {
  const treoMai = () => new Promise(() => {});
  const fsp = { stat: (p) => (/^[XYZ]:/i.test(p) ? treoMai() : fs.promises.stat(p.replace(/^C:\\/, "/").replace(/\\/g, "/"))) };
  const kho = tm.taoKhoTep({ nenTang: "win32", fsp, hetGio: 60, nghiO: 60_000 });
  const anh = ghi("o/a.png", "x");
  const cDuong = "C:\\" + anh.slice(1).replace(/\//g, "\\");
  let t = Date.now();
  assert.equal((await kho.dangKy("Z:\\du-an\\a.png")).loi, "cham");
  assert.ok(Date.now() - t < 1000);
  t = Date.now();
  assert.equal((await kho.dangKy("Z:\\du-an\\b.png")).loi, "cham", "ổ Z: đang bị bỏ qua");
  assert.ok(Date.now() - t < 30, "trả lời ngay, không chờ hết hạn lần nữa");
  assert.ok((await kho.dangKy(cDuong)).ve, "ổ C: vẫn chạy");
  assert.equal((await kho.dangKy("Y:\\a.png")).loi, "cham");
  assert.equal((await kho.dangKy("X:\\a.png")).loi, "cham", "đã có 2 lần hỏi treo: ổ chưa biết bị từ chối ngay");
  assert.ok((await kho.dangKy(cDuong)).ve, "ổ vừa trả lời tốt vẫn được hỏi");
  assert.equal(await kho.conTon("X:\\a.png"), false);
});

test("kichThuocAnh: đọc kích thước từ phần đầu PNG / GIF / BMP / WebP / JPEG, không giải mã", () => {
  const png = Buffer.alloc(33);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(0x0d0a1a0a, 4);
  png.write("IHDR", 12, "latin1");
  png.writeUInt32BE(20000, 16);
  png.writeUInt32BE(15000, 20);
  assert.deepEqual(tm.kichThuocAnh(png), { rong: 20000, cao: 15000 });
  const gif = Buffer.alloc(26);
  gif.write("GIF89a", 0, "latin1");
  gif.writeUInt16LE(640, 6);
  gif.writeUInt16LE(480, 8);
  assert.deepEqual(tm.kichThuocAnh(gif), { rong: 640, cao: 480 });
  const bmp = Buffer.alloc(30);
  bmp.write("BM", 0, "latin1");
  bmp.writeInt32LE(800, 18);
  bmp.writeInt32LE(-600, 22);
  assert.deepEqual(tm.kichThuocAnh(bmp), { rong: 800, cao: 600 });
  const webp = (loai, f) => {
    const b = Buffer.alloc(40);
    b.write("RIFF", 0, "latin1");
    b.write("WEBP", 8, "latin1");
    b.write(loai, 12, "latin1");
    f(b);
    return b;
  };
  assert.deepEqual(tm.kichThuocAnh(webp("VP8X", (b) => (b.writeUIntLE(4095, 24, 3), b.writeUIntLE(2047, 27, 3)))), { rong: 4096, cao: 2048 });
  assert.deepEqual(tm.kichThuocAnh(webp("VP8L", (b) => ((b[20] = 0x2f), b.writeUInt32LE((99 & 0x3fff) | ((49 & 0x3fff) << 14), 21)))), { rong: 100, cao: 50 });
  assert.deepEqual(tm.kichThuocAnh(webp("VP8 ", (b) => (b.writeUInt16LE(320, 26), b.writeUInt16LE(240, 28)))), { rong: 320, cao: 240 });
  // JPEG: SOI, APP1 (EXIF) dài, rồi SOF2 (progressive).
  const app1 = Buffer.alloc(4 + 5000);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(5002, 2);
  const sof = Buffer.from([0xff, 0xc2, 0x00, 0x11, 0x08, 0x0b, 0xb8, 0x0f, 0xa0, 0x03]);
  assert.deepEqual(tm.kichThuocAnh(Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof, Buffer.alloc(20)])), { rong: 4000, cao: 3000 });
  assert.equal(tm.kichThuocAnh(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
  assert.equal(tm.kichThuocAnh(Buffer.alloc(5)), null);
  assert.equal(tm.kichThuocAnh("khong-phai-buffer"), null);
});

test("laAnhDan: chỉ file đúng mẫu tên ảnh dán nằm ngay trong thư mục ảnh dán", () => {
  const thuMuc = path.join(tam, "anh-dan-kt");
  const ten = "anh-dan-20261213-103000-abcdef.png";
  assert.equal(tm.laAnhDan(thuMuc, path.join(thuMuc, ten)), true);
  assert.equal(tm.laAnhDan(thuMuc, path.join(thuMuc, "cua-nguoi-dung.png")), false);
  assert.equal(tm.laAnhDan(thuMuc, path.join(tam, ten)), false);
  assert.equal(tm.laAnhDan(thuMuc, path.join(thuMuc, "con", ten)), false);
  assert.equal(tm.laAnhDan(thuMuc, null), false);
});
