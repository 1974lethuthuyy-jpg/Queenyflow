// Trang Cài đặt hợp nhất (kiểu Claude): một tấm, điều hướng bên trái, MỌI mục xếp chồng trong một cột cuộn. Vì mọi mục
// cùng có mặt, các lối vào cũ (Kết nối AI, Giao diện, Dịch) chỉ còn là "mở Cài đặt và cuộn tới mục đó".
// Mục của mô-đun tính năng (Agents, Trình duyệt, Nhạc) tự đăng ký vào PCA.mucCaiDatThem.
(function () {
  const PCA = window.PCA;
  const { el, maHoa } = PCA;

  const MO_TA_KET_NOI = () =>
    `App dùng công cụ chính chủ của từng hãng, đăng nhập bằng <b>tài khoản gói tháng</b> — không cần API key. Bấm <b>Cài đặt</b> → <b>Đăng nhập</b> → <b>Thử kết nối</b>; ${
      window.api.nenTang === "win32" ? "cài xong không cần mở lại app — app tự tìm công cụ ở chỗ bộ cài đặt nó." : "cài xong nếu vẫn chưa thấy, hãy tắt hẳn app rồi mở lại."
    }`;
  const MO_TA_DICH =
    "Dịch lời tiếng Anh, tóm tắt tin nhắn và giải thích code sang tiếng Việt. <b>Không bắt buộc Ollama</b>: chọn Ollama nếu muốn chạy miễn phí trên máy bạn, hoặc chọn một AI trong app (không cài gì thêm). Nút <b>Dịch</b> / <b>Tóm tắt</b> nằm dưới mỗi tin, nút <b>Giải thích</b> nằm trên mỗi khối code.";

  // ---------------------------------------------------------------- các mục của app
  const PHIM_TAT = [
    ["Ctrl+N", "Chat nhóm mới"],
    ["Ctrl+,", "Mở Cài đặt"],
    ["Ctrl+B", "Ẩn / hiện thanh bên"],
    ["Ctrl+\\", "Chia đôi khung đang chọn"],
    ["Ctrl+W", "Đóng khung đang chọn"],
    ["Enter", "Gửi (AI đang trả lời: nhắn dồn)"],
    ["Ctrl+Enter", "Gửi ngay (dừng câu đang trả lời)"],
    ["Shift+Enter", "Xuống dòng"],
    ["Esc", "Đóng hộp thoại / popover"],
  ];
  function taoMucChungDayDu() {
    const goc = el("div", "cd-chung");
    goc.appendChild(PCA.taoMucChung());
    const bang = el(
      "div",
      "cd-phim-tat",
      `<h3>Phím tắt</h3><div class="bang-phim">${PHIM_TAT.map(([k, t]) => `<div class="dong-phim"><span>${maHoa(t)}</span><span>${k
        .split("+")
        .map((x) => `<kbd>${maHoa(x)}</kbd>`)
        .join("+")}</span></div>`).join("")}</div>`,
    );
    goc.appendChild(bang);
    return goc;
  }

  function taoMucHanMuc() {
    const goc = el("div", "cd-han-muc");
    const ve = () => {
      goc.textContent = "";
      const ds = PCA.aiDangBat();
      if (!ds.length) {
        goc.appendChild(el("p", "chu-mo", "Chưa bật AI nào."));
        return;
      }
      for (const id of ds) goc.appendChild(PCA.taoChiTietHanMuc(id, "muc-han-muc"));
    };
    ve();
    return goc;
  }

  function taoMucGioiThieu() {
    const goc = el(
      "div",
      "cd-gioi-thieu",
      `<div class="gt-dau"><span class="gt-logo" aria-hidden="true"></span><div><div class="gt-ten">Xóm Trọ AI</div><div class="gt-ban chu-mo">Phiên bản …</div></div></div>
      <p>Chat nhóm với Claude, Gemini và GPT qua công cụ chính chủ của từng hãng, đăng nhập bằng tài khoản gói tháng của bạn.</p>
      <p class="chu-mo">Không liên kết với Anthropic, Google hay OpenAI. Claude, Gemini, GPT là tên sản phẩm của các hãng tương ứng.</p>
      <h3>Mã nguồn mở dùng trong app</h3>
      <ul class="gt-cong">
        <li><b>Source Serif 4</b> — phông chữ tin AI · SIL Open Font License 1.1</li>
        <li><b>Lucide</b> — bộ biểu tượng · giấy phép ISC</li>
        <li><b>fflate</b> — đọc/ghi file nén của Mô phỏng · giấy phép MIT</li>
        <li><b>Electron</b> · giấy phép MIT</li>
      </ul>`,
    );
    window.api
      .thongTinApp?.()
      .then((tt) => {
        if (tt?.phienBan) goc.querySelector(".gt-ban").textContent = `Phiên bản ${tt.phienBan}${tt.electron ? ` · Electron ${tt.electron}` : ""}`;
      })
      .catch(() => {});
    return goc;
  }

  function dsMuc(tuyChon) {
    const ds = [
      { id: "chung", ten: "Chung", icon: "settings", thuTu: 10, tao: taoMucChungDayDu },
      { id: "giao-dien", ten: "Giao diện", icon: "palette", thuTu: 20, tao: () => PCA.taoMucGiaoDien() },
      { id: "ket-noi", ten: "Kết nối AI", icon: "plug", thuTu: 30, moTa: MO_TA_KET_NOI(), tao: (o) => PCA.taoMucKetNoi(tuyChon.tapTrung, o) },
      ...PCA.mucCaiDatThem.filter((m) => m && m.id && typeof m.tao === "function"),
      { id: "dich", ten: "Dịch & tóm tắt", icon: "languages", thuTu: 80, moTa: MO_TA_DICH, tao: () => PCA.taoMucDich() },
      { id: "han-muc", ten: "Hạn mức", icon: "clock", thuTu: 90, tao: taoMucHanMuc },
      { id: "ung-dung", ten: "Ứng dụng", icon: "app-window", thuTu: 100, tao: () => PCA.taoKhoiChayNgam() },
      { id: "gioi-thieu", ten: "Giới thiệu", icon: "info", thuTu: 110, tao: taoMucGioiThieu },
    ];
    const daCo = new Set();
    return ds.filter((m) => !daCo.has(m.id) && daCo.add(m.id)).sort((a, b) => (a.thuTu ?? 999) - (b.thuTu ?? 999));
  }

  // ---------------------------------------------------------------- tấm Cài đặt
  let dangMo = null; // { hop, than, cuonToi(muc, tapTrung) }

  PCA.moCaiDat = (muc = "chung", { tapTrung } = {}) => {
    if (dangMo?.hop.isConnected) {
      dangMo.cuonToi(muc, tapTrung);
      return dangMo;
    }
    const ds = dsMuc({ tapTrung });
    const noiDung = el("div", "cd-noi-dung");
    const ben = el("nav", "cd-ben");
    ben.setAttribute("aria-label", "Mục cài đặt");
    const theMuc = new Map();
    for (const m of ds) {
      const nut = el("button", "cd-nut", `${PCA.icon(m.icon || "settings", 17)}<span>${maHoa(m.ten)}</span>`);
      nut.type = "button";
      nut.dataset.muc = m.id;
      ben.appendChild(nut);
      const sec = el("section", "muc-cai-dat", `<h2 class="cd-tieu-de">${maHoa(m.ten)}</h2>${m.moTa ? `<p class="cd-mo-ta">${m.moTa}</p>` : ""}`);
      sec.id = `cd-${m.id}`;
      sec.dataset.muc = m.id;
      const veMuc = () => {
        for (const c of [...sec.children]) if (!c.matches(".cd-tieu-de, .cd-mo-ta")) c.remove();
        try {
          sec.appendChild(m.tao({ veLai: veMuc }));
        } catch (e) {
          console.error(e);
          sec.appendChild(el("p", "loi", `Không dựng được mục này: ${maHoa(e?.message || String(e))}`));
        }
      };
      veMuc();
      noiDung.appendChild(sec);
      theMuc.set(m.id, { nut, sec });
    }
    const chon = (id) => {
      for (const [k, v] of theMuc) v.nut.classList.toggle("chon", k === id);
    };
    const h = PCA.moHop({
      tieuDe: "Cài đặt",
      lop: "hop-cai-dat",
      rong: 1040,
      noiDung,
      ben,
      oDauTien: theMuc.get(muc)?.nut || ben.firstElementChild,
      onDong: () => {
        dangMo = null;
      },
    });
    const than = h.than;
    // Cuộn ngay (không mượt) để phần tử của mục có mặt trong khung nhìn tức thì.
    const cuonToi = (id, tt) => {
      const m = theMuc.get(id) || theMuc.get("chung");
      if (!m) return;
      // Vị trí của mục TRONG phần cuộn (offsetTop tính theo phần tử định vị gần nhất — ở đây là lớp phủ — nên lố).
      than.scrollTop = Math.max(0, m.sec.getBoundingClientRect().top - than.getBoundingClientRect().top + than.scrollTop - 4);
      chon(m.sec.dataset.muc);
      if (id === "ket-noi" && tt) {
        for (const t of m.sec.querySelectorAll(".the-ai.tap-trung")) t.classList.remove("tap-trung");
        const the = [...m.sec.querySelectorAll(".the-ai")][PCA.DS_AI.indexOf(tt)];
        if (the) {
          the.classList.add("tap-trung");
          the.scrollIntoView({ block: "center" });
        }
      }
    };
    ben.addEventListener("click", (e) => {
      const nut = e.target.closest(".cd-nut");
      if (!nut) return;
      const m = theMuc.get(nut.dataset.muc);
      if (!m) return;
      m.sec.scrollIntoView({ block: "start", behavior: PCA.cuaSo?.an ? "auto" : "smooth" });
      chon(nut.dataset.muc);
    });
    // Tô mục đang xem ở thanh điều hướng: mục cuối cùng có đầu đã cuộn tới (gần) mép trên phần cuộn. Tính ngay trong
    // sự kiện cuộn (vài mục, rẻ) — không dùng requestAnimationFrame.
    const tinhMucDangXem = () => {
      const tren = than.getBoundingClientRect().top;
      let dangXem = null;
      for (const [k, v] of theMuc) if (v.sec.getBoundingClientRect().top - tren <= 56) dangXem = k;
      chon(dangXem || theMuc.keys().next().value);
    };
    than.addEventListener("scroll", tinhMucDangXem, { passive: true });
    dangMo = { hop: h.hop, than, cuonToi, dong: h.dong };
    cuonToi(muc, tapTrung);
    return dangMo;
  };

  // Lối vào cũ: giữ tên hàm để mọi chỗ gọi (nút thanh bên, popover model, mở app lần đầu, bộ thử) vẫn chạy.
  PCA.moHopKetNoi = (tapTrung) => PCA.moCaiDat("ket-noi", { tapTrung });
  PCA.moHopGiaoDien = () => PCA.moCaiDat("giao-dien");
  PCA.moHopDich = () => PCA.moCaiDat("dich");
})();
