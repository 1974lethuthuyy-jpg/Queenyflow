// Kiểm thử kết nối API trực tiếp (ket-noi-api.js) với SDK chính chủ thật, gọi tới một máy chủ HTTP cục bộ giả lập định
// dạng stream của từng hãng (Anthropic SSE, OpenAI Responses SSE, Gemini streamGenerateContent SSE, DeepSeek Chat
// Completions SSE): chữ chạy dần, suy nghĩ, số token, lỗi hết tiền / key sai / quá tải, từ chối, dừng giữa chừng.
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const api = require("../ket-noi-api");

const sse = (res, ds) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const [ev, d] of ds) res.write(`${ev ? `event: ${ev}\n` : ""}data: ${typeof d === "string" ? d : JSON.stringify(d)}\n\n`);
  res.end();
};
const json = (res, ma, d) => {
  res.writeHead(ma, { "content-type": "application/json" });
  res.end(JSON.stringify(d));
};

// Máy chủ giả: kịch bản theo tên model (…-het-tien, …-khoa-sai, …-qua-tai, …-tu-choi, …-cham).
function moMayChu() {
  const nhatKy = [];
  const sv = http.createServer((req, res) => {
    let than = "";
    req.on("data", (d) => (than += d));
    req.on("end", () => {
      const body = than ? JSON.parse(than) : null;
      nhatKy.push({ url: req.url, method: req.method, headers: req.headers, body });
      const model = body?.model || decodeURIComponent((/models\/([^:]+):/.exec(req.url) || [])[1] || "");
      const loi = /het-tien|khoa-sai|qua-tai|gioi-han/.exec(model)?.[0];
      // ---------- Anthropic
      if (req.url.startsWith("/v1/messages")) {
        if (loi === "het-tien") return json(res, 402, { type: "error", error: { type: "billing_error", message: "Your credit balance is too low to access the Anthropic API." } });
        if (loi === "khoa-sai") return json(res, 401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
        if (loi === "qua-tai") return json(res, 529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
        const tuChoi = /tu-choi/.test(model);
        const ev = [
          ["message_start", { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model, content: [], stop_reason: null, usage: { input_tokens: 120, output_tokens: 1, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 } } }],
          ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }],
          ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Đang nghĩ cách chào…" } }],
          ["content_block_stop", { type: "content_block_stop", index: 0 }],
          ["content_block_start", { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }],
        ];
        if (!tuChoi) for (const t of ["Xin ", "chào ", "anh!"]) ev.push(["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: t } }]);
        ev.push(["content_block_stop", { type: "content_block_stop", index: 1 }]);
        ev.push([
          "message_delta",
          { type: "message_delta", delta: { stop_reason: tuChoi ? "refusal" : "end_turn", stop_sequence: null, ...(tuChoi ? { stop_details: { type: "refusal", category: "cyber", explanation: "chính sách" } } : {}) }, usage: { output_tokens: 42 } },
        ]);
        ev.push(["message_stop", { type: "message_stop" }]);
        if (/cham/.test(model)) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(`event: message_start\ndata: ${JSON.stringify(ev[0][1])}\n\n`);
          return; // treo: chờ bị hủy
        }
        return sse(res, ev);
      }
      if (req.url.startsWith("/v1/models") && req.headers["anthropic-version"]) {
        if (/sai/.test(req.headers.authorization || "")) return json(res, 401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
        return json(res, 200, { data: [{ id: "claude-opus-5-5", type: "model" }], has_more: false, first_id: "a", last_id: "a" });
      }
      // ---------- OpenAI Responses
      if (req.url.startsWith("/v1/responses")) {
        if (loi === "het-tien") return json(res, 429, { error: { message: "You exceeded your current quota, please check your plan and billing details.", type: "insufficient_quota", param: null, code: "insufficient_quota" } });
        if (/effort-sai/.test(model) && body.reasoning?.effort) return json(res, 400, { error: { message: "Unsupported value: 'max' for reasoning.effort", type: "invalid_request_error", param: "reasoning.effort", code: "unsupported_value" } });
        return sse(res, [
          ["response.created", { type: "response.created", sequence_number: 0, response: { id: "r1", model, status: "in_progress", output: [] } }],
          ["response.reasoning_summary_text.delta", { type: "response.reasoning_summary_text.delta", sequence_number: 1, item_id: "rs", output_index: 0, summary_index: 0, delta: "Suy nghĩ ngắn" }],
          ["response.output_text.delta", { type: "response.output_text.delta", sequence_number: 2, item_id: "m", output_index: 1, content_index: 0, delta: "Chào " }],
          ["response.output_text.delta", { type: "response.output_text.delta", sequence_number: 3, item_id: "m", output_index: 1, content_index: 0, delta: "từ GPT" }],
          ["response.completed", { type: "response.completed", sequence_number: 4, response: { id: "r1", model, status: "completed", output: [], usage: { input_tokens: 300, output_tokens: 20, input_tokens_details: { cached_tokens: 128 }, output_tokens_details: { reasoning_tokens: 8 } } } }],
        ]);
      }
      // ---------- Gemini
      if (req.url.includes(":streamGenerateContent")) {
        if (loi === "het-tien")
          return json(res, 429, {
            error: { code: 429, message: "You exceeded your current quota.", status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel" }] }] },
          });
        if (loi === "khoa-sai")
          return json(res, 400, { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }] } });
        return sse(res, [
          [null, { candidates: [{ content: { role: "model", parts: [{ text: "Nghĩ…", thought: true }] } }] }],
          [null, { candidates: [{ content: { role: "model", parts: [{ text: "Chào " }] } }] }],
          [null, { candidates: [{ content: { role: "model", parts: [{ text: "từ Gemini" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 6, thoughtsTokenCount: 3 } }],
        ]);
      }
      if (/\/v1(beta)?\/models(\?|$)/.test(req.url) && req.headers["x-goog-api-key"]) return json(res, 200, { models: [{ name: "models/gemini-4-neon" }] });
      // ---------- DeepSeek
      if (req.url.startsWith("/chat/completions")) {
        if (loi === "het-tien") return json(res, 402, { error: { message: "Insufficient Balance", type: "unknown_error", param: null, code: "invalid_request_error" } });
        const c = (delta, khac = {}) => ({ id: "c1", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason: null }], ...khac });
        return sse(res, [
          [null, c({ role: "assistant", reasoning_content: "Ừm…" })],
          [null, c({ content: "Chào " })],
          [null, c({ content: "từ DeepSeek" })],
          [null, { ...c({}), choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }],
          [null, { id: "c1", object: "chat.completion.chunk", created: 1, model, choices: [], usage: { prompt_tokens: 70, completion_tokens: 9, prompt_cache_hit_tokens: 64 } }],
          [null, "[DONE]"],
        ]);
      }
      if (req.url.startsWith("/user/balance")) {
        if (/het/.test(req.headers.authorization || "")) return json(res, 200, { is_available: false, balance_infos: [{ currency: "USD", total_balance: "0.00" }] });
        return json(res, 200, { is_available: true, balance_infos: [{ currency: "USD", total_balance: "12.34" }] });
      }
      res.writeHead(404);
      res.end();
    });
  });
  return new Promise((ok) => sv.listen(0, "127.0.0.1", () => ok({ sv, nhatKy, url: `http://127.0.0.1:${sv.address().port}` })));
}

let MC;
test.before(async () => {
  MC = await moMayChu();
});
test.after(() => MC.sv.close());
const KHOA = "sk-thu-0123456789abcdef";
const goi = (ncc, them = {}) => {
  const su = [];
  const baseURL = ncc === "anthropic" ? MC.url : ncc === "openai" ? `${MC.url}/v1` : MC.url;
  return api.hoiTrucTiep({ ncc, khoa: KHOA, baseURL, maYeuCau: `t-${ncc}-${Math.random().toString(36).slice(2)}`, onSuKien: (e) => su.push(e), ...them }).then((kq) => ({ kq, su }));
};
const PROMPT = { heThong: "You are Claude.", lichSu: ["[Thùy]: chào", "[GPT]: chào Thùy"], cuoi: "Now write Claude's next message." };

test("modelApi / effortApi: bí danh app CLI → mã model API; model không có trên API thì dùng mặc định kèm ghi chú", () => {
  assert.deepEqual(api.modelApi("anthropic", ""), { model: "claude-opus-5-5" });
  assert.deepEqual(api.modelApi("anthropic", "sonnet"), { model: "claude-sonnet-5-5" });
  assert.deepEqual(api.modelApi("anthropic", "fable"), { model: "claude-fable-5-2" });
  assert.deepEqual(api.modelApi("anthropic", "claude-opus-4-8[1m]"), { model: "claude-opus-4-8" });
  assert.deepEqual(api.modelApi("openai", "gpt-6.3-astra"), { model: "gpt-6.3-astra" });
  assert.deepEqual(api.modelApi("google", "flash"), { model: "gemini-4-hydrogen" });
  const kq = api.modelApi("google", "claude-opus-5-5");
  assert.equal(kq.model, "gemini-4-neon");
  assert.match(kq.ghiChu, /không gọi được qua API/);
  assert.deepEqual(api.modelApi("deepseek", ""), { model: "deepseek-flash" });
  assert.equal(api.effortApi("anthropic", "ultracode"), "max");
  assert.equal(api.effortApi("openai", "ultra"), "max");
  assert.equal(api.effortApi("google", "xhigh"), "XHIGH");
  assert.equal(api.effortApi("deepseek", "medium"), "high");
  assert.equal(api.effortApi("anthropic", "khong-co"), "");
  assert.equal(api.effortApi("google", ""), "");
});

test("Claude API: stream chữ + suy nghĩ, cache phần hệ thống và lịch sử cũ, fallback chính sách, mức nỗ lực, số token", async () => {
  const { kq, su } = await goi("anthropic", { model: "opus", effort: "high", promptApi: PROMPT });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Xin chào anh!");
  assert.equal(kq.model, "claude-opus-5-5 · API");
  assert.equal(kq.duongKetNoi, "api");
  assert.deepEqual(kq.suDung, { vao: 200, ra: 42, cache: 80 });
  assert.equal(su.filter((e) => e.loai === "chu").at(-1).text, "Xin chào anh!");
  assert.ok(su.some((e) => e.loai === "suy-nghi" && /Đang nghĩ/.test(e.text)));
  const r = MC.nhatKy.filter((x) => x.url.startsWith("/v1/messages")).at(-1);
  // SDK 1.x (API 2026-10-21) gửi API key dạng Bearer.
  assert.equal(r.headers.authorization, `Bearer ${KHOA}`);
  assert.match(r.headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
  assert.equal(r.body.fallbacks, "default");
  assert.deepEqual(r.body.thinking, { type: "adaptive", display: "summarized" });
  assert.deepEqual(r.body.output_config, { effort: "high" });
  assert.equal(r.body.system[0].text, "You are Claude.");
  assert.deepEqual(r.body.system[0].cache_control, { type: "ephemeral" });
  const khoi = r.body.messages[0].content;
  assert.deepEqual(
    khoi.map((k) => k.text),
    ["Conversation so far (oldest first):", "[Thùy]: chào", "[GPT]: chào Thùy", "Now write Claude's next message."],
  );
  assert.ok(khoi[2].cache_control && !khoi[1].cache_control && !khoi[3].cache_control, "điểm cache ở tin lịch sử cuối cùng");
  assert.equal(r.body.max_tokens, 64000);
});

test("Claude API: không chọn mức nỗ lực thì không gửi output_config; từ chối vì an toàn → lỗi rõ, không chuyển gói", async () => {
  const { kq } = await goi("anthropic", { model: "claude-tu-choi", prompt: "hỏi" });
  assert.equal(kq.ok, false);
  assert.equal(kq.maLoi, "tu-choi");
  assert.equal(kq.loaiLoi, "loi");
  assert.match(kq.text, /từ chối/);
  const r = MC.nhatKy.filter((x) => x.url.startsWith("/v1/messages")).at(-1);
  assert.equal(r.body.output_config, undefined);
  assert.equal(r.body.system, undefined);
  assert.deepEqual(r.body.messages[0].content, [{ type: "text", text: "hỏi" }]);
});

test("Claude API: hết tiền (402) / key sai (401) / quá tải (529) → loại 'chuyen' với mã và lời giải thích tiếng Việt", async () => {
  let { kq } = await goi("anthropic", { model: "claude-het-tien", prompt: "x" });
  assert.deepEqual([kq.ok, kq.loaiLoi, kq.maLoi], [false, "chuyen", "het-tien"]);
  assert.match(kq.text, /hết tiền.*platform\.claude\.com/);
  ({ kq } = await goi("anthropic", { model: "claude-khoa-sai", prompt: "x" }));
  assert.deepEqual([kq.loaiLoi, kq.maLoi], ["chuyen", "khoa-sai"]);
  ({ kq } = await goi("anthropic", { model: "claude-qua-tai", prompt: "x" }));
  assert.deepEqual([kq.loaiLoi, kq.maLoi], ["chuyen", "qua-tai"]);
});

test("Dừng giữa chừng: dung(maYeuCau) hủy yêu cầu API đang chạy → daDung", async () => {
  const ma = "dung-thu-1";
  const p = api.hoiTrucTiep({ ncc: "anthropic", khoa: KHOA, baseURL: MC.url, model: "claude-cham", prompt: "x", maYeuCau: ma });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(api.dung(ma), true);
  const kq = await p;
  assert.deepEqual([kq.ok, kq.daDung], [false, true]);
  assert.equal(api.dung(ma), false, "đã dọn");
});

test("OpenAI (Responses API): stream chữ + tóm tắt suy nghĩ, instructions = phần hệ thống, token và cache; hết quota → het-tien", async () => {
  const { kq, su } = await goi("openai", { model: "gpt-6.2-sol", effort: "ultra", promptApi: PROMPT });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Chào từ GPT");
  assert.deepEqual(kq.suDung, { vao: 300, ra: 20, cache: 128 });
  assert.ok(su.some((e) => e.loai === "suy-nghi"));
  const r = MC.nhatKy.filter((x) => x.url.startsWith("/v1/responses")).at(-1);
  assert.equal(r.headers.authorization, `Bearer ${KHOA}`);
  assert.equal(r.body.instructions, "You are Claude.");
  assert.deepEqual(r.body.reasoning, { effort: "max", summary: "auto" });
  assert.equal(r.body.store, false);
  assert.match(r.body.input[0].content, /^Conversation so far \(oldest first\):\n\[Thùy\]: chào\n\n\[GPT\]: chào Thùy\n\nNow write/);
  const hh = await goi("openai", { model: "gpt-het-tien", prompt: "x" });
  assert.deepEqual([hh.kq.loaiLoi, hh.kq.maLoi], ["chuyen", "het-tien"]);
});

test("OpenAI: model không nhận mức nỗ lực đã chọn → chạy lại với mức mặc định của model", async () => {
  const { kq } = await goi("openai", { model: "gpt-effort-sai", effort: "max", prompt: "x" });
  assert.equal(kq.ok, true, kq.text);
  const ds = MC.nhatKy.filter((x) => x.url.startsWith("/v1/responses") && x.body.model === "gpt-effort-sai");
  assert.equal(ds.length, 2);
  assert.equal(ds[1].body.reasoning.effort, undefined);
});

test("Gemini API: suy nghĩ tách khỏi chữ, systemInstruction, mức suy nghĩ; hết quota ngày → het-tien; key sai → khoa-sai", async () => {
  const { kq, su } = await goi("google", { model: "gemini-4-neon", effort: "high", promptApi: PROMPT });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Chào từ Gemini");
  assert.deepEqual(kq.suDung, { vao: 50, ra: 9, cache: 0 });
  assert.ok(su.some((e) => e.loai === "suy-nghi" && /Nghĩ/.test(e.text)));
  const r = MC.nhatKy.filter((x) => x.url.includes(":streamGenerateContent")).at(-1);
  assert.match(r.url, /models\/gemini-4-neon:streamGenerateContent/);
  assert.equal(r.headers["x-goog-api-key"], KHOA);
  assert.equal(r.body.systemInstruction.parts[0].text, "You are Claude.");
  assert.deepEqual(r.body.generationConfig.thinkingConfig, { includeThoughts: true, thinkingLevel: "HIGH" });
  let x = await goi("google", { model: "gemini-het-tien", prompt: "x" });
  assert.deepEqual([x.kq.loaiLoi, x.kq.maLoi], ["chuyen", "het-tien"]);
  x = await goi("google", { model: "gemini-khoa-sai", prompt: "x" });
  assert.deepEqual([x.kq.loaiLoi, x.kq.maLoi], ["chuyen", "khoa-sai"]);
});

test("DeepSeek API: reasoning_content thành suy nghĩ, token + cache; 402 Insufficient Balance → het-tien", async () => {
  const { kq, su } = await goi("deepseek", { model: "", effort: "xhigh", promptApi: PROMPT });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Chào từ DeepSeek");
  assert.equal(kq.model, "deepseek-flash · API");
  assert.deepEqual(kq.suDung, { vao: 70, ra: 9, cache: 64 });
  assert.ok(su.some((e) => e.loai === "suy-nghi"));
  const r = MC.nhatKy.filter((x) => x.url.startsWith("/chat/completions")).at(-1);
  assert.equal(r.body.reasoning_effort, "max");
  assert.deepEqual(
    r.body.messages.map((m) => m.role),
    ["system", "user"],
  );
  assert.deepEqual(r.body.stream_options, { include_usage: true });
  const x = await goi("deepseek", { model: "deepseek-het-tien", prompt: "x" });
  assert.deepEqual([x.kq.loaiLoi, x.kq.maLoi], ["chuyen", "het-tien"]);
  assert.match(x.kq.text, /platform\.deepseek\.com/);
});

test("Chưa có key → lỗi 'chua-co-khoa' (chuyển sang gói được); nhà cung cấp lạ → lỗi", async () => {
  const kq = await api.hoiTrucTiep({ ncc: "anthropic", khoa: "", prompt: "x" });
  assert.deepEqual([kq.ok, kq.loaiLoi, kq.maLoi], [false, "chuyen", "chua-co-khoa"]);
  assert.equal((await api.hoiTrucTiep({ ncc: "la", khoa: KHOA, prompt: "x" })).ok, false);
});

test("kiemTraKhoa: liệt kê model (Claude / Gemini), số dư DeepSeek, key sai / hết tiền", async () => {
  assert.equal((await api.kiemTraKhoa({ ncc: "anthropic", khoa: KHOA, baseURL: MC.url })).ok, true);
  const sai = await api.kiemTraKhoa({ ncc: "anthropic", khoa: "sk-sai-0123456789abcdef", baseURL: MC.url });
  assert.deepEqual([sai.ok, sai.maLoi], [false, "khoa-sai"]);
  assert.equal((await api.kiemTraKhoa({ ncc: "google", khoa: KHOA, baseURL: MC.url })).ok, true);
  const ds = await api.kiemTraKhoa({ ncc: "deepseek", khoa: KHOA, baseURL: MC.url });
  assert.equal(ds.ok, true);
  assert.match(ds.text, /12\.34 USD/);
  const het = await api.kiemTraKhoa({ ncc: "deepseek", khoa: "sk-het-0123456789abcdef", baseURL: MC.url });
  assert.deepEqual([het.ok, het.maLoi], [false, "het-tien"]);
});

test("phanLoaiLoi: mã lỗi chuẩn của từng hãng; phanLoaiLoiCli: chữ lỗi của app CLI chạy bằng key", () => {
  const pl = (ncc, e) => api.phanLoaiLoi(ncc, e).ma;
  assert.equal(pl("anthropic", { status: 429, type: "rate_limit_error", errorCode: "enforced_spend_limit_reached" }), "het-tien");
  assert.equal(pl("anthropic", { status: 429, type: "rate_limit_error" }), "gioi-han");
  assert.equal(pl("anthropic", { status: 400, type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API" }), "het-tien");
  assert.equal(pl("openai", { status: 401, code: "invalid_api_key" }), "khoa-sai");
  assert.equal(pl("openai", { status: 429, code: "rate_limit_exceeded" }), "gioi-han");
  assert.equal(pl("google", { status: 403, message: '{"error":{"status":"PERMISSION_DENIED"}}' }), "khoa-sai");
  assert.equal(pl("deepseek", { status: 503 }), "qua-tai");
  assert.equal(pl("deepseek", { message: "fetch failed", cause: { code: "ENOTFOUND" } }), "mang");
  assert.equal(api.phanLoaiLoi("anthropic", { name: "AbortError" }).loai, "dung");
  assert.equal(api.phanLoaiLoiCli("anthropic", "API Error: Credit balance is too low")?.ma, "het-tien");
  assert.equal(api.phanLoaiLoiCli("openai", "Quota exceeded. Check your plan and billing details.")?.ma, "het-tien");
  assert.equal(api.phanLoaiLoiCli("google", "AGY_ERROR: API key not valid")?.ma, "khoa-sai");
  assert.equal(api.phanLoaiLoiCli("deepseek", "API Error: 402 Insufficient Balance")?.ma, "het-tien");
  assert.equal(api.phanLoaiLoiCli("anthropic", "Thư mục không tồn tại"), null);
});

test("Tạm ngưng API sau khi hết tiền / key sai: hết hạn thì tự bỏ; boTamNgung xóa", () => {
  const t0 = 1_000_000;
  api.datTamNgung("openai", "het-tien", "hết", t0);
  assert.equal(api.layTamNgung("openai", t0 + 10 * 60_000).ma, "het-tien");
  assert.equal(api.layTamNgung("openai", t0 + 31 * 60_000), null);
  api.datTamNgung("google", "khoa-sai", "sai", t0);
  assert.ok(api.layTamNgung("google", t0 + 5 * 3600_000));
  api.boTamNgung("google");
  assert.equal(api.layTamNgung("google", t0), null);
});

test("SDK không đọc biến môi trường lạ: key / địa chỉ trên máy người dùng không thay key app gửi đi", async () => {
  const cu = { ...process.env };
  process.env.ANTHROPIC_AUTH_TOKEN = "token-la";
  process.env.ANTHROPIC_API_KEY = "key-la";
  process.env.OPENAI_ORG_ID = "org-la";
  try {
    await goi("anthropic", { model: "opus", prompt: "x" });
    const r = MC.nhatKy.filter((x) => x.url.startsWith("/v1/messages")).at(-1);
    assert.equal(r.headers.authorization, `Bearer ${KHOA}`);
    assert.equal(r.headers["x-api-key"], undefined);
    await goi("openai", { model: "gpt-6.2-sol", prompt: "x" });
    const o = MC.nhatKy.filter((x) => x.url.startsWith("/v1/responses")).at(-1);
    assert.equal(o.headers["openai-organization"], undefined);
  } finally {
    for (const k of ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_ORG_ID"]) if (k in cu) process.env[k] = cu[k];
    else delete process.env[k];
  }
});
