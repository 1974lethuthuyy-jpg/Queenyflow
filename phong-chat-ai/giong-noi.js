// Mô-đun tiến trình chính — xem phần "mô-đun tính năng" trong main.js.
// dangKy(ngCanh): ngCanh = { app, ipcMain, layCuaSo(), nguoiGuiHopLe(e), guiLen(kenh, duLieu), docDuLieu(), thuMucApp(),
//   khiDonDep: Set<() => void>, khiDoiCuaSo: Set<({ an, focus }) => void> }.
//
// Nói thay gõ: nhận dạng giọng nói NGAY TRÊN MÁY bằng Whisper (mặc định PhoWhisper của VinAI, chuyên tiếng Việt). Thư viện
// @huggingface/transformers (bản Node) + onnxruntime-node chạy trong một tiến trình tiện ích riêng (utilityProcess,
// giong-noi-xu-ly.js) để không làm đơ giao diện. Model tải một lần từ Hugging Face vào thư mục dữ liệu app; từng file được
// ghim theo commit và kiểm SHA-256 — chỉ đúng những byte đã kiểm thử mới được nạp. Tiến trình nhận dạng không dùng mạng.
//
// IPC (renderer → main, đều kiểm người gửi bằng nguoiGuiHopLe):
//   giong-noi:trang-thai () → { danhMuc: [{ id, ten, moTa, mb, daTai, dangTai }], boChay: { ma, chiTiet } }
//   giong-noi:tai ({ id }) → { ok, loi? }          tải model; tiến độ qua sự kiện giong-noi:tien-do
//   giong-noi:huy-tai () → { ok }                   phần đã tải được giữ lại để tải tiếp
//   giong-noi:xoa ({ id }) → { ok, loi? }
//   giong-noi:nap ({ id }) → { ok }                  khởi động sẵn bộ nhận dạng lúc bắt đầu thu âm
//   giong-noi:nhan-dang ({ id, pcm, ngonNgu }) → { ok, text?, ms?, ma?, loi? }   pcm: Float32Array 16 kHz mono
//   giong-noi:cai-vcredist () → true                mở trang tải Microsoft Visual C++ Redistributable (chính chủ)
//   giong-noi:mo-quyen-micro () → true              mở Cài đặt Windows → Quyền riêng tư → Micro
// Sự kiện (main → renderer): giong-noi:tien-do { id, daTai, tong, xong?, loi?, huy? }
//
// Riêng tư: âm thanh chỉ nằm trong bộ nhớ (renderer → main → tiến trình nhận dạng): không ghi đĩa, không ghi nhật ký,
// không gửi đi đâu.
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

const NGUON = "https://huggingface.co";
const TAN_SO = 16000;
const GIAY_TOI_DA = 120; // một lần nói tối đa 2 phút
const MAU_TOI_THIEU = Math.round(TAN_SO * 0.3);
const MAU_TOI_DA = TAN_SO * (GIAY_TOI_DA + 5);
const HET_GIO_NAP_MS = 180_000; // nạp model lần đầu (máy chậm, ổ cứng HDD, bản turbo ~760 MB)
const HET_GIO_NHAN_DANG_MS = 300_000;
const RANH_TAT_MS = 5 * 60_000; // không dùng 5 phút: tắt tiến trình nhận dạng (trả lại ~0,5–1,5 GB RAM)
const NHIP_TIEN_DO_MS = 200;

// Model được ghim: repo + commit + từng file (đường dẫn trong repo, số byte, SHA-256). Thay model = sửa ở đây và kiểm lại.
// PhoWhisper (VinAI, BSD-3-Clause) bản ONNX do huuquyet chuyển; Whisper large-v3 turbo (OpenAI, MIT) bản ONNX của
// onnx-community. Đo trên 40 câu FLEURS tiếng Việt (giọng người đọc): sai từ 11,5% / 14,7% / 9,2%.
const DANH_MUC = [
  {
    id: "pho-small",
    ten: "PhoWhisper small — tiếng Việt (khuyên dùng)",
    moTa: "Chuyên tiếng Việt, nhanh, đủ chính xác cho nói chuyện hằng ngày. Chữ thường, ít dấu câu.",
    repo: "huuquyet/PhoWhisper-small",
    rev: "515c6b55639f2944aa8b64f2b0268b41c944353c",
    dtype: "q8",
    chiTiengViet: true,
    files: [
      ["config.json", 2229, "ebc8159bcc425d4a99b1d4c6cea6a3ffccf67b4a99c0835e93815ddf3ae92e87"],
      ["generation_config.json", 3893, "7fe4e2cafa76f7fe67109bfca20d5c48490de7085769e098f782b727cac5e0b6"],
      ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
      ["tokenizer.json", 2480466, "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],
      ["tokenizer_config.json", 283277, "0a72dd649b32420ccfde3b9391a155f9deba17d014f689c668a3622c7e2a885b"],
      ["onnx/encoder_model_quantized.onnx", 92289694, "fd66a815bc5f0c452a8726b3ca48f4665d1d5352d00d7b9f4f4ef452c905de32"],
      ["onnx/decoder_model_merged_quantized.onnx", 156599474, "218ccd2063c1b1601d6d5ebae9d84a9d1059223bcd110acf284fb0b38b3fa533"],
    ],
  },
  {
    id: "pho-base",
    ten: "PhoWhisper base — tiếng Việt, nhẹ",
    moTa: "Nhỏ và nhanh gấp đôi bản small, hợp máy yếu; sai nhiều hơn một chút.",
    repo: "huuquyet/PhoWhisper-base",
    rev: "7623a803636be73f54c30dfa4ce1c42cdc9bbbcf",
    dtype: "q8",
    chiTiengViet: true,
    files: [
      ["config.json", 2245, "d724e12d424afb3fa9b849da288962eca3d971839ffcdf8064a3681a9e317529"],
      ["generation_config.json", 3832, "7c93d884732719e39601b120101d6f5200093a0160483ba087a2315dfc398be5"],
      ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
      ["tokenizer.json", 2480466, "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],
      ["tokenizer_config.json", 283277, "0a72dd649b32420ccfde3b9391a155f9deba17d014f689c668a3622c7e2a885b"],
      ["onnx/encoder_model_quantized.onnx", 23183302, "c6679e3deb48907533a51da9a9c58ae0feab36c074fe826a45ab4ecaff755c44"],
      ["onnx/decoder_model_merged_quantized.onnx", 53617059, "7aab16e3dce2b8a64a9f2f551766146c0ac8183d5218e4738d92b4aca5f5345a"],
    ],
  },
  {
    id: "turbo",
    ten: "Whisper large-v3 turbo — nhiều thứ tiếng, có dấu câu",
    moTa: "Chính xác nhất, viết hoa và chấm phẩy, nghe được cả tiếng Anh lẫn trong câu; cần máy mạnh (chậm gần gấp đôi bản small).",
    repo: "onnx-community/whisper-large-v3-turbo",
    rev: "360ebcde2559d60bb474678be3c1de9ef347d01a",
    dtype: "q4",
    chiTiengViet: false,
    files: [
      ["config.json", 1332, "35cd83669f75bc2867f3b3a4461850392d5e308cd6ea951c3700539883c28df1"],
      ["generation_config.json", 3897, "16f95291d2f47c944d3c2b19390bba7965666555c1ea2a0bdc850d1fab45612f"],
      ["preprocessor_config.json", 340, "7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711"],
      ["tokenizer.json", 2480617, "6d8cbd7cd0d8d5815e478dac67b85a26bbe77c1f5e0c6d76d1ce2abc0e5f21ca"],
      ["tokenizer_config.json", 282843, "844b642c73a91359722f47b35705f7174686df33d252695d8572cf9ac03a6389"],
      ["onnx/encoder_model_q4.onnx", 424942775, "7e64b20dd7b556cb7a2c1c65d9fbf31af985323c006f993d2a9dd10083547d78"],
      ["onnx/decoder_model_merged_q4.onnx", 334147222, "8b933ac24074a24a1635084d06a4ed37e387ef22d980f184a5fc27418e9ceeb8"],
    ],
  },
];
const MAC_DINH = "pho-small";

// ---------------------------------------------------------------- phần thuần (kiểm thử không cần Electron)

const modelCua = (id) => DANH_MUC.find((m) => m.id === id) || null;
const tongByte = (m) => m.files.reduce((s, f) => s + f[1], 0);
// Tên thư mục của model (gắn 7 ký tự commit: đổi commit = thư mục mới, không lẫn file cũ).
const tenThuMuc = (m) => `${m.id}-${m.rev.slice(0, 7)}`;
const thuMucGoc = (thuMucApp) => path.join(thuMucApp, "giong-noi");
const thuMucModel = (thuMucApp, m) => path.join(thuMucGoc(thuMucApp), tenThuMuc(m));
const FILE_DAU = ".da-kiem"; // ghi sau khi mọi file đúng SHA-256

// caiDat.giongNoi: bật nút micro, model, ngôn ngữ (chỉ áp cho model nhiều thứ tiếng), micro (deviceId của Chromium).
function chuanHoaCaiDat(c) {
  const g = c && typeof c === "object" && !Array.isArray(c) ? c : {};
  return {
    bat: g.bat !== false,
    model: modelCua(g.model) ? g.model : MAC_DINH,
    ngonNgu: g.ngonNgu === "tu-dong" ? "tu-dong" : "vi",
    micro: typeof g.micro === "string" && g.micro.length <= 256 && /^[\w+/=.-]*$/.test(g.micro) ? g.micro : "",
  };
}

// Model đã tải đủ và đã kiểm? (đọc file dấu + kích thước từng file — không băm lại cả trăm MB mỗi lần hỏi)
function daTaiModel(thuMucApp, m) {
  const tm = thuMucModel(thuMucApp, m);
  try {
    const dau = JSON.parse(fs.readFileSync(path.join(tm, FILE_DAU), "utf8"));
    if (dau?.rev !== m.rev || JSON.stringify(dau.files) !== JSON.stringify(m.files)) return false;
    return m.files.every(([p, b]) => fs.statSync(path.join(tm, ...p.split("/"))).size === b);
  } catch {
    return false;
  }
}

async function bamFile(f) {
  const h = crypto.createHash("sha256");
  for await (const k of fs.createReadStream(f)) h.update(k);
  return h.digest("hex");
}

// Tải một file về dich: ghi vào dich + ".part", tải tiếp (Range) nếu đã có một phần, kiểm số byte + SHA-256 rồi mới đổi
// tên. Sai mã kiểm → xóa phần đã tải và báo lỗi. Bị hủy (signal) → giữ phần đã tải.
async function taiMotFile({ url, dich, b, sha256, fetchFn, signal, onByte }) {
  fs.mkdirSync(path.dirname(dich), { recursive: true });
  const part = `${dich}.part`;
  let co = 0;
  try {
    co = fs.statSync(part).size;
  } catch {
    co = 0;
  }
  if (co > b) {
    fs.rmSync(part, { force: true });
    co = 0;
  }
  const h = crypto.createHash("sha256");
  let noiTiep = false;
  if (co > 0 && co < b) {
    const res = await fetchFn(url, { signal, headers: { Range: `bytes=${co}-` } });
    if (res.status === 206) {
      noiTiep = true;
      for await (const k of fs.createReadStream(part)) h.update(k);
      onByte?.(co);
      await ghiThan(res, part, true, h, signal, onByte);
    } else if (res.ok) {
      co = 0;
      await ghiThan(res, part, false, h, signal, onByte);
    } else throw new Error(`Máy chủ trả lỗi ${res.status}`);
  } else if (co === b) {
    // phần đã đủ byte (lần trước bị ngắt đúng lúc kiểm): chỉ cần kiểm lại
    for await (const k of fs.createReadStream(part)) h.update(k);
    onByte?.(co);
  } else {
    const res = await fetchFn(url, { signal });
    if (!res.ok) throw new Error(`Máy chủ trả lỗi ${res.status}`);
    await ghiThan(res, part, false, h, signal, onByte);
  }
  const kichThuoc = fs.statSync(part).size;
  const ma = h.digest("hex");
  if (kichThuoc !== b || ma !== sha256) {
    fs.rmSync(part, { force: true });
    throw Object.assign(new Error(`Tệp tải về bị hỏng (${path.basename(dich)}: ${kichThuoc !== b ? "sai kích thước" : "sai mã kiểm tra"}) — bấm Tải lại`), { ma: "hong", noiTiep });
  }
  fs.renameSync(part, dich);
}

async function ghiThan(res, part, noiThem, h, signal, onByte) {
  if (!res.body) throw new Error("Máy chủ không trả nội dung");
  const fd = fs.openSync(part, noiThem ? "a" : "w");
  try {
    for await (const k of res.body) {
      if (signal?.aborted) throw Object.assign(new Error("Đã hủy"), { name: "AbortError" });
      const buf = Buffer.from(k);
      h.update(buf);
      let viTri = 0;
      while (viTri < buf.length) viTri += fs.writeSync(fd, buf, viTri, buf.length - viTri);
      onByte?.(buf.length, true);
    }
  } finally {
    fs.closeSync(fd);
  }
}

// Tải cả model. onTienDo({ daTai, tong }) gọi thưa (NHIP_TIEN_DO_MS). File đã có và đúng mã thì bỏ qua.
async function taiModel(m, thuMucApp, { fetchFn, signal, onTienDo, nguon = NGUON, bayGio = Date.now } = {}) {
  const tm = thuMucModel(thuMucApp, m);
  fs.mkdirSync(tm, { recursive: true });
  fs.rmSync(path.join(tm, FILE_DAU), { force: true });
  const tong = tongByte(m);
  let xongTruoc = 0;
  let lanCuoi = 0;
  const bao = (daTai, epBuoc) => {
    const t = bayGio();
    if (!epBuoc && t - lanCuoi < NHIP_TIEN_DO_MS) return;
    lanCuoi = t;
    onTienDo?.({ daTai: Math.min(daTai, tong), tong });
  };
  for (const [p, b, sha256] of m.files) {
    if (signal?.aborted) throw Object.assign(new Error("Đã hủy"), { name: "AbortError" });
    const dich = path.join(tm, ...p.split("/"));
    let daCo = false;
    try {
      daCo = fs.statSync(dich).size === b && (await bamFile(dich)) === sha256;
    } catch {
      daCo = false;
    }
    if (!daCo) {
      fs.rmSync(dich, { force: true });
      let trongFile = 0;
      await taiMotFile({
        url: `${nguon}/${m.repo}/resolve/${m.rev}/${p}`,
        dich,
        b,
        sha256,
        fetchFn,
        signal,
        onByte: (n, cong) => {
          trongFile = cong ? trongFile + n : n;
          bao(xongTruoc + trongFile);
        },
      });
    }
    xongTruoc += b;
    bao(xongTruoc, true);
  }
  fs.writeFileSync(path.join(tm, FILE_DAU), JSON.stringify({ rev: m.rev, files: m.files }));
}

// Âm thanh renderer gửi lên: Float32Array 16 kHz mono, 0,3 giây – 2 phút, không NaN / vô cực.
function kiemAmThanh(pcm) {
  if (!(pcm instanceof Float32Array)) return "Âm thanh không hợp lệ";
  if (pcm.length < MAU_TOI_THIEU) return "Đoạn nói quá ngắn";
  if (pcm.length > MAU_TOI_DA) return "Đoạn nói dài quá 2 phút";
  for (let i = 0; i < pcm.length; i += 1) if (!Number.isFinite(pcm[i])) return "Âm thanh không hợp lệ";
  return "";
}

// Chữ nhận được: bỏ khoảng trắng thừa, viết hoa chữ cái đầu (PhoWhisper trả chữ thường).
function chuanHoaChu(s) {
  const t = String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "";
  const dau = [...t][0];
  return dau.toLocaleUpperCase("vi") + t.slice(dau.length);
}

// ---------------------------------------------------------------- bộ nhận dạng (tiến trình tiện ích)
// fork(duongDan) → tiến trình có postMessage(m), on("message", f(m)), on("exit", f(ma)), kill(). Một tiến trình cho một
// model; đổi model thì tắt và mở lại. Rảnh RANH_TAT_MS thì tắt.
function taoBoNhanDang({ fork, duongDanXuLy, thuMucApp, hetGioRanhMs = RANH_TAT_MS, hetGioNapMs = HET_GIO_NAP_MS, hetGioNhanDangMs = HET_GIO_NHAN_DANG_MS }) {
  let tt = null; // { proc, modelId, sanSang: Promise, cho: Map }
  let soMa = 0;
  let henRanh = null;
  let hang = Promise.resolve();

  const henTat = () => {
    clearTimeout(henRanh);
    henRanh = setTimeout(() => dung(), hetGioRanhMs);
    henRanh.unref?.();
  };

  function dung() {
    clearTimeout(henRanh);
    henRanh = null;
    const cu = tt;
    tt = null;
    if (!cu) return;
    for (const [, c] of cu.cho) c.reject(Object.assign(new Error("Bộ nhận dạng đã dừng"), { ma: "da-dung" }));
    cu.cho.clear();
    try {
      cu.proc.kill();
    } catch {
      /* đã thoát */
    }
  }

  function moi(m) {
    const proc = fork(duongDanXuLy);
    const moiTT = { proc, modelId: m.id, cho: new Map(), sanSang: null };
    proc.on("message", (msg) => {
      if (!msg || typeof msg !== "object") return;
      const c = moiTT.cho.get(msg.id);
      if (!c) return;
      moiTT.cho.delete(msg.id);
      clearTimeout(c.hen);
      if (msg.loai === "loi") c.reject(Object.assign(new Error(String(msg.chiTiet || "Lỗi nhận dạng").slice(0, 500)), { ma: String(msg.ma || "loi") }));
      else c.resolve(msg);
    });
    proc.on("exit", () => {
      for (const [, c] of moiTT.cho) {
        clearTimeout(c.hen);
        c.reject(Object.assign(new Error("Bộ nhận dạng thoát bất ngờ"), { ma: "thoat" }));
      }
      moiTT.cho.clear();
      if (tt === moiTT) tt = null;
    });
    moiTT.gui = (noiDung, hetGioMs) =>
      new Promise((resolve, reject) => {
        const id = ++soMa;
        const hen = setTimeout(() => {
          moiTT.cho.delete(id);
          reject(Object.assign(new Error("Bộ nhận dạng không trả lời"), { ma: "het-gio" }));
          if (tt === moiTT) dung();
        }, hetGioMs);
        moiTT.cho.set(id, { resolve, reject, hen });
        proc.postMessage({ ...noiDung, id });
      });
    moiTT.sanSang = moiTT.gui({ loai: "nap", thuMuc: thuMucGoc(thuMucApp), model: tenThuMuc(m), dtype: m.dtype }, hetGioNapMs);
    moiTT.sanSang.catch(() => {
      if (tt === moiTT) dung();
    });
    return moiTT;
  }

  // Tiến trình đã nạp đúng model (mở / đổi nếu cần).
  function damBao(m) {
    if (tt && tt.modelId !== m.id) dung();
    if (!tt) tt = moi(m);
    henTat();
    return tt;
  }

  return {
    nap(m) {
      const t = damBao(m);
      return t.sanSang.then(
        () => ({ ok: true }),
        (e) => ({ ok: false, ma: e.ma, loi: e.message }),
      );
    },
    // Lần lượt từng đoạn (một tiến trình, một mô hình).
    nhanDang(m, pcm, ngonNgu) {
      const viec = hang.then(async () => {
        const t = damBao(m);
        await t.sanSang;
        const kq = await t.gui({ loai: "nhan-dang", pcm, ngonNgu: m.chiTiengViet || ngonNgu !== "tu-dong" ? "vi" : "tu-dong" }, hetGioNhanDangMs);
        henTat();
        return kq;
      });
      hang = viec.catch(() => {});
      return viec;
    },
    dung,
    dangChay: () => !!tt,
    modelDangNap: () => tt?.modelId || null,
  };
}

// ---------------------------------------------------------------- đăng ký vào app
function dangKy(ngCanh, tuyChon = {}) {
  const { app, ipcMain } = ngCanh;
  const electron = tuyChon.electron ?? require("electron");
  // Chạy từ mã nguồn (kiểm thử): cho đổi nguồn tải sang máy chủ cục bộ. Bản đóng gói luôn tải từ Hugging Face.
  const nguon = (!app.isPackaged && process.env.XTA_GIONG_NOI_NGUON) || NGUON;
  const fetchFn = tuyChon.fetch ?? ((url, o) => electron.net.fetch(url, o));
  const fork =
    tuyChon.fork ??
    ((duongDan) =>
      electron.utilityProcess.fork(duongDan, [], {
        serviceName: "Xom Tro AI - Giong noi",
        stdio: "ignore",
      }));
  const bo = taoBoNhanDang({ fork, duongDanXuLy: path.join(__dirname, "giong-noi-xu-ly.js"), thuMucApp: ngCanh.thuMucApp() });
  let viecTai = null; // { id, bo: AbortController, daTai, tong }
  let loiBoChay = null; // { ma, chiTiet } lần nạp gần nhất lỗi

  const xuLy = (kenh, f) =>
    ipcMain.handle(kenh, (e, yc) => {
      if (!ngCanh.nguoiGuiHopLe(e)) return { ok: false, loi: "Không được phép." };
      return f(yc && typeof yc === "object" ? yc : {});
    });
  const bao = (d) => ngCanh.guiLen("giong-noi:tien-do", d);

  const trangThai = () => ({
    danhMuc: DANH_MUC.map((m) => ({
      id: m.id,
      ten: m.ten,
      moTa: m.moTa,
      mb: Math.round(tongByte(m) / 1e6),
      chiTiengViet: m.chiTiengViet,
      daTai: daTaiModel(ngCanh.thuMucApp(), m),
      dangTai: viecTai?.id === m.id ? { daTai: viecTai.daTai, tong: viecTai.tong } : null,
    })),
    boChay: loiBoChay,
  });

  xuLy("giong-noi:trang-thai", () => trangThai());

  xuLy("giong-noi:tai", ({ id }) => {
    const m = modelCua(id);
    if (!m) return { ok: false, loi: "Model không có trong danh sách" };
    if (viecTai) return viecTai.id === id ? { ok: true } : { ok: false, loi: "Đang tải một model khác — đợi xong hoặc bấm Hủy" };
    const ac = new AbortController();
    viecTai = { id, bo: ac, daTai: 0, tong: tongByte(m) };
    const viec = viecTai;
    taiModel(m, ngCanh.thuMucApp(), {
      fetchFn,
      nguon,
      signal: ac.signal,
      onTienDo: ({ daTai, tong }) => {
        viec.daTai = daTai;
        bao({ id, daTai, tong });
      },
    })
      .then(() => bao({ id, daTai: viec.tong, tong: viec.tong, xong: true }))
      .catch((e) => {
        const huy = e?.name === "AbortError" || ac.signal.aborted;
        bao({ id, daTai: viec.daTai, tong: viec.tong, huy, loi: huy ? "" : loiTaiDeDoc(e) });
      })
      .finally(() => {
        if (viecTai === viec) viecTai = null;
      });
    return { ok: true };
  });

  xuLy("giong-noi:huy-tai", () => {
    viecTai?.bo.abort();
    return { ok: true };
  });

  xuLy("giong-noi:xoa", async ({ id }) => {
    const m = modelCua(id);
    if (!m) return { ok: false, loi: "Model không có trong danh sách" };
    if (viecTai?.id === id) return { ok: false, loi: "Model đang tải — bấm Hủy trước" };
    if (bo.modelDangNap() === id) bo.dung();
    try {
      await fs.promises.rm(thuMucModel(ngCanh.thuMucApp(), m), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      return { ok: true };
    } catch (e) {
      return { ok: false, loi: `Không xóa được: ${e.code || e.message}` };
    }
  });

  xuLy("giong-noi:nap", async ({ id }) => {
    const m = modelCua(id);
    if (!m || !daTaiModel(ngCanh.thuMucApp(), m)) return { ok: false, ma: "chua-tai" };
    const kq = await bo.nap(m);
    loiBoChay = kq.ok ? null : { ma: kq.ma, chiTiet: kq.loi };
    return kq;
  });

  xuLy("giong-noi:nhan-dang", async ({ id, pcm, ngonNgu }) => {
    const m = modelCua(id);
    if (!m) return { ok: false, ma: "model", loi: "Model không có trong danh sách" };
    if (!daTaiModel(ngCanh.thuMucApp(), m)) return { ok: false, ma: "chua-tai", loi: "Chưa tải model giọng nói" };
    const loiAm = kiemAmThanh(pcm);
    if (loiAm) return { ok: false, ma: "am-thanh", loi: loiAm };
    try {
      const kq = await bo.nhanDang(m, pcm, ngonNgu === "tu-dong" ? "tu-dong" : "vi");
      loiBoChay = null;
      return { ok: true, text: chuanHoaChu(kq.text), ms: kq.ms };
    } catch (e) {
      if (e.ma === "thieu-vcredist" || e.ma === "bo-chay") loiBoChay = { ma: e.ma, chiTiet: e.message };
      return { ok: false, ma: e.ma || "loi", loi: e.message };
    }
  });

  xuLy("giong-noi:cai-vcredist", () => {
    electron.shell.openExternal("https://aka.ms/vs/17/release/vc_redist.x64.exe");
    return true;
  });

  xuLy("giong-noi:mo-quyen-micro", () => {
    if (process.platform === "win32") electron.shell.openExternal("ms-settings:privacy-microphone");
    return true;
  });

  ngCanh.khiDonDep.add(() => {
    viecTai?.bo.abort();
    bo.dung();
  });
  return { bo, trangThai };
}

function loiTaiDeDoc(e) {
  const ma = e?.code || e?.cause?.code || "";
  if (ma === "ENOSPC") return "Ổ đĩa đầy — dọn bớt rồi bấm Tải lại";
  if (/ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ERR_INTERNET|ERR_NAME|ERR_CONNECTION|ERR_TIMED_OUT|ERR_NETWORK/i.test(`${ma} ${e?.message || ""}`))
    return "Mất kết nối mạng — kiểm tra mạng rồi bấm Tải tiếp (phần đã tải được giữ lại)";
  return String(e?.message || e || "Lỗi không rõ").slice(0, 300);
}

module.exports = {
  dangKy,
  DANH_MUC,
  MAC_DINH,
  NGUON,
  TAN_SO,
  GIAY_TOI_DA,
  modelCua,
  tongByte,
  tenThuMuc,
  thuMucGoc,
  thuMucModel,
  chuanHoaCaiDat,
  daTaiModel,
  taiModel,
  taiMotFile,
  kiemAmThanh,
  chuanHoaChu,
  taoBoNhanDang,
  loiTaiDeDoc,
};
