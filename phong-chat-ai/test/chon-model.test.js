// Kiểm thử renderer/chon-model.js (phần thuần): nhãn tóm tắt kiểu app chính chủ của bốn AI (mặc định, model tự gõ, dữ
// liệu cũ effort "ultracode"), và lựa chọn trên bảng → { model, effort, ultracode, nhanh } ghi vào cài đặt.
const test = require("node:test");
const assert = require("node:assert");
const cm = require("../renderer/chon-model.js");
const cli = require("../cli");

const ENG = cli.moTaEngine();
const engCua = { claude: ENG.claude, gpt: ENG.codex, gemini: ENG.agy, deepseek: ENG.deepseek };
const tt = (id, cd, o) => cm.tomTat(id, cd, engCua[id], o);
const doi = (id, cd, hanhDong) => cm.doiLuaChon(id, cd, hanhDong, engCua[id]);
const PHONG_CHAT = { quyen: "chat" };
const PHONG_DOC = { quyen: "doc" };

test("kiểu bảng theo AI: Claude / Codex / Antigravity (cả Gemini CLI) / DeepSeek", () => {
  assert.equal(cm.kieuMenu("claude"), "claude");
  assert.equal(cm.kieuMenu("gpt"), "codex");
  assert.equal(cm.kieuMenu("gemini"), "antigravity");
  assert.equal(cm.kieuMenu("deepseek"), "deepseek");
});

test("Claude: nhãn kiểu app Claude — mặc định là Opus 5.5, mức nỗ lực tiếng Việt, Ultracode và Chế độ nhanh", () => {
  assert.equal(tt("claude", {}), "Opus 5.5");
  assert.equal(tt("claude", { model: "default" }), "Opus 5.5");
  assert.equal(tt("claude", { model: "opus", effort: "xhigh", ultracode: true }), "Opus 5.5 Cao hơn · Ultracode");
  assert.equal(tt("claude", { model: "opus", effort: "xhigh", ultracode: true, nhanh: true }), "Opus 5.5 Cao hơn · Ultracode · Nhanh");
  assert.equal(tt("claude", { model: "fable", effort: "medium" }), "Fable 5.2 Trung bình");
  assert.equal(tt("claude", { model: "sonnet", effort: "low" }), "Sonnet 5.5 Thấp");
  assert.equal(tt("claude", { model: "haiku", effort: "max" }), "Haiku 5.5 Tối đa");
  assert.equal(tt("claude", { model: "claude-opus-4-8", effort: "high" }), "Opus 4.8 Cao", "model trong danh sách 'Mô hình khác'");
  assert.equal(tt("claude", { model: "claude-opus-9-preview" }), "claude-opus-9-preview", "model tự gõ giữ nguyên");
  // Phòng 💬 Chỉ trò chuyện không chạy Ultracode: nhãn không ghi.
  assert.equal(tt("claude", { effort: "high", ultracode: true }, { phong: PHONG_CHAT }), "Opus 5.5 Cao");
  assert.equal(tt("claude", { effort: "high", ultracode: true }, { phong: PHONG_DOC }), "Opus 5.5 Cao · Ultracode");
  assert.deepEqual(
    cm.phanTomTat("claude", { effort: "xhigh", ultracode: true }, ENG.claude).map((x) => x.loai),
    ["model", "muc", "them"],
    "chia phần để tô màu: model trắng · mức xám · Ultracode màu nhấn",
  );
});

test("Claude: dữ liệu cũ effort 'ultracode' hiện là Tối đa + Ultracode", () => {
  assert.deepEqual(cm.trangThaiClaude({ effort: "ultracode" }), { effort: "max", ultracode: true, nhanh: false });
  assert.deepEqual(cm.trangThaiClaude({ effort: "high", ultracode: true, nhanh: true }), { effort: "high", ultracode: true, nhanh: true });
  assert.deepEqual(cm.trangThaiClaude({}), { effort: "", ultracode: false, nhanh: false });
  assert.equal(tt("claude", { model: "opus", effort: "ultracode" }), "Opus 5.5 Tối đa · Ultracode");
  assert.equal(tt("claude", { effort: "ultracode" }, { phong: PHONG_CHAT }), "Opus 5.5 Tối đa");
});

test("Claude: model đang chọn theo dòng — trống / default / opus đều là Opus; danh sách 'Mô hình khác' bỏ 4 model chính", () => {
  for (const m of ["", "default", "opus", undefined]) assert.equal(cm.modelDangChon("claude", ENG.claude, m), "opus");
  assert.equal(cm.modelDangChon("claude", ENG.claude, "fable"), "fable");
  assert.equal(cm.modelDangChon("claude", {}, ""), "opus", "không có danh sách model (công cụ lỗi) vẫn chọn Opus");
  assert.equal(cm.tenModel("claude", {}, "sonnet"), "Sonnet 5.5", "tên dự phòng");
  assert.deepEqual(
    cm.CLAUDE_CHINH.map(([v]) => v),
    ["opus", "fable", "sonnet", "haiku"],
    "phím 1–4 theo đúng thứ tự menu Claude",
  );
  const khac = cm.dsModel(ENG.claude).filter((x) => !cm.CLAUDE_CHINH.some(([v]) => v === x.gt));
  assert.ok(khac.length >= 3);
  assert.ok(khac.every((x) => !/ — /.test(x.ten)), "tên ngắn = phần trước ' — '");
  assert.ok(khac.some((x) => x.gt === "opusplan"));
});

test("Claude: lựa chọn → { model, effort, ultracode, nhanh }; không bao giờ ghi effort 'ultracode'", () => {
  assert.deepEqual(doi("claude", {}, { loai: "model", giaTri: "fable" }), { model: "fable" });
  assert.deepEqual(doi("claude", {}, { loai: "model", giaTri: "  claude-opus-9  " }), { model: "claude-opus-9" }, "tự gõ: bỏ khoảng trắng");
  assert.deepEqual(doi("claude", {}, { loai: "effort", giaTri: "xhigh" }), { effort: "xhigh" });
  assert.deepEqual(doi("claude", {}, { loai: "ultracode", giaTri: true }), { ultracode: true });
  assert.deepEqual(doi("claude", { ultracode: true }, { loai: "ultracode", giaTri: false }), { ultracode: false });
  assert.deepEqual(doi("claude", {}, { loai: "nhanh", giaTri: true }), { nhanh: true });
  assert.deepEqual(doi("claude", {}, { loai: "effort", giaTri: "ultracode" }), { effort: "max", ultracode: true });
  assert.deepEqual(doi("claude", {}, { loai: "effort", giaTri: "ultra" }), {}, "mức của Codex không hợp lệ ở Claude");
  // Dữ liệu cũ: đổi gì cũng ghi lại theo dạng mới.
  const cu = { model: "opus", effort: "ultracode" };
  assert.deepEqual(doi("claude", cu, { loai: "model", giaTri: "sonnet" }), { effort: "max", ultracode: true, model: "sonnet" });
  assert.deepEqual(doi("claude", cu, { loai: "effort", giaTri: "high" }), { effort: "high", ultracode: true });
  assert.deepEqual(doi("claude", cu, { loai: "ultracode", giaTri: false }), { effort: "max", ultracode: false });
  assert.deepEqual(doi("claude", cu, { loai: "nhanh", giaTri: true }), { effort: "max", ultracode: true, nhanh: true });
  for (const loai of ["model", "effort", "ultracode", "nhanh"])
    assert.notEqual(doi("claude", cu, { loai, giaTri: loai === "effort" ? "ultracode" : "x" }).effort, "ultracode");
  // Ultracode / Chế độ nhanh chỉ của Claude.
  assert.deepEqual(doi("gpt", {}, { loai: "ultracode", giaTri: true }), {});
  assert.deepEqual(doi("deepseek", {}, { loai: "nhanh", giaTri: true }), {});
});

test("Codex: nhãn '6.3 Astra Ultra' / '6.2 Sol Cao' — bỏ 'GPT-', mặc định của gói là 6.2 Sol", () => {
  assert.equal(tt("gpt", {}), "6.2 Sol");
  assert.equal(tt("gpt", { effort: "high" }), "6.2 Sol Cao");
  assert.equal(tt("gpt", { model: "gpt-6.3-astra", effort: "ultra" }), "6.3 Astra Ultra");
  assert.equal(tt("gpt", { model: "gpt-6.1-terra", effort: "xhigh" }), "6.1 Terra Rất cao");
  assert.equal(tt("gpt", { model: "gpt-6-luna", effort: "low" }), "6 Luna Thấp");
  assert.equal(tt("gpt", { model: "gpt-6.2-sol", effort: "medium" }), "6.2 Sol Vừa");
  assert.equal(tt("gpt", { model: "gpt-6.2-sol", effort: "max" }), "6.2 Sol Tối đa");
  assert.equal(tt("gpt", { model: "gpt-7-preview" }), "gpt-7-preview", "model tự gõ giữ nguyên");
  assert.equal(cm.phanTomTat("gpt", { model: "gpt-6.3-astra", effort: "ultra" }, ENG.codex)[1].loai, "them", "Ultra tô màu nhấn");
  assert.equal(cm.modelDangChon("codex", ENG.codex, ""), "gpt-6.2-sol", "mặc định của gói trùng dòng 6.2 Sol");
});

test("Codex: thanh trượt / ∞ / ↻ → { model, effort }; Luna không có Ultra", () => {
  assert.deepEqual(doi("gpt", {}, { loai: "effort", giaTri: "xhigh" }), { effort: "xhigh" });
  assert.deepEqual(doi("gpt", { model: "gpt-6.3-astra" }, { loai: "effort", giaTri: "ultra" }), { effort: "ultra" });
  assert.deepEqual(doi("gpt", { model: "gpt-6-luna" }, { loai: "effort", giaTri: "ultra" }), {}, "∞ tắt với Luna");
  assert.deepEqual(doi("gpt", { model: "gpt-6.3-astra", effort: "ultra" }, { loai: "model", giaTri: "gpt-6-luna" }), { model: "gpt-6-luna", effort: "max" }, "đổi sang Luna khi đang Ultra: về Tối đa");
  assert.deepEqual(doi("gpt", { model: "gpt-6.3-astra", effort: "ultra" }, { loai: "datLai" }), { model: "", effort: "" });
  assert.deepEqual(doi("gpt", {}, { loai: "effort", giaTri: "ultracode" }), {});
  assert.ok(cm.khongCoUltra("gpt-6-luna"));
  assert.ok(!cm.khongCoUltra("gpt-6.3-astra"));
  assert.deepEqual(
    cm.EFFORT_CODEX.map(([v, t]) => `${v}:${t}`),
    ["low:Thấp", "medium:Vừa", "high:Cao", "xhigh:Rất cao", "max:Tối đa"],
    "5 nấc của thanh trượt",
  );
});

test("Antigravity: nhãn 'Gemini 4 Hydrogen High' — mức tiếng Anh như app gốc; Orchestrator không có mức; Gemini CLI", () => {
  assert.equal(tt("gemini", {}), "Gemini 4 Neon");
  assert.equal(cm.modelDangChon("antigravity", ENG.agy, ""), "gemini-4-neon");
  assert.equal(tt("gemini", { model: "gemini-4-hydrogen", effort: "high" }), "Gemini 4 Hydrogen High");
  assert.equal(tt("gemini", { model: "gemini-4-carbon", effort: "xhigh" }), "Gemini 4 Carbon XHigh");
  assert.equal(tt("gemini", { model: "claude-opus-5-5", effort: "max" }), "Claude Opus 5.5 Max");
  assert.equal(tt("gemini", { model: "gemini-pro-orchestrator", effort: "high" }), "Orchestrator");
  assert.equal(tt("gemini", { model: "gemini-4-argon", effort: "low" }), "gemini-4-argon Low", "model tự gõ giữ nguyên");
  // Gemini CLI: mặc định "auto" không trùng dòng nào → dòng mặc định riêng.
  const cliGem = ENG["gemini-cli"];
  assert.equal(cm.tomTat("gemini", {}, cliGem), "Auto");
  assert.equal(cm.modelDangChon("antigravity", cliGem, ""), "");
  assert.equal(cm.tomTat("gemini", { model: "pro", effort: "high" }, cliGem), "Pro High");
  assert.deepEqual(cm.dsEffort("antigravity", cliGem), ["", "low", "high"]);
  assert.deepEqual(cm.doiLuaChon("gemini", {}, { loai: "effort", giaTri: "max" }, cliGem), {}, "Gemini CLI không có mức Max");
  assert.deepEqual(doi("gemini", {}, { loai: "effort", giaTri: "max" }), { effort: "max" });
  assert.deepEqual(doi("gemini", {}, { loai: "model", giaTri: "gemini-4-hydrogen" }), { model: "gemini-4-hydrogen" });
});

test("DeepSeek: nhãn 'V4.1 Flash' (+ ' · Cao'); Suy nghĩ Mặc định / Cao / Tối đa → '' / high / max", () => {
  assert.equal(tt("deepseek", {}), "V4.1 Flash");
  assert.equal(tt("deepseek", { effort: "high" }), "V4.1 Flash · Cao");
  assert.equal(tt("deepseek", { model: "deepseek-v4-pro", effort: "max" }), "V4 Pro · Tối đa");
  assert.equal(tt("deepseek", { model: "deepseek-chat" }), "deepseek-chat");
  assert.equal(cm.modelDangChon("deepseek", ENG.deepseek, ""), "deepseek-flash");
  assert.deepEqual(
    cm.EFFORT_DEEPSEEK.map(([v]) => v),
    ENG.deepseek.efforts,
    "nút chia đoạn đúng các mức của công cụ",
  );
  assert.deepEqual(doi("deepseek", {}, { loai: "effort", giaTri: "high" }), { effort: "high" });
  assert.deepEqual(doi("deepseek", {}, { loai: "effort", giaTri: "" }), { effort: "" });
  assert.deepEqual(doi("deepseek", {}, { loai: "effort", giaTri: "xhigh" }), {});
  assert.deepEqual(doi("deepseek", {}, { loai: "model", giaTri: "deepseek-v4-pro" }), { model: "deepseek-v4-pro" });
});

test("tên ngắn / mô tả / model mặc định của gói lấy từ nhãn của công cụ", () => {
  assert.equal(cm.tenNgan("Opus 5.5 — khuyên dùng, giỏi code"), "Opus 5.5");
  assert.equal(cm.moTaModel("Opus 5.5 — khuyên dùng, giỏi code"), "khuyên dùng, giỏi code");
  assert.equal(cm.moTaModel("Opus lập kế hoạch + Sonnet làm"), "");
  assert.equal(cm.tenMacDinh(ENG.claude), "Opus 5.5");
  assert.equal(cm.tenMacDinh(ENG.codex), "GPT-6.2 Sol");
  assert.equal(cm.tenMacDinh(ENG.agy), "Gemini 4 Neon");
  assert.equal(cm.tenMacDinh({ models: [["", "Mặc định"]] }), "");
  assert.equal(cm.tomTat("gpt", {}, {}), "Mặc định", "không có mô tả công cụ: vẫn có nhãn");
});
