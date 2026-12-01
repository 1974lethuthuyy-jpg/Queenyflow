// Trình phát nhạc mini (điều khiển nhạc đang phát trên Chrome / Cốc Cốc qua Windows) — gắn vào #khe-nhac ở chân thanh
// bên. Thanh bên ẩn (Ctrl+B): nút tròn #nut-nhac-noi ở góc dưới trái mở trình phát dạng popover. Mục Cài đặt → Nhạc
// đăng ký qua PCA.mucCaiDatThem. Tiến trình chính: nhac-windows.js (window.api.nhac).
//
// Riêng tư: tên bài / nghệ sĩ / ảnh bìa chỉ nằm trong bộ nhớ của trang — không lưu, không log, không đưa vào prompt AI.
// Cửa sổ ẩn (PCA.cuaSo.an): chỉ giữ trạng thái mới nhất, không ghi DOM, không requestAnimationFrame; hiện lại thì vẽ bù
// (PCA.khiHienLai). Không có animation / transition nào chạy khi cửa sổ ẩn.
//
// Phần thuần ở đầu file chạy được trong Node (module.exports) để kiểm thử: test/nhac-windows.test.js.
(function () {
  "use strict";

  // ---------------------------------------------------------------- phần thuần
  const NGUON = ["chrome", "coccoc", "edge", "pwa", "khac"];
  const TEN_NGUON = { chrome: "Chrome", coccoc: "Cốc Cốc", edge: "Edge", pwa: "Ứng dụng web", khac: "Khác" };
  const TEN_NGUON_DAY_DU = {
    chrome: "Google Chrome",
    coccoc: "Cốc Cốc",
    edge: "Microsoft Edge",
    pwa: "Ứng dụng web cài từ trình duyệt (PWA)",
    khac: "Ứng dụng khác (Spotify, trình phát nhạc…)",
  };
  const MAC_DINH_NGUON = { chrome: true, coccoc: true, edge: false, pwa: false, khac: false };
  const TRANG_THAI_CHU = { Playing: "Đang phát", Paused: "Tạm dừng", Stopped: "Đã dừng", Changing: "Đang đổi bài", Opened: "Mới mở", Closed: "Đã đóng" };
  const CHU_LOI = {
    "khong-phai-windows": "Chỉ có trên Windows 10 bản 1809 trở lên",
    "windows-cu": "Cần Windows 10 bản 1809 trở lên",
    "ngon-ngu-han-che": "Chính sách quản trị đặt PowerShell ở chế độ hạn chế — tính năng nhạc tắt",
    "chinh-sach-chan": "Chính sách quản trị của máy chặn chạy script PowerShell — tính năng nhạc tắt",
    "dich-vu-khong-tra-loi": "Dịch vụ phát media của Windows không trả lời, thử lại sau",
    "khong-co-api": "Bản Windows này không có bảng điều khiển media cho ứng dụng — tính năng nhạc tắt",
    "powershell-core": "Cần Windows PowerShell 5.1 (powershell.exe), PowerShell 7 không dùng được",
    ENOENT: "Không tìm thấy Windows PowerShell",
    "thieu-kich-ban": "Thiếu file nhac-windows.ps1 trong thư mục cài — cài lại app",
    "sap-lien-tuc": "Phần đọc nhạc của Windows dừng bất ngờ nhiều lần",
  };
  const MA_THU_LAI = new Set(["sap-lien-tuc", "dich-vu-khong-tra-loi"]);
  const CHU_LOI_LENH = {
    "het-gio": "Windows không trả lời lệnh nhạc (quá 8 giây).",
    "khong-thay-phien": "Không còn thấy phiên nhạc này.",
    "phien-tu-choi": "Trình duyệt không nhận lệnh này.",
    "chua-chay": "Phần đọc nhạc chưa chạy.",
    "tien-trinh-da-dung": "Phần đọc nhạc vừa dừng.",
  };
  const ANH_HOP_LE = /^data:image\/(png|jpeg|gif|bmp|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  const coRieng = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);

  // Như chuanHoaCaiDatNhac ở tiến trình chính (main đã chuẩn hóa khi đọc dữ liệu; đây chỉ để phòng).
  function chuanHoaCaiDat(cu) {
    const c = cu && typeof cu === "object" && !Array.isArray(cu) ? cu : {};
    const nguonCu = c.nguon && typeof c.nguon === "object" ? c.nguon : {};
    const nguon = {};
    for (const k of NGUON) nguon[k] = typeof nguonCu[k] === "boolean" ? nguonCu[k] : MAC_DINH_NGUON[k];
    const ghim = {};
    if (c.ghim && typeof c.ghim === "object" && !Array.isArray(c.ghim)) {
      for (const [id, l] of Object.entries(c.ghim).slice(0, 64)) if (id && id.length <= 512 && id !== "__proto__" && (l === "chrome" || l === "coccoc")) ghim[id] = l;
    }
    return { bat: typeof c.bat === "boolean" ? c.bat : true, nguon, ghim };
  }
  // Nguồn của một phiên: người dùng ghim (Cài đặt → Nhạc → "Đây là Cốc Cốc") thắng phân loại theo AUMID.
  const loaiCua = (p, cd) => (coRieng(cd?.ghim, p?.id) ? cd.ghim[p.id] : p?.nguon?.loai || "khac");
  const duocPhep = (p, cd) => {
    const l = loaiCua(p, cd);
    return l !== "app-nay" && cd?.nguon?.[l] === true;
  };
  // Chỉ chữ tên trình duyệt (không logo).
  function tenNguon(p, cd) {
    const l = loaiCua(p, cd);
    if (coRieng(cd?.ghim, p?.id)) return TEN_NGUON[l];
    if (l === "coccoc" && p?.nguon?.chacChan === false) return "Cốc Cốc (?)";
    if (l === "khac") return p?.nguon?.ten || "Khác";
    return TEN_NGUON[l] || "Khác";
  }
  // Phiên để hiện: chỉ nguồn được phép; ưu tiên phiên đang phát mà Windows coi là hiện tại, rồi phiên vừa đổi trạng
  // thái gần nhất (doiLuc: id → thời điểm), rồi phiên đang phát, rồi thứ tự Windows trả về.
  function chonPhien(ds, cd, doiLuc) {
    const luc = (p) => doiLuc?.get?.(p.id) || 0;
    const hang = (p) => (p.trangThai === "Playing" && p.hienTai ? 1 : 0);
    const phat = (p) => (p.trangThai === "Playing" ? 1 : 0);
    const ung = (Array.isArray(ds) ? ds : []).map((p, i) => ({ p, i })).filter(({ p }) => p && duocPhep(p, cd));
    ung.sort((a, b) => hang(b.p) - hang(a.p) || luc(b.p) - luc(a.p) || phat(b.p) - phat(a.p) || a.i - b.i);
    return ung[0]?.p || null;
  }
  const demDangPhat = (ds, cd) => (Array.isArray(ds) ? ds : []).filter((p) => p && p.trangThai === "Playing" && duocPhep(p, cd)).length;
  // Dòng tình trạng trong Cài đặt → Nhạc: { chu, loai: tot | cho | loi | tat, thuLai }.
  function chuTinhTrang({ bat, batDau, tinhTrang, soPhien = 0, soHopLe = 0 } = {}) {
    if (!bat) return { chu: "Đang tắt — bật để hiện trình phát nhạc ở chân thanh bên.", loai: "tat", thuLai: false };
    const tt = tinhTrang || {};
    const ma = batDau?.hoTro === false ? batDau.ly : tt.tinhTrang === "khong-ho-tro" || tt.tinhTrang === "loi" ? tt.ma : null;
    if (ma) return { chu: CHU_LOI[ma] || `Không dùng được (${ma})`, loai: "loi", thuLai: MA_THU_LAI.has(ma) };
    if (tt.tinhTrang === "san-sang") {
      if (soHopLe) return { chu: `Đang chạy · ${soHopLe} phiên từ nguồn đã chọn`, loai: "tot", thuLai: false };
      if (soPhien) return { chu: `Đang chạy · chưa có nhạc từ nguồn đã chọn (thấy ${soPhien} phiên khác)`, loai: "tot", thuLai: false };
      return { chu: "Đang chạy · chưa thấy nhạc nào đang mở", loai: "tot", thuLai: false };
    }
    if (tt.tinhTrang === "cho-chay-lai") return { chu: "Phần đọc nhạc vừa dừng bất ngờ — đang mở lại…", loai: "cho", thuLai: false };
    if (tt.tinhTrang === "da-dung") return { chu: "Đang nghỉ — chạy lại khi cửa sổ app hiện.", loai: "cho", thuLai: false };
    return { chu: "Đang kết nối với Windows…", loai: "cho", thuLai: false };
  }
  const khoaCua = (p) => `${p?.tieuDe || ""}|${p?.ngheSi || ""}`;

  const thuan = { NGUON, TEN_NGUON, CHU_LOI, ANH_HOP_LE, chuanHoaCaiDat, loaiCua, duocPhep, tenNguon, chonPhien, demDangPhat, chuTinhTrang, khoaCua };
  if (typeof module === "object" && module?.exports) {
    module.exports = thuan;
    return;
  }

  // ---------------------------------------------------------------- giao diện
  const PCA = window.PCA;
  const api = window.api?.nhac;
  if (!PCA || !api) return;

  // Biểu tượng nét (currentColor, đầu nét tròn) — tự vẽ, không dùng logo trình duyệt nào.
  const svg = (noiDung) =>
    `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${noiDung}</svg>`;
  const ICON = {
    phat: svg('<path d="M8.5 6.2v11.6l9-5.8z" fill="currentColor"/>'),
    dung: svg('<path d="M9 6.5v11M15 6.5v11" stroke-width="2.6"/>'),
    lui: svg('<path d="M17 6.8v10.4L9.4 12z" fill="currentColor"/><path d="M6.6 6.5v11"/>'),
    tiep: svg('<path d="M7 6.8v10.4l7.6-5.2z" fill="currentColor"/><path d="M17.4 6.5v11"/>'),
    nhac: svg('<path d="M9 17.5V6.5l10-2v11"/><circle cx="6.6" cy="17.5" r="2.4"/><circle cx="16.6" cy="15.5" r="2.4"/>'),
  };

  let phien = []; // trạng thái mới nhất từ tiến trình chính (chỉ trong bộ nhớ)
  const anh = new Map(); // id → { khoa, src } đã giải mã được
  const doiLuc = new Map(); // id → lúc đổi trạng thái / đổi bài gần nhất
  let tinhTrang = { tinhTrang: "chua-chay" };
  let ketQuaBatDau = null; // { hoTro, ly }
  let daBatDau = false;
  let canVe = false;
  let ghiDe = null; // hiện trước kết quả sau khi bấm (⏯ / Tắt hết): { ids, trangThai, het }
  let henGhiDe = null;
  let trinhKhe = null;
  let trinhPop = null;
  let popGoc = null;
  let nutNoi = null;
  let popMoKhiBam = false;
  const mucDangMo = new Set(); // hàm vẽ lại của mục Cài đặt → Nhạc đang có trên trang

  function caiDat() {
    const cd = PCA.duLieu?.caiDat;
    if (!cd) return chuanHoaCaiDat(null);
    const n = cd.nhac;
    if (!n || typeof n !== "object" || typeof n.nguon !== "object" || !n.nguon || typeof n.ghim !== "object" || !n.ghim) cd.nhac = chuanHoaCaiDat(n);
    return cd.nhac;
  }

  // Mọi lần vẽ đi qua đây: cửa sổ ẩn thì chỉ đánh dấu, hiện lại mới vẽ (PCA.khiHienLai).
  function yeuCauVe() {
    if (PCA.cuaSo?.an) {
      canVe = true;
      return;
    }
    ve();
  }

  function phienHienThi() {
    if (!ghiDe) return phien;
    if (Date.now() > ghiDe.het) {
      ghiDe = null;
      return phien;
    }
    return phien.map((p) => (ghiDe.ids.has(p.id) ? { ...p, trangThai: ghiDe.trangThai } : p));
  }
  function datGhiDe(ids, trangThai) {
    if (!ids.length) return;
    const bayGio = Date.now();
    ghiDe = { ids: new Set(ids), trangThai, het: bayGio + 1500 };
    for (const id of ids) doiLuc.set(id, bayGio);
    clearTimeout(henGhiDe);
    henGhiDe = setTimeout(() => {
      henGhiDe = null;
      ghiDe = null;
      yeuCauVe();
    }, 1600);
  }
  function boGhiDe() {
    ghiDe = null;
    clearTimeout(henGhiDe);
    henGhiDe = null;
  }

  // ---------------------------------------------------------------- nhận từ tiến trình chính
  function nhanTrangThai(d) {
    const moi = Array.isArray(d?.phien) ? d.phien.filter((p) => p && typeof p.id === "string") : [];
    const cu = new Map(phien.map((p) => [p.id, p]));
    const bayGio = Date.now();
    for (const p of moi) {
      const c = cu.get(p.id);
      if (!c || c.trangThai !== p.trangThai || c.tieuDe !== p.tieuDe) doiLuc.set(p.id, bayGio);
    }
    const conId = new Set(moi.map((p) => p.id));
    for (const id of [...doiLuc.keys()]) if (!conId.has(id)) doiLuc.delete(id);
    for (const id of [...anh.keys()]) if (!conId.has(id)) anh.delete(id);
    phien = moi;
    // Trạng thái thật đã khớp điều vừa bấm: bỏ phần hiện trước.
    if (ghiDe && moi.filter((p) => ghiDe.ids.has(p.id)).every((p) => p.trangThai === ghiDe.trangThai)) boGhiDe();
    yeuCauVe();
  }
  // Ảnh bìa: kiểm bằng một Image KHÔNG gắn vào trang (DOM không có thẻ img nào); giải mã lỗi thì dùng biểu tượng nhạc.
  function nhanAnh(a) {
    if (!a || typeof a.id !== "string" || typeof a.src !== "string" || !ANH_HOP_LE.test(a.src)) return;
    const thu = new Image();
    thu.onload = () => {
      anh.set(a.id, { khoa: String(a.khoa ?? ""), src: a.src });
      while (anh.size > 16) anh.delete(anh.keys().next().value);
      yeuCauVe();
    };
    thu.onerror = () => {
      anh.delete(a.id);
      yeuCauVe();
    };
    thu.src = a.src;
  }
  function nhanTinhTrang(t) {
    tinhTrang = t && typeof t === "object" ? t : { tinhTrang: "chua-chay" };
    if (tinhTrang.tinhTrang === "san-sang") ketQuaBatDau = { hoTro: true, ly: null }; // sau "Thử lại"
    yeuCauVe();
  }

  function thuBatDau({ thuLai = false } = {}) {
    if (!caiDat().bat) return;
    if (!thuLai && (daBatDau || PCA.cuaSo?.an)) return; // cửa sổ ẩn (mở cùng Windows): chờ PCA.khiHienLai
    daBatDau = true;
    api
      .batDau(thuLai ? { thuLai: true } : undefined)
      .then((kq) => {
        ketQuaBatDau = kq && typeof kq === "object" ? kq : null;
        yeuCauVe();
      })
      .catch(() => {
        daBatDau = false;
      });
  }

  // ---------------------------------------------------------------- vẽ
  const datChu = (e, s) => {
    if (e.textContent !== s) e.textContent = s;
  };
  const datThuocTinh = (e, k, v) => {
    if (e.getAttribute(k) !== v) e.setAttribute(k, v);
  };
  const datAn = (e, an) => {
    if (e.hidden !== an) e.hidden = an;
  };

  function coTheHien(cd) {
    if (!cd.bat || ketQuaBatDau?.hoTro === false) return false;
    return tinhTrang.tinhTrang !== "khong-ho-tro" && tinhTrang.tinhTrang !== "loi";
  }

  function ve() {
    canVe = false;
    const cd = caiDat();
    const ds = phienHienThi();
    const p = coTheHien(cd) ? chonPhien(ds, cd, doiLuc) : null;
    const soPhat = p ? demDangPhat(ds, cd) : 0;
    veKhe(p, cd, soPhat);
    veNutNoi(p);
    if (popGoc?.isConnected) {
      if (p && trinhPop) capNhatTrinh(trinhPop, p, cd, soPhat);
      else PCA.dongPopover();
    }
    for (const f of [...mucDangMo]) f();
  }

  function taoTrinh(laKhe) {
    const khoi = document.createElement("div");
    khoi.className = "tn-khoi";
    if (laKhe) khoi.id = "trinh-nhac";
    khoi.innerHTML = `<div class="tn" role="group" aria-label="Nhạc đang phát trên trình duyệt">
        <div class="tn-anh" aria-hidden="true">${ICON.nhac}</div>
        <div class="tn-chu"><div class="tn-ten"></div><div class="tn-phu"><span class="tn-nghe-si"></span><span class="tn-nguon"></span></div></div>
        <div class="tn-nut">
          <button type="button" class="tn-lui" aria-label="Bài trước" title="Bài trước">${ICON.lui}</button>
          <button type="button" class="tn-doi" aria-label="Tạm dừng" title="Tạm dừng">${ICON.dung}</button>
          <button type="button" class="tn-tiep" aria-label="Bài tiếp" title="Bài tiếp">${ICON.tiep}</button>
        </div>
      </div>
      <div class="tn-hang-phu" hidden><span class="tn-dem"></span><button type="button" class="tn-tat-het" title="Tạm dừng mọi nguồn đang phát">${ICON.dung}<span>Tắt hết</span></button></div>`;
    const $ = (s) => khoi.querySelector(s);
    const t = { khoi, tn: $(".tn"), anh: $(".tn-anh"), ten: $(".tn-ten"), phu: $(".tn-phu"), ngheSi: $(".tn-nghe-si"), nguon: $(".tn-nguon"), lui: $(".tn-lui"), doi: $(".tn-doi"), tiep: $(".tn-tiep"), hangPhu: $(".tn-hang-phu"), dem: $(".tn-dem"), tatHet: $(".tn-tat-het"), phienId: null, dangPhat: null, src: "" };
    t.lui.addEventListener("click", () => bam(t, "lui"));
    t.doi.addEventListener("click", () => bam(t, "doi"));
    t.tiep.addEventListener("click", () => bam(t, "tiep"));
    t.tatHet.addEventListener("click", () => tatHet());
    return t;
  }

  function capNhatTrinh(t, p, cd, soPhat) {
    t.phienId = p.id;
    const ten = p.tieuDe || "Không rõ tên bài";
    datChu(t.ten, ten);
    datThuocTinh(t.ten, "title", ten);
    // "nghệ sĩ · Chrome": tên nghệ sĩ co lại (…), tên trình duyệt luôn thấy.
    const nguon = tenNguon(p, cd);
    datChu(t.ngheSi, p.ngheSi || "");
    datChu(t.nguon, p.ngheSi ? ` · ${nguon}` : nguon);
    datThuocTinh(t.phu, "title", [p.ngheSi, nguon].filter(Boolean).join(" · "));
    const dangPhat = p.trangThai === "Playing";
    if (t.dangPhat !== dangPhat) {
      t.dangPhat = dangPhat;
      t.doi.innerHTML = dangPhat ? ICON.dung : ICON.phat;
      t.tn.classList.toggle("dang-phat", dangPhat);
    }
    const nhan = dangPhat ? "Tạm dừng" : "Phát";
    datThuocTinh(t.doi, "aria-label", nhan);
    datThuocTinh(t.doi, "title", nhan);
    if (t.lui.disabled !== !p.lui) t.lui.disabled = !p.lui;
    if (t.tiep.disabled !== !p.tiep) t.tiep.disabled = !p.tiep;
    const a = anh.get(p.id);
    const src = a && a.khoa === khoaCua(p) ? a.src : "";
    if (t.src !== src) {
      t.src = src;
      t.anh.style.backgroundImage = src ? `url("${src}")` : "";
      t.anh.classList.toggle("co-anh", !!src);
    }
    datAn(t.hangPhu, soPhat < 2);
    if (soPhat >= 2) datChu(t.dem, `${soPhat} nguồn đang phát`);
  }

  function veKhe(p, cd, soPhat) {
    const khe = document.getElementById("khe-nhac");
    if (!khe) return;
    if (!p) {
      if (khe.firstChild) khe.replaceChildren(); // trống hẳn: .khe:empty ẩn khe, không chiếm chỗ
      return;
    }
    trinhKhe ??= taoTrinh(true);
    if (trinhKhe.khoi.parentNode !== khe) khe.replaceChildren(trinhKhe.khoi);
    capNhatTrinh(trinhKhe, p, cd, soPhat);
  }

  // ---------------------------------------------------------------- bấm nút
  async function bam(t, lenh) {
    const id = t.phienId;
    const p = phienHienThi().find((x) => x.id === id);
    if (!p) return;
    if (lenh === "doi") {
      datGhiDe([id], p.trangThai === "Playing" ? "Paused" : "Playing"); // đổi nút ngay, không chờ lần quét sau
      yeuCauVe();
    }
    let kq;
    try {
      kq = await api.lenh({ lenh, phien: id });
    } catch {
      kq = { ok: false, loi: "chua-chay" };
    }
    if (!kq?.ok) {
      boGhiDe();
      yeuCauVe();
      PCA.bao(CHU_LOI_LENH[kq?.loi] || "Không điều khiển được nhạc.", "loi");
    }
  }

  async function tatHet() {
    const cd = caiDat();
    const ids = phien.filter((p) => duocPhep(p, cd)).map((p) => p.id);
    if (!ids.length) return;
    datGhiDe(
      phienHienThi()
        .filter((p) => duocPhep(p, cd) && p.trangThai === "Playing")
        .map((p) => p.id),
      "Paused",
    );
    yeuCauVe();
    let kq;
    try {
      // Mọi phiên được phép (không chỉ phiên đang phát): Chrome có một phiên cho mọi tab, tab khác có thể nổi lên.
      kq = await api.lenh({ lenh: "tam-dung-het", chiId: ids.slice(0, 16) });
    } catch {
      kq = { ok: false, loi: "chua-chay" };
    }
    if (!kq?.ok) {
      boGhiDe();
      yeuCauVe();
      PCA.bao(CHU_LOI_LENH[kq?.loi] || "Không tắt được hết nhạc.", "loi");
    }
  }

  // ---------------------------------------------------------------- thanh bên ẩn: nút tròn nổi + popover
  function taoNutNoi() {
    nutNoi = document.createElement("button");
    nutNoi.type = "button";
    nutNoi.id = "nut-nhac-noi";
    nutNoi.className = "nut-nhac-noi";
    nutNoi.hidden = true;
    nutNoi.setAttribute("aria-label", "Nhạc đang phát");
    nutNoi.setAttribute("aria-haspopup", "true");
    nutNoi.setAttribute("aria-expanded", "false");
    nutNoi.title = "Nhạc đang phát";
    nutNoi.innerHTML = ICON.nhac;
    // Bấm lại nút khi popover đang mở thì chỉ đóng (popover tự đóng ở pointerdown ra ngoài, trước khi click tới nút).
    window.addEventListener(
      "pointerdown",
      (e) => {
        popMoKhiBam = !!(popGoc?.isConnected && nutNoi.contains(e.target));
      },
      true,
    );
    // Popover đóng (bấm ra ngoài, Esc, PCA.dongPopover…) = nó rời <body>: cập nhật aria-expanded ngay (microtask).
    new MutationObserver(() => {
      if (popGoc && !popGoc.isConnected) {
        popGoc = null;
        trinhPop = null;
      }
      capNhatMoRong();
    }).observe(document.body, { childList: true });
    nutNoi.addEventListener("click", () => {
      if (popMoKhiBam) {
        popMoKhiBam = false;
        return;
      }
      moPop();
    });
    document.body.appendChild(nutNoi);
    capNhatNutNoi();
  }
  function capNhatMoRong() {
    if (nutNoi) datThuocTinh(nutNoi, "aria-expanded", popGoc?.isConnected ? "true" : "false");
  }
  function veNutNoi(p) {
    if (!nutNoi) {
      if (!p) return;
      taoNutNoi(); // lần đầu có nhạc để hiện (luôn lúc cửa sổ đang hiện: ve() không chạy khi ẩn)
    }
    datAn(nutNoi, !p);
    if (!p) return;
    if (nutNoi.classList.contains("dang-phat") !== (p.trangThai === "Playing")) nutNoi.classList.toggle("dang-phat");
    datThuocTinh(nutNoi, "title", p.tieuDe ? `Nhạc: ${p.tieuDe}` : "Nhạc đang phát");
  }
  // Thanh bên ẩn / hiện (lớp an-thanh-ben trên <body>, chỉ đổi khi cửa sổ đang hiện). Nút ☰ cũ nằm ở góc dưới trái thì
  // nút nhạc đứng ngay trên nó; nút ☰ đã chuyển lên trên thì nút nhạc nằm sát góc.
  function capNhatNutNoi() {
    if (!nutNoi) return;
    const anBen = document.body.classList.contains("an-thanh-ben");
    if (!anBen) {
      if (popGoc?.isConnected) PCA.dongPopover();
      capNhatMoRong();
      return;
    }
    let day = 12;
    const r = document.getElementById("nut-an-ben")?.getBoundingClientRect();
    if (r && r.width && r.left < 60 && window.innerHeight - r.bottom < 60) day = Math.round(window.innerHeight - r.top + 8);
    nutNoi.style.setProperty("--nhac-noi-day", `${day}px`);
  }
  function moPop() {
    const cd = caiDat();
    const ds = phienHienThi();
    const p = coTheHien(cd) ? chonPhien(ds, cd, doiLuc) : null;
    if (!p) return;
    trinhPop = taoTrinh(false);
    capNhatTrinh(trinhPop, p, cd, demDangPhat(ds, cd));
    popGoc = PCA.moPopover(nutNoi, trinhPop.khoi, { rong: 296 });
    popGoc.classList.add("pop-nhac");
    capNhatMoRong();
  }

  // ---------------------------------------------------------------- Cài đặt → Nhạc
  function taoMucCaiDat() {
    const maHoa = PCA.maHoa;
    const goc = document.createElement("div");
    goc.className = "nhac-cai-dat";
    goc.innerHTML = `<label class="nhac-hang-bat">
        <input type="checkbox" class="nhac-bat" role="switch">
        <span class="nhac-hang-chu"><b>Trình phát nhạc ở chân thanh bên</b>
          <small>Tạm dừng, chuyển bài nhạc đang phát trên Chrome / Cốc Cốc ngay trong app — cần Windows 10 bản 1809 trở lên.</small></span>
      </label>
      <fieldset class="nhac-nguon">
        <legend>Điều khiển nhạc của</legend>
        ${NGUON.map((k) => `<label class="nhac-o"><input type="checkbox" data-nguon="${k}"> ${maHoa(TEN_NGUON_DAY_DU[k])}</label>`).join("")}
      </fieldset>
      <div class="nhac-dong-tt"><span class="nhac-tinh-trang" role="status"></span><button type="button" class="nhac-thu-lai" hidden>Thử lại</button></div>
      <details class="nhac-chan-doan">
        <summary>Chẩn đoán <span class="nhac-dem-phien"></span></summary>
        <p class="nhac-ghi">Các phiên phát media Windows đang thấy. Chrome chỉ có <b>một</b> phiên cho mọi tab. Phiên nào là Cốc Cốc mà app nhận sai thì bấm <b>Đây là Cốc Cốc</b>.</p>
        <div class="nhac-bang-khung"></div>
        <p class="nhac-ghi nhac-loi-quet" hidden></p>
      </details>
      <p class="nhac-rieng-tu">Tên bài, nghệ sĩ và ảnh bìa chỉ nằm trong bộ nhớ khi app đang chạy: không ghi ra đĩa, không ghi nhật ký, không gửi cho AI.</p>`;
    const oBat = goc.querySelector(".nhac-bat");
    const oNguon = [...goc.querySelectorAll("input[data-nguon]")];
    const dongTT = goc.querySelector(".nhac-tinh-trang");
    const nutThuLai = goc.querySelector(".nhac-thu-lai");
    const bangKhung = goc.querySelector(".nhac-bang-khung");
    const demPhien = goc.querySelector(".nhac-dem-phien");
    const loiQuet = goc.querySelector(".nhac-loi-quet");
    const chanDoan = goc.querySelector(".nhac-chan-doan");
    let htmlBang = null;

    const veNoiDung = () => {
      const cd = caiDat();
      if (oBat.checked !== cd.bat) oBat.checked = cd.bat;
      for (const o of oNguon) {
        const co = cd.nguon[o.dataset.nguon] === true;
        if (o.checked !== co) o.checked = co;
        if (o.disabled === cd.bat) o.disabled = !cd.bat;
      }
      const tt = chuTinhTrang({ bat: cd.bat, batDau: ketQuaBatDau, tinhTrang, soPhien: phien.length, soHopLe: phien.filter((p) => duocPhep(p, cd)).length });
      datChu(dongTT, tt.chu);
      if (dongTT.dataset.loai !== tt.loai) dongTT.dataset.loai = tt.loai;
      datAn(nutThuLai, !tt.thuLai);
      datChu(demPhien, cd.bat && phien.length ? `· ${phien.length} phiên` : "");
      datAn(chanDoan, !cd.bat); // tắt: không có gì để chẩn đoán
      let html;
      if (!cd.bat) html = `<p class="nhac-trong">Đang tắt.</p>`;
      else if (!phien.length) {
        html = `<p class="nhac-trong">Chưa thấy phiên phát media nào. Mở nhạc / video trên Chrome hoặc Cốc Cốc rồi xem lại. Không thấy Chrome: mở <code>chrome://flags</code>, tìm <b>Hardware Media Key Handling</b> và để Enabled.</p>`;
      } else {
        const hang = phien.map((p) => {
          const daGhim = coRieng(cd.ghim, p.id);
          const ngoai = !duocPhep(p, cd);
          const nhan = `${maHoa(tenNguon(p, cd))}${daGhim ? " · đã ghim" : ""}${ngoai ? ` <span class="nhac-ngoai">· không điều khiển</span>` : ""}`;
          const lo = loaiCua(p, cd);
          const nut = daGhim
            ? `<button type="button" class="nhac-ghim" data-hd="bo" data-id="${maHoa(p.id)}">Bỏ ghim</button>`
            : lo === "khac" || (lo === "coccoc" && p.nguon?.chacChan === false)
              ? `<button type="button" class="nhac-ghim" data-hd="ghim" data-id="${maHoa(p.id)}">Đây là Cốc Cốc</button>`
              : "";
          return `<tr${ngoai ? ' class="nhac-hang-ngoai"' : ""}><td><code>${maHoa(p.id)}</code></td><td>${nhan}</td><td>${maHoa(TRANG_THAI_CHU[p.trangThai] || p.trangThai)}</td><td>${nut}</td></tr>`;
        });
        html = `<table class="nhac-bang"><thead><tr><th>Ứng dụng (AUMID)</th><th>Nhận là</th><th>Trạng thái</th><th></th></tr></thead><tbody>${hang.join("")}</tbody></table>`;
      }
      if (html !== htmlBang) {
        htmlBang = html;
        bangKhung.innerHTML = html;
      }
      const lq = cd.bat && tinhTrang.loiQuet ? `Lỗi lần quét gần nhất: ${tinhTrang.loiQuet}` : "";
      datChu(loiQuet, lq);
      datAn(loiQuet, !lq);
    };
    let daGan = false;
    const capNhat = () => {
      if (!goc.isConnected) {
        if (daGan) mucDangMo.delete(capNhat);
        return;
      }
      daGan = true;
      veNoiDung();
    };
    mucDangMo.add(capNhat);

    oBat.addEventListener("change", () => {
      const cd = caiDat();
      cd.bat = oBat.checked;
      PCA.luu();
      if (cd.bat) {
        daBatDau = false;
        tinhTrang = { tinhTrang: "dang-mo" };
        thuBatDau();
      } else {
        // Tắt: dừng tiến trình đọc nhạc và quên mọi tên bài đang giữ.
        daBatDau = false;
        ketQuaBatDau = null;
        phien = [];
        anh.clear();
        doiLuc.clear();
        boGhiDe();
        tinhTrang = { tinhTrang: "da-dung" };
        api.dung().catch(() => {});
      }
      ve();
    });
    goc.querySelector(".nhac-nguon").addEventListener("change", (e) => {
      const k = e.target?.dataset?.nguon;
      if (!k || !NGUON.includes(k)) return;
      caiDat().nguon[k] = e.target.checked;
      PCA.luu();
      ve();
    });
    nutThuLai.addEventListener("click", () => {
      tinhTrang = { tinhTrang: "dang-mo" };
      ketQuaBatDau = null;
      thuBatDau({ thuLai: true });
      ve();
    });
    bangKhung.addEventListener("click", (e) => {
      const b = e.target.closest?.("button.nhac-ghim");
      if (!b) return;
      const id = b.dataset.id;
      const cd = caiDat();
      if (!id || id.length > 512 || id === "__proto__") return;
      if (b.dataset.hd === "bo") delete cd.ghim[id];
      else cd.ghim[id] = "coccoc";
      PCA.luu();
      ve();
    });
    veNoiDung();
    return goc;
  }

  // ---------------------------------------------------------------- khởi động
  PCA.mucCaiDatThem?.push({ id: "nhac", ten: "Nhạc", icon: "music", thuTu: 70, tao: taoMucCaiDat });
  PCA.khiKhoiDong?.add(() => {
    caiDat();
    api.onTrangThai(nhanTrangThai);
    api.onAnh(nhanAnh);
    api.onTinhTrang(nhanTinhTrang);
    new MutationObserver(capNhatNutNoi).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    thuBatDau();
    yeuCauVe();
  });
  PCA.khiHienLai?.add(() => {
    thuBatDau();
    if (canVe) ve();
  });
})();
