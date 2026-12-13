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

// Lời báo thật của một dịch vụ trung gian chỉ cho app tương tác chính chủ dùng (người dùng gặp với Codex CLI).
const LOI_MAY_KHACH =
  "本站 OpenAI 模型仅支持最新交互式官方编程客户端使用（Codex Desktop/TUI/VSCode、Codex CLI >=0.150、OpenCode 1.x/2.x、DeepSeek Harness、ZCode、pi/omp、Cursor、Kilo/Cline/Roo、Trae、GitHub Copilot、Grok CLI）。不支持 Claude Code 跨协议调用、旧版 Codex CLI (<0.150)、无头批处理（codex exec / Batch / SDK）及破坏缓存的客户端";
const LOI_MAY_KHACH_CLI = `unexpected status 403 Forbidden: ${LOI_MAY_KHACH}, url: https://api.xingchiapi.com/v1/responses, request id: 00dc9c3ea2f20a568db366a98fa91b96`;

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
        // Chế độ nhanh chạm hạn mức tốc độ riêng (câu hỏi có "NHANH-429"): 429 chỉ khi gửi speed "fast".
        if (body?.speed === "fast" && JSON.stringify(body.messages).includes("NHANH-429")) {
          res.writeHead(429, { "content-type": "application/json", "x-should-retry": "false" });
          return res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "Fast mode rate limit exceeded. Retry later or use standard speed." } }));
        }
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
      // ---------- OpenAI / dịch vụ trung gian tương thích OpenAI: danh sách model
      if (req.url.startsWith("/v1/models") && !req.headers["anthropic-version"] && /^Bearer /.test(req.headers.authorization || "")) {
        if (/sai/.test(req.headers.authorization)) return json(res, 401, { error: { message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key" } });
        return json(res, 200, { object: "list", data: [{ id: "gpt-6.1-sol", object: "model" }, { id: "gpt-6.2-astra", object: "model" }, { id: "Qwen/Qwen3-Max", object: "model" }] });
      }
      if (req.url.startsWith("/v1/models") && req.headers["anthropic-version"]) {
        if (/sai/.test(req.headers.authorization || "")) return json(res, 401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
        return json(res, 200, { data: [{ id: "claude-opus-5-5", type: "model" }], has_more: false, first_id: "a", last_id: "a" });
      }
      // ---------- OpenAI Responses
      if (req.url.startsWith("/v1/responses")) {
        // Dịch vụ trung gian chỉ phục vụ app tương tác chính chủ: 403 chữ thường (…-may-khach) hoặc JSON (…-may-khach-json).
        if (/may-khach-json/.test(model)) return json(res, 403, { error: { message: LOI_MAY_KHACH, type: "forbidden", code: null } });
        if (/may-khach/.test(model)) {
          res.writeHead(403, { "content-type": "text/plain; charset=utf-8", "x-should-retry": "false" });
          return res.end(LOI_MAY_KHACH);
        }
        if (loi === "het-tien") return json(res, 429, { error: { message: "You exceeded your current quota, please check your plan and billing details.", type: "insufficient_quota", param: null, code: "insufficient_quota" } });
        if (/effort-sai/.test(model) && body.reasoning?.effort) return json(res, 400, { error: { message: "Unsupported value: 'max' for reasoning.effort", type: "invalid_request_error", param: "reasoning.effort", code: "unsupported_value" } });
        if (/tom-tat-sai/.test(model) && body.reasoning?.summary) return json(res, 400, { error: { message: "Your organization must be verified to generate reasoning summaries.", type: "invalid_request_error", param: "reasoning.summary", code: "unsupported_value" } });
        if (/khong-quyen/.test(model)) return json(res, 403, { error: { message: `The model \`${model}\` does not exist or you do not have access to it.`, type: "invalid_request_error", param: null, code: "model_not_found" } });
        if (/cham/.test(model)) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", sequence_number: 1, item_id: "m", output_index: 0, content_index: 0, delta: "Đang viết" })}\n\n`);
          return; // treo: chờ bị hủy
        }
        if (/ngat/.test(model))
          return sse(res, [
            ["response.created", { type: "response.created", sequence_number: 0, response: { id: "r1", model, status: "in_progress", output: [] } }],
            ["response.output_text.delta", { type: "response.output_text.delta", sequence_number: 1, item_id: "m", output_index: 0, content_index: 0, delta: "Nửa câu" }],
          ]);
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
        if (/theo-phut/.test(model))
          return json(res, 429, {
            error: { code: 429, message: "You exceeded your current quota, please check your plan and billing details.", status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel" }] }, { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "21s" }] },
          });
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
          [null, { ...c({}), choices: [{ index: 0, delta: {}, finish_reason: /loc/.test(model) ? "content_filter" : "stop" }] }],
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

test("Địa chỉ API tùy chỉnh (dịch vụ trung gian tương thích OpenAI): kiểm tra key liệt kê model; tên model gõ tay giữ nguyên", async () => {
  const kt = await api.kiemTraKhoa({ ncc: "openai", khoa: KHOA, baseURL: `${MC.url}/v1`, tuyChinh: true });
  assert.equal(kt.ok, true, kt.text);
  assert.deepEqual(kt.models, ["gpt-6.1-sol", "gpt-6.2-astra", "Qwen/Qwen3-Max"]);
  assert.match(kt.text, /Key hợp lệ với 127\.0\.0\.1:\d+\. Máy chủ có 3 model: gpt-6\.1-sol, gpt-6\.2-astra, Qwen\/Qwen3-Max/);
  const sai = await api.kiemTraKhoa({ ncc: "openai", khoa: "sk-sai-0123456789abcdef", baseURL: `${MC.url}/v1`, tuyChinh: true });
  assert.deepEqual([sai.ok, sai.maLoi], [false, "khoa-sai"]);
  // Tên model của máy chủ trung gian: giữ nguyên (kể cả chữ hoa, "/"); máy chủ chính thức thì vẫn kiểm như cũ.
  assert.deepEqual(api.modelApi("openai", "Qwen/Qwen3-Max", true), { model: "Qwen/Qwen3-Max" });
  assert.equal(api.modelApi("openai", "Qwen/Qwen3-Max").model, "gpt-6.2-sol");
  assert.deepEqual(api.modelApi("openai", "gpt-6.1-sol", true), { model: "gpt-6.1-sol" });
  assert.equal(api.modelApi("openai", "co dau cach", true).model, "gpt-6.2-sol");
  const { kq } = await goi("openai", { model: "Qwen/Qwen3-Max", tuyChinh: true, prompt: "chào" });
  assert.equal(kq.ok, true, kq.text);
  const r = MC.nhatKy.filter((x) => x.url.startsWith("/v1/responses")).at(-1);
  assert.deepEqual([r.body.model, r.headers.authorization], ["Qwen/Qwen3-Max", `Bearer ${KHOA}`]);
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
  // fetch của Electron (máy dùng proxy hệ thống): lỗi mạng của Chromium, SDK Gemini không bọc lại.
  assert.equal(pl("google", new Error("net::ERR_NAME_NOT_RESOLVED")), "mang");
  assert.equal(pl("deepseek", new Error("net::ERR_PROXY_CONNECTION_FAILED")), "mang");
  assert.notEqual(pl("google", new Error("net::ERR_CERT_AUTHORITY_INVALID")), "mang", "lỗi chứng chỉ không phải mất mạng");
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

test("khaNangClaude: fallback chỉ ở model hỗ trợ; Haiku 4.5 / đời cũ không có adaptive thinking / effort; 4.6 chưa có xhigh", () => {
  const k = api.khaNangClaude;
  for (const m of ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5"]) assert.equal(k(m).fallback, true, m);
  for (const m of ["claude-haiku-5-5", "claude-opus-4-8", "claude-opus-4-7", "claude-haiku-4-5", "claude-sonnet-5"]) assert.equal(k(m).fallback, false, m);
  for (const m of ["claude-haiku-4-5", "claude-sonnet-4-5-20250929", "claude-opus-4-1", "claude-3-7-sonnet-latest", "claude-opus-4"]) assert.deepEqual([k(m).adaptive, k(m).effort], [false, false], m);
  assert.deepEqual([k("claude-opus-4-6").adaptive, k("claude-opus-4-6").xhigh], [true, false]);
  assert.deepEqual([k("claude-opus-4-8").adaptive, k("claude-opus-4-8").xhigh], [true, true]);
});

test("Anthropic: Haiku 4.5 không gửi thinking / effort / fallbacks; Haiku 5.5 không gửi fallbacks; Opus 4.6 xhigh → high", async () => {
  await goi("anthropic", { model: "claude-haiku-4-5", effort: "high", promptApi: PROMPT });
  let b = MC.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1);
  assert.deepEqual([b.body.thinking, b.body.output_config, b.body.fallbacks, b.headers["anthropic-beta"]], [undefined, undefined, undefined, undefined]);
  await goi("anthropic", { model: "claude-haiku-5-5", effort: "low", promptApi: PROMPT });
  b = MC.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1);
  assert.deepEqual([b.body.thinking?.type, b.body.output_config?.effort, b.body.fallbacks], ["adaptive", "low", undefined]);
  await goi("anthropic", { model: "claude-opus-4-6", effort: "xhigh", promptApi: PROMPT });
  b = MC.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1);
  assert.equal(b.body.output_config?.effort, "high");
  await goi("anthropic", { model: "", promptApi: PROMPT });
  b = MC.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1);
  assert.deepEqual([b.body.model, b.body.fallbacks], ["claude-opus-5-5", "default"]);
  assert.match(b.headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
});

test("Ảnh gửi kèm: Claude (khối image sau lịch sử, trước câu chốt), OpenAI (input_image), Gemini (inlineData); DeepSeek bỏ, có ghi chú", async () => {
  const anh = [{ mime: "image/png", base64: Buffer.from("anh-thu").toString("base64") }, { mime: "image/svg+xml", base64: "eA==" }];
  await goi("anthropic", { promptApi: PROMPT, anh });
  const a = MC.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1).body.messages[0].content;
  assert.deepEqual(a.map((k) => k.type), ["text", "text", "text", "image", "text"], "SVG bị bỏ (API không nhận)");
  assert.deepEqual(a[3].source, { type: "base64", media_type: "image/png", data: Buffer.from("anh-thu").toString("base64") });
  assert.equal(a.at(-1).text, PROMPT.cuoi);
  assert.ok(a[2].cache_control && !a[3].cache_control, "mốc cache vẫn ở tin lịch sử cuối");
  await goi("openai", { promptApi: PROMPT, anh });
  const o = MC.nhatKy.filter((r) => r.url.startsWith("/v1/responses")).at(-1).body.input[0].content;
  assert.deepEqual(o.map((k) => k.type), ["input_text", "input_image"]);
  assert.equal(o[1].image_url, `data:image/png;base64,${Buffer.from("anh-thu").toString("base64")}`);
  await goi("google", { promptApi: PROMPT, anh });
  const g = MC.nhatKy.filter((r) => r.url.includes(":streamGenerateContent")).at(-1).body.contents[0].parts;
  assert.deepEqual(g[1], { inlineData: { mimeType: "image/png", data: Buffer.from("anh-thu").toString("base64") } });
  const { kq, su } = await goi("deepseek", { promptApi: PROMPT, anh });
  assert.equal(kq.ok, true);
  assert.ok(su.some((e) => e.loai === "ghi-chu" && /DeepSeek chưa xem được ảnh/.test(e.text)));
  assert.equal(typeof MC.nhatKy.filter((r) => r.url.startsWith("/chat/completions")).at(-1).body.messages.at(-1).content, "string");
});

test("Gemini giới hạn theo phút (429 RESOURCE_EXHAUSTED PerMinute): giới hạn tốc độ, KHÔNG phải hết tiền; CLI cũng vậy", async () => {
  const { kq } = await goi("google", { model: "gemini-theo-phut", promptApi: PROMPT });
  assert.deepEqual([kq.ok, kq.maLoi], [false, "gioi-han"]);
  assert.doesNotMatch(kq.text, /hết tiền/);
  assert.equal(api.phanLoaiLoiCli("google", "[API Error: 429 RESOURCE_EXHAUSTED] Quota exceeded for metric generate_content_requests per minute. Please retry in 21s.").ma, "gioi-han");
  assert.equal(api.phanLoaiLoiCli("google", "429 RESOURCE_EXHAUSTED quota exceeded GenerateRequestsPerDayPerProjectPerModel").ma, "het-tien");
});

test("OpenAI 403 chưa có quyền dùng model: báo đúng, mã khong-quyen-model (không coi là key sai)", async () => {
  const { kq } = await goi("openai", { model: "gpt-khong-quyen", promptApi: PROMPT });
  assert.deepEqual([kq.ok, kq.maLoi], [false, "khong-quyen-model"]);
  assert.match(kq.text, /chưa được dùng model đang chọn/);
});

test("OpenAI: tóm tắt suy nghĩ bị từ chối (tổ chức chưa xác minh) → chạy lại không xin tóm tắt", async () => {
  const { kq } = await goi("openai", { model: "gpt-tom-tat-sai", effort: "high", promptApi: PROMPT });
  assert.equal(kq.ok, true, kq.text);
  const ds = MC.nhatKy.filter((r) => r.url.startsWith("/v1/responses") && r.body.model === "gpt-tom-tat-sai");
  assert.deepEqual(ds.map((r) => r.body.reasoning), [{ effort: "high", summary: "auto" }, { effort: "high" }]);
});

test("Luồng bị ngắt không có sự kiện kết thúc (OpenAI) / bị lọc (DeepSeek): vẫn giữ chữ, kèm ghi chú", async () => {
  const a = await goi("openai", { model: "gpt-ngat", promptApi: PROMPT });
  assert.equal(a.kq.ok, true);
  assert.match(a.kq.text, /^Nửa câu\n\n_\(kết nối bị ngắt giữa chừng/);
  const b = await goi("deepseek", { model: "deepseek-loc", promptApi: PROMPT });
  assert.match(b.kq.text, /Chào từ DeepSeek\n\n_\(câu trả lời bị bộ lọc nội dung của DeepSeek cắt\)_/);
});

test("Bấm Dừng giữa chừng lượt GPT qua API: là 'đã dừng' (không phải câu trả lời dở, không chuyển sang gói tháng)", async () => {
  const su = [];
  const cho = api.hoiTrucTiep({ ncc: "openai", khoa: KHOA, baseURL: `${MC.url}/v1`, model: "gpt-cham", promptApi: PROMPT, maYeuCau: "dung-gpt", onSuKien: (e) => su.push(e) });
  for (let i = 0; i < 50 && !su.some((e) => e.loai === "chu"); i++) await new Promise((r) => setTimeout(r, 40));
  assert.ok(su.some((e) => e.loai === "chu" && e.text === "Đang viết"), "đã nhận chữ đầu");
  assert.equal(api.dung("dung-gpt"), true);
  const kq = await cho;
  assert.deepEqual([kq.ok, kq.daDung, kq.loaiLoi], [false, true, "dung"]);
});

// ---------------------------------------------------------------- dịch vụ trung gian chỉ nhận app tương tác chính chủ
test("403 'chỉ app tương tác chính chủ' (SDK, chữ thường hoặc JSON): mã chan-may-khach, loại 'chuyen', lời tiếng Việt nêu tên máy chủ + nguyên văn", async () => {
  for (const model of ["gpt-may-khach", "gpt-may-khach-json"]) {
    const { kq } = await goi("openai", { model, tuyChinh: true, promptApi: PROMPT });
    assert.deepEqual([kq.ok, kq.loaiLoi, kq.maLoi], [false, "chuyen", "chan-may-khach"], `${model}: ${kq.text}`);
    assert.match(kq.text, /^Máy chủ API 127\.0\.0\.1:\d+ chỉ cho các app tương tác chính chủ của nó dùng và từ chối cách Ultraconnector gọi \(codex exec \/ SDK\)/);
    assert.match(kq.text, /không giả danh app khác/);
    assert.match(kq.text, /API key chính thức của OpenAI/);
    assert.match(kq.text, /Máy chủ báo: "(403 )?本站 OpenAI 模型仅支持/);
    assert.doesNotMatch(kq.text, /không hợp lệ/, "không nói nhầm là key sai");
  }
  // Đối tượng lỗi kiểu SDK (APIError status 403): đúng chữ người dùng gặp.
  const pl = api.phanLoaiLoi("openai", { status: 403, message: `403 ${LOI_MAY_KHACH}` }, { baseURL: "https://api.xingchiapi.com/v1" });
  assert.deepEqual([pl.loai, pl.ma], ["chuyen", "chan-may-khach"]);
  assert.match(pl.text, /^Máy chủ API api\.xingchiapi\.com chỉ cho/);
  const ngan = /Máy chủ báo: "([^"]*)"/.exec(pl.text)[1];
  assert.ok(ngan.length <= 300, `nguyên văn được cắt ngắn (${ngan.length})`);
  // 403 khác giữ cách xếp cũ.
  assert.equal(api.phanLoaiLoi("openai", { status: 403, code: "model_not_found", message: "The model does not exist or you do not have access to it." }).ma, "khong-quyen-model");
  assert.equal(api.phanLoaiLoi("openai", { status: 403, message: "Forbidden" }).ma, "khoa-sai");
  assert.equal(api.phanLoaiLoi("google", { status: 403, message: '{"error":{"status":"PERMISSION_DENIED"}}' }).ma, "khoa-sai");
  // Chữ giống mà không phải 403: không xếp vào đây.
  assert.notEqual(api.phanLoaiLoi("openai", { status: 400, message: "unsupported client" }).ma, "chan-may-khach");
  // 403 vì IP / vùng / danh sách cho phép / nạp tiền — KHÔNG phải "chỉ nhận app chính chủ" (cả SDK lẫn chữ CLI).
  for (const m of ["客户端 IP 203.0.113.7 不在该令牌的白名单中", "当前客户端IP所在地区不受支持", "余额不足，本站只支持在官方网站充值", "This key only allows requests from approved IP ranges. Client IP: 1.2.3.4", "Country, region, or territory not supported"]) {
    assert.notEqual(api.phanLoaiLoi("openai", { status: 403, message: m }).ma, "chan-may-khach", m);
    assert.notEqual(api.phanLoaiLoiCli("openai", `unexpected status 403 Forbidden: ${m}`)?.ma, "chan-may-khach", m);
  }
  // Câu hạn chế nêu tên công cụ (không có chữ 客户端 / client): vẫn nhận ra.
  for (const m of ["此分组仅支持 Claude Code 使用", "此令牌仅限 Codex CLI 使用", "This key can only be used with the official Codex CLI", "Only Claude Code requests are allowed on this key"]) {
    assert.equal(api.phanLoaiLoi("openai", { status: 403, message: m }).ma, "chan-may-khach", m);
    assert.equal(api.phanLoaiLoiCli("anthropic", `API Error: 403 ${m}`)?.ma, "chan-may-khach", m);
  }
});

test("403 'chỉ app tương tác chính chủ' (chữ lỗi của Codex CLI): phanLoaiLoiCli → chan-may-khach, tên máy chủ lấy từ url trong lời báo", () => {
  const kq = api.phanLoaiLoiCli("openai", LOI_MAY_KHACH_CLI);
  assert.equal(kq.ma, "chan-may-khach");
  assert.match(kq.text, /^Máy chủ API api\.xingchiapi\.com chỉ cho các app tương tác chính chủ/);
  assert.match(kq.text, /Máy chủ báo: "unexpected status 403 Forbidden: 本站/);
  // Địa chỉ đã lưu thắng url trong chữ; nằm giữa vài dòng nhật ký stderr vẫn nhận ra.
  assert.match(api.phanLoaiLoiCli("openai", `2026-12-13 WARN retrying\n${LOI_MAY_KHACH_CLI}\n`, { baseURL: "https://relay.vi-du.vn/v1" }).text, /^Máy chủ API relay\.vi-du\.vn /);
  for (const chu of [
    "unexpected status 403 Forbidden: This endpoint only supports official interactive clients (Codex TUI). Headless use is not allowed.",
    "HTTP 403: client is not supported",
    "API Error: 403 unsupported client",
  ])
    assert.equal(api.phanLoaiLoiCli("openai", chu)?.ma, "chan-may-khach", chu);
  // Không có 403, hoặc 403 không nói về app chính chủ: không xếp vào đây.
  assert.equal(api.phanLoaiLoiCli("openai", "本站 官方 客户端"), null);
  // Hết hạn mức của trang trung gian (có chữ "官方" nhưng không nói về app chính chủ): không phải chan-may-khach.
  assert.notEqual(api.phanLoaiLoiCli("openai", "unexpected status 403 Forbidden: 该令牌额度已用尽，请前往官方网站充值")?.ma, "chan-may-khach");
  assert.notEqual(api.phanLoaiLoi("openai", { status: 403, message: "403 该令牌额度已用尽，请前往官方网站充值" }).ma, "chan-may-khach");
  assert.notEqual(api.phanLoaiLoiCli("openai", "unexpected status 403 Forbidden: insufficient permissions")?.ma, "chan-may-khach");
});

test("Tạm ngưng sau chan-may-khach: 6 giờ như key sai", () => {
  const t0 = 2_000_000;
  api.datTamNgung("openai", "chan-may-khach", "x", t0);
  assert.equal(api.layTamNgung("openai", t0 + 5 * 3600_000)?.ma, "chan-may-khach");
  assert.equal(api.layTamNgung("openai", t0 + 6 * 3600_000 + 1), null);
  api.boTamNgung("openai");
});

// ---------------------------------------------------------------- chế độ nhanh (Claude API)
const yeuCauCuoi = () => MC.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1);

test("Chế độ nhanh qua Claude API: Opus 5.5 / Fable 5.2 gửi speed 'fast' (không beta riêng); model khác không gửi, có ghi chú", async () => {
  for (const model of ["opus", "", "fable", "claude-fable-5-2"]) {
    const { kq, su } = await goi("anthropic", { model, nhanh: true, promptApi: PROMPT });
    assert.equal(kq.ok, true, kq.text);
    const r = yeuCauCuoi();
    assert.equal(r.body.speed, "fast", model);
    assert.doesNotMatch(r.headers["anthropic-beta"] || "", /fast-mode/, "không cần beta");
    assert.ok(!su.some((e) => e.loai === "ghi-chu" && /chế độ nhanh/i.test(e.text)), model);
  }
  for (const model of ["sonnet", "haiku", "claude-opus-5"]) {
    const { kq, su } = await goi("anthropic", { model, nhanh: true, promptApi: PROMPT });
    assert.equal(kq.ok, true, kq.text);
    assert.equal(yeuCauCuoi().body.speed, undefined, model);
    assert.ok(su.some((e) => e.loai === "ghi-chu" && /model .* này không có chế độ nhanh/.test(e.text)), model);
  }
  await goi("anthropic", { model: "opus", promptApi: PROMPT });
  assert.equal(yeuCauCuoi().body.speed, undefined, "không bật chế độ nhanh thì không gửi speed");
  // Nhà cung cấp khác bỏ qua cờ này.
  await goi("openai", { model: "gpt-6.2-sol", nhanh: true, promptApi: PROMPT });
  assert.equal(MC.nhatKy.filter((r) => r.url.startsWith("/v1/responses")).at(-1).body.speed, undefined);
});

test("Chế độ nhanh chạm giới hạn tốc độ riêng (429): chạy lại MỘT lần ở tốc độ thường, kèm ghi chú", async () => {
  const truoc = MC.nhatKy.length;
  const { kq, su } = await goi("anthropic", { model: "opus", nhanh: true, promptApi: { ...PROMPT, cuoi: "NHANH-429 viết tiếp" } });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Xin chào anh!");
  const ds = MC.nhatKy.slice(truoc).filter((r) => r.url.startsWith("/v1/messages"));
  assert.deepEqual(
    ds.map((r) => r.body.speed),
    ["fast", undefined],
  );
  assert.ok(su.some((e) => e.loai === "ghi-chu" && /tốc độ thường/.test(e.text)));
  // 429 khác (không nói về chế độ nhanh) vẫn là lỗi giới hạn tốc độ như cũ.
  assert.equal(api.phanLoaiLoi("anthropic", { status: 429, type: "rate_limit_error" }).ma, "gioi-han");
});
