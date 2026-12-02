// Tiến trình nhận dạng giọng nói (Electron utilityProcess — giong-noi.js mở / tắt). Chạy Whisper bằng
// @huggingface/transformers (bản Node) + onnxruntime-node trên CPU. Chỉ đọc model trong thư mục dữ liệu app (không bao giờ
// tải gì từ mạng); âm thanh chỉ ở bộ nhớ.
//
// Thông điệp (main → đây):  { id, loai: "nap", thuMuc, model, dtype }        → { id, loai: "san-sang", ms, napBoNho }
//                           { id, loai: "nhan-dang", pcm, ngonNgu }          → { id, loai: "ket-qua", text, ms }
// Lỗi: { id, loai: "loi", ma, chiTiet } — ma: "thieu-vcredist" (Windows thiếu Microsoft Visual C++ Redistributable),
// "bo-chay" (không nạp được onnxruntime), "model-hong", "chua-nap", "nhan-dang".
"use strict";
const Module = require("node:module");
const fs = require("node:fs");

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
  throw new Error("Xóm Trọ AI không đóng gói thư viện ảnh sharp");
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

function phanLoaiLoiNap(e) {
  const s = `${e?.code || ""} ${e?.message || e}`;
  if (/onnxruntime|ERR_DLOPEN_FAILED|\.node|specified module could not be found|DLL/i.test(s)) {
    return { ma: process.platform === "win32" ? "thieu-vcredist" : "bo-chay", chiTiet: String(e?.message || e).slice(0, 400) };
  }
  return { ma: "bo-chay", chiTiet: String(e?.message || e).slice(0, 400) };
}

async function nap({ thuMuc, model, dtype }) {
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

async function nhanDang({ pcm, ngonNgu }) {
  if (!asr) throw Object.assign(new Error("chưa nạp model"), { ma: "chua-nap", chiTiet: "Chưa nạp model" });
  const tuyChon = { task: "transcribe" };
  if (ngonNgu !== "tu-dong") tuyChon.language = "vietnamese";
  // Dài hơn 30 giây (cửa sổ của Whisper): cắt khúc 30 giây, gối 5 giây.
  if (pcm.length > 30 * 16000) Object.assign(tuyChon, { chunk_length_s: 30, stride_length_s: 5 });
  try {
    const kq = await asr(pcm, tuyChon);
    return String(kq?.text ?? "");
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
        const text = await nhanDang(m);
        kenh.gui({ id: m.id, loai: "ket-qua", text, ms: Date.now() - t0 });
      }
    } catch (e) {
      kenh.gui({ id: m.id, loai: "loi", ma: e.ma || "loi", chiTiet: e.chiTiet || String(e?.message || e) });
    }
  });
});
