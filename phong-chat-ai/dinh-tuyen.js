// Định tuyến một lượt hỏi AI (tiến trình chính) theo "Cách kết nối" của AI đó (caiDat.ai[id].ketNoi):
//   "goi"     — Gói tháng: app CLI chính chủ, đăng nhập tài khoản (như trước 2.5).
//   "api"     — Chỉ API key: phòng 💬 Chỉ trò chuyện gọi API trực tiếp (ket-noi-api.js); phòng có công cụ chạy app CLI
//               chính chủ bằng API key (cli.js, thamSo.khoaApi) — vẫn đủ công cụ, agent, trình duyệt.
//   "tu-dong" — API trước; API hết tiền / key hỏng / lỗi thì lượt đó tự chuyển sang gói tháng (và tạm ngưng API một lúc
//               nếu hết tiền, key hỏng, hoặc máy chủ API chỉ nhận app tương tác chính chủ của nó — "chan-may-khach").
// DeepSeek không có gói tháng: luôn là "api" (phòng có công cụ chạy Claude Code trỏ tới cổng Anthropic của DeepSeek).
// Mọi nơi hỏi AI (phòng chat, Dịch, Mô phỏng, Thử kết nối) đều đi qua hoi() ở đây.
"use strict";
const cli = require("./cli");
const api = require("./ket-noi-api");

const CHE_DO = ["goi", "api", "tu-dong"];
// Bấm Dừng trước khi lượt kịp gọi API / app (đang đọc key…): nhớ mã để không bắt đầu nữa.
const daHuy = new Map(); // maYeuCau → hẹn xóa
const sach = (ma) => String(ma || "").replace(/[^\w-]/g, "");
function biHuy(thamSo) {
  return daHuy.has(sach(thamSo.maYeuCau));
}
const DA_DUNG = { ok: false, text: "Đã dừng.", daDung: true };
// Mã lỗi phía API làm tạm ngưng gọi API (chế độ Tự động đi thẳng gói tháng một lúc) và lý do nói với người dùng.
const MA_TAM_NGUNG = ["het-tien", "khoa-sai", "chan-may-khach"];
const LY_DO_TAM_NGUNG = { "het-tien": "hết tiền", "khoa-sai": "key không dùng được", "chan-may-khach": "máy chủ API chỉ nhận app chính chủ của nó" };
let layKhoa = async () => null; // (ncc) → key; main.js đăng ký (khoa-api.js)
let nguonApi = {}; // ncc → baseURL (chỉ khi chạy từ mã nguồn để kiểm thử)
let layDiaChi = () => ""; // (ncc) → địa chỉ API tùy chỉnh người dùng lưu cùng key ("" = chính thức); main.js đăng ký

function datNguonKhoa(f) {
  layKhoa = typeof f === "function" ? f : async () => null;
}
function datNguonApi(o) {
  nguonApi = o && typeof o === "object" ? o : {};
}
function datNguonDiaChi(f) {
  layDiaChi = typeof f === "function" ? f : () => "";
}
const diaChiCua = (ncc) => nguonApi[ncc] || layDiaChi(ncc) || undefined;

function nccCua(cauHinh) {
  return api.NCC_CUA_ENGINE[cauHinh?.engine] || null;
}
function coGoiThang(cauHinh) {
  return cauHinh?.engine !== "deepseek";
}
function cheDoKetNoi(cauHinh) {
  if (!nccCua(cauHinh)) return "goi";
  if (!coGoiThang(cauHinh)) return "api";
  return CHE_DO.includes(cauHinh?.ketNoi) ? cauHinh.ketNoi : "goi";
}

const tenAi = (thamSo) => cli.AI_MAC_DINH[thamSo.id]?.ten || api.NCC[nccCua(thamSo.cauHinh)]?.ten || "AI";
const ghiChu = (thamSo, text) => {
  try {
    thamSo.onSuKien?.({ loai: "ghi-chu", text });
  } catch {
    // giao diện đóng: bỏ qua
  }
};

// Lượt chạy bằng gói tháng thay cho API: gắn thông báo (hiện một lần trong phòng) và đánh dấu đường đã chạy.
async function chayGoi(thamSo, lyDo) {
  if (lyDo) ghiChu(thamSo, `${lyDo} → trả lời bằng gói tháng qua app.`);
  const kq = await cli.hoi({ ...thamSo, khoaApi: null });
  if (!kq || typeof kq !== "object") return kq;
  return { ...kq, duongKetNoi: "goi", ...(lyDo && kq.ok ? { thongBao: kq.thongBao || `ℹ️ ${lyDo} — lượt này đã trả lời bằng gói tháng qua app.` } : {}) };
}

async function hoi(thamSo) {
  const cauHinh = thamSo.cauHinh || {};
  const cheDo = cheDoKetNoi(cauHinh);
  if (cheDo === "goi") {
    const kq = await cli.hoi({ ...thamSo, khoaApi: null });
    return kq && typeof kq === "object" ? { ...kq, duongKetNoi: "goi" } : kq;
  }
  const ncc = nccCua(cauHinh);
  const tuDong = cheDo === "tu-dong" && coGoiThang(cauHinh);
  const ten = tenAi(thamSo);
  let khoa = null;
  try {
    khoa = await layKhoa(ncc);
  } catch {
    khoa = null;
  }
  if (!khoa) {
    if (tuDong) return chayGoi(thamSo, `${ten}: chưa nhập API key`);
    return { ok: false, text: `${ten} đang đặt kết nối bằng API key nhưng chưa có key — Cài đặt → Kết nối AI → ${ten} → nhập API key (${api.NCC[ncc].trangKhoa}).`, duongKetNoi: "api" };
  }
  if (biHuy(thamSo)) return DA_DUNG;
  const tn = api.layTamNgung(ncc);
  if (tn && tuDong) return chayGoi(thamSo, `${api.NCC[ncc].ten} đang tạm ngưng (${LY_DO_TAM_NGUNG[tn.ma] || "lỗi API"})`);

  const quyen = thamSo.phong?.quyen || "chat";
  let kq;
  if (quyen === "chat") {
    // Người gọi tưởng đang nối phiên app (Mô phỏng: chỉ gửi phần mới, không kèm lời giới thiệu): API không có phiên —
    // báo "phiên lỗi" để người gọi gửi lại đầy đủ (mo-phong/phien.js làm vậy khi gặp loiPhien).
    if (thamSo.phien && !thamSo.promptDayDu && !thamSo.promptApi) return { ok: false, loiPhien: true, text: "Phiên app không dùng được qua API — gửi lại đầy đủ.", duongKetNoi: "api" };
    kq = await api.hoiTrucTiep({
      ncc,
      khoa,
      model: cauHinh.model,
      effort: cauHinh.effort,
      // Chế độ nhanh của Claude (chỉ Claude API dùng; nhà cung cấp khác bỏ qua).
      nhanh: cauHinh.nhanh === true,
      promptApi: thamSo.promptApi,
      prompt: thamSo.promptDayDu || thamSo.prompt,
      // Gọi thẳng API không có phiên: ảnh gần nhất trong lịch sử (hỏi tiếp về ảnh lượt trước AI vẫn thấy).
      anh: thamSo.anhDayDu || thamSo.anh,
      maYeuCau: thamSo.maYeuCau,
      onSuKien: thamSo.onSuKien,
      baseURL: diaChiCua(ncc),
      tuyChinh: !!layDiaChi(ncc),
    });
  } else {
    kq = await cli.hoi({ ...thamSo, khoaApi: { ncc, khoa, baseURL: diaChiCua(ncc) || null } });
    if (kq && typeof kq === "object") kq = { ...kq, duongKetNoi: "api", ...(kq.ok && kq.model && !/ · API$/.test(kq.model) ? { model: `${kq.model} · API` } : {}) };
  }
  // API trả lời được: bỏ tạm ngưng cũ (vd. đã nạp tiền) — ở "API key" app vẫn gọi API mỗi lượt, thẻ không được báo sai.
  if (kq?.ok) api.boTamNgung(ncc);
  if (!kq || kq.ok || kq.daDung) return kq;

  // Lỗi phía API: đường gọi thẳng có maLoi; đường app CLI có loiApi (cli.js đọc chữ lỗi của công cụ).
  const ma = kq.maLoi || kq.loiApi?.ma || null;
  if (MA_TAM_NGUNG.includes(ma)) api.datTamNgung(ncc, ma, kq.text);
  const loiPhiaApi = quyen === "chat" ? kq.loaiLoi === "chuyen" : !!kq.loiApi;
  // Lượt có công cụ đã chạy công cụ rồi mới lỗi API (ở ✏️ / ⚡ có thể đã sửa file, chạy lệnh): KHÔNG chạy lại cả lượt bằng gói
  // tháng (làm hai lần) — báo lỗi, người dùng xem lại rồi bấm Thử lại. 👁 Chỉ đọc thì chạy lại được (chỉ tốn lượt).
  if (tuDong && loiPhiaApi && kq.daChayCongCu && (quyen === "sua" || quyen === "toan")) {
    return { ...kq, text: `${kq.text}\n\nℹ️ Lượt này đã dùng công cụ (có thể đã sửa file / chạy lệnh) trước khi API báo lỗi nên app không tự chạy lại bằng gói tháng — kiểm tra lại rồi bấm ↻ Thử lại.` };
  }
  if (tuDong && loiPhiaApi && !biHuy(thamSo)) {
    const lyDo =
      {
        "het-tien": "hết tiền / chạm hạn mức",
        "khoa-sai": "API key không dùng được",
        "chan-may-khach": "chỉ cho app chính chủ của máy chủ đó dùng key (từ chối cách app gọi)",
        "gioi-han": "đang giới hạn tốc độ",
        "qua-tai": "máy chủ quá tải",
        mang: "không kết nối được",
      }[ma] || "báo lỗi";
    return chayGoi(thamSo, `${api.NCC[ncc].ten} ${lyDo}`);
  }
  return kq;
}

function dung(maYeuCau) {
  const ma = sach(maYeuCau);
  if (ma) {
    clearTimeout(daHuy.get(ma));
    const hen = setTimeout(() => daHuy.delete(ma), 30 * 60_000);
    hen.unref?.();
    daHuy.set(ma, hen);
  }
  api.dung(maYeuCau);
  cli.dung(maYeuCau);
}
function dungTatCa() {
  api.dungTatCa();
  cli.dungTatCa();
}

module.exports = { hoi, dung, dungTatCa, datNguonKhoa, datNguonApi, datNguonDiaChi, cheDoKetNoi, coGoiThang, nccCua, CHE_DO };
