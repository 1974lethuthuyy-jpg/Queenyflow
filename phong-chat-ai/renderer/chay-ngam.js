// Chạy ngầm ở khay hệ thống: phần logic thuần (không đụng Electron) để kiểm thử được — quyết định khi bấm ✕, đếm việc
// đang chạy, chữ cho khay / hộp thoại / thông báo, hạn chế thông báo theo phòng, nhận ra WM_CLOSE do chương trình khác
// gửi (Windows), tham số "Mở cùng Windows", lấy ảnh nhỏ từ file .ico. Dùng chung cho tiến trình chính (main.js require
// file này) và giao diện (window.chayNgam). Nằm trong renderer/ để bộ cài đóng gói theo (bộ cài chỉ chép renderer/**
// và vài file ở thư mục gốc).
(function () {
  const TEN_APP = "Ultraconnector";
  // Trùng build.appId trong package.json: lối tắt Start/Desktop do bộ cài tạo mang đúng mã này, nên thông báo Windows
  // (toast) hiện đúng tên + biểu tượng app và app đang chạy gộp chung nút với lối tắt đã ghim trên thanh tác vụ.
  const APP_USER_MODEL_ID = "vn.queenyflow.xomtroai";
  const TEN_AI = { claude: "Claude", gemini: "Gemini", gpt: "GPT", deepseek: "DeepSeek" };
  // caiDat.* của tính năng: bấm ✕ thì ẩn xuống khay, thông báo khi app đang ẩn, mở cùng Windows, đã báo "vẫn chạy ngầm".
  const MAC_DINH = { chayNgam: true, thongBaoKhiAn: true, moCungWindows: false, daBaoChayNgam: false };
  const KHOANG_THONG_BAO_MS = 10_000; // mỗi phòng tối đa một thông báo trong khoảng này
  const DO_DAI_XEM_TRUOC = 120;
  const CO_TEN_PHONG = 32;
  // Giới hạn của Windows cho bóng thông báo ở khay (NOTIFYICONDATA): tiêu đề 63, nội dung 255, chú thích 127 ký tự.
  const TOI_DA_TIEU_DE = 63;
  const TOI_DA_NOI_DUNG = 255;
  const TOI_DA_CHU_THICH = 127;
  // Thông điệp cửa sổ Windows (hookWindowMessage).
  const WM_CLOSE = 0x0010;
  const WM_SYSCOMMAND = 0x0112;
  const SC_CLOSE = 0xf060;
  const CO_AN = "--an"; // tham số khi Windows mở app lúc đăng nhập: chỉ hiện biểu tượng ở khay, không mở cửa sổ
  const LOAI_VIEC = ["luotAi", "moPhong", "taiModel", "dich"];
  const TEN_KET_QUA = { "thanh-cong": "Thành công", "that-bai": "Thất bại", "tu-tat-may": "Tự tắt máy", "het-luot": "Hết lượt", "nguoi-dung-dung": "Bạn đã dừng", loi: "Lỗi" };

  // Cắt theo ký tự hiển thị (không chẻ đôi emoji / cặp surrogate), thêm "…" khi bị cắt.
  function catKyTu(text, toiDa) {
    const kt = Array.from(String(text ?? ""));
    if (kt.length <= toiDa) return kt.join("");
    return `${kt
      .slice(0, Math.max(0, toiDa - 1))
      .join("")
      .trimEnd()}…`;
  }

  // ------------------------------------------------ cài đặt
  // Dữ liệu cũ chưa có các khóa này (hoặc giá trị hỏng) → mặc định: chạy ngầm BẬT, thông báo BẬT, mở cùng Windows TẮT.
  function chuanHoaCaiDat(caiDat) {
    const c = caiDat && typeof caiDat === "object" ? caiDat : {};
    const ra = {};
    for (const k of Object.keys(MAC_DINH)) ra[k] = typeof c[k] === "boolean" ? c[k] : MAC_DINH[k];
    return ra;
  }

  // ------------------------------------------------ bấm ✕
  // "an": ẩn xuống khay (việc vẫn chạy) · "hoi": hỏi trước (đang có việc) · "thoat": đóng hẳn.
  // Đang thoát thật (Thoát hẳn, Windows tắt máy, bộ cài đóng app…) thì không bao giờ ẩn hay hỏi. Không có khay hệ
  // thống thì không ẩn "vào hư không": chỉ hỏi khi đang có việc (chọn Chạy ngầm = thu nhỏ), không có việc thì đóng.
  function quyetDinhDong({ chayNgam, dangThoat, soViec, coKhay } = {}) {
    if (dangThoat) return "thoat";
    if (chayNgam && coKhay) return "an";
    return Number(soViec) > 0 ? "hoi" : "thoat";
  }

  // ------------------------------------------------ đếm việc đang chạy
  function chuanHoaDem(dem) {
    const d = dem && typeof dem === "object" ? dem : {};
    const ra = {};
    for (const k of LOAI_VIEC) {
      const n = Math.floor(Number(d[k]));
      ra[k] = Number.isFinite(n) && n > 0 ? n : 0;
    }
    return ra;
  }
  function tongViec(dem) {
    const d = chuanHoaDem(dem);
    return LOAI_VIEC.reduce((s, k) => s + d[k], 0);
  }
  const NHAN_VIEC = {
    luotAi: (n) => `${n} lượt AI`,
    moPhong: (n) => `${n} mô phỏng`,
    taiModel: (n) => (n === 1 ? "tải model" : `tải ${n} model`),
    dich: (n) => `${n} việc dịch`,
  };
  // "2 lượt AI, 1 mô phỏng, tải model, 1 việc dịch" — "" khi không có gì.
  function moTaViec(dem) {
    const d = chuanHoaDem(dem);
    return LOAI_VIEC.filter((k) => d[k] > 0)
      .map((k) => NHAN_VIEC[k](d[k]))
      .join(", ");
  }
  const vietHoaDau = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  // Dòng trạng thái (mờ) trong menu của khay.
  function dongTrangThai(dem) {
    const mt = moTaViec(dem);
    return mt ? `Đang chạy: ${mt}` : "Không có việc nào đang chạy";
  }
  // Chữ khi rê chuột lên biểu tượng ở khay.
  function chuChuThich(dem) {
    const n = tongViec(dem);
    return catKyTu(n ? `${TEN_APP} — ${n} việc đang chạy` : TEN_APP, TOI_DA_CHU_THICH);
  }

  // Chỗ của biểu tượng app, theo hệ điều hành.
  function viTriKhay(nenTang) {
    if (nenTang === "darwin") return "thanh menu (góc trên bên phải màn hình)";
    if (nenTang === "win32") return "khay hệ thống (góc phải dưới thanh tác vụ, cạnh đồng hồ; có thể nằm trong mũi tên ^)";
    return "khay hệ thống";
  }

  function ghiChuDung(dem) {
    const d = chuanHoaDem(dem);
    const ghi = [];
    if (d.luotAi) ghi.push("AI đang trả lời sẽ bị cắt ngang.");
    if (d.moPhong) ghi.push("Mô phỏng được tạm dừng và lưu lại, mở app bấm ▶ là chạy tiếp.");
    if (d.taiModel) ghi.push("Tải model lại sau sẽ nối tiếp phần đã tải.");
    return ghi.join(" ");
  }

  // "2 lượt AI, 1 mô phỏng." + ghi chú cái gì bị dừng / được giữ lại.
  function cauViec(dem, them = "") {
    const mt = moTaViec(dem);
    return [mt ? `${vietHoaDau(mt)}.` : "", them, ghiChuDung(dem)].filter(Boolean).join(" ");
  }

  // Hộp thoại khi bấm ✕ lúc chưa bật chạy ngầm (hoặc không có khay) mà đang có việc: chống lỡ tay đóng app.
  function cauHoiDong(dem, { coKhay = true, nenTang = "win32" } = {}) {
    const chayNgam = coKhay ? `“Chạy ngầm”: ẩn cửa sổ, việc vẫn chạy tiếp; mở lại bằng biểu tượng ở ${viTriKhay(nenTang)}.` : "“Chạy ngầm”: thu nhỏ cửa sổ, việc vẫn chạy tiếp.";
    return {
      message: `Đang có ${tongViec(dem)} việc AI đang chạy`,
      detail: `${cauViec(dem, "Thoát sẽ dừng hết.")}\n\n${chayNgam}`,
      buttons: ["Chạy ngầm", "Thoát hẳn", "Hủy"],
      defaultId: 0,
      cancelId: 2,
    };
  }

  // Hộp xác nhận "Thoát hẳn" ở khay khi đang có việc.
  function cauHoiThoat(dem) {
    return {
      message: `Thoát sẽ dừng ${tongViec(dem)} việc đang chạy`,
      detail: cauViec(dem),
      buttons: ["Thoát hẳn", "Hủy"],
      defaultId: 0,
      cancelId: 1,
    };
  }

  // Lần đầu bấm ✕ ẩn app: báo app vẫn chạy và chỗ tìm lại.
  function thongBaoLanDau(nenTang = "win32") {
    const body =
      nenTang === "darwin"
        ? "App vẫn chạy ở thanh menu (góc trên bên phải màn hình). Bấm biểu tượng → “Mở Ultraconnector” để mở lại; “Thoát hẳn” để tắt hẳn."
        : `App vẫn chạy ở ${viTriKhay(nenTang)}. Bấm biểu tượng để mở lại; chuột phải → “Thoát hẳn” để tắt hẳn.`;
    return { title: catKyTu(`${TEN_APP} vẫn đang chạy ngầm`, TOI_DA_TIEU_DE), body: catKyTu(body, TOI_DA_NOI_DUNG) };
  }

  // ------------------------------------------------ thông báo khi app đang ẩn
  const thoatRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Đoạn đầu của câu trả lời: bỏ "[Claude]:" ở đầu, bỏ ký hiệu Markdown, gộp khoảng trắng, cắt ~120 ký tự.
  function xemTruoc(text, tenAi = "", toiDa = DO_DAI_XEM_TRUOC) {
    let t = String(text ?? "");
    if (tenAi) t = t.replace(new RegExp(`^\\s*\\[?${thoatRegex(tenAi)}\\]?[ \\t]*:[ \\t]*`, "i"), "");
    t = t
      .replace(/```[^\n]*\n?/g, " ")
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, "")
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return catKyTu(t, toiDa);
  }

  // Tiêu đề + nội dung thông báo khi một lượt AI xong (trả lời hoặc lỗi) hay một mô phỏng kết thúc.
  // tt: { loai: "chat" | "mo-phong", tenPhong, ai, ok, text, ketQua, lyDo }
  function noiDungThongBao(tt = {}) {
    const ten = catKyTu(String(tt.tenPhong || "").trim() || (tt.loai === "mo-phong" ? "Mô phỏng" : "Phòng chat"), CO_TEN_PHONG);
    if (tt.loai === "mo-phong") {
      const loi = tt.ketQua === "loi";
      const body = xemTruoc([TEN_KET_QUA[tt.ketQua] || tt.ketQua || "", tt.lyDo || ""].filter(Boolean).join(" — ")) || "Bấm để xem kết quả.";
      return { title: catKyTu(loi ? `Mô phỏng «${ten}» gặp lỗi` : `Mô phỏng «${ten}» đã kết thúc`, TOI_DA_TIEU_DE), body };
    }
    const ai = TEN_AI[tt.ai] || String(tt.ai || "AI");
    if (tt.ok === false) return { title: catKyTu(`${ai} gặp lỗi trong «${ten}»`, TOI_DA_TIEU_DE), body: xemTruoc(tt.text, ai) || "Lỗi không rõ." };
    return { title: catKyTu(`${ai} trả lời trong «${ten}»`, TOI_DA_TIEU_DE), body: xemTruoc(tt.text, ai) || "(trả lời trống)" };
  }

  // Mỗi khóa (phòng) tối đa một lần trong khoangMs — chặn thông báo dồn dập khi nhiều AI trả lời liền nhau.
  function taoBoHanChe(khoangMs = KHOANG_THONG_BAO_MS) {
    const lan = new Map();
    return {
      duoc(khoa, bayGio = Date.now()) {
        const cu = lan.get(khoa);
        if (cu !== undefined && bayGio - cu < khoangMs) return false;
        lan.set(khoa, bayGio);
        if (lan.size > 200) for (const [k, t] of lan) if (bayGio - t >= khoangMs) lan.delete(k);
        return true;
      },
    };
  }

  // ------------------------------------------------ Windows: ai đóng cửa sổ?
  // wParam của hookWindowMessage là Buffer (4 hoặc 8 byte, little-endian); lệnh SC_* nằm ở 16 bit thấp.
  function docWParam(w) {
    if (typeof w === "number") return w >>> 0;
    if (typeof w === "bigint") return Number(BigInt.asUintN(32, w));
    if (w && typeof w.length === "number" && w.length >= 4) return (w[0] | (w[1] << 8) | (w[2] << 16) | (w[3] << 24)) >>> 0;
    if (w && typeof w.length === "number" && w.length >= 2) return w[0] | (w[1] << 8);
    return 0;
  }
  // WM_SYSCOMMAND/SC_CLOSE: người dùng đóng bằng Alt+F4, menu hệ thống, nút đóng trên thanh tác vụ (4 bit thấp do
  // Windows dùng riêng nên phải bỏ đi khi so).
  const laLenhDong = (wParam) => (docWParam(wParam) & 0xfff0) === SC_CLOSE;

  // Nút ✕ của app không đi qua thông điệp nào; Alt+F4 / thanh tác vụ đi qua SC_CLOSE rồi mới tới WM_CLOSE. WM_CLOSE
  // không kèm SC_CLOSE là do chương trình khác gửi (bộ cài/gỡ app đóng app để cập nhật, taskkill, Task Manager):
  // phải thoát thật, không ẩn xuống khay.
  function taoBoNhanDong(choMs = 1500) {
    let lucLenhDong = -Infinity;
    let lucWmClose = 0;
    return {
      lenhDong(bayGio = Date.now()) {
        lucLenhDong = bayGio;
      },
      wmClose(bayGio = Date.now()) {
        lucWmClose = bayGio - lucLenhDong <= choMs ? 0 : bayGio;
      },
      // Gọi trong sự kiện "close" (ngay sau WM_CLOSE); chỉ trả true một lần.
      dongTuNgoai(bayGio = Date.now()) {
        const ngoai = lucWmClose > 0 && bayGio - lucWmClose <= choMs;
        lucWmClose = 0;
        return ngoai;
      },
    };
  }

  // ------------------------------------------------ mở cùng Windows
  // Bản cài: "Ultraconnector.exe --an". Chạy từ mã nguồn (electron.exe): cần thêm đường dẫn app, đặt trong ngoặc kép.
  function thamSoMoCungMay({ daDongGoi = true, duongDanApp = "" } = {}) {
    return daDongGoi || !duongDanApp ? [CO_AN] : [`"${duongDanApp}"`, CO_AN];
  }
  const moAn = (argv) => Array.isArray(argv) && argv.some((x) => String(x).toLowerCase() === CO_AN);

  // ------------------------------------------------ Linux: có vùng khay thật không?
  // Electron tạo biểu tượng khay được cả khi màn hình không có vùng khay (GNOME không có AppIndicator, Wayland, xvfb…):
  // biểu tượng khi đó không hiện ở đâu và Electron không báo gì. Biểu tượng chỉ chắc chắn hiện khi DBus phiên có "chủ
  // khay" StatusNotifierWatcher (KDE, GNOME có AppIndicator, XFCE, Cinnamon, MATE, LXQt…) — Chromium cũng hỏi đúng tên
  // này trước khi đặt biểu tượng. Hỏi bằng dbus-send, không có thì gdbus (cùng một câu NameHasOwner).
  const TEN_CHU_KHAY = "org.kde.StatusNotifierWatcher";
  const LENH_HOI_KHAY_LINUX = [
    ["dbus-send", ["--session", "--print-reply", "--reply-timeout=2000", "--dest=org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.NameHasOwner", `string:${TEN_CHU_KHAY}`]],
    ["gdbus", ["call", "--session", "--timeout", "2", "--dest", "org.freedesktop.DBus", "--object-path", "/org/freedesktop/DBus", "--method", "org.freedesktop.DBus.NameHasOwner", TEN_CHU_KHAY]],
  ];
  // Địa chỉ DBus phiên: biến môi trường, không có thì ổ cắm mặc định $XDG_RUNTIME_DIR/bus. Không có → null (không hỏi,
  // để dbus-send khỏi tự dựng một DBus mới).
  function diaChiDbusPhien(env, coFile = () => false) {
    const e = env && typeof env === "object" ? env : {};
    const dc = String(e.DBUS_SESSION_BUS_ADDRESS ?? "").trim();
    if (dc) return dc;
    const run = String(e.XDG_RUNTIME_DIR ?? "")
      .trim()
      .replace(/\/+$/, "");
    if (run.startsWith("/") && coFile(`${run}/bus`)) return `unix:path=${run}/bus`;
    return null;
  }
  // Trả lời của NameHasOwner: dbus-send in "boolean true", gdbus in "(true,)". Không đọc được → null.
  function docCoChuKhay(ra) {
    const s = String(ra ?? "");
    if (/^\s*boolean\s+true\s*$/m.test(s) || /^\s*\(\s*true\s*,?\s*\)\s*$/m.test(s)) return true;
    if (/^\s*boolean\s+false\s*$/m.test(s) || /^\s*\(\s*false\s*,?\s*\)\s*$/m.test(s)) return false;
    return null;
  }
  // Mở "--an": tạo cửa sổ ẩn khi có biểu tượng khay và chưa chắc là không có vùng khay (khayHien: true / false / null =
  // Linux đang dò — dò ra không có thì app hiện cửa sổ lại). Chắc chắn không có khay → mở cửa sổ (thu nhỏ).
  const taoAnLucMo = ({ moAn: an, coBieuTuong, khayHien } = {}) => !!an && !!coBieuTuong && khayHien !== false;

  // ------------------------------------------------ ảnh cho khay
  // File .ico (mọi cỡ lưu dạng PNG, xem scripts/tao-icon.js) → dữ liệu PNG đúng cỡ `co` px (không có thì cỡ lớn kế tiếp,
  // rồi cỡ lớn nhất). Không đọc được → null.
  function anhTuIco(buf, co) {
    if (!buf || typeof buf.length !== "number" || buf.length < 6 || typeof buf.subarray !== "function") return null;
    const u16 = (o) => buf[o] | (buf[o + 1] << 8);
    const u32 = (o) => (buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24)) >>> 0;
    if (u16(0) !== 0 || u16(2) !== 1) return null;
    const ds = [];
    for (let i = 0, so = u16(4); i < so; i++) {
      const o = 6 + 16 * i;
      if (o + 16 > buf.length) break;
      const dai = u32(o + 8);
      const viTri = u32(o + 12);
      if (dai < 8 || viTri + dai > buf.length) continue;
      const png = buf.subarray(viTri, viTri + dai);
      if (png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) continue;
      ds.push({ rong: buf[o] || 256, png });
    }
    if (!ds.length) return null;
    ds.sort((a, b) => a.rong - b.rong);
    return (ds.find((x) => x.rong === co) || ds.find((x) => x.rong > co) || ds.at(-1)).png;
  }

  const api = {
    TEN_APP,
    APP_USER_MODEL_ID,
    TEN_AI,
    MAC_DINH,
    KHOANG_THONG_BAO_MS,
    DO_DAI_XEM_TRUOC,
    TOI_DA_TIEU_DE,
    TOI_DA_NOI_DUNG,
    TOI_DA_CHU_THICH,
    WM_CLOSE,
    WM_SYSCOMMAND,
    SC_CLOSE,
    CO_AN,
    catKyTu,
    chuanHoaCaiDat,
    quyetDinhDong,
    chuanHoaDem,
    tongViec,
    moTaViec,
    dongTrangThai,
    chuChuThich,
    viTriKhay,
    cauHoiDong,
    cauHoiThoat,
    thongBaoLanDau,
    xemTruoc,
    noiDungThongBao,
    taoBoHanChe,
    docWParam,
    laLenhDong,
    taoBoNhanDong,
    thamSoMoCungMay,
    moAn,
    TEN_CHU_KHAY,
    LENH_HOI_KHAY_LINUX,
    diaChiDbusPhien,
    docCoChuKhay,
    taoAnLucMo,
    anhTuIco,
  };
  if (typeof module === "object" && module?.exports) module.exports = api;
  if (typeof window === "object" && window) window.chayNgam = api;
})();
