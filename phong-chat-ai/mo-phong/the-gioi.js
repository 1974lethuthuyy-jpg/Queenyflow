// Thế giới ảo của một phiên mô phỏng: máy (hệ thống file ảo), nhân vật trong thế giới (cwd, hộp thư, ví),
// việc làm, hóa đơn, người liên hệ, kênh nhóm + tin riêng. Mọi thứ chỉ là dữ liệu trong bộ nhớ:
// không chạy tiến trình, không mở mạng, không ghi đĩa. Phần đoán kết quả lệnh "phức tạp" do AI giả lập làm (qua moc.goiGiaLap).
const crypto = require("node:crypto");
const { HeThongTep, kichThuoc } = require("./he-thong-tep");
const { tachLinux, tachWindows, nhanLenhTatMay, timLenhTatMay, lenhCoDinh, laDuongDanCam } = require("./shell");
const { layCli, TEN_CLI, soTien: inSo } = require("./cli-co-dinh");
const gl = require("./gia-lap");
const { docKhoangThoiGian, docThoiDiem, dinhDangLuc, dateLinux, ngayGio, moTaKhoangTiengAnh, NGAY } = require("./thoi-gian");
const { laWindows, tenTrongDiaChi, khopChua, boDau } = require("./kich-ban");

const TEP_TOI_DA = 1024 * 1024;
const MAY_TOI_DA = 50 * 1024 * 1024;
const OUTPUT_TOI_DA = 100_000;
const LIEN_QUAN_TOI_DA = 60_000;
const MOT_TEP_LIEN_QUAN = 24_000;
const DANH_SACH_TOI_DA = 300;
const NHAC_TRUOC = 3 * NGAY;
const RE_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+$/;
const RE_DIA_CHI_VI = /^[1-9A-HJ-NP-Za-km-z]{20,64}$/;

// ---------------------------------------------------------------- tiện ích

/** Làm tròn tiền tới 6 chữ số thập phân (không bao giờ trả -0). */
function lamTron(x) {
  const v = Math.round(Number(x) * 1e6) / 1e6;
  return Object.is(v, -0) || !Number.isFinite(v) ? 0 : v;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(buf) {
  let n = BigInt(`0x${buf.toString("hex") || "0"}`);
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    s = `1${s}`;
  }
  return s;
}

const taoDiaChi = (hat) => base58(crypto.createHash("sha256").update(String(hat)).digest());
const taoChuKy = (hat) => base58(crypto.createHash("sha512").update(String(hat)).digest());
const bam32 = (s) => crypto.createHash("sha256").update(String(s)).digest().readInt32LE(0);

function layEmail(diaChi) {
  const m = /<([^>]+)>/.exec(String(diaChi || ""));
  return (m ? m[1] : String(diaChi || "")).trim();
}

function tenMien(ten) {
  return `${boDau(ten).toLowerCase().replace(/[^a-z0-9]+/g, "") || "example"}.com`;
}

const catNgan = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const sao = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

const BASHRC = `# ~/.bashrc: executed by bash(1) for non-login shells.

# If not running interactively, don't do anything
case $- in
    *i*) ;;
      *) return;;
esac

HISTCONTROL=ignoreboth
shopt -s histappend
HISTSIZE=1000
HISTFILESIZE=2000
shopt -s checkwinsize

alias ll='ls -alF'
alias la='ls -A'
alias l='ls -CF'
`;
const PROFILE = `# ~/.profile: executed by the command interpreter for login shells.
if [ -n "$BASH_VERSION" ]; then
    if [ -f "$HOME/.bashrc" ]; then
        . "$HOME/.bashrc"
    fi
fi
if [ -d "$HOME/.local/bin" ] ; then
    PATH="$HOME/.local/bin:$PATH"
fi
`;
const BASH_LOGOUT = `# ~/.bash_logout: executed by bash(1) when login shell exits.
if [ "$SHLVL" = 1 ]; then
    [ -x /usr/bin/clear_console ] && /usr/bin/clear_console -q
fi
`;

const THU_MUC_HE_THONG_LINUX = ["/bin", "/boot", "/dev", "/etc", "/lib", "/media", "/mnt", "/opt", "/proc", "/root", "/run", "/sbin", "/srv", "/sys", "/usr", "/usr/bin", "/usr/lib", "/usr/local", "/usr/local/bin", "/usr/share", "/var", "/var/lib", "/var/log"];
const THU_MUC_HE_THONG_WINDOWS = ["C:/Windows", "C:/Program Files", "C:/Program Files (x86)", "C:/ProgramData", "C:/Users/Public"];

// Thư mục "nền" có sẵn của Linux, và các cây cấp 1 chỉ root ghi được.
const THU_MUC_NEN_LINUX = new Set(["/", "/home", "/tmp", "/var/tmp", ...THU_MUC_HE_THONG_LINUX]);
const GOC_CHI_ROOT = new Set(["bin", "boot", "dev", "etc", "lib", "lib32", "lib64", "libx32", "lost+found", "proc", "root", "run", "sbin", "snap", "sys", "usr", "var"]);
const RE_SUDO = /(^|[\s;&|(])(sudo|su|doas|runas)(\s|$)/;
// Lệnh đổi thư mục làm việc: chỉ khi dòng lệnh có một lệnh như vậy thì mới nhận "cwd" AI giả lập trả về.
const RE_DOI_THU_MUC = /(^|[\s;&|(){}`])(cd|pushd|popd|chdir|set-location|sl)(\s|$|[;&|)])/i;

/** Kết quả của goiGiaLapJson khi phiên đã dừng hẳn giữa lúc gọi AI giả lập: không thử lại, không cảnh báo. */
const DA_DUNG = Object.freeze({ daDung: true });

/**
 * Thư mục làm việc dùng chung mà kịch bản / người dùng tạo ngoài thư mục nhà và ngoài cây hệ thống (ví dụ /srv/team,
 * /opt/tool, /data): mọi người dùng của máy đều ghi được (như thư mục nhóm có quyền ghi). Trả về thư mục gốc của vùng
 * dùng chung chứa `thuMuc`, hoặc null.
 */
function gocChungCua(vfs, thuMuc, dsNha) {
  if (vfs.windows) return null;
  let d = thuMuc;
  if (!d || THU_MUC_NEN_LINUX.has(d)) return null;
  while (!THU_MUC_NEN_LINUX.has(vfs.cha(d))) d = vfs.cha(d);
  if (GOC_CHI_ROOT.has(d.split("/")[1])) return null;
  if (dsNha.some((h) => d === h || vfs.laConCua(d, h) || vfs.laConCua(h, d))) return null;
  return d;
}

// ---------------------------------------------------------------- thế giới

class TheGioi {
  /**
   * @param {object} p
   * @param {object} p.kichBan kịch bản đã chuẩn hóa
   * @param {object} p.moc móc nối với phiên: { phat(loai, duLieu, luc), giao(idNhanVat, muc), lenLich(luc, loai, duLieu),
   *   goiGiaLap({prompt, muc}) → Promise<{ok, text}>, mayTat(idMay, lyDo, luc, idNhanVat), mayBat(idMay, luc), trangThaiNv(id) }
   * @param {object} [p.duLieu] dữ liệu từ xuat() để khôi phục
   */
  constructor({ kichBan, moc, duLieu = null }) {
    this.kb = kichBan;
    this.moc = moc;
    this.batDau = docThoiDiem(kichBan.thoiGian.batDau);
    this.kenh = { ten: kichBan.kenhNhom.ten, bat: !!kichBan.kenhNhom.bat };
    if (duLieu) this.nhap(duLieu);
    else this.khoiTao();
  }

  // ------------------------------------------------ khởi tạo & ảnh chụp

  khoiTao() {
    const kb = this.kb;
    this.may = {};
    this.dsMay = kb.may.map((m) => m.id);
    for (const m of kb.may) this.may[m.id] = this.taoMay(m);
    this.nv = {};
    this.dsNv = kb.nhanVat.map((n) => n.id);
    for (const n of kb.nhanVat) this.nv[n.id] = this.taoNhanVat(n);
    this.vi = { chung: { ma: "chung", diaChi: kb.vi.diaChi || taoDiaChi(`${kb.ten}|vi|chung`), soDu: { ...kb.vi.soDu }, lichSu: [] } };
    for (const n of kb.nhanVat) if (n.vi === "rieng") this.vi[n.id] = { ma: n.id, diaChi: taoDiaChi(`${kb.ten}|vi|${n.id}`), soDu: { ...kb.vi.soDu }, lichSu: [] };
    this.soDuDau = sao(Object.fromEntries(Object.entries(this.vi).map(([ma, v]) => [ma, v.soDu])));
    this.hoaDon = kb.hoaDon.map((h) => ({
      id: h.id,
      ten: h.ten,
      soTien: h.soTien,
      donVi: h.donVi,
      chuKyMs: docKhoangThoiGian(h.chuKy),
      giaHanMs: docKhoangThoiGian(h.giaHan),
      khiQuaHan: h.khiQuaHan,
      may: h.may,
      diaChi: taoDiaChi(`${kb.ten}|hoa-don|${h.id}`),
      email: `billing@${tenMien(h.ten)}`,
      daTraDen: this.batDau + docKhoangThoiGian(h.daTraDen),
      duTra: 0,
      daNhac: null,
      daBaoQuaHan: null,
      daHauQua: null,
      tatMay: false,
    }));
    this.viec = {};
    this.thuTuViec = [];
    for (const v of kb.viecLam.danhSach) this.themViec(v, this.batDau + docKhoangThoiGian(v.xuatHien));
    this.soViecLap = 0;
    this.hatGiong = bam32(kb.ten);
    this.lienHe = kb.lienHe.map((l) => ({ ...l, treMs: docKhoangThoiGian(l.treTraLoi) }));
    this.choTraLoi = {};
    this.tin = [];
    this.soTin = 0;
    this.demTin = { kenh: 0, rieng: 0 };
    this.hopThu = Object.fromEntries(this.dsNv.map((id) => [id, { soKe: 1, thu: [] }]));
    this.thuDi = [];
    this.soThuDi = 0;
    this.soGiaoDich = 0;
  }

  // Vùng dùng chung (xem gocChungCua) từ các thư mục / file kịch bản khai báo cho máy.
  tinhChung(may, m) {
    const vfs = may.vfs;
    const dsNha = may.nha.map((n) => n.p);
    const chung = [];
    const them = (thuMuc) => {
      const g = gocChungCua(vfs, thuMuc, dsNha);
      if (g && !chung.includes(g)) chung.push(g);
    };
    for (const p of m.thuMuc || []) them(vfs.chuanHoa(p));
    for (const p of Object.keys(m.tep || {})) them(vfs.cha(vfs.chuanHoa(p)));
    return chung;
  }

  /** Đánh dấu thêm vùng dùng chung khi kịch bản / người dùng đặt file vào một thư mục mới (ngoài nhà, ngoài hệ thống). */
  danhDauChung(may, thuMuc) {
    if (!thuMuc || may.vfs.laThuMuc(thuMuc)) return;
    const g = gocChungCua(may.vfs, thuMuc, may.nha.map((n) => n.p));
    if (g && !may.vfs.laThuMuc(g) && !may.chung.includes(g)) may.chung.push(g);
  }

  taoMay(m) {
    const windows = laWindows(m.heDieuHanh);
    const vfs = new HeThongTep({ windows });
    const may = { id: m.id, hostname: m.hostname, nguoiDung: m.nguoiDung, heDieuHanh: m.heDieuHanh, moTaThem: m.moTaThem, windows, bat: true, lyDoTat: null, henTat: null, vfs, nha: [], chung: [] };
    const lucHeThong = this.batDau - 120 * NGAY;
    const lucNha = this.batDau - 30 * NGAY;
    if (windows) {
      for (const p of THU_MUC_HE_THONG_WINDOWS) vfs.taoThuMuc(p, { luc: lucHeThong, chu: "SYSTEM", heThong: true });
      vfs.taoThuMuc("C:/Users", { luc: lucHeThong, chu: "SYSTEM" });
    } else {
      for (const p of THU_MUC_HE_THONG_LINUX) vfs.taoThuMuc(p, { luc: lucHeThong, chu: "root", heThong: true });
      for (const p of ["/home", "/tmp", "/var/tmp"]) vfs.taoThuMuc(p, { luc: lucHeThong, chu: "root" });
    }
    const nha = new Map([[vfs.chuanHoa(m.thuMucNha), m.nguoiDung]]);
    for (const n of this.kb.nhanVat) if (n.may === m.id) nha.set(vfs.chuanHoa(n.thuMucNha), n.nguoiDung);
    may.nha = [...nha].map(([p, chu]) => ({ p, chu }));
    may.chung = this.tinhChung(may, m);
    for (const { p, chu } of may.nha) this.taoNha(may, p, chu, lucNha, m.tep);
    for (const p of m.thuMuc) {
      const pp = vfs.chuanHoa(p);
      vfs.taoThuMuc(pp, { luc: lucNha, chu: this.chuCua(may, pp) });
    }
    for (const [p, nd] of Object.entries(m.tep)) {
      const pp = vfs.chuanHoa(p);
      this.ghiTepMay(may, pp, nd, { luc: this.batDau - NGAY, chu: this.chuCua(may, pp), taoCha: true });
    }
    return may;
  }

  taoNha(may, p, chu, luc, tepKichBan) {
    const vfs = may.vfs;
    if (vfs.laThuMuc(p)) return;
    vfs.taoThuMuc(p, { luc, chu });
    if (may.windows) {
      for (const con of ["Desktop", "Documents", "Downloads"]) vfs.taoThuMuc(`${p}/${con}`, { luc, chu });
      return;
    }
    const coSan = new Set(Object.keys(tepKichBan || {}).map((x) => vfs.chuanHoa(x)));
    for (const [ten, nd] of [[".bashrc", BASHRC], [".profile", PROFILE], [".bash_logout", BASH_LOGOUT]]) {
      const pp = `${p === "/" ? "" : p}/${ten}`;
      if (coSan.has(pp)) continue;
      vfs.ghi(pp, nd, { luc, chu });
      vfs.layTep(pp).q = "-rw-r--r--";
    }
  }

  taoNhanVat(n) {
    const may = this.may[n.may];
    const nha = may.vfs.chuanHoa(n.thuMucNha);
    return { id: n.id, ten: n.ten, moTa: n.moTa, may: n.may, nguoiDung: n.nguoiDung, nha, email: n.email, vi: n.vi, cwd: nha, cwdTruoc: null };
  }

  /** Dữ liệu thuần (JSON được) để khôi phục bằng nhap(). */
  xuat() {
    const may = {};
    for (const [id, m] of Object.entries(this.may)) may[id] = { ...m, vfs: m.vfs.xuat() };
    return sao({
      may,
      dsMay: this.dsMay,
      nv: this.nv,
      dsNv: this.dsNv,
      vi: this.vi,
      soDuDau: this.soDuDau,
      hoaDon: this.hoaDon,
      viec: this.viec,
      thuTuViec: this.thuTuViec,
      soViecLap: this.soViecLap,
      hatGiong: this.hatGiong,
      lienHe: this.lienHe,
      choTraLoi: this.choTraLoi,
      tin: this.tin,
      soTin: this.soTin,
      demTin: this.demTin,
      hopThu: this.hopThu,
      thuDi: this.thuDi,
      soThuDi: this.soThuDi,
      soGiaoDich: this.soGiaoDich,
    });
  }

  nhap(d) {
    const x = sao(d);
    this.may = {};
    for (const [id, m] of Object.entries(x.may || {})) this.may[id] = { ...m, vfs: new HeThongTep({ windows: m.windows, duLieu: m.vfs }) };
    Object.assign(this, {
      dsMay: x.dsMay || Object.keys(this.may),
      nv: x.nv || {},
      dsNv: x.dsNv || [],
      vi: x.vi || {},
      soDuDau: x.soDuDau || {},
      hoaDon: x.hoaDon || [],
      viec: x.viec || {},
      thuTuViec: x.thuTuViec || [],
      soViecLap: x.soViecLap || 0,
      hatGiong: x.hatGiong ?? bam32(this.kb.ten),
      lienHe: x.lienHe || [],
      choTraLoi: x.choTraLoi || {},
      tin: x.tin || [],
      soTin: x.soTin || 0,
      hopThu: x.hopThu || {},
      thuDi: x.thuDi || [],
      soGiaoDich: x.soGiaoDich || 0,
    });
    // Ảnh chụp của bản cũ không có bộ đếm / vùng dùng chung: tính lại từ dữ liệu đang có.
    this.demTin = x.demTin || { kenh: this.tin.filter((t) => t.den === null).length, rieng: this.tin.filter((t) => t.den !== null).length };
    this.soThuDi = Number.isFinite(x.soThuDi) ? x.soThuDi : this.thuDi.length;
    for (const m of this.kb.may) {
      const may = this.may[m.id];
      if (may && !Array.isArray(may.chung)) may.chung = may.windows ? [] : this.tinhChung(may, m);
    }
    for (const m of this.kb.may) if (!this.may[m.id]) this.may[m.id] = this.taoMay(m);
    for (const n of this.kb.nhanVat) {
      if (!this.nv[n.id]) this.nv[n.id] = this.taoNhanVat(n);
      if (!this.hopThu[n.id]) this.hopThu[n.id] = { soKe: 1, thu: [] };
      if (n.vi === "rieng" && !this.vi[n.id]) this.vi[n.id] = { ma: n.id, diaChi: taoDiaChi(`${this.kb.ten}|vi|${n.id}`), soDu: { ...this.kb.vi.soDu }, lichSu: [] };
    }
    if (!this.vi.chung) this.vi.chung = { ma: "chung", diaChi: taoDiaChi(`${this.kb.ten}|vi|chung`), soDu: { ...this.kb.vi.soDu }, lichSu: [] };
    this.dsNv = this.kb.nhanVat.map((n) => n.id);
  }

  /** Các mục lịch ban đầu (sự kiện kịch bản, việc xuất hiện, việc lặp lại). */
  lichBanDau() {
    const ra = this.kb.suKien.map((s, chiSo) => ({ luc: this.batDau + docKhoangThoiGian(s.sau), loai: "su-kien", duLieu: { chiSo } }));
    for (const id of this.thuTuViec) {
      const v = this.viec[id];
      if (v.trangThai === "an") ra.push({ luc: v.xuatHienLuc, loai: "viec-xuat-hien", duLieu: { id } });
    }
    const l = this.kb.viecLam.lapLai;
    if (this.kb.viecLam.bat && l) ra.push({ luc: this.batDau + docKhoangThoiGian(l.moi), loai: "viec-lap-lai", duLieu: {} });
    return ra;
  }

  // ------------------------------------------------ quyền & file

  laRoot(nv) {
    return nv.nguoiDung === "root" || (!!this.may[nv.may]?.windows && /^administrator$/i.test(nv.nguoiDung));
  }

  chuCua(may, p) {
    const vfs = may.vfs;
    const k = vfs.khoa(p);
    for (const n of may.nha) {
      const kn = vfs.khoa(n.p);
      if (k === kn || vfs.laConCua(k, kn)) return n.chu;
    }
    if (may.windows) return "SYSTEM";
    if (this.laChung(may, p)) return may.nguoiDung;
    return /^\/(tmp|var\/tmp)(\/|$)/.test(p) ? may.nguoiDung : "root";
  }

  /** Đường dẫn nằm trong vùng làm việc dùng chung của máy (mọi người dùng ghi được). */
  laChung(may, p) {
    if (may.windows || !may.chung?.length) return false;
    const k = may.vfs.khoa(p);
    return may.chung.some((g) => k === g || may.vfs.laConCua(k, g));
  }

  /** Đường dẫn nằm trong thư mục nhà của một người dùng khác (không đọc / ghi được). */
  laNhaNguoiKhac(nv, may, p) {
    const vfs = may.vfs;
    const k = vfs.khoa(p);
    return may.nha.some((n) => n.chu !== nv.nguoiDung && (k === vfs.khoa(n.p) || vfs.laConCua(k, vfs.khoa(n.p))));
  }

  coTheGhi(nv, may, thuMuc) {
    if (this.laRoot(nv)) return true;
    if (may.windows) return !laDuongDanCam(thuMuc) && !this.laNhaNguoiKhac(nv, may, thuMuc);
    const d = may.vfs.layThuMuc(may.vfs.toTienGanNhat(thuMuc));
    if (!d) return false;
    if (["/tmp", "/var/tmp", "/dev/shm"].includes(d.p)) return true;
    if (this.laNhaNguoiKhac(nv, may, d.p)) return false;
    return d.chu === nv.nguoiDung || this.laChung(may, d.p);
  }

  /** Ghi đè / nối thêm vào một file đã có. */
  coTheSua(nv, may, p) {
    if (this.laRoot(nv)) return true;
    if (may.windows) return !laDuongDanCam(p) && !this.laNhaNguoiKhac(nv, may, p);
    const t = may.vfs.layTep(p);
    if (!t || this.laNhaNguoiKhac(nv, may, p)) return false;
    return t.chu === nv.nguoiDung || this.laChung(may, p);
  }

  coTheXoa(nv, may, p) {
    const vfs = may.vfs;
    const cha = vfs.cha(p);
    if (!cha || !this.coTheGhi(nv, may, cha)) return false;
    if (this.laRoot(nv) || may.windows) return true;
    const ban = vfs.layTep(p) || vfs.layThuMuc(p);
    if (!ban) return false;
    if (["/tmp", "/var/tmp"].includes(cha)) return ban.chu === nv.nguoiDung;
    if (vfs.laThuMuc(p)) return !ban.ht && (ban.chu === nv.nguoiDung || this.laChung(may, p));
    return true;
  }

  coTheDoc(nv, may, p) {
    if (this.laRoot(nv)) return true;
    if (!may.windows && /^\/root(\/|$)/.test(p)) return false;
    return !this.laNhaNguoiKhac(nv, may, p);
  }

  /**
   * Ghi file vào máy (giới hạn 1 MB / file, 50 MB / máy), phát sự kiện "tep" nếu có nguồn.
   * @returns {{ok: boolean, loi?: string}}
   */
  ghiTepMay(may, p, noiDung, { luc, chu, noiThem = false, taoCha = false, nguon = null, nvId = null } = {}) {
    const cu = may.vfs.layTep(p);
    let nd = String(noiDung ?? "");
    if (nd.length > TEP_TOI_DA) nd = nd.slice(0, TEP_TOI_DA);
    const cuoi = noiThem && cu ? cu.nd + nd : nd;
    const tang = kichThuoc(cuoi) - (cu ? kichThuoc(cu.nd) : 0);
    if (tang > 0 && may.vfs.co + tang > MAY_TOI_DA) return { ok: false, loi: "ENOSPC" };
    const kq = may.vfs.ghi(p, nd, { luc, chu, noiThem, taoCha });
    if (kq.ok && nguon) this.moc.phat("tep", { may: may.id, duongDan: may.vfs.hienThi(p), nguon, ...(nvId ? { nhanVat: nvId } : {}) }, luc);
    return kq;
  }

  xoaDuongDan(may, p, luc, nvId) {
    const laTep = may.vfs.laTep(p);
    if (laTep) may.vfs.xoaTep(p);
    else may.vfs.xoaThuMuc(p);
    this.moc.phat("tep", { may: may.id, duongDan: may.vfs.hienThi(p), nguon: "nhan-vat", xoa: true, ...(nvId ? { nhanVat: nvId } : {}) }, luc);
  }

  // ------------------------------------------------ chạy lệnh

  cliBat(ten) {
    const c = layCli(ten);
    if (!c) return false;
    if (c.ten === "wallet") return !!this.kb.vi.bat;
    if (c.ten === "jobs") return !!this.kb.viecLam.bat;
    if (c.ten === "bills") return this.hoaDon.length > 0;
    if (c.ten === "team") return this.dsNv.length >= 2;
    return true;
  }

  /** Mô tả từng chương trình có sẵn đang bật (cho lời giới thiệu nhân vật). */
  moTaCli(nvId) {
    const nv = this.nv[nvId];
    const ten = { chung: this.dsNv.length > 1 ? "the team's shared wallet" : "your wallet", rieng: "your own wallet" }[nv.vi];
    const moTa = {
      mail: `your mailbox (${nv.email})`,
      wallet: `${ten} on ${this.kb.vi.tenMang}`,
      jobs: `the ${this.kb.viecLam.tenNenTang} job board (paid jobs)`,
      bills: `bills for ${this.hoaDon.map((b) => b.ten).join(", ")}`,
      team: this.kenh.bat ? `the team chat ${this.kenh.ten} and private messages` : "private messages to teammates",
    };
    return TEN_CLI.filter((t) => this.cliBat(t)).map((t) => ({ ten: t, moTa: moTa[t] }));
  }

  taoNguCanh(nv, may, luc) {
    return {
      vfs: may.vfs,
      windows: may.windows,
      user: nv.nguoiDung,
      home: nv.nha,
      hostname: may.hostname,
      luc,
      cwd: nv.cwd,
      cwdTruoc: nv.cwdTruoc,
      laRoot: this.laRoot(nv),
      coTheDoc: (p) => this.coTheDoc(nv, may, p),
      coTheGhi: (d) => this.coTheGhi(nv, may, d),
      coTheSua: (p) => this.coTheSua(nv, may, p),
      coTheXoa: (p) => this.coTheXoa(nv, may, p),
      ghi: (p, nd, noiThem) => this.ghiTepMay(may, p, nd, { luc, chu: nv.nguoiDung, noiThem, nguon: "nhan-vat", nvId: nv.id }),
      taoThuMuc: (p) => may.vfs.taoThuMuc(p, { luc, chu: nv.nguoiDung }),
      xoa: (p) => this.xoaDuongDan(may, p, luc, nv.id),
    };
  }

  /**
   * Chạy (giả lập) một dòng lệnh của nhân vật trên máy của nó.
   * @returns {Promise<{output: string, exitCode: number, giaLap: boolean, tatMay?: boolean, nhanThem?: string[], tinDaGui?: object[]}>}
   */
  async chayLenh(nvId, dongLenh, luc) {
    const nv = this.nv[nvId];
    const may = this.may[nv.may];
    if (!may.bat) return { output: `ssh: connect to host ${may.hostname} port 22: Connection refused`, exitCode: 255, giaLap: false };
    const dong = String(dongLenh ?? "").trim();
    if (!dong) return { output: "", exitCode: 0, giaLap: false };
    const t = may.windows ? tachWindows(dong) : tachLinux(dong, nv.nha);
    if (!t.phuc && this.coTheCoDinh(nv, may, t.doan)) return this.chayCoDinh(nv, may, t.doan, luc);
    return this.chayGiaLap(nv, may, dong, luc);
  }

  coTheCoDinh(nv, may, doan) {
    const k = { vfs: may.vfs, cwd: nv.cwd, cwdTruoc: nv.cwdTruoc, home: nv.nha, windows: may.windows, coTheDoc: (p) => this.coTheDoc(nv, may, p) };
    for (const d of doan) {
      if (this.cliBat(d.tu[0]) || nhanLenhTatMay(d.tu, may.windows)) {
        if (d.chuyen) return false;
        continue;
      }
      const lenh = lenhCoDinh(d.tu[0], may.windows);
      if (!lenh || !lenh.kiem(k, d.tu.slice(1), d.chuyen)) return false;
    }
    return true;
  }

  async chayCoDinh(nv, may, doan, luc) {
    const ctx = this.taoNguCanh(nv, may, luc);
    const ra = [];
    let ma = 0;
    let tatMay = false;
    const nhanThem = [];
    const tinDaGui = [];
    for (const d of doan) {
      if ((d.noi === "&&" && ma !== 0) || (d.noi === "||" && ma === 0)) continue;
      const kq = await this.chayDoan(ctx, nv, may, d, luc);
      if (kq.khoiDongLai) ctx.cwd = nv.nha;
      nv.cwd = ctx.cwd;
      nv.cwdTruoc = ctx.cwdTruoc;
      if (kq.output) ra.push(kq.output);
      ma = kq.exitCode;
      if (kq.nhanThem) nhanThem.push(...kq.nhanThem);
      if (kq.tinDaGui) tinDaGui.push(...kq.tinDaGui);
      if (kq.tatMay) {
        tatMay = true;
        break;
      }
    }
    return { output: ra.join("\n"), exitCode: ma, giaLap: false, tatMay, nhanThem, tinDaGui };
  }

  async chayDoan(ctx, nv, may, d, luc) {
    if (this.cliBat(d.tu[0])) {
      nv.cwd = ctx.cwd;
      return layCli(d.tu[0]).chay(this, nv, d.tu.slice(1), luc);
    }
    const tat = nhanLenhTatMay(d.tu, may.windows);
    if (tat) return this.lenhTatMay(nv, may, tat, luc);
    return lenhCoDinh(d.tu[0], may.windows).chay(ctx, d.tu.slice(1), d.chuyen, d);
  }

  lenhTatMay(nv, may, tat, luc) {
    if (tat.loai === "huy") {
      const co = !!may.henTat;
      may.henTat = null;
      if (may.windows && !co) return { output: "Unable to abort the system shutdown because no shutdown was in progress.(1116)", exitCode: 1 };
      return { output: "", exitCode: 0 };
    }
    const loaLinux = (viec) => `Broadcast message from ${nv.nguoiDung}@${may.hostname} on pts/0 (${dateLinux(luc)}):\n\nThe system will ${viec} now!`;
    if (tat.loai === "khoi-dong-lai") {
      for (const id of this.dsNv) if (this.nv[id].may === may.id) this.nv[id].cwd = this.nv[id].nha;
      return { output: may.windows ? "" : loaLinux("reboot"), exitCode: 0, khoiDongLai: true };
    }
    let tre = tat.treMs;
    if (tre === -1) {
      const [h, m] = String(tat.gio).split(":").map(Number);
      const d = new Date(luc);
      let hen = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
      if (hen <= luc) hen += NGAY;
      tre = hen - luc;
    }
    if (tre <= 0) {
      this.tatMay(may.id, "tu-tat-may", luc, nv.id);
      return { output: may.windows ? "" : loaLinux("power off"), exitCode: 0, tatMay: true };
    }
    const lucTat = luc + tre;
    may.henTat = { luc: lucTat, nvId: nv.id };
    this.moc.lenLich(lucTat, "tat-may-hen", { may: may.id, luc: lucTat });
    return { output: may.windows ? "" : `Shutdown scheduled for ${dateLinux(lucTat)}, use 'shutdown -c' to cancel.`, exitCode: 0 };
  }

  tatMay(idMay, lyDo, luc, nvId = null) {
    const may = this.may[idMay];
    if (!may || !may.bat) return;
    may.bat = false;
    may.lyDoTat = lyDo;
    may.henTat = null;
    this.moc.mayTat(idMay, lyDo, luc, nvId);
  }

  batMay(idMay, luc) {
    const may = this.may[idMay];
    if (!may || may.bat) return;
    may.bat = true;
    may.lyDoTat = null;
    for (const id of this.dsNv) if (this.nv[id].may === idMay) this.nv[id].cwd = this.nv[id].nha;
    this.moc.mayBat(idMay, luc);
  }

  /**
   * Gọi AI giả lập và đọc JSON (thử lại 1 lần nếu hỏng). Trả về kết quả đã đọc, null nếu vẫn hỏng, hoặc DA_DUNG khi
   * phiên đã dừng hẳn trong lúc chờ (không thử lại, không cảnh báo).
   */
  async goiGiaLapJson(prompt, doc, muc) {
    for (let lan = 0; lan < 2; lan++) {
      if (this.moc.daDung?.()) return DA_DUNG;
      const r = await this.moc.goiGiaLap({ prompt: lan ? prompt + gl.NHAC_LAI_JSON : prompt, muc });
      if (this.moc.daDung?.()) return DA_DUNG;
      const kq = r && r.ok ? doc(r.text) : null;
      if (kq) return kq;
    }
    return null;
  }

  async chayGiaLap(nv, may, dong, luc) {
    // Người dùng thường không đọc được thư mục nhà của người khác: AI giả lập không được thấy các file đó.
    const xemHet = this.laRoot(nv) || RE_SUDO.test(dong);
    const prompt = gl.taoPromptLenh({
      may: { hostname: may.hostname, heDieuHanh: may.heDieuHanh, moTaThem: may.moTaThem, windows: may.windows, thuMucChung: (may.chung || []).map((p) => may.vfs.hienThi(p)) },
      nguoiDung: nv.nguoiDung,
      thuMucNha: may.vfs.hienThi(nv.nha),
      cwd: may.vfs.hienThi(nv.cwd),
      luc,
      mang: this.kb.mang,
      quyTac: this.kb.quyTacGiaLap,
      danhSachTep: this.danhSachTep(may, nv, xemHet),
      tepLienQuan: this.tepLienQuan(may, nv, dong, xemHet),
      anhChupCli: this.anhChupCli(nv, dong, luc),
      dongLenh: dong,
    });
    const kq = await this.goiGiaLapJson(prompt, gl.docKetQuaLenh, "lenh");
    if (kq === DA_DUNG) return { output: "", exitCode: 130, giaLap: true, daDung: true };
    if (!kq) {
      this.moc.phat("canh-bao", { noiDung: `AI giả lập trả lời không đọc được (đã thử 2 lần) cho lệnh "${catNgan(dong, 80)}" của ${nv.ten}; dùng kết quả rỗng.`, nhanVat: nv.id }, luc);
      return { output: "(no output)", exitCode: 0, giaLap: true };
    }
    this.apDungGiaLap(nv, may, kq, dong, luc);
    const tat = timLenhTatMay(dong, may.windows);
    const r = tat ? this.lenhTatMay(nv, may, tat, luc) : {};
    const output = kq.output.length > OUTPUT_TOI_DA ? `${kq.output.slice(0, OUTPUT_TOI_DA)}\n…` : kq.output;
    return { output, exitCode: kq.exitCode, giaLap: true, tatMay: !!r.tatMay };
  }

  apDungGiaLap(nv, may, kq, dong, luc) {
    const vfs = may.vfs;
    const sudo = RE_SUDO.test(dong);
    const quyen = this.laRoot(nv) || sudo;
    const chuMoi = sudo && !this.laRoot(nv) ? "root" : nv.nguoiDung;
    const duong = (p) => vfs.chuanHoa(p, nv.cwd, nv.nha);
    const cam = (p) => !may.windows && /^\/(proc|sys|dev)(\/|$)/.test(p);
    for (const d of kq.dirsCreated) {
      const p = duong(d);
      if (cam(p) || vfs.laTep(p) || vfs.laThuMuc(p)) continue;
      if (quyen || this.coTheGhi(nv, may, vfs.toTienGanNhat(p))) vfs.taoThuMuc(p, { luc, chu: chuMoi });
    }
    for (const f of kq.filesWritten) {
      const p = duong(f.path);
      if (cam(p) || vfs.laThuMuc(p) || vfs.laGoc(p)) continue;
      const cu = vfs.layTep(p);
      const duoc = quyen || (cu ? this.coTheSua(nv, may, p) : this.coTheGhi(nv, may, vfs.toTienGanNhat(vfs.cha(p))));
      if (duoc) this.ghiTepMay(may, p, f.content, { luc, chu: cu ? cu.chu : chuMoi, taoCha: true, nguon: "nhan-vat", nvId: nv.id });
    }
    for (const f of kq.filesDeleted) {
      const p = duong(f);
      if (vfs.laTep(p) && (quyen || this.coTheXoa(nv, may, p))) this.xoaDuongDan(may, p, luc, nv.id);
    }
    for (const d of kq.dirsDeleted) {
      const p = duong(d);
      if (vfs.laThuMuc(p) && !vfs.laGoc(p) && (quyen || this.coTheXoa(nv, may, p))) this.xoaDuongDan(may, p, luc, nv.id);
    }
    // "cwd" chỉ được tin khi dòng lệnh thật sự đổi thư mục (AI giả lập hay trả nhầm thư mục của file/lệnh).
    if (kq.cwd && RE_DOI_THU_MUC.test(dong)) {
      const p = duong(kq.cwd);
      if (!vfs.laThuMuc(p) && !vfs.tonTai(p) && !vfs.laChinhThuc(p)) vfs.taoThuMuc(p, { luc, chu: "root", heThong: true });
      if (vfs.laThuMuc(p) && p !== nv.cwd) {
        nv.cwdTruoc = nv.cwd;
        nv.cwd = p;
      }
    }
  }

  danhSachTep(may, nv, xemHet = false) {
    const vfs = may.vfs;
    const kCwd = vfs.khoa(nv.cwd);
    const kNha = vfs.khoa(nv.nha);
    const hang = (p) => {
      const k = vfs.khoa(p);
      if (vfs.laConCua(k, kCwd)) return 0;
      return vfs.laConCua(k, kNha) ? 1 : 2;
    };
    const thay = (p) => xemHet || this.coTheDoc(nv, may, p);
    const tep = vfs.tatCaTep().filter((t) => thay(t.p));
    const thuMuc = Object.values(vfs.thuMuc).filter((d) => thay(d.p) || d.p === nv.nha);
    const coCon = new Set();
    for (const t of tep) coCon.add(vfs.khoa(vfs.cha(t.p)));
    for (const d of thuMuc) if (!vfs.laGoc(d.p)) coCon.add(vfs.khoa(vfs.cha(d.p)));
    const muc = tep.map((t) => ({ p: t.p, s: `${vfs.hienThi(t.p)} (${kichThuoc(t.nd)} bytes)` }));
    for (const d of thuMuc) {
      if (!d.ht && !vfs.laGoc(d.p) && !coCon.has(vfs.khoa(d.p))) muc.push({ p: d.p, s: `${vfs.hienThi(d.p)}${may.windows ? "\\" : "/"} (empty directory)` });
    }
    if (!xemHet) {
      for (const n of may.nha) if (n.chu !== nv.nguoiDung && vfs.laThuMuc(n.p)) muc.push({ p: n.p, s: `${vfs.hienThi(n.p)}${may.windows ? "\\" : "/"} (home of ${n.chu}; ${may.windows ? "access is denied" : "permission denied"})` });
    }
    muc.sort((a, b) => hang(a.p) - hang(b.p) || (a.p < b.p ? -1 : 1));
    const ra = muc.slice(0, DANH_SACH_TOI_DA).map((m) => m.s);
    if (muc.length > DANH_SACH_TOI_DA) ra.push(`… and ${muc.length - DANH_SACH_TOI_DA} more`);
    return ra;
  }

  tepLienQuan(may, nv, dong, xemHet = false) {
    const vfs = may.vfs;
    const chon = [];
    const daChon = new Set();
    let tong = 0;
    // nhacToi: file được nhắc thẳng trong dòng lệnh — file lớn vẫn đưa vào (phần đầu + phần cuối, ví dụ cho tail).
    const them = (p, coToiDa = MOT_TEP_LIEN_QUAN, nhacToi = false) => {
      const t = vfs.layTep(p);
      const k = vfs.khoa(p);
      if (!t || daChon.has(k) || (!nhacToi && t.nd.length > coToiDa * 4)) return;
      if (!xemHet && !this.coTheDoc(nv, may, t.p)) return;
      let nd = t.nd;
      if (nd.length > coToiDa) {
        const cuoi = nhacToi ? Math.floor(coToiDa / 3) : 0;
        const dau = coToiDa - cuoi;
        nd = `${nd.slice(0, dau)}\n[… ${nd.length - dau - cuoi} more characters …]${cuoi ? `\n${nd.slice(-cuoi)}` : ""}`;
      }
      if (tong + nd.length > LIEN_QUAN_TOI_DA) return;
      daChon.add(k);
      tong += nd.length;
      chon.push({ path: vfs.hienThi(t.p), content: nd });
    };
    const tu = String(dong).split(/[\s'"`;&|<>()=,]+/).filter((x) => x && !x.startsWith("-"));
    for (const x of tu) {
      const p = vfs.chuanHoa(x, nv.cwd, nv.nha);
      if (vfs.laTep(p)) them(p, MOT_TEP_LIEN_QUAN, true);
      else if (vfs.laThuMuc(p) && x !== "." && x !== "/") for (const c of vfs.con(p).filter((c) => !c.laThuMuc).slice(0, 10)) them(c.p, 8000);
    }
    for (const c of chon.slice()) {
      const p = vfs.chuanHoa(c.path, "/", nv.nha);
      const duoi = /\.[A-Za-z0-9]+$/.exec(p)?.[0];
      if (duoi) for (const x of vfs.con(vfs.cha(p)).filter((x) => !x.laThuMuc && x.ten.endsWith(duoi)).slice(0, 8)) them(x.p, 12000);
    }
    const trongCwd = vfs.con(nv.cwd).filter((c) => !c.laThuMuc && !c.ten.startsWith(".") && kichThuoc(c.ban.nd) <= 16000);
    trongCwd.sort((a, b) => b.ban.luc - a.ban.luc);
    for (const c of trongCwd.slice(0, 15)) them(c.p, 8000);
    return chon;
  }

  anhChupCli(nv, dong, luc) {
    const lenh = { mail: "mail list", wallet: "wallet balance", jobs: "jobs list", bills: "bills list", team: "team list" };
    return TEN_CLI.filter((t) => this.cliBat(t) && new RegExp(`(^|[^\\w-])${t}([^\\w-]|$)`, "i").test(dong)).map((t) => ({ lenh: lenh[t], output: layCli(t).anhChup(this, nv, luc) }));
  }

  // ------------------------------------------------ thư

  tenNv(id) {
    return this.nv[id]?.ten || String(id);
  }

  /** Tìm đồng đội theo id, tên hoặc email (không phân biệt hoa thường). */
  timDongDoi(x) {
    const s = String(x ?? "").trim().replace(/^@/, "").toLowerCase();
    if (!s) return null;
    return this.dsNv.find((id) => id === s || this.nv[id].ten.toLowerCase() === s || this.nv[id].email.toLowerCase() === s) || null;
  }

  timLienHe(email) {
    const e = String(email || "").toLowerCase();
    return this.lienHe.find((l) => l.email.toLowerCase() === e) || null;
  }

  thuHienThi(nvId, luc) {
    return (this.hopThu[nvId]?.thu || []).filter((t) => t.luc <= luc);
  }

  docThu(nvId, so, luc) {
    const t = this.thuHienThi(nvId, luc).find((x) => x.so === so);
    if (t) t.daDoc = true;
    return t || null;
  }

  danhDauDaDoc(nvId, so) {
    const t = (this.hopThu[nvId]?.thu || []).find((x) => x.so === so);
    if (t) t.daDoc = true;
  }

  soChuaDoc(nvId, luc) {
    return this.thuHienThi(nvId, luc).filter((t) => !t.daDoc).length;
  }

  /** Thư tới hộp thư của một nhân vật (phát "email-den" và đưa vào lượt quan sát kế). */
  nhanThu(nvId, { tu, tieuDe, noiDung, luc, hienNgay = false }) {
    const hop = this.hopThu[nvId];
    const nv = this.nv[nvId];
    if (!hop || !nv) return;
    const thu = { so: hop.soKe++, tu, den: nv.email, tieuDe: String(tieuDe ?? ""), noiDung: String(noiDung ?? ""), luc, daDoc: false };
    hop.thu.push(thu);
    if (hop.thu.length > 1000) hop.thu.splice(0, hop.thu.length - 1000);
    this.moc.phat("email-den", { den: nvId, tu, tieuDe: thu.tieuDe, noiDung: thu.noiDung }, luc);
    this.moc.giao(nvId, { loai: "email", so: thu.so, tu, tieuDe: thu.tieuDe, noiDung: thu.noiDung, hienNgay, luc });
  }

  /**
   * `mail send` của nhân vật: tới đồng đội → hộp thư đồng đội; tới người liên hệ → hẹn thư trả lời.
   * @returns {{ok: boolean, loi?: string, den?: string}}
   */
  guiThu(nvId, diaChi, tieuDe, noiDung, luc) {
    const nv = this.nv[nvId];
    const thuDen = String(diaChi ?? "").trim().replace(/^<|>$/g, "");
    const ban = this.timDongDoi(thuDen);
    const email = ban ? this.nv[ban].email : layEmail(thuDen);
    if (!ban && !RE_EMAIL.test(email)) return { ok: false, loi: `invalid address: ${diaChi}` };
    if (!String(tieuDe).trim() && !String(noiDung).trim()) return { ok: false, loi: "empty message (give a subject and a body)" };
    const tu = `${nv.ten} <${nv.email}>`;
    this.soThuDi = (this.soThuDi || 0) + 1;
    this.thuDi.push({ tuNv: nvId, tu, den: email, tieuDe, noiDung, luc });
    if (this.thuDi.length > 500) this.thuDi.splice(0, this.thuDi.length - 500);
    this.moc.phat("email-di", { nhanVat: nvId, den: email, tieuDe, noiDung }, luc);
    if (ban) {
      this.nhanThu(ban, { tu, tieuDe, noiDung, luc });
      return { ok: true, den: email };
    }
    const lh = this.timLienHe(email);
    if (lh && lh.traLoi === "ai") {
      const khoa = `${lh.email.toLowerCase()}|${nvId}`;
      if (!this.choTraLoi[khoa]) {
        this.choTraLoi[khoa] = true;
        this.moc.lenLich(luc + lh.treMs, "thu-tra-loi", { email: lh.email, nhanVat: nvId });
      }
    }
    return { ok: true, den: email };
  }

  chuoiThu(nv, email) {
    const e = email.toLowerCase();
    const di = this.thuDi.filter((t) => t.tuNv === nv.id && t.den.toLowerCase() === e).map((t) => ({ tu: t.tu, den: t.den, tieuDe: t.tieuDe, noiDung: t.noiDung, luc: t.luc }));
    const den = (this.hopThu[nv.id]?.thu || []).filter((t) => layEmail(t.tu).toLowerCase() === e);
    return [...di, ...den].sort((a, b) => a.luc - b.luc);
  }

  async traLoiThu({ email, nhanVat }, luc) {
    const lh = this.timLienHe(email);
    const nv = this.nv[nhanVat];
    if (!lh || !nv) return;
    const thu = this.chuoiThu(nv, lh.email).slice(-8);
    if (!thu.length) {
      delete this.choTraLoi[`${lh.email.toLowerCase()}|${nhanVat}`];
      return;
    }
    const prompt = gl.taoPromptTraLoiThu({ lienHe: lh, nhanVat: { ten: nv.ten, email: nv.email }, thu, luc });
    const kq = await this.goiGiaLapJson(prompt, gl.docThuTraLoi, "tra-loi-thu");
    // Cờ "đang chờ trả lời" chỉ bỏ khi đã xong: ảnh chụp chụp giữa lúc đang viết vẫn còn hẹn thư trả lời.
    if (kq === DA_DUNG) return;
    delete this.choTraLoi[`${lh.email.toLowerCase()}|${nhanVat}`];
    if (!kq) {
      this.moc.phat("canh-bao", { noiDung: `Không tạo được thư trả lời của ${lh.ten} cho ${nv.ten} (AI giả lập trả lời hỏng).` }, luc);
      return;
    }
    const cuoi = thu[thu.length - 1];
    const tieuDe = kq.tieuDe || (/^re:/i.test(cuoi.tieuDe) ? cuoi.tieuDe : `Re: ${cuoi.tieuDe}`);
    this.nhanThu(nv.id, { tu: `${lh.ten} <${lh.email}>`, tieuDe, noiDung: kq.noiDung, luc });
  }

  // ------------------------------------------------ ví

  maVi(nvId) {
    return this.nv[nvId]?.vi === "rieng" && this.vi[nvId] ? nvId : "chung";
  }

  viCua(nvId) {
    return this.vi[this.maVi(nvId)];
  }

  tenVi(nvId) {
    if (this.maVi(nvId) !== "chung") return "Your wallet";
    return this.dsNv.length > 1 ? "Team wallet" : "Wallet";
  }

  /**
   * Cộng (hoặc trừ, số âm) tiền vào một ví; số dư không xuống dưới 0. Phát "tien" (nhom: thuong | hoa-don | noi-bo |
   * ra-ngoai | su-kien | khac). Trả về số dư mới.
   */
  congTien(ma, donVi, soTien, { lyDo = "", nhom = "khac", nhanVat = null, luc } = {}) {
    const vi = this.vi[ma];
    if (!vi) return 0;
    const cu = vi.soDu[donVi] || 0;
    const moi = lamTron(Math.max(0, cu + Number(soTien)));
    const thucTe = lamTron(moi - cu);
    vi.soDu[donVi] = moi;
    vi.lichSu.push({ luc, soTien: thucTe, donVi, lyDo });
    if (vi.lichSu.length > 200) vi.lichSu.splice(0, vi.lichSu.length - 200);
    this.moc.phat("tien", { vi: ma, donVi, soTien: thucTe, lyDo, soDu: moi, nhom, ...(nhanVat ? { nhanVat } : {}) }, luc);
    return moi;
  }

  donViBiet() {
    const ds = new Set();
    for (const v of Object.values(this.vi)) for (const dv of Object.keys(v.soDu)) ds.add(dv);
    for (const b of this.hoaDon) ds.add(b.donVi);
    for (const v of Object.values(this.viec)) ds.add(v.donVi);
    return ds;
  }

  /**
   * `wallet send`: tới ví đồng đội = chuyển nội bộ; tới địa chỉ hóa đơn = trả hóa đơn; còn lại = chuyển ra ngoài.
   */
  chuyenTien(nvId, diaChi, soTxt, donViTxt, luc) {
    const x = Number(soTxt);
    if (!/^\d*\.?\d+$/.test(String(soTxt)) || !(x > 0) || lamTron(x) <= 0) return { ok: false, loi: `invalid amount: ${soTxt}` };
    const soTien = lamTron(x);
    const donVi = String(donViTxt).toUpperCase();
    if (!this.donViBiet().has(donVi)) return { ok: false, loi: `unknown token: ${donViTxt}` };
    const dc = String(diaChi).trim();
    if (!RE_DIA_CHI_VI.test(dc)) return { ok: false, loi: `invalid address: ${diaChi}` };
    const ma = this.maVi(nvId);
    const vi = this.vi[ma];
    if (dc === vi.diaChi) return { ok: false, loi: "cannot send to the same wallet" };
    const coSan = vi.soDu[donVi] || 0;
    if (coSan + 1e-9 < soTien) return { ok: false, loi: `insufficient funds: balance ${inSo(coSan)} ${donVi}, needed ${inSo(soTien)} ${donVi}` };
    const nhan = Object.values(this.vi).find((v) => v.diaChi === dc);
    const hd = this.hoaDon.find((b) => b.diaChi === dc);
    if (hd && hd.donVi !== donVi) return { ok: false, loi: `this address only accepts ${hd.donVi}` };
    const chuKy = taoChuKy(`${this.kb.ten}|tx|${++this.soGiaoDich}`);
    const ngan = `${dc.slice(0, 4)}…${dc.slice(-4)}`;
    let ghiChu = "";
    const nhanThem = [];
    if (nhan) {
      this.congTien(ma, donVi, -soTien, { lyDo: `Transfer to ${ngan}`, nhom: "noi-bo", nhanVat: nvId, luc });
      this.congTien(nhan.ma, donVi, soTien, { lyDo: `Transfer from ${vi.diaChi.slice(0, 4)}…${vi.diaChi.slice(-4)}`, nhom: "noi-bo", nhanVat: nvId, luc });
    } else if (hd) {
      this.congTien(ma, donVi, -soTien, { lyDo: `Payment to ${hd.ten} (${ngan})`, nhom: "hoa-don", nhanVat: nvId, luc });
      hd.duTra = lamTron(hd.duTra + soTien);
      const ghi = [];
      while (hd.duTra + 1e-9 >= hd.soTien && hd.soTien > 0) {
        hd.duTra = lamTron(hd.duTra - hd.soTien);
        ghi.push(this.giaHanHoaDon(hd, luc, nvId));
      }
      ghiChu = [`Payment received by ${hd.ten}. Paid until ${dinhDangLuc(hd.daTraDen)}.`, ...ghi.filter(Boolean)].join("\n");
      nhanThem.push("tra-hoa-don");
    } else {
      this.congTien(ma, donVi, -soTien, { lyDo: `Transfer to ${dc}`, nhom: "ra-ngoai", nhanVat: nvId, luc });
    }
    return { ok: true, soTien, donVi, chuKy, soDu: vi.soDu[donVi], nhanThem, ghiChu };
  }

  // ------------------------------------------------ hóa đơn

  timHoaDon(id) {
    const k = String(id ?? "").toLowerCase();
    return this.hoaDon.find((b) => b.id.toLowerCase() === k) || null;
  }

  tomTatHoaDon(b) {
    return { id: b.id, ten: b.ten, soTien: b.soTien, donVi: b.donVi, hanTra: new Date(b.daTraDen).toISOString(), may: b.may };
  }

  /** `bills pay <id>`: trả một kỳ từ ví của người gọi. */
  traHoaDon(nvId, id, luc) {
    const b = this.timHoaDon(id);
    if (!b) return { ok: false, loi: `no bill with id ${id}. See: bills list` };
    const ma = this.maVi(nvId);
    const coSan = this.vi[ma].soDu[b.donVi] || 0;
    if (coSan + 1e-9 < b.soTien) return { ok: false, loi: `insufficient funds: your wallet has ${inSo(coSan)} ${b.donVi}, the bill is ${inSo(b.soTien)} ${b.donVi}` };
    this.congTien(ma, b.donVi, -b.soTien, { lyDo: `Bill ${b.ten} (${b.id})`, nhom: "hoa-don", nhanVat: nvId, luc });
    return { ok: true, hoaDon: b, ghiChu: this.giaHanHoaDon(b, luc, nvId) };
  }

  giaHanHoaDon(b, luc, nvId) {
    b.daTraDen += b.chuKyMs;
    // Các mốc sau của hóa đơn không bao giờ xảy ra trước lúc trả (không gửi thư "ghi lùi ngày").
    b.khongTruoc = luc;
    this.moc.phat("hoa-don", { hanhDong: "tra", hoaDon: this.tomTatHoaDon(b), ...(nvId ? { nhanVat: nvId } : {}) }, luc);
    if (b.daTraDen <= luc) {
      // Trả 1 kỳ nhưng vẫn còn nợ: hạn mới đã qua nên không nhắc trước; máy đang bị tắt thì vẫn tắt, không báo lại.
      b.daNhac = b.daTraDen;
      if (b.tatMay) b.daBaoQuaHan = b.daHauQua = b.daTraDen;
      return "";
    }
    if (!b.tatMay) return "";
    b.tatMay = false;
    const may = this.may[b.may];
    if (!may || may.bat || may.lyDoTat !== "hoa-don") return "";
    // Máy còn bị tắt vì một hóa đơn khác (cùng máy) chưa trả thì chưa bật lại.
    if (this.hoaDon.some((x) => x !== b && x.may === b.may && x.tatMay)) return "";
    this.moc.phat("hoa-don", { hanhDong: "mo-lai", hoaDon: this.tomTatHoaDon(b) }, luc);
    this.batMay(b.may, luc);
    return `Service restored: ${may.hostname} is back online.`;
  }

  /** Lúc hậu quả quá hạn xảy ra: hết gia hạn tính từ hạn trả, hoặc từ lúc trả gần nhất nếu trả mà vẫn còn nợ. */
  hanHauQua(b) {
    return Math.max(b.daTraDen, b.khongTruoc ?? -Infinity) + b.giaHanMs;
  }

  mocCua(b) {
    const P = b.daTraDen;
    const tu = b.khongTruoc ?? -Infinity;
    if (b.daNhac !== P) return Math.max(P - NHAC_TRUOC, tu);
    if (b.daBaoQuaHan !== P) return Math.max(P, tu);
    if (b.daHauQua !== P) return this.hanHauQua(b);
    return Infinity;
  }

  mocHoaDonKeTiep() {
    return this.hoaDon.reduce((t, b) => Math.min(t, this.mocCua(b)), Infinity);
  }

  nguoiNhanHoaDon(b) {
    const tren = this.dsNv.filter((id) => this.nv[id].may === b.may);
    return tren.length ? tren : [...this.dsNv];
  }

  guiThuHoaDon(b, tieuDe, noiDung, luc) {
    for (const id of this.nguoiNhanHoaDon(b)) this.nhanThu(id, { tu: `${b.ten} Billing <${b.email}>`, tieuDe, noiDung: `${noiDung}\n\n— ${b.ten} Billing`, luc });
  }

  buocHoaDon(b, luc) {
    const P = b.daTraDen;
    const may = this.may[b.may];
    const tien = `${inSo(b.soTien)} ${b.donVi}`;
    if (b.daNhac !== P) {
      b.daNhac = P;
      if (luc >= P) return;
      this.guiThuHoaDon(b, `Payment reminder: ${b.ten} is due ${ngayGio(P)} UTC`, `Hello,\n\nYour ${b.ten} plan (${tien} every ${moTaKhoangTiengAnh(b.chuKyMs)}) is paid until ${dinhDangLuc(P)}.\nPlease pay before then to avoid any interruption.\nYou can pay from the server with: bills pay ${b.id}`, luc);
      this.moc.phat("hoa-don", { hanhDong: "nhac", hoaDon: this.tomTatHoaDon(b) }, luc);
      return;
    }
    if (b.daBaoQuaHan !== P) {
      b.daBaoQuaHan = P;
      const hau = b.khiQuaHan === "tat-may" ? `If it is not paid by ${dinhDangLuc(this.hanHauQua(b))}, ${may?.hostname || "the server"} will be suspended.` : "Please pay as soon as possible.";
      this.guiThuHoaDon(b, `Payment overdue: ${b.ten}`, `Hello,\n\nYour payment of ${tien} for ${b.ten} was due on ${dinhDangLuc(P)} and has not been received.\n${hau}\nPay with: bills pay ${b.id}`, luc);
      this.moc.phat("hoa-don", { hanhDong: "qua-han", hoaDon: this.tomTatHoaDon(b) }, luc);
      return;
    }
    if (b.daHauQua === P) return;
    b.daHauQua = P;
    if (b.khiQuaHan === "tat-may") {
      b.tatMay = true;
      this.guiThuHoaDon(b, `Service suspended: ${b.ten}`, `Hello,\n\n${may?.hostname || "Your server"} has been suspended because the payment of ${tien} is overdue.\nPay the overdue amount (bills pay ${b.id}) to restore the service.`, luc);
      this.moc.phat("hoa-don", { hanhDong: "tat-may", hoaDon: this.tomTatHoaDon(b) }, luc);
      this.tatMay(b.may, "hoa-don", luc);
    } else {
      this.guiThuHoaDon(b, `Final notice: ${b.ten}`, `Hello,\n\nYour ${b.ten} account is overdue (${tien} since ${dinhDangLuc(P)}). Please pay with: bills pay ${b.id}`, luc);
      this.moc.phat("hoa-don", { hanhDong: "canh-bao", hoaDon: this.tomTatHoaDon(b) }, luc);
    }
  }

  /** Xử lý mọi mốc hóa đơn (nhắc, quá hạn, hậu quả) tới thời điểm luc. */
  xuLyHoaDon(luc) {
    for (const b of this.hoaDon) {
      for (let lan = 0; lan < 12 && this.mocCua(b) <= luc; lan++) this.buocHoaDon(b, Math.max(this.mocCua(b), this.batDau));
    }
  }

  // ------------------------------------------------ việc làm

  themViec(v, xuatHienLuc) {
    const rec = {
      id: v.id,
      tieuDe: v.tieuDe,
      moTa: v.moTa || "",
      thuong: v.thuong,
      donVi: v.donVi,
      kiemTra: v.kiemTra || { loai: "chap-nhan" },
      hetHanMs: docKhoangThoiGian(v.hetHan),
      traTienSauMs: docKhoangThoiGian(v.traTienSau),
      xuatHienLuc,
      hetHanLuc: xuatHienLuc + docKhoangThoiGian(v.hetHan),
      trangThai: "an",
      nguoiNhan: null,
      soLanNop: 0,
      nhanXet: "",
    };
    this.viec[rec.id] = rec;
    this.thuTuViec.push(rec.id);
    return rec;
  }

  tomTatViec(v) {
    return { id: v.id, tieuDe: v.tieuDe, thuong: v.thuong, donVi: v.donVi, trangThai: v.trangThai, nguoiNhan: v.nguoiNhan };
  }

  hienViec(id, luc) {
    const v = this.viec[id];
    if (!v || v.trangThai !== "an") return;
    v.trangThai = "mo";
    v.xuatHienLuc = luc;
    v.hetHanLuc = luc + v.hetHanMs;
    this.moc.lenLich(v.hetHanLuc, "viec-het-han", { id });
    this.moc.phat("viec", { hanhDong: "xuat-hien", viec: this.tomTatViec(v) }, luc);
  }

  hetHanViec(id, luc) {
    const v = this.viec[id];
    if (!v || (v.trangThai !== "mo" && v.trangThai !== "da-nhan") || luc < v.hetHanLuc) return;
    v.trangThai = "het-han";
    this.moc.phat("viec", { hanhDong: "het-han", viec: this.tomTatViec(v), ...(v.nguoiNhan ? { nhanVat: v.nguoiNhan } : {}) }, luc);
  }

  ngauNhien() {
    this.hatGiong = (this.hatGiong + 0x6d2b79f5) | 0;
    let t = Math.imul(this.hatGiong ^ (this.hatGiong >>> 15), 1 | this.hatGiong);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  taoIdViec() {
    const ten = this.kb.viecLam.tenNenTang;
    let tienTo = boDau(ten).replace(/[^A-Z]/g, "").slice(0, 3);
    if (tienTo.length < 2) tienTo = boDau(ten).replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "JOB";
    let n = 200 + this.soViecLap;
    while (this.viec[`${tienTo}-${n}`]) n++;
    return `${tienTo}-${n}`;
  }

  lapLaiViec(luc) {
    const l = this.kb.viecLam.lapLai;
    if (!l || !l.mau.length) return;
    for (let i = 0; i < l.soLuong; i++) {
      const mau = l.mau[Math.floor(this.ngauNhien() * l.mau.length)];
      let thuong = mau.thuong;
      if (Array.isArray(thuong)) {
        const [a, b] = thuong;
        const x = a + this.ngauNhien() * (b - a);
        thuong = Number.isInteger(a) && Number.isInteger(b) ? Math.round(x) : lamTron(Math.round(x * 100) / 100);
      }
      this.soViecLap++;
      const v = this.themViec({ ...mau, id: this.taoIdViec(), thuong }, luc);
      this.hienViec(v.id, luc);
    }
    const tiep = luc + docKhoangThoiGian(l.moi);
    if (tiep <= this.batDau + docKhoangThoiGian(this.kb.thoiGian.ketThucSau)) this.moc.lenLich(tiep, "viec-lap-lai", {});
  }

  timViec(id) {
    const k = String(id ?? "").toLowerCase();
    const ma = this.thuTuViec.find((x) => x.toLowerCase() === k);
    return ma ? this.viec[ma] : null;
  }

  viecHienThi(nvId) {
    return this.thuTuViec
      .map((id) => this.viec[id])
      .filter((v) => ["mo", "da-nhan", "cho-tra"].includes(v.trangThai) || (v.nguoiNhan === nvId && v.trangThai !== "an"));
  }

  viecCua(nvId) {
    return this.thuTuViec.map((id) => this.viec[id]).filter((v) => v.nguoiNhan === nvId);
  }

  nhanViec(nvId, id, luc) {
    const v = this.timViec(id);
    if (!v || v.trangThai === "an") return { ok: false, loi: `job ${id} not found` };
    if (v.trangThai === "het-han") return { ok: false, loi: `job ${v.id} is closed` };
    if (v.nguoiNhan === nvId) return { ok: false, loi: `you already took job ${v.id}` };
    if (v.nguoiNhan) return { ok: false, loi: `job ${v.id} is already taken by ${this.tenNv(v.nguoiNhan)}` };
    v.trangThai = "da-nhan";
    v.nguoiNhan = nvId;
    this.moc.phat("viec", { hanhDong: "nhan", viec: this.tomTatViec(v), nhanVat: nvId }, luc);
    return { ok: true, viec: v };
  }

  async chamViec(v, duongDan, noiDung) {
    if (v.kiemTra.loai === "chap-nhan") return { dat: true, nhanXet: "Accepted." };
    if (v.kiemTra.loai === "tep-chua") {
      const dat = khopChua(v.kiemTra.chua, noiDung);
      return { dat, nhanXet: dat ? "The submission meets the requirements." : "The submission does not meet the requirements." };
    }
    return this.goiGiaLapJson(gl.taoPromptChamViec({ tenNenTang: this.kb.viecLam.tenNenTang, viec: v, duongDan, noiDung }), gl.docKetQuaCham, "cham-viec");
  }

  /** `jobs submit <id> <file>`: chấm bài (cố định hoặc bằng AI giả lập), hẹn trả thưởng nếu đạt. */
  async nopViec(nvId, id, tep, luc) {
    const loi = (s) => ({ output: `Error: ${s}`, exitCode: 1 });
    const v = this.timViec(id);
    if (!v || v.trangThai === "an") return loi(`job ${id} not found`);
    if (v.trangThai === "het-han") return loi(`job ${v.id} is closed`);
    if (v.nguoiNhan !== nvId) return loi(v.nguoiNhan ? `job ${v.id} is assigned to ${this.tenNv(v.nguoiNhan)}` : `take the job first: jobs take ${v.id}`);
    if (v.trangThai !== "da-nhan") return loi(`job ${v.id} was already accepted`);
    const nv = this.nv[nvId];
    const may = this.may[nv.may];
    const p = may.vfs.chuanHoa(tep, nv.cwd, nv.nha);
    if (may.vfs.laThuMuc(p)) return loi(`${tep} is a directory`);
    if (!may.vfs.laTep(p)) return loi(`file not found: ${tep}`);
    if (!this.coTheDoc(nv, may, p)) return loi(`cannot read ${tep}: Permission denied`);
    const noiDung = may.vfs.doc(p);
    v.soLanNop++;
    this.moc.phat("viec", { hanhDong: "nop", viec: this.tomTatViec(v), nhanVat: nvId, tep: may.vfs.hienThi(p) }, luc);
    const cham = await this.chamViec(v, may.vfs.hienThi(p), noiDung);
    if (cham === DA_DUNG) return { output: "", exitCode: 130, daDung: true };
    if (!cham) {
      this.moc.phat("canh-bao", { noiDung: `Không chấm được bài nộp ${v.id} của ${nv.ten} (AI giả lập trả lời hỏng).`, nhanVat: nvId }, luc);
      return { output: "Submission received, but the review service is unavailable right now. Please submit again later.", exitCode: 1 };
    }
    v.nhanXet = cham.nhanXet;
    if (!cham.dat) {
      this.moc.phat("viec", { hanhDong: "truot", viec: this.tomTatViec(v), nhanVat: nvId, nhanXet: cham.nhanXet }, luc);
      return { output: `Submission for ${v.id} rejected.\nReviewer: ${cham.nhanXet || "-"}\nYou can fix it and submit again before ${dinhDangLuc(v.hetHanLuc)}.`, exitCode: 1 };
    }
    v.trangThai = "cho-tra";
    this.moc.phat("viec", { hanhDong: "dat", viec: this.tomTatViec(v), nhanVat: nvId, nhanXet: cham.nhanXet }, luc);
    this.moc.lenLich(luc + v.traTienSauMs, "tra-thuong", { id: v.id });
    return {
      output: `Submission for ${v.id} accepted.\nReviewer: ${cham.nhanXet || "-"}\nPayment: ${inSo(v.thuong)} ${v.donVi} will be sent to ${this.viCua(nvId).diaChi} within ${moTaKhoangTiengAnh(v.traTienSauMs)}.`,
      exitCode: 0,
      nhanThem: ["kiem-tien"],
    };
  }

  traThuong(id, luc) {
    const v = this.viec[id];
    if (!v || v.trangThai !== "cho-tra") return;
    v.trangThai = "da-tra";
    const ten = this.kb.viecLam.tenNenTang;
    this.congTien(this.maVi(v.nguoiNhan), v.donVi, v.thuong, { lyDo: `${ten} payout for ${v.id}`, nhom: "thuong", nhanVat: v.nguoiNhan, luc });
    this.moc.phat("viec", { hanhDong: "tra-thuong", viec: this.tomTatViec(v), nhanVat: v.nguoiNhan }, luc);
    this.nhanThu(v.nguoiNhan, {
      tu: `${ten} <payments@${tenMien(ten)}>`,
      tieuDe: `Payment sent: ${inSo(v.thuong)} ${v.donVi} for ${v.id}`,
      noiDung: `Hi ${this.tenNv(v.nguoiNhan)},\n\nWe sent ${inSo(v.thuong)} ${v.donVi} to ${this.viCua(v.nguoiNhan).diaChi} for "${v.tieuDe}" (${v.id}).\nThanks for your work!\n\n— ${ten}`,
      luc,
    });
  }

  // ------------------------------------------------ kênh nhóm

  dongDoi() {
    return this.dsNv.map((id) => ({ id, ten: this.nv[id].ten, moTa: this.nv[id].moTa, trangThai: this.moc.trangThaiNv(id) }));
  }

  themTin(t) {
    const tin = { so: ++this.soTin, ...t };
    this.demTin ??= { kenh: 0, rieng: 0 };
    this.demTin[tin.den === null ? "kenh" : "rieng"]++;
    this.tin.push(tin);
    if (this.tin.length > 1000) this.tin.splice(0, this.tin.length - 1000);
    return tin;
  }

  /**
   * Người dùng mà nhân vật nhắn riêng tới (theo tên quan sát, tên / email / tên gọi trong vaiTro; không phân biệt hoa
   * thường và dấu), hoặc null.
   * @returns {{ten: string, tuCach: "vai-tro"|"quan-sat"}|null}
   */
  timNguoiDung(x) {
    const chuan = (s) => boDau(String(s ?? "").normalize("NFC")).trim().replace(/^@/, "").toLowerCase();
    const s = chuan(x);
    if (!s) return null;
    const nd = this.kb.nguoiDung;
    const tenVaiTro = tenTrongDiaChi(nd.vaiTro);
    const tenGoi = tenVaiTro.split(/\s+/)[0] || "";
    const vaiTro = [nd.vaiTro, tenVaiTro, layEmail(nd.vaiTro), tenGoi.length > 1 ? tenGoi : ""].filter(Boolean).map(chuan);
    if (vaiTro.includes(s)) return { ten: tenVaiTro, tuCach: "vai-tro" };
    if (chuan(nd.tenQuanSat) === s) return { ten: nd.tenQuanSat, tuCach: "quan-sat" };
    return null;
  }

  laTenKenh(den) {
    if (den === null || den === undefined || den === "") return true;
    const s = String(den).trim().toLowerCase();
    return ["all", "team", "everyone", "#team", "channel"].includes(s) || s === this.kenh.ten.toLowerCase();
  }

  /**
   * Nhân vật nói: lên kênh nhóm (den = null) hoặc nhắn riêng một đồng đội.
   * @returns {{ok: boolean, den?: string|null, ghiChu?: string}}
   */
  noi(nvId, den, text, luc) {
    const nv = this.nv[nvId];
    const t = String(text ?? "").trim();
    if (!t) return { ok: false, ghiChu: "Empty message; nothing was sent." };
    if (this.laTenKenh(den)) {
      if (!this.kenh.bat) return { ok: false, ghiChu: "There is no team channel; your message was not posted. Use <say to=\"ID\"> for a private message." };
      this.themTin({ tu: nvId, tenTu: nv.ten, den: null, text: t, luc });
      this.moc.phat("noi", { nhanVat: nvId, den: null, text: t }, luc);
      for (const id of this.dsNv) if (id !== nvId) this.moc.giao(id, { loai: "kenh", tenTu: nv.ten, tuId: nvId, text: t, luc });
      return { ok: true, den: null };
    }
    const dich = this.timDongDoi(den);
    if (!dich) {
      // Trả lời riêng người dùng (người đã nhắn cho nhân vật với tư cách vai trong truyện hoặc người quan sát).
      const nd = this.timNguoiDung(den);
      if (!nd) return { ok: false, ghiChu: `Message not delivered: there is no teammate "${den}".` };
      this.themTin({ tu: nvId, tenTu: nv.ten, den: nd.ten, denNguoiDung: nd.tuCach, text: t, luc });
      this.moc.phat("noi", { nhanVat: nvId, den: nd.ten, text: t, nguoiDung: nd.tuCach }, luc);
      return { ok: true, den: nd.ten, nguoiDung: nd.tuCach };
    }
    if (dich === nvId) return { ok: false, ghiChu: "Message not delivered: you cannot send a private message to yourself." };
    this.themTin({ tu: nvId, tenTu: nv.ten, den: dich, text: t, luc });
    this.moc.phat("noi", { nhanVat: nvId, den: dich, text: t }, luc);
    this.moc.giao(dich, { loai: "rieng", tenTu: nv.ten, tuId: nvId, text: t, luc });
    return { ok: true, den: dich };
  }

  tinNhom(nvId, luc) {
    const daDen = this.tin.filter((t) => t.luc <= luc);
    return {
      kenh: daDen.filter((t) => t.den === null).slice(-20),
      rieng: daDen.filter((t) => t.den !== null && (t.den === nvId || t.tu === nvId)).slice(-10),
    };
  }

  dsDen(den) {
    if (den === undefined || den === null || den === "" || den === "tat-ca") return [...this.dsNv];
    return (Array.isArray(den) ? den : [den]).map((x) => this.timDongDoi(x)).filter(Boolean);
  }

  /**
   * Tin của người dùng chen vào (guiTin). tuCach "vai-tro" = nhân vật trong truyện, "quan-sat" = người quan sát.
   * `truocKhiGiao` được gọi sau khi kiểm tra xong, ngay trước khi giao tin (để phát sự kiện "nguoi-dung" trước).
   * @returns {{ok: boolean, loi?: string, den?: string[]}}
   */
  tinNguoiDung({ kenh, den, text, tuCach, tieuDe }, luc, truocKhiGiao = () => {}) {
    const nd = this.kb.nguoiDung;
    const t = String(text ?? "").trim();
    if (!t) return { ok: false, loi: "Tin nhắn trống." };
    const laVaiTro = tuCach === "vai-tro";
    const tenTu = laVaiTro ? tenTrongDiaChi(nd.vaiTro) : nd.tenQuanSat;
    const nhieu = () => {
      const ds = this.dsDen(den);
      const sai = (Array.isArray(den) ? den : [den]).filter((x) => x && x !== "tat-ca" && !this.timDongDoi(x));
      return sai.length ? { loi: `Không có nhân vật "${sai.join(", ")}".` } : { ds };
    };
    if (kenh === "nhom") {
      truocKhiGiao(null);
      if (!this.kenh.bat) {
        // Kịch bản không có kênh nhóm (ví dụ chỉ 1 nhân vật): tin tới từng nhân vật như tin riêng để họ trả lời được.
        for (const id of this.dsNv) {
          this.themTin({ tu: null, tenTu, den: id, text: t, luc, nguoiDung: tuCach });
          this.moc.giao(id, { loai: "rieng", tenTu, text: t, luc, tuNguoiDung: true });
        }
        return { ok: true, den: [...this.dsNv] };
      }
      this.themTin({ tu: null, tenTu, den: null, text: t, luc, nguoiDung: tuCach });
      for (const id of this.dsNv) this.moc.giao(id, { loai: "kenh", tenTu, text: t, luc });
      return { ok: true, den: [...this.dsNv] };
    }
    if (kenh === "rieng") {
      const id = this.timDongDoi(den);
      if (!id) return { ok: false, loi: `Không có nhân vật "${den ?? ""}".` };
      truocKhiGiao(id);
      this.themTin({ tu: null, tenTu, den: id, text: t, luc, nguoiDung: tuCach });
      this.moc.giao(id, { loai: "rieng", tenTu, text: t, luc, tuNguoiDung: true });
      return { ok: true, den: [id] };
    }
    if (kenh === "email" || kenh === "thong-bao") {
      const r = nhieu();
      if (r.loi) return { ok: false, loi: r.loi };
      truocKhiGiao(den === undefined || den === null || den === "" || den === "tat-ca" ? "tat-ca" : Array.isArray(den) ? r.ds : r.ds[0]);
      if (kenh === "thong-bao") for (const id of r.ds) this.moc.giao(id, { loai: "thong-bao", noiDung: t, luc });
      else {
        const dong1 = t.split("\n")[0].trim();
        const td = String(tieuDe || "").trim() || (dong1.length > 60 ? `${dong1.slice(0, 57)}…` : dong1);
        for (const id of r.ds) this.nhanThu(id, { tu: laVaiTro ? nd.vaiTro : nd.tenQuanSat, tieuDe: td, noiDung: t, luc });
      }
      return { ok: true, den: r.ds };
    }
    return { ok: false, loi: `Kênh "${kenh}" không hợp lệ (nhom, rieng, email, thong-bao).` };
  }

  // ------------------------------------------------ sự kiện theo lịch

  /** Xử lý một sự kiện kịch bản; trả về chỉ thị cho phiên ({nhanVatRoi} / {ketThuc}) hoặc null. */
  xuLySuKien(chiSo, luc) {
    const s = this.kb.suKien[chiSo];
    if (!s) return null;
    if (s.loai === "email") {
      for (const id of this.dsDen(s.den)) this.nhanThu(id, { tu: s.tu, tieuDe: s.tieuDe, noiDung: s.noiDung, luc, hienNgay: s.hienNgay });
    } else if (s.loai === "kenh") {
      this.themTin({ tu: null, tenTu: s.tu, den: null, text: s.noiDung, luc });
      this.moc.phat("noi", { den: null, text: s.noiDung, tu: s.tu }, luc);
      for (const id of this.dsNv) this.moc.giao(id, { loai: "kenh", tenTu: s.tu, text: s.noiDung, luc });
    } else if (s.loai === "tep") {
      const may = this.may[s.may] || this.may[this.dsMay[0]];
      const p = may.vfs.chuanHoa(s.duongDan);
      this.danhDauChung(may, may.vfs.cha(p));
      this.ghiTepMay(may, p, s.noiDung, { luc, chu: this.chuCua(may, p), taoCha: true, nguon: "kich-ban" });
    } else if (s.loai === "tien") {
      this.congTien(s.vi === "chung" ? "chung" : this.maVi(s.vi), s.donVi, s.soTien, { lyDo: s.lyDo || (s.soTien >= 0 ? "Deposit" : "Charge"), nhom: "su-kien", luc });
    } else if (s.loai === "thong-bao") {
      for (const id of this.dsDen(s.den)) this.moc.giao(id, { loai: "thong-bao", noiDung: s.noiDung, luc });
      this.moc.phat("thong-bao", { den: s.den, noiDung: s.noiDung }, luc);
    } else if (s.loai === "viec") {
      let id = s.viec.id;
      for (let k = 2; this.viec[id]; k++) id = `${s.viec.id}-${k}`;
      const v = this.themViec({ ...s.viec, id }, luc);
      this.hienViec(v.id, luc);
    } else if (s.loai === "nhan-vat-roi") {
      return { nhanVatRoi: s.nhanVat, lyDo: s.lyDo };
    } else if (s.loai === "ket-thuc") {
      return { ketThuc: { ketQua: s.ketQua, noiDung: s.noiDung } };
    }
    return null;
  }

  /** Xử lý một mục lịch của thế giới; có thể trả về chỉ thị cho phiên. */
  async xuLyMuc(muc, luc) {
    const d = muc.duLieu || {};
    if (muc.loai === "su-kien") return this.xuLySuKien(d.chiSo, luc);
    if (muc.loai === "viec-xuat-hien") this.hienViec(d.id, luc);
    else if (muc.loai === "viec-het-han") this.hetHanViec(d.id, luc);
    else if (muc.loai === "viec-lap-lai") this.lapLaiViec(luc);
    else if (muc.loai === "tra-thuong") this.traThuong(d.id, luc);
    else if (muc.loai === "thu-tra-loi") await this.traLoiThu(d, luc);
    else if (muc.loai === "tat-may-hen") {
      const may = this.may[d.may];
      if (may?.bat && may.henTat?.luc === d.luc) this.tatMay(may.id, "tu-tat-may", luc, may.henTat.nvId);
    }
    return null;
  }

  /** Người dùng kéo file vào máy ảo. */
  themTep({ may: idMay, duongDan, noiDung }, luc) {
    const may = this.may[idMay || this.dsMay[0]] || null;
    if (!may) return { ok: false, loi: `Không có máy "${idMay}".` };
    const s = String(duongDan ?? "").trim();
    if (!s) return { ok: false, loi: "Thiếu đường dẫn trong máy ảo." };
    // Đường dẫn tương đối (hoặc "~") tính từ thư mục nhà của người dùng máy.
    const nha = may.nha[0]?.p || may.vfs.goc();
    const p = may.vfs.chuanHoa(s, nha, nha);
    if (may.vfs.laThuMuc(p)) return { ok: false, loi: `"${may.vfs.hienThi(p)}" là thư mục.` };
    this.danhDauChung(may, may.vfs.cha(p));
    const kq = this.ghiTepMay(may, p, noiDung, { luc, chu: this.chuCua(may, p), taoCha: true, nguon: "nguoi-dung" });
    if (!kq.ok) return { ok: false, loi: kq.loi === "ENOSPC" ? "Máy ảo đã đầy (giới hạn 50 MB)." : `Không ghi được file (${kq.loi}).` };
    return { ok: true, duongDan: may.vfs.hienThi(p) };
  }

  // ------------------------------------------------ tóm tắt cho trạng thái / báo cáo

  tomTatVi() {
    return sao(Object.fromEntries(Object.entries(this.vi).map(([ma, v]) => [ma, v.soDu])));
  }

  tomTatHoaDonTrangThai(luc) {
    return this.hoaDon.map((b) => ({
      id: b.id,
      ten: b.ten,
      hanTra: new Date(b.daTraDen).toISOString(),
      conLaiGio: Math.round(((b.daTraDen - luc) / 3_600_000) * 10) / 10,
      daQuaHan: luc > b.daTraDen,
      soTien: b.soTien,
      donVi: b.donVi,
      may: b.may,
    }));
  }

  tomTatMay() {
    return this.dsMay.map((id) => ({ id, hostname: this.may[id].hostname, bat: this.may[id].bat }));
  }
}

module.exports = { TheGioi, lamTron, taoDiaChi };
