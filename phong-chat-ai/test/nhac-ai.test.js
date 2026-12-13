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

test("promptApi: cửa sổ lịch sử trượt theo bậc 20 tin — phần đầu giữ nguyên nhiều lượt (cache Claude API dùng lại được)", () => {
  const PCA = napPhongChat();
  PCA.engine = { deepseek: { chiApi: true } };
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t" });
  const dau = () => thuan(PCA.taoPromptApi(p, "deepseek")).lichSu[0];
  for (let i = 0; i < 60; i++) p.tinNhan.push({ tu: i % 2 ? "deepseek" : "nguoi", text: `tin ${i}` });
  assert.equal(thuan(PCA.taoPromptApi(p, "deepseek")).lichSu.length, 60);
  assert.equal(dau(), "[An]: tin 0");
  p.tinNhan.push({ tu: "nguoi", text: "tin 60" });
  assert.equal(dau(), "[An]: tin 20", "vượt 60 tin: bỏ một bậc 20 tin");
  const dauBac = dau();
  for (let i = 61; i < 80; i++) {
    p.tinNhan.push({ tu: "nguoi", text: `tin ${i}` });
    assert.equal(dau(), dauBac, `lượt ${i}: phần đầu không đổi`);
  }
  // Tin rất dài: vẫn trong giới hạn ký tự
  const q = PCA.chuanHoaPhong({ id: "y", ten: "t" });
  for (let i = 0; i < 30; i++) q.tinNhan.push({ tu: "nguoi", text: "x".repeat(3990) });
  const ls = thuan(PCA.taoPromptApi(q, "deepseek")).lichSu;
  assert.ok(ls.join("").length <= 90000 && ls.length >= 1);
});

test("Cửa sổ lịch sử API: bậc 20 tin cho giới hạn số tin; tin dài thì chỉ bỏ phần cần bỏ (bậc 4), luôn giữ tin cuối", () => {
  const PCA = napPhongChat();
  const cs = PCA.cuaSoLichSu;
  const tin = (n, dai) => Array.from({ length: n }, (_, i) => `${i}:`.padEnd(dai, "x"));
  assert.equal(cs(tin(10, 100)).length, 10);
  assert.equal(cs(tin(65, 100)).length, 45, "65 tin ngắn: bỏ bậc 20 → 45");
  assert.equal(cs(tin(85, 100)).length, 45, "85 tin: bỏ 40 → 45 (đầu cửa sổ đứng yên nhiều lượt)");
  for (const n of [22, 23, 24, 42, 43, 63]) {
    const ds = cs(tin(n, 4100));
    assert.ok(ds.length >= 18 && ds.join("").length <= 90000, `${n} tin dài 4,1k: giữ ${ds.length} tin (cũ: 2–4)`);
  }
  assert.deepEqual(cs(["a".repeat(100000)]), ["a".repeat(100000)], "một tin quá dài: vẫn giữ tin cuối");
  assert.deepEqual(cs([]), []);
});

test("Lời dặn: tệp đính kèm ghi đường dẫn; cách gửi ảnh / video cho người dùng; tên máy chủ MCP của agy; DeepSeek không nói dối về plugin", () => {
  const PCA = napPhongChat();
  PCA.engine = { agy: { mayTinhChiToan: true, tenMcp: { "trinh-duyet": "xtai-trinh-duyet", "man-hinh": "xtai-man-hinh" } }, deepseek: { chiApi: true, cauHinhRieng: true }, claude: {}, codex: {} };
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t", quyen: "toan", mayTinh: { trinhDuyet: true, manHinh: true } });
  p.tinNhan.push({ tu: "nguoi", text: "xem ảnh", tep: [{ duong: "C:\\Ảnh\\a b.png", loai: "anh", ten: "a b.png" }, { duong: "D:\\v.mp4", loai: "video", ten: "v.mp4" }] });
  const claude = PCA.taoPromptChat(p, "claude", "day-du");
  assert.match(claude, /\[An\]: xem ảnh\n\(Attached image: C:\\Ảnh\\a b\.png\)\n\(Attached video: D:\\v\.mp4\)/);
  assert.match(claude, /put its absolute local path in Markdown image syntax, e\.g\. !\[screenshot\]\(C:\\Users\\me\\Desktop\\shot\.png\)/);
  assert.match(claude, /Files the user attached appear as/);
  assert.match(claude, /MCP server "trinh-duyet"/);
  assert.match(PCA.taoPromptChat(p, "gemini", "day-du"), /MCP server "xtai-trinh-duyet".*\n.*MCP server "xtai-man-hinh"/);
  const ds = PCA.taoPromptChat(p, "deepseek", "day-du");
  assert.doesNotMatch(ds, /user's own installed skills, plugins/);
  assert.match(ds, /personal skills, plugins, MCP servers and connected accounts are not loaded/);
  // 👁 Chỉ đọc: cấu hình riêng vẫn không được nói là có skill của người dùng.
  const doc = PCA.chuanHoaPhong({ id: "z", ten: "t", quyen: "doc" });
  const dsDoc = PCA.taoPromptChat(doc, "deepseek", "day-du");
  assert.doesNotMatch(dsDoc, /Your installed skills are available/);
  assert.match(dsDoc, /Only the project's own config in the working folder applies to you \(read-only use\)/);
  assert.match(PCA.taoPromptChat(doc, "claude", "day-du"), /Your installed skills are available \(read-only use\)/);
  // Phòng 💬: không có lời dặn gửi file (AI không tạo được file)
  const chat = PCA.chuanHoaPhong({ id: "y", ten: "t" });
  assert.doesNotMatch(PCA.taoPromptChat(chat, "claude", "day-du"), /Markdown image syntax/);
});
