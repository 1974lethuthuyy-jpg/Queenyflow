// Kiểm thử định tuyến lượt hỏi (dinh-tuyen.js): gói tháng / chỉ API / API trước rồi gói tháng; phòng chat gọi API
// thẳng, phòng có công cụ chạy app CLI kèm key; hết tiền → chuyển gói + tạm ngưng API; DeepSeek không có gói tháng.
const test = require("node:test");
const assert = require("node:assert");
const cli = require("../cli");
const api = require("../ket-noi-api");
const dt = require("../dinh-tuyen");

// Thay cli.hoi / api.hoiTrucTiep bằng bản giả ghi lại lời gọi.
function gia({ cliKq = { ok: true, text: "từ gói", model: "opus" }, apiKq = { ok: true, text: "từ API", model: "claude-opus-5-5 · API" }, khoa = "sk-thu-0123456789abcdef" } = {}) {
  const goi = { cli: [], api: [] };
  const cu = { cliHoi: cli.hoi, apiHoi: api.hoiTrucTiep };
  cli.hoi = async (t) => {
    goi.cli.push(t);
    return typeof cliKq === "function" ? cliKq(t) : cliKq;
  };
  api.hoiTrucTiep = async (t) => {
    goi.api.push(t);
    return typeof apiKq === "function" ? apiKq(t) : apiKq;
  };
  dt.datNguonKhoa(async (ncc) => (typeof khoa === "function" ? khoa(ncc) : khoa));
  api.boTamNgung();
  return {
    goi,
    tra() {
      cli.hoi = cu.cliHoi;
      api.hoiTrucTiep = cu.apiHoi;
      dt.datNguonKhoa(null);
      api.boTamNgung();
    },
  };
}
const thamSo = (ketNoi, quyen = "chat", engine = "claude", them = {}) => ({
  id: engine === "deepseek" ? "deepseek" : "claude",
  cauHinh: { engine, ketNoi, model: "sonnet", effort: "high" },
  phong: { id: "p1", quyen },
  prompt: "phần mới",
  promptDayDu: "toàn bộ",
  promptApi: { heThong: "h", lichSu: ["a"], cuoi: "c" },
  maYeuCau: `m${Math.random().toString(36).slice(2)}`,
  ...them,
});

test("cheDoKetNoi: mặc định gói tháng; giá trị lạ → gói; DeepSeek luôn API; engine lạ → gói", () => {
  assert.equal(dt.cheDoKetNoi({ engine: "claude" }), "goi");
  assert.equal(dt.cheDoKetNoi({ engine: "codex", ketNoi: "tu-dong" }), "tu-dong");
  assert.equal(dt.cheDoKetNoi({ engine: "agy", ketNoi: "api" }), "api");
  assert.equal(dt.cheDoKetNoi({ engine: "claude", ketNoi: "la" }), "goi");
  assert.equal(dt.cheDoKetNoi({ engine: "deepseek", ketNoi: "goi" }), "api");
  assert.equal(dt.cheDoKetNoi({ engine: "khong-co", ketNoi: "api" }), "goi");
});

test("Gói tháng: chạy app CLI, không key, không gọi API", async () => {
  const g = gia();
  try {
    const kq = await dt.hoi(thamSo("goi"));
    assert.equal(kq.text, "từ gói");
    assert.equal(kq.duongKetNoi, "goi");
    assert.equal(g.goi.api.length, 0);
    assert.equal(g.goi.cli[0].khoaApi, null);
  } finally {
    g.tra();
  }
});

test("API, phòng Chỉ trò chuyện: gọi API thẳng với prompt đầy đủ (không dùng phần nối phiên), model / mức nỗ lực của AI", async () => {
  const g = gia();
  try {
    const kq = await dt.hoi(thamSo("api"));
    assert.equal(kq.text, "từ API");
    assert.equal(g.goi.cli.length, 0);
    const a = g.goi.api[0];
    assert.deepEqual([a.ncc, a.khoa, a.model, a.effort, a.prompt], ["anthropic", "sk-thu-0123456789abcdef", "sonnet", "high", "toàn bộ"]);
    assert.deepEqual(a.promptApi, { heThong: "h", lichSu: ["a"], cuoi: "c" });
  } finally {
    g.tra();
  }
});

test("API, phòng có công cụ: chạy app CLI kèm key (khoaApi), nhãn model ghi · API", async () => {
  const g = gia();
  try {
    const kq = await dt.hoi(thamSo("api", "sua", "codex"));
    assert.equal(g.goi.api.length, 0);
    assert.deepEqual(g.goi.cli[0].khoaApi, { ncc: "openai", khoa: "sk-thu-0123456789abcdef", baseURL: null });
    assert.equal(kq.model, "opus · API");
    assert.equal(kq.duongKetNoi, "api");
  } finally {
    g.tra();
  }
});

test("Tự động: API hết tiền → lượt đó trả lời bằng gói tháng + thông báo; các lượt sau bỏ qua API (tạm ngưng)", async () => {
  const g = gia({ apiKq: { ok: false, text: "Claude API hết tiền…", loaiLoi: "chuyen", maLoi: "het-tien" } });
  try {
    const su = [];
    const kq = await dt.hoi(thamSo("tu-dong", "chat", "claude", { onSuKien: (e) => su.push(e) }));
    assert.equal(kq.ok, true);
    assert.equal(kq.text, "từ gói");
    assert.equal(kq.duongKetNoi, "goi");
    assert.match(kq.thongBao, /hết tiền.*gói tháng/);
    assert.ok(su.some((e) => e.loai === "ghi-chu" && /gói tháng/.test(e.text)));
    assert.equal(g.goi.cli[0].khoaApi, null, "gói tháng: không truyền key");
    assert.equal(api.layTamNgung("anthropic")?.ma, "het-tien");
    await dt.hoi(thamSo("tu-dong"));
    assert.equal(g.goi.api.length, 1, "đang tạm ngưng: không gọi API nữa");
    assert.equal(g.goi.cli.length, 2);
  } finally {
    g.tra();
  }
});

test("Chỉ API: hết tiền → báo lỗi, KHÔNG dùng gói tháng", async () => {
  const g = gia({ apiKq: { ok: false, text: "Claude API hết tiền…", loaiLoi: "chuyen", maLoi: "het-tien" } });
  try {
    const kq = await dt.hoi(thamSo("api"));
    assert.equal(kq.ok, false);
    assert.match(kq.text, /hết tiền/);
    assert.equal(g.goi.cli.length, 0);
  } finally {
    g.tra();
  }
});

test("Tự động, phòng có công cụ: app CLI báo lỗi phía API (loiApi) → chạy lại bằng gói; lỗi khác (không phải API) → giữ lỗi", async () => {
  let lan = 0;
  const g = gia({ cliKq: (t) => (t.khoaApi ? (lan++, { ok: false, text: "Credit balance is too low", loiApi: { ma: "het-tien", text: "hết" } }) : { ok: true, text: "từ gói" }) });
  try {
    const kq = await dt.hoi(thamSo("tu-dong", "toan"));
    assert.equal(kq.text, "từ gói");
    assert.equal(lan, 1);
    assert.equal(g.goi.cli.length, 2);
  } finally {
    g.tra();
  }
  const g2 = gia({ cliKq: { ok: false, text: "Thư mục làm việc không còn tồn tại" } });
  try {
    const kq = await dt.hoi(thamSo("tu-dong", "toan"));
    assert.equal(kq.ok, false);
    assert.equal(g2.goi.cli.length, 1, "không chạy lại khi lỗi không phải phía API");
  } finally {
    g2.tra();
  }
});

test("Từ chối vì an toàn (loaiLoi 'loi') ở chế độ tự động: không chuyển gói", async () => {
  const g = gia({ apiKq: { ok: false, text: "Claude từ chối…", loaiLoi: "loi", maLoi: "tu-choi" } });
  try {
    const kq = await dt.hoi(thamSo("tu-dong"));
    assert.equal(kq.ok, false);
    assert.equal(g.goi.cli.length, 0);
  } finally {
    g.tra();
  }
});

test("Chưa có key: tự động → gói tháng kèm lý do; chỉ API → lỗi hướng dẫn nhập key", async () => {
  const g = gia({ khoa: null });
  try {
    const kq = await dt.hoi(thamSo("tu-dong"));
    assert.equal(kq.text, "từ gói");
    assert.match(kq.thongBao, /chưa nhập API key/);
    const kq2 = await dt.hoi(thamSo("api"));
    assert.equal(kq2.ok, false);
    assert.match(kq2.text, /chưa có key.*Kết nối AI/);
  } finally {
    g.tra();
  }
});

test("DeepSeek: luôn API; hết tiền thì báo lỗi (không có gói tháng để chuyển); phòng có công cụ chạy app kèm key DeepSeek", async () => {
  const g = gia({ apiKq: { ok: false, text: "DeepSeek API hết tiền…", loaiLoi: "chuyen", maLoi: "het-tien" } });
  try {
    const kq = await dt.hoi(thamSo("tu-dong", "chat", "deepseek"));
    assert.equal(kq.ok, false);
    assert.equal(g.goi.cli.length, 0);
    assert.equal(g.goi.api[0].ncc, "deepseek");
    await dt.hoi(thamSo("goi", "doc", "deepseek"));
    assert.equal(g.goi.cli[0].khoaApi.ncc, "deepseek");
  } finally {
    g.tra();
  }
});

test("Bấm Dừng trước khi kịp gọi: không gọi API / app; dừng lúc đang gọi API ở chế độ tự động: không chạy gói thay", async () => {
  const t = thamSo("tu-dong");
  let goiKhoa;
  const g = gia({ khoa: () => new Promise((r) => (goiKhoa = r)) });
  try {
    const p = dt.hoi(t);
    await new Promise((r) => setImmediate(r));
    dt.dung(t.maYeuCau);
    goiKhoa("sk-thu-0123456789abcdef");
    const kq = await p;
    assert.equal(kq.daDung, true);
    assert.equal(g.goi.api.length + g.goi.cli.length, 0);
  } finally {
    g.tra();
  }
  const t2 = thamSo("tu-dong");
  const g2 = gia({
    apiKq: () => {
      dt.dung(t2.maYeuCau);
      return { ok: false, text: "lỗi mạng", loaiLoi: "chuyen", maLoi: "mang" };
    },
  });
  try {
    const kq = await dt.hoi(t2);
    assert.equal(kq.ok, false);
    assert.equal(g2.goi.cli.length, 0);
  } finally {
    g2.tra();
  }
});

test("Tự động: lượt có công cụ đã chạy công cụ ở ✏️/⚡ rồi mới lỗi API → KHÔNG chạy lại bằng gói tháng; 👁 thì vẫn chuyển", async () => {
  const loiCli = { ok: false, text: "Claude: Claude API hết tiền", loiApi: { ma: "het-tien", text: "hết tiền" }, daChayCongCu: true };
  for (const quyen of ["sua", "toan"]) {
    const g = gia({ cliKq: (t) => (t.khoaApi ? loiCli : { ok: true, text: "từ gói" }) });
    try {
      const kq = await dt.hoi(thamSo("tu-dong", quyen));
      assert.equal(kq.ok, false, quyen);
      assert.match(kq.text, /không tự chạy lại bằng gói tháng/);
      assert.equal(g.goi.cli.length, 1, `${quyen}: chỉ một lần chạy`);
    } finally {
      g.tra();
    }
  }
  const g = gia({ cliKq: (t) => (t.khoaApi ? loiCli : { ok: true, text: "từ gói" }) });
  try {
    const kq = await dt.hoi(thamSo("tu-dong", "doc"));
    assert.deepEqual([kq.ok, kq.text, g.goi.cli.length], [true, "từ gói", 2]);
  } finally {
    g.tra();
  }
  // Chưa chạy công cụ nào (lỗi ngay từ đầu): vẫn chuyển sang gói tháng ở ⚡
  const g2 = gia({ cliKq: (t) => (t.khoaApi ? { ...loiCli, daChayCongCu: false } : { ok: true, text: "từ gói" }) });
  try {
    assert.equal((await dt.hoi(thamSo("tu-dong", "toan"))).text, "từ gói");
  } finally {
    g2.tra();
  }
});

test("Mô phỏng nối phiên (chỉ gửi phần mới, không promptDayDu) ở phòng 💬 bằng API → loiPhien để người gọi gửi lại đầy đủ", async () => {
  const g = gia();
  try {
    const kq = await dt.hoi(thamSo("api", "chat", "claude", { phien: "s-cu", promptDayDu: undefined, promptApi: undefined }));
    assert.deepEqual([kq.ok, kq.loiPhien], [false, true]);
    assert.equal(g.goi.api.length, 0);
    // Có promptDayDu (phòng chat thường): không ảnh hưởng
    assert.equal((await dt.hoi(thamSo("api", "chat", "claude", { phien: "s-cu" }))).ok, true);
  } finally {
    g.tra();
  }
});

test("API trả lời được thì bỏ tạm ngưng cũ (ở 'API key' app vẫn gọi API mỗi lượt); ảnh gửi kèm tới API", async () => {
  const g = gia();
  try {
    api.datTamNgung("anthropic", "het-tien", "x");
    const anh = [{ mime: "image/png", base64: "eA==", duong: "/a.png" }];
    const kq = await dt.hoi(thamSo("api", "chat", "claude", { anh }));
    assert.equal(kq.ok, true);
    assert.equal(api.layTamNgung("anthropic"), null);
    assert.deepEqual(g.goi.api[0].anh, anh);
  } finally {
    g.tra();
  }
});

test("Ảnh: gọi thẳng API (không phiên) nhận ảnh gần nhất trong lịch sử; app CLI và đường chuyển sang gói nhận ảnh của lượt", async () => {
  const A = [{ mime: "image/png", base64: "QQ==", duong: "/a.png" }];
  const B = [{ mime: "image/png", base64: "Qg==", duong: "/b.png" }];
  let g = gia();
  try {
    await dt.hoi(thamSo("api", "chat", "claude", { anh: A, anhDayDu: B }));
    assert.deepEqual(g.goi.api[0].anh, B, "💬 + API key: ảnh trong lịch sử (hỏi tiếp về ảnh lượt trước)");
  } finally {
    g.tra();
  }
  g = gia();
  try {
    await dt.hoi(thamSo("api", "doc", "claude", { anh: A, anhDayDu: B }));
    assert.deepEqual(g.goi.cli[0].anh, A, "👁 + API key chạy app CLI (có phiên): ảnh của lượt");
  } finally {
    g.tra();
  }
  g = gia({ apiKq: { ok: false, maLoi: "het-tien", loaiLoi: "chuyen", text: "hết tiền" } });
  try {
    await dt.hoi(thamSo("tu-dong", "chat", "claude", { anh: A, anhDayDu: B }));
    assert.deepEqual([g.goi.api[0].anh, g.goi.cli[0]?.anh], [B, A], "Tự động: API nhận ảnh lịch sử, chuyển gói nhận ảnh của lượt");
  } finally {
    g.tra();
  }
});

test("Địa chỉ API tùy chỉnh: gọi thẳng API và app CLI chạy bằng key đều dùng địa chỉ lưu cùng key", async () => {
  const g = gia();
  dt.datNguonDiaChi((ncc) => (ncc === "openai" ? "https://api.trung-gian.com/v1" : ""));
  try {
    await dt.hoi(thamSo("api", "chat", "codex"));
    assert.deepEqual([g.goi.api[0].baseURL, g.goi.api[0].tuyChinh], ["https://api.trung-gian.com/v1", true]);
    await dt.hoi(thamSo("api", "toan", "codex"));
    assert.equal(g.goi.cli[0].khoaApi.baseURL, "https://api.trung-gian.com/v1");
    await dt.hoi(thamSo("api", "chat", "claude"));
    assert.deepEqual([g.goi.api[1].baseURL, g.goi.api[1].tuyChinh], [undefined, false], "Claude: máy chủ chính thức");
    await dt.hoi(thamSo("goi", "toan", "codex"));
    assert.equal(g.goi.cli[1].khoaApi, null, "gói tháng: không key, không địa chỉ");
  } finally {
    dt.datNguonDiaChi(null);
    g.tra();
  }
});

test("Trang trung gian chỉ nhận app chính chủ (chan-may-khach): Tự động → gói tháng + tạm ngưng 6 giờ với lý do riêng; Chỉ API → báo lỗi", async () => {
  const LOI = "Máy chủ API api.xingchiapi.com chỉ cho các app tương tác chính chủ của nó dùng…";
  // Phòng có công cụ (codex exec bằng key) bị máy chủ từ chối.
  const g = gia({ cliKq: (t) => (t.khoaApi ? { ok: false, text: `GPT: ${LOI}`, loiApi: { ma: "chan-may-khach", text: LOI } } : { ok: true, text: "từ gói" }) });
  try {
    const su = [];
    const kq = await dt.hoi(thamSo("tu-dong", "doc", "codex", { onSuKien: (e) => su.push(e) }));
    assert.equal(kq.ok, true);
    assert.equal(kq.duongKetNoi, "goi");
    assert.match(kq.thongBao, /OpenAI API chỉ cho app chính chủ của máy chủ đó dùng key/);
    const tn = api.layTamNgung("openai");
    assert.equal(tn?.ma, "chan-may-khach");
    assert.ok(tn.den - Date.now() > 5 * 3600_000, "tạm ngưng 6 giờ như key sai");
    // Lượt sau đi thẳng gói tháng, lý do nói đúng (không phải "hết tiền").
    const su2 = [];
    await dt.hoi(thamSo("tu-dong", "doc", "codex", { onSuKien: (e) => su2.push(e) }));
    assert.ok(su2.some((e) => e.loai === "ghi-chu" && /tạm ngưng \(máy chủ API chỉ nhận app chính chủ của nó\)/.test(e.text)), JSON.stringify(su2));
    assert.ok(!su2.some((e) => /hết tiền/.test(e.text || "")));
    assert.equal(g.goi.cli.filter((t) => t.khoaApi).length, 1, "đang tạm ngưng: không chạy bằng key nữa");
  } finally {
    g.tra();
  }
  // Chỉ API, 💬 Chỉ trò chuyện (gọi thẳng API): trả lời lỗi tiếng Việt, không dùng gói tháng.
  const g2 = gia({ apiKq: { ok: false, text: LOI, loaiLoi: "chuyen", maLoi: "chan-may-khach", duongKetNoi: "api" } });
  try {
    const kq = await dt.hoi(thamSo("api", "chat", "codex"));
    assert.equal(kq.ok, false);
    assert.equal(kq.text, LOI);
    assert.equal(g2.goi.cli.length, 0);
  } finally {
    g2.tra();
  }
});

test("Chế độ nhanh của Claude đi tới gọi thẳng API (nhanh: true); tắt / không đặt → false", async () => {
  const g = gia();
  try {
    await dt.hoi(thamSo("api", "chat", "claude", { cauHinh: { engine: "claude", ketNoi: "api", model: "opus", effort: "high", nhanh: true } }));
    await dt.hoi(thamSo("api", "chat", "claude"));
    assert.deepEqual(
      g.goi.api.map((a) => a.nhanh),
      [true, false],
    );
  } finally {
    g.tra();
  }
});
