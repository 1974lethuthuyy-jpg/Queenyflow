// Nói thay gõ (mô-đun giao diện) — nút micro ở ô soạn tin của mỗi khung chat, phím Ctrl+M, mục "Giọng nói" trong Cài
// đặt. Tiến trình chính: giong-noi.js (window.api.giongNoi). Thu âm bằng MediaRecorder, dừng thì giải mã và đổi về 16 kHz
// mono (OfflineAudioContext), gửi Float32Array sang tiến trình chính để Whisper nhận dạng NGAY TRÊN MÁY; chữ nhận được
// chèn vào chỗ con trỏ trong ô soạn. Âm thanh chỉ ở bộ nhớ — không lưu, không gửi đi đâu.
// Cửa sổ bị ẩn (khay / thu nhỏ) trong lúc thu: hủy thu âm (không bao giờ thu khi không ai nhìn thấy).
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
  const nutCuaView = new WeakMap(); // view (KhungChat) → nút
  const dsView = new Set();

  function ganNut(view) {
    const hang = view.goc?.querySelector(".hang-nut");
    if (!hang || nutCuaView.has(view)) return;
    const nut = document.createElement("button");
    nut.type = "button";
    nut.className = "nut-noi";
    nut.setAttribute("aria-pressed", "false");
    nut.innerHTML = `${PCA.icon("mic", 18)}<span class="nut-noi-gio" aria-hidden="true"></span><span class="an-chu nut-noi-ten">Nói thay gõ</span>`;
    datNhan(nut, "nghi");
    nut.addEventListener("click", () => bamMicro({ nut, chen: (t) => chenVaoO(view, t), view }));
    hang.insertBefore(nut, hang.querySelector(".nut-dung") || hang.querySelector(".nut-gui"));
    nutCuaView.set(view, nut);
    dsView.add(view);
    nut.hidden = !caiDat().bat;
  }

  function capNhatHienNut() {
    const bat = caiDat().bat;
    for (const v of [...dsView]) {
      const nut = nutCuaView.get(v);
      if (!nut || !nut.isConnected) {
        dsView.delete(v);
        continue;
      }
      nut.hidden = !bat;
    }
  }

  // nghi | thu | nhan — nhãn, tiêu đề, trạng thái cho trình đọc màn hình
  function datNhan(nut, tt) {
    nut.classList.toggle("dang-thu", tt === "thu");
    nut.classList.toggle("dang-nhan", tt === "nhan");
    nut.setAttribute("aria-pressed", tt === "thu" ? "true" : "false");
    nut.title =
      tt === "thu" ? "Đang nghe… bấm để dừng và chuyển thành chữ (Ctrl+M) · Esc để hủy" : tt === "nhan" ? "Đang chuyển giọng nói thành chữ…" : "Nói thay gõ (Ctrl+M)";
    const ten = nut.querySelector(".nut-noi-ten");
    if (ten) ten.textContent = tt === "thu" ? "Dừng nói" : tt === "nhan" ? "Đang chuyển thành chữ" : nut.dataset.tenNghi || "Nói thay gõ";
    if (tt !== "thu") {
      const gio = nut.querySelector(".nut-noi-gio");
      if (gio) gio.textContent = "";
      nut.style.removeProperty("--muc-am");
    }
  }

  // Chèn chữ vào chỗ con trỏ của ô soạn (tự thêm dấu cách hai bên khi cần), báo "input" để ô tự giãn và gợi ý @ cập nhật.
  function chenVaoO(view, text) {
    const o = view.e?.["o-nhap"];
    if (!o || !o.isConnected) {
      PCA.bao(`Khung soạn đã đóng — chữ nhận được: ${text}`);
      return;
    }
    const a = o.selectionStart ?? o.value.length;
    const b = o.selectionEnd ?? a;
    const truoc = o.value.slice(0, a);
    const sau = o.value.slice(b);
    const chen = `${truoc && !/\s$/.test(truoc) ? " " : ""}${text}${sau && !/^\s/.test(sau) ? " " : ""}`;
    o.value = truoc + chen + sau;
    const vt = (truoc + chen).length;
    o.focus();
    o.setSelectionRange(vt, vt);
    o.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // ---------------------------------------------------------------- thu âm
  let thu = null; // { dich, stream, rec, manh, ctx, analyser, raf, henGio, batDau, xongRec: Promise }
  let dangNhan = null; // dich đang chờ chữ

  async function bamMicro(dich) {
    if (dangNhan) {
      PCA.bao("Đang chuyển đoạn nói trước thành chữ — đợi một chút");
      return;
    }
    if (thu) {
      const cung = thu.dich.nut === dich.nut;
      await dungThu(!cung);
      if (cung) return;
    }
    await batDauThu(dich);
  }

  async function batDauThu(dich) {
    const cd = caiDat();
    await lamMoi();
    const m = modelTT(cd.model);
    if (!m?.daTai) {
      PCA.bao(m?.dangTai ? "Model giọng nói đang tải về — đợi tải xong rồi bấm micro" : "Cần tải model giọng nói về máy trước (một lần) — chọn Tải về trong Cài đặt → Giọng nói");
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
    if (PCA.cuaSo?.an) {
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
    // đồng hồ + giới hạn 2 phút
    thu.henGio = setInterval(() => {
      if (!thu) return;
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
    // Đổi trạng thái nút ngay khi bấm dừng (MediaRecorder cần vài trăm ms để trả phần cuối); bấm thêm lúc này không mở
    // lượt thu mới.
    if (!huy) {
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
    if (huy || !t.dich.nut.isConnected || giay < 0.4) {
      dangNhan = null;
      datNhan(t.dich.nut, "nghi");
      if (!huy && giay < 0.4) PCA.bao("Đoạn nói quá ngắn — bấm micro, nói, rồi bấm lần nữa");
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
      if (e.key === "Escape" && thu) {
        e.preventDefault();
        e.stopPropagation();
        dungThu(true).then(() => PCA.bao("Đã hủy thu âm"));
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat || (e.key || "").toLowerCase() !== "m") return;
      if (!caiDat().bat) return;
      // Đang thu: Ctrl+M dừng đúng chỗ đang thu (kể cả nút Thử nói trong Cài đặt).
      if (thu) {
        e.preventDefault();
        bamMicro(thu.dich);
        return;
      }
      if (document.querySelector(".lop-phu")) return; // hộp thoại đang mở
      const k = PCA.khungDangChon?.();
      const view = k ? PCA.khung.get(k.id) : null;
      const nut = view ? nutCuaView.get(view) : null;
      if (!nut || !nut.isConnected || nut.hidden) return;
      e.preventDefault();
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
    nutThu.addEventListener("click", () => {
      const dich = {
        nut: nutThu,
        chen: (t) => {
          ketQua.textContent = `“${t}”`;
        },
      };
      bamMicro(dich).then(() => {
        if (thu?.dich === dich) ketQua.textContent = "Đang nghe… bấm lần nữa để dừng.";
      });
    });

    ds.addEventListener("change", (e) => {
      const r = e.target.closest("input[name='gn-model']");
      if (!r) return;
      caiDat().model = r.value;
      PCA.luu();
      ve();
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
        if (!confirm("Xóa model này khỏi máy? (tải lại được bất cứ lúc nào)")) return;
        const kq = await api.xoa({ id });
        if (!kq?.ok) PCA.bao(kq?.loi || "Không xóa được");
        await lamMoi();
        ve();
      }
    });

    function ve() {
      const cdc = caiDat();
      const dm = trangThai?.danhMuc || [];
      ds.innerHTML = dm
        .map((m) => {
          const td = m.dangTai;
          const pt = td ? Math.floor((td.daTai / Math.max(1, td.tong)) * 100) : 0;
          const tt = m.daTai ? "Đã tải về máy ✓" : td ? `Đang tải ${pt}% (${mb(td.daTai)} / ${mb(td.tong)})` : "Chưa tải";
          const nut = m.daTai
            ? `<button type="button" class="nut-phu" data-viec="xoa" data-id="${m.id}">Xóa</button>`
            : td
              ? `<button type="button" class="nut-phu" data-viec="huy" data-id="${m.id}">Hủy</button>`
              : `<button type="button" class="nut-chinh" data-viec="tai" data-id="${m.id}">Tải về (${m.mb} MB)</button>`;
          return `<div class="gn-the${m.id === cdc.model ? " chon" : ""}" data-id="${m.id}">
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

    mucMo = { goc, ve };
    ve();
    lamMoi().then(() => goc.isConnected && ve());
    veMicro();
    return goc;
  }

  api.onTienDo((d) => {
    if (!d || typeof d !== "object") return;
    const m = trangThai?.danhMuc?.find((x) => x.id === d.id);
    if (m) {
      m.dangTai = d.xong || d.loi || d.huy ? null : { daTai: d.daTai, tong: d.tong };
      if (d.xong) m.daTai = true;
    }
    if (d.xong) {
      PCA.bao("Đã tải xong model giọng nói — bấm micro ở ô soạn tin (hoặc Ctrl+M) để nói");
      lamMoi().then(() => mucMo?.goc.isConnected && mucMo.ve());
    } else if (d.loi) PCA.bao(`Tải model giọng nói không xong: ${d.loi}`);
    else if (d.huy) PCA.bao("Đã dừng tải — bấm Tải về để tải tiếp phần còn lại");
    if (mucMo?.goc.isConnected && !PCA.cuaSo?.an) mucMo.ve();
  });

  PCA.mucCaiDatThem?.push({ id: "giong-noi", ten: "Giọng nói", icon: "mic", thuTu: 75, tao: taoMucCaiDat });
  PCA.khiTaoKhung?.add((view) => ganNut(view));
  PCA.khiAnCuaSo?.add(() => {
    if (thu) dungThu(true).then(() => PCA.bao("Đã hủy thu âm vì cửa sổ bị ẩn"));
  });
  PCA.khiHienLai?.add(() => mucMo?.goc.isConnected && mucMo.ve());
  // Cho bộ kiểm thử / mô-đun khác.
  PCA.giongNoi = { dangThu: () => !!thu, dangNhan: () => !!dangNhan, lamMoi };
})();
