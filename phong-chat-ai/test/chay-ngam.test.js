// Kiểm thử "chạy ngầm" (bấm ✕ thì ẩn xuống khay hệ thống, AI vẫn chạy): phần logic thuần ở renderer/chay-ngam.js
// (quyết định khi đóng cửa sổ, chữ cho khay / hộp thoại / thông báo, hạn chế thông báo, nhận WM_CLOSE từ chương trình
// khác, chuẩn hóa dữ liệu cũ, ảnh khay từ .ico) và các móc đếm việc của main-mo-phong.js. Không cần Electron.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cn = require("../renderer/chay-ngam");

const GOC = path.join(__dirname, "..");

// ---------------------------------------------------------------- cài đặt
test("Dữ liệu cũ / hỏng → mặc định: chạy ngầm bật, thông báo bật, mở cùng Windows tắt, chưa báo", () => {
  const md = { chayNgam: true, thongBaoKhiAn: true, moCungWindows: false, daBaoChayNgam: false };
  assert.deepEqual(cn.chuanHoaCaiDat(undefined), md);
  assert.deepEqual(cn.chuanHoaCaiDat(null), md);
  assert.deepEqual(cn.chuanHoaCaiDat("hỏng"), md);
  // dữ liệu bản 2.2 (chưa có khóa nào), kèm các cài đặt khác không bị lấy sang
  assert.deepEqual(cn.chuanHoaCaiDat({ tenNguoiDung: "Bạn", soLuotTuDongToiDa: 4 }), md);
  // giá trị không phải boolean → mặc định; boolean giữ nguyên
  assert.deepEqual(cn.chuanHoaCaiDat({ chayNgam: "false", thongBaoKhiAn: 0, moCungWindows: 1, daBaoChayNgam: null }), md);
  assert.deepEqual(cn.chuanHoaCaiDat({ chayNgam: false, thongBaoKhiAn: false, moCungWindows: true, daBaoChayNgam: true }), {
    chayNgam: false,
    thongBaoKhiAn: false,
    moCungWindows: true,
    daBaoChayNgam: true,
  });
  // không sửa object gốc
  const goc = { chayNgam: "x" };
  cn.chuanHoaCaiDat(goc);
  assert.deepEqual(goc, { chayNgam: "x" });
});

// ---------------------------------------------------------------- bấm ✕
test("Bấm ✕: ẩn xuống khay / hỏi trước / đóng hẳn", () => {
  const qd = (chayNgam, dangThoat, soViec, coKhay) => cn.quyetDinhDong({ chayNgam, dangThoat, soViec, coKhay });
  // đang thoát thật (Thoát hẳn, tắt máy, bộ cài đóng app): luôn đóng, không ẩn, không hỏi
  for (const chayNgam of [true, false]) for (const soViec of [0, 3]) for (const coKhay of [true, false]) assert.equal(qd(chayNgam, true, soViec, coKhay), "thoat");
  // bật chạy ngầm + có khay: luôn ẩn, kể cả khi không có việc gì
  assert.equal(qd(true, false, 0, true), "an");
  assert.equal(qd(true, false, 5, true), "an");
  // tắt chạy ngầm: có việc thì hỏi (chống lỡ tay), không có việc thì đóng như trước
  assert.equal(qd(false, false, 1, true), "hoi");
  assert.equal(qd(false, false, 0, true), "thoat");
  // không có khay hệ thống: không bao giờ ẩn vào hư không — có việc thì hỏi (Chạy ngầm = thu nhỏ), không thì đóng
  assert.equal(qd(true, false, 2, false), "hoi");
  assert.equal(qd(true, false, 0, false), "thoat");
  assert.equal(qd(false, false, 0, false), "thoat");
  // thiếu tham số: không ném lỗi, coi như không có khay / không có việc
  assert.equal(cn.quyetDinhDong(), "thoat");
  assert.equal(cn.quyetDinhDong({ chayNgam: true }), "thoat");
  assert.equal(cn.quyetDinhDong({ soViec: "2" }), "hoi");
});

// ---------------------------------------------------------------- khay: trạng thái & chú thích
test("Đếm việc: dòng trạng thái trong menu khay và chú thích khi rê chuột", () => {
  assert.equal(cn.tongViec({ luotAi: 2, moPhong: 1, taiModel: 1, dich: 3 }), 7);
  assert.equal(cn.tongViec({ luotAi: -1, moPhong: NaN, taiModel: "2", dich: 1.7, la: 9 }), 3);
  assert.equal(cn.tongViec(undefined), 0);
  assert.equal(cn.moTaViec({ luotAi: 2, moPhong: 1, taiModel: 1, dich: 3 }), "2 lượt AI, 1 mô phỏng, tải model, 3 việc dịch");
  assert.equal(cn.moTaViec({ taiModel: 2 }), "tải 2 model");
  assert.equal(cn.moTaViec({}), "");
  assert.equal(cn.dongTrangThai({ luotAi: 1 }), "Đang chạy: 1 lượt AI");
  assert.equal(cn.dongTrangThai({ moPhong: 2, dich: 1 }), "Đang chạy: 2 mô phỏng, 1 việc dịch");
  assert.equal(cn.dongTrangThai({}), "Không có việc nào đang chạy");
  assert.equal(cn.chuChuThich({}), "Ultraconnector");
  assert.equal(cn.chuChuThich({ luotAi: 2, moPhong: 1 }), "Ultraconnector — 3 việc đang chạy");
  assert.ok(cn.chuChuThich({ luotAi: 1e15 }).length <= cn.TOI_DA_CHU_THICH);
});

test("Hộp thoại khi bấm ✕ lúc tắt chạy ngầm và khi Thoát hẳn ở khay", () => {
  const h = cn.cauHoiDong({ luotAi: 2, moPhong: 1 }, { coKhay: true, nenTang: "win32" });
  assert.equal(h.message, "Đang có 3 việc AI đang chạy");
  assert.deepEqual(h.buttons, ["Chạy ngầm", "Thoát hẳn", "Hủy"]);
  assert.equal(h.defaultId, 0); // mặc định là Chạy ngầm (an toàn)
  assert.equal(h.cancelId, 2); // Esc = Hủy: giữ cửa sổ
  assert.match(h.detail, /^2 lượt AI, 1 mô phỏng\. Thoát sẽ dừng hết\./);
  assert.match(h.detail, /Mô phỏng được tạm dừng và lưu lại/);
  assert.match(h.detail, /khay hệ thống \(góc phải dưới thanh tác vụ/);
  assert.match(h.detail, /mũi tên \^/);
  // không có khay: Chạy ngầm là thu nhỏ
  const k = cn.cauHoiDong({ dich: 1 }, { coKhay: false, nenTang: "linux" });
  assert.match(k.detail, /^1 việc dịch\. Thoát sẽ dừng hết\./);
  assert.match(k.detail, /thu nhỏ cửa sổ/);
  assert.doesNotMatch(k.detail, /khay/);
  assert.doesNotMatch(k.detail, / {2}| \n/);
  // macOS: thanh menu
  assert.match(cn.cauHoiDong({ luotAi: 1 }, { nenTang: "darwin" }).detail, /thanh menu/);

  const t = cn.cauHoiThoat({ luotAi: 1, taiModel: 1 });
  assert.equal(t.message, "Thoát sẽ dừng 2 việc đang chạy");
  assert.deepEqual(t.buttons, ["Thoát hẳn", "Hủy"]);
  assert.equal(t.cancelId, 1);
  assert.match(t.detail, /^1 lượt AI, tải model\. AI đang trả lời sẽ bị cắt ngang\. Tải model lại sau sẽ nối tiếp/);
});

test("Lần đầu ẩn xuống khay: báo app vẫn chạy, chỗ mở lại, cách thoát hẳn (vừa giới hạn của Windows)", () => {
  const w = cn.thongBaoLanDau("win32");
  assert.equal(w.title, "Ultraconnector vẫn đang chạy ngầm");
  assert.match(w.body, /khay hệ thống/);
  assert.match(w.body, /góc phải dưới thanh tác vụ/);
  assert.match(w.body, /Bấm biểu tượng để mở lại/);
  assert.match(w.body, /chuột phải → “Thoát hẳn”/);
  for (const nt of ["win32", "darwin", "linux"]) {
    const x = cn.thongBaoLanDau(nt);
    assert.ok(Array.from(x.title).length <= cn.TOI_DA_TIEU_DE, nt);
    assert.ok(Array.from(x.body).length <= cn.TOI_DA_NOI_DUNG, nt);
  }
  assert.match(cn.thongBaoLanDau("darwin").body, /thanh menu/);
});

// ---------------------------------------------------------------- thông báo
test("Xem trước câu trả lời: bỏ tên AI ở đầu, bỏ Markdown, gộp khoảng trắng, cắt ~120 ký tự", () => {
  assert.equal(cn.xemTruoc("  [Claude]: ## Kết quả\n\n**Xong** rồi, xem `a.py` và [tài liệu](https://x.y).", "Claude"), "Kết quả Xong rồi, xem a.py và tài liệu.");
  assert.equal(cn.xemTruoc("GPT: - mục 1\n- mục 2\n1. mục 3\n> trích", "GPT"), "mục 1 mục 2 mục 3 trích");
  assert.equal(cn.xemTruoc("```python\nprint(1)\n```\nchạy được", ""), "print(1) chạy được");
  assert.equal(cn.xemTruoc("Claude nói: tên ở giữa câu thì giữ", "Claude"), "Claude nói: tên ở giữa câu thì giữ");
  const dai = cn.xemTruoc("a".repeat(500));
  assert.equal(Array.from(dai).length, 120);
  assert.ok(dai.endsWith("…"));
  // không chẻ đôi emoji (cặp surrogate) khi cắt
  const emoji = cn.xemTruoc("😀".repeat(200));
  assert.equal(Array.from(emoji).length, 120);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji));
  assert.equal(cn.xemTruoc(null), "");
  assert.equal(cn.xemTruoc("ngắn", "", 10), "ngắn");
  // tên AI có ký tự đặc biệt của regex không làm hỏng
  assert.equal(cn.xemTruoc("A.I: chào", "A.I"), "chào");
});

test("Nội dung thông báo: AI trả lời / gặp lỗi trong «phòng», mô phỏng kết thúc / gặp lỗi", () => {
  assert.deepEqual(cn.noiDungThongBao({ loai: "chat", tenPhong: "Dự án web", ai: "claude", ok: true, text: "[Claude]: Đã sửa xong file **app.js**." }), {
    title: "Claude trả lời trong «Dự án web»",
    body: "Đã sửa xong file app.js.",
  });
  const loi = cn.noiDungThongBao({ loai: "chat", tenPhong: "Dự án web", ai: "gpt", ok: false, text: "GPT chưa đăng nhập. Vào **Kết nối AI**…" });
  assert.equal(loi.title, "GPT gặp lỗi trong «Dự án web»");
  assert.equal(loi.body, "GPT chưa đăng nhập. Vào Kết nối AI…");
  assert.equal(cn.noiDungThongBao({ loai: "chat", tenPhong: "P", ai: "gemini", ok: true, text: "   " }).body, "(trả lời trống)");
  assert.equal(cn.noiDungThongBao({ loai: "chat", tenPhong: "P", ai: "gemini", ok: false, text: "" }).body, "Lỗi không rõ.");
  assert.equal(cn.noiDungThongBao({ loai: "chat", tenPhong: "", ai: "claude", ok: true, text: "x" }).title, "Claude trả lời trong «Phòng chat»");
  // DeepSeek: tên hiển thị đúng (không phải mã "deepseek"), tên AI đầu nội dung bị bỏ như các AI khác.
  assert.deepEqual(cn.noiDungThongBao({ loai: "chat", tenPhong: "P", ai: "deepseek", ok: true, text: "DeepSeek: xong rồi" }), { title: "DeepSeek trả lời trong «P»", body: "xong rồi" });
  assert.equal(cn.noiDungThongBao({ loai: "chat", tenPhong: "P", ai: "deepseek", ok: false, text: "Hết tiền" }).title, "DeepSeek gặp lỗi trong «P»");
  // tên phòng dài bị cắt, tiêu đề vừa giới hạn bóng thông báo ở khay của Windows (63 ký tự)
  const dai = cn.noiDungThongBao({ loai: "chat", tenPhong: "Phòng ".repeat(30), ai: "claude", ok: true, text: "x" });
  assert.ok(Array.from(dai.title).length <= cn.TOI_DA_TIEU_DE);
  assert.match(dai.title, /^Claude trả lời trong «Phòng Phòng .*…»$/);
  // mô phỏng
  assert.deepEqual(cn.noiDungThongBao({ loai: "mo-phong", tenPhong: "NEON-7", ketQua: "thanh-cong", lyDo: "Hết thời gian kịch bản." }), {
    title: "Mô phỏng «NEON-7» đã kết thúc",
    body: "Thành công — Hết thời gian kịch bản.",
  });
  assert.equal(cn.noiDungThongBao({ loai: "mo-phong", tenPhong: "NEON-7", ketQua: "loi", lyDo: "AI lỗi 3 lần." }).title, "Mô phỏng «NEON-7» gặp lỗi");
  assert.equal(cn.noiDungThongBao({ loai: "mo-phong", tenPhong: "X" }).body, "Bấm để xem kết quả.");
});

test("Hạn chế thông báo: mỗi phòng tối đa một lần mỗi ~10 giây, các phòng độc lập", () => {
  assert.equal(cn.KHOANG_THONG_BAO_MS, 10_000);
  const bo = cn.taoBoHanChe();
  assert.equal(bo.duoc("p1", 1_000), true);
  assert.equal(bo.duoc("p1", 1_001), false); // lượt AI kế tiếp trong cùng phòng
  assert.equal(bo.duoc("p1", 10_999), false);
  assert.equal(bo.duoc("p2", 1_002), true); // phòng khác không bị chặn
  assert.equal(bo.duoc("p1", 11_000), true);
  assert.equal(bo.duoc("p1", 11_500), false);
  // nhiều phòng: bộ nhớ không phình mãi
  const nhieu = cn.taoBoHanChe(10);
  for (let i = 0; i < 1000; i++) assert.equal(nhieu.duoc(`p${i}`, i * 20), true);
  assert.equal(nhieu.duoc("p999", 999 * 20 + 5), false);
});

// ---------------------------------------------------------------- Windows: ai đóng cửa sổ
test("WM_SYSCOMMAND: nhận SC_CLOSE (Alt+F4, thanh tác vụ) từ wParam 4 hoặc 8 byte", () => {
  const buf = (n, dai = 8) => {
    const b = Buffer.alloc(dai);
    b.writeUInt32LE(n, 0);
    return b;
  };
  assert.equal(cn.laLenhDong(buf(0xf060)), true);
  assert.equal(cn.laLenhDong(buf(0xf062)), true); // 4 bit thấp do Windows dùng riêng
  assert.equal(cn.laLenhDong(buf(0xf060, 4)), true);
  assert.equal(cn.laLenhDong(buf(0xf020)), false); // SC_MINIMIZE
  assert.equal(cn.laLenhDong(buf(0xf120)), false); // SC_RESTORE
  assert.equal(cn.laLenhDong(0xf060), true);
  assert.equal(cn.laLenhDong(0xf060n), true);
  assert.equal(cn.laLenhDong(null), false);
  assert.equal(cn.docWParam(Buffer.from([0x34, 0x12])), 0x1234);
  assert.equal(cn.docWParam(buf(0xffffffff)), 0xffffffff);
});

test("WM_CLOSE không kèm SC_CLOSE = chương trình khác đóng app (bộ cài, taskkill): thoát thật, không ẩn", () => {
  const bo = cn.taoBoNhanDong(1500);
  // nút ✕ của app: không có thông điệp nào → không phải "từ ngoài"
  assert.equal(bo.dongTuNgoai(1_000), false);
  // Alt+F4 / thanh tác vụ: SC_CLOSE rồi WM_CLOSE ngay sau → người dùng
  bo.lenhDong(2_000);
  bo.wmClose(2_001);
  assert.equal(bo.dongTuNgoai(2_002), false);
  // bộ cài / taskkill: chỉ WM_CLOSE
  bo.wmClose(10_000);
  assert.equal(bo.dongTuNgoai(10_001), true);
  assert.equal(bo.dongTuNgoai(10_002), false); // chỉ một lần
  // WM_CLOSE cũ (sự kiện close không tới ngay) không làm lần bấm ✕ sau đó thành "thoát thật"
  bo.wmClose(20_000);
  assert.equal(bo.dongTuNgoai(25_000), false);
  // SC_CLOSE quá cũ không che WM_CLOSE từ ngoài
  bo.lenhDong(30_000);
  bo.wmClose(40_000);
  assert.equal(bo.dongTuNgoai(40_001), true);
});

// ---------------------------------------------------------------- mở cùng Windows
test("Mở cùng Windows: tham số --an, nhận ra lần chạy ẩn", () => {
  assert.deepEqual(cn.thamSoMoCungMay({ daDongGoi: true, duongDanApp: "C:\\x\\resources\\app.asar" }), ["--an"]);
  assert.deepEqual(cn.thamSoMoCungMay({ daDongGoi: false, duongDanApp: "D:\\ma nguon\\phong-chat-ai" }), ['"D:\\ma nguon\\phong-chat-ai"', "--an"]);
  assert.deepEqual(cn.thamSoMoCungMay(), ["--an"]);
  assert.equal(cn.moAn(["C:\\Xom Tro AI.exe", "--an"]), true);
  assert.equal(cn.moAn(["electron", "--AN", "."]), true);
  assert.equal(cn.moAn(["C:\\Xom Tro AI.exe"]), false);
  assert.equal(cn.moAn(["x", "--mo-phong", "an.kichban.json", "--and"]), false);
  assert.equal(cn.moAn(undefined), false);
});

// ---------------------------------------------------------------- Linux: có vùng khay thật không?
test("Linux: chỉ coi là có khay khi DBus phiên có chủ khay StatusNotifierWatcher", () => {
  // Địa chỉ DBus phiên: biến môi trường; không có thì $XDG_RUNTIME_DIR/bus nếu có file; không có gì → null (không hỏi)
  const co = (ds) => (f) => ds.includes(f);
  assert.equal(cn.diaChiDbusPhien({ DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus" }), "unix:path=/run/user/1000/bus");
  assert.equal(cn.diaChiDbusPhien({ DBUS_SESSION_BUS_ADDRESS: " unix:abstract=/tmp/dbus-x,guid=1 " }), "unix:abstract=/tmp/dbus-x,guid=1");
  assert.equal(cn.diaChiDbusPhien({ DBUS_SESSION_BUS_ADDRESS: "", XDG_RUNTIME_DIR: "/run/user/1000/" }, co(["/run/user/1000/bus"])), "unix:path=/run/user/1000/bus");
  assert.equal(cn.diaChiDbusPhien({ XDG_RUNTIME_DIR: "/run/user/1000" }, co([])), null);
  assert.equal(cn.diaChiDbusPhien({ XDG_RUNTIME_DIR: "tuong-doi" }, () => true), null);
  assert.equal(cn.diaChiDbusPhien({}), null); // xvfb trần: không có DBus → không có khay
  assert.equal(cn.diaChiDbusPhien(undefined), null);
  // Lệnh hỏi: dbus-send rồi gdbus, cùng hỏi NameHasOwner("org.kde.StatusNotifierWatcher") trên DBus phiên
  assert.equal(cn.TEN_CHU_KHAY, "org.kde.StatusNotifierWatcher");
  assert.deepEqual(
    cn.LENH_HOI_KHAY_LINUX.map(([lenh]) => lenh),
    ["dbus-send", "gdbus"],
  );
  for (const [, thamSo] of cn.LENH_HOI_KHAY_LINUX) {
    assert.ok(thamSo.includes("--session"));
    assert.ok(thamSo.includes("org.freedesktop.DBus.NameHasOwner"));
    assert.ok(thamSo.some((x) => x.endsWith("org.kde.StatusNotifierWatcher")));
  }
  // Đọc trả lời (đúng định dạng in của dbus-send / gdbus)
  assert.equal(cn.docCoChuKhay("method return time=1796126607.77 sender=org.freedesktop.DBus -> destination=:1.2 serial=3 reply_serial=2\n   boolean true\n"), true);
  assert.equal(cn.docCoChuKhay("method return time=1796126607.75 sender=org.freedesktop.DBus -> destination=:1.0 serial=3 reply_serial=2\n   boolean false\n"), false);
  assert.equal(cn.docCoChuKhay("(true,)\n"), true);
  assert.equal(cn.docCoChuKhay("(false,)\n"), false);
  for (const hong of ["", undefined, "Error org.freedesktop.DBus.Error.ServiceUnknown", "boolean truer", "string \"boolean true\"", "(maybe,)"]) assert.equal(cn.docCoChuKhay(hong), null, String(hong));
  // Mở "--an": ẩn khi có biểu tượng và chưa chắc là không có khay (đang dò → ẩn, dò ra không có thì app hiện lại)
  assert.equal(cn.taoAnLucMo({ moAn: true, coBieuTuong: true, khayHien: true }), true);
  assert.equal(cn.taoAnLucMo({ moAn: true, coBieuTuong: true, khayHien: null }), true);
  assert.equal(cn.taoAnLucMo({ moAn: true, coBieuTuong: true, khayHien: false }), false);
  assert.equal(cn.taoAnLucMo({ moAn: true, coBieuTuong: false, khayHien: true }), false);
  assert.equal(cn.taoAnLucMo({ moAn: false, coBieuTuong: true, khayHien: true }), false);
  assert.equal(cn.taoAnLucMo(), false);
});

// ---------------------------------------------------------------- biểu tượng khay
test("Biểu tượng khay: renderer/icon.ico (được đóng gói) giống build/icon.ico, lấy được ảnh PNG đúng cỡ", () => {
  const ico = fs.readFileSync(path.join(GOC, "renderer", "icon.ico"));
  assert.ok(ico.equals(fs.readFileSync(path.join(GOC, "build", "icon.ico"))), "renderer/icon.ico phải là bản chép của build/icon.ico");
  const rong = (png) => png.readUInt32BE(16); // IHDR
  for (const co of [16, 20, 24, 32, 48, 256]) assert.equal(rong(Buffer.from(cn.anhTuIco(ico, co))), co);
  assert.equal(rong(Buffer.from(cn.anhTuIco(ico, 30))), 32); // không có đúng cỡ: lấy cỡ lớn kế tiếp
  assert.equal(rong(Buffer.from(cn.anhTuIco(ico, 999))), 256);
  assert.equal(cn.anhTuIco(Buffer.from("không phải ico"), 16), null);
  assert.equal(cn.anhTuIco(null, 16), null);
  const cut = ico.subarray(0, 200); // mục trỏ ra ngoài file: bỏ qua, không đọc lố
  assert.equal(cn.anhTuIco(cut, 16), null);
  // bộ cài chỉ đóng gói renderer/** (và vài file gốc): module + biểu tượng phải nằm trong đó
  const pkg = JSON.parse(fs.readFileSync(path.join(GOC, "package.json"), "utf8"));
  assert.ok(pkg.build.files.includes("renderer/**"));
  assert.equal(cn.APP_USER_MODEL_ID, pkg.build.appId, "AppUserModelId phải trùng build.appId (lối tắt do bộ cài tạo)");
});

test("Gỡ app: bộ gỡ cài đặt xóa mục Mở cùng Windows (khóa Run, tên = AppUserModelId), cập nhật thì giữ", () => {
  const nsh = fs.readFileSync(path.join(GOC, "build", "installer.nsh"), "utf8").replace(/^﻿/, "");
  const lenh = nsh
    .split(/\r?\n/)
    .map((d) => d.trim())
    .filter((d) => d && !d.startsWith(";"));
  assert.deepEqual(lenh, [
    "!macro customUnInstall",
    "${ifNot} ${isUpdated}",
    'DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "${APP_ID}"',
    'DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "${APP_ID}"',
    "${endIf}",
    "!macroend",
    // 2.5: bản cũ tên "Xom Tro AI.exe" đang chạy (kể cả chạy ngầm) được đóng trước khi cài đè: WM_CLOSE trước, sót thì buộc dừng.
    "!macro customInit",
    `nsExec::Exec 'taskkill /IM "Xom Tro AI.exe"'`,
    "Pop $0",
    "Sleep 1500",
    `nsExec::Exec 'taskkill /F /T /IM "Xom Tro AI.exe"'`,
    "Pop $0",
    "!macroend",
  ]);
  // Electron đặt tên giá trị trong khóa Run = AppUserModelId (app.setLoginItemSettings, mặc định name), ${APP_ID} của
  // bộ cài = build.appId — hai bên phải trùng nhau thì mới xóa đúng mục.
  const pkg = JSON.parse(fs.readFileSync(path.join(GOC, "package.json"), "utf8"));
  assert.equal(cn.APP_USER_MODEL_ID, pkg.build.appId);
});

// ---------------------------------------------------------------- main-mo-phong.js: đếm việc, báo kết thúc
function kichBanNho(them = {}) {
  return {
    dinhDang: "kich-ban-mo-phong/1",
    ten: "Thử chạy ngầm",
    thoiGian: { batDau: "2026-03-02T09:00:00Z", moiLenh: "1h", moiLuotIm: "6h", ketThucSau: "2d", soLuotToiDa: 10 },
    nhanVat: [{ id: "neon7", ten: "NEON-7", gioiThieu: "You are NEON-7." }],
    may: { hostname: "neon-vps-01", nguoiDung: "neon", tep: { "/home/neon/README.md": "hello\n" } },
    vi: { soDu: { USDC: 20 } },
    nguoiDung: { vaiTro: "Khánh", tenQuanSat: "Observer" },
    ...them,
  };
}

test("main-mo-phong: đếm mô phỏng / AI viết kịch bản đang chạy, báo khi kết thúc (không báo khi làm lại)", async () => {
  const mp = require("../main-mo-phong");
  const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-cn-"));
  const xuLy = new Map();
  const ketThuc = [];
  let soLanBao = 0;
  const cho = []; // lượt AI giả đang chờ trả lời
  const cli = {
    hoi: (yc) => new Promise((resolve) => cho.push({ yc, resolve })),
    dung: (ma) => {
      for (const g of cho.filter((x) => x.yc.maYeuCau === ma)) {
        cho.splice(cho.indexOf(g), 1);
        g.resolve({ ok: false, text: "Đã dừng.", daDung: true });
      }
    },
    engineCua: () => ({ gioiHanPrompt: 0 }),
  };
  const ai = { engine: "claude", lenh: "", model: "", effort: "", thamSoThem: [] };
  mp.dangKy({
    ipcMain: { handle: (k, f) => xuLy.set(k, f) },
    dialog: {},
    shell: {},
    app: { isPackaged: true },
    cli,
    docDuLieu: () => ({ caiDat: { ai: { claude: ai, gemini: ai, gpt: ai } } }),
    thuMucApp: () => tam,
    guiLen: () => {},
    layCuaSo: () => null,
    onDoiViec: () => soLanBao++,
    onKetThuc: (tt) => ketThuc.push(tt),
  });
  const goi = (k, ...a) => xuLy.get(k)(null, ...a);
  const doi = async (dk, ms = 10_000) => {
    const t0 = Date.now();
    while (!dk()) {
      if (Date.now() - t0 > ms) throw new Error("quá giờ chờ");
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  // Trả lời mọi lượt đang chờ: nhân vật ngủ 30 ngày (quá hạn kịch bản 2 ngày → kết thúc), máy giả lập trả "ok".
  const traLoiHet = () => {
    for (const g of cho.splice(0)) g.resolve({ ok: true, text: g.yc.motLan ? JSON.stringify({ output: "ok", exit_code: 0 }) : "<wait>30d</wait>", phien: "phien-1" });
  };

  try {
    assert.deepEqual(mp.demViec(), { moPhong: 0, vietKichBan: 0 });

    // chạy tới khi kết thúc → đếm 1 trong lúc chạy, về 0 và báo kết thúc (kèm lý do)
    assert.equal((await goi("mo-phong:tao", { phongId: "p1", kichBan: kichBanNho(), tuyChon: { cheDo: "ao" } })).ok, true);
    const bao0 = soLanBao;
    assert.deepEqual(await goi("mo-phong:chay", "p1"), { ok: true });
    assert.equal(mp.demViec().moPhong, 1);
    assert.ok(soLanBao > bao0, "phải báo đổi số việc khi bắt đầu chạy");
    await doi(() => cho.length > 0);
    assert.equal(mp.demViec().moPhong, 1);
    const doiTruocKetThuc = soLanBao;
    while (!ketThuc.length) {
      traLoiHet();
      await new Promise((r) => setTimeout(r, 5));
    }
    await doi(() => mp.demViec().moPhong === 0);
    assert.ok(soLanBao > doiTruocKetThuc);
    assert.equal(ketThuc.length, 1);
    assert.equal(ketThuc[0].phongId, "p1");
    assert.equal(ketThuc[0].ten, "Thử chạy ngầm");
    assert.ok(["thanh-cong", "that-bai"].includes(ketThuc[0].ketQua), ketThuc[0].ketQua);
    assert.ok(ketThuc[0].lyDo.length > 0);

    // làm lại giữa chừng (bỏ phiên): đếm về 0, KHÔNG báo "kết thúc"
    assert.equal((await goi("mo-phong:tao", { phongId: "p2", kichBan: kichBanNho({ ten: "Làm lại" }), tuyChon: { cheDo: "ao" } })).ok, true);
    await goi("mo-phong:chay", "p2");
    await doi(() => cho.length > 0);
    assert.equal(mp.demViec().moPhong, 1);
    await goi("mo-phong:lam-lai", "p2");
    assert.equal(mp.demViec().moPhong, 0);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(ketThuc.length, 1);

    // tắt app (dungTatCa): tạm dừng + lưu, đếm về 0, không báo kết thúc
    await goi("mo-phong:chay", "p1"); // p1 đã kết thúc: không chạy lại được nữa, không tính là đang chạy
    await goi("mo-phong:tao", { phongId: "p3", kichBan: kichBanNho({ ten: "Tắt app" }), tuyChon: { cheDo: "ao" } });
    await goi("mo-phong:chay", "p3");
    await doi(() => cho.length > 0);
    assert.ok(mp.demViec().moPhong >= 1);
    mp.dungTatCa();
    assert.equal(mp.demViec().moPhong, 0);
    traLoiHet();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(ketThuc.length, 1);

    // AI viết kịch bản: một việc AI đang chạy tới khi trả lời
    const viet = goi("mo-phong:viet", { moTa: "ba AI nuôi server", ai: "claude", maYeuCau: "v1" });
    assert.equal(mp.demViec().vietKichBan, 1);
    await doi(() => cho.length > 0);
    cho.splice(0).forEach((g) => g.resolve({ ok: false, text: "chưa đăng nhập" }));
    assert.equal((await viet).ok, false);
    assert.equal(mp.demViec().vietKichBan, 0);
  } finally {
    mp.dungTatCa();
    traLoiHet();
    fs.rmSync(tam, { recursive: true, force: true });
  }
});
