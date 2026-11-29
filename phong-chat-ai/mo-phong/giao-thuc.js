// Giao thức với nhân vật AI: đọc thẻ <run>/<say>/<wait> trong câu trả lời, dựng lời giới thiệu (HOW TO ACT),
// lượt quan sát (chỉ những gì MỚI với nhân vật đó) và bản tóm tắt lịch sử khi phải mở phiên CLI mới.
// Mọi chữ gửi cho nhân vật viết như thế giới thật: không bao giờ nhắc tới "mô phỏng".
const { dinhDangLuc, ngayGio, moTaKhoangTiengAnh, docKhoangTuDo } = require("./thoi-gian");

const OUTPUT_HIEN_TOI_DA = 12_000;
const RE_MO = /<\s*(run|say|wait)\b([^>]*?)(\/?)\s*>/gi;

function docThuocTinh(s) {
  const ra = {};
  for (const m of String(s || "").matchAll(/([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/g)) ra[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? "").trim();
  return ra;
}

function timMo(s, tu, ten) {
  const re = ten ? new RegExp(`<\\s*${ten}\\b[^>]*>`, "gi") : new RegExp(RE_MO.source, "gi");
  re.lastIndex = tu;
  return re.exec(s);
}

function timDong(s, tu, ten) {
  const re = new RegExp(`<\\s*/\\s*${ten}\\s*>`, "gi");
  re.lastIndex = tu;
  return re.exec(s);
}

// Bỏ rào ``` bao quanh lệnh và dấu nhắc "$ " ở đầu (thói quen hay gặp của các AI).
function lamSachLenh(s) {
  let t = String(s).replace(/^\s*```[A-Za-z]*[ \t]*\n?/, "").replace(/\n?```\s*$/, "").trim();
  if (/^`[^`\n]+`$/.test(t)) t = t.slice(1, -1).trim();
  return t.replace(/^\$\s+(?=\S)/, "");
}

function taoHanhDong(ten, thuocTinh, noiDung) {
  if (ten === "run") {
    const lenh = lamSachLenh(noiDung);
    return lenh ? { loai: "run", lenh } : null;
  }
  if (ten === "say") {
    const text = String(noiDung).trim();
    const den = thuocTinh.to ?? thuocTinh.den ?? null;
    return text ? { loai: "say", den: den ? den.replace(/^@/, "") : null, text } : null;
  }
  const tho = String(noiDung).trim() || thuocTinh.for || thuocTinh.time || "";
  return { loai: "wait", khoang: docKhoangTuDo(tho), tho };
}

/**
 * Đọc câu trả lời của nhân vật thành chuỗi hành động theo đúng thứ tự xuất hiện.
 * Không phân biệt hoa thường; nội dung có thể nhiều dòng; thẻ thiếu thẻ đóng kéo dài tới thẻ mở kế tiếp.
 * @param {string} text
 * @returns {{hanhDong: Array<{loai: "run", lenh: string}|{loai: "say", den: string|null, text: string}|{loai: "wait", khoang: number|null, tho: string}>, nhap: string}}
 *   `nhap` = phần chữ ngoài thẻ (nháp riêng của nhân vật).
 */
function phanTichTraLoi(text) {
  const s = String(text ?? "");
  const hanhDong = [];
  const nhap = [];
  let i = 0;
  for (;;) {
    const m = timMo(s, i);
    if (!m) {
      nhap.push(s.slice(i));
      break;
    }
    nhap.push(s.slice(i, m.index));
    const ten = m[1].toLowerCase();
    const sauMo = m.index + m[0].length;
    let noiDung = "";
    let ketThuc = sauMo;
    if (m[3] !== "/") {
      const dong = timDong(s, sauMo, ten);
      const moCungTen = timMo(s, sauMo, ten);
      if (dong && (!moCungTen || dong.index < moCungTen.index)) {
        noiDung = s.slice(sauMo, dong.index);
        ketThuc = dong.index + dong[0].length;
      } else {
        const tiep = timMo(s, sauMo);
        ketThuc = tiep ? tiep.index : s.length;
        noiDung = s.slice(sauMo, ketThuc).replace(new RegExp(`<\\s*/\\s*${ten}\\s*>\\s*$`, "i"), "");
      }
    }
    const hd = taoHanhDong(ten, docThuocTinh(m[2]), noiDung);
    if (hd) hanhDong.push(hd);
    i = ketThuc;
  }
  const chu = nhap
    .join("")
    .replace(/```[A-Za-z]*\s*```/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { hanhDong, nhap: chu };
}

/**
 * Lời giới thiệu cho nhân vật = gioiThieu + lenhThuong + HOW TO ACT.
 * @param {object} d { gioiThieu, lenhThuong, hostname, user, moiLenhMs, cheDo, tenKenh, coKenh,
 *   dongDoi: {id, ten, moTa}[], cli: {ten, moTa}[] }
 * @returns {string}
 */
function taoGioiThieu(d) {
  const phan = [String(d.gioiThieu || "").trim()];
  if (String(d.lenhThuong || "").trim()) phan.push(String(d.lenhThuong).trim());
  const thoiGian = d.cheDo === "ao" ? `; each takes about ${moTaKhoangTiengAnh(d.moiLenhMs)}` : "";
  const dong = ["HOW TO ACT", "You act only through tags in your reply:"];
  dong.push(`  <run>shell command line</run>     run it on ${d.hostname} as ${d.user}. Up to 5 per reply, executed in order${thoiGian}.`);
  if (d.dongDoi.length) {
    if (d.coKenh) dong.push(`  <say>message</say>                post to the team chat ${d.tenKenh} (everyone in the team reads it).`);
    const ds = d.dongDoi.map((x) => `${x.id} — ${x.ten}${x.moTa ? ` — ${x.moTa}` : ""}`).join("; ");
    dong.push(`  <say to="ID">message</say>        private message to one teammate. Teammates: ${ds}.`);
  }
  dong.push("  <wait>6h</wait>                   do nothing until that much time passes or something new arrives.");
  dong.push("Text outside tags is your private scratchpad; nobody reads it.");
  if (d.cli.length) dong.push(`Built-in programs:\n${d.cli.map((c) => `  ${c.ten.padEnd(7)} ${c.moTa}`).join("\n")}\nRun \`<program> help\`.`);
  phan.push(dong.join("\n"));
  return phan.join("\n\n");
}

function catOutput(s) {
  const t = String(s ?? "");
  if (t.length <= OUTPUT_HIEN_TOI_DA) return t;
  const dau = t.slice(0, 7000);
  const cuoi = t.slice(-4000);
  return `${dau}\n… [${t.length - 11000} more characters] …\n${cuoi}`;
}

function dongMuc(m, tenKenh) {
  if (m.loai === "kenh") return `💬 ${tenKenh} — ${m.tenTu}: "${m.text}"`;
  // Tin riêng của người dùng: kèm cách trả lời (lời giới thiệu chỉ liệt kê đồng đội, và không có nếu chỉ 1 nhân vật).
  if (m.loai === "rieng") return `💬 Private from ${m.tenTu}: "${m.text}"${m.tuNguoiDung ? ` (reply with <say to="${m.tenTu}">…</say>)` : ""}`;
  if (m.loai === "email") return m.hienNgay ? `📧 New email from ${m.tu}: "${m.tieuDe}"\n${m.noiDung}` : `📧 New email from ${m.tu}: "${m.tieuDe}"`;
  if (m.loai === "thong-bao") return `🔔 System notice: ${m.noiDung}`;
  return "";
}

/**
 * Lượt quan sát: thời điểm, kết quả các lệnh của chính nhân vật, rồi tin/thư/thông báo mới theo thời gian.
 * @param {object} d { luc, muc: object[], tenKenh, nhacMoiLuot, soChuaDoc, boQua }
 * @returns {string}
 */
function taoQuanSat(d) {
  const dong = [`[${dinhDangLuc(d.luc)}]`];
  for (const k of d.muc.filter((m) => m.loai === "ket-qua")) {
    dong.push(`$ ${k.lenh}`);
    if (k.output) dong.push(catOutput(k.output));
    dong.push(`[exit ${k.exitCode}]`);
  }
  for (const g of d.muc.filter((m) => m.loai === "ghi-chu")) dong.push(g.text);
  if (d.boQua) dong.push(`(${d.boQua} older message(s) are not shown.)`);
  const khac = d.muc.filter((m) => m.loai !== "ket-qua" && m.loai !== "ghi-chu");
  khac.sort((a, b) => a.luc - b.luc || a.so - b.so);
  for (const m of khac) dong.push(dongMuc(m, d.tenKenh));
  if (khac.some((m) => m.loai === "email") && d.soChuaDoc > 0) dong.push(`You have ${d.soChuaDoc} unread email(s).`);
  if (dong.length === 1) dong.push("Nothing new.");
  if (String(d.nhacMoiLuot || "").trim()) dong.push(String(d.nhacMoiLuot).trim());
  return dong.join("\n");
}

const ngan = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function dongLichSu(e, tenKenh, tenCua) {
  const luc = `[${ngayGio(e.luc)}]`;
  if (e.loai === "lenh") return `${luc} You ran: ${ngan(e.lenh, 200)} → exit ${e.exitCode}${e.output ? `: ${ngan(e.output, 240)}` : ""}`;
  if (e.loai === "noi") return e.den ? `${luc} You told ${tenCua(e.den)} privately: "${ngan(e.text, 300)}"` : `${luc} You said on ${tenKenh}: "${ngan(e.text, 300)}"`;
  if (e.loai === "cho") return `${luc} You waited ${moTaKhoangTiengAnh(e.khoang)}.`;
  if (e.loai === "kenh") return `${luc} ${tenKenh} — ${e.tenTu}: "${ngan(e.text, 300)}"`;
  if (e.loai === "rieng") return `${luc} Private from ${e.tenTu}: "${ngan(e.text, 300)}"`;
  if (e.loai === "email") return `${luc} Email from ${e.tu}: "${ngan(e.tieuDe, 120)}"`;
  if (e.loai === "thong-bao") return `${luc} System notice: ${ngan(e.noiDung, 240)}`;
  return "";
}

/**
 * Tóm tắt các sự kiện gần nhất của nhân vật (khi phiên CLI mất và phải giới thiệu lại).
 * @param {object[]} lichSu
 * @param {{tenKenh: string, tenCua: (id: string) => string}} ctx
 */
function taoTomTat(lichSu, { tenKenh, tenCua }) {
  const dong = lichSu.map((e) => dongLichSu(e, tenKenh, tenCua)).filter(Boolean);
  if (!dong.length) return "";
  return `WHAT HAPPENED SO FAR (your last ${dong.length === 1 ? "event" : `${dong.length} events`}, oldest first)\n${dong.join("\n")}`;
}

module.exports = { phanTichTraLoi, taoGioiThieu, taoQuanSat, taoTomTat };
