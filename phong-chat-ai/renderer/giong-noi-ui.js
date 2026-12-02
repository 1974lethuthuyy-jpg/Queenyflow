// Nói thay gõ (mô-đun giao diện) — nút micro ở ô soạn tin của mỗi khung chat, phím Ctrl+M, mục "Giọng nói" trong Cài
// đặt. Tiến trình chính: giong-noi.js (window.api.giongNoi). Thu âm bằng MediaRecorder, dừng thì giải mã và đổi về 16 kHz
// mono (OfflineAudioContext), gửi Float32Array sang tiến trình chính để Whisper nhận dạng NGAY TRÊN MÁY; chữ nhận được
// chèn vào chỗ con trỏ trong ô soạn. Âm thanh chỉ ở bộ nhớ — không lưu, không gửi đi đâu.
// Chỉ thu khi nút micro đang thu còn trên màn hình: cửa sổ bị ẩn (khay / thu nhỏ), nút biến mất (đổi phòng, đóng khung,
// đóng Cài đặt, tắt nút micro) → hủy thu âm. Mỗi lúc chỉ một lượt mở micro / thu / nhận dạng.
(function () {
  const PCA = window.PCA;
  const api = window.api?.giongNoi;
  if (!PCA || !api) return;
  const { maHoa } = PCA;
  const GIAY_TOI_DA = 120;
  const TAN_SO = 16000;

  const caiDat = () => {
    const c = PCA.duLieu.caiDat;
    if (!c.giongNoi || typeof c.giongNoi !== "object") c.giongNoi = { bat: true, model: "pho-small", ngonNgu: "vi", micro: "" };
    return c.giongNoi;
  };

  let trangThai = null; // api.trangThai() gần nhất
  const lamMoi = async () => {
    try {
      trangThai = await api.trangThai();
    } catch {
      /* giữ bản cũ */
    }
    return trangThai;
  };
  const modelTT = (id) => trangThai?.danhMuc?.find((m) => m.id === id) || null;

  // ---------------------------------------------------------------- nút micro trong khung chat
  const nutCuaView = new WeakMap(); // view (KhungChat) → nút (không giữ view đã bỏ: đổi phòng tạo view mới)

  function ganNut(view) {
    const hang = view.goc?.querySelector(".hang-nut");
    if (!hang || nutCuaView.has(view)) return;
    const nut = document.createElement("button");
    nut.type = "button";
    nut.className = "nut-noi";
    nut.setAttribute("aria-pressed", "false");
    nut.innerHTML = `${PCA.icon("mic", 18)}<span class="nut-noi-gio" aria-hidden="true"></span><span class="an-chu nut-noi-ten">Nói thay gõ</span>`;
    datNhan(nut, "nghi");
    nut.addEventListener("click", () => bamMicro({ nut, chen: (t) => chenVaoPhong(view, t), view }));
    hang.insertBefore(nut, hang.querySelector(".nut-dung") || hang.querySelector(".nut-gui"));
    nutCuaView.set(view, nut);
    nut.hidden = !caiDat().bat;
  }

  // Tắt nút micro mà đang thu ở ô soạn tin: nút ẩn → nhịp đồng hồ thu âm tự hủy (xem batDauThu).
  function capNhatHienNut() {
    const bat = caiDat().bat;
    for (const nut of document.querySelectorAll(".hang-nut > .nut-noi")) nut.hidden = !bat;
  }

  // nghi | mo (đang mở micro) | thu | nhan — nhãn, tiêu đề, trạng thái cho trình đọc màn hình
  function datNhan(nut, tt) {
    nut.classList.toggle("dang-mo", tt === "mo");
    nut.classList.toggle("dang-thu", tt === "thu");
    nut.classList.toggle("dang-nhan", tt === "nhan");
    nut.setAttribute("aria-pressed", tt === "thu" ? "true" : "false");
    if (tt === "mo" || tt === "nhan") nut.setAttribute("aria-busy", "true");
    else nut.removeAttribute("aria-busy");
    nut.title =
      tt === "thu"
        ? "Đang nghe… bấm để dừng và chuyển thành chữ (Ctrl+M) · Esc để hủy"
        : tt === "nhan"
          ? "Đang chuyển giọng nói thành chữ…"
          : tt === "mo"
            ? "Đang mở micro… (Esc để hủy)"
            : "Nói thay gõ (Ctrl+M)";
    const ten = nut.querySelector(".nut-noi-ten");
    if (ten)
      ten.textContent = tt === "thu" ? "Dừng nói" : tt === "nhan" ? "Đang chuyển thành chữ" : tt === "mo" ? "Đang mở micro…" : nut.dataset.tenNghi || "Nói thay gõ";
    if (tt !== "thu") {
      const gio = nut.querySelector(".nut-noi-gio");
      if (gio) gio.textContent = "";
      nut.style.removeProperty("--muc-am");
    }
  }

  // Viết hoa chữ cái đầu khi chữ đứng đầu câu (ô trống, sau . ! ? … hoặc xuống dòng). Giữa câu giữ nguyên như model trả
  // (PhoWhisper: chữ thường; turbo: tự viết hoa tên riêng).
  function vietHoaDauCau(text, truoc = "") {
    if (truoc.trim() && !/[.!?…]["”’)\]]*\s*$|\n\s*$/.test(truoc)) return text;
    const dau = [...text][0] || "";
    return dau.toLocaleUpperCase("vi") + text.slice(dau.length);
  }

  // Chữ nhận được thuộc về PHÒNG đang nói: trong lúc nhận dạng người dùng có thể đổi phòng rồi quay lại (khung được dựng
  // lại) — tìm ô soạn đang hiện của phòng đó. Không còn khung nào hiện phòng ấy: chép vào bộ nhớ tạm để không mất chữ.
  function chenVaoPhong(view, text) {
    const v = view.e?.["o-nhap"]?.isConnected ? view : [...(PCA.khung?.values?.() || [])].find((x) => x.phongId === view.phongId && x.e?.["o-nhap"]?.isConnected);
    if (v) return chenVaoO(v, text);
    const chu = vietHoaDauCau(text);
    // Chép ở tiến trình chính: trình duyệt từ chối chép khi cửa sổ không được chọn (người dùng đã chuyển sang app khác).
    Promise.resolve()
      .then(() => api.chep({ text: chu }))
      .then((kq) => {
        if (!kq?.ok) throw new Error("không chép được");
      })
      .then(
        () => baoKhiThay("Khung soạn của phòng đã đóng — chữ vừa nói đã được chép, bấm Ctrl+V để dán"),
        () => PCA.bao(`Khung soạn đã đóng — chữ nhận được: ${chu}`),
      );
  }

  // Thông báo mà người dùng phải thấy: cửa sổ đang ẩn thì đợi lúc hiện lại.
  function baoKhiThay(chu) {
    if (!PCA.cuaSo?.an || !PCA.khiHienLai) return PCA.bao(chu);
    const f = () => {
      PCA.khiHienLai.delete(f);
      PCA.bao(chu);
    };
    PCA.khiHienLai.add(f);
  }

  // Chèn chữ vào chỗ con trỏ của ô soạn (tự thêm dấu cách hai bên khi cần), báo "input" để ô tự giãn và gợi ý @ cập nhật.
  function chenVaoO(view, text) {
    const o = view.e?.["o-nhap"];
    if (!o || !o.isConnected) return;
    const a = o.selectionStart ?? o.value.length;
    const b = o.selectionEnd ?? a;
    const truoc = o.value.slice(0, a);
    const sau = o.value.slice(b);
    text = vietHoaDauCau(text, truoc);
    const chen = `${truoc && !/\s$/.test(truoc) ? " " : ""}${text}${sau && !/^\s/.test(sau) ? " " : ""}`;
    o.value = truoc + chen + sau;
    const vt = (truoc + chen).length;
    o.focus();
    o.setSelectionRange(vt, vt);
    o.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // ---------------------------------------------------------------- thu âm
  let thu = null; // { dich, stream, rec, manh, ctx, analyser, raf, henGio, batDau, xongRec: Promise }
  let dangMo = null; // { dich, huy } — đang mở micro (chờ getUserMedia); bấm thêm lúc này không mở lượt thứ hai
  let dangNhan = null; // dich đang chờ chữ
  // dich = { nut, chen(text), view?, xong?() } — xong: gọi mỗi khi lượt thu kết thúc (dù có chữ hay không).

  async function bamMicro(dich) {
    if (dangNhan) {
      PCA.bao("Đang chuyển đoạn nói trước thành chữ — đợi một chút");
      return;
    }
    if (dangMo) return; // micro đang mở (nhấp đúp, Ctrl+M hai lần…)
    if (thu && thu.dich.nut === dich.nut) {
      await dungThu(false);
      return;
    }
    const mo = (dangMo = { dich, huy: false });
    datNhan(dich.nut, "mo");
    try {
      if (thu) await dungThu(true); // đang thu ở chỗ khác: bỏ lượt đó, thu ở đây
      if (dangMo === mo && !mo.huy) await batDauThu(dich, mo);
    } finally {
      if (dangMo === mo) dangMo = null;
      if (thu?.dich.nut !== dich.nut && dangNhan?.nut !== dich.nut && dangMo?.dich.nut !== dich.nut) datNhan(dich.nut, "nghi");
    }
  }

  // Hủy lượt đang mở micro ngay: nút về nghỉ, bấm lại được liền; micro mở muộn sẽ bị tắt khi getUserMedia trả về (conMo).
  function huyMo() {
    const m = dangMo;
    if (!m) return;
    m.huy = true;
    dangMo = null;
    datNhan(m.dich.nut, "nghi");
  }

  // Lượt đang mở micro còn hiệu lực? (chưa bị Esc / ẩn cửa sổ / mất nút)
  const conMo = (dich, mo) => dangMo === mo && !mo.huy && !PCA.cuaSo?.an && dich.nut.isConnected && !dich.nut.hidden;

  async function batDauThu(dich, mo) {
    const cd = caiDat();
    await lamMoi();
    if (!conMo(dich, mo)) return;
    const m = modelTT(cd.model);
    if (!m?.daTai) {
      PCA.bao(
        m?.dangTai
          ? "Model giọng nói đang tải về — đợi tải xong rồi bấm micro"
          : m?.daCoByte > 0
            ? "Model giọng nói mới tải được một phần — chọn Tải tiếp trong Cài đặt → Giọng nói để tải nốt"
            : "Cần tải model giọng nói về máy trước (một lần) — chọn Tải về trong Cài đặt → Giọng nói",
      );
      PCA.moCaiDat?.("giong-noi");
      return;
    }
    let stream;
    const ganMic = (deviceId) =>
      navigator.mediaDevices.getUserMedia({
        audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    try {
      stream = await ganMic(cd.micro);
    } catch (e) {
      // Micro đã chọn không còn (rút tai nghe…): thử micro mặc định.
      if (cd.micro && (e?.name === "OverconstrainedError" || e?.name === "NotFoundError")) {
        try {
          stream = await ganMic("");
          PCA.bao("Không thấy micro đã chọn — dùng micro mặc định");
        } catch (e2) {
          return baoLoiMicro(e2);
        }
      } else return baoLoiMicro(e);
    }
    if (!conMo(dich, mo)) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    let rec;
    try {
      rec = new MediaRecorder(stream, MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? { mimeType: "audio/webm;codecs=opus" } : undefined);
    } catch {
      for (const t of stream.getTracks()) t.stop();
      PCA.bao("Không thu âm được trên máy này");
      return;
    }
    const manh = [];
    rec.ondataavailable = (e) => e.data?.size && manh.push(e.data);
    const xongRec = new Promise((r) => (rec.onstop = r));
    rec.start(250);
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    thu = { dich, stream, rec, manh, ctx, analyser, raf: 0, henGio: 0, batDau: performance.now(), xongRec };
    datNhan(dich.nut, "thu");
    api.nap({ id: cd.model }).catch(() => {}); // nạp model trong lúc người dùng nói
    // đồng hồ + giới hạn 2 phút; nút đang thu biến mất (đổi phòng, đóng khung / Cài đặt, tắt nút micro) → hủy
    thu.henGio = setInterval(() => {
      if (!thu) return;
      if (!thu.dich.nut.isConnected || thu.dich.nut.hidden) {
        const ly = thu.dich.nut.isConnected ? " vì đã tắt nút micro" : thu.dich.view ? " vì khung chat đã đổi phòng hoặc đóng" : "";
        dungThu(true).then(() => PCA.bao(`Đã hủy thu âm${ly}`));
        return;
      }
      const giay = Math.floor((performance.now() - thu.batDau) / 1000);
      const gio = thu.dich.nut.querySelector(".nut-noi-gio");
      if (gio) gio.textContent = `${Math.floor(giay / 60)}:${String(giay % 60).padStart(2, "0")}`;
      if (giay >= GIAY_TOI_DA) {
        PCA.bao("Đã đủ 2 phút — đang chuyển thành chữ");
        dungThu(false);
      }
    }, 250);
    // vòng mức âm (không vẽ khi cửa sổ ẩn — lúc đó đã hủy thu)
    const buf = new Uint8Array(analyser.fftSize);
    const ve = () => {
      if (!thu || thu.analyser !== analyser || PCA.cuaSo?.an) return;
      analyser.getByteTimeDomainData(buf);
      let dinh = 0;
      for (const v of buf) dinh = Math.max(dinh, Math.abs(v - 128));
      thu.dich.nut.style.setProperty("--muc-am", Math.min(1, dinh / 64).toFixed(2));
      thu.raf = requestAnimationFrame(ve);
    };
    thu.raf = requestAnimationFrame(ve);
  }

  function baoLoiMicro(e) {
    const ten = e?.name || "";
    if (ten === "NotAllowedError" || ten === "SecurityError")
      PCA.bao("Micro đang bị chặn. Windows: Cài đặt → Quyền riêng tư & bảo mật → Micro → bật cho ứng dụng máy tính (nút trong Cài đặt → Giọng nói).");
    else if (ten === "NotFoundError" || ten === "OverconstrainedError") PCA.bao("Không tìm thấy micro nào — cắm micro / tai nghe rồi thử lại");
    else if (ten === "NotReadableError") PCA.bao("Micro đang bị ứng dụng khác dùng hoặc lỗi trình điều khiển — đóng app đang dùng micro rồi thử lại");
    else PCA.bao(`Không mở được micro (${maHoa(ten || String(e?.message || e))})`);
  }

  // Dừng thu. huy = true: bỏ đoạn vừa thu. Không hủy: giải mã → 16 kHz mono → nhận dạng → chèn chữ.
  async function dungThu(huy) {
    const t = thu;
    if (!t) return;
    thu = null;
    cancelAnimationFrame(t.raf);
    clearInterval(t.henGio);
    const giay = (performance.now() - t.batDau) / 1000;
    // Đổi trạng thái nút ngay khi bấm dừng (MediaRecorder cần vài trăm ms để trả phần cuối): hủy → nút về nghỉ ngay (bấm
    // lại được mở lượt mới); dừng để nhận dạng → "đang chuyển", bấm thêm lúc này không mở lượt thu mới.
    if (huy) datNhan(t.dich.nut, "nghi");
    else {
      dangNhan = t.dich;
      datNhan(t.dich.nut, "nhan");
    }
    try {
      if (t.rec.state !== "inactive") t.rec.stop();
    } catch {
      /* đã dừng */
    }
    await t.xongRec;
    for (const tr of t.stream.getTracks()) tr.stop();
    t.ctx.close().catch(() => {});
    // Đã bấm dừng (không hủy) thì luôn nhận dạng, kể cả khi người dùng đổi phòng / đóng khung ngay sau đó: chữ vẫn về
    // đúng phòng (chenVaoPhong) hoặc vào bộ nhớ tạm.
    if (huy || giay < 0.4) {
      if (!huy) {
        dangNhan = null;
        datNhan(t.dich.nut, "nghi");
        if (giay < 0.4) PCA.bao("Đoạn nói quá ngắn — bấm micro, nói, rồi bấm lần nữa");
      }
      t.dich.xong?.();
      return;
    }
    try {
      const pcm = await giaiMa(new Blob(t.manh, { type: t.rec.mimeType || "audio/webm" }));
      let dinh = 0;
      for (let i = 0; i < pcm.length; i += 1) dinh = Math.max(dinh, Math.abs(pcm[i]));
      if (dinh < 0.01) {
        PCA.bao("Không nghe thấy tiếng — kiểm tra micro (Cài đặt → Giọng nói → Thử nói)");
        return;
      }
      const cd = caiDat();
      const kq = await api.nhanDang({ id: cd.model, pcm, ngonNgu: cd.ngonNgu });
      if (kq?.ok) {
        if (kq.text) t.dich.chen(kq.text);
        else PCA.bao("Không nhận ra chữ nào — nói rõ hơn hoặc gần micro hơn");
      } else xuLyLoiNhanDang(kq);
    } catch (e) {
      PCA.bao(`Không chuyển được thành chữ: ${String(e?.message || e)}`);
    } finally {
      dangNhan = null;
      datNhan(t.dich.nut, "nghi");
      t.dich.xong?.();
    }
  }

  function xuLyLoiNhanDang(kq) {
    const ma = kq?.ma || "";
    if (ma === "chua-tai") {
      PCA.bao("Cần tải model giọng nói về máy trước — Cài đặt → Giọng nói");
      PCA.moCaiDat?.("giong-noi");
    } else if (ma === "thieu-vcredist") {
      PCA.bao("Máy cần cài Microsoft Visual C++ Redistributable (miễn phí, của Microsoft) để chạy nhận dạng — xem Cài đặt → Giọng nói");
      PCA.moCaiDat?.("giong-noi");
    } else PCA.bao(`Không chuyển được thành chữ: ${kq?.loi || "lỗi không rõ"}`);
  }

  // Blob ghi âm → Float32Array 16 kHz mono.
  async function giaiMa(blob) {
    const ac = new AudioContext();
    let ab;
    try {
      ab = await ac.decodeAudioData(await blob.arrayBuffer());
    } finally {
      ac.close().catch(() => {});
    }
    const n = Math.max(1, Math.ceil(ab.duration * TAN_SO));
    const off = new OfflineAudioContext(1, n, TAN_SO);
    const src = off.createBufferSource();
    src.buffer = ab;
    src.connect(off.destination);
    src.start();
    const kq = await off.startRendering();
    return kq.getChannelData(0);
  }

  // ---------------------------------------------------------------- phím tắt
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && (thu || dangMo)) {
        e.preventDefault();
        e.stopPropagation();
        if (dangMo) huyMo();
        if (thu) dungThu(true).then(() => PCA.bao("Đã hủy thu âm"));
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat || (e.key || "").toLowerCase() !== "m") return;
      // Đang mở micro / đang thu: Ctrl+M dừng đúng chỗ đang thu (kể cả nút Thử nói trong Cài đặt) — kể cả khi vừa tắt nút
      // micro.
      if (thu || dangMo) {
        e.preventDefault();
        if (thu) bamMicro(thu.dich);
        return;
      }
      if (!caiDat().bat) return;
      if (document.querySelector(".lop-phu")) return; // hộp thoại đang mở
      // Khung đang có con trỏ gõ phím (vd. vừa kéo thả file vào, hoặc Tab sang) — không có thì khung đang chọn.
      const hienTai = document.activeElement;
      const vf = hienTai && hienTai !== document.body ? [...(PCA.khung?.values?.() || [])].find((v) => v.goc?.contains(hienTai)) : null;
      const k = vf ? null : PCA.khungDangChon?.();
      const view = vf || (k ? PCA.khung.get(k.id) : null);
      const nut = view ? nutCuaView.get(view) : null;
      if (!nut || !nut.isConnected || nut.hidden) return;
      e.preventDefault();
      if (vf && vf.khungId && PCA.bocCuc?.chon !== vf.khungId) PCA.chonKhung?.(vf.khungId);
      nut.click();
    },
    true,
  );

  // ---------------------------------------------------------------- Cài đặt → Giọng nói
  let mucMo = null; // { goc, ve } của mục Cài đặt đang mở
  const mb = (b) => `${Math.round(b / 1e6)} MB`;

  function taoMucCaiDat() {
    const goc = document.createElement("div");
    goc.className = "gn-cai-dat";
    goc.innerHTML = `<label class="gn-hang-bat">
        <input type="checkbox" class="gn-bat" role="switch">
        <span class="gn-hang-chu"><b>Nút micro ở ô soạn tin</b>
          <small>Bấm micro (hoặc Ctrl+M), nói tiếng Việt, bấm lần nữa: chữ hiện vào ô soạn để bạn xem lại rồi gửi. Esc để hủy. Mỗi lần nói tối đa 2 phút.</small></span>
      </label>
      <fieldset class="gn-ds-model">
        <legend>Model nhận dạng (tải về máy một lần)</legend>
        <div class="gn-ds"></div>
      </fieldset>
      <div class="gn-hang">
        <label class="gn-o">Micro
          <select class="gn-micro"><option value="">Micro mặc định của Windows</option></select></label>
        <label class="gn-o">Ngôn ngữ
          <select class="gn-ngon-ngu"><option value="vi">Tiếng Việt</option><option value="tu-dong">Tự nhận ngôn ngữ</option></select>
          <small>Chỉ áp cho Whisper turbo — PhoWhisper luôn nghe tiếng Việt.</small></label>
      </div>
      <div class="gn-thu">
        <button type="button" class="nut-noi gn-nut-thu"></button>
        <span class="gn-ket-qua" role="status">Bấm để thử: nói một câu rồi bấm lần nữa.</span>
      </div>
      <div class="gn-bo-chay" hidden>
        <p class="gn-bo-chay-chu"></p>
        <button type="button" class="nut-phu gn-cai-vc">Tải Microsoft Visual C++ (chính chủ)</button>
      </div>
      <p class="gn-ghi">Micro bị chặn? <button type="button" class="nut-lien-ket gn-mo-quyen">Mở cài đặt micro của Windows</button></p>
      <p class="gn-rieng-tu">Giọng nói được nhận dạng ngay trên máy bạn: không gửi lên mạng, không ghi ra đĩa, không đưa cho AI (chỉ chữ bạn gửi mới tới AI). Model tải một lần từ Hugging Face; từng file được kiểm mã SHA-256. PhoWhisper © VinAI (BSD-3-Clause), Whisper © OpenAI (MIT).</p>`;
    const cd = caiDat();
    const oBat = goc.querySelector(".gn-bat");
    const ds = goc.querySelector(".gn-ds");
    const oMicro = goc.querySelector(".gn-micro");
    const oNgonNgu = goc.querySelector(".gn-ngon-ngu");
    const nutThu = goc.querySelector(".gn-nut-thu");
    const ketQua = goc.querySelector(".gn-ket-qua");
    const khungBoChay = goc.querySelector(".gn-bo-chay");
    nutThu.innerHTML = `${PCA.icon("mic", 18)}<span class="nut-noi-gio" aria-hidden="true"></span><span class="nut-noi-ten">Thử nói</span>`;
    nutThu.dataset.tenNghi = "Thử nói";
    datNhan(nutThu, "nghi");
    oBat.checked = cd.bat;
    oNgonNgu.value = cd.ngonNgu;
    oBat.addEventListener("change", () => {
      caiDat().bat = oBat.checked;
      PCA.luu();
      capNhatHienNut();
    });
    oNgonNgu.addEventListener("change", () => {
      caiDat().ngonNgu = oNgonNgu.value === "tu-dong" ? "tu-dong" : "vi";
      PCA.luu();
    });
    oMicro.addEventListener("change", () => {
      caiDat().micro = oMicro.value;
      PCA.luu();
    });
    goc.querySelector(".gn-cai-vc").addEventListener("click", () => api.caiVcredist());
    goc.querySelector(".gn-mo-quyen").addEventListener("click", () => api.moQuyenMicro());
    const CHU_THU = "Bấm để thử: nói một câu rồi bấm lần nữa.";
    nutThu.addEventListener("click", () => {
      let coChu = false;
      const dich = {
        nut: nutThu,
        chen: (t) => {
          coChu = true;
          ketQua.textContent = `“${vietHoaDauCau(t)}”`;
        },
        // lượt thu xong mà không có chữ (hủy, im lặng, lỗi…): bỏ dòng "Đang nghe…"
        xong: () => {
          if (!coChu) ketQua.textContent = CHU_THU;
        },
      };
      bamMicro(dich).then(() => {
        if (thu?.dich === dich) ketQua.textContent = "Đang nghe… bấm lần nữa để dừng.";
      });
    });

    // Đổi model: chỉ đổi viền thẻ đang chọn (không dựng lại danh sách — giữ chỗ con trỏ phím mũi tên).
    ds.addEventListener("change", (e) => {
      const r = e.target.closest("input[name='gn-model']");
      if (!r) return;
      caiDat().model = r.value;
      PCA.luu();
      for (const t of ds.querySelectorAll(".gn-the")) t.classList.toggle("chon", t.dataset.id === r.value);
    });
    ds.addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-viec]");
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.viec === "tai") {
        const kq = await api.tai({ id });
        if (!kq?.ok) PCA.bao(kq?.loi || "Không tải được");
        await lamMoi();
        ve();
      } else if (b.dataset.viec === "huy") {
        await api.huyTai();
      } else if (b.dataset.viec === "xoa") {
        const caiDo = !modelTT(id)?.daTai;
        if (!confirm(caiDo ? "Xóa phần model đã tải dở khỏi máy?" : "Xóa model này khỏi máy? (tải lại được bất cứ lúc nào)")) return;
        const kq = await api.xoa({ id });
        if (!kq?.ok) PCA.bao(kq?.loi || "Không xóa được");
        await lamMoi();
        ve();
      }
    });

    // Một thẻ ở trạng thái nào: "xong" | "tai" (đang tải) | "do" (tải dở, còn dữ liệu trên đĩa) | "chua".
    const loaiThe = (m) => (m.daTai ? "xong" : m.dangTai ? "tai" : m.daCoByte > 0 ? "do" : "chua");
    const chuTienDo = (td) => {
      const pt = Math.floor((td.daTai / Math.max(1, td.tong)) * 100);
      return { pt, chu: `Đang tải ${pt}% (${mb(td.daTai)} / ${mb(td.tong)})` };
    };

    // Tiến độ tải (~5 lần mỗi giây): chỉ sửa số và thanh tiến độ tại chỗ — dựng lại cả danh sách sẽ thay nút Hủy giữa lúc
    // đang bấm (mất cú bấm) và làm mất chỗ con trỏ phím. Trả về false nếu thẻ cần vẽ lại.
    function capNhatTienDo(id) {
      const m = modelTT(id);
      const the = [...ds.querySelectorAll(".gn-the")].find((t) => t.dataset.id === id);
      if (!m?.dangTai || !the || the.dataset.loai !== "tai") return false;
      const { pt, chu } = chuTienDo(m.dangTai);
      const pr = the.querySelector("progress");
      const tt = the.querySelector(".gn-tt");
      if (!pr || !tt) return false;
      pr.value = pt;
      tt.textContent = chu;
      return true;
    }

    function ve() {
      const cdc = caiDat();
      const dm = trangThai?.danhMuc || [];
      ds.innerHTML = dm
        .map((m) => {
          const td = m.dangTai;
          const loai = loaiThe(m);
          const pt = td ? chuTienDo(td).pt : 0;
          const tt =
            loai === "xong"
              ? "Đã tải về máy ✓"
              : loai === "tai"
                ? chuTienDo(td).chu
                : loai === "do"
                  ? `Đã tải ${mb(m.daCoByte)} / ${m.mb} MB — tải tiếp được`
                  : "Chưa tải";
          const nut =
            loai === "xong"
              ? `<button type="button" class="nut-phu" data-viec="xoa" data-id="${m.id}">Xóa</button>`
              : loai === "tai"
                ? `<button type="button" class="nut-phu" data-viec="huy" data-id="${m.id}">Hủy</button>`
                : loai === "do"
                  ? `<button type="button" class="nut-chinh" data-viec="tai" data-id="${m.id}">Tải tiếp</button><button type="button" class="nut-phu" data-viec="xoa" data-id="${m.id}">Xóa phần đã tải</button>`
                  : `<button type="button" class="nut-chinh" data-viec="tai" data-id="${m.id}">Tải về (${m.mb} MB)</button>`;
          return `<div class="gn-the${m.id === cdc.model ? " chon" : ""}" data-id="${m.id}" data-loai="${loai}">
            <label class="gn-the-chon"><input type="radio" name="gn-model" value="${m.id}"${m.id === cdc.model ? " checked" : ""}>
              <span class="gn-the-chu"><b>${maHoa(m.ten)}</b><small>${maHoa(m.moTa)}</small>
                <span class="gn-tt${m.daTai ? " xong" : ""}">${maHoa(tt)}</span>
                ${td ? `<progress max="100" value="${pt}" aria-label="Tiến độ tải ${maHoa(m.ten)}"></progress>` : ""}</span></label>
            <div class="gn-the-nut">${nut}</div></div>`;
        })
        .join("");
      const bc = trangThai?.boChay;
      khungBoChay.hidden = bc?.ma !== "thieu-vcredist";
      if (!khungBoChay.hidden)
        goc.querySelector(".gn-bo-chay-chu").textContent =
          "Windows trên máy này thiếu Microsoft Visual C++ Redistributable (2015–2022, x64) — thư viện miễn phí của Microsoft mà bộ nhận dạng cần. Bấm nút dưới để tải bộ cài chính chủ, chạy nó, rồi thử lại.";
    }

    async function veMicro() {
      try {
        const ds2 = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
        const chon = caiDat().micro;
        oMicro.innerHTML =
          `<option value="">Micro mặc định của Windows</option>` +
          ds2.map((d, i) => `<option value="${maHoa(d.deviceId)}">${maHoa(d.label || `Micro ${i + 1}`)}</option>`).join("") +
          (chon && !ds2.some((d) => d.deviceId === chon) ? `<option value="${maHoa(chon)}">Micro đã chọn (đang không cắm)</option>` : "");
        oMicro.value = chon;
      } catch {
        /* không liệt kê được: giữ mặc định */
      }
    }

    mucMo = { goc, ve, capNhatTienDo };
    ve();
    lamMoi().then(() => goc.isConnected && ve());
    veMicro();
    return goc;
  }

  api.onTienDo((d) => {
    if (!d || typeof d !== "object") return;
    const m = trangThai?.danhMuc?.find((x) => x.id === d.id);
    const ketThuc = !!(d.xong || d.loi || d.huy);
    if (m) {
      m.dangTai = ketThuc ? null : { daTai: d.daTai, tong: d.tong };
      if (d.xong) m.daTai = true;
    }
    if (d.xong) {
      PCA.bao("Đã tải xong model giọng nói — bấm micro ở ô soạn tin (hoặc Ctrl+M) để nói");
    } else if (d.loi) PCA.bao(`Tải model giọng nói không xong: ${d.loi}`);
    const moVa = () => mucMo?.goc.isConnected && !PCA.cuaSo?.an;
    if (ketThuc) {
      lamMoi().then(() => {
        // Hủy: gọi đúng tên nút thẻ sẽ hiện (còn phần đã tải → "Tải tiếp", chưa có byte nào → "Tải về").
        if (d.huy) PCA.bao(modelTT(d.id)?.daCoByte > 0 ? "Đã dừng tải — bấm Tải tiếp để tải phần còn lại, hoặc Xóa phần đã tải" : "Đã dừng tải");
        if (moVa()) mucMo.ve();
      });
    } else if (moVa() && !mucMo.capNhatTienDo(d.id)) mucMo.ve();
  });

  PCA.mucCaiDatThem?.push({ id: "giong-noi", ten: "Giọng nói", icon: "mic", thuTu: 75, tao: taoMucCaiDat });
  PCA.khiTaoKhung?.add((view) => ganNut(view));
  // Ẩn cửa sổ lúc đang mở micro / đang thu: hủy; báo khi người dùng quay lại (lúc ẩn không ai thấy thông báo).
  let baoHuyKhiHien = false;
  PCA.khiAnCuaSo?.add(() => {
    if (dangMo) huyMo();
    if (thu) {
      baoHuyKhiHien = true;
      dungThu(true);
    }
  });
  PCA.khiHienLai?.add(() => {
    if (baoHuyKhiHien) {
      baoHuyKhiHien = false;
      PCA.bao("Đã hủy thu âm vì cửa sổ bị ẩn trong lúc đang nghe");
    }
    if (mucMo?.goc.isConnected) mucMo.ve();
  });
  // Cho bộ kiểm thử / mô-đun khác.
  PCA.giongNoi = { dangThu: () => !!thu, dangNhan: () => !!dangNhan, lamMoi };
})();
