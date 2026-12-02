// Kiểm thử mô-đun nói thay gõ (giong-noi.js, giong-noi-xu-ly.js): danh mục model ghim, cài đặt, kiểm âm thanh, tải model
// (máy chủ HTTP cục bộ: chuyển hướng như CDN, tải tiếp bằng Range, sai mã kiểm, hủy), bộ nhận dạng (tiến trình giả), và
// tiến trình nhận dạng thật (nạp model thật nếu có — đặt XTA_THU_MODEL_GIONG_NOI = thư mục dữ liệu app có giong-noi/).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const { fork } = require("node:child_process");
const gn = require("../giong-noi");

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const thuMucTam = [];
const taoTam = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pca-gn-"));
  thuMucTam.push(d);
  return d;
};
test.after(() => {
  for (const d of thuMucTam) fs.rmSync(d, { recursive: true, force: true });
});

test("danh mục: id duy nhất, mặc định có thật, mỗi model đủ 7 file đúng dạng, đuôi file khớp dtype, ghim commit 40 ký tự", () => {
  const ids = gn.DANH_MUC.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(gn.modelCua(gn.MAC_DINH));
  for (const m of gn.DANH_MUC) {
    assert.match(m.rev, /^[0-9a-f]{40}$/, m.id);
    assert.match(m.repo, /^[\w.-]+\/[\w.-]+$/, m.id);
    const ten = m.files.map((f) => f[0]);
    for (const can of ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json"]) assert.ok(ten.includes(can), `${m.id}: ${can}`);
    const duoi = m.dtype === "q8" ? "_quantized" : `_${m.dtype}`;
    assert.ok(ten.includes(`onnx/encoder_model${duoi}.onnx`) && ten.includes(`onnx/decoder_model_merged${duoi}.onnx`), m.id);
    for (const [p, b, h] of m.files) {
      assert.match(p, /^[\w-]+(\/[\w.-]+)*\.(json|onnx)$/, p);
      assert.ok(!p.includes(".."), p);
      assert.ok(Number.isInteger(b) && b > 100, p);
      assert.match(h, /^[0-9a-f]{64}$/, p);
    }
    assert.equal(gn.tenThuMuc(m), `${m.id}-${m.rev.slice(0, 7)}`);
  }
  assert.ok(gn.tongByte(gn.modelCua("pho-small")) > 240e6 && gn.tongByte(gn.modelCua("pho-small")) < 260e6);
});

test("chuanHoaCaiDat: mặc định, giá trị lạ, deviceId micro an toàn", () => {
  assert.deepEqual(gn.chuanHoaCaiDat(null), { bat: true, model: "pho-small", ngonNgu: "vi", micro: "" });
  assert.deepEqual(gn.chuanHoaCaiDat({ bat: false, model: "turbo", ngonNgu: "tu-dong", micro: "abc123DEF_-=" }), { bat: false, model: "turbo", ngonNgu: "tu-dong", micro: "abc123DEF_-=" });
  assert.deepEqual(gn.chuanHoaCaiDat({ bat: "x", model: "../x", ngonNgu: "en", micro: "<script>" }), { bat: true, model: "pho-small", ngonNgu: "vi", micro: "" });
  assert.equal(gn.chuanHoaCaiDat({ micro: "a".repeat(300) }).micro, "");
  assert.deepEqual(gn.chuanHoaCaiDat([1, 2]), gn.chuanHoaCaiDat(null));
});

test("kiemAmThanh: chỉ Float32Array 0,3 giây – 2 phút, không NaN / vô cực", () => {
  assert.equal(gn.kiemAmThanh(new Float32Array(16000)), "");
  assert.match(gn.kiemAmThanh([0.1, 0.2]), /không hợp lệ/);
  assert.match(gn.kiemAmThanh(new Float64Array(16000)), /không hợp lệ/);
  assert.match(gn.kiemAmThanh(new Float32Array(100)), /quá ngắn/);
  assert.match(gn.kiemAmThanh(new Float32Array(16000 * 126)), /2 phút/);
  const x = new Float32Array(16000);
  x[500] = NaN;
  assert.match(gn.kiemAmThanh(x), /không hợp lệ/);
  x[500] = Infinity;
  assert.match(gn.kiemAmThanh(x), /không hợp lệ/);
});

test("chuanHoaChu: gộp khoảng trắng, viết hoa chữ đầu (cả chữ Việt có dấu)", () => {
  assert.equal(gn.chuanHoaChu("  xin   chào\ncác bạn "), "Xin chào các bạn");
  assert.equal(gn.chuanHoaChu("đọc file giúp mình"), "Đọc file giúp mình");
  assert.equal(gn.chuanHoaChu("ơi"), "Ơi");
  assert.equal(gn.chuanHoaChu("  "), "");
  assert.equal(gn.chuanHoaChu(null), "");
  assert.equal(gn.chuanHoaChu("Claude ơi"), "Claude ơi");
});

// ---------------------------------------------------------------- tải model qua máy chủ cục bộ
// Model giả: 3 file, nội dung ngẫu nhiên. Máy chủ: /<repo>/resolve/<rev>/<file> → 302 sang /cdn/<file> (như Hugging Face),
// /cdn hỗ trợ Range (trừ khi khongRange), có thể làm hỏng nội dung (hong), gửi chậm (cham) hoặc trả 404 (thieu).
function moMayChu(tep, tuyChon = {}) {
  const nhatKy = [];
  const sv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url);
    nhatKy.push({ url: u, range: req.headers.range || "" });
    const m = /^\/thu\/mo-hinh\/resolve\/[0-9a-f]{40}\/(.+)$/.exec(u);
    if (m) {
      res.writeHead(302, { location: `/cdn/${m[1]}` });
      return res.end();
    }
    const c = /^\/cdn\/(.+)$/.exec(u);
    const noiDung = c && tep[c[1]];
    if (!noiDung || tuyChon.thieu === c?.[1]) {
      res.writeHead(404);
      return res.end("khong co");
    }
    let than = tuyChon.hong === c[1] ? Buffer.from(noiDung).fill(7, 0, 10) : noiDung;
    let ma = 200;
    const hdr = { "content-type": "application/octet-stream" };
    const r = /^bytes=(\d+)-$/.exec(req.headers.range || "");
    if (r && !tuyChon.khongRange) {
      const tu = Number(r[1]);
      than = than.subarray(tu);
      ma = 206;
      hdr["content-range"] = `bytes ${tu}-${noiDung.length - 1}/${noiDung.length}`;
    }
    hdr["content-length"] = than.length;
    res.writeHead(ma, hdr);
    if (!tuyChon.cham) return res.end(than);
    // gửi từng khúc 4 KB, nghỉ 5 ms
    let i = 0;
    const tiep = () => {
      if (res.destroyed) return;
      if (i >= than.length) return res.end();
      res.write(than.subarray(i, i + 4096));
      i += 4096;
      setTimeout(tiep, 5);
    };
    tiep();
  });
  return new Promise((ok) => sv.listen(0, "127.0.0.1", () => ok({ sv, nhatKy, nguon: `http://127.0.0.1:${sv.address().port}` })));
}

function modelGia() {
  const tep = {
    "config.json": Buffer.from(JSON.stringify({ a: 1 })),
    "onnx/encoder_model_quantized.onnx": crypto.randomBytes(300_000),
    "onnx/decoder_model_merged_quantized.onnx": crypto.randomBytes(500_000),
  };
  const m = { id: "gia", repo: "thu/mo-hinh", rev: "a".repeat(40), dtype: "q8", files: Object.entries(tep).map(([p, b]) => [p, b.length, sha(b)]) };
  return { m, tep };
}

test("taiModel: theo chuyển hướng CDN, đủ file đúng mã → đánh dấu đã tải; tiến độ tăng dần tới tổng", async () => {
  const { m, tep } = modelGia();
  const { sv, nguon } = await moMayChu(tep);
  const app = taoTam();
  const tienDo = [];
  await gn.taiModel(m, app, { fetchFn: fetch, nguon, onTienDo: (x) => tienDo.push(x) });
  sv.close();
  assert.equal(gn.daTaiModel(app, m), true);
  for (const [p] of m.files) assert.deepEqual(fs.readFileSync(path.join(gn.thuMucModel(app, m), ...p.split("/"))), tep[p]);
  assert.equal(tienDo.at(-1).daTai, gn.tongByte(m));
  assert.equal(tienDo.at(-1).tong, gn.tongByte(m));
  for (let i = 1; i < tienDo.length; i++) assert.ok(tienDo[i].daTai >= tienDo[i - 1].daTai);
  // Hỏng một file sau khi tải (đổi kích thước): không còn là "đã tải".
  fs.appendFileSync(path.join(gn.thuMucModel(app, m), "config.json"), "x");
  assert.equal(gn.daTaiModel(app, m), false);
});

test("taiModel: có .part dở → gửi Range và nối tiếp; máy chủ không hỗ trợ Range → tải lại từ đầu, vẫn đúng", async () => {
  for (const khongRange of [false, true]) {
    const { m, tep } = modelGia();
    const { sv, nguon, nhatKy } = await moMayChu(tep, { khongRange });
    const app = taoTam();
    const tm = gn.thuMucModel(app, m);
    const p = "onnx/decoder_model_merged_quantized.onnx";
    fs.mkdirSync(path.join(tm, "onnx"), { recursive: true });
    fs.writeFileSync(path.join(tm, `${p}.part`), tep[p].subarray(0, 123_457));
    await gn.taiModel(m, app, { fetchFn: fetch, nguon });
    sv.close();
    assert.equal(gn.daTaiModel(app, m), true, `khongRange=${khongRange}`);
    assert.deepEqual(fs.readFileSync(path.join(tm, ...p.split("/"))), tep[p]);
    assert.ok(nhatKy.some((x) => x.range === "bytes=123457-"), "có gửi Range");
    assert.equal(fs.existsSync(path.join(tm, `${p}.part`)), false);
  }
});

test("taiModel: nội dung sai mã kiểm → báo hỏng, xóa phần tải, không đánh dấu; file đã đủ thì lần sau không tải lại", async () => {
  const { m, tep } = modelGia();
  const p = "onnx/encoder_model_quantized.onnx";
  const { sv, nguon } = await moMayChu(tep, { hong: p });
  const app = taoTam();
  await assert.rejects(gn.taiModel(m, app, { fetchFn: fetch, nguon }), (e) => e.ma === "hong" && /sai mã kiểm tra/.test(e.message));
  sv.close();
  const tm = gn.thuMucModel(app, m);
  assert.equal(fs.existsSync(path.join(tm, `${p}.part`)), false);
  assert.equal(gn.daTaiModel(app, m), false);
  assert.ok(fs.existsSync(path.join(tm, "config.json")), "file trước đó đã đúng thì giữ");
  // Lần sau với máy chủ đúng: config.json không bị tải lại.
  const { sv: sv2, nguon: nguon2, nhatKy } = await moMayChu(tep);
  await gn.taiModel(m, app, { fetchFn: fetch, nguon: nguon2 });
  sv2.close();
  assert.equal(gn.daTaiModel(app, m), true);
  assert.ok(!nhatKy.some((x) => x.url.endsWith("/config.json")), "không tải lại file đã đủ");
});

test("taiModel: hủy giữa chừng → AbortError, giữ phần đã tải; lần sau tải tiếp phần còn lại", async () => {
  const { m, tep } = modelGia();
  const { sv, nguon } = await moMayChu(tep, { cham: true });
  const app = taoTam();
  const ac = new AbortController();
  let daHuy = false;
  await assert.rejects(
    gn.taiModel(m, app, {
      fetchFn: fetch,
      nguon,
      signal: ac.signal,
      onTienDo: ({ daTai }) => {
        if (!daHuy && daTai > 150_000) {
          daHuy = true;
          ac.abort();
        }
      },
      bayGio: () => Date.now() * 1000, // báo tiến độ mỗi khúc
    }),
    (e) => e.name === "AbortError",
  );
  sv.close();
  const tm = gn.thuMucModel(app, m);
  const part = path.join(tm, "onnx", "encoder_model_quantized.onnx.part");
  assert.ok(fs.existsSync(part) && fs.statSync(part).size > 0, "giữ phần đã tải");
  const { sv: sv2, nguon: nguon2, nhatKy } = await moMayChu(tep);
  await gn.taiModel(m, app, { fetchFn: fetch, nguon: nguon2 });
  sv2.close();
  assert.equal(gn.daTaiModel(app, m), true);
  assert.ok(nhatKy.some((x) => x.range.startsWith("bytes=")), "tải tiếp bằng Range");
});

test("taiModel: máy chủ trả 404 → lỗi rõ ràng, không đánh dấu", async () => {
  const { m, tep } = modelGia();
  const { sv, nguon } = await moMayChu(tep, { thieu: "config.json" });
  const app = taoTam();
  await assert.rejects(gn.taiModel(m, app, { fetchFn: fetch, nguon }), /404/);
  sv.close();
  assert.equal(gn.daTaiModel(app, m), false);
});

test("loiTaiDeDoc: đĩa đầy, mất mạng, lỗi khác", () => {
  assert.match(gn.loiTaiDeDoc(Object.assign(new Error("x"), { code: "ENOSPC" })), /Ổ đĩa đầy/);
  assert.match(gn.loiTaiDeDoc(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })), /Mất kết nối mạng/);
  assert.match(gn.loiTaiDeDoc(new Error("net::ERR_INTERNET_DISCONNECTED")), /Mất kết nối mạng/);
  assert.equal(gn.loiTaiDeDoc(new Error("Máy chủ trả lỗi 500")), "Máy chủ trả lỗi 500");
});

// ---------------------------------------------------------------- bộ nhận dạng với tiến trình giả
function forkGia({ treoNap = false, loiNap = null, chuTraVe = (m) => `chữ ${m.pcm.length}` } = {}) {
  const ds = [];
  const f = () => {
    const p = new EventEmitter();
    p.daGiet = false;
    p.nhan = [];
    p.postMessage = (m) => {
      p.nhan.push(m);
      setTimeout(() => {
        if (p.daGiet) return;
        if (m.loai === "nap") {
          if (treoNap) return;
          p.emit("message", loiNap ? { id: m.id, loai: "loi", ...loiNap } : { id: m.id, loai: "san-sang", ms: 1 });
        } else if (m.loai === "nhan-dang") p.emit("message", { id: m.id, loai: "ket-qua", text: chuTraVe(m), ms: 2 });
      }, 2);
    };
    p.kill = () => {
      p.daGiet = true;
      setTimeout(() => p.emit("exit", 0), 1);
    };
    ds.push(p);
    return p;
  };
  return { f, ds };
}

test("bộ nhận dạng: nạp một lần, nhận dạng lần lượt, đổi model thì tắt tiến trình cũ; PhoWhisper luôn ép tiếng Việt", async () => {
  const { f, ds } = forkGia();
  const bo = gn.taoBoNhanDang({ fork: f, duongDanXuLy: "x.js", thuMucApp: "/app" });
  const pho = gn.modelCua("pho-small");
  const turbo = gn.modelCua("turbo");
  const [a, b] = await Promise.all([bo.nhanDang(pho, new Float32Array(10), "tu-dong"), bo.nhanDang(pho, new Float32Array(20), "vi")]);
  assert.equal(a.text, "chữ 10");
  assert.equal(b.text, "chữ 20");
  assert.equal(ds.length, 1);
  const p0 = ds[0];
  assert.deepEqual(
    p0.nhan.map((m) => m.loai),
    ["nap", "nhan-dang", "nhan-dang"],
  );
  assert.equal(p0.nhan[0].model, gn.tenThuMuc(pho));
  assert.equal(p0.nhan[0].thuMuc, path.join("/app", "giong-noi"));
  assert.equal(p0.nhan[1].ngonNgu, "vi", "PhoWhisper chỉ tiếng Việt: bỏ qua tự nhận");
  await bo.nhanDang(turbo, new Float32Array(5), "tu-dong");
  assert.equal(p0.daGiet, true, "đổi model: tắt tiến trình cũ");
  assert.equal(ds.length, 2);
  assert.equal(ds[1].nhan[1].ngonNgu, "tu-dong");
  assert.equal(bo.modelDangNap(), "turbo");
  bo.dung();
  assert.equal(bo.dangChay(), false);
});

test("bộ nhận dạng: lỗi nạp (thiếu Visual C++) trả mã lỗi; hết giờ nạp → tắt tiến trình; tiến trình thoát → việc đang chờ bị từ chối", async () => {
  const { f: f1 } = forkGia({ loiNap: { ma: "thieu-vcredist", chiTiet: "dlopen" } });
  const bo1 = gn.taoBoNhanDang({ fork: f1, duongDanXuLy: "x", thuMucApp: "/app" });
  assert.deepEqual(await bo1.nap(gn.modelCua("pho-small")), { ok: false, ma: "thieu-vcredist", loi: "dlopen" });
  await assert.rejects(bo1.nhanDang(gn.modelCua("pho-small"), new Float32Array(9), "vi"), (e) => e.ma === "thieu-vcredist");

  const { f: f2, ds: ds2 } = forkGia({ treoNap: true });
  const bo2 = gn.taoBoNhanDang({ fork: f2, duongDanXuLy: "x", thuMucApp: "/app", hetGioNapMs: 30 });
  assert.equal((await bo2.nap(gn.modelCua("pho-small"))).ma, "het-gio");
  assert.equal(ds2[0].daGiet, true);
  assert.equal(bo2.dangChay(), false);

  const { f: f3, ds: ds3 } = forkGia({ treoNap: true });
  const bo3 = gn.taoBoNhanDang({ fork: f3, duongDanXuLy: "x", thuMucApp: "/app" });
  const hua = bo3.nhanDang(gn.modelCua("pho-small"), new Float32Array(9), "vi");
  setTimeout(() => ds3[0].emit("exit", 1), 10);
  await assert.rejects(hua, (e) => e.ma === "thoat");
});

test("bộ nhận dạng: rảnh quá lâu thì tự tắt tiến trình", async () => {
  const { f, ds } = forkGia();
  const bo = gn.taoBoNhanDang({ fork: f, duongDanXuLy: "x", thuMucApp: "/app", hetGioRanhMs: 40 });
  await bo.nhanDang(gn.modelCua("pho-base"), new Float32Array(3), "vi");
  assert.equal(bo.dangChay(), true);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(bo.dangChay(), false);
  assert.equal(ds[0].daGiet, true);
});

// ---------------------------------------------------------------- IPC
function ngCanhGia(thuMucApp) {
  const xuLy = new Map();
  const guiLen = [];
  const ngCanh = {
    app: { isPackaged: true },
    ipcMain: { handle: (k, f) => xuLy.set(k, f) },
    nguoiGuiHopLe: (e) => e?.sender === "chinh",
    guiLen: (k, d) => guiLen.push([k, d]),
    thuMucApp: () => thuMucApp,
    khiDonDep: new Set(),
  };
  const { f, ds } = forkGia();
  const moRa = [];
  gn.dangKy(ngCanh, { fork: f, fetch, electron: { shell: { openExternal: (u) => moRa.push(u) } } });
  return { goi: (k, yc, sender = "chinh") => xuLy.get(k)({ sender }, yc), guiLen, ngCanh, ds, moRa };
}

test("IPC: người gửi lạ bị từ chối; trạng thái liệt kê model; nhận dạng kiểm model / đã tải / âm thanh; dọn dẹp tắt tiến trình", async () => {
  const app = taoTam();
  const h = ngCanhGia(app);
  assert.deepEqual(await h.goi("giong-noi:trang-thai", {}, "la"), { ok: false, loi: "Không được phép." });
  const tt = await h.goi("giong-noi:trang-thai", {});
  assert.deepEqual(
    tt.danhMuc.map((m) => [m.id, m.daTai]),
    [
      ["pho-small", false],
      ["pho-base", false],
      ["turbo", false],
    ],
  );
  assert.equal((await h.goi("giong-noi:tai", { id: "../x" })).ok, false);
  assert.equal((await h.goi("giong-noi:nhan-dang", { id: "khong-co", pcm: new Float32Array(16000) })).ma, "model");
  assert.equal((await h.goi("giong-noi:nhan-dang", { id: "pho-small", pcm: new Float32Array(16000) })).ma, "chua-tai");
  // Giả như đã tải (file đủ kích thước + dấu đã kiểm).
  const m = gn.modelCua("pho-base");
  const tm = gn.thuMucModel(app, m);
  for (const [p, b] of m.files) {
    fs.mkdirSync(path.dirname(path.join(tm, ...p.split("/"))), { recursive: true });
    fs.closeSync(fs.openSync(path.join(tm, ...p.split("/")), "w"));
    fs.truncateSync(path.join(tm, ...p.split("/")), b);
  }
  fs.writeFileSync(path.join(tm, ".da-kiem"), JSON.stringify({ rev: m.rev, files: m.files }));
  assert.equal((await h.goi("giong-noi:trang-thai", {})).danhMuc.find((x) => x.id === "pho-base").daTai, true);
  assert.equal((await h.goi("giong-noi:nhan-dang", { id: "pho-base", pcm: [1, 2, 3] })).ma, "am-thanh");
  const kq = await h.goi("giong-noi:nhan-dang", { id: "pho-base", pcm: new Float32Array(16000) });
  assert.deepEqual([kq.ok, kq.text], [true, "Chữ 16000"]);
  assert.equal(await h.goi("giong-noi:cai-vcredist", {}), true);
  assert.deepEqual(h.moRa, ["https://aka.ms/vs/17/release/vc_redist.x64.exe"]);
  // Xóa model đang nạp: tắt tiến trình trước.
  assert.deepEqual(await h.goi("giong-noi:xoa", { id: "pho-base" }), { ok: true });
  assert.equal(h.ds[0].daGiet, true);
  assert.equal(fs.existsSync(tm), false);
  for (const f of h.ngCanh.khiDonDep) f();
});

// ---------------------------------------------------------------- tiến trình nhận dạng thật (Node, không Electron)
function moXuLy() {
  const p = fork(path.join(__dirname, "..", "giong-noi-xu-ly.js"), [], { serialization: "advanced", stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let id = 0;
  const cho = new Map();
  p.on("message", (m) => {
    cho.get(m.id)?.(m);
    cho.delete(m.id);
  });
  return {
    p,
    gui: (m) =>
      new Promise((ok) => {
        const i = ++id;
        cho.set(i, ok);
        p.send({ ...m, id: i });
      }),
  };
}

test("tiến trình nhận dạng: chưa nạp → lỗi chua-nap; model thiếu file → model-hong; âm thanh sai dạng → lỗi", async () => {
  const x = moXuLy();
  try {
    assert.equal((await x.gui({ loai: "nhan-dang", pcm: new Float32Array(16000), ngonNgu: "vi" })).ma, "chua-nap");
    const rong = taoTam();
    const kq = await x.gui({ loai: "nap", thuMuc: rong, model: "khong-co-1234567", dtype: "q8" });
    assert.equal(kq.loai, "loi");
    assert.equal(kq.ma, "model-hong");
    assert.equal((await x.gui({ loai: "nhan-dang", pcm: [1, 2], ngonNgu: "vi" })).loai, "loi");
  } finally {
    x.p.kill();
  }
});

const MODEL_THAT = process.env.XTA_THU_MODEL_GIONG_NOI;
test("tiến trình nhận dạng: model PhoWhisper thật nhận ra câu tiếng Việt (bỏ qua nếu không có model)", { skip: !MODEL_THAT && "đặt XTA_THU_MODEL_GIONG_NOI để chạy" }, async () => {
  const m = gn.modelCua(process.env.XTA_THU_MODEL_ID || "pho-small");
  assert.equal(gn.daTaiModel(MODEL_THAT, m), true, "model trong thư mục thử phải đủ và đã kiểm");
  const wav = fs.readFileSync(process.env.XTA_THU_WAV);
  let q = 12;
  let off = -1;
  let du = 0;
  while (q + 8 <= wav.length) {
    const id = wav.toString("ascii", q, q + 4);
    const sz = wav.readUInt32LE(q + 4);
    if (id === "data") {
      off = q + 8;
      du = sz;
      break;
    }
    q += 8 + sz + (sz & 1);
  }
  const pcm = new Float32Array(du / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = wav.readInt16LE(off + i * 2) / 32768;
  // Hai lần: thư mục như đã cho, rồi qua một thư mục có chữ tiếng Việt (giống "%APPDATA%\\Xóm Trọ AI" trên Windows) —
  // đường dẫn ngoài ASCII phải đi lối đọc file vào bộ nhớ (encoder + decoder) và vẫn nhận dạng đúng.
  const coDau = fs.mkdtempSync(path.join(os.tmpdir(), "pca-gn-Xóm Trọ AI-"));
  thuMucTam.push(coDau);
  fs.symlinkSync(gn.thuMucGoc(MODEL_THAT), path.join(coDau, "giong-noi"), "dir");
  for (const [goc, napBoNho] of [
    [MODEL_THAT, /[^\x20-\x7e]/.test(MODEL_THAT) ? 2 : 0],
    [coDau, 2],
  ]) {
    const x = moXuLy();
    try {
      const nap = await x.gui({ loai: "nap", thuMuc: gn.thuMucGoc(goc), model: gn.tenThuMuc(m), dtype: m.dtype });
      assert.equal(nap.loai, "san-sang", JSON.stringify(nap));
      assert.equal(nap.napBoNho, napBoNho, goc);
      const kq = await x.gui({ loai: "nhan-dang", pcm, ngonNgu: "vi" });
      assert.equal(kq.loai, "ket-qua", JSON.stringify(kq));
      const chu = kq.text.toLowerCase();
      for (const tu of (process.env.XTA_THU_TU || "động vật,cao cổ,quan sát").split(",")) assert.ok(chu.includes(tu), `"${tu}" trong "${kq.text}"`);
    } finally {
      x.p.kill();
    }
  }
});
