// Giao diện (caiDat.giaoDien): giá trị mặc định, mẫu màu, chuẩn hóa / di trú dữ liệu cũ và vài phép tính màu. Logic
// thuần dùng chung cho tiến trình chính (main.js require file này) và giao diện (window.giaoDienChuan). Nằm trong
// renderer/ để bộ cài đóng gói theo (bộ cài chỉ chép renderer/** và vài file ở thư mục gốc).
(function () {
  // banMau: phiên bản bảng màu. 2 = bản 2.1–2.2 (nền #0b0d14 / #f4f5fa); 3 = bản 2.3 (nền ấm kiểu giấy).
  const BAN_MAU = 3;
  const MAC_DINH = {
    chuDe: "toi",
    mauNhan: "tim",
    mauNhanTuChon: "#8b7bff",
    nenToi: "#141413",
    nenSang: "#f7f7f4",
    coChu: 15,
    matDo: "thoang",
    kieuTin: "bong-bong",
    thanhBen: true,
    chatLieu: "kinh", // "kinh" = chất liệu Kính kiểu Liquid Glass (mặc định từ 2.5) | "dac" = Đặc
    kinhTo: "trong", // "mau" = kính tô màu đặc hơn (dễ đọc hơn)
    kinhTuTat: true, // tự tắt kính khi máy không tăng tốc đồ họa / dùng pin / bật giảm trong suốt / tương phản cao
    phongTinAi: "co-chan", // chữ tin AI: "co-chan" (Source Serif 4) | "khong-chan" (phông giao diện)
    banMau: BAN_MAU,
    daChuyenKinh25: true, // đã chuyển sang Kính một lần khi lên 2.5 (sau đó người dùng chọn Đặc thì giữ Đặc)
  };
  // Mẫu nền: [màu, tên]. Mẫu đầu = mặc định của chủ đề. Giữ màu của bản cũ để ai thích chọn lại được.
  const NEN_TOI = [
    ["#141413", "Mặc định"],
    ["#0b0d14", "Đen xanh (2.2)"],
    ["#141518", "Than chì"],
    ["#0b1324", "Xanh đêm"],
    ["#140f22", "Tím than"],
    ["#0d1a16", "Rêu đêm"],
  ];
  const NEN_SANG = [
    ["#f7f7f4", "Mặc định"],
    ["#f4f5fa", "Xám xanh (2.2)"],
    ["#ffffff", "Trắng"],
    ["#f8f5ee", "Kem"],
    ["#eef4ff", "Xanh nhạt"],
    ["#fbf1f4", "Hồng nhạt"],
  ];
  // Màu nhấn: [nhấn, nhấn phụ, nền nút chính, nền nút phụ].
  const MAU_NHAN = {
    tim: ["#8b7bff", "#43c6ff", "#6d5dfc", "#3d8bfd"],
    xanh: ["#3b82f6", "#22d3ee", "#2563eb", "#0ea5e9"],
    luc: ["#10b981", "#84cc16", "#059669", "#16a34a"],
    cam: ["#f97316", "#facc15", "#ea580c", "#f59e0b"],
    hong: ["#ec4899", "#a855f7", "#db2777", "#c026d3"],
  };
  const TEN_MAU_NHAN = { tim: "Tím", xanh: "Xanh", luc: "Lục", cam: "Cam", hong: "Hồng" };
  const LUA_CHON = {
    chuDe: ["he-thong", "toi", "sang"],
    mauNhan: [...Object.keys(MAU_NHAN), "tu-chon"],
    matDo: ["thoang", "gon"],
    kieuTin: ["bong-bong", "phang"],
    chatLieu: ["dac", "kinh"],
    kinhTo: ["trong", "mau"],
    phongTinAi: ["co-chan", "khong-chan"],
  };
  const HEX = /^#[0-9a-f]{6}$/i;
  const CHU_TOI = "#141413";

  function chuanHoaGiaoDien(cu) {
    const co = cu && typeof cu === "object" && !Array.isArray(cu) ? cu : null;
    const g = { ...MAC_DINH, ...(co || {}) };
    const banCu = co && Number.isFinite(Number(co.banMau)) ? Number(co.banMau) : 0;
    // Bản 2.1 mặc định chủ đề tối. Dữ liệu cũ còn để "Theo Windows" (mặc định của bản trước nữa) thì chuyển một lần;
    // từ khi có banMau, "Theo Windows" người dùng tự chọn được giữ nguyên.
    if (co && !banCu && g.chuDe === "he-thong") g.chuDe = "toi";
    for (const [k, ds] of Object.entries(LUA_CHON)) if (!ds.includes(g[k])) g[k] = MAC_DINH[k];
    for (const k of ["nenToi", "nenSang", "mauNhanTuChon"]) g[k] = typeof g[k] === "string" && HEX.test(g[k]) ? g[k].toLowerCase() : MAC_DINH[k];
    // Bảng màu 3: nền mặc định cũ → nền mặc định mới (màu người dùng tự chọn giữ nguyên). Ai cố ý chọn đúng màu mặc
    // định cũ thì không phân biệt được — có mẫu "(2.2)" để chọn lại.
    if (banCu < 3) {
      if (g.nenToi === "#0b0d14") g.nenToi = MAC_DINH.nenToi;
      if (g.nenSang === "#f4f5fa") g.nenSang = MAC_DINH.nenSang;
    }
    const co2 = Number(g.coChu);
    g.coChu = Number.isFinite(co2) ? Math.min(19, Math.max(12, Math.round(co2 * 2) / 2)) : MAC_DINH.coChu; // thanh trượt bước 0,5
    for (const k of ["thanhBen", "kinhTuTat"]) g[k] = typeof g[k] === "boolean" ? g[k] : MAC_DINH[k];
    // 2.5 Ultraconnector: giao diện Liquid Glass thành mặc định — dữ liệu cũ (chưa có dấu) chuyển sang Kính MỘT lần.
    if (co && co.daChuyenKinh25 !== true) g.chatLieu = "kinh";
    g.daChuyenKinh25 = true;
    g.banMau = BAN_MAU;
    return g;
  }

  // ---------------------------------------------------------------- màu
  const kenh = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  const hexTu = (r, g, b) => `#${[r, g, b].map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("")}`;
  // Trộn hai màu trong sRGB: t = 0 → a, t = 1 → b.
  function tronMau(a, b, t) {
    return hexTu(...[1, 3, 5].map((i) => kenh(a, i) * (1 - t) + kenh(b, i) * t));
  }
  // Độ sáng tương đối WCAG (0 = đen, 1 = trắng).
  function doSangMau(hex) {
    const k = (i) => {
      const c = kenh(hex, i) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * k(1) + 0.7152 * k(3) + 0.0722 * k(5);
  }
  function tuongPhan(a, b) {
    const [x, y] = [doSangMau(a), doSangMau(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  }
  // Chữ trên nền màu (nút chính, nút Gửi, công tắc bật): trắng khi đủ đọc (≥ 4.5:1) hoặc không kém chữ tối; ngược lại
  // chữ tối của app.
  function mauChuTrenNen(hex) {
    const trang = tuongPhan(hex, "#ffffff");
    return trang >= 4.5 || trang >= tuongPhan(hex, CHU_TOI) ? "#ffffff" : CHU_TOI;
  }
  // Bộ màu nhấn đã tính sẵn ra hex (ghi thẳng vào biến CSS, không để chuỗi color-mix() trong style inline).
  function bangMauNhan(g) {
    let m;
    if (g?.mauNhan === "tu-chon" && HEX.test(g.mauNhanTuChon || "")) {
      const c = g.mauNhanTuChon.toLowerCase();
      m = [c, tronMau(c, "#ffffff", 0.38), tronMau(c, "#000000", 0.12), tronMau(c, "#000000", 0.28)];
    } else m = MAU_NHAN[g?.mauNhan] || MAU_NHAN.tim;
    return { nhan: m[0], nhan2: m[1], nguoiA: m[2], nguoiB: m[3], nhanChu: mauChuTrenNen(m[2]) };
  }

  const api = { BAN_MAU, MAC_DINH, NEN_TOI, NEN_SANG, MAU_NHAN, TEN_MAU_NHAN, LUA_CHON, HEX, chuanHoaGiaoDien, tronMau, doSangMau, tuongPhan, mauChuTrenNen, bangMauNhan };
  if (typeof module === "object" && module?.exports) module.exports = api;
  if (typeof window === "object" && window) window.giaoDienChuan = api;
})();
