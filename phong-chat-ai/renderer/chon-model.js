// Bảng chọn model theo kiểu ứng dụng chính chủ của từng AI — mở từ chip AI ở đầu khung và từ nút model ở ô soạn tin
// của phòng chat riêng (PCA.chonModel.mo(neo, id, { phong })):
//  - Claude: kiểu menu của app Claude — 4 model chính (phím 1–4), "Mức nỗ lực" (bảng phụ, có công tắc Ultracode),
//    "Mô hình khác" (bảng phụ + tự gõ tên model), "Chế độ nhanh".
//  - GPT (Codex): kiểu bảng nhỏ của Codex — tiêu đề mức suy nghĩ, model ›, ↻ đặt lại, thanh trượt 5 nấc, nút ∞ (Ultra).
//  - Gemini (Antigravity CLI / Gemini CLI): kiểu danh sách "Model" của Antigravity — mức nỗ lực ở dòng đang chọn (bấm để
//    đổi), ⓘ mô tả model, "Xem hạn mức".
//  - DeepSeek: hai thẻ model + nút chia đoạn "Suy nghĩ".
// Chỉ bắt chước bố cục, cách bấm và câu chữ — dùng font, màu, biểu tượng của app (không logo, không tài sản thương hiệu).
// Cuối mọi bảng (mờ hơn): "Có mặt trong phòng này" (phòng nhóm) và "Kết nối & cài đặt nâng cao…".
// Phần thuần (nhãn tóm tắt, lựa chọn → { model, effort, ultracode, nhanh }) xuất cho Node để kiểm thử.
(function () {
  // ================================================================ phần thuần
  const KIEU_CUA_AI = { claude: "claude", gpt: "codex", gemini: "antigravity", deepseek: "deepseek" };
  // Bốn model chính của menu Claude (phím 1–4). Tên lấy từ danh sách model của công cụ; đây là tên dự phòng.
  const CLAUDE_CHINH = [
    ["opus", "Opus 5.5"],
    ["fable", "Fable 5.2"],
    ["sonnet", "Sonnet 5.5"],
    ["haiku", "Haiku 5.5"],
  ];
  const EFFORT_CLAUDE = [
    ["low", "Thấp"],
    ["medium", "Trung bình"],
    ["high", "Cao"],
    ["xhigh", "Cao hơn"],
    ["max", "Tối đa"],
  ];
  // Nấc của thanh trượt Codex (trái → phải); "ultra" là nút ∞ riêng.
  const EFFORT_CODEX = [
    ["low", "Thấp"],
    ["medium", "Vừa"],
    ["high", "Cao"],
    ["xhigh", "Rất cao"],
    ["max", "Tối đa"],
  ];
  // Antigravity giữ chữ tiếng Anh của mức nỗ lực như app gốc.
  const EFFORT_AGY = { low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "Max" };
  const EFFORT_DEEPSEEK = [
    ["", "Mặc định"],
    ["high", "Cao"],
    ["max", "Tối đa"],
  ];
  const tenTheoMa = (ds) => Object.fromEntries(ds);
  const TEN_CLAUDE = tenTheoMa(EFFORT_CLAUDE);
  const TEN_CODEX = { ...tenTheoMa(EFFORT_CODEX), ultra: "Ultra" };
  const TEN_DEEPSEEK = tenTheoMa(EFFORT_DEEPSEEK);

  const kieuMenu = (id) => KIEU_CUA_AI[id] || "antigravity";
  // "Opus 5.5 — khuyên dùng, giỏi code" → "Opus 5.5" / "khuyên dùng, giỏi code".
  const tenNgan = (nhan) => String(nhan ?? "").split(" — ")[0].trim();
  const moTaModel = (nhan) => {
    const s = String(nhan ?? "");
    const i = s.indexOf(" — ");
    return i < 0 ? "" : s.slice(i + 3).trim();
  };
  const vietHoaDau = (s) => (s ? s[0].toLocaleUpperCase("vi") + s.slice(1) : s);
  // Model mặc định của gói: phần trong ngoặc của nhãn "" ("Mặc định của gói (GPT-6.2 Sol)" → "GPT-6.2 Sol", "(auto)" → "Auto").
  function tenMacDinh(eng) {
    const nhan = (eng?.models || []).find(([v]) => v === "")?.[1] || "";
    const m = /\(([^()]+)\)\s*$/.exec(nhan);
    return vietHoaDau((m ? m[1] : "").trim());
  }
  // Tên gọn kiểu từng app: Codex bỏ "GPT-" ("6.3 Astra"), DeepSeek bỏ "DeepSeek " ("V4.1 Flash"). Chỉ cho tên trong danh
  // sách — tên model người dùng tự gõ giữ nguyên.
  function rutGon(kieu, ten) {
    if (kieu === "codex") return ten.replace(/^GPT-/i, "");
    if (kieu === "deepseek") return ten.replace(/^DeepSeek\s+/i, "");
    return ten;
  }
  // Các dòng model của công cụ (bỏ dòng "" = mặc định của gói).
  const dsModel = (eng) =>
    (eng?.models || [])
      .filter(([v]) => v !== "")
      .map(([gt, nhan]) => ({ gt, ten: tenNgan(nhan), moTa: moTaModel(nhan) }));
  // Model đang chọn theo dòng của bảng: để trống ("" — với Claude cả "default") = dòng trùng tên model mặc định của gói
  // (Claude: Opus); không có dòng trùng thì "" (bảng có dòng mặc định riêng).
  function modelDangChon(kieu, eng, model) {
    const m = String(model ?? "").trim();
    if (m && !(kieu === "claude" && m === "default")) return m;
    const ten = tenMacDinh(eng).toLowerCase();
    const dong = ten && dsModel(eng).find((x) => x.ten.toLowerCase() === ten);
    if (dong) return dong.gt;
    return kieu === "claude" ? "opus" : "";
  }
  const coTrongDs = (eng, gt) => dsModel(eng).some((x) => x.gt === gt);
  function tenModel(kieu, eng, model) {
    const gt = modelDangChon(kieu, eng, model);
    if (!gt) return rutGon(kieu, tenMacDinh(eng) || "Mặc định");
    const dong = dsModel(eng).find((x) => x.gt === gt);
    if (dong) return rutGon(kieu, dong.ten);
    const chinh = kieu === "claude" && CLAUDE_CHINH.find(([v]) => v === gt);
    return chinh ? chinh[1] : gt;
  }
  // Claude: Ultracode là công tắc riêng (cd.ultracode), đi với mức nỗ lực nào cũng được. Dữ liệu cũ effort "ultracode"
  // = Tối đa + Ultracode.
  function trangThaiClaude(cd) {
    const cu = cd?.effort === "ultracode";
    return { effort: cu ? "max" : String(cd?.effort || ""), ultracode: cu || cd?.ultracode === true, nhanh: cd?.nhanh === true };
  }
  // Model không có mức Ultra của Codex (GPT-6 Luna).
  const khongCoUltra = (model) => /luna/i.test(String(model || ""));
  // Antigravity Orchestrator là cấu hình cố định, không có mức nỗ lực.
  const khongEffortAgy = (model) => /orchestrator/i.test(String(model || ""));
  const chiTroChuyen = (phong) => !!phong && (phong.quyen || "chat") === "chat";
  function dsEffort(kieu, eng) {
    if (kieu === "claude") return ["", ...EFFORT_CLAUDE.map(([v]) => v)];
    if (kieu === "codex") return ["", ...EFFORT_CODEX.map(([v]) => v), "ultra"];
    if (kieu === "deepseek") return EFFORT_DEEPSEEK.map(([v]) => v);
    const ds = eng?.efforts?.length ? eng.efforts : ["", ...Object.keys(EFFORT_AGY)];
    return ds.filter((v) => v === "" || EFFORT_AGY[v]);
  }

  // Nhãn tóm tắt kiểu app chính chủ, chia phần để tô màu: model (chữ chính) · muc (mức, chữ mờ) · them (Ultracode, Ultra,
  // Nhanh — màu nhấn). phong: phòng 💬 Chỉ trò chuyện không chạy Ultracode nên nhãn không ghi.
  function phanTomTat(id, cd = {}, eng = {}, { phong } = {}) {
    const kieu = kieuMenu(id);
    const ds = [{ chu: tenModel(kieu, eng, cd?.model), loai: "model" }];
    const e = String(cd?.effort || "");
    if (kieu === "claude") {
      const tt = trangThaiClaude(cd);
      if (tt.effort) ds.push({ chu: TEN_CLAUDE[tt.effort] || tt.effort, loai: "muc" });
      if (tt.ultracode && !chiTroChuyen(phong)) ds.push({ chu: "· Ultracode", loai: "them" });
      if (tt.nhanh) ds.push({ chu: "· Nhanh", loai: "them" });
    } else if (kieu === "codex") {
      if (e) ds.push({ chu: TEN_CODEX[e] || e, loai: e === "ultra" ? "them" : "muc" });
    } else if (kieu === "antigravity") {
      if (e && !khongEffortAgy(modelDangChon(kieu, eng, cd?.model))) ds.push({ chu: EFFORT_AGY[e] || e, loai: "muc" });
    } else if (e) ds.push({ chu: `· ${TEN_DEEPSEEK[e] || e}`, loai: "muc" });
    return ds;
  }
  const tomTat = (...a) =>
    phanTomTat(...a)
      .map((x) => x.chu)
      .join(" ");

  // Một lựa chọn trên bảng → các trường cần ghi vào cài đặt của AI ({ model, effort, ultracode, nhanh }); {} = không đổi.
  // hanhDong: { loai: "model" | "effort" | "ultracode" | "nhanh" | "datLai", giaTri }. Không bao giờ ghi effort "ultracode":
  // dữ liệu cũ đổi gì cũng được ghi lại theo dạng mới.
  function doiLuaChon(id, cd = {}, { loai, giaTri } = {}, eng = {}) {
    const kieu = kieuMenu(id);
    const thay = {};
    const gt = typeof giaTri === "string" ? giaTri.trim() : giaTri;
    if (kieu === "claude" && cd?.effort === "ultracode") Object.assign(thay, { effort: "max", ultracode: true });
    if (loai === "model") {
      thay.model = String(gt ?? "");
      if (kieu === "codex" && cd?.effort === "ultra" && khongCoUltra(thay.model)) thay.effort = "max";
    } else if (loai === "effort") {
      if (kieu === "claude" && gt === "ultracode") Object.assign(thay, { effort: "max", ultracode: true });
      else if (!dsEffort(kieu, eng).includes(gt)) return {};
      else if (kieu === "codex" && gt === "ultra" && khongCoUltra(cd?.model)) return {};
      else thay.effort = gt;
    } else if (kieu === "claude" && (loai === "ultracode" || loai === "nhanh")) thay[loai] = !!gt;
    else if (loai === "datLai") Object.assign(thay, { model: "", effort: "" });
    else return {};
    return thay;
  }

  const thuan = {
    KIEU_CUA_AI,
    CLAUDE_CHINH,
    EFFORT_CLAUDE,
    EFFORT_CODEX,
    EFFORT_AGY,
    EFFORT_DEEPSEEK,
    kieuMenu,
    tenNgan,
    moTaModel,
    tenMacDinh,
    dsModel,
    modelDangChon,
    tenModel,
    trangThaiClaude,
    khongCoUltra,
    khongEffortAgy,
    dsEffort,
    phanTomTat,
    tomTat,
    doiLuaChon,
  };
  if (typeof window !== "object" || !window.document) {
    if (typeof module === "object" && module?.exports) module.exports = thuan;
    return;
  }

  // ================================================================ giao diện
  const PCA = window.PCA;
  const { AI, el, maHoa } = PCA;
  const LE = 8; // cách mép cửa sổ
  const icon = (ten, co = 16) => PCA.icon?.(ten, co) || "";
  const kep = (x, a, b) => Math.max(a, Math.min(b, x));
  const DAU = `<span class="cm-dau" aria-hidden="true">${icon("check", 16)}</span>`;
  const MUI = `<span class="cm-mui" aria-hidden="true">${icon("chevron-right", 15)}</span>`;
  const KE = '<div class="cm-ke" role="separator"></div>';
  const congTac = (bat) => `<span class="cm-cong-tac${bat ? " bat" : ""}" aria-hidden="true"></span>`;
  const nhom = (chu, idNhan = "") => `<div class="cm-nhom" role="presentation"${idNhan ? ` id="${idNhan}"` : ""}>${chu}</div>`;
  const ghi = (chu, lop = "") => `<p class="cm-ghi${lop ? ` ${lop}` : ""}" role="presentation">${chu}</p>`;

  // Một dòng bảng. vai: menuitem | menuitemradio | menuitemcheckbox | switch | null (nút thường trong bảng kiểu hộp thoại).
  // chu, phu, phai là HTML đã mã hóa. khoa giữ tiêu điểm khi vẽ lại; hd/gt: việc làm khi bấm; con: bảng phụ mở ra.
  function muc({ vai = "menuitem", khoa, hd = "", gt = "", chu, phu = "", phai = "", chon = false, con = "", tat = false, lop = "", tieuDe = "" }) {
    const a = ['type="button"', `class="cm-muc${lop ? ` ${lop}` : ""}"`, 'tabindex="-1"', `data-khoa="${maHoa(khoa)}"`];
    if (vai) a.push(`role="${vai}"`);
    if (hd) a.push(`data-hd="${hd}"`, `data-gt="${maHoa(gt)}"`);
    if (vai && vai !== "menuitem") a.push(`aria-checked="${chon ? "true" : "false"}"`);
    if (con) a.push('aria-haspopup="menu"', 'aria-expanded="false"', `data-con="${con}"`);
    if (tat) a.push('aria-disabled="true"');
    if (tieuDe) a.push(`title="${maHoa(tieuDe)}"`);
    return `<button ${a.join(" ")}><span class="cm-chu"><span class="cm-ten">${chu}</span>${phu ? `<small>${phu}</small>` : ""}</span>${phai}</button>`;
  }

  // Ô tự gõ tên model (bảng phụ của Claude / Codex): Enter hoặc Lưu để ghi.
  const oGo = (giaTri, viDu) =>
    `<div class="cm-o-go" role="none"><input type="text" class="cm-o-model" data-khoa="o-go" aria-label="Tên model tự gõ" placeholder="Tên model, ví dụ ${viDu}" value="${maHoa(giaTri)}" spellcheck="false" autocomplete="off"><button type="button" class="cm-nut-luu" data-khoa="luu-go" data-hd="luuGo" tabindex="-1">Lưu</button></div>`;

  // Hai mục riêng của app ở cuối mọi bảng. hopThoai: bảng Codex là hộp thoại (không phải menu) → công tắc / nút thường.
  function phanCuoi(c, hopThoai = false) {
    const p = c.phong;
    const coMat = p && !p.rieng && p.loai !== "mo-phong";
    return `${KE}<div class="cm-cuoi" role="${hopThoai ? "group" : "none"}">${
      coMat
        ? muc({ vai: hopThoai ? "switch" : "menuitemcheckbox", khoa: "co-mat", hd: "coMat", chu: "Có mặt trong phòng này", chon: p.thanhVien?.[c.id] !== false, phai: congTac(p.thanhVien?.[c.id] !== false), lop: "cm-muc-phu" })
        : ""
    }${muc({ vai: hopThoai ? null : "menuitem", khoa: "nang-cao", hd: "nangCao", chu: `${icon("settings", 15)}<span>Kết nối &amp; cài đặt nâng cao…</span>`, lop: "cm-muc-phu" })}</div>`;
  }

  // ---------------------------------------------------------------- Claude
  const GHI_FABLE = "Fable: gói Max/Ultra dùng tới 50% hạn mức tuần, quá thì tính vào usage credits; gói Pro luôn tính vào usage credits.";
  function veClaude(c) {
    const tt = trangThaiClaude(c.cd);
    const gt = modelDangChon("claude", c.eng, c.cd.model);
    const chinh = CLAUDE_CHINH.map(([v, tenDuPhong], i) => {
      const dong = (c.eng.models || []).find(([x]) => x === v);
      const chon = gt === v;
      return muc({
        vai: "menuitemradio",
        khoa: `model:${v}`,
        hd: "model",
        gt: v,
        chu: maHoa(dong ? tenNgan(dong[1]) : tenDuPhong),
        chon,
        tieuDe: dong ? moTaModel(dong[1]) : "",
        phai: chon ? DAU : `<span class="cm-phim" aria-hidden="true">${i + 1}</span>`,
      });
    }).join("");
    const laKhac = !CLAUDE_CHINH.some(([v]) => v === gt);
    const phaiEffort = `${TEN_CLAUDE[tt.effort || "medium"] || maHoa(tt.effort)}${tt.ultracode ? " · Ultracode" : ""}`;
    return `${chinh}${gt === "fable" ? ghi(maHoa(GHI_FABLE), "cm-ghi-nho") : ""}${KE}${muc({
      khoa: "con:effort",
      con: "effort",
      chu: "Mức nỗ lực",
      phai: `<span class="cm-phai">${phaiEffort}</span>${MUI}`,
    })}${muc({
      khoa: "con:khac",
      con: "khac",
      chu: "Mô hình khác",
      phai: `${laKhac ? `<span class="cm-phai">${maHoa(tenModel("claude", c.eng, c.cd.model))}</span>` : ""}${MUI}`,
    })}${nhom("Chế độ nhanh")}${muc({
      vai: "menuitemcheckbox",
      khoa: "nhanh",
      hd: "nhanh",
      chu: "Bật chế độ nhanh",
      chon: tt.nhanh,
      phai: congTac(tt.nhanh),
      tieuDe: "Chế độ nhanh của Claude Code: trả lời nhanh hơn",
    })}${phanCuoi(c)}`;
  }
  function veClaudeEffort(c) {
    const tt = trangThaiClaude(c.cd);
    const chon = tt.effort || "medium";
    const huy = { medium: '<span class="cm-huy-hieu">Được đề xuất</span>', max: '<span class="cm-huy-hieu cm-canh-bao">⚠ Mức sử dụng gấp 3.5× trở lên</span>' };
    return `${ghi("Mức nỗ lực cao hơn đồng nghĩa với phản hồi kỹ lưỡng hơn, nhưng mất nhiều thời gian hơn và dùng hết giới hạn của bạn nhanh hơn.")}${EFFORT_CLAUDE.map(([v, ten]) =>
      muc({ vai: "menuitemradio", khoa: `effort:${v}`, hd: "effort", gt: v, chu: `${ten}${huy[v] || ""}`, chon: chon === v, phai: chon === v ? DAU : "" }),
    ).join("")}${KE}${muc({
      vai: "menuitemcheckbox",
      khoa: "ultracode",
      hd: "ultracode",
      chu: "Ultracode",
      phu: "Tác vụ lập trình lớn. Claude lên kế hoạch và thực hiện quy trình.",
      chon: tt.ultracode,
      phai: congTac(tt.ultracode),
      lop: "cm-muc-cao",
    })}${chiTroChuyen(c.phong) ? ghi("Phòng 💬 Chỉ trò chuyện không dùng công cụ nên Ultracode không chạy ở đây — chỉ chạy trong phòng từ 👁 Chỉ đọc trở lên.", "cm-ghi-uc") : ""}`;
  }
  // Bảng phụ chọn model trong danh sách (Claude: các model ngoài 4 model chính; Codex: mọi model) + tự gõ.
  function veModelKhac(c, { boQua = [], rutGonTen = false, viDu }) {
    const gt = modelDangChon(c.kieu, c.eng, c.cd.model);
    const tuGo = !!gt && !coTrongDs(c.eng, gt) && !boQua.includes(gt);
    const ds = dsModel(c.eng).filter((x) => !boQua.includes(x.gt));
    const dong = (x) =>
      muc({ vai: "menuitemradio", khoa: `model:${x.gt}`, hd: "model", gt: x.gt, chu: maHoa(rutGonTen ? rutGon(c.kieu, x.ten) : x.ten), phu: rutGonTen ? maHoa(x.moTa) : "", tieuDe: rutGonTen ? "" : x.moTa, chon: gt === x.gt, phai: gt === x.gt ? DAU : "" });
    return `${tuGo ? muc({ vai: "menuitemradio", khoa: `model:${gt}`, hd: "model", gt, chu: maHoa(gt), phu: "Model tự gõ", chon: true, phai: DAU }) : ""}${ds.map(dong).join("")}${KE}${
      c.goModel ? oGo(tuGo ? gt : "", viDu) : muc({ khoa: "go", hd: "go", chu: "Tự gõ tên model…" })
    }`;
  }

  // ---------------------------------------------------------------- Codex
  const viTriCodex = (e) => (e === "ultra" ? 4 : Math.max(0, EFFORT_CODEX.findIndex(([v]) => v === (e || "medium"))));
  const tenMucCodex = (e) => (e ? TEN_CODEX[e] || e : "Mặc định");
  function veCodex(c) {
    const e = String(c.cd.effort || "");
    const ten = tenMucCodex(e);
    const vt = viTriCodex(e);
    const khong = khongCoUltra(modelDangChon("codex", c.eng, c.cd.model));
    const tenM = maHoa(tenModel("codex", c.eng, c.cd.model));
    return `<div class="cm-cx-dau">
        <div class="cm-cx-tieu-de" data-muc="${maHoa(e || "mac-dinh")}" aria-hidden="true">${maHoa(ten)}</div>
        <button type="button" class="cm-cx-model" tabindex="-1" data-khoa="con:model" data-con="model" aria-haspopup="menu" aria-expanded="false" aria-label="Model: ${tenM} — đổi model">${tenM}<span aria-hidden="true">›</span></button>
        <button type="button" class="cm-cx-dat-lai" tabindex="-1" data-khoa="dat-lai" data-hd="datLai" title="Đặt lại model và mức suy nghĩ mặc định" aria-label="Đặt lại mặc định">${icon("rotate-ccw", 15)}</button>
      </div>
      <div class="cm-cx-hang">
        <div class="cm-truot" role="slider" tabindex="-1" data-khoa="truot" aria-label="Mức suy nghĩ" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${vt}" aria-valuetext="${maHoa(ten)}" data-muc="${maHoa(e || "mac-dinh")}" style="--vt:${vt / 4}">
          <span class="cm-truot-day"><span class="cm-truot-sao"></span></span><span class="cm-truot-num"></span>
        </div>
        <button type="button" class="cm-vo-cuc" tabindex="-1" data-khoa="ultra" data-hd="effort" data-gt="ultra" aria-pressed="${e === "ultra"}" aria-label="Ultra — suy nghĩ tối đa, tự chia việc cho agent con"${
          khong ? ' aria-disabled="true" title="GPT-6 Luna không có mức Ultra"' : ' title="Ultra"'
        }>${icon("infinity", 18)}</button>
      </div>
      ${phanCuoi(c, true)}`;
  }
  // Thanh trượt / nút ∞ đổi tại chỗ (không vẽ lại cả bảng: đang kéo thì không mất con trỏ).
  function capNhatTruot() {
    const b = moRa?.bang;
    if (!b || moRa.kieu !== "codex") return;
    const e = String(ctx().cd.effort || "");
    const ten = tenMucCodex(e);
    const vt = viTriCodex(e);
    const tr = b.querySelector(".cm-truot");
    tr.style.setProperty("--vt", vt / 4);
    tr.dataset.muc = e || "mac-dinh";
    tr.setAttribute("aria-valuenow", vt);
    tr.setAttribute("aria-valuetext", ten);
    const td = b.querySelector(".cm-cx-tieu-de");
    td.textContent = ten;
    td.dataset.muc = e || "mac-dinh";
    b.querySelector(".cm-vo-cuc").setAttribute("aria-pressed", String(e === "ultra"));
  }
  function chonMucCodex(e) {
    if (String(ctx().cd.effort || "") === e) return;
    if (apDung({ loai: "effort", giaTri: e })) capNhatTruot();
  }
  // ←/→: nấc trước / sau ("" = mặc định đứng ở nấc Vừa; từ Ultra lùi về Tối đa).
  function buocCodex(buoc) {
    const e = String(ctx().cd.effort || "");
    if (e === "ultra") return buoc < 0 && chonMucCodex("max");
    const i = kep(viTriCodex(e) + buoc, 0, EFFORT_CODEX.length - 1);
    chonMucCodex(EFFORT_CODEX[i][0]);
  }
  function ganTruot(b) {
    const tr = b.querySelector(".cm-truot");
    if (!tr) return;
    const theo = (ev) => {
      const r = tr.getBoundingClientRect();
      const t = kep((ev.clientX - r.left - r.height / 2) / Math.max(1, r.width - r.height), 0, 1);
      chonMucCodex(EFFORT_CODEX[Math.round(t * (EFFORT_CODEX.length - 1))][0]);
    };
    tr.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      tr.focus({ preventScroll: true });
      tr.setPointerCapture?.(ev.pointerId);
      theo(ev);
      const tha = () => {
        tr.removeEventListener("pointermove", theo);
        tr.removeEventListener("pointerup", tha);
        tr.removeEventListener("pointercancel", tha);
      };
      tr.addEventListener("pointermove", theo);
      tr.addEventListener("pointerup", tha);
      tr.addEventListener("pointercancel", tha);
    });
  }

  // ---------------------------------------------------------------- Antigravity (Gemini)
  function veAntigravity(c) {
    const gt = modelDangChon("antigravity", c.eng, c.cd.model);
    const e = String(c.cd.effort || "");
    const ds = dsModel(c.eng);
    const dong = [];
    // Model mặc định không trùng dòng nào (Gemini CLI: auto) hoặc model tự gõ: thêm dòng riêng.
    if (!gt) dong.push({ gt: "", ten: tenMacDinh(c.eng) || "Mặc định", moTa: tenNgan((c.eng.models || []).find(([v]) => v === "")?.[1]) || "Mặc định của gói" });
    else if (!ds.some((x) => x.gt === gt)) dong.push({ gt, ten: gt, moTa: "Model tự gõ" });
    dong.push(...ds);
    const hang = dong.map((x) => {
      const chon = x.gt === gt;
      const radio = muc({ vai: "menuitemradio", khoa: `model:${x.gt}`, hd: "model", gt: x.gt, chu: maHoa(x.ten), chon, tieuDe: x.moTa });
      if (!chon) return radio;
      const nutMuc = khongEffortAgy(x.gt)
        ? '<span class="cm-ag-co-dinh" title="Orchestrator không chọn được mức nỗ lực">—</span>'
        : `<button type="button" class="cm-ag-muc" tabindex="-1" data-khoa="con:effort" data-con="effort" aria-haspopup="menu" aria-expanded="false" aria-label="Mức nỗ lực: ${maHoa(EFFORT_AGY[e] || "Mặc định")} — đổi">${maHoa(EFFORT_AGY[e] || "Mặc định")}</button>`;
      const thongTin = x.moTa ? `<span class="cm-ag-i" title="${maHoa(x.moTa)}">${icon("info", 14)}</span>` : "";
      return `<div class="cm-ag-hang" role="none">${radio}${nutMuc}${thongTin}${DAU}</div>`;
    });
    return `${nhom("Model")}${hang.join("")}${KE}${muc({ khoa: "con:han-muc", con: "hanMuc", chu: `${icon("gauge", 15)}<span>Xem hạn mức</span>`, phai: MUI })}${phanCuoi(c)}`;
  }
  function veAgyEffort(c) {
    const e = String(c.cd.effort || "");
    return `${nhom("Mức nỗ lực")}${dsEffort("antigravity", c.eng)
      .map((v) => muc({ vai: "menuitemradio", khoa: `effort:${v}`, hd: "effort", gt: v, chu: v ? EFFORT_AGY[v] : "Mặc định", chon: e === v, phai: e === v ? DAU : "" }))
      .join("")}`;
  }
  // Vòng nhỏ một cửa sổ hạn mức: phần còn lại (100 − đã dùng), màu theo mức đã dùng như vòng ở thanh bên.
  function vongNho(daDung) {
    const r = 7;
    const dai = ((2 * Math.PI * r * kep(100 - daDung, 0, 100)) / 100).toFixed(2);
    return `<svg class="svg-vong cm-vong" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle class="nen-vong" cx="10" cy="10" r="${r}" stroke-width="3"></circle><circle class="cung-vong muc-${PCA.mucDo?.(daDung) || "tot"}" cx="10" cy="10" r="${r}" stroke-width="3" stroke-dasharray="${dai} 999" transform="rotate(-90 10 10)"></circle></svg>`;
  }
  function veHanMuc(c) {
    const d = PCA.hanMuc?.[c.id] || {};
    const ds = (d.cuaSo || []).filter((x) => typeof x.phanTram === "number");
    const hang = ds.map((x, i) =>
      muc({
        khoa: `hm:${i}`,
        tat: true,
        lop: "cm-hm",
        chu: maHoa(x.nhan || x.khoa),
        phu: x.datLaiLuc && PCA.thoiGianCon ? `Reset sau ${maHoa(PCA.thoiGianCon(x.datLaiLuc))}` : "",
        phai: `<span class="cm-hm-con">${Math.max(0, Math.round(100 - x.phanTram))}% còn lại</span>${vongNho(x.phanTram)}`,
      }),
    );
    return `${nhom("Hạn mức")}${hang.length ? hang.join("") : ghi(maHoa(d.loi ? `Chưa có dữ liệu hạn mức — ${d.loi}` : "Chưa có dữ liệu hạn mức"))}${KE}${muc({
      khoa: "lam-moi",
      hd: "lamMoi",
      chu: `${icon("refresh-cw", 14)}<span>${c.dangTaiHanMuc ? "Đang đọc…" : "Làm mới"}</span>`,
      tat: !!c.dangTaiHanMuc,
      lop: "cm-muc-phu",
    })}`;
  }

  // ---------------------------------------------------------------- DeepSeek
  function veDeepseek(c) {
    const gt = modelDangChon("deepseek", c.eng, c.cd.model);
    const e = String(c.cd.effort || "");
    const ds = dsModel(c.eng);
    const the = ds.map((x) => muc({ vai: "menuitemradio", khoa: `model:${x.gt}`, hd: "model", gt: x.gt, chu: maHoa(x.ten), phu: maHoa(x.moTa), chon: gt === x.gt, phai: gt === x.gt ? DAU : "", lop: "cm-the" }));
    if (gt && !ds.some((x) => x.gt === gt)) the.unshift(muc({ vai: "menuitemradio", khoa: `model:${gt}`, hd: "model", gt, chu: maHoa(gt), phu: "Model tự gõ", chon: true, phai: DAU, lop: "cm-the" }));
    return `${the.join("")}${nhom("Suy nghĩ", "cm-nhan-suy-nghi")}<div class="cm-doan" role="group" aria-labelledby="cm-nhan-suy-nghi">${EFFORT_DEEPSEEK.map(
      ([v, ten]) => `<button type="button" class="cm-doan-muc" role="menuitemradio" tabindex="-1" aria-checked="${e === v}" data-khoa="effort:${v}" data-hd="effort" data-gt="${v}">${ten}</button>`,
    ).join("")}</div>${ghi("Trả theo lượng dùng bằng API key DeepSeek; phòng có công cụ chạy trong Claude Code.", "cm-ghi-nho")}${phanCuoi(c)}`;
  }

  // Mỗi kiểu: vẽ bảng chính, vẽ từng bảng phụ (theo data-con của dòng mở nó), vai ARIA của bảng chính.
  const KIEU = {
    claude: { chinh: veClaude, phu: { effort: veClaudeEffort, khac: (c) => veModelKhac(c, { boQua: CLAUDE_CHINH.map(([v]) => v), viDu: "claude-opus-5-5" }) }, vai: "menu" },
    codex: { chinh: veCodex, phu: { model: (c) => veModelKhac(c, { rutGonTen: true, viDu: "gpt-6.3-astra" }) }, vai: "dialog" },
    antigravity: { chinh: veAntigravity, phu: { effort: veAgyEffort, hanMuc: veHanMuc }, vai: "menu" },
    deepseek: { chinh: veDeepseek, phu: {}, vai: "menu" },
  };

  // ================================================================ khung menu: mở / đóng / vị trí / bàn phím
  let moRa = null; // { neo, id, phong, kieu, bang, phu, loaiPhu, khoaNutPhu, huong, huongThat, goModel, dangTaiHanMuc, ro }
  let henPhu = 0;
  let boQuaBamNeo = null; // bấm vào chính nút đang mở: pointerdown đã đóng → click sau đó không mở lại

  function ctx() {
    const cd = PCA.duLieu.caiDat.ai[moRa.id] || {};
    return { id: moRa.id, kieu: moRa.kieu, cd, eng: PCA.engine?.[cd.engine] || {}, phong: moRa.phong, goModel: moRa.goModel, dangTaiHanMuc: moRa.dangTaiHanMuc };
  }
  // Ghi một lựa chọn rồi làm mới đầu khung / hàng công cụ của mọi khung (chip, nút model ở ô soạn, Chia agent…).
  function apDung(hanhDong) {
    const c = ctx();
    const thay = doiLuaChon(c.id, c.cd, hanhDong, c.eng);
    if (!Object.keys(thay).length) return false;
    Object.assign(c.cd, thay);
    luuVaLamMoi();
    return true;
  }
  function luuVaLamMoi({ chipGui = false } = {}) {
    PCA.luu();
    for (const v of PCA.khung.values()) {
      v.capNhat?.("dau");
      v.veCongCu?.();
      if (chipGui) v.veChipGui?.();
    }
  }

  const dsMuc = (vung) => [...vung.querySelectorAll("[data-khoa]")].filter((x) => x.getClientRects().length);
  const timKhoa = (vung, khoa) => (vung && khoa ? [...vung.querySelectorAll("[data-khoa]")].find((x) => x.dataset.khoa === khoa) : null);
  const tapTrung = (x) => x?.focus({ preventScroll: true });
  function diDau(vung) {
    const ds = dsMuc(vung);
    tapTrung(ds.find((x) => x.getAttribute("aria-checked") === "true" && !x.closest(".cm-cuoi")) || vung.querySelector(".cm-truot") || ds[0]);
  }
  function di(vung, buoc) {
    const ds = dsMuc(vung);
    if (!ds.length) return;
    const i = ds.indexOf(document.activeElement);
    tapTrung(ds[i < 0 ? (buoc > 0 ? 0 : ds.length - 1) : (i + buoc + ds.length) % ds.length]);
  }

  function taoBang(lop, vai, nhan) {
    const b = el("div", `popover cm-bang ${lop}`);
    b.setAttribute("role", vai);
    b.setAttribute("aria-label", nhan);
    if (vai === "dialog") b.setAttribute("aria-modal", "false");
    b.addEventListener("click", (e) => {
      const m = e.target.closest("[data-khoa]");
      if (m && b.contains(m) && !m.matches("input")) bam(m);
    });
    b.addEventListener("pointermove", (e) => khiRe(b, e));
    b.addEventListener("pointerenter", () => {
      if (b === moRa?.phu) clearTimeout(henPhu);
    });
    document.body.appendChild(b);
    return b;
  }
  // Rê chuột: dòng dưới chuột nhận tiêu điểm (chuột và bàn phím chung một vệt sáng); ở bảng chính, dòng có bảng phụ mở
  // bảng phụ, dòng khác đóng bảng phụ (chậm một chút để kịp rê chéo sang). Chỉ khi chuột THẬT SỰ di sang dòng khác:
  // vẽ lại bảng dưới con trỏ đứng yên cũng sinh sự kiện chuột (cùng tọa độ) — không được giành tiêu điểm của bàn phím.
  let chuotCuoi = "";
  let dongRe = null;
  function khiRe(b, e) {
    if (!moRa) return;
    const viTri = `${e.clientX},${e.clientY}`;
    if (viTri === chuotCuoi) return;
    chuotCuoi = viTri;
    const m = e.target.closest("[data-khoa]");
    if (!m || !b.contains(m)) return;
    const dangGo = moRa.phu?.contains(document.activeElement) && document.activeElement.matches("input");
    if (!dangGo && document.activeElement !== m && !m.matches("input")) tapTrung(m);
    if (m === dongRe) return;
    dongRe = m;
    if (b !== moRa.bang) return;
    clearTimeout(henPhu);
    if (m.dataset.con) henPhu = setTimeout(() => moPhu(m), 120);
    else if (moRa.phu && !dangGo) henPhu = setTimeout(() => dongPhu(), 300);
  }

  function datViTri() {
    if (!moRa) return;
    const { bang, neo } = moRa;
    const r = neo.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    bang.style.maxHeight = `${vh - 2 * LE}px`;
    const w = bang.offsetWidth;
    const h = bang.offsetHeight;
    bang.style.left = `${kep(moRa.huong === "tren" ? r.right - w : r.left, LE, vw - w - LE)}px`;
    // Hướng chọn một lần lúc mở (vẽ lại không làm bảng nhảy lên / xuống); không đủ chỗ thì lật.
    if (!moRa.huongThat) {
      const duoi = vh - LE - (r.bottom + 6);
      const tren = r.top - 6 - LE;
      moRa.huongThat = moRa.huong === "tren" ? (tren >= h || tren >= duoi ? "tren" : "duoi") : duoi >= h || duoi >= tren ? "duoi" : "tren";
    }
    const y = moRa.huongThat === "tren" ? r.top - 6 - h : r.bottom + 6;
    bang.style.top = `${kep(y, LE, Math.max(LE, vh - h - LE))}px`;
    bang.dataset.huong = moRa.huongThat;
    datViTriPhu();
  }
  // Bảng phụ: bên phải bảng chính, dòng đầu ngang dòng mở nó; không đủ chỗ thì sang trái; cửa sổ quá hẹp thì đè lên.
  function datViTriPhu() {
    const { phu, bang } = moRa || {};
    if (!phu) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rb = bang.getBoundingClientRect();
    const rn = (timKhoa(bang, moRa.khoaNutPhu) || bang).getBoundingClientRect();
    phu.style.maxHeight = `${vh - 2 * LE}px`;
    const w = phu.offsetWidth;
    const h = phu.offsetHeight;
    let x = rb.right + 4;
    if (x + w > vw - LE) x = rb.left - 4 - w >= LE ? rb.left - 4 - w : kep(rb.right - w, LE, vw - w - LE);
    phu.style.left = `${x}px`;
    phu.style.top = `${kep(rn.top - 6, LE, Math.max(LE, vh - h - LE))}px`;
  }

  function moPhu(nut, vao = false) {
    if (!moRa || !nut?.dataset.con) return;
    clearTimeout(henPhu);
    const loai = nut.dataset.con;
    if (moRa.phu && moRa.loaiPhu === loai) {
      if (vao) diDau(moRa.phu);
      return;
    }
    dongPhu();
    const ve = KIEU[moRa.kieu].phu[loai];
    if (!ve) return;
    const nhan = nut.getAttribute("aria-label") || nut.querySelector(".cm-ten")?.textContent || nut.textContent;
    const phu = taoBang(`cm-phu cm-${moRa.kieu} cm-phu-${loai}`, "menu", nhan.trim());
    phu.innerHTML = ve(ctx());
    moRa.phu = phu;
    moRa.loaiPhu = loai;
    moRa.khoaNutPhu = nut.dataset.khoa;
    nut.setAttribute("aria-expanded", "true");
    datViTriPhu();
    if (vao) diDau(phu);
  }
  function dongPhu(veNut = false) {
    if (!moRa?.phu) return;
    clearTimeout(henPhu);
    moRa.phu.remove();
    moRa.phu = null;
    moRa.goModel = false;
    const nut = timKhoa(moRa.bang, moRa.khoaNutPhu);
    nut?.setAttribute("aria-expanded", "false");
    moRa.loaiPhu = moRa.khoaNutPhu = null;
    if (veNut) tapTrung(nut);
  }

  // Vẽ lại bảng đang mở (và bảng phụ) theo cài đặt mới, giữ dòng đang có tiêu điểm.
  function veLai() {
    if (!moRa) return;
    const a = document.activeElement;
    const khoa = a?.closest?.("[data-khoa]")?.dataset.khoa;
    const trongPhu = !!moRa.phu?.contains(a);
    const c = ctx();
    moRa.bang.innerHTML = KIEU[moRa.kieu].chinh(c);
    ganTruot(moRa.bang);
    if (moRa.phu) {
      moRa.phu.innerHTML = KIEU[moRa.kieu].phu[moRa.loaiPhu](c);
      timKhoa(moRa.bang, moRa.khoaNutPhu)?.setAttribute("aria-expanded", "true");
    }
    datViTri();
    const vung = trongPhu ? moRa.phu : moRa.bang;
    if (vung) tapTrung(timKhoa(vung, khoa) || dsMuc(vung)[0]);
  }

  function luuGo() {
    const o = moRa?.phu?.querySelector(".cm-o-model");
    if (!o) return;
    apDung({ loai: "model", giaTri: o.value });
    if (moRa.kieu === "claude") return dong();
    dongPhu();
    veLai();
    tapTrung(timKhoa(moRa.bang, "con:model"));
  }

  async function bam(m) {
    if (!moRa || m.getAttribute("aria-disabled") === "true") return;
    if (m.dataset.con) return moPhu(m, true);
    const { hd, gt = "" } = m.dataset;
    const kieu = moRa.kieu;
    if (hd === "model") {
      apDung({ loai: "model", giaTri: gt });
      if (kieu === "claude" || kieu === "antigravity") return dong();
      if (kieu === "codex") {
        dongPhu();
        veLai();
        return tapTrung(timKhoa(moRa.bang, "con:model"));
      }
      return veLai();
    }
    if (hd === "effort") {
      if (kieu === "codex") return chonMucCodex(gt === "ultra" && ctx().cd.effort === "ultra" ? "max" : gt);
      apDung({ loai: "effort", giaTri: gt });
      if (kieu === "antigravity") {
        dongPhu();
        veLai();
        return tapTrung(timKhoa(moRa.bang, "con:effort"));
      }
      return veLai();
    }
    if (hd === "ultracode" || hd === "nhanh") {
      apDung({ loai: hd, giaTri: m.getAttribute("aria-checked") !== "true" });
      return veLai();
    }
    if (hd === "datLai") {
      apDung({ loai: "datLai" });
      return veLai();
    }
    if (hd === "coMat") {
      const p = moRa.phong;
      p.thanhVien = { ...p.thanhVien, [moRa.id]: p.thanhVien?.[moRa.id] === false };
      luuVaLamMoi({ chipGui: true });
      return veLai();
    }
    if (hd === "nangCao") {
      const id = moRa.id;
      dong({ traTieuDiem: false });
      return PCA.moHopKetNoi(id);
    }
    if (hd === "go") {
      moRa.goModel = true;
      veLai();
      return tapTrung(moRa.phu?.querySelector(".cm-o-model"));
    }
    if (hd === "luuGo") return luuGo();
    if (hd === "lamMoi") {
      const id = moRa.id;
      moRa.dangTaiHanMuc = true;
      veLai();
      await window.api?.hanMuc?.lamMoi?.(id)?.catch?.(() => {});
      if (moRa?.id !== id) return;
      moRa.dangTaiHanMuc = false;
      veLai();
    }
  }

  function chan(e) {
    e.preventDefault();
    e.stopPropagation();
  }
  function phim(e) {
    if (!moRa) return;
    const a = document.activeElement;
    // Tiêu điểm đã rời bảng (mở hộp Cài đặt bằng Ctrl+, …): đóng bảng, không giành phím của chỗ khác.
    if (a && a !== document.body && !moRa.bang.contains(a) && !moRa.phu?.contains(a) && !moRa.neo.contains(a)) return dong({ traTieuDiem: false });
    const trongPhu = !!moRa.phu?.contains(a);
    const vung = trongPhu ? moRa.phu : moRa.bang;
    const k = e.key;
    const dangGo = !!a?.matches?.("input");
    // Esc: đang mở bảng phụ (kể cả mở bằng rê chuột) thì đóng bảng phụ trước, tiêu điểm về dòng mở nó.
    if (k === "Escape") {
      chan(e);
      return moRa.phu ? dongPhu(true) : dong();
    }
    if (k === "Tab") return dong(); // Tab rời bảng: tiêu điểm về nút mở rồi đi tiếp như thường
    if (dangGo) {
      if (k === "Enter") {
        chan(e);
        luuGo();
      } else if (k === "ArrowDown" || k === "ArrowUp") {
        chan(e);
        di(vung, k === "ArrowDown" ? 1 : -1);
      }
      return; // ←/→, chữ số… dành cho ô nhập
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (k === "ArrowDown" || k === "ArrowUp") {
      chan(e);
      di(vung, k === "ArrowDown" ? 1 : -1);
      // Rời dòng mở bảng phụ (bằng phím) thì bảng phụ đóng.
      if (!trongPhu && moRa.phu && document.activeElement?.dataset?.khoa !== moRa.khoaNutPhu) dongPhu();
      return;
    }
    if (k === "Home" || k === "End") {
      chan(e);
      const ds = dsMuc(vung);
      return tapTrung(k === "Home" ? ds[0] : ds.at(-1));
    }
    const doan = a?.closest?.(".cm-doan");
    if (k === "ArrowRight") {
      chan(e);
      if (a?.dataset?.con) return moPhu(a, true);
      if (doan) return di(vung, 1);
      // Thanh trượt Codex: ←/→ chỉ đổi mức khi tiêu điểm ở chính thanh trượt.
      if (a?.classList?.contains("cm-truot")) return buocCodex(1);
      return;
    }
    if (k === "ArrowLeft") {
      chan(e);
      if (trongPhu) return dongPhu(true);
      if (doan) return di(vung, -1);
      if (a?.classList?.contains("cm-truot")) return buocCodex(-1);
      return;
    }
    if (k === "Enter" || k === " ") {
      e.stopPropagation();
      // Thanh trượt Codex: Enter đóng bảng. Các dòng là <button>: để trình duyệt tự "bấm" (click) như thường.
      if (a?.classList?.contains("cm-truot")) {
        e.preventDefault();
        if (k === "Enter") dong();
      }
      return;
    }
    // Menu Claude: phím 1–4 chọn nhanh model chính.
    if (moRa.kieu === "claude" && !trongPhu && /^[1-4]$/.test(k)) {
      chan(e);
      apDung({ loai: "model", giaTri: CLAUDE_CHINH[Number(k) - 1][0] });
      dong();
    }
  }
  function ngoai(e) {
    if (!moRa) return;
    if (moRa.bang.contains(e.target) || moRa.phu?.contains(e.target)) return;
    if (moRa.neo.contains(e.target)) {
      boQuaBamNeo = moRa.neo;
      setTimeout(() => (boQuaBamNeo = null), 600);
    }
    dong({ traTieuDiem: false });
  }
  const khiMatFocus = () => dong({ traTieuDiem: false });

  // Mở bảng chọn model của AI `id`, neo vào nút `neo`. huong "tren": mở lên trên, canh phải (nút ở ô soạn tin).
  function mo(neo, id, { phong = null, huong = "duoi" } = {}) {
    if (boQuaBamNeo === neo) {
      boQuaBamNeo = null;
      return;
    }
    if (moRa?.neo === neo) return dong();
    dong({ traTieuDiem: false });
    PCA.dongPopover?.();
    if (!neo?.isConnected || !PCA.duLieu?.caiDat?.ai?.[id]) return;
    const kieu = kieuMenu(id);
    const nhan = kieu === "codex" ? `${AI[id]?.ten || id}: model và mức suy nghĩ` : `Chọn model ${AI[id]?.ten || id}`;
    moRa = { neo, id, phong, kieu, huong, huongThat: null, phu: null, goModel: false, dangTaiHanMuc: false };
    chuotCuoi = "";
    dongRe = null;
    moRa.bang = taoBang(`cm-${kieu}`, KIEU[kieu].vai, nhan);
    moRa.bang.innerHTML = KIEU[kieu].chinh(ctx());
    ganTruot(moRa.bang);
    neo.setAttribute("aria-expanded", "true");
    datViTri();
    // Nút neo bị gỡ (khung vẽ lại / đổi phòng / đóng khung) thì đóng; đổi cỡ thì đặt lại vị trí.
    if (window.ResizeObserver) {
      moRa.ro = new ResizeObserver(() => (neo.isConnected ? datViTri() : dong({ traTieuDiem: false })));
      moRa.ro.observe(neo);
    }
    document.addEventListener("pointerdown", ngoai, true);
    document.addEventListener("keydown", phim, true);
    window.addEventListener("blur", khiMatFocus);
    window.addEventListener("resize", datViTri);
    // Nút neo dời chỗ mà không đổi cỡ (ẩn / hiện thanh bên, chia khung…): bảng đi theo.
    const ban = moRa;
    const theo = () => {
      if (moRa !== ban) return;
      const r = neo.getBoundingClientRect();
      if (ban.viTriNeo && (r.left !== ban.viTriNeo.left || r.top !== ban.viTriNeo.top)) {
        datViTri();
        if (ban.phu) datViTriPhu();
      }
      ban.viTriNeo = { left: r.left, top: r.top };
      ban.raf = requestAnimationFrame(theo);
    };
    ban.raf = requestAnimationFrame(theo);
    diDau(moRa.bang);
  }
  function dong({ traTieuDiem = true } = {}) {
    if (!moRa) return;
    const { neo, bang, phu, ro, raf } = moRa;
    cancelAnimationFrame(raf);
    clearTimeout(henPhu);
    moRa = null;
    ro?.disconnect();
    bang.remove();
    phu?.remove();
    document.removeEventListener("pointerdown", ngoai, true);
    document.removeEventListener("keydown", phim, true);
    window.removeEventListener("blur", khiMatFocus);
    window.removeEventListener("resize", datViTri);
    neo.setAttribute("aria-expanded", "false");
    if (traTieuDiem && neo.isConnected) tapTrung(neo);
  }

  // ---------------------------------------------------------------- nhãn tóm tắt (chip đầu khung, nút ở ô soạn tin)
  function htmlTomTat(id, phong) {
    const cd = PCA.duLieu.caiDat.ai[id] || {};
    return phanTomTat(id, cd, PCA.engine?.[cd.engine] || {}, { phong })
      .map((x) => `<span class="cm-tt-${x.loai}">${maHoa(x.chu)}</span>`)
      .join(" ");
  }

  // Phòng chat riêng (1 AI): nút model ở góc phải dưới ô soạn, ngay trái nút Gửi / Dừng — như app chính chủ. Gắn sau
  // nút 📎 và 🎤 (chon-model.js nạp sau media-tin.js và giong-noi-ui.js).
  const nutSoanCua = new WeakMap(); // view (KhungChat) → nút
  function ganNutSoan(view) {
    const hang = view?.goc?.querySelector(".hang-nut");
    if (!hang || nutSoanCua.has(view)) return;
    const nut = document.createElement("button");
    nut.type = "button";
    nut.className = "cm-nut-soan";
    nut.setAttribute("aria-expanded", "false");
    nut.addEventListener("click", () => {
      const p = view.phong;
      if (p?.rieng) mo(nut, p.rieng, { phong: p, huong: "tren" });
    });
    hang.insertBefore(nut, hang.querySelector(".nut-dung") || hang.querySelector(".nut-gui"));
    nutSoanCua.set(view, nut);
    capNhatKhung(view);
  }
  // Gọi khi vẽ đầu khung (KhungChat.veDau): nhãn của nút model ở ô soạn tin.
  function capNhatKhung(view) {
    const nut = nutSoanCua.get(view);
    if (!nut) return;
    const p = view.phong;
    nut.hidden = !p?.rieng;
    if (!p?.rieng) return;
    const id = p.rieng;
    const cd = PCA.duLieu.caiDat.ai[id] || {};
    nut.dataset.kieu = kieuMenu(id);
    nut.setAttribute("aria-haspopup", kieuMenu(id) === "codex" ? "dialog" : "menu");
    nut.innerHTML = `<span class="cm-nut-chu">${htmlTomTat(id, p)}</span>${icon("chevron-down", 14)}`;
    nut.title = `${AI[id].ten}: đổi model, mức nỗ lực`;
    nut.setAttribute("aria-label", `${AI[id].ten}: ${tomTat(id, cd, PCA.engine?.[cd.engine] || {}, { phong: p })} — đổi model, mức nỗ lực`);
  }
  PCA.khiTaoKhung?.add(ganNutSoan);

  PCA.chonModel = { ...thuan, mo, dong, dangMo: () => !!moRa, htmlTomTat, capNhatKhung };
  if (typeof module === "object" && module?.exports) module.exports = thuan;
})();
