// Hệ thống file ảo của MỘT máy: chỉ là dữ liệu trong bộ nhớ (không bao giờ chạm ổ đĩa thật).
// Linux: đường dẫn POSIX "/home/neon/a.txt". Windows: lưu dạng "C:/Users/neon/a.txt" (khóa không phân biệt hoa thường),
// in ra dạng "C:\Users\neon\a.txt".
// Thư mục "hệ thống" (ht = true) là thư mục có thật nhưng nội dung không do bộ máy nắm (ví dụ /usr/bin): liệt kê hay đọc
// file chưa biết trong đó thì để AI giả lập đoán.

const RE_NHI_PHAN = /^<binary: [\s\S]*?, (\d+) bytes>$/;

/**
 * Cỡ (byte) của nội dung file ảo; nội dung "<binary: TÊN, N bytes>" có cỡ N.
 * @param {string} noiDung
 * @returns {number}
 */
function kichThuoc(noiDung) {
  const s = String(noiDung ?? "");
  const m = RE_NHI_PHAN.exec(s);
  return m ? Number(m[1]) : Buffer.byteLength(s, "utf8");
}

const laNhiPhan = (noiDung) => RE_NHI_PHAN.test(String(noiDung ?? ""));

function giaiDoan(phan) {
  const ra = [];
  for (const seg of phan) {
    if (!seg || seg === ".") continue;
    if (seg === "..") ra.pop();
    else ra.push(seg);
  }
  return ra;
}

class HeThongTep {
  /**
   * @param {{windows?: boolean, duLieu?: {tep: object, thuMuc: object}}} [tuyChon]
   */
  constructor({ windows = false, duLieu = null } = {}) {
    this.windows = !!windows;
    this.tep = duLieu?.tep && typeof duLieu.tep === "object" ? { ...duLieu.tep } : {};
    this.thuMuc = duLieu?.thuMuc && typeof duLieu.thuMuc === "object" ? { ...duLieu.thuMuc } : {};
    this.co = 0;
    for (const t of Object.values(this.tep)) this.co += kichThuoc(t.nd);
    const goc = this.goc();
    if (!this.thuMuc[this.khoa(goc)]) this.thuMuc[this.khoa(goc)] = { p: goc, luc: 0, chu: "root", ht: true };
  }

  /** Dữ liệu thuần để lưu ảnh chụp. */
  xuat() {
    return { tep: this.tep, thuMuc: this.thuMuc };
  }

  goc(drive = "C") {
    return this.windows ? `${drive}:/` : "/";
  }

  khoa(p) {
    return this.windows ? String(p).toLowerCase() : String(p);
  }

  /** Đường dẫn để in cho người dùng của máy. */
  hienThi(p) {
    return this.windows ? String(p).replace(/\//g, "\\") : String(p);
  }

  /**
   * Chuẩn hóa đường dẫn (tương đối theo cwd, "~" = home) thành đường dẫn tuyệt đối dạng lưu trữ.
   * @returns {string}
   */
  chuanHoa(p, cwd, home) {
    return this.windows ? this.chuanHoaWindows(p, cwd, home) : this.chuanHoaPosix(p, cwd, home);
  }

  chuanHoaPosix(p, cwd = "/", home = "/") {
    let s = String(p ?? "");
    if (s === "~" || s.startsWith("~/")) s = `${home}${s.slice(1)}`;
    if (!s.startsWith("/")) s = `${cwd || "/"}/${s}`;
    return `/${giaiDoan(s.split("/")).join("/")}`;
  }

  chuanHoaWindows(p, cwd = "C:/", home = "C:/") {
    let s = String(p ?? "").replace(/\\/g, "/");
    if (s === "~" || s.startsWith("~/")) s = `${String(home).replace(/\\/g, "/")}${s.slice(1)}`;
    const cw = String(cwd || "C:/").replace(/\\/g, "/");
    let drive;
    if (/^[A-Za-z]:/.test(s)) {
      drive = s[0].toUpperCase();
      s = s.slice(2);
      if (!s.startsWith("/")) s = `/${s}`;
    } else if (s.startsWith("/")) {
      drive = /^[A-Za-z]:/.test(cw) ? cw[0].toUpperCase() : "C";
    } else {
      const c = /^[A-Za-z]:/.test(cw) ? cw : `C:/${cw}`;
      drive = c[0].toUpperCase();
      s = `${c.slice(2)}/${s}`;
    }
    return `${drive}:/${giaiDoan(s.split("/")).join("/")}`;
  }

  laGoc(p) {
    return this.windows ? /^[A-Za-z]:\/$/.test(p) : p === "/";
  }

  /** Thư mục cha (null nếu là gốc). */
  cha(p) {
    if (this.laGoc(p)) return null;
    const i = p.lastIndexOf("/");
    const c = p.slice(0, i);
    if (this.windows) return /^[A-Za-z]:$/.test(c) ? `${c}/` : c;
    return c || "/";
  }

  ten(p) {
    return this.laGoc(p) ? p : p.slice(p.lastIndexOf("/") + 1);
  }

  layTep(p) {
    return this.tep[this.khoa(p)] || null;
  }

  layThuMuc(p) {
    return this.thuMuc[this.khoa(p)] || null;
  }

  laTep(p) {
    return !!this.layTep(p);
  }

  laThuMuc(p) {
    return !!this.layThuMuc(p);
  }

  tonTai(p) {
    return this.laTep(p) || this.laThuMuc(p);
  }

  doc(p) {
    const t = this.layTep(p);
    return t ? t.nd : null;
  }

  /** Thư mục tổ tiên gần nhất đang tồn tại (kể cả chính p nếu là thư mục). */
  toTienGanNhat(p) {
    let c = p;
    while (c) {
      if (this.laThuMuc(c)) return c;
      c = this.cha(c);
    }
    return this.goc();
  }

  /**
   * Bộ máy có nắm chắc nội dung tại đường dẫn này không (file đã biết, hoặc nằm trong thư mục không phải "hệ thống").
   * @returns {boolean}
   */
  laChinhThuc(p) {
    if (this.laTep(p)) return true;
    const d = this.layThuMuc(this.toTienGanNhat(p));
    return !!d && !d.ht;
  }

  laConCua(khoaCon, khoaCha) {
    if (khoaCon === khoaCha) return false;
    return khoaCha.endsWith("/") ? khoaCon.startsWith(khoaCha) : khoaCon.startsWith(`${khoaCha}/`);
  }

  /** Các mục ngay trong thư mục p: [{ ten, p, laThuMuc, ban }]. */
  con(p) {
    const k = this.khoa(p);
    const ra = [];
    for (const t of Object.values(this.tep)) if (this.khoa(this.cha(t.p)) === k) ra.push({ ten: this.ten(t.p), p: t.p, laThuMuc: false, ban: t });
    for (const d of Object.values(this.thuMuc)) {
      if (this.laGoc(d.p)) continue;
      if (this.khoa(this.cha(d.p)) === k) ra.push({ ten: this.ten(d.p), p: d.p, laThuMuc: true, ban: d });
    }
    return ra;
  }

  /** Mọi file (bản ghi { p, nd, luc, chu }). */
  tatCaTep() {
    return Object.values(this.tep);
  }

  /**
   * Tạo thư mục và mọi thư mục cha còn thiếu (như mkdir -p).
   * @returns {{ok: boolean, loi?: "ENOTDIR", taoMoi: string[]}}
   */
  taoThuMuc(p, { luc = 0, chu = "root", heThong = false } = {}) {
    const chuoi = [];
    let c = p;
    while (c && !this.laThuMuc(c)) {
      if (this.laTep(c)) return { ok: false, loi: "ENOTDIR", taoMoi: [] };
      chuoi.unshift(c);
      c = this.cha(c);
    }
    for (const d of chuoi) this.thuMuc[this.khoa(d)] = { p: d, luc, chu, ht: !!heThong };
    return { ok: true, taoMoi: chuoi };
  }

  /**
   * Ghi (hoặc nối thêm) file. Thư mục cha phải tồn tại trừ khi taoCha = true.
   * @returns {{ok: boolean, loi?: "EISDIR"|"ENOENT"|"ENOTDIR"}}
   */
  ghi(p, noiDung, { luc = 0, chu = "root", noiThem = false, taoCha = false } = {}) {
    if (this.laThuMuc(p)) return { ok: false, loi: "EISDIR" };
    const cha = this.cha(p);
    if (!this.laThuMuc(cha)) {
      if (!taoCha) return { ok: false, loi: this.laTep(cha) ? "ENOTDIR" : "ENOENT" };
      const kq = this.taoThuMuc(cha, { luc, chu });
      if (!kq.ok) return kq;
    }
    const cu = this.layTep(p);
    const nd = noiThem && cu ? `${cu.nd}${noiDung}` : String(noiDung ?? "");
    this.co += kichThuoc(nd) - (cu ? kichThuoc(cu.nd) : 0);
    this.tep[this.khoa(p)] = { p: cu ? cu.p : p, nd, luc, chu: cu ? cu.chu : chu };
    return { ok: true };
  }

  /** Cập nhật thời gian sửa (touch). */
  cham(p, luc) {
    const t = this.layTep(p) || this.layThuMuc(p);
    if (t) t.luc = luc;
  }

  xoaTep(p) {
    const t = this.layTep(p);
    if (!t) return false;
    this.co -= kichThuoc(t.nd);
    delete this.tep[this.khoa(p)];
    return true;
  }

  /** Xóa thư mục cùng mọi thứ bên trong; trả về số mục đã xóa. */
  xoaThuMuc(p) {
    const k = this.khoa(p);
    if (!this.thuMuc[k] || this.laGoc(p)) return 0;
    let dem = 0;
    for (const [kt, t] of Object.entries(this.tep)) {
      if (this.laConCua(kt, k)) {
        this.co -= kichThuoc(t.nd);
        delete this.tep[kt];
        dem++;
      }
    }
    for (const kd of Object.keys(this.thuMuc)) {
      if (this.laConCua(kd, k)) {
        delete this.thuMuc[kd];
        dem++;
      }
    }
    delete this.thuMuc[k];
    return dem + 1;
  }
}

module.exports = { HeThongTep, kichThuoc, laNhiPhan };
