// Máy chủ API giả cho kiểm thử E2E (cùng kịch bản với test/ket-noi-api.test.js): Anthropic Messages SSE, OpenAI
// Responses SSE + danh sách model, Gemini streamGenerateContent, DeepSeek Chat Completions + số dư. Kịch bản theo tên
// model (…-het-tien, …-khoa-sai, …-qua-tai, …-tu-choi, …-cham). CHE_DO_LOI[ncc] = "het-tien" | "khoa-sai" … ép lỗi cho mọi
// yêu cầu của hãng đó. moMayChu() → { sv, nhatKy, url }.
"use strict";
const http = require("node:http");

const CHE_DO_LOI = {};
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
      const nccUrl = req.url.startsWith("/v1/messages") ? "anthropic" : req.url.startsWith("/v1/responses") ? "openai" : req.url.includes(":streamGenerateContent") ? "google" : req.url.startsWith("/chat/completions") ? "deepseek" : null;
      const loi = CHE_DO_LOI[nccUrl] || /het-tien|khoa-sai|qua-tai|gioi-han/.exec(model)?.[0];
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

module.exports = { moMayChu, CHE_DO_LOI };
