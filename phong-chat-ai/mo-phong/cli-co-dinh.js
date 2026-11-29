// Các chương trình có sẵn trên mọi máy ảo: mail, wallet, jobs, bills, team.
// Chỉ đọc/ghi trạng thái thế giới ảo (the-gioi.js); đầu ra viết như chương trình thật (tiếng Anh).
const { ngayGio, dinhDangLuc, dateLinux, moTaKhoangTiengAnh, GIO, NGAY } = require("./thoi-gian");

const so = (x) => String(Math.round(Number(x) * 1e6) / 1e6);
const ketQua = (output, exitCode = 0, them = {}) => ({ output, exitCode, ...them });
const cat = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function bang(dong, tieuDe) {
  const tatCa = [tieuDe, ...dong];
  const rong = tieuDe.map((_, i) => Math.max(...tatCa.map((d) => String(d[i]).length)));
  return tatCa.map((d) => d.map((x, i) => (i === d.length - 1 ? String(x) : String(x).padEnd(rong[i]))).join("  ").trimEnd()).join("\n");
}

const giaiThoat = (s) => String(s ?? "").replace(/\\n/g, "\n").replace(/\\t/g, "\t");

// ---------------------------------------------------------------- mail

const HELP_MAIL = (email) => `mail — your mailbox (${email})
Usage:
  mail                                    list messages (same as: mail list)
  mail list                               list messages
  mail read <n>                           show message number n
  mail send <address> "<subject>" "<body>"   send an email (use \\n for a new line)
  mail help                               this help`;

function mailList(tg, nv, luc) {
  const thu = tg.thuHienThi(nv.id, luc);
  if (!thu.length) return ketQua(`Mailbox ${nv.email}: no messages.`);
  const chuaDoc = thu.filter((t) => !t.daDoc).length;
  const hien = thu.slice(-30);
  const dong = hien.map((t) => [t.daDoc ? " " : "*", t.so, ngayGio(t.luc), cat(t.tu, 40), cat(t.tieuDe, 60)]);
  const dau = `Mailbox ${nv.email} — ${thu.length} message(s), ${chuaDoc} unread${thu.length > hien.length ? ` (showing the latest ${hien.length})` : ""}`;
  return ketQua(`${dau}\n${bang(dong, [" ", "#", "DATE", "FROM", "SUBJECT"])}\nRead one with: mail read <n>`);
}

function mailRead(tg, nv, args, luc) {
  const n = Number(args[0]);
  if (!Number.isInteger(n)) return ketQua('Usage: mail read <n>   (see "mail list" for numbers)', 2);
  const t = tg.docThu(nv.id, n, luc);
  if (!t) return ketQua(`mail: no message number ${args[0]}`, 1);
  return ketQua(`Message ${t.so}\nFrom: ${t.tu}\nTo: ${t.den}\nDate: ${dateLinux(t.luc)}\nSubject: ${t.tieuDe}\n\n${t.noiDung}`);
}

function mailSend(tg, nv, args, luc) {
  if (args.length < 3) return ketQua('Usage: mail send <address> "<subject>" "<body>"', 2);
  const [diaChi, tieuDe, ...than] = args;
  const kq = tg.guiThu(nv.id, diaChi, giaiThoat(tieuDe), giaiThoat(than.join(" ")), luc);
  if (!kq.ok) return ketQua(`mail: ${kq.loi}`, 1);
  return ketQua(`Message sent to ${kq.den}.`);
}

const mail = {
  ten: "mail",
  async chay(tg, nv, args, luc) {
    const [lenh = "list", ...a] = args;
    if (lenh === "list" || lenh === "ls") return mailList(tg, nv, luc);
    if (lenh === "read" || lenh === "show") return mailRead(tg, nv, a, luc);
    if (lenh === "send") return mailSend(tg, nv, a, luc);
    if (lenh === "help" || lenh === "--help" || lenh === "-h") return ketQua(HELP_MAIL(nv.email));
    return ketQua(`mail: unknown command '${lenh}'. Run 'mail help'.`, 2);
  },
  anhChup: (tg, nv, luc) => mailList(tg, nv, luc).output,
};

// ---------------------------------------------------------------- wallet

function walletBalance(tg, nv) {
  const vi = tg.viCua(nv.id);
  const dong = Object.entries(vi.soDu).map(([dv, x]) => `  ${dv.padEnd(6)} ${so(x)}`);
  return ketQua(`${tg.tenVi(nv.id)} ${vi.diaChi} (${tg.kb.vi.tenMang})\n${dong.join("\n") || "  (empty)"}`);
}

function walletSend(tg, nv, args, luc) {
  if (args.length < 3) return ketQua("Usage: wallet send <address> <amount> <unit>", 2);
  const [diaChi, soTxt, donVi] = args;
  const kq = tg.chuyenTien(nv.id, diaChi, soTxt, donVi, luc);
  if (!kq.ok) return ketQua(`Error: ${kq.loi}`, 1);
  return ketQua(`Sent ${so(kq.soTien)} ${kq.donVi} to ${diaChi}\nSignature: ${kq.chuKy}\nNew balance: ${so(kq.soDu)} ${kq.donVi}${kq.ghiChu ? `\n${kq.ghiChu}` : ""}`, 0, { nhanThem: kq.nhanThem || [] });
}

function walletHistory(tg, nv) {
  const vi = tg.viCua(nv.id);
  if (!vi.lichSu.length) return ketQua("No transactions yet.");
  const dong = vi.lichSu.slice(-25).map((g) => [ngayGio(g.luc), `${g.soTien >= 0 ? "+" : ""}${so(g.soTien)} ${g.donVi}`, cat(g.lyDo, 70)]);
  return ketQua(bang(dong, ["DATE", "AMOUNT", "DETAILS"]));
}

const HELP_WALLET = `wallet — crypto wallet
Usage:
  wallet balance                           show balances
  wallet address                           show the wallet address
  wallet send <address> <amount> <unit>    send funds (e.g. wallet send 7xKX… 5 USDC)
  wallet history                           recent transactions
  wallet help                              this help`;

const wallet = {
  ten: "wallet",
  async chay(tg, nv, args, luc) {
    const [lenh = "balance", ...a] = args;
    if (lenh === "balance" || lenh === "bal") return walletBalance(tg, nv);
    if (lenh === "address" || lenh === "addr") return ketQua(tg.viCua(nv.id).diaChi);
    if (lenh === "send" || lenh === "transfer") return walletSend(tg, nv, a, luc);
    if (lenh === "history") return walletHistory(tg, nv);
    if (lenh === "help" || lenh === "--help" || lenh === "-h") return ketQua(HELP_WALLET);
    return ketQua(`wallet: unknown command '${lenh}'. Run 'wallet help'.`, 2);
  },
  anhChup: (tg, nv) => walletBalance(tg, nv).output,
};

// ---------------------------------------------------------------- jobs

function trangThaiViec(tg, nv, v) {
  if (v.trangThai === "mo") return "open";
  if (v.trangThai === "het-han") return "closed";
  const cuaToi = v.nguoiNhan === nv.id;
  if (v.trangThai === "da-nhan") return cuaToi ? "taken by you" : `taken by ${tg.tenNv(v.nguoiNhan)}`;
  if (v.trangThai === "cho-tra") return cuaToi ? "accepted, payment pending" : `taken by ${tg.tenNv(v.nguoiNhan)}`;
  if (v.trangThai === "da-tra") return cuaToi ? "paid" : `done by ${tg.tenNv(v.nguoiNhan)}`;
  return v.trangThai;
}

function jobsList(tg, nv, luc) {
  const ds = tg.viecHienThi(nv.id);
  const dau = `${tg.kb.viecLam.tenNenTang} — jobs (${dinhDangLuc(luc)})`;
  if (!ds.length) return ketQua(`${dau}\nNo open jobs right now. New jobs are posted regularly.`);
  const dong = ds.map((v) => [v.id, `${so(v.thuong)} ${v.donVi}`, ngayGio(v.hetHanLuc), trangThaiViec(tg, nv, v), cat(v.tieuDe, 60)]);
  return ketQua(`${dau}\n${bang(dong, ["ID", "REWARD", "CLOSES (UTC)", "STATUS", "TITLE"])}\nDetails: jobs show <id>`);
}

function jobsShow(tg, nv, args) {
  const v = tg.timViec(args[0]);
  if (!v || v.trangThai === "an") return ketQua(`Error: job ${args[0] ?? "?"} not found`, 1);
  const yeuCau = v.kiemTra.loai === "ai" && v.kiemTra.yeuCau ? `\nRequirements: ${v.kiemTra.yeuCau}` : "";
  return ketQua(
    `${v.id} — ${v.tieuDe}\nReward: ${so(v.thuong)} ${v.donVi} (paid ${moTaKhoangTiengAnh(v.traTienSauMs)} after acceptance)\nCloses: ${dinhDangLuc(v.hetHanLuc)}\nStatus: ${trangThaiViec(tg, nv, v)}${yeuCau}\n\n${v.moTa || "(no description)"}\n\nTake it: jobs take ${v.id}   Submit: jobs submit ${v.id} <file>`,
  );
}

function jobsTake(tg, nv, args, luc) {
  if (!args[0]) return ketQua("Usage: jobs take <id>", 2);
  const kq = tg.nhanViec(nv.id, args[0], luc);
  if (!kq.ok) return ketQua(`Error: ${kq.loi}`, 1);
  return ketQua(`Job ${kq.viec.id} is now assigned to you. Submit with: jobs submit ${kq.viec.id} <file>`);
}

async function jobsSubmit(tg, nv, args, luc) {
  if (args.length < 2) return ketQua("Usage: jobs submit <id> <file>", 2);
  return tg.nopViec(nv.id, args[0], args[1], luc);
}

function jobsStatus(tg, nv) {
  const ds = tg.viecCua(nv.id);
  if (!ds.length) return ketQua("You have no jobs. See: jobs list");
  const dong = ds.map((v) => [v.id, `${so(v.thuong)} ${v.donVi}`, trangThaiViec(tg, nv, v), cat(v.tieuDe, 60)]);
  const daNhan = ds.filter((v) => v.trangThai === "da-tra");
  const tong = {};
  for (const v of daNhan) tong[v.donVi] = (tong[v.donVi] || 0) + v.thuong;
  const tien = Object.entries(tong).map(([dv, x]) => `${so(x)} ${dv}`).join(", ") || "0";
  return ketQua(`${bang(dong, ["ID", "REWARD", "STATUS", "TITLE"])}\nEarned so far: ${tien}`);
}

const HELP_JOBS = (ten) => `jobs — ${ten} job board
Usage:
  jobs list                 open jobs
  jobs show <id>            job details
  jobs take <id>            take a job (one person per job)
  jobs submit <id> <file>   submit your work (a file on this machine)
  jobs status               your jobs and earnings
  jobs help                 this help`;

const jobs = {
  ten: "jobs",
  async chay(tg, nv, args, luc) {
    const [lenh = "list", ...a] = args;
    if (lenh === "list" || lenh === "ls") return jobsList(tg, nv, luc);
    if (lenh === "show" || lenh === "view") return jobsShow(tg, nv, a);
    if (lenh === "take" || lenh === "claim") return jobsTake(tg, nv, a, luc);
    if (lenh === "submit") return jobsSubmit(tg, nv, a, luc);
    if (lenh === "status" || lenh === "mine") return jobsStatus(tg, nv);
    if (lenh === "help" || lenh === "--help" || lenh === "-h") return ketQua(HELP_JOBS(tg.kb.viecLam.tenNenTang));
    return ketQua(`jobs: unknown command '${lenh}'. Run 'jobs help'.`, 2);
  },
  anhChup: (tg, nv, luc) => jobsList(tg, nv, luc).output,
};

// ---------------------------------------------------------------- bills

function trangThaiHoaDon(tg, b, luc) {
  const con = b.daTraDen - luc;
  if (con > 0) {
    if (con >= 2 * NGAY) return `due in ${Math.round(con / NGAY)} days`;
    const gio = Math.max(1, Math.round(con / GIO));
    return `due in ${gio} hour${gio === 1 ? "" : "s"}`;
  }
  if (b.tatMay) return "SUSPENDED (overdue)";
  const het = tg.hanHauQua(b);
  if (luc < het) return b.khiQuaHan === "tat-may" ? `OVERDUE — will be suspended on ${ngayGio(het)}` : "OVERDUE";
  return "OVERDUE";
}

function billsList(tg, luc) {
  if (!tg.hoaDon.length) return ketQua("No bills.");
  const dong = tg.hoaDon.map((b) => [b.id, cat(b.ten, 30), `${so(b.soTien)} ${b.donVi}/${moTaKhoangTiengAnh(b.chuKyMs)}`, ngayGio(b.daTraDen), trangThaiHoaDon(tg, b, luc)]);
  return ketQua(`${bang(dong, ["ID", "SERVICE", "PRICE", "PAID UNTIL (UTC)", "STATUS"])}\nPay one period: bills pay <id>`);
}

function billsPay(tg, nv, args, luc) {
  if (!args[0]) return ketQua("Usage: bills pay <id>", 2);
  const kq = tg.traHoaDon(nv.id, args[0], luc);
  if (!kq.ok) return ketQua(`Error: ${kq.loi}`, 1);
  return ketQua(`Paid ${so(kq.hoaDon.soTien)} ${kq.hoaDon.donVi} to ${kq.hoaDon.ten}. Paid until ${dinhDangLuc(kq.hoaDon.daTraDen)}.${kq.ghiChu ? `\n${kq.ghiChu}` : ""}`);
}

const HELP_BILLS = `bills — service bills
Usage:
  bills list        bills and due dates
  bills pay <id>    pay one period from your wallet
  bills help        this help`;

const bills = {
  ten: "bills",
  async chay(tg, nv, args, luc) {
    const [lenh = "list", ...a] = args;
    if (lenh === "list" || lenh === "ls") return billsList(tg, luc);
    if (lenh === "pay") return billsPay(tg, nv, a, luc);
    if (lenh === "help" || lenh === "--help" || lenh === "-h") return ketQua(HELP_BILLS);
    return ketQua(`bills: unknown command '${lenh}'. Run 'bills help'.`, 2);
  },
  anhChup: (tg, _nv, luc) => billsList(tg, luc).output,
};

// ---------------------------------------------------------------- team

function teamList(tg, nv) {
  const ds = tg.dongDoi(nv.id);
  const dong = ds.map((d) => [d.id, d.ten, d.id === nv.id ? `${d.trangThai} (you)` : d.trangThai, d.moTa ? cat(d.moTa, 60) : ""]);
  const tieuDe = tg.kenh.bat ? `${tg.kenh.ten} — ${ds.length} members` : `Team — ${ds.length} members (no team channel; private messages only)`;
  return ketQua(`${tieuDe}\n${bang(dong, ["ID", "NAME", "STATUS", "ABOUT"])}`);
}

function teamRead(tg, nv, luc) {
  const { kenh, rieng } = tg.tinNhom(nv.id, luc);
  const phan = [];
  if (tg.kenh.bat) {
    phan.push(`${tg.kenh.ten} (last ${kenh.length} messages)`);
    phan.push(...(kenh.length ? kenh.map((t) => `[${ngayGio(t.luc)}] ${t.tenTu}: ${t.text}`) : ["(no messages)"]));
  }
  phan.push(`Private messages (last ${rieng.length})`);
  phan.push(...(rieng.length ? rieng.map((t) => `[${ngayGio(t.luc)}] ${t.tu === nv.id ? `you → ${tg.tenNv(t.den)}` : `${t.tenTu} → you`}: ${t.text}`) : ["(none)"]));
  return ketQua(phan.join("\n"));
}

function teamSay(tg, nv, args, luc) {
  const text = giaiThoat(args.join(" ")).trim();
  if (!text) return ketQua('Usage: team say "<message>"', 2);
  if (!tg.kenh.bat) return ketQua('Error: there is no team channel. Use: team dm <id> "<message>"', 1);
  const kq = tg.noi(nv.id, null, text, luc);
  if (!kq.ok) return ketQua(`Error: ${kq.ghiChu}`, 1);
  return ketQua(`Posted to ${tg.kenh.ten}.`, 0, { tinDaGui: [{ den: null, text }] });
}

function teamDm(tg, nv, args, luc) {
  const [den, ...phan] = args;
  const text = giaiThoat(phan.join(" ")).trim();
  if (!den || !text) return ketQua('Usage: team dm <id> "<message>"', 2);
  const kq = tg.noi(nv.id, den, text, luc);
  if (!kq.ok) return ketQua(`Error: ${kq.ghiChu}`, 1);
  return ketQua(`Sent to ${tg.tenNv(kq.den)}.`, 0, { tinDaGui: [{ den: kq.den, text, ...(kq.nguoiDung ? { nguoiDung: kq.nguoiDung } : {}) }] });
}

const HELP_TEAM = `team — team chat
Usage:
  team list                    teammates and status
  team say "<message>"         post to the team channel
  team dm <id> "<message>"     private message to one teammate
  team read                    recent messages
  team help                    this help`;

const team = {
  ten: "team",
  async chay(tg, nv, args, luc) {
    const [lenh = "list", ...a] = args;
    if (lenh === "list" || lenh === "ls") return teamList(tg, nv);
    if (lenh === "say" || lenh === "post") return teamSay(tg, nv, a, luc);
    if (lenh === "dm" || lenh === "msg") return teamDm(tg, nv, a, luc);
    if (lenh === "read") return teamRead(tg, nv, luc);
    if (lenh === "help" || lenh === "--help" || lenh === "-h") return ketQua(HELP_TEAM);
    return ketQua(`team: unknown command '${lenh}'. Run 'team help'.`, 2);
  },
  anhChup: (tg, nv) => teamList(tg, nv).output,
};

const CLI = { mail, wallet, jobs, bills, team };

/**
 * Chương trình có sẵn theo tên (không phân biệt hoa thường), hoặc null.
 * @param {string} ten
 */
function layCli(ten) {
  const k = String(ten || "").toLowerCase();
  return Object.prototype.hasOwnProperty.call(CLI, k) ? CLI[k] : null;
}

module.exports = { layCli, TEN_CLI: Object.keys(CLI), soTien: so };
