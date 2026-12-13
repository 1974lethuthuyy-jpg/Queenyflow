// Dịch / tóm tắt / giải thích code bằng dịch vụ trên máy (Ollama) hoặc một AI trong app.
(function () {
  const PCA = window.PCA;
  const { el, maHoa } = PCA;
  // Markdown của bản dịch / tóm tắt: ảnh / video (chỗ chờ .media-cho) hiện thành tên file — ảnh thật nằm ở tin gốc.
  const veMd = (o, text) => {
    o.innerHTML = window.markdown.render(text);
    PCA.mediaTin?.gan(o, { song: true });
  };

  PCA.TEN_LOAI_DICH = {
    dich: "🇻🇳 Bản dịch tiếng Việt",
    "tom-tat": "📝 Tóm tắt",
    "giai-thich-code": "🧩 Giải thích code",
  };

  function veKhung(hop, loai) {
    hop.hidden = false;
    hop.className = "ban-dich";
    hop.innerHTML = `<div class="ban-dich-dau"><span class="ban-dich-ten">${PCA.TEN_LOAI_DICH[loai] || "Kết quả"}</span><span class="ban-dich-nguon"></span><span class="ban-dich-nut"><button type="button" class="nut-nho ban-dich-huy">Hủy</button><button type="button" class="nut-nho ban-dich-dong" title="Đóng">✕</button></span></div><div class="ban-dich-than"><span class="dang-dich">Đang xử lý trên máy…<span class="cham-go"><i></i><i></i><i></i></span></span></div>`;
    return { than: hop.querySelector(".ban-dich-than"), nguon: hop.querySelector(".ban-dich-nguon"), huy: hop.querySelector(".ban-dich-huy"), dong: hop.querySelector(".ban-dich-dong") };
  }

  // Hiện kết quả đã lưu (không gọi lại máy).
  PCA.veHopDich = (hop, { loai, text, nguon }, onDong) => {
    const k = veKhung(hop, loai);
    k.huy.hidden = true;
    k.nguon.textContent = nguon || "";
    veMd(k.than, text);
    k.dong.addEventListener("click", () => {
      hop.hidden = true;
      onDong?.();
    });
  };

  /**
   * Chạy dịch/tóm tắt/giải thích và hiển thị trực tiếp trong `hop`.
   * luuKetQua(text, nguon) được gọi khi xong để lưu đệm.
   */
  PCA.dichVao = async ({ hop, loai, text, ngonNguCode, luuKetQua, onDong }) => {
    const ma = PCA.maMoi();
    const k = veKhung(hop, loai);
    let daXong = false;
    // Cửa sổ đang ẩn / thu nhỏ: chỉ giữ chữ mới nhất, hiện lại mới vẽ (PCA.khiHienLai).
    let choVe = null;
    const veBu = () => {
      if (choVe !== null && !daXong) veMd(k.than, choVe);
      choVe = null;
    };
    PCA.khiHienLai?.add(veBu);
    const boNghe = window.api.dich.onTienDo((d) => {
      if (d.ma !== ma || daXong) return;
      if (PCA.cuaSo?.an) choVe = d.text;
      else veMd(k.than, d.text);
    });
    k.huy.addEventListener("click", () => window.api.dich.huy(ma));
    k.dong.addEventListener("click", () => {
      if (!daXong) window.api.dich.huy(ma);
      hop.hidden = true;
      onDong?.();
    });
    let kq;
    try {
      kq = await window.api.dich.chay({ ma, loai, text, ngonNguCode });
    } catch (e) {
      kq = { ok: false, loi: String(e?.message || e) };
    }
    daXong = true;
    boNghe();
    PCA.khiHienLai?.delete(veBu);
    k.huy.hidden = true;
    if (kq?.ok) {
      k.nguon.textContent = kq.nguon || "";
      veMd(k.than, kq.text);
      luuKetQua?.(kq.text, kq.nguon || "");
      return kq;
    }
    if (kq?.daHuy) {
      k.than.innerHTML = '<span class="chu-mo">Đã hủy.</span>';
      return kq;
    }
    const loi = kq?.loi || kq?.text || "Không dịch được.";
    k.than.innerHTML = `<div class="loi-dich">${maHoa(loi)}</div>`;
    const hang = el("div", "hang-goi-y-dich");
    const moCaiDat = el("button", "nut-nho", "Mở cài đặt dịch");
    moCaiDat.type = "button";
    moCaiDat.addEventListener("click", () => PCA.moHopDich());
    hang.appendChild(moCaiDat);
    k.than.appendChild(hang);
    return kq;
  };

  // Hàng đợi dịch tự động (tránh dồn hàng chục yêu cầu cùng lúc lên máy).
  let hang = Promise.resolve();
  PCA.xepDich = (viec) => {
    hang = hang.then(viec, viec);
    return hang;
  };

  PCA.nenTuDich = async (text) => {
    const cd = PCA.duLieu.caiDat.dich || {};
    if (!cd.tuDong || !text || text.length < 12) return false;
    try {
      return await window.api.dich.laTiengAnh(text);
    } catch {
      return false;
    }
  };
})();
