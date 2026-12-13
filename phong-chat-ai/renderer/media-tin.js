// Ảnh / video / âm thanh trong khung chat (giao diện).
//  - Tin của AI: cú pháp ![chú thích](C:\đường\dẫn\anh.png) (markdown.js đổi thành chỗ chờ .media-cho) và đường dẫn
//    tuyệt đối tới file media nằm trần trong chữ (hiện thành dải media cuối tin). Chỉ file CÓ THẬT trên máy mới hiện.
//  - Tin của người dùng: tệp đính kèm (t.tep = [{ duong, loai, ten }]).
// Không đọc file trực tiếp: xin vé ở tiến trình chính (window.api.tep.dangKy) rồi hiện bằng xta-tep://tep/<vé>.
// Bấm ảnh: xem lớn. Chuột phải ảnh / video: menu của hệ điều hành (Hiện trong thư mục, Mở, Sao chép…).
(function () {
  const DUOI = "png|jpe?g|jfif|gif|webp|bmp|avif|svg|ico|mp4|m4v|webm|mov|ogv|mkv|mp3|wav|ogg|oga|m4a|aac|flac|opus";
  const DUOI_RE = new RegExp(`\\.(?:${DUOI})$`, "i");
  const TOI_DA = 12; // số media hiện trong một tin
  // Ký tự kết thúc một đường dẫn trần: khoảng trắng / dấu câu theo sau, hoặc hết dòng.
  const SAU = "(?=$|[\\s\"'`)\\]>,;!?]|[.:](?:\\s|$))";
  const RE_WIN = new RegExp(`(?:^|[^\\w\\\\/])([A-Za-z]:[\\\\/](?:[^\\\\/:*?"<>|\\r\\n]+[\\\\/])*[^\\\\/:*?"<>|\\r\\n]+?\\.(?:${DUOI}))${SAU}`, "gim");
  const RE_POSIX = new RegExp(`(?:^|[\\s"'\`(\\[<])(\\/(?:[^\\s"'\`<>|]+\\/)*[^\\s"'\`<>|/]+?\\.(?:${DUOI}))${SAU}`, "gim");
  // POSIX có dấu cách trong tên ("/Users/an/Ảnh chụp/a b.png"): ứng viên dài hơn, file không có thật thì không hiện.
  const RE_POSIX_CACH = new RegExp(`(?:^|[\\s"'\`(\\[<])(\\/(?:[^\\n"'\`<>|/]+?\\/)*[^\\n"'\`<>|/]+?\\.(?:${DUOI}))${SAU}`, "gim");
  const RE_FILE = new RegExp(`(file:\\/\\/\\/[^\\s"'\`<>)]+?\\.(?:${DUOI}))${SAU}`, "gim");
  const RE_MD = /!\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\n]+?)\s*\)/g;

  // Đích của ![…](đích) là file trên máy (không phải http…): đường dẫn tuyệt đối / file:///.
  const laDuongTrenMay = (s) => /^(?:[A-Za-z]:[\\/]|\/(?!\/)|file:\/\/\/)/.test(String(s).trim().replace(/^<|>$/g, ""));

  // → [{ duong, alt, nguon: "md" | "tran" }] — bỏ trùng, tối đa TOI_DA. Không đọc trong khối ``` và `code` ngắn chỉ
  // khi đó là cả đường dẫn (AI hay viết `C:\…\a.png`): vẫn nhận.
  function timDuongMedia(text) {
    const s = String(text ?? "");
    const ra = [];
    const daCo = new Set();
    const them = (duong, alt, nguon) => {
      const d = String(duong).trim().replace(/^<|>$/g, "");
      const khoa = d.toLowerCase();
      if (!d || daCo.has(khoa) || ra.length >= TOI_DA) return;
      daCo.add(khoa);
      ra.push({ duong: d, alt: alt || "", nguon });
    };
    // Khối code ``` … ```: bỏ (lệnh, mã nguồn có thể nhắc đường dẫn mà không phải để xem).
    const ngoaiCode = s.replace(/```[\s\S]*?(```|$)/g, (m) => " ".repeat(m.length));
    for (const m of ngoaiCode.matchAll(RE_MD)) if (laDuongTrenMay(m[2]) && DUOI_RE.test(m[2].replace(/>$/, "").trim())) them(m[2], m[1], "md");
    const conLai = ngoaiCode.replace(RE_MD, (m) => " ".repeat(m.length));
    for (const re of [RE_FILE, RE_WIN, RE_POSIX, RE_POSIX_CACH]) {
      re.lastIndex = 0;
      for (const m of conLai.matchAll(re)) them(m[1], "", "tran");
    }
    return ra;
  }

  // ---------------------------------------------------------------- phần DOM (chỉ trong app)
  if (typeof window !== "object" || !window.document) {
    if (typeof module === "object" && module?.exports) module.exports = { timDuongMedia, laDuongTrenMay };
    return;
  }
  const PCA = (window.PCA ??= {});
  const boNho = new Map(); // đường dẫn → Promise<info | null>
  const maHoa = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  // Xin vé cho các đường dẫn (gom một lần gọi). → Map đường dẫn → info ({ ve, url, loai, ten, duong } | { loi })
  async function giai(dsDuong) {
    const can = [...new Set(dsDuong)].filter((d) => !boNho.has(d));
    if (can.length && window.api?.tep?.dangKy) {
      const hua = window.api.tep.dangKy(can).catch(() => can.map(() => null));
      can.forEach((d, i) => boNho.set(d, hua.then((ds) => ds?.[i] || null)));
    }
    const ra = new Map();
    for (const d of dsDuong) ra.set(d, boNho.has(d) ? await boNho.get(d) : null);
    return ra;
  }
  // File vừa được AI ghi lại / người dùng xóa: lần vẽ sau hỏi lại.
  const quen = (duong) => boNho.delete(duong);

  function taoMedia(info, alt) {
    const fig = document.createElement("figure");
    fig.className = `media-tin media-${info.loai}`;
    fig.dataset.ve = info.ve;
    fig.dataset.ten = info.ten;
    fig.title = `${info.duong}\nChuột phải: Hiện trong thư mục, Mở, Sao chép…`;
    const chuThich = alt && alt !== info.ten ? `${alt} · ${info.ten}` : info.ten;
    if (info.loai === "anh") fig.innerHTML = `<img src="${maHoa(info.url)}" alt="${maHoa(alt || info.ten)}" loading="lazy" draggable="false"><figcaption>${maHoa(chuThich)}</figcaption>`;
    else if (info.loai === "video") fig.innerHTML = `<video src="${maHoa(info.url)}" controls preload="metadata" playsinline></video><figcaption>${maHoa(chuThich)}</figcaption>`;
    else fig.innerHTML = `<audio src="${maHoa(info.url)}" controls preload="metadata"></audio><figcaption>${maHoa(chuThich)}</figcaption>`;
    const m = fig.querySelector("img, video, audio");
    m.addEventListener("error", () => {
      quen(info.duong);
      fig.classList.add("media-loi");
      fig.querySelector("figcaption").textContent = `${info.ten} — không mở được file (đã xóa, đổi tên hoặc định dạng máy không đọc được)`;
    });
    return fig;
  }
  function taoThieu(duong, alt) {
    const ten = String(duong).split(/[\\/]/).pop();
    const o = document.createElement("span");
    o.className = "media-thieu";
    o.title = duong;
    o.textContent = `🖼 ${alt || ten} — không tìm thấy file`;
    return o;
  }
  function taoChip(duong, alt) {
    const o = document.createElement("span");
    o.className = "media-chip";
    o.title = duong;
    o.textContent = `🖼 ${alt || String(duong).split(/[\\/]/).pop()}`;
    return o;
  }

  // Gắn media vào phần nội dung của một tin (đã có HTML của markdown.js).
  //  text: chữ gốc của tin (tìm đường dẫn trần); tep: tệp đính kèm của người dùng; song: đang chạy chữ (chưa tải media,
  //  chỉ hiện tên — tránh tải lại ảnh mỗi lần vẽ lại).
  async function gan(noiDung, { text = "", tep = [], song = false } = {}) {
    if (!noiDung) return;
    const cho = [...noiDung.querySelectorAll(".media-cho")];
    const daTrongMd = new Set(cho.map((o) => o.dataset.duong.trim().replace(/^<|>$/g, "").toLowerCase()));
    const tran = timDuongMedia(text).filter((x) => x.nguon === "tran" && !daTrongMd.has(x.duong.toLowerCase()));
    const dinhKem = (Array.isArray(tep) ? tep : []).filter((x) => x && typeof x.duong === "string").slice(0, TOI_DA);
    if (!cho.length && !tran.length && !dinhKem.length) return;
    if (song) {
      for (const o of cho) o.replaceWith(taoChip(o.dataset.duong, o.dataset.alt));
      return;
    }
    const dsDuong = [...cho.map((o) => o.dataset.duong.trim().replace(/^<|>$/g, "")), ...tran.map((x) => x.duong), ...dinhKem.map((x) => x.duong)];
    const info = await giai(dsDuong);
    if (!noiDung.isConnected) return;
    // Đang ở cuối luồng tin khi vẽ: ảnh / video tải xong làm tin dài ra — kéo lại xuống cuối (trừ khi người dùng đã tự
    // cuộn lên trong lúc chờ).
    const luong = noiDung.closest(".luong-tin");
    const oDay = !!luong && luong.scrollHeight - luong.scrollTop - luong.clientHeight < 48;
    const viTri = luong?.scrollTop ?? 0;
    const giuDay = () => {
      if (oDay && luong.isConnected && luong.scrollTop >= viTri - 4) luong.scrollTop = luong.scrollHeight;
    };
    const ganTai = (fig) => {
      fig.querySelector("img, video, audio")?.addEventListener(fig.classList.contains("media-anh") ? "load" : "loadedmetadata", giuDay, { once: true });
      return fig;
    };
    for (const o of cho) {
      const d = o.dataset.duong.trim().replace(/^<|>$/g, "");
      const i = info.get(d);
      o.replaceWith(i?.ve ? ganTai(taoMedia(i, o.dataset.alt)) : taoThieu(d, o.dataset.alt));
    }
    // Đường dẫn trần: chỉ hiện file có thật (không báo "không thấy" — chữ có thể chỉ nhắc tới đường dẫn).
    const coTran = tran.map((x) => info.get(x.duong)).filter((i) => i?.ve);
    if (coTran.length) {
      const dai = document.createElement("div");
      dai.className = "media-dai";
      for (const i of coTran) dai.appendChild(ganTai(taoMedia(i)));
      noiDung.appendChild(dai);
    }
    if (dinhKem.length) {
      const dai = document.createElement("div");
      dai.className = "media-dai media-dinh-kem";
      for (const x of dinhKem) {
        const i = info.get(x.duong);
        dai.appendChild(i?.ve ? ganTai(taoMedia(i)) : taoThieu(x.duong, x.ten));
      }
      noiDung.prepend(dai);
    }
  }

  // ---------------------------------------------------------------- xem ảnh lớn + menu chuột phải
  let lopXem = null;
  function dongXem() {
    lopXem?.remove();
    lopXem = null;
  }
  function xemAnh(fig) {
    const img = fig.querySelector("img");
    if (!img) return;
    dongXem();
    lopXem = document.createElement("div");
    lopXem.className = "xem-media";
    lopXem.setAttribute("role", "dialog");
    lopXem.setAttribute("aria-label", `Xem ảnh ${fig.dataset.ten}`);
    lopXem.innerHTML = `<img src="${maHoa(img.src)}" alt="${maHoa(img.alt)}"><div class="xem-media-thanh"><span class="xem-media-ten">${maHoa(fig.dataset.ten)}</span><button type="button" data-hd="thu-muc">${maHoa(PCA.tenHienThuMuc || "Hiện trong thư mục")}</button><button type="button" data-hd="mo">Mở</button><button type="button" data-hd="dong" aria-label="Đóng">✕</button></div>`;
    const ve = fig.dataset.ve;
    lopXem.addEventListener("click", (e) => {
      const hd = e.target.closest("button")?.dataset.hd;
      if (hd === "thu-muc" || hd === "mo") window.api?.tep?.hanhDong?.({ ve, hd: hd === "mo" ? "mo" : "thu-muc" });
      if (hd === "dong" || e.target === lopXem) dongXem();
    });
    lopXem.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      window.api?.tep?.menu?.(ve);
    });
    document.body.appendChild(lopXem);
    lopXem.querySelector('[data-hd="dong"]').focus();
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && lopXem) {
      e.stopPropagation();
      dongXem();
    }
  }, true);
  document.addEventListener("click", (e) => {
    const fig = e.target.closest?.(".media-tin.media-anh");
    if (fig && e.target.tagName === "IMG" && !e.target.closest(".xem-media")) xemAnh(fig);
  });
  document.addEventListener("contextmenu", (e) => {
    const fig = e.target.closest?.(".media-tin, .khay-tep-muc");
    if (!fig?.dataset.ve) return;
    e.preventDefault();
    window.api?.tep?.menu?.(fig.dataset.ve);
  });

  // ---------------------------------------------------------------- tệp đính kèm của người dùng (ô soạn tin)
  // Theo phòng (đổi phòng / chia khung vẫn giữ): phongId → [info]. Ảnh / video / âm thanh hiện thành ô nhỏ trên ô soạn;
  // file khác (mã nguồn, PDF…) vẫn chèn đường dẫn vào ô soạn như trước để AI tự đọc.
  const TOI_DA_CHO = 10;
  const tepCho = new Map();
  const layTepCho = (phongId) => [...(tepCho.get(phongId) || [])];
  function xoaTepCho(phongId) {
    tepCho.delete(phongId);
    veMoiKhay(phongId);
  }
  function boTepCho(phongId, ve) {
    const ds = (tepCho.get(phongId) || []).filter((x) => x.ve !== ve);
    if (ds.length) tepCho.set(phongId, ds);
    else tepCho.delete(phongId);
    veMoiKhay(phongId);
  }
  function chenDuong(view, ds) {
    const o = view?.e?.["o-nhap"];
    if (!o || !ds.length) return;
    o.value = `${o.value}${o.value && !/\s$/.test(o.value) ? " " : ""}${ds.map((p) => `"${p}"`).join(" ")} `;
    o.dispatchEvent(new Event("input"));
    o.focus();
  }
  // infos: kết quả dangKy / chon / luuDan. → số tệp đã thêm. Không phải media → chèn đường dẫn.
  function themTep(view, infos) {
    const phongId = view?.phongId;
    if (!phongId) return 0;
    const ds = tepCho.get(phongId) || [];
    const khac = [];
    let them = 0;
    let bao = "";
    for (const i of infos || []) {
      if (i?.ve) {
        if (ds.some((x) => x.ve === i.ve)) continue;
        if (ds.length >= TOI_DA_CHO) {
          bao = `Mỗi tin gửi tối đa ${TOI_DA_CHO} ảnh / video.`;
          continue;
        }
        ds.push({ ve: i.ve, url: i.url, loai: i.loai, ten: i.ten, duong: i.duong });
        boNho.set(i.duong, Promise.resolve(i));
        them++;
      } else if (i?.loi === "khong-phai-media" && i.duong) khac.push(i.duong);
      else if (i?.loi) bao = i.loi.length > 20 ? i.loi : `Không gửi được ${i.ten || i.duong || "file"} (${i.loi === "khong-thay" ? "không thấy file" : i.loi === "qua-lon" ? "file quá lớn" : i.loi}).`;
    }
    if (ds.length) tepCho.set(phongId, ds);
    chenDuong(view, khac);
    veMoiKhay(phongId);
    if (bao) PCA.bao?.(bao, "loi");
    return them;
  }
  function veKhay(view) {
    const khay = view?.goc?.querySelector(".khay-tep");
    if (!khay) return;
    const ds = tepCho.get(view.phongId) || [];
    khay.hidden = !ds.length;
    khay.innerHTML = ds
      .map((x) => {
        const xem =
          x.loai === "anh"
            ? `<img src="${maHoa(x.url)}" alt="">`
            : x.loai === "video"
              ? `<video src="${maHoa(x.url)}#t=0.1" muted preload="metadata"></video><span class="khay-tep-loai">▶ video</span>`
              : `<span class="khay-tep-ten">🎵 ${maHoa(x.ten)}</span>`;
        return `<div class="khay-tep-muc" data-ve="${maHoa(x.ve)}" title="${maHoa(x.duong)}">${xem}<button type="button" class="khay-tep-bo" data-ve="${maHoa(x.ve)}" aria-label="Bỏ ${maHoa(x.ten)}">✕</button></div>`;
      })
      .join("");
  }
  function veMoiKhay(phongId) {
    for (const v of PCA.khung?.values?.() || []) if (v.phongId === phongId) veKhay(v);
  }
  const laMedia = (ten) => DUOI_RE.test(String(ten || ""));

  // Gắn vào một khung chat mới tạo: nút 📎, khay tệp, dán ảnh (Ctrl+V).
  function ganKhung(view) {
    const soan = view?.goc?.querySelector(".soan");
    const hang = view?.goc?.querySelector(".hang-nut");
    const o = view?.e?.["o-nhap"];
    if (!soan || !hang || !o || soan.querySelector(".khay-tep")) return;
    const khay = document.createElement("div");
    khay.className = "khay-tep";
    khay.hidden = true;
    khay.addEventListener("click", (e) => {
      const ve = e.target.closest(".khay-tep-bo")?.dataset.ve;
      if (ve) boTepCho(view.phongId, ve);
    });
    soan.insertBefore(khay, o);
    const nut = document.createElement("button");
    nut.type = "button";
    nut.className = "nut-dinh-kem";
    nut.title = "Gửi ảnh / video / file (hoặc kéo thả, dán ảnh bằng Ctrl+V)";
    nut.setAttribute("aria-label", "Đính kèm ảnh, video hoặc file");
    nut.innerHTML = PCA.icon ? PCA.icon("paperclip", 18) : "📎";
    nut.addEventListener("click", async () => {
      const ds = await window.api?.tep?.chon?.().catch(() => []);
      if (ds?.length) themTep(view, ds);
      o.focus();
    });
    hang.insertBefore(nut, hang.querySelector(".nut-noi") || hang.querySelector(".nut-dung") || hang.querySelector(".nut-gui"));
    o.addEventListener("paste", async (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
      if (!files.length) return;
      e.preventDefault();
      const ds = [];
      for (const f of files.slice(0, TOI_DA_CHO)) {
        // File đã có trên ổ (chép từ thư mục): dùng luôn đường dẫn đó; ảnh chụp màn hình trong khay nhớ tạm: lưu ra file.
        const duong = window.api?.duongDanCuaFile?.(f);
        if (duong) ds.push(...(await window.api.tep.dangKy([duong])));
        else ds.push(await window.api.tep.luuDan({ duLieu: await f.arrayBuffer(), mime: f.type }));
      }
      themTep(view, ds);
    });
    veKhay(view);
  }
  PCA.khiTaoKhung?.add((view) => ganKhung(view));

  // Kéo thả file vào khung chat (app.js): ảnh / video / âm thanh → khay; còn lại → chèn đường dẫn.
  async function thaTep(view, dsDuong) {
    const media = dsDuong.filter(laMedia);
    const khac = dsDuong.filter((d) => !laMedia(d));
    chenDuong(view, khac);
    if (media.length) themTep(view, await window.api.tep.dangKy(media));
  }

  PCA.mediaTin = { timDuongMedia, gan, giai, quen, xemAnh, dongXem, DUOI_RE, layTepCho, xoaTepCho, themTep, thaTep, veKhay, laMedia };
  if (typeof module === "object" && module?.exports) module.exports = { timDuongMedia, laDuongTrenMay };
})();
