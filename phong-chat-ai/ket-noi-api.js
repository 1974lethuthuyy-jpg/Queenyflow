// Kết nối API trực tiếp (tiến trình chính) — dùng SDK chính chủ của từng hãng, không cần cài app CLI:
//   anthropic → @anthropic-ai/sdk (Claude)          openai   → openai (GPT, Responses API)
//   google    → @google/genai (Gemini, AI Studio)   deepseek → openai với baseURL của DeepSeek (Chat Completions)
// Chỉ dùng cho phòng 💬 Chỉ trò chuyện (không công cụ): phòng có công cụ chạy app CLI chính chủ bằng API key (cli.js).
//
// hoiTrucTiep({ ncc, khoa, model, effort, promptApi, prompt, maYeuCau, onSuKien, baseURL })
//   → { ok, text, model, suDung: { vao, ra, cache }, duongKetNoi: "api" } hoặc { ok:false, text, loaiLoi, daDung? }
//   promptApi: { heThong, lichSu: [string], cuoi } (giao diện dựng — tách khối để Claude cache được phần lịch sử cũ);
//   không có thì dùng prompt (chuỗi).
// Sự kiện: "chu" { text: toàn bộ chữ đến giờ }, "suy-nghi" { text }, "thong-tin" { model, effort }.
"use strict";

const NCC = {
  anthropic: { ten: "Claude API", trangKhoa: "platform.claude.com", trangNap: "platform.claude.com → Billing" },
  openai: { ten: "OpenAI API", trangKhoa: "platform.openai.com", trangNap: "platform.openai.com → Billing" },
  google: { ten: "Gemini API", trangKhoa: "aistudio.google.com", trangNap: "aistudio.google.com → Billing" },
  deepseek: { ten: "DeepSeek API", trangKhoa: "platform.deepseek.com", trangNap: "platform.deepseek.com → Top up" },
};
const NCC_CUA_ENGINE = { claude: "anthropic", codex: "openai", agy: "google", "gemini-cli": "google", deepseek: "deepseek" };
const DEEPSEEK_URL = "https://api.deepseek.com";

// ---------------------------------------------------------------- model / mức nỗ lực
// Model chọn trong Kết nối AI là tên của app CLI (bí danh hoặc mã đầy đủ) → mã model của API.
const MODEL_MAC_DINH = { anthropic: "claude-opus-5-5", openai: "gpt-6.2-sol", google: "gemini-4-neon", deepseek: "deepseek-flash" };
const BI_DANH = {
  anthropic: { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5", fable: "claude-fable-5-2", opusplan: "claude-opus-5-5", default: "claude-opus-5-5", best: "claude-fable-5-2" },
  // Bí danh Gemini CLI; model chỉ có trong Antigravity (Orchestrator, Claude trong Antigravity) không gọi được bằng Gemini API.
  google: { pro: "gemini-4-carbon", flash: "gemini-4-hydrogen", "flash-lite": "gemini-3.8-flash", "gemini-pro-orchestrator": "gemini-4-carbon" },
};
const MAU_MODEL = { anthropic: /^claude-[a-z0-9.-]+$/, openai: /^(gpt|o\d|codex)[a-z0-9.-]*$/, google: /^gemini-[a-z0-9.-]+$/, deepseek: /^deepseek-[a-z0-9.-]+$/ };

// → { model, ghiChu? } — ghiChu khi model đã chọn không có trên API và app dùng model khác.
function modelApi(ncc, model) {
  const m = String(model || "")
    .trim()
    .replace(/\[1m\]$/i, "")
    .toLowerCase();
  if (!m) return { model: MODEL_MAC_DINH[ncc] };
  const bd = BI_DANH[ncc]?.[m];
  if (bd) return { model: bd };
  if (MAU_MODEL[ncc]?.test(m)) return { model: m };
  return { model: MODEL_MAC_DINH[ncc], ghiChu: `Model "${model}" không gọi được qua API — dùng ${MODEL_MAC_DINH[ncc]}.` };
}

// Mức nỗ lực của app → tham số của từng API ("" = để model tự chọn).
function effortApi(ncc, effort) {
  const e = String(effort || "").trim();
  if (!e) return "";
  if (ncc === "anthropic") return { ultracode: "max" }[e] || (["low", "medium", "high", "xhigh", "max"].includes(e) ? e : "");
  if (ncc === "openai") return { ultra: "max" }[e] || (["low", "medium", "high", "xhigh", "max"].includes(e) ? e : "");
  if (ncc === "google") return { low: "LOW", medium: "MEDIUM", high: "HIGH", xhigh: "XHIGH", max: "XHIGH" }[e] || "";
  if (ncc === "deepseek") return { low: "low", medium: "high", high: "high", xhigh: "max", max: "max" }[e] || "";
  return "";
}

// ---------------------------------------------------------------- nội dung gửi đi
function chuanHoaPrompt({ promptApi, prompt }) {
  const pa = promptApi && typeof promptApi === "object" ? promptApi : null;
  if (pa && Array.isArray(pa.lichSu)) {
    return {
      heThong: String(pa.heThong || ""),
      lichSu: pa.lichSu.map((x) => String(x ?? "")).filter(Boolean),
      cuoi: String(pa.cuoi || ""),
    };
  }
  return { heThong: "", lichSu: [], cuoi: String(prompt ?? "") };
}
const TIEU_DE_LICH_SU = "Conversation so far (oldest first):";
function noiPrompt(p) {
  return [p.lichSu.length ? `${TIEU_DE_LICH_SU}\n${p.lichSu.join("\n\n")}` : "", p.cuoi].filter(Boolean).join("\n\n");
}

// ---------------------------------------------------------------- lỗi
// → { loai: "chuyen" | "dung" | "loi", ma, text }. Trong chế độ "API trước" mọi lỗi (trừ người dùng bấm Dừng) đều chuyển
// sang gói tháng; ma chỉ để chọn lời giải thích và quyết định có tạm ngưng gọi API một lúc không (het-tien, khoa-sai).
function phanLoaiLoi(ncc, e) {
  const ten = NCC[ncc]?.ten || "API";
  if (e?.name === "AbortError" || e?.constructor?.name === "APIUserAbortError" || /aborted|abort/i.test(e?.name || "")) return { loai: "dung", ma: "dung", text: "Đã dừng." };
  const st = typeof e?.status === "number" ? e.status : null;
  const type = e?.type || e?.error?.type || null;
  const code = e?.errorCode || e?.code || e?.error?.code || null;
  const msg = String(e?.apiMessage || e?.error?.message || e?.message || "");
  const goc = ` (${[st, code || type].filter(Boolean).join(" ")}${msg ? `: ${msg.replace(/\s+/g, " ").slice(0, 180)}` : ""})`;
  const hetTien = () => ({ loai: "chuyen", ma: "het-tien", text: `${ten} hết tiền / chạm hạn mức chi tiêu — nạp thêm tại ${NCC[ncc]?.trangNap || "trang của hãng"}.${goc}` });
  const khoaSai = () => ({ loai: "chuyen", ma: "khoa-sai", text: `API key của ${ten} không hợp lệ, hết hạn hoặc không có quyền — nhập lại key trong Cài đặt → Kết nối AI.${goc}` });
  if (st === 402 || type === "billing_error" || type === "insufficient_quota") return hetTien();
  if (
    [
      "insufficient_quota",
      "credit_balance_exhausted",
      "organization_usage_limit_exceeded",
      "api_key_spend_limit_exceeded",
      "project_spend_limit_exceeded",
      "organization_spend_limit_exceeded",
      "enforced_spend_limit_reached",
      "contract_spend_limit_reached",
      "linked_organization_spend_limit_reached",
    ].includes(code)
  )
    return hetTien();
  if (st === 401 || type === "authentication_error" || code === "invalid_api_key") return khoaSai();
  if (ncc === "google") {
    const gg = docLoiGoogle(msg);
    if (/API_KEY_INVALID/.test(gg.reason) || (st === 400 && /api key not valid/i.test(msg))) return khoaSai();
    if (st === 403 || gg.status === "PERMISSION_DENIED") return khoaSai();
    if (gg.hetNgay || /INSUFFICIENT_G1_CREDITS_BALANCE/.test(gg.reason) || /\bspend(ing)?\s+cap\b|prepay(ment)?\s+credits?/i.test(msg)) return hetTien();
  }
  if (st === 403 || type === "permission_error") return khoaSai();
  // Anthropic: "credit balance is too low" có lúc trả 400 invalid_request_error; DeepSeek: 402 (đã bắt ở trên).
  if (/credit balance is too low|insufficient balance|exceeded your current quota|specified (workspace )?API usage limits/i.test(msg)) return hetTien();
  if (st === 429 || type === "rate_limit_error" || ["rate_limit_exceeded", "slow_down"].includes(code))
    return { loai: "chuyen", ma: "gioi-han", text: `${ten} đang giới hạn tốc độ (gửi quá nhiều trong thời gian ngắn) — thử lại sau ít phút.${goc}` };
  if (st === 529 || (st && st >= 500) || type === "overloaded_error" || type === "api_error" || code === "server_is_overloaded")
    return { loai: "chuyen", ma: "qua-tai", text: `Máy chủ ${ten} đang quá tải hoặc lỗi — thử lại sau.${goc}` };
  if (!st && /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|socket|Connection error/i.test(`${msg} ${e?.cause?.code || ""} ${e?.constructor?.name || ""}`))
    return { loai: "chuyen", ma: "mang", text: `Không kết nối được ${ten} — kiểm tra mạng / tường lửa.${goc}` };
  return { loai: "chuyen", ma: "khac", text: `${ten} báo lỗi${goc}` };
}

// Gemini: thân lỗi kiểu Google RPC nằm trong message (JSON) → status, reason, quota theo ngày.
function docLoiGoogle(msg) {
  const ra = { status: "", reason: "", hetNgay: false };
  const i = msg.indexOf("{");
  if (i < 0) return ra;
  try {
    const o = JSON.parse(msg.slice(i));
    const er = o.error || o;
    ra.status = String(er.status || "");
    for (const d of er.details || []) {
      if (d.reason) ra.reason += ` ${d.reason}`;
      for (const v of d.violations || []) if (/PerDay|Daily/i.test(String(v.quotaId || ""))) ra.hetNgay = true;
      if (d.retryDelay && parseFloat(d.retryDelay) > 300) ra.hetNgay = true;
    }
    if (/limit:\s*0\b/.test(String(er.message || ""))) ra.hetNgay = true;
  } catch {
    // không phải JSON: bỏ qua
  }
  return ra;
}

// Lỗi của app CLI khi chạy bằng API key (phòng có công cụ) → { ma, text } hoặc null (không phải lỗi phía API).
function phanLoaiLoiCli(ncc, chu) {
  const t = String(chu || "");
  const ten = NCC[ncc]?.ten || "API";
  if (/credit balance is too low|insufficient balance|quota exceeded|exceeded your current quota|has reached its spend limit|spend(ing)? (cap|limit)|prepay(ment)? credits|billing_error|exhausted your daily quota|\b402\b/i.test(t))
    return { ma: "het-tien", text: `${ten} hết tiền / chạm hạn mức chi tiêu — nạp thêm tại ${NCC[ncc]?.trangNap || "trang của hãng"}.` };
  if (/invalid api key|incorrect api key|api key not valid|API_KEY_INVALID|authentication[_ ]fail|authentication_error|invalid x-api-key|\b401\b/i.test(t))
    return { ma: "khoa-sai", text: `API key của ${ten} không hợp lệ hoặc hết hạn — nhập lại key trong Cài đặt → Kết nối AI.` };
  if (/rate.?limit|too many requests|\b429\b|overloaded|\b529\b|RESOURCE_EXHAUSTED/i.test(t)) return { ma: "gioi-han", text: `${ten} đang giới hạn tốc độ / quá tải.` };
  return null;
}

// ---------------------------------------------------------------- tạm ngưng sau khi hết tiền / key hỏng
// Chế độ "API trước": hết tiền → 30 phút không gọi API (dùng gói tháng luôn), chạm hạn mức tháng → tới đầu tháng sau
// (giờ UTC). "Kiểm tra key" thành công hoặc lưu key mới thì bỏ tạm ngưng.
const tamNgung = new Map(); // ncc → { den, ma, text }
function datTamNgung(ncc, ma, text, bayGio = Date.now()) {
  let den = bayGio + 30 * 60_000;
  if (ma === "khoa-sai") den = bayGio + 6 * 3600_000;
  tamNgung.set(ncc, { den, ma, text });
}
function layTamNgung(ncc, bayGio = Date.now()) {
  const t = tamNgung.get(ncc);
  if (!t) return null;
  if (t.den <= bayGio) {
    tamNgung.delete(ncc);
    return null;
  }
  return t;
}
function boTamNgung(ncc) {
  if (ncc) tamNgung.delete(ncc);
  else tamNgung.clear();
}

// ---------------------------------------------------------------- client
let SDK = null;
function sdk() {
  if (!SDK) SDK = { Anthropic: require("@anthropic-ai/sdk"), OpenAI: require("openai"), genai: require("@google/genai") };
  return SDK;
}
const layLop = (m) => m.default || m;

// Địa chỉ máy chủ ghi rõ: SDK nào cũng tự đọc biến môi trường (ANTHROPIC_BASE_URL, OPENAI_BASE_URL, OPENAI_ORG_ID,
// GOOGLE_GEMINI_BASE_URL, GOOGLE_GENAI_USE_VERTEXAI…) — biến lạ trên máy người dùng không được đổi nơi nhận key.
const URL_GOC = { anthropic: "https://api.anthropic.com", openai: "https://api.openai.com/v1", google: "https://generativelanguage.googleapis.com/", deepseek: DEEPSEEK_URL };

function taoClient(ncc, khoa, baseURL) {
  const s = sdk();
  const url = baseURL || URL_GOC[ncc];
  if (ncc === "anthropic") {
    const Anthropic = layLop(s.Anthropic);
    return new Anthropic({ apiKey: khoa, authToken: null, maxRetries: 2, baseURL: url });
  }
  if (ncc === "openai" || ncc === "deepseek") {
    const OpenAI = layLop(s.OpenAI);
    return new OpenAI({ apiKey: khoa, maxRetries: 2, organization: null, project: null, baseURL: url });
  }
  if (ncc === "google") return new s.genai.GoogleGenAI({ apiKey: khoa, vertexai: false, httpOptions: { baseUrl: url } });
  throw new Error(`Nhà cung cấp không hợp lệ: ${ncc}`);
}

// ---------------------------------------------------------------- gọi API
const dangChay = new Map(); // maYeuCau → AbortController
const MAX_TOKENS = 64000;

// Báo chữ đang viết cho giao diện: tối đa ~12 lần/giây (mỗi lần gửi cả đoạn đến giờ, như các app CLI).
function taoBoBao(onSuKien) {
  let chu = "";
  let nghi = "";
  let lanCuoi = 0;
  let hen = null;
  const day = () => {
    clearTimeout(hen);
    hen = null;
    lanCuoi = Date.now();
    try {
      onSuKien?.({ loai: "chu", text: chu });
    } catch {
      // giao diện đóng: bỏ qua
    }
  };
  return {
    them(t) {
      if (!t) return;
      chu += t;
      if (Date.now() - lanCuoi >= 80) day();
      else if (!hen) hen = setTimeout(day, 80);
    },
    nghi(t) {
      if (!t) return;
      nghi = (nghi + t).slice(-1200);
      try {
        onSuKien?.({ loai: "suy-nghi", text: nghi.trim() });
      } catch {
        // bỏ qua
      }
    },
    xong() {
      if (hen) day();
      return chu;
    },
    get chu() {
      return chu;
    },
  };
}

async function goiAnthropic(client, { model, effort, p, signal, bao }) {
  const system = p.heThong ? [{ type: "text", text: p.heThong, cache_control: { type: "ephemeral" } }] : undefined;
  const khoi = [];
  if (p.lichSu.length) {
    khoi.push({ type: "text", text: TIEU_DE_LICH_SU });
    p.lichSu.forEach((t, i) => khoi.push({ type: "text", text: t, ...(i === p.lichSu.length - 1 ? { cache_control: { type: "ephemeral" } } : {}) }));
  }
  if (p.cuoi) khoi.push({ type: "text", text: p.cuoi });
  // Server-side fallback (model từ chối vì chính sách → chạy lại trên model thay thế mặc định của hãng, cùng một lượt).
  const thamSo = {
    model,
    max_tokens: MAX_TOKENS,
    messages: [{ role: "user", content: khoi.length ? khoi : [{ type: "text", text: "(empty)" }] }],
    thinking: { type: "adaptive", display: "summarized" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    ...(system ? { system } : {}),
    ...(effort ? { output_config: { effort } } : {}),
  };
  const stream = client.beta.messages.stream(thamSo, { signal });
  for await (const ev of stream) {
    if (ev.type !== "content_block_delta") continue;
    if (ev.delta?.type === "text_delta") bao.them(ev.delta.text);
    else if (ev.delta?.type === "thinking_delta") bao.nghi(ev.delta.thinking);
  }
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") {
    const lyDo = msg.stop_details?.explanation || msg.stop_details?.category || "";
    return { tuChoi: `Claude từ chối trả lời yêu cầu này vì lý do an toàn${lyDo ? ` (${lyDo})` : ""}.`, model: msg.model };
  }
  const u = msg.usage || {};
  return {
    model: msg.model || model,
    catNgang: msg.stop_reason === "max_tokens",
    suDung: { vao: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), ra: u.output_tokens || 0, cache: u.cache_read_input_tokens || 0 },
  };
}

async function goiOpenAi(client, { model, effort, p, signal, bao }) {
  const tao = (coEffort) =>
    client.responses.create(
      {
        model,
        ...(p.heThong ? { instructions: p.heThong } : {}),
        input: [{ role: "user", content: noiPrompt(p) || "(empty)" }],
        ...(coEffort && effort ? { reasoning: { effort, summary: "auto" } } : { reasoning: { summary: "auto" } }),
        store: false,
        stream: true,
      },
      { signal },
    );
  let stream;
  try {
    stream = await tao(true);
  } catch (e) {
    // Model không nhận mức nỗ lực đã chọn (vd. Luna không có mức cao nhất): chạy lại với mức mặc định của model.
    if (effort && e?.status === 400 && /reasoning/i.test(`${e?.param || ""} ${e?.message || ""}`)) stream = await tao(false);
    else throw e;
  }
  let usage = null;
  let modelTra = model;
  let catNgang = false;
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") bao.them(ev.delta);
    else if (ev.type === "response.reasoning_summary_text.delta") bao.nghi(ev.delta);
    else if (ev.type === "response.completed") {
      usage = ev.response?.usage || null;
      modelTra = ev.response?.model || model;
    } else if (ev.type === "response.incomplete") {
      usage = ev.response?.usage || null;
      catNgang = true;
    } else if (ev.type === "response.failed" || ev.type === "error") {
      const er = ev.response?.error || ev.error || ev;
      throw Object.assign(new Error(er?.message || "Lỗi API"), { code: er?.code, type: er?.type });
    }
  }
  return {
    model: modelTra,
    catNgang,
    suDung: { vao: usage?.input_tokens || 0, ra: usage?.output_tokens || 0, cache: usage?.input_tokens_details?.cached_tokens || 0 },
  };
}

async function goiGoogle(client, { model, effort, p, signal, bao }) {
  const stream = await client.models.generateContentStream({
    model,
    contents: [{ role: "user", parts: [{ text: noiPrompt(p) || "(empty)" }] }],
    config: {
      ...(p.heThong ? { systemInstruction: p.heThong } : {}),
      thinkingConfig: { includeThoughts: true, ...(effort ? { thinkingLevel: effort } : {}) },
      abortSignal: signal,
    },
  });
  let usage = null;
  let lyDo = "";
  for await (const chunk of stream) {
    const c = chunk.candidates?.[0];
    for (const part of c?.content?.parts || []) {
      if (!part.text) continue;
      if (part.thought) bao.nghi(part.text);
      else bao.them(part.text);
    }
    if (c?.finishReason) lyDo = c.finishReason;
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
  }
  if (["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(lyDo) && !bao.chu) return { tuChoi: "Gemini chặn câu trả lời này vì bộ lọc an toàn.", model };
  return {
    model,
    catNgang: lyDo === "MAX_TOKENS",
    suDung: { vao: usage?.promptTokenCount || 0, ra: (usage?.candidatesTokenCount || 0) + (usage?.thoughtsTokenCount || 0), cache: usage?.cachedContentTokenCount || 0 },
  };
}

async function goiDeepSeek(client, { model, effort, p, signal, bao }) {
  const stream = await client.chat.completions.create(
    {
      model,
      messages: [...(p.heThong ? [{ role: "system", content: p.heThong }] : []), { role: "user", content: noiPrompt(p) || "(empty)" }],
      stream: true,
      stream_options: { include_usage: true },
      ...(effort ? { reasoning_effort: effort } : {}),
    },
    { signal },
  );
  let usage = null;
  let catNgang = false;
  for await (const chunk of stream) {
    const ch = chunk.choices?.[0];
    const d = ch?.delta;
    if (d?.reasoning_content) bao.nghi(d.reasoning_content);
    if (d?.content) bao.them(d.content);
    if (ch?.finish_reason === "length") catNgang = true;
    if (chunk.usage) usage = chunk.usage;
  }
  return {
    model,
    catNgang,
    suDung: { vao: usage?.prompt_tokens || 0, ra: usage?.completion_tokens || 0, cache: usage?.prompt_cache_hit_tokens || 0 },
  };
}

const GOI = { anthropic: goiAnthropic, openai: goiOpenAi, google: goiGoogle, deepseek: goiDeepSeek };

async function hoiTrucTiep({ ncc, khoa, model, effort, promptApi, prompt, maYeuCau, onSuKien, baseURL, taoClientGia }) {
  if (!GOI[ncc]) return { ok: false, text: "Nhà cung cấp API không hợp lệ.", loaiLoi: "loi" };
  if (!khoa) return { ok: false, text: `Chưa có API key cho ${NCC[ncc].ten} — nhập key trong Cài đặt → Kết nối AI.`, loaiLoi: "chuyen", maLoi: "chua-co-khoa" };
  const ma = String(maYeuCau || "").replace(/[^\w-]/g, "") || `api-${Date.now()}`;
  const ac = new AbortController();
  dangChay.set(ma, ac);
  const m = modelApi(ncc, model);
  const ef = effortApi(ncc, effort);
  const bao = taoBoBao(onSuKien);
  try {
    if (m.ghiChu) onSuKien?.({ loai: "ghi-chu", text: m.ghiChu });
    onSuKien?.({ loai: "thong-tin", model: `${m.model} · API`, effort: effort || "" });
    const client = taoClientGia ? taoClientGia(ncc) : taoClient(ncc, khoa, baseURL);
    const kq = await GOI[ncc](client, { model: m.model, effort: ef, p: chuanHoaPrompt({ promptApi, prompt }), signal: ac.signal, bao });
    const text = bao.xong();
    if (kq.tuChoi) return { ok: false, text: kq.tuChoi, loaiLoi: "loi", maLoi: "tu-choi", duongKetNoi: "api" };
    if (!text.trim()) return { ok: false, text: `${NCC[ncc].ten} không trả lời chữ nào.`, loaiLoi: "chuyen", maLoi: "rong", duongKetNoi: "api" };
    return {
      ok: true,
      text: kq.catNgang ? `${text}\n\n_(câu trả lời bị cắt vì quá dài)_` : text,
      model: `${kq.model || m.model} · API`,
      suDung: kq.suDung,
      duongKetNoi: "api",
      phien: null,
    };
  } catch (e) {
    bao.xong();
    if (ac.signal.aborted) return { ok: false, text: "Đã dừng.", daDung: true, loaiLoi: "dung" };
    const pl = phanLoaiLoi(ncc, e);
    if (pl.loai === "dung") return { ok: false, text: "Đã dừng.", daDung: true, loaiLoi: "dung" };
    return { ok: false, text: pl.text, loaiLoi: pl.loai, maLoi: pl.ma, duongKetNoi: "api", chuDaCo: bao.chu };
  } finally {
    if (dangChay.get(ma) === ac) dangChay.delete(ma);
  }
}

function dung(maYeuCau) {
  const ma = String(maYeuCau || "").replace(/[^\w-]/g, "");
  const ac = dangChay.get(ma);
  if (!ac) return false;
  ac.abort();
  return true;
}
function dungTatCa() {
  for (const ac of dangChay.values()) ac.abort();
}

// Kiểm tra key (miễn phí, không tốn lượt): liệt kê model / xem số dư (DeepSeek). → { ok, text }
async function kiemTraKhoa({ ncc, khoa, baseURL, taoClientGia, fetchFn = fetch }) {
  if (!NCC[ncc]) return { ok: false, text: "Nhà cung cấp không hợp lệ." };
  if (!khoa) return { ok: false, text: "Chưa có API key." };
  try {
    if (ncc === "deepseek") {
      const r = await fetchFn(`${baseURL || DEEPSEEK_URL}/user/balance`, { headers: { Authorization: `Bearer ${khoa}`, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw Object.assign(new Error(t.slice(0, 300) || `HTTP ${r.status}`), { status: r.status });
      }
      const d = await r.json();
      const sd = (d.balance_infos || []).map((b) => `${b.total_balance} ${b.currency}`).join(", ");
      if (d.is_available === false) return { ok: false, text: `Key hợp lệ nhưng tài khoản hết tiền${sd ? ` (số dư ${sd})` : ""} — nạp thêm tại platform.deepseek.com.`, maLoi: "het-tien" };
      boTamNgung(ncc);
      return { ok: true, text: `Key hợp lệ${sd ? ` — số dư ${sd}` : ""}.` };
    }
    const client = taoClientGia ? taoClientGia(ncc) : taoClient(ncc, khoa, baseURL);
    if (ncc === "anthropic") await client.models.list({ limit: 1 });
    else if (ncc === "openai") await client.models.list();
    else if (ncc === "google") await client.models.list({ config: { pageSize: 1 } });
    boTamNgung(ncc);
    return { ok: true, text: "Key hợp lệ. (Số dư chỉ biết khi dùng — bấm Thử kết nối để hỏi thử một câu.)" };
  } catch (e) {
    const pl = phanLoaiLoi(ncc, e);
    return { ok: false, text: pl.text, maLoi: pl.ma };
  }
}

module.exports = {
  NCC,
  NCC_CUA_ENGINE,
  MODEL_MAC_DINH,
  modelApi,
  effortApi,
  chuanHoaPrompt,
  noiPrompt,
  phanLoaiLoi,
  phanLoaiLoiCli,
  datTamNgung,
  layTamNgung,
  boTamNgung,
  hoiTrucTiep,
  kiemTraKhoa,
  taoClient,
  dung,
  dungTatCa,
};
