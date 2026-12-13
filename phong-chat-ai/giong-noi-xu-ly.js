// Tiến trình nhận dạng giọng nói (Electron utilityProcess — giong-noi.js mở / tắt). Chạy Whisper bằng
// @huggingface/transformers (bản Node) + onnxruntime-node trên CPU. Chỉ đọc model trong thư mục dữ liệu app (không bao giờ
// tải gì từ mạng); âm thanh chỉ ở bộ nhớ.
//
// Thông điệp (main → đây):  { id, loai: "nap", thuMuc, model, dtype, doan, ngung } → { id, loai: "san-sang", ms, napBoNho }
//                           (doan: số giây tối đa của một khúc — 20 cho PhoWhisper, 30 cho turbo; ngung: tách khúc ở chỗ
//                           ngừng đầu tiên sau ngần ấy giây — 8 cho PhoWhisper, 0 cho turbo; xem catDoan)
//                           { id, loai: "nhan-dang", pcm, ngonNgu }          → { id, loai: "ket-qua", text, ms, ngonNgu }
// Lỗi: { id, loai: "loi", ma, chiTiet } — ma: "thieu-vcredist" (Windows thiếu Microsoft Visual C++ Redistributable),
// "bo-chay" (không nạp được onnxruntime), "model-hong", "chua-nap", "nhan-dang".
"use strict";
const Module = require("node:module");
const fs = require("node:fs");
const { catDoan, TAN_SO } = require("./giong-noi.js");

// Bản Node của @huggingface/transformers nạp "sharp" (thư viện ảnh, có mã máy riêng cho từng hệ điều hành) ngay lúc
// require. App không xử lý ảnh và không đóng gói sharp: thay bằng một hàm giả — gọi tới là lỗi rõ ràng.
const napGoc = Module._load;
Module._load = function (yeuCau, ...conLai) {
  if (yeuCau === "sharp") return sharpGia;
  const mod = napGoc.call(this, yeuCau, ...conLai);
  if (yeuCau === "onnxruntime-node") bocNapModel(mod);
  return mod;
};
function sharpGia() {
  throw new Error("Ultraconnector không đóng gói thư viện ảnh sharp");
}

// Bản Node của Transformers.js đưa ĐƯỜNG DẪN file .onnx cho onnxruntime. Trên Windows đường dẫn có thể có chữ ngoài ASCII
// (thư mục dữ liệu "%APPDATA%\Xóm Trọ AI", tên tài khoản có dấu…) — với những đường dẫn như vậy app tự đọc file rồi đưa
// byte cho onnxruntime, để việc mở file không phụ thuộc cách mã máy đổi tên file. Đường dẫn toàn ASCII giữ nguyên.
let soLanNapBoNho = 0;
const CO_CHU_NGOAI_ASCII = /[^\x20-\x7e]/;
function bocNapModel(ort) {
  const IS = ort?.InferenceSession;
  if (!IS || typeof IS.create !== "function" || IS.create.__xtaBoc) return;
  const taoGoc = IS.create;
  const tao = async function (dauVao, ...conLai) {
    if (typeof dauVao === "string" && CO_CHU_NGOAI_ASCII.test(dauVao)) {
      const b = await fs.promises.readFile(dauVao);
      soLanNapBoNho++;
      return taoGoc.call(this, new Uint8Array(b.buffer, b.byteOffset, b.byteLength), ...conLai);
    }
    return taoGoc.call(this, dauVao, ...conLai);
  };
  tao.__xtaBoc = true;
  IS.create = tao;
}

// Kênh: utilityProcess (process.parentPort) hoặc child_process.fork với serialization "advanced" (kiểm thử).
const kenh = process.parentPort
  ? { gui: (m) => process.parentPort.postMessage(m), nghe: (f) => process.parentPort.on("message", (e) => f(e.data)) }
  : { gui: (m) => process.send?.(m), nghe: (f) => process.on("message", f) };

let tf = null;
let asr = null;
let dangNap = null; // { model, dtype }
let doanGiay = 30;
let ngungGiay = 0;

function phanLoaiLoiNap(e) {
  const s = `${e?.code || ""} ${e?.message || e}`;
  if (/onnxruntime|ERR_DLOPEN_FAILED|\.node|specified module could not be found|DLL/i.test(s)) {
    return { ma: process.platform === "win32" ? "thieu-vcredist" : "bo-chay", chiTiet: String(e?.message || e).slice(0, 400) };
  }
  return { ma: "bo-chay", chiTiet: String(e?.message || e).slice(0, 400) };
}

async function nap({ thuMuc, model, dtype, doan, ngung }) {
  doanGiay = Number.isFinite(doan) && doan >= 10 && doan <= 30 ? doan : 30;
  ngungGiay = Number.isFinite(ngung) && ngung >= 2 && ngung < doanGiay ? ngung : 0;
  if (asr && dangNap?.model === model && dangNap?.dtype === dtype) return;
  if (!tf) {
    try {
      tf = require("@huggingface/transformers");
    } catch (e) {
      throw Object.assign(new Error("không nạp được bộ chạy"), phanLoaiLoiNap(e));
    }
    tf.env.allowRemoteModels = false;
    tf.env.allowLocalModels = true;
    tf.env.useFSCache = false;
    tf.env.useBrowserCache = false;
  }
  tf.env.localModelPath = thuMuc;
  try {
    asr = await tf.pipeline("automatic-speech-recognition", model, { dtype, device: "cpu", local_files_only: true });
    dangNap = { model, dtype };
  } catch (e) {
    asr = null;
    dangNap = null;
    const pl = phanLoaiLoiNap(e);
    throw Object.assign(new Error("không nạp được model"), pl.ma === "thieu-vcredist" ? pl : { ma: "model-hong", chiTiet: String(e?.message || e).slice(0, 400) });
  }
}

// "Tự nhận ngôn ngữ" (chỉ model nhiều thứ tiếng): Transformers.js không tự đoán — thiếu language thì nó ÉP tiếng Anh, tức
// là dịch lời nói sang tiếng Anh. Tự đoán như Whisper gốc: chạy bộ giải mã một bước trên 30 giây đầu, lấy mã ngôn ngữ có
// điểm cao nhất. Không đoán được thì dùng tiếng Việt.
async function doanNgonNgu(pcm) {
  try {
    const gc = asr.model?.generation_config;
    const dsMa = gc?.lang_to_id;
    if (!dsMa || gc.decoder_start_token_id == null) return "vi";
    const { input_features } = await asr.processor(pcm.subarray(0, 30 * TAN_SO));
    const dauVao = new tf.Tensor("int64", BigInt64Array.from([BigInt(gc.decoder_start_token_id)]), [1, 1]);
    const ra = await asr.model({ input_features, decoder_input_ids: dauVao });
    const diem = ra.logits.data;
    const V = ra.logits.dims.at(-1);
    const goc = diem.length - V;
    let tot = "";
    let cao = -Infinity;
    for (const [tok, id] of Object.entries(dsMa)) {
      const d = Number(diem[goc + id]);
      if (d > cao) {
        cao = d;
        tot = tok;
      }
    }
    return /^<\|([a-z]{2})\|>$/.exec(tot)?.[1] || "vi"; // mã 2 chữ như thư viện nhận (bỏ qua "yue", "haw")
  } catch {
    return "vi";
  }
}

async function nhanDang({ pcm, ngonNgu }) {
  if (!asr) throw Object.assign(new Error("chưa nạp model"), { ma: "chua-nap", chiTiet: "Chưa nạp model" });
  try {
    const language = ngonNgu === "tu-dong" ? await doanNgonNgu(pcm) : "vi";
    // Cắt ở chỗ ngừng (không gối khúc), nhận dạng từng khúc rồi nối — xem catDoan.
    const ra = [];
    for (const khuc of catDoan(pcm, doanGiay * TAN_SO, { toiThieu: ngungGiay * TAN_SO })) {
      let dinh = 0;
      for (let i = 0; i < khuc.length; i += 1) dinh = Math.max(dinh, Math.abs(khuc[i]));
      if (dinh < 0.01 || khuc.length < TAN_SO * 0.3) continue; // khúc lặng / quá ngắn: Whisper hay "bịa" chữ
      const kq = await asr(khuc, { task: "transcribe", language });
      const t = String(kq?.text ?? "").trim();
      if (t) ra.push(t);
    }
    return { text: ra.join(" "), ngonNgu: language };
  } catch (e) {
    throw Object.assign(new Error("lỗi nhận dạng"), { ma: "nhan-dang", chiTiet: String(e?.message || e).slice(0, 400) });
  }
}

// Một việc một lúc theo thứ tự đến.
let hang = Promise.resolve();
kenh.nghe((m) => {
  if (!m || typeof m !== "object") return;
  hang = hang.then(async () => {
    const t0 = Date.now();
    try {
      if (m.loai === "nap") {
        await nap(m);
        kenh.gui({ id: m.id, loai: "san-sang", ms: Date.now() - t0, napBoNho: soLanNapBoNho });
      } else if (m.loai === "nhan-dang") {
        if (!(m.pcm instanceof Float32Array)) throw Object.assign(new Error("âm thanh sai dạng"), { ma: "nhan-dang", chiTiet: "Âm thanh không hợp lệ" });
        const { text, ngonNgu } = await nhanDang(m);
        kenh.gui({ id: m.id, loai: "ket-qua", text, ms: Date.now() - t0, ngonNgu });
      }
    } catch (e) {
      kenh.gui({ id: m.id, loai: "loi", ma: e.ma || "loi", chiTiet: e.chiTiet || String(e?.message || e) });
    }
  });
});
