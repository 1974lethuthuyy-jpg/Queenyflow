// Chuẩn hóa / di trú caiDat.giaoDien và các phép tính màu (renderer/giao-dien-chuan.js).
const test = require("node:test");
const assert = require("node:assert");
const gd = require("../renderer/giao-dien-chuan");

test("Mặc định: nền ấm, chất liệu Kính (Liquid Glass, từ 2.5), chữ tin AI có chân, banMau 3", () => {
  const g = gd.chuanHoaGiaoDien(undefined);
  assert.deepEqual(g, gd.MAC_DINH);
  assert.equal(g.nenToi, "#141413");
  assert.equal(g.nenSang, "#f7f7f4");
  assert.equal(g.chatLieu, "kinh");
  assert.equal(g.banMau, 3);
  // Mẫu đầu của danh sách = mặc định của chủ đề (giao diện dựa vào điều này để không ghi --nen inline).
  assert.equal(gd.NEN_TOI[0][0], g.nenToi);
  assert.equal(gd.NEN_SANG[0][0], g.nenSang);
});

test("Di trú 2.2 → 2.3: chỉ đổi nền mặc định cũ, giữ màu người dùng tự chọn", () => {
  const cu = { chuDe: "sang", mauNhan: "cam", nenToi: "#0B0D14", nenSang: "#f4f5fa", coChu: 17, banMau: 2, thanhBen: false };
  const g = gd.chuanHoaGiaoDien(cu);
  assert.equal(g.nenToi, "#141413");
  assert.equal(g.nenSang, "#f7f7f4");
  assert.equal(g.chuDe, "sang");
  assert.equal(g.mauNhan, "cam");
  assert.equal(g.coChu, 17);
  assert.equal(g.thanhBen, false);
  assert.equal(g.banMau, 3);
  const tuChon = gd.chuanHoaGiaoDien({ nenToi: "#1a1020", nenSang: "#fbf1f4", banMau: 2 });
  assert.equal(tuChon.nenToi, "#1a1020");
  assert.equal(tuChon.nenSang, "#fbf1f4");
  // Đã ở bản 3: chọn lại màu 2.2 thì giữ nguyên.
  const lai = gd.chuanHoaGiaoDien({ nenToi: "#0b0d14", nenSang: "#f4f5fa", banMau: 3 });
  assert.equal(lai.nenToi, "#0b0d14");
  assert.equal(lai.nenSang, "#f4f5fa");
  // "Theo Windows": dữ liệu rất cũ (chưa có banMau) → tối; đã có banMau thì giữ.
  assert.equal(gd.chuanHoaGiaoDien({ chuDe: "he-thong" }).chuDe, "toi");
  assert.equal(gd.chuanHoaGiaoDien({ chuDe: "he-thong", banMau: 2 }).chuDe, "he-thong");
});

test("Giá trị rác / thiếu khóa → mặc định; khóa lạ giữ nguyên; chuẩn hóa hai lần không đổi", () => {
  const rac = {
    chuDe: "kinh",
    mauNhan: "do",
    nenToi: "red",
    nenSang: 5,
    mauNhanTuChon: "#12345",
    coChu: "abc",
    matDo: "chat",
    kieuTin: "x",
    thanhBen: "co",
    chatLieu: "nhua",
    kinhTo: 1,
    kinhTuTat: null,
    phongTinAi: "",
    khoaLa: { a: 1 },
    banMau: 3,
  };
  const g = gd.chuanHoaGiaoDien(rac);
  // "kinh" không phải chủ đề (là chất liệu riêng) → về tối.
  for (const k of ["chuDe", "mauNhan", "nenToi", "nenSang", "mauNhanTuChon", "coChu", "matDo", "kieuTin", "thanhBen", "chatLieu", "kinhTo", "kinhTuTat", "phongTinAi"]) {
    assert.deepEqual(g[k], gd.MAC_DINH[k], k);
  }
  assert.deepEqual(g.khoaLa, { a: 1 });
  assert.deepEqual(gd.chuanHoaGiaoDien(g), g);
  assert.equal(gd.chuanHoaGiaoDien({ coChu: 40 }).coChu, 19);
  // Thanh trượt bước 0,5: nửa cỡ giữ nguyên sau khi lưu / mở lại; số lẻ hơn làm tròn về bước 0,5.
  assert.equal(gd.chuanHoaGiaoDien({ coChu: 15.5 }).coChu, 15.5);
  assert.equal(gd.chuanHoaGiaoDien({ coChu: 15.3 }).coChu, 15.5);
  assert.equal(gd.chuanHoaGiaoDien({ coChu: 11.6 }).coChu, 12);
  assert.equal(gd.chuanHoaGiaoDien({ coChu: 3 }).coChu, 12);
  for (const x of [null, [], "chuoi", 7]) assert.deepEqual(gd.chuanHoaGiaoDien(x), gd.MAC_DINH);
  const kinh = gd.chuanHoaGiaoDien({ chatLieu: "kinh", kinhTo: "mau", kinhTuTat: false, phongTinAi: "khong-chan" });
  assert.deepEqual([kinh.chatLieu, kinh.kinhTo, kinh.kinhTuTat, kinh.phongTinAi], ["kinh", "mau", false, "khong-chan"]);
});

test("Chữ trên nền nút đủ đọc (WCAG ≥ 4.5:1): Tím/Xanh/Hồng chữ trắng, Lục/Cam chữ tối", () => {
  const chu = Object.fromEntries(Object.keys(gd.MAU_NHAN).map((k) => [k, gd.bangMauNhan({ mauNhan: k }).nhanChu]));
  assert.deepEqual(chu, { tim: "#ffffff", xanh: "#ffffff", luc: "#141413", cam: "#141413", hong: "#ffffff" });
  for (const k of Object.keys(gd.MAU_NHAN)) {
    const b = gd.bangMauNhan({ mauNhan: k });
    assert.ok(gd.tuongPhan(b.nguoiA, b.nhanChu) >= 4.5, `${k}: ${gd.tuongPhan(b.nguoiA, b.nhanChu)}`);
  }
  // Màu nhấn tự chọn: tính sẵn ra hex.
  const t = gd.bangMauNhan({ mauNhan: "tu-chon", mauNhanTuChon: "#FFDD00" });
  for (const v of [t.nhan, t.nhan2, t.nguoiA, t.nguoiB]) assert.match(v, /^#[0-9a-f]{6}$/);
  assert.equal(t.nhan, "#ffdd00");
  assert.equal(t.nhanChu, "#141413", "nền vàng sáng → chữ tối");
  assert.equal(gd.bangMauNhan({ mauNhan: "tu-chon", mauNhanTuChon: "khong" }).nhan, gd.MAU_NHAN.tim[0]);
});

test("Phép tính màu", () => {
  assert.equal(gd.tronMau("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(gd.tronMau("#102030", "#102030", 0.7), "#102030");
  assert.equal(gd.tronMau("#ff0000", "#0000ff", 0), "#ff0000");
  assert.ok(Math.abs(gd.tuongPhan("#000000", "#ffffff") - 21) < 1e-9);
  assert.equal(gd.tuongPhan("#777777", "#777777"), 1);
  assert.ok(gd.doSangMau("#ffffff") > 0.99 && gd.doSangMau("#000000") === 0);
});

test("2.5: dữ liệu cũ chuyển sang Kính MỘT lần; sau đó chọn Đặc thì giữ Đặc", () => {
  const cu = gd.chuanHoaGiaoDien({ chuDe: "toi", chatLieu: "dac", banMau: 3 });
  assert.equal(cu.chatLieu, "kinh", "lên 2.5: đổi sang Kính");
  assert.equal(cu.daChuyenKinh25, true);
  const chonLai = gd.chuanHoaGiaoDien({ ...cu, chatLieu: "dac" });
  assert.equal(chonLai.chatLieu, "dac", "người dùng chọn lại Đặc: giữ nguyên");
  assert.equal(gd.chuanHoaGiaoDien(JSON.parse(JSON.stringify(chonLai))).chatLieu, "dac", "mở lại app: vẫn Đặc");
  assert.equal(gd.chuanHoaGiaoDien({ chatLieu: "la", daChuyenKinh25: true }).chatLieu, "kinh", "giá trị lạ → mặc định Kính");
});
