// Bảng xem / điều khiển trình duyệt riêng của phòng (trình duyệt mà AI dùng qua 🌐).
// - Bảng cấp app (aside#ngan-trinh-duyet, ngay sau #vung-lam-viec trong .khung), gắn với phòng của khung đang chọn; đổi
//   phòng bằng ô chọn ở đầu bảng. Hình là ảnh JPEG (data:) tiến trình chính chiếu từ trình duyệt qua CDP — trang web không
//   bao giờ chạm được giao diện app.
// - "Điều khiển" mặc định TẮT (chỉ xem): khi tắt, không một sự kiện chuột / phím nào được gửi đi. Bật thì chuột, cuộn,
//   phím và chữ (kể cả gõ tiếng Việt bằng Unikey / EVKey / Microsoft Telex qua ô nhập ẩn) đi sang trình duyệt.
// - Cửa sổ ẩn (PCA.cuaSo.an): không vẽ khung hình nào, không requestAnimationFrame, không hiệu ứng CSS; tiến trình chính
//   cũng ngừng chiếu tới khi hiện lại.
(function () {
  const PCA = window.PCA;
  const api = window.api?.trinhDuyet;
  if (!PCA || !api) return;
  const { el, maHoa } = PCA;

  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICON = {
    globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9s1.3-6.4 3.9-9z"/>'),
    lui: svg('<path d="M15 18l-6-6 6-6"/>'),
    toi: svg('<path d="M9 18l6-6-6-6"/>'),
    taiLai: svg('<path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5"/><path d="M20 4v4.5h-4.5"/>'),
    cuaSo: svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>'),
    caiDat: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
    tat: svg('<path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>'),
    dong: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    mat: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
    khien: svg('<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.3-7.5 9.5-4.3-1.2-7.5-5-7.5-9.5V6z"/><path d="M12 8v4.5M12 16h.01"/>'),
  };

  const RONG = [360, 900];
  const kep = (v, a, b) => Math.min(b, Math.max(a, v));
  const LA_BUOC_TRINH_DUYET = /^(Trình duyệt:|browser_)/;
  const PHIM_DAC_BIET = new Set(["Enter", "Tab", "Backspace", "Delete", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Insert"]);
  for (let i = 1; i <= 12; i++) PHIM_DAC_BIET.add(`F${i}`);
  const PHIM_BO = ["Control", "Alt", "Meta", "Shift", "AltGraph", "CapsLock", "NumLock", "ScrollLock", "Fn", "OS"];

  const td = {
    mo: false, // bảng đang mở
    phongId: null, // phòng bảng đang xem
    phongKhung: null, // phòng của khung đang chọn lần trước (để biết người dùng vừa đổi khung)
    chay: new Set(), // phòng có trình duyệt đang chạy (tiến trình chính báo)
    dangMo: new Set(),
    tabs: [],
    dangXem: null,
    theoAi: true,
    dieuKhien: false,
    soKhung: 0,
    coHinh: false,
    lyDo: "", // ghi chú cho trạng thái trống (lỗi mở, tự đóng khi rảnh…)
    aiDung: false,
    aiThayLuc: 0,
  };
  const e = {}; // phần tử của bảng
  let henAi = null;
  let henKichThuoc = null;

  const caiDat = () => {
    const c = (PCA.duLieu.caiDat.trinhDuyet ??= { loai: "edge", an: false, tuDong: true, rong: 520 });
    c.rong = kep(Math.round(Number(c.rong)) || 520, RONG[0], RONG[1]);
    return c;
  };
  const coBat = (p) => !!p && (p.loai || "chat") === "chat" && !!p.mayTinh?.trinhDuyet && (p.quyen || "chat") !== "chat";
  const tenPhong = (p) => p?.ten || "Phòng chat";

  // ---------------------------------------------------------------- dựng giao diện
  function taoBang() {
    const a = el("aside", "ngan-trinh-duyet");
    a.id = "ngan-trinh-duyet";
    a.hidden = true;
    a.setAttribute("aria-label", "Trình duyệt của AI");
    a.innerHTML = `
      <div class="tdv-keo" role="separator" aria-orientation="vertical" title="Kéo để đổi độ rộng · nhấp đúp để về mặc định"></div>
      <header class="tdv-dau">
        <span class="tdv-bieu-tuong">${ICON.globe}</span>
        <div class="tdv-tieu-de">
          <span class="tdv-chu-tieu-de">Trình duyệt ·</span>
          <select class="tdv-chon-phong" aria-label="Phòng" title="Đổi phòng"></select>
        </div>
        <button type="button" class="tdv-nut tdv-cua-so-that" title="Mở cửa sổ thật (cho popup chọn file, menu chuột phải, hộp xin quyền…)" aria-label="Mở cửa sổ thật">${ICON.cuaSo}</button>
        <button type="button" class="tdv-nut tdv-dong" title="Đóng bảng" aria-label="Đóng bảng">${ICON.dong}</button>
      </header>
      <div class="tdv-thanh">
        <button type="button" class="tdv-nut tdv-lui" title="Lùi" aria-label="Lùi">${ICON.lui}</button>
        <button type="button" class="tdv-nut tdv-toi" title="Tiến" aria-label="Tiến">${ICON.toi}</button>
        <button type="button" class="tdv-nut tdv-tai-lai" title="Tải lại" aria-label="Tải lại">${ICON.taiLai}</button>
        <input class="tdv-url" type="text" spellcheck="false" autocomplete="off" placeholder="Nhập địa chỉ web rồi Enter…" aria-label="Địa chỉ" />
        <button type="button" class="tdv-nut tdv-tat" title="Tắt trình duyệt của phòng (đăng nhập vẫn được giữ)" aria-label="Tắt trình duyệt của phòng">${ICON.tat}</button>
        <button type="button" class="tdv-nut tdv-cai-dat" title="Cài đặt trình duyệt" aria-label="Cài đặt trình duyệt">${ICON.caiDat}</button>
      </div>
      <div class="tdv-thanh-phu">
        <select class="tdv-tab" aria-label="Tab đang xem" title="Tab đang xem"></select>
        <span class="tdv-ai" hidden title="AI đang điều khiển trình duyệt này"><i></i>AI<span class="tdv-ai-them"> đang điều khiển</span></span>
        <label class="tdv-dieu-khien" title="Tắt: chỉ xem, không gửi gì sang trình duyệt. Bật: chuột, cuộn, bàn phím của bạn đi vào trình duyệt.">
          <input type="checkbox" class="tdv-bat-dk" /> Điều khiển
        </label>
      </div>
      <div class="tdv-man">
        <img class="tdv-anh" alt="Hình trình duyệt của phòng" draggable="false" hidden />
        <textarea class="tdv-nhap-an" aria-label="Gõ vào trình duyệt" spellcheck="false" autocomplete="off" tabindex="-1"></textarea>
        <div class="tdv-cho" hidden>Đang chờ hình từ trình duyệt…</div>
        <div class="tdv-trong" hidden>
          <span class="tdv-trong-bieu-tuong">${ICON.globe}</span>
          <div class="tdv-trong-chu"></div>
          <p class="tdv-trong-ghi"></p>
          <button type="button" class="nut-chinh nho tdv-mo">Mở</button>
        </div>
      </div>
      <div class="tdv-chan">
        <p class="tdv-goi-y"></p>
        <div class="tdv-canh-bao" role="status" hidden>
          <span>AI đang dùng trình duyệt — thao tác của bạn có thể chen ngang</span>
          <button type="button" class="tdv-dung-ai">Dừng AI để tự làm</button>
        </div>
      </div>`;
    for (const ten of ["tdv-keo", "tdv-dau", "tdv-chon-phong", "tdv-cua-so-that", "tdv-cai-dat", "tdv-tat", "tdv-dong", "tdv-lui", "tdv-toi", "tdv-tai-lai", "tdv-url", "tdv-tab", "tdv-ai", "tdv-bat-dk", "tdv-dieu-khien", "tdv-canh-bao", "tdv-dung-ai", "tdv-man", "tdv-anh", "tdv-nhap-an", "tdv-cho", "tdv-trong", "tdv-trong-chu", "tdv-trong-ghi", "tdv-mo", "tdv-chan", "tdv-goi-y"]) {
      e[ten] = a.querySelector(`.${ten}`);
    }
    e.goc = a;
    a.style.width = `${caiDat().rong}px`;
    ganSuKienBang();
    ganNhap();
    return a;
  }

  function taoNutKhe() {
    const khe = document.getElementById("khe-trinh-duyet");
    if (!khe || khe.querySelector("#nut-trinh-duyet")) return;
    const b = el("button", "nut-trinh-duyet", `${ICON.globe}<span class="nut-trinh-duyet-chu">Trình duyệt của AI</span><span class="dem-trinh-duyet" hidden></span>`);
    b.id = "nut-trinh-duyet";
    b.type = "button";
    b.title = "Xem / điều khiển trình duyệt AI dùng trong phòng";
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => (td.mo ? dongBang() : moBang()));
    khe.appendChild(b);
    e.nutKhe = b;
  }

  // Nút "Xem" cạnh ô 🌐 của mỗi khung chat.
  function ganNutXem(view) {
    const lbl = view?.goc?.querySelector("input.bat-trinh-duyet")?.closest("label");
    if (!lbl || view.goc.querySelector(".nut-xem-trinh-duyet")) return;
    const b = el("button", "nut-xem-trinh-duyet", `${ICON.mat}<span>Xem</span>`);
    b.type = "button";
    b.title = "Xem trình duyệt của phòng ngay trong app";
    b.dataset.phong = view.phongId || "";
    b.addEventListener("click", () => moBang(view.phongId));
    lbl.after(b);
    veNutXem(b);
  }
  function veNutXem(b) {
    const p = PCA.phong(b.dataset.phong);
    b.hidden = !coBat(p);
    b.classList.toggle("tdv-dang-chay", !!p && td.chay.has(p.id));
  }
  const veMoiNutXem = () => document.querySelectorAll(".nut-xem-trinh-duyet").forEach(veNutXem);

  function veKhe() {
    const b = e.nutKhe;
    if (!b) return;
    b.setAttribute("aria-pressed", td.mo ? "true" : "false");
    const d = b.querySelector(".dem-trinh-duyet");
    d.hidden = !td.chay.size;
    d.textContent = String(td.chay.size);
    d.title = `${td.chay.size} trình duyệt đang mở`;
  }

  // ---------------------------------------------------------------- mở / đóng / đổi phòng
  function phongMacDinh() {
    const khung = PCA.khungDangChon?.()?.phongId;
    const p = PCA.phong(khung);
    if (coBat(p)) return p.id;
    const dangChay = PCA.duLieu.phong.find((x) => td.chay.has(x.id));
    if (dangChay) return dangChay.id;
    const bat = PCA.duLieu.phong.find(coBat);
    return bat?.id || khung || PCA.duLieu.phong[0]?.id || null;
  }

  function moBang(phongId) {
    if (!e.goc) return;
    const id = PCA.phong(phongId) ? phongId : phongMacDinh();
    td.mo = true;
    e.goc.hidden = false;
    td.phongKhung = PCA.khungDangChon?.()?.phongId || null;
    veKhe();
    clearInterval(henAi);
    henAi = setInterval(kiemAi, 500);
    doiPhong(id, { buoc: true });
  }

  function dongBang() {
    if (!td.mo) return;
    datDieuKhien(false);
    td.mo = false;
    e.goc.hidden = true;
    clearInterval(henAi);
    henAi = null;
    api.dong().catch(() => {});
    veKhe();
  }

  function doiPhong(phongId, { buoc = false } = {}) {
    if (!buoc && phongId === td.phongId) return;
    if (phongId !== td.phongId) datDieuKhien(false); // sang phòng khác: luôn về chỉ xem
    td.phongId = phongId;
    td.tabs = [];
    td.dangXem = null;
    td.theoAi = true;
    td.coHinh = false;
    td.lyDo = "";
    td.aiDung = false;
    td.aiThayLuc = 0;
    e["tdv-anh"].hidden = true;
    e["tdv-anh"].removeAttribute("src");
    veTatCa();
    baoXem();
  }

  // Báo tiến trình chính bảng đang xem phòng nào, cỡ khung hình (để chọn cỡ screencast).
  function baoXem() {
    if (!td.mo || !td.phongId) return;
    const r = e["tdv-man"].getBoundingClientRect();
    const phongId = td.phongId;
    api
      .mo({ phongId, rong: Math.round(r.width) || 520, cao: Math.round(r.height) || 600, tiLe: window.devicePixelRatio || 1 })
      .then((kq) => {
        if (!kq?.ok || phongId !== td.phongId) return;
        apTrangThai(kq);
        if (Array.isArray(kq.tabs) && kq.tabs.length && !td.tabs.length) {
          td.tabs = kq.tabs;
          td.dangXem = kq.dangXem;
          td.theoAi = kq.theoAi !== false;
          veTab();
        }
      })
      .catch(() => {});
  }

  function apTrangThai(s) {
    if (Array.isArray(s.dsChay)) td.chay = new Set(s.dsChay);
    if (Array.isArray(s.dsDangMo)) td.dangMo = new Set(s.dsDangMo);
  }

  // ---------------------------------------------------------------- vẽ
  function veTatCa() {
    if (!e.goc || PCA.cuaSo.an) return;
    veChonPhong();
    veTrong();
    veTab();
    veAi();
    veDieuKhien();
    veKhe();
  }

  function veChonPhong() {
    const s = e["tdv-chon-phong"];
    const ds = PCA.duLieu.phong.filter((p) => (p.loai || "chat") === "chat" && (coBat(p) || td.chay.has(p.id) || p.id === td.phongId));
    s.textContent = "";
    for (const p of ds) {
      const o = document.createElement("option");
      o.value = p.id;
      // Phòng khác đang mở trình duyệt: ghi chú trong danh sách (phòng đang xem thì bảng đã cho thấy).
      o.textContent = `${tenPhong(p)}${td.chay.has(p.id) && p.id !== td.phongId ? " · đang mở" : ""}`;
      s.appendChild(o);
    }
    s.value = td.phongId || "";
    s.title = `Trình duyệt · ${tenPhong(PCA.phong(td.phongId))} — đổi phòng`;
    e.goc.setAttribute("aria-label", `Trình duyệt · ${tenPhong(PCA.phong(td.phongId))}`);
  }

  function veTrong() {
    const p = PCA.phong(td.phongId);
    const chay = td.chay.has(td.phongId);
    const dangMo = td.dangMo.has(td.phongId);
    e["tdv-trong"].hidden = chay;
    e["tdv-cho"].hidden = !chay || td.coHinh;
    e["tdv-anh"].hidden = !chay || !td.coHinh;
    for (const k of ["tdv-lui", "tdv-toi", "tdv-tai-lai", "tdv-url", "tdv-tab", "tdv-cua-so-that", "tdv-tat", "tdv-bat-dk"]) e[k].disabled = !chay;
    if (chay) return;
    let chu = "Trình duyệt của phòng chưa mở";
    let ghi = td.lyDo || "AI tự mở trình duyệt ở lượt tới khi cần, hoặc bấm Mở để mở ngay.";
    let nut = true;
    if (!p) {
      chu = "Chưa chọn phòng";
      ghi = "Bật 🌐 Trình duyệt ở một phòng chat rồi mở lại bảng này.";
      nut = false;
    } else if (!coBat(p)) {
      chu = "Phòng này chưa bật 🌐 Trình duyệt";
      ghi = "Ở hàng công cụ của phòng: chọn mức quyền 👁 Chỉ đọc trở lên rồi tick 🌐 Trình duyệt.";
      nut = false;
    } else if (dangMo) {
      chu = "Đang mở trình duyệt…";
      ghi = "";
    }
    e["tdv-trong-chu"].textContent = chu;
    e["tdv-trong-ghi"].textContent = ghi;
    e["tdv-trong-ghi"].hidden = !ghi;
    e["tdv-mo"].hidden = !nut;
    e["tdv-mo"].disabled = dangMo;
  }

  function tenTab(t) {
    if (!t) return "";
    if (t.tieuDe && t.tieuDe !== t.url) return t.tieuDe;
    try {
      const u = new URL(t.url);
      return u.protocol === "about:" ? "Trang trống" : u.host + u.pathname.replace(/\/$/, "");
    } catch {
      return t.url || "Trang trống";
    }
  }

  function veTab() {
    const s = e["tdv-tab"];
    if (!s) return;
    const dangXem = td.tabs.find((t) => t.targetId === td.dangXem);
    s.textContent = "";
    const tuDong = document.createElement("option");
    tuDong.value = "";
    tuDong.textContent = td.theoAi && dangXem ? `Theo AI: ${tenTab(dangXem)}` : "Tự theo tab AI dùng";
    s.appendChild(tuDong);
    for (const t of td.tabs) {
      const o = document.createElement("option");
      o.value = t.targetId;
      o.textContent = tenTab(t);
      o.title = t.url;
      s.appendChild(o);
    }
    s.value = td.theoAi || !dangXem ? "" : dangXem.targetId;
    s.title = dangXem ? `${tenTab(dangXem)}\n${dangXem.url}` : "Tab đang xem";
    if (document.activeElement !== e["tdv-url"]) e["tdv-url"].value = dangXem?.url && dangXem.url !== "about:blank" ? dangXem.url : "";
  }

  // Dải cảnh báo và dòng gợi ý dùng chung một ô cao cố định ở chân bảng: hiện / ẩn không làm khung hình xê dịch (người
  // dùng đang định bấm vào hình thì hình không được nhảy).
  function veAi() {
    e["tdv-ai"].hidden = !td.aiDung;
    e["tdv-canh-bao"].hidden = !td.aiDung;
    e["tdv-goi-y"].hidden = td.aiDung;
  }

  function veDieuKhien() {
    e["tdv-bat-dk"].checked = td.dieuKhien;
    e.goc.classList.toggle("tdv-dang-dieu-khien", td.dieuKhien);
    const goiY = td.dieuKhien
      ? "Đang điều khiển: chuột, cuộn, phím của bạn đi vào trình duyệt. Chọn file, menu chuột phải… không hiện ở đây — dùng Mở cửa sổ thật."
      : "Chỉ xem — không gửi gì sang trình duyệt. Bật Điều khiển để tự bấm, gõ, cuộn.";
    e["tdv-goi-y"].textContent = goiY;
    e["tdv-goi-y"].title = goiY;
  }

  function datDieuKhien(bat) {
    bat = !!bat && td.chay.has(td.phongId);
    if (!bat) thaPhimDangGiu();
    td.dieuKhien = bat;
    if (!bat && document.activeElement === e["tdv-nhap-an"]) e["tdv-nhap-an"].blur();
    if (e.goc) veDieuKhien();
  }

  // "AI đang điều khiển": phòng đang có lượt chạy với một bước trình duyệt đang làm (giữ thêm 4 giây giữa hai bước liền
  // nhau cho khỏi nhấp nháy). Chỉ đọc trạng thái lượt của phòng (PCA.chay), không vẽ khi cửa sổ ẩn.
  function kiemAi() {
    if (!td.mo || PCA.cuaSo.an) return;
    const run = PCA.chay.get(td.phongId);
    const dang = !!run?.live?.buoc?.some((b) => b.trangThai === "dang" && LA_BUOC_TRINH_DUYET.test(b.ten || ""));
    const luc = Date.now();
    if (dang) td.aiThayLuc = luc;
    const hien = !!run?.dangBan && (dang || luc - td.aiThayLuc < 4000);
    if (hien !== td.aiDung) {
      td.aiDung = hien;
      veAi();
    }
    // Người dùng chọn khung khác (bấm vào khung, mở phòng ở thanh bên…): bảng theo phòng của khung nếu phòng đó bật 🌐.
    kiemKhung();
  }

  function kiemKhung() {
    const id = PCA.khungDangChon?.()?.phongId || null;
    if (id === td.phongKhung) return;
    td.phongKhung = id;
    if (td.mo && id && id !== td.phongId && coBat(PCA.phong(id))) doiPhong(id);
  }

  // ---------------------------------------------------------------- sự kiện của bảng
  function ganSuKienBang() {
    e["tdv-dong"].addEventListener("click", dongBang);
    e["tdv-chon-phong"].addEventListener("change", () => {
      td.phongKhung = PCA.khungDangChon?.()?.phongId || null;
      doiPhong(e["tdv-chon-phong"].value);
    });
    e["tdv-mo"].addEventListener("click", async () => {
      const phongId = td.phongId;
      e["tdv-mo"].disabled = true;
      td.lyDo = "";
      await PCA.luuNgay().catch(() => {});
      const kq = await api.moPhong({ phongId }).catch((er) => ({ ok: false, loi: er.message }));
      if (phongId !== td.phongId) return;
      if (kq?.ok) apTrangThai(kq);
      else td.lyDo = kq?.loi || "Không mở được trình duyệt.";
      veTatCa();
      baoXem();
    });
    e["tdv-tat"].addEventListener("click", () => {
      datDieuKhien(false);
      api.dongPhong({ phongId: td.phongId }).catch(() => {});
    });
    e["tdv-cua-so-that"].addEventListener("click", async () => {
      const kq = await api.cuaSoThat({ phongId: td.phongId }).catch((er) => ({ ok: false, loi: er.message }));
      if (!kq?.ok && kq?.loi) PCA.bao(kq.loi, "loi");
    });
    e["tdv-cai-dat"].addEventListener("click", moCaiDat);
    const dieuHuong = async (hanhDong, url) => {
      const kq = await api.dieuHuong({ phongId: td.phongId, hanhDong, url }).catch((er) => ({ ok: false, loi: er.message }));
      if (!kq?.ok && kq?.loi) PCA.bao(kq.loi, "loi");
      return kq;
    };
    e["tdv-lui"].addEventListener("click", () => dieuHuong("lui"));
    e["tdv-toi"].addEventListener("click", () => dieuHuong("toi"));
    e["tdv-tai-lai"].addEventListener("click", () => dieuHuong("tai-lai"));
    e["tdv-url"].addEventListener("keydown", async (ev) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        veTab();
        e["tdv-url"].blur();
        return;
      }
      if (ev.key !== "Enter" || ev.isComposing) return;
      ev.preventDefault();
      const url = chuanDiaChi(e["tdv-url"].value);
      if (!url) return;
      const kq = await dieuHuong("url", url);
      if (kq?.ok) e["tdv-url"].blur();
    });
    e["tdv-url"].addEventListener("focus", () => e["tdv-url"].select());
    e["tdv-url"].addEventListener("blur", () => setTimeout(veTab, 0));
    e["tdv-tab"].addEventListener("change", () => {
      const targetId = e["tdv-tab"].value;
      td.theoAi = !targetId;
      if (targetId) td.dangXem = targetId;
      api.chonTab({ phongId: td.phongId, targetId }).catch(() => {});
    });
    e["tdv-bat-dk"].addEventListener("change", () => datDieuKhien(e["tdv-bat-dk"].checked));
    e["tdv-dung-ai"].addEventListener("click", () => {
      PCA.dungPhong?.(td.phongId);
      datDieuKhien(true);
    });
    // Kéo mép trái đổi độ rộng (360–900 px, lưu vào caiDat.trinhDuyet.rong).
    e["tdv-keo"].addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      e["tdv-keo"].setPointerCapture(ev.pointerId);
      const x0 = ev.clientX;
      const w0 = e.goc.getBoundingClientRect().width;
      document.body.classList.add("dang-keo-tdv");
      const di = (m) => {
        e.goc.style.width = `${kep(Math.round(w0 + x0 - m.clientX), RONG[0], RONG[1])}px`;
      };
      const tha = () => {
        e["tdv-keo"].removeEventListener("pointermove", di);
        document.body.classList.remove("dang-keo-tdv");
        caiDat().rong = kep(Math.round(parseFloat(e.goc.style.width) || 520), RONG[0], RONG[1]);
        PCA.luu();
      };
      e["tdv-keo"].addEventListener("pointermove", di);
      e["tdv-keo"].addEventListener("pointerup", tha, { once: true });
      e["tdv-keo"].addEventListener("pointercancel", tha, { once: true });
    });
    e["tdv-keo"].addEventListener("dblclick", () => {
      caiDat().rong = 520;
      e.goc.style.width = "520px";
      PCA.luu();
    });
    // Khung hình đổi cỡ (kéo bảng, đổi cỡ cửa sổ): báo cỡ mới để tiến trình chính chọn lại cỡ screencast.
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => {
        clearTimeout(henKichThuoc);
        henKichThuoc = setTimeout(() => td.mo && !PCA.cuaSo.an && baoXem(), 250);
      }).observe(e["tdv-man"]);
    }
  }

  // Ô địa chỉ: gõ "example.com" / "localhost:3000" thì thêm giao thức; địa chỉ có giao thức khác (javascript:, file:…) gửi
  // nguyên để tiến trình chính từ chối.
  function chuanDiaChi(s) {
    const t = String(s || "").trim();
    if (!t) return "";
    if (/^https?:\/\//i.test(t) || t === "about:blank") return t;
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/|$)/i.test(t)) return `http://${t}`;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+\.[a-z]{2,}:\d{1,5}(\/|$)/i.test(t)) return t;
    if (/^[^\s/]+\.[^\s/]{2,}/.test(t)) return `https://${t}`;
    PCA.bao("Nhập địa chỉ web, ví dụ https://example.com", "loi");
    return "";
  }

  // ---------------------------------------------------------------- khung hình
  api.onKhung((k) => {
    if (!td.mo || !k || k.phongId !== td.phongId) return;
    // Cửa sổ ẩn / thu nhỏ: không ghi gì vào trang (tiến trình chính cũng đã ngừng chiếu).
    if (PCA.cuaSo.an) return;
    const anh = e["tdv-anh"];
    anh.src = k.src;
    td.soKhung++;
    if (!td.coHinh) {
      td.coHinh = true;
      veTrong();
    }
    const xong = () => api.daVe(k.phongId, k.frameId);
    anh.decode().then(xong, xong);
  });

  api.onTab((t) => {
    if (!t || t.phongId !== td.phongId) return;
    td.tabs = Array.isArray(t.tabs) ? t.tabs : [];
    td.dangXem = t.dangXem || null;
    td.theoAi = t.theoAi !== false;
    if (!PCA.cuaSo.an) veTab();
  });

  api.onTrangThai((s) => {
    if (!s) return;
    const truoc = td.chay.has(s.phongId);
    apTrangThai(s);
    if (s.phongId === td.phongId) {
      if (s.lyDo) td.lyDo = s.lyDo;
      if (!s.chay) {
        td.coHinh = false;
        td.tabs = [];
        td.dangXem = null;
        datDieuKhien(false);
      } else if (!truoc) {
        td.lyDo = "";
        baoXem();
      }
    }
    veMoiNutXem();
    if (td.mo) veTatCa();
    else veKhe();
  });

  // ---------------------------------------------------------------- giành quyền: chuột, cuộn, phím, chữ (Bước 21)
  const phimBo = (ev) => (ev.altKey ? 1 : 0) | (ev.ctrlKey ? 2 : 0) | (ev.metaKey ? 4 : 0) | (ev.shiftKey ? 8 : 0);
  const NUT = ["left", "middle", "right"];
  const dangGiu = new Map(); // phím đã gửi "xuống" mà chưa gửi "lên"

  // Mọi sự kiện đi qua đây: chế độ chỉ xem thì không gửi gì.
  function gui(su) {
    if (!td.dieuKhien || !td.phongId || !td.chay.has(td.phongId)) return false;
    api.nhap(td.phongId, su);
    return true;
  }

  // Vị trí con trỏ trong hộp nội dung THẬT của ảnh → 0–1. Ảnh dùng object-fit: contain và object-position: 50% 0 (giữa
  // theo chiều ngang, sát mép trên như một trình duyệt), nên phần thừa chỉ nằm hai bên hoặc phía dưới.
  function toaDo(ev) {
    const anh = e["tdv-anh"];
    const r = anh.getBoundingClientRect();
    const nw = anh.naturalWidth;
    const nh = anh.naturalHeight;
    if (!nw || !nh || !r.width || !r.height) return null;
    const tiLe = Math.min(r.width / nw, r.height / nh);
    const w = nw * tiLe;
    const h = nh * tiLe;
    const x = (ev.clientX - (r.left + (r.width - w) / 2)) / w;
    const y = (ev.clientY - r.top) / h;
    return { x, y, trong: x >= 0 && x <= 1 && y >= 0 && y <= 1, px: ev.clientX - r.left, py: ev.clientY - r.top };
  }

  function thaPhimDangGiu() {
    for (const [, su] of dangGiu) gui({ ...su, kieu: "len" });
    dangGiu.clear();
  }

  function ganNhap() {
    const anh = e["tdv-anh"];
    const nhapAn = e["tdv-nhap-an"];
    let lanBam = { luc: 0, x: 0, y: 0, so: 0 };
    let choDi = null;
    let henDi = null;
    let luiDi = 0;
    let cuon = null;
    let henCuon = null;

    const nhacBatDieuKhien = () => {
      const lb = e["tdv-dieu-khien"];
      lb.classList.add("tdv-luu-y");
      setTimeout(() => lb.classList.remove("tdv-luu-y"), 1600);
    };

    anh.addEventListener("pointerdown", (ev) => {
      if (!td.dieuKhien) {
        nhacBatDieuKhien();
        return;
      }
      const td0 = toaDo(ev);
      if (!td0?.trong) return;
      ev.preventDefault();
      anh.setPointerCapture?.(ev.pointerId);
      // Ô nhập ẩn đứng ở chỗ vừa bấm: khung chọn chữ của bộ gõ (Microsoft Telex…) hiện đúng chỗ.
      nhapAn.style.left = `${Math.round(td0.px)}px`;
      nhapAn.style.top = `${Math.round(td0.py)}px`;
      nhapAn.focus({ preventScroll: true });
      const luc = ev.timeStamp;
      const gan = luc - lanBam.luc < 450 && Math.abs(ev.clientX - lanBam.x) < 5 && Math.abs(ev.clientY - lanBam.y) < 5;
      lanBam = { luc, x: ev.clientX, y: ev.clientY, so: gan ? Math.min(3, lanBam.so + 1) : 1 };
      choDi = null;
      gui({ loai: "chuot", kieu: "nhan", x: td0.x, y: td0.y, nut: NUT[ev.button] || "left", nutGiu: ev.buttons, soLan: lanBam.so, phimBo: phimBo(ev) });
    });
    anh.addEventListener("pointerup", (ev) => {
      if (!td.dieuKhien) return;
      const td0 = toaDo(ev);
      if (!td0) return;
      if (choDi) guiDi();
      gui({ loai: "chuot", kieu: "tha", x: td0.x, y: td0.y, nut: NUT[ev.button] || "left", nutGiu: ev.buttons, soLan: lanBam.so, phimBo: phimBo(ev) });
    });
    // Di chuột: tối đa ~60 lần/giây (giữ lần cuối, không dùng requestAnimationFrame).
    const guiDi = () => {
      clearTimeout(henDi);
      henDi = null;
      if (!choDi) return;
      luiDi = performance.now();
      gui(choDi);
      choDi = null;
    };
    anh.addEventListener("pointermove", (ev) => {
      if (!td.dieuKhien) return;
      const td0 = toaDo(ev);
      if (!td0 || (!td0.trong && !ev.buttons)) return;
      choDi = { loai: "chuot", kieu: "di", x: td0.x, y: td0.y, nutGiu: ev.buttons, phimBo: phimBo(ev) };
      const cach = performance.now() - luiDi;
      if (cach >= 16) guiDi();
      else if (!henDi) henDi = setTimeout(guiDi, 16 - cach);
    });
    anh.addEventListener("contextmenu", (ev) => {
      if (td.dieuKhien) ev.preventDefault();
    });
    // Cuộn: gộp trong ~16 ms rồi gửi một lần.
    e["tdv-man"].addEventListener(
      "wheel",
      (ev) => {
        if (!td.dieuKhien) return;
        const td0 = toaDo(ev);
        if (!td0?.trong) return;
        ev.preventDefault();
        const heSo = ev.deltaMode === 1 ? 40 : ev.deltaMode === 2 ? 800 : 1;
        cuon = cuon && cuon.x === td0.x ? cuon : { loai: "cuon", x: td0.x, y: td0.y, dx: 0, dy: 0, phimBo: phimBo(ev) };
        cuon.dx += ev.deltaX * heSo;
        cuon.dy += ev.deltaY * heSo;
        if (!henCuon) {
          henCuon = setTimeout(() => {
            henCuon = null;
            const c = cuon;
            cuon = null;
            if (c) gui({ ...c, dx: kep(c.dx, -2000, 2000), dy: kep(c.dy, -2000, 2000) });
          }, 16);
        }
      },
      { passive: false },
    );

    // Bàn phím: phím không ra chữ và tổ hợp Ctrl / Alt đi thẳng (keydown); chữ đi qua ô nhập ẩn (insertText, hoặc lúc
    // bộ gõ ghép xong — compositionend) để Unikey / EVKey (xóa rồi chèn) và Microsoft Telex (ghép chữ) đều đúng.
    let dangGhep = false;
    nhapAn.addEventListener("keydown", (ev) => {
      if (!td.dieuKhien) return;
      if (ev.isComposing || ev.keyCode === 229 || PHIM_BO.includes(ev.key)) return;
      const altGr = ev.getModifierState?.("AltGraph");
      const toHop = !altGr && (ev.ctrlKey || ev.metaKey || ev.altKey);
      if (!PHIM_DAC_BIET.has(ev.key) && !toHop) return; // phím ra chữ: để ô nhập nhận rồi gửi ở "input"
      ev.preventDefault();
      ev.stopPropagation(); // phím tắt của app (Ctrl+W, Ctrl+B, Esc…) không chạy khi đang gõ vào trình duyệt
      const su = { loai: "phim", kieu: "xuong", key: ev.key, code: ev.code, maPhim: ev.keyCode, phimBo: phimBo(ev) };
      gui(su);
      dangGiu.set(ev.code || ev.key, su);
    });
    nhapAn.addEventListener("keyup", (ev) => {
      const k = ev.code || ev.key;
      if (!dangGiu.has(k)) return;
      const su = dangGiu.get(k);
      dangGiu.delete(k);
      ev.preventDefault();
      ev.stopPropagation();
      gui({ ...su, kieu: "len", phimBo: phimBo(ev) });
    });
    nhapAn.addEventListener("blur", thaPhimDangGiu);
    nhapAn.addEventListener("compositionstart", () => (dangGhep = true));
    nhapAn.addEventListener("compositionend", (ev) => {
      dangGhep = false;
      if (ev.data) guiChu(ev.data);
      nhapAn.value = "";
    });
    nhapAn.addEventListener("input", (ev) => {
      if (dangGhep || ev.isComposing) return;
      if (ev.inputType === "deleteContentBackward") {
        const su = { loai: "phim", key: "Backspace", code: "Backspace", maPhim: 8, phimBo: 0 };
        gui({ ...su, kieu: "xuong" });
        gui({ ...su, kieu: "len" });
      } else if (nhapAn.value) guiChu(nhapAn.value);
      nhapAn.value = "";
    });
    const guiChu = (chu) => {
      for (let i = 0; i < chu.length; i += 2000) gui({ loai: "chu", text: chu.slice(i, i + 2000) });
    };
  }

  // ---------------------------------------------------------------- Cài đặt → Trình duyệt
  const LUA_CHON = [
    ["edge", "Microsoft Edge (mặc định)"],
    ["chrome", "Google Chrome"],
    ["coccoc", "Cốc Cốc (thử nghiệm)"],
  ];
  function taoMucCaiDat() {
    const goc = el("div", "tdc");
    const c = caiDat();
    goc.innerHTML = `
      <p class="tdc-mo-ta">Phòng bật 🌐 Trình duyệt thì app mở một trình duyệt riêng cho phòng (hồ sơ riêng, giữ đăng nhập qua các lượt) để AI dùng. Bạn xem trực tiếp trong app và có thể giành quyền điều khiển bất cứ lúc nào.</p>
      <label class="tdc-truong"><span class="tdc-nhan">Loại trình duyệt</span>
        <select class="tdc-loai">${LUA_CHON.map(([v, ten]) => `<option value="${v}">${maHoa(ten)}</option>`).join("")}</select>
        <small class="tdc-ghi tdc-ghi-loai">Đổi loại có hiệu lực từ lần mở trình duyệt sau. Mỗi loại dùng hồ sơ (đăng nhập) riêng.</small>
      </label>
      <label class="tdc-hang"><input type="checkbox" class="tdc-an" /><span><b>Chỉ hiện trong app (ẩn cửa sổ)</b><small class="tdc-ghi">Trình duyệt chạy không có cửa sổ riêng. Một số trang và màn đăng nhập Google có thể chặn chế độ này. Có hiệu lực từ lần mở sau.</small></span></label>
      <label class="tdc-hang"><input type="checkbox" class="tdc-tu-dong" /><span><b>Tự đóng sau 15 phút rảnh</b><small class="tdc-ghi">Không có lượt AI nào và không ai xem bảng Trình duyệt trong 15 phút thì app đóng trình duyệt của phòng. Đăng nhập vẫn giữ trong hồ sơ.</small></span></label>
      <div class="tdc-an-toan" role="note">${ICON.khien}<span>Cổng điều khiển cục bộ không có mật khẩu — đừng đăng nhập tài khoản quan trọng trong trình duyệt của AI; nên dùng tài khoản phụ.</span></div>`;
    const chon = goc.querySelector(".tdc-loai");
    const an = goc.querySelector(".tdc-an");
    const tuDong = goc.querySelector(".tdc-tu-dong");
    chon.value = c.loai;
    an.checked = !!c.an;
    tuDong.checked = c.tuDong !== false;
    const luu = () => PCA.luuNgay().catch(() => PCA.bao("Không lưu được cài đặt trình duyệt.", "loi"));
    chon.addEventListener("change", () => {
      caiDat().loai = chon.value;
      luu();
    });
    an.addEventListener("change", () => {
      caiDat().an = an.checked;
      luu();
    });
    tuDong.addEventListener("change", () => {
      caiDat().tuDong = tuDong.checked;
      luu();
    });
    // Trình duyệt không có trên máy: mờ lựa chọn đó (vẫn giữ lựa chọn đang dùng để thấy được và đổi đi).
    api
      .kiemTra()
      .then((kq) => {
        for (const o of chon.options) {
          const co = kq?.coSan?.[o.value] !== false;
          o.disabled = !co && o.value !== chon.value;
          const goc0 = LUA_CHON.find(([v]) => v === o.value)?.[1] || o.value;
          o.textContent = co ? goc0 : `${goc0} — không tìm thấy trên máy`;
        }
      })
      .catch(() => {});
    return goc;
  }

  function moCaiDat() {
    if (typeof PCA.moCaiDat === "function") return PCA.moCaiDat("trinh-duyet");
    // Trang Cài đặt chung chưa có: mở riêng mục này trong một hộp thoại.
    PCA.moHop?.({ tieuDe: "Trình duyệt của AI", noiDung: taoMucCaiDat(), rong: 560 });
  }

  PCA.mucCaiDatThem.push({ id: "trinh-duyet", ten: "Trình duyệt", icon: "globe", thuTu: 60, tao: taoMucCaiDat });

  // ---------------------------------------------------------------- móc vòng đời
  PCA.khiKhoiDong.add(() => {
    const vung = document.getElementById("vung-lam-viec");
    if (vung && !document.getElementById("ngan-trinh-duyet")) vung.after(taoBang());
    taoNutKhe();
    api
      .kiemTra()
      .then((kq) => {
        apTrangThai({ dsChay: kq?.dsChay || [] });
        veMoiNutXem();
        veKhe();
      })
      .catch(() => {});
  });
  PCA.khiTaoKhung.add((view) => {
    ganNutXem(view);
    if (td.mo) kiemKhung();
  });
  PCA.khiDoiPhong.add((p, truong) => {
    if (!p) return;
    // Tắt 🌐 hoặc hạ về 💬 Chỉ trò chuyện: đóng trình duyệt của phòng ngay.
    if ((truong === "trinhDuyet" && !p.mayTinh?.trinhDuyet) || (truong === "quyen" && (p.quyen || "chat") === "chat")) {
      if (p.id === td.phongId) datDieuKhien(false);
      api.dongPhong({ phongId: p.id }).catch(() => {});
    }
    veMoiNutXem();
    if (td.mo) veTatCa();
  });
  PCA.khiXoaPhong.add((phongId) => {
    (api.xoaPhong || api.dongPhong)({ phongId }).catch(() => {});
    td.chay.delete(phongId);
    if (td.mo && td.phongId === phongId) setTimeout(() => td.mo && doiPhong(phongMacDinh()), 0);
  });
  PCA.khiHienLai.add(() => {
    if (!td.mo) return;
    veTatCa();
    kiemAi();
  });

  // Cho mô-đun khác (Agents, trang Cài đặt) và bộ thử: mở / đóng bảng, đọc trạng thái.
  PCA.trinhDuyetXem = {
    mo: moBang,
    dong: dongBang,
    trangThai: () => ({ mo: td.mo, phongId: td.phongId, soKhung: td.soKhung, dieuKhien: td.dieuKhien, aiDung: td.aiDung, chay: [...td.chay], tabs: td.tabs.length, dangXem: td.dangXem }),
  };
})();
