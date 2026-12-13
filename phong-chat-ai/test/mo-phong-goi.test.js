// Kiểm thử mo-phong/goi.js: đọc gói .json/.zip, tạo zip, tạo/đọc file .bat chạy nhanh, tham số dòng lệnh.
// Bộ kiểm tra kịch bản được tiêm bản giả (kiemTraGia) để test chỉ phụ thuộc goi.js; riêng các file mẫu trong
// mau-kich-ban/ được kiểm bằng bộ kiểm tra thật (mo-phong/kich-ban.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { zipSync, unzipSync, strToU8, strFromU8 } = require("fflate");
const { docGoi, taoGoi, taoBat, phanTichBat, phanTichThamSo, noiDungTep, GIOI_HAN } = require("../mo-phong/goi");

const THU_MUC_MAU = path.join(__dirname, "..", "mau-kich-ban");
const CO_KIEM_TRA_THAT = fs.existsSync(path.join(__dirname, "..", "mo-phong", "kich-ban.js"));

// Bản giả tối thiểu theo đặc tả: may → mảng (id mặc định "chinh"), aiChinh → nhanVat, gioiThieu bắt buộc.
function kiemTraGia(obj) {
  const loi = [];
  if (obj.dinhDang !== "kich-ban-mo-phong/1") loi.push('dinhDang: phải là "kich-ban-mo-phong/1"');
  const kb = structuredClone(obj);
  if (!Array.isArray(kb.may)) kb.may = [{ id: "chinh", ...(kb.may || {}) }];
  if (!kb.nhanVat && kb.aiChinh) kb.nhanVat = [{ id: "chinh", ...kb.aiChinh }];
  delete kb.aiChinh;
  (kb.nhanVat || []).forEach((nv, i) => {
    if (!nv.gioiThieu) loi.push(`nhanVat[${i}].gioiThieu: bắt buộc`);
  });
  return { ok: !loi.length, loi, canhBao: [], kichBan: kb };
}
const doc = (buf, ten) => docGoi(buf, ten, { kiemTraKichBan: kiemTraGia });

const KICH_BAN = {
  dinhDang: "kich-ban-mo-phong/1",
  ten: "Thử gói",
  nhanVat: [
    { id: "neon7", ten: "NEON-7", gioiThieu: "You are NEON-7." },
    { id: "neon8", ten: "NEON-8", gioiThieu: "You are NEON-8." },
  ],
  may: [
    { id: "chinh", hostname: "neon-vps-01", tep: { "/home/neon/README.md": "cũ" } },
    { id: "may-win", hostname: "OFFICE-PC", heDieuHanh: "Windows 11" },
  ],
};

const zip = (muc) =>
  Buffer.from(zipSync(Object.fromEntries(Object.entries(muc).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v]))));

test("JSON: bỏ BOM, gọi bộ kiểm tra, trả kịch bản đã chuẩn hóa", () => {
  const kq = doc(Buffer.from(`\uFEFF${JSON.stringify({ ...KICH_BAN, may: { hostname: "h" } })}`), "a.kichban.json");
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.loai, "json");
  assert.equal(kq.soTep, 0);
  assert.equal(kq.kichBan.may[0].id, "chinh");
});

test("JSON: lỗi cú pháp có dòng/cột, UTF-16, gốc không phải object, file quá lớn", () => {
  const cuPhap = doc(Buffer.from('{\n  "ten": "x",\n  "may" {}\n}'), "x.kichban.json");
  assert.equal(cuPhap.ok, false);
  assert.match(cuPhap.loi[0], /x\.kichban\.json: không phải JSON hợp lệ \(dòng 3, cột 9\)/);
  const utf16 = doc(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{"a":1}', "utf16le")]), "u.json");
  assert.match(utf16.loi[0], /UTF-16/);
  assert.match(doc(Buffer.from("[1,2]"), "m.json").loi[0], /phải là một object/);
  assert.match(doc(Buffer.alloc(GIOI_HAN.tepKichBan + 1, 0x20), "lon.json").loi[0], /lớn hơn 5 MB/);
  assert.match(doc(Buffer.from([0x7b, 0xc3, 0x28, 0x7d]), "hong.json").loi[0], /không phải văn bản UTF-8/);
});

test("JSON: bộ kiểm tra báo lỗi hoặc tự throw → ok=false, không throw ra ngoài", () => {
  const thieu = doc(Buffer.from(JSON.stringify({ ...KICH_BAN, nhanVat: [{ id: "a" }] })), "a.json");
  assert.equal(thieu.ok, false);
  assert.deepEqual(thieu.loi, ["nhanVat[0].gioiThieu: bắt buộc"]);
  const nem = docGoi(Buffer.from("{}"), "a.json", {
    kiemTraKichBan: () => {
      throw new Error("hỏng");
    },
  });
  assert.equal(nem.ok, false);
  assert.match(nem.loi[0], /hỏng/);
  assert.equal(docGoi(12345, "a.json").ok, false);
});

test("zip: tep/ vào máy đầu, may-<id>/ vào máy đó (Windows → C:\\…), thư mục rỗng, nhan-vat/<id>.md", () => {
  const kq = doc(
    zip({
      "kich-ban.json": JSON.stringify(KICH_BAN),
      "tep/home/neon/README.md": "mới",
      "tep/home/neon/projects/run.bat": "@echo off\r\necho hi\r\n",
      "tep/home/neon/notes/bom.txt": "\uFEFFcó BOM",
      "tep/home/neon/empty/": new Uint8Array(0),
      "tep\\home\\neon\\win-sep.txt": "dấu \\ trong tên",
      "may-may-win/C/Users/neon/Desktop/todo.txt": "Windows",
      "may-may-win/Users/thieu-o-dia.txt": "bỏ: máy Windows cần thư mục ổ đĩa",
      "nhan-vat/neon8.md": "# NEON-8\r\nYou are NEON-8, the writer.\r\n\r\n",
    }),
    "goi.kichban.zip",
  );
  assert.ok(kq.canhBao.some((c) => /thieu-o-dia\.txt: máy Windows cần thư mục ổ đĩa/.test(c)), kq.canhBao.join("\n"));
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.loai, "zip");
  assert.equal(kq.soTep, 5);
  const [chinh, win] = kq.kichBan.may;
  assert.equal(chinh.tep["/home/neon/README.md"], "mới");
  assert.equal(chinh.tep["/home/neon/projects/run.bat"], "@echo off\r\necho hi\r\n", "giữ nguyên CRLF");
  assert.equal(chinh.tep["/home/neon/notes/bom.txt"], "có BOM");
  assert.equal(chinh.tep["/home/neon/win-sep.txt"], "dấu \\ trong tên");
  assert.deepEqual(chinh.thuMuc, ["/home/neon/empty"]);
  assert.equal(win.tep["C:\\Users\\neon\\Desktop\\todo.txt"], "Windows");
  assert.equal(kq.kichBan.nhanVat[1].gioiThieu, "# NEON-8\nYou are NEON-8, the writer.");
  assert.equal(kq.kichBan.nhanVat[0].gioiThieu, "You are NEON-7.");
  assert.ok(kq.canhBao.some((c) => /thay nội dung "\/home\/neon\/README\.md"/.test(c)), kq.canhBao.join("\n"));
});

test("zip: nhan-vat/ bù gioiThieu còn thiếu, tương thích aiChinh (id chinh), id lạ → cảnh báo", () => {
  const goc = { dinhDang: "kich-ban-mo-phong/1", ten: "Cũ", aiChinh: { ten: "NEON-7" } };
  const kq = doc(zip({ "cu.kichban.json": JSON.stringify(goc), "nhan-vat/chinh.txt": "You are NEON-7.", "nhan-vat/khong-co.md": "x" }), "cu.zip");
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.kichBan.nhanVat[0].gioiThieu, "You are NEON-7.");
  assert.ok(kq.canhBao.some((c) => /không có nhân vật id "khong-co"/.test(c)));
});

test("zip an toàn: '..', đường dẫn tuyệt đối, máy lạ, file thừa → bỏ kèm cảnh báo; rác hệ điều hành bỏ im lặng", () => {
  const kq = doc(
    zip({
      "kich-ban.json": JSON.stringify(KICH_BAN),
      "../evil.txt": "x",
      "tep/../../etc/passwd": "x",
      "/abs.txt": "x",
      "C:/win.txt": "x",
      "may-khong-co/a.txt": "x",
      "README.md": "đọc tôi",
      "__MACOSX/tep/._a.txt": "rác",
      "tep/home/neon/.DS_Store": "rác",
    }),
    "x.zip",
  );
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.soTep, 0);
  assert.deepEqual(Object.keys(kq.kichBan.may[0].tep), ["/home/neon/README.md"]);
  const cb = kq.canhBao.join("\n");
  assert.match(cb, /Bỏ "\.\.\/evil\.txt" \(đường dẫn có "\.\."\)/);
  assert.match(cb, /Bỏ "tep\/\.\.\/\.\.\/etc\/passwd"/);
  assert.match(cb, /Bỏ "\/abs\.txt" \(đường dẫn tuyệt đối\)/);
  assert.match(cb, /Bỏ "C:\/win\.txt" \(đường dẫn tuyệt đối\)/);
  assert.match(cb, /không có máy id "khong-co"/);
  assert.match(cb, /Bỏ qua 1 file .*README\.md/);
  assert.doesNotMatch(cb, /MACOSX|DS_Store/);
});

test("zip: file nhị phân (NUL, UTF-8 sai) và văn bản > 1 MB → \"<binary: TÊN, N bytes>\"", () => {
  const lon = "a".repeat(GIOI_HAN.tepVanBan + 1);
  const kq = doc(
    zip({
      "kich-ban.json": JSON.stringify(KICH_BAN),
      "tep/home/neon/logo.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 1]),
      "tep/home/neon/latin1.txt": new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
      "tep/home/neon/big.log": lon,
      "tep/home/neon/vua.txt": "b".repeat(GIOI_HAN.tepVanBan),
    }),
    "x.zip",
  );
  const tep = kq.kichBan.may[0].tep;
  assert.equal(tep["/home/neon/logo.png"], "<binary: logo.png, 7 bytes>");
  assert.equal(tep["/home/neon/latin1.txt"], "<binary: latin1.txt, 4 bytes>");
  assert.equal(tep["/home/neon/big.log"], `<binary: big.log, ${lon.length} bytes>`);
  assert.equal(tep["/home/neon/vua.txt"].length, GIOI_HAN.tepVanBan, "đúng 1 MB vẫn là văn bản");
  assert.equal(kq.soTep, 4);
});

test("zip: thư mục bọc ngoài được dùng làm gốc; thiếu/thừa file kịch bản, zip hỏng → lỗi rõ ràng", () => {
  const boc = doc(zip({ "goi-cua-toi/kich-ban.json": JSON.stringify(KICH_BAN), "goi-cua-toi/tep/home/neon/a.txt": "A" }), "boc.zip");
  assert.equal(boc.ok, true, boc.loi.join("; "));
  assert.equal(boc.kichBan.may[0].tep["/home/neon/a.txt"], "A");
  assert.ok(boc.canhBao.some((c) => /thư mục bọc ngoài "goi-cua-toi\/"/.test(c)));
  assert.match(doc(zip({ "tep/home/a.txt": "x" }), "x.zip").loi[0], /không có file kịch bản ở gốc/);
  assert.match(doc(zip({ "a.kichban.json": "{}", "kich-ban.json": "{}" }), "x.zip").loi[0], /2 file kịch bản ở gốc/);
  assert.match(doc(zip({ "kich-ban.json": "{oops" }), "x.zip").loi[0], /kich-ban\.json: không phải JSON hợp lệ/);
  assert.match(doc(Buffer.from("PK\u0003\u0004 không phải zip thật"), "x.zip").loi[0], /zip bị hỏng/);
  assert.match(doc(Buffer.from('{"a":1}'), "doi-ten.zip").loi[0], /không phải zip/);
  assert.match(doc(zip({}), "trong.zip").loi[0], /zip bị hỏng|trống/);
});

test("zip: quá 2000 file hoặc quá 50 MB giải nén → từ chối trước khi giải nén", () => {
  const nhieu = { "kich-ban.json": JSON.stringify(KICH_BAN) };
  for (let i = 0; i < GIOI_HAN.soTep; i++) nhieu[`tep/srv/f${i}.txt`] = "x";
  const kq1 = doc(zip(nhieu), "nhieu.zip");
  assert.equal(kq1.ok, false);
  assert.match(kq1.loi[0], /2001 file, vượt giới hạn 2000/);

  const bom = Buffer.from(zipSync({ "kich-ban.json": strToU8(JSON.stringify(KICH_BAN)), "tep/srv/zero.bin": new Uint8Array(GIOI_HAN.tongGiaiNen) }, { level: 1 }));
  assert.ok(bom.length < 1024 * 1024, "zip nhỏ nhưng giải nén ra lớn");
  const kq2 = doc(bom, "bom.zip");
  assert.equal(kq2.ok, false);
  assert.match(kq2.loi[0], /vượt giới hạn 50 MB/);
});

test("taoGoi: máy đầu → tep/, máy khác → may-<id>/, đọc lại ra đúng file; không đổi kịch bản gốc", () => {
  const kb = structuredClone(KICH_BAN);
  kb.may[0].tep["/home/neon/run.bat"] = "@echo off\r\n";
  kb.may[0].tep["/home/neon/logo.png"] = "<binary: logo.png, 7 bytes>";
  kb.may[1].tep = { "C:\\Users\\neon\\a.txt": "win" };
  const truoc = JSON.stringify(kb);
  const buf = taoGoi(kb, { mtime: new Date("2026-03-02T09:00:00Z") });
  assert.ok(Buffer.isBuffer(buf));
  assert.equal(JSON.stringify(kb), truoc);

  const muc = unzipSync(buf);
  assert.deepEqual(Object.keys(muc).sort(), [
    "kich-ban.json",
    "may-may-win/C/Users/neon/a.txt",
    "tep/home/neon/README.md",
    "tep/home/neon/logo.png",
    "tep/home/neon/run.bat",
  ]);
  const json = JSON.parse(strFromU8(muc["kich-ban.json"]));
  assert.equal(json.may[0].tep, undefined, "file đã ra tep/");
  assert.equal(json.may[1].tep, undefined);

  const lai = doc(buf, "lai.kichban.zip");
  assert.equal(lai.ok, true, lai.loi.join("; "));
  assert.deepEqual(lai.kichBan.may[0].tep, kb.may[0].tep);
  assert.deepEqual(lai.kichBan.may[1].tep, kb.may[1].tep);
  assert.deepEqual(taoGoi(kb, { mtime: new Date("2026-03-02T09:00:00Z") }), buf, "cùng mtime → cùng nội dung");
  assert.throws(() => taoGoi(null), /phải là một object/);
});

test("taoBat: CRLF, chcp 65001, start \"\" \"<app>\", %~dp0 khi kịch bản cùng thư mục, nhân đôi %", () => {
  const bat = taoBat({
    duongDanApp: "C:\\Program Files\\Phong chat AI\\Phong chat AI.exe",
    duongDanKichBan: "D:\\Mô phỏng\\Ba AI 100%.kichban.json",
    thuMucBat: "d:\\mô phỏng",
    ten: "Ba AI & 100%",
    tuyChon: { chay: true, cheDo: "thuc", tocDo: 600, ai: { neon7: "claude", neon8: "Gemini" }, giaLap: "gpt" },
  });
  assert.ok(!/[^\r]\n/.test(bat), "mọi dòng kết thúc bằng CRLF");
  const dong = bat.split("\r\n");
  assert.equal(dong[0], "@echo off");
  assert.equal(dong[1], "chcp 65001 >nul");
  assert.match(dong[2], /^rem .*"Ba AI 100%%"/);
  assert.equal(
    dong.find((d) => d.startsWith("start ")),
    'start "" "C:\\Program Files\\Phong chat AI\\Phong chat AI.exe" --mo-phong="%~dp0Ba AI 100%%.kichban.json" --chay --thoi-gian=thuc --toc-do=600 --ai=neon7=claude,neon8=gemini --gia-lap=gpt',
  );
  const khongDau = taoBat({ duongDanKichBan: "Đà Nẵng.kichban.json", ten: "Công ty nhỏ ở Đà Nẵng" }).split("\r\n");
  assert.ok(khongDau.some((d) => d === 'rem Chay nhanh mo phong "Cong ty nho o Da Nang" trong Ultraconnector.'), khongDau[2]);
  const coDau = khongDau.filter((d) => [...d].some((c) => c.charCodeAt(0) > 126));
  assert.deepEqual(coDau.map((d) => d.slice(0, 5)), ["start"], "chỉ dòng start được có chữ không phải ASCII (đường dẫn)");
  const xa = taoBat({ duongDanApp: "C:\\app.exe", duongDanKichBan: "E:\\khac\\a.kichban.zip", thuMucBat: "D:\\bat" });
  assert.match(xa, /--mo-phong="E:\\khac\\a\.kichban\.zip"\r\n$/);
  const con = taoBat({ duongDanApp: "C:\\app.exe", duongDanKichBan: "D:\\bat\\kb\\a.json", duongDanBat: "D:\\bat\\CHAY.bat" });
  assert.match(con, /--mo-phong="%~dp0kb\\a\.json"/);
  assert.match(taoBat({ duongDanApp: "C:\\app.exe", duongDanKichBan: "./kb/a.json" }), /--mo-phong="%~dp0kb\\a\.json"/);
});

test("taoBat: không có đường dẫn app → khối tự tìm app; tùy chọn/đường dẫn sai → throw", () => {
  const bat = taoBat({ duongDanKichBan: "ba-ai.kichban.json", tuyChon: { chay: true } });
  assert.match(bat, /for %%A in \("%~dp0Ultraconnector\.exe" "%~dp0\.\.\\Ultraconnector\.exe" "%LOCALAPPDATA%\\Programs\\xom-tro-ai\\Ultraconnector\.exe" "%~dp0Xom Tro AI\.exe" "%~dp0\.\.\\Xom Tro AI\.exe" "%LOCALAPPDATA%\\Programs\\xom-tro-ai\\Xom Tro AI\.exe"\)/);
  assert.match(bat, /start "" "%APP%" --mo-phong="%~dp0ba-ai\.kichban\.json" --chay\r\n$/);
  assert.throws(() => taoBat({ duongDanKichBan: 'a"b.json' }), /không hợp lệ/);
  assert.throws(() => taoBat({ duongDanKichBan: "a.json", duongDanApp: "C:\\a\nb.exe" }), /không hợp lệ/);
  assert.throws(() => taoBat({}), /thiếu duongDanKichBan/);
  assert.throws(() => taoBat({ duongDanKichBan: "a.json", tuyChon: { cheDo: "nhanh" } }), /cheDo/);
  assert.throws(() => taoBat({ duongDanKichBan: "a.json", tuyChon: { tocDo: 0 } }), /tocDo/);
  assert.throws(() => taoBat({ duongDanKichBan: "a.json", tuyChon: { ai: { neon7: "llama" } } }), /ai\.neon7/);
  assert.doesNotMatch(taoBat({ duongDanKichBan: "a.json", tuyChon: { cheDo: undefined, tocDo: null, ai: {} } }), /--thoi-gian|--toc-do|--ai/);
});

test("phanTichBat: đọc lại đúng file do taoBat tạo (có và không có đường dẫn app)", () => {
  const tuyChon = { chay: true, cheDo: "thuc", tocDo: 60, ai: { neon7: "claude", neon8: "gemini" }, aiGiaLap: "gpt" };
  const co = phanTichBat(taoBat({ duongDanApp: "C:\\A\\Phong chat AI.exe", duongDanKichBan: "C:\\K\\100%.kichban.json", thuMucBat: "C:\\K", tuyChon }));
  assert.equal(co.ok, true, co.loi.join("; "));
  assert.equal(co.duongDanApp, "C:\\A\\Phong chat AI.exe");
  assert.equal(co.duongDanKichBan, "100%.kichban.json");
  assert.equal(co.tuongDoi, true);
  assert.deepEqual(co.tuyChon, tuyChon);

  const khong = phanTichBat(taoBat({ duongDanKichBan: "sub\\ba-ai.kichban.json", tuyChon: { chay: true } }), { thuMucBat: __dirname });
  assert.equal(khong.ok, true, khong.loi.join("; "));
  assert.equal(khong.duongDanApp, "%APP%");
  assert.equal(khong.duongDanKichBan, path.join(__dirname, "sub", "ba-ai.kichban.json"));
  assert.deepEqual(khong.tuyChon, { chay: true });
});

test("phanTichBat: file viết tay — start có tiêu đề và /min, call, gọi thẳng exe, biến set, dòng nối ^, chú thích", () => {
  const tay = [
    "@echo off",
    "rem start \"\" \"C:\\cu.exe\" --mo-phong \"cu.json\"",
    ':: --mo-phong "cung-bo-qua.json"',
    'echo Dùng --mo-phong "x.json" để mở',
    'set "KB=%~dp0kich ban\\shop.kichban.json"',
    "set APP=C:\\Apps\\PCA\\Phong chat AI.exe",
    'start "Mô phỏng" /min /d "%~dp0" "%APP%" --mo-phong "%KB%" ^',
    "  --thoi-gian thuc --toc-do 720 & exit",
  ].join("\r\n");
  const kq = phanTichBat(tay);
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.duongDanApp, "C:\\Apps\\PCA\\Phong chat AI.exe");
  assert.equal(kq.duongDanKichBan, "kich ban/shop.kichban.json");
  assert.deepEqual(kq.tuyChon, { cheDo: "thuc", tocDo: 720 });

  const call = phanTichBat('call "D:\\PCA\\Phong chat AI.exe" --mo-phong="D:\\kb\\a.kichban.zip" --chay --la');
  assert.equal(call.duongDanApp, "D:\\PCA\\Phong chat AI.exe");
  assert.equal(call.duongDanKichBan, "D:\\kb\\a.kichban.zip");
  assert.equal(call.tuongDoi, false);
  assert.deepEqual(call.canhBao, ["Bỏ qua tham số lạ: --la"]);

  const thang = phanTichBat(Buffer.from('\uFEFF"C:\\PCA\\Phong chat AI.exe" --mo-phong kb.json --thoi-gian ảo\n'));
  assert.equal(thang.duongDanKichBan, "kb.json");
  assert.equal(thang.tuongDoi, true);
  assert.equal(thang.tuyChon.cheDo, "ao");
});

test("phanTichBat: giá trị sai → loi; không có --mo-phong → ok=false", () => {
  const sai = phanTichBat('start "" "a.exe" --mo-phong "a.json" --thoi-gian nhanh --toc-do 0 --ai neon7 --gia-lap llama');
  assert.equal(sai.ok, false);
  assert.equal(sai.loi.length, 4, sai.loi.join("\n"));
  assert.equal(sai.duongDanKichBan, "a.json");
  const thieu = phanTichBat('start "" "a.exe" --mo-phong');
  assert.equal(thieu.ok, false);
  assert.match(thieu.loi[0], /--mo-phong thiếu giá trị/);
  const khong = phanTichBat("@echo off\r\necho xin chao\r\npause\r\n");
  assert.equal(khong.ok, false);
  assert.equal(khong.duongDanKichBan, null);
  assert.match(khong.loi[0], /Không tìm thấy dòng mở app/);
  assert.equal(phanTichBat(undefined).ok, false);
});

test("DeepSeek: --ai / --gia-lap / taoBat nhận deepseek; lỗi liệt kê đủ 4 AI", () => {
  const kq = phanTichThamSo(["app", "--mo-phong", "a.kichban.json", "--ai", "neon7=DeepSeek,neon8=gpt", "--gia-lap", "deepseek"]);
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.deepEqual(kq.tuyChon, { ai: { neon7: "deepseek", neon8: "gpt" }, aiGiaLap: "deepseek" });
  // argv bị Chromium xếp lại: giá trị rời "deepseek" vẫn ghép đúng vào --gia-lap.
  const xepLai = phanTichThamSo(["app", "--mo-phong", "--gia-lap", "a.kichban.json", "deepseek"]);
  assert.equal(xepLai.tuyChon.aiGiaLap, "deepseek");
  const sai = phanTichThamSo(["app", "--mo-phong", "a.kichban.json", "--ai", "neon7=mistral", "--gia-lap", "mistral"]);
  assert.equal(sai.ok, false);
  assert.deepEqual(sai.loi, [
    '--ai: "neon7=mistral" phải có dạng <id nhân vật>=claude|gemini|gpt|deepseek (ví dụ neon7=claude).',
    '--gia-lap phải là claude, gemini, gpt hoặc deepseek (đang là "mistral").',
  ]);
  const bat = taoBat({ duongDanKichBan: "a.kichban.json", tuyChon: { ai: { neon7: "deepseek" }, aiGiaLap: "deepseek" } });
  assert.match(bat, /--ai=neon7=deepseek --gia-lap=deepseek/);
  assert.deepEqual(phanTichBat(bat).tuyChon, { ai: { neon7: "deepseek" }, aiGiaLap: "deepseek" });
  assert.throws(() => taoBat({ duongDanKichBan: "a.json", tuyChon: { aiGiaLap: "mistral" } }), /aiGiaLap phải là claude, gemini, gpt hoặc deepseek/);
  assert.throws(() => taoBat({ duongDanKichBan: "a.json", tuyChon: { ai: { neon7: "mistral" } } }), /\(claude, gemini, gpt hoặc deepseek\)/);
});

test("phanTichThamSo: dạng cách, dạng =, argv bị Chromium xếp lại, file đứng riêng, cờ lạ bỏ qua", () => {
  const thuong = phanTichThamSo(["C:\\PCA\\Phong chat AI.exe", "--mo-phong", "C:\\K\\a.kichban.json", "--chay", "--thoi-gian", "thuc", "--toc-do", "60", "--ai", "neon7=claude,neon8=gemini", "--gia-lap", "gpt"]);
  const mong = { chay: true, cheDo: "thuc", tocDo: 60, ai: { neon7: "claude", neon8: "gemini" }, aiGiaLap: "gpt" };
  assert.equal(thuong.ok, true, thuong.loi.join("; "));
  assert.equal(thuong.duongDanKichBan, "C:\\K\\a.kichban.json");
  assert.deepEqual(thuong.tuyChon, mong);

  const bang = phanTichThamSo(["app", "--mo-phong=C:\\K b\\a.kichban.json", "--chay", "--thoi-gian=thuc", "--toc-do=60", "--ai=neon7=claude,neon8=gemini", "--gia-lap=gpt", "--allow-file-access-from-files"]);
  assert.equal(bang.duongDanKichBan, "C:\\K b\\a.kichban.json");
  assert.deepEqual(bang.tuyChon, mong);
  assert.deepEqual(bang.canhBao, []);

  // second-instance: Chromium đưa mọi cờ lên trước, giá trị rời ra cuối
  const xepLai = phanTichThamSo(["app", "--mo-phong", "--chay", "--thoi-gian", "--toc-do", "--ai", "--gia-lap", "--original-process-start-time=1", "C:\\K\\a.kichban.json", "thuc", "60", "neon7=claude,neon8=gemini", "gpt"]);
  assert.equal(xepLai.ok, true, xepLai.loi.join("; "));
  assert.equal(xepLai.duongDanKichBan, "C:\\K\\a.kichban.json");
  assert.deepEqual(xepLai.tuyChon, mong);

  assert.equal(phanTichThamSo(["electron", ".", "--mo-phong", "kb.json"]).duongDanKichBan, "kb.json");
  assert.equal(phanTichThamSo(["app", "D:\\kb\\shop.kichban.zip"]).duongDanKichBan, "D:\\kb\\shop.kichban.zip");
  const trong = phanTichThamSo(["app", "--inspect", "."]);
  assert.deepEqual(trong, { ok: true, loi: [], canhBao: [], duongDanKichBan: null, tuyChon: {} });
  assert.equal(phanTichThamSo(undefined).duongDanKichBan, null);
  const sai = phanTichThamSo(["app", "--mo-phong", "a.json", "--toc-do", "nhanh"]);
  assert.equal(sai.ok, false);
  assert.match(sai.loi[0], /--toc-do/);
});

test("noiDungTep: văn bản giữ nguyên (bỏ BOM, giữ CRLF), nhị phân → mô tả", () => {
  assert.equal(noiDungTep(Buffer.from("\uFEFFa\r\nb"), "x.txt"), "a\r\nb");
  assert.equal(noiDungTep(Buffer.from([1, 0, 2]), "C:\\a\\b.dat"), "<binary: b.dat, 3 bytes>");
  assert.equal(noiDungTep("chuỗi", "s.txt"), "chuỗi");
});

test("file mẫu trong mau-kich-ban/ qua được bộ kiểm tra thật", { skip: CO_KIEM_TRA_THAT ? false : "chưa có mo-phong/kich-ban.js" }, () => {
  const ds = fs.readdirSync(THU_MUC_MAU).filter((f) => /\.kichban\.(json|zip)$/i.test(f));
  assert.ok(ds.length >= 6, `chỉ thấy ${ds.length} file mẫu`);
  for (const f of ds) {
    const kq = docGoi(fs.readFileSync(path.join(THU_MUC_MAU, f)), f);
    assert.equal(kq.ok, true, `${f}: ${kq.loi.join("; ")}`);
    if (f.endsWith(".zip")) {
      assert.ok(kq.soTep >= 5, `${f}: soTep = ${kq.soTep}`);
      assert.ok(kq.kichBan.nhanVat.every((n) => n.gioiThieu.length > 200), `${f}: gioiThieu lấy từ nhan-vat/*.md`);
    }
  }
  const thuMucGoi = path.join(THU_MUC_MAU, "goi-cong-ty-nho");
  const tuThuMuc = docGoi(fs.readFileSync(path.join(thuMucGoi, "kich-ban.json")), "kich-ban.json");
  assert.equal(tuThuMuc.ok, true, `goi-cong-ty-nho/kich-ban.json: ${tuThuMuc.loi.join("; ")}`);
});

test("chay-nhanh-mau.bat trỏ tới một file mẫu có thật, có --chay", () => {
  const p = path.join(THU_MUC_MAU, "chay-nhanh-mau.bat");
  const text = fs.readFileSync(p, "utf8");
  assert.ok(!text.startsWith("\uFEFF"), "không có BOM (cmd sẽ đọc sai dòng đầu)");
  assert.ok(!/[^\r]\n/.test(text), "CRLF");
  const kq = phanTichBat(text, { thuMucBat: THU_MUC_MAU });
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.tuyChon.chay, true);
  assert.equal(kq.duongDanKichBan, path.join(THU_MUC_MAU, "ba-ai-nuoi-server.kichban.json"));
  assert.ok(fs.existsSync(kq.duongDanKichBan));
});

// ---------------------------------------------------------------- zip dị dạng / độc hại (đợt soát lỗi)

const { Worker } = require("node:worker_threads");
const KY_EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

// Các mục trong mục lục (central directory) của một zip: { ten, cd, lh } — cd/lh là vị trí header trung tâm/cục bộ.
function mucLucThu(buf) {
  const e = buf.lastIndexOf(KY_EOCD);
  const ra = [];
  for (let o = buf.readUInt32LE(e + 16), i = 0; i < buf.readUInt16LE(e + 10); i++) {
    const dTen = buf.readUInt16LE(o + 28);
    ra.push({ ten: buf.toString("latin1", o + 46, o + 46 + dTen), cd: o, lh: buf.readUInt32LE(o + 42) });
    o += 46 + dTen + buf.readUInt16LE(o + 30) + buf.readUInt16LE(o + 32);
  }
  return ra;
}

// Sửa header của mục `ten` (cả trung tâm lẫn cục bộ): cỡ khai báo, cờ (bit 0 mật khẩu, bit 11 UTF-8), tên (cùng độ dài).
function suaMuc(buf, ten, { coThat, datCo, xoaCo, tenMoi } = {}) {
  const m = mucLucThu(buf).find((x) => x.ten === Buffer.from(ten, "utf8").toString("latin1"));
  assert.ok(m, `không có mục ${ten}`);
  if (coThat !== undefined) {
    buf.writeUInt32LE(coThat, m.cd + 24);
    buf.writeUInt32LE(coThat, m.lh + 22);
  }
  for (const [o, cs] of [[m.cd + 8, 0], [m.lh + 6, 0]]) {
    let co = buf.readUInt16LE(o + cs);
    if (datCo) co |= datCo;
    if (xoaCo) co &= ~xoaCo;
    buf.writeUInt16LE(co, o + cs);
  }
  if (tenMoi) {
    assert.equal(tenMoi.length, buf.readUInt16LE(m.cd + 28), "tên mới phải cùng số byte");
    tenMoi.copy(buf, m.cd + 46);
    tenMoi.copy(buf, m.lh + 30);
  }
  return buf;
}

// Zip ZIP64 mà mục có cỡ 0xFFFFFFFF nhưng KHÔNG có trường ZIP64 (id 1): unzipSync của fflate lặp vô tận với file này.
function zip64ThieuTruong() {
  const z = Buffer.from(zipSync({ "kich-ban.json": strToU8("{}") }, { level: 0 }));
  const e = z.lastIndexOf(KY_EOCD);
  z.writeUInt32LE(0xffffffff, mucLucThu(z)[0].cd + 20);
  const ban64 = Buffer.alloc(56);
  ban64.writeUInt32LE(0x06064b50, 0);
  ban64.writeBigUInt64LE(44n, 4);
  ban64.writeBigUInt64LE(1n, 24);
  ban64.writeBigUInt64LE(1n, 32);
  ban64.writeBigUInt64LE(BigInt(z.readUInt32LE(e + 12)), 40);
  ban64.writeBigUInt64LE(BigInt(z.readUInt32LE(e + 16)), 48);
  const dinhVi = Buffer.alloc(20);
  dinhVi.writeUInt32LE(0x07064b50, 0);
  dinhVi.writeBigUInt64LE(BigInt(e), 8);
  dinhVi.writeUInt32LE(1, 16);
  const cuoi = Buffer.from(z.subarray(e));
  cuoi.writeUInt16LE(0xffff, 8);
  cuoi.writeUInt16LE(0xffff, 10);
  return Buffer.concat([z.subarray(0, e), ban64, dinhVi, cuoi]);
}

// Chạy docGoi trong worker: nếu có vòng lặp vô tận thì test báo lỗi sau hanMs thay vì treo cả bộ test.
function docGoiCoHanGio(buf, ten, hanMs = 5000) {
  return new Promise((resolve, reject) => {
    const ma = `const { parentPort, workerData: d } = require("node:worker_threads");
      parentPort.postMessage(require(d.goi).docGoi(Buffer.from(d.buf), d.ten, { kiemTraKichBan: (o) => ({ ok: true, loi: [], canhBao: [], kichBan: o }) }));`;
    const w = new Worker(ma, { eval: true, workerData: { goi: require.resolve("../mo-phong/goi"), buf, ten } });
    const hen = setTimeout(() => {
      w.terminate();
      reject(new Error(`docGoi chạy quá ${hanMs} ms (treo?)`));
    }, hanMs);
    w.once("message", (kq) => {
      clearTimeout(hen);
      w.terminate();
      resolve(kq);
    });
    w.once("error", (e) => {
      clearTimeout(hen);
      reject(e);
    });
  });
}

test("zip ZIP64 dị dạng (cỡ 0xFFFFFFFF, thiếu trường ZIP64) → báo hỏng ngay, không treo", async () => {
  const kq = await docGoiCoHanGio(zip64ThieuTruong(), "x.kichban.zip");
  assert.equal(kq.ok, false);
  assert.match(kq.loi[0], /zip bị hỏng/);
});

test("zip bomb: file khai báo cỡ nhỏ nhưng giải nén ra lớn hơn → từ chối cả gói (không giải nén hết)", () => {
  const buf = zip({ "kich-ban.json": JSON.stringify(KICH_BAN), "tep/srv/nho.txt": new Uint8Array(8 * 1024 * 1024) });
  suaMuc(buf, "tep/srv/nho.txt", { coThat: 10 });
  const kq = doc(buf, "bom.zip");
  assert.equal(kq.ok, false);
  assert.match(kq.loi[0], /"tep\/srv\/nho\.txt".*lớn hơn cỡ khai báo/);
  const kb = zip({ "kich-ban.json": `${JSON.stringify(KICH_BAN)}${" ".repeat(100000)}` });
  suaMuc(kb, "kich-ban.json", { coThat: 50 });
  assert.match(doc(kb, "kb.zip").loi[0], /lớn hơn cỡ khai báo/);
});

test("zip có mật khẩu: kịch bản → lỗi rõ ràng; file khác → <binary> kèm cảnh báo", () => {
  const a = suaMuc(zip({ "kich-ban.json": JSON.stringify(KICH_BAN), "tep/home/neon/bi-mat.txt": "x" }), "tep/home/neon/bi-mat.txt", { datCo: 1 });
  const kq = doc(a, "a.zip");
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.kichBan.may[0].tep["/home/neon/bi-mat.txt"], "<binary: bi-mat.txt, 1 bytes>");
  assert.ok(kq.canhBao.some((c) => /bi-mat\.txt.*mật khẩu/.test(c)), kq.canhBao.join("\n"));
  const b = suaMuc(zip({ "kich-ban.json": JSON.stringify(KICH_BAN) }), "kich-ban.json", { datCo: 1 });
  assert.match(doc(b, "b.zip").loi[0], /kich-ban\.json.*mật khẩu/);
});

test("zip: tên tiếng Việt — UTF-8 không bật cờ, bảng mã Windows-1258, NFD của macOS, trường Unicode Path (0x7075)", () => {
  const tenUtf8 = "tep/home/neon/ghi-chú.txt";
  const tenNfd = "tep/home/neon/ba\u0301o-ca\u0301o.txt";
  const unicodePath = new Uint8Array([1, 0, 0, 0, 0, ...Buffer.from("tep/home/neon/đơn hàng.txt", "utf8")]);
  const buf = Buffer.from(
    zipSync({
      "kich-ban.json": strToU8(JSON.stringify(KICH_BAN)),
      [tenUtf8]: strToU8("a"),
      "tep/home/neon/tiXXng.txt": strToU8("b"),
      [tenNfd]: strToU8("c"),
      "tep/home/neon/don hang.txt": [strToU8("d"), { extra: { 0x7075: unicodePath } }],
    }),
  );
  suaMuc(buf, tenUtf8, { xoaCo: 0x800 }); // như zip của Linux / 7-Zip cũ: byte UTF-8 nhưng không bật cờ
  suaMuc(buf, "tep/home/neon/tiXXng.txt", { tenMoi: Buffer.from("tep/home/neon/ti\xea\xecng.txt", "latin1") }); // "tiếng" trong cp1258
  const kq = doc(buf, "ten.zip");
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.deepEqual(Object.keys(kq.kichBan.may[0].tep).sort(), [
    "/home/neon/README.md",
    "/home/neon/báo-cáo.txt",
    "/home/neon/ghi-chú.txt",
    "/home/neon/tiếng.txt",
    "/home/neon/đơn hàng.txt",
  ]);
});

test("zip: đường dẫn trùng trong gói (tep/a.txt và tep\\a.txt) → đếm 1 file, cảnh báo trùng; chỉ thư mục RỖNG vào thuMuc", () => {
  const kq = doc(
    zip({
      "kich-ban.json": JSON.stringify(KICH_BAN),
      "tep/": new Uint8Array(0),
      "tep/home/": new Uint8Array(0),
      "tep/home/neon/": new Uint8Array(0),
      "tep/home/neon/a.txt": "1",
      "tep\\home\\neon\\a.txt": "2",
      "tep/home/neon/rong/": new Uint8Array(0),
    }),
    "trung.zip",
  );
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.soTep, 1);
  assert.equal(kq.kichBan.may[0].tep["/home/neon/a.txt"], "2", "mục sau ghi đè mục trước, như khi giải nén");
  assert.ok(kq.canhBao.some((c) => /trùng đường dẫn/.test(c)), kq.canhBao.join("\n"));
  assert.ok(!kq.canhBao.some((c) => /khai báo trong file kịch bản/.test(c)), "không phải ghi đè file của kịch bản");
  assert.deepEqual(kq.kichBan.may[0].thuMuc, ["/home/neon/rong"]);
});

test("zip: nhan-vat/<ID>.md không phân biệt hoa thường; file lồng sâu trong nhan-vat/ có cảnh báo riêng", () => {
  const kq = doc(zip({ "kich-ban.json": JSON.stringify(KICH_BAN), "nhan-vat/NEON8.md": "You are NEON-8, long intro.", "nhan-vat/cu/neon7.md": "x" }), "nv.zip");
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.kichBan.nhanVat[1].gioiThieu, "You are NEON-8, long intro.");
  assert.ok(kq.canhBao.some((c) => /nhan-vat\/cu\/neon7\.md.*ngay trong thư mục nhan-vat/.test(c)), kq.canhBao.join("\n"));
  assert.ok(!kq.canhBao.some((c) => /không nằm trong tep\//.test(c)), kq.canhBao.join("\n"));
});

test("JSON: UTF-16 không BOM, ANSI, file trống → thông báo dễ hiểu kèm cách sửa", () => {
  assert.match(doc(Buffer.from('{"a":1}', "utf16le"), "u.json").loi[0], /UTF-16/);
  assert.match(doc(Buffer.from([0x7b, 0x22, 0x74, 0xea, 0x6e, 0x22, 0x7d]), "ansi.json").loi[0], /UTF-8.*Save As/);
  assert.match(doc(Buffer.alloc(0), "trong.json").loi[0], /trống/);
});

test("taoGoi: đường dẫn Linux có \\ hoặc ký tự cấm trên Windows → giữ trong kich-ban.json (zip không thoát thư mục khi giải nén)", () => {
  const kb = structuredClone(KICH_BAN);
  kb.may[0].tep = {
    "/home/neon/ok.txt": "ok",
    "/home/neon/a\\..\\..\\..\\Windows\\evil.txt": "x",
    "/home/neon/C:\\temp\\b.txt": "y",
    "/home/neon/what?.txt": "z",
    "/home/neon/CON": "w",
    "/home/neon/cham.": "v",
  };
  const muc = Object.keys(unzipSync(taoGoi(kb)));
  assert.ok(muc.every((m) => !/[\\:?*"<>|]/.test(m) && !/(^|\/)(con|cham\.)$/i.test(m)), muc.join(", "));
  assert.ok(muc.includes("tep/home/neon/ok.txt"));
  const json = JSON.parse(strFromU8(unzipSync(taoGoi(kb))["kich-ban.json"]));
  assert.equal(Object.keys(json.may[0].tep).length, 5);
  const lai = doc(taoGoi(kb), "lai.zip");
  assert.deepEqual(lai.kichBan.may[0].tep, kb.may[0].tep, "đọc lại đủ và đúng mọi file");
});

// ---------------------------------------------------------------- .bat / argv (đợt soát lỗi)

test("phanTichBat: lệnh nối bằng & && ||, chuyển hướng 2>&1 >nul, khối if (…) else (…), start /d\"…\" dính liền, %CD%", () => {
  const noi = phanTichBat('cd /d "%~dp0" && start "" "C:\\A\\Phong chat AI.exe" --mo-phong="kb.json" --chay >nul 2>&1');
  assert.equal(noi.ok, true, noi.loi.join("; "));
  assert.equal(noi.duongDanApp, "C:\\A\\Phong chat AI.exe");
  assert.equal(noi.duongDanKichBan, "kb.json");
  assert.deepEqual(noi.tuyChon, { chay: true });
  assert.deepEqual(noi.canhBao, []);

  const khoi = phanTichBat('if exist "%APP%" (start "" "%APP%" --mo-phong="%~dp0kb.json" --chay) else (echo Khong thay app & pause)');
  assert.equal(khoi.duongDanKichBan, "kb.json");
  assert.deepEqual(khoi.tuyChon, { chay: true });

  const nhieuDong = phanTichBat(["@echo off", "if exist x (", '  start "" "C:\\A\\app.exe" --mo-phong kb.json --toc-do 60)', ")"].join("\r\n"));
  assert.equal(nhieuDong.duongDanKichBan, "kb.json");
  assert.deepEqual(nhieuDong.tuyChon, { tocDo: 60 });

  const d = phanTichBat('start "" /d"%~dp0" /min "C:\\A\\app.exe" --mo-phong=kb.json 2>nul --thoi-gian=thuc');
  assert.equal(d.duongDanApp, "C:\\A\\app.exe");
  assert.deepEqual(d.tuyChon, { cheDo: "thuc" });

  const quoteSet = phanTichBat('set APP="C:\\Program Files\\PCA\\app.exe"\r\nstart "" %APP% --mo-phong="%CD%\\kb\\a.kichban.json"', { thuMucBat: __dirname });
  assert.equal(quoteSet.duongDanApp, "C:\\Program Files\\PCA\\app.exe");
  assert.equal(quoteSet.duongDanKichBan, path.join(__dirname, "kb", "a.kichban.json"));
});

test("taoBat: giá trị tận cùng bằng \\ được nhân đôi trước dấu \" (CommandLineToArgvW); tắt delayed expansion", () => {
  const bat = taoBat({ duongDanApp: "C:\\e\\electron.exe", thamSoApp: ["C:\\src\\app\\"], duongDanKichBan: "a.kichban.json" });
  assert.match(bat, /start "" "C:\\e\\electron\.exe" "C:\\src\\app\\\\" --mo-phong="%~dp0a\.kichban\.json"/);
  assert.match(bat, /\r\nsetlocal DisableDelayedExpansion\r\n/);
  assert.equal(phanTichBat(bat).duongDanKichBan, "a.kichban.json");
});

test("phanTichThamSo: argv bị xếp lại mà cờ cần giá trị đứng cuối danh sách cờ → ghép theo kiểu giá trị, không lấy nhầm", () => {
  const kq = phanTichThamSo(["app", "--mo-phong", "--chay", "--toc-do", "C:\\K\\a.kichban.json", "60"]);
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.duongDanKichBan, "C:\\K\\a.kichban.json");
  assert.deepEqual(kq.tuyChon, { chay: true, tocDo: 60 });
  const ai = phanTichThamSo(["app", "--mo-phong", "--ai", "--thoi-gian", "D:\\x.kichban.zip", "neon7=gpt", "thuc"]);
  assert.equal(ai.ok, true, ai.loi.join("; "));
  assert.deepEqual(ai.tuyChon, { ai: { neon7: "gpt" }, cheDo: "thuc" });
  assert.equal(ai.duongDanKichBan, "D:\\x.kichban.zip");
  const co = phanTichThamSo(["app", "--disable-d3d11", "--force_high_performance_gpu", "--", "C:\\K\\b.kichban.json"]);
  assert.deepEqual(co, { ok: true, loi: [], canhBao: [], duongDanKichBan: "C:\\K\\b.kichban.json", tuyChon: {} });
});

test("file mẫu: trang web nói khoảng thưởng \"from X to Y\" khớp mọi việc trong kịch bản", () => {
  for (const f of fs.readdirSync(THU_MUC_MAU).filter((x) => x.endsWith(".kichban.json")).concat(["goi-cong-ty-nho/kich-ban.json"])) {
    const kb = JSON.parse(fs.readFileSync(path.join(THU_MUC_MAU, f), "utf8"));
    const thuong = [
      ...(kb.viecLam?.danhSach || []).map((v) => v.thuong),
      ...(kb.viecLam?.lapLai?.mau || []).flatMap((v) => [].concat(v.thuong)),
      ...(kb.suKien || []).filter((s) => s.loai === "viec").map((s) => s.viec.thuong),
    ];
    for (const t of kb.mang?.trangWeb || []) {
      const m = /from (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (?:USDC|USD)/i.exec(t.noiDung || "");
      if (!m) continue;
      const lech = thuong.filter((x) => x < Number(m[1]) || x > Number(m[2]));
      assert.deepEqual(lech, [], `${f}: ${t.url} nói "${m[0]}" nhưng có việc thưởng ${lech.join(", ")}`);
    }
  }
});

test("zip: đường dẫn quá sâu/quá dài → bỏ kèm cảnh báo, xử lý nhanh (không tốn thời gian bình phương theo độ sâu)", () => {
  const muc = { "kich-ban.json": JSON.stringify(KICH_BAN), "tep/home/neon/ok.txt": "ok" };
  for (let i = 0; i < 40; i++) muc[`tep/${"d/".repeat(6000)}f${i}.txt`] = "x";
  const batDau = Date.now();
  const kq = doc(zip(muc), "sau.zip");
  assert.ok(Date.now() - batDau < 3000, `mất ${Date.now() - batDau} ms`);
  assert.equal(kq.ok, true, kq.loi.join("; "));
  assert.equal(kq.soTep, 1);
  assert.ok(kq.canhBao.some((c) => /đường dẫn quá dài/.test(c)), kq.canhBao.join("\n").slice(0, 300));
});

test("phanTichBat / docGoi(.bat): biến tự nhân đôi (set A=%A%%A%) không làm nổ bộ nhớ, không throw", () => {
  const dong = ["@echo off", `set A=${"x".repeat(4000)}`];
  for (let i = 0; i < 40; i++) dong.push("set A=%A%%A%");
  dong.push('start "" "C:\\A\\app.exe" --mo-phong="%~dp0kb.json" %A%');
  const text = dong.join("\r\n");
  const kq = phanTichBat(text);
  assert.equal(kq.duongDanKichBan, "kb.json");
  const goi = docGoi(Buffer.from(text), "chay.bat");
  assert.equal(goi.ok, false);
  assert.match(goi.loi[0], /file chạy nhanh/);
});
