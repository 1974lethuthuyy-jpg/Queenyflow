// Khung phòng chat (nhóm hoặc riêng): đầy đủ sức mạnh — model, mức nỗ lực, thư mục, mức quyền, điều khiển máy tính,
// tiến độ trực tiếp, nối phiên, dịch/tóm tắt.
(function () {
  const PCA = window.PCA;
  const { AI, el, maHoa, maMoi, gio, $ } = PCA;

  const MO_TA_QUYEN = {
    chat: "chat only — tools are disabled in this room; just reply with text.",
    doc: "read-only — you may read and search files in the working folder(s) and look things up on the web, but you must not modify anything.",
    sua: "you may read and edit files inside the working folder(s) and run the commands your tool allows; ask before anything outside them.",
    toan: "FULL ACCESS — the user has granted you full control of this computer: you may run any command, edit any file, install and use programs. Still double-check destructive or irreversible actions.",
  };
  const TEN_QUYEN = { chat: "💬 Chỉ trò chuyện", doc: "👁 Chỉ đọc", sua: "✏️ Sửa file trong thư mục", toan: "⚡ Toàn quyền" };
  const TEN_EFFORT = { "": "Mặc định", low: "Thấp", medium: "Vừa", high: "Cao", xhigh: "Rất cao", max: "Tối đa", ultra: "Siêu cao" };
  PCA.TEN_QUYEN = TEN_QUYEN;
  PCA.TEN_EFFORT = TEN_EFFORT;

  const GOI_Y_NHOM = [
    "@all Mỗi bạn tự giới thiệu ngắn gọn bản thân nhé",
    "@claude với @gemini tranh luận: nên học Python hay JavaScript trước?",
    "@gpt nghĩ 5 ý tưởng video TikTok, rồi nhờ @claude chọn ý hay nhất",
    "Giải thích blockchain cho học sinh lớp 8",
  ];
  const GOI_Y_RIENG = ["Tóm tắt giúp mình nội dung thư mục này", "Viết một script Python đổi tên hàng loạt file ảnh", "Giải thích đoạn code mình sắp dán", "Lên kế hoạch học tiếng Anh 30 ngày"];

  // ---------------------------------------------------------------- tiện ích phòng
  function chuanHoaPhong(p) {
    p.loai ??= "chat";
    p.thanhVien ??= {};
    p.tinNhan ??= [];
    p.thuMuc ??= null;
    p.thuMucThem ??= [];
    p.quyen ??= "chat";
    p.mayTinh ??= { trinhDuyet: false, manHinh: false };
    p.phien ??= {};
    return p;
  }
  PCA.chuanHoaPhong = chuanHoaPhong;

  function timNhac(text, phong, boQua) {
    const ds = new Set();
    const re = /(^|[^\w@])@(claude|gemini|gpt|chatgpt|codex|all|tatca)\b/gi;
    let m;
    while ((m = re.exec(text))) {
      let t = m[2].toLowerCase();
      if (t === "chatgpt" || t === "codex") t = "gpt";
      if (t === "all" || t === "tatca") PCA.aiTrongPhong(phong).forEach((id) => ds.add(id));
      else ds.add(t);
    }
    return [...ds].filter((id) => id !== boQua && PCA.aiTrongPhong(phong).includes(id));
  }

  function tomTatBuoc(t) {
    if (!t.buoc?.length) return "";
    const ds = t.buoc.slice(0, 8).map((b) => `${b.ten}${b.moTa ? `: ${b.moTa}` : ""}${b.trangThai === "loi" ? " (failed)" : ""}`);
    return `\n(${AI[t.tu]?.ten ?? t.tu} used tools: ${ds.join("; ")}${t.buoc.length > 8 ? `; +${t.buoc.length - 8} more` : ""})`;
  }

  function dongLichSu(t, tenNguoi) {
    const ten = t.tu === "nguoi" ? tenNguoi : AI[t.tu]?.ten ?? t.tu;
    return `[${ten}]: ${String(t.text).slice(0, 4000)}${tomTatBuoc(t)}`;
  }

  function boiCanh(p, id) {
    const cd = PCA.duLieu.caiDat;
    const tenNguoi = cd.tenNguoiDung || "User";
    const quyen = p.quyen || "chat";
    const ais = PCA.aiTrongPhong(p).map((x) => AI[x].ten);
    const dong = [`You are ${AI[id].ten}, an AI assistant inside the desktop app "Phong chat AI" running on the user's computer (${window.api.nenTang === "win32" ? "Windows" : window.api.nenTang}).`];
    if (p.rieng) dong.push(`This is a private one-on-one chat between you and the user (${tenNguoi}).`);
    else dong.push(`This is a group chat. Participants: the human user (${tenNguoi}) and these AIs: ${ais.join(", ")}.`);
    dong.push(`What you may do in this room: ${MO_TA_QUYEN[quyen]}`);
    if (quyen !== "chat") {
      if (p.thuMuc) dong.push(`Working folder: ${p.thuMuc}${p.thuMucThem?.length ? ` (extra folders: ${p.thuMucThem.join(", ")})` : ""}`);
      else dong.push("No working folder was chosen; you start in an empty scratch folder.");
      if (p.mayTinh?.trinhDuyet) dong.push('You also have browser-control tools (MCP server "trinh-duyet", Playwright): open pages, click, type, read content.');
      if (p.mayTinh?.manHinh) dong.push('You also have Windows desktop-control tools (MCP server "man-hinh", Windows-MCP): screenshots, mouse, keyboard, launching apps.');
    }
    dong.push("Rules:");
    dong.push("- Reply in the language the user writes in (usually Vietnamese). Be natural and reasonably concise, like a chat message. Use Markdown when it helps.");
    dong.push("- Speak only for yourself. Never write lines for other participants and never start your reply with your own name.");
    if (!p.rieng) dong.push("- To ask another AI for input, mention it with @claude, @gemini or @gpt — only when genuinely useful, never yourself. Other AIs may work in the same folder: don't undo their work without saying so.");
    if (quyen !== "chat") dong.push("- When you used tools, end with a short summary of what you did (files changed, commands run, results).");
    dong.push("- Only do irreversible things (deleting data, sending messages, purchases, publishing) when the user clearly asked for them.");
    return { dong, tenNguoi };
  }

  // Prompt đầy đủ (lần đầu / phiên mất) hoặc chỉ phần mới (nối phiên).
  function taoPrompt(p, id, kieu, den = 0) {
    const { dong, tenNguoi } = boiCanh(p, id);
    const eng = PCA.engine[PCA.duLieu.caiDat.ai[id]?.engine] || {};
    const gioiHan = eng.gioiHanPrompt ? Math.max(4000, eng.gioiHanPrompt - 3000) : 60000;
    const ds = [];
    let tong = 0;
    const nguon = kieu === "tiep" ? p.tinNhan.slice(den) : p.tinNhan;
    for (let i = nguon.length - 1; i >= 0 && ds.length < 40; i--) {
      const t = nguon[i];
      if (t.loi) continue;
      if (kieu === "tiep" && t.tu === id) continue;
      const d = dongLichSu(t, tenNguoi);
      tong += d.length;
      if (tong > gioiHan) break;
      ds.unshift(d);
    }
    if (kieu === "tiep") {
      if (!ds.length) {
        const cuoi = p.tinNhan.filter((t) => !t.loi).slice(-3);
        ds.push(...cuoi.map((t) => dongLichSu(t, tenNguoi)));
      }
      return [
        "New messages in this chat since your last reply (oldest first):",
        ds.join("\n\n"),
        "",
        `(Room settings now — ${dong.slice(2, 4).join(" ")})`,
        `Now write ${AI[id].ten}'s next message.`,
      ].join("\n");
    }
    return [...dong, "", "Conversation so far (oldest first):", ds.join("\n\n"), "", `Now write ${AI[id].ten}'s next message.`].join("\n");
  }

  function lamSachTraLoi(text, id) {
    return String(text ?? "")
      .replace(new RegExp(`^\\s*\\[?${AI[id].ten}\\]?\\s*:\\s*`, "i"), "")
      .trim();
  }

  // ---------------------------------------------------------------- chạy hội thoại (theo phòng)
  function henCapNhatLive(phongId) {
    const run = PCA.chay.get(phongId);
    if (!run || run.henVe) return;
    run.henVe = requestAnimationFrame(() => {
      run.henVe = null;
      PCA.capNhatPhong(phongId, "live");
    });
  }

  function xuLySuKien(phongId, run, ev) {
    const l = run.live;
    if (!l) return;
    if (ev.loai === "chu") l.chu = ev.text;
    else if (ev.loai === "buoc") {
      const cu = l.buoc.find((b) => b.id === ev.id);
      if (cu) {
        if (ev.ten) cu.ten = ev.ten;
        if (ev.moTa) cu.moTa = ev.moTa;
        if (ev.trangThai) cu.trangThai = ev.trangThai;
        if (ev.ketQua) cu.ketQua = ev.ketQua;
      } else {
        l.buoc.push({ id: ev.id, ten: ev.ten || "Công cụ", moTa: ev.moTa || "", trangThai: ev.trangThai || "dang", ketQua: ev.ketQua || "", phu: !!ev.phu });
        if (l.buoc.length > 400) l.buoc.splice(0, l.buoc.length - 400);
      }
    } else if (ev.loai === "ghi-chu") l.ghiChu = ev.text;
    else if (ev.loai === "suy-nghi") l.suyNghi = ev.text;
    else if (ev.loai === "viec") l.viec = ev.ds;
    else if (ev.loai === "thong-tin") l.model = [ev.model, ev.effort].filter(Boolean).join(" · ");
    henCapNhatLive(phongId);
  }

  async function hoiMotAi(p, id, run) {
    run.aiDangLam = id;
    run.ma = maMoi();
    run.live = { id, chu: "", buoc: [], ghiChu: "", suyNghi: "", viec: null, batDauLuc: Date.now(), model: PCA.nhanModel(id) };
    PCA.yeuCau.set(run.ma, { onSuKien: (ev) => xuLySuKien(p.id, run, ev) });
    PCA.capNhatPhong(p.id, "live");
    await PCA.luuNgay();
    const phien = p.phien?.[id];
    const coPhien = !!(phien?.id && (phien.thuMuc || null) === (p.thuMuc || null));
    try {
      return await window.api.hoi({
        id,
        maYeuCau: run.ma,
        phong: { id: p.id, thuMuc: p.thuMuc, thuMucThem: p.thuMucThem || [], quyen: p.quyen || "chat", mayTinh: p.mayTinh || {}, phien: coPhien ? phien.id : null },
        promptDayDu: taoPrompt(p, id, "day-du"),
        promptTiep: coPhien ? taoPrompt(p, id, "tiep", phien.den) : null,
      });
    } finally {
      PCA.yeuCau.delete(run.ma);
    }
  }

  PCA.chayHangDoi = async (phongId, hangDoi) => {
    const p = PCA.phong(phongId);
    if (!p || PCA.chay.get(phongId)?.dangBan) return;
    const run = { dangBan: true, daBamDung: false, ma: null, aiDangLam: null, live: null };
    PCA.chay.set(phongId, run);
    PCA.capNhatPhong(phongId, "chay");
    const toiDa = Number(PCA.duLieu.caiDat.soLuotTuDongToiDa ?? 4);
    let tuDong = 0;
    try {
      while (hangDoi.length && !run.daBamDung) {
        const id = hangDoi.shift();
        const kq = await hoiMotAi(p, id, run);
        const live = run.live;
        run.live = null;
        if (kq?.daDung || run.daBamDung) {
          if (live?.buoc?.length || live?.chu) {
            p.tinNhan.push({ id: maMoi(), tu: id, text: `${(live.chu || "").trim()}\n\n_(đã dừng giữa chừng)_`.trim(), luc: Date.now(), buoc: gonBuoc(live.buoc), dung: true });
          }
          break;
        }
        const tin = {
          id: maMoi(),
          tu: id,
          text: kq?.ok ? lamSachTraLoi(kq.text, id) : kq?.text || "Lỗi không rõ.",
          luc: Date.now(),
          loi: !kq?.ok,
          buoc: gonBuoc(live?.buoc),
          model: kq?.model ? [kq.model, PCA.duLieu.caiDat.ai[id]?.effort].filter(Boolean).join(" · ") : live?.model || "",
          thoiGian: live ? Math.round((Date.now() - live.batDauLuc) / 1000) : 0,
        };
        if (tin.loi) tin.thuLai = id;
        p.tinNhan.push(tin);
        if (kq?.ok && kq.phien) p.phien[id] = { id: kq.phien, den: p.tinNhan.length, thuMuc: p.thuMuc || null };
        PCA.luu();
        PCA.capNhatPhong(phongId, "tin");
        if (tin.loi) continue;
        tuDichNeuCan(p, tin);
        for (const ke of timNhac(tin.text, p, id)) {
          if (tuDong >= toiDa) break;
          if (!hangDoi.includes(ke)) {
            hangDoi.push(ke);
            tuDong++;
          }
        }
      }
    } finally {
      PCA.chay.delete(phongId);
      PCA.capNhatPhong(phongId, "chay");
    }
  };

  function gonBuoc(ds) {
    return (ds || []).slice(-300).map((b) => ({ ten: b.ten, moTa: b.moTa, trangThai: b.trangThai === "dang" ? "xong" : b.trangThai, ketQua: b.ketQua || "" }));
  }

  async function tuDichNeuCan(p, tin) {
    if (!(await PCA.nenTuDich(tin.text))) return;
    PCA.xepDich(async () => {
      const kq = await window.api.dich.chay({ ma: maMoi(), loai: "dich", text: tin.text });
      if (kq?.ok) {
        tin.dich = { ...(tin.dich || {}), dich: { text: kq.text, nguon: kq.nguon } };
        tin.moDich = "dich";
        PCA.luu();
        PCA.capNhatPhong(p.id, "tin");
      }
    });
  }

  PCA.guiTinChat = (phongId, textGoc) => {
    const text = String(textGoc || "").trim();
    const p = PCA.phong(phongId);
    if (!text || !p || PCA.chay.get(phongId)?.dangBan) return false;
    const trong = PCA.aiTrongPhong(p);
    if (!trong.length) {
      PCA.moHopKetNoi();
      return false;
    }
    p.tinNhan.push({ id: maMoi(), tu: "nguoi", text, luc: Date.now() });
    if (p.ten === "Phòng chat mới") p.ten = text.replace(/@\w+/g, "").trim().slice(0, 40) || "Phòng chat";
    PCA.luu();
    PCA.capNhatPhong(phongId, "tin");
    let hangDoi = p.rieng ? [p.rieng] : timNhac(text, p);
    if (!hangDoi.length) {
      const md = PCA.duLieu.caiDat.aiMacDinh;
      hangDoi = [trong.includes(md) ? md : trong[0]];
    }
    PCA.chayHangDoi(phongId, hangDoi);
    return true;
  };

  PCA.dungPhong = (phongId) => {
    const run = PCA.chay.get(phongId);
    if (!run) return;
    run.daBamDung = true;
    window.api.dung(run.ma);
  };

  // ---------------------------------------------------------------- view
  class KhungChat {
    constructor(khungId, phongId) {
      this.khungId = khungId;
      this.phongId = phongId;
      this.goc = $("#mau-khung-chat").content.firstElementChild.cloneNode(true);
      this.e = {};
      for (const ten of ["ten-phong", "thanh-vien", "nut-tach", "nut-dong-khung", "nut-thu-muc", "ten-thu-muc", "chon-quyen", "bat-trinh-duyet", "bat-man-hinh", "luong-tin", "goi-y", "chip-gui", "o-nhap", "nut-dung", "nut-gui", "bieu-tuong-phong", "canh-bao-quyen"]) {
        this.e[ten] = this.goc.querySelector(`.${ten}`);
      }
      this.chonGoiY = 0;
      this.ganSuKien();
      PCA.ganKeoTha(this);
      if (this.phong) chuanHoaPhong(this.phong);
      this.ve();
      this.henDongHo = setInterval(() => this.capNhatDongHoLive(), 1000);
    }

    get phong() {
      return PCA.phong(this.phongId);
    }

    huy() {
      clearInterval(this.henDongHo);
    }

    capNhat(loai) {
      if (loai === "live") return this.veLive();
      if (loai === "chay") {
        this.capNhatNut();
        return this.veLuong();
      }
      if (loai === "dau") return this.veDau();
      if (loai === "tin") return this.veLuong();
      this.ve();
    }

    ve() {
      this.veDau();
      this.veCongCu();
      this.veChipGui();
      this.veLuong();
      this.capNhatNut();
    }

    veDau() {
      const p = this.phong;
      if (!p) return;
      this.e["ten-phong"].value = p.ten;
      this.e["bieu-tuong-phong"].innerHTML = p.rieng ? PCA.avatar(p.rieng, "nho") : "💬";
      const tv = this.e["thanh-vien"];
      tv.textContent = "";
      const ds = p.rieng ? [p.rieng] : PCA.aiDangBat();
      for (const id of ds) {
        const nghi = !p.rieng && p.thanhVien?.[id] === false;
        const nhan = PCA.nhanModel(id);
        const chip = el("button", `chip-tv${nghi ? " tat" : ""}`, `${PCA.avatar(id)}<span>${AI[id].ten}</span>${nhan ? `<small>${maHoa(nhan)}</small>` : ""}<span class="mui-xuong">▾</span>`);
        chip.type = "button";
        chip.title = `${AI[id].ten}: chọn model, mức nỗ lực${p.rieng ? "" : ", có mặt trong phòng"}`;
        chip.addEventListener("click", () => this.moChonModel(chip, id));
        tv.appendChild(chip);
      }
      const nhieu = PCA.bocCuc.khung.length > 1;
      this.e["nut-dong-khung"].hidden = !nhieu;
      this.e["nut-tach"].hidden = PCA.bocCuc.khung.length >= PCA.TOI_DA_KHUNG;
    }

    moChonModel(neo, id) {
      const p = this.phong;
      const cd = PCA.duLieu.caiDat.ai[id];
      const eng = PCA.engine[cd.engine] || { models: [["", "Mặc định"]], efforts: [""] };
      const hop = el("div", "pop-model");
      const coModel = eng.models.some(([v]) => v === (cd.model || ""));
      hop.innerHTML = `<div class="pop-dau">${PCA.avatar(id)}<div><b>${AI[id].ten}</b><br><small>${maHoa(eng.ten || "")}</small></div></div>
        <label>Model<select class="pm-model">${eng.models.map(([v, t]) => `<option value="${maHoa(v)}">${maHoa(t)}</option>`).join("")}<option value="__khac">Khác… (tự gõ)</option></select></label>
        <input class="pm-model-khac" placeholder="Tên model, ví dụ claude-opus-5-5" ${coModel ? "hidden" : ""} value="${coModel ? "" : maHoa(cd.model || "")}">
        <label>Mức nỗ lực (suy nghĩ)<select class="pm-effort">${(eng.efforts || [""]).map((v) => `<option value="${v}">${TEN_EFFORT[v] || v}${v ? ` (${v})` : ""}</option>`).join("")}</select></label>
        ${p && !p.rieng ? `<label class="hang-bat"><input type="checkbox" class="pm-co-mat" ${p.thanhVien?.[id] === false ? "" : "checked"}> Có mặt trong phòng này</label>` : ""}
        <p class="pm-ghi">${id === "claude" ? "Fable 5.2 tính vào usage credits (tốn thêm tiền)." : id === "gemini" && cd.engine === "agy" ? "Gemini chạy lần lượt từng lượt (tránh lỗi của Antigravity)." : ""}</p>
        <button type="button" class="nut-phu pm-nang-cao">Kết nối & cài đặt nâng cao…</button>`;
      const chonModel = hop.querySelector(".pm-model");
      const oKhac = hop.querySelector(".pm-model-khac");
      chonModel.value = coModel ? cd.model || "" : "__khac";
      const chonEffort = hop.querySelector(".pm-effort");
      chonEffort.value = (eng.efforts || []).includes(cd.effort || "") ? cd.effort || "" : "";
      const luu = () => {
        PCA.luu();
        for (const v of PCA.khung.values()) v.capNhat?.("dau");
      };
      chonModel.addEventListener("change", () => {
        oKhac.hidden = chonModel.value !== "__khac";
        if (chonModel.value !== "__khac") {
          cd.model = chonModel.value;
          luu();
        } else oKhac.focus();
      });
      oKhac.addEventListener("change", () => {
        cd.model = oKhac.value.trim();
        luu();
      });
      chonEffort.addEventListener("change", () => {
        cd.effort = chonEffort.value;
        luu();
      });
      hop.querySelector(".pm-co-mat")?.addEventListener("change", (e) => {
        p.thanhVien = { ...p.thanhVien, [id]: e.target.checked };
        luu();
        this.veChipGui();
      });
      hop.querySelector(".pm-nang-cao").addEventListener("click", () => {
        PCA.dongPopover();
        PCA.moHopKetNoi(id);
      });
      PCA.moPopover(neo, hop, { rong: 300 });
    }

    veCongCu() {
      const p = this.phong;
      if (!p) return;
      const coThuMuc = !!p.thuMuc;
      this.e["ten-thu-muc"].textContent = coThuMuc ? p.thuMuc.split(/[\\/]/).filter(Boolean).pop() + (p.thuMucThem?.length ? ` +${p.thuMucThem.length}` : "") : "Chọn thư mục làm việc";
      this.e["nut-thu-muc"].title = coThuMuc ? [p.thuMuc, ...(p.thuMucThem || [])].join("\n") : "AI sẽ làm việc trong thư mục này";
      this.e["nut-thu-muc"].classList.toggle("co", coThuMuc);
      this.e["chon-quyen"].value = p.quyen || "chat";
      this.goc.dataset.quyen = p.quyen || "chat";
      const chat = (p.quyen || "chat") === "chat";
      for (const [k, ten] of [
        ["trinhDuyet", "bat-trinh-duyet"],
        ["manHinh", "bat-man-hinh"],
      ]) {
        const o = this.e[ten];
        o.checked = !!p.mayTinh?.[k];
        o.disabled = chat;
        o.closest("label").classList.toggle("mo", chat);
        o.closest("label").title = chat ? "Chọn mức quyền cao hơn 'Chỉ trò chuyện' để bật" : k === "trinhDuyet" ? "AI điều khiển trình duyệt Edge (cần Node.js)" : "AI điều khiển chuột, bàn phím, màn hình Windows (cần uv)";
      }
      const canhBao = this.e["canh-bao-quyen"];
      const khongHoTro = PCA.aiTrongPhong(p).filter((id) => PCA.engine[PCA.duLieu.caiDat.ai[id]?.engine]?.khongMayTinh);
      const ds = [];
      if (p.quyen === "toan") ds.push("⚡ Toàn quyền: AI có thể làm mọi thứ trên máy này.");
      if ((p.mayTinh?.trinhDuyet || p.mayTinh?.manHinh) && !chat && khongHoTro.length) ds.push(`${khongHoTro.map((x) => AI[x].ten).join(", ")} chưa hỗ trợ điều khiển máy tính.`);
      canhBao.textContent = ds.join(" ");
      canhBao.hidden = !ds.length;
    }

    async moChonThuMuc(neo) {
      const p = this.phong;
      const hop = el("div", "pop-thu-muc");
      const ve = () => {
        hop.innerHTML = `<div class="pop-tieu-de">Thư mục làm việc</div>
          <div class="tm-chinh">${p.thuMuc ? `<code>${maHoa(p.thuMuc)}</code>` : '<span class="chu-mo">Chưa chọn — AI dùng thư mục trống của app</span>'}</div>
          <div class="hang-nut-pop"><button type="button" class="nut-phu tm-doi">${p.thuMuc ? "Đổi…" : "Chọn thư mục…"}</button>${p.thuMuc ? '<button type="button" class="nut-phu tm-mo">Mở</button><button type="button" class="nut-phu tm-bo">Bỏ chọn</button>' : ""}</div>
          <div class="pop-tieu-de">Thư mục phụ</div>
          <div class="tm-phu">${(p.thuMucThem || []).map((d, i) => `<div class="tm-dong"><code>${maHoa(d)}</code><button type="button" class="nut-nho tm-xoa" data-i="${i}">✕</button></div>`).join("") || '<span class="chu-mo">Không có</span>'}</div>
          <button type="button" class="nut-phu tm-them">+ Thêm thư mục phụ</button>
          <p class="pm-ghi">Đổi thư mục sẽ bắt đầu phiên mới cho các AI trong phòng.</p>`;
        hop.querySelector(".tm-doi").addEventListener("click", async () => {
          const d = await window.api.chonThuMuc();
          if (!d) return;
          p.thuMuc = d;
          p.phien = {};
          PCA.luu();
          this.veCongCu();
          ve();
        });
        hop.querySelector(".tm-mo")?.addEventListener("click", () => window.api.moThuMuc(p.thuMuc));
        hop.querySelector(".tm-bo")?.addEventListener("click", () => {
          p.thuMuc = null;
          p.phien = {};
          PCA.luu();
          this.veCongCu();
          ve();
        });
        hop.querySelector(".tm-them").addEventListener("click", async () => {
          const d = await window.api.chonThuMuc("Chọn thư mục phụ");
          if (!d || p.thuMucThem.includes(d)) return;
          p.thuMucThem.push(d);
          PCA.luu();
          this.veCongCu();
          ve();
        });
        hop.querySelectorAll(".tm-xoa").forEach((b) =>
          b.addEventListener("click", () => {
            p.thuMucThem.splice(Number(b.dataset.i), 1);
            PCA.luu();
            this.veCongCu();
            ve();
          }),
        );
      };
      ve();
      PCA.moPopover(neo, hop, { rong: 340 });
    }

    veChipGui() {
      const p = this.phong;
      const box = this.e["chip-gui"];
      box.textContent = "";
      const ds = PCA.aiTrongPhong(p);
      if (p?.rieng) {
        box.innerHTML = `<span class="nhanh-nhan">Chat riêng với <b style="color:var(--${p.rieng})">${AI[p.rieng].ten}</b></span>`;
        return;
      }
      const them = (nhan, chen) => {
        const b = el("button", "", nhan);
        b.type = "button";
        b.addEventListener("click", () => this.chenNhac(chen));
        box.appendChild(b);
      };
      for (const id of ds) them(`<span style="color:var(--${id})">@${AI[id].ten.toLowerCase()}</span>`, `@${id} `);
      if (ds.length > 1) them('<span style="color:var(--nhan)">@all</span>', "@all ");
      if (!ds.length) box.innerHTML = '<span class="nhanh-nhan">Chưa có AI nào — mở Kết nối AI để bật</span>';
    }

    capNhatNut() {
      const ban = !!PCA.chay.get(this.phongId)?.dangBan;
      this.e["nut-gui"].disabled = ban;
      this.e["nut-dung"].hidden = !ban;
    }

    // ------------------------------------------------ luồng tin
    veLuong() {
      const p = this.phong;
      const luong = this.e["luong-tin"];
      const oDay = luong.scrollHeight - luong.scrollTop - luong.clientHeight < 80;
      luong.textContent = "";
      this.liveEl = null;
      if (!p) return;
      if (!p.tinNhan.length && !PCA.chay.get(p.id)) {
        luong.appendChild(this.veChao());
        return;
      }
      p.tinNhan.forEach((t, i) => luong.appendChild(this.veTin(t, i)));
      this.veLive();
      if (oDay || !this.daCuon) {
        this.daCuon = true;
        this.cuonXuong();
      }
    }

    veChao() {
      const p = this.phong;
      const cd = PCA.duLieu.caiDat;
      const chao = el("div", "chao");
      if (p.rieng) {
        chao.innerHTML = `<div class="chao-avatar">${PCA.avatar(p.rieng, "lon")}</div><h1>Chat riêng với ${AI[p.rieng].ten}</h1><p>Chỉ bạn và ${AI[p.rieng].ten}. Chọn <b>thư mục</b> và <b>mức quyền</b> ở thanh trên nếu muốn ${AI[p.rieng].ten} làm việc trực tiếp trên máy.</p>`;
      } else {
        chao.innerHTML = `<h1>Chào ${maHoa(cd.tenNguoiDung || "bạn")} 👋</h1><p>Ba AI cùng một phòng. Gõ <b>@claude</b>, <b>@gemini</b>, <b>@gpt</b> để gọi riêng, hoặc <b>@all</b> để hỏi cả nhóm. Chọn <b>thư mục</b> + <b>mức quyền</b> để các AI làm việc thật trên máy.</p>`;
        const the = el("div", "chao-ai");
        for (const id of PCA.DS_AI) {
          const bat = cd.ai[id]?.batDau;
          the.appendChild(el("div", "the-chao", `${PCA.avatar(id)}<b>${AI[id].ten}</b><span>${bat ? AI[id].moTa : "Chưa bật — vào Kết nối AI"}</span>`));
        }
        chao.appendChild(the);
      }
      const gy = el("div", "goi-y-nhanh");
      for (const g of p.rieng ? GOI_Y_RIENG : GOI_Y_NHOM) {
        const b = el("button", "", window.markdown.render(g).replace(/^<p>|<\/p>$/g, ""));
        b.type = "button";
        b.addEventListener("click", () => {
          this.e["o-nhap"].value = g;
          this.tuCoGian();
          this.e["o-nhap"].focus();
        });
        gy.appendChild(b);
      }
      chao.appendChild(gy);
      return chao;
    }

    veTin(t, i) {
      const p = this.phong;
      if (t.tu === "nguoi") {
        const e = el("div", "tin tin-nguoi", `<div class="tin-than"><div class="tin-noi-dung">${window.markdown.render(t.text)}</div><div class="tin-hanh-dong"><button type="button" data-hd="chep">Chép</button></div></div>`);
        e.dataset.i = i;
        return e;
      }
      const a = AI[t.tu] || { ten: t.tu };
      const e = el("div", `tin tin-${t.tu}${t.loi ? " tin-loi" : ""}`);
      e.dataset.i = i;
      const buoc = t.buoc?.length
        ? `<details class="buoc-da-lam"><summary>⚙️ ${t.buoc.length} bước đã làm${t.thoiGian ? ` · ${t.thoiGian}s` : ""}</summary><ol>${t.buoc
            .map((b) => `<li class="buoc ${b.trangThai}"><b>${maHoa(b.ten)}</b>${b.moTa ? ` <code>${maHoa(b.moTa)}</code>` : ""}${b.ketQua ? `<div class="buoc-kq">${maHoa(b.ketQua)}</div>` : ""}</li>`)
            .join("")}</ol></details>`
        : "";
      e.innerHTML = `${PCA.avatar(t.tu)}<div class="tin-than"><div class="tin-dau"><span class="tin-ten">${a.ten}</span><span class="tin-gio">${gio(t.luc)}${t.loi ? " · lỗi" : ""}</span>${t.model ? `<span class="tin-model">${maHoa(t.model)}</span>` : ""}</div>${buoc}<div class="tin-noi-dung">${window.markdown.render(t.text)}</div><div class="ban-dich" hidden></div><div class="tin-hanh-dong">${
        t.loi ? `<button type="button" data-hd="thu-lai">↻ Thử lại</button>` : `<button type="button" data-hd="dich">Dịch</button><button type="button" data-hd="tom-tat">Tóm tắt</button>`
      }<button type="button" data-hd="chep">Chép</button></div></div>`;
      if (t.moDich && t.dich?.[t.moDich]) {
        PCA.veHopDich(e.querySelector(".ban-dich"), { loai: t.moDich, ...t.dich[t.moDich] }, () => {
          t.moDich = null;
          PCA.luu();
        });
      }
      if (t.giaiThich) {
        for (const [k, v] of Object.entries(t.giaiThich)) {
          const khoi = e.querySelector(`.khoi-code[data-khoi="${k}"]`);
          if (!khoi || !v?.mo) continue;
          const hop = el("div", "ban-dich");
          khoi.after(hop);
          PCA.veHopDich(hop, { loai: "giai-thich-code", text: v.text, nguon: v.nguon }, () => {
            v.mo = false;
            PCA.luu();
          });
        }
      }
      void p;
      return e;
    }

    veLive() {
      const run = PCA.chay.get(this.phongId);
      const luong = this.e["luong-tin"];
      if (!run?.live) {
        this.liveEl?.remove();
        this.liveEl = null;
        return;
      }
      const l = run.live;
      const oDay = luong.scrollHeight - luong.scrollTop - luong.clientHeight < 120;
      if (!this.liveEl || this.liveEl.dataset.id !== l.id || !luong.contains(this.liveEl)) {
        this.liveEl?.remove();
        luong.querySelector(".chao")?.remove();
        this.liveEl = el("div", `tin tin-${l.id} dang-lam`);
        this.liveEl.dataset.id = l.id;
        this.liveEl.innerHTML = `${PCA.avatar(l.id)}<div class="tin-than"><div class="tin-dau"><span class="tin-ten">${AI[l.id].ten}</span><span class="tin-gio live-dong-ho">đang làm…</span><span class="tin-model live-model"></span></div><div class="live-ghi-chu" hidden></div><div class="live-viec" hidden></div><ol class="live-buoc"></ol><div class="tin-noi-dung live-chu"><span class="cham-go"><i></i><i></i><i></i></span></div></div>`;
        luong.appendChild(this.liveEl);
      }
      const q = (s) => this.liveEl.querySelector(s);
      q(".live-model").textContent = l.model || "";
      const gc = q(".live-ghi-chu");
      gc.hidden = !(l.ghiChu || l.suyNghi);
      gc.textContent = l.ghiChu || (l.suyNghi ? `💭 ${l.suyNghi}` : "");
      const viec = q(".live-viec");
      viec.hidden = !l.viec?.length;
      if (l.viec?.length) viec.innerHTML = l.viec.map((v) => `<div class="${v.xong ? "xong" : ""}">${v.xong ? "☑" : "☐"} ${maHoa(v.text)}</div>`).join("");
      const ol = q(".live-buoc");
      const hien = l.buoc.slice(-8);
      ol.innerHTML = `${l.buoc.length > 8 ? `<li class="buoc-an">…và ${l.buoc.length - 8} bước trước</li>` : ""}${hien
        .map((b) => `<li class="buoc ${b.trangThai}${b.phu ? " phu" : ""}"><span class="buoc-icon"></span><b>${maHoa(b.ten)}</b>${b.moTa ? ` <code>${maHoa(b.moTa)}</code>` : ""}</li>`)
        .join("")}`;
      const chu = q(".live-chu");
      if (l.chu) chu.innerHTML = window.markdown.render(l.chu);
      else if (!chu.querySelector(".cham-go")) chu.innerHTML = '<span class="cham-go"><i></i><i></i><i></i></span>';
      this.capNhatDongHoLive();
      if (oDay) this.cuonXuong();
    }

    capNhatDongHoLive() {
      const l = PCA.chay.get(this.phongId)?.live;
      if (!l || !this.liveEl) return;
      const s = Math.round((Date.now() - l.batDauLuc) / 1000);
      const dh = this.liveEl.querySelector(".live-dong-ho");
      if (dh) dh.textContent = `đang làm… ${s >= 60 ? `${Math.floor(s / 60)}p ${s % 60}s` : `${s}s`}`;
    }

    cuonXuong() {
      const l = this.e["luong-tin"];
      requestAnimationFrame(() => (l.scrollTop = l.scrollHeight));
    }

    // ------------------------------------------------ soạn tin & gợi ý @
    tuCoGian() {
      const o = this.e["o-nhap"];
      o.style.height = "auto";
      o.style.height = `${Math.min(o.scrollHeight, 240)}px`;
    }

    chenNhac(chen) {
      const o = this.e["o-nhap"];
      const truoc = o.value.slice(0, o.selectionStart).replace(/@\w*$/, "");
      const sau = o.value.slice(o.selectionEnd);
      o.value = `${truoc}${truoc && !/\s$/.test(truoc) ? " " : ""}${chen}${sau}`;
      const viTri = o.value.length - sau.length;
      o.setSelectionRange(viTri, viTri);
      this.e["goi-y"].hidden = true;
      this.tuCoGian();
      o.focus();
    }

    capNhatGoiY() {
      const o = this.e["o-nhap"];
      const p = this.phong;
      const m = o.value.slice(0, o.selectionStart).match(/(^|\s)@(\w*)$/);
      const box = this.e["goi-y"];
      if (!m || !p || p.rieng) return (box.hidden = true);
      const tu = m[2].toLowerCase();
      const ds = [...PCA.aiTrongPhong(p).map((id) => ({ id, ten: AI[id].ten, moTa: AI[id].moTa })), { id: "all", ten: "all", moTa: "Hỏi cả phòng" }].filter(
        (x) => x.id.startsWith(tu) || x.ten.toLowerCase().startsWith(tu),
      );
      if (!ds.length) return (box.hidden = true);
      this.chonGoiY = Math.min(this.chonGoiY, ds.length - 1);
      box.textContent = "";
      ds.forEach((x, i) => {
        const b = el("button", i === this.chonGoiY ? "chon" : "", `${x.id === "all" ? '<div class="avatar av-nguoi">@</div>' : PCA.avatar(x.id)}<div><b>@${x.id}</b><br><small>${x.moTa}</small></div>`);
        b.type = "button";
        b.dataset.chen = `@${x.id} `;
        b.addEventListener("mousedown", (e) => {
          e.preventDefault();
          this.chenNhac(b.dataset.chen);
        });
        box.appendChild(b);
      });
      box.hidden = false;
    }

    gui() {
      const o = this.e["o-nhap"];
      if (PCA.guiTinChat(this.phongId, o.value)) {
        o.value = "";
        this.tuCoGian();
      }
    }

    // ------------------------------------------------ hành động trên tin
    async hanhDongTin(nut) {
      const tinEl = nut.closest(".tin");
      const p = this.phong;
      const t = p?.tinNhan[Number(tinEl?.dataset.i)];
      if (!t) return;
      const hd = nut.dataset.hd;
      if (hd === "chep") {
        navigator.clipboard.writeText(t.text);
        nut.textContent = "Đã chép";
        setTimeout(() => (nut.textContent = "Chép"), 1200);
        return;
      }
      if (hd === "thu-lai") {
        if (PCA.chay.get(p.id)?.dangBan) return;
        const i = p.tinNhan.indexOf(t);
        if (i >= 0) p.tinNhan.splice(i, 1);
        PCA.luu();
        PCA.capNhatPhong(p.id, "tin");
        PCA.chayHangDoi(p.id, [t.thuLai || t.tu]);
        return;
      }
      if (hd === "dich" || hd === "tom-tat") {
        const hop = tinEl.querySelector(".ban-dich");
        if (t.dich?.[hd] && !(t.moDich === hd && !hop.hidden)) {
          t.moDich = hd;
          PCA.luu();
          PCA.veHopDich(hop, { loai: hd, ...t.dich[hd] }, () => {
            t.moDich = null;
            PCA.luu();
          });
          return;
        }
        await PCA.dichVao({
          hop,
          loai: hd,
          text: t.text,
          luuKetQua: (text, nguon) => {
            t.dich = { ...(t.dich || {}), [hd]: { text, nguon } };
            t.moDich = hd;
            PCA.luu();
          },
          onDong: () => {
            t.moDich = null;
            PCA.luu();
          },
        });
      }
    }

    async giaiThichCode(nut) {
      const khoi = nut.closest(".khoi-code");
      const tinEl = nut.closest(".tin");
      const t = this.phong?.tinNhan[Number(tinEl?.dataset.i)];
      const code = khoi.querySelector("code").textContent;
      const k = khoi.dataset.khoi;
      let hop = khoi.nextElementSibling;
      if (!hop?.classList.contains("ban-dich")) {
        hop = el("div", "ban-dich");
        khoi.after(hop);
      }
      const daCo = t?.giaiThich?.[k];
      if (daCo) {
        daCo.mo = true;
        PCA.luu();
        PCA.veHopDich(hop, { loai: "giai-thich-code", text: daCo.text, nguon: daCo.nguon }, () => {
          daCo.mo = false;
          PCA.luu();
        });
        return;
      }
      await PCA.dichVao({
        hop,
        loai: "giai-thich-code",
        text: code,
        ngonNguCode: khoi.dataset.ngonNgu || "",
        luuKetQua: (text, nguon) => {
          if (!t) return;
          t.giaiThich = { ...(t.giaiThich || {}), [k]: { text, nguon, mo: true } };
          PCA.luu();
        },
      });
    }

    // ------------------------------------------------ gắn sự kiện
    ganSuKien() {
      const e = this.e;
      this.goc.addEventListener("pointerdown", () => PCA.chonKhung(this.khungId));
      e["ten-phong"].addEventListener("change", () => {
        const p = this.phong;
        if (!p) return;
        p.ten = e["ten-phong"].value.trim() || "Phòng chat";
        PCA.luu();
        PCA.veThanhBen();
      });
      e["nut-tach"].addEventListener("click", () => PCA.moPhong(this.phongId, { khungId: this.khungId, tach: "phai" }));
      e["nut-dong-khung"].addEventListener("click", () => PCA.dongKhung(this.khungId));
      e["nut-thu-muc"].addEventListener("click", () => this.moChonThuMuc(e["nut-thu-muc"]));
      e["chon-quyen"].addEventListener("change", async () => {
        const p = this.phong;
        const moi = e["chon-quyen"].value;
        if (moi === "toan" && p.quyen !== "toan" && !(await PCA.xacNhanToanQuyen(p))) {
          e["chon-quyen"].value = p.quyen || "chat";
          return;
        }
        p.quyen = moi;
        PCA.luu();
        this.veCongCu();
      });
      for (const [ten, k] of [
        ["bat-trinh-duyet", "trinhDuyet"],
        ["bat-man-hinh", "manHinh"],
      ]) {
        e[ten].addEventListener("change", async () => {
          const p = this.phong;
          p.mayTinh = { ...p.mayTinh, [k]: e[ten].checked };
          PCA.luu();
          this.veCongCu();
          if (e[ten].checked) {
            const ct = await window.api.kiemTraMayTinh();
            if (k === "trinhDuyet" && !ct.npx) PCA.bao("Cần cài Node.js (có npx) để AI điều khiển trình duyệt.", "loi");
            if (k === "manHinh" && !ct.uvx) PCA.moHopCaiUv();
          }
        });
      }
      e["nut-gui"].addEventListener("click", () => this.gui());
      e["nut-dung"].addEventListener("click", () => PCA.dungPhong(this.phongId));
      const o = e["o-nhap"];
      o.addEventListener("input", () => {
        this.tuCoGian();
        this.chonGoiY = 0;
        this.capNhatGoiY();
      });
      o.addEventListener("click", () => this.capNhatGoiY());
      o.addEventListener("blur", () => setTimeout(() => (e["goi-y"].hidden = true), 120));
      o.addEventListener("keydown", (ev) => {
        const box = e["goi-y"];
        if (!box.hidden) {
          const nut = [...box.querySelectorAll("button")];
          if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
            ev.preventDefault();
            this.chonGoiY = (this.chonGoiY + (ev.key === "ArrowDown" ? 1 : nut.length - 1)) % nut.length;
            this.capNhatGoiY();
            return;
          }
          if (ev.key === "Enter" || ev.key === "Tab") {
            ev.preventDefault();
            this.chenNhac(nut[this.chonGoiY].dataset.chen);
            return;
          }
          if (ev.key === "Escape") {
            box.hidden = true;
            return;
          }
        }
        if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          this.gui();
        }
      });
      e["luong-tin"].addEventListener("click", (ev) => {
        const chep = ev.target.closest(".nut-chep");
        if (chep) {
          navigator.clipboard.writeText(chep.closest(".khoi-code").querySelector("code").textContent);
          chep.textContent = "Đã chép";
          setTimeout(() => (chep.textContent = "Chép"), 1200);
          return;
        }
        const gt = ev.target.closest(".nut-giai-thich");
        if (gt) return this.giaiThichCode(gt);
        const hd = ev.target.closest(".tin-hanh-dong button");
        if (hd) return this.hanhDongTin(hd);
      });
    }
  }

  PCA.lop.KhungChat = KhungChat;
  PCA.taoPromptChat = taoPrompt; // cho kiểm thử
})();
