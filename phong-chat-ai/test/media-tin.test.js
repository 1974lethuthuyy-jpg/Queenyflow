// Kiểm thử renderer/media-tin.js (phần thuần): tìm ảnh / video AI gửi trong chữ trả lời — cú pháp ![…](đường dẫn),
// đường dẫn trần (Windows có dấu cách, POSIX, file:///), bỏ khối code, bỏ ảnh trên mạng, bỏ trùng.
const test = require("node:test");
const assert = require("node:assert");
const { timDuongMedia, laDuongTrenMay } = require("../renderer/media-tin.js");

const tim = (s) => timDuongMedia(s).map((x) => [x.duong, x.nguon, x.alt]);

test("cú pháp ảnh Markdown với đường dẫn trên máy (có dấu cách / ngoặc trong <…>)", () => {
  assert.deepEqual(tim("Đã chụp: ![ảnh chụp](C:\\Users\\An\\Desktop\\shot.png) xong."), [["C:\\Users\\An\\Desktop\\shot.png", "md", "ảnh chụp"]]);
  assert.deepEqual(tim("![y](<C:\\Thư mục (1)\\z.png>)"), [["C:\\Thư mục (1)\\z.png", "md", "y"]]);
  assert.deepEqual(tim("![](file:///C:/a/b.mp4)"), [["file:///C:/a/b.mp4", "md", ""]]);
  assert.deepEqual(tim("![v](/home/an/v.webm)"), [["/home/an/v.webm", "md", "v"]]);
  assert.deepEqual(tim("![x](https://example.com/a.png) ![y](a.png) ![z](C:\\a\\ghi-chu.txt)"), [], "ảnh trên mạng / đường dẫn tương đối / không phải media: bỏ");
});

test("đường dẫn trần: Windows (cả dấu cách), trong `code` / \"…\" / (…), POSIX, file:///", () => {
  assert.deepEqual(tim("Lưu tại C:\\Users\\An\\My Pictures\\a b.png rồi nhé. Và C:\\x\\v.mp4."), [
    ["C:\\Users\\An\\My Pictures\\a b.png", "tran", ""],
    ["C:\\x\\v.mp4", "tran", ""],
  ]);
  assert.deepEqual(tim('Xem `C:\\Users\\An\\a.jpg` và "D:\\Phim\\b.MOV"'), [
    ["C:\\Users\\An\\a.jpg", "tran", ""],
    ["D:\\Phim\\b.MOV", "tran", ""],
  ]);
  assert.deepEqual(tim("Đường dẫn: (C:\\a\\anh.png)."), [["C:\\a\\anh.png", "tran", ""]]);
  assert.deepEqual(tim("ảnh ở /home/an/x.png, video file:///C:/a/b.webm."), [
    ["file:///C:/a/b.webm", "tran", ""],
    ["/home/an/x.png", "tran", ""],
  ]);
  assert.deepEqual(tim("C:/Users/An/nhac.mp3"), [["C:/Users/An/nhac.mp3", "tran", ""]]);
});

test("bỏ khối ```code```, bỏ trùng (kể cả trong ![]()), tối đa 12", () => {
  assert.deepEqual(tim("```\ncp C:\\a\\x.png D:\\b\\y.png\n```\nxong"), []);
  assert.deepEqual(tim("![a](C:\\a\\x.png) rồi C:\\a\\x.png và c:\\A\\X.PNG"), [["C:\\a\\x.png", "md", "a"]]);
  const nhieu = Array.from({ length: 20 }, (_, i) => `C:\\a\\${i}.png`).join(" ");
  assert.equal(timDuongMedia(nhieu).length, 12);
});

test("không nhận: không phải media, http, đường dẫn tương đối, ổ đĩa giữa từ", () => {
  assert.deepEqual(tim("notes.txt, abc/def.png, ./a.png, https://x.com/a.png, xC:\\a.png, C:\\a\\b.exe"), []);
  assert.equal(laDuongTrenMay("C:\\a.png"), true);
  assert.equal(laDuongTrenMay("/a.png"), true);
  assert.equal(laDuongTrenMay("//may/a.png"), false);
  assert.equal(laDuongTrenMay("https://a/b.png"), false);
  assert.equal(laDuongTrenMay("<C:\\a b.png>"), true);
});

test("POSIX có dấu cách: trong `…` / \"…\" và cả để trần (ứng viên dài hơn)", () => {
  assert.deepEqual(tim("Ảnh: `/Users/an/Ảnh chụp/a b.png` nhé"), [["/Users/an/Ảnh chụp/a b.png", "tran", ""]]);
  assert.deepEqual(tim('Xem "/home/an/My Videos/v 1.mp4".'), [["/home/an/My Videos/v 1.mp4", "tran", ""]]);
  assert.deepEqual(tim("Video quay được: /tmp/tep/clip thu.webm"), [["/tmp/tep/clip thu.webm", "tran", ""]]);
});

test("chữ dài bất thường (log, dữ liệu, chữ cố tình gây chậm): tìm xong nhanh, không treo giao diện", () => {
  const ca = [
    " /" + "a/".repeat(5000) + "!",
    "file:///a".repeat(12000),
    "![](/a".repeat(16000),
    "![](<a".repeat(16000),
    "![".repeat(50000),
    "C:\\" + "a\\".repeat(30000) + "!",
    "ảnh / video / âm thanh, tệp / thư mục và / hoặc ".repeat(1600),
    " /a /b.pngx".repeat(4000),
    (" /a /b.pngx".repeat(270) + "\n").repeat(40),
    ("![](/a".repeat(480) + "\n").repeat(40),
  ];
  for (const s of ca) {
    const t = performance.now();
    timDuongMedia(s);
    const ms = performance.now() - t;
    assert.ok(ms < 400, `${JSON.stringify(s.slice(0, 20))}… (${s.length} ký tự): ${Math.round(ms)} ms`);
  }
  // Đường dẫn thật trên dòng bình thường vẫn được tìm dù tin có dòng rất dài khác.
  assert.deepEqual(tim("x".repeat(5000) + "\nẢnh: C:\\a\\b.png"), [["C:\\a\\b.png", "tran", ""]]);
});

test("markdown: cú pháp ảnh / liên kết trên chữ dài bất thường vẫn vẽ nhanh", () => {
  const { render } = require("../renderer/markdown.js");
  for (const s of ["![](/a".repeat(16000), "![](<a".repeat(16000), "![".repeat(50000), "[a".repeat(50000), "[a](http://x".repeat(10000)]) {
    const t = performance.now();
    render(s);
    const ms = performance.now() - t;
    assert.ok(ms < 400, `${JSON.stringify(s.slice(0, 12))}…: ${Math.round(ms)} ms`);
  }
  assert.match(render("![ảnh](C:\\a\\b.png)"), /class="media-cho" data-duong="C:\\a\\b.png" data-alt="ảnh"/);
  assert.match(render("![y](<C:\\Thư mục (1)\\z.png>)"), /data-duong="C:\\Thư mục \(1\)\\z.png"/);
  assert.match(render("[trang](https://example.com/a)"), /<a href="https:\/\/example.com\/a"/);
});
