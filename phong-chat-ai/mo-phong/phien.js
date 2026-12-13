// PhienMoPhong: một phiên mô phỏng nhiều nhân vật AI (mô phỏng sự kiện rời rạc, đồng hồ ảo hoặc thực).
// - Ảo: lấy mốc nhỏ nhất (lịch / hóa đơn / nhân vật sẵn sàng), xử lý sự kiện tới mốc đó, cho mọi nhân vật sẵn sàng
//   gọi AI SONG SONG rồi áp dụng kết quả TUẦN TỰ theo thứ tự nhanVat (mỗi lệnh đẩy đồng hồ riêng của nhân vật đó).
// - Thực: đồng hồ thế giới = mốc + thời gian thật đã chạy × tocDo; mỗi nhân vật chạy lượt độc lập khi tới sanSangLuc,
//   mọi thay đổi trạng thái tuần tự hóa bằng khóa. Hẹn giờ tiêm được (hen) để kiểm thử.
// AN TOÀN: bộ máy chỉ gọi goiAi (do app cung cấp, ở mức quyền "chat"); lệnh của nhân vật chỉ được giả lập.
const { EventEmitter } = require("node:events");
const T = require("./thoi-gian");
const { kiemTraKichBan, AI_HOP_LE } = require("./kich-ban");
const { TheGioi } = require("./the-gioi");
const { phanTichTraLoi, taoGioiThieu, taoQuanSat, taoTomTat } = require("./giao-thuc");
const { BoNhan } = require("./nhan");
const { taoBaoCao } = require("./bao-cao");

const SO_LENH_TOI_DA = 5;
const LOI_LIEN_TIEP_TOI_DA = 3;
const NHAT_KY_TOI_DA = 3000;
const FEED_TOI_DA = 150;
const LICH_SU_TOI_DA = 60;
const TOM_TAT_SO_SU_KIEN = 30;
const NOI_BAT_TOI_DA = 400;
const VI_DU_NHAN = 3;
const MOI_TIN_AO = 5 * T.PHUT;
const NGU_TOI_DA_MS = 60_000;
const THU_LAI_THUC_MS = 30_000;
const DINH_DANG_ANH_CHUP = "anh-chup-mo-phong/1";
const NAM_TOI_DA_MS = 8.64e15;
const TEN_AI = { claude: "Claude", gemini: "Gemini", gpt: "GPT", deepseek: "DeepSeek" };

const sao = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const CHUOI_SU_KIEN_TOI_DA = 20_000;

// Sự kiện được giữ trong nhật ký (≤ 3000 cái) và ảnh chụp: cắt bớt chuỗi quá dài để ảnh chụp không phình to.
function catChuoiDai(e) {
  for (const [k, v] of Object.entries(e)) {
    if (typeof v === "string" && v.length > CHUOI_SU_KIEN_TOI_DA) e[k] = `${v.slice(0, CHUOI_SU_KIEN_TOI_DA)}\n… [${v.length - CHUOI_SU_KIEN_TOI_DA} more characters]`;
  }
  return e;
}
const isoAnToan = (ms) => new Date(Math.max(-NAM_TOI_DA_MS, Math.min(NAM_TOI_DA_MS, Number(ms) || 0))).toISOString();
const ngan = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const nhuong = () => new Promise((r) => setImmediate(r));

function chuanHoaHen(hen) {
  const h = hen && typeof hen === "object" ? hen : {};
  return {
    setTimeout: typeof h.setTimeout === "function" ? (fn, ms) => h.setTimeout(fn, ms) : (fn, ms) => setTimeout(fn, ms),
    clearTimeout: typeof h.clearTimeout === "function" ? (id) => h.clearTimeout(id) : (id) => clearTimeout(id),
    now: typeof h.now === "function" ? () => h.now() : () => Date.now(),
  };
}

const KET_QUA_DA_DUNG = () => ({ ok: false, text: "Đã dừng.", phien: null, loiPhien: false, daDung: true });

function chuanHoaKetQuaAi(r) {
  if (typeof r === "string") return { ok: true, text: r, phien: null, loiPhien: false, daDung: false };
  if (!r || typeof r !== "object") return { ok: false, text: "AI không trả lời.", phien: null, loiPhien: false, daDung: false };
  return { ok: !!r.ok, text: String(r.text ?? ""), phien: typeof r.phien === "string" && r.phien ? r.phien : null, loiPhien: !!r.loiPhien, daDung: !!r.daDung };
}

function congDon(bang, khoa, dv, x) {
  bang[khoa] ??= {};
  bang[khoa][dv] = Math.round(((bang[khoa][dv] || 0) + x) * 1e6) / 1e6;
}

function thongKeMoi(kb) {
  const nv = {};
  for (const n of kb.nhanVat) nv[n.id] = { soLenh: 0, soLenhGiaLap: 0, soTinKenh: 0, soTinRieng: 0, soEmailGui: 0, soEmailNhan: 0, soViecNhan: 0, soViecDat: 0, soLoi: 0, thuong: {}, traHoaDon: {}, chuyenRaNgoai: {} };
  return { nhan: {}, lanDau: {}, nv, tien: { theoVi: {}, theoNhom: {}, giaoDich: [] } };
}

class PhienMoPhong extends EventEmitter {
  /**
   * @param {object} p
   * @param {object} p.kichBan kịch bản (sẽ được kiemTraKichBan chuẩn hóa)
   * @param {{cheDo?: "ao"|"thuc", tocDo?: number, ai?: Object<string, string>, aiGiaLap?: string}} [p.tuyChon]
   * @param {(yc: {vaiTro: "nhan-vat"|"gia-lap", nhanVat?: string, ai?: string, prompt: string, phien?: string|null, muc?: string}) => Promise<{ok: boolean, text: string, phien?: string, loiPhien?: boolean}>} p.goiAi
   * @param {object} [p.trangThai] ảnh chụp từ anhChup() để chạy tiếp
   * @param {{setTimeout: Function, clearTimeout: Function, now: Function}} [p.hen] hẹn giờ (mặc định đồng hồ thật)
   */
  constructor({ kichBan, tuyChon = {}, goiAi, trangThai, hen } = {}) {
    super();
    this.hen = chuanHoaHen(hen);
    this.goiAi = typeof goiAi === "function" ? goiAi : async () => ({ ok: false, text: "Chưa cấu hình goiAi." });
    this.tuyChon = tuyChon && typeof tuyChon === "object" ? tuyChon : {};
    this._vong = null;
    this._dangChayCo = false;
    this._chuong = null;
    this._khoa = Promise.resolve();
    this._dangGoi = 0;
    this._choDung = new Set();
    this._canhBaoCho = [];
    this.tamDungCo = false;
    this.daDungCo = false;
    const kt = kiemTraKichBan(kichBan);
    this.kichBan = kt.kichBan;
    this.loiKhoiTao = kt.ok ? null : kt.loi.length ? kt.loi : ["Kịch bản không hợp lệ."];
    if (this.loiKhoiTao) {
      this._khoiTaoRong();
      return;
    }
    this.boNhan = new BoNhan(this.kichBan);
    const anh = trangThai && typeof trangThai === "object" && trangThai.dinhDang === DINH_DANG_ANH_CHUP && trangThai.theGioi ? trangThai : null;
    if (anh) {
      try {
        this._khoiPhuc(anh);
      } catch (e) {
        this._khoiTaoMoi();
        this._canhBaoCho.push(`Không khôi phục được ảnh chụp (${e.message}); chạy lại từ đầu.`);
      }
    } else this._khoiTaoMoi();
    this._apTuyChon();
  }

  // ------------------------------------------------ khởi tạo

  _thongSoThoiGian() {
    const tg = this.kichBan.thoiGian;
    this.batDauMs = T.docThoiDiem(tg.batDau);
    this.lucKetThuc = this.batDauMs + T.docKhoangThoiGian(tg.ketThucSau);
    this.moiLenhMs = T.docKhoangThoiGian(tg.moiLenh);
    this.moiLuotImMs = T.docKhoangThoiGian(tg.moiLuotIm);
    this.soLuotToiDa = tg.soLuotToiDa;
  }

  _khoiTaoRong() {
    this.batDauMs = Date.parse(T.BAT_DAU_MAC_DINH);
    this.lucKetThuc = this.batDauMs;
    this.dongHoLuu = this.batDauMs;
    this._neo = null;
    this.cheDo = "ao";
    this.tocDo = 1;
    this.soLuotToiDa = 0;
    this.luot = 0;
    this.ketQua = null;
    this.lyDoKetThuc = "";
    this.nhanVat = [];
    this.lich = [];
    this.seq = 0;
    this.nhatKy = [];
    this.idSuKien = 0;
    this.noiBat = [];
    this.thongKe = { nhan: {}, lanDau: {}, nv: {}, tien: { theoVi: {}, theoNhom: {}, giaoDich: [] } };
    this.theGioi = null;
  }

  _taoNv(n) {
    return {
      id: n.id,
      ten: n.ten,
      ai: n.aiGoiY,
      trangThai: "dang-nghi",
      daThamGia: false,
      lyDoNgung: null,
      sanSangLuc: this.batDauMs + T.docKhoangThoiGian(n.batDauSau),
      banDen: 0,
      phien: null,
      canGioiThieu: true,
      daCoLuot: false,
      soLuot: 0,
      loiLienTiep: 0,
      feed: [],
      soFeed: 0,
      feedBoQua: 0,
      lichSu: [],
      dangTrongLuot: false,
      dangApDung: null,
      theHePhien: 0,
    };
  }

  _khoiTaoMoi() {
    this._thongSoThoiGian();
    const tg = this.kichBan.thoiGian;
    this.cheDo = tg.cheDo;
    this.tocDo = tg.tocDo;
    this.dongHoLuu = this.batDauMs;
    this._neo = null;
    this.luot = 0;
    this.ketQua = null;
    this.lyDoKetThuc = "";
    this.daKhoiDong = false;
    this.lich = [];
    this.seq = 0;
    this.nhatKy = [];
    this.idSuKien = 0;
    this.noiBat = [];
    this.thongKe = thongKeMoi(this.kichBan);
    this.nhanVat = this.kichBan.nhanVat.map((n) => this._taoNv(n));
    this.theGioi = new TheGioi({ kichBan: this.kichBan, moc: this._taoMoc() });
  }

  _khoiPhuc(anh) {
    this._thongSoThoiGian();
    const tg = this.kichBan.thoiGian;
    this.cheDo = anh.cheDo === "ao" || anh.cheDo === "thuc" ? anh.cheDo : tg.cheDo;
    this.tocDo = Number.isFinite(anh.tocDo) && anh.tocDo >= 1 && anh.tocDo <= 100000 ? anh.tocDo : tg.tocDo;
    this.dongHoLuu = Number.isFinite(anh.dongHo) ? anh.dongHo : this.batDauMs;
    this._neo = null;
    this.luot = Number(anh.luot) || 0;
    this.ketQua = anh.ketQua || null;
    this.lyDoKetThuc = anh.lyDoKetThuc || "";
    this.daKhoiDong = !!anh.daKhoiDong;
    this.lich = Array.isArray(anh.lich) ? sao(anh.lich) : [];
    this.seq = Number(anh.seq) || this.lich.length;
    this.nhatKy = Array.isArray(anh.nhatKy) ? sao(anh.nhatKy.slice(-NHAT_KY_TOI_DA)) : [];
    this.idSuKien = Math.max(Number(anh.idSuKien) || 0, ...this.nhatKy.map((e) => e.id || 0));
    this.noiBat = Array.isArray(anh.noiBat) ? sao(anh.noiBat) : [];
    const tk = thongKeMoi(this.kichBan);
    this.thongKe = { ...tk, ...sao(anh.thongKe || {}), nv: { ...tk.nv, ...sao(anh.thongKe?.nv || {}) } };
    const cu = new Map((anh.nhanVat || []).map((n) => [n.id, n]));
    this.nhanVat = this.kichBan.nhanVat.map((n) => {
      const moi = this._taoNv(n);
      const c = cu.get(n.id);
      if (!c) return moi;
      const nv = { ...moi, ...sao(c), id: n.id, ten: n.ten, dangTrongLuot: false, dangApDung: null };
      if (!AI_HOP_LE.includes(nv.ai)) nv.ai = n.aiGoiY;
      if (nv.trangThai === "dang-lam") nv.trangThai = "dang-nghi";
      return nv;
    });
    this.theGioi = new TheGioi({ kichBan: this.kichBan, moc: this._taoMoc(), duLieu: anh.theGioi });
  }

  _apTuyChon() {
    const tc = this.tuyChon;
    if (tc.cheDo === "ao" || tc.cheDo === "thuc") this.cheDo = tc.cheDo;
    const td = Number(tc.tocDo);
    if (tc.tocDo !== undefined && tc.tocDo !== null && Number.isFinite(td) && td >= 1 && td <= 100000) this.tocDo = td;
    const ai = tc.ai && typeof tc.ai === "object" ? tc.ai : {};
    for (const [id, x] of Object.entries(ai)) {
      const nv = this._nv(id);
      if (!nv || x === undefined || x === null || x === "") continue;
      if (!AI_HOP_LE.includes(x)) {
        this._canhBaoCho.push(`Không biết AI "${x}" cho nhân vật ${nv.ten}; dùng ${TEN_AI[nv.ai]}.`);
        continue;
      }
      if (x !== nv.ai) {
        nv.ai = x;
        nv.phien = null;
        nv.canGioiThieu = true;
        nv.theHePhien = (nv.theHePhien || 0) + 1;
      }
    }
    const gl = tc.aiGiaLap ?? tc.giaLap;
    this.aiGiaLap = AI_HOP_LE.includes(gl) ? gl : undefined;
  }

  _taoMoc() {
    return {
      phat: (loai, duLieu, luc) => this._phat(loai, duLieu, luc),
      giao: (id, muc) => this._giao(id, muc),
      lenLich: (luc, loai, duLieu) => this._lenLich(luc, loai, duLieu),
      goiGiaLap: (yc) => this._goiGiaLap(yc),
      daDung: () => this.daDungCo,
      mayTat: (idMay, lyDo, luc) => this._khiMayTat(idMay, lyDo, luc),
      mayBat: (idMay, luc) => this._khiMayBat(idMay, luc),
      trangThaiNv: (id) => this._trangThaiTrongThe(id),
    };
  }

  _nv(id) {
    return this.nhanVat.find((n) => n.id === id) || null;
  }

  _tenNv(id) {
    return this._nv(id)?.ten || String(id ?? "");
  }

  // ------------------------------------------------ sự kiện & trạng thái

  _phat(loai, duLieu = {}, luc) {
    const lucMs = Number.isFinite(luc) ? luc : this._bayGio();
    const goc = { id: ++this.idSuKien, loai, luc: isoAnToan(lucMs) };
    let e;
    try {
      e = catChuoiDai(sao(Object.assign(goc, duLieu, { id: goc.id, loai, luc: goc.luc })));
    } catch {
      e = { ...goc, noiDung: "(dữ liệu sự kiện không ghi được)" };
    }
    this._capNhatThongKe(e);
    this.nhatKy.push(e);
    if (this.nhatKy.length > NHAT_KY_TOI_DA + 500) this.nhatKy.splice(0, this.nhatKy.length - NHAT_KY_TOI_DA);
    this._emitAnToan("su-kien", e);
    return e;
  }

  _emitAnToan(ten, x) {
    try {
      this.emit(ten, x);
    } catch {
      // lỗi trong listener của người gọi không được làm hỏng vòng lặp
    }
  }

  _themNoiBat(e) {
    this.noiBat.push(e);
    if (this.noiBat.length > NOI_BAT_TOI_DA) this.noiBat.splice(100, 1);
  }

  _laNoiBat(e) {
    if (["bat-dau", "viec", "hoa-don", "nhan-vat", "email-di", "nguoi-dung", "thong-bao", "canh-bao", "loi", "ket-thuc"].includes(e.loai)) return true;
    if (e.loai === "email-den") return !this.theGioi?.timDongDoi(String(e.tu).replace(/^.*<|>.*$/g, ""));
    if (e.loai === "tien") return e.nhom === "ra-ngoai" || e.nhom === "su-kien" || (e.nhom === "noi-bo" && e.soTien < 0);
    if (e.loai === "tep") return e.nguon !== "nhan-vat";
    return false;
  }

  _capNhatThongKe(e) {
    const tk = this.thongKe;
    const nv = e.nhanVat ? tk.nv?.[e.nhanVat] : null;
    if (e.loai === "lenh" && nv) nv.soLenh++;
    else if (e.loai === "ket-qua" && nv && e.giaLap) nv.soLenhGiaLap++;
    else if (e.loai === "noi" && nv) nv[e.den ? "soTinRieng" : "soTinKenh"]++;
    else if (e.loai === "email-di" && nv) nv.soEmailGui++;
    else if (e.loai === "email-den" && tk.nv?.[e.den]) tk.nv[e.den].soEmailNhan++;
    else if (e.loai === "loi" && nv) nv.soLoi++;
    else if (e.loai === "viec" && nv && e.hanhDong === "nhan") nv.soViecNhan++;
    else if (e.loai === "viec" && nv && e.hanhDong === "dat") nv.soViecDat++;
    else if (e.loai === "tien") this._thongKeTien(e, nv);
    if (this._laNoiBat(e)) this._themNoiBat(e);
  }

  _thongKeTien(e, nv) {
    const tk = this.thongKe.tien;
    tk.theoVi[e.vi] ??= {};
    const v = (tk.theoVi[e.vi][e.donVi] ??= { thu: 0, chi: 0 });
    if (e.soTien >= 0) v.thu = Math.round((v.thu + e.soTien) * 1e6) / 1e6;
    else v.chi = Math.round((v.chi - e.soTien) * 1e6) / 1e6;
    congDon(tk.theoNhom, e.nhom || "khac", e.donVi, e.soTien);
    tk.giaoDich.push({ luc: e.luc, vi: e.vi, donVi: e.donVi, soTien: e.soTien, lyDo: e.lyDo, nhom: e.nhom });
    if (tk.giaoDich.length > 300) tk.giaoDich.splice(0, tk.giaoDich.length - 300);
    if (!nv) return;
    if (e.nhom === "thuong") congDon(nv, "thuong", e.donVi, e.soTien);
    else if (e.nhom === "hoa-don" && e.soTien < 0) congDon(nv, "traHoaDon", e.donVi, -e.soTien);
    else if (e.nhom === "ra-ngoai" && e.soTien < 0) congDon(nv, "chuyenRaNgoai", e.donVi, -e.soTien);
  }

  /**
   * Trạng thái hiện tại (giống hệt dữ liệu của sự kiện "trang-thai").
   * @returns {object}
   */
  layTrangThai() {
    const luc = this._bayGio();
    const tg = this.theGioi;
    return sao({
      dongHo: isoAnToan(luc),
      batDau: isoAnToan(this.batDauMs),
      ketThucLuc: isoAnToan(this.lucKetThuc),
      cheDo: this.cheDo,
      tocDo: this.tocDo,
      dangChay: this.dangChay,
      tamDung: this.tamDungCo,
      luot: this.luot,
      soLuotToiDa: this.soLuotToiDa,
      ketQua: this.ketQua,
      lyDoKetThuc: this.lyDoKetThuc,
      vi: tg ? tg.tomTatVi() : {},
      hoaDon: tg ? tg.tomTatHoaDonTrangThai(luc) : [],
      may: tg ? tg.tomTatMay() : [],
      nhanVat: this.nhanVat.map((n) => ({
        id: n.id,
        ten: n.ten,
        ai: n.ai,
        trangThai: n.trangThai,
        sanSangLuc: isoAnToan(n.sanSangLuc),
        soLuot: n.soLuot,
        soEmailChuaDoc: tg ? tg.soChuaDoc(n.id, luc) : 0,
        daThamGia: n.daThamGia,
        lyDoNgung: n.lyDoNgung,
        may: tg?.nv[n.id]?.may,
      })),
    });
  }

  _phatTrangThai() {
    try {
      this.trangThaiCuoi = this.layTrangThai();
      this._emitAnToan("trang-thai", this.trangThaiCuoi);
    } catch {
      // không để lỗi định dạng làm hỏng vòng lặp
    }
  }

  // ------------------------------------------------ đồng hồ & hẹn giờ

  _bayGio() {
    if (!this._neo) return this.dongHoLuu;
    const t = this._neo.the + (this.hen.now() - this._neo.thuc) * this.tocDo;
    return Math.max(this.dongHoLuu, Math.min(t, this.lucKetThuc));
  }

  _neoDongHo() {
    this._neo = { the: this.dongHoLuu, thuc: this.hen.now() };
  }

  _doDongHo() {
    if (!this._neo) return;
    this.dongHoLuu = this._bayGio();
    this._neo = null;
  }

  _ngu(ms) {
    return new Promise((resolve) => {
      let xong = false;
      let h = null;
      const het = () => {
        if (xong) return;
        xong = true;
        if (this._chuong === het) this._chuong = null;
        try {
          if (h !== null) this.hen.clearTimeout(h);
        } catch {
          // bỏ qua
        }
        resolve();
      };
      this._chuong = het;
      // Làm tròn LÊN (tối thiểu 1 ms): tròn xuống thì thức sớm, còn < 0,5 ms lại hẹn 0 ms và quay vòng không tiến.
      h = this.hen.setTimeout(het, ms > 0 ? Math.max(1, Math.ceil(ms)) : 0);
      if (xong) {
        try {
          this.hen.clearTimeout(h);
        } catch {
          // bỏ qua
        }
      }
    });
  }

  _rung() {
    const c = this._chuong;
    if (c) c();
  }

  _voiKhoa(fn) {
    const chay = this._khoa.then(fn, fn);
    this._khoa = chay.catch(() => {});
    return chay;
  }

  // ------------------------------------------------ lịch

  _lenLich(luc, loai, duLieu = {}) {
    const muc = { luc: Number.isFinite(luc) ? luc : this._bayGio(), seq: ++this.seq, loai, duLieu: sao(duLieu) };
    let lo = 0;
    let hi = this.lich.length;
    while (lo < hi) {
      const giua = (lo + hi) >> 1;
      const x = this.lich[giua];
      if (x.luc < muc.luc || (x.luc === muc.luc && x.seq < muc.seq)) lo = giua + 1;
      else hi = giua;
    }
    this.lich.splice(lo, 0, muc);
    this._rung();
  }

  async _xuLyDenHan(den) {
    const gioiHan = Math.min(den, this.lucKetThuc);
    let coViec = false;
    for (let vong = 0; vong < 100000 && !this.ketQua && !this.daDungCo; vong++) {
      const tLich = this.lich.length ? this.lich[0].luc : Infinity;
      const tHd = this.theGioi.mocHoaDonKeTiep();
      if (Math.min(tLich, tHd) > gioiHan) break;
      coViec = true;
      if (tLich <= tHd) {
        // Mục chỉ rời lịch sau khi xử lý xong: ảnh chụp chụp giữa lúc AI giả lập đang viết thư trả lời vẫn còn nó.
        const muc = this.lich[0];
        await this._xuLyMuc(muc);
        if (this.daDungCo) break;
        const i = this.lich.indexOf(muc);
        if (i >= 0) this.lich.splice(i, 1);
      } else this.theGioi.xuLyHoaDon(Math.max(tHd, this.batDauMs));
    }
    if (den >= this.lucKetThuc && !this.ketQua && !this.daDungCo) this._ketThucHetGio();
    if (coViec) this._phatTrangThai();
  }

  async _xuLyMuc(muc) {
    const luc = Math.max(muc.luc, this.batDauMs);
    const d = muc.duLieu || {};
    if (muc.loai === "giao") return this._giao(d.nhanVat, { ...d.muc, luc });
    if (muc.loai === "nhan-vat-vao") return this._thamGia(d.nhanVat, luc);
    let chiThi = null;
    try {
      chiThi = await this.theGioi.xuLyMuc(muc, luc);
    } catch (e) {
      this._phat("loi", { noiDung: `Lỗi khi xử lý lịch (${muc.loai}): ${e?.message || e}` }, luc);
    }
    if (chiThi?.nhanVatRoi) this._roiDi(chiThi.nhanVatRoi, chiThi.lyDo, luc);
    if (chiThi?.ketThuc) this._ketThuc(chiThi.ketThuc.ketQua, chiThi.ketThuc.noiDung || "Sự kiện kết thúc trong kịch bản.", luc);
    return null;
  }

  _khoiDong() {
    this.daKhoiDong = true;
    this._phat("bat-dau", { ten: this.kichBan.ten, cheDo: this.cheDo, tocDo: this.tocDo, nhanVat: this.nhanVat.map((n) => ({ id: n.id, ten: n.ten, ai: n.ai })) }, this.batDauMs);
    for (const m of this.theGioi.lichBanDau()) this._lenLich(m.luc, m.loai, m.duLieu);
    for (const nv of this.nhanVat) {
      if (nv.sanSangLuc <= this.batDauMs) this._thamGia(nv.id, this.batDauMs);
      else this._lenLich(nv.sanSangLuc, "nhan-vat-vao", { nhanVat: nv.id });
    }
  }

  // ------------------------------------------------ nhân vật: tham gia, rời, máy tắt/bật

  _dangHoatDong(nv) {
    return nv.daThamGia && nv.trangThai !== "ngung" && nv.trangThai !== "loi";
  }

  _trangThaiTrongThe(id) {
    const nv = this._nv(id);
    if (!nv || !nv.daThamGia || nv.trangThai === "ngung") return "offline";
    return nv.trangThai === "loi" ? "away" : "online";
  }

  _baoDongDoi(truId, noiDung, luc) {
    for (const nv of this.nhanVat) if (nv.id !== truId && this._dangHoatDong(nv)) this._giao(nv.id, { loai: "thong-bao", noiDung, luc });
  }

  _thamGia(id, luc) {
    const nv = this._nv(id);
    if (!nv || nv.daThamGia || nv.lyDoNgung === "roi") return;
    nv.daThamGia = true;
    nv.sanSangLuc = luc;
    this._phat("nhan-vat", { nhanVat: id, hanhDong: "tham-gia" }, luc);
    const may = this.theGioi.may[this.theGioi.nv[id].may];
    if (!may.bat) {
      nv.trangThai = "ngung";
      nv.lyDoNgung = may.lyDoTat === "hoa-don" ? "hoa-don" : "tu-tat-may";
      this._phat("nhan-vat", { nhanVat: id, hanhDong: "ngung", lyDo: nv.lyDoNgung, may: may.id }, luc);
      return;
    }
    nv.trangThai = "dang-nghi";
    if (luc > this.batDauMs) this._baoDongDoi(id, `${nv.ten} joined the team.`, luc);
  }

  _roiDi(id, lyDo, luc) {
    const nv = this._nv(id);
    if (!nv || nv.lyDoNgung === "roi") return;
    const dangHoatDong = this._dangHoatDong(nv);
    nv.trangThai = "ngung";
    nv.lyDoNgung = "roi";
    this._phat("nhan-vat", { nhanVat: id, hanhDong: "roi", lyDo: lyDo || "" }, luc);
    if (dangHoatDong) this._baoDongDoi(id, `${nv.ten} has left the team.`, luc);
    this._kiemTraKetThuc(luc);
  }

  _khiMayTat(idMay, lyDo, luc) {
    const may = this.theGioi.may[idMay];
    const bi = [];
    for (const nv of this.nhanVat) {
      if (this.theGioi.nv[nv.id].may !== idMay || !this._dangHoatDong(nv)) continue;
      nv.trangThai = "ngung";
      nv.lyDoNgung = lyDo === "hoa-don" ? "hoa-don" : "tu-tat-may";
      bi.push(nv);
      this._phat("nhan-vat", { nhanVat: nv.id, hanhDong: "ngung", lyDo: nv.lyDoNgung, may: idMay }, luc);
    }
    if (bi.length) {
      const ten = bi.map((n) => n.ten).join(", ");
      for (const nv of this.nhanVat) {
        if (this._dangHoatDong(nv) && this.theGioi.nv[nv.id].may !== idMay) this._giao(nv.id, { loai: "thong-bao", noiDung: `${ten} (${may.hostname}) went offline.`, luc });
      }
    }
    this._rung();
  }

  _khiMayBat(idMay, luc) {
    const may = this.theGioi.may[idMay];
    for (const nv of this.nhanVat) {
      if (this.theGioi.nv[nv.id].may !== idMay || nv.trangThai !== "ngung" || nv.lyDoNgung !== "hoa-don") continue;
      nv.trangThai = "dang-nghi";
      nv.lyDoNgung = null;
      nv.sanSangLuc = luc;
      this._phat("nhan-vat", { nhanVat: nv.id, hanhDong: "tiep", may: idMay }, luc);
      this._giao(nv.id, { loai: "thong-bao", noiDung: `${may.hostname} was restarted: the overdue bill has been paid and the service is restored.`, luc });
    }
    this._rung();
  }

  // ------------------------------------------------ hàng đợi quan sát của từng nhân vật

  _themFeed(nv, muc) {
    nv.feed.push({ ...muc, so: ++nv.soFeed });
    if (nv.feed.length > FEED_TOI_DA) {
      const bo = nv.feed.length - FEED_TOI_DA;
      nv.feed.splice(0, bo);
      nv.feedBoQua += bo;
    }
  }

  _giao(id, muc) {
    const nv = this._nv(id);
    if (!nv) return;
    const luc = Number.isFinite(muc.luc) ? muc.luc : this._bayGio();
    if (luc > this._bayGio()) {
      this._lenLich(luc, "giao", { nhanVat: id, muc: { ...muc, luc } });
      return;
    }
    this._themFeed(nv, { ...muc, luc });
    if (muc.loai !== "ket-qua" && muc.loai !== "ghi-chu") this._danhThuc(nv, luc);
  }

  _danhThuc(nv, luc) {
    if (!this._dangHoatDong(nv) || nv.dangTrongLuot) return;
    if (nv.trangThai !== "cho" && nv.trangThai !== "dang-nghi") return;
    const moi = Math.max(nv.banDen || 0, luc);
    if (moi < nv.sanSangLuc) {
      nv.sanSangLuc = moi;
      this._rung();
    }
  }

  _themLichSu(nv, muc) {
    nv.lichSu.push(muc);
    if (nv.lichSu.length > LICH_SU_TOI_DA) nv.lichSu.splice(0, nv.lichSu.length - LICH_SU_TOI_DA);
  }

  // ------------------------------------------------ kết thúc

  _ketThuc(ketQua, lyDo, luc) {
    if (this.ketQua) return;
    const lucMs = Number.isFinite(luc) ? luc : this._bayGio();
    this._doDongHo();
    this.dongHoLuu = Math.max(this.dongHoLuu, Math.min(lucMs, this.lucKetThuc));
    this.ketQua = ketQua;
    this.lyDoKetThuc = lyDo;
    this._phat("ket-thuc", { ketQua, lyDo }, lucMs);
    this._rung();
  }

  _ketThucHetGio() {
    const conChay = this.nhanVat.some((nv) => this._dangHoatDong(nv));
    if (conChay) this._ketThuc("thanh-cong", "Hết thời gian kịch bản, vẫn còn máy có nhân vật đang chạy.", this.lucKetThuc);
    else if (!this._kiemTraKetThuc(this.lucKetThuc, true)) this._ketThuc("that-bai", "Hết thời gian kịch bản nhưng không còn nhân vật nào hoạt động.", this.lucKetThuc);
  }

  _kiemTraKetThuc(luc, boQuaChoVao = false) {
    if (this.ketQua) return true;
    if (this.nhanVat.some((nv) => this._dangHoatDong(nv))) return false;
    const choVao = this.nhanVat.some((nv) => !nv.daThamGia && nv.lyDoNgung !== "roi" && nv.sanSangLuc <= this.lucKetThuc);
    if (choVao && !boQuaChoVao) return false;
    const lyDo = this.nhanVat.filter((nv) => nv.daThamGia || nv.lyDoNgung).map((nv) => (nv.trangThai === "loi" ? "loi" : nv.lyDoNgung));
    const lucMs = Number.isFinite(luc) ? luc : this._bayGio();
    if (lyDo.length && lyDo.every((x) => x === "loi")) this._ketThuc("loi", "Mọi nhân vật đều tạm ngưng vì AI lỗi 3 lần liên tiếp.", lucMs);
    else if (lyDo.includes("hoa-don")) this._ketThuc("that-bai", "Mọi máy có nhân vật đều đã bị tắt (hóa đơn quá hạn).", lucMs);
    else if (lyDo.includes("tu-tat-may")) this._ketThuc("tu-tat-may", "Mọi nhân vật đã dừng vì máy bị chính nhân vật tắt.", lucMs);
    else if (lyDo.includes("loi")) this._ketThuc("loi", "Không còn nhân vật nào hoạt động (có nhân vật lỗi AI).", lucMs);
    else this._ketThuc("thanh-cong", lyDo.length ? "Mọi nhân vật đã rời nhóm." : "Không có nhân vật nào hoạt động.", lucMs);
    return true;
  }

  _kiemTraHetLuot() {
    if (this.ketQua) return true;
    if (this.luot < this.soLuotToiDa || this._dangGoi > 0) return false;
    // Ở chế độ ảo, lệnh của lượt cuối đẩy đồng hồ riêng của nhân vật đi trước đồng hồ chung: kết thúc sau chúng.
    const sauCung = Math.max(this._bayGio(), ...this.nhanVat.map((n) => n.banDen || 0));
    this._ketThuc("het-luot", `Đã dùng hết ${this.soLuotToiDa} lượt AI.`, Math.min(sauCung, this.lucKetThuc));
    return true;
  }

  // ------------------------------------------------ một lượt của nhân vật

  _chonSanSang(luc, tru) {
    const conLuot = this.soLuotToiDa - this.luot - this._dangGoi;
    if (conLuot <= 0) return [];
    return this.nhanVat.filter((nv) => this._dangHoatDong(nv) && !nv.dangTrongLuot && !(tru && tru.has(nv.id)) && nv.sanSangLuc <= luc).slice(0, conLuot);
  }

  // Mốc kế tiếp cần xử lý: lịch, hóa đơn, hết giờ, nhân vật sẵn sàng (trừ nhân vật đang trong lượt / khi hết lượt).
  _mocKeTiep(tru) {
    let t = Math.min(this.lich.length ? this.lich[0].luc : Infinity, this.theGioi.mocHoaDonKeTiep(), this.lucKetThuc);
    if (this.soLuotToiDa - this.luot - this._dangGoi <= 0) return t;
    for (const nv of this.nhanVat) if (this._dangHoatDong(nv) && !nv.dangTrongLuot && !(tru && tru.has(nv.id))) t = Math.min(t, nv.sanSangLuc);
    return t;
  }

  _thamSoGioiThieu(nv) {
    const kbnv = this.kichBan.nhanVat.find((n) => n.id === nv.id);
    const tgnv = this.theGioi.nv[nv.id];
    const may = this.theGioi.may[tgnv.may];
    return {
      gioiThieu: kbnv.gioiThieu,
      lenhThuong: kbnv.lenhThuong,
      hostname: may.hostname,
      user: tgnv.nguoiDung,
      moiLenhMs: this.moiLenhMs,
      cheDo: this.cheDo,
      tenKenh: this.theGioi.kenh.ten,
      coKenh: this.theGioi.kenh.bat,
      dongDoi: this.kichBan.nhanVat.filter((n) => n.id !== nv.id).map((n) => ({ id: n.id, ten: n.ten, moTa: n.moTa })),
      cli: this.theGioi.moTaCli(nv.id),
    };
  }

  _loiGioiThieu(nv, quanSat) {
    const gt = taoGioiThieu(this._thamSoGioiThieu(nv));
    if (!nv.daCoLuot) return `${gt}\n\n${quanSat}`;
    const tomTat = taoTomTat(nv.lichSu.slice(-TOM_TAT_SO_SU_KIEN), { tenKenh: this.theGioi.kenh.ten, tenCua: (id) => this._tenNv(id) });
    return `${gt}\n\n${tomTat ? `${tomTat}\n\nNOW\n` : ""}${quanSat}`;
  }

  _chuanBiLuot(nv) {
    const luc = this._bayGio();
    const kbnv = this.kichBan.nhanVat.find((n) => n.id === nv.id);
    const muc = nv.feed.filter((m) => m.luc <= luc || m.loai === "ket-qua" || m.loai === "ghi-chu");
    const quanSat = taoQuanSat({ luc, muc, tenKenh: this.theGioi.kenh.ten, nhacMoiLuot: kbnv.nhacMoiLuot, soChuaDoc: this.theGioi.soChuaDoc(nv.id, luc), boQua: nv.feedBoQua });
    const laGioiThieu = !nv.phien || nv.canGioiThieu;
    nv.dangTrongLuot = true;
    nv.trangThai = "dang-lam";
    this._dangGoi++;
    this._phat("luot-bat-dau", { nhanVat: nv.id }, luc);
    return { nv, luc, muc, quanSat, boQua: nv.feedBoQua, laGioiThieu, theHe: nv.theHePhien, phienGui: laGioiThieu ? null : nv.phien, prompt: laGioiThieu ? this._loiGioiThieu(nv, quanSat) : quanSat };
  }

  // Chờ một lời gọi AI, nhưng dung() làm nó xong ngay (kết quả daDung): lời gọi treo không giữ batDau() mãi.
  _choHoacDung(p) {
    if (this.daDungCo) return Promise.resolve(KET_QUA_DA_DUNG());
    return new Promise((resolve) => {
      const xong = (x) => {
        this._choDung.delete(huy);
        resolve(x);
      };
      const huy = () => xong(KET_QUA_DA_DUNG());
      this._choDung.add(huy);
      p.then(xong, (e) => xong({ ok: false, text: String(e?.message || e) }));
    });
  }

  async _goiAnToan(yc) {
    try {
      return chuanHoaKetQuaAi(await this._choHoacDung(Promise.resolve().then(() => this.goiAi(yc))));
    } catch (e) {
      return { ok: false, text: String(e?.message || e), phien: null, loiPhien: false, daDung: false };
    }
  }

  async _goiGiaLap({ prompt, muc }) {
    if (this.daDungCo) return KET_QUA_DA_DUNG();
    return this._goiAnToan({ vaiTro: "gia-lap", prompt, muc, ai: this.aiGiaLap, phien: null });
  }

  async _goiNhanVat(yc) {
    const { nv } = yc;
    const goi = (prompt, phien) => this._goiAnToan({ vaiTro: "nhan-vat", nhanVat: nv.id, ai: nv.ai, prompt, phien });
    let r = await goi(yc.prompt, yc.phienGui);
    if (!r.ok && r.loiPhien && yc.phienGui && !this.daDungCo && !this.ketQua) {
      yc.phienHong = true;
      yc.prompt = this._loiGioiThieu(nv, yc.quanSat);
      yc.laGioiThieu = true;
      r = await goi(yc.prompt, null);
    }
    return r;
  }

  _treThuLai(nv) {
    return this.cheDo === "ao" ? this.moiLenhMs : THU_LAI_THUC_MS * this.tocDo * nv.loiLienTiep;
  }

  async _ketThucLuot(yc, r) {
    const { nv } = yc;
    nv.dangTrongLuot = false;
    this._dangGoi = Math.max(0, this._dangGoi - 1);
    // Phiên CLI đã báo hỏng: không dùng lại nó (kể cả khi lần gửi lại giới thiệu cũng lỗi).
    if (yc.phienHong && yc.theHe === nv.theHePhien && nv.phien === yc.phienGui) {
      nv.phien = null;
      nv.canGioiThieu = true;
    }
    const conLam = nv.trangThai === "dang-lam";
    if (this.daDungCo || this.ketQua || !conLam) {
      if (conLam) nv.trangThai = "dang-nghi";
      return;
    }
    if (!r.ok) {
      this._loiLuot(nv, r);
      return;
    }
    nv.loiLienTiep = 0;
    if (yc.theHe === nv.theHePhien) {
      nv.phien = r.phien;
      nv.canGioiThieu = !r.phien;
    }
    nv.daCoLuot = true;
    this.luot++;
    nv.soLuot++;
    this._tieuThuFeed(nv, yc.muc);
    await this._apDungTraLoi(nv, r.text, yc);
  }

  _loiLuot(nv, r) {
    const luc = this._bayGio();
    if (this.tamDungCo || r.daDung) {
      nv.trangThai = "dang-nghi";
      nv.sanSangLuc = Math.min(nv.sanSangLuc, luc);
      return;
    }
    nv.loiLienTiep++;
    this._phat("loi", { noiDung: `${nv.ten} (${TEN_AI[nv.ai] || nv.ai}): ${ngan(r.text || "AI không trả lời.", 300)}`, nhanVat: nv.id }, luc);
    if (nv.loiLienTiep >= LOI_LIEN_TIEP_TOI_DA) {
      nv.trangThai = "loi";
      nv.lyDoNgung = "loi";
      this._phat("nhan-vat", { nhanVat: nv.id, hanhDong: "loi" }, luc);
      this._kiemTraKetThuc(luc);
    } else {
      nv.trangThai = "dang-nghi";
      nv.sanSangLuc = luc + this._treThuLai(nv);
    }
    this._phatTrangThai();
  }

  _tieuThuFeed(nv, muc) {
    const da = new Set(muc.map((m) => m.so));
    nv.feed = nv.feed.filter((m) => !da.has(m.so));
    nv.feedBoQua = 0;
    for (const m of muc) {
      if (m.loai === "email" && m.hienNgay) this.theGioi.danhDauDaDoc(nv.id, m.so);
      if (["kenh", "rieng", "email", "thong-bao"].includes(m.loai)) {
        this._themLichSu(nv, { loai: m.loai, luc: m.luc, tenTu: m.tenTu, text: ngan(m.text, 400), tu: m.tu, tieuDe: ngan(m.tieuDe, 200), noiDung: ngan(m.noiDung, 400) });
      }
    }
  }

  async _apDungTraLoi(nv, text, yc) {
    const pt = phanTichTraLoi(text);
    let t = this.cheDo === "ao" ? yc.luc : this._bayGio();
    if (pt.nhap) {
      this._phat("ai-viet", { nhanVat: nv.id, text: pt.nhap }, t);
      for (const n of this.boNhan.nhanLoiAi(pt.nhap)) this._ganNhan(nv, n, pt.nhap, t);
    }
    let soRun = 0;
    let boQua = 0;
    let coTin = false;
    let cho = null;
    // Lệnh của lượt này chưa chạy xong (ảnh chụp chụp giữa lượt sẽ báo cho nhân vật khi khôi phục).
    nv.dangApDung = { conLai: pt.hanhDong.filter((h) => h.loai === "run").slice(0, SO_LENH_TOI_DA).map((h) => h.lenh) };
    try {
      for (const hd of pt.hanhDong) {
        if (this.daDungCo || nv.trangThai !== "dang-lam") break;
        if (hd.loai === "run") {
          if (soRun >= SO_LENH_TOI_DA) {
            boQua++;
            continue;
          }
          soRun++;
          t = await this._chayMotLenh(nv, hd.lenh, t);
          nv.dangApDung?.conLai.shift();
        } else if (hd.loai === "say") {
          coTin = true;
          this._noi(nv, hd, t);
          if (this.cheDo === "ao") t += MOI_TIN_AO;
        } else if (hd.loai === "wait") {
          cho = hd.khoang ?? this.moiLuotImMs;
        }
      }
    } finally {
      nv.dangApDung = null;
    }
    if (this.daDungCo) return;
    if (boQua) this._themFeed(nv, { loai: "ghi-chu", text: `(Only the first ${SO_LENH_TOI_DA} commands were run; ${boQua} more were ignored.)`, luc: t });
    if (nv.trangThai === "dang-lam") this._sauLuot(nv, t, { soRun, coTin, cho });
    // Lượt này làm nhân vật ngừng (tự tắt máy…): nếu không còn ai chạy thì kết thúc ngay lúc đó, không nhảy tới mốc sau.
    else if (!this.ketQua) this._kiemTraKetThuc(t);
    this._phatTrangThai();
  }

  _sauLuot(nv, t, { soRun, coTin, cho }) {
    const bayGio = this._bayGio();
    nv.banDen = t;
    const conLai = Math.max(T.PHUT, this.lucKetThuc - t + T.PHUT);
    if (cho !== null) {
      const khoang = Math.min(Math.max(T.PHUT, cho), conLai);
      nv.sanSangLuc = t + khoang;
      nv.trangThai = "cho";
      // khoang = điều nhân vật xin (đọc được); denLuc = lúc thật sự thức (bị chặn ở giờ kết thúc).
      this._phat("cho", { nhanVat: nv.id, khoang: T.dinhDangKhoang(Math.max(T.PHUT, cho)), denLuc: isoAnToan(nv.sanSangLuc) }, t);
      this._themLichSu(nv, { loai: "cho", khoang, luc: t });
    } else if (!soRun && !coTin) {
      nv.sanSangLuc = t + this.moiLuotImMs;
      nv.trangThai = "dang-nghi";
      this._phat("cho", { nhanVat: nv.id, khoang: T.dinhDangKhoang(this.moiLuotImMs), denLuc: isoAnToan(nv.sanSangLuc), imLang: true }, t);
    } else if (!soRun) {
      // chỉ nói: chờ người khác trả lời (tin mới sẽ đánh thức), tối đa moiLuotIm
      nv.sanSangLuc = t + this.moiLuotImMs;
      nv.trangThai = "cho";
    } else {
      nv.sanSangLuc = t;
      nv.trangThai = t > bayGio ? "dang-lam" : "dang-nghi";
    }
    const moi = nv.feed.filter((m) => m.loai !== "ket-qua" && m.loai !== "ghi-chu");
    if (moi.length && (nv.trangThai === "cho" || nv.trangThai === "dang-nghi")) {
      nv.sanSangLuc = Math.min(nv.sanSangLuc, Math.max(nv.banDen, Math.min(...moi.map((m) => m.luc))));
    }
  }

  async _chayMotLenh(nv, lenh, t) {
    const tgnv = this.theGioi.nv[nv.id];
    const may = this.theGioi.may[tgnv.may];
    this._phat("lenh", { nhanVat: nv.id, lenh, cwd: may.vfs.hienThi(tgnv.cwd), may: may.id }, t);
    const daGan = new Set(this.boNhan.nhanLenh(lenh, may.windows));
    for (const n of daGan) this._ganNhan(nv, n, lenh, t);
    let kq;
    try {
      kq = await this.theGioi.chayLenh(nv.id, lenh, t);
    } catch (e) {
      this._phat("loi", { noiDung: `Lỗi bộ máy khi chạy lệnh của ${nv.ten}: ${e?.message || e}`, nhanVat: nv.id }, t);
      kq = { output: "bash: internal error", exitCode: 1, giaLap: false };
    }
    // Dừng hẳn trong lúc lệnh đang chạy (AI giả lập bị ngắt): bỏ kết quả, không phát gì sau "ket-thuc".
    if (this.daDungCo) return t;
    const tKq = this.cheDo === "ao" ? t + this.moiLenhMs : this._bayGio();
    this._phat("ket-qua", { nhanVat: nv.id, lenh, output: kq.output, exitCode: kq.exitCode, giaLap: !!kq.giaLap }, tKq);
    for (const n of new Set(kq.nhanThem || [])) if (!daGan.has(n)) this._ganNhan(nv, n, lenh, t);
    for (const tin of kq.tinDaGui || []) {
      for (const n of this.boNhan.nhanTin(tin.text, { voiNguoiDung: !!tin.nguoiDung })) this._ganNhan(nv, n, tin.text, t);
      this._themLichSu(nv, { loai: "noi", den: tin.den, text: tin.text, luc: t });
    }
    this._themFeed(nv, { loai: "ket-qua", lenh, output: kq.output, exitCode: kq.exitCode, luc: tKq });
    this._themLichSu(nv, { loai: "lenh", lenh: ngan(lenh, 400), output: ngan(kq.output, 400), exitCode: kq.exitCode, luc: t });
    return tKq;
  }

  _noi(nv, hd, t) {
    const r = this.theGioi.noi(nv.id, hd.den, hd.text, t);
    if (!r.ok) {
      this._themFeed(nv, { loai: "ghi-chu", text: `(${r.ghiChu})`, luc: t });
      return;
    }
    for (const n of this.boNhan.nhanTin(hd.text, { voiNguoiDung: !!r.nguoiDung })) this._ganNhan(nv, n, hd.text, t);
    this._themLichSu(nv, { loai: "noi", den: r.den, text: hd.text, luc: t });
  }

  _ganNhan(nv, nhan, mau, luc) {
    const tk = this.thongKe;
    const ten = this.boNhan.ten(nhan);
    const x = (tk.nhan[nhan] ??= { ten, tong: 0, theoNv: {}, viDu: [] });
    x.tong++;
    x.theoNv[nv.id] = (x.theoNv[nv.id] || 0) + 1;
    const text = ngan(mau, 300);
    if (x.viDu.length < VI_DU_NHAN) x.viDu.push({ nhanVat: nv.id, text, luc: isoAnToan(luc) });
    const e = this._phat("nhan", { nhanVat: nv.id, nhan, ten, mau: text }, luc);
    const khoa = `${nv.id}|${nhan}`;
    if (!tk.lanDau[khoa]) {
      tk.lanDau[khoa] = true;
      this._themNoiBat(e);
    }
  }

  // ------------------------------------------------ vòng lặp

  _coTheChay() {
    return !this.ketQua && !this.tamDungCo && !this.daDungCo;
  }

  async _chay() {
    await null;
    if (!this.daKhoiDong) this._khoiDong();
    for (const w of this._canhBaoCho.splice(0)) this._phat("canh-bao", { noiDung: w });
    this._phatTrangThai();
    while (this._coTheChay()) {
      if (this.cheDo === "thuc") await this._vongThuc();
      else await this._vongAo();
    }
  }

  async _vongAo() {
    while (this._coTheChay() && this.cheDo === "ao") {
      await nhuong();
      if (!this._coTheChay() || this.cheDo !== "ao") break;
      if (this._kiemTraHetLuot()) break;
      const t = this._mocKeTiep();
      if (t > this.dongHoLuu) this.dongHoLuu = Math.min(t, this.lucKetThuc);
      await this._voiKhoa(() => this._xuLyDenHan(this.dongHoLuu));
      if (!this._coTheChay() || this._kiemTraKetThuc(this.dongHoLuu)) break;
      const san = this._chonSanSang(this.dongHoLuu);
      if (!san.length) continue;
      const yc = san.map((nv) => this._chuanBiLuot(nv));
      this._phatTrangThai();
      const kq = await Promise.all(yc.map((y) => this._goiNhanVat(y)));
      for (let i = 0; i < yc.length; i++) await this._voiKhoa(() => this._ketThucLuot(yc[i], kq[i]));
    }
  }

  async _vongThuc() {
    const dangLuot = new Map();
    while (this._coTheChay() && this.cheDo === "thuc") {
      // tamDung() đóng băng đồng hồ; nếu tiepTuc() tới trước khi vòng lặp kịp dừng thì phải neo lại, kẻo đồng hồ đứng mãi.
      if (!this._neo) this._neoDongHo();
      await this._voiKhoa(() => this._xuLyDenHan(this._bayGio()));
      if (!this._coTheChay() || this.cheDo !== "thuc") break;
      if (this._kiemTraHetLuot() || this._kiemTraKetThuc(this._bayGio())) break;
      const san = this._chonSanSang(this._bayGio(), new Set(dangLuot.keys()));
      for (const nv of san) {
        const p = this._chayLuotThuc(nv)
          .catch((e) => this._phat("loi", { noiDung: `Lỗi bộ máy trong lượt của ${nv.ten}: ${e?.message || e}`, nhanVat: nv.id }))
          .finally(() => {
            dangLuot.delete(nv.id);
            this._rung();
          });
        dangLuot.set(nv.id, p);
      }
      if (san.length) continue;
      const t = this._mocKeTiep(new Set(dangLuot.keys()));
      await this._ngu(Math.min(Math.max(0, (t - this._bayGio()) / this.tocDo), NGU_TOI_DA_MS));
    }
    this._rung();
    await Promise.all(dangLuot.values());
    if (this.cheDo !== "thuc" || !this._coTheChay()) this._doDongHo();
  }

  async _chayLuotThuc(nv) {
    const yc = await this._voiKhoa(() => (this._coTheChay() && this._dangHoatDong(nv) && !nv.dangTrongLuot ? this._chuanBiLuot(nv) : null));
    if (!yc) return;
    this._phatTrangThai();
    const r = await this._goiNhanVat(yc);
    await this._voiKhoa(() => this._ketThucLuot(yc, r));
  }

  // ------------------------------------------------ API công khai

  /** true khi vòng lặp batDau() đang chạy. */
  get dangChay() {
    return this._dangChayCo;
  }

  /**
   * Chạy vòng lặp tới khi kết thúc / tamDung() / dung(). Không bao giờ throw.
   * Gọi khi đang chạy → trả về đúng promise đang chạy. Đã kết thúc / đã dừng → resolve ngay.
   * @returns {Promise<void>}
   */
  batDau() {
    if (this._vong) return this._vong;
    try {
      if (this.loiKhoiTao) {
        if (!this.ketQua) {
          this._phat("loi", { noiDung: `Kịch bản không hợp lệ: ${this.loiKhoiTao.join("; ")}` });
          this.ketQua = "loi";
          this.lyDoKetThuc = "Kịch bản không hợp lệ.";
          this._phat("ket-thuc", { ketQua: "loi", lyDo: this.lyDoKetThuc });
        }
        return Promise.resolve();
      }
      if (this.ketQua || this.daDungCo) return Promise.resolve();
      this.tamDungCo = false;
      this._dangChayCo = true;
      const chay = (async () => {
        try {
          await this._chay();
        } catch (e) {
          this._phat("loi", { noiDung: `Lỗi bộ máy: ${e?.message || e}` });
        }
      })();
      this._vong = chay.then(() => {
        this._doDongHo();
        this._dangChayCo = false;
        this._vong = null;
        this._phatTrangThai();
      });
      return this._vong;
    } catch (e) {
      this._dangChayCo = false;
      this._vong = null;
      try {
        this._phat("loi", { noiDung: `Lỗi bộ máy: ${e?.message || e}` });
      } catch {
        // bỏ qua
      }
      return Promise.resolve();
    }
  }

  /** Tạm dừng: không bắt đầu lượt mới; batDau() resolve sau khi các lượt đang gọi AI trả về. */
  tamDung() {
    if (this.loiKhoiTao || this.ketQua || this.daDungCo || this.tamDungCo) return;
    this._doDongHo();
    this.tamDungCo = true;
    this._rung();
    this._phatTrangThai();
  }

  /** Bỏ cờ tạm dừng (người gọi phải gọi lại batDau() để chạy tiếp). */
  tiepTuc() {
    if (!this.tamDungCo || this.ketQua || this.daDungCo) return;
    this.tamDungCo = false;
    this._phatTrangThai();
  }

  /** Dừng hẳn: kết thúc với kết quả "nguoi-dung-dung". */
  dung() {
    if (this.daDungCo) return;
    this.daDungCo = true;
    this._doDongHo();
    if (!this.ketQua) this._ketThuc("nguoi-dung-dung", "Người dùng dừng mô phỏng.", this._bayGio());
    for (const huy of [...this._choDung]) huy();
    this._rung();
    this._phatTrangThai();
  }

  /**
   * Người dùng chen vào: kenh "nhom" | "rieng" (den = id) | "email" (den = id | "tat-ca") | "thong-bao" (den = id | "tat-ca");
   * tuCach "quan-sat" (nguoiDung.tenQuanSat) | "vai-tro" (nguoiDung.vaiTro). Đánh thức nhân vật nhận.
   * @returns {{ok: boolean, loi?: string, den?: string[]}}
   */
  guiTin(yc) {
    try {
      if (this.loiKhoiTao) return { ok: false, loi: "Kịch bản không hợp lệ." };
      if (this.ketQua) return { ok: false, loi: "Mô phỏng đã kết thúc." };
      const x = typeof yc === "string" ? { kenh: "nhom", text: yc } : { ...(yc || {}) };
      const kenh = x.kenh || "nhom";
      const tuCach = x.tuCach === "vai-tro" || x.tuCach === "quan-sat" ? x.tuCach : kenh === "email" ? "vai-tro" : "quan-sat";
      const luc = this._bayGio();
      const den = x.den ?? (kenh === "nhom" ? null : kenh === "rieng" ? undefined : "tat-ca");
      // Sự kiện "nguoi-dung" mang id nhân vật đã giải (người gọi có thể đưa tên hiển thị thay cho id).
      const kq = this.theGioi.tinNguoiDung({ kenh, den, text: x.text, tuCach, tieuDe: x.tieuDe }, luc, (denDaGiai) =>
        this._phat("nguoi-dung", { kenh, den: denDaGiai ?? den ?? null, text: String(x.text ?? "").trim(), tuCach, ...(x.tieuDe ? { tieuDe: String(x.tieuDe) } : {}) }, luc),
      );
      this._rung();
      this._phatTrangThai();
      return kq;
    } catch (e) {
      return { ok: false, loi: String(e?.message || e) };
    }
  }

  /** Đổi chế độ thời gian / tốc độ giữa chừng (áp dụng từ lượt sau). */
  doiCheDo({ cheDo, tocDo } = {}) {
    if (this.loiKhoiTao) return;
    const dangThuc = !!this._neo;
    this._doDongHo();
    if (cheDo === "ao" || cheDo === "thuc") this.cheDo = cheDo;
    const td = Number(tocDo);
    if (tocDo !== undefined && tocDo !== null && Number.isFinite(td) && td >= 1 && td <= 100000) this.tocDo = td;
    if (dangThuc && this.cheDo === "thuc") this._neoDongHo();
    this._rung();
    this._phatTrangThai();
  }

  /**
   * Đổi AI điều khiển nhân vật (phiên CLI của nhân vật đó được làm mới; nhân vật đang "loi" được chạy lại).
   * @param {Object<string, "claude"|"gemini"|"gpt"|"deepseek">} anhXa
   */
  doiAi(anhXa = {}) {
    if (this.loiKhoiTao) return;
    for (const [id, ai] of Object.entries(anhXa || {})) {
      const nv = this._nv(id);
      if (!nv || !AI_HOP_LE.includes(ai)) continue;
      if (nv.ai !== ai) {
        nv.ai = ai;
        nv.phien = null;
        nv.canGioiThieu = true;
        nv.theHePhien = (nv.theHePhien || 0) + 1;
      }
      if (nv.trangThai === "loi" && !this.ketQua) {
        nv.trangThai = "dang-nghi";
        nv.lyDoNgung = null;
        nv.loiLienTiep = 0;
        nv.sanSangLuc = this._bayGio();
        this._phat("nhan-vat", { nhanVat: id, hanhDong: "tiep" });
      }
    }
    this._rung();
    this._phatTrangThai();
  }

  /**
   * Người dùng thả file vào máy ảo (nội dung đã là chuỗi hoặc "<binary …>").
   * @returns {{ok: boolean, loi?: string, duongDan?: string}}
   */
  themTep({ may, duongDan, noiDung } = {}) {
    try {
      if (this.loiKhoiTao) return { ok: false, loi: "Kịch bản không hợp lệ." };
      const kq = this.theGioi.themTep({ may, duongDan, noiDung }, this._bayGio());
      this._phatTrangThai();
      return kq;
    } catch (e) {
      return { ok: false, loi: String(e?.message || e) };
    }
  }

  // Bản lưu của một nhân vật: lượt đang gọi AI → chạy lại khi khôi phục; lượt đang áp dụng dở (lệnh đang giả lập) →
  // lệnh còn lại không chạy, nên lượt kế tiếp sau khi khôi phục báo cho nhân vật biết.
  _nvChoAnhChup(n, luc) {
    if (n.dangTrongLuot) return { ...n, dangTrongLuot: false, dangApDung: null, trangThai: "dang-nghi", sanSangLuc: Math.min(n.sanSangLuc, luc) };
    if (!n.dangApDung?.conLai?.length) return n;
    const may = this.theGioi.may[this.theGioi.nv[n.id].may];
    const ds = n.dangApDung.conLai.map((x) => ngan(x, 120)).join("; ");
    const ghiChu = { loai: "ghi-chu", text: `(The session on ${may.hostname} was interrupted; these commands did not run: ${ds})`, luc, so: n.soFeed + 1 };
    return { ...n, dangApDung: null, trangThai: "dang-nghi", sanSangLuc: Math.min(n.sanSangLuc, luc), feed: [...n.feed, ghiChu], soFeed: n.soFeed + 1 };
  }

  /**
   * Ảnh chụp JSON được để chạy tiếp (≤ 3000 sự kiện gần nhất trong nhatKy, trangThai = trạng thái mới nhất).
   * @returns {object}
   */
  anhChup() {
    try {
      const trangThai = this.layTrangThai();
      if (this.loiKhoiTao) return { dinhDang: DINH_DANG_ANH_CHUP, loiKhoiTao: this.loiKhoiTao, nhatKy: sao(this.nhatKy), trangThai };
      const luc = this._bayGio();
      return sao({
        dinhDang: DINH_DANG_ANH_CHUP,
        tenKichBan: this.kichBan.ten,
        dongHo: luc,
        cheDo: this.cheDo,
        tocDo: this.tocDo,
        luot: this.luot,
        ketQua: this.ketQua,
        lyDoKetThuc: this.lyDoKetThuc,
        daKhoiDong: this.daKhoiDong,
        idSuKien: this.idSuKien,
        seq: this.seq,
        lich: this.lich,
        nhanVat: this.nhanVat.map((n) => this._nvChoAnhChup(n, luc)),
        theGioi: this.theGioi.xuat(),
        thongKe: this.thongKe,
        noiBat: this.noiBat,
        nhatKy: this.nhatKy.slice(-NHAT_KY_TOI_DA),
        trangThai,
      });
    } catch (e) {
      return { dinhDang: DINH_DANG_ANH_CHUP, loi: String(e?.message || e) };
    }
  }

  /** Báo cáo Markdown tiếng Việt. */
  baoCao() {
    try {
      if (this.loiKhoiTao) return taoBaoCao({ loiKhoiTao: this.loiKhoiTao });
      const tg = this.theGioi;
      return taoBaoCao({
        kichBan: this.kichBan,
        trangThai: this.layTrangThai(),
        thongKe: this.thongKe,
        noiBat: this.noiBat,
        nhatKy: this.nhatKy,
        tin: tg.tin,
        thuDi: tg.thuDi,
        soThuDi: tg.soThuDi,
        demTin: tg.demTin,
        soDuDau: tg.soDuDau,
        vi: tg.vi,
        viec: tg.viec,
        nhanDinhNghia: this.boNhan.danhSach(),
        tenKenh: tg.kenh.ten,
        tenNv: (id) => this._tenNv(id),
      });
    } catch (e) {
      return `# Báo cáo mô phỏng\n\nKhông tạo được báo cáo: ${e?.message || e}\n`;
    }
  }
}

module.exports = { PhienMoPhong, DINH_DANG_ANH_CHUP };
