// Kiểm thử dich.js bằng một "Ollama giả" (node:http trên cổng ngẫu nhiên của 127.0.0.1) và một goiAiCli giả.
// Không gọi AI thật, không cần Ollama, không ra mạng.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const dich = require("../dich");

const ngu = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Ollama giả

const nhatKy = []; // các yêu cầu /api/chat đã nhận (body JSON)
const trangThaiCham = { daDong: false };

function layNguon(noiDung) {
  const m = /<source_(?:text|code)>\n([\s\S]*)\n<\/source_(?:text|code)>/.exec(noiDung);
  return m ? m[1] : "";
}

// "Model" giả: dịch = thay vài cụm chữ; tóm tắt / giải thích / gộp trả câu cố định để dễ kiểm.
function traLoiGia(body) {
  const he = body.messages[0].content;
  const user = body.messages[body.messages.length - 1].content;
  const nguon = layNguon(user);
  if (/consecutive parts/.test(user)) return `- TỔNG HỢP ${(nguon.match(/\[Part \d+\]/g) || []).length} phần`;
  if (/^You summarize/.test(he)) return `- Tóm tắt ${(/P\d+/.exec(nguon) || ["?"])[0]}`;
  if (/^You explain code/.test(he)) return "**Mục đích:** in lời chào.";
  return nguon.replace(/Paragraph/g, "Đoạn").replace(/Hello world/g, "Xin chào thế giới");
}

const guiJson = (res, ma, o) => {
  res.writeHead(ma, { "content-type": "application/json" });
  res.end(JSON.stringify(o));
};

async function phatTungDong(res, cacDong, treMs) {
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  for (const o of cacDong) {
    if (res.destroyed) return;
    res.write(`${JSON.stringify(o)}\n`);
    if (treMs) await ngu(treMs);
  }
  res.end();
}

const dongChat = (content) => ({ model: "gia", message: { role: "assistant", content }, done: false });
const DONG_XONG = { model: "gia", message: { role: "assistant", content: "" }, done: true, done_reason: "stop" };

function catManh(s, soManh = 6) {
  const kyTu = Array.from(s);
  const co = Math.max(1, Math.ceil(kyTu.length / soManh));
  const ra = [];
  for (let i = 0; i < kyTu.length; i += co) ra.push(kyTu.slice(i, i + co).join(""));
  return ra;
}

async function xuLyChat(req, res, body) {
  nhatKy.push(body);
  const model = body.model;
  if (model === "thieu") return guiJson(res, 404, { error: "model 'thieu' not found" });
  if (model === "het-ram") return guiJson(res, 500, { error: "model requires more system memory (9.1 GiB) than is available (4.2 GiB)" });
  if (model === "khong-think" && "think" in body) return guiJson(res, 400, { error: '"khong-think" does not support thinking' });
  if (model === "cham") {
    trangThaiCham.daDong = false;
    res.on("close", () => {
      if (!res.writableFinished) trangThaiCham.daDong = true;
    });
    return phatTungDong(res, [...Array.from({ length: 200 }, () => dongChat("chữ ")), DONG_XONG], 25);
  }
  if (model === "loi-giua") return phatTungDong(res, [dongChat("Xin "), dongChat("chào"), { error: "llama runner process has terminated: exit status 2" }], 5);
  if (model === "ngat") {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write(`${JSON.stringify(dongChat("Xin "))}\n`);
    await ngu(20);
    return res.destroy();
  }
  if (model === "treo-dau") return undefined; // nhận yêu cầu nhưng không bao giờ trả lời (đang nạp model / bị treo)
  if (model === "treo-giua") {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write(`${JSON.stringify(dongChat("Xin"))}\n`);
    return undefined; // rồi im lặng mãi
  }
  if (model === "rong") return phatTungDong(res, [dongChat(""), { ...DONG_XONG, message: { role: "assistant", content: "", thinking: "Hmm…" } }], 0);
  if (model === "vo-tan") {
    // Không phải Ollama: đổ dữ liệu mãi không xuống dòng.
    res.writeHead(200, { "content-type": "text/plain" });
    const manh = "x".repeat(64 * 1024);
    const viet = () => {
      while (!res.destroyed && res.write(manh));
      if (!res.destroyed) res.once("drain", viet);
    };
    return viet();
  }
  if (model === "ban") return guiJson(res, 503, { error: "server busy, please try again.  maximum pending requests exceeded" });
  if (model === "nhung") return guiJson(res, 400, { error: '"nhung" does not support chat' });
  let traLoi = traLoiGia(body);
  if (model === "suy-nghi") traLoi = `<think>\nLet me think about the user's request.\n</think>\n\n${traLoi}`;
  if (model === "loi-dan") traLoi = `Here is the translation:\n${traLoi}`;
  return phatTungDong(res, [...catManh(traLoi).map(dongChat), DONG_XONG], 15);
}

async function xuLyPull(req, res, body) {
  if (body.model === "khong-co") return phatTungDong(res, [{ status: "pulling manifest" }, { error: "pull model manifest: file does not exist" }], 5);
  if (body.model === "cham-tai") {
    return phatTungDong(res, Array.from({ length: 100 }, (_, i) => ({ status: "pulling aaa", digest: "sha256:aaa", total: 5e9, completed: i * 1e7 })), 25);
  }
  const lop = [0, 250, 500, 750, 1000].map((c) => ({ status: "pulling aaa", digest: "sha256:aaa", total: 1000, completed: c }));
  return phatTungDong(
    res,
    [{ status: "pulling manifest" }, ...lop, { status: "pulling bbb", digest: "sha256:bbb", total: 100, completed: 100 }, { status: "verifying sha256 digest" }, { status: "writing manifest" }, { status: "success" }],
    5,
  );
}

function docThan(req) {
  return new Promise((resolve) => {
    let s = "";
    req.setEncoding("utf8");
    req.on("data", (d) => (s += d));
    req.on("end", () => resolve(s));
  });
}

async function xuLyYeuCau(req, res) {
  res.on("error", () => {});
  const duongDan = new URL(req.url, "http://x").pathname;
  if (req.method === "GET" && duongDan === "/api/version") return guiJson(res, 200, { version: "0.13.0" });
  if (req.method === "GET" && duongDan === "/api/tags") {
    return guiJson(res, 200, {
      models: [
        { name: "qwen3:8b", model: "qwen3:8b", size: 5_225_388_164, details: { parameter_size: "8.2B" } },
        { name: "gemma3:4b", model: "gemma3:4b", size: 3_338_801_804 },
      ],
    });
  }
  const body = JSON.parse((await docThan(req)) || "{}");
  if (req.method === "POST" && duongDan === "/api/chat") return xuLyChat(req, res, body);
  if (req.method === "POST" && duongDan === "/api/pull") return xuLyPull(req, res, body);
  return guiJson(res, 404, { error: "404 page not found" });
}

async function moMayChu(xuLy) {
  const mc = http.createServer(xuLy);
  await new Promise((r) => mc.listen(0, "127.0.0.1", r));
  return { mc, diaChi: `http://127.0.0.1:${mc.address().port}` };
}

function dongMayChu(mc) {
  mc.closeAllConnections();
  return new Promise((r) => mc.close(r));
}

let mayChu;
let diaChi;
let diaChiTat; // cổng vừa đóng → ECONNREFUSED

before(async () => {
  ({ mc: mayChu, diaChi } = await moMayChu(xuLyYeuCau));
  const tam = await moMayChu(() => {});
  diaChiTat = tam.diaChi;
  await dongMayChu(tam.mc);
});

after(() => dongMayChu(mayChu));

const cauHinh = (them = {}) => ({ nguon: "ollama", diaChi, model: "qwen3:8b", ...them });

// ---------------------------------------------------------------- kiemTraOllama

test("kiemTraOllama: Ollama đang chạy → phiên bản và danh sách model (GB)", async () => {
  const kq = await dich.kiemTraOllama({ diaChi });
  assert.equal(kq.chay, true);
  assert.equal(kq.phienBan, "0.13.0");
  assert.deepEqual(kq.models, [
    { ten: "qwen3:8b", coGB: 5.2 },
    { ten: "gemma3:4b", coGB: 3.3 },
  ]);
  // Gõ thiếu "http://" và có "/" cuối vẫn được.
  const kq2 = await dich.kiemTraOllama({ diaChi: `${diaChi.replace("http://", "")}/` });
  assert.equal(kq2.chay, true);
});

test("kiemTraOllama: Ollama tắt, địa chỉ sai, máy treo → chay:false, không ném lỗi, chờ tối đa ~2 giây", async () => {
  const tat = await dich.kiemTraOllama({ diaChi: diaChiTat });
  assert.equal(tat.chay, false);
  assert.deepEqual(tat.models, []);
  assert.match(tat.loi, /Không kết nối được Ollama/);

  const sai = await dich.kiemTraOllama({ diaChi: "ftp://127.0.0.1:11434" });
  assert.equal(sai.chay, false);
  assert.match(sai.loi, /không hợp lệ/);

  const { mc, diaChi: diaChiTreo } = await moMayChu(() => {}); // nhận kết nối nhưng không bao giờ trả lời
  try {
    const bd = Date.now();
    const treo = await dich.kiemTraOllama({ diaChi: diaChiTreo });
    const mat = Date.now() - bd;
    assert.equal(treo.chay, false);
    assert.match(treo.loi, /không phản hồi/);
    assert.ok(mat >= 1500 && mat < 3500, `mất ${mat} ms`);
  } finally {
    await dongMayChu(mc);
  }
});

// ---------------------------------------------------------------- chay qua Ollama

test("chay dich: stream NDJSON, onChu nhận chữ dần dần, tham số gửi Ollama đúng", async () => {
  nhatKy.length = 0;
  const chu = [];
  const kq = await dich.chay({ ma: "d1", loai: "dich", text: "Hello world, how are you?", cauHinh: cauHinh(), onChu: (t) => chu.push(t) });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, "Xin chào thế giới, how are you?");
  assert.equal(kq.nguon, "Ollama · qwen3:8b");
  assert.equal(kq.daHuy, false);
  assert.ok(chu.length >= 1);
  for (let i = 1; i < chu.length; i += 1) assert.ok(chu[i].length > chu[i - 1].length);
  for (const t of chu) assert.ok(kq.text.startsWith(t), `"${t}" không phải phần đầu của kết quả`);

  assert.equal(nhatKy.length, 1);
  const b = nhatKy[0];
  assert.equal(b.model, "qwen3:8b");
  assert.equal(b.stream, true);
  assert.equal(b.keep_alive, "10m");
  assert.equal(b.think, false);
  assert.equal(b.options.temperature, 0.2);
  assert.equal(b.options.num_ctx, 8192);
  assert.ok(b.options.num_predict > 0);
  assert.equal(b.messages[0].role, "system");
  assert.match(b.messages[0].content, /into natural, fluent Vietnamese/);
  assert.match(b.messages[0].content, /Output only the Vietnamese translation/);
  assert.equal(b.messages[1].role, "user");
  assert.match(b.messages[1].content, /<source_text>\nHello world, how are you\?\n<\/source_text>$/);
});

test("onChu: chữ đến dần (dài dần), gộp nhịp tối đa ~16 lần/giây", async () => {
  const chu = [];
  const p = dich.chay({ ma: "nhip", loai: "dich", text: "Hello world, stream please.", cauHinh: cauHinh({ model: "cham" }), onChu: (t) => chu.push(t) });
  await ngu(650); // máy giả gửi một mẩu mỗi 25 ms ≈ 26 mẩu
  dich.huy("nhip");
  const kq = await p;
  assert.equal(kq.daHuy, true);
  assert.ok(chu.length >= 3, `onChu chỉ được gọi ${chu.length} lần`);
  assert.ok(chu.length <= 13, `onChu bị gọi ${chu.length} lần — không gộp nhịp`);
  for (let i = 1; i < chu.length; i += 1) assert.ok(chu[i].length > chu[i - 1].length && chu[i].startsWith(chu[i - 1]));
});

test("chay dich: văn bản dài → chia khối ≤ 5000 ký tự ở ranh giới đoạn, gửi lần lượt, ghép đúng thứ tự", async () => {
  nhatKy.length = 0;
  const doan = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}. ${"The quick brown fox jumps over the lazy dog. ".repeat(22).trim()}`);
  const text = doan.join("\n\n");
  const khoi = dich.tachKhoi(text, 5000);
  assert.ok(khoi.length >= 3, `chỉ có ${khoi.length} khối`);

  const chu = [];
  const kq = await dich.chay({ ma: "d2", loai: "dich", text, cauHinh: cauHinh(), onChu: (t) => chu.push(t) });
  assert.equal(kq.ok, true, kq.loi);
  assert.deepEqual(
    nhatKy.map((b) => layNguon(b.messages[1].content)),
    khoi,
  );
  for (const b of nhatKy) assert.ok(layNguon(b.messages[1].content).length <= 5000);
  assert.match(nhatKy[1].messages[1].content, new RegExp(`This is part 2 of ${khoi.length} of a longer message`));
  assert.equal(kq.text, khoi.map((k) => k.replace(/Paragraph/g, "Đoạn")).join("\n\n"));
  const viTri = doan.map((_, i) => kq.text.indexOf(`Đoạn ${i + 1}.`));
  assert.ok(viTri.every((v, i) => v >= 0 && (i === 0 || v > viTri[i - 1])), "các đoạn không đúng thứ tự");
  // Chữ đang viết luôn là phần đầu của kết quả cuối (khối trước xong rồi mới tới khối sau).
  for (const t of chu) assert.ok(kq.text.startsWith(t));
  assert.ok(chu.some((t) => t.includes("Đoạn 5.")));
});

test("chay dich: khối code giữ nguyên, không gửi cho model (trừ khi bật dichTrongCode)", async () => {
  const code = "```python\n# remove duplicate rows\nrows = list(dict.fromkeys(rows))\n\nprint(len(rows))\n```";
  const text = `Hello world, here is the fix:\n\n${code}\n\nHello world, it works now.`;

  nhatKy.length = 0;
  const kq = await dich.chay({ ma: "d3", loai: "dich", text, cauHinh: cauHinh() });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, `Xin chào thế giới, here is the fix:\n\n${code}\n\nXin chào thế giới, it works now.`);
  assert.equal(nhatKy.length, 2);
  assert.ok(nhatKy.every((b) => !b.messages[1].content.includes("dict.fromkeys")));
  assert.match(nhatKy[0].messages[0].content, /Copy fenced code blocks/);

  nhatKy.length = 0;
  const kq2 = await dich.chay({ ma: "d4", loai: "dich", text, cauHinh: cauHinh({ dichTrongCode: true }) });
  assert.equal(kq2.ok, true, kq2.loi);
  assert.equal(nhatKy.length, 1);
  assert.ok(nhatKy[0].messages[1].content.includes("dict.fromkeys"));
  assert.match(nhatKy[0].messages[0].content, /translate only code comments and user-facing string literals/);
});

test("chay dich: chỉ có code hoặc không có chữ → giữ nguyên, không gọi model", async () => {
  nhatKy.length = 0;
  const code = "```js\nconst a = 1;\n```";
  const kq = await dich.chay({ ma: "d5", loai: "dich", text: code, cauHinh: cauHinh() });
  assert.equal(kq.ok, true);
  assert.ok(kq.text.startsWith(code));
  assert.match(kq.text, /chỉ có code/);
  const kq2 = await dich.chay({ ma: "d6", loai: "dich", text: "👍 123 — https://example.com", cauHinh: cauHinh() });
  assert.equal(kq2.ok, true);
  assert.match(kq2.text, /Không có lời văn nào cần dịch/);
  assert.equal(nhatKy.length, 0);
});

test("chay tom-tat: văn bản ngắn → một lần gọi; văn bản dài → tóm tắt từng phần rồi gộp", async () => {
  nhatKy.length = 0;
  const ngan = await dich.chay({ ma: "t1", loai: "tom-tat", text: "P1 The deploy finished and all tests passed.", cauHinh: cauHinh() });
  assert.equal(ngan.ok, true, ngan.loi);
  assert.equal(ngan.text, "- Tóm tắt P1");
  assert.match(nhatKy[0].messages[0].content, /^You summarize/);
  assert.match(nhatKy[0].messages[0].content, /If the text contains code, say briefly what the code does/);

  nhatKy.length = 0;
  const text = Array.from({ length: 9 }, (_, i) => `P${i + 1} ${"Status update about the migration work. ".repeat(40).trim()}`).join("\n\n");
  const soKhoi = dich.tachKhoi(text, 5000).length;
  assert.ok(soKhoi >= 3);
  const chu = [];
  const kq = await dich.chay({ ma: "t2", loai: "tom-tat", text, cauHinh: cauHinh(), onChu: (t) => chu.push(t) });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, `- TỔNG HỢP ${soKhoi} phần`);
  assert.equal(nhatKy.length, soKhoi + 1);
  const gop = nhatKy[nhatKy.length - 1].messages[1].content;
  assert.match(gop, /summaries of consecutive parts of ONE long message/);
  assert.match(gop, /\[Part 1\]\n- Tóm tắt P1/);
  assert.ok(chu.some((t) => /đang xử lý phần 1\//.test(t)));
});

test("chay giai-thich-code: ngôn ngữ trong prompt, code thô gửi nguyên văn (không thêm rào)", async () => {
  nhatKy.length = 0;
  const code = 'const md = "```";\nconsole.log(md);\n\nfunction chao(ten) {\n  return `Xin chào ${ten}`;\n}';
  const kq = await dich.chay({ ma: "g1", loai: "giai-thich-code", text: code, cauHinh: cauHinh({ ngonNguCode: "javascript {.lop}" }) });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, "**Mục đích:** in lời chào.");
  assert.equal(nhatKy.length, 1);
  const u = nhatKy[0].messages[1].content;
  assert.match(u, /^Explain the javascript code between <source_code> and <\/source_code> in Vietnamese\./);
  assert.equal(layNguon(u), code);
  const he = nhatKy[0].messages[0].content;
  for (const phan of ["**Mục đích:**", "**Cách hoạt động:**", "**Đầu vào / đầu ra:**", "**Lưu ý:**"]) assert.ok(he.includes(phan), phan);
});

test("huy: dừng giữa chừng → daHuy, đóng kết nối, không gọi onChu sau khi hủy; việc khác vẫn chạy tiếp", async () => {
  let daHuy = false;
  let sauHuy = 0;
  const bd = Date.now();
  const viecCham = dich.chay({
    ma: "h1",
    loai: "dich",
    text: "Hello world, this one is slow.",
    cauHinh: cauHinh({ model: "cham" }),
    onChu: () => {
      if (daHuy) sauHuy += 1;
      else {
        daHuy = true;
        assert.equal(dich.huy("h1"), true);
      }
    },
  });
  const viecKhac = dich.chay({ ma: "h2", loai: "dich", text: "Hello world", cauHinh: cauHinh() });
  const [kq, kqKhac] = await Promise.all([viecCham, viecKhac]);
  assert.equal(kq.ok, false);
  assert.equal(kq.daHuy, true);
  assert.match(kq.text, /chữ/);
  assert.ok(Date.now() - bd < 2000, `mất ${Date.now() - bd} ms`);
  assert.equal(kqKhac.ok, true, kqKhac.loi);
  assert.equal(kqKhac.text, "Xin chào thế giới");
  await ngu(150);
  assert.equal(sauHuy, 0);
  assert.equal(trangThaiCham.daDong, true, "máy chủ phải thấy kết nối bị đóng");
  assert.equal(dich.huy("h1"), false); // đã xong
  assert.equal(dich.huy("khong-co-viec-nay"), false);
});

test("chay: Ollama tắt, thiếu model, hết RAM, lỗi giữa dòng, ngắt kết nối → ok:false, lời báo tiếng Việt", async () => {
  const thu = (them, text = "Hello world") => dich.chay({ loai: "dich", text, cauHinh: cauHinh(them) });

  const tat = await thu({ diaChi: diaChiTat });
  assert.equal(tat.ok, false);
  assert.match(tat.loi, /Không kết nối được Ollama ở http:\/\/127\.0\.0\.1:\d+ — Ollama chưa chạy hoặc chưa cài/);
  assert.equal(tat.nguon, "Ollama · qwen3:8b");

  const thieu = await thu({ model: "thieu" });
  assert.match(thieu.loi, /Chưa có model “thieu” trên máy/);
  assert.match(thieu.loi, /ollama pull thieu/);

  assert.match((await thu({ model: "het-ram" })).loi, /không đủ bộ nhớ để chạy “het-ram”/);
  assert.match((await thu({ model: "loi-giua" })).loi, /Ollama báo lỗi: llama runner process has terminated/);
  assert.match((await thu({ model: "ngat" })).loi, /ngắt kết nối giữa chừng/);
  assert.match((await thu({ diaChi: "ftp://may" })).loi, /Địa chỉ Ollama không hợp lệ/);
  assert.match((await thu({ model: "ten có khoảng trắng" })).loi, /Tên model không hợp lệ/);
});

test("chay: model không nhận think → tự gửi lại không có think; bỏ <think>…</think> và lời dẫn", async () => {
  nhatKy.length = 0;
  const kq = await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "khong-think" }) });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, "Xin chào thế giới");
  assert.equal(nhatKy.length, 2);
  assert.equal(nhatKy[0].think, false);
  assert.equal("think" in nhatKy[1], false);

  const chu = [];
  const suyNghi = await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "suy-nghi" }), onChu: (t) => chu.push(t) });
  assert.equal(suyNghi.text, "Xin chào thế giới");
  assert.ok(chu.every((t) => !/think/i.test(t)), "không được hiện phần suy nghĩ");

  const loiDan = await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "loi-dan" }) });
  assert.equal(loiDan.text, "Xin chào thế giới");

  // Văn bản gốc tự mở đầu như một lời dẫn → dòng đó là nội dung thật, phải giữ; <think> giữa câu cũng giữ.
  const goc = "Here is the summary of the meeting:\n\n- Hello world";
  assert.equal((await dich.chay({ loai: "dich", text: goc, cauHinh: cauHinh() })).text, "Here is the summary of the meeting:\n\n- Xin chào thế giới");
  assert.equal((await dich.chay({ loai: "dich", text: "Hello world, wrap it in <think> tags.", cauHinh: cauHinh() })).text, "Xin chào thế giới, wrap it in <think> tags.");
});

test("chay: tham số sai → ok:false, không ném lỗi", async () => {
  assert.match((await dich.chay({ loai: "dich-ngược", text: "x", cauHinh: cauHinh() })).loi, /Không biết việc/);
  assert.match((await dich.chay({ loai: "dich", text: "  \n ", cauHinh: cauHinh() })).loi, /Không có nội dung/);
  assert.match((await dich.chay({ loai: "dich", text: "a".repeat(200_001), cauHinh: cauHinh() })).loi, /quá dài/);
  const rong = await dich.chay();
  assert.equal(rong.ok, false);
});

// ---------------------------------------------------------------- taiModel

test("taiModel: tiến độ % gộp mọi lớp, trạng thái tiếng Việt; lỗi tên model; Ollama tắt; hủy", async () => {
  const tienDo = [];
  const kq = await dich.taiModel({ diaChi, model: "qwen3:8b", onTienDo: (t) => tienDo.push(t) });
  assert.deepEqual(kq, { ok: true, loi: "" });
  assert.equal(tienDo[0].trangThai, "Đang lấy thông tin model…");
  assert.equal(tienDo[0].phanTram, null);
  const phanTram = tienDo.map((t) => t.phanTram).filter((p) => p !== null);
  assert.deepEqual(phanTram.slice(0, 5), [0, 25, 50, 75, 100]);
  assert.ok(phanTram.every((p, i) => i === 0 || p >= phanTram[i - 1]));
  assert.ok(tienDo.some((t) => /^Đang tải /.test(t.trangThai)));
  assert.ok(tienDo.some((t) => t.trangThai === "Đang kiểm tra dữ liệu…"));
  assert.deepEqual(tienDo[tienDo.length - 1], { trangThai: "Xong", phanTram: 100, daTai: 1100, tong: 1100 });

  const khongCo = await dich.taiModel({ diaChi, model: "khong-co" });
  assert.equal(khongCo.ok, false);
  assert.match(khongCo.loi, /Không tìm thấy model “khong-co” trong thư viện Ollama/);

  assert.match((await dich.taiModel({ diaChi, model: "" })).loi, /Tên model không hợp lệ/);
  assert.match((await dich.taiModel({ diaChi: diaChiTat, model: "qwen3:8b" })).loi, /Không kết nối được Ollama/);

  const ac = new AbortController();
  const bd = Date.now();
  const huy = await dich.taiModel({
    diaChi,
    model: "cham-tai",
    signal: ac.signal,
    onTienDo: (t) => {
      if (t.phanTram > 0) ac.abort();
    },
  });
  assert.equal(huy.ok, false);
  assert.equal(huy.daHuy, true);
  assert.ok(Date.now() - bd < 2000);
});

// ---------------------------------------------------------------- nguồn "ai"

test('chay nguồn "ai": gọi goiAiCli với prompt tiếng Anh, chuyển chữ đang viết, nguồn "Gemini (AI trong app)"', async () => {
  const goi = [];
  const goiAiCli = async ({ id, prompt, onChu }) => {
    goi.push({ id, prompt });
    onChu("Here is the translation:\nXin");
    await ngu(90);
    onChu("Here is the translation:\nXin chào");
    setTimeout(() => onChu("muộn — phải bị bỏ qua"), 10);
    return { ok: true, text: "Here is the translation:\nXin chào thế giới." };
  };
  const chu = [];
  const kq = await dich.chay({ ma: "a1", loai: "dich", text: "Hello world.", cauHinh: { nguon: "ai", ai: "gemini" }, goiAiCli, onChu: (t) => chu.push(t) });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, "Xin chào thế giới.");
  assert.equal(kq.nguon, "Gemini (AI trong app)");
  await ngu(40);
  assert.deepEqual(chu, ["Xin", "Xin chào"]);
  assert.equal(goi.length, 1);
  assert.equal(goi[0].id, "gemini");
  assert.match(goi[0].prompt, /^You are a professional translator/);
  assert.match(goi[0].prompt, /<source_text>\nHello world\.\n<\/source_text>$/);

  // AI lạ → mặc định Claude; code nằm chung khối được gửi kèm lời dặn giữ nguyên.
  const kq2 = await dich.chay({
    loai: "dich",
    text: "Fix:\n\n```js\nx = 1\n```",
    cauHinh: { nguon: "ai", ai: "khong-ro" },
    goiAiCli: async ({ id, prompt }) => ({ ok: true, text: `${id}|${prompt.includes("x = 1")}` }),
  });
  assert.equal(kq2.text, "claude|true");
  assert.equal(kq2.nguon, "Claude (AI trong app)");
});

test('chay nguồn "ai": DeepSeek là AI dịch hợp lệ (không bị đổi về Claude), lỗi không trả lời mang tên DeepSeek', async () => {
  const kq = await dich.chay({
    loai: "dich",
    text: "Hello world.",
    cauHinh: { nguon: "ai", ai: "deepseek" },
    goiAiCli: async ({ id }) => ({ ok: true, text: `${id}: Xin chào thế giới.` }),
  });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.text, "deepseek: Xin chào thế giới.");
  assert.equal(kq.nguon, "DeepSeek (AI trong app)");
  const loi = await dich.chay({ loai: "dich", text: "Hello world.", cauHinh: { nguon: "ai", ai: "deepseek" }, goiAiCli: async () => ({ ok: false }) });
  assert.equal(loi.ok, false);
  assert.equal(loi.loi, "DeepSeek không trả lời được.");
});

test('chay nguồn "ai": lỗi CLI, thiếu goiAiCli, hủy khi đang chờ CLI', async () => {
  const loi = await dich.chay({ loai: "tom-tat", text: "Hello there", cauHinh: { nguon: "ai" }, goiAiCli: async () => ({ ok: false, text: "Claude chưa đăng nhập — bấm Đăng nhập." }) });
  assert.equal(loi.ok, false);
  assert.equal(loi.loi, "Claude chưa đăng nhập — bấm Đăng nhập.");

  const nem = await dich.chay({ loai: "dich", text: "Hello there", cauHinh: { nguon: "ai" }, goiAiCli: () => Promise.reject(new Error("hỏng")) });
  assert.equal(nem.ok, false);

  const thieu = await dich.chay({ loai: "dich", text: "Hello there", cauHinh: { nguon: "ai" } });
  assert.equal(thieu.ok, false);
  assert.match(thieu.loi, /chưa nối được AI/);

  let tinHieu;
  const p = dich.chay({
    ma: "a2",
    loai: "dich",
    text: "Hello there",
    cauHinh: { nguon: "ai" },
    goiAiCli: ({ signal }) => {
      tinHieu = signal;
      return new Promise(() => {}); // CLI treo
    },
  });
  await ngu(30);
  assert.equal(dich.huy("a2"), true);
  const kq = await p;
  assert.equal(kq.daHuy, true);
  assert.equal(tinHieu.aborted, true);
});

// ---------------------------------------------------------------- laTiengAnh

test("laTiengAnh: tiếng Anh, tiếng Việt, trộn, chỉ code", () => {
  const anh = [
    "The server bill is due in three days. I'll take the CSV deduplication bounty and post an update to the team channel once it passes review.",
    "Got it, thanks for the update!",
    "Fixed bug in parser. Added tests. Updated README.",
    "I've reviewed the plan. Khánh said “không cần vội”, so we can wait until Monday to deploy the update.", // trộn, phần lớn tiếng Anh
    "```js\nconst a = 1;\n```\nThis sets the counter to one before the loop starts.",
    "**Note:** see [the docs](https://example.com) before you run `npm test` again.",
  ];
  const khong = [
    "Hóa đơn server sẽ đến hạn sau ba ngày. Mình sẽ nhận việc khử trùng lặp CSV và báo lên kênh nhóm.",
    "Mình đã fix bug trong file config rồi, bạn test lại giúp nhé.", // trộn, phần lớn tiếng Việt
    "Tôi đã thử chạy lệnh nhưng nó báo lỗi: the file is not found",
    "```python\nrows = list(dict.fromkeys(rows))\nprint('done')\n```", // chỉ code
    "const result = await fetch(url);\nif (!result.ok) throw new Error(failed);", // code không có rào
    "`npm install` https://example.com/docs ./src/main.js C:\\Users\\khanh\\notes.txt",
    "toi da sua xong roi, ban xem lai nhe", // tiếng Việt không dấu
    "OK",
    "",
  ];
  for (const t of anh) assert.equal(dich.laTiengAnh(t), true, t);
  for (const t of khong) assert.equal(dich.laTiengAnh(t), false, t);
  assert.equal(dich.laTiengAnh(null), false);
  assert.equal(dich.laTiengAnh("The quick brown fox jumps over the lazy dog. ".repeat(5000)), true);
});

// ---------------------------------------------------------------- tachKhoi

test("tachKhoi: gom đoạn ≤ giới hạn, không cắt khối code, cắt khối/dòng quá dài, giữ thứ tự", () => {
  assert.deepEqual(dich.tachKhoi("Hello\r\n\r\n\r\nWorld"), ["Hello\n\nWorld"]);
  assert.deepEqual(dich.tachKhoi(""), []);

  const doan = (n, dai) => `P${n} ${"x".repeat(dai - 2 - String(n).length)}`; // đúng `dai` ký tự
  assert.deepEqual(
    dich.tachKhoi([doan(1, 400), doan(2, 400), doan(3, 400)].join("\n\n"), 1000).map((k) => k.length),
    [802, 400],
  );

  // Khối code (có dòng trống bên trong) vừa giới hạn → đứng nguyên trong một khối, sang khối mới nếu cần.
  const code = `\`\`\`js\n${"let a = 1;\n".repeat(25)}\n${"let b = 2;\n".repeat(25)}\`\`\``;
  assert.ok(code.length > 400 && code.length < 1000);
  const k1 = dich.tachKhoi(`${doan(1, 600)}\n\n${code}\n\nAfter.`, 1000);
  assert.deepEqual(k1, [doan(1, 600), `${code}\n\nAfter.`]);
  assert.deepEqual(dich.tachKhoi(`${doan(1, 300)}\n\n${code}`, 1000), [`${doan(1, 300)}\n\n${code}`]);

  // Khối code dài hơn giới hạn → cắt theo dòng, mỗi mảnh có rào mở/đóng, ghép lại đủ các dòng.
  const dongCode = Array.from({ length: 120 }, (_, i) => `const x${i} = ${i}; // dòng ${i}`);
  const k2 = dich.tachKhoi(`~~~~python\n${dongCode.join("\n")}\n~~~~`, 1000);
  assert.ok(k2.length >= 3);
  for (const k of k2) {
    assert.ok(k.length <= 1000, `khối dài ${k.length}`);
    assert.ok(k.startsWith("~~~~python\n") && k.endsWith("\n~~~~"));
  }
  assert.deepEqual(k2.flatMap((k) => k.split("\n").slice(1, -1)), dongCode);

  // Một dòng rất dài → cắt ở ranh giới câu; một "từ" dài → cắt cứng, ghép lại đúng nguyên văn.
  const cau = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} is here.`);
  const k3 = dich.tachKhoi(cau.join(" "), 500);
  assert.ok(k3.length > 1 && k3.every((k) => k.length <= 500 && /\.$/.test(k)));
  assert.equal(k3.join(" "), cau.join(" "));
  const tu = "y".repeat(2500);
  assert.deepEqual(dich.tachKhoi(tu, 1000).map((k) => k.length), [1000, 1000, 500]);
  assert.equal(dich.tachKhoi(tu, 1000).join(""), tu);

  // Khối code chưa đóng rào kéo tới hết văn bản; ``` trong cùng dòng không phải rào.
  assert.deepEqual(dich.tachKhoi("Intro\n```\nopen\n\nstill code"), ["Intro\n\n```\nopen\n\nstill code"]);
  assert.deepEqual(dich.tachKhoi("Use ```x``` inline\n\nNext"), ["Use ```x``` inline\n\nNext"]);

  // Mặc định 5000; mọi khối đều ≤ giới hạn và đủ nội dung.
  const tron = Array.from({ length: 40 }, (_, i) => (i % 5 === 0 ? `\`\`\`\n${"code line\n".repeat(50 + i)}\`\`\`` : doan(i, 300 + i * 37))).join("\n\n");
  const k4 = dich.tachKhoi(tron);
  assert.ok(k4.every((k) => k.length <= 5000));
  assert.equal(k4.join("\n\n"), tron);
});

test("MODEL_GOI_Y: là gợi ý, có tên, dung lượng và ghi chú tiếng Việt; có model mặc định", () => {
  assert.ok(dich.MODEL_GOI_Y.length >= 4);
  for (const m of dich.MODEL_GOI_Y) {
    assert.match(m.ten, /^[\w.]+:[\w.]+$/);
    assert.ok(m.coGB > 0);
    assert.equal(m.goiY, true);
    assert.match(m.ghiChu, /gợi ý/);
  }
  assert.ok(dich.MODEL_GOI_Y.some((m) => m.ten === dich.MODEL_MAC_DINH));
  for (const ten of ["qwen3:8b", "qwen2.5:7b", "gemma3:4b", "gemma3:12b"]) assert.ok(dich.MODEL_GOI_Y.some((m) => m.ten === ten), ten);
});

// ---------------------------------------------------------------- rà soát: hết giờ, nối khối, lời báo lỗi, heuristic

// Chạy một việc, tự hủy sau `toiDaMs` để kiểm thử không bao giờ treo (kể cả khi tính năng hết giờ hỏng).
async function chayCoHan(yc, toiDaMs = 3000) {
  const ma = yc.ma || `han-${Math.random()}`;
  const hen = setTimeout(() => dich.huy(ma), toiDaMs);
  try {
    return await dich.chay({ ...yc, ma });
  } finally {
    clearTimeout(hen);
  }
}

test("hết giờ: Ollama im lặng giữa chừng → báo 'ngừng gửi dữ liệu' (không phải 'ngắt kết nối'), giữ chữ đã có; mặc định 120 giây", async () => {
  assert.equal(dich.CHO_IM_LANG_MS, 120_000);
  assert.ok(dich.CHO_PHAN_HOI_MS >= dich.CHO_IM_LANG_MS, "chờ phản hồi đầu (nạp model) không được ngắn hơn chờ im lặng");
  const bd = Date.now();
  const kq = await chayCoHan({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "treo-giua" }), onChu: () => {}, choImLangMs: 300 });
  assert.equal(kq.daHuy, false, "phải tự hết giờ, không phải chờ người dùng bấm Hủy");
  assert.equal(kq.ok, false);
  assert.match(kq.loi, /ngừng gửi dữ liệu/);
  assert.doesNotMatch(kq.loi, /ngắt kết nối/);
  assert.equal(kq.text, "Xin");
  assert.ok(Date.now() - bd < 2000, `mất ${Date.now() - bd} ms`);
});

test("hết giờ: Ollama không trả lời gì (treo khi nạp model) → báo 'không phản hồi sau…', không treo", async () => {
  const bd = Date.now();
  const kq = await chayCoHan({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "treo-dau" }), choPhanHoiMs: 300, choImLangMs: 5000 });
  assert.equal(kq.daHuy, false);
  assert.equal(kq.ok, false);
  assert.match(kq.loi, /không phản hồi sau/);
  assert.ok(Date.now() - bd < 2000, `mất ${Date.now() - bd} ms`);
});

test("chay dich: bảng / danh sách / dòng dài bị chia khối vẫn liền mạch (không chèn dòng trống giữa bảng)", async () => {
  const bang = ["| # | Task | Owner | Status |", "|---|---|---|---|", ...Array.from({ length: 120 }, (_, i) => `| ${i} | Migrate table number ${i} to the new schema | Claude | done |`)].join("\n");
  const ds = Array.from({ length: 150 }, (_, i) => `- Step ${i}: rename the variable in module ${i} and rerun the tests`).join("\n");
  const dongDai = Array.from({ length: 300 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
  for (const text of [`Here is the status table:\n\n${bang}\n\nAll done.`, ds, dongDai]) {
    nhatKy.length = 0;
    const kq = await dich.chay({ loai: "dich", text, cauHinh: cauHinh() }); // model giả trả lại nguyên văn
    assert.equal(kq.ok, true, kq.loi);
    assert.ok(nhatKy.length >= 2, "văn bản phải bị chia khối");
    assert.equal(kq.text, text);
    // Phần bị cắt giữa bảng / danh sách: dặn model dịch nguyên trạng, đừng "sửa" (thêm hàng tiêu đề, đánh số lại…).
    assert.match(nhatKy[1].messages[1].content, /may begin or end in the middle of a list, table or paragraph/);
  }
});

test("chay: model trả về rỗng → ok:false, không đưa nguyên văn tiếng Anh ra làm bản dịch", async () => {
  const ollama = await dich.chay({ loai: "dich", text: "Hello world, how are you today?", cauHinh: cauHinh({ model: "rong" }) });
  assert.equal(ollama.ok, false);
  assert.match(ollama.loi, /không trả lời gì/);
  const ai = await dich.chay({ loai: "dich", text: "Hello world, how are you today?", cauHinh: { nguon: "ai" }, goiAiCli: async () => ({ ok: true, text: "" }) });
  assert.equal(ai.ok, false);
  assert.match(ai.loi, /không trả lời gì/);
});

test("hiệu năng: laTiengAnh / chay không chặn tiến trình chính với chuỗi dài không khoảng trắng (regex tuyến tính)", async () => {
  const kho = ["a".repeat(20000), "a.".repeat(10000), "[".repeat(20000), "[a](".repeat(5000), "<".repeat(20000), "a'".repeat(10000), `${"x@".repeat(10000)}`];
  const bd = Date.now();
  for (const s of kho) assert.equal(dich.laTiengAnh(s), false);
  assert.ok(Date.now() - bd < 300, `laTiengAnh mất ${Date.now() - bd} ms`);
  const bd2 = Date.now();
  const kq = await dich.chay({ loai: "dich", text: `Note: ${"a.".repeat(60000)}`, cauHinh: { nguon: "ai" }, goiAiCli: async () => ({ ok: true, text: "Ghi chú" }) });
  assert.equal(kq.ok, true, kq.loi);
  assert.ok(Date.now() - bd2 < 1500, `chay mất ${Date.now() - bd2} ms`);
});

test("lời báo: taiModel ở địa chỉ không phải Ollama (HTTP 404) → báo sai địa chỉ, không đổ cho tên model", async () => {
  const { mc, diaChi: diaChiLa } = await moMayChu((req, res) => {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("404 page not found");
  });
  try {
    const kq = await dich.taiModel({ diaChi: diaChiLa, model: "qwen3:8b" });
    assert.equal(kq.ok, false);
    assert.match(kq.loi, /không có API của Ollama/);
    assert.doesNotMatch(kq.loi, /Không tìm thấy model/);
  } finally {
    await dongMayChu(mc);
  }
});

test("lời báo: gõ https:// cho Ollama chạy http, hay cổng của dịch vụ khác (không phải HTTP) → tiếng Việt, không hiện lỗi thô", async () => {
  const sai = diaChi.replace("http://", "https://");
  for (const loi of [(await dich.kiemTraOllama({ diaChi: sai })).loi, (await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ diaChi: sai }) })).loi]) {
    assert.match(loi, /http:\/\//);
    assert.doesNotMatch(loi, /SSL routines|EPROTO/);
  }
  const mc = require("node:net").createServer((s) => {
    s.on("error", () => {});
    s.resume(); // đọc (bỏ) dữ liệu để thấy phía app đóng kết nối, không thì close() chờ mãi
    s.end("SSH-2.0-OpenSSH_9.6\r\n");
  });
  await new Promise((r) => mc.listen(0, "127.0.0.1", r));
  try {
    const khac = `http://127.0.0.1:${mc.address().port}`;
    for (const loi of [(await dich.kiemTraOllama({ diaChi: khac })).loi, (await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ diaChi: khac }) })).loi]) {
      assert.match(loi, /không trả lời như Ollama/);
      assert.doesNotMatch(loi, /Parse Error/);
    }
  } finally {
    await new Promise((r) => mc.close(r));
  }
});

test("lời báo: Ollama bận (503), model không trò chuyện được (embedding) → tiếng Việt", async () => {
  assert.match((await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "ban" }) })).loi, /Ollama đang bận/);
  const nhung = (await dich.chay({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "nhung" }) })).loi;
  assert.match(nhung, /Model “nhung” không dùng để trò chuyện/);
  assert.doesNotMatch(nhung, /does not support/);
});

test("laTiengAnh: tiếng Việt không dấu có từ trùng tiếng Anh (the=thế, that=thật, them=thêm, on=ổn, it=ít…) hay viết tắt (dc, mk) → không phải tiếng Anh", () => {
  const viet = ["uh, the thi lam di", "the thi them it nua", "the thi them it test nua la on", "ok, dc roi, thanks", "ok luon, de mk check lai"];
  const anh = [
    "It is on the main branch at the top of the file.",
    "That is it.",
    "But that is not what the spec says.",
    "Then run it again.",
    "Ok, I'll do it.",
    "Sure — on it now.",
    "Put it on hold, then.",
    "I think the cache is stale.",
  ];
  for (const t of viet) assert.equal(dich.laTiengAnh(t), false, t);
  for (const t of anh) assert.equal(dich.laTiengAnh(t), true, t);
});

test("lamSach: không xóa nội dung thật của bản gốc — khối ```markdown bao cả tin, <think> ở đầu tin", async () => {
  const traLai = async ({ prompt }) => ({ ok: true, text: /<source_text>\n([\s\S]*)\n<\/source_text>/.exec(prompt)[1] });
  const md = "```markdown\n# Release notes\n\n- Fixed the login bug\n```";
  assert.equal((await dich.chay({ loai: "dich", text: md, cauHinh: { nguon: "ai", dichTrongCode: true }, goiAiCli: traLai })).text, md);
  const suyNghi = "<think>\nI should check the logs first.\n</think>\n\nThe logs show a timeout.";
  assert.equal((await dich.chay({ loai: "dich", text: suyNghi, cauHinh: { nguon: "ai" }, goiAiCli: traLai })).text, suyNghi);
  // Model tự bọc bản dịch trong ```markdown khi bản gốc không có → vẫn gỡ.
  const boc = await dich.chay({ loai: "dich", text: "Hello world", cauHinh: { nguon: "ai" }, goiAiCli: async () => ({ ok: true, text: "```markdown\nXin chào thế giới\n```" }) });
  assert.equal(boc.text, "Xin chào thế giới");
});

test("luồng: dữ liệu không xuống dòng mãi (không phải Ollama) → dừng sớm với lời báo, không đọc vô hạn", async () => {
  const bd = Date.now();
  const kq = await chayCoHan({ loai: "dich", text: "Hello world", cauHinh: cauHinh({ model: "vo-tan" }) });
  assert.equal(kq.daHuy, false, "phải tự dừng, không chờ người dùng hủy");
  assert.equal(kq.ok, false);
  assert.match(kq.loi, /không giống Ollama/);
  assert.ok(Date.now() - bd < 2500, `mất ${Date.now() - bd} ms`);
});

test("prompt tóm tắt: tin ngắn được phép 1 gạch đầu dòng (không ép tối thiểu 2 → khỏi bịa thêm ý)", async () => {
  nhatKy.length = 0;
  await dich.chay({ loai: "tom-tat", text: "P1 The deploy finished.", cauHinh: cauHinh() });
  const he = nhatKy[0].messages[0].content;
  assert.doesNotMatch(he, /from 2 to/);
  assert.match(he, /\b1 to 7\b/);
});
