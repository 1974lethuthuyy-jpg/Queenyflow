// Đọc hạn mức gói tháng (giới hạn 5 giờ, hạn mức tuần…) của từng AI qua chính CLI của hãng — không tốn lượt model:
//  - Claude Code: yêu cầu điều khiển "get_usage" (dữ liệu của lệnh /usage) qua stream-json.
//  - Codex: JSON-RPC "account/rateLimits/read" của `codex app-server`; dự phòng: sự kiện token_count trong nhật ký phiên.
//  - Antigravity: `agy -p "/usage" --output-format json` (lệnh chỉ đọc, không chạy lượt AI).
// Kết quả chuẩn hóa: { ok, cuaSo: [{ khoa, nhan, phanTram (0–100), datLaiLuc (ms) }], goi, nguon, capNhatLuc, loi }
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("./cli");

const NHAN_CUA_SO = {
  "5h": "Giới hạn 5 giờ",
  tuan: "Hạn mức tuần",
  "tuan-opus": "Tuần · Opus",
  "tuan-sonnet": "Tuần · Sonnet",
  ngay: "Hạn mức ngày",
};

const so = (x) => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() && Number.isFinite(Number(x)) ? Number(x) : null);
const lamTron = (x) => (x === null ? null : Math.round(x * 10) / 10);

function cuaSo(khoa, phanTram, datLai, nhan) {
  const p = so(phanTram);
  return { khoa, nhan: nhan || NHAN_CUA_SO[khoa] || khoa, phanTram: p === null ? null : lamTron(Math.max(0, p)), datLaiLuc: cli.thoiDiemMs(datLai) };
}

// Chạy một lệnh ngắn: ghi các dòng vào stdin, đọc từng dòng JSON ở stdout; `doc(obj, gui)` trả về kết quả khi xong.
function chayNgan(cauHinh, thamSo, { dauVao = [], doc, docCuoi, thoiGianMs = 45_000, dongStdin = false }) {
  return new Promise((resolve) => {
    const giai = cli.giaiLenh(cli.lenhCua(cauHinh));
    if (!giai) return resolve({ ok: false, loi: "Chưa đặt lệnh." });
    let child;
    try {
      child = cli.chayTienTrinh(giai, thamSo, { cwd: os.tmpdir(), env: cli.moiTruongSach() });
    } catch (e) {
      return resolve({ ok: false, loi: e.message });
    }
    let xong = false;
    let dem = "";
    let toanBo = "";
    let loiRa = "";
    const ket = (kq) => {
      if (xong) return;
      xong = true;
      clearTimeout(hen);
      try {
        child.stdin.end();
      } catch {
        // đã đóng
      }
      cli.dungTienTrinh(child);
      resolve(kq);
    };
    const hen = setTimeout(() => ket({ ok: false, loi: "Quá thời gian chờ." }), thoiGianMs);
    const gui = (o) => {
      try {
        child.stdin.write(`${typeof o === "string" ? o : JSON.stringify(o)}\n`);
      } catch {
        // tiến trình đã thoát
      }
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      const chu = String(d);
      toanBo += chu;
      if (toanBo.length > 2_000_000) toanBo = toanBo.slice(-1_000_000);
      dem += chu;
      let i;
      while ((i = dem.indexOf("\n")) >= 0) {
        const dong = dem.slice(0, i).trim();
        dem = dem.slice(i + 1);
        if (!dong.startsWith("{")) continue;
        try {
          const kq = doc?.(JSON.parse(dong), gui);
          if (kq) return ket(kq);
        } catch {
          // dòng không phải JSON
        }
      }
    });
    child.stderr.on("data", (d) => {
      loiRa += String(d);
      if (loiRa.length > 50_000) loiRa = loiRa.slice(-20_000);
    });
    child.on("error", (e) => ket({ ok: false, loi: e.message }));
    child.on("close", (ma) => {
      const kq = docCuoi?.(toanBo, ma);
      if (kq) return ket(kq);
      ket({ ok: false, loi: (loiRa || toanBo).trim().slice(0, 400) || `Lệnh thoát với mã ${ma}.` });
    });
    child.stdin.on("error", () => {});
    for (const d of dauVao) gui(d);
    if (dongStdin) child.stdin.end();
  });
}

// ---------------------------------------------------------------- Claude Code
function tuGetUsage(r) {
  const ds = [];
  const rl = r?.rate_limits;
  if (!rl) return ds;
  if (Array.isArray(rl.limits)) {
    // Dạng mới: các hàng do máy chủ gửi (kind/group/percent/resets_at/scope).
    for (const h of rl.limits) {
      const tenScope = h.scope?.model?.display_name || h.scope?.surface?.display_name || "";
      let khoa = h.kind === "session" || h.group === "session" ? "5h" : h.kind === "weekly_all" ? "tuan" : `tuan-${tenScope || h.kind || "khac"}`;
      if (khoa.startsWith("tuan-")) khoa = khoa.toLowerCase();
      ds.push({ ...cuaSo(khoa, h.percent, h.resets_at, tenScope ? `Tuần · ${tenScope}` : undefined), mucDo: h.severity, chinh: !!h.is_active });
    }
    return ds;
  }
  const map = { five_hour: "5h", seven_day: "tuan", seven_day_opus: "tuan-opus", seven_day_sonnet: "tuan-sonnet" };
  for (const [k, khoa] of Object.entries(map)) if (rl[k]) ds.push(cuaSo(khoa, rl[k].utilization, rl[k].resets_at));
  for (const m of rl.model_scoped || []) ds.push(cuaSo(`tuan-${String(m.display_name || "model").toLowerCase()}`, m.utilization, m.resets_at, `Tuần · ${m.display_name}`));
  return ds;
}

function hanMucClaude(cauHinh) {
  const thamSo = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence"];
  return chayNgan(cauHinh, thamSo, {
    dauVao: [
      { type: "control_request", request_id: "pca-khoi-tao", request: { subtype: "initialize" } },
      { type: "control_request", request_id: "pca-han-muc", request: { subtype: "get_usage", skip_behaviors: true } },
    ],
    doc(o) {
      if (o.type !== "control_response" || o.response?.request_id !== "pca-han-muc") return null;
      if (o.response.subtype !== "success") return { ok: false, loi: String(o.response.error || "Claude Code không trả hạn mức.") };
      const r = o.response.response || {};
      if (r.rate_limits_available === false) return { ok: false, loi: "Tài khoản này không có hạn mức gói (đang dùng API key hoặc nhà cung cấp khác?)." };
      const ds = tuGetUsage(r);
      const them = r.rate_limits?.extra_usage;
      return {
        ok: ds.length > 0,
        cuaSo: ds,
        goi: r.subscription_type || null,
        tinDungThem: them?.is_enabled ? { daDung: them.used_credits, gioiHan: them.monthly_limit, phanTram: them.utilization, tienTe: them.currency || "USD" } : null,
        nguon: "Claude Code /usage",
        loi: ds.length ? undefined : "Claude Code chưa có số liệu hạn mức.",
      };
    },
  });
}

// ---------------------------------------------------------------- Codex
function khoaTheoPhut(phut, du) {
  const m = so(phut);
  if (m === null) return du;
  if (m <= 6 * 60) return "5h";
  if (m >= 6 * 24 * 60) return "tuan";
  if (m >= 20 * 60 && m <= 28 * 60) return "ngay";
  return `${Math.round(m / 60)}h`;
}

function tuSnapshotCodex(s, { camel }) {
  const ds = [];
  if (!s) return ds;
  for (const [ten, du] of [
    ["primary", "5h"],
    ["secondary", "tuan"],
  ]) {
    const w = s[ten];
    if (!w) continue;
    const phut = camel ? w.windowDurationMins : w.window_minutes;
    const khoa = khoaTheoPhut(phut, du);
    ds.push(cuaSo(khoa, camel ? w.usedPercent : w.used_percent, camel ? w.resetsAt : w.resets_at, NHAN_CUA_SO[khoa] || (phut ? `Cửa sổ ${Math.round(phut / 60)} giờ` : undefined)));
  }
  return ds;
}

function hanMucCodexAppServer(cauHinh) {
  return chayNgan(cauHinh, ["app-server"], {
    dauVao: [{ id: 1, method: "initialize", params: { clientInfo: { name: "ultraconnector", title: "Ultraconnector", version: "2.5.1" } } }],
    doc(o, gui) {
      if (o.id === 1 && (o.result || o.error)) {
        if (o.error) return { ok: false, loi: o.error.message || "initialize lỗi" };
        gui({ method: "initialized" });
        gui({ id: 2, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } });
        return null;
      }
      if (o.id !== 2) return null;
      if (o.error) return { ok: false, loi: o.error.message || "Không đọc được hạn mức Codex." };
      const r = o.result || {};
      const ds = tuSnapshotCodex(r.rateLimits, { camel: true });
      for (const [k, snap] of Object.entries(r.rateLimitsByLimitId || {})) {
        if (k === r.rateLimits?.limitId) continue;
        for (const c of tuSnapshotCodex(snap, { camel: true })) ds.push({ ...c, khoa: `${c.khoa}-${k}`, nhan: `${c.nhan} · ${snap.limitName || k}` });
      }
      return { ok: ds.length > 0, cuaSo: ds, goi: r.rateLimits?.planType || null, nguon: "Codex app-server", loi: ds.length ? undefined : "Codex chưa có số liệu hạn mức." };
    },
  });
}

// Dự phòng: đọc sự kiện token_count mới nhất trong nhật ký phiên ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl
function hanMucCodexNhatKy() {
  const goc = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  const moiNhat = (dir) => {
    try {
      return fs
        .readdirSync(dir)
        .filter((x) => /^\d+$/.test(x))
        .sort((a, b) => Number(b) - Number(a));
    } catch {
      return [];
    }
  };
  const tep = [];
  for (const y of moiNhat(goc).slice(0, 2))
    for (const m of moiNhat(path.join(goc, y)).slice(0, 2))
      for (const d of moiNhat(path.join(goc, y, m)).slice(0, 3)) {
        const dir = path.join(goc, y, m, d);
        try {
          for (const f of fs.readdirSync(dir)) if (f.endsWith(".jsonl")) tep.push(path.join(dir, f));
        } catch {
          // bỏ qua
        }
      }
  const coThoiGian = tep
    .map((f) => {
      try {
        return { f, t: fs.statSync(f).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.t - a.t)
    .slice(0, 6);
  for (const { f, t } of coThoiGian) {
    let noiDung = "";
    try {
      const fd = fs.openSync(f, "r");
      const co = fs.fstatSync(fd).size;
      const doc = Math.min(co, 512 * 1024);
      const buf = Buffer.alloc(doc);
      fs.readSync(fd, buf, 0, doc, co - doc);
      fs.closeSync(fd);
      noiDung = buf.toString("utf8");
    } catch {
      continue;
    }
    const dong = noiDung.split("\n").reverse();
    for (const l of dong) {
      if (!l.includes('"token_count"') || !l.includes("rate_limits")) continue;
      try {
        const o = JSON.parse(l);
        const rl = o.payload?.rate_limits || o.msg?.rate_limits;
        if (!rl) continue;
        const ds = tuSnapshotCodex(rl, { camel: false });
        if (ds.length) return { ok: true, cuaSo: ds, goi: rl.plan_type || null, nguon: "Nhật ký phiên Codex", capNhatLuc: Date.parse(o.timestamp) || t };
      } catch {
        // dòng hỏng
      }
    }
  }
  return { ok: false, loi: "Chưa có nhật ký phiên Codex nào chứa hạn mức (hãy chat với GPT một lượt)." };
}

async function hanMucCodex(cauHinh) {
  const kq = await hanMucCodexAppServer(cauHinh);
  if (kq.ok) return kq;
  const nk = hanMucCodexNhatKy();
  return nk.ok ? nk : { ...kq, loi: kq.loi || nk.loi };
}

// ---------------------------------------------------------------- Antigravity
const RE_PHAN_TRAM = /(percent|utiliz|used|usage|remaining|fraction|left)/i;
const RE_DAT_LAI = /(reset|refresh)/i;
const RE_TEN = /^(name|label|title|display_?name|model|model_?name|bucket|id|window|tier|type)$/i;

// Tìm các "xô" hạn mức trong JSON không rõ cấu trúc: object có trường phần trăm + (thường có) trường thời điểm làm mới.
function timXo(obj, ds = [], tenCha = "", sau = 0) {
  if (!obj || typeof obj !== "object" || sau > 8 || ds.length > 30) return ds;
  if (Array.isArray(obj)) {
    obj.forEach((x) => timXo(x, ds, tenCha, sau + 1));
    return ds;
  }
  const khoa = Object.keys(obj);
  const kPhanTram = khoa.find((k) => RE_PHAN_TRAM.test(k) && so(obj[k]) !== null);
  if (kPhanTram) {
    let v = so(obj[kPhanTram]);
    const conLai = /(remaining|left)/i.test(kPhanTram);
    const tiLe = /(fraction|ratio)/i.test(kPhanTram) || (v <= 1 && !/percent/i.test(kPhanTram));
    if (tiLe) v *= 100;
    if (conLai) v = 100 - v;
    const kDatLai = khoa.find((k) => RE_DAT_LAI.test(k) && (typeof obj[k] === "string" || so(obj[k]) !== null));
    const kTen = khoa.find((k) => RE_TEN.test(k) && typeof obj[k] === "string");
    const ten = (kTen ? obj[kTen] : "") || tenCha || "Hạn mức";
    ds.push({ ten: String(ten), phanTram: v, datLai: kDatLai ? obj[kDatLai] : null, nguyen: obj });
  }
  for (const k of khoa) if (obj[k] && typeof obj[k] === "object") timXo(obj[k], ds, RE_TEN.test(k) ? tenCha : k, sau + 1);
  return ds;
}

function phanLoaiXo(x) {
  const chu = `${x.ten} ${JSON.stringify(x.nguyen).slice(0, 400)}`.toLowerCase();
  if (/week|7.?day|weekly/.test(chu)) return "tuan";
  if (/5.?h|five.?hour|5 giờ/.test(chu)) return "5h";
  if (/\bday\b|daily|24.?h/.test(chu)) return "ngay";
  return null;
}

function tuUsageAgy(text) {
  const t = String(text || "").trim();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {
    const dau = t.indexOf("{");
    const cuoi = t.lastIndexOf("}");
    if (dau >= 0 && cuoi > dau) {
      try {
        j = JSON.parse(t.slice(dau, cuoi + 1));
      } catch {
        j = null;
      }
    }
  }
  if (!j) return null;
  const xo = timXo(j);
  if (!xo.length) return { ok: false, loi: "Antigravity không trả số liệu hạn mức." };
  const ds = xo.slice(0, 12).map((x, i) => {
    const k = phanLoaiXo(x);
    return cuaSo(k ? `${k}${xo.findIndex((y) => phanLoaiXo(y) === k) === i ? "" : `-${i}`}` : `xo-${i}`, x.phanTram, x.datLai, k && xo.findIndex((y) => phanLoaiXo(y) === k) === i ? NHAN_CUA_SO[k] : x.ten);
  });
  return { ok: true, cuaSo: ds, nguon: "Antigravity /usage", goi: j.plan || j.tier || j.subscription || null };
}

function hanMucAgy(cauHinh) {
  const eng = cli.engineCua(cauHinh);
  const chay = (lenh) =>
    chayNgan(cauHinh, ["-p", lenh, "--output-format", "json"], {
      dongStdin: true,
      doc: () => null,
      docCuoi: (toanBo, ma) => (ma === 0 ? tuUsageAgy(toanBo) : null),
    });
  return cli.xepHangEngine(eng, async () => {
    const kq = await chay("/usage");
    if (kq?.ok) return kq;
    const kq2 = await chay("/quota");
    return kq2?.ok ? kq2 : kq || kq2;
  });
}

// ---------------------------------------------------------------- chung
async function layHanMuc(cauHinh) {
  const engine = cauHinh?.engine;
  let kq;
  try {
    if (engine === "claude") kq = await hanMucClaude(cauHinh);
    else if (engine === "codex") kq = await hanMucCodex(cauHinh);
    else if (engine === "agy") kq = await hanMucAgy(cauHinh);
    else kq = { ok: false, loi: "Công cụ này không công bố hạn mức gói." };
  } catch (e) {
    kq = { ok: false, loi: String(e?.message || e) };
  }
  return { ...kq, engine, capNhatLuc: kq.capNhatLuc || Date.now() };
}

// Gộp cập nhật từ sự kiện trong lúc chạy (chỉ vài cửa sổ) vào số liệu đã có.
function hopNhat(cu, moi) {
  const ds = [...(cu?.cuaSo || [])];
  for (const c of moi.cuaSo || []) {
    if (c.phanTram === null && !c.datLaiLuc) continue;
    const i = ds.findIndex((x) => x.khoa === c.khoa);
    const gop = { ...(i >= 0 ? ds[i] : {}), ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null && v !== undefined)) };
    gop.nhan = gop.nhan || NHAN_CUA_SO[gop.khoa] || gop.khoa;
    if (i >= 0) ds[i] = gop;
    else ds.push(gop);
  }
  return { ...(cu || {}), ok: true, cuaSo: ds, trangThai: moi.trangThai || cu?.trangThai, capNhatLuc: Date.now(), nguon: cu?.nguon || moi.nguon };
}

module.exports = { layHanMuc, hopNhat, hanMucCodexNhatKy, tuGetUsage, tuSnapshotCodex, tuUsageAgy, timXo, NHAN_CUA_SO };
