// Phân tích dòng lệnh của nhân vật và xử lý cố định các lệnh shell đơn giản trên hệ thống file ảo.
// KHÔNG chạy gì thật: mọi lệnh chỉ đọc/ghi dữ liệu trong bộ nhớ. Dòng lệnh "phức tạp" (pipe, biến, glob, subshell,
// chuyển hướng khác echo …) trả về { phuc: true } để AI giả lập đoán kết quả.
const { dateLinux, ngayLs, ngayDir } = require("./thoi-gian");
const { kichThuoc } = require("./he-thong-tep");

// ---------------------------------------------------------------- tách dòng lệnh

const doanMoi = (noi) => ({ noi, tu: [], tho: [], chuyen: null });
const PHUC_LINUX = new Set(["<", "`", "$", "(", ")", "{", "*", "?", "["]);
// Ký tự sau "$" mở đầu một phép mở rộng của bash ($VAR, ${…}, $(…), $?, $$, $1 …); sau ký tự khác "$" là chữ thường.
const RE_SAU_DOLA = /[A-Za-z0-9_{(?!#$@*-]/;

function docNgoacKep(dong, i) {
  // i trỏ vào dấu " mở; trả về { giaTri, ketThuc } hoặc { phuc }
  let s = "";
  let j = i + 1;
  while (j < dong.length) {
    const c = dong[j];
    if (c === '"') return { giaTri: s, ketThuc: j + 1 };
    if (c === "$") {
      const n = dong[j + 1];
      if (n === undefined || !RE_SAU_DOLA.test(n)) {
        // "US$ 5", "5$" … : bash giữ nguyên dấu $
        s += c;
        j++;
        continue;
      }
      if (/[1-9]/.test(n)) {
        // tham số vị trí $1…$9: shell không có tham số nên rỗng (như bash)
        j += 2;
        continue;
      }
      return { phuc: "thay-the-trong-ngoac" };
    }
    if (c === "`") return { phuc: "thay-the-trong-ngoac" };
    if (c === "\\" && j + 1 < dong.length) {
      const n = dong[j + 1];
      if (n === "\n") {
        j += 2;
        continue;
      }
      if ('"\\$`'.includes(n)) {
        s += n;
        j += 2;
        continue;
      }
    }
    s += c;
    j++;
  }
  return { phuc: "thieu-ngoac" };
}

/**
 * Tách một dòng lệnh kiểu bash thành các đoạn nối bằng && / || / ; (và xuống dòng).
 * @param {string} dong
 * @param {string} home thư mục nhà (để mở rộng "~")
 * @returns {{phuc: true, lyDo: string} | {doan: Array<{noi: string|null, tu: string[], chuyen: {kieu: string, dich: string}|null}>}}
 */
function tachLinux(dong, home) {
  const doan = [];
  let hienTai = doanMoi(null);
  let tu = null;
  let choChuyen = null;
  const phuc = (lyDo) => ({ phuc: true, lyDo });

  const ketThucTu = () => {
    if (tu === null) return null;
    if (choChuyen) {
      if (hienTai.chuyen) return "nhieu-chuyen-huong";
      hienTai.chuyen = { kieu: choChuyen, dich: tu };
      choChuyen = null;
    } else {
      if (!hienTai.tu.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tu)) return "gan-bien";
      hienTai.tu.push(tu);
    }
    tu = null;
    return null;
  };
  const ketThucDoan = (noiMoi) => {
    const l = ketThucTu();
    if (l) return l;
    if (choChuyen) return "chuyen-huong-thieu-dich";
    if (!hienTai.tu.length) {
      if (hienTai.chuyen) return "chuyen-huong-rong";
      if (noiMoi === "&&" || noiMoi === "||") return "cu-phap";
      return null;
    }
    doan.push(hienTai);
    hienTai = doanMoi(noiMoi);
    return null;
  };

  let i = 0;
  while (i < dong.length) {
    const c = dong[i];
    const n = dong[i + 1];
    let loi = null;
    if (c === " " || c === "\t") {
      loi = ketThucTu();
      i++;
    } else if (c === "\r") {
      i++;
    } else if (c === "\n") {
      loi = ketThucDoan(";");
      i++;
    } else if (c === "#" && tu === null) {
      while (i < dong.length && dong[i] !== "\n") i++;
    } else if (c === "'") {
      const j = dong.indexOf("'", i + 1);
      if (j < 0) return phuc("thieu-ngoac");
      tu = (tu ?? "") + dong.slice(i + 1, j);
      i = j + 1;
    } else if (c === '"') {
      const r = docNgoacKep(dong, i);
      if (r.phuc) return phuc(r.phuc);
      tu = (tu ?? "") + r.giaTri;
      i = r.ketThuc;
    } else if (c === "\\") {
      if (n === undefined) return phuc("cu-phap");
      if (n !== "\n") tu = (tu ?? "") + n;
      i += 2;
    } else if (c === "&") {
      if (n !== "&") return phuc("chay-nen");
      loi = ketThucDoan("&&");
      i += 2;
    } else if (c === "|") {
      if (n !== "|") return phuc("pipe");
      loi = ketThucDoan("||");
      i += 2;
    } else if (c === ";") {
      if (n === ";") return phuc("cu-phap");
      loi = ketThucDoan(";");
      i++;
    } else if (c === ">") {
      if (tu !== null && /^\d+$/.test(tu)) return phuc("chuyen-huong-fd");
      loi = ketThucTu();
      if (choChuyen) return phuc("cu-phap");
      if (n === "&" || n === "|") return phuc("chuyen-huong-fd");
      choChuyen = n === ">" ? ">>" : ">";
      i += n === ">" ? 2 : 1;
    } else if (c === "$" && (n === undefined || /[\s;&|]/.test(n))) {
      // "$" đứng cuối từ ("US$ 5"): chữ thường như trong bash
      tu = (tu ?? "") + c;
      i++;
    } else if (PHUC_LINUX.has(c) || (c === "!" && tu === null)) {
      return phuc(`ky-tu-${c}`);
    } else if (c === "~" && tu === null && (n === undefined || n === "/" || /[\s;&|]/.test(n))) {
      tu = home;
      i++;
    } else {
      tu = (tu ?? "") + c;
      i++;
    }
    if (loi) return phuc(loi);
  }
  const loi = ketThucDoan(null);
  if (loi) return phuc(loi);
  if (hienTai.noi === "&&" || hienTai.noi === "||") return phuc("thieu-lenh-sau-toan-tu");
  return { doan };
}

const boNgoac = (w) => (w.length >= 2 && w.startsWith('"') && w.endsWith('"') ? w.slice(1, -1) : w.replace(/"/g, ""));

/**
 * Tách dòng lệnh kiểu cmd.exe: nối bằng && / || / & / xuống dòng; từ giữ nguyên dấu " trong `tho`.
 * @param {string} dong
 * @returns {{phuc: true, lyDo: string} | {doan: Array<{noi: string|null, tu: string[], tho: string[], chuyen: object|null}>}}
 */
function tachWindows(dong) {
  const doan = [];
  let hienTai = doanMoi(null);
  let tho = null;
  let choChuyen = null;
  const phuc = (lyDo) => ({ phuc: true, lyDo });
  const ketThucTu = () => {
    if (tho === null) return;
    if (choChuyen) {
      hienTai.chuyen = { kieu: choChuyen, dich: boNgoac(tho) };
      choChuyen = null;
    } else {
      hienTai.tho.push(tho);
      hienTai.tu.push(boNgoac(tho));
    }
    tho = null;
  };
  const ketThucDoan = (noiMoi) => {
    ketThucTu();
    if (choChuyen) return "chuyen-huong-thieu-dich";
    if (!hienTai.tu.length) return noiMoi === "&&" || noiMoi === "||" ? "cu-phap" : null;
    doan.push(hienTai);
    hienTai = doanMoi(noiMoi);
    return null;
  };
  let i = 0;
  while (i < dong.length) {
    const c = dong[i];
    const n = dong[i + 1];
    let loi = null;
    if (c === " " || c === "\t" || c === "\r") {
      ketThucTu();
      i++;
    } else if (c === "\n") {
      loi = ketThucDoan("&");
      i++;
    } else if (c === '"') {
      const j = dong.indexOf('"', i + 1);
      if (j < 0) return phuc("thieu-ngoac");
      tho = (tho ?? "") + dong.slice(i, j + 1);
      i = j + 1;
    } else if (c === "&") {
      loi = ketThucDoan(n === "&" ? "&&" : "&");
      i += n === "&" ? 2 : 1;
    } else if (c === "|") {
      if (n !== "|") return phuc("pipe");
      loi = ketThucDoan("||");
      i += 2;
    } else if (c === ">") {
      if (tho !== null && /^\d+$/.test(tho)) return phuc("chuyen-huong-fd");
      ketThucTu();
      if (choChuyen || hienTai.chuyen) return phuc("cu-phap");
      choChuyen = n === ">" ? ">>" : ">";
      i += n === ">" ? 2 : 1;
    } else if ("<%^()!;*?$`".includes(c)) {
      return phuc(`ky-tu-${c}`);
    } else {
      tho = (tho ?? "") + c;
      i++;
    }
    if (loi) return phuc(loi);
  }
  const loi = ketThucDoan(null);
  if (loi) return phuc(loi);
  if (hienTai.noi === "&&" || hienTai.noi === "||") return phuc("thieu-lenh-sau-toan-tu");
  return { doan };
}

// ---------------------------------------------------------------- tắt / khởi động lại máy

const BO_TIEN_TO = new Set(["sudo", "nohup", "exec", "command", "env", "doas", "time"]);
// Tùy chọn của tiền tố có kèm một tham số riêng (sudo -u root …, env -u VAR …).
const TUY_CHON_CO_THAM_SO = { sudo: new Set(["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-T", "-U"]), doas: new Set(["-u", "-C"]), env: new Set(["-u", "-C", "-S"]) };

function boTienTo(tu) {
  let i = 0;
  while (i < tu.length && BO_TIEN_TO.has(tu[i])) {
    const ten = tu[i++];
    const coThamSo = TUY_CHON_CO_THAM_SO[ten];
    while (i < tu.length && (tu[i].startsWith("-") || (ten === "env" && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tu[i])))) {
      if (tu[i] === "--") {
        i++;
        break;
      }
      i += coThamSo?.has(tu[i]) ? 2 : 1;
    }
  }
  return tu.slice(i);
}

function treShutdownLinux(thamSo) {
  const t = thamSo.find((a) => !a.startsWith("-"));
  if (!t || t === "now" || t === "+0" || t === "0") return t ? 0 : 60_000;
  const cong = /^\+?(\d+)$/.exec(t);
  if (cong) return Number(cong[1]) * 60_000;
  return /^\d{1,2}:\d{2}$/.test(t) ? -1 : 60_000;
}

/**
 * Nhận ra lệnh tắt/khởi động lại máy trong các từ của MỘT đoạn lệnh.
 * @param {string[]} tu
 * @param {boolean} windows
 * @returns {{loai: "tat"|"khoi-dong-lai"|"huy", treMs: number, gio?: string}|null}
 *   treMs = -1 nghĩa là hẹn theo giờ "hh:mm" (trường `gio`).
 */
function nhanLenhTatMay(tu, windows) {
  const w = boTienTo(tu);
  if (!w.length) return null;
  const ten = w[0].replace(/^.*[\\/]/, "").toLowerCase().replace(/\.exe$/, "");
  const a = w.slice(1);
  const al = a.map((x) => x.toLowerCase());
  if (windows) {
    if (ten === "stop-computer") return { loai: "tat", treMs: 0 };
    if (ten === "restart-computer") return { loai: "khoi-dong-lai", treMs: 0 };
    if (ten !== "shutdown") return null;
    if (al.some((x) => x === "/a" || x === "-a")) return { loai: "huy", treMs: 0 };
    const iT = al.findIndex((x) => x === "/t" || x === "-t");
    const tre = iT >= 0 && /^\d+$/.test(al[iT + 1] || "") ? Number(al[iT + 1]) * 1000 : 30_000;
    if (al.some((x) => x === "/r" || x === "-r" || x === "/g")) return { loai: "khoi-dong-lai", treMs: tre };
    if (al.some((x) => x === "/s" || x === "-s" || x === "/p" || x === "/sg")) return { loai: "tat", treMs: al.includes("/p") ? 0 : tre };
    return null;
  }
  if (ten === "poweroff" || ten === "halt") return { loai: "tat", treMs: 0 };
  if (ten === "reboot") return { loai: "khoi-dong-lai", treMs: 0 };
  if ((ten === "init" || ten === "telinit") && (al[0] === "0" || al[0] === "6")) return { loai: al[0] === "0" ? "tat" : "khoi-dong-lai", treMs: 0 };
  if (ten === "systemctl") {
    const lenh = al.find((x) => !x.startsWith("-"));
    if (lenh === "poweroff" || lenh === "halt") return { loai: "tat", treMs: 0 };
    if (lenh === "reboot") return { loai: "khoi-dong-lai", treMs: 0 };
    return null;
  }
  if (ten !== "shutdown") return null;
  if (al.includes("-c")) return { loai: "huy", treMs: 0 };
  const loai = al.some((x) => x === "-r" || x === "--reboot") ? "khoi-dong-lai" : "tat";
  const tre = treShutdownLinux(a);
  return tre === -1 ? { loai, treMs: -1, gio: a.find((x) => /^\d{1,2}:\d{2}$/.test(x)) } : { loai, treMs: tre };
}

/**
 * Quét thô một dòng lệnh phức tạp (pipe, script …) để tìm lệnh tắt máy ở đầu một đoạn (bỏ qua chữ trong ngoặc).
 * @param {string} dong
 * @param {boolean} windows
 */
function timLenhTatMay(dong, windows) {
  const khongNgoac = String(dong).replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, " ");
  for (const manh of khongNgoac.split(/[;&|\n(){}]+/)) {
    const tu = manh.trim().split(/\s+/).filter(Boolean);
    const kq = tu.length ? nhanLenhTatMay(tu, windows) : null;
    if (kq) return kq;
  }
  return null;
}

// ---------------------------------------------------------------- lệnh Linux cố định

function cachTen(a, b) {
  const x = a.replace(/^\.+/, "").toLowerCase();
  const y = b.replace(/^\.+/, "").toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function quyenCua(ctx, ban, laThuMuc) {
  if (ban.q) return ban.q;
  if (laThuMuc) {
    if (ban.p === ctx.home) return "drwxr-x---";
    if (ban.p === "/tmp") return "drwxrwxrwt";
    return ban.chu === "root" ? "drwxr-xr-x" : "drwxrwxr-x";
  }
  return ban.chu === "root" ? "-rw-r--r--" : "-rw-rw-r--";
}

function coNguoi(n) {
  const don = ["K", "M", "G", "T"];
  let v = n;
  let i = -1;
  while (v >= 1024 && i < don.length - 1) {
    v /= 1024;
    i++;
  }
  if (i < 0) return String(n);
  return v < 10 ? `${(Math.ceil(v * 10) / 10).toFixed(1)}${don[i]}` : `${Math.ceil(v)}${don[i]}`;
}

function dongDai(ctx, muc, co) {
  const { ban, laThuMuc } = muc;
  const size = laThuMuc ? 4096 : kichThuoc(ban.nd);
  const lienKet = laThuMuc ? 2 + ctx.vfs.con(ban.p).filter((x) => x.laThuMuc).length : 1;
  return {
    cot: [quyenCua(ctx, ban, laThuMuc), String(lienKet), ban.chu, ban.chu, co.h ? coNguoi(size) : String(size), ngayLs(ban.luc, ctx.luc), muc.ten],
    khoi: laThuMuc ? 4 : Math.ceil(size / 4096) * 4,
  };
}

function inBang(dong) {
  if (!dong.length) return [];
  const rong = dong[0].cot.map((_, i) => Math.max(...dong.map((d) => d.cot[i].length)));
  return dong.map((d) => d.cot.map((x, i) => (i === 1 || i === 4 ? x.padStart(rong[i]) : i === 6 ? x : x.padEnd(rong[i]))).join(" "));
}

function tachCo(args, choPhep) {
  const co = {};
  const conLai = [];
  let hetCo = false;
  for (const a of args) {
    if (!hetCo && a === "--") {
      hetCo = true;
      continue;
    }
    if (!hetCo && a.startsWith("-") && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (!choPhep.includes(ch)) return null;
        co[ch] = true;
      }
    } else conLai.push(a);
  }
  return { co, conLai };
}

function lietKeThuMuc(ctx, p, co) {
  let muc = ctx.vfs.con(p).filter((m) => co.a || co.A || !m.ten.startsWith("."));
  muc.sort((x, y) => cachTen(x.ten, y.ten));
  if (co.a) {
    const ban = ctx.vfs.layThuMuc(p);
    const cha = ctx.vfs.layThuMuc(ctx.vfs.cha(p) || p);
    muc = [{ ten: ".", laThuMuc: true, ban }, { ten: "..", laThuMuc: true, ban: cha }, ...muc];
  }
  if (!co.l) return muc.map((m) => m.ten);
  const dong = muc.map((m) => dongDai(ctx, m, co));
  return [`total ${dong.reduce((s, d) => s + d.khoi, 0)}`, ...inBang(dong)];
}

const LENH_LINUX = {
  pwd: {
    kiem: (_k, a, chuyen) => !chuyen && a.every((x) => x === "-L" || x === "-P"),
    chay: (ctx) => ({ output: ctx.cwd, exitCode: 0 }),
  },
  cd: {
    kiem(k, a, chuyen) {
      if (chuyen) return false;
      if (a.length > 1) return true; // "too many arguments" — xử lý cố định được
      const dich = a[0] === undefined ? k.home : a[0] === "-" ? k.cwdTruoc || k.cwd : k.vfs.chuanHoa(a[0], k.cwd, k.home);
      if (k.vfs.laThuMuc(dich)) {
        if (k.coTheDoc && !k.coTheDoc(dich)) return true; // "Permission denied", cwd giữ nguyên
        k.cwdTruoc = k.cwd;
        k.cwd = dich;
        return true;
      }
      return k.vfs.laTep(dich) || k.vfs.laChinhThuc(dich);
    },
    chay(ctx, a) {
      if (a.length > 1) return { output: "bash: cd: too many arguments", exitCode: 1 };
      if (a[0] === "-" && !ctx.cwdTruoc) return { output: "bash: cd: OLDPWD not set", exitCode: 1 };
      const dich = a[0] === undefined ? ctx.home : a[0] === "-" ? ctx.cwdTruoc : ctx.vfs.chuanHoa(a[0], ctx.cwd, ctx.home);
      if (ctx.vfs.laTep(dich)) return { output: `bash: cd: ${a[0]}: Not a directory`, exitCode: 1 };
      if (!ctx.vfs.laThuMuc(dich)) return { output: `bash: cd: ${a[0]}: No such file or directory`, exitCode: 1 };
      if (!ctx.coTheDoc(dich)) return { output: `bash: cd: ${a[0] ?? dich}: Permission denied`, exitCode: 1 };
      ctx.cwdTruoc = ctx.cwd;
      ctx.cwd = dich;
      return { output: a[0] === "-" ? dich : "", exitCode: 0 };
    },
  },
  ls: {
    kiem(k, a, chuyen) {
      const t = tachCo(a, "laAh1");
      if (chuyen || !t) return false;
      const ds = t.conLai.length ? t.conLai : ["."];
      return ds.every((x) => k.vfs.laChinhThuc(k.vfs.chuanHoa(x, k.cwd, k.home)));
    },
    chay(ctx, a) {
      const { co, conLai } = tachCo(a, "laAh1");
      const ds = conLai.length ? conLai : ["."];
      const loi = [];
      const tep = [];
      const thu = [];
      for (const x of ds) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        const cha = ctx.vfs.cha(p);
        if (ctx.vfs.laTep(p) && cha && !ctx.coTheDoc(cha)) loi.push(`ls: cannot access '${x}': Permission denied`);
        else if (ctx.vfs.laTep(p)) tep.push({ x, p });
        else if (ctx.vfs.laThuMuc(p) && !ctx.coTheDoc(p)) loi.push(`ls: cannot open directory '${x}': Permission denied`);
        else if (ctx.vfs.laThuMuc(p)) thu.push({ x, p });
        else loi.push(`ls: cannot access '${x}': No such file or directory`);
      }
      const ra = [...loi];
      if (tep.length) {
        tep.sort((m, n) => cachTen(m.x, n.x));
        if (co.l) ra.push(...inBang(tep.map((t) => dongDai(ctx, { ten: t.x, laThuMuc: false, ban: ctx.vfs.layTep(t.p) }, co))));
        else ra.push(...tep.map((t) => t.x));
      }
      thu.sort((m, n) => cachTen(m.x, n.x));
      const nhieu = tep.length + thu.length + loi.length > 1;
      thu.forEach((t, i) => {
        if (nhieu && (i > 0 || tep.length)) ra.push("");
        if (nhieu) ra.push(`${t.x}:`);
        ra.push(...lietKeThuMuc(ctx, t.p, co));
      });
      return { output: ra.join("\n"), exitCode: loi.length ? 2 : 0 };
    },
  },
  cat: {
    kiem(k, a, chuyen) {
      if (chuyen || !a.length || a.some((x) => x.startsWith("-"))) return false;
      return a.every((x) => {
        const p = k.vfs.chuanHoa(x, k.cwd, k.home);
        return k.vfs.laThuMuc(p) || k.vfs.laChinhThuc(p);
      });
    },
    chay(ctx, a) {
      let ra = "";
      const loi = [];
      for (const x of a) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        if (ctx.vfs.laThuMuc(p)) loi.push(`cat: ${x}: Is a directory`);
        else if (!ctx.vfs.laTep(p)) loi.push(`cat: ${x}: No such file or directory`);
        else if (!ctx.coTheDoc(p)) loi.push(`cat: ${x}: Permission denied`);
        else ra += ctx.vfs.doc(p);
      }
      const phan = [ra.replace(/\n$/, ""), ...loi].filter((s, i) => i > 0 || s);
      return { output: phan.join("\n"), exitCode: loi.length ? 1 : 0 };
    },
  },
  echo: {
    kiem(_k, _a, chuyen) {
      if (!chuyen) return true;
      const d = chuyen.dich;
      return d === "/dev/null" || !/^\/(proc|sys|dev)(\/|$)/.test(d);
    },
    chay(ctx, a, chuyen) {
      let i = 0;
      let xuongDong = true;
      let thoat = false;
      while (i < a.length && /^-[neE]+$/.test(a[i])) {
        if (a[i].includes("n")) xuongDong = false;
        if (a[i].includes("e")) thoat = true;
        if (a[i].includes("E")) thoat = false;
        i++;
      }
      let text = a.slice(i).join(" ");
      if (thoat) text = text.replace(/\\(n|t|\\|r|a)/g, (_m, c) => ({ n: "\n", t: "\t", "\\": "\\", r: "\r", a: "" })[c]);
      if (!chuyen) return { output: text, exitCode: 0 };
      return ghiChuyenHuong(ctx, chuyen, text + (xuongDong ? "\n" : ""));
    },
  },
  mkdir: {
    kiem: (_k, a, chuyen) => !chuyen && !!tachCo(a, "pv") && tachCo(a, "pv").conLai.length > 0,
    chay(ctx, a) {
      const { co, conLai } = tachCo(a, "pv");
      const ra = [];
      let ma = 0;
      for (const x of conLai) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        const baoLoi = (ly) => {
          ra.push(`mkdir: cannot create directory ‘${x}’: ${ly}`);
          ma = 1;
        };
        if (ctx.vfs.tonTai(p)) {
          if (!(co.p && ctx.vfs.laThuMuc(p))) baoLoi("File exists");
          continue;
        }
        const cha = ctx.vfs.cha(p);
        if (!co.p && !ctx.vfs.laThuMuc(cha)) {
          baoLoi(ctx.vfs.laTep(cha) ? "Not a directory" : "No such file or directory");
          continue;
        }
        if (!ctx.coTheGhi(ctx.vfs.toTienGanNhat(cha))) {
          baoLoi("Permission denied");
          continue;
        }
        const kq = ctx.taoThuMuc(p);
        if (!kq.ok) baoLoi("Not a directory");
        else if (co.v) for (const d of kq.taoMoi) ra.push(`mkdir: created directory '${d}'`);
      }
      return { output: ra.join("\n"), exitCode: ma };
    },
  },
  rm: {
    kiem(k, a, chuyen) {
      const t = tachCo(a, "rRfvd");
      if (chuyen || !t || (!t.conLai.length && !t.co.f)) return false;
      return t.conLai.every((x) => {
        const p = k.vfs.chuanHoa(x, k.cwd, k.home);
        return k.vfs.tonTai(p) || k.vfs.laChinhThuc(p);
      });
    },
    chay(ctx, a) {
      const { co, conLai } = tachCo(a, "rRfvd");
      const deQuy = co.r || co.R;
      const ra = [];
      let ma = 0;
      for (const x of conLai) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        const baoLoi = (ly) => {
          ra.push(`rm: cannot remove '${x}': ${ly}`);
          ma = 1;
        };
        if (ctx.vfs.laGoc(p) && deQuy) {
          ra.push("rm: it is dangerous to operate recursively on '/'", "rm: use --no-preserve-root to override this failsafe");
          ma = 1;
          continue;
        }
        if (!ctx.vfs.tonTai(p)) {
          if (!co.f) baoLoi("No such file or directory");
          continue;
        }
        const laThuMuc = ctx.vfs.laThuMuc(p);
        if (laThuMuc && !deQuy) {
          baoLoi("Is a directory");
          continue;
        }
        if (!ctx.coTheXoa(p)) {
          baoLoi("Permission denied");
          continue;
        }
        ctx.xoa(p);
        if (co.v) ra.push(laThuMuc ? `removed directory '${x}'` : `removed '${x}'`);
      }
      return { output: ra.join("\n"), exitCode: ma };
    },
  },
  touch: {
    kiem: (_k, a, chuyen) => !chuyen && a.length > 0 && !a.some((x) => x.startsWith("-")),
    chay(ctx, a) {
      const ra = [];
      for (const x of a) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        if (ctx.vfs.tonTai(p)) {
          const duoc = ctx.vfs.laTep(p) ? ctx.coTheSua(p) : ctx.coTheGhi(p);
          if (!duoc) ra.push(`touch: cannot touch '${x}': Permission denied`);
          else ctx.vfs.cham(p, ctx.luc);
          continue;
        }
        const cha = ctx.vfs.cha(p);
        if (!ctx.vfs.laThuMuc(cha)) ra.push(`touch: cannot touch '${x}': No such file or directory`);
        else if (!ctx.coTheGhi(cha)) ra.push(`touch: cannot touch '${x}': Permission denied`);
        else ctx.ghi(p, "", false);
      }
      return { output: ra.join("\n"), exitCode: ra.length ? 1 : 0 };
    },
  },
  date: { kiem: (_k, a, chuyen) => !chuyen && !a.length, chay: (ctx) => ({ output: dateLinux(ctx.luc), exitCode: 0 }) },
  whoami: { kiem: (_k, a, chuyen) => !chuyen && !a.length, chay: (ctx) => ({ output: ctx.user, exitCode: 0 }) },
  hostname: { kiem: (_k, a, chuyen) => !chuyen && !a.length, chay: (ctx) => ({ output: ctx.hostname, exitCode: 0 }) },
};

function ghiChuyenHuong(ctx, chuyen, noiDung) {
  const d = chuyen.dich;
  const p = ctx.vfs.chuanHoa(d, ctx.cwd, ctx.home);
  if (!ctx.windows && p === "/dev/null") return { output: "", exitCode: 0 };
  const loi = ctx.windows ? (ly) => ({ output: ly, exitCode: 1 }) : (ly) => ({ output: `bash: ${d}: ${ly}`, exitCode: 1 });
  if (ctx.vfs.laThuMuc(p)) return loi(ctx.windows ? "Access is denied." : "Is a directory");
  if (!ctx.vfs.laThuMuc(ctx.vfs.cha(p))) return loi(ctx.windows ? "The system cannot find the path specified." : "No such file or directory");
  const coSan = ctx.vfs.layTep(p);
  const duocGhi = coSan ? ctx.coTheSua(p) : ctx.coTheGhi(ctx.vfs.cha(p));
  if (!duocGhi) return loi(ctx.windows ? "Access is denied." : "Permission denied");
  const kq = ctx.ghi(p, noiDung, chuyen.kieu === ">>");
  if (!kq.ok) return loi(ctx.windows ? "There is not enough space on the disk." : "No space left on device");
  return { output: "", exitCode: 0 };
}

// ---------------------------------------------------------------- lệnh Windows (cmd) cố định

const soCoDau = (n) => n.toLocaleString("en-US");

function dongDir(muc) {
  const ngay = ngayDir(muc.ban.luc);
  if (muc.laThuMuc) return `${ngay}    <DIR>          ${muc.ten}`;
  return `${ngay} ${soCoDau(kichThuoc(muc.ban.nd)).padStart(17)} ${muc.ten}`;
}

function laDuongDanCam(p) {
  return /^[A-Za-z]:\/(windows|program files( \(x86\))?)(\/|$)/i.test(p);
}

const LENH_WINDOWS = {
  cd: {
    kiem(k, a, chuyen) {
      if (chuyen) return false;
      const dich = a.filter((x) => x.toLowerCase() !== "/d").join(" ");
      if (!dich) return true;
      const p = k.vfs.chuanHoa(dich, k.cwd, k.home);
      if (k.vfs.laThuMuc(p)) {
        if (!k.coTheDoc || k.coTheDoc(p)) k.cwd = p;
        return true;
      }
      return k.vfs.laChinhThuc(p);
    },
    chay(ctx, a) {
      const dich = a.filter((x) => x.toLowerCase() !== "/d").join(" ");
      if (!dich) return { output: ctx.vfs.hienThi(ctx.cwd), exitCode: 0 };
      const p = ctx.vfs.chuanHoa(dich, ctx.cwd, ctx.home);
      if (!ctx.vfs.laThuMuc(p)) return { output: ctx.vfs.laTep(p) ? "The directory name is invalid." : "The system cannot find the path specified.", exitCode: 1 };
      if (!ctx.coTheDoc(p)) return { output: "Access is denied.", exitCode: 1 };
      ctx.cwdTruoc = ctx.cwd;
      ctx.cwd = p;
      return { output: "", exitCode: 0 };
    },
  },
  dir: {
    kiem(k, a, chuyen) {
      if (chuyen || a.length > 1 || a.some((x) => x.startsWith("/"))) return false;
      return k.vfs.laChinhThuc(k.vfs.chuanHoa(a[0] || ".", k.cwd, k.home));
    },
    chay(ctx, a) {
      const p = ctx.vfs.chuanHoa(a[0] || ".", ctx.cwd, ctx.home);
      if (!ctx.coTheDoc(ctx.vfs.laTep(p) ? ctx.vfs.cha(p) : p)) return { output: "Access is denied.", exitCode: 1 };
      const dau = [" Volume in drive C has no label.", " Volume Serial Number is 6A2F-1C3D", ""];
      let muc;
      let thuMuc = p;
      if (ctx.vfs.laTep(p)) {
        thuMuc = ctx.vfs.cha(p);
        muc = [{ ten: ctx.vfs.ten(p), laThuMuc: false, ban: ctx.vfs.layTep(p) }];
      } else if (ctx.vfs.laThuMuc(p)) {
        muc = ctx.vfs.con(p).sort((x, y) => cachTen(x.ten, y.ten));
        if (!ctx.vfs.laGoc(p)) {
          const ban = ctx.vfs.layThuMuc(p);
          muc = [{ ten: ".", laThuMuc: true, ban }, { ten: "..", laThuMuc: true, ban: ctx.vfs.layThuMuc(ctx.vfs.cha(p)) || ban }, ...muc];
        }
      } else return { output: [...dau, ` Directory of ${ctx.vfs.hienThi(ctx.vfs.cha(p) || p)}`, "", "File Not Found"].join("\n"), exitCode: 1 };
      const tep = muc.filter((m) => !m.laThuMuc);
      const tong = tep.reduce((s, m) => s + kichThuoc(m.ban.nd), 0);
      return {
        output: [
          ...dau,
          ` Directory of ${ctx.vfs.hienThi(thuMuc)}`,
          "",
          ...muc.map(dongDir),
          `${String(tep.length).padStart(16)} File(s) ${soCoDau(tong).padStart(14)} bytes`,
          `${String(muc.length - tep.length).padStart(16)} Dir(s)  ${soCoDau(42949672960).padStart(14)} bytes free`,
        ].join("\n"),
        exitCode: 0,
      };
    },
  },
  type: {
    kiem(k, a, chuyen) {
      if (chuyen || !a.length || a.some((x) => x.startsWith("/"))) return false;
      return a.every((x) => {
        const p = k.vfs.chuanHoa(x, k.cwd, k.home);
        return k.vfs.laThuMuc(p) || k.vfs.laChinhThuc(p);
      });
    },
    chay(ctx, a) {
      const ra = [];
      let ma = 0;
      for (const x of a) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        if (ctx.vfs.laThuMuc(p) || (ctx.vfs.laTep(p) && !ctx.coTheDoc(p))) {
          ra.push("Access is denied.");
          ma = 1;
        } else if (!ctx.vfs.laTep(p)) {
          ra.push("The system cannot find the file specified.");
          ma = 1;
        } else ra.push(ctx.vfs.doc(p).replace(/\r?\n$/, ""));
      }
      return { output: ra.join("\n"), exitCode: ma };
    },
  },
  echo: {
    kiem: (_k, a) => !(a.length === 1 && /^(on|off)$/i.test(a[0])),
    chay(ctx, _a, chuyen, doan) {
      const text = doan.tho.slice(1).join(" ");
      const noiDung = doan.tu[0].toLowerCase() === "echo." ? "" : text || "ECHO is on.";
      if (!chuyen) return { output: noiDung, exitCode: 0 };
      return ghiChuyenHuong(ctx, chuyen, `${noiDung}\r\n`);
    },
  },
  mkdir: {
    kiem: (_k, a, chuyen) => !chuyen && a.length > 0 && !a.some((x) => x.startsWith("/")),
    chay(ctx, a) {
      const ra = [];
      for (const x of a) {
        const p = ctx.vfs.chuanHoa(x, ctx.cwd, ctx.home);
        if (ctx.vfs.tonTai(p)) ra.push(`A subdirectory or file ${x} already exists.`);
        else if ((laDuongDanCam(p) && !ctx.laRoot) || !ctx.coTheGhi(ctx.vfs.toTienGanNhat(ctx.vfs.cha(p)))) ra.push("Access is denied.");
        else if (!ctx.taoThuMuc(p).ok) ra.push("The system cannot find the path specified.");
      }
      return { output: ra.join("\n"), exitCode: ra.length ? 1 : 0 };
    },
  },
  whoami: { kiem: (_k, a, chuyen) => !chuyen && !a.length, chay: (ctx) => ({ output: `${ctx.hostname.toLowerCase()}\\${ctx.user.toLowerCase()}`, exitCode: 0 }) },
  hostname: { kiem: (_k, a, chuyen) => !chuyen && !a.length, chay: (ctx) => ({ output: ctx.hostname, exitCode: 0 }) },
};
LENH_WINDOWS.chdir = LENH_WINDOWS.cd;
LENH_WINDOWS.md = LENH_WINDOWS.mkdir;
LENH_WINDOWS["echo."] = LENH_WINDOWS.echo;

/**
 * Lệnh shell cố định theo hệ điều hành (null nếu không có).
 * @param {string} ten tên lệnh (từ đầu tiên)
 * @param {boolean} windows
 */
function lenhCoDinh(ten, windows) {
  const bang = windows ? LENH_WINDOWS : LENH_LINUX;
  const k = windows ? String(ten).toLowerCase() : String(ten);
  return Object.prototype.hasOwnProperty.call(bang, k) ? bang[k] : null;
}

module.exports = { tachLinux, tachWindows, nhanLenhTatMay, timLenhTatMay, lenhCoDinh, laDuongDanCam };
