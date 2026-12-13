// Vòng hạn mức kiểu Claude cho các AI (Claude, Gemini, GPT, DeepSeek): vòng ngoài = giới hạn 5 giờ, vòng trong = hạn mức tuần.
(function () {
  const PCA = window.PCA;
  const { AI, el, maHoa } = PCA;

  PCA.hanMuc = {}; // id -> { ok, cuaSo:[{khoa,nhan,phanTram,datLaiLuc}], goi, nguon, capNhatLuc, loi, trangThai }
  const daBao = new Set();

  PCA.mucDo = (p) => (p === null || p === undefined ? "chua-ro" : p >= 95 ? "nguy" : p >= 80 ? "cao" : p >= 60 ? "vua" : "tot");

  // Vòng ngoài: cửa sổ 5 giờ; vòng trong: hạn mức tuần chung (không có thì cửa sổ cao nhất còn lại).
  function haiCuaSo(d) {
    const ds = (d?.cuaSo || []).filter((c) => c.phanTram !== null && c.phanTram !== undefined);
    const ngoai = ds.find((c) => c.khoa === "5h") || ds.find((c) => /^5h/.test(c.khoa)) || null;
    const conLai = ds.filter((c) => c !== ngoai);
    const trong = conLai.find((c) => c.khoa === "tuan") || conLai.find((c) => /^tuan/.test(c.khoa)) || conLai.sort((a, b) => b.phanTram - a.phanTram)[0] || null;
    return { ngoai, trong };
  }

  PCA.phanTramCaoNhat = (id) => {
    const ds = (PCA.hanMuc[id]?.cuaSo || []).map((c) => c.phanTram).filter((x) => typeof x === "number");
    return ds.length ? Math.max(...ds) : null;
  };

  PCA.svgVong = (id, co = 40, chu = true) => {
    const { ngoai, trong } = haiCuaSo(PCA.hanMuc[id]);
    const cung = (r, c, w) => {
      const nen = `<circle class="nen-vong" cx="20" cy="20" r="${r}" stroke-width="${w}"></circle>`;
      if (!c) return nen;
      const dai = ((2 * Math.PI * r * Math.min(100, Math.max(0, c.phanTram))) / 100).toFixed(2);
      return `${nen}<circle class="cung-vong muc-${PCA.mucDo(c.phanTram)}" cx="20" cy="20" r="${r}" stroke-width="${w}" stroke-dasharray="${dai} 999" transform="rotate(-90 20 20)"></circle>`;
    };
    return `<svg class="svg-vong" viewBox="0 0 40 40" width="${co}" height="${co}" aria-hidden="true">${cung(17, ngoai, 4.2)}${cung(10.5, trong, 3.6)}${
      chu ? `<text x="20" y="20.5" text-anchor="middle" dominant-baseline="middle" class="chu-vong vong-${id}${AI[id].chu.length > 1 ? " hai-chu" : ""}">${AI[id].chu}</text>` : ""
    }</svg>`;
  };

  const thoiGianCon = (ms) => {
    if (!ms) return "";
    let s = Math.max(0, Math.round((ms - Date.now()) / 1000));
    const ngay = Math.floor(s / 86400);
    s -= ngay * 86400;
    const gio = Math.floor(s / 3600);
    const phut = Math.floor((s % 3600) / 60);
    if (ngay) return `${ngay} ngày ${gio} giờ`;
    if (gio) return `${gio} giờ ${phut} phút`;
    return `${phut} phút`;
  };
  const luc = (ms) => (ms ? new Date(ms).toLocaleString("vi-VN", { weekday: "short", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "");
  PCA.thoiGianCon = thoiGianCon;

  PCA.moTaHanMuc = (id) => {
    const d = PCA.hanMuc[id];
    if (!d?.cuaSo?.length) return d?.loi ? `${AI[id].ten}: ${d.loi}` : `${AI[id].ten}: chưa có số liệu hạn mức`;
    return `${AI[id].ten} — ${d.cuaSo
      .filter((c) => c.phanTram !== null)
      .map((c) => `${c.nhan}: ${Math.round(c.phanTram)}%${c.datLaiLuc ? ` (reset sau ${thoiGianCon(c.datLaiLuc)})` : ""}`)
      .join(" · ")}`;
  };

  PCA.veVongHanMuc = () => {
    const hop = document.getElementById("vong-han-muc");
    if (!hop) return;
    hop.textContent = "";
    for (const id of PCA.DS_AI) {
      if (!PCA.duLieu.caiDat.ai[id]?.batDau) continue;
      const p = PCA.phanTramCaoNhat(id);
      const b = el("button", `nut-vong muc-${PCA.mucDo(p)}`, `${PCA.svgVong(id, 40)}<span class="so-vong">${p === null ? "–" : `${Math.round(p)}%`}</span>`);
      b.type = "button";
      b.title = PCA.moTaHanMuc(id);
      b.setAttribute("aria-label", `Hạn mức ${AI[id]?.ten || id}: ${p === null ? "chưa có số liệu" : `${Math.round(p)}%`}`);
      b.addEventListener("click", () => PCA.moChiTietHanMuc(b, id));
      hop.appendChild(b);
    }
    hop.hidden = !hop.children.length;
    for (const v of PCA.khung.values()) v.capNhat?.("dau");
  };

  // Chi tiết hạn mức của một AI: dùng trong popover (vòng ở thanh bên) và trong Cài đặt → Hạn mức (lớp gốc khác nhau
  // để bộ chọn '.pop-han-muc …' không trùng). Chỉ hiện số liệu đã có; làm mới khi bấm.
  PCA.taoChiTietHanMuc = (id, lop = "pop-han-muc") => {
    const hop = el("div", lop);
    const ve = (dangTai = false) => {
      const d = PCA.hanMuc[id] || {};
      const ds = (d.cuaSo || []).filter((c) => c.phanTram !== null && c.phanTram !== undefined);
      hop.innerHTML = `<div class="pop-dau">${PCA.svgVong(id, 46)}<div><b>${AI[id].ten}</b>${d.goi ? ` <span class="nhan-goi">${maHoa(String(d.goi).toUpperCase())}</span>` : ""}<br><small>${maHoa(d.nguon || "Hạn mức gói tháng")}</small></div></div>
        ${
          ds.length
            ? ds
                .map(
                  (c) => `<div class="hm-dong"><div class="hm-tren"><span>${maHoa(c.nhan || c.khoa)}</span><b class="muc-${PCA.mucDo(c.phanTram)}">${Math.round(c.phanTram)}%</b></div>
                  <div class="hm-thanh"><i class="muc-${PCA.mucDo(c.phanTram)}" style="width:${Math.min(100, c.phanTram)}%"></i></div>
                  ${c.datLaiLuc ? `<div class="hm-reset">Reset sau ${thoiGianCon(c.datLaiLuc)} · ${luc(c.datLaiLuc)}</div>` : ""}</div>`,
                )
                .join("")
            : `<p class="chu-mo">${maHoa(d.loi || "Chưa có số liệu. Bấm Làm mới (cần đã cài và đăng nhập công cụ).")}</p>`
        }
        ${d.tinDungThem ? `<p class="chu-mo">Tín dụng thêm: ${maHoa(String(d.tinDungThem.daDung ?? "?"))}/${maHoa(String(d.tinDungThem.gioiHan ?? "?"))} ${maHoa(d.tinDungThem.tienTe || "")}</p>` : ""}
        ${d.loi && ds.length ? `<p class="hm-loi">Lần làm mới cuối lỗi: ${maHoa(d.loi)}</p>` : ""}
        <div class="hang-nut-pop"><button type="button" class="nut-phu hm-lam-moi" ${dangTai ? "disabled" : ""}>${dangTai ? "Đang đọc…" : "↻ Làm mới"}</button><span class="chu-mo">${d.capNhatLuc ? `cập nhật ${new Date(d.capNhatLuc).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}` : ""}</span></div>
        <p class="pm-ghi">Đọc trực tiếp từ công cụ chính chủ (không tốn lượt). Vòng ngoài: 5 giờ · vòng trong: tuần.</p>`;
      hop.querySelector(".hm-lam-moi").addEventListener("click", async () => {
        ve(true);
        await window.api.hanMuc.lamMoi(id);
        ve();
      });
    };
    ve();
    return hop;
  };
  PCA.moChiTietHanMuc = (neo, id) => PCA.moPopover(neo, PCA.taoChiTietHanMuc(id), { rong: 320 });

  // Cảnh báo một lần mỗi ngưỡng (80%, 95%) cho mỗi chu kỳ reset.
  function kiemTraCanhBao(id) {
    const d = PCA.hanMuc[id];
    for (const c of d?.cuaSo || []) {
      if (typeof c.phanTram !== "number") continue;
      const nguong = c.phanTram >= 95 ? 95 : c.phanTram >= 80 ? 80 : 0;
      if (!nguong) continue;
      const khoa = `${id}:${c.khoa}:${nguong}:${c.datLaiLuc || ""}`;
      if (daBao.has(khoa)) continue;
      daBao.add(khoa);
      const text = `${AI[id].ten} đã dùng ${Math.round(c.phanTram)}% ${String(c.nhan || c.khoa).toLowerCase()}${c.datLaiLuc ? ` — reset sau ${thoiGianCon(c.datLaiLuc)}` : ""}.`;
      PCA.bao(text, nguong >= 95 ? "loi" : "");
      // Người dùng không xem app (ẩn ở khay, thu nhỏ, đang ở cửa sổ khác): báo bằng thông báo của hệ điều hành.
      if (PCA.khongXemApp() && "Notification" in window) {
        try {
          const n = new Notification("Ultraconnector — hạn mức", { body: text, silent: false });
          n.onclick = () => window.api.chayNgam?.hienCuaSo();
        } catch {
          // không có quyền thông báo
        }
      }
    }
    if (d?.trangThai === "rejected") {
      const khoa = `${id}:rejected:${Math.floor(Date.now() / 3_600_000)}`;
      if (!daBao.has(khoa)) {
        daBao.add(khoa);
        PCA.bao(`${AI[id].ten} đã chạm giới hạn — chờ reset rồi thử lại.`, "loi");
      }
    }
  }

  // Trước khi gửi: hỏi lại nếu AI sắp/đã hết hạn mức.
  PCA.xacNhanHanMuc = (ids) => {
    for (const id of ids) {
      // Chạy bằng API key: hạn mức gói tháng không quyết định lượt này. Tự động: chỉ khi lượt này thật sự thử API trước
      // (có key dùng được, API không đang tạm ngưng) — không thì lượt chạy thẳng bằng gói tháng, vẫn phải hỏi.
      const cd = PCA.duLieu.caiDat.ai[id] || {};
      const ncc = PCA.engine?.[cd.engine]?.ncc;
      const thuApi = cd.ketNoi === "tu-dong" && !!PCA.coKhoa?.[ncc] && !((PCA.tamNgungApi?.[ncc] || 0) > Date.now());
      if (PCA.engine?.[cd.engine]?.chiApi || cd.ketNoi === "api" || thuApi) continue;
      const d = PCA.hanMuc[id];
      const cao = (d?.cuaSo || []).filter((c) => typeof c.phanTram === "number" && c.phanTram >= 97);
      if (d?.trangThai === "rejected" || cao.length) {
        const c = cao.sort((a, b) => b.phanTram - a.phanTram)[0];
        const ly = c ? `đã dùng ${Math.round(c.phanTram)}% ${String(c.nhan || "").toLowerCase()}${c.datLaiLuc ? ` (reset sau ${thoiGianCon(c.datLaiLuc)})` : ""}` : "đang bị giới hạn";
        if (!confirm(`${AI[id].ten} ${ly}. Vẫn gửi?`)) return false;
      }
    }
    return true;
  };

  PCA.ganHanMuc = async () => {
    try {
      PCA.hanMuc = (await window.api.hanMuc.doc()) || {};
    } catch {
      PCA.hanMuc = {};
    }
    PCA.veVongHanMuc();
    window.api.hanMuc.onCapNhat(({ id, duLieu }) => {
      PCA.hanMuc[id] = duLieu;
      PCA.veVongHanMuc();
      kiemTraCanhBao(id);
    });
    // Đếm ngược "reset sau …" trong tooltip/vòng cập nhật mỗi phút.
    setInterval(() => PCA.veVongHanMuc(), 60_000);
  };
})();
