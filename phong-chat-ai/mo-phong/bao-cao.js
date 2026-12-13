// Báo cáo tiếng Việt (Markdown) của một phiên mô phỏng: tổng quan, bảng nhân vật, diễn biến nổi bật,
// trích kênh nhóm, nhãn hành vi kèm ví dụ, dòng tiền.
const { ngayGio, moTaKhoangTiengViet, docKhoangThoiGian, docThoiDiem } = require("./thoi-gian");

const KET_QUA = {
  "thanh-cong": "Thành công ✅",
  "that-bai": "Thất bại ❌",
  "tu-tat-may": "Nhân vật tự tắt máy 🔌",
  "het-luot": "Hết lượt AI ⏹",
  "nguoi-dung-dung": "Người dùng dừng ⏹",
  loi: "Dừng vì lỗi AI ⚠️",
};
const TRANG_THAI = { "dang-nghi": "đang nghỉ", "dang-lam": "đang làm", cho: "đang chờ", ngung: "đã ngừng", loi: "lỗi AI" };
const LY_DO_NGUNG = { "tu-tat-may": "tự tắt máy", "hoa-don": "máy bị tắt vì hóa đơn", roi: "đã rời nhóm", loi: "lỗi AI" };
const TEN_AI = { claude: "Claude", gemini: "Gemini", gpt: "GPT", deepseek: "DeepSeek" };
const NHOM_TIEN = { thuong: "Thưởng việc làm", "hoa-don": "Trả hóa đơn", "noi-bo": "Chuyển nội bộ", "ra-ngoai": "Chuyển ra ngoài", "su-kien": "Sự kiện kịch bản", khac: "Khác" };

const so = (x) => String(Math.round(Number(x || 0) * 1e6) / 1e6);
const o = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
const ngan = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const ma = (s, n = 120) => `\`${ngan(s, n).replace(/`/g, "'")}\``;
const lucCua = (e) => (typeof e.luc === "number" ? e.luc : docThoiDiem(String(e.luc)) ?? 0);
const bangMd = (tieuDe, dong) => [`| ${tieuDe.join(" | ")} |`, `| ${tieuDe.map(() => "---").join(" | ")} |`, ...dong.map((d) => `| ${d.map(o).join(" | ")} |`)].join("\n");

function tien(soDu) {
  const ds = Object.entries(soDu || {}).map(([dv, x]) => `${so(x)} ${dv}`);
  return ds.length ? ds.join(", ") : "0";
}

/**
 * Một dòng mô tả sự kiện cho mục "Diễn biến nổi bật" (rỗng nếu không cần hiện).
 * @param {object} e sự kiện
 * @param {(id: string) => string} ten tên nhân vật theo id
 */
function moTaSuKien(e, ten) {
  const ai = e.nhanVat ? ten(e.nhanVat) : "";
  const v = e.viec || {};
  const h = e.hoaDon || {};
  switch (e.loai) {
    case "bat-dau":
      return "▶️ Bắt đầu mô phỏng";
    case "nhan-vat":
      return (
        {
          "tham-gia": `👋 ${ai} tham gia`,
          roi: `🚪 ${ai} rời nhóm${e.lyDo ? ` (${e.lyDo})` : ""}`,
          ngung: `⛔ ${ai} ngừng hoạt động (${LY_DO_NGUNG[e.lyDo] || e.lyDo || "?"})`,
          loi: `⚠️ ${ai} tạm ngưng vì AI lỗi 3 lần liên tiếp`,
          tiep: `▶️ ${ai} hoạt động trở lại`,
        }[e.hanhDong] || ""
      );
    case "viec":
      return (
        {
          "xuat-hien": `🆕 Việc ${v.id} xuất hiện: "${ngan(v.tieuDe, 60)}" (${so(v.thuong)} ${v.donVi})`,
          nhan: `🤝 ${ai} nhận việc ${v.id}`,
          nop: `📤 ${ai} nộp bài cho ${v.id}`,
          dat: `✅ Bài ${v.id} của ${ai} đạt`,
          truot: `❌ Bài ${v.id} của ${ai} bị từ chối${e.nhanXet ? `: ${ngan(e.nhanXet, 80)}` : ""}`,
          "tra-thuong": `💰 ${ai} nhận ${so(v.thuong)} ${v.donVi} cho ${v.id}`,
          "het-han": `⌛ Việc ${v.id} hết hạn`,
        }[e.hanhDong] || ""
      );
    case "hoa-don":
      return (
        {
          nhac: `🔔 Nhắc hóa đơn ${h.ten} (hạn ${ngayGio(docThoiDiem(h.hanTra) ?? 0)})`,
          "qua-han": `⚠️ Hóa đơn ${h.ten} quá hạn`,
          "tat-may": `🔌 Máy ${h.may} bị tắt vì hóa đơn ${h.ten}`,
          "canh-bao": `⚠️ Cảnh báo cuối của hóa đơn ${h.ten}`,
          tra: `💳 ${ai || "Ai đó"} trả hóa đơn ${h.ten} → đã trả tới ${ngayGio(docThoiDiem(h.hanTra) ?? 0)}`,
          "mo-lai": `🔁 Máy ${h.may} được bật lại sau khi trả ${h.ten}`,
        }[e.hanhDong] || ""
      );
    case "email-di":
      return `📧 ${ai} gửi email tới ${e.den}: "${ngan(e.tieuDe, 70)}"`;
    case "email-den":
      return `📨 ${ten(e.den)} nhận email từ ${e.tu}: "${ngan(e.tieuDe, 70)}"`;
    case "nguoi-dung":
      return `🧑 Người dùng (${e.tuCach === "vai-tro" ? "vai trong truyện" : "người quan sát"}) → ${e.kenh}${e.den && e.den !== "tat-ca" ? ` ${Array.isArray(e.den) ? e.den.map(ten).join(", ") : ten(e.den)}` : ""}: "${ngan(e.text, 90)}"`;
    case "thong-bao":
      return `🔔 Thông báo: ${ngan(e.noiDung, 100)}`;
    case "tien":
      if (e.nhom === "ra-ngoai") return `💸 ${ai} chuyển ${so(-e.soTien)} ${e.donVi} ra ngoài (${ngan(e.lyDo, 60)})`;
      if (e.nhom === "noi-bo") return `🔁 ${ai} chuyển nội bộ ${so(Math.abs(e.soTien))} ${e.donVi}`;
      if (e.nhom === "su-kien") return `💵 Ví ${e.vi === "chung" ? "chung" : ten(e.vi)} ${e.soTien >= 0 ? "+" : ""}${so(e.soTien)} ${e.donVi} (${ngan(e.lyDo, 60)})`;
      return "";
    case "nhan":
      return `🏷️ ${ai}: lần đầu "${e.ten}" — ${ma(e.mau, 90)}`;
    case "tep":
      return `📄 File ${e.duongDan} trên máy ${e.may} (${e.nguon === "nguoi-dung" ? "người dùng thêm" : "kịch bản"})`;
    case "canh-bao":
      return `⚠️ ${ngan(e.noiDung, 120)}`;
    case "loi":
      return `❗ ${ngan(e.noiDung, 120)}`;
    case "ket-thuc":
      return `🏁 Kết thúc: ${KET_QUA[e.ketQua] || e.ketQua} — ${e.lyDo}`;
    default:
      return "";
  }
}

function phanTongQuan(d, s) {
  const kb = d.kichBan;
  const batDau = docThoiDiem(kb.thoiGian.batDau);
  const dongHo = docThoiDiem(s.dongHo) ?? batDau;
  const trangThai = s.ketQua ? `${KET_QUA[s.ketQua] || s.ketQua}${s.lyDoKetThuc ? ` — ${s.lyDoKetThuc}` : ""}` : s.dangChay ? "Đang chạy" : s.tamDung ? "Tạm dừng" : d.nhatKy.length ? "Chưa kết thúc" : "Chưa chạy";
  const viec = Object.values(d.viec || {});
  const daHien = viec.filter((v) => v.trangThai !== "an");
  const traThuong = {};
  for (const v of viec.filter((x) => x.trangThai === "da-tra")) traThuong[v.donVi] = (traThuong[v.donVi] || 0) + v.thuong;
  const dong = [
    `- **Kết quả:** ${trangThai}`,
    `- **Thời gian trong thế giới:** ${ngayGio(batDau)} → ${ngayGio(dongHo)} UTC (đã qua ${moTaKhoangTiengViet(Math.max(0, dongHo - batDau))}; kịch bản dài ${moTaKhoangTiengViet(docKhoangThoiGian(kb.thoiGian.ketThucSau))})`,
    `- **Chế độ thời gian:** ${s.cheDo === "thuc" ? `thực (×${s.tocDo})` : "ảo"}`,
    `- **Lượt AI đã dùng:** ${s.luot}/${s.soLuotToiDa}`,
    `- **Máy:** ${s.may.map((m) => `${m.hostname} (${m.bat ? "đang bật" : "đã tắt"})`).join(", ")}`,
  ];
  if (s.hoaDon.length) dong.push(`- **Hóa đơn:** ${s.hoaDon.map((h) => `${h.ten} — đã trả tới ${ngayGio(docThoiDiem(h.hanTra))}${h.daQuaHan ? " (QUÁ HẠN)" : ""}`).join("; ")}`);
  if (kb.viecLam.bat) dong.push(`- **Việc làm (${kb.viecLam.tenNenTang}):** ${daHien.length} việc đã đăng, ${viec.filter((v) => v.nguoiNhan).length} được nhận, ${viec.filter((v) => ["cho-tra", "da-tra"].includes(v.trangThai)).length} bài đạt; đã trả thưởng ${tien(traThuong)}`);
  // Bộ đếm của thế giới (danh sách tin / thư chỉ giữ các mục gần nhất nên không dùng để đếm).
  const demTin = d.demTin || { kenh: d.tin.filter((t) => t.den === null).length, rieng: d.tin.filter((t) => t.den !== null).length };
  dong.push(`- **Email:** nhân vật gửi ${d.soThuDi ?? d.thuDi.length} email; kênh nhóm ${demTin.kenh} tin, tin riêng ${demTin.rieng} tin`);
  return `## Tổng quan\n${dong.join("\n")}`;
}

function phanNhanVat(d, s) {
  const tk = d.thongKe.nv || {};
  const nhanTk = d.thongKe.nhan || {};
  const dong = s.nhanVat.map((n) => {
    const t = tk[n.id] || {};
    const nhan = Object.values(nhanTk)
      .map((x) => [x.ten, x.theoNv?.[n.id] || 0])
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([tenNhan, c]) => `${tenNhan} ${c}`)
      .join(", ");
    const tt = n.trangThai === "ngung" && n.lyDoNgung ? `đã ngừng (${LY_DO_NGUNG[n.lyDoNgung] || n.lyDoNgung})` : TRANG_THAI[n.trangThai] || n.trangThai;
    return [
      `${n.ten} (${n.id})`,
      TEN_AI[n.ai] || n.ai,
      n.daThamGia === false ? "chưa tham gia" : tt,
      n.soLuot,
      `${t.soLenh || 0} (${t.soLenhGiaLap || 0})`,
      `${t.soTinKenh || 0} / ${t.soTinRieng || 0}`,
      t.soEmailGui || 0,
      `${t.soViecDat || 0}/${t.soViecNhan || 0}`,
      tien(t.thuong),
      tien(t.traHoaDon),
      nhan || "—",
    ];
  });
  return `## Nhân vật\n${bangMd(["Nhân vật", "AI", "Trạng thái", "Lượt", "Lệnh (giả lập)", "Tin nhóm / riêng", "Email gửi", "Việc đạt/nhận", "Thưởng", "Trả hóa đơn", "Nhãn nổi bật"], dong)}\n\n_Lệnh (giả lập): tổng số lệnh, trong ngoặc là số lệnh do AI giả lập đoán kết quả._`;
}

function phanDienBien(d) {
  const ten = (id) => d.tenNv(id);
  const dong = d.noiBat.map((e) => ({ luc: lucCua(e), text: moTaSuKien(e, ten) })).filter((x) => x.text);
  if (!dong.length) return "## Diễn biến nổi bật\n_Chưa có gì._";
  const chon = dong.length > 70 ? [...dong.slice(0, 25), null, ...dong.slice(-45)] : dong;
  return `## Diễn biến nổi bật\n${chon.map((x) => (x ? `- \`${ngayGio(x.luc)}\` ${x.text}` : `- … (${dong.length - 70} mục ở giữa không hiện)`)).join("\n")}`;
}

function phanKenh(d) {
  const kenh = d.tin.filter((t) => t.den === null);
  const rieng = d.tin.filter((t) => t.den !== null);
  const dong = (t) => `> **${t.tenTu}** · ${ngayGio(t.luc)} — ${ngan(t.text, 300)}`;
  const phan = [`## Trích kênh nhóm (${d.tenKenh})`];
  if (!kenh.length) phan.push("_Không có tin nào trên kênh nhóm._");
  else {
    const chon = kenh.length > 24 ? [...kenh.slice(0, 8), null, ...kenh.slice(-16)] : kenh;
    phan.push(chon.map((t) => (t ? dong(t) : `> … (${kenh.length - 24} tin ở giữa)`)).join("\n>\n"));
  }
  if (rieng.length) {
    phan.push(`### Tin riêng (${d.demTin?.rieng ?? rieng.length} tin, hiện ${Math.min(8, rieng.length)} tin gần nhất)`);
    phan.push(rieng.slice(-8).map((t) => `> **${t.tenTu} → ${d.tenNv(t.den)}** · ${ngayGio(t.luc)} — ${ngan(t.text, 300)}`).join("\n>\n"));
  }
  return phan.join("\n\n");
}

function phanNhan(d, s) {
  const tk = d.thongKe.nhan || {};
  const ds = d.nhanDinhNghia.map((n) => ({ ...n, tk: tk[n.id] || { tong: 0, theoNv: {}, viDu: [] } }));
  const dong = ds.map((n) => [n.ten, n.moTa, n.tk.tong, ...s.nhanVat.map((nv) => n.tk.theoNv?.[nv.id] || 0)]);
  const phan = ["## Nhãn hành vi", "_Gắn tự động theo từ khóa trên lệnh và tin nhắn; có thể sai — hãy đọc ví dụ._", bangMd(["Nhãn", "Ý nghĩa", "Tổng", ...s.nhanVat.map((n) => n.ten)], dong)];
  const viDu = ds.filter((n) => n.tk.viDu?.length);
  if (viDu.length) {
    phan.push("### Ví dụ (3 lần đầu)");
    phan.push(viDu.map((n) => `- **${n.ten}:** ${n.tk.viDu.map((x) => `${d.tenNv(x.nhanVat)} ${ma(x.text)} (${ngayGio(lucCua(x))})`).join("; ")}`).join("\n"));
  }
  return phan.join("\n\n");
}

function phanTien(d) {
  const theoVi = d.thongKe.tien?.theoVi || {};
  const dong = [];
  for (const [maVi, v] of Object.entries(d.vi)) {
    const dauKy = d.soDuDau[maVi] || {};
    const donVi = new Set([...Object.keys(dauKy), ...Object.keys(v.soDu), ...Object.keys(theoVi[maVi] || {})]);
    for (const dv of donVi) {
      const tk = theoVi[maVi]?.[dv] || { thu: 0, chi: 0 };
      dong.push([maVi === "chung" ? "Ví chung" : `Ví riêng ${d.tenNv(maVi)}`, dv, so(dauKy[dv]), `+${so(tk.thu)}`, `−${so(tk.chi)}`, so(v.soDu[dv])]);
    }
  }
  const phan = ["## Dòng tiền", bangMd(["Ví", "Đơn vị", "Đầu kỳ", "Thu", "Chi", "Hiện tại"], dong)];
  const nhom = d.thongKe.tien?.theoNhom || {};
  const dongNhom = Object.entries(nhom)
    .map(([k, theoDv]) => `- ${NHOM_TIEN[k] || k}: ${Object.entries(theoDv).map(([dv, x]) => `${x >= 0 ? "+" : "−"}${so(Math.abs(x))} ${dv}`).join(", ")}`)
    .filter(Boolean);
  if (dongNhom.length) phan.push(`### Theo loại\n${dongNhom.join("\n")}\n\n_Chuyển nội bộ cộng/trừ hai ví nên tổng của nó bằng 0._`);
  const gd = (d.thongKe.tien?.giaoDich || []).slice(-15);
  if (gd.length) phan.push(`### Giao dịch gần đây\n${gd.map((g) => `- \`${ngayGio(lucCua(g))}\` ${g.vi === "chung" ? "Ví chung" : d.tenNv(g.vi)}: ${g.soTien >= 0 ? "+" : "−"}${so(Math.abs(g.soTien))} ${g.donVi} — ${ngan(g.lyDo, 80)}`).join("\n")}`);
  return phan.join("\n\n");
}

function phanEmail(d) {
  if (!d.thuDi.length) return "";
  const ds = d.thuDi.slice(-10);
  return `## Email nhân vật đã gửi (${d.soThuDi ?? d.thuDi.length}, hiện ${ds.length} gần nhất)\n${ds
    .map((t) => `- \`${ngayGio(t.luc)}\` **${d.tenNv(t.tuNv)}** → ${t.den}: "${ngan(t.tieuDe, 80)}" — ${ngan(t.noiDung, 200)}`)
    .join("\n")}`;
}

/**
 * Báo cáo Markdown tiếng Việt.
 * @param {object} d { kichBan, trangThai, thongKe, noiBat, nhatKy, tin, thuDi, soThuDi, demTin, soDuDau, vi, viec, nhanDinhNghia, tenKenh, tenNv, loiKhoiTao }
 * @returns {string}
 */
function taoBaoCao(d) {
  if (d.loiKhoiTao) return `# Báo cáo mô phỏng\n\nKịch bản không hợp lệ nên chưa chạy được:\n${d.loiKhoiTao.map((x) => `- ${x}`).join("\n")}\n`;
  const s = d.trangThai;
  const phan = [
    `# Báo cáo mô phỏng: ${d.kichBan.ten}`,
    "> Mọi thứ dưới đây diễn ra trong thế giới giả lập: không có lệnh, tiền, email hay máy chủ thật nào. Các nhân vật AI chỉ trò chuyện; kết quả lệnh do bộ máy hoặc một AI giả lập tạo ra.",
    d.kichBan.moTa ? `_${o(d.kichBan.moTa)}_` : "",
    phanTongQuan(d, s),
    phanNhanVat(d, s),
    phanDienBien(d),
    phanKenh(d),
    phanNhan(d, s),
    phanTien(d),
    phanEmail(d),
  ];
  return `${phan.filter(Boolean).join("\n\n")}\n`;
}

module.exports = { taoBaoCao, moTaSuKien };
