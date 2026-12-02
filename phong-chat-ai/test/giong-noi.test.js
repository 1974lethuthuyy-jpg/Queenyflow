// Kiểm thử mô-đun nói thay gõ (giong-noi.js, giong-noi-xu-ly.js): danh mục model ghim, cài đặt, kiểm âm thanh, tải model
// (máy chủ HTTP cục bộ: chuyển hướng như CDN, tải tiếp bằng Range, sai mã kiểm, hủy), bộ nhận dạng (tiến trình giả), và
// tiến trình nhận dạng thật (nạp model thật nếu có — đặt XTA_THU_MODEL_GIONG_NOI = thư mục dữ liệu app có giong-noi/;
// chạy bằng `node --test test/giong-noi.test.js`, không qua npm test: --test-timeout 60 giây của npm test tính cho cả
// file và cắt ngang bài thử đoạn nói dài với model thật).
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

test("chuanHoaChu: gộp khoảng trắng, giữ nguyên chữ hoa / thường (viết hoa đầu câu làm ở giao diện theo chỗ chèn)", () => {
  assert.equal(gn.chuanHoaChu("  xin   chào\ncác bạn "), "xin chào các bạn");
  assert.equal(gn.chuanHoaChu("về cái lỗi tải model này"), "về cái lỗi tải model này");
  assert.equal(gn.chuanHoaChu("  "), "");
  assert.equal(gn.chuanHoaChu(null), "");
  assert.equal(gn.chuanHoaChu("Claude ơi"), "Claude ơi");
});

test("catDoan: đoạn ngắn giữ nguyên; đoạn dài cắt liền mạch, không gối, mỗi khúc ≤ tối đa, cắt đúng chỗ im lặng", () => {
  const S = gn.TAN_SO;
  const ngan = new Float32Array(S * 20);
  assert.deepEqual(
    gn.catDoan(ngan, 20 * S).map((k) => k.length),
    [ngan.length],
  );
  // "Lời nói" là nhiễu biên độ 0,3; khoảng lặng 0,6 giây mỗi 8 giây (cửa sổ tìm chỗ cắt luôn chứa ít nhất một).
  const lang = [8, 16, 24, 32, 40, 48, 56, 64, 72];
  const pcm = new Float32Array(S * 75);
  let x = 1;
  for (let i = 0; i < pcm.length; i += 1) {
    x = (x * 1103515245 + 12345) % 2147483648;
    pcm[i] = (x / 2147483648 - 0.5) * 0.6;
  }
  for (const t of lang) pcm.fill(0, t * S, (t + 0.6) * S);
  for (const toiDa of [20, 30]) {
    const khuc = gn.catDoan(pcm, toiDa * S);
    assert.ok(khuc.length >= 3, `${toiDa}: ${khuc.length} khúc`);
    let noi = 0;
    for (const k of khuc) {
      assert.equal(k.buffer, pcm.buffer, "subarray, không chép");
      assert.equal(k.byteOffset / 4, noi, "liền mạch, không gối");
      assert.ok(k.length <= toiDa * S, `${toiDa}: khúc ${k.length / S} s`);
      noi += k.length;
    }
    assert.equal(noi, pcm.length, "phủ trọn đoạn nói");
    assert.equal(khuc[0].length / S, { 20: 16.5, 30: 24.5 }[toiDa], `${toiDa}: cắt ở chỗ ngừng muộn nhất trong khúc (khúc dài nhất, không cắt ngang câu)`);
    for (const k of khuc.slice(0, -1)) {
      const cat = (k.byteOffset / 4 + k.length) / S;
      assert.ok(
        lang.some((t) => cat >= t && cat <= t + 0.6),
        `${toiDa}: cắt ở ${cat.toFixed(2)} s phải nằm trong khoảng lặng`,
      );
    }
  }
});

test("catDoan: chỗ ngừng duy nhất nằm ở nửa đầu khúc vẫn được dùng (không cắt ngang câu dài phía sau); không có chỗ ngừng thì cắt ở chỗ nhỏ tiếng nhất", () => {
  const S = gn.TAN_SO;
  const nhieu = (n, bienDo = 0.3) => {
    const p = new Float32Array(n);
    let x = 7;
    for (let i = 0; i < n; i += 1) {
      x = (x * 1103515245 + 12345) % 2147483648;
      p[i] = (x / 2147483648 - 0.5) * 2 * bienDo;
    }
    return p;
  };
  // câu ngắn 8 s + ngừng 0,6 s + câu dài 16,4 s: phải cắt trong chỗ ngừng 8–8,6 s
  let pcm = nhieu(25 * S);
  pcm.fill(0, 8 * S, 8.6 * S);
  let cat = gn.catDoan(pcm, 20 * S)[0].length / S;
  assert.ok(cat >= 8 && cat <= 8.6, `cắt ở ${cat} s`);
  // hai chỗ ngừng có tiếng ồn nền khác nhau (lặng hẳn): chọn chỗ muộn hơn → khúc dài hơn
  pcm = nhieu(25 * S);
  for (let i = 6 * S; i < 6.6 * S; i += 1) pcm[i] *= 0.001;
  for (let i = 15 * S; i < 15.6 * S; i += 1) pcm[i] *= 0.004;
  cat = gn.catDoan(pcm, 20 * S)[0].length / S;
  assert.ok(cat >= 15 && cat <= 15.6, `cắt ở ${cat} s`);
  // không có chỗ ngừng: cắt ở chỗ nhỏ tiếng nhất (một đoạn 0,5 s nhỏ tiếng ở 12 s), không ngắn hơn 1/4 khúc
  pcm = nhieu(25 * S);
  for (let i = 12 * S; i < 12.5 * S; i += 1) pcm[i] *= 0.2;
  cat = gn.catDoan(pcm, 20 * S)[0].length / S;
  assert.ok(cat >= 12 && cat <= 12.5, `cắt ở ${cat} s`);
  // toàn lặng: khúc dài tối đa, không lặp vô tận
  const lang = gn.catDoan(new Float32Array(45 * S), 20 * S);
  assert.ok(lang.length >= 3 && lang.every((k) => k.length <= 20 * S && k.length > 0));
});

test("catDoan (PhoWhisper, toiThieu): tách ở chỗ ngừng đầu tiên sau toiThieu, cả với đoạn ngắn; cắt giữa quãng lặng", () => {
  const S = gn.TAN_SO;
  const nhieu = (n) => {
    const p = new Float32Array(n);
    let x = 3;
    for (let i = 0; i < n; i += 1) {
      x = (x * 1103515245 + 12345) % 2147483648;
      p[i] = (x / 2147483648 - 0.5) * 0.6;
    }
    return p;
  };
  const dai = (ds) => ds.map((k) => +(k.length / S).toFixed(2));
  // đoạn 18 s (ngắn hơn khúc tối đa) có hai câu: ngừng ở 3–3,6 s (trước 8 s: bỏ qua) và 9–9,8 s → tách giữa quãng 9–9,8
  let pcm = nhieu(18 * S);
  pcm.fill(0, 3 * S, 3.6 * S);
  pcm.fill(0, 9 * S, 9.8 * S);
  let ds = gn.catDoan(pcm, 20 * S, { toiThieu: 8 * S });
  assert.equal(ds.length, 2, JSON.stringify(dai(ds)));
  assert.ok(Math.abs(ds[0].length / S - 9.4) <= 0.1, `cắt giữa quãng lặng: ${dai(ds)}`);
  // không có chỗ ngừng nào sau 8 s và ngắn hơn khúc tối đa → giữ nguyên
  pcm = nhieu(15 * S);
  pcm.fill(0, 3 * S, 3.6 * S);
  assert.deepEqual(dai(gn.catDoan(pcm, 20 * S, { toiThieu: 8 * S })), [15]);
  // đoạn dài nhiều câu: mỗi khúc kết thúc ở chỗ ngừng đầu tiên sau 8 s; khúc không có chỗ ngừng thì ≤ 20 s
  pcm = nhieu(70 * S);
  for (const t of [4, 10, 12, 21, 45]) pcm.fill(0, t * S, (t + 0.6) * S);
  ds = gn.catDoan(pcm, 20 * S, { toiThieu: 8 * S });
  // ranh giới các khúc: 10,3 (giữa quãng 10–10,6), 21,3 (giữa 21–21,6), rồi một khúc không có chỗ ngừng (≤ 20 s), rồi
  // giữa quãng 45–45,6
  const ranh = [];
  let tong = 0;
  for (const k of ds.slice(0, -1)) ranh.push(+((tong += k.length) / S).toFixed(2));
  assert.ok(Math.abs(ranh[0] - 10.3) <= 0.1 && Math.abs(ranh[1] - 21.3) <= 0.1, JSON.stringify(ranh));
  assert.ok(ranh[2] - ranh[1] <= 20 && ranh[2] > 29.3, JSON.stringify(ranh));
  assert.ok(ranh[3] >= 45 && ranh[3] <= 45.6, JSON.stringify(ranh));
  let noi = 0;
  for (const k of ds) {
    assert.equal(k.byteOffset / 4, noi);
    assert.ok(k.length <= 20 * S);
    noi += k.length;
  }
  assert.equal(noi, pcm.length);
  // toàn lặng ngắn: một khúc (không lặp vô tận)
  assert.equal(gn.catDoan(new Float32Array(3 * S), 20 * S, { toiThieu: 8 * S }).length, 1);
});

test("thuMucDuLieuModel: Windows để model ở %LOCALAPPDATA%\\<tên app> (không Roaming); thiếu biến / hệ khác: thư mục dữ liệu app", () => {
  const app = "C:\\Users\\An\\AppData\\Roaming\\Xóm Trọ AI";
  assert.equal(gn.thuMucDuLieuModel(app, { nenTang: "win32", localAppData: "C:\\Users\\An\\AppData\\Local" }), "C:\\Users\\An\\AppData\\Local\\Xóm Trọ AI");
  assert.equal(gn.thuMucDuLieuModel(app, { nenTang: "win32", localAppData: "" }), app);
  assert.equal(gn.thuMucDuLieuModel(app, { nenTang: "win32", localAppData: "tuong-doi" }), app);
  assert.equal(gn.thuMucDuLieuModel("/home/an/.config/Xóm Trọ AI", { nenTang: "linux", localAppData: "/x" }), "/home/an/.config/Xóm Trọ AI");
});

test("doiTenCoThuLai: tệp bị phần mềm diệt virus giữ (EPERM / EBUSY) → thử lại rồi đổi được; lỗi khác báo ngay", async () => {
  const d = taoTam();
  const tu = path.join(d, "a.part");
  const den = path.join(d, "a");
  fs.writeFileSync(tu, "x");
  const goc = fs.renameSync;
  let lan = 0;
  try {
    fs.renameSync = (...a) => {
      lan += 1;
      if (lan <= 2) throw Object.assign(new Error("bị giữ"), { code: lan === 1 ? "EPERM" : "EBUSY" });
      return goc(...a);
    };
    await gn.doiTenCoThuLai(tu, den, null, { choMs: 1 });
    assert.equal(lan, 3);
    assert.equal(fs.readFileSync(den, "utf8"), "x");
    lan = 0;
    fs.renameSync = () => {
      lan += 1;
      throw Object.assign(new Error("không có"), { code: "ENOENT" });
    };
    await assert.rejects(gn.doiTenCoThuLai(tu, den, null, { choMs: 1 }), (e) => e.code === "ENOENT");
    assert.equal(lan, 1, "không thử lại lỗi khác");
    lan = 0;
    fs.renameSync = () => {
      lan += 1;
      throw Object.assign(new Error("bị giữ mãi"), { code: "EACCES" });
    };
    await assert.rejects(gn.doiTenCoThuLai(tu, den, null, { soLan: 3, choMs: 1 }), (e) => e.code === "EACCES");
    assert.equal(lan, 4);
  } finally {
    fs.renameSync = goc;
  }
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

test("loiTaiDeDoc: đĩa đầy, mất mạng, tệp bị giữ, tệp hỏng, lỗi khác — gọi đúng tên nút đang hiện", () => {
  assert.match(gn.loiTaiDeDoc(Object.assign(new Error("x"), { code: "ENOSPC" })), /^Ổ đĩa đầy — dọn bớt rồi bấm Tải tiếp \(phần đã tải được giữ lại\)$/);
  assert.match(gn.loiTaiDeDoc(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })), /Mất kết nối mạng.*bấm Tải tiếp/);
  assert.match(gn.loiTaiDeDoc(new Error("net::ERR_INTERNET_DISCONNECTED"), "Tải về"), /^Mất kết nối mạng — kiểm tra mạng rồi bấm Tải về$/);
  assert.match(gn.loiTaiDeDoc(Object.assign(new Error("EPERM: operation not permitted, rename 'C:\\x.part'"), { code: "EPERM" })), /phần mềm diệt virus.*bấm Tải tiếp$/);
  assert.match(gn.loiTaiDeDoc(Object.assign(new Error("Tệp tải về bị hỏng (a.onnx: sai mã kiểm tra)"), { ma: "hong" }), "Tải về"), /^Tệp tải về bị hỏng \(a\.onnx: sai mã kiểm tra\) — bấm Tải về để tải lại tệp này$/);
  assert.equal(gn.loiTaiDeDoc(new Error("Máy chủ trả lỗi 500")), "Máy chủ trả lỗi 500");
  for (const e of [Object.assign(new Error("x"), { code: "ENOSPC" }), new Error("ETIMEDOUT"), Object.assign(new Error("x"), { code: "EBUSY" })])
    assert.doesNotMatch(gn.loiTaiDeDoc(e), /Tải lại\b/, "không gọi tên nút không có");
});

// ---------------------------------------------------------------- bộ nhận dạng với tiến trình giả
function forkGia({ treoNap = false, loiNap = null, chuTraVe = (m) => `chữ ${m.pcm.length}`, treNhanMs = 0 } = {}) {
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
        } else if (m.loai === "nhan-dang") setTimeout(() => !p.daGiet && p.emit("message", { id: m.id, loai: "ket-qua", text: chuTraVe(m), ms: 2 }), treNhanMs);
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
  assert.equal(p0.nhan[0].doan, 20, "PhoWhisper: khúc ≤ 20 giây");
  assert.equal(p0.nhan[0].ngung, 8, "PhoWhisper: tách câu ở chỗ ngừng sau 8 giây");
  assert.equal(p0.nhan[1].ngonNgu, "vi", "PhoWhisper chỉ tiếng Việt: bỏ qua tự nhận");
  await bo.nhanDang(turbo, new Float32Array(5), "tu-dong");
  assert.equal(p0.daGiet, true, "đổi model: tắt tiến trình cũ");
  assert.equal(ds.length, 2);
  assert.equal(ds[1].nhan[1].ngonNgu, "tu-dong");
  assert.equal(ds[1].nhan[0].doan, 30, "turbo: khúc ≤ 30 giây");
  assert.equal(ds[1].nhan[0].ngung, 0, "turbo: chỉ cắt khi dài hơn 30 giây");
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

test("bộ nhận dạng: việc đang chạy lâu hơn hạn rảnh không bị tắt ngang; xong việc mới tính rảnh", async () => {
  const { f, ds } = forkGia({ treNhanMs: 150 });
  const bo = gn.taoBoNhanDang({ fork: f, duongDanXuLy: "x", thuMucApp: "/app", hetGioRanhMs: 40 });
  const kq = await bo.nhanDang(gn.modelCua("pho-small"), new Float32Array(7), "vi");
  assert.equal(kq.text, "chữ 7", "không bị 'Bộ nhận dạng đã dừng'");
  assert.equal(ds[0].daGiet, false);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(bo.dangChay(), false, "rảnh sau khi xong việc thì tắt");
  // lỗi nhận dạng cũng hẹn tắt lại
  const { f: f2, ds: ds2 } = forkGia({ treNhanMs: 10 });
  const bo2 = gn.taoBoNhanDang({ fork: f2, duongDanXuLy: "x", thuMucApp: "/app", hetGioRanhMs: 40, hetGioNhanDangMs: 5 });
  await assert.rejects(bo2.nhanDang(gn.modelCua("pho-small"), new Float32Array(7), "vi"), (e) => e.ma === "het-gio");
  assert.equal(ds2[0].daGiet, true, "hết giờ nhận dạng: tắt tiến trình treo");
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
function ngCanhGia(thuMucApp, { fetchFn = fetch, demTrong } = {}) {
  const xuLy = new Map();
  const guiLen = [];
  const ngCanh = {
    demTrong,
    app: { isPackaged: true },
    ipcMain: { handle: (k, f) => xuLy.set(k, f) },
    nguoiGuiHopLe: (e) => e?.sender === "chinh",
    guiLen: (k, d) => guiLen.push([k, d]),
    thuMucApp: () => thuMucApp,
    khiDonDep: new Set(),
  };
  const { f, ds } = forkGia();
  const moRa = [];
  const boNhoTam = [];
  gn.dangKy(ngCanh, { fork: f, fetch: fetchFn, electron: { shell: { openExternal: (u) => moRa.push(u) }, clipboard: { writeText: (t) => boNhoTam.push(t) } } });
  return { goi: (k, yc, sender = "chinh") => xuLy.get(k)({ sender }, yc), guiLen, ngCanh, ds, moRa, boNhoTam };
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
  assert.deepEqual([kq.ok, kq.text], [true, "chữ 16000"]);
  assert.equal(await h.goi("giong-noi:cai-vcredist", {}), true);
  // chép chữ nhận được (phòng đã đóng): làm ở tiến trình chính, giới hạn độ dài, người gửi lạ bị từ chối
  assert.deepEqual(await h.goi("giong-noi:chep", { text: "xin chào" }), { ok: true });
  assert.deepEqual(await h.goi("giong-noi:chep", { text: 5 }), { ok: false });
  assert.deepEqual(await h.goi("giong-noi:chep", { text: "x" }, "la"), { ok: false, loi: "Không được phép." });
  await h.goi("giong-noi:chep", { text: "a".repeat(30000) });
  assert.deepEqual(
    h.boNhoTam.map((t) => t.length),
    [8, 20000],
  );
  assert.deepEqual(h.moRa, ["https://aka.ms/vs/17/release/vc_redist.x64.exe"]);
  // Xóa model đang nạp: tắt tiến trình trước.
  assert.deepEqual(await h.goi("giong-noi:xoa", { id: "pho-base" }), { ok: true });
  assert.equal(h.ds[0].daGiet, true);
  assert.equal(fs.existsSync(tm), false);
  for (const f of h.ngCanh.khiDonDep) f();
});

test("IPC: tải model là 'việc đang chạy' (✕ / Thoát hẳn hỏi lại); tải dở → trạng thái báo số byte còn trên đĩa, thông báo gọi đúng nút, Xóa dọn được", async () => {
  const app = taoTam();
  const m = gn.modelCua("pho-base");
  const viec = [];
  // Máy chủ giả: "khong" — mất mạng ngay; "mot-khuc" — gửi 1000 byte rồi đứt.
  let cheDo = "khong";
  const fetchGia = async () => {
    if (cheDo === "khong") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    let lan = 0;
    const body = new ReadableStream({
      pull(c) {
        if (lan++ === 0) c.enqueue(new Uint8Array(1000));
        else c.error(Object.assign(new TypeError("terminated"), { cause: { code: "ECONNRESET" } }));
      },
    });
    return new Response(body, { status: 200 });
  };
  let xongViec = () => {};
  const h = ngCanhGia(app, {
    fetchFn: fetchGia,
    demTrong: async (loai, f) => {
      viec.push(`+${loai}`);
      try {
        return await f();
      } finally {
        viec.push(`-${loai}`);
        xongViec();
      }
    },
  });
  const taiVaCho = async () => {
    const xong = new Promise((r) => (xongViec = r));
    assert.deepEqual(await h.goi("giong-noi:tai", { id: "pho-base" }), { ok: true });
    assert.equal(viec.at(-1), "+taiModel", "đếm là việc đang chạy ngay khi bắt đầu tải");
    await xong;
    assert.equal(viec.at(-1), "-taiModel");
    const tt = (await h.goi("giong-noi:trang-thai", {})).danhMuc.find((x) => x.id === "pho-base");
    return { loi: h.guiLen.at(-1)[1].loi, tt };
  };
  // 1) mất mạng trước khi có byte nào: nút vẫn là "Tải về"
  let r = await taiVaCho();
  assert.equal(r.loi, "Mất kết nối mạng — kiểm tra mạng rồi bấm Tải về");
  assert.deepEqual([r.tt.daTai, r.tt.dangTai, r.tt.daCoByte], [false, null, 0]);
  // 2) đứt giữa chừng: còn .part → giao diện hiện "Tải tiếp" + "Xóa phần đã tải"; thông báo gọi đúng "Tải tiếp"
  cheDo = "mot-khuc";
  r = await taiVaCho();
  assert.equal(r.loi, "Mất kết nối mạng — kiểm tra mạng rồi bấm Tải tiếp (phần đã tải được giữ lại)");
  assert.deepEqual([r.tt.daTai, r.tt.dangTai, r.tt.daCoByte], [false, null, 1000]);
  assert.equal(gn.byteDaCo(app, m), 1000);
  assert.deepEqual(viec, ["+taiModel", "-taiModel", "+taiModel", "-taiModel"]);
  // 3) Xóa phần đã tải
  assert.deepEqual(await h.goi("giong-noi:xoa", { id: "pho-base" }), { ok: true });
  assert.equal((await h.goi("giong-noi:trang-thai", {})).danhMuc.find((x) => x.id === "pho-base").daCoByte, 0);
  assert.equal(fs.existsSync(gn.thuMucModel(app, m)), false);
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
// WAV PCM 16 bit mono 16 kHz → Float32Array
function docWav(f) {
  const wav = fs.readFileSync(f);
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
  return pcm;
}
test("tiến trình nhận dạng: model PhoWhisper thật nhận ra câu tiếng Việt (bỏ qua nếu không có model)", { skip: !MODEL_THAT && "đặt XTA_THU_MODEL_GIONG_NOI để chạy" }, async () => {
  const m = gn.modelCua(process.env.XTA_THU_MODEL_ID || "pho-small");
  assert.equal(gn.daTaiModel(MODEL_THAT, m), true, "model trong thư mục thử phải đủ và đã kiểm");
  const pcm = docWav(process.env.XTA_THU_WAV);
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
      const nap = await x.gui({ loai: "nap", thuMuc: gn.thuMucGoc(goc), model: gn.tenThuMuc(m), dtype: m.dtype, doan: m.doanGiay, ngung: m.ngungGiay || 0 });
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

// Đoạn nói dài hơn một khúc (> 30 giây): câu thử lặp lại nhiều lần, cách nhau 0,6 giây lặng. Bản cũ (gối khúc 30 giây +
// ghép chuỗi chung) làm rơi mất cả câu; cắt ở chỗ im phải giữ đủ mọi lần lặp. Model nhiều thứ tiếng (turbo): "Tự nhận
// ngôn ngữ" phải nhận ra tiếng Việt (không ép tiếng Anh rồi dịch).
test("tiến trình nhận dạng: đoạn nói dài (> 30 giây) không rơi câu; turbo tự nhận ra tiếng Việt (bỏ qua nếu không có model)", { skip: !MODEL_THAT && "đặt XTA_THU_MODEL_GIONG_NOI để chạy", timeout: 900_000 }, async () => {
  const m = gn.modelCua(process.env.XTA_THU_MODEL_ID || "pho-small");
  const cau = docWav(process.env.XTA_THU_WAV);
  const lang = new Float32Array(Math.round(gn.TAN_SO * 0.6));
  const soLan = Math.max(3, Math.ceil((48 * gn.TAN_SO) / (cau.length + lang.length)));
  const pcm = new Float32Array(soLan * (cau.length + lang.length));
  for (let i = 0; i < soLan; i += 1) pcm.set(cau, i * (cau.length + lang.length));
  assert.ok(pcm.length > 45 * gn.TAN_SO, `${(pcm.length / gn.TAN_SO).toFixed(1)} giây`);
  const x = moXuLy();
  try {
    const nap = await x.gui({ loai: "nap", thuMuc: gn.thuMucGoc(MODEL_THAT), model: gn.tenThuMuc(m), dtype: m.dtype, doan: m.doanGiay, ngung: m.ngungGiay || 0 });
    assert.equal(nap.loai, "san-sang", JSON.stringify(nap));
    const tu = (process.env.XTA_THU_TU || "động vật,cao cổ,quan sát").split(",");
    const dem = (chu, t) => chu.toLowerCase().split(t).length - 1;
    const soChu = (chu) => chu.trim().split(/\s+/).filter(Boolean).length;
    const mot = await x.gui({ loai: "nhan-dang", pcm: cau, ngonNgu: "vi" });
    const kq = await x.gui({ loai: "nhan-dang", pcm, ngonNgu: "vi" });
    assert.equal(kq.loai, "ket-qua", JSON.stringify(kq));
    // Đủ số chữ (mỗi lần lặp có thể nghe lệch một vài chữ) và đủ số câu: từ đầu câu và từ cuối câu có đủ soLan lần.
    const tiLe = soChu(kq.text) / (soLan * soChu(mot.text));
    assert.ok(tiLe >= 0.9 && tiLe <= 1.1, `số chữ ${soChu(kq.text)} / ${soLan} × ${soChu(mot.text)} = ${tiLe.toFixed(2)}: ${kq.text}`);
    for (const t of (process.env.XTA_THU_TU_CAU || "động vật,quan sát").split(",")) assert.equal(dem(kq.text, t), soLan, `"${t}" phải có ${soLan} lần: ${kq.text}`);
    if (!m.chiTiengViet) {
      const tuDong = await x.gui({ loai: "nhan-dang", pcm: cau, ngonNgu: "tu-dong" });
      assert.equal(tuDong.loai, "ket-qua", JSON.stringify(tuDong));
      assert.equal(tuDong.ngonNgu, "vi", "tự nhận ra tiếng Việt");
      for (const t of tu) assert.ok(tuDong.text.toLowerCase().includes(t), `"${t}" trong "${tuDong.text}"`);
    }
  } finally {
    x.p.kill();
  }
});
