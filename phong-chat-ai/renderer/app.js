(function () {
  const AI = {
    claude: { ten: "Claude", chu: "C", mau: "av-claude", moTa: "Anthropic — giỏi suy luận, viết, code" },
    gemini: { ten: "Gemini", chu: "G", mau: "av-gemini", moTa: "Google — rộng kiến thức, nhanh nhạy" },
    gpt: { ten: "GPT", chu: "AI", mau: "av-gpt", moTa: "OpenAI — đa năng, sáng tạo" },
  };
  const DS_AI = Object.keys(AI);
  const GOI_Y = [
    "@all Mỗi bạn tự giới thiệu ngắn gọn bản thân nhé",
    "@claude với @gemini tranh luận: nên học Python hay JavaScript trước?",
    "@gpt nghĩ 5 ý tưởng video TikTok, rồi nhờ @claude chọn ý hay nhất",
    "Giải thích blockchain cho học sinh lớp 8",
  ];

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  };
  const maHoa = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const maMoi = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const gio = (t) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

  let duLieu = { phong: [], caiDat: { ai: {}, aiMacDinh: "claude", soLuotTuDongToiDa: 4, tenNguoiDung: "Bạn" } };
  let phongId = null;
  let dangBan = false;
  let yeuCauHienTai = null;
  let daBamDung = false;
  const trangThaiAi = {};

  const phongHienTai = () => duLieu.phong.find((p) => p.id === phongId);
  const aiDangBat = () => DS_AI.filter((id) => duLieu.caiDat.ai[id]?.batDau);
  const aiTrongPhong = (p) => aiDangBat().filter((id) => p.thanhVien?.[id] !== false);

  let henLuu = null;
  function luu() {
    clearTimeout(henLuu);
    henLuu = setTimeout(() => window.api.luuDuLieu(duLieu), 200);
  }
  // Ghi ngay trước khi gọi AI để tiến trình chính đọc đúng cài đặt mới nhất.
  async function luuNgay() {
    clearTimeout(henLuu);
    await window.api.luuDuLieu(duLieu);
  }

  function avatar(id, extra = "") {
    if (id === "nguoi") return `<div class="avatar av-nguoi ${extra}">${maHoa((duLieu.caiDat.tenNguoiDung || "B")[0].toUpperCase())}</div>`;
    return `<div class="avatar ${AI[id].mau} ${extra}">${AI[id].chu}</div>`;
  }

  // ---------- Phòng chat ----------
  function taoPhong() {
    const p = { id: maMoi(), ten: "Phòng chat mới", taoLuc: Date.now(), thanhVien: {}, tinNhan: [] };
    duLieu.phong.unshift(p);
    phongId = p.id;
    luu();
    veTatCa();
    $("#o-nhap").focus();
  }

  function xoaPhong(id) {
    if (!confirm("Xóa phòng chat này?")) return;
    duLieu.phong = duLieu.phong.filter((p) => p.id !== id);
    if (phongId === id) phongId = duLieu.phong[0]?.id ?? null;
    if (!phongId) taoPhong();
    luu();
    veTatCa();
  }

  function veDsPhong() {
    const ds = $("#ds-phong");
    ds.innerHTML = "";
    for (const p of duLieu.phong) {
      const cuoi = p.tinNhan.at(-1);
      const nut = el("button", `muc-phong${p.id === phongId ? " dang-mo" : ""}`);
      nut.type = "button";
      const chamAi = DS_AI.filter((id) => p.tinNhan.some((t) => t.tu === id))
        .map((id) => `<i style="background:var(--${id})"></i>`)
        .join("");
      nut.innerHTML = `<div class="muc-phong-chu"><div class="muc-phong-ten">${maHoa(p.ten)}</div><div class="muc-phong-xem">${
        cuoi ? maHoa(`${cuoi.tu === "nguoi" ? "Bạn" : AI[cuoi.tu]?.ten ?? ""}: ${cuoi.text}`.slice(0, 70)) : "Chưa có tin nhắn"
      }</div></div><span class="cham-nho">${chamAi}</span><span class="muc-phong-xoa" title="Xóa">✕</span>`;
      nut.addEventListener("click", (e) => {
        if (e.target.classList.contains("muc-phong-xoa")) return xoaPhong(p.id);
        if (dangBan) return;
        phongId = p.id;
        veTatCa();
      });
      ds.appendChild(nut);
    }
  }

  function veDau() {
    const p = phongHienTai();
    $("#ten-phong").value = p?.ten ?? "";
    const tv = $("#thanh-vien");
    tv.innerHTML = "";
    for (const id of aiDangBat()) {
      const chip = el("button", `chip-tv${p?.thanhVien?.[id] === false ? " tat" : ""}`, `${avatar(id)}${AI[id].ten}`);
      chip.type = "button";
      chip.title = p?.thanhVien?.[id] === false ? `Mời ${AI[id].ten} vào phòng` : `${AI[id].ten} đang ở trong phòng — bấm để cho nghỉ`;
      chip.addEventListener("click", () => {
        if (!p) return;
        p.thanhVien = { ...p.thanhVien, [id]: p.thanhVien?.[id] === false };
        luu();
        veDau();
        veChipGui();
      });
      tv.appendChild(chip);
    }
  }

  function veChipGui() {
    const p = phongHienTai();
    const box = $("#chip-gui");
    box.innerHTML = "";
    const ds = p ? aiTrongPhong(p) : [];
    const them = (nhan, chen) => {
      const b = el("button", "", nhan);
      b.type = "button";
      b.addEventListener("click", () => chenNhac(chen));
      box.appendChild(b);
    };
    for (const id of ds) them(`<span style="color:var(--${id})">@${AI[id].ten.toLowerCase()}</span>`, `@${id} `);
    if (ds.length > 1) them('<span style="color:var(--nhan)">@all</span>', "@all ");
    if (!ds.length) box.innerHTML = '<span class="nhanh-nhan">Chưa có AI nào — mở Kết nối AI để bật</span>';
  }

  function veTin(t) {
    if (t.tu === "nguoi") {
      return el(
        "div",
        "tin tin-nguoi",
        `<div class="tin-than"><div class="tin-noi-dung">${window.markdown.render(t.text)}</div></div>`,
      );
    }
    const a = AI[t.tu];
    return el(
      "div",
      `tin tin-${t.tu}${t.loi ? " tin-loi" : ""}`,
      `${avatar(t.tu)}<div class="tin-than"><div class="tin-dau"><span class="tin-ten">${a.ten}</span><span class="tin-gio">${gio(t.luc)}${t.loi ? " · lỗi" : ""}</span></div><div class="tin-noi-dung">${window.markdown.render(t.text)}</div></div>`,
    );
  }

  function veLuong() {
    const luong = $("#luong-tin");
    luong.innerHTML = "";
    const p = phongHienTai();
    if (!p || !p.tinNhan.length) {
      const chao = el("div", "chao");
      chao.innerHTML = `<h1>Chào ${maHoa(duLieu.caiDat.tenNguoiDung || "bạn")} 👋</h1><p>Ba AI cùng một phòng. Gõ <b>@claude</b>, <b>@gemini</b>, <b>@gpt</b> để gọi riêng, hoặc <b>@all</b> để hỏi cả nhóm. Các AI cũng có thể gọi nhau.</p>`;
      const the = el("div", "chao-ai");
      for (const id of DS_AI) {
        const bat = duLieu.caiDat.ai[id]?.batDau;
        the.appendChild(el("div", "the-chao", `${avatar(id)}<b>${AI[id].ten}</b><span>${bat ? AI[id].moTa : "Chưa bật — vào Kết nối AI"}</span>`));
      }
      chao.appendChild(the);
      const gy = el("div", "goi-y-nhanh");
      for (const g of GOI_Y) {
        const b = el("button", "", window.markdown.render(g).replace(/^<p>|<\/p>$/g, ""));
        b.type = "button";
        b.addEventListener("click", () => {
          $("#o-nhap").value = g;
          tuCoGian();
          $("#o-nhap").focus();
        });
        gy.appendChild(b);
      }
      chao.appendChild(gy);
      luong.appendChild(chao);
      return;
    }
    for (const t of p.tinNhan) luong.appendChild(veTin(t));
    cuonXuong();
  }

  function cuonXuong() {
    const l = $("#luong-tin");
    requestAnimationFrame(() => (l.scrollTop = l.scrollHeight));
  }

  function veTatCa() {
    veDsPhong();
    veDau();
    veChipGui();
    veLuong();
  }

  // ---------- Gọi AI ----------
  function timNhac(text, phong, boQua) {
    const ds = new Set();
    const re = /(^|[^\w@])@(claude|gemini|gpt|chatgpt|codex|all|tatca)\b/gi;
    let m;
    while ((m = re.exec(text))) {
      let t = m[2].toLowerCase();
      if (t === "chatgpt" || t === "codex") t = "gpt";
      if (t === "all" || t === "tatca") aiTrongPhong(phong).forEach((id) => ds.add(id));
      else ds.add(t);
    }
    return [...ds].filter((id) => id !== boQua && aiTrongPhong(phong).includes(id));
  }

  function taoPrompt(phong, id) {
    const thanhVien = aiTrongPhong(phong).map((x) => AI[x].ten).join(", ");
    const tenNguoi = duLieu.caiDat.tenNguoiDung || "User";
    const lichSu = [];
    let tong = 0;
    for (let i = phong.tinNhan.length - 1; i >= 0 && lichSu.length < 40; i--) {
      const t = phong.tinNhan[i];
      if (t.loi) continue;
      const ten = t.tu === "nguoi" ? tenNguoi : AI[t.tu].ten;
      const dong = `[${ten}]: ${t.text.slice(0, 4000)}`;
      tong += dong.length;
      if (tong > 60000) break;
      lichSu.unshift(dong);
    }
    return [
      `You are ${AI[id].ten}, an AI assistant taking part in a group chat inside the desktop app "Phong chat AI".`,
      `Participants: the human user (${tenNguoi}) and these AIs: ${thanhVien}.`,
      "Rules:",
      "- You only chat. You have no tools here and cannot read files, browse, or run anything; just reply with text.",
      "- Reply in the language the user writes in (usually Vietnamese). Keep it natural and reasonably short, like a chat message. Use Markdown when it helps.",
      "- Speak only for yourself. Never write lines for other participants and never start your reply with your own name.",
      "- If you want another AI to respond, mention it with @claude, @gemini or @gpt. Only do that when you genuinely want their input; never mention yourself.",
      "",
      "Conversation so far (oldest first):",
      lichSu.join("\n\n"),
      "",
      `Now write ${AI[id].ten}'s next message.`,
    ].join("\n");
  }

  function lamSachTraLoi(text, id) {
    return String(text ?? "")
      .replace(new RegExp(`^\\s*\\[?${AI[id].ten}\\]?\\s*:\\s*`, "i"), "")
      .trim();
  }

  function datBan(b) {
    dangBan = b;
    $("#nut-gui").disabled = b;
    $("#nut-dung").hidden = !b;
  }

  async function gui(textGoc) {
    const text = textGoc.trim();
    const p = phongHienTai();
    if (!text || !p || dangBan) return;
    if (!aiTrongPhong(p).length) {
      moKetNoi();
      return;
    }
    p.tinNhan.push({ id: maMoi(), tu: "nguoi", text, luc: Date.now() });
    if (p.ten === "Phòng chat mới") p.ten = text.replace(/@\w+/g, "").trim().slice(0, 40) || "Phòng chat";
    luu();
    veTatCa();

    let hangDoi = timNhac(text, p);
    if (!hangDoi.length) {
      const md = duLieu.caiDat.aiMacDinh;
      hangDoi = [aiTrongPhong(p).includes(md) ? md : aiTrongPhong(p)[0]];
    }
    const toiDa = Number(duLieu.caiDat.soLuotTuDongToiDa ?? 4);
    let tuDong = 0;
    daBamDung = false;
    datBan(true);
    try {
      while (hangDoi.length && !daBamDung) {
        const id = hangDoi.shift();
        const dangGo = el("div", "tin dang-go", `${avatar(id)}<span>${AI[id].ten} đang trả lời</span><span class="cham-go"><i></i><i></i><i></i></span>`);
        $("#luong-tin").appendChild(dangGo);
        cuonXuong();
        yeuCauHienTai = maMoi();
        await luuNgay();
        const kq = await window.api.hoi(id, taoPrompt(p, id), yeuCauHienTai);
        dangGo.remove();
        if (kq?.daDung || daBamDung) break;
        const tl = { id: maMoi(), tu: id, text: kq?.ok ? lamSachTraLoi(kq.text, id) : kq?.text || "Lỗi không rõ.", luc: Date.now(), loi: !kq?.ok };
        p.tinNhan.push(tl);
        luu();
        if (phongId === p.id) {
          $("#luong-tin").appendChild(veTin(tl));
          cuonXuong();
        }
        if (tl.loi) continue;
        for (const ke of timNhac(tl.text, p, id)) {
          if (tuDong >= toiDa) break;
          if (!hangDoi.includes(ke)) {
            hangDoi.push(ke);
            tuDong++;
          }
        }
      }
    } finally {
      yeuCauHienTai = null;
      document.querySelectorAll(".dang-go").forEach((x) => x.remove());
      datBan(false);
      veDsPhong();
    }
  }

  // ---------- Ô soạn và gợi ý @ ----------
  const oNhap = () => $("#o-nhap");
  function tuCoGian() {
    const o = oNhap();
    o.style.height = "auto";
    o.style.height = `${Math.min(o.scrollHeight, 220)}px`;
  }

  function chenNhac(chen) {
    const o = oNhap();
    const truoc = o.value.slice(0, o.selectionStart).replace(/@\w*$/, "");
    const sau = o.value.slice(o.selectionEnd);
    o.value = `${truoc}${truoc && !/\s$/.test(truoc) ? " " : ""}${chen}${sau}`;
    const viTri = o.value.length - sau.length;
    o.setSelectionRange(viTri, viTri);
    anGoiY();
    tuCoGian();
    o.focus();
  }

  let chonGoiY = 0;
  function anGoiY() {
    $("#goi-y").hidden = true;
  }

  function capNhatGoiY() {
    const o = oNhap();
    const m = o.value.slice(0, o.selectionStart).match(/(^|\s)@(\w*)$/);
    const p = phongHienTai();
    if (!m || !p) return anGoiY();
    const tu = m[2].toLowerCase();
    const ds = [...aiTrongPhong(p).map((id) => ({ id, ten: AI[id].ten, moTa: AI[id].moTa })), { id: "all", ten: "all", moTa: "Hỏi cả phòng" }].filter(
      (x) => x.id.startsWith(tu) || x.ten.toLowerCase().startsWith(tu),
    );
    if (!ds.length) return anGoiY();
    chonGoiY = Math.min(chonGoiY, ds.length - 1);
    const box = $("#goi-y");
    box.innerHTML = "";
    ds.forEach((x, i) => {
      const b = el(
        "button",
        i === chonGoiY ? "chon" : "",
        `${x.id === "all" ? '<div class="avatar av-nguoi">@</div>' : avatar(x.id)}<div><b>@${x.id}</b><br><small>${x.moTa}</small></div>`,
      );
      b.type = "button";
      b.dataset.chen = `@${x.id} `;
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        chenNhac(b.dataset.chen);
      });
      box.appendChild(b);
    });
    box.hidden = false;
  }

  // ---------- Kết nối AI ----------
  function capNhatChamTong() {
    const bat = aiDangBat();
    const tot = bat.some((id) => trangThaiAi[id]?.daCai);
    const c = $("#cham-tong");
    c.className = `cham-trang-thai ${tot ? "tot" : bat.length ? "loi" : ""}`;
  }

  async function kiemTraAi(id, the) {
    const tt = the?.querySelector(".trang-thai");
    if (tt) {
      tt.textContent = "Đang kiểm tra…";
      tt.className = "trang-thai";
    }
    const kq = await window.api.kiemTra(id);
    trangThaiAi[id] = kq;
    if (tt) {
      tt.textContent = kq.daCai ? `Đã cài · ${kq.phienBan}` : "Chưa cài trên máy (hoặc lệnh không đúng)";
      tt.className = `trang-thai ${kq.daCai ? "tot" : "loi"}`;
    }
    capNhatChamTong();
  }

  function veKetNoi() {
    const ds = $("#ds-ai");
    ds.innerHTML = "";
    for (const id of DS_AI) {
      const cd = duLieu.caiDat.ai[id];
      const the = $("#mau-ai").content.firstElementChild.cloneNode(true);
      the.querySelector(".avatar").outerHTML = avatar(id);
      the.querySelector(".ten").textContent = AI[id].ten;
      const bat = the.querySelector(".bat");
      bat.checked = !!cd.batDau;
      bat.addEventListener("change", () => {
        cd.batDau = bat.checked;
        luu();
        veTatCa();
        veMacDinh();
        capNhatChamTong();
      });
      the.querySelector(".cai").addEventListener("click", () => window.api.caiDat(id));
      the.querySelector(".dang-nhap").addEventListener("click", () => window.api.dangNhap(id));
      const nutThu = the.querySelector(".thu");
      const kqThu = the.querySelector(".ket-qua-thu");
      nutThu.addEventListener("click", async () => {
        nutThu.disabled = true;
        kqThu.hidden = false;
        kqThu.textContent = "Đang hỏi thử… (có thể mất vài chục giây)";
        await luuNgay();
        const kq = await window.api.hoi(id, "Reply with exactly one short Vietnamese sentence saying hello.", maMoi());
        kqThu.textContent = kq.ok ? `✅ ${kq.text}` : `⚠️ ${kq.text}`;
        nutThu.disabled = false;
        kiemTraAi(id, the);
      });
      const model = the.querySelector(".model");
      const lenh = the.querySelector(".lenh");
      const thamSo = the.querySelector(".tham-so");
      model.value = cd.model ?? "";
      lenh.value = cd.lenh ?? "";
      thamSo.value = JSON.stringify(cd.thamSo ?? []);
      model.addEventListener("change", () => {
        cd.model = model.value.trim();
        luu();
      });
      lenh.addEventListener("change", () => {
        cd.lenh = lenh.value.trim();
        luu();
        kiemTraAi(id, the);
      });
      thamSo.addEventListener("change", () => {
        try {
          const v = JSON.parse(thamSo.value);
          if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new Error();
          cd.thamSo = v;
          thamSo.style.borderColor = "";
          luu();
        } catch {
          thamSo.style.borderColor = "var(--loi)";
        }
      });
      the.querySelector(".khoi-phuc").addEventListener("click", async () => {
        const md = await window.api.macDinh(id);
        Object.assign(cd, md);
        luu();
        veKetNoi();
      });
      ds.appendChild(the);
      kiemTraAi(id, the);
    }
    veMacDinh();
    $("#cd-ten").value = duLieu.caiDat.tenNguoiDung ?? "";
    $("#cd-luot").value = duLieu.caiDat.soLuotTuDongToiDa ?? 4;
  }

  function veMacDinh() {
    const s = $("#cd-mac-dinh");
    s.innerHTML = DS_AI.map((id) => `<option value="${id}" ${duLieu.caiDat.aiMacDinh === id ? "selected" : ""}>${AI[id].ten}</option>`).join("");
  }

  function moKetNoi() {
    veKetNoi();
    $("#hop-ket-noi").hidden = false;
  }

  // ---------- Khởi động ----------
  async function batDau() {
    duLieu = await window.api.docDuLieu();
    if (!duLieu.phong.length) taoPhong();
    phongId = duLieu.phong[0].id;
    veTatCa();
    for (const id of aiDangBat()) kiemTraAi(id);
    if (!aiDangBat().length) moKetNoi();

    $("#nut-phong-moi").addEventListener("click", () => !dangBan && taoPhong());
    $("#nut-ket-noi").addEventListener("click", moKetNoi);
    $("#hop-ket-noi").addEventListener("click", (e) => {
      if (e.target.id === "hop-ket-noi" || e.target.hasAttribute("data-dong")) $("#hop-ket-noi").hidden = true;
    });
    $("#cd-ten").addEventListener("change", (e) => {
      duLieu.caiDat.tenNguoiDung = e.target.value.trim() || "Bạn";
      luu();
      veLuong();
    });
    $("#cd-mac-dinh").addEventListener("change", (e) => {
      duLieu.caiDat.aiMacDinh = e.target.value;
      luu();
    });
    $("#cd-luot").addEventListener("change", (e) => {
      duLieu.caiDat.soLuotTuDongToiDa = Math.max(0, Math.min(12, Number(e.target.value) || 0));
      luu();
    });
    $("#ten-phong").addEventListener("change", (e) => {
      const p = phongHienTai();
      if (!p) return;
      p.ten = e.target.value.trim() || "Phòng chat";
      luu();
      veDsPhong();
    });
    $("#nut-gui").addEventListener("click", () => {
      const v = oNhap().value;
      oNhap().value = "";
      tuCoGian();
      gui(v);
    });
    $("#nut-dung").addEventListener("click", () => {
      daBamDung = true;
      window.api.dung(yeuCauHienTai);
    });
    oNhap().addEventListener("input", () => {
      tuCoGian();
      chonGoiY = 0;
      capNhatGoiY();
    });
    oNhap().addEventListener("click", capNhatGoiY);
    oNhap().addEventListener("blur", () => setTimeout(anGoiY, 100));
    oNhap().addEventListener("keydown", (e) => {
      const box = $("#goi-y");
      if (!box.hidden) {
        const nut = [...box.querySelectorAll("button")];
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          chonGoiY = (chonGoiY + (e.key === "ArrowDown" ? 1 : nut.length - 1)) % nut.length;
          capNhatGoiY();
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          chenNhac(nut[chonGoiY].dataset.chen);
          return;
        }
        if (e.key === "Escape") return anGoiY();
      }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $("#nut-gui").click();
      }
    });
    $("#luong-tin").addEventListener("click", (e) => {
      const nut = e.target.closest(".nut-chep");
      if (!nut) return;
      navigator.clipboard.writeText(nut.closest(".khoi-code").querySelector("code").textContent);
      nut.textContent = "Đã chép";
      setTimeout(() => (nut.textContent = "Chép"), 1200);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") $("#hop-ket-noi").hidden = true;
    });
    oNhap().focus();
  }

  batDau();
})();
