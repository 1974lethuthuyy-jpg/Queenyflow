// Khung phòng chat (nhóm hoặc riêng): đầy đủ sức mạnh — model, mức nỗ lực, thư mục, mức quyền, điều khiển máy tính,
// tiến độ trực tiếp, nối phiên, dịch/tóm tắt.
(function () {
  const PCA = window.PCA;
  const { AI, el, maHoa, maMoi, gio, $ } = PCA;
  const gioiHanAgent = window.gioiHanAgent; // gioi-han-agent.js: số agent con chạy song song của phòng

  const MO_TA_QUYEN = {
    chat: "chat only — tools are disabled in this room; just reply with text.",
    doc: "read-only — you may read and search files in the working folder(s) and look things up on the web, but you must not modify anything.",
    sua: "you may read and edit files inside the working folder(s) and run the commands your tool allows; ask before anything outside them.",
    toan: "FULL ACCESS — the user has granted you full control of this computer: you may run any command, edit any file, install and use programs. Still double-check destructive or irreversible actions.",
  };
  const TEN_QUYEN = { chat: "💬 Chỉ trò chuyện", doc: "👁 Chỉ đọc", sua: "✏️ Sửa file trong thư mục", toan: "⚡ Toàn quyền" };
  const TEN_EFFORT = { "": "Mặc định", low: "Thấp", medium: "Vừa", high: "Cao", xhigh: "Rất cao", max: "Tối đa", ultra: "Siêu cao", ultracode: "Ultracode (nhiều agent)" };
  PCA.TEN_QUYEN = TEN_QUYEN;
  PCA.TEN_EFFORT = TEN_EFFORT;
  // Claude ở mức "Ultracode": nỗ lực tối đa + tự dựng dynamic workflow (nhiều agent). Chỉ chạy khi phòng có công cụ.
  PCA.claudeUltracode = () => {
    const c = PCA.duLieu.caiDat.ai.claude;
    return c?.engine === "claude" && c.effort === "ultracode";
  };
  PCA.GHI_ULTRACODE = "Ultracode: Claude tự lập kế hoạch rồi chia việc cho nhiều agent chạy song song (dynamic workflows), nỗ lực Tối đa. Tốn rất nhiều hạn mức. Chỉ chạy trong phòng có mức quyền từ 👁 Chỉ đọc trở lên.";
  // Nhãn mức nỗ lực trên tin nhắn: Ultracode không bật được (phòng chỉ trò chuyện / tài khoản không hỗ trợ) thì là max.
  function nhanEffortTin(id, p, kq) {
    // Công cụ không nhận mức nỗ lực đã chọn cho model này (app chạy lại với mức mặc định): nhãn không ghi mức đó.
    if (kq?.effortBoQua) return "";
    const e = PCA.duLieu.caiDat.ai[id]?.effort || "";
    if (e !== "ultracode") return e;
    return (p.quyen || "chat") === "chat" || kq?.ultracode === false ? "max" : "ultracode";
  }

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
    p.chiaAgent ??= false;
    // Số agent con chạy song song: số nguyên dương bất kỳ (không có trần; thiếu hoặc hỏng → 4) hoặc "Không giới hạn".
    p.soAgentToiDa = gioiHanAgent.docSoAgent(p.soAgentToiDa) ?? gioiHanAgent.MAC_DINH;
    p.agentKhongGioiHan = p.agentKhongGioiHan === true;
    // Người dùng đã tự đặt (số hoặc Không giới hạn) chưa — chưa thì app chỉ nhắc AI, không ép xuống công cụ. Phòng cũ
    // đã đổi số khác mặc định ở bản trước coi như đã tự đặt.
    p.agentDaDat = p.agentDaDat === true || p.agentKhongGioiHan || p.soAgentToiDa !== gioiHanAgent.MAC_DINH;
    return p;
  }
  PCA.chuanHoaPhong = chuanHoaPhong;

  function timNhac(text, phong, boQua) {
    const ds = new Set();
    const re = /(^|[^\w@])@(claude|gemini|gpt|chatgpt|codex|deepseek|all|tatca)\b/gi;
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

  // Tệp người dùng gửi kèm: ghi đường dẫn (AI có công cụ đọc file thì tự mở; ảnh còn được gửi thẳng cho AI xem).
  const TEN_LOAI_TEP = { anh: "image", video: "video", "am-thanh": "audio" };
  function dongTep(t) {
    if (!Array.isArray(t.tep) || !t.tep.length) return "";
    return t.tep
      .filter((x) => x && typeof x.duong === "string")
      .map((x) => `\n(Attached ${TEN_LOAI_TEP[x.loai] || "file"}: ${x.duong})`)
      .join("");
  }

  function dongLichSu(t, tenNguoi) {
    const ten = t.tu === "nguoi" ? tenNguoi : AI[t.tu]?.ten ?? t.tu;
    return `[${ten}]: ${String(t.text).slice(0, 4000)}${dongTep(t)}${tomTatBuoc(t)}`;
  }

  // Các AI khác trong phòng nhóm để nhắc trong lời nhắn: "@gemini", "@gemini or @gpt", "@gemini, @gpt or @deepseek"
  // ("" khi phòng chỉ có mình AI này).
  function dsNhacKhac(p, id) {
    const ds = PCA.aiTrongPhong(p)
      .filter((x) => x !== id)
      .map((x) => `@${x}`);
    return ds.length > 1 ? `${ds.slice(0, -1).join(", ")} or ${ds.at(-1)}` : ds.join("");
  }

  // AI này có công cụ điều khiển máy tính (🌐 / 🖥) ở mức quyền này không (Antigravity CLI: chỉ ở ⚡ Toàn quyền).
  function khongMayTinh(id, quyen) {
    const e = PCA.engine[PCA.duLieu.caiDat.ai[id]?.engine];
    return !!e?.khongMayTinh || (!!e?.mayTinhChiToan && quyen !== "toan");
  }

  function boiCanh(p, id) {
    const cd = PCA.duLieu.caiDat;
    const tenNguoi = cd.tenNguoiDung || "User";
    const quyen = p.quyen || "chat";
    const ais = PCA.aiTrongPhong(p).map((x) => AI[x].ten);
    const dong = [`You are ${AI[id].ten}, an AI assistant inside the desktop app "Ultraconnector" running on the user's computer (${window.api.nenTang === "win32" ? "Windows" : window.api.nenTang}).`];
    if (p.rieng) dong.push(`This is a private one-on-one chat between you and the user (${tenNguoi}).`);
    else dong.push(`This is a group chat. Participants: the human user (${tenNguoi}) and these AIs: ${ais.join(", ")}.`);
    dong.push(`What you may do in this room: ${MO_TA_QUYEN[quyen]}`);
    if (quyen !== "chat") {
      if (p.thuMuc) dong.push(`Working folder: ${p.thuMuc}${p.thuMucThem?.length ? ` (extra folders: ${p.thuMucThem.join(", ")})` : ""}`);
      else dong.push("No working folder was chosen; you start in an empty scratch folder.");
      const coMayTinh = !khongMayTinh(id, quyen);
      const cdAi = cd.ai[id] || {};
      const eng = PCA.engine[cdAi.engine] || {};
      const tenMcp = eng.tenMcp || { "trinh-duyet": "trinh-duyet", "man-hinh": "man-hinh" };
      if (p.mayTinh?.trinhDuyet && coMayTinh) dong.push(`You also have browser-control tools (MCP server "${tenMcp["trinh-duyet"]}", Playwright): open pages, click, type, read content.`);
      if (p.mayTinh?.manHinh && coMayTinh) dong.push(`You also have Windows desktop-control tools (MCP server "${tenMcp["man-hinh"]}", Windows-MCP): screenshots, mouse, keyboard, launching apps.`);
      // Chạy với cấu hình riêng của app (DeepSeek; Gemini CLI bằng API key): plugin / MCP / kết nối của người dùng KHÔNG có.
      const cauHinhRieng = !!eng.cauHinhRieng || (cdAi.engine === "gemini-cli" && (cdAi.ketNoi === "api" || cdAi.ketNoi === "tu-dong"));
      if (cauHinhRieng)
        dong.push(
          `Only the project's own config in the working folder applies to you${quyen === "doc" ? " (read-only use)" : ""}; the user's personal skills, plugins, MCP servers and connected accounts are not loaded in this run.`,
        );
      else if (quyen === "toan" || (quyen === "sua" && p.dungKetNoi) || quyen === "doc")
        dong.push(
          quyen === "doc"
            ? "Your installed skills are available (read-only use)."
            : "Your user's own installed skills, plugins, MCP servers and connected accounts/connectors are available in this room; use them when they help.",
        );
      if (p.chiaAgent)
        dong.push(
          `The user has explicitly opted in to multi-agent work in this room: when a task has independent parts, split them across parallel sub-agents (Claude: the Agent tool, or the Workflow tool for larger orchestrations; DeepSeek: the Agent tool; Codex: spawn_agent; Antigravity: subagents), give each a clear self-contained brief, then merge and double-check their results before answering. ${gioiHanAgent.cauNhacAgent(gioiHanAgent.gioiHanPhong(p))} Small or sequential tasks: just do them yourself.`,
        );
    }
    dong.push("Rules:");
    dong.push("- Reply in the language the user writes in (usually Vietnamese). Be natural and reasonably concise, like a chat message. Use Markdown when it helps.");
    dong.push("- Speak only for yourself. Never write lines for other participants and never start your reply with your own name.");
    const nhacKhac = p.rieng ? "" : dsNhacKhac(p, id);
    if (nhacKhac) dong.push(`- To ask another AI for input, mention it with ${nhacKhac} — only when genuinely useful, never yourself. Other AIs may work in the same folder: don't undo their work without saying so.`);
    if (quyen !== "chat") {
      dong.push("- When you used tools, end with a short summary of what you did (files changed, commands run, results).");
      const vd = window.api.nenTang === "win32" ? "C:\\Users\\me\\Desktop\\shot.png" : "/home/me/shot.png";
      dong.push(
        `- To show the user an image, video or audio file (a screenshot, chart, rendered video…), put its absolute local path in Markdown image syntax, e.g. ![screenshot](${vd}) — wrap paths with spaces in <…>. The app displays it inline in the chat and the user can right-click it to open its folder. Never paste base64 data.`,
      );
    }
    if (p.tinNhan?.some((t) => t.tep?.length))
      dong.push("- Files the user attached appear as \"(Attached image/video/…: path)\". Images are also sent to you directly when your tool supports it — look at them before answering.");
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
      // Phiên nối tiếp vẫn nhớ số agent lúc mở phiên: nhắc lại con số hiện tại (có thể vừa đổi trong ⚙ Tác vụ nền).
      const chia = p.chiaAgent && (p.quyen || "chat") !== "chat" ? ` Multi-agent work stays allowed: ${gioiHanAgent.cauNhacAgent(gioiHanAgent.gioiHanPhong(p))}` : "";
      return [
        "New messages in this chat since your last reply (oldest first):",
        ds.join("\n\n"),
        "",
        `(Room settings now — ${dong.slice(2, 4).join(" ")}${chia})`,
        `Now write ${AI[id].ten}'s next message.`,
      ].join("\n");
    }
    return [...dong, "", "Conversation so far (oldest first):", ds.join("\n\n"), "", `Now write ${AI[id].ten}'s next message.`].join("\n");
  }

  // Đường API key ở phòng 💬 Chỉ trò chuyện (Ultraconnector): không có phiên app — mỗi lượt gửi toàn bộ lịch sử, tách
  // thành khối (lời dặn hệ thống / từng tin cũ / câu chốt) để API của Claude cache phần đầu giữa các lượt.
  function canPromptApi(p, id) {
    if ((p.quyen || "chat") !== "chat") return false;
    const cd = PCA.duLieu.caiDat.ai[id] || {};
    return !!PCA.engine[cd.engine]?.chiApi || cd.ketNoi === "api" || cd.ketNoi === "tu-dong";
  }
  // Cửa sổ lịch sử tối đa 60 tin / 90.000 ký tự, trượt theo BẬC (không trượt từng tin) để phần đầu giữ nguyên nhiều lượt
  // liền — cache của Claude API còn dùng được: giới hạn số tin trượt bậc 20 tin; giới hạn ký tự (tin dài) trượt bậc 4 tin,
  // bỏ đúng phần cũ cần bỏ (không bỏ cả 20 tin). Luôn giữ ít nhất tin cuối.
  const BAC_LICH_SU = 20;
  const BAC_KY_TU = 4;
  function cuaSoLichSu(tat, toiDaTin = 60, toiDaKyTu = 90000) {
    let bat = 0;
    while (tat.length - bat > toiDaTin) bat += BAC_LICH_SU;
    let tong = 0;
    let sc = tat.length;
    for (let i = tat.length - 1; i >= 0; i--) {
      tong += tat[i].length;
      if (tong > toiDaKyTu) break;
      sc = i;
    }
    if (sc > bat) bat = Math.ceil(sc / BAC_KY_TU) * BAC_KY_TU;
    return tat.slice(Math.min(bat, Math.max(0, tat.length - 1)));
  }
  PCA.cuaSoLichSu = cuaSoLichSu;
  function taoPromptApi(p, id) {
    const { dong, tenNguoi } = boiCanh(p, id);
    const tat = p.tinNhan.filter((t) => !t.loi).map((t) => dongLichSu(t, tenNguoi));
    return { heThong: dong.join("\n"), lichSu: cuaSoLichSu(tat), cuoi: `Now write ${AI[id].ten}'s next message.` };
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
    // Cửa sổ đang ẩn / thu nhỏ: không vẽ (run.live vẫn nhận đủ dữ liệu) — hiện lại thì vẽ bù (dưới).
    if (PCA.cuaSo?.an) return;
    run.henVe = requestAnimationFrame(() => {
      run.henVe = null;
      PCA.capNhatPhong(phongId, "live");
    });
  }
  PCA.khiHienLai?.add(() => {
    for (const [phongId, run] of PCA.chay) if (run.live) henCapNhatLive(phongId);
  });

  // ---------------------------------------------------------------- Agents: dữ liệu, đếm toàn app, mục cài đặt
  // Cây cha–con, đếm, lọc, chữ số liệu: agent-cay.js (hàm thuần, nạp trước file này).
  const agentCay = window.agentCay;
  const TOI_DA_AGENT_TIN = 300; // agent lưu vào mỗi tin (Ultracode có thể chạy cả nghìn)
  const TRUONG_AGENT = ["ten", "kieu", "cha", "trangThai", "tokens", "congCu", "thoiGianMs", "congCuCuoi", "tomTat", "maCongCu", "loaiViec"];
  const SVG16 = (noiDung, lop = "") =>
    `<svg${lop ? ` class="${lop}"` : ""} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${noiDung}</svg>`;
  const ICON_AG = {
    bot: '<svg class="ic-bot" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="8" width="15" height="11" rx="3.5"/><path d="M12 8V5"/><circle cx="12" cy="4" r="1"/><path d="M9.5 12.5v1.5M14.5 12.5v1.5M2.5 12.5v2.5M21.5 12.5v2.5"/></svg>',
    x: SVG16('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>'),
    dung: SVG16('<rect x="4" y="4" width="8" height="8" rx="1.75" fill="currentColor"/>'),
  };
  // Biểu tượng trạng thái của một dòng agent: vòng quay (hoạt ảnh CSS, tự dừng khi cửa sổ ẩn) / ✓ / ✕ / ■.
  const ICON_TT = {
    dang: SVG16('<circle cx="8" cy="8" r="5.75" opacity=".28"/><path d="M8 2.25A5.75 5.75 0 0 1 13.75 8"/>', "ag-xoay"),
    xong: SVG16('<path d="M3.5 8.5l3 3 6-7"/>'),
    loi: SVG16('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>'),
    dung: SVG16('<rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor"/>'),
  };
  const TEN_TRANG_THAI = { dang: "đang chạy", xong: "xong", loi: "lỗi", dung: "đã dừng" };
  // Nhãn loại việc khi engine không cho tên kiểu (Claude task_type).
  const NHAN_LOAI_VIEC = { local_agent: "agent", local_workflow: "workflow", local_bash: "lệnh nền", remote_agent: "agent từ xa", mcp_task: "MCP", monitor_mcp: "theo dõi" };
  const GIOI_HAN_DONG_AG = 200; // mỗi nhóm của bảng vẽ tối đa 200 dòng theo bộ lọc, còn lại ghi "và N agent khác"
  const CHU_LOC_RONG = { dang: "Không có agent nào đang chạy.", loi: "Không có agent nào bị lỗi.", "tat-ca": "" };

  // Chỉ ghi vào DOM khi giá trị đổi (ít việc cho trình duyệt; cửa sổ ẩn thì không ai gọi tới đây).
  const datChu = (e, chu) => {
    if (e.textContent !== chu) e.textContent = chu;
  };
  const datAn = (e, an) => {
    if (e.hidden !== an) e.hidden = an;
  };
  // Đếm của tin đã lưu không đổi: nhớ theo mảng agent của tin.
  const demDaLuu = new WeakMap();
  function demTin(t) {
    let d = demDaLuu.get(t.agent);
    if (!d) demDaLuu.set(t.agent, (d = agentCay.dem(t.agent)));
    return d;
  }

  // Một dòng agent của bảng: [đường nối][trạng thái] tên  [loại] / số liệu / tóm tắt (kẹp 2 dòng). Nhân bản từ mẫu; mỗi
  // dòng nhớ giá trị đã vẽ (_v) để lần sau chỉ đổi phần khác.
  let mauDongAg = null;
  let mauIconTT = null; // trạng thái → <svg> đã dựng sẵn (nhân bản nhanh hơn phân tích chuỗi SVG cho từng dòng)
  const mauKe = {};
  function taoDongAg() {
    if (!mauDongAg) {
      mauDongAg = el(
        "div",
        "ag",
        '<span class="ag-le" aria-hidden="true"></span><span class="ag-icon" role="img"></span><div class="ag-chu"><div class="ag-hang"><span class="ag-ten"></span><span class="ag-loai" hidden></span></div><div class="ag-so"></div><div class="ag-tt" hidden></div></div>',
      );
      mauDongAg.setAttribute("role", "treeitem");
      mauIconTT = Object.fromEntries(Object.entries(ICON_TT).map(([k, svg]) => [k, el("span", "", svg).firstElementChild]));
      for (const [c, lop] of [
        ["│", "ke-doc"],
        ["├", "ke-nhanh"],
        ["└", "ke-cuoi"],
        [" ", ""],
      ])
        mauKe[c] = el("i", lop);
    }
    const h = mauDongAg.cloneNode(true);
    const chu = h.children[2];
    h._e = { le: h.children[0], icon: h.children[1], ten: chu.children[0].children[0], loai: chu.children[0].children[1], so: chu.children[1], tt: chu.children[2] };
    h._v = { ke: "", loai: "", tomTat: "", coCon: false }; // = trạng thái của mẫu: giá trị trống không tốn lần ghi nào
    return h;
  }
  function veSoAg(h, a, bayGio) {
    const so = agentCay.dongSo(a, bayGio);
    if (h._v.so !== so) {
      h._v.so = so;
      h._e.so.textContent = so;
    }
  }
  function veDongAg(h, { a, sau, ke, coCon }, bayGio) {
    const v = h._v;
    const e = h._e;
    const tt = Object.hasOwn(ICON_TT, a.trangThai) ? a.trangThai : "dang";
    if (v.tt !== tt) {
      if (v.tt) h.classList.remove(`ag-${v.tt}`);
      h.classList.add(`ag-${tt}`);
      v.tt = tt;
      e.icon.replaceChildren(mauIconTT[tt].cloneNode(true));
      e.icon.setAttribute("aria-label", TEN_TRANG_THAI[tt]);
    }
    if (v.sau !== sau) {
      v.sau = sau;
      h.setAttribute("aria-level", String(sau + 1));
      if (sau) h.style.setProperty("--sau", String(sau));
      else h.style.removeProperty("--sau");
    }
    if (v.ke !== ke) {
      v.ke = ke;
      e.le.replaceChildren(...Array.from(ke, (c) => (mauKe[c] || mauKe[" "]).cloneNode(false)));
    }
    if (v.coCon !== !!coCon) {
      v.coCon = !!coCon;
      h.classList.toggle("ag-co-con", v.coCon);
    }
    // Chú thích khi rê chuột chỉ cho chữ dài (có thể bị cắt "…").
    const ten = String(a.ten || "Agent con");
    if (v.ten !== ten) {
      if (ten.length > 24 || v.ten?.length > 24) e.ten.title = ten.length > 24 ? ten : "";
      v.ten = ten;
      e.ten.textContent = ten;
    }
    const loai = String(a.kieu || NHAN_LOAI_VIEC[a.loaiViec] || "");
    if (v.loai !== loai) {
      if (loai.length > 14 || v.loai.length > 14) e.loai.title = loai.length > 14 ? loai : "";
      if (!loai !== !v.loai) e.loai.hidden = !loai;
      v.loai = loai;
      e.loai.textContent = loai;
    }
    veSoAg(h, a, bayGio);
    const tomTat = String(a.tomTat || "");
    if (v.tomTat !== tomTat) {
      if (!tomTat !== !v.tomTat) e.tt.hidden = !tomTat;
      v.tomTat = tomTat;
      e.tt.textContent = tomTat;
      e.tt.title = tomTat.length > 60 ? tomTat : "";
    }
  }
  // Vẽ các dòng của một nhóm theo khóa (đối tượng agent — giữ nguyên suốt lượt): tạo / cập nhật / dời / bỏ dòng, không
  // dựng lại cả danh sách. nhom: { cay, them, hang: Map(agent → dòng) }.
  function veCayAg(nhom, dong, tong, bayGio) {
    if (!nhom.hang.size) {
      // Nhóm đang trống (lần vẽ đầu, đổi bộ lọc…): dựng hết vào một fragment rồi gắn một lần.
      const f = document.createDocumentFragment();
      for (const d of dong) {
        const h = taoDongAg();
        nhom.hang.set(d.a, h);
        veDongAg(h, d, bayGio);
        f.appendChild(h);
      }
      nhom.cay.appendChild(f);
    } else {
      const conLai = new Set(nhom.hang.keys());
      for (const d of dong) conLai.delete(d.a);
      for (const a of conLai) {
        nhom.hang.get(a).remove();
        nhom.hang.delete(a);
      }
      let truoc = null;
      for (const d of dong) {
        let h = nhom.hang.get(d.a);
        if (!h) nhom.hang.set(d.a, (h = taoDongAg()));
        veDongAg(h, d, bayGio);
        const viTri = truoc ? truoc.nextSibling : nhom.cay.firstChild;
        if (viTri !== h) nhom.cay.insertBefore(h, viTri);
        truoc = h;
      }
    }
    const con = tong - dong.length;
    datChu(nhom.them, con > 0 ? `và ${con} agent khác` : "");
    datAn(nhom.them, con <= 0);
  }

  // Danh sách nền (Claude background_tasks_changed) vừa đổi: đóng agent nền biến mất khi còn "đang chạy" (agent kẹt).
  function dongAgentNen(l, ids) {
    l.nenDaThay ??= new Set();
    const moi = Array.isArray(ids) ? ids : [];
    const bayGio = Date.now();
    for (const id of agentCay.canDongNen(l.agent.values(), l.nenDaThay, moi)) {
      const a = l.agent.get(id);
      if (!a) continue;
      a.trangThai = "xong";
      a.ketThuc ??= bayGio;
      a.daDongNen = true;
    }
    for (const id of moi) l.nenDaThay.add(id);
  }

  // Huy hiệu ở thanh bên (#nut-agent .dem-agent) = tổng agent "đang chạy" trên mọi phòng. Gộp cập nhật 250 ms; cửa sổ ẩn thì
  // không vẽ (hiện lại mới vẽ bù — PCA.khiHienLai).
  let henDem = null;
  let demCho = false;
  let demDaVe = null;
  function demAgentDangChay() {
    let n = 0;
    for (const run of PCA.chay?.values() || []) for (const a of run.live?.agent?.values() || []) if (a.trangThai === "dang") n++;
    return n;
  }
  function henDemAgent() {
    if (!henDem) henDem = setTimeout(veDemAgent, 250);
  }
  PCA.henDemAgent = henDemAgent;
  function veDemAgent() {
    clearTimeout(henDem);
    henDem = null;
    if (PCA.cuaSo?.an) {
      demCho = true;
      return;
    }
    demCho = false;
    const nut = document.getElementById("nut-agent");
    if (!nut) return;
    const n = demAgentDangChay();
    if (n === demDaVe) return;
    demDaVe = n;
    const dem = nut.querySelector(".dem-agent");
    dem.textContent = n > 999 ? "999+" : String(n);
    dem.hidden = !n;
    nut.classList.toggle("co-dang", n > 0);
    nut.setAttribute("aria-label", n ? `Agents: ${n} agent đang chạy` : "Agents: không có agent đang chạy");
  }

  // Bảng Agents đang mở ở các khung: vẽ lại (lượt vừa xong → chuyển xuống phần "gần đây"). Ẩn thì để nhịp 1 giây của khung
  // vẽ bù khi hiện lại.
  let henBang = null;
  function henVeLaiBangAgent() {
    if (henBang) return;
    henBang = setTimeout(() => {
      henBang = null;
      if (PCA.cuaSo?.an) return;
      for (const v of PCA.khung?.values() || []) if (v.agUi && !v.e?.["ngan-tac-vu"]?.hidden) v.veTacVu();
    }, 0);
  }

  // Thanh bên: nút Agents (khe #khe-agent dựng sẵn trong index.html). Bấm: các phòng có agent đang chạy + 5 phòng gần nhất có
  // agent → mở phòng và bảng Agents của nó.
  function ganNutAgent() {
    const khe = document.getElementById("khe-agent");
    if (!khe || document.getElementById("nut-agent")) return;
    const nut = el("button", "muc-ben nut-agent", `${ICON_AG.bot}<span class="nut-agent-chu">Agents</span><span class="dem-agent" hidden></span>`);
    nut.type = "button";
    nut.id = "nut-agent";
    nut.title = "Agents: agent con của các AI trong mọi phòng";
    nut.setAttribute("aria-haspopup", "true");
    nut.addEventListener("click", () => moPopAgent(nut));
    khe.appendChild(nut);
    demDaVe = null;
    veDemAgent();
  }
  PCA.khiKhoiDong?.add(ganNutAgent);
  PCA.khiHienLai?.add(() => {
    if (demCho || demDaVe) veDemAgent();
    henVeLaiBangAgent();
  });
  PCA.khiXoaPhong?.add(henDemAgent);
  // Đổi mức quyền ở hàng công cụ: ghi chú của bảng Agents đang mở đổi chỗ (xem veGioiHanTom).
  PCA.khiDoiPhong?.add((p) => {
    for (const v of PCA.khung?.values() || []) if (v.phongId === p?.id && v.agUi) v.veGioiHanTom();
  });

  function moBangAgentCuaPhong(phongId) {
    PCA.moPhongTuThongBao(phongId);
    const k = PCA.bocCuc.khung.find((x) => x.phongId === phongId);
    PCA.khung.get(k?.id)?.moTacVu?.(true);
  }

  function moPopAgent(neo) {
    const dang = [];
    for (const [phongId, run] of PCA.chay) {
      const p = PCA.phong(phongId);
      const ds = [...(run.live?.agent?.values() || [])];
      const d = agentCay.dem(ds);
      if (p && d.dang) dang.push({ p, ai: run.live.id, d, tong: ds.length });
    }
    const daCo = new Set(dang.map((x) => x.p.id));
    const ganDay = [];
    for (const p of PCA.duLieu.phong) {
      if (daCo.has(p.id) || (p.loai && p.loai !== "chat")) continue;
      const t = p.tinNhan?.findLast((x) => x.agent?.length);
      if (t) ganDay.push({ p, t });
    }
    ganDay.sort((x, y) => (y.t.luc || 0) - (x.t.luc || 0));
    const dong = (p, ai, phu) =>
      `<button type="button" class="pa-phong" data-phong="${maHoa(p.id)}">${PCA.avatar(ai, "nho")}<span class="pa-chu"><span class="pa-ten">${maHoa(p.ten)}</span><span class="pa-phu">${phu}</span></span></button>`;
    const tong = dang.reduce((s, x) => s + x.d.dang, 0);
    const hop = el(
      "div",
      "pop-agent",
      `<div class="pa-dau">${ICON_AG.bot}<b>Agents</b><span class="pa-tong">${tong ? `${tong} đang chạy` : "không có agent đang chạy"}</span></div>
      ${dang.length ? `<div class="pa-nhom-ten">Đang chạy</div>${dang.map((x) => dong(x.p, x.ai, `${AI[x.ai]?.ten || ""} · <span class="pa-so-dang">${x.d.dang} đang chạy</span> · ${x.tong} agent`)).join("")}` : ""}
      ${
        ganDay.length
          ? `<div class="pa-nhom-ten">Gần đây</div>${ganDay
              .slice(0, 5)
              .map(({ p, t }) => {
                const d = agentCay.dem(t.agent);
                return dong(p, t.tu, `${AI[t.tu]?.ten || ""} · ${t.agent.length} agent${d.loi ? ` · <span class="pa-so-loi">${d.loi} lỗi</span>` : ""} · ${gio(t.luc)}`);
              })
              .join("")}`
          : ""
      }
      ${!dang.length && !ganDay.length ? '<p class="pa-trong">Chưa phòng nào có agent con. Bật Chia agent (hoặc Ultracode của Claude) để AI chia việc.</p>' : ""}`,
    );
    hop.addEventListener("click", (e) => {
      const b = e.target.closest(".pa-phong");
      if (!b) return;
      PCA.dongPopover();
      moBangAgentCuaPhong(b.dataset.phong);
    });
    PCA.moPopover(neo, hop, { rong: 320 });
    setTimeout(() => hop.querySelector(".pa-phong")?.focus({ preventScroll: true }), 0);
  }

  // Mục "Agents" của trang Cài đặt hợp nhất (trang đó dựng tiêu đề mục từ ten / icon).
  function taoMucCaiDatAgent() {
    const goc = el(
      "div",
      "cd-agents",
      `<label class="cd-agent-hang"><span class="cd-agent-chu"><span class="cd-agent-nhan">Tự mở bảng Agents khi AI chia việc</span><span class="cd-agent-ghi">Agent con đầu tiên của một lượt xuất hiện thì bảng Agents tự mở bên phải khung chat — mỗi lượt một lần, khi khung rộng từ 900px. Bảng vẫn mở được bất cứ lúc nào bằng nút Agents của khung.</span></span><input type="checkbox" class="cd-agent-tu-mo" role="switch"></label>`,
    );
    const o = goc.querySelector(".cd-agent-tu-mo");
    o.checked = PCA.duLieu?.caiDat?.agentTuMo !== false;
    o.addEventListener("change", () => {
      PCA.duLieu.caiDat.agentTuMo = o.checked;
      PCA.luu();
    });
    return goc;
  }
  PCA.mucCaiDatThem?.push({ id: "agents", ten: "Agents", icon: "bot", thuTu: 50, tao: taoMucCaiDatAgent });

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
        if (ev.cha) cu.cha = ev.cha;
      } else {
        // cha: công cụ Agent của agent con đã gọi bước này (Claude parent_tool_use_id) — khớp agent.maCongCu.
        l.buoc.push({ id: ev.id, ten: ev.ten || "Công cụ", moTa: ev.moTa || "", trangThai: ev.trangThai || "dang", ketQua: ev.ketQua || "", phu: !!ev.phu, cha: ev.cha || null });
        if (l.buoc.length > 400) l.buoc.splice(0, l.buoc.length - 400);
      }
    } else if (ev.loai === "ghi-chu") {
      // Thông báo một lần (vd. Ultracode không bật được) đã hiện trong phòng rồi: không lặp lại ở ô "đang làm".
      if (ev.text && ev.text === PCA.phong(phongId)?.thongBaoDaHien?.[l.id]) return;
      l.ghiChu = ev.text;
    }
    else if (ev.loai === "suy-nghi") l.suyNghi = ev.text;
    else if (ev.loai === "viec") l.viec = ev.ds;
    else if (ev.loai === "thong-tin") l.model = [ev.model, ev.effort].filter(Boolean).join(" · ");
    else if (ev.loai === "agent" && ev.id) {
      const cu = l.agent.get(ev.id) || { id: ev.id, ten: "Agent con", kieu: "", cha: null, trangThai: "dang", batDau: Date.now(), ketThuc: undefined, mocThoiGian: undefined };
      for (const k of TRUONG_AGENT) {
        if (ev[k] === undefined || ev[k] === null || ev[k] === "") continue;
        // Đã dọn vì biến mất khỏi danh sách nền: tiến độ đến muộn không làm agent "đang chạy" lại.
        if (k === "trangThai" && ev[k] === "dang" && cu.daDongNen) continue;
        cu[k] = ev[k];
      }
      if (typeof ev.thoiGianMs === "number") cu.mocThoiGian = Date.now(); // đồng hồ trôi tiếp từ con số CLI vừa báo
      if (cu.trangThai === "dang") cu.ketThuc = undefined;
      else if (!cu.ketThuc) cu.ketThuc = Date.now();
      l.agent.set(ev.id, cu);
      henDemAgent();
    } else if (ev.loai === "agent-nen") {
      dongAgentNen(l, ev.ids);
      henDemAgent();
    }
    henCapNhatLive(phongId);
  }

  async function hoiMotAi(p, id, run) {
    run.aiDangLam = id;
    run.ma = maMoi();
    run.live = { id, chu: "", buoc: [], ghiChu: "", suyNghi: "", viec: null, batDauLuc: Date.now(), model: PCA.nhanModel(id), agent: new Map() };
    PCA.yeuCau.set(run.ma, { onSuKien: (ev) => xuLySuKien(p.id, run, ev) });
    PCA.capNhatPhong(p.id, "live");
    await PCA.luuNgay();
    const phien = p.phien?.[id];
    const coPhien = !!(phien?.id && (phien.thuMuc || null) === (p.thuMuc || null));
    try {
      return await window.api.hoi({
        id,
        maYeuCau: run.ma,
        phong: {
          id: p.id,
          ten: p.ten, // cho thông báo "Claude trả lời trong «…»" khi app đang chạy ngầm
          thuMuc: p.thuMuc,
          thuMucThem: p.thuMucThem || [],
          quyen: p.quyen || "chat",
          mayTinh: p.mayTinh || {},
          chiaAgent: !!p.chiaAgent,
          // Số agent con chạy song song (app truyền xuống công cụ khi phòng cho chạy agent con, không bao giờ ở Chỉ trò chuyện).
          soAgentToiDa: p.soAgentToiDa,
          agentKhongGioiHan: !!p.agentKhongGioiHan,
          agentDaDat: !!p.agentDaDat,
          dungKetNoi: !!p.dungKetNoi,
          phien: coPhien ? phien.id : null,
        },
        promptDayDu: taoPrompt(p, id, "day-du"),
        promptTiep: coPhien ? taoPrompt(p, id, "tiep", phien.den) : null,
        promptApi: canPromptApi(p, id) ? taoPromptApi(p, id) : null,
        // Ảnh người dùng gửi từ sau câu trả lời gần nhất của AI này: gửi kèm để AI xem được (tiến trình chính đọc file).
        anh: anhMoiCho(p, id),
        // Đường không có phiên (API key, phiên mới gửi cả lịch sử): ảnh gần nhất trong lịch sử phòng — hỏi tiếp về ảnh
        // đã gửi ở lượt trước AI vẫn thấy ảnh.
        anhLichSu: anhLichSu(p),
      });
    } finally {
      PCA.yeuCau.delete(run.ma);
      PCA.taiTrangThaiApi?.(); // Tự động có thể vừa tạm ngưng API (hết tiền / key hỏng): cập nhật cho lần hỏi hạn mức sau
    }
  }

  // Từ sau câu trả lời (không lỗi) gần nhất của AI này: lượt lỗi (mạng, 429…) thì lượt sau gửi lại ảnh. Ảnh khai sai định
  // dạng không còn làm API báo lỗi mãi: tiến trình chính lấy định dạng theo nội dung file, không theo đuôi.
  function anhMoiCho(p, id) {
    const ds = [];
    for (let i = p.tinNhan.length - 1; i >= 0; i--) {
      const t = p.tinNhan[i];
      if (t.tu === id && !t.loi) break;
      if (t.tu === "nguoi") for (const x of [...(t.tep || [])].reverse()) if (x?.loai === "anh" && typeof x.duong === "string") ds.unshift(x.duong);
    }
    return ds.slice(-4);
  }
  function anhLichSu(p) {
    const ds = [];
    for (let i = p.tinNhan.length - 1; i >= Math.max(0, p.tinNhan.length - 60) && ds.length < 4; i--) {
      const t = p.tinNhan[i];
      if (t.tu === "nguoi") for (const x of [...(t.tep || [])].reverse()) if (ds.length < 4 && x?.loai === "anh" && typeof x.duong === "string" && !ds.includes(x.duong)) ds.unshift(x.duong);
    }
    return ds;
  }

  PCA.chayHangDoi = async (phongId, hangDoi) => {
    const p = PCA.phong(phongId);
    if (!p || PCA.chay.get(phongId)?.dangBan) return;
    const run = { dangBan: true, daBamDung: false, ma: null, aiDangLam: null, live: null };
    PCA.chay.set(phongId, run);
    PCA.baoPhongChay?.();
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
            p.tinNhan.push({ id: maMoi(), tu: id, text: `${(live.chu || "").trim()}\n\n_(đã dừng giữa chừng)_`.trim(), luc: Date.now(), buoc: gonBuoc(live.buoc), agent: gonAgent(live.agent, "dung"), dung: true });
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
          // Lượt kết thúc khi workflow / agent nền chưa xong (CLI thoát, quá giờ…): agent còn chạy là "đã dừng".
          agent: gonAgent(live?.agent, kq?.chuaXong ? "dung" : "xong"),
          model: kq?.model ? [kq.model, nhanEffortTin(id, p, kq)].filter(Boolean).join(" · ") : live?.model || "",
          thoiGian: live ? Math.round((Date.now() - live.batDauLuc) / 1000) : 0,
        };
        if (tin.loi) tin.thuLai = id;
        // Thông báo của CLI (vd. Ultracode không bật được): hiện MỘT lần trong phòng, lượt sau giống hệt thì thôi.
        // Tin lỗi có thể bị "↻ Thử lại" xóa đi: chỉ ghi nhận "đã báo" khi tin trả lời xong bình thường.
        p.thongBaoDaHien ??= {};
        if (kq?.thongBao && p.thongBaoDaHien[id] !== kq.thongBao) {
          tin.thongBao = kq.thongBao;
          if (!tin.loi) p.thongBaoDaHien[id] = kq.thongBao;
        } else if (kq?.ultracode === true || (kq?.ok && kq.duongKetNoi === "api" && !kq.thongBao)) delete p.thongBaoDaHien[id];
        p.tinNhan.push(tin);
        if (kq?.ok && kq.phien) p.phien[id] = { id: kq.phien, den: p.tinNhan.length, thuMuc: p.thuMuc || null };
        // Trả lời bằng API trực tiếp (không có phiên app): phiên app cũ không biết lượt này — lần sau chạy bằng app thì gửi
        // lại toàn bộ lịch sử phòng thay vì nối phiên (nối phiên bỏ qua tin của chính AI này).
        else if (kq?.ok && kq.duongKetNoi === "api" && p.phien?.[id]) delete p.phien[id];
        PCA.luu();
        PCA.capNhatPhong(phongId, "tin");
        if (tin.loi) continue;
        tuDichNeuCan(p, tin);
        // Người dùng đã nhắn dồn trong lúc chờ: các AI không tự gọi nhau thêm lượt nữa — nhường lượt cho tin của người dùng.
        if (PCA.choGui.get(phongId)?.length) continue;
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
      PCA.baoPhongChay?.();
      PCA.capNhatPhong(phongId, "chay");
      // Tin nhắn dồn: lượt xong (hoặc bấm "Gửi ngay") thì gửi cả hàng chờ một lượt. Bấm Dừng thì giữ lại, chờ người dùng
      // tự gửi (nút "Gửi ngay" trên hàng chờ, hoặc gửi tin mới là gửi kèm).
      if (PCA.choGui.get(phongId)?.length && (!run.daBamDung || run.guiNgay)) PCA.guiHangCho(phongId);
    }
  };

  // Agent của một lượt vừa xong → lưu vào tin: tối đa 300 (mới nhất, kèm đủ tổ tiên để cây trong lịch sử không đứt), giữ id
  // + cha để vẽ lại cây. giay: thời gian CLI báo (thoiGianMs) nếu có, không thì theo đồng hồ giao diện.
  // Lượt vừa xong cũng là lúc huy hiệu thanh bên đếm lại và bảng Agents đang mở chuyển lượt này xuống phần "gần đây".
  function gonAgent(map, trangThaiCuoi = "xong") {
    henDemAgent();
    henVeLaiBangAgent();
    if (!map?.size) return undefined;
    const bayGio = Date.now();
    return agentCay.chonGiuLai([...map.values()], TOI_DA_AGENT_TIN).map((a) => ({
      id: a.id,
      cha: a.cha ?? null,
      loaiViec: a.loaiViec || undefined,
      ten: a.ten,
      kieu: a.kieu || "",
      trangThai: a.trangThai === "dang" ? trangThaiCuoi : a.trangThai,
      tomTat: a.tomTat || "",
      tokens: a.tokens,
      congCu: a.congCu,
      giay: agentCay.giayCua(a, bayGio) ?? 0,
    }));
  }

  function gonBuoc(ds) {
    return (ds || []).slice(-300).map((b) => ({ ten: b.ten, moTa: b.moTa, trangThai: b.trangThai === "dang" ? "xong" : b.trangThai, ketQua: b.ketQua || "", ...(b.cha ? { cha: b.cha } : {}) }));
  }
  // cho kiểm thử (test/cli.test.js: dòng của CLI → sự kiện → giao diện → tin lưu)
  PCA.xuLySuKienChat = xuLySuKien;
  PCA.gonAgentChat = gonAgent;
  PCA.gonBuocChat = gonBuoc;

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

  // Tin "nhắn dồn": người dùng nhắn tiếp trong lúc AI đang trả lời (như Claude). Không đưa ngay vào p.tinNhan — mỗi AI
  // nhớ đã đọc tới tin thứ mấy (phien.den), chèn giữa lượt thì AI đang trả lời sẽ coi như đã đọc mà thật ra chưa thấy.
  // Giữ ở đây (trong bộ nhớ) rồi gửi một lượt khi lượt hiện tại xong / bấm "Gửi ngay".
  PCA.choGui = new Map(); // phongId → [{ id, text, luc }]

  // Gửi một lượt gồm các tin của người dùng (một tin, hoặc cả hàng chờ): AI được gọi theo @ trong các tin đó.
  function guiLuot(phongId, ds, { tuHangCho = false } = {}) {
    const p = PCA.phong(phongId);
    if (!p || !ds.length) return false;
    const trong = PCA.aiTrongPhong(p);
    if (!trong.length) {
      PCA.moHopKetNoi();
      return false;
    }
    const tatCa = ds.map((t) => t.text).join("\n");
    let hangDoi = p.rieng ? [p.rieng] : timNhac(tatCa, p);
    if (!hangDoi.length) {
      const md = PCA.duLieu.caiDat.aiMacDinh;
      hangDoi = [trong.includes(md) ? md : trong[0]];
    }
    // Không gửi (hạn mức gần hết, người dùng chọn không): tin gõ tay giữ trong ô soạn; tin trong hàng chờ vẫn ở hàng chờ.
    if (PCA.xacNhanHanMuc && !PCA.xacNhanHanMuc(hangDoi)) return false;
    if (tuHangCho) PCA.choGui.delete(phongId);
    for (const t of ds) p.tinNhan.push({ id: t.id || maMoi(), tu: "nguoi", text: t.text, luc: t.luc || Date.now(), ...(t.tep?.length ? { tep: t.tep } : {}) });
    const doiTen = p.ten === "Phòng chat mới";
    if (doiTen) p.ten = ds[0].text.replace(/@\w+/g, "").trim().slice(0, 40) || ds[0].tep?.[0]?.ten || "Phòng chat";
    PCA.luu();
    PCA.capNhatPhong(phongId, "tin");
    if (doiTen) PCA.capNhatPhong(phongId, "dau");
    PCA.chayHangDoi(phongId, hangDoi);
    return true;
  }

  // Gửi cả hàng chờ của phòng: đang bận thì dừng câu đang trả lời rồi gửi ngay (finally của chayHangDoi gửi).
  PCA.guiHangCho = (phongId) => {
    const ds = PCA.choGui.get(phongId);
    if (!ds?.length) return false;
    const run = PCA.chay.get(phongId);
    if (run?.dangBan) {
      run.guiNgay = true;
      PCA.dungPhong(phongId);
      PCA.capNhatPhong(phongId, "tin");
      return true;
    }
    return guiLuot(phongId, [...ds], { tuHangCho: true });
  };

  PCA.boHangCho = (phongId, idTin) => {
    const ds = PCA.choGui.get(phongId) || [];
    const i = ds.findIndex((t) => t.id === idTin);
    if (i < 0) return null;
    const [t] = ds.splice(i, 1);
    if (!ds.length) PCA.choGui.delete(phongId);
    PCA.capNhatPhong(phongId, "tin");
    return t;
  };

  // guiNgay: gửi ngay cả khi AI đang trả lời (dừng câu đang trả lời) — Ctrl+Enter.
  // tep: [{ duong, loai, ten }] — ảnh / video / âm thanh đính kèm (media-tin.js). Tin chỉ có tệp (không chữ) vẫn gửi.
  PCA.guiTinChat = (phongId, textGoc, { guiNgay = false, tep = [] } = {}) => {
    const text = String(textGoc || "").trim();
    const p = PCA.phong(phongId);
    const dsTep = (Array.isArray(tep) ? tep : []).filter((x) => x && typeof x.duong === "string").map((x) => ({ duong: x.duong, loai: x.loai, ten: x.ten }));
    if ((!text && !dsTep.length) || !p) return false;
    const coTep = dsTep.length ? { tep: dsTep } : {};
    if (!PCA.aiTrongPhong(p).length) {
      PCA.moHopKetNoi();
      return false;
    }
    const cho = PCA.choGui.get(phongId) || [];
    if (PCA.chay.get(phongId)?.dangBan) {
      cho.push({ id: maMoi(), text, luc: Date.now(), ...coTep });
      PCA.choGui.set(phongId, cho);
      if (guiNgay) PCA.guiHangCho(phongId);
      else PCA.capNhatPhong(phongId, "tin");
      return true;
    }
    // Rảnh mà còn tin chờ (vừa bấm Dừng): gửi kèm cùng lượt, đúng thứ tự.
    if (cho.length) {
      cho.push({ id: maMoi(), text, luc: Date.now(), ...coTep });
      PCA.choGui.set(phongId, cho);
      if (guiLuot(phongId, [...cho], { tuHangCho: true })) return true;
      cho.pop();
      return false;
    }
    return guiLuot(phongId, [{ text, luc: Date.now(), ...coTep }]);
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
      for (const ten of [
        "ten-phong",
        "thanh-vien",
        "nut-tach",
        "nut-dong-khung",
        "nut-thu-muc",
        "ten-thu-muc",
        "chon-quyen",
        "bat-trinh-duyet",
        "bat-man-hinh",
        "bat-chia-agent",
        "bat-ket-noi",
        "nut-tac-vu",
        "dem-tac-vu",
        "ngan-tac-vu",
        "luong-tin",
        "goi-y",
        "chip-gui",
        "o-nhap",
        "nut-dung",
        "nut-gui",
        "bieu-tuong-phong",
        "canh-bao-quyen",
      ]) {
        this.e[ten] = this.goc.querySelector(`.${ten}`);
      }
      this.chonGoiY = 0;
      this.nutCuon = PCA.taoNutCuonCuoi(this.e["luong-tin"], this.goc.querySelector(".vung-soan"));
      // Kính: ô soạn nổi đè lên cuối luồng tin (nội dung trôi dưới lớp kính) — luồng tin chừa đúng chiều cao ô soạn.
      const vungSoan = this.goc.querySelector(".vung-soan");
      if (vungSoan && window.ResizeObserver) {
        let cuCao = -1;
        this.roSoan = new ResizeObserver(() => {
          const cao = Math.ceil(vungSoan.getBoundingClientRect().height);
          if (cao === cuCao) return;
          const l = this.e["luong-tin"];
          const oDay = l.scrollHeight - l.scrollTop - l.clientHeight < 8;
          cuCao = cao;
          this.goc.style.setProperty("--cao-soan", `${cao}px`);
          if (oDay) l.scrollTop = l.scrollHeight;
        });
        this.roSoan.observe(vungSoan);
      }
      this.ganSuKien();
      PCA.ganKeoTha(this);
      if (this.phong) chuanHoaPhong(this.phong);
      this.ve();
      this.henDongHo = setInterval(() => this.capNhatDongHoLive(), 1000);
      PCA.goiMoc(PCA.khiTaoKhung, this);
    }

    get phong() {
      return PCA.phong(this.phongId);
    }

    huy() {
      clearInterval(this.henDongHo);
      this.roSoan?.disconnect();
    }

    capNhat(loai) {
      if (loai === "live") {
        this.veLive();
        return this.veTacVu();
      }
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
      this.veTacVu();
    }

    veDau() {
      const p = this.phong;
      if (!p) return;
      this.e["ten-phong"].value = p.ten;
      this.e["bieu-tuong-phong"].innerHTML = p.rieng ? PCA.avatar(p.rieng, "nho") : PCA.icon("message-circle", 18);
      const tv = this.e["thanh-vien"];
      tv.textContent = "";
      const ds = p.rieng ? [p.rieng] : PCA.aiDangBat();
      for (const id of ds) {
        const nghi = !p.rieng && p.thanhVien?.[id] === false;
        const nhan = PCA.nhanModel(id);
        const coHanMuc = PCA.phanTramCaoNhat?.(id);
        const vong = coHanMuc !== null && coHanMuc !== undefined ? `<span class="vong-chip muc-${PCA.mucDo(coHanMuc)}">${PCA.svgVong(id, 18, false)}</span>` : "";
        const chip = el("button", `chip-tv${nghi ? " tat" : ""}`, `${PCA.avatar(id)}<span>${AI[id].ten}</span>${nhan ? `<small>${maHoa(nhan)}</small>` : ""}${vong}<span class="mui-xuong">${PCA.icon("chevron-down", 14)}</span>`);
        chip.type = "button";
        chip.title = `${AI[id].ten}: chọn model, mức nỗ lực${p.rieng ? "" : ", có mặt trong phòng"}${PCA.moTaHanMuc ? `\n${PCA.moTaHanMuc(id)}` : ""}`;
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
        <label>Mức nỗ lực (suy nghĩ)<select class="pm-effort">${(eng.efforts || [""]).map((v) => `<option value="${v}">${TEN_EFFORT[v] || v}${v && v !== "ultracode" ? ` (${v})` : ""}</option>`).join("")}</select></label>
        <p class="pm-ghi pm-ultracode" hidden>🧩 ${maHoa(PCA.GHI_ULTRACODE)}</p>
        ${p && !p.rieng ? `<label class="hang-bat"><input type="checkbox" class="pm-co-mat" ${p.thanhVien?.[id] === false ? "" : "checked"}> Có mặt trong phòng này</label>` : ""}
        <p class="pm-ghi">${
          id === "claude"
            ? "Fable 5.2 (mạnh nhất): gói Max/Ultra được dùng tới 50% hạn mức tuần, quá thì tính vào usage credits; gói Pro luôn tính vào usage credits (tốn thêm tiền)."
            : id === "gemini" && cd.engine === "agy"
              ? "Gemini chạy lần lượt từng lượt (tránh lỗi của Antigravity)."
              : id === "deepseek"
                ? "DeepSeek trả tiền theo lượng dùng bằng API key DeepSeek; phòng có công cụ chạy trong Claude Code."
                : ""
        }</p>
        <button type="button" class="nut-phu pm-nang-cao">Kết nối & cài đặt nâng cao…</button>`;
      const chonModel = hop.querySelector(".pm-model");
      const oKhac = hop.querySelector(".pm-model-khac");
      chonModel.value = coModel ? cd.model || "" : "__khac";
      const chonEffort = hop.querySelector(".pm-effort");
      chonEffort.value = (eng.efforts || []).includes(cd.effort || "") ? cd.effort || "" : "";
      const ghiUc = hop.querySelector(".pm-ultracode");
      ghiUc.hidden = chonEffort.value !== "ultracode";
      const luu = () => {
        PCA.luu();
        for (const v of PCA.khung.values()) {
          v.capNhat?.("dau");
          v.veCongCu?.();
        }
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
        ghiUc.hidden = cd.effort !== "ultracode";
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
        o.closest("label").title = chat ? "Chọn mức quyền cao hơn 'Chỉ trò chuyện' để bật" : k === "trinhDuyet" ? "AI điều khiển trình duyệt riêng của phòng (Edge / Chrome / Cốc Cốc — Cài đặt → Trình duyệt; cần Node.js)" : "AI điều khiển chuột, bàn phím, màn hình Windows (cần uv)";
      }
      const ca = this.e["bat-chia-agent"];
      const ucClaude = PCA.claudeUltracode() && PCA.aiTrongPhong(p).includes("claude");
      ca.checked = !!p.chiaAgent;
      // Ultracode: Claude luôn được chia việc cho nhiều agent (Workflow) ở phòng có công cụ, kể cả khi ô này tắt —
      // ô hiện "bật một phần" (gạch ngang) để không báo sai là đang tắt.
      ca.indeterminate = ucClaude && !chat && !p.chiaAgent;
      ca.disabled = chat;
      ca.closest("label").classList.toggle("mo", chat);
      ca.closest("label").title = chat
        ? "Chọn mức quyền cao hơn 'Chỉ trò chuyện' để AI chia việc cho agent con"
        : ca.indeterminate
          ? "Claude đang ở mức Ultracode nên trong phòng này Claude LUÔN được chia việc cho nhiều agent (Workflow), kể cả khi ô này tắt.\nĐổi nỗ lực của Claude khỏi Ultracode nếu không muốn. Bật ô này để GPT / Gemini / DeepSeek cũng được chia agent.\nSố agent chạy cùng lúc: nút Agents → mục Giới hạn song song (cuối bảng)."
          : `Cho phép AI chia việc ra nhiều agent con chạy song song (Claude Agent/Workflow, DeepSeek Agent, Codex spawn_agent, Antigravity subagent)\nSố agent chạy cùng lúc: nút Agents → mục Giới hạn song song (cuối bảng).${ucClaude ? "\nClaude đang ở mức Ultracode: luôn được chia agent." : ""}`;
      const kn = this.e["bat-ket-noi"];
      const toan = p.quyen === "toan";
      kn.checked = toan || !!p.dungKetNoi;
      kn.disabled = chat || toan || p.quyen === "doc";
      kn.closest("label").classList.toggle("mo", kn.disabled && !toan);
      kn.closest("label").title = toan
        ? "Toàn quyền: skill, plugin, MCP và kết nối của bạn luôn dùng được"
        : p.quyen === "sua"
          ? "Cho AI dùng plugin, MCP và kết nối bạn đã cài (Claude chuyển sang chế độ auto: tự đánh giá an toàn từng thao tác)"
          : chat
            ? "Chế độ chỉ trò chuyện: không dùng công cụ nào"
            : "Chỉ đọc: skill dùng được; plugin/kết nối cần mức Sửa file hoặc Toàn quyền";
      const canhBao = this.e["canh-bao-quyen"];
      const khongHoTro = PCA.aiTrongPhong(p).filter((id) => khongMayTinh(id, p.quyen));
      const ds = [];
      if (p.quyen === "toan") ds.push("⚡ Toàn quyền: AI có thể làm mọi thứ trên máy này.");
      if (ucClaude && chat) ds.push("🧩 Ultracode cần mức quyền 👁 Chỉ đọc trở lên — ở mức Chỉ trò chuyện, Claude trả lời ở nỗ lực Tối đa, không chia agent.");
      if ((p.mayTinh?.trinhDuyet || p.mayTinh?.manHinh) && !chat && khongHoTro.length) {
        const chiToan = khongHoTro.filter((x) => PCA.engine[PCA.duLieu.caiDat.ai[x]?.engine]?.mayTinhChiToan);
        const khong = khongHoTro.filter((x) => !chiToan.includes(x));
        if (khong.length) ds.push(`${khong.map((x) => AI[x].ten).join(", ")} chưa hỗ trợ điều khiển máy tính.`);
        if (chiToan.length) ds.push(`${chiToan.map((x) => AI[x].ten).join(", ")} (Antigravity CLI) chỉ điều khiển máy tính ở ⚡ Toàn quyền (thử nghiệm).`);
      }
      canhBao.textContent = ds.join(" ");
      canhBao.hidden = !ds.length;
      this.veCaiDatAgent(); // ghi chú trong ngăn Tác vụ nền phụ thuộc mức quyền, Chia agent, Ultracode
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
        box.innerHTML = `<span class="nhanh-nhan">Chat riêng với <b style="color:var(--${p.rieng}-chu)">${AI[p.rieng].ten}</b></span>`;
        return;
      }
      const them = (nhan, chen) => {
        const b = el("button", "", nhan);
        b.type = "button";
        b.addEventListener("click", () => this.chenNhac(chen));
        box.appendChild(b);
      };
      for (const id of ds) them(`<span style="color:var(--${id}-chu)">@${AI[id].ten.toLowerCase()}</span>`, `@${id} `);
      if (ds.length > 1) them('<span style="color:var(--nhan-chu-nhe)">@all</span>', "@all ");
      if (!ds.length) box.innerHTML = '<span class="nhanh-nhan">Chưa có AI nào — mở Kết nối AI để bật</span>';
    }

    capNhatNut() {
      const ban = !!PCA.chay.get(this.phongId)?.dangBan;
      // Đang trả lời vẫn gửi được: tin xếp hàng (nhắn dồn), gửi khi AI xong; Ctrl+Enter gửi ngay.
      this.e["nut-gui"].disabled = false;
      this.e["nut-gui"].classList.toggle("xep-hang", ban);
      this.e["nut-gui"].title = ban ? "Nhắn dồn: tin chờ và gửi khi AI trả lời xong (Ctrl+Enter: gửi ngay)" : "Gửi (Enter)";
      this.e["nut-dung"].hidden = !ban;
      this.goc.dataset.ban = ban ? "1" : "";
      const meo = this.goc.querySelector(".vung-soan .meo");
      if (meo) meo.textContent = ban ? "AI đang trả lời · Enter: nhắn dồn (gửi khi xong) · Ctrl+Enter: gửi ngay" : "Enter gửi · Shift+Enter xuống dòng";
    }

    // ------------------------------------------------ luồng tin
    veLuong() {
      const p = this.phong;
      const luong = this.e["luong-tin"];
      const oDay = luong.scrollHeight - luong.scrollTop - luong.clientHeight < 80;
      luong.textContent = "";
      this.liveEl = null;
      if (!p) return;
      const trong = !p.tinNhan.length && !PCA.chay.get(p.id);
      this.goc.classList.toggle("trong", trong);
      if (trong) {
        luong.appendChild(this.veChao());
        return;
      }
      // Chỉ tin vừa đến mới có hiệu ứng hiện (lớp "moi"); tin AI cuối luôn hiện hàng hành động (lớp "cuoi").
      const daVe = this.soTinDaVe?.phong === p.id ? this.soTinDaVe.so : p.tinNhan.length;
      let cuoiAi = -1;
      p.tinNhan.forEach((t, i) => {
        if (t.tu !== "nguoi") cuoiAi = i;
      });
      p.tinNhan.forEach((t, i) => {
        const e = this.veTin(t, i);
        if (i >= daVe) e.classList.add("moi");
        if (i === cuoiAi) e.classList.add("cuoi");
        luong.appendChild(e);
      });
      this.veChoGui();
      this.veLive();
      if (oDay || !this.daCuon) {
        this.daCuon = true;
        this.cuonXuong();
      }
      // Nút ↓: đếm tin mới của AI đến trong lúc đang đọc phía trên (tin của chính mình không tính).
      const cu = this.soTinDaVe?.phong === p.id ? this.soTinDaVe.so : null;
      const them = cu === null ? 0 : p.tinNhan.slice(cu).filter((t) => t.tu !== "nguoi").length;
      this.soTinDaVe = { phong: p.id, so: p.tinNhan.length };
      this.nutCuon.capNhat({ them: oDay ? 0 : them, traLoi: !!PCA.chay.get(p.id)?.live, datLai: cu === null });
    }

    // Tin nhắn dồn đang chờ gửi: cuối luồng (sau ô "đang làm…"), mờ, kèm Bỏ / Sửa / Gửi ngay.
    veChoGui() {
      const luong = this.e["luong-tin"];
      luong.querySelector(".nhom-cho-gui")?.remove();
      const ds = PCA.choGui.get(this.phongId) || [];
      if (!ds.length) return;
      const ban = !!PCA.chay.get(this.phongId)?.dangBan;
      const nhom = el("div", "nhom-cho-gui");
      for (const t of ds) {
        const e = el(
          "div",
          "tin tin-nguoi tin-cho-gui",
          `<div class="tin-than"><div class="tin-noi-dung">${window.markdown.render(t.text)}</div><div class="hanh-dong-cho"><button type="button" data-cho="sua" data-id="${maHoa(t.id)}" title="Đưa về ô soạn để sửa">Sửa</button><button type="button" data-cho="bo" data-id="${maHoa(t.id)}" title="Bỏ tin này">✕ Bỏ</button></div></div>`,
        );
        PCA.mediaTin?.gan(e.querySelector(".tin-noi-dung"), { tep: t.tep, khoa: t.id });
        nhom.appendChild(e);
      }
      nhom.appendChild(
        el(
          "div",
          "thanh-cho-gui",
          `<span>⏳ ${ds.length} tin chờ gửi${ban ? " — tự gửi khi AI trả lời xong" : ""}</span><button type="button" data-cho="gui-ngay" title="${ban ? "Dừng câu đang trả lời và gửi ngay (Ctrl+Enter)" : "Gửi các tin này"}">⚡ Gửi ngay</button>`,
        ),
      );
      luong.appendChild(nhom);
    }

    hanhDongCho(nut) {
      const loai = nut.dataset.cho;
      if (loai === "gui-ngay") {
        PCA.guiHangCho(this.phongId);
        return this.cuonXuong();
      }
      const t = PCA.boHangCho(this.phongId, nut.dataset.id);
      if (t && loai === "sua") {
        const o = this.e["o-nhap"];
        if (t.tep?.length && PCA.mediaTin) window.api.tep.dangKy(t.tep.map((x) => x.duong)).then((ds) => PCA.mediaTin.themTep(this, ds));
        o.value = o.value.trim() ? `${t.text}\n${o.value}` : t.text;
        this.tuCoGian();
        o.focus();
      }
    }

    veChao() {
      const p = this.phong;
      const cd = PCA.duLieu.caiDat;
      const chao = el("div", "chao");
      if (p.rieng) {
        chao.innerHTML = `<div class="chao-logo">${PCA.avatar(p.rieng, "lon")}</div><h1>Chat riêng với ${AI[p.rieng].ten}</h1><p>Chỉ bạn và ${AI[p.rieng].ten}. Chọn <b>thư mục</b> và <b>mức quyền</b> ở hàng dưới ô soạn nếu muốn ${AI[p.rieng].ten} làm việc trực tiếp trên máy.</p>`;
      } else {
        const bayGio = new Date().getHours();
        const buoi = bayGio < 5 ? "buổi tối" : bayGio < 11 ? "buổi sáng" : bayGio < 13 ? "buổi trưa" : bayGio < 18 ? "buổi chiều" : "buổi tối";
        chao.innerHTML = `<div class="chao-logo"><img src="logo.svg" width="44" height="44" alt="" aria-hidden="true" /></div><h1>Chào ${buoi}, ${maHoa(cd.tenNguoiDung || "bạn")}</h1><p>Bốn AI cùng một phòng. Gõ <b>@claude</b>, <b>@gemini</b>, <b>@gpt</b>, <b>@deepseek</b> để gọi riêng, hoặc <b>@all</b> để hỏi cả nhóm. Chọn <b>thư mục</b> và <b>mức quyền</b> ở hàng dưới ô soạn để các AI làm việc thật trên máy.</p>`;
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
        PCA.mediaTin?.gan(e.querySelector(".tin-noi-dung"), { text: t.text, tep: t.tep, khoa: t.id });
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
      const agent = t.agent?.length
        ? `<details class="agent-da-chay"><summary>🧩 ${t.agent.length} agent con · ${t.agent.filter((x) => x.trangThai === "xong").length} xong${t.agent.some((x) => x.trangThai === "loi") ? ` · ${t.agent.filter((x) => x.trangThai === "loi").length} lỗi` : ""}${t.agent.some((x) => x.trangThai === "dung") ? ` · ${t.agent.filter((x) => x.trangThai === "dung").length} đã dừng` : ""}</summary><ul>${t.agent
            .map((x) => `<li class="ag ag-${x.trangThai}"><span class="ag-icon"></span><b>${maHoa(x.ten || "Agent con")}</b>${x.kieu ? ` <small>${maHoa(x.kieu)}</small>` : ""}<span class="ag-so">${[x.giay ? `${x.giay}s` : "", x.congCu ? `${x.congCu} công cụ` : "", x.tokens ? `${Math.round(x.tokens / 1000)}k token` : ""].filter(Boolean).join(" · ")}</span>${x.tomTat ? `<div class="ag-tt">${maHoa(x.tomTat)}</div>` : ""}</li>`)
            .join("")}</ul></details>`
        : "";
      e.innerHTML = `<div class="tin-than"><div class="tin-dau">${PCA.avatar(t.tu, "nho")}<span class="tin-ten">${a.ten}</span><span class="tin-gio">${gio(t.luc)}${t.loi ? " · lỗi" : ""}</span>${t.model ? `<span class="tin-model">${maHoa(t.model)}</span>` : ""}</div>${t.thongBao ? `<div class="tin-thong-bao">${maHoa(t.thongBao)}</div>` : ""}${buoc}${agent}<div class="tin-noi-dung">${window.markdown.render(t.text)}</div><div class="ban-dich" hidden></div><div class="tin-hanh-dong">${
        t.loi ? `<button type="button" data-hd="thu-lai">↻ Thử lại</button>` : `<button type="button" data-hd="dich">Dịch</button><button type="button" data-hd="tom-tat">Tóm tắt</button>`
      }<button type="button" data-hd="chep">Chép</button></div></div>`;
      PCA.mediaTin?.gan(e.querySelector(".tin-noi-dung"), { text: t.text, khoa: t.id });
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
        this.liveEl.innerHTML = `<div class="tin-than"><div class="tin-dau">${PCA.avatar(l.id, "nho")}<span class="tin-ten">${AI[l.id].ten}</span><span class="tin-gio live-dong-ho">đang làm…</span><span class="tin-model live-model"></span></div><div class="live-ghi-chu" hidden></div><div class="live-viec" hidden></div><div class="live-agent" hidden></div><ol class="live-buoc"></ol><div class="tin-noi-dung live-chu"><span class="cham-go"><i></i><i></i><i></i></span></div></div>`;
        // Gắn một lần: nội dung bên trong được dựng lại khi dữ liệu đổi.
        this.liveEl.addEventListener("click", (ev) => {
          if (ev.target.closest(".la-mo")) this.moTacVu(true);
        });
        this.kyAgent = "";
        this.kyBuoc = "";
        luong.insertBefore(this.liveEl, luong.querySelector(".nhom-cho-gui"));
      }
      const q = (s) => this.liveEl.querySelector(s);
      q(".live-model").textContent = l.model || "";
      const gc = q(".live-ghi-chu");
      gc.hidden = !(l.ghiChu || l.suyNghi);
      gc.textContent = l.ghiChu || (l.suyNghi ? `💭 ${l.suyNghi}` : "");
      const viec = q(".live-viec");
      viec.hidden = !l.viec?.length;
      if (l.viec?.length) viec.innerHTML = l.viec.map((v) => `<div class="${v.xong ? "xong" : ""}">${v.xong ? "☑" : "☐"} ${maHoa(v.text)}</div>`).join("");
      const la = q(".live-agent");
      const agents = [...(l.agent?.values() || [])];
      const kyAgent = agents.map((x) => `${x.id}|${x.trangThai}|${x.ten}|${x.congCuCuoi || ""}`).join(";");
      if (kyAgent !== this.kyAgent) {
        this.kyAgent = kyAgent;
        la.hidden = !agents.length;
        if (agents.length) {
          const dang = agents.filter((x) => x.trangThai === "dang").length;
          la.innerHTML = `<div class="la-dau">🧩 ${agents.length} agent con · ${dang} đang chạy · ${agents.length - dang} đã xong <button type="button" class="nut-nho la-mo">Tác vụ nền</button></div>${agents
            .slice(-6)
            .map((x) => `<div class="ag ag-${x.trangThai}"><span class="ag-icon"></span><b>${maHoa(x.ten)}</b>${x.kieu ? ` <small>${maHoa(x.kieu)}</small>` : ""}${x.congCuCuoi && x.trangThai === "dang" ? ` <small>· ${maHoa(x.congCuCuoi)}</small>` : ""}</div>`)
            .join("")}`;
        }
      }
      const kyBuoc = `${l.buoc.length}|${l.buoc
        .slice(-8)
        .map((b) => `${b.id}:${b.trangThai}:${b.moTa}`)
        .join(";")}`;
      if (kyBuoc !== this.kyBuoc) {
        this.kyBuoc = kyBuoc;
        const ol = q(".live-buoc");
        const hien = l.buoc.slice(-8);
        ol.innerHTML = `${l.buoc.length > 8 ? `<li class="buoc-an">…và ${l.buoc.length - 8} bước trước</li>` : ""}${hien
          .map((b) => `<li class="buoc ${b.trangThai}${b.phu ? " phu" : ""}"><span class="buoc-icon"></span><b>${maHoa(b.ten)}</b>${b.moTa ? ` <code>${maHoa(b.moTa)}</code>` : ""}</li>`)
          .join("")}`;
      }
      const chu = q(".live-chu");
      if (l.chu) {
        chu.innerHTML = window.markdown.render(l.chu);
        PCA.mediaTin?.gan(chu, { text: l.chu, song: true });
      }
      else if (!chu.querySelector(".cham-go")) chu.innerHTML = '<span class="cham-go"><i></i><i></i><i></i></span>';
      this.capNhatDongHoLive();
      if (oDay) this.cuonXuong();
      this.nutCuon.capNhat({ traLoi: true });
    }

    capNhatDongHoLive() {
      this.demGioTacVu(); // bảng Agents: thời gian trôi của agent đang chạy (chỉ khi bảng mở, cửa sổ hiện)
      const l = PCA.chay.get(this.phongId)?.live;
      if (!l || !this.liveEl || PCA.cuaSo?.an) return; // đang ẩn: hiện lại thì vẽ bù cả ô "đang làm…"
      const s = Math.round((Date.now() - l.batDauLuc) / 1000);
      const dh = this.liveEl.querySelector(".live-dong-ho");
      if (dh) dh.textContent = `đang làm… ${s >= 60 ? `${Math.floor(s / 60)}p ${s % 60}s` : `${s}s`}`;
    }

    // Bảng Agents ("Tác vụ nền"): cây agent con của lượt đang chạy + 12 tin gần nhất có agent. mo = true luôn MỞ (nút .la-mo
    // trong ô "đang làm…" gọi moTacVu(true), không đảo); mo = false đóng.
    moTacVu(mo) {
      const ngan = this.e["ngan-tac-vu"];
      const moi = !!mo;
      if (ngan.hidden === moi) {
        ngan.hidden = !moi;
        this.e["nut-tac-vu"].setAttribute("aria-expanded", String(moi));
      }
      // Người dùng tự đóng giữa lượt: lượt này không tự mở lại nữa.
      if (!moi) this.liveTuMo = PCA.chay.get(this.phongId)?.live || this.liveTuMo;
      if (moi) {
        if (!this.agUi) this.dungNganTacVu();
        this.veCaiDatAgent();
        this.veGioiHanTom();
      }
      this.veTacVu();
    }

    // Khung cố định của bảng (dựng một lần): đầu (tên, số đang chạy, bộ lọc, đóng), ghi chú, danh sách cuộn, chân "Giới hạn
    // song song" (ô số agent, gập). Cập nhật trực tiếp chỉ đụng tới danh sách, nên ô số không bị dựng lại khi đang gõ.
    dungNganTacVu() {
      const ngan = this.e["ngan-tac-vu"];
      ngan.setAttribute("aria-label", "Agents · Tác vụ nền");
      ngan.innerHTML = `<div class="ntv-dau">
          <div class="ntv-dau-hang">
            <span class="ntv-bieu-tuong">${ICON_AG.bot}</span>
            <h2 class="ntv-tieu-de-chinh"><b>Agents</b><span class="ntv-tieu-de-phu">· Tác vụ nền</span></h2>
            <span class="ntv-dem"></span>
            <button type="button" class="ntv-dong" title="Đóng (Esc)" aria-label="Đóng bảng Agents">${ICON_AG.x}</button>
          </div>
          <div class="ntv-loc" role="group" aria-label="Lọc agent">
            <button type="button" class="ntv-vien" data-loc="dang" aria-pressed="false">Đang chạy<span class="ntv-vien-so"></span></button>
            <button type="button" class="ntv-vien" data-loc="loi" aria-pressed="false">Lỗi<span class="ntv-vien-so"></span></button>
            <button type="button" class="ntv-vien" data-loc="tat-ca" aria-pressed="true">Tất cả<span class="ntv-vien-so"></span></button>
          </div>
        </div>
        <p class="pm-ghi ntv-ghi-agent" hidden></p>
        <div class="ntv-ds">
          <section class="ntv-nhom ntv-luot" hidden>
            <div class="ntv-tieu-de">
              <span class="ntv-nhom-av"></span>
              <span class="ntv-nhom-chu"><span class="ntv-nhom-dong"><b class="ntv-nhom-ten"></b><span class="ntv-nhom-phu">· lượt hiện tại</span></span><span class="ntv-nhom-so"></span></span>
              <button type="button" class="ntv-dung-luot" title="Dừng mọi việc của lượt này (cả agent con)" hidden>${ICON_AG.dung}Dừng cả lượt</button>
            </div>
            <div class="ntv-cay" role="tree" aria-label="Agent của lượt hiện tại"></div>
            <p class="ntv-them" hidden></p>
            <p class="ntv-luot-trong" hidden></p>
          </section>
          <div class="ntv-cu"></div>
          <p class="ntv-trong" hidden></p>
        </div>
        <details class="ntv-gioi-han">
          <summary><span class="ntv-gh-nhan">Giới hạn song song</span><span class="ntv-gh-gia-tri"></span></summary>
          <div class="ntv-cai-dat">
            <label class="ntv-dong-hang">Tối đa <input type="text" inputmode="numeric" autocomplete="off" spellcheck="false" class="ntv-so" title="Số nguyên dương bất kỳ, ví dụ 8, 32 hoặc 1.000"> agent chạy song song</label>
            <label class="ntv-dong-hang"><input type="checkbox" class="ntv-vo-han"> Không giới hạn</label>
          </div>
          <p class="pm-ghi ntv-tran" hidden></p>
        </details>`;
      const q = (s) => ngan.querySelector(s);
      const luot = q(".ntv-luot");
      const ui = (this.agUi = {
        loc: "tat-ca",
        dem: q(".ntv-dem"),
        vien: Object.fromEntries([...ngan.querySelectorAll(".ntv-vien")].map((b) => [b.dataset.loc, b])),
        ghTom: q(".ntv-gh-gia-tri"),
        ghi: q(".ntv-ghi-agent"),
        gioiHan: q(".ntv-gioi-han"),
        tran: q(".ntv-tran"),
        ds: q(".ntv-ds"),
        // nhóm "lượt hiện tại": dòng theo khóa (đối tượng agent của run.live.agent) → phần tử
        luot: { el: luot, av: luot.querySelector(".ntv-nhom-av"), ten: luot.querySelector(".ntv-nhom-ten"), so: luot.querySelector(".ntv-nhom-so"), dung: luot.querySelector(".ntv-dung-luot"), cay: luot.querySelector(".ntv-cay"), them: luot.querySelector(".ntv-them"), rong: luot.querySelector(".ntv-luot-trong"), hang: new Map(), ai: null },
        cu: new Map(), // tin (đối tượng) → nhóm "gần đây"
        khoiCu: q(".ntv-cu"),
        trong: q(".ntv-trong"),
        liveDaVe: undefined,
      });
      const dong = () => {
        this.moTacVu(false);
        this.e["nut-tac-vu"].focus();
      };
      q(".ntv-dong").addEventListener("click", dong);
      ngan.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") dong();
      });
      q(".ntv-loc").addEventListener("click", (ev) => {
        const b = ev.target.closest(".ntv-vien");
        if (!b || b.dataset.loc === ui.loc) return;
        ui.loc = b.dataset.loc;
        ui.ds.scrollTop = 0;
        this.veTacVu();
      });
      ui.luot.dung.addEventListener("click", () => PCA.dungPhong(this.phongId));
      // Nhóm "gần đây" chỉ dựng dòng khi được mở (toggle không nổi bọt: nghe ở pha bắt).
      ngan.addEventListener(
        "toggle",
        (ev) => {
          const g = ev.target._nhomAg;
          if (g?.el.open) this.veNhomCu(g, Date.now());
        },
        true,
      );
      // Bấm vào tóm tắt: xem đủ (bỏ kẹp 2 dòng), bấm lại thì kẹp.
      ui.ds.addEventListener("click", (ev) => {
        const tt = ev.target.closest(".ag-tt");
        if (tt) tt.closest(".ag").classList.toggle("mo-tt");
      });
      const o = q(".ntv-so");
      // Số nguyên dương bất kỳ; gõ sai (trống, 0, âm, chữ…) thì trả lại số đang dùng.
      const luuSo = () => {
        const p = this.phong;
        if (!p) return;
        const so = gioiHanAgent.docSoAgent(o.value);
        if (so !== null && (so !== p.soAgentToiDa || !p.agentDaDat)) {
          p.soAgentToiDa = so;
          p.agentDaDat = true;
          PCA.luu();
          this.veCaiDatAgent();
          this.veGioiHanTom();
        }
        o.value = String(p.soAgentToiDa);
      };
      o.addEventListener("change", luuSo);
      o.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          luuSo();
        }
      });
      q(".ntv-vo-han").addEventListener("change", (ev) => {
        const p = this.phong;
        if (!p) return;
        p.agentKhongGioiHan = ev.target.checked;
        p.agentDaDat = true;
        PCA.luu();
        this.veCaiDatAgent();
        this.veGioiHanTom();
      });
    }

    // Giá trị đang dùng hiện ngay trên dòng "Giới hạn song song" (mục gập ở chân bảng — vẫn thấy khi gập). Ghi chú
    // .ntv-ghi-agent: vì sao AI chưa được chạy agent con (Chỉ trò chuyện / chưa bật Chia agent) thì luôn thấy, ngay trên
    // danh sách; "chưa đặt số" thì nằm trong mục giới hạn.
    veGioiHanTom() {
      const p = this.phong;
      const ui = this.agUi;
      if (!p || !ui) return;
      datChu(ui.ghTom, p.agentKhongGioiHan ? "Không giới hạn" : p.agentDaDat ? `Tối đa ${p.soAgentToiDa}` : "Chưa đặt");
      const chat = (p.quyen || "chat") === "chat";
      const ucClaude = PCA.claudeUltracode() && PCA.aiTrongPhong(p).includes("claude");
      const sau = chat || (!p.chiaAgent && !ucClaude) ? ui.ds : ui.tran;
      if (ui.ghi.nextElementSibling !== sau) sau.before(ui.ghi);
    }

    // Ô số, "Không giới hạn" và các ghi chú theo cài đặt hiện tại của phòng (không đụng ô số khi đang gõ).
    veCaiDatAgent() {
      const p = this.phong;
      const ngan = this.e["ngan-tac-vu"];
      const o = ngan.querySelector(".ntv-so");
      if (!p || !o) return;
      const voHan = !!p.agentKhongGioiHan;
      if (document.activeElement !== o) o.value = String(p.soAgentToiDa);
      o.disabled = voHan;
      ngan.querySelector(".ntv-vo-han").checked = voHan;
      const chat = (p.quyen || "chat") === "chat";
      const ucClaude = PCA.claudeUltracode() && PCA.aiTrongPhong(p).includes("claude");
      const ghi = ngan.querySelector(".ntv-ghi-agent");
      ghi.textContent = chat
        ? "💬 Chỉ trò chuyện: AI không được chạy agent con. Chọn mức quyền cao hơn rồi bật Chia agent."
        : !p.chiaAgent && !ucClaude
          ? 'Bật "Chia agent" trên thanh công cụ để cho phép AI chia việc ra agent con.'
          : !p.agentDaDat
            ? "Chưa đặt số: công cụ giữ giới hạn sẵn có (Claude Code tự chia theo máy, Codex 6), AI chỉ được nhắc tối đa 4. Gõ số hoặc tick Không giới hạn để app đặt thẳng vào công cụ."
            : "";
      ghi.hidden = !ghi.textContent;
      const tran = ngan.querySelector(".ntv-tran");
      tran.textContent = gioiHanAgent.ghiChuGioiHanCung(PCA.aiTrongPhong(p).map((id) => PCA.duLieu.caiDat.ai[id]?.engine));
      tran.hidden = !tran.textContent;
    }

    veTacVu() {
      const p = this.phong;
      if (!p) return;
      const run = PCA.chay.get(p.id);
      const l = run?.live || null;
      const dsLuot = l ? [...l.agent.values()] : [];
      const dem = agentCay.dem(dsLuot);
      datChu(this.e["dem-tac-vu"], dem.dang ? String(dem.dang) : "");
      this.e["nut-tac-vu"].classList.toggle("co-dang", dem.dang > 0);
      const ngan = this.e["ngan-tac-vu"];
      // Tự mở khi agent đầu tiên của lượt xuất hiện: một lần mỗi lượt, nếu cài đặt cho phép và khung đủ rộng.
      if (l && dsLuot.length && this.liveTuMo !== l) {
        this.liveTuMo = l;
        if (ngan.hidden && PCA.duLieu.caiDat.agentTuMo !== false && this.nganTuMoDuoc()) return this.moTacVu(true);
      }
      if (ngan.hidden) return;
      if (!this.agUi) this.dungNganTacVu();
      this.veNoiDungTacVu(p, run, l, dsLuot, dem);
    }

    // Chỉ tự mở khi khung rộng từ 900px và bảng nằm cạnh luồng tin — không tự mở thành lớp phủ đè lên cuộc trò chuyện.
    nganTuMoDuoc() {
      if (this.goc.clientWidth < 900) return false;
      const viTri = getComputedStyle(this.e["ngan-tac-vu"]).position;
      return viTri !== "absolute" && viTri !== "fixed";
    }

    // Nội dung bảng — vẽ theo khóa: chỉ đổi chữ / lớp của dòng đã có, thêm / bớt / dời dòng khi cây đổi.
    veNoiDungTacVu(p, run, l, dsLuot, dem) {
      const ui = this.agUi;
      const che = ui.loc;
      const bayGio = Date.now();
      ui.liveDaVe = l;
      const ganDay = [];
      for (let i = p.tinNhan.length - 1; i >= 0 && ganDay.length < 12; i--) if (p.tinNhan[i].agent?.length) ganDay.push(p.tinNhan[i]);
      let soLoi = dem.loi;
      let soTong = dsLuot.length;
      for (const t of ganDay) {
        soLoi += demTin(t).loi;
        soTong += t.agent.length;
      }
      datChu(ui.dem, `${dem.dang} đang chạy`);
      this.veGioiHanTom();
      for (const [k, n] of [
        ["dang", dem.dang],
        ["loi", soLoi],
        ["tat-ca", soTong],
      ]) {
        const b = ui.vien[k];
        datChu(b.lastElementChild, n ? String(n) : "");
        if (b.getAttribute("aria-pressed") !== String(k === che)) b.setAttribute("aria-pressed", String(k === che));
      }
      // Lượt đang chạy: cây theo bộ lọc, đang chạy trước rồi theo lúc bắt đầu.
      const g = ui.luot;
      datAn(g.el, !l);
      if (l) {
        if (g.ai !== l.id) {
          g.ai = l.id;
          g.av.innerHTML = PCA.avatar(l.id, "nho");
          datChu(g.ten, AI[l.id]?.ten || l.id);
        }
        datChu(g.so, !dsLuot.length ? "chưa có agent" : `${dsLuot.length} agent · ${dem.dang ? `${dem.dang} đang chạy` : `${dem.xong} xong${dem.loi ? ` · ${dem.loi} lỗi` : ""}`}`);
        datAn(g.dung, !run?.dangBan);
        const { dong, tong } = agentCay.phang(agentCay.dungCay(agentCay.loc(dsLuot, che)), GIOI_HAN_DONG_AG);
        veCayAg(g, dong, tong, bayGio);
        const rong = dong.length ? "" : dsLuot.length ? CHU_LOC_RONG[che] : "Chưa có agent nào trong lượt này.";
        datChu(g.rong, rong);
        datAn(g.rong, !rong);
      } else if (g.hang.size) veCayAg(g, [], 0, bayGio);
      this.veGanDay(ganDay, che, bayGio);
      const coNoiDung = !!l || [...ui.cu.values()].some((x) => !x.el.hidden);
      const trong = coNoiDung ? "" : che === "tat-ca" ? "Chưa có agent con nào trong phòng này." : CHU_LOC_RONG[che];
      datChu(ui.trong, trong);
      datAn(ui.trong, !trong);
    }

    // 12 tin gần nhất có agent (mới nhất trước), mỗi tin một <details>; dòng chỉ dựng khi mở.
    veGanDay(ganDay, che, bayGio) {
      const ui = this.agUi;
      const conLai = new Set(ui.cu.keys());
      let truoc = null;
      for (const t of ganDay) {
        conLai.delete(t);
        const khop = che === "tat-ca" ? t.agent.length : agentCay.loc(t.agent, che).length;
        let g = ui.cu.get(t);
        if (!g) {
          if (!khop) continue;
          g = this.taoNhomCu(t);
          ui.cu.set(t, g);
        }
        datAn(g.el, !khop);
        if (!khop) continue;
        const d = demTin(t);
        datChu(g.so, `${t.agent.length} agent${d.loi ? ` · ${d.loi} lỗi` : ""}${d.dung ? ` · ${d.dung} đã dừng` : ""}`);
        if (g.el.open) this.veNhomCu(g, bayGio);
        const viTri = truoc ? truoc.nextSibling : ui.khoiCu.firstChild;
        if (viTri !== g.el) ui.khoiCu.insertBefore(g.el, viTri);
        truoc = g.el;
      }
      for (const t of conLai) {
        ui.cu.get(t).el.remove();
        ui.cu.delete(t);
      }
    }

    taoNhomCu(t) {
      const e = el(
        "details",
        "ntv-nhom ntv-cu-nhom",
        `<summary class="ntv-tieu-de"><span class="ntv-nhom-av">${PCA.avatar(t.tu, "nho")}</span><span class="ntv-nhom-chu"><span class="ntv-nhom-dong"><b class="ntv-nhom-ten">${maHoa(AI[t.tu]?.ten || t.tu)}</b><span class="ntv-nhom-phu">· ${gio(t.luc)}</span></span><span class="ntv-nhom-so"></span></span></summary><div class="ntv-cay" role="tree"></div><p class="ntv-them" hidden></p>`,
      );
      const g = { el: e, t, hang: new Map(), cay: e.querySelector(".ntv-cay"), them: e.querySelector(".ntv-them"), so: e.querySelector(".ntv-nhom-so"), ky: "" };
      e._nhomAg = g;
      return g;
    }

    veNhomCu(g, bayGio) {
      const che = this.agUi.loc;
      const ky = `${che}|${g.t.agent.length}`;
      if (g.ky === ky) return;
      g.ky = ky;
      const { dong, tong } = agentCay.phang(agentCay.dungCay(agentCay.loc(g.t.agent, che)), GIOI_HAN_DONG_AG);
      veCayAg(g, dong, tong, bayGio);
    }

    // Nhịp 1 giây của khung (capNhatDongHoLive): thời gian trôi trên các dòng agent đang chạy — chỉ khi bảng mở và cửa sổ
    // hiện. Lượt đã đổi (vừa xong, bị dừng, AI kế tiếp) mà bảng chưa vẽ thì vẽ lại cả bảng. Huy hiệu thanh bên còn số thì
    // đếm lại (lượt có thể kết thúc mà không có sự kiện agent nào).
    demGioTacVu() {
      if (PCA.cuaSo?.an) return;
      if (demDaVe) henDemAgent();
      const ui = this.agUi;
      if (!ui || this.e["ngan-tac-vu"].hidden) return;
      this.veGioiHanTom(); // đổi nỗ lực (Ultracode) / AI trong phòng lúc bảng đang mở: ghi chú về đúng chỗ
      const l = PCA.chay.get(this.phongId)?.live || null;
      if (l !== ui.liveDaVe) return this.veTacVu();
      if (!l) return;
      const bayGio = Date.now();
      for (const [a, h] of ui.luot.hang) if (a.trangThai === "dang") veSoAg(h, a, bayGio);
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
      o.style.overflowY = o.scrollHeight > 240 ? "auto" : "hidden";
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

    gui({ guiNgay = false } = {}) {
      const o = this.e["o-nhap"];
      const tep = PCA.mediaTin?.layTepCho(this.phongId) || [];
      if (PCA.guiTinChat(this.phongId, o.value, { guiNgay, tep })) {
        if (tep.length) PCA.mediaTin.xoaTepCho(this.phongId);
        o.value = "";
        this.tuCoGian();
        this.cuonXuong();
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
        if (i >= 0) {
          p.tinNhan.splice(i, 1);
          // Giữ đúng mốc "đã thấy tới tin thứ mấy" của từng AI sau khi bỏ một tin.
          for (const ph of Object.values(p.phien || {})) if (ph && ph.den > i) ph.den -= 1;
        }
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
            // Nếu khung đã vẽ lại trong lúc dịch, hộp cũ đã mất → vẽ lại để hiện kết quả.
            if (!hop.isConnected) PCA.capNhatPhong(p.id, "tin");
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
          if (!hop.isConnected) PCA.capNhatPhong(this.phongId, "tin");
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
        PCA.goiMoc(PCA.khiDoiPhong, p, "quyen");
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
          PCA.goiMoc(PCA.khiDoiPhong, p, k);
          if (e[ten].checked) {
            const ct = await window.api.kiemTraMayTinh();
            if (k === "trinhDuyet" && !ct.npx) PCA.bao("Cần cài Node.js (có npx) để AI điều khiển trình duyệt.", "loi");
            if (k === "manHinh" && !ct.uvx) PCA.moHopCaiUv();
          }
        });
      }
      e["bat-ket-noi"].addEventListener("change", () => {
        const p = this.phong;
        p.dungKetNoi = e["bat-ket-noi"].checked;
        PCA.luu();
        this.veCongCu();
      });
      e["bat-chia-agent"].addEventListener("change", () => {
        const p = this.phong;
        p.chiaAgent = e["bat-chia-agent"].checked;
        PCA.luu();
        this.veCongCu();
        this.veTacVu();
      });
      e["nut-tac-vu"].addEventListener("click", () => this.moTacVu(e["ngan-tac-vu"].hidden));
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
          this.gui({ guiNgay: ev.ctrlKey || ev.metaKey });
        }
      });
      e["luong-tin"].addEventListener("click", (ev) => {
        const gt = ev.target.closest(".nut-giai-thich");
        if (gt && gt.closest(".tin")) return this.giaiThichCode(gt);
        if (PCA.xuLyNutCode(ev)) return;
        const cho = ev.target.closest("[data-cho]");
        if (cho) return this.hanhDongCho(cho);
        const hd = ev.target.closest(".tin-hanh-dong button");
        if (hd) return this.hanhDongTin(hd);
      });
    }
  }

  PCA.lop.KhungChat = KhungChat;
  PCA.taoPromptChat = taoPrompt; // cho kiểm thử
  PCA.taoPromptApi = (p, id) => (canPromptApi(p, id) ? taoPromptApi(p, id) : null); // cho kiểm thử
  PCA.timNhac = timNhac; // cho kiểm thử
})();
