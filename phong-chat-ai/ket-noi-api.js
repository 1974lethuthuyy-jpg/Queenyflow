// Kết nối API trực tiếp (tiến trình chính) — dùng SDK chính chủ của từng hãng, không cần cài app CLI:
//   anthropic → @anthropic-ai/sdk (Claude)          openai   → openai (GPT, Responses API)
//   google    → @google/genai (Gemini, AI Studio)   deepseek → openai với baseURL của DeepSeek (Chat Completions)
// Chỉ dùng cho phòng 💬 Chỉ trò chuyện (không công cụ): phòng có công cụ chạy app CLI chính chủ bằng API key (cli.js).
//
// hoiTrucTiep({ ncc, khoa, model, effort, nhanh, promptApi, prompt, maYeuCau, onSuKien, baseURL })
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
// tuDo: máy chủ API tùy chỉnh (dịch vụ trung gian) — tên model gõ tay giữ nguyên (máy chủ đó tự đặt tên model).
function modelApi(ncc, model, tuDo = false) {
  const goc = String(model || "")
    .trim()
    .replace(/\[1m\]$/i, "");
  const m = goc.toLowerCase();
  if (!m) return { model: MODEL_MAC_DINH[ncc] };
  if (tuDo && !BI_DANH[ncc]?.[m] && /^[A-Za-z0-9][\w.:/@+-]{0,127}$/.test(goc)) return { model: goc };
  const bd = BI_DANH[ncc]?.[m];
  if (bd) return { model: bd };
  if (MAU_MODEL[ncc]?.test(m)) return { model: m };
  return { model: MODEL_MAC_DINH[ncc], ghiChu: `Model "${model}" không gọi được qua API — dùng ${MODEL_MAC_DINH[ncc]}.` };
}

// Mức nỗ lực của app → tham số của từng API ("" = để model tự chọn). "ultracode": dữ liệu cũ (trước khi Ultracode thành
// công tắc riêng) — nghĩa là mức Tối đa.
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
// anh: [{ mime, base64 }] — ảnh người dùng gửi kèm (tep-media.docAnhGuiAi), gắn vào tin cuối.
function chuanHoaPrompt({ promptApi, prompt, anh }) {
  const pa = promptApi && typeof promptApi === "object" ? promptApi : null;
  const dsAnh = (Array.isArray(anh) ? anh : []).filter((a) => a && typeof a.base64 === "string" && /^image\/(png|jpeg|gif|webp)$/.test(a.mime)).slice(0, 8);
  if (pa && Array.isArray(pa.lichSu)) {
    return {
      heThong: String(pa.heThong || ""),
      lichSu: pa.lichSu.map((x) => String(x ?? "")).filter(Boolean),
      cuoi: String(pa.cuoi || ""),
      anh: dsAnh,
    };
  }
  return { heThong: "", lichSu: [], cuoi: String(prompt ?? ""), anh: dsAnh };
}
const TIEU_DE_LICH_SU = "Conversation so far (oldest first):";
function noiPrompt(p) {
  return [p.lichSu.length ? `${TIEU_DE_LICH_SU}\n${p.lichSu.join("\n\n")}` : "", p.cuoi].filter(Boolean).join("\n\n");
}

// ---------------------------------------------------------------- lỗi
// Máy chủ API (thường là dịch vụ trung gian) chỉ phục vụ app tương tác chính chủ của nó và từ chối cách app gọi (codex exec
// chạy nền / SDK): HTTP 403 kèm lời nói về "client" / "official" / "headless"… App KHÔNG giả danh app khác (đổi
// User-Agent, originator, header…) để lách: chỉ nhận ra và giải thích. Mã "chan-may-khach".
// "官方" (chính thức) đứng một mình không đủ: lời báo hết hạn mức của trang trung gian hay có "请前往官方…充值".
// Dấu hiệu mạnh (nói thẳng chặn chạy tự động) và câu hạn chế app / công cụ được dùng. Không tính 403 vì IP, vùng, danh
// sách cho phép hay nạp tiền ("客户端 IP … 白名单", "只支持在官方网站充值", "only allows requests from approved IP ranges")
// — trừ khi có dấu hiệu mạnh.
const MAU_CHAN_MANH = /codex exec|无头|headless|non-interactive/i;
const MAU_CHAN_MAY_KHACH = new RegExp(
  [
    MAU_CHAN_MANH.source,
    "(?:仅|只)(?:支持|允许|限)[^\\n]{0,60}(?:官方|客户端|Claude Code|Codex|Gemini CLI)",
    "非官方客户端",
    "不支持[^\\n]{0,20}(?:Claude Code|Codex)[^\\n]{0,20}(?:调用|使用|客户端)",
    "\\bclient(?: application)? is not (?:supported|allowed|permitted)",
    "unsupported client",
    "client not (?:supported|allowed)",
    "only (?:supports?|allows?|accepts?)\\b[^\\n]{0,80}?\\b(?:official|CLI|Claude Code|Codex)\\b[^\\n]{0,40}?\\b(?:clients?|apps?|tools?)\\b",
    "can only be used (?:with|by|from|in)\\b[^\\n]{0,40}?(?:Claude Code|Codex|Gemini CLI|official)",
    "only\\b[^\\n]{0,20}?(?:Claude Code|Codex|Gemini CLI)\\b[^\\n]{0,20}?requests? (?:are|is) (?:allowed|accepted)",
    "restricted to\\b[^\\n]{0,40}?(?:Claude Code|Codex|Gemini CLI|official (?:apps?|clients?|tools?))",
  ].join("|"),
  "i",
);
const NGU_CANH_KHAC = /\bIP\b|白名单|地区|地域|\bregions?\b|\bcountr(?:y|ies)\b|充值|余额|\bbalance\b|top.?up|whitelist|allow.?list/i;
const laChanMayKhach = (t) => MAU_CHAN_MAY_KHACH.test(t) && (MAU_CHAN_MANH.test(t) || !NGU_CANH_KHAC.test(t));
const la403Cli = (t) => maHttp(403).test(t) || /\b403\s+Forbidden\b/i.test(t);
// Tên máy (host) để nói cho rõ: địa chỉ API đã lưu, hoặc "url: https://…" trong chính lời báo (Codex CLI kèm url).
function tenMayChu(baseURL, chu) {
  for (const u of [baseURL, /\burl:\s*(https?:\/\/[^\s,;]+)/i.exec(String(chu || ""))?.[1]]) {
    if (!u) continue;
    try {
      return new URL(u).host;
    } catch {
      // không phải URL
    }
  }
  return "";
}
function loiChanMayKhach(ncc, chu, baseURL) {
  const host = tenMayChu(baseURL, chu);
  const goc = String(chu || "")
    .replace(/\s+/g, " ")
    .trim();
  const ngan = goc.length > 300 ? `${goc.slice(0, 299)}…` : goc;
  const cach = ncc === "openai" ? "codex exec / SDK" : "chạy nền / SDK";
  const thay = ncc === "openai" ? "API key chính thức của OpenAI (platform.openai.com)" : `API key chính thức (${NCC[ncc]?.trangKhoa || "trang của hãng"})`;
  return {
    loai: "chuyen",
    ma: "chan-may-khach",
    text: `Máy chủ API ${host || "đang dùng"} chỉ cho các app tương tác chính chủ của nó dùng và từ chối cách Ultraconnector gọi (${cach}), nên key này không dùng được trong app — app không giả danh app khác để lách. Hãy dùng ${thay} hoặc nhà cung cấp cho phép gọi bằng API / SDK (Cài đặt → Kết nối AI).${ngan ? ` Máy chủ báo: "${ngan}"` : ""}`,
  };
}

// → { loai: "chuyen" | "dung" | "loi", ma, text }. Trong chế độ "API trước" mọi lỗi (trừ người dùng bấm Dừng) đều chuyển
// sang gói tháng; ma chỉ để chọn lời giải thích và quyết định có tạm ngưng gọi API một lúc không (het-tien, khoa-sai,
// chan-may-khach). tuyChon.baseURL: địa chỉ API đang gọi (để nói tên máy chủ).
function phanLoaiLoi(ncc, e, tuyChon = {}) {
  const ten = NCC[ncc]?.ten || "API";
  if (e?.name === "AbortError" || e?.constructor?.name === "APIUserAbortError" || /aborted|abort/i.test(e?.name || "")) return { loai: "dung", ma: "dung", text: "Đã dừng." };
  const st = typeof e?.status === "number" ? e.status : null;
  const type = e?.type || e?.error?.type || null;
  const code = e?.errorCode || e?.code || e?.error?.code || null;
  const msg = String(e?.apiMessage || e?.error?.message || e?.message || "");
  const nhan = [st, code || type].filter(Boolean).join(" ");
  const ngan = msg.replace(/\s+/g, " ").slice(0, 180);
  const goc = nhan || ngan ? ` (${[nhan, ngan].filter(Boolean).join(": ")})` : "";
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
  // 403 vì máy chủ chỉ nhận app tương tác chính chủ của nó (xét sau hết tiền, trước key sai / không có quyền).
  if (st === 403 && laChanMayKhach(msg)) return loiChanMayKhach(ncc, msg, tuyChon.baseURL);
  if (st === 401 || type === "authentication_error" || code === "invalid_api_key") return khoaSai();
  const gioiHan = () => ({ loai: "chuyen", ma: "gioi-han", text: `${ten} đang giới hạn tốc độ (gửi quá nhiều trong thời gian ngắn) — thử lại sau ít phút.${goc}` });
  if (ncc === "google") {
    const gg = docLoiGoogle(msg);
    if (/API_KEY_INVALID/.test(gg.reason) || (st === 400 && /api key not valid/i.test(msg))) return khoaSai();
    if (st === 403 || gg.status === "PERMISSION_DENIED") return khoaSai();
    if (gg.hetNgay || /INSUFFICIENT_G1_CREDITS_BALANCE/.test(gg.reason) || /\bspend(ing)?\s+cap\b|prepay(ment)?\s+credits?/i.test(msg)) return hetTien();
    // Hạn mức theo phút (RESOURCE_EXHAUSTED không phải theo ngày): chỉ là giới hạn tốc độ, không phải hết tiền.
    if (st === 429 || gg.status === "RESOURCE_EXHAUSTED") return gioiHan();
  }
  // OpenAI: key đúng nhưng chưa được dùng model này (tổ chức chưa xác minh / model chưa mở) — không phải key hỏng.
  if (st === 403 && (code === "model_not_found" || /does not have access to model|must be verified to use|not have access to the model/i.test(msg)))
    return { loai: "chuyen", ma: "khong-quyen-model", text: `${ten}: key này chưa được dùng model đang chọn — chọn model khác trong Kết nối AI, hoặc mở quyền trên trang của hãng.${goc}` };
  if (st === 403 || type === "permission_error") return khoaSai();
  // Anthropic: "credit balance is too low" có lúc trả 400 invalid_request_error; DeepSeek: 402 (đã bắt ở trên).
  if (/credit balance is too low|insufficient balance|exceeded your current quota|specified (workspace )?API usage limits/i.test(msg)) return hetTien();
  if (st === 429 || type === "rate_limit_error" || ["rate_limit_exceeded", "slow_down"].includes(code)) return gioiHan();
  if (st === 529 || (st && st >= 500) || type === "overloaded_error" || type === "api_error" || code === "server_is_overloaded")
    return { loai: "chuyen", ma: "qua-tai", text: `Máy chủ ${ten} đang quá tải hoặc lỗi — thử lại sau.${goc}` };
  // net::ERR_…: lỗi mạng của Chromium khi gọi qua fetch của Electron (máy dùng proxy hệ thống) — SDK Gemini không bọc lại.
  if (!st && /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR_(?!CERT_)\w+|network|socket|terminated|Connection error|timed? ?out|APIConnection(Timeout)?Error/i.test(`${msg} ${e?.cause?.code || ""} ${e?.constructor?.name || ""}`))
    return { loai: "chuyen", ma: "mang", text: `Không kết nối được ${ten} — kiểm tra mạng / tường lửa.${goc}` };
  return { loai: "chuyen", ma: "khac", text: `${ten} báo lỗi${goc}` };
}

// Gemini: thân lỗi kiểu Google RPC nằm trong message (JSON) → status, reason, quota theo ngày.
function docLoiGoogle(msg) {
  const ra = { status: "", reason: "", hetNgay: false, theoPhut: false };
  const i = msg.indexOf("{");
  if (i < 0) return ra;
  try {
    const o = JSON.parse(msg.slice(i));
    const er = o.error || o;
    ra.status = String(er.status || "");
    for (const d of er.details || []) {
      if (d.reason) ra.reason += ` ${d.reason}`;
      for (const v of d.violations || []) {
        if (/PerDay|Daily/i.test(String(v.quotaId || ""))) ra.hetNgay = true;
        if (/PerMinute/i.test(String(v.quotaId || ""))) ra.theoPhut = true;
      }
      if (d.retryDelay && parseFloat(d.retryDelay) > 300) ra.hetNgay = true;
    }
    if (/limit:\s*0\b/.test(String(er.message || ""))) ra.hetNgay = true;
  } catch {
    // không phải JSON: bỏ qua
  }
  return ra;
}

// Lỗi của app CLI khi chạy bằng API key (phòng có công cụ) → { ma, text } hoặc null (không phải lỗi phía API).
// Mã HTTP chỉ tính khi đi kèm ngữ cảnh ("status 401", "HTTP 429", "API Error: 402", "\"status\":529") — số trần trong
// chữ (cổng, dòng nhật ký) không phải lỗi API.
const maHttp = (ma) => new RegExp(`(?:status(?:\\s*code)?|HTTP(?:/\\d(?:\\.\\d)?)?|API Error:?|"status"\\s*:|error code:?)\\s*:?\\s*${ma}\\b`, "i");
// tuyChon.baseURL: địa chỉ API đang gọi (để nói tên máy chủ).
function phanLoaiLoiCli(ncc, chu, tuyChon = {}) {
  const t = String(chu || "");
  const ten = NCC[ncc]?.ten || "API";
  // Gemini: hạn mức theo phút cũng là "RESOURCE_EXHAUSTED … quota exceeded" — xét trước để không báo nhầm là hết tiền.
  if (/PerMinute|per ?minute|Please retry in \d/i.test(t) && (/RESOURCE_EXHAUSTED|quota/i.test(t) || maHttp(429).test(t)) && !/PerDay|per ?day|daily/i.test(t))
    return { ma: "gioi-han", text: `${ten} đang giới hạn tốc độ / quá tải.` };
  if (/credit balance is too low|insufficient balance|quota exceeded|exceeded your current quota|has reached its spend limit|spend(ing)? (cap|limit)|prepay(ment)? credits|billing_error|exhausted your daily quota|insufficient_quota/i.test(t) || maHttp(402).test(t))
    return { ma: "het-tien", text: `${ten} hết tiền / chạm hạn mức chi tiêu — nạp thêm tại ${NCC[ncc]?.trangNap || "trang của hãng"}.` };
  // 403 vì máy chủ chỉ nhận app tương tác chính chủ (vd. "unexpected status 403 Forbidden: …仅支持…官方…客户端…").
  if (la403Cli(t) && laChanMayKhach(t)) {
    const dong = t.split(/\r?\n/).find((d) => la403Cli(d) || laChanMayKhach(d)) || t;
    // Bỏ phần đầu dòng nhật ký (giờ, mức, tên mô-đun…) trước lời báo lỗi.
    const i = dong.search(/unexpected status \d{3}|\bHTTP\b|API Error|\b403\b/i);
    const { ma, text } = loiChanMayKhach(ncc, i > 0 ? dong.slice(i) : dong, tuyChon.baseURL);
    return { ma, text };
  }
  if (/invalid api key|incorrect api key|api key not valid|API_KEY_INVALID|authentication[_ ]fail|authentication_error|invalid x-api-key|invalid_api_key/i.test(t) || maHttp(401).test(t))
    return { ma: "khoa-sai", text: `API key của ${ten} không hợp lệ hoặc hết hạn — nhập lại key trong Cài đặt → Kết nối AI.` };
  if (/rate.?limit|too many requests|overloaded_error|server is overloaded|RESOURCE_EXHAUSTED/i.test(t) || maHttp(429).test(t) || maHttp(529).test(t)) return { ma: "gioi-han", text: `${ten} đang giới hạn tốc độ / quá tải.` };
  return null;
}

// ---------------------------------------------------------------- tạm ngưng sau khi hết tiền / key hỏng
// Chế độ "API trước": hết tiền → 30 phút không gọi API (dùng gói tháng luôn); key hỏng / máy chủ API chỉ nhận app chính
// chủ của nó (chan-may-khach) → 6 giờ. "Kiểm tra key" thành công hoặc lưu key mới thì bỏ tạm ngưng.
const tamNgung = new Map(); // ncc → { den, ma, text }
function datTamNgung(ncc, ma, text, bayGio = Date.now()) {
  let den = bayGio + 30 * 60_000;
  if (ma === "khoa-sai" || ma === "chan-may-khach") den = bayGio + 6 * 3600_000;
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

// Máy có proxy hệ thống (công ty, trường học): main.js đặt fetch của Electron (net.fetch — theo proxy và kho chứng chỉ
// của Windows). Không có thì dùng fetch của Node (main.js đã cho Node tin cả chứng chỉ gốc của Windows).
let fetchMang = null;
function datFetch(f) {
  fetchMang = typeof f === "function" ? f : null;
}

function taoClient(ncc, khoa, baseURL) {
  const s = sdk();
  const url = baseURL || URL_GOC[ncc];
  const f = fetchMang ? { fetch: fetchMang } : {};
  if (ncc === "anthropic") {
    const Anthropic = layLop(s.Anthropic);
    return new Anthropic({ apiKey: khoa, authToken: null, maxRetries: 2, baseURL: url, ...f });
  }
  if (ncc === "openai" || ncc === "deepseek") {
    const OpenAI = layLop(s.OpenAI);
    return new OpenAI({ apiKey: khoa, maxRetries: 2, organization: null, project: null, baseURL: url, ...f });
  }
  if (ncc === "google") return new s.genai.GoogleGenAI({ apiKey: khoa, vertexai: false, httpOptions: { baseUrl: url, ...f } });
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

// Model Claude: tham số nào gửi được. Server-side fallback chỉ có ở Fable 5.1 / 5.2, Opus 5 / 5.5, Sonnet 5.5; model đời
// cũ (Claude 3, Claude 4 tới 4.5, vd. Haiku 4.5) không nhận adaptive thinking / effort; Opus / Sonnet 4.6 chưa có "xhigh".
function khaNangClaude(model) {
  const m = String(model || "");
  const doiCu = /^claude-3|^claude-(?:opus|sonnet|haiku)-4(?:-[0-5])?(?:-\d{8})?$|^claude-(?:opus|sonnet|haiku)-4-[0-5]-/.test(m);
  const bon6 = /^claude-(?:opus|sonnet)-4-6/.test(m);
  return {
    fallback: /^claude-(?:fable-5-[12]|opus-5|opus-5-5|sonnet-5-5)$/.test(m),
    adaptive: !doiCu,
    effort: !doiCu,
    xhigh: !doiCu && !bon6,
  };
}

// Chế độ nhanh (speed: "fast" ở cấp ngoài cùng của yêu cầu, không cần beta): chỉ Opus 5.5 và Fable 5.2 trên API của
// Anthropic; giá cao hơn và có hạn mức tốc độ riêng.
const MODEL_NHANH = new Set(["claude-opus-5-5", "claude-fable-5-2"]);

async function goiAnthropic(client, { model, effort, nhanh, p, signal, bao, ghiChu }) {
  const kn = khaNangClaude(model);
  const system = p.heThong ? [{ type: "text", text: p.heThong, cache_control: { type: "ephemeral" } }] : undefined;
  const khoi = [];
  if (p.lichSu.length) {
    khoi.push({ type: "text", text: TIEU_DE_LICH_SU });
    p.lichSu.forEach((t, i) => khoi.push({ type: "text", text: t, ...(i === p.lichSu.length - 1 ? { cache_control: { type: "ephemeral" } } : {}) }));
  }
  // Ảnh người dùng gửi kèm: sau mốc cache của lịch sử, trước câu chốt.
  for (const a of p.anh || []) khoi.push({ type: "image", source: { type: "base64", media_type: a.mime, data: a.base64 } });
  if (p.cuoi) khoi.push({ type: "text", text: p.cuoi });
  const ef = !kn.effort ? "" : effort === "xhigh" && !kn.xhigh ? "high" : effort;
  // Server-side fallback (model từ chối vì chính sách → chạy lại trên model thay thế mặc định của hãng, cùng một lượt).
  const thamSo = {
    model,
    max_tokens: kn.adaptive ? MAX_TOKENS : 16000,
    messages: [{ role: "user", content: khoi.length ? khoi : [{ type: "text", text: "(empty)" }] }],
    ...(kn.adaptive ? { thinking: { type: "adaptive", display: "summarized" } } : {}),
    ...(kn.fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
    ...(system ? { system } : {}),
    ...(ef ? { output_config: { effort: ef } } : {}),
  };
  const coNhanh = !!nhanh && MODEL_NHANH.has(model);
  if (nhanh && !coNhanh) ghiChu?.(`Chế độ nhanh: model ${model} này không có chế độ nhanh — lượt này chạy tốc độ thường.`);
  const chay = async (toc) => {
    const stream = client.beta.messages.stream({ ...thamSo, ...(toc ? { speed: "fast" } : {}) }, { signal });
    for await (const ev of stream) {
      if (ev.type !== "content_block_delta") continue;
      if (ev.delta?.type === "text_delta") bao.them(ev.delta.text);
      else if (ev.delta?.type === "thinking_delta") bao.nghi(ev.delta.thinking);
    }
    return stream.finalMessage();
  };
  let msg;
  try {
    msg = await chay(coNhanh);
  } catch (e) {
    // Chạm hạn mức tốc độ riêng của chế độ nhanh (SDK đã tự thử lại): chạy lại MỘT lần ở tốc độ thường — chỉ khi chưa
    // có chữ nào (không viết đôi câu trả lời).
    const ve = `${e?.error?.error?.message || e?.error?.message || ""} ${e?.message || ""}`;
    if (!coNhanh || e?.status !== 429 || !/fast|speed/i.test(ve) || bao.chu || signal?.aborted) throw e;
    ghiChu?.("Chế độ nhanh đang chạm giới hạn tốc độ riêng — lượt này chạy lại ở tốc độ thường.");
    msg = await chay(false);
  }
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
  const chu = noiPrompt(p) || "(empty)";
  const noiDung = p.anh?.length ? [{ type: "input_text", text: chu }, ...p.anh.map((a) => ({ type: "input_image", image_url: `data:${a.mime};base64,${a.base64}` }))] : chu;
  const tao = (coEffort, coTomTat) => {
    const reasoning = { ...(coEffort && effort ? { effort } : {}), ...(coTomTat ? { summary: "auto" } : {}) };
    return client.responses.create(
      {
        model,
        ...(p.heThong ? { instructions: p.heThong } : {}),
        input: [{ role: "user", content: noiDung }],
        ...(Object.keys(reasoning).length ? { reasoning } : {}),
        store: false,
        stream: true,
      },
      { signal },
    );
  };
  let stream;
  try {
    stream = await tao(true, true);
  } catch (e) {
    const ve = `${e?.param || ""} ${e?.message || ""}`;
    // Tóm tắt suy nghĩ cần tổ chức đã xác minh / model không có: chạy lại không xin tóm tắt (và không mức nỗ lực nếu
    // lỗi nói cả reasoning). Model không nhận mức nỗ lực đã chọn (vd. Luna không có mức cao nhất): mức mặc định.
    if (e?.status === 400 && /summar|verif/i.test(ve)) stream = await tao(true, false).catch((e2) => (effort && e2?.status === 400 && /reasoning/i.test(`${e2?.param || ""} ${e2?.message || ""}`) ? tao(false, false) : Promise.reject(e2)));
    else if (effort && e?.status === 400 && /reasoning/i.test(ve)) stream = await tao(false, true);
    else throw e;
  }
  let usage = null;
  let modelTra = model;
  let catNgang = false;
  let ghiChu = "";
  let daXong = false;
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") bao.them(ev.delta);
    else if (ev.type === "response.reasoning_summary_text.delta") bao.nghi(ev.delta);
    else if (ev.type === "response.completed") {
      usage = ev.response?.usage || null;
      modelTra = ev.response?.model || model;
      daXong = true;
    } else if (ev.type === "response.incomplete") {
      usage = ev.response?.usage || null;
      daXong = true;
      if (ev.response?.incomplete_details?.reason === "content_filter") ghiChu = "câu trả lời bị bộ lọc nội dung của OpenAI cắt";
      else catNgang = true;
    } else if (ev.type === "response.failed" || ev.type === "error") {
      const er = ev.response?.error || ev.error || ev;
      throw Object.assign(new Error(er?.message || "Lỗi API"), { code: er?.code, type: er?.type });
    }
  }
  if (!daXong && !signal?.aborted) ghiChu = "kết nối bị ngắt giữa chừng — câu trả lời có thể chưa đủ";
  return {
    model: modelTra,
    catNgang,
    ghiChu,
    suDung: { vao: usage?.input_tokens || 0, ra: usage?.output_tokens || 0, cache: usage?.input_tokens_details?.cached_tokens || 0 },
  };
}

async function goiGoogle(client, { model, effort, p, signal, bao }) {
  const stream = await client.models.generateContentStream({
    model,
    contents: [{ role: "user", parts: [{ text: noiPrompt(p) || "(empty)" }, ...(p.anh || []).map((a) => ({ inlineData: { mimeType: a.mime, data: a.base64 } }))] }],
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
  const LOC = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"];
  if (LOC.includes(lyDo) && !bao.chu) return { tuChoi: "Gemini chặn câu trả lời này vì bộ lọc an toàn.", model };
  const ghiChu = LOC.includes(lyDo) ? "câu trả lời bị bộ lọc an toàn của Gemini cắt" : !lyDo && !signal?.aborted ? "kết nối bị ngắt giữa chừng — câu trả lời có thể chưa đủ" : "";
  return {
    model,
    ghiChu,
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
  let lyDo = "";
  for await (const chunk of stream) {
    const ch = chunk.choices?.[0];
    const d = ch?.delta;
    if (d?.reasoning_content) bao.nghi(d.reasoning_content);
    if (d?.content) bao.them(d.content);
    if (ch?.finish_reason) lyDo = ch.finish_reason;
    if (chunk.usage) usage = chunk.usage;
  }
  const ghiChu =
    lyDo === "content_filter"
      ? "câu trả lời bị bộ lọc nội dung của DeepSeek cắt"
      : lyDo === "insufficient_system_resource"
        ? "máy chủ DeepSeek quá tải nên ngắt giữa chừng — thử lại sau"
        : !lyDo && !signal?.aborted
          ? "kết nối bị ngắt giữa chừng — câu trả lời có thể chưa đủ"
          : "";
  return {
    model,
    catNgang: lyDo === "length",
    ghiChu,
    suDung: { vao: usage?.prompt_tokens || 0, ra: usage?.completion_tokens || 0, cache: usage?.prompt_cache_hit_tokens || 0 },
  };
}

const GOI = { anthropic: goiAnthropic, openai: goiOpenAi, google: goiGoogle, deepseek: goiDeepSeek };

async function hoiTrucTiep({ ncc, khoa, model, effort, nhanh = false, promptApi, prompt, anh, maYeuCau, onSuKien, baseURL, tuyChinh = false, taoClientGia }) {
  if (!GOI[ncc]) return { ok: false, text: "Nhà cung cấp API không hợp lệ.", loaiLoi: "loi" };
  if (!khoa) return { ok: false, text: `Chưa có API key cho ${NCC[ncc].ten} — nhập key trong Cài đặt → Kết nối AI.`, loaiLoi: "chuyen", maLoi: "chua-co-khoa" };
  const ma = String(maYeuCau || "").replace(/[^\w-]/g, "") || `api-${Date.now()}`;
  const ac = new AbortController();
  dangChay.set(ma, ac);
  const m = modelApi(ncc, model, tuyChinh);
  const ef = effortApi(ncc, effort);
  const bao = taoBoBao(onSuKien);
  try {
    if (m.ghiChu) onSuKien?.({ loai: "ghi-chu", text: m.ghiChu });
    onSuKien?.({ loai: "thong-tin", model: `${m.model} · API`, effort: effort || "" });
    const client = taoClientGia ? taoClientGia(ncc) : taoClient(ncc, khoa, baseURL);
    const pr = chuanHoaPrompt({ promptApi, prompt, anh });
    // DeepSeek (API) chưa xem được ảnh: chỉ nhận đường dẫn ghi trong tin.
    if (ncc === "deepseek" && pr.anh.length) {
      onSuKien?.({ loai: "ghi-chu", text: "DeepSeek chưa xem được ảnh qua API — chỉ nhận đường dẫn file trong tin." });
      pr.anh = [];
    }
    const ghiChu = (text) => {
      try {
        onSuKien?.({ loai: "ghi-chu", text });
      } catch {
        // giao diện đóng: bỏ qua
      }
    };
    const kq = await GOI[ncc](client, { model: m.model, effort: ef, nhanh: !!nhanh, p: pr, signal: ac.signal, bao, ghiChu });
    const text = bao.xong();
    // Bấm Dừng giữa chừng: SDK OpenAI kết thúc luồng êm (không ném lỗi) — vẫn là "đã dừng", không phải câu trả lời.
    if (ac.signal.aborted) return { ok: false, text: "Đã dừng.", daDung: true, loaiLoi: "dung" };
    if (kq.tuChoi) return { ok: false, text: kq.tuChoi, loaiLoi: "loi", maLoi: "tu-choi", duongKetNoi: "api" };
    if (!text.trim()) return { ok: false, text: `${NCC[ncc].ten} không trả lời chữ nào.`, loaiLoi: "chuyen", maLoi: "rong", duongKetNoi: "api" };
    const ghi = [kq.catNgang ? "câu trả lời bị cắt vì quá dài" : "", kq.ghiChu || ""].filter(Boolean).join("; ");
    return {
      ok: true,
      text: ghi ? `${text}\n\n_(${ghi})_` : text,
      model: `${kq.model || m.model} · API`,
      suDung: kq.suDung,
      duongKetNoi: "api",
      phien: null,
    };
  } catch (e) {
    bao.xong();
    if (ac.signal.aborted) return { ok: false, text: "Đã dừng.", daDung: true, loaiLoi: "dung" };
    const pl = phanLoaiLoi(ncc, e, { baseURL });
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
async function kiemTraKhoa({ ncc, khoa, baseURL, tuyChinh = false, taoClientGia, fetchFn = fetchMang || fetch }) {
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
    else if (ncc === "openai") {
      const ds = await client.models.list();
      // Dịch vụ trung gian: liệt kê model máy chủ đó có — chọn "Khác… (tự gõ)" ở ô Model rồi gõ đúng tên.
      if (tuyChinh) {
        const ten = [];
        for await (const x of ds) {
          if (typeof x?.id === "string") ten.push(x.id);
          if (ten.length >= 200) break;
        }
        boTamNgung(ncc);
        const host = (() => {
          try {
            return new URL(baseURL).host;
          } catch {
            return "máy chủ tùy chỉnh";
          }
        })();
        return {
          ok: true,
          text: `Key hợp lệ với ${host}.${ten.length ? ` Máy chủ có ${ten.length} model: ${ten.slice(0, 15).join(", ")}${ten.length > 15 ? ", …" : ""} — ở ô Model chọn "Khác… (tự gõ)" rồi gõ đúng tên.` : ""}`,
          models: ten,
        };
      }
    } else if (ncc === "google") await client.models.list({ config: { pageSize: 1 } });
    boTamNgung(ncc);
    return { ok: true, text: "Key hợp lệ. (Số dư chỉ biết khi dùng — bấm Thử kết nối để hỏi thử một câu.)" };
  } catch (e) {
    const pl = phanLoaiLoi(ncc, e, { baseURL });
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
  khaNangClaude,
  MODEL_NHANH,
  datFetch,
  datTamNgung,
  layTamNgung,
  boTamNgung,
  hoiTrucTiep,
  kiemTraKhoa,
  taoClient,
  dung,
  dungTatCa,
};
