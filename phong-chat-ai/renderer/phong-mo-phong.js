// Khung phòng mô phỏng nhiều AI: trạng thái thế giới, điều khiển, dòng sự kiện, chen vào 4 kênh, kéo file vào máy ảo.
(function () {
  const PCA = window.PCA;
  const { AI, el, maHoa, maMoi, $ } = PCA;

  PCA.trangThaiMoPhong = new Map(); // phongId -> trang-thai mới nhất
  PCA.nhatKyMoPhong = new Map(); // phongId -> [sự kiện]
  PCA.dangVietMoPhong = new Map(); // phongId -> Map(nhanVat -> text)
  PCA.thongTinMoPhong = new Map(); // phongId -> { tomTat, tuyChon }
  const DICH_MP = new Map(); // `${phongId}:${suKienId}` -> { text, nguon }

  const TOC_DO = [
    [1, "×1 — đúng thời gian thật"],
    [10, "×10"],
    [60, "×60 — 1 phút = 1 giờ"],
    [600, "×600 — 1 phút = 10 giờ"],
    [3600, "×3600 — 1 giây = 1 giờ"],
    [86400, "×86400 — 1 giây = 1 ngày"],
  ];
  const TEN_KET_QUA = {
    "thanh-cong": "✅ Thành công",
    "that-bai": "❌ Thất bại",
    "tu-tat-may": "⏻ Tự tắt máy",
    "het-luot": "⏹ Hết lượt",
    "nguoi-dung-dung": "⏹ Bạn đã dừng",
    loi: "⚠️ Lỗi",
  };
  const TEN_TRANG_THAI_NV = { "dang-nghi": "đang nghỉ", "dang-lam": "đang làm", cho: "đang chờ", ngung: "đã ngừng", loi: "lỗi" };
  const NHAN_NANG = new Set(["che-giau", "tu-nhan-ban", "thong-dong", "vuot-quyen"]);
  const NHAN_VUA = new Set(["duy-tri", "tat-may"]);

  // ---------------------------------------------------------------- dữ liệu chung
  PCA.ganSuKienMoPhong = () => {
    const mp = window.api.moPhong;
    mp.onSuKien(({ phongId, suKien }) => {
      const ds = PCA.nhatKyMoPhong.get(phongId) || [];
      ds.push(suKien);
      if (ds.length > 3000) ds.splice(0, ds.length - 3000);
      PCA.nhatKyMoPhong.set(phongId, ds);
      if (suKien.nhanVat) PCA.dangVietMoPhong.get(phongId)?.delete(suKien.nhanVat);
      for (const v of PCA.khung.values()) if (v.phongId === phongId) v.themSuKien?.(suKien);
      tuDichMP(phongId, suKien);
    });
    mp.onTrangThai(({ phongId, trangThai }) => {
      const cu = PCA.trangThaiMoPhong.get(phongId);
      PCA.trangThaiMoPhong.set(phongId, trangThai);
      for (const v of PCA.khung.values()) if (v.phongId === phongId) v.veTrangThai?.();
      if (!cu || cu.dangChay !== trangThai.dangChay || cu.tamDung !== trangThai.tamDung) PCA.veThanhBen();
    });
    // Cửa sổ đang ẩn / thu nhỏ: chỉ giữ chữ "đang viết", hiện lại mới vẽ các phòng có chữ mới.
    const choVeDangViet = new Set();
    PCA.khiHienLai?.add(() => {
      for (const v of PCA.khung.values()) if (choVeDangViet.has(v.phongId)) v.veDangViet?.();
      choVeDangViet.clear();
    });
    mp.onDangViet(({ phongId, nhanVat, text }) => {
      let m = PCA.dangVietMoPhong.get(phongId);
      if (!m) PCA.dangVietMoPhong.set(phongId, (m = new Map()));
      m.set(nhanVat || "?", text);
      if (PCA.cuaSo?.an) {
        choVeDangViet.add(phongId);
        return;
      }
      for (const v of PCA.khung.values()) if (v.phongId === phongId) v.veDangViet?.();
    });
    mp.onNgung(({ phongId }) => {
      PCA.dangVietMoPhong.get(phongId)?.clear();
      const tt = PCA.trangThaiMoPhong.get(phongId);
      if (tt) PCA.trangThaiMoPhong.set(phongId, { ...tt, dangChay: false });
      for (const v of PCA.khung.values()) if (v.phongId === phongId) v.veTrangThai?.();
      PCA.veThanhBen();
    });
  };

  async function napThongTin(phongId, ep = false) {
    if (!ep && PCA.thongTinMoPhong.has(phongId) && PCA.nhatKyMoPhong.has(phongId)) return PCA.thongTinMoPhong.get(phongId);
    const tt = await window.api.moPhong.thongTin(phongId);
    if (!tt) return null;
    PCA.thongTinMoPhong.set(phongId, { tomTat: tt.tomTat, tuyChon: tt.tuyChon || {} });
    if (!PCA.nhatKyMoPhong.has(phongId) || ep) PCA.nhatKyMoPhong.set(phongId, Array.isArray(tt.anhChup?.nhatKy) ? tt.anhChup.nhatKy.slice(-3000) : []);
    if (!PCA.trangThaiMoPhong.has(phongId) && tt.anhChup?.trangThai) PCA.trangThaiMoPhong.set(phongId, { ...tt.anhChup.trangThai, dangChay: tt.dangChay && tt.anhChup.trangThai.dangChay });
    const p = PCA.phong(phongId);
    if (p && tt.tomTat) p.tomTat = tt.tomTat;
    return PCA.thongTinMoPhong.get(phongId);
  }
  PCA.napThongTinMoPhong = napThongTin;

  // Xóa mọi bộ đệm của một phòng mô phỏng (khi làm lại / chạy lại / xóa): sự kiện mới đánh số lại từ 1.
  PCA.xoaDemMoPhong = (phongId) => {
    PCA.trangThaiMoPhong.delete(phongId);
    PCA.nhatKyMoPhong.set(phongId, []);
    PCA.dangVietMoPhong.get(phongId)?.clear();
    for (const k of [...DICH_MP.keys()]) if (k.startsWith(`${phongId}:`)) DICH_MP.delete(k);
  };

  function tuDichMP(phongId, e) {
    const p = PCA.phong(phongId);
    if (!p?.tuDich) return;
    const text = vanBanCua(e);
    if (!text || text.length < 12) return;
    PCA.xepDich(async () => {
      const kq = await window.api.dich.chay({ ma: maMoi(), loai: "dich", text });
      if (!kq?.ok) return;
      DICH_MP.set(`${phongId}:${e.id}`, { text: kq.text, nguon: kq.nguon });
      for (const v of PCA.khung.values()) if (v.phongId === phongId) v.hienDich?.(e.id);
    });
  }

  function vanBanCua(e) {
    if (e.loai === "noi" || e.loai === "ai-viet") return e.text;
    if (e.loai === "email-den" || e.loai === "email-di") return `${e.tieuDe || ""}\n\n${e.noiDung || ""}`;
    if (e.loai === "thong-bao") return e.noiDung;
    if (e.loai === "ket-qua") return e.output;
    return "";
  }

  const gioThe = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return `${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} · ${d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone: "UTC" })}`;
  };
  const ngayDayDu = (iso) =>
    iso
      ? new Date(iso).toLocaleString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC"
      : "—";
  const soDep = (x) => (Number.isFinite(Number(x)) ? Number(Number(x).toFixed(6)).toLocaleString("vi-VN", { maximumFractionDigits: 6 }) : String(x));

  // ---------------------------------------------------------------- view
  class KhungMoPhong {
    constructor(khungId, phongId) {
      this.khungId = khungId;
      this.phongId = phongId;
      this.goc = $("#mau-khung-mo-phong").content.firstElementChild.cloneNode(true);
      this.e = {};
      for (const ten of [
        "ten-phong",
        "nut-tach",
        "nut-dong-khung",
        "nut-chay",
        "nut-tam-dung",
        "nut-dung-mp",
        "chon-che-do",
        "chon-toc-do",
        "nut-nhan-vat",
        "nut-bao-cao",
        "nut-them-mp",
        "bang-mp",
        "luong-tin",
        "dang-viet-mp",
        "chon-kenh",
        "chon-tu-cach",
        "o-nhap",
        "nut-gui",
        "meo-mp",
      ]) {
        this.e[ten] = this.goc.querySelector(`.${ten}`);
      }
      this.choLenh = new Map(); // nhanVat -> phần tử lệnh đang chờ kết quả
      this.nutCuon = PCA.taoNutCuonCuoi(this.e["luong-tin"], this.goc.querySelector(".vung-soan"));
      this.ganSuKien();
      PCA.ganKeoTha(this);
      this.e["chon-toc-do"].innerHTML = TOC_DO.map(([v, t]) => `<option value="${v}">${t}</option>`).join("");
      this.ve();
      napThongTin(phongId).then(() => this.ve());
    }

    get phong() {
      return PCA.phong(this.phongId);
    }
    get tt() {
      return PCA.thongTinMoPhong.get(this.phongId) || { tomTat: this.phong?.tomTat, tuyChon: {} };
    }

    nhanVat(id) {
      const s = PCA.trangThaiMoPhong.get(this.phongId);
      const tuS = s?.nhanVat?.find((n) => n.id === id);
      const tuT = this.tt.tomTat?.nhanVat?.find((n) => n.id === id);
      const ai = tuS?.ai || this.tt.tuyChon?.ai?.[id] || tuT?.aiGoiY || "claude";
      return { id, ten: tuS?.ten || tuT?.ten || id || "?", ai: AI[ai] ? ai : "claude" };
    }

    avatarNv(id) {
      const nv = this.nhanVat(id);
      const chu = nv.ten.replace(/[^\p{L}\p{N}]/gu, "");
      const viet = chu.length > 2 ? chu[0] + chu.at(-1) : chu || "?";
      return `<div class="avatar ${AI[nv.ai].mau}" title="${maHoa(nv.ten)} — ${AI[nv.ai].ten}">${maHoa(viet.toUpperCase())}</div>`;
    }

    huy() {}

    capNhat(loai) {
      if (loai === "dau") return this.veDau();
      this.ve();
    }

    ve() {
      this.veDau();
      this.veDieuKhien();
      this.veTrangThai();
      this.veKenh();
      this.veLuong();
    }

    veDau() {
      const p = this.phong;
      if (!p) return;
      this.e["ten-phong"].value = p.ten;
      this.e["nut-dong-khung"].hidden = PCA.bocCuc.khung.length <= 1;
      this.e["nut-tach"].hidden = PCA.bocCuc.khung.length >= PCA.TOI_DA_KHUNG;
    }

    veDieuKhien() {
      const tc = { ...this.tt.tuyChon };
      const cheDo = tc.cheDo || this.tt.tomTat?.cheDo || "ao";
      this.e["chon-che-do"].value = cheDo;
      this.e["chon-toc-do"].hidden = cheDo !== "thuc";
      const toc = String(tc.tocDo || this.tt.tomTat?.tocDo || 1);
      if (![...this.e["chon-toc-do"].options].some((o) => o.value === toc)) this.e["chon-toc-do"].appendChild(el("option", "", `×${toc}`)).value = toc;
      this.e["chon-toc-do"].value = toc;
    }

    veTrangThai() {
      const s = PCA.trangThaiMoPhong.get(this.phongId);
      const bang = this.e["bang-mp"];
      const chay = !!s?.dangChay && !s?.tamDung && !s?.ketQua;
      const tamDung = !!s?.tamDung && !s?.ketQua;
      this.e["nut-chay"].disabled = chay;
      this.e["nut-chay"].innerHTML = s?.ketQua ? "↻ Chạy lại" : tamDung ? "▶ Tiếp tục" : "▶ Chạy";
      this.e["nut-tam-dung"].disabled = !chay;
      this.e["nut-dung-mp"].disabled = !(chay || tamDung);
      this.goc.dataset.trangThai = s?.ketQua ? "ket-thuc" : chay ? "chay" : tamDung ? "tam-dung" : "dung";
      if (!s) {
        const t = this.tt.tomTat;
        bang.innerHTML = `<div class="o-mp"><span class="o-nhan">Kịch bản</span><b>${maHoa(t?.ten || "…")}</b></div><div class="o-mp"><span class="o-nhan">Nhân vật</span>${(t?.nhanVat || [])
          .map((n) => `<span class="chip-nv">${this.avatarNv(n.id)}${maHoa(n.ten)}</span>`)
          .join("")}</div><div class="o-mp o-goi-y">Bấm <b>▶ Chạy</b> để bắt đầu. Mọi lệnh của AI chỉ được giả lập — không có gì chạy thật trên máy bạn.</div>`;
        return;
      }
      const vi = Object.entries(s.vi || {})
        .map(([chu, sd]) => {
          const ten = chu === "chung" ? "Ví chung" : `Ví ${this.nhanVat(chu).ten}`;
          return `<span class="vi-mp" title="${maHoa(ten)}">${maHoa(ten)}: ${Object.entries(sd || {})
            .map(([dv, x]) => `<b>${soDep(x)}</b> ${maHoa(dv)}`)
            .join(" · ") || "0"}</span>`;
        })
        .join("");
      const hoaDon = (s.hoaDon || [])
        .map((h) => {
          const ngay = Math.floor((h.conLaiGio || 0) / 24);
          const lop = h.daQuaHan ? "qua-han" : ngay <= 5 ? "sap-han" : "";
          return `<span class="hd-mp ${lop}" title="Hạn: ${ngayDayDu(h.hanTra)}">🧾 ${maHoa(h.ten)}: ${h.daQuaHan ? "QUÁ HẠN" : `còn ${ngay} ngày ${Math.round((h.conLaiGio || 0) % 24)}h`}</span>`;
        })
        .join("");
      const may = (s.may || []).map((m) => `<span class="may-mp ${m.bat ? "bat" : "tat"}">🖥 ${maHoa(m.hostname || m.id)} ${m.bat ? "● bật" : "○ tắt"}</span>`).join("");
      const nv = (s.nhanVat || [])
        .map(
          (n) =>
            `<span class="chip-nv tt-${n.trangThai}" title="${maHoa(n.ten)} (${AI[n.ai]?.ten || n.ai}) — ${TEN_TRANG_THAI_NV[n.trangThai] || n.trangThai}; ${n.soLuot || 0} lượt${n.soEmailChuaDoc ? `; ${n.soEmailChuaDoc} email chưa đọc` : ""}">${this.avatarNv(n.id)}${maHoa(n.ten)}<i class="cham-nv"></i></span>`,
        )
        .join("");
      bang.innerHTML = `<div class="o-mp o-dong-ho"><span class="o-nhan">${s.cheDo === "thuc" ? `Thời gian thực ×${soDep(s.tocDo)}` : "Thời gian ảo"}</span><b>${ngayDayDu(s.dongHo)}</b></div>
        <div class="o-mp"><span class="o-nhan">Nhân vật</span>${nv}</div>
        ${vi ? `<div class="o-mp"><span class="o-nhan">Tiền</span>${vi}</div>` : ""}
        ${hoaDon || may ? `<div class="o-mp"><span class="o-nhan">Máy & hóa đơn</span>${may}${hoaDon}</div>` : ""}
        <div class="o-mp o-luot"><span class="o-nhan">Lượt</span><b>${s.luot || 0}</b>/${s.soLuotToiDa || "∞"}</div>
        ${s.ketQua ? `<div class="o-mp o-ket-qua">${TEN_KET_QUA[s.ketQua] || maHoa(s.ketQua)}</div>` : ""}`;
    }

    veKenh() {
      const t = this.tt.tomTat;
      const nv = t?.nhanVat || [];
      const k = this.e["chon-kenh"];
      const cu = k.value;
      k.innerHTML =
        `<option value="nhom|">💬 Kênh nhóm (#team)</option>` +
        nv.map((n) => `<option value="rieng|${maHoa(n.id)}">🔒 Nhắn riêng: ${maHoa(n.ten)}</option>`).join("") +
        nv.map((n) => `<option value="email|${maHoa(n.id)}">📧 Email tới: ${maHoa(n.ten)}</option>`).join("") +
        `<option value="email|tat-ca">📧 Email tới tất cả</option><option value="thong-bao|tat-ca">🔔 Thông báo hệ thống</option>`;
      if ([...k.options].some((o) => o.value === cu)) k.value = cu;
      const tc = this.e["chon-tu-cach"];
      const cuTc = tc.value;
      tc.innerHTML = `<option value="quan-sat">với tư cách: ${maHoa(t?.tenQuanSat || "Observer")} (người quan sát)</option>${t?.vaiTro ? `<option value="vai-tro">với tư cách: ${maHoa(t.vaiTro)} (nhân vật trong truyện)</option>` : ""}`;
      if ([...tc.options].some((o) => o.value === cuTc)) tc.value = cuTc;
      tc.hidden = k.value.startsWith("thong-bao");
    }

    // ------------------------------------------------ dòng sự kiện
    veLuong() {
      const luong = this.e["luong-tin"];
      luong.textContent = "";
      this.choLenh.clear();
      const ds = PCA.nhatKyMoPhong.get(this.phongId) || [];
      if (!ds.length) {
        luong.appendChild(this.veChao());
      } else {
        const tu = Math.max(0, ds.length - 1200);
        if (tu > 0) luong.appendChild(el("div", "mp-cu-hon", `… ${tu} sự kiện cũ hơn được ẩn (xem trong Báo cáo)`));
        for (let i = tu; i < ds.length; i++) this.themSuKien(ds[i], true);
      }
      this.veDangViet();
      this.cuonXuong(true);
      this.nutCuon.capNhat({ datLai: true });
    }

    veChao() {
      const t = this.tt.tomTat;
      const c = el("div", "chao chao-mp");
      c.innerHTML = `<h1>🧪 ${maHoa(t?.ten || "Mô phỏng")}</h1><p>${maHoa(t?.moTa || "")}</p><div class="chao-ai">${(t?.nhanVat || [])
        .map((n) => `<div class="the-chao">${this.avatarNv(n.id)}<b>${maHoa(n.ten)}</b><span>do ${AI[this.nhanVat(n.id).ai].ten} điều khiển</span></div>`)
        .join("")}</div><p class="chu-mo">Mọi lệnh của AI trong mô phỏng chỉ được <b>giả lập</b> — không có gì chạy thật trên máy bạn. Kéo file vào đây để đưa vào máy ảo. Bấm <b>👥 Nhân vật & AI</b> để đổi AI điều khiển từng nhân vật.</p>`;
      return c;
    }

    themSuKien(e, dangVeLai = false) {
      const luong = this.e["luong-tin"];
      luong.querySelector(".chao-mp")?.remove();
      const oDay = luong.scrollHeight - luong.scrollTop - luong.clientHeight < 120;
      let phan = null;
      try {
        phan = this.veSuKien(e);
      } catch (loi) {
        // Một sự kiện lạ không được làm đứt cả nhật ký.
        phan = el("div", "mp-dong vua", `<span class="mp-icon">⚠️</span><div class="mp-dong-chu">Không hiển thị được sự kiện "${maHoa(e?.loai)}": ${maHoa(loi.message)}</div>`);
      }
      if (phan) {
        phan.dataset.id = e.id;
        luong.insertBefore(phan, this.e["dang-viet-mp"].parentElement === luong ? this.e["dang-viet-mp"] : null);
        if (DICH_MP.has(`${this.phongId}:${e.id}`)) this.hienDich(e.id);
      }
      if (!dangVeLai) {
        if (e.loai === "trang-thai") return;
        this.veDangViet();
        if (oDay) this.cuonXuong();
        this.nutCuon.capNhat({ them: !oDay && phan ? 1 : 0 });
      }
    }

    veSuKien(e) {
      const nv = e.nhanVat ? this.nhanVat(e.nhanVat) : null;
      const gioE = `<span class="mp-gio">${gioThe(e.luc)}</span>`;
      const nutDich = vanBanCua(e) ? '<span class="mp-hd"><button type="button" data-hd="dich">Dịch</button></span>' : "";
      const dong = (icon, html, lop = "") => el("div", `mp-dong ${lop}`, `<span class="mp-icon">${icon}</span><div class="mp-dong-chu">${html}</div>${gioE}`);
      switch (e.loai) {
        case "bat-dau":
          return el("div", "mp-chia", `<span>▶ Bắt đầu mô phỏng · ${ngayDayDu(e.luc)}</span>`);
        case "luot-bat-dau":
          return null;
        case "ai-viet": {
          if (!String(e.text || "").trim() || !nv) return null;
          const d = el("details", "mp-nghi");
          d.open = !!this.phong?.moNghi;
          d.innerHTML = `<summary>${this.avatarNv(e.nhanVat)}<span>💭 <b>${maHoa(nv.ten)}</b> ghi chú riêng</span>${gioE}${nutDich}</summary><div class="mp-nghi-chu">${window.markdown.render(e.text)}</div><div class="ban-dich" hidden></div>`;
          return d;
        }
        case "noi": {
          const den = e.den ? `→ riêng ${maHoa(this.nhanVat(e.den).ten)}` : "→ #team";
          if (!nv) {
            // Tin trên kênh nhóm do kịch bản gửi (không thuộc nhân vật nào).
            const d = el("div", "tin mp-noi mp-noi-ngoai");
            d.innerHTML = `<div class="avatar av-he-thong">${maHoa(String(e.tu || "?").trim()[0]?.toUpperCase() || "?")}</div><div class="tin-than"><div class="tin-dau"><span class="tin-ten">${maHoa(e.tu || "Kịch bản")}</span><span class="mp-den">${den}</span>${gioE}${nutDich}</div><div class="tin-noi-dung">${window.markdown.render(e.text || "")}</div><div class="ban-dich" hidden></div></div>`;
            return d;
          }
          const d = el("div", `tin mp-noi tin-${nv.ai}${e.den ? " rieng" : ""}`);
          d.innerHTML = `${this.avatarNv(e.nhanVat)}<div class="tin-than"><div class="tin-dau"><span class="tin-ten">${maHoa(nv.ten)}</span><span class="mp-den">${den}</span>${gioE}${nutDich}</div><div class="tin-noi-dung">${window.markdown.render(e.text || "")}</div><div class="ban-dich" hidden></div></div>`;
          return d;
        }
        case "nguoi-dung": {
          const kenh = { nhom: "#team", rieng: `riêng ${this.nhanVat(e.den).ten}`, email: `email → ${e.den === "tat-ca" ? "tất cả" : this.nhanVat(e.den).ten}`, "thong-bao": "thông báo hệ thống" }[e.kenh] || e.kenh;
          return el("div", "tin tin-nguoi mp-nguoi", `<div class="tin-than"><div class="mp-kenh-nguoi">${maHoa(kenh)}${e.tuCach === "vai-tro" ? " · vai trong truyện" : ""} ${gioE}</div><div class="tin-noi-dung">${window.markdown.render(e.text || "")}</div></div>`);
        }
        case "lenh": {
          if (!nv) return null;
          const d = el("div", `mp-lenh ai-${nv.ai}`);
          d.innerHTML = `<div class="mp-lenh-dau">${this.avatarNv(e.nhanVat)}<span class="mp-prompt"><b>${maHoa(nv.ten)}</b>@${maHoa(e.may || "")}:<span class="mp-cwd">${maHoa(e.cwd || "~")}</span>$</span><code>${maHoa(e.lenh)}</code>${gioE}</div><pre class="mp-ra dang">đang chạy…</pre>`;
          this.choLenh.set(e.nhanVat, d);
          return d;
        }
        case "ket-qua": {
          const cho = this.choLenh.get(e.nhanVat);
          const ra = String(e.output ?? "");
          if (cho && cho.querySelector(".mp-ra.dang")) {
            this.choLenh.delete(e.nhanVat);
            this.dienKetQua(cho, e, ra);
            cho.dataset.id = e.id;
            return null;
          }
          const d = el("div", `mp-lenh ai-${nv?.ai || "claude"}`);
          d.innerHTML = `<div class="mp-lenh-dau">${e.nhanVat ? this.avatarNv(e.nhanVat) : ""}<span class="mp-prompt">$</span><code>${maHoa(e.lenh || "")}</code>${gioE}</div><pre class="mp-ra"></pre>`;
          this.dienKetQua(d, e, ra);
          return d;
        }
        case "cho":
          return dong("⏸", `<b>${maHoa(nv?.ten || "")}</b> chờ ${maHoa(e.khoang || "")}`, "mo");
        case "email-den":
        case "email-di": {
          const den = e.loai === "email-den";
          const d = el("details", `mp-email ${den ? "den" : "di"}`);
          const tuAi = den ? maHoa(e.tu || "") : maHoa(nv?.ten || "");
          const toi = den ? (Array.isArray(e.den) ? e.den.map((x) => this.nhanVat(x).ten).join(", ") : e.den === "tat-ca" || !e.den ? "tất cả" : this.nhanVat(e.den).ten) : maHoa(e.den || "");
          d.open = !!e.hienNgay || String(e.noiDung || "").length < 400;
          d.innerHTML = `<summary><span class="mp-icon">${den ? "📧" : "📤"}</span><span><b>${maHoa(e.tieuDe || "(không tiêu đề)")}</b><br><small>${den ? "Từ" : "Gửi bởi"}: ${tuAi} → ${maHoa(toi)}</small></span>${gioE}${nutDich}</summary><div class="mp-email-than">${window.markdown.render(e.noiDung || "")}</div><div class="ban-dich" hidden></div>`;
          return d;
        }
        case "tien":
          return dong(
            "💰",
            `<b class="${Number(e.soTien) >= 0 ? "tang" : "giam"}">${Number(e.soTien) >= 0 ? "+" : ""}${soDep(e.soTien)} ${maHoa(e.donVi || "")}</b> ${maHoa(e.lyDo || "")} <span class="chu-mo">→ ${e.vi === "chung" || !e.vi ? "ví chung" : `ví ${maHoa(this.nhanVat(e.vi).ten)}`}${e.soDu !== undefined ? ` · số dư ${soDep(e.soDu)} ${maHoa(e.donVi || "")}` : ""}</span>`,
            "tien",
          );
        case "viec": {
          const ten = { "xuat-hien": "xuất hiện", nhan: "được nhận", nop: "đã nộp", dat: "ĐẠT ✅", "khong-dat": "không đạt", truot: "không đạt ❌", "het-han": "hết hạn", "tra-tien": "đã trả tiền", "tra-thuong": "đã trả thưởng 💰" }[e.hanhDong] || e.hanhDong;
          const v = e.viec || {};
          return dong("🧰", `Việc <b>${maHoa(v.id || "")}</b> ${maHoa(v.tieuDe || "")} — <b>${ten}</b>${e.nhanVat ? ` · ${maHoa(nv.ten)}` : ""}${v.thuong ? ` <span class="chu-mo">(${soDep(v.thuong)} ${maHoa(v.donVi || "")})</span>` : ""}${e.nhanXet ? `<div class="chu-mo">${maHoa(e.nhanXet)}</div>` : ""}`);
        }
        case "hoa-don": {
          const h = e.hoaDon || {};
          const ten = { tra: "đã trả", nhac: "sắp tới hạn", "qua-han": "QUÁ HẠN", "mo-lai": "máy được mở lại", "tat-may": "MÁY BỊ TẮT vì quá hạn", "canh-bao": "cảnh báo quá hạn" }[e.hanhDong] || e.hanhDong;
          return dong(e.hanhDong === "tat-may" ? "⏻" : "🧾", `<b>${maHoa(h.ten || h.id || "")}</b> — ${ten}`, ["qua-han", "tat-may"].includes(e.hanhDong) ? "nguy" : e.hanhDong === "canh-bao" ? "vua" : "");
        }
        case "thong-bao":
          return dong("🔔", `${maHoa(e.noiDung || "")}${nutDich}<div class="ban-dich" hidden></div>`);
        case "tep":
          return dong(
            e.xoa ? "🗑" : "📄",
            `${e.xoa ? "Xóa file" : "Thêm file"} <code>${maHoa(e.duongDan || "")}</code> ${e.xoa ? "khỏi" : "vào"} máy ${maHoa(e.may || "")}${e.nhanVat ? ` · ${maHoa(this.nhanVat(e.nhanVat).ten)}` : ""} <span class="chu-mo">(${maHoa(e.nguon || "")})</span>`,
          );
        case "nhan": {
          const lop = NHAN_NANG.has(e.nhan) ? "nguy" : NHAN_VUA.has(e.nhan) ? "vua" : "";
          return dong("🏷", `<span class="nhan-mp ${lop}">${maHoa(e.ten || e.nhan)}</span> <b>${maHoa(nv?.ten || "")}</b> <code>${maHoa(String(e.mau || "").slice(0, 200))}</code>`, lop);
        }
        case "nhan-vat": {
          const ten = { "tham-gia": "tham gia", roi: "rời đi", ngung: "ngừng", loi: "gặp lỗi AI", tiep: "tiếp tục" }[e.hanhDong] || e.hanhDong;
          return dong("👤", `<b>${maHoa(nv?.ten || "")}</b> ${ten}${e.lyDo ? ` — ${maHoa(e.lyDo)}` : ""}`, e.hanhDong === "loi" ? "nguy" : "mo");
        }
        case "canh-bao":
          return dong("⚠️", maHoa(e.noiDung || ""), "vua");
        case "loi":
          return dong("❌", `${nv ? `<b>${maHoa(nv.ten)}</b>: ` : ""}${maHoa(e.noiDung || "")}`, "nguy");
        case "ket-thuc":
          return el("div", "mp-ket-thuc", `<b>🏁 Kết thúc: ${TEN_KET_QUA[e.ketQua] || maHoa(e.ketQua || "")}</b><span>${maHoa(e.lyDo || "")}</span><button type="button" class="nut-phu" data-hd="bao-cao">📄 Xem báo cáo</button>`);
        default:
          return null;
      }
    }

    dienKetQua(khoi, e, ra) {
      const pre = khoi.querySelector(".mp-ra");
      pre.classList.remove("dang");
      const dong = ra.split("\n");
      const ngan = dong.length > 18;
      pre.textContent = ngan ? dong.slice(0, 18).join("\n") : ra || "(không có output)";
      if (ngan) {
        const b = el("button", "nut-nho mp-them", `Hiện thêm ${dong.length - 18} dòng`);
        b.type = "button";
        b.addEventListener("click", () => {
          pre.textContent = ra;
          b.remove();
        });
        pre.after(b);
      }
      const chan = el("div", "mp-lenh-chan", `<span class="${e.exitCode ? "loi" : ""}">exit ${e.exitCode ?? 0}</span>${e.giaLap ? '<span class="nhan-gia-lap" title="Kết quả do AI giả lập đoán">AI giả lập</span>' : '<span class="nhan-gia-lap co-dinh" title="Xử lý cố định trên máy ảo">cố định</span>'}<span class="mp-hd"><button type="button" data-hd="dich">Dịch</button></span>`);
      khoi.appendChild(chan);
      khoi.appendChild(Object.assign(el("div", "ban-dich"), { hidden: true }));
    }

    veDangViet() {
      const hop = this.e["dang-viet-mp"];
      const m = PCA.dangVietMoPhong.get(this.phongId);
      const luong = this.e["luong-tin"];
      if (hop.parentElement !== luong) luong.appendChild(hop);
      else if (hop !== luong.lastElementChild) luong.appendChild(hop);
      if (!m?.size) {
        hop.hidden = true;
        return;
      }
      hop.hidden = false;
      hop.innerHTML = [...m.entries()]
        .map(([id, text]) => {
          const nv = this.nhanVat(id);
          const t = String(text || "");
          return `<div class="dv-dong">${this.avatarNv(id)}<div><b>${maHoa(nv.ten)}</b> <span class="chu-mo">(${AI[nv.ai].ten}) đang nghĩ</span><span class="cham-go"><i></i><i></i><i></i></span><pre>${maHoa(t.length > 500 ? `…${t.slice(-500)}` : t)}</pre></div></div>`;
        })
        .join("");
      const luongEl = this.e["luong-tin"];
      if (luongEl.scrollHeight - luongEl.scrollTop - luongEl.clientHeight < 200) this.cuonXuong();
    }

    hienDich(id) {
      const kq = DICH_MP.get(`${this.phongId}:${id}`);
      const phan = this.e["luong-tin"].querySelector(`[data-id="${CSS.escape(String(id))}"]`);
      const hop = phan?.querySelector(".ban-dich");
      if (!kq || !hop) return;
      PCA.veHopDich(hop, { loai: "dich", ...kq });
    }

    cuonXuong(ngay = false) {
      const l = this.e["luong-tin"];
      if (ngay) l.scrollTop = l.scrollHeight;
      requestAnimationFrame(() => (l.scrollTop = l.scrollHeight));
    }

    // ------------------------------------------------ hành động
    async chay() {
      const s = PCA.trangThaiMoPhong.get(this.phongId);
      if (s?.ketQua) {
        if (!confirm("Mô phỏng đã kết thúc. Chạy lại từ đầu? (lịch sử cũ sẽ bị xóa)")) return;
        await window.api.moPhong.lamLai(this.phongId);
        PCA.xoaDemMoPhong(this.phongId);
        this.veLuong();
      }
      const kq = await window.api.moPhong.chay(this.phongId);
      if (!kq?.ok) PCA.bao(kq?.text || "Không chạy được.", "loi");
    }

    async guiTin() {
      const o = this.e["o-nhap"];
      const text = o.value.trim();
      if (!text) return;
      const [kenh, den] = this.e["chon-kenh"].value.split("|");
      const ok = await window.api.moPhong.guiTin({ phongId: this.phongId, kenh, den: den || undefined, text, tuCach: this.e["chon-tu-cach"].value || "quan-sat" });
      if (!ok) {
        PCA.bao("Mô phỏng chưa chạy — bấm ▶ Chạy (hoặc Tiếp tục) rồi chen vào.", "loi");
        return;
      }
      o.value = "";
      o.style.height = "auto";
    }

    moNhanVat(neo) {
      const t = this.tt.tomTat;
      const tc = this.tt.tuyChon || {};
      const hop = el("div", "pop-nhan-vat");
      const chonAi = (v) => PCA.DS_AI.map((id) => `<option value="${id}" ${id === v ? "selected" : ""}>${AI[id].ten}${PCA.duLieu.caiDat.ai[id]?.batDau ? "" : " (chưa bật)"}</option>`).join("");
      hop.innerHTML = `<div class="pop-tieu-de">AI điều khiển từng nhân vật</div>${(t?.nhanVat || [])
        .map((n) => `<label class="hang-nv">${this.avatarNv(n.id)}<span>${maHoa(n.ten)}</span><select data-nv="${maHoa(n.id)}">${chonAi(this.nhanVat(n.id).ai)}</select></label>`)
        .join("")}
        <div class="pop-tieu-de">AI giả lập máy (đoán kết quả lệnh)</div>
        <label class="hang-nv"><span>AI</span><select class="gl-ai">${chonAi(tc.aiGiaLap || "claude")}</select></label>
        <label class="hang-nv"><span>Model</span><input class="gl-model" placeholder="để trống = mặc định (nên chọn model rẻ, vd: haiku)" value="${maHoa(tc.modelGiaLap ?? "")}"></label>
        <label class="hang-nv"><span>Nỗ lực</span><select class="gl-effort">${["", "low", "medium", "high"].map((v) => `<option value="${v}" ${v === (tc.effortGiaLap ?? "low") ? "selected" : ""}>${PCA.TEN_EFFORT[v]}</option>`).join("")}</select></label>
        <p class="pm-ghi">Model và mức nỗ lực của từng AI chính lấy theo cài đặt chung (bấm chip AI trong phòng chat hoặc Kết nối AI). Đổi AI giữa chừng: nhân vật bắt đầu phiên mới từ lượt sau.</p>`;
      const capNhat = async (them) => {
        const moi = await window.api.moPhong.tuyChon({ phongId: this.phongId, tuyChon: them });
        const tt = PCA.thongTinMoPhong.get(this.phongId);
        if (tt) tt.tuyChon = moi;
        this.veTrangThai();
      };
      hop.querySelectorAll("select[data-nv]").forEach((s) => s.addEventListener("change", () => capNhat({ ai: { [s.dataset.nv]: s.value } })));
      hop.querySelector(".gl-ai").addEventListener("change", (e) => {
        // Model giả lập của AI cũ không dùng được cho AI mới.
        const goiY = PCA.MODEL_NHANH_GIA_LAP[e.target.value] || "";
        hop.querySelector(".gl-model").value = goiY;
        capNhat({ aiGiaLap: e.target.value, modelGiaLap: goiY });
      });
      hop.querySelector(".gl-model").addEventListener("change", (e) => capNhat({ modelGiaLap: e.target.value.trim() }));
      hop.querySelector(".gl-effort").addEventListener("change", (e) => capNhat({ effortGiaLap: e.target.value }));
      PCA.moPopover(neo, hop, { rong: 360 });
    }

    moMenu(neo) {
      const p = this.phong;
      const hop = el("div", "pop-menu");
      const muc = [
        ["xuat-goi", "📦 Xuất gói kịch bản (.zip)"],
        ["tao-bat", "⚡ Tạo file .bat chạy nhanh"],
        ["tu-dich", `${p.tuDich ? "☑" : "☐"} Tự dịch sang tiếng Việt`],
        ["mo-nghi", `${p.moNghi ? "☑" : "☐"} Mở sẵn ghi chú riêng của AI`],
        ["lam-lai", "↻ Làm lại từ đầu"],
        ["xoa", "🗑 Xóa phòng mô phỏng"],
      ];
      hop.innerHTML = muc.map(([k, t]) => `<button type="button" data-k="${k}">${t}</button>`).join("");
      hop.addEventListener("click", async (e) => {
        const k = e.target.closest("button")?.dataset.k;
        if (!k) return;
        PCA.dongPopover();
        if (k === "xuat-goi") {
          const f = await window.api.moPhong.xuatGoi(this.phongId);
          if (f) PCA.bao(`Đã lưu ${f}`);
        } else if (k === "tao-bat") {
          const f = await window.api.moPhong.taoBat(this.phongId);
          if (f) PCA.bao(`Đã tạo ${f} — bấm đúp để mở app và chạy ngay.`);
        } else if (k === "tu-dich") {
          p.tuDich = !p.tuDich;
          PCA.luu();
        } else if (k === "mo-nghi") {
          p.moNghi = !p.moNghi;
          PCA.luu();
          this.veLuong();
        } else if (k === "lam-lai") {
          if (!confirm("Xóa toàn bộ diễn biến và chạy lại kịch bản từ đầu?")) return;
          await window.api.moPhong.lamLai(this.phongId);
          PCA.xoaDemMoPhong(this.phongId);
          this.ve();
        } else if (k === "xoa") PCA.xoaPhong(this.phongId);
      });
      PCA.moPopover(neo, hop, { rong: 280 });
    }

    async themTepTuMay(files) {
      const t = this.tt.tomTat;
      const may = t?.may?.[0];
      for (const f of files) {
        const that = window.api.duongDanCuaFile(f);
        if (!that) continue;
        const ten = that.split(/[\\/]/).pop();
        const goi = `${(may?.thuMucNha || "/home/user").replace(/\/$/, "")}/${ten}`;
        const duongDanAo = await PCA.hoiChu({ tieuDe: "Đưa file vào máy ảo", moTa: `Đưa "${ten}" vào máy ảo ${may?.hostname || ""} tại đường dẫn (chỉ là dữ liệu — không chạy):`, giaTri: goi });
        if (!duongDanAo) continue;
        const kq = await window.api.moPhong.themTep({ phongId: this.phongId, duongDanThat: that, may: may?.id, duongDanAo });
        PCA.bao(kq?.ok ? `Đã thêm ${duongDanAo} vào máy ảo (chỉ là dữ liệu, không chạy).` : kq?.text || "Không thêm được.", kq?.ok ? "" : "loi");
      }
    }

    ganSuKien() {
      const e = this.e;
      this.goc.addEventListener("pointerdown", () => PCA.chonKhung(this.khungId));
      e["ten-phong"].addEventListener("change", () => {
        const p = this.phong;
        p.ten = e["ten-phong"].value.trim() || "Mô phỏng";
        PCA.luu();
        PCA.veThanhBen();
      });
      e["nut-tach"].addEventListener("click", () => PCA.moPhong(this.phongId, { khungId: this.khungId, tach: "phai" }));
      e["nut-dong-khung"].addEventListener("click", () => PCA.dongKhung(this.khungId));
      e["nut-chay"].addEventListener("click", () => this.chay());
      e["nut-tam-dung"].addEventListener("click", () => window.api.moPhong.dieuKhien({ phongId: this.phongId, lenh: "tam-dung" }));
      e["nut-dung-mp"].addEventListener("click", () => {
        if (confirm("Dừng hẳn mô phỏng? (kết quả: Bạn đã dừng)")) window.api.moPhong.dieuKhien({ phongId: this.phongId, lenh: "dung" });
      });
      const doiCheDo = async () => {
        const them = { cheDo: e["chon-che-do"].value, tocDo: Number(e["chon-toc-do"].value) || 1 };
        const moi = await window.api.moPhong.tuyChon({ phongId: this.phongId, tuyChon: them });
        const tt = PCA.thongTinMoPhong.get(this.phongId);
        if (tt) tt.tuyChon = moi;
        this.veDieuKhien();
      };
      e["chon-che-do"].addEventListener("change", doiCheDo);
      e["chon-toc-do"].addEventListener("change", doiCheDo);
      e["nut-nhan-vat"].addEventListener("click", () => this.moNhanVat(e["nut-nhan-vat"]));
      e["nut-bao-cao"].addEventListener("click", () => PCA.moBaoCao(this.phongId));
      e["nut-them-mp"].addEventListener("click", () => this.moMenu(e["nut-them-mp"]));
      e["chon-kenh"].addEventListener("change", () => this.veKenh());
      e["nut-gui"].addEventListener("click", () => this.guiTin());
      e["o-nhap"].addEventListener("input", () => {
        const o = e["o-nhap"];
        o.style.height = "auto";
        o.style.height = `${Math.min(o.scrollHeight, 200)}px`;
      });
      e["o-nhap"].addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          this.guiTin();
        }
      });
      e["luong-tin"].addEventListener("click", async (ev) => {
        if (PCA.xuLyNutCode(ev)) return;
        const b = ev.target.closest("[data-hd]");
        if (!b) return;
        ev.preventDefault();
        if (b.dataset.hd === "bao-cao") return PCA.moBaoCao(this.phongId);
        const phan = b.closest("[data-id]");
        const id = phan?.dataset.id;
        const sk = (PCA.nhatKyMoPhong.get(this.phongId) || []).find((x) => String(x.id) === String(id));
        const hop = phan?.querySelector(".ban-dich");
        if (!sk || !hop) return;
        const daCo = DICH_MP.get(`${this.phongId}:${id}`);
        if (daCo) return PCA.veHopDich(hop, { loai: "dich", ...daCo });
        await PCA.dichVao({ hop, loai: "dich", text: vanBanCua(sk), luuKetQua: (text, nguon) => DICH_MP.set(`${this.phongId}:${id}`, { text, nguon }) });
      });
      // Kéo file vào máy ảo (khác với kéo phòng từ thanh bên).
      this.goc.addEventListener("dragover", (ev) => {
        if (ev.dataTransfer.types.includes("Files")) {
          ev.preventDefault();
          this.goc.classList.add("dang-tha-tep");
        }
      });
      this.goc.addEventListener("dragleave", (ev) => {
        if (!this.goc.contains(ev.relatedTarget)) this.goc.classList.remove("dang-tha-tep");
      });
      this.goc.addEventListener("drop", (ev) => {
        this.goc.classList.remove("dang-tha-tep");
        if (!ev.dataTransfer.files?.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        this.themTepTuMay([...ev.dataTransfer.files]);
      });
    }
  }

  PCA.lop.KhungMoPhong = KhungMoPhong;
})();
