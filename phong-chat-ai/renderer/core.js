// Lõi giao diện: dữ liệu, lưu, chủ đề, phòng, bố cục chia khung, thanh bên, phân phối sự kiện.
(function () {
  const AI = {
    claude: { ten: "Claude", chu: "C", mau: "av-claude", moTa: "Anthropic — giỏi suy luận, viết, code" },
    gemini: { ten: "Gemini", chu: "G", mau: "av-gemini", moTa: "Google — rộng kiến thức, nhanh nhạy" },
    gpt: { ten: "GPT", chu: "AI", mau: "av-gpt", moTa: "OpenAI — đa năng, sáng tạo" },
    // AI thứ tư luôn đứng CUỐI (Claude giữ thẻ / nút đầu tiên).
    deepseek: { ten: "DeepSeek", chu: "DS", mau: "av-deepseek", moTa: "DeepSeek — rẻ, nhanh, dùng API key" },
  };
  const DS_AI = Object.keys(AI);
  const ENGINE_CHO_AI = { claude: ["claude"], gemini: ["agy", "gemini-cli"], gpt: ["codex"], deepseek: ["deepseek"] };
  // Model rẻ, nhanh điền sẵn cho máy giả lập của Mô phỏng khi chọn AI giả lập (AI không có trong bảng: để trống = mặc định).
  const MODEL_NHANH_GIA_LAP = { claude: "haiku", deepseek: "deepseek-flash" };
  const TOI_DA_KHUNG = 4;

  const $ = (s, goc = document) => goc.querySelector(s);
  const $$ = (s, goc = document) => [...goc.querySelectorAll(s)];
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  };
  const maHoa = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const maMoi = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const gio = (t) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const ngayGio = (t) => new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

  const PCA = {
    AI,
    DS_AI,
    ENGINE_CHO_AI,
    MODEL_NHANH_GIA_LAP,
    TOI_DA_KHUNG,
    $,
    $$,
    el,
    maHoa,
    maMoi,
    gio,
    ngayGio,
    duLieu: null,
    engine: {},
    trangThaiAi: {},
    khung: new Map(), // khungId -> view
    yeuCau: new Map(), // maYeuCau -> { onSuKien }
    chay: new Map(), // phongId -> trạng thái chạy (chat)
    lop: {}, // KhungChat, KhungMoPhong đăng ký ở file khác
  };
  window.PCA = PCA;

  // ---------------------------------------------------------------- avatar
  PCA.avatar = (id, them = "") => {
    if (id === "nguoi") {
      const ten = PCA.duLieu?.caiDat?.tenNguoiDung || "B";
      return `<div class="avatar av-nguoi ${them}">${maHoa(ten.trim()[0]?.toUpperCase() || "B")}</div>`;
    }
    if (!AI[id]) return `<div class="avatar av-he-thong ${them}">⚙</div>`;
    return `<div class="avatar ${AI[id].mau} ${them}">${AI[id].chu}</div>`;
  };

  // ---------------------------------------------------------------- lưu
  let henLuu = null;
  PCA.luu = () => {
    clearTimeout(henLuu);
    henLuu = setTimeout(() => window.api.luuDuLieu(PCA.duLieu), 250);
  };
  PCA.luuNgay = async () => {
    clearTimeout(henLuu);
    await window.api.luuDuLieu(PCA.duLieu);
  };

  // ---------------------------------------------------------------- giao diện
  // Mặc định, mẫu màu, chuẩn hóa và phép tính màu: renderer/giao-dien-chuan.js (dùng chung với tiến trình chính).
  const GD = window.giaoDienChuan;
  PCA.MAU_NHAN = GD.MAU_NHAN;
  PCA.NEN_TOI = GD.NEN_TOI;
  PCA.NEN_SANG = GD.NEN_SANG;
  PCA.doSangMau = GD.doSangMau;
  const HEX = GD.HEX;
  const heThongSang = window.matchMedia("(prefers-color-scheme: light)");
  PCA.chuDeHienTai = () => {
    const c = PCA.duLieu.caiDat.giaoDien?.chuDe;
    return c === "toi" || c === "sang" ? c : heThongSang.matches ? "sang" : "toi";
  };
  // Chỉ ghi inline những biến người dùng chọn (màu nhấn tính sẵn ra hex, nền tự chọn, cỡ chữ); mọi bề mặt khác CSS tự
  // dẫn xuất từ var(--nen) — biến inline thắng luật :root nên không ghi thêm biến nền nào khác.
  PCA.apDungGiaoDien = () => {
    const g = PCA.duLieu.caiDat.giaoDien || {};
    const r = document.documentElement;
    if (g.chuDe === "toi" || g.chuDe === "sang") r.dataset.chuDe = g.chuDe;
    else delete r.dataset.chuDe;
    const m = GD.bangMauNhan(g);
    for (const [k, v] of [
      ["--nhan", m.nhan],
      ["--nhan-2", m.nhan2],
      ["--nguoi-a", m.nguoiA],
      ["--nguoi-b", m.nguoiB],
      ["--nhan-chu", m.nhanChu],
    ])
      r.style.setProperty(k, v);
    const sang = PCA.chuDeHienTai() === "sang";
    const nen = (sang ? g.nenSang : g.nenToi) || "";
    if (HEX.test(nen) && nen.toLowerCase() !== (sang ? GD.NEN_SANG : GD.NEN_TOI)[0][0]) r.style.setProperty("--nen", nen);
    else r.style.removeProperty("--nen");
    for (const k of ["--nen-2", "--nen-3"]) r.style.removeProperty(k);
    window.api.datChuDe?.({ chuDe: g.chuDe, nen: HEX.test(nen) ? nen : undefined, kinh: g.chatLieu === "kinh" })?.catch?.(() => {});
    r.style.setProperty("--co-chu", `${Math.min(19, Math.max(12, Number(g.coChu) || 15))}px`);
    r.dataset.matDo = g.matDo === "gon" ? "gon" : "thoang";
    r.dataset.kieuTin = g.kieuTin === "phang" ? "phang" : "bong-bong";
    r.dataset.chatLieu = g.chatLieu === "kinh" ? "kinh" : "dac";
    r.dataset.kinhTo = g.kinhTo === "mau" ? "mau" : "trong";
    r.dataset.phongTin = g.phongTinAi === "khong-chan" ? "khong-chan" : "co-chan";
    document.body.classList.toggle("an-thanh-ben", g.thanhBen === false);
    PCA.capNhatKinh?.();
  };
  // Chất liệu Kính tự tắt (html[data-kinh="tat"]): tiến trình chính báo { gpu, pin, giamTrongSuot, tuongPhan }.
  PCA.hieuUng = { gpu: true, pin: false, giamTrongSuot: false, tuongPhan: false };
  // Trả { ly, theoWindows }: theoWindows = do cài đặt của Windows (giảm trong suốt / tương phản cao) — CSS luôn tôn trọng,
  // ô "Tự tắt kính" không bỏ qua được; còn lại (không GPU, chạy pin) thì ô đó quyết định.
  PCA.lyDoTatKinh = () => {
    const g = PCA.duLieu?.caiDat?.giaoDien || {};
    if (g.chatLieu !== "kinh") return { ly: "" };
    const h = PCA.hieuUng;
    if (h.giamTrongSuot) return { ly: "Windows đang tắt hiệu ứng trong suốt", theoWindows: true };
    if (h.tuongPhan) return { ly: "Windows đang dùng chủ đề tương phản cao", theoWindows: true };
    if (g.kinhTuTat === false) return { ly: "" };
    if (!h.gpu) return { ly: "máy đang không tăng tốc đồ họa (GPU)" };
    if (h.pin) return { ly: "máy đang chạy pin" };
    return { ly: "" };
  };
  // goc: phần tử (vd. mục Giao diện vừa dựng, chưa gắn vào trang) có dòng .gd-ly-do-kinh cần điền.
  PCA.capNhatKinh = (goc) => {
    const { ly, theoWindows } = PCA.lyDoTatKinh();
    const r = document.documentElement;
    if (ly) r.dataset.kinh = "tat";
    else delete r.dataset.kinh;
    const ds = new Set([...(document.querySelectorAll?.(".gd-ly-do-kinh") || []), ...(goc?.querySelectorAll?.(".gd-ly-do-kinh") || [])]);
    for (const o of ds) {
      o.hidden = !ly;
      o.textContent = !ly
        ? ""
        : theoWindows
          ? `Kính đang tắt vì ${ly} (Cài đặt Windows → Trợ năng). Bật lại hiệu ứng trong suốt / tắt tương phản cao để dùng kính.`
          : `Kính đang tạm tắt vì ${ly}. Bỏ ô "Tự tắt kính" nếu vẫn muốn dùng.`;
    }
  };
  window.api?.onHieuUng?.((h) => {
    PCA.hieuUng = { ...PCA.hieuUng, ...(h || {}) };
    PCA.capNhatKinh();
  });
  // "Theo Windows": Windows đổi sáng/tối thì đổi luôn màu nền đã chọn cho chủ đề tương ứng.
  heThongSang.addEventListener("change", () => PCA.duLieu && PCA.apDungGiaoDien());

  // ---------------------------------------------------------------- phòng
  PCA.phong = (id) => PCA.duLieu.phong.find((p) => p.id === id);
  PCA.aiDangBat = () => DS_AI.filter((id) => PCA.duLieu.caiDat.ai[id]?.batDau);
  PCA.aiTrongPhong = (p) => {
    if (!p) return [];
    if (p.rieng) return PCA.duLieu.caiDat.ai[p.rieng]?.batDau ? [p.rieng] : [];
    return PCA.aiDangBat().filter((id) => p.thanhVien?.[id] !== false);
  };

  PCA.taoPhongChat = ({ rieng = null, moO = null } = {}) => {
    const p = {
      id: maMoi(),
      loai: "chat",
      ten: rieng ? `Chat riêng với ${AI[rieng].ten}` : "Phòng chat mới",
      taoLuc: Date.now(),
      thanhVien: {},
      tinNhan: [],
      thuMuc: null,
      thuMucThem: [],
      quyen: "chat",
      mayTinh: { trinhDuyet: false, manHinh: false },
      phien: {},
    };
    if (rieng) {
      p.rieng = rieng;
      if (!PCA.duLieu.caiDat.ai[rieng].batDau) {
        PCA.duLieu.caiDat.ai[rieng].batDau = true;
      }
    }
    PCA.duLieu.phong.unshift(p);
    PCA.luu();
    PCA.moPhong(p.id, moO || {});
    return p;
  };

  PCA.taoPhongMoPhong = ({ ten, tomTat }) => {
    const p = { id: maMoi(), loai: "mo-phong", ten: ten || tomTat?.ten || "Mô phỏng", taoLuc: Date.now(), tomTat: tomTat || null };
    PCA.duLieu.phong.unshift(p);
    PCA.luu();
    return p;
  };

  PCA.xoaPhong = async (id) => {
    const p = PCA.phong(id);
    if (!p) return;
    const dangChay = PCA.chay.get(id)?.dangBan;
    const coTrinhDuyet = p.loai !== "mo-phong" ? " Trình duyệt của AI trong phòng (nếu có) cũng bị xóa, kể cả các trang đã đăng nhập." : "";
    if (!confirm(`Xóa "${p.ten}"?${dangChay ? " AI đang làm việc trong phòng này sẽ bị dừng." : ""}${coTrinhDuyet}`)) return;
    if (dangChay) PCA.dungPhong?.(id);
    if (p.loai === "mo-phong") PCA.xoaDemMoPhong?.(id);
    if (p.loai === "mo-phong") await window.api.moPhong.xoa(id);
    PCA.duLieu.phong = PCA.duLieu.phong.filter((x) => x.id !== id);
    PCA.goiMoc(PCA.khiXoaPhong, id);
    for (const k of PCA.bocCuc.khung) if (k.phongId === id) k.phongId = null;
    if (!PCA.duLieu.phong.length) PCA.taoPhongChat();
    for (const k of PCA.bocCuc.khung) if (!k.phongId) k.phongId = PCA.duLieu.phong[0]?.id;
    PCA.luu();
    PCA.veBocCuc();
    PCA.veThanhBen();
  };

  // ---------------------------------------------------------------- bố cục chia khung
  PCA.bocCuc = { khung: [], chon: null };

  function khungMoi(phongId) {
    return { id: maMoi(), phongId, rong: 1 };
  }

  PCA.khungDangChon = () => PCA.bocCuc.khung.find((k) => k.id === PCA.bocCuc.chon) || PCA.bocCuc.khung[0];

  PCA.chonKhung = (khungId) => {
    if (PCA.bocCuc.chon === khungId) return;
    PCA.bocCuc.chon = khungId;
    for (const [id, v] of PCA.khung) v.goc.classList.toggle("dang-chon", id === khungId);
    PCA.veThanhBen();
  };

  // Mở phòng: vào khung đang chọn, hoặc tách khung mới bên trái/phải một khung.
  PCA.moPhong = (phongId, { khungId = null, tach = null } = {}) => {
    const bc = PCA.bocCuc;
    if (!bc.khung.length) bc.khung.push(khungMoi(phongId));
    const goc = bc.khung.find((k) => k.id === khungId) || PCA.khungDangChon();
    if (tach && bc.khung.length < TOI_DA_KHUNG) {
      const moi = khungMoi(phongId);
      const i = bc.khung.indexOf(goc);
      const nua = (goc.rong || 1) / 2;
      goc.rong = nua;
      moi.rong = nua;
      bc.khung.splice(tach === "trai" ? i : i + 1, 0, moi);
      bc.chon = moi.id;
    } else {
      goc.phongId = phongId;
      bc.chon = goc.id;
    }
    PCA.duLieu.bocCuc = bc;
    PCA.luu();
    PCA.veBocCuc();
    PCA.veThanhBen();
  };

  PCA.dongKhung = (khungId) => {
    const bc = PCA.bocCuc;
    if (bc.khung.length <= 1) return;
    const i = bc.khung.findIndex((k) => k.id === khungId);
    if (i < 0) return;
    const [bo] = bc.khung.splice(i, 1);
    const ke = bc.khung[Math.max(0, i - 1)];
    ke.rong = (ke.rong || 1) + (bo.rong || 1);
    if (bc.chon === khungId) bc.chon = ke.id;
    PCA.luu();
    PCA.veBocCuc();
    PCA.veThanhBen();
  };

  PCA.datSoKhung = (n) => {
    const bc = PCA.bocCuc;
    n = Math.max(1, Math.min(TOI_DA_KHUNG, n));
    const dangMo = new Set(bc.khung.map((k) => k.phongId));
    while (bc.khung.length > n) bc.khung.pop();
    while (bc.khung.length < n) {
      const p = PCA.duLieu.phong.find((x) => !dangMo.has(x.id)) || PCA.duLieu.phong[0];
      dangMo.add(p?.id);
      bc.khung.push(khungMoi(p?.id));
    }
    for (const k of bc.khung) k.rong = 1;
    if (!bc.khung.some((k) => k.id === bc.chon)) bc.chon = bc.khung[0].id;
    PCA.luu();
    PCA.veBocCuc();
    PCA.veThanhBen();
  };

  // Dựng lại vùng làm việc: giữ lại view của khung cũ nếu vẫn cùng phòng.
  PCA.veBocCuc = () => {
    const vung = $("#vung-lam-viec");
    const bc = PCA.bocCuc;
    const conLai = new Set(bc.khung.map((k) => k.id));
    for (const [id, v] of PCA.khung) {
      const k = bc.khung.find((x) => x.id === id);
      if (!conLai.has(id) || !k || v.phongId !== k.phongId) {
        v.huy?.();
        PCA.khung.delete(id);
      }
    }
    // Gỡ khung ra khỏi trang rồi gắn lại làm trình duyệt đưa vị trí cuộn về 0 (bấm lại phòng đang mở, tách / đóng khung
    // là luồng tin nhảy lên tận đầu). Nhớ trước khi gỡ: đang ở cuối thì giữ ở cuối, đang đọc giữa chừng thì giữ chỗ đó.
    const viTriCuon = new Map();
    for (const [id, v] of PCA.khung) {
      const l = v.e?.["luong-tin"];
      if (l?.isConnected) viTriCuon.set(id, { tren: l.scrollTop, cuoi: l.scrollHeight - l.scrollTop - l.clientHeight < 80 });
    }
    vung.textContent = "";
    bc.khung.forEach((k, i) => {
      if (i > 0) vung.appendChild(taoThanhChia(i));
      let v = PCA.khung.get(k.id);
      if (!v) {
        const p = PCA.phong(k.phongId) || PCA.duLieu.phong[0];
        k.phongId = p?.id;
        const Lop = p?.loai === "mo-phong" ? PCA.lop.KhungMoPhong : PCA.lop.KhungChat;
        v = new Lop(k.id, p?.id);
        PCA.khung.set(k.id, v);
      }
      v.goc.style.flex = `${k.rong || 1} 1 0`;
      v.goc.classList.toggle("dang-chon", k.id === bc.chon);
      v.goc.classList.toggle("nhieu-khung", bc.khung.length > 1);
      vung.appendChild(v.goc);
      const cuon = viTriCuon.get(k.id);
      const l = v.e?.["luong-tin"];
      if (cuon && l) {
        l.scrollTop = cuon.cuoi ? l.scrollHeight : cuon.tren;
        v.nutCuon?.capNhat();
      }
      v.veDau?.(); // nút ✕ / ⧉ phụ thuộc số khung
    });
    vung.dataset.soKhung = String(bc.khung.length);
    giuKhungCuoiTrongMan(vung);
  };

  // Vùng làm việc tràn ngang (nhiều khung, cửa sổ hẹp — mỗi khung rộng tối thiểu 340px): đưa khung cuối vào trọn màn hình
  // (cuộn hết sang phải). Khung cuối mới là khung nằm dưới nút ─ □ ✕ của Windows và chừa chỗ cho chúng; để nó khuất một
  // phần thì nút Chia đôi / Đóng khung của nó nằm ngay dưới nút cửa sổ (bấm nhầm thu nhỏ / đóng cửa sổ).
  let daTheoDoiTran = false;
  function giuKhungCuoiTrongMan(vung) {
    if (vung.scrollWidth > vung.clientWidth + 1) vung.scrollLeft = vung.scrollWidth;
    if (daTheoDoiTran) return;
    daTheoDoiTran = true;
    if (typeof ResizeObserver === "function") new ResizeObserver(() => vung.scrollWidth > vung.clientWidth + 1 && (vung.scrollLeft = vung.scrollWidth)).observe(vung);
  }

  function taoThanhChia(i) {
    const t = el("div", "thanh-chia");
    t.title = "Kéo để đổi độ rộng";
    t.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      t.setPointerCapture(e.pointerId);
      const bc = PCA.bocCuc;
      const trai = bc.khung[i - 1];
      const phai = bc.khung[i];
      const vt = PCA.khung.get(trai.id).goc;
      const vp = PCA.khung.get(phai.id).goc;
      const tongPx = vt.getBoundingClientRect().width + vp.getBoundingClientRect().width;
      const tongRong = (trai.rong || 1) + (phai.rong || 1);
      const x0 = e.clientX;
      const w0 = vt.getBoundingClientRect().width;
      document.body.classList.add("dang-keo-chia");
      const di = (ev) => {
        const w = Math.max(300, Math.min(tongPx - 300, w0 + ev.clientX - x0));
        trai.rong = (tongRong * w) / tongPx;
        phai.rong = tongRong - trai.rong;
        vt.style.flex = `${trai.rong} 1 0`;
        vp.style.flex = `${phai.rong} 1 0`;
      };
      const tha = () => {
        t.removeEventListener("pointermove", di);
        document.body.classList.remove("dang-keo-chia");
        PCA.luu();
      };
      t.addEventListener("pointermove", di);
      t.addEventListener("pointerup", tha, { once: true });
      t.addEventListener("pointercancel", tha, { once: true });
    });
    t.addEventListener("dblclick", () => {
      PCA.bocCuc.khung[i - 1].rong = 1;
      PCA.bocCuc.khung[i].rong = 1;
      PCA.veBocCuc();
      PCA.luu();
    });
    return t;
  }

  // Thả một phòng (kéo từ thanh bên) lên khung: trái/phải = tách, giữa = thay.
  PCA.ganKeoTha = (view) => {
    const goc = view.goc;
    let lop = null;
    const vungTha = (e) => {
      const r = goc.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (PCA.bocCuc.khung.length >= TOI_DA_KHUNG) return "giua";
      return x < 0.28 ? "trai" : x > 0.72 ? "phai" : "giua";
    };
    goc.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("text/x-phong")) return;
      e.preventDefault();
      if (!lop) {
        lop = el("div", "lop-tha");
        goc.appendChild(lop);
      }
      lop.dataset.vung = vungTha(e);
    });
    goc.addEventListener("dragleave", (e) => {
      if (lop && !goc.contains(e.relatedTarget)) {
        lop.remove();
        lop = null;
      }
    });
    goc.addEventListener("drop", (e) => {
      const phongId = e.dataTransfer.getData("text/x-phong");
      if (lop) {
        lop.remove();
        lop = null;
      }
      if (!phongId) return;
      e.preventDefault();
      const v = vungTha(e);
      PCA.moPhong(phongId, { khungId: view.khungId, tach: v === "giua" ? null : v });
    });
  };

  PCA.capNhatPhong = (phongId, loai) => {
    for (const v of PCA.khung.values()) if (v.phongId === phongId) v.capNhat?.(loai);
    if (loai !== "live") PCA.veThanhBen();
  };

  // ---------------------------------------------------------------- thanh bên
  let tuKhoa = "";
  PCA.veThanhBen = () => {
    const ds = $("#ds-phong");
    if (!ds) return;
    ds.textContent = "";
    const dangMo = new Map(PCA.bocCuc.khung.map((k, i) => [k.phongId, i + 1]));
    const chon = PCA.khungDangChon()?.phongId;
    const loc = tuKhoa.trim().toLowerCase();
    for (const p of PCA.duLieu.phong) {
      if (loc && !p.ten.toLowerCase().includes(loc)) continue;
      const nut = el("button", `muc-phong${p.id === chon ? " dang-mo" : ""}${dangMo.has(p.id) ? " trong-khung" : ""}`);
      nut.type = "button";
      nut.draggable = true;
      let xem = "Chưa có tin nhắn";
      let bieuTuong = PCA.icon("message-circle", 16);
      let cham = "";
      if (p.loai === "mo-phong") {
        bieuTuong = PCA.icon("flask-conical", 16);
        xem = p.tomTat?.nhanVat?.map((n) => n.ten).join(" · ") || "Mô phỏng";
        const tt = PCA.trangThaiMoPhong?.get(p.id);
        if (tt?.dangChay && !tt.tamDung) cham = '<i class="cham-chay"></i>';
      } else {
        if (p.rieng) bieuTuong = PCA.avatar(p.rieng, "nho");
        const cuoi = p.tinNhan.at(-1);
        if (cuoi) xem = `${cuoi.tu === "nguoi" ? "Bạn" : AI[cuoi.tu]?.ten ?? ""}: ${cuoi.text}`;
        cham = DS_AI.filter((id) => p.tinNhan.some((t) => t.tu === id))
          .map((id) => `<i style="background:var(--${id})"></i>`)
          .join("");
        if (PCA.chay.get(p.id)?.dangBan) cham = '<i class="cham-chay"></i>';
      }
      // Một dòng như danh sách hội thoại của Claude: tin cuối chỉ hiện khi rê chuột (title), không nằm trong DOM.
      nut.title = `${p.ten}\n${String(xem).slice(0, 160)}`;
      nut.innerHTML = `<span class="muc-phong-bt">${bieuTuong}</span><div class="muc-phong-chu"><div class="muc-phong-ten">${maHoa(p.ten)}</div></div><span class="cham-nho">${cham}</span>${
        dangMo.has(p.id) && PCA.bocCuc.khung.length > 1 ? `<span class="so-khung">${dangMo.get(p.id)}</span>` : ""
      }<span class="muc-phong-tach" title="Mở ở khung mới bên phải">${PCA.icon("square-split-horizontal", 15)}</span><span class="muc-phong-xoa" title="Xóa">${PCA.icon("trash-2", 15)}</span>`;
      nut.addEventListener("click", (e) => {
        if (e.target.closest(".muc-phong-xoa")) return PCA.xoaPhong(p.id);
        if (e.target.closest(".muc-phong-tach")) return PCA.moPhong(p.id, { tach: "phai" });
        PCA.moPhong(p.id);
      });
      nut.addEventListener("auxclick", (e) => {
        if (e.button === 1) PCA.moPhong(p.id, { tach: "phai" });
      });
      nut.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/x-phong", p.id);
        e.dataTransfer.effectAllowed = "move";
        document.body.classList.add("dang-keo-phong");
      });
      nut.addEventListener("dragend", () => document.body.classList.remove("dang-keo-phong"));
      ds.appendChild(nut);
    }
  };
  PCA.datTuKhoa = (t) => {
    tuKhoa = t;
    PCA.veThanhBen();
  };

  // ---------------------------------------------------------------- trạng thái AI (kết nối)
  // Kết quả của lần kiểm tra cũ về SAU lần mới (lệnh cũ chạy chậm / treo tới 20 giây, người dùng vừa chọn file khác)
  // không được đè lên trạng thái mới.
  const lanKiemTraAi = {};
  PCA.kiemTraAi = async (id) => {
    const lan = (lanKiemTraAi[id] = (lanKiemTraAi[id] || 0) + 1);
    const kq = await window.api.kiemTra(id);
    if (lan === lanKiemTraAi[id]) {
      PCA.trangThaiAi[id] = kq;
      PCA.capNhatChamTong();
    }
    return kq;
  };
  PCA.capNhatChamTong = () => {
    const bat = PCA.aiDangBat();
    // AI chạy bằng API key (DeepSeek, hoặc chọn "API key") đã có key: trò chuyện được dù chưa cài app chính chủ.
    const coApi = (id) => {
      const cd = PCA.duLieu.caiDat.ai[id] || {};
      const e = PCA.engine[cd.engine];
      return (e?.chiApi || cd.ketNoi === "api") && !!PCA.coKhoa?.[e?.ncc];
    };
    const tot = bat.some((id) => PCA.trangThaiAi[id]?.daCai || coApi(id));
    const c = $("#cham-tong");
    if (c) c.className = `cham-trang-thai ${tot ? "tot" : bat.length ? "loi" : ""}`;
  };

  // Cách kết nối (Ultraconnector): "API" = trả theo lượng dùng bằng API key; "API→gói" = API trước, hết tiền dùng gói tháng.
  PCA.nhanKetNoi = (id) => {
    const cd = PCA.duLieu.caiDat.ai[id] || {};
    if (PCA.engine[cd.engine]?.chiApi) return "";
    return cd.ketNoi === "api" ? "API" : cd.ketNoi === "tu-dong" ? "API→gói" : "";
  };
  // Nhãn ngắn của chip AI / tin đang trả lời: tóm tắt kiểu app chính chủ (chon-model.js, vd. "Opus 5.5 Cao hơn ·
  // Ultracode", "6.3 Astra Ultra") + cách kết nối. phong: phòng 💬 Chỉ trò chuyện không ghi Ultracode (không chạy ở đó).
  PCA.nhanModel = (id, phong) => {
    const cd = PCA.duLieu.caiDat.ai[id] || {};
    const tomTat = PCA.chonModel?.tomTat(id, cd, PCA.engine[cd.engine] || {}, { phong }) || "";
    return [tomTat, PCA.nhanKetNoi(id)].filter(Boolean).join(" · ");
  };

  // ---------------------------------------------------------------- nút cuộn xuống cuối
  // Nút "↓" nổi ngay trên ô soạn tin (đặt trong vungSoan nên tự theo chiều cao ô soạn): chỉ hiện khi đã cuộn lên xa khỏi
  // cuối luồng tin; bấm là xuống tin mới nhất. Kèm số tin mới đến trong lúc đang đọc phía trên, hoặc chấm nhấp nháy khi
  // AI đang trả lời. capNhat({ them, traLoi, datLai }) gọi sau mỗi lần vẽ luồng tin (nội dung dài ra không sinh sự kiện
  // scroll nên phải tự báo).
  PCA.taoNutCuonCuoi = (luong, vungSoan, { nguong = 240 } = {}) => {
    const nut = document.createElement("button");
    nut.type = "button";
    nut.className = "nut-cuon-cuoi";
    nut.hidden = true;
    nut.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg><span class="dem-tin-moi" hidden></span>';
    vungSoan.appendChild(nut);
    const dem = nut.querySelector(".dem-tin-moi");
    let soMoi = 0;
    let dangTraLoi = false;
    let henVe = 0;
    const xa = () => luong.scrollHeight - luong.scrollTop - luong.clientHeight > nguong;
    const ve = () => {
      henVe = 0;
      const hien = luong.isConnected && xa();
      if (!hien) soMoi = 0; // đã ở cuối: tin mới đều thấy rồi
      nut.hidden = !hien;
      const coDem = hien && (soMoi > 0 || dangTraLoi);
      dem.hidden = !coDem;
      dem.classList.toggle("cho", coDem && !soMoi);
      dem.textContent = soMoi ? (soMoi > 99 ? "99+" : String(soMoi)) : "";
      const nhan = soMoi ? `${soMoi} tin mới — xuống tin mới nhất` : dangTraLoi ? "AI đang trả lời — xuống tin mới nhất" : "Xuống tin mới nhất";
      nut.title = nhan;
      nut.setAttribute("aria-label", nhan);
    };
    const henLai = () => {
      if (!henVe) henVe = requestAnimationFrame(ve);
    };
    luong.addEventListener("scroll", henLai, { passive: true });
    // Khung đổi kích thước (kéo cửa sổ, chia khung, ô soạn cao lên) cũng đổi khoảng cách tới cuối.
    if (typeof ResizeObserver === "function") new ResizeObserver(henLai).observe(luong);
    nut.addEventListener("click", () => {
      soMoi = 0;
      nut.hidden = true;
      const giamChuyenDong = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      luong.scrollTo({ top: luong.scrollHeight, behavior: giamChuyenDong ? "auto" : "smooth" });
    });
    return {
      nut,
      capNhat({ them = 0, traLoi, datLai = false } = {}) {
        if (datLai) soMoi = 0;
        if (them > 0) soMoi += them;
        if (traLoi !== undefined) dangTraLoi = !!traLoi;
        henLai();
      },
    };
  };

  // ---------------------------------------------------------------- sự kiện từ tiến trình chính
  PCA.ganSuKien = () => {
    window.api.onSuKienAi((ev) => {
      const r = PCA.yeuCau.get(ev.maYeuCau);
      if (r) r.onSuKien(ev);
    });
  };

  // ---------------------------------------------------------------- chạy ngầm (khay hệ thống)
  // Cửa sổ không bị hãm khi ẩn (backgroundThrottling tắt) nên document.hidden luôn false: trạng thái ẩn / được chọn
  // lấy từ tiến trình chính.
  PCA.cuaSo = { an: false, focus: true };
  // ---------------------------------------------------------------- móc cho mô-đun tính năng (agents, trình duyệt, nhạc)
  // Mô-đun nạp sau core.js tự đăng ký vào đây; core/phong-chat/app chỉ gọi các móc, không biết mô-đun nào tồn tại.
  PCA.khiKhoiDong = new Set(); // () — giao diện dựng xong lần đầu (app.js)
  PCA.khiTaoKhung = new Set(); // (view) — vừa tạo một khung phòng chat (KhungChat)
  PCA.khiXoaPhong = new Set(); // (phongId) — phòng vừa bị xóa
  PCA.khiDoiPhong = new Set(); // (phong, truong) — đổi mức quyền / 🌐 / 🖥 ở hàng công cụ: truong = "quyen" | "trinhDuyet" | "manHinh"
  // Mục thêm cho trang Cài đặt: { id, ten, icon, thuTu, tao: () => HTMLElement }.
  PCA.mucCaiDatThem = [];
  PCA.goiMoc = (tap, ...thamSo) => {
    for (const f of tap) {
      try {
        f(...thamSo);
      } catch (e) {
        console.error(e);
      }
    }
  };
  PCA.khongXemApp = () => document.hidden || PCA.cuaSo.an || !PCA.cuaSo.focus;
  // Cửa sổ ẩn ở khay / thu nhỏ: không ai nhìn mà Chromium vẫn vẽ đủ 60 khung/giây (backgroundThrottling tắt) — dừng hiệu
  // ứng CSS lặp (lớp "cua-so-an" trên <html>) và bỏ qua phần vẽ trực tiếp; dữ liệu vẫn nhận đủ. Hiện lại thì các phần
  // đã bỏ qua tự vẽ bù (đăng ký ở đây).
  PCA.khiHienLai = new Set();
  PCA.khiAnCuaSo = new Set(); // () — cửa sổ vừa bị ẩn (khay / thu nhỏ): vd. hủy thu âm đang chạy
  PCA.ngheChayNgam = new Set(); // hộp thoại đang mở muốn biết khi cài đặt chạy ngầm đổi (vd. tick ở khay)
  // Báo tiến trình chính số phòng chat đang chạy: giữa hai lượt (giao diện lưu rồi mới gọi AI kế) tiến trình chính không
  // thấy lượt nào đang chạy, nhưng phòng vẫn đang làm — bấm ✕ / Thoát hẳn lúc đó vẫn phải hỏi.
  PCA.baoPhongChay = () => window.api.chayNgam?.baoPhongChay?.(PCA.chay.size);
  // Mở phòng từ thông báo: phòng đang ở một khung thì chọn khung đó, chưa thì mở vào khung đang chọn.
  PCA.moPhongTuThongBao = (phongId) => {
    if (!phongId || !PCA.phong(phongId)) return;
    const k = PCA.bocCuc.khung.find((x) => x.phongId === phongId);
    if (k) PCA.chonKhung(k.id);
    else PCA.moPhong(phongId);
  };
  PCA.ganChayNgam = () => {
    const cn = window.api.chayNgam;
    if (!cn) return;
    const datCuaSo = (s) => {
      const anTruoc = PCA.cuaSo.an;
      PCA.cuaSo = { an: !!s?.an, focus: s?.focus !== false };
      document.documentElement.classList.toggle("cua-so-an", PCA.cuaSo.an);
      if (anTruoc && !PCA.cuaSo.an) for (const f of PCA.khiHienLai) f();
      if (!anTruoc && PCA.cuaSo.an) PCA.goiMoc(PCA.khiAnCuaSo);
    };
    cn.onCuaSo(datCuaSo);
    // Trạng thái lúc này (vd. mở cùng Windows: cửa sổ ẩn từ đầu); thay đổi sau đó tới qua onCuaSo theo đúng thứ tự.
    cn.doc()
      .then((x) => x?.cuaSo && datCuaSo(x.cuaSo))
      .catch(() => {});
    cn.onCaiDat((c) => {
      if (!c || typeof c !== "object") return;
      Object.assign(PCA.duLieu.caiDat, c);
      PCA.luuNgay().catch(() => {});
      for (const f of PCA.ngheChayNgam) f(c);
    });
    cn.onMoPhong((t) => PCA.moPhongTuThongBao(t?.phongId));
  };

  // Popover dùng chung (thư mục, nhân vật, hạn mức…). Đóng khi bấm ra ngoài / Esc. Bảng chọn model: chon-model.js.
  let popHienTai = null;
  PCA.moPopover = (neo, noiDung, { rong = 300 } = {}) => {
    PCA.dongPopover();
    const pop = el("div", "popover");
    pop.style.width = `${rong}px`;
    pop.appendChild(noiDung);
    document.body.appendChild(pop);
    const r = neo.getBoundingClientRect();
    const x = Math.min(window.innerWidth - rong - 8, Math.max(8, r.left));
    pop.style.left = `${x}px`;
    const duoi = r.bottom + 6;
    pop.style.top = `${duoi}px`;
    requestAnimationFrame(() => {
      const h = pop.getBoundingClientRect().height;
      if (duoi + h > window.innerHeight - 8) pop.style.top = `${Math.max(8, r.top - h - 6)}px`;
    });
    popHienTai = pop;
    setTimeout(() => document.addEventListener("pointerdown", dongNeuRaNgoai, true), 0);
    return pop;
  };
  function dongNeuRaNgoai(e) {
    if (popHienTai && !popHienTai.contains(e.target)) PCA.dongPopover();
  }
  PCA.dongPopover = () => {
    document.removeEventListener("pointerdown", dongNeuRaNgoai, true);
    popHienTai?.remove();
    popHienTai = null;
  };

  // Nút trên khối code (Chép / Giải thích) — dùng chung cho khung chat, khung mô phỏng, hộp thoại.
  // luuGiaiThich(khoi, text, nguon) tùy chọn để lưu đệm kết quả.
  PCA.xuLyNutCode = (ev, { luuGiaiThich } = {}) => {
    const chep = ev.target.closest(".nut-chep");
    if (chep) {
      navigator.clipboard.writeText(chep.closest(".khoi-code").querySelector("code").textContent);
      chep.textContent = "Đã chép";
      setTimeout(() => (chep.textContent = "Chép"), 1200);
      return true;
    }
    const gt = ev.target.closest(".nut-giai-thich");
    if (!gt) return false;
    const khoi = gt.closest(".khoi-code");
    let hop = khoi.nextElementSibling;
    if (!hop?.classList.contains("ban-dich")) {
      hop = el("div", "ban-dich");
      khoi.after(hop);
    }
    PCA.dichVao({ hop, loai: "giai-thich-code", text: khoi.querySelector("code").textContent, ngonNguCode: khoi.dataset.ngonNgu || "", luuKetQua: luuGiaiThich ? (t, n) => luuGiaiThich(khoi, t, n) : undefined });
    return true;
  };

  // Thông báo nhỏ góc dưới.
  PCA.bao = (text, loai = "") => {
    let vung = document.getElementById("vung-thong-bao");
    if (!vung) {
      vung = el("div", "vung-thong-bao");
      vung.id = "vung-thong-bao";
      document.body.appendChild(vung);
    }
    const t = el("div", `thong-bao-nho ${loai}`, maHoa(text));
    vung.appendChild(t);
    setTimeout(() => t.classList.add("an"), 3500);
    setTimeout(() => t.remove(), 4000);
  };
})();
