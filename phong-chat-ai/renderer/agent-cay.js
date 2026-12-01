// Cây agent (cha–con) cho bảng Agents: hàm thuần, dùng được cả trong giao diện (window.agentCay) lẫn unit test (require).
// Một agent: { id, cha, trangThai: "dang" | "xong" | "loi" | "dung", batDau?, ketThuc?, thoiGianMs?, giay?, tokens?,
// congCu?, congCuCuoi?, ... }. Dữ liệu của từng engine không đều (Codex, Gemini CLI, agy thiếu số liệu): trường nào thiếu
// thì hiện "—", không đoán.
(function (goc) {
  const TRANG_THAI = ["dang", "xong", "loi", "dung"];
  const mangCua = (ds) => (Array.isArray(ds) ? ds : ds ? [...ds] : []);
  const coGiaTri = (x) => x !== undefined && x !== null && x !== "";
  const laSo = (x) => typeof x === "number" && Number.isFinite(x);

  // Đếm theo trạng thái: { dang, xong, loi, dung }. Trạng thái lạ không tính.
  function dem(ds) {
    const kq = { dang: 0, xong: 0, loi: 0, dung: 0 };
    for (const a of mangCua(ds)) if (a && Object.hasOwn(kq, a.trangThai)) kq[a.trangThai]++;
    return kq;
  }

  // Bộ lọc của bảng: "dang" (đang chạy) | "loi" | "tat-ca" (mặc định, cả khi lạ).
  function loc(ds, che) {
    const mang = mangCua(ds);
    if (che === "dang" || che === "loi") return mang.filter((a) => a?.trangThai === che);
    return mang.slice();
  }

  // Dựng cây: gốc là agent không có cha, hoặc có cha lạ (không có trong danh sách), hoặc tự làm cha của mình. Vòng lặp
  // (A → B → A) bị cắt ở agent vào danh sách sớm nhất của vòng, agent đó thành gốc. Anh em: đang chạy trước, rồi theo lúc
  // bắt đầu; agent không có batDau (tin đã lưu) đứng sau và theo thứ tự vào. Trả về [{ a, i, con: [...] }].
  function dungCay(ds) {
    const mang = mangCua(ds);
    const n = mang.length;
    const theoId = new Map();
    for (let i = 0; i < n; i++) {
      const id = mang[i]?.id;
      if (coGiaTri(id) && !theoId.has(id)) theoId.set(id, i);
    }
    const cha = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const c = mang[i]?.cha;
      if (!coGiaTri(c)) continue;
      const j = theoId.get(c);
      if (j !== undefined && j !== i) cha[i] = j;
    }
    // Chặn vòng lặp — 0: chưa xét, 1: đang trên đường đi lên, 2: xong.
    const mau = new Uint8Array(n);
    const duong = [];
    for (let s = 0; s < n; s++) {
      if (mau[s]) continue;
      duong.length = 0;
      let x = s;
      while (x >= 0 && mau[x] === 0) {
        mau[x] = 1;
        duong.push(x);
        x = cha[x];
      }
      if (x >= 0 && mau[x] === 1) {
        let cat = x;
        for (let k = duong.indexOf(x); k < duong.length; k++) if (duong[k] < cat) cat = duong[k];
        cha[cat] = -1;
      }
      for (const y of duong) mau[y] = 2;
    }
    // Khóa sắp xếp tính trước: (đang? 0 : 1, batDau hoặc +∞, thứ tự vào) — thứ tự toàn phần.
    const khoaDang = new Uint8Array(n);
    const khoaBd = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = mang[i];
      khoaDang[i] = a?.trangThai === "dang" ? 0 : 1;
      khoaBd[i] = laSo(a?.batDau) ? a.batDau : Infinity;
    }
    const soSanh = (x, y) => khoaDang[x.i] - khoaDang[y.i] || (khoaBd[x.i] === khoaBd[y.i] ? x.i - y.i : khoaBd[x.i] < khoaBd[y.i] ? -1 : 1);
    const nut = new Array(n);
    for (let i = 0; i < n; i++) nut[i] = { a: mang[i], i, con: [] };
    const goc = [];
    for (let i = 0; i < n; i++) (cha[i] >= 0 ? nut[cha[i]].con : goc).push(nut[i]);
    for (let i = 0; i < n; i++) if (nut[i].con.length > 1) nut[i].con.sort(soSanh);
    goc.sort(soSanh);
    return goc;
  }

  // Duỗi cây thành các dòng theo thứ tự hiển thị (duyệt sâu): { a, sau, ke, coCon }. ke là chuỗi đường nối, mỗi ký tự một
  // bậc thụt: "│" (đường dọc của tổ tiên còn anh em phía dưới), " " (trống), "├" / "└" (nhánh của chính dòng này); coCon:
  // dòng có con ngay bên dưới (vẽ đường từ biểu tượng xuống). Chỉ giữ toiDa dòng đầu; tong = tổng số agent trong cây.
  function phang(cay, toiDa = Infinity) {
    const dong = [];
    let tong = 0;
    const ngan = [];
    for (let k = cay.length - 1; k >= 0; k--) ngan.push([cay[k], 0, "", true]);
    while (ngan.length) {
      const [n, sau, tienTo, cuoi] = ngan.pop();
      tong++;
      if (dong.length < toiDa) dong.push({ a: n.a, sau, ke: sau ? tienTo + (cuoi ? "└" : "├") : "", coCon: n.con.length > 0 });
      const tiep = sau ? tienTo + (cuoi ? " " : "│") : "";
      for (let k = n.con.length - 1; k >= 0; k--) ngan.push([n.con[k], sau + 1, tiep, k === n.con.length - 1]);
    }
    return { dong, tong };
  }

  // Danh sách nền (Claude background_tasks_changed, ngữ nghĩa THAY THẾ) vừa đổi: agent từng có trong một danh sách nền
  // trước đó (daThay), nay không còn mà vẫn "đang" → đóng; kèm con cháu còn "đang" của nó (vd. agent bên trong một workflow
  // chạy nền — không bao giờ có tên trong danh sách nền). Agent tiền cảnh (chưa từng ở danh sách nền) không bị đụng tới.
  // Trả về id các agent cần đóng.
  function canDongNen(ds, daThay, idsMoi) {
    const mang = mangCua(ds);
    const moi = new Set(mangCua(idsMoi));
    const dong = new Set();
    for (const a of mang) if (a?.trangThai === "dang" && daThay?.has?.(a.id) && !moi.has(a.id)) dong.add(a.id);
    if (!dong.size) return [];
    const conCua = new Map();
    for (const a of mang) {
      if (!coGiaTri(a?.cha)) continue;
      if (!conCua.has(a.cha)) conCua.set(a.cha, []);
      conCua.get(a.cha).push(a);
    }
    const hang = [...dong];
    while (hang.length) {
      for (const c of conCua.get(hang.pop()) || []) {
        if (c.trangThai !== "dang" || dong.has(c.id) || moi.has(c.id)) continue;
        dong.add(c.id);
        hang.push(c.id);
      }
    }
    return [...dong];
  }

  // Giữ tối đa toiDa agent khi lưu vào tin: ưu tiên agent mới nhất, kèm đủ tổ tiên của chúng (cây trong lịch sử không bị
  // đứt — Ultracode 1000 agent vẫn còn agent workflow làm gốc). Giữ thứ tự ban đầu.
  function chonGiuLai(ds, toiDa) {
    const mang = mangCua(ds);
    if (!(mang.length > toiDa)) return mang.slice();
    const theoId = new Map();
    mang.forEach((a, i) => coGiaTri(a?.id) && !theoId.has(a.id) && theoId.set(a.id, i));
    const giu = new Set();
    for (let i = mang.length - 1; i >= 0 && giu.size < toiDa; i--) {
      if (giu.has(i)) continue;
      const can = [i];
      const daQua = new Set(can);
      let c = mang[i]?.cha;
      while (coGiaTri(c) && theoId.has(c)) {
        const j = theoId.get(c);
        if (daQua.has(j) || giu.has(j)) break;
        daQua.add(j);
        can.push(j);
        c = mang[j]?.cha;
      }
      if (giu.size + can.length <= toiDa) for (const j of can) giu.add(j);
    }
    return mang.filter((_, i) => giu.has(i));
  }

  // ---------------------------------------------------------------- chữ hiển thị
  function dinhDangGiay(s) {
    const t = Math.max(0, Math.round(Number(s) || 0));
    if (t < 60) return `${t}s`;
    if (t < 3600) return `${Math.floor(t / 60)}p ${String(t % 60).padStart(2, "0")}s`;
    return `${Math.floor(t / 3600)}g ${String(Math.floor((t % 3600) / 60)).padStart(2, "0")}p`;
  }

  const motSoLe = (x) => x.toFixed(1).replace(/\.0$/, "").replace(".", ",");
  function dinhDangToken(n) {
    if (!laSo(n) || n < 0) return "";
    if (n < 1000) return String(Math.round(n));
    if (n < 9950) return `${motSoLe(n / 1000)}k`;
    if (n < 999500) return `${Math.round(n / 1000)}k`;
    return `${motSoLe(n / 1e6)}M`;
  }

  // Số giây của một agent. Tin đã lưu: giay. Đang chạy: thời gian CLI báo lần gần nhất (thoiGianMs, nhận lúc mocThoiGian)
  // cộng phần đã trôi từ lúc đó — không nhỏ hơn đồng hồ của giao diện tính từ lúc thấy agent. Đã xong: thời gian CLI báo
  // nếu có, không thì theo đồng hồ giao diện. Không biết → null.
  function giayCua(a, bayGio = Date.now()) {
    if (!a) return null;
    const ms = laSo(a.thoiGianMs) ? a.thoiGianMs : null;
    if (!laSo(a.batDau)) return laSo(a.giay) ? a.giay : ms !== null ? Math.round(ms / 1000) : null;
    if (a.trangThai === "dang") {
      const theoCli = ms === null ? 0 : ms + (laSo(a.mocThoiGian) ? Math.max(0, bayGio - a.mocThoiGian) : 0);
      return Math.round(Math.max(theoCli, bayGio - a.batDau) / 1000);
    }
    if (ms !== null) return Math.round(ms / 1000);
    return Math.round(((laSo(a.ketThuc) ? a.ketThuc : bayGio) - a.batDau) / 1000);
  }

  // Dòng số liệu: "12s · 8 công cụ · 34k token · đang: Read". Engine không báo số công cụ / token (Codex, Gemini CLI,
  // agy) thì đứng "—" ở chỗ đó.
  function dongSo(a, bayGio = Date.now()) {
    const phan = [];
    const giay = giayCua(a, bayGio);
    if (giay !== null) phan.push(dinhDangGiay(giay));
    if (laSo(a?.congCu)) phan.push(`${a.congCu} công cụ`);
    if (laSo(a?.tokens)) phan.push(`${dinhDangToken(a.tokens)} token`);
    if (!laSo(a?.congCu) && !laSo(a?.tokens)) phan.push("—");
    if (a?.trangThai === "dang" && coGiaTri(a.congCuCuoi)) phan.push(`đang: ${a.congCuCuoi}`);
    return phan.join(" · ");
  }

  const agentCay = { TRANG_THAI, dem, loc, dungCay, phang, canDongNen, chonGiuLai, dinhDangGiay, dinhDangToken, giayCua, dongSo };
  if (typeof module !== "undefined" && module.exports) module.exports = agentCay;
  else goc.agentCay = agentCay;
})(typeof window !== "undefined" ? window : globalThis);
