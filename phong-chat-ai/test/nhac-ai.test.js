// @nhắc AI trong phòng chat nhóm (renderer/phong-chat.js chạy trong vm, không DOM): đọc @deepseek trong tin nhắn và
// danh sách AI mà lời nhắn hệ thống bảo AI dùng để hỏi ý AI khác (chỉ AI có mặt trong phòng, không có chính nó).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const TAT_CA = ["claude", "gemini", "gpt", "deepseek"];

function napPhongChat() {
  const AI = { claude: { ten: "Claude" }, gemini: { ten: "Gemini" }, gpt: { ten: "GPT" }, deepseek: { ten: "DeepSeek" } };
  const PCA = {
    AI,
    el: () => ({}),
    maHoa: (s) => String(s ?? ""),
    maMoi: () => "m",
    gio: () => "",
    $: () => null,
    lop: {},
    engine: {},
    duLieu: { caiDat: { tenNguoiDung: "An", ai: Object.fromEntries(TAT_CA.map((id) => [id, { engine: id === "gpt" ? "codex" : id === "gemini" ? "agy" : id, batDau: true }])) } },
    // Phòng thử ghi sẵn danh sách AI có mặt (p.coMat); phòng riêng chỉ có AI của nó.
    aiTrongPhong: (p) => (p.rieng ? [p.rieng] : p.coMat || TAT_CA),
  };
  const hop = { window: { PCA, api: { nenTang: "win32" } } };
  vm.createContext(hop);
  for (const f of ["gioi-han-agent.js", "phong-chat.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "renderer", f), "utf8"), hop, { filename: f });
  return PCA;
}
const thuan = (x) => JSON.parse(JSON.stringify(x)); // bỏ khác biệt realm của vm khi so sánh

test("timNhac: @deepseek (mọi kiểu chữ hoa) gọi DeepSeek; @all gồm cả DeepSeek; bỏ chính mình và AI không có mặt", () => {
  const PCA = napPhongChat();
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t" });
  const nhac = (text, phong = p, boQua) => thuan(PCA.timNhac(text, phong, boQua));
  assert.deepEqual(nhac("@deepseek xem giúp"), ["deepseek"]);
  assert.deepEqual(nhac("Nhờ @DeepSeek và @claude, (@DEEPSEEK) nữa"), ["deepseek", "claude"]);
  assert.deepEqual(nhac("@all ơi"), TAT_CA);
  assert.deepEqual(nhac("@tatca"), TAT_CA);
  assert.deepEqual(nhac("@deepseek với @claude", p, "deepseek"), ["claude"], "AI nhắc chính nó: bỏ");
  assert.deepEqual(nhac("@chatgpt @codex"), ["gpt"], "bí danh cũ của GPT vẫn chạy");
  // Không phải lời nhắc: dính chữ phía sau, e-mail, @@.
  assert.deepEqual(nhac("@deepseeker"), []);
  assert.deepEqual(nhac("gửi ai@deepseek.com"), []);
  assert.deepEqual(nhac("@@deepseek"), []);
  // DeepSeek chưa bật / nghỉ trong phòng: lời nhắc bị bỏ.
  const baAi = PCA.chuanHoaPhong({ id: "y", ten: "t", coMat: ["claude", "gemini", "gpt"] });
  assert.deepEqual(nhac("@deepseek @gemini", baAi), ["gemini"]);
  assert.deepEqual(nhac("@all", baAi), ["claude", "gemini", "gpt"]);
});

test("Lời nhắn hệ thống: dòng 'mention it with …' chỉ liệt kê AI KHÁC có mặt trong phòng (có @deepseek khi DeepSeek có mặt)", () => {
  const PCA = napPhongChat();
  const dongNhac = (p, id) => PCA.taoPromptChat(p, id, "day-du").split("\n").find((l) => l.startsWith("- To ask another AI")) ?? null;
  const ca4 = PCA.chuanHoaPhong({ id: "a", ten: "t" });
  assert.equal(
    dongNhac(ca4, "claude"),
    "- To ask another AI for input, mention it with @gemini, @gpt or @deepseek — only when genuinely useful, never yourself. Other AIs may work in the same folder: don't undo their work without saying so.",
  );
  assert.match(dongNhac(ca4, "deepseek"), /mention it with @claude, @gemini or @gpt — /);
  assert.match(PCA.taoPromptChat(ca4, "deepseek", "day-du"), /^You are DeepSeek, an AI assistant/);
  assert.match(PCA.taoPromptChat(ca4, "claude", "day-du"), /these AIs: Claude, Gemini, GPT, DeepSeek\./);
  // Ba AI gốc (DeepSeek không có mặt): như trước, không nhắc @deepseek.
  const ba = PCA.chuanHoaPhong({ id: "b", ten: "t", coMat: ["claude", "gemini", "gpt"] });
  assert.match(dongNhac(ba, "gpt"), /mention it with @claude or @gemini — /);
  assert.doesNotMatch(PCA.taoPromptChat(ba, "claude", "day-du"), /deepseek/i);
  // Hai AI: chỉ một cái tên.
  const hai = PCA.chuanHoaPhong({ id: "c", ten: "t", coMat: ["claude", "deepseek"] });
  assert.match(dongNhac(hai, "claude"), /mention it with @deepseek — /);
  assert.match(dongNhac(hai, "deepseek"), /mention it with @claude — /);
  // Chỉ một AI trong phòng nhóm / phòng riêng: không có dòng này.
  assert.equal(dongNhac(PCA.chuanHoaPhong({ id: "d", ten: "t", coMat: ["deepseek"] }), "deepseek"), null);
  assert.equal(dongNhac(PCA.chuanHoaPhong({ id: "e", ten: "t", rieng: "deepseek" }), "deepseek"), null);
});

test("Lời nhắn Chia agent nói cách DeepSeek chia agent (công cụ Agent của Claude Code)", () => {
  const PCA = napPhongChat();
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t", quyen: "sua", chiaAgent: true });
  assert.match(PCA.taoPromptChat(p, "deepseek", "day-du"), /\(Claude: the Agent tool, or the Workflow tool for larger orchestrations; DeepSeek: the Agent tool; Codex: spawn_agent; Antigravity: subagents\)/);
});

test("promptApi (Ultraconnector): chỉ gửi ở phòng 💬 Chỉ trò chuyện khi AI dùng API key; tách lời dặn / từng tin / câu chốt", () => {
  const PCA = napPhongChat();
  PCA.engine = { deepseek: { chiApi: true }, claude: {}, codex: {}, agy: {} };
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t" });
  p.tinNhan.push({ tu: "nguoi", text: "Chào cả nhà" }, { tu: "claude", text: "Chào An" }, { tu: "gpt", text: "hỏng", loi: true }, { tu: "nguoi", text: "@deepseek nói gì đi" });
  // Claude đang dùng gói tháng: không cần promptApi.
  assert.equal(PCA.taoPromptApi(p, "claude"), null);
  PCA.duLieu.caiDat.ai.claude.ketNoi = "tu-dong";
  const pa = thuan(PCA.taoPromptApi(p, "claude"));
  assert.match(pa.heThong, /^You are Claude, an AI assistant/);
  assert.doesNotMatch(pa.heThong, /Conversation so far/);
  assert.deepEqual(pa.lichSu, ["[An]: Chào cả nhà", "[Claude]: Chào An", "[An]: @deepseek nói gì đi"], "bỏ tin lỗi, mỗi tin một khối");
  assert.equal(pa.cuoi, "Now write Claude's next message.");
  // DeepSeek luôn là API.
  assert.equal(thuan(PCA.taoPromptApi(p, "deepseek")).cuoi, "Now write DeepSeek's next message.");
  // Phòng có công cụ: chạy app CLI bằng key (có phiên) — không dùng promptApi.
  p.quyen = "sua";
  assert.equal(PCA.taoPromptApi(p, "deepseek"), null);
});
