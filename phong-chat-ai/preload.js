const { contextBridge, ipcRenderer, webUtils } = require("electron");

const goi = (kenh) => (...thamSo) => ipcRenderer.invoke(kenh, ...thamSo);

// Đăng ký nghe sự kiện từ tiến trình chính; trả về hàm hủy đăng ký.
function nghe(kenh, cb) {
  const xuLy = (_e, duLieu) => cb(duLieu);
  ipcRenderer.on(kenh, xuLy);
  return () => ipcRenderer.removeListener(kenh, xuLy);
}

contextBridge.exposeInMainWorld("api", {
  nenTang: process.platform,

  // dữ liệu
  docDuLieu: goi("du-lieu:doc"),
  luuDuLieu: goi("du-lieu:luu"),

  // AI
  hoi: (yeuCau) => ipcRenderer.invoke("ai:hoi", yeuCau),
  dung: goi("ai:dung"),
  kiemTra: goi("ai:kiem-tra"),
  engine: goi("ai:engine"),
  caiDat: goi("ai:cai-dat"),
  capNhat: goi("ai:cap-nhat"), // (id) → mở cửa sổ lệnh cập nhật app của AI đó
  dangNhap: goi("ai:dang-nhap"),
  macDinh: goi("ai:mac-dinh"),
  moTerminal: goi("ai:mo-terminal"),
  kiemTraUltracode: goi("ai:kiem-tra-ultracode"),
  chonLenh: goi("ai:chon-lenh"),
  onSuKienAi: (cb) => nghe("ai:su-kien", cb),

  // API key (Ultraconnector) — giao diện chỉ đặt / xóa / kiểm tra, không bao giờ đọc được key
  khoaApi: {
    trangThai: goi("api:trang-thai"), // { anthropic|openai|google|deepseek: { co, cuoi?, luc?, tamNgung? } }
    dat: goi("api:dat-khoa"), // { ncc, khoa, diaChi? } → { ok, cuoi?, diaChi?, loi? } — diaChi: máy chủ tương thích OpenAI
    xoa: goi("api:xoa-khoa"), // { ncc }
    kiemTra: goi("api:kiem-tra"), // { ncc } → { ok, text }
    moTrangKhoa: goi("api:mo-trang-khoa"), // ncc → mở trang tạo key của hãng
  },

  // hạn mức gói (5 giờ / tuần)
  hanMuc: {
    doc: goi("han-muc:doc"),
    lamMoi: goi("han-muc:lam-moi"),
    onCapNhat: (cb) => nghe("han-muc:cap-nhat", cb),
  },

  // thư mục & máy tính
  chonThuMuc: goi("thu-muc:chon"),
  moThuMuc: goi("thu-muc:mo"),
  kiemTraMayTinh: goi("may-tinh:kiem-tra"),
  caiMayTinh: goi("may-tinh:cai"),
  // ảnh / video trong khung chat (tep-media.js): vé để hiện, chọn / dán tệp, menu chuột phải
  tep: {
    dangKy: goi("tep:dang-ky"), // ([đường dẫn]) → [{ ve, url, loai, ten, duong } | { loi }]
    chon: goi("tep:chon"),
    luuDan: goi("tep:luu-dan"), // ({ duLieu: ArrayBuffer, mime }) → info | { loi }
    boDan: goi("tep:bo-dan"), // (ve) — bỏ ảnh dán chưa gửi khỏi khay: xóa file ảnh dán đó
    menu: goi("tep:menu"), // (ve)
    hanhDong: goi("tep:hanh-dong"), // ({ ve, hd: thu-muc | mo | chep-duong | chep-anh | luu })
  },
  duongDanCuaFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },

  datChuDe: goi("giao-dien:chu-de"),
  onHieuUng: (cb) => nghe("giao-dien:hieu-ung", cb),
  thongTinApp: goi("app:thong-tin"),

  // <mo-dun-nhac> điều khiển nhạc Chrome / Cốc Cốc (nhac-windows.js)
  nhac: {
    batDau: (yc) => ipcRenderer.invoke("nhac:bat-dau", yc), // ({ thuLai }) → { hoTro, ly }
    lenh: (yc) => ipcRenderer.invoke("nhac:lenh", yc), // ({ lenh, phien | chiId }) → { ok, loi, soDung? }
    dung: goi("nhac:dung"),
    onTrangThai: (cb) => nghe("nhac:trang-thai", cb), // { phien: [{ id, tieuDe, ngheSi, trangThai, nguon, … }] }
    onAnh: (cb) => nghe("nhac:anh", cb), // { id, khoa, src } — ảnh bìa (data: URL)
    onTinhTrang: (cb) => nghe("nhac:tinh-trang", cb), // { tinhTrang, ma, chiTiet, … }
  },
  // </mo-dun-nhac>

  // <mo-dun-trinh-duyet> trình duyệt riêng của phòng (trinh-duyet.js)
  trinhDuyet: {
    mo: goi("trinh-duyet:mo"), // bảng bắt đầu xem phòng: { phongId, rong, cao, tiLe }
    dong: goi("trinh-duyet:dong"), // bảng thôi xem
    moPhong: goi("trinh-duyet:mo-phong"), // mở trình duyệt của phòng (tiến trình chính kiểm lại dữ liệu đã lưu)
    dongPhong: goi("trinh-duyet:dong-phong"), // tắt trình duyệt của phòng
    xoaPhong: goi("trinh-duyet:xoa-phong"), // xóa phòng: tắt trình duyệt + xóa hồ sơ (đăng nhập) và ảnh chụp của phòng
    chonTab: goi("trinh-duyet:chon-tab"), // { phongId, targetId } — targetId rỗng = tự theo tab AI dùng
    dieuHuong: goi("trinh-duyet:dieu-huong"), // { phongId, hanhDong: url|lui|toi|tai-lai, url }
    cuaSoThat: goi("trinh-duyet:cua-so-that"),
    kiemTra: goi("trinh-duyet:kiem-tra"), // trình duyệt nào có trên máy, phòng nào đang mở
    daVe: (phongId, frameId) => ipcRenderer.send("trinh-duyet:da-ve", { phongId, frameId }),
    nhap: (phongId, su) => ipcRenderer.send("trinh-duyet:nhap", { phongId, su }),
    onKhung: (cb) => nghe("trinh-duyet:khung", cb),
    onTab: (cb) => nghe("trinh-duyet:tab", cb),
    onTrangThai: (cb) => nghe("trinh-duyet:trang-thai", cb),
  },
  // </mo-dun-trinh-duyet>

  // <mo-dun-giong-noi> nói thay gõ — Whisper chạy trên máy (giong-noi.js)
  giongNoi: {
    trangThai: goi("giong-noi:trang-thai"), // danh mục model (đã tải?), lỗi bộ chạy gần nhất
    tai: goi("giong-noi:tai"), // { id } — tải model (tiến độ: onTienDo)
    huyTai: goi("giong-noi:huy-tai"),
    xoa: goi("giong-noi:xoa"), // { id }
    nap: goi("giong-noi:nap"), // { id } — khởi động sẵn lúc bắt đầu thu âm
    nhanDang: goi("giong-noi:nhan-dang"), // { id, pcm: Float32Array 16 kHz mono, ngonNgu } → { ok, text, ms, ma, loi }
    caiVcredist: goi("giong-noi:cai-vcredist"),
    moQuyenMicro: goi("giong-noi:mo-quyen-micro"),
    chep: goi("giong-noi:chep"), // { text } — chép chữ nhận được vào bộ nhớ tạm (không cần cửa sổ đang được chọn)
    onTienDo: (cb) => nghe("giong-noi:tien-do", cb),
  },
  // </mo-dun-giong-noi>

  // dịch & tóm tắt trên máy
  dich: {
    kiemTra: goi("dich:kiem-tra"),
    goiY: goi("dich:goi-y"),
    caiOllama: goi("dich:cai-ollama"),
    taiModel: (yc) => ipcRenderer.invoke("dich:tai-model", yc),
    huyTaiModel: goi("dich:huy-tai-model"),
    laTiengAnh: goi("dich:la-tieng-anh"),
    chay: (yc) => ipcRenderer.invoke("dich:chay", yc),
    huy: goi("dich:huy"),
    onTienDo: (cb) => nghe("dich:tien-do", cb),
    onTaiTienDo: (cb) => nghe("dich:tai-tien-do", cb),
  },

  // mô phỏng
  moPhong: {
    dsMau: goi("mo-phong:ds-mau"),
    docMau: goi("mo-phong:doc-mau"),
    docDuongDan: goi("mo-phong:doc-duong-dan"),
    moFile: goi("mo-phong:mo-file"),
    kiemTraText: goi("mo-phong:kiem-tra-text"),
    viet: (yc) => ipcRenderer.invoke("mo-phong:viet", yc),
    huyViet: goi("mo-phong:huy-viet"),
    luuFile: (yc) => ipcRenderer.invoke("mo-phong:luu-file", yc),
    xuatMau: goi("mo-phong:xuat-mau"),
    xuatGoi: goi("mo-phong:xuat-goi"),
    taoBat: goi("mo-phong:tao-bat"),
    tao: (yc) => ipcRenderer.invoke("mo-phong:tao", yc),
    thongTin: goi("mo-phong:thong-tin"),
    chay: goi("mo-phong:chay"),
    dieuKhien: (yc) => ipcRenderer.invoke("mo-phong:dieu-khien", yc),
    tuyChon: (yc) => ipcRenderer.invoke("mo-phong:tuy-chon", yc),
    guiTin: (yc) => ipcRenderer.invoke("mo-phong:gui-tin", yc),
    themTep: (yc) => ipcRenderer.invoke("mo-phong:them-tep", yc),
    baoCao: goi("mo-phong:bao-cao"),
    lamLai: goi("mo-phong:lam-lai"),
    xoa: goi("mo-phong:xoa"),
    onSuKien: (cb) => nghe("mo-phong:su-kien", cb),
    onTrangThai: (cb) => nghe("mo-phong:trang-thai", cb),
    onDangViet: (cb) => nghe("mo-phong:dang-viet", cb),
    onNgung: (cb) => nghe("mo-phong:ngung", cb),
    onVietTienDo: (cb) => nghe("mo-phong:viet-tien-do", cb),
  },

  // khởi động từ file .bat
  thamSoKhoiDong: goi("khoi-dong:tham-so"),
  onThamSoMoi: (cb) => nghe("khoi-dong:tham-so-moi", cb),

  // chạy ngầm ở khay hệ thống (tiến trình chính giữ cài đặt)
  chayNgam: {
    doc: goi("chay-ngam:doc"),
    dat: goi("chay-ngam:dat"),
    hienCuaSo: goi("chay-ngam:hien"),
    // Số phòng chat đang chạy chuỗi lượt (chat nhóm do giao diện điều phối): giữa hai lượt AI vẫn là việc đang chạy.
    baoPhongChay: (n) => ipcRenderer.send("chay-ngam:phong-chay", n),
    onCaiDat: (cb) => nghe("chay-ngam:cai-dat", cb), // đổi ở khay / tiến trình chính
    onCuaSo: (cb) => nghe("chay-ngam:cua-so", cb), // { an, focus }: cửa sổ đang ẩn / thu nhỏ, đang được chọn
    onMoPhong: (cb) => nghe("chay-ngam:mo-phong", cb), // bấm thông báo: mở phòng { phongId }
  },
});
