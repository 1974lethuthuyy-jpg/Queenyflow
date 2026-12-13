// Bộ máy mô phỏng nhiều AI của "Ultraconnector" (trước là Xóm Trọ AI) (đặc tả: DAC-TA.md).
// AN TOÀN: không có code nào ở đây chạy tiến trình, mở mạng hay ghi file thật; lệnh của nhân vật chỉ được giả lập.
const { kiemTraKichBan } = require("./kich-ban");
const { docKhoangThoiGian, dinhDangKhoang } = require("./thoi-gian");
const { MO_TA_DINH_DANG, VI_DU_KICH_BAN } = require("./mo-ta-dinh-dang");
const { PhienMoPhong } = require("./phien");

// goi.js (zip / .bat / argv) được viết riêng; nạp lười để index.js vẫn chạy được khi file đó chưa có.
let goiDaNap = null;
function layGoi() {
  if (goiDaNap) return goiDaNap;
  try {
    goiDaNap = require("./goi");
  } catch (e) {
    if (e?.code !== "MODULE_NOT_FOUND" || !/[\\/]goi(\.js)?['"]?/.test(String(e.message))) throw e;
  }
  return goiDaNap;
}

function quaGoi(ten) {
  return (...thamSo) => {
    const goi = layGoi();
    if (!goi || typeof goi[ten] !== "function") throw new Error(`Chưa có mô-đun gói kịch bản (mo-phong/goi.js) cho ${ten}().`);
    return goi[ten](...thamSo);
  };
}

module.exports = {
  kiemTraKichBan,
  docKhoangThoiGian,
  dinhDangKhoang,
  MO_TA_DINH_DANG,
  VI_DU_KICH_BAN,
  /** .json | .zip → { ok, loi, canhBao, kichBan, soTep } (xem goi.js) */
  docGoi: quaGoi("docGoi"),
  /** kịch bản → Buffer zip */
  taoGoi: quaGoi("taoGoi"),
  /** { duongDanApp, duongDanKichBan, tuyChon } → nội dung .bat */
  taoBat: quaGoi("taoBat"),
  /** nội dung .bat → { duongDanKichBan, tuyChon } (chỉ đọc chữ, không chạy) */
  phanTichBat: quaGoi("phanTichBat"),
  /** process.argv → { duongDanKichBan, tuyChon } */
  phanTichThamSo: quaGoi("phanTichThamSo"),
  PhienMoPhong,
};
