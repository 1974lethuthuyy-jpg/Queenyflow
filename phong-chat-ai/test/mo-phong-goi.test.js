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
  assert.ok(khongDau.some((d) => d === 'rem Chay nhanh mo phong "Cong ty nho o Da Nang" trong Phong chat AI.'), khongDau[2]);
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
  assert.match(bat, /for %%A in \("%~dp0Phong chat AI\.exe" "%~dp0\.\.\\Phong chat AI\.exe"/);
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
