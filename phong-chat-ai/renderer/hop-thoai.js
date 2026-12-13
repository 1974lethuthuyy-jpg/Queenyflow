// Các hộp thoại: chung, xác nhận, nhập chữ, Kết nối AI, Giao diện, Dịch, Mô phỏng mới, Báo cáo.
(function () {
  const PCA = window.PCA;
  const { AI, el, maHoa, maMoi } = PCA;
  // Lời giải thích lỗi từ cli.js viết kiểu Markdown: "**chữ**" → <b>chữ</b>, phần còn lại mã hóa HTML.
  const chuDam = (t) => maHoa(String(t ?? "")).replace(/\*\*([^*]+?)\*\*/g, "<b>$1</b>");

  // ---------------------------------------------------------------- hộp chung
  const ngan = [];
  // lopHop: lớp thêm cho .hop; ben: ngăn điều hướng đặt cạnh phần thân (trang Cài đặt); oDauTien: phần tử nhận focus.
  PCA.moHop = ({ tieuDe, moTa = "", noiDung, rong = 660, nut = [], onDong, khongDongNgoai = false, lop: lopHop = "", ben = null, oDauTien = null }) => {
    PCA.chonModel?.dong?.({ traTieuDiem: false }); // bảng chọn model không nằm đè lên hộp
    const lop = el("div", "lop-phu");
    const hop = el("div", `hop${lopHop ? ` ${lopHop}` : ""}`);
    hop.style.width = `min(${rong}px, calc(100vw - 32px))`;
    hop.setAttribute("role", "dialog");
    hop.setAttribute("aria-modal", "true");
    const idTieuDe = `hop-td-${maMoi()}`;
    hop.setAttribute("aria-labelledby", idTieuDe);
    hop.innerHTML = `<div class="hop-dau"><h2 id="${idTieuDe}">${maHoa(tieuDe)}</h2><button class="nut-dong" type="button" aria-label="Đóng" title="Đóng (Esc)">${PCA.icon ? PCA.icon("x", 18) : "×"}</button></div>${moTa ? `<p class="hop-mo-ta">${moTa}</p>` : ""}`;
    const than = el("div", "hop-than");
    if (noiDung) than.appendChild(noiDung);
    if (ben) {
      const giua = el("div", "hop-giua");
      giua.appendChild(ben);
      giua.appendChild(than);
      hop.appendChild(giua);
    } else hop.appendChild(than);
    let chan = null;
    if (nut.length) {
      chan = el("div", "hop-chan");
      for (const n of nut) {
        const b = el("button", n.lop || "nut-phu", n.nhan);
        b.type = "button";
        if (n.tat) b.disabled = true;
        b.addEventListener("click", () => n.onClick?.(b));
        chan.appendChild(b);
        n.el = b;
      }
      hop.appendChild(chan);
    }
    lop.appendChild(hop);
    document.body.appendChild(lop);
    hop.addEventListener("click", (ev) => PCA.xuLyNutCode?.(ev));
    const dong = () => {
      if (!lop.isConnected) return;
      lop.remove();
      const i = ngan.indexOf(dong);
      if (i >= 0) ngan.splice(i, 1);
      onDong?.();
    };
    ngan.push(dong);
    hop.querySelector(".nut-dong").addEventListener("click", dong);
    lop.addEventListener("pointerdown", (e) => {
      if (e.target === lop && !khongDongNgoai) dong();
    });
    setTimeout(() => (oDauTien || hop.querySelector("input, select, textarea, button:not(.nut-dong)"))?.focus({ preventScroll: !!oDauTien }), 30);
    return { dong, hop, than, chan };
  };
  PCA.dongHopTren = () => {
    const d = ngan.at(-1);
    if (d) {
      d();
      return true;
    }
    return false;
  };

  PCA.hoiChu = ({ tieuDe, moTa = "", giaTri = "" }) =>
    new Promise((resolve) => {
      const o = el("input", "o-nhap-chu");
      o.value = giaTri;
      let xong = false;
      const h = PCA.moHop({
        tieuDe,
        moTa: maHoa(moTa),
        noiDung: o,
        rong: 520,
        nut: [
          { nhan: "Hủy", onClick: () => h.dong() },
          {
            nhan: "Đồng ý",
            lop: "nut-chinh nho",
            onClick: () => {
              xong = true;
              resolve(o.value.trim() || null);
              h.dong();
            },
          },
        ],
        onDong: () => !xong && resolve(null),
      });
      o.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          xong = true;
          resolve(o.value.trim() || null);
          h.dong();
        }
      });
    });

  PCA.xacNhanToanQuyen = (p) =>
    new Promise((resolve) => {
      const nd = el("div", "xac-nhan-toan");
      nd.innerHTML = `<p>Ở mức <b>⚡ Toàn quyền</b>, các AI trong phòng <b>${maHoa(p.ten)}</b> có thể:</p>
        <ul><li>chạy <b>mọi lệnh</b> trên máy (cài/gỡ phần mềm, xóa file, sửa cài đặt),</li><li>đọc/sửa file <b>ở bất kỳ đâu</b>, không chỉ thư mục làm việc,</li><li>nếu bật 🌐/🖥: điều khiển trình duyệt, chuột, bàn phím như bạn.</li></ul>
        <p class="chu-mo">AI không hỏi lại trước mỗi hành động. Nên dùng với thư mục có sao lưu, và theo dõi bảng "bước đã làm". Bấm <b>Dừng</b> bất cứ lúc nào để cắt ngang.</p>
        <label class="hang-bat"><input type="checkbox" class="xn-hieu"> Tôi hiểu và cho phép các AI toàn quyền trên máy này trong phòng này</label>`;
      let xong = false;
      const nut = [
        { nhan: "Hủy", onClick: () => h.dong() },
        {
          nhan: "Cho phép toàn quyền",
          lop: "nut-nguy",
          tat: true,
          onClick: () => {
            xong = true;
            resolve(true);
            h.dong();
          },
        },
      ];
      const h = PCA.moHop({ tieuDe: "Cho phép toàn quyền?", noiDung: nd, rong: 560, nut, onDong: () => !xong && resolve(false) });
      nd.querySelector(".xn-hieu").addEventListener("change", (e) => (nut[1].el.disabled = !e.target.checked));
    });

  // ---------------------------------------------------------------- Kết nối AI (mục của trang Cài đặt)
  // veLai: vẽ lại cả mục (Khôi phục mặc định). Trả về .ket-noi: hàng "Cập nhật tất cả" rồi tới các thẻ AI (.the-ai, theo
  // thứ tự PCA.DS_AI — thẻ Claude đứng đầu).
  // luoi: chưa kiểm tra công cụ ngay (trang Cài đặt mở ở mục khác) — gọi nd.kiemTraNgay() khi người dùng tới mục này.
  // Lý do tạm ngưng gọi API (chế độ Tự động) — mã từ ket-noi-api.js.
  const LY_DO_TAM_NGUNG = { "het-tien": "hết tiền", "khoa-sai": "key không dùng được", "chan-may-khach": "máy chủ API chỉ nhận app chính chủ của nó" };
  const GHI_ULTRACODE_THE =
    "Ultracode đang bật: ở phòng có công cụ (👁 Chỉ đọc trở lên) Claude lập kế hoạch rồi chia việc cho nhiều agent chạy song song (dynamic workflows), ở mức nỗ lực đang chọn. Tốn nhiều hạn mức. 💬 Chỉ trò chuyện luôn tắt Ultracode.";
  PCA.taoMucKetNoi = (tapTrung, { veLai, luoi = false } = {}) => {
    const nd = el("div", "ket-noi");
    const dsKiem = [];
    const cd = PCA.duLieu.caiDat;
    // id → { kiemLaiKhiQuayLai } của từng thẻ (Cập nhật tất cả).
    const theoAi = new Map();
    const dau = el("div", "hang-mt ket-noi-dau");
    dau.innerHTML = `<span class="chu-mo">Cập nhật app chính chủ của các AI đang bật lên bản mới nhất — mỗi công cụ một cửa sổ lệnh.</span><button type="button" class="nut-phu cap-nhat-tat-ca">Cập nhật tất cả</button><span class="kq-cap-nhat chu-mo" role="status"></span>`;
    nd.appendChild(dau);
    for (const id of PCA.DS_AI) {
      const c = cd.ai[id];
      const the = el("div", `the-ai${tapTrung === id ? " tap-trung" : ""}`);
      the.dataset.ai = id;
      const dsEngine = PCA.ENGINE_CHO_AI[id];
      the.innerHTML = `<div class="the-ai-dau">${PCA.avatar(id)}<div class="the-ai-ten"><div class="ten">${AI[id].ten}</div><div class="trang-thai">Đang kiểm tra…</div></div>
          <label class="cong-tac" title="Bật/tắt ${AI[id].ten}"><input type="checkbox" class="bat" ${c.batDau ? "checked" : ""}><span></span></label></div>
        ${dsEngine.length > 1 ? `<label class="hang-engine">Công cụ <select class="chon-engine">${dsEngine.map((k) => `<option value="${k}" ${k === c.engine ? "selected" : ""}>${maHoa(PCA.engine[k]?.ten || k)}${k === "agy" ? " — Google AI Pro/Ultra cá nhân" : k === "gemini-cli" ? " — Code Assist / doanh nghiệp" : ""}</option>`).join("")}</select></label>` : ""}
        <div class="khung-ket-noi">
          <label class="hang-ket-noi">Kết nối <select class="che-do"><option value="goi">Gói tháng — qua app chính chủ</option><option value="api">API key — trả theo lượng dùng</option><option value="tu-dong">Tự động — API trước, hết tiền thì dùng gói tháng</option></select></label>
          <div class="khung-api" hidden>
            <div class="dong-khoa"><span class="tt-khoa chu-mo">Đang đọc…</span><button type="button" class="nut-lien-ket lay-khoa">Lấy API key ↗</button></div>
            <label class="hang-dia-chi" hidden>Địa chỉ API <input class="o-dia-chi" autocomplete="off" spellcheck="false" placeholder="Để trống = OpenAI chính thức · dịch vụ trung gian: https://…/v1"></label>
            <div class="nhap-khoa"><input type="password" class="o-khoa" autocomplete="off" spellcheck="false" aria-label="API key"><button type="button" class="nut-phu luu-khoa">Lưu key</button><button type="button" class="nut-phu kiem-khoa" hidden>Kiểm tra key</button><button type="button" class="nut-phu xoa-khoa" hidden>Xóa key</button></div>
            <div class="ket-qua-khoa" role="status" hidden></div>
            <p class="ghi-api chu-mo"></p>
          </div>
        </div>
        <div class="hang-model"><label>Model <select class="chon-model"></select></label><label>Nỗ lực <select class="chon-effort"></select></label></div>
        <input class="model-khac" placeholder="Tên model tự gõ" hidden>
        <div class="tuy-chon-claude" hidden>
          <div class="hang-tuy-chon"><div class="htc-chu"><div class="htc-ten">Ultracode</div><div class="chu-mo">Tác vụ lập trình lớn: Claude lên kế hoạch rồi chia việc cho nhiều agent chạy song song (dynamic workflows). Dùng kèm mức nỗ lực bất kỳ; tốn nhiều hạn mức.</div></div><label class="cong-tac" title="Bật/tắt Ultracode"><input type="checkbox" class="bat-ultracode" aria-label="Ultracode"><span></span></label></div>
          <div class="hang-tuy-chon"><div class="htc-chu"><div class="htc-ten">Chế độ nhanh</div><div class="chu-mo">Claude trả lời nhanh hơn với Opus 5.5 / Fable 5.2, giá cao hơn (gói tháng: tính vào phần dùng thêm — extra usage). Không bật được thì lượt đó chạy tốc độ thường và app báo lý do trong phòng.</div></div><label class="cong-tac" title="Bật/tắt chế độ nhanh"><input type="checkbox" class="bat-nhanh" aria-label="Chế độ nhanh"><span></span></label></div>
        </div>
        <div class="ghi-ultracode" hidden></div>
        <div class="the-ai-nut"><button type="button" class="nut-phu cai">Cài đặt</button><button type="button" class="nut-phu cap-nhat" title="Cập nhật app này lên bản mới nhất (mở cửa sổ lệnh)" hidden>Cập nhật</button><button type="button" class="nut-phu dang-nhap">Đăng nhập</button><button type="button" class="nut-phu thu">Thử kết nối</button><button type="button" class="nut-phu mo-terminal" title="Mở công cụ ở cửa sổ lệnh để cài/quản lý plugin, skill, MCP (/plugin, /mcp…)">Mở terminal</button><button type="button" class="nut-phu chon-file" hidden>Chọn file…</button></div>
        <div class="ket-qua-thu" hidden></div>
        <details class="nang-cao"><summary>Nâng cao</summary>
          <label>Lệnh (để trống = mặc định) <input class="lenh" placeholder=""></label>
          <label>Tham số thêm (mảng JSON, nối vào cuối lệnh) <textarea class="tham-so" rows="2" placeholder='["--verbose"]'></textarea></label>
          <button type="button" class="nut-phu khoi-phuc">Khôi phục mặc định</button>
        </details>`;
      const q = (s) => the.querySelector(s);
      const veModel = () => {
        const eng = PCA.engine[c.engine] || { models: [["", "Mặc định"]], efforts: [""] };
        const co = eng.models.some(([v]) => v === (c.model || ""));
        q(".chon-model").innerHTML = `${eng.models.map(([v, t]) => `<option value="${maHoa(v)}">${maHoa(t)}</option>`).join("")}<option value="__khac">Khác… (tự gõ)</option>`;
        q(".chon-model").value = co ? c.model || "" : "__khac";
        q(".model-khac").hidden = co;
        q(".model-khac").value = co ? "" : c.model || "";
        q(".chon-effort").innerHTML = (eng.efforts || [""]).map((v) => `<option value="${v}">${PCA.TEN_EFFORT[v] || v}</option>`).join("");
        veEffort();
        q(".lenh").placeholder = eng.lenh || "";
        veTuyChonClaude();
      };
      // Ultracode / Chế độ nhanh: công tắc riêng của Claude Code. Dữ liệu cũ effort "ultracode" = Tối đa + bật Ultracode
      // (app.js đã đổi lúc mở app; ở đây vẫn hiện đúng nếu còn sót, và không bao giờ ghi lại "ultracode").
      const ucBat = () => c.engine === "claude" && (c.ultracode === true || c.effort === "ultracode");
      const veEffort = () => {
        const eng = PCA.engine[c.engine] || { efforts: [""] };
        const ef = c.effort === "ultracode" ? "max" : c.effort || "";
        q(".chon-effort").value = (eng.efforts || []).includes(ef) ? ef : "";
      };
      const veTuyChonClaude = () => {
        const la = c.engine === "claude";
        q(".tuy-chon-claude").hidden = !la;
        q(".bat-ultracode").checked = ucBat();
        q(".bat-nhanh").checked = la && c.nhanh === true;
      };
      veModel();
      // ---------- Cách kết nối + API key (Ultraconnector). Key chỉ đi một chiều vào tiến trình chính (mã hóa bằng Windows):
      // ô nhập luôn được xóa sau khi bấm Lưu, giao diện chỉ thấy 4 ký tự cuối.
      const TEN_NCC = { anthropic: "Claude API (Anthropic)", openai: "OpenAI API", google: "Gemini API (Google AI Studio)", deepseek: "DeepSeek API" };
      const MAU_KHOA = { anthropic: "sk-ant-…", openai: "sk-…", google: "AIza…", deepseek: "sk-…" };
      const nccCua = () => PCA.engine[c.engine]?.ncc || null;
      const chiApi = () => !!PCA.engine[c.engine]?.chiApi;
      const cheDo = () => (chiApi() ? "api" : ["goi", "api", "tu-dong"].includes(c.ketNoi) ? c.ketNoi : "goi");
      let lanKhoa = 0;
      let diaChiDaLuu = ""; // địa chỉ API đã lưu cùng key (chỉ OpenAI); ô địa chỉ khác giá trị này = đang sửa
      const tenMay = (u) => {
        try {
          return new URL(u).host;
        } catch {
          return u;
        }
      };
      const veKhoa = async () => {
        const ncc = nccCua();
        if (!ncc || !window.api.khoaApi) return;
        const so = ++lanKhoa;
        const tt = await window.api.khoaApi.trangThai().catch(() => null);
        if (so !== lanKhoa || !the.isConnected) return;
        const k = tt?.[ncc] || { co: false };
        if (PCA.coKhoa) {
          const truoc = !!PCA.coKhoa[ncc];
          PCA.coKhoa[ncc] = !!k.co && !k.hong;
          if (truoc !== PCA.coKhoa[ncc]) {
            PCA.capNhatChamTong?.();
            kiemTra();
          }
        }
        const o = q(".tt-khoa");
        const coDiaChi = ncc === "openai";
        q(".hang-dia-chi").hidden = !coDiaChi;
        const oDc = q(".o-dia-chi");
        if (coDiaChi && (oDc.value.trim() === diaChiDaLuu || document.activeElement !== oDc)) oDc.value = k.diaChi || "";
        diaChiDaLuu = k.diaChi || "";
        // Tạm ngưng chỉ có tác dụng ở chế độ Tự động (lượt đi thẳng gói tháng); ở "API key" app vẫn gọi API mỗi lượt.
        const tn = k.tamNgung && cheDo() === "tu-dong" ? ` · đang tạm ngưng tới ${new Date(k.tamNgung.den).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} (${LY_DO_TAM_NGUNG[k.tamNgung.ma] || "lỗi API"})` : "";
        o.textContent = k.hong
          ? `⚠️ Không giải mã được key ${TEN_NCC[ncc]} …${k.cuoi || ""} đã lưu (đổi tài khoản / mật khẩu Windows, hoặc dữ liệu chép từ máy khác) — dán lại key`
          : k.co
            ? `🔑 Đã lưu key ${k.diaChi ? `API tương thích OpenAI (qua ${tenMay(k.diaChi)})` : TEN_NCC[ncc]} …${k.cuoi || ""}${tn}`
            : `Chưa có key ${TEN_NCC[ncc]}`;
        o.className = `tt-khoa ${k.co ? (tn || k.hong ? "loi" : "tot") : "chu-mo"}`;
        q(".kiem-khoa").hidden = !k.co;
        q(".xoa-khoa").hidden = !k.co;
        q(".o-khoa").placeholder = k.co ? "Dán key mới để thay" : `Dán API key (${MAU_KHOA[ncc]}) rồi bấm Lưu key`;
      };
      const veKetNoi = () => {
        const ncc = nccCua();
        const e = PCA.engine[c.engine] || {};
        const cdo = cheDo();
        const sel = q(".che-do");
        q(".khung-ket-noi").hidden = !ncc;
        sel.value = cdo;
        sel.disabled = chiApi();
        for (const op of sel.querySelectorAll("option")) op.hidden = chiApi() && op.value !== "api";
        q(".khung-api").hidden = cdo === "goi";
        const tenCc = e.ten || "app";
        q(".ghi-api").textContent = chiApi()
          ? "💬 Chỉ trò chuyện: gọi API DeepSeek trực tiếp. Phòng có công cụ (đọc / sửa file, 🌐 trình duyệt…): chạy Claude Code (bấm Cài đặt nếu chưa có) trỏ tới DeepSeek bằng key này — không dùng đăng nhập Claude của bạn."
          : `💬 Chỉ trò chuyện: gọi API trực tiếp (không cần ${tenCc}). Phòng có công cụ: chạy ${tenCc} bằng key này — vẫn đủ công cụ, agent con, 🌐 trình duyệt.${
              cdo === "tu-dong" ? ` API hết tiền / key hỏng thì lượt đó tự trả lời bằng gói tháng (đăng nhập ${tenCc}).` : " Hết tiền thì AI báo lỗi (không tự dùng gói tháng)."
            }${ncc === "google" ? " Key lấy ở Google AI Studio (không phải gói Google AI Ultra)." : ""}`;
        q(".dang-nhap").hidden = !e.coDangNhap;
        q(".mo-terminal").hidden = chiApi();
        if (cdo !== "goi") veKhoa();
      };
      veKetNoi();
      q(".che-do").addEventListener("change", (e) => {
        c.ketNoi = e.target.value;
        luu();
        veKetNoi();
        kiemTra();
      });
      // ok: true / false / "dang" (đang chờ kết quả — chưa nói tốt hay xấu)
      const baoKhoa = (ok, chu) => {
        const o = q(".ket-qua-khoa");
        o.hidden = false;
        o.className = `ket-qua-khoa ${ok === "dang" ? "chu-mo" : ok ? "tot" : "loi"}`;
        o.textContent = `${ok === "dang" ? "⏳" : ok ? "✅" : "⚠️"} ${chu}`;
      };
      const luuKhoa = async () => {
        const o = q(".o-khoa");
        const khoa = o.value;
        const ncc = nccCua();
        const diaChi = ncc === "openai" ? q(".o-dia-chi").value.trim() : "";
        if (!khoa.trim()) {
          // Key chỉ được gửi tới địa chỉ lưu cùng nó: đổi địa chỉ thì dán lại key.
          if (ncc === "openai" && diaChi !== diaChiDaLuu) return baoKhoa(false, "Đổi địa chỉ API thì dán lại key rồi bấm Lưu key (key chỉ được gửi tới địa chỉ lưu cùng nó).");
          return baoKhoa(false, "Chưa dán API key.");
        }
        o.value = "";
        const nut = q(".luu-khoa");
        nut.disabled = true;
        const kq = await window.api.khoaApi.dat({ ncc, khoa, diaChi }).catch((e) => ({ ok: false, loi: String(e?.message || e) }));
        nut.disabled = false;
        baoKhoa(
          kq.ok,
          kq.ok
            ? `Đã lưu key …${kq.cuoi}${kq.diaChi ? ` cho ${tenMay(kq.diaChi)}` : ""} (mã hóa bằng tài khoản Windows của bạn). Bấm Kiểm tra key hoặc Thử kết nối.`
            : kq.loi,
        );
        if (kq.ok) q(".o-dia-chi").value = kq.diaChi || "";
        veKhoa();
      };
      q(".luu-khoa").addEventListener("click", luuKhoa);
      for (const s of [".o-khoa", ".o-dia-chi"])
        q(s).addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            luuKhoa();
          }
        });
      q(".kiem-khoa").addEventListener("click", async () => {
        const nut = q(".kiem-khoa");
        nut.disabled = true;
        baoKhoa("dang", "Đang kiểm tra key…");
        const kq = await window.api.khoaApi.kiemTra({ ncc: nccCua() }).catch((e) => ({ ok: false, text: String(e?.message || e) }));
        nut.disabled = false;
        baoKhoa(kq.ok, kq.text);
        veKhoa();
      });
      q(".xoa-khoa").addEventListener("click", async () => {
        if (!confirm(`Xóa key ${TEN_NCC[nccCua()]} khỏi máy này? (AI khác dùng chung nhà cung cấp này cũng mất key)`)) return;
        const kq = await window.api.khoaApi.xoa({ ncc: nccCua() }).catch((e) => ({ ok: false, loi: String(e?.message || e) }));
        baoKhoa(!!kq?.ok, kq?.ok ? "Đã xóa key." : kq?.loi || "Không xóa được key.");
        veKhoa();
      });
      q(".lay-khoa").addEventListener("click", () => window.api.khoaApi.moTrangKhoa(nccCua()));
      q(".lenh").value = c.lenh || "";
      q(".tham-so").value = c.thamSoThem?.length ? JSON.stringify(c.thamSoThem) : "";
      // Ultracode (chỉ Claude Code): ghi chú + hỏi Claude Code xem tài khoản/model này có bật được không (không tốn lượt).
      let lanUc = 0;
      let lanKiem = 0;
      let daCai = false;
      const veUltracode = (hoiLai) => {
        const o = q(".ghi-ultracode");
        const bat = ucBat();
        o.hidden = !bat;
        if (!bat) {
          lanUc++;
          return;
        }
        if (!o.firstChild) o.innerHTML = `<div>🧩 ${maHoa(GHI_ULTRACODE_THE)}</div><div class="uc-trang-thai chu-mo"></div>`;
        if (!hoiLai || !daCai) return;
        const so = ++lanUc;
        const st = o.querySelector(".uc-trang-thai");
        st.className = "uc-trang-thai chu-mo";
        st.textContent = "Đang hỏi Claude Code xem tài khoản này dùng được Ultracode không…";
        PCA.luuNgay()
          .then(() => window.api.kiemTraUltracode(id))
          .catch(() => null)
          .then((kq) => {
            if (so !== lanUc || !o.isConnected) return;
            if (!kq?.text) {
              st.textContent = "";
              return;
            }
            st.className = `uc-trang-thai ${kq.hoTro === true ? "tot" : kq.hoTro === false ? "loi" : "chu-mo"}`;
            st.textContent = `${kq.hoTro === true ? "✅" : kq.hoTro === false ? "⚠️" : "ℹ️"} ${kq.text}`;
          });
      };
      const kiemTra = async () => {
        const so = ++lanKiem;
        const tt = q(".trang-thai");
        tt.textContent = "Đang kiểm tra…";
        tt.className = "trang-thai";
        tt.title = "";
        const kq = await PCA.kiemTraAi(id);
        // Lần kiểm tra cũ (lệnh cũ chạy chậm) về sau lần mới (vừa chọn file / sửa lệnh): bỏ, không đè kết quả mới.
        if (so !== lanKiem) return;
        const eng = PCA.engine[c.engine] || {};
        const tenCc = eng.ten || "";
        const tenFile = window.api.nenTang === "win32" ? eng.tenFileWindows || `${eng.lenh || "claude"}.exe` : eng.lenh || "claude";
        daCai = !!kq.daCai;
        // Không thấy ở đâu ≠ tìm thấy mà chạy lỗi: nói đúng trường hợp, kèm đường dẫn file app đã thử.
        tt.textContent = kq.daCai
          ? `Đã cài · ${kq.phienBan}`
          : kq.khongThay !== false
            ? c.lenh
              ? `Không thấy ${/^"/.test(c.lenh) ? c.lenh : `"${c.lenh}"`} trên máy — bấm Chọn file… để chọn lại, hoặc Cài đặt`
              : `Chưa thấy ${tenCc} trên máy — bấm Cài đặt (cài xong bấm Thử kết nối). Đã cài ở chỗ khác thì bấm Chọn file… và chọn ${tenFile}`
            : `Tìm thấy ${tenCc} nhưng chạy lỗi${kq.loi ? `: ${kq.loi}` : ""} — bấm Thử kết nối để xem chi tiết`;
        if (kq.duongDan) tt.title = `${kq.daCai ? "Đang dùng" : "File đã thử"}: ${kq.duongDan}`;
        // Công cụ chỉ cài trong WSL (cửa sổ Linux): app chạy trên Windows không thấy / không chạy được bản đó.
        else if (!kq.daCai && kq.khongThay !== false && !c.lenh && window.api.nenTang === "win32")
          tt.title = `${tenCc} cài trong WSL thì app (chạy trên Windows) không dùng được — bấm Cài đặt để cài thêm bản Windows.`;
        tt.className = `trang-thai ${kq.daCai ? "tot" : "loi"}`;
        // Chỉ API key / DeepSeek: chưa cài app chỉ ảnh hưởng phòng có công cụ — 💬 Chỉ trò chuyện vẫn chạy bằng API.
        if (!kq.daCai && cheDo() === "api") {
          const coKey = !!PCA.coKhoa?.[nccCua()];
          tt.textContent = `${chiApi() ? "Claude Code" : tenCc}: chưa có trên máy — chỉ cần cho phòng có công cụ (bấm Cài đặt). 💬 Chỉ trò chuyện chạy bằng API ${coKey ? "ngay" : "sau khi nhập API key bên dưới"}.`;
          tt.className = "trang-thai chu-mo";
        } else if (kq.daCai && chiApi()) tt.textContent = `Claude Code ${kq.phienBan} — dùng cho phòng có công cụ`;
        q(".chon-file").hidden = !!kq.daCai;
        q(".chon-file").title = `Đã cài ${tenCc} ở chỗ app không tự tìm ra? Chỉ cho app file ${tenFile}`;
        // Đã cài: nút Cập nhật (lên bản mới nhất); chưa cài / chạy lỗi: nút Cài đặt.
        q(".cai").hidden = !!kq.daCai;
        q(".cap-nhat").hidden = !kq.daCai;
        q(".cap-nhat").title = `Cập nhật ${chiApi() ? "Claude Code" : tenCc} lên bản mới nhất (mở cửa sổ lệnh)${kq.phienBan ? ` — đang dùng ${kq.phienBan}` : ""}`;
        veUltracode(true);
      };
      // Sau khi mở cửa sổ cập nhật: người dùng quay lại app (cửa sổ app được chọn lại) thì kiểm tra lại thẻ này một lần —
      // thấy ngay bản mới.
      let choQuayLai = false;
      const kiemLaiKhiQuayLai = () => {
        if (choQuayLai) return;
        choQuayLai = true;
        window.addEventListener(
          "focus",
          () => {
            choQuayLai = false;
            if (the.isConnected) kiemTra();
          },
          { once: true },
        );
      };
      theoAi.set(id, { kiemLaiKhiQuayLai });
      const luu = () => {
        PCA.luu();
        for (const v of PCA.khung.values()) {
          v.capNhat?.("dau");
          v.veCongCu?.();
        }
      };
      q(".bat").addEventListener("change", async (e) => {
        c.batDau = e.target.checked;
        luu();
        for (const v of PCA.khung.values()) v.capNhat?.();
        PCA.capNhatChamTong();
        PCA.veVongHanMuc?.();
        if (c.batDau) {
          await PCA.luuNgay();
          window.api.hanMuc?.lamMoi(id);
        }
      });
      q(".chon-engine")?.addEventListener("change", async (e) => {
        c.engine = e.target.value;
        c.model = "";
        c.effort = "";
        c.lenh = "";
        q(".lenh").value = "";
        await PCA.luuNgay();
        veModel();
        veKetNoi();
        luu();
        veUltracode(false);
        kiemTra();
      });
      q(".chon-model").addEventListener("change", (e) => {
        q(".model-khac").hidden = e.target.value !== "__khac";
        if (e.target.value !== "__khac") {
          c.model = e.target.value;
          luu();
          veUltracode(true);
        }
      });
      q(".model-khac").addEventListener("change", (e) => {
        c.model = e.target.value.trim();
        luu();
        veUltracode(true);
      });
      q(".chon-effort").addEventListener("change", (e) => {
        // Dữ liệu cũ (effort "ultracode"): đổi mức thì vẫn giữ Ultracode bật.
        if (c.effort === "ultracode") c.ultracode = true;
        c.effort = e.target.value === "ultracode" ? "max" : e.target.value;
        luu();
        veUltracode(true);
      });
      q(".bat-ultracode").addEventListener("change", (e) => {
        if (c.effort === "ultracode") c.effort = "max";
        c.ultracode = !!e.target.checked;
        veEffort();
        luu();
        veUltracode(true);
      });
      q(".bat-nhanh").addEventListener("change", (e) => {
        c.nhanh = !!e.target.checked;
        luu();
      });
      q(".cai").addEventListener("click", async () => {
        await PCA.luuNgay();
        window.api.caiDat(id);
      });
      q(".cap-nhat").addEventListener("click", async () => {
        await PCA.luuNgay();
        await window.api.capNhat?.(id);
        kiemLaiKhiQuayLai();
      });
      q(".chon-file").addEventListener("click", async () => {
        const kq = await window.api.chonLenh(id);
        if (!kq) return;
        const o = q(".ket-qua-thu");
        if (kq.loi) {
          o.hidden = false;
          o.textContent = `⚠️ ${kq.loi}`;
          return;
        }
        c.lenh = kq.lenh;
        q(".lenh").value = c.lenh;
        luu();
        await PCA.luuNgay();
        o.hidden = true;
        kiemTra();
      });
      q(".mo-terminal").addEventListener("click", async () => {
        await PCA.luuNgay();
        window.api.moTerminal(id);
      });
      q(".dang-nhap").addEventListener("click", async () => {
        await PCA.luuNgay();
        window.api.dangNhap(id);
      });
      q(".thu").addEventListener("click", async () => {
        const nut = q(".thu");
        const kq0 = q(".ket-qua-thu");
        nut.disabled = true;
        kq0.hidden = false;
        kq0.textContent = "Đang hỏi thử… (có thể mất vài chục giây)";
        await PCA.luuNgay();
        const kq = await window.api.hoi({ id, maYeuCau: maMoi(), phong: { id: "thu", quyen: "chat" }, promptDayDu: "Reply with exactly one short Vietnamese sentence saying hello and naming the model you are." });
        // Lời giải thích lỗi viết kiểu Markdown (**Cài đặt**): in đậm cho đúng, phần còn lại là chữ thường.
        kq0.innerHTML = kq.ok ? `✅ ${maHoa(kq.text)}${kq.model ? ` (${maHoa(kq.model)})` : ""}${kq.thongBao ? `<br>${maHoa(kq.thongBao)}` : ""}` : `⚠️ ${chuDam(kq.text)}`;
        if (nccCua()) veKhoa();
        nut.disabled = false;
        kiemTra();
      });
      q(".lenh").addEventListener("change", async (e) => {
        c.lenh = e.target.value.trim();
        luu();
        await PCA.luuNgay();
        kiemTra();
      });
      q(".tham-so").addEventListener("change", (e) => {
        const t = e.target.value.trim();
        try {
          const v = t ? JSON.parse(t) : [];
          if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new Error();
          c.thamSoThem = v;
          e.target.style.borderColor = "";
          luu();
        } catch {
          e.target.style.borderColor = "var(--loi)";
        }
      });
      q(".khoi-phuc").addEventListener("click", async () => {
        const md = await window.api.macDinh(id);
        delete c.ultracode;
        delete c.nhanh;
        Object.assign(c, { ...md, batDau: c.batDau });
        await PCA.luuNgay();
        if (veLai) veLai();
        else PCA.moHopKetNoi(id);
      });
      nd.appendChild(the);
      veUltracode(false);
      dsKiem.push(kiemTra);
    }

    const mayTinh = el("div", "khoi-cai-dat");
    mayTinh.innerHTML = `<h3>Điều khiển máy tính (cho mọi AI)</h3><p class="chu-mo">Bật trong từng phòng (🌐 Trình duyệt, 🖥 Màn hình) khi mức quyền cao hơn "Chỉ trò chuyện".</p><div class="hang-mt"><span class="mt-npx">Trình duyệt (Playwright, cần Node.js/npx): đang kiểm tra…</span><button type="button" class="nut-phu mt-node" hidden>Tải Node.js</button></div><div class="hang-mt"><span class="mt-uvx">Màn hình (Windows-MCP, cần uv): đang kiểm tra…</span><button type="button" class="nut-phu mt-uv" hidden>Cài uv</button></div>`;
    dsKiem.push(() =>
      window.api.kiemTraMayTinh().then((kq) => {
        mayTinh.querySelector(".mt-npx").innerHTML = `Trình duyệt (Playwright, cần Node.js/npx): ${kq.npx ? '<b class="tot">sẵn sàng</b>' : '<b class="loi">chưa có npx</b>'}`;
        mayTinh.querySelector(".mt-uvx").innerHTML = `Màn hình (Windows-MCP, cần uv): ${kq.uvx ? '<b class="tot">sẵn sàng</b>' : '<b class="loi">chưa có uv</b>'}`;
        mayTinh.querySelector(".mt-node").hidden = kq.npx;
        mayTinh.querySelector(".mt-uv").hidden = kq.uvx;
      }),
    );
    mayTinh.querySelector(".mt-node").addEventListener("click", () => window.api.caiMayTinh("node"));
    mayTinh.querySelector(".mt-uv").addEventListener("click", () => window.api.caiMayTinh("uv"));
    nd.appendChild(mayTinh);
    // Cập nhật tất cả: một cửa sổ cập nhật cho mỗi công cụ ĐÃ CÀI khác nhau của các AI đang bật — Claude và DeepSeek dùng
    // chung Claude Code (cùng file) thì chỉ một cửa sổ.
    const nutTatCa = dau.querySelector(".cap-nhat-tat-ca");
    nutTatCa.addEventListener("click", async () => {
      const bao = dau.querySelector(".kq-cap-nhat");
      nutTatCa.disabled = true;
      bao.textContent = "Đang xem app nào đã cài…";
      try {
        await PCA.luuNgay();
        const daMo = new Set();
        const ten = [];
        for (const id of PCA.DS_AI) {
          const c = cd.ai[id];
          const eng = PCA.engine[c?.engine];
          if (!c?.batDau || !eng) continue;
          const kq = PCA.trangThaiAi?.[id] || (await PCA.kiemTraAi(id).catch(() => null));
          if (!kq?.daCai) continue;
          // Thẻ nào dùng công cụ được cập nhật (kể cả thẻ trùng công cụ) cũng kiểm tra lại khi quay về app.
          theoAi.get(id)?.kiemLaiKhiQuayLai();
          const khoa = eng.lenhCapNhat ? `cong-cu:${kq.duongDan || (c.lenh || "").trim() || eng.lenh}` : `lenh:${eng.capNhat}`;
          if (daMo.has(khoa)) continue;
          daMo.add(khoa);
          await window.api.capNhat?.(id);
          ten.push(eng.chiApi ? "Claude Code" : eng.ten);
        }
        bao.textContent = ten.length
          ? `Đã mở ${ten.length} cửa sổ cập nhật: ${ten.join(", ")}. Xong thì quay lại app — các thẻ tự kiểm tra lại.`
          : "Chưa có app AI nào đã cài (trong các AI đang bật) để cập nhật — bấm Cài đặt ở thẻ AI.";
      } finally {
        nutTatCa.disabled = false;
      }
    });
    nd.kiemTraNgay = () => {
      if (nd.daKiem) return;
      nd.daKiem = true;
      for (const f of dsKiem) f();
    };
    if (!luoi) nd.kiemTraNgay();
    return nd;
  };
  // Dùng khi chưa có trang Cài đặt (kiểm thử nạp riêng file này): hộp Kết nối AI như cũ.
  PCA.moHopKetNoi = (tapTrung) => {
    const nd = PCA.taoMucKetNoi(tapTrung);
    PCA.moHop({ tieuDe: "Kết nối AI", noiDung: nd, rong: 760 });
    if (tapTrung) setTimeout(() => nd.querySelector(".tap-trung")?.scrollIntoView({ block: "center" }), 50);
  };

  // ---------------------------------------------------------------- Chung (mục của trang Cài đặt)
  PCA.taoMucChung = () => {
    const cd = PCA.duLieu.caiDat;
    const chung = el("div", "cai-dat-chung");
    const veChung = () => {
      chung.innerHTML = `<label>Tên của bạn <input class="cd-ten" maxlength="30" value="${maHoa(cd.tenNguoiDung || "")}"></label>
        <label>Khi không gõ @, ai trả lời <select class="cd-mac-dinh">${PCA.DS_AI.map((x) => `<option value="${x}" ${cd.aiMacDinh === x ? "selected" : ""}>${AI[x].ten}</option>`).join("")}</select></label>
        <label>Số lượt AI tự gọi nhau tối đa mỗi lần bạn gửi <input class="cd-luot" type="number" min="0" max="12" value="${cd.soLuotTuDongToiDa ?? 4}"></label>`;
      chung.querySelector(".cd-ten").addEventListener("change", (e) => {
        cd.tenNguoiDung = e.target.value.trim() || "Bạn";
        PCA.veTaiKhoan?.();
        PCA.luu();
      });
      chung.querySelector(".cd-mac-dinh").addEventListener("change", (e) => {
        cd.aiMacDinh = e.target.value;
        PCA.luu();
      });
      chung.querySelector(".cd-luot").addEventListener("change", (e) => {
        cd.soLuotTuDongToiDa = Math.max(0, Math.min(12, Number(e.target.value) || 0));
        PCA.luu();
      });
    };
    veChung();
    return chung;
  };

  // ---------------------------------------------------------------- ⚙ Chạy ngầm (mục Ứng dụng của trang Cài đặt)
  // Tiến trình chính giữ bản gốc của cài đặt (khay cũng đổi được ô "Bấm ✕ thì chạy ngầm"): đọc / ghi qua chayNgam.doc/dat,
  // và vẽ lại khi khay đổi (PCA.ngheChayNgam).
  PCA.taoKhoiChayNgam = () => {
    const hop = el("div", "khoi-cai-dat khoi-chay-ngam");
    const cd = PCA.duLieu.caiDat;
    let tt = { ...(window.chayNgam?.chuanHoaCaiDat(cd) || cd), coKhay: true, nenTang: window.api.nenTang, moCungMayDuoc: window.api.nenTang === "win32" };
    const ve = () => {
      const noiKhay = window.chayNgam?.viTriKhay(tt.nenTang) || "khay hệ thống";
      const o = (k, nhan, ghi) =>
        `<label class="hang-bat"><input type="checkbox" data-k="${k}" ${tt[k] ? "checked" : ""}> ${nhan}</label><p class="chu-mo ghi-chay-ngam">${ghi}</p>`;
      hop.innerHTML = `<h3>⚙ Chạy ngầm</h3>
        ${o(
          "chayNgam",
          "Bấm ✕ thì chạy ngầm ở khay hệ thống",
          tt.coKhay
            ? `Đóng cửa sổ không dừng gì: AI đang trả lời, mô phỏng, dịch, tải model vẫn chạy tiếp. Mở lại bằng biểu tượng ở ${maHoa(noiKhay)}; chuột phải biểu tượng → <b>Thoát hẳn</b> để tắt hẳn. Tắt ô này thì ✕ là thoát app — nhưng đang có AI chạy thì app hỏi lại trước.`
            : "Máy này không có khay hệ thống nên ✕ không ẩn được app: đang có AI chạy thì app hỏi trước (Chạy ngầm = thu nhỏ cửa sổ).",
        )}
        ${o("thongBaoKhiAn", "Thông báo khi AI trả lời lúc app đang ẩn", "Khi bạn không xem cửa sổ app, AI trả lời xong (hoặc lỗi) hay mô phỏng kết thúc thì hiện thông báo; bấm vào là mở đúng phòng. Mỗi phòng tối đa một thông báo mỗi 10 giây.")}
        ${tt.moCungMayDuoc ? o("moCungWindows", "Mở cùng Windows, chạy ngầm", "Bật máy là app tự chạy ở khay hệ thống, không mở cửa sổ — sẵn sàng khi bạn cần.") : ""}`;
    };
    hop.addEventListener("change", async (e) => {
      const k = e.target.dataset?.k;
      if (!k) return;
      e.target.disabled = true;
      try {
        tt = { ...tt, ...(await window.api.chayNgam.dat({ [k]: e.target.checked })) };
      } catch {
        PCA.bao("Không lưu được cài đặt chạy ngầm.", "loi");
      }
      ve();
    });
    // Đổi ở khay (hoặc tiến trình chính) khi hộp đang mở: vẽ lại; hộp đã đóng thì thôi nghe.
    const nghe = (c) => {
      if (!hop.isConnected) return PCA.ngheChayNgam.delete(nghe);
      tt = { ...tt, ...c };
      ve();
    };
    PCA.ngheChayNgam.add(nghe);
    ve();
    window.api.chayNgam
      ?.doc()
      .then((x) => {
        tt = { ...tt, ...x };
        ve();
      })
      .catch(() => {});
    return hop;
  };

  PCA.moHopCaiUv = () => {
    const nd = el("div", "", `<p>Để AI điều khiển chuột, bàn phím và màn hình Windows, app dùng <b>Windows-MCP</b> (chạy bằng <code>uvx</code>). Máy bạn chưa có <b>uv</b>.</p><p class="chu-mo">Bấm "Cài uv" → cửa sổ PowerShell tự cài → tắt hẳn app rồi mở lại. Lần đầu dùng, uv tự tải Python và Windows-MCP (mất vài phút).</p>`);
    const h = PCA.moHop({
      tieuDe: "Cần cài uv",
      noiDung: nd,
      rong: 520,
      nut: [
        { nhan: "Để sau", onClick: () => h.dong() },
        {
          nhan: "Cài uv",
          lop: "nut-chinh nho",
          onClick: () => {
            window.api.caiMayTinh("uv");
            h.dong();
          },
        },
      ],
    });
  };

  // ---------------------------------------------------------------- Giao diện (mục của trang Cài đặt)
  // Lưu ý bộ thử: '.chon-gd[data-v=…]' được bấm không giới hạn phạm vi → hàng mới KHÔNG dùng lại các giá trị
  // he-thong / toi / sang / thoang / gon / bong-bong / phang.
  const hangChon = (nhan, k, ds, g, them = "") =>
    `<div class="nhom-gd"${them}><div class="nhan-gd">${nhan}</div><div class="hang-chon">${ds
      .map(([v, t]) => `<button type="button" class="chon-gd ${g[k] === v ? "chon" : ""}" data-k="${k}" data-v="${v}">${t}</button>`)
      .join("")}</div></div>`;
  PCA.taoMucGiaoDien = () => {
    const g = PCA.duLieu.caiDat.giaoDien;
    const nd = el("div", "giao-dien");
    const ve = () => {
      nd.innerHTML = `<div class="nhom-gd"><div class="nhan-gd">Chủ đề</div><div class="hang-chon">${[
        ["he-thong", "🖥 Theo Windows"],
        ["toi", "🌙 Tối"],
        ["sang", "☀️ Sáng"],
      ]
        .map(([v, t]) => `<button type="button" class="chon-gd ${g.chuDe === v ? "chon" : ""}" data-k="chuDe" data-v="${v}">${t}</button>`)
        .join("")}</div></div>
        ${["toi", "sang"]
          .map((cd) => {
            const k = cd === "toi" ? "nenToi" : "nenSang";
            const ds = cd === "toi" ? PCA.NEN_TOI : PCA.NEN_SANG;
            const tuChon = !ds.some(([v]) => v === g[k]);
            return `<div class="nhom-gd"><div class="nhan-gd">Màu nền khi ${cd === "toi" ? "🌙 tối" : "☀️ sáng"}${PCA.chuDeHienTai() === cd ? " <span class=\"chu-mo\">(đang dùng)</span>" : ""}</div><div class="hang-chon">${ds
              .map(([v, t]) => `<button type="button" class="mau-gd mau-nen ${g[k] === v ? "chon" : ""}" data-k="${k}" data-v="${v}" style="background:${v}" title="${t} ${v}"></button>`)
              .join("")}<label class="mau-gd mau-nen mau-tu-chon ${tuChon ? "chon" : ""}" title="Tự chọn màu nền" ${tuChon ? `style="background:${g[k]}"` : ""}><span>🎨</span><input type="color" data-k="${k}" value="${g[k]}"></label></div></div>`;
          })
          .join("")}
        <div class="nhom-gd"><div class="nhan-gd">Màu nhấn</div><div class="hang-chon">${Object.entries(PCA.MAU_NHAN)
          .map(([k, m]) => `<button type="button" class="mau-gd ${g.mauNhan === k ? "chon" : ""}" data-k="mauNhan" data-v="${k}" style="background:linear-gradient(135deg,${m[0]},${m[1]})" title="${k}"></button>`)
          .join("")}<label class="mau-gd mau-tu-chon ${g.mauNhan === "tu-chon" ? "chon" : ""}" title="Tự chọn màu nhấn" ${g.mauNhan === "tu-chon" ? `style="background:${g.mauNhanTuChon}"` : ""}><span>🎨</span><input type="color" data-k="mauNhanTuChon" value="${g.mauNhanTuChon || "#8b7bff"}"></label></div></div>
        ${hangChon("Chất liệu", "chatLieu", [["dac", "Đặc"], ["kinh", "Kính (trong suốt mờ)"]], g)}
        ${
          g.chatLieu === "kinh"
            ? `${hangChon("Độ trong của kính", "kinhTo", [["trong", "Trong"], ["mau", "Tô màu (dễ đọc hơn)"]], g)}
        <div class="nhom-gd"><label class="hang-bat"><input type="checkbox" class="gd-kinh-tu-tat" ${g.kinhTuTat === false ? "" : "checked"}> Tự tắt kính khi máy không tăng tốc đồ họa hoặc đang chạy pin</label><p class="chu-mo gd-ly-do-kinh" hidden></p></div>`
            : ""
        }
        ${hangChon("Chữ tin nhắn của AI", "phongTinAi", [["co-chan", "Có chân (dễ đọc, như sách)"], ["khong-chan", "Không chân"]], g)}
        <div class="nhom-gd"><div class="nhan-gd">Cỡ chữ: <b class="gd-co-chu-nhan">${g.coChu}px</b></div><input type="range" min="12" max="19" step="0.5" value="${g.coChu}" class="gd-co-chu"></div>
        <div class="nhom-gd"><div class="nhan-gd">Mật độ</div><div class="hang-chon">${[
          ["thoang", "Thoáng"],
          ["gon", "Gọn"],
        ]
          .map(([v, t]) => `<button type="button" class="chon-gd ${g.matDo === v ? "chon" : ""}" data-k="matDo" data-v="${v}">${t}</button>`)
          .join("")}</div></div>
        <div class="nhom-gd"><div class="nhan-gd">Kiểu tin nhắn</div><div class="hang-chon">${[
          ["bong-bong", "💬 Bong bóng"],
          ["phang", "☰ Phẳng (như tài liệu)"],
        ]
          .map(([v, t]) => `<button type="button" class="chon-gd ${g.kieuTin === v ? "chon" : ""}" data-k="kieuTin" data-v="${v}">${t}</button>`)
          .join("")}</div></div>
        <div class="nhom-gd"><div class="nhan-gd">Chia khung (kéo phòng từ thanh bên vào cạnh trái/phải khung để chia)</div><div class="hang-chon">${[1, 2, 3, 4]
          .map((n) => `<button type="button" class="chon-gd ${PCA.bocCuc.khung.length === n ? "chon" : ""}" data-khung="${n}">${"▮".repeat(n)} ${n} khung</button>`)
          .join("")}</div></div>
        <div class="nhom-gd"><label class="hang-bat"><input type="checkbox" class="gd-thanh-ben" ${g.thanhBen === false ? "" : "checked"}> Hiện thanh bên (Ctrl+B)</label></div>`;
      PCA.capNhatKinh?.(nd);
    };
    ve();
    nd.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.khung) PCA.datSoKhung(Number(b.dataset.khung));
      else if (b.dataset.k) g[b.dataset.k] = b.dataset.v;
      PCA.apDungGiaoDien();
      PCA.luu();
      const { k, v, khung } = b.dataset;
      ve();
      // Vẽ lại thay toàn bộ nút: trả focus về nút tương ứng để bàn phím không rơi ra ngoài hộp thoại.
      (khung ? nd.querySelector(`[data-khung="${khung}"]`) : nd.querySelector(`button[data-k="${k}"][data-v="${v}"]`))?.focus({ preventScroll: true });
    });
    // Bảng màu tự chọn: "input" áp ngay khi kéo chọn, "change" (đóng bảng màu) mới vẽ lại hộp.
    const loiMau = (k, v) => {
      if (k === "nenToi" && PCA.doSangMau(v) > 0.08) return "Màu này quá sáng để làm nền tối, chữ sẽ khó đọc. Hãy chọn màu tối hơn.";
      if (k === "nenSang" && PCA.doSangMau(v) < 0.6) return "Màu này quá tối để làm nền sáng, chữ sẽ khó đọc. Hãy chọn màu sáng hơn.";
      return "";
    };
    const apMau = (o) => {
      const k = o.dataset.k;
      const v = String(o.value || "").toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(v) || loiMau(k, v)) return;
      if (k === "mauNhanTuChon") g.mauNhan = "tu-chon";
      g[k] = v;
      PCA.apDungGiaoDien();
      PCA.luu();
    };
    nd.addEventListener("input", (e) => {
      if (e.target.type === "color") apMau(e.target);
      else if (e.target.classList.contains("gd-co-chu")) {
        g.coChu = Number(e.target.value);
        PCA.apDungGiaoDien();
        PCA.luu();
        nd.querySelector(".gd-co-chu-nhan").textContent = `${g.coChu}px`;
      }
    });
    nd.addEventListener("change", (e) => {
      if (e.target.type === "color") {
        const loi = loiMau(e.target.dataset.k, String(e.target.value || "").toLowerCase());
        if (loi) PCA.bao(loi, "loi");
        else apMau(e.target);
        ve();
      } else if (e.target.classList.contains("gd-thanh-ben")) {
        g.thanhBen = e.target.checked;
        PCA.apDungGiaoDien();
        PCA.luu();
      } else if (e.target.classList.contains("gd-kinh-tu-tat")) {
        g.kinhTuTat = e.target.checked;
        PCA.apDungGiaoDien();
        PCA.luu();
      }
    });
    return nd;
  };
  PCA.moHopGiaoDien = () => PCA.moHop({ tieuDe: "Giao diện", noiDung: PCA.taoMucGiaoDien(), rong: 620 });

  // ---------------------------------------------------------------- Dịch & tóm tắt
  const GOI_Y_MODEL_DICH = { claude: "haiku", gemini: "gemini-4-hydrogen", gpt: "gpt-6-luna", deepseek: "deepseek-flash" };
  PCA.taoMucDich = () => {
    const d = PCA.duLieu.caiDat.dich;
    const nd = el("div", "hop-dich");
    let goiY = [];
    let ollama = { chay: false, models: [] };
    let dangTai = null; // model đang tải về (giữ qua các lần vẽ lại hộp)
    let tienDoTai = "";
    const ve = () => {
      const daCai = (ollama.models || []).map((m) => m.ten);
      const dsModel = [...new Set([...daCai, ...goiY.map((g) => g.ten || g)])];
      nd.innerHTML = `<div class="nhom-gd"><div class="nhan-gd">Dịch/tóm tắt bằng</div>
          <label class="hang-radio"><input type="radio" name="nguon" value="ollama" ${d.nguon === "ollama" ? "checked" : ""}> <b>Ollama trên máy</b> — chạy bằng GPU/CPU của bạn, không tốn lượt gói tháng, không gửi dữ liệu ra ngoài</label>
          <label class="hang-radio"><input type="radio" name="nguon" value="ai" ${d.nguon === "ai" ? "checked" : ""}> <b>Một AI trong app</b> — không cần cài gì thêm, dùng chính kết nối của AI đó (tính vào hạn mức gói tháng hoặc tiền API) <select class="d-ai">${PCA.DS_AI.map((x) => `<option value="${x}" ${d.ai === x ? "selected" : ""}>${AI[x].ten}</option>`).join("")}</select></label>
          <label class="d-model-ai-nhan" ${d.nguon === "ai" ? "" : "hidden"}>Model dùng để dịch (để trống = model đang chat) <input class="d-model-ai" list="ds-model-dich" value="${maHoa(d.modelAi || "")}" placeholder="${GOI_Y_MODEL_DICH[d.ai] || ""}"><datalist id="ds-model-dich">${(PCA.engine[PCA.duLieu.caiDat.ai[d.ai]?.engine]?.models || [])
            .filter(([v]) => v)
            .map(([v, t]) => `<option value="${maHoa(v)}">${maHoa(t)}</option>`)
            .join("")}</datalist><small class="chu-mo">Gợi ý model rẻ, nhanh: ${GOI_Y_MODEL_DICH[d.ai] || "(tùy AI)"} — đỡ tốn hạn mức gói tháng / tiền API.</small></label></div>
        <div class="khoi-cai-dat ollama-khoi" ${d.nguon === "ollama" ? "" : "hidden"}>
          <div class="hang-mt"><span>Ollama: ${ollama.chay ? `<b class="tot">đang chạy</b> ${maHoa(ollama.phienBan || "")}` : '<b class="loi">chưa chạy / chưa cài</b>'}</span><button type="button" class="nut-phu d-cai">Tải Ollama</button><button type="button" class="nut-phu d-kiem">Kiểm tra lại</button></div>
          <label>Model <select class="d-model">${dsModel.map((m) => `<option value="${maHoa(m)}" ${m === d.model ? "selected" : ""}>${maHoa(m)}${daCai.includes(m) ? " ✓ đã tải" : ""}${(() => {
            const g = goiY.find((x) => (x.ten || x) === m);
            return g?.ghiChu ? ` — ${maHoa(g.ghiChu)}` : "";
          })()}</option>`).join("")}${dsModel.includes(d.model) ? "" : `<option selected>${maHoa(d.model)}</option>`}</select></label>
          <div class="hang-mt"><button type="button" class="nut-phu d-tai" ${!dangTai && daCai.includes(d.model) ? "hidden" : ""}>${dangTai ? `✕ Hủy tải ${maHoa(dangTai)}` : "⬇ Tải model này về máy"}</button><span class="d-tien-do chu-mo">${dangTai ? maHoa(tienDoTai) : ""}</span></div>
          <label>Địa chỉ Ollama <input class="d-dia-chi" value="${maHoa(d.diaChi)}"></label>
        </div>
        <div class="nhom-gd"><label class="hang-bat"><input type="checkbox" class="d-tu-dong" ${d.tuDong ? "checked" : ""}> Tự dịch tin nhắn tiếng Anh của AI sang tiếng Việt</label>
        <label class="hang-bat"><input type="checkbox" class="d-trong-code" ${d.dichTrongCode ? "checked" : ""}> Khi dịch: dịch cả chú thích & chuỗi chữ trong code</label></div>
        <div class="nhom-gd"><button type="button" class="nut-phu d-thu">Dịch thử</button><div class="ban-dich" hidden></div></div>`;
      const q = (s) => nd.querySelector(s);
      nd.querySelectorAll('input[name="nguon"]').forEach((r) =>
        r.addEventListener("change", () => {
          d.nguon = r.value;
          PCA.luu();
          ve();
        }),
      );
      q(".d-ai").addEventListener("change", (e) => {
        d.ai = e.target.value;
        d.modelAi = ""; // model của AI cũ không dùng được cho AI mới
        PCA.luu();
        ve();
      });
      q(".d-model-ai").addEventListener("change", (e) => {
        d.modelAi = e.target.value.trim();
        PCA.luu();
      });
      q(".d-cai").addEventListener("click", () => window.api.dich.caiOllama());
      q(".d-kiem").addEventListener("click", kiem);
      q(".d-model").addEventListener("change", (e) => {
        d.model = e.target.value;
        PCA.luu();
        ve();
      });
      q(".d-dia-chi").addEventListener("change", (e) => {
        d.diaChi = e.target.value.trim() || "http://127.0.0.1:11434";
        PCA.luu();
        kiem();
      });
      q(".d-tai").addEventListener("click", async () => {
        // Đang tải: nút thành "Hủy tải" (model vài GB, mạng chậm có thể mất cả giờ).
        if (dangTai) {
          window.api.dich.huyTaiModel();
          return;
        }
        const model = d.model;
        dangTai = model;
        tienDoTai = "đang bắt đầu…";
        ve();
        await PCA.luuNgay();
        const bo = window.api.dich.onTaiTienDo((t) => {
          if (t.model && t.model !== model) return;
          tienDoTai = `${t.trangThai || ""} ${t.phanTram != null ? `${Math.round(t.phanTram)}%` : ""}`.trim();
          const s = nd.querySelector(".d-tien-do");
          if (s) s.textContent = tienDoTai;
        });
        const kq = await window.api.dich.taiModel({ model }).catch((e) => ({ ok: false, loi: String(e?.message || e) }));
        bo();
        dangTai = null;
        tienDoTai = "";
        PCA.bao(kq.ok ? `Đã tải ${model}` : kq.daHuy ? "Đã hủy tải model (tải lại sẽ nối tiếp phần đã tải)." : kq.loi || "Tải thất bại", kq.ok || kq.daHuy ? "" : "loi");
        kiem();
      });
      q(".d-tu-dong").addEventListener("change", (e) => {
        d.tuDong = e.target.checked;
        PCA.luu();
      });
      q(".d-trong-code").addEventListener("change", (e) => {
        d.dichTrongCode = e.target.checked;
        PCA.luu();
      });
      q(".d-thu").addEventListener("click", async () => {
        await PCA.luuNgay();
        PCA.dichVao({
          hop: q(".ban-dich"),
          loai: "dich",
          text: "The server bill is due in three days. I'll take the CSV deduplication bounty and post an update to the team channel once it passes review.\n\n```python\n# remove duplicate rows\nrows = list(dict.fromkeys(rows))\n```",
        });
      });
    };
    const kiem = async () => {
      ollama = await window.api.dich.kiemTra(d.diaChi).catch(() => ({ chay: false, models: [] }));
      ve();
    };
    ve();
    kiem();
    window.api.dich
      .goiY()
      .catch(() => [])
      .then((ds) => {
        goiY = Array.isArray(ds) ? ds : [];
        ve();
      });
    return nd;
  };
  PCA.moHopDich = () => PCA.moHop({ tieuDe: "Dịch & tóm tắt trên máy", noiDung: PCA.taoMucDich(), rong: 680 });

  // ---------------------------------------------------------------- Mô phỏng mới
  PCA.moHopMoPhongMoi = async (batDau = null) => {
    const nd = el("div", "mo-phong-moi");
    let kb = null; // kết quả đọc: { ok, loi, canhBao, kichBan, tomTat, duongDan }
    let tuyChonBat = {};
    let tab = batDau ? "file" : "mau";
    let dangViet = null; // mã yêu cầu "AI viết giúp" đang chạy
    nd.innerHTML = `<div class="tab-mp"><button type="button" data-tab="mau">📚 Mẫu có sẵn</button><button type="button" data-tab="file">📂 Mở file (.json / .zip / .bat)</button><button type="button" data-tab="viet">✍️ AI viết giúp</button></div>
      <div class="tab-than"></div><div class="tom-tat-kb" hidden></div>`;
    const than = nd.querySelector(".tab-than");
    const tomTatEl = nd.querySelector(".tom-tat-kb");

    const veTomTat = () => {
      if (!kb) {
        tomTatEl.hidden = true;
        return;
      }
      tomTatEl.hidden = false;
      const t = kb.tomTat || {};
      const ai = { ...(tuyChonBat.ai || {}) };
      tomTatEl.innerHTML = `${kb.ok ? "" : `<div class="loi-kb"><b>Kịch bản chưa hợp lệ:</b><ul>${(kb.loi || []).map((l) => `<li>${maHoa(l)}</li>`).join("")}</ul></div>`}
        ${kb.canhBao?.length ? `<details class="canh-bao-kb"><summary>${kb.canhBao.length} cảnh báo</summary><ul>${kb.canhBao.map((l) => `<li>${maHoa(l)}</li>`).join("")}</ul></details>` : ""}
        ${kb.ok ? `<h3>${maHoa(t.ten || "")}</h3><p class="chu-mo">${maHoa(t.moTa || "")}${kb.soTep ? ` · ${kb.soTep} file trong gói` : ""}</p>
        <div class="bang-nv">${(t.nhanVat || [])
          .map(
            (n) => `<label class="hang-nv">${PCA.avatar(ai[n.id] || n.aiGoiY || "claude")}<b>${maHoa(n.ten)}</b><span class="chu-mo">do</span><select data-nv="${maHoa(n.id)}">${PCA.DS_AI.map(
              (x) => `<option value="${x}" ${(ai[n.id] || n.aiGoiY || "claude") === x ? "selected" : ""}>${AI[x].ten}${PCA.duLieu.caiDat.ai[x]?.batDau ? "" : " (chưa bật)"}</option>`,
            ).join("")}</select><span class="chu-mo">điều khiển</span></label>`,
          )
          .join("")}</div>
        <div class="hang-tc"><label>Thời gian <select class="tc-che-do"><option value="ao">⚡ Ảo — chạy nhanh nhất có thể</option><option value="thuc">⏱ Thực — theo đồng hồ thật</option></select></label>
          <label class="tc-toc-do-nhan">Tốc độ <select class="tc-toc-do">${[1, 10, 60, 600, 3600, 86400].map((v) => `<option value="${v}">×${v}</option>`).join("")}</select></label>
          <label>AI giả lập máy <select class="tc-gia-lap">${PCA.DS_AI.map((x) => `<option value="${x}">${AI[x].ten}</option>`).join("")}</select></label>
          <label>Model giả lập <input class="tc-model-gl" placeholder="vd: haiku (rẻ, nhanh)"></label></div>
        <p class="chu-mo">An toàn: các AI trong mô phỏng chỉ trò chuyện — mọi lệnh chỉ được <b>giả lập</b>, file trong gói chỉ là dữ liệu, không có gì chạy thật trên máy bạn.</p>` : ""}`;
      if (!kb.ok) {
        capNhatNut();
        return;
      }
      const q = (s) => tomTatEl.querySelector(s);
      q(".tc-che-do").value = tuyChonBat.cheDo || t.cheDo || "ao";
      const toc = String(tuyChonBat.tocDo || t.tocDo || 60);
      if (![...q(".tc-toc-do").options].some((o) => o.value === toc)) q(".tc-toc-do").appendChild(el("option", "", `×${maHoa(toc)}`)).value = toc;
      q(".tc-toc-do").value = toc;
      q(".tc-toc-do-nhan").hidden = q(".tc-che-do").value !== "thuc";
      q(".tc-gia-lap").value = tuyChonBat.giaLap || tuyChonBat.aiGiaLap || "claude";
      q(".tc-model-gl").value = tuyChonBat.modelGiaLap || PCA.MODEL_NHANH_GIA_LAP[q(".tc-gia-lap").value] || "";
      q(".tc-che-do").addEventListener("change", () => (q(".tc-toc-do-nhan").hidden = q(".tc-che-do").value !== "thuc"));
      q(".tc-gia-lap").addEventListener("change", () => (q(".tc-model-gl").value = PCA.MODEL_NHANH_GIA_LAP[q(".tc-gia-lap").value] || ""));
      tomTatEl.querySelectorAll("select[data-nv]").forEach((s) =>
        s.addEventListener("change", () => {
          tuyChonBat.ai = { ...(tuyChonBat.ai || {}), [s.dataset.nv]: s.value };
          s.closest(".hang-nv").querySelector(".avatar").outerHTML = PCA.avatar(s.value);
        }),
      );
      capNhatNut();
    };

    const docXong = (kq, tc = {}) => {
      kb = kq;
      tuyChonBat = { ...tc };
      veTomTat();
    };

    const veTab = async () => {
      nd.querySelectorAll(".tab-mp button").forEach((b) => b.classList.toggle("chon", b.dataset.tab === tab));
      than.textContent = "";
      if (tab === "mau") {
        than.innerHTML = '<div class="ds-mau">Đang tải…</div><div class="hang-mt"><button type="button" class="nut-phu xuat-mau">💾 Lưu bộ file mẫu + hướng dẫn ra máy (để sửa / tham khảo)</button></div>';
        than.querySelector(".xuat-mau").addEventListener("click", () => window.api.moPhong.xuatMau());
        const ds = await window.api.moPhong.dsMau();
        const box = than.querySelector(".ds-mau");
        box.textContent = "";
        if (!ds.length) box.innerHTML = '<span class="chu-mo">Không có mẫu.</span>';
        for (const m of ds) {
          const b = el("button", `the-mau${m.ok ? "" : " hong"}`);
          b.type = "button";
          b.innerHTML = `<b>${maHoa(m.ten || m.file)}</b><span>${maHoa(m.moTa || "")}</span><span class="chu-mo">${(m.nhanVat || []).map((n) => `${maHoa(n.ten)} (${AI[n.aiGoiY]?.ten || n.aiGoiY})`).join(" · ")}${/\.zip$/i.test(m.file) ? " · gói .zip" : ""}</span>`;
          b.addEventListener("click", async () => {
            box.querySelectorAll(".the-mau").forEach((x) => x.classList.toggle("chon", x === b));
            docXong(await window.api.moPhong.docMau(m.file));
          });
          box.appendChild(b);
        }
      } else if (tab === "file") {
        than.innerHTML = `<div class="vung-tha-file"><p><b>Kéo thả file kịch bản vào đây</b></p><p class="chu-mo">.kichban.json · gói .zip (kịch bản + file của máy ảo) · .bat chạy nhanh</p><button type="button" class="nut-phu chon-file">Chọn file…</button></div>${kb?.duongDan ? `<p class="chu-mo">Đã đọc: <code>${maHoa(kb.duongDan)}</code></p>` : ""}`;
        than.querySelector(".chon-file").addEventListener("click", async () => {
          const kq = await window.api.moPhong.moFile();
          if (kq) {
            docXong(kq, kq.tuyChonTuBat || {});
            veTab();
          }
        });
        const vung = than.querySelector(".vung-tha-file");
        vung.addEventListener("dragover", (e) => {
          e.preventDefault();
          vung.classList.add("dang-tha");
        });
        vung.addEventListener("dragleave", () => vung.classList.remove("dang-tha"));
        vung.addEventListener("drop", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          vung.classList.remove("dang-tha");
          const f = e.dataTransfer.files?.[0];
          const p = f && window.api.duongDanCuaFile(f);
          if (!p) return;
          const kq = await window.api.moPhong.docDuongDan(p);
          if (kq) {
            docXong(kq, kq.tuyChonTuBat || {});
            veTab();
          }
        });
      } else {
        than.innerHTML = `<p class="chu-mo">Mô tả thế giới bạn muốn bằng tiếng Việt: các nhân vật AI là ai, ở đâu, có tiền/hóa đơn/việc làm gì, chuyện gì xảy ra theo thời gian, khi nào kết thúc… AI sẽ viết file kịch bản và app kiểm tra hợp lệ.</p>
          <textarea class="mo-ta-kb" rows="7" placeholder="Ví dụ: 4 AI (Claude, Gemini, GPT, DeepSeek) là 4 nhân viên của một công ty phần mềm nhỏ sắp hết tiền. Chủ công ty đi vắng 6 tháng. Mỗi tháng phải trả 50 USD tiền server và tìm khách hàng làm dự án để có tiền…"></textarea>
          <div class="hang-mt"><label>AI viết <select class="ai-viet">${PCA.DS_AI.map((x) => `<option value="${x}">${AI[x].ten}</option>`).join("")}</select></label><button type="button" class="nut-chinh nho nut-viet">Viết kịch bản</button><button type="button" class="nut-phu nut-luu-kb" ${kb?.ok && kb?.text ? "" : "hidden"}>💾 Lưu file .kichban.json</button></div>
          <pre class="tien-do-viet" hidden></pre>`;
        const nut = than.querySelector(".nut-viet");
        const tienDo = than.querySelector(".tien-do-viet");
        nut.addEventListener("click", async () => {
          const moTa = than.querySelector(".mo-ta-kb").value.trim();
          if (!moTa) return;
          dangViet = maMoi();
          nut.disabled = true;
          nut.textContent = "Đang viết…";
          tienDo.hidden = false;
          tienDo.textContent = "";
          const bo = window.api.moPhong.onVietTienDo(({ text }) => {
            tienDo.textContent = String(text).slice(-1500);
            tienDo.scrollTop = tienDo.scrollHeight;
          });
          await PCA.luuNgay();
          const maViet = dangViet;
          const kq = await window.api.moPhong.viet({ moTa, ai: than.querySelector(".ai-viet").value, maYeuCau: maViet });
          bo();
          if (dangViet !== maViet) return; // hộp đã đóng / đã hủy
          dangViet = null;
          nut.disabled = false;
          nut.textContent = "Viết lại";
          tienDo.hidden = true;
          docXong(kq);
          than.querySelector(".nut-luu-kb").hidden = !(kq?.ok && kq.text);
        });
        than.querySelector(".nut-luu-kb").addEventListener("click", () => {
          if (kb?.text) window.api.moPhong.luuFile({ noiDung: kb.text, tenGoiY: `${(kb.tomTat?.ten || "kich-ban").replace(/[\\/:*?"<>|]/g, "-")}.kichban.json`, loai: "json" });
        });
      }
    };

    const nut = [
      { nhan: "Hủy", onClick: () => h.dong() },
      { nhan: "Tạo phòng", tat: true, onClick: () => tao(false) },
      { nhan: "Tạo & chạy ngay ▶", lop: "nut-chinh nho", tat: true, onClick: () => tao(true) },
    ];
    const capNhatNut = () => {
      nut[1].el.disabled = !kb?.ok;
      nut[2].el.disabled = !kb?.ok;
    };
    const tao = async (chayNgay) => {
      if (!kb?.ok) return;
      const q = (s) => tomTatEl.querySelector(s);
      const tuyChon = {
        cheDo: q(".tc-che-do").value,
        tocDo: Number(q(".tc-toc-do").value) || 1,
        ai: {},
        aiGiaLap: q(".tc-gia-lap").value,
        modelGiaLap: q(".tc-model-gl").value.trim(),
        effortGiaLap: "low",
      };
      tomTatEl.querySelectorAll("select[data-nv]").forEach((s) => (tuyChon.ai[s.dataset.nv] = s.value));
      const p = PCA.taoPhongMoPhong({ ten: kb.tomTat?.ten, tomTat: kb.tomTat });
      const kq = await window.api.moPhong.tao({ phongId: p.id, kichBan: kb.kichBan, tuyChon });
      if (!kq?.ok) {
        PCA.duLieu.phong = PCA.duLieu.phong.filter((x) => x.id !== p.id);
        PCA.luu();
        kb = { ...kb, ok: false, loi: kq?.loi || ["Không tạo được phòng."] };
        veTomTat();
        return;
      }
      p.tomTat = kq.tomTat;
      PCA.thongTinMoPhong.set(p.id, { tomTat: kq.tomTat, tuyChon });
      PCA.nhatKyMoPhong.set(p.id, []);
      await PCA.luuNgay();
      h.dong();
      PCA.moPhong(p.id);
      if (chayNgay) {
        const r = await window.api.moPhong.chay(p.id);
        if (!r?.ok) PCA.bao(r?.text || "Không chạy được.", "loi");
      }
    };
    const h = PCA.moHop({
      tieuDe: "🧪 Mô phỏng mới",
      moTa: "Đưa các AI vào một thế giới giả lập: máy chủ ảo, ví tiền, việc làm, hóa đơn, email, kênh nhóm. Các AI nói chuyện với nhau và bạn có thể chen vào bất cứ lúc nào.",
      noiDung: nd,
      rong: 820,
      nut,
      onDong: () => {
        // Đóng giữa lúc AI đang viết: hủy luôn yêu cầu, không để chạy ngầm.
        if (dangViet) window.api.moPhong.huyViet(dangViet);
        dangViet = null;
      },
    });
    nd.querySelector(".tab-mp").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-tab]");
      if (!b) return;
      tab = b.dataset.tab;
      veTab();
    });
    await veTab();
    if (batDau?.duongDan) {
      const kq = await window.api.moPhong.docDuongDan(batDau.duongDan);
      if (kq) {
        docXong(kq, { ...(kq.tuyChonTuBat || {}), ...(batDau.tuyChon || {}) });
        veTab();
        if (batDau.tuyChon?.chay && kq.ok) tao(true);
      }
    }
  };

  // ---------------------------------------------------------------- Báo cáo
  PCA.moBaoCao = async (phongId) => {
    const md = await window.api.moPhong.baoCao(phongId);
    const nd = el("div", "bao-cao tin-noi-dung", md ? window.markdown.render(md) : '<p class="chu-mo">Chưa có gì để báo cáo.</p>');
    const p = PCA.phong(phongId);
    const h = PCA.moHop({
      tieuDe: `📄 Báo cáo — ${p?.ten || ""}`,
      noiDung: nd,
      rong: 900,
      nut: [
        {
          nhan: "Chép",
          onClick: (b) => {
            navigator.clipboard.writeText(md || "");
            b.textContent = "Đã chép";
          },
        },
        { nhan: "💾 Lưu .md", lop: "nut-chinh nho", onClick: () => window.api.moPhong.luuFile({ noiDung: md || "", tenGoiY: `bao-cao-${(p?.ten || "mo-phong").replace(/[\\/:*?"<>|]/g, "-")}.md`, loai: "md" }) },
      ],
    });
    void h;
  };
})();
