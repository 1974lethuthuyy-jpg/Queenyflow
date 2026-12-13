// Khởi động giao diện.
(async function () {
  const PCA = window.PCA;
  const { $, $$ } = PCA;

  const d = await window.api.docDuLieu();
  PCA.duLieu = d;
  try {
    PCA.engine = await window.api.engine();
  } catch {
    PCA.engine = {};
  }
  // Nhà cung cấp nào đã có API key (chỉ biết có / không — key không bao giờ về giao diện): chấm trạng thái, thẻ AI.
  PCA.coKhoa = {};
  PCA.tamNgungApi = {}; // ncc → hết hạn tạm ngưng (Tự động: API hết tiền / key hỏng → đang chạy gói tháng)
  PCA.taiTrangThaiApi = () =>
    window.api.khoaApi
      ?.trangThai()
      .then((tt) => {
        for (const [ncc, k] of Object.entries(tt || {})) {
          PCA.coKhoa[ncc] = !!k?.co && !k?.hong;
          PCA.tamNgungApi[ncc] = k?.tamNgung?.den || 0;
        }
        PCA.capNhatChamTong?.();
      })
      .catch(() => {});
  PCA.taiTrangThaiApi();
  d.caiDat.giaoDien = window.giaoDienChuan.chuanHoaGiaoDien(d.caiDat.giaoDien);
  // Ultracode thành công tắc riêng (dùng kèm mọi mức nỗ lực): dữ liệu cũ lưu nó như một mức nỗ lực "ultracode" (= Tối đa
  // + bật Ultracode) → đổi sang { effort: "max", ultracode: true } và lưu lại.
  let daDoiDuLieu = false;
  for (const c of Object.values(d.caiDat.ai || {})) {
    if (c && typeof c === "object" && c.effort === "ultracode") {
      c.effort = "max";
      c.ultracode = true;
      daDoiDuLieu = true;
    }
  }
  d.caiDat.dich ??= { nguon: "ollama", diaChi: "http://127.0.0.1:11434", model: "qwen3:8b", ai: "claude", dichTrongCode: false, tuDong: false };
  for (const p of d.phong) {
    p.loai ??= "chat";
    if (p.loai === "chat") PCA.chuanHoaPhong(p);
  }
  if (!d.phong.length) {
    d.phong.push(PCA.chuanHoaPhong({ id: PCA.maMoi(), loai: "chat", ten: "Phòng chat mới", taoLuc: Date.now() }));
  }

  // Bố cục đã lưu (bỏ khung trỏ tới phòng không còn).
  const bc = d.bocCuc;
  const khung = Array.isArray(bc?.khung) ? bc.khung.filter((k) => k && PCA.phong(k.phongId)).slice(0, PCA.TOI_DA_KHUNG) : [];
  if (!khung.length) khung.push({ id: PCA.maMoi(), phongId: d.phong[0].id, rong: 1 });
  PCA.bocCuc = { khung, chon: khung.some((k) => k.id === bc?.chon) ? bc.chon : khung[0].id };
  d.bocCuc = PCA.bocCuc;

  PCA.apDungGiaoDien();
  if (daDoiDuLieu) PCA.luu();
  if (d.canhBaoDuLieu) setTimeout(() => PCA.bao(d.canhBaoDuLieu, "loi"), 800);
  delete d.canhBaoDuLieu;
  PCA.ganSuKien();
  PCA.ganSuKienMoPhong();
  PCA.ganHanMuc();
  PCA.ganChayNgam();
  PCA.veBocCuc();
  PCA.veThanhBen();
  for (const id of PCA.aiDangBat()) PCA.kiemTraAi(id);
  if (!PCA.aiDangBat().length) PCA.moHopKetNoi();
  PCA.goiMoc(PCA.khiKhoiDong);

  // ---------------------------------------------------------------- thanh bên
  $("#nut-phong-moi").addEventListener("click", () => PCA.taoPhongChat());
  $$("[data-rieng]").forEach((b) => b.addEventListener("click", () => PCA.taoPhongChat({ rieng: b.dataset.rieng })));
  $("#nut-mo-phong-moi").addEventListener("click", () => PCA.moHopMoPhongMoi());
  $("#nut-ket-noi").addEventListener("click", () => PCA.moHopKetNoi());
  $("#nut-giao-dien").addEventListener("click", () => PCA.moHopGiaoDien());
  $("#nut-dich").addEventListener("click", () => PCA.moHopDich());
  $("#nut-chia").addEventListener("click", () => {
    const k = PCA.khungDangChon();
    if (PCA.bocCuc.khung.length >= PCA.TOI_DA_KHUNG) return PCA.bao("Tối đa 4 khung.");
    PCA.moPhong(k.phongId, { khungId: k.id, tach: "phai" });
  });
  $("#tim-phong").addEventListener("input", (e) => PCA.datTuKhoa(e.target.value));

  // ---------------------------------------------------------------- phím tắt
  const doiThanhBen = () => {
    const g = PCA.duLieu.caiDat.giaoDien;
    g.thanhBen = g.thanhBen === false;
    PCA.apDungGiaoDien();
    PCA.luu();
  };
  $("#nut-an-ben")?.addEventListener("click", doiThanhBen);
  $("#nut-thu-ben")?.addEventListener("click", doiThanhBen);
  $("#nut-cai-dat")?.addEventListener("click", () => (PCA.moCaiDat ? PCA.moCaiDat() : PCA.moHopKetNoi()));
  // Thẻ tài khoản ở chân thanh bên: tên người dùng (đổi trong Cài đặt) + chữ cái đầu.
  PCA.veTaiKhoan = () => {
    const ten = String(PCA.duLieu.caiDat.tenNguoiDung || "").trim() || "Bạn";
    const tk = $(".the-tai-khoan");
    if (!tk) return;
    tk.querySelector(".tk-ten").textContent = ten;
    const chuoi = ten.normalize("NFC");
    const dau = typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter("vi", { granularity: "grapheme" }).segment(chuoi)][0]?.segment : [...chuoi][0];
    tk.querySelector(".tk-avatar").textContent = (dau || "B").toLocaleUpperCase("vi");
  };
  PCA.veTaiKhoan();
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!PCA.dongHopTren()) PCA.dongPopover();
      return;
    }
    if (!e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "n" && !e.shiftKey) {
      e.preventDefault();
      PCA.taoPhongChat();
    } else if (k === "b") {
      e.preventDefault();
      doiThanhBen();
    } else if (e.key === "\\") {
      e.preventDefault();
      $("#nut-chia").click();
    } else if (e.key === ",") {
      e.preventDefault();
      $("#nut-cai-dat").click();
    } else if (k === "w") {
      e.preventDefault();
      if (PCA.bocCuc.khung.length > 1) PCA.dongKhung(PCA.khungDangChon().id);
    }
  });

  // ---------------------------------------------------------------- kéo thả file vào cửa sổ
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer.types.includes("Files")) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    if (!e.dataTransfer.files?.length) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    const duong = files.map((f) => window.api.duongDanCuaFile(f)).filter(Boolean);
    if (!duong.length) return;
    const khungChat = e.target.closest?.('.khung-phong[data-loai="chat"]');
    // Trong khung chat: luôn chèn đường dẫn (kể cả package.json, .zip, .bat) để hỏi AI về file đó.
    // Ngoài khung chat: chỉ file kịch bản rõ ràng mới mở hộp "Mô phỏng mới".
    const kichBan = khungChat ? null : duong.find((p) => /\.kichban\.(json|zip)$/i.test(p) || /\.(zip|bat|cmd)$/i.test(p)) || (duong.length === 1 && /\.json$/i.test(duong[0]) ? duong[0] : null);
    if (khungChat) {
      // Kéo file vào khung chat: ảnh / video / âm thanh → đính kèm (hiện trong tin, AI xem được ảnh); file khác → chèn
      // đường dẫn để AI đọc (khi phòng có quyền đọc).
      const view = [...PCA.khung.values()].find((v) => v.goc === khungChat || khungChat.contains(v.goc) || v.goc?.contains(khungChat));
      if (view && PCA.mediaTin) {
        PCA.mediaTin.thaTep(view, duong);
        return;
      }
      const o = khungChat.querySelector(".o-nhap");
      o.value = `${o.value}${o.value && !/\s$/.test(o.value) ? " " : ""}${duong.map((p) => `"${p}"`).join(" ")} `;
      o.dispatchEvent(new Event("input"));
      o.focus();
      return;
    }
    if (kichBan) PCA.moHopMoPhongMoi({ duongDan: kichBan });
  });

  // ---------------------------------------------------------------- mở từ file .bat chạy nhanh
  const moTuThamSo = (t) => {
    if (t?.duongDanKichBan) PCA.moHopMoPhongMoi({ duongDan: t.duongDanKichBan, tuyChon: t.tuyChon || {} });
  };
  window.api.onThamSoMoi(moTuThamSo);
  moTuThamSo(await window.api.thamSoKhoiDong());

  window.addEventListener("beforeunload", () => window.api.luuDuLieu(PCA.duLieu));
  PCA.khung.get(PCA.bocCuc.chon)?.goc.querySelector(".o-nhap")?.focus();
})();
