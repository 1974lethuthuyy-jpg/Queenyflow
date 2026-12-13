// Kiểm thử "số agent con chạy song song" của phòng (ngăn ⚙ Tác vụ nền): đọc số người dùng gõ, câu nhắc cho AI, và
// cờ / env / file cài đặt mà từng CLI giả nhận được (Claude Code, Codex, Gemini CLI, Antigravity). Không gọi AI thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const cli = require("../cli");
const gioiHan = require("../renderer/gioi-han-agent");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-gh-"));
const node = JSON.stringify(process.execPath);
const cho = (ms) => new Promise((r) => setTimeout(r, ms));

function taoGia(ten, code) {
  const f = path.join(tam, `${ten}.js`);
  fs.writeFileSync(f, code);
  return `${node} ${JSON.stringify(f)}`;
}

const hoi = (engine, lenh, phong, them = {}) =>
  cli.hoi({
    id: them.id || "claude",
    cauHinh: { engine, lenh, model: "", effort: them.effort || "", ...(them.ultracode ? { ultracode: true } : {}), thamSoThem: [] },
    phong: { id: "p-gh", mayTinh: {}, thuMucThem: [], agentDaDat: true, ...phong },
    prompt: "x",
    thuMucApp: tam,
    maYeuCau: them.ma,
    onSuKien: () => {},
  });

// Có cặp "-c <giaTri>" trong argv.
const coC = (args, giaTri) => args.some((x, i) => x === giaTri && args[i - 1] === "-c");
const NUT_SO_AGENT = /agents\.max_threads|max_concurrent_threads_per_session/;

// ---------------------------------------------------------------- đọc số người dùng gõ
test("Đọc số agent: số nguyên dương bất kỳ, không có trần; trống/0/âm/chữ → không hợp lệ", () => {
  const dung = [
    ["4", 4],
    [" 12 ", 12],
    ["+5", 5],
    ["16", 16],
    ["17", 17],
    ["500", 500],
    ["2.5", 2],
    ["2,5", 2],
    ["1.000", 1000],
    ["1,000", 1000],
    ["10 000", 10000],
    ["1.000.000", 1000000],
    ["1e3", 1000],
    [7, 7],
    [2.9, 2],
    ["99999999999999999999999", Number.MAX_SAFE_INTEGER],
    ["1e400", Number.MAX_SAFE_INTEGER],
    [Infinity, Number.MAX_SAFE_INTEGER],
  ];
  for (const [vao, ra] of dung) assert.equal(gioiHan.docSoAgent(vao), ra, JSON.stringify(vao));
  for (const vao of ["", "   ", "0", "0.5", ".5", "-3", "-0", "abc", "12abc", "4 agent", "Infinity", "1.5.3", 0, -1, -Infinity, NaN, null, undefined, true, {}, []]) {
    assert.equal(gioiHan.docSoAgent(vao), null, String(vao));
  }
  // Số rất lớn vẫn ghi ra được bằng dãy chữ số (công cụ không nhận dạng "1e+21").
  assert.match(String(gioiHan.docSoAgent("1e400")), /^\d+$/);
});

test("Cài đặt của phòng: số, Không giới hạn, hoặc chưa đặt (null)", () => {
  assert.deepEqual(gioiHan.gioiHanPhong({ soAgentToiDa: 16 }), { khongGioiHan: false, so: 16 });
  assert.deepEqual(gioiHan.gioiHanPhong({ soAgentToiDa: "300" }), { khongGioiHan: false, so: 300 });
  assert.deepEqual(gioiHan.gioiHanPhong({ soAgentToiDa: 3, agentKhongGioiHan: true }), { khongGioiHan: true, so: null });
  assert.equal(gioiHan.gioiHanPhong({ agentKhongGioiHan: "true" }), null, "chỉ true thật mới là Không giới hạn");
  for (const p of [{}, { soAgentToiDa: 0 }, { soAgentToiDa: "abc" }, null, undefined, "x"]) assert.equal(gioiHan.gioiHanPhong(p), null);
});

test("Câu nhắc: 'Run at most N sub-agents at once' hoặc không có trần khi Không giới hạn", () => {
  assert.equal(gioiHan.cauNhacAgent({ khongGioiHan: false, so: 40 }), "Run at most 40 sub-agents at once and don't start swarm modes.");
  assert.equal(gioiHan.cauNhacAgent({ khongGioiHan: false, so: 1 }), "Run at most 1 sub-agent at once and don't start swarm modes.");
  assert.equal(gioiHan.cauNhacAgent(null), "Run at most 4 sub-agents at once and don't start swarm modes.", "chưa đặt → 4");
  const voHan = gioiHan.cauNhacAgent({ khongGioiHan: true, so: null });
  assert.match(voHan, /no fixed cap/);
  assert.match(voHan, /use as many parallel sub-agents as the task genuinely benefits from/);
  assert.match(voHan, /don't start swarm modes\.$/);
  assert.doesNotMatch(voHan, /at most/);
});

test("Dòng giới hạn cứng trong ngăn Tác vụ nền theo AI trong phòng", () => {
  const ca = gioiHan.ghiChuGioiHanCung(["claude", "agy", "codex"]);
  assert.match(ca, /^Giới hạn cứng của công cụ: /);
  assert.match(ca, /Claude tối đa 256 agent cùng lúc trong một workflow, 1000 agent mỗi workflow/);
  assert.match(ca, /Gemini không có nút giới hạn/);
  assert.equal(ca.split("\n").length, 1, "một dòng");
  assert.match(gioiHan.ghiChuGioiHanCung(["gemini-cli"]), /Gemini/);
  assert.doesNotMatch(gioiHan.ghiChuGioiHanCung(["claude"]), /Gemini/);
  assert.equal(gioiHan.ghiChuGioiHanCung(["codex"]), "", "Codex không có trần cứng");
  assert.equal(gioiHan.ghiChuGioiHanCung([]), "");
});

test("Dòng giới hạn cứng: DeepSeek chạy bằng Claude Code nên cùng trần với Claude", () => {
  assert.equal(gioiHan.ghiChuGioiHanCung(["deepseek"]), "Giới hạn cứng của công cụ: DeepSeek (Claude Code) tối đa 256 agent cùng lúc trong một workflow, 1000 agent mỗi workflow.");
  const ca = gioiHan.ghiChuGioiHanCung(["claude", "agy", "codex", "deepseek"]);
  assert.match(ca, /^Giới hạn cứng của công cụ: Claude và DeepSeek \(Claude Code\) tối đa 256 agent cùng lúc trong một workflow, 1000 agent mỗi workflow; Gemini không có nút giới hạn/);
  assert.equal(ca.match(/256/g).length, 1, "không lặp lại dòng của Claude Code");
});

// ---------------------------------------------------------------- giao diện (phong-chat.js chạy trong vm, không DOM)
function napPhongChat() {
  const AI = { claude: { ten: "Claude" }, gemini: { ten: "Gemini" }, gpt: { ten: "GPT" } };
  const PCA = {
    AI,
    el: () => ({}),
    maHoa: (s) => String(s ?? ""),
    maMoi: () => "m",
    gio: () => "",
    $: () => null,
    lop: {},
    engine: {},
    duLieu: { caiDat: { tenNguoiDung: "An", ai: { claude: { engine: "claude", effort: "", batDau: true }, gemini: { engine: "agy", batDau: true }, gpt: { engine: "codex", batDau: true } } } },
    aiTrongPhong: () => ["claude", "gemini", "gpt"],
  };
  const hop = { window: { PCA, api: { nenTang: "win32" } } };
  vm.createContext(hop);
  for (const f of ["gioi-han-agent.js", "phong-chat.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "renderer", f), "utf8"), hop, { filename: f });
  return PCA;
}

test("Phòng cũ vẫn chạy: soAgentToiDa giữ số (mặc định 4, hỏng → 4), thêm agentKhongGioiHan = false", () => {
  const PCA = napPhongChat();
  const chuan = (p) => PCA.chuanHoaPhong({ id: "x", ...p });
  assert.equal(chuan({}).soAgentToiDa, 4);
  assert.equal(chuan({}).agentKhongGioiHan, false);
  for (const so of [1, 2, 16, 17, 500, 123456]) assert.equal(chuan({ soAgentToiDa: so }).soAgentToiDa, so);
  for (const hong of [0, -2, "abc", null, 2.5]) assert.equal(chuan({ soAgentToiDa: hong }).soAgentToiDa, hong === 2.5 ? 2 : 4, String(hong));
  assert.equal(chuan({ agentKhongGioiHan: true }).agentKhongGioiHan, true);
  assert.equal(chuan({ agentKhongGioiHan: "true" }).agentKhongGioiHan, false);
  // agentDaDat: phòng mới / còn số mặc định = chưa tự đặt; phòng cũ đã đổi số hoặc Không giới hạn = đã tự đặt.
  assert.equal(chuan({}).agentDaDat, false);
  assert.equal(chuan({ soAgentToiDa: 4 }).agentDaDat, false);
  assert.equal(chuan({ soAgentToiDa: 12 }).agentDaDat, true);
  assert.equal(chuan({ agentKhongGioiHan: true }).agentDaDat, true);
  assert.equal(chuan({ soAgentToiDa: 4, agentDaDat: true }).agentDaDat, true);
  assert.equal(chuan({ agentDaDat: "true" }).agentDaDat, false);
  // Không còn trần 16 ở ô nhập.
  const ma = fs.readFileSync(path.join(__dirname, "..", "renderer", "phong-chat.js"), "utf8");
  assert.doesNotMatch(ma, /max="16"|Math\.min\(16/);
});

test("Lời nhắn của phòng Chia agent: số N, hoặc không có trần khi Không giới hạn; phần còn lại giữ nguyên", () => {
  const PCA = napPhongChat();
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t", quyen: "sua", chiaAgent: true, soAgentToiDa: 40 });
  const loi = () => PCA.taoPromptChat(p, "claude", "day-du");
  assert.match(loi(), /The user has explicitly opted in to multi-agent work in this room: when a task has independent parts, split them across parallel sub-agents/);
  assert.match(loi(), /double-check their results before answering\. Run at most 40 sub-agents at once and don't start swarm modes\. Small or sequential tasks: just do them yourself\./);
  p.soAgentToiDa = 2000;
  assert.match(loi(), /Run at most 2000 sub-agents at once/);
  p.agentKhongGioiHan = true;
  assert.match(loi(), /before answering\. There is no fixed cap on how many sub-agents run at once: use as many parallel sub-agents as the task genuinely benefits from, and don't start swarm modes\. Small or sequential tasks: just do them yourself\./);
  assert.doesNotMatch(loi(), /Run at most/);
  p.chiaAgent = false;
  assert.doesNotMatch(loi(), /sub-agents/, "Chia agent tắt: không có câu này");
  p.chiaAgent = true;
  p.quyen = "chat";
  assert.doesNotMatch(loi(), /sub-agents/, "Chỉ trò chuyện: không có câu này");
});

test("Phiên nối tiếp: lời nhắn nhắc lại số agent hiện tại (vừa đổi trong Tác vụ nền)", () => {
  const PCA = napPhongChat();
  const p = PCA.chuanHoaPhong({ id: "x", ten: "t", quyen: "doc", chiaAgent: true, soAgentToiDa: 4 });
  p.tinNhan.push({ id: "1", tu: "nguoi", text: "chia việc ra", luc: 1 });
  const tiep = () => PCA.taoPromptChat(p, "claude", "tiep", 0);
  p.soAgentToiDa = 64;
  assert.match(tiep(), /\(Room settings now — .*Multi-agent work stays allowed: Run at most 64 sub-agents at once and don't start swarm modes\.\)/);
  p.agentKhongGioiHan = true;
  assert.match(tiep(), /Multi-agent work stays allowed: There is no fixed cap/);
  p.chiaAgent = false;
  assert.doesNotMatch(tiep(), /sub-agent/, "Chia agent tắt: giữ như cũ");
  p.chiaAgent = true;
  p.quyen = "chat";
  assert.doesNotMatch(tiep(), /sub-agent/);
});

// ---------------------------------------------------------------- Claude Code
// Claude giả: đọc file --settings, trả lại { args, caiDat, file } trong câu trả lời.
const claudeGia = taoGia(
  "claude-gh",
  String.raw`const fs = require("fs");
const a = process.argv.slice(2);
const i = a.indexOf("--settings");
const caiDat = i >= 0 ? JSON.parse(fs.readFileSync(a[i + 1], "utf8")) : null;
let b = "";
let daTra = false;
process.stdin.on("data", (d) => {
  b += d;
  if (daTra || !b.includes("\n")) return;
  daTra = true;
  const kq = JSON.stringify({ args: a, caiDat, file: i >= 0 ? a[i + 1] : null });
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, session_id: "s", result: kq }) + "\n");
});
process.stdin.on("end", () => process.exit(0));`,
);
const hoiClaude = async (phong, them) => JSON.parse((await hoi("claude", claudeGia, phong, them)).text);
const COT_HOP_LE = ["unrestricted", "small", "medium", "large"];

test("Claude: Chia agent + số N → khối env của file --settings (dãy chữ số), workflow kẹp ở 256, file xóa sau lượt", async () => {
  for (const [so, workflow, co] of [
    [3, "3", undefined],
    [8, "8", "medium"],
    [20, "20", "large"],
    [256, "256", "unrestricted"],
    [300, "256", "unrestricted"],
  ]) {
    const { args, caiDat, file } = await hoiClaude({ quyen: "doc", chiaAgent: true, soAgentToiDa: so });
    assert.deepEqual(caiDat.env, { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: String(so), CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS: workflow }, `N=${so}`);
    assert.equal(caiDat.workflowSizeGuideline, co, `N=${so}`);
    assert.ok(!("ultracode" in caiDat), "không chọn Ultracode thì không đụng tới nó");
    assert.ok(path.isAbsolute(file) && file.endsWith(".json"), "cài đặt đi qua FILE, không phải JSON trong dòng lệnh");
    assert.ok(args.includes("Agent") && args.includes("Workflow"), "Chia agent: Agent + Workflow được phép");
    await cho(100);
    assert.equal(fs.existsSync(file), false, "file cài đặt tạm phải được dọn");
  }
});

test("Claude: Không giới hạn và số cực lớn — chỉ giá trị công cụ nhận (chữ số, workflow ≤ 256, đúng 1 trong 4 cỡ)", async () => {
  const voHan = await hoiClaude({ quyen: "sua", chiaAgent: true, soAgentToiDa: 4, agentKhongGioiHan: true });
  assert.deepEqual(voHan.caiDat, {
    env: { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: "1000000", CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS: "256" },
    workflowSizeGuideline: "unrestricted",
  });
  const lon = await hoiClaude({ quyen: "toan", chiaAgent: true, soAgentToiDa: "99999999999999999999" });
  assert.equal(lon.caiDat.env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS, "9007199254740991");
  assert.equal(lon.caiDat.env.CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS, "256");
  // Mọi N: env là dãy chữ số ≥ 1 (Claude Code bỏ qua "0", "1e6", "1,000"…), workflow 1..256, cỡ workflow hợp lệ hoặc
  // không đặt (sai một giá trị là Claude Code bỏ CẢ file cài đặt).
  const ds = [...Array.from({ length: 300 }, (_, i) => i + 1), 1000, 123456789, Number.MAX_SAFE_INTEGER].map((so) => ({ khongGioiHan: false, so }));
  for (const gh of [...ds, { khongGioiHan: true, so: null }]) {
    const env = cli.envGioiHanClaude(gh);
    assert.match(env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS, /^[1-9]\d*$/);
    assert.match(env.CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS, /^[1-9]\d*$/);
    const wf = Number(env.CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS);
    assert.ok(wf >= 1 && wf <= 256, String(gh.so));
    const co = cli.coWorkflowClaude(gh);
    assert.ok(co === null || COT_HOP_LE.includes(co), String(co));
    if (!gh.khongGioiHan && gh.so < 5) assert.equal(co, null, "không bao giờ hạ cỡ mặc định của Claude Code");
  }
});

test("Claude Ultracode (Chia agent tắt): một file --settings chứa cả Ultracode lẫn số agent", async () => {
  const { caiDat } = await hoiClaude({ quyen: "sua", chiaAgent: false, soAgentToiDa: 12 }, { effort: "high", ultracode: true });
  assert.deepEqual(caiDat, {
    ultracode: true,
    enableWorkflows: true,
    env: { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: "12", CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS: "12" },
    workflowSizeGuideline: "large",
  });
});

test("Claude: Chỉ trò chuyện không bao giờ nhận số agent; Chia agent tắt hoặc phòng chưa đặt → giữ mặc định", async () => {
  // "Chia agent" + Không giới hạn còn sót từ lúc phòng ở mức cao hơn.
  const chat = await hoiClaude({ quyen: "chat", chiaAgent: true, agentKhongGioiHan: true });
  assert.equal(chat.caiDat, null, "không có file --settings");
  assert.deepEqual(chat.args.slice(chat.args.indexOf("--tools"), chat.args.indexOf("--tools") + 2), ["--tools", ""]);
  assert.ok(!chat.args.includes("Agent") && !chat.args.includes("Workflow"));
  const chatUc = await hoiClaude({ quyen: "chat", chiaAgent: true, soAgentToiDa: 50 }, { effort: "max", ultracode: true });
  assert.deepEqual(chatUc.caiDat, { ultracode: false });
  // Dữ liệu cũ (effort "ultracode") cũng vậy.
  assert.deepEqual((await hoiClaude({ quyen: "chat", chiaAgent: true, soAgentToiDa: 50 }, { effort: "ultracode" })).caiDat, { ultracode: false });
  // Mức cao hơn, Chia agent tắt: Claude giữ công cụ Agent như trước, không có trần riêng của app.
  const tat = await hoiClaude({ quyen: "sua", chiaAgent: false, soAgentToiDa: 8 }, { effort: "high" });
  assert.equal(tat.caiDat, null);
  assert.ok(tat.args.includes("Agent") && !tat.args.includes("Workflow"));
  const chuaDat = await hoiClaude({ quyen: "doc", chiaAgent: true });
  assert.equal(chuaDat.caiDat, null, "phòng chưa đặt số → để mặc định của Claude Code");
});

// ---------------------------------------------------------------- Codex CLI
// Codex giả: cấu hình (bản, treo) đọc từ file .json cạnh nó; mỗi lần "--version" ghi "v", mỗi lượt ghi "r" vào nhật ký.
const MA_CODEX = String.raw`const fs = require("fs");
const cfg = JSON.parse(fs.readFileSync(__filename.replace(/\.js$/, ".json"), "utf8"));
const a = process.argv.slice(2);
const out = (x) => process.stdout.write(JSON.stringify(x) + "\n");
if (a.includes("--version")) {
  fs.appendFileSync(cfg.nhatKy, "v\n");
  if (cfg.treo) setTimeout(() => process.exit(0), 1500);
  else if (cfg.ban) process.stdout.write("codex-cli " + cfg.ban + "\n");
  else out({ type: "thread.started", thread_id: "x" });
} else {
  fs.appendFileSync(cfg.nhatKy, "r\n");
  let s = "";
  process.stdin.on("data", (d) => (s += d));
  process.stdin.on("end", () => {
    out({ type: "thread.started", thread_id: "t" });
    out({ type: "item.completed", item: { id: "i", type: "agent_message", text: JSON.stringify(a) } });
    out({ type: "turn.completed" });
  });
}`;

function taoCodex(ten, cfg = {}) {
  const f = path.join(tam, `${ten}.js`);
  const nhatKy = path.join(tam, `${ten}.log`);
  fs.writeFileSync(f, MA_CODEX);
  fs.writeFileSync(f.replace(/\.js$/, ".json"), JSON.stringify({ ban: "0.172.0", ...cfg, nhatKy }));
  const dem = (k) => (fs.existsSync(nhatKy) ? fs.readFileSync(nhatKy, "utf8").split("\n").filter((x) => x === k).length : 0);
  return { lenh: `${node} ${JSON.stringify(f)}`, soLanHoiBan: () => dem("v"), soLuot: () => dem("r") };
}

const hoiCodex = async (c, phong, them = {}) => {
  const kq = await hoi("codex", c.lenh, phong, { id: "gpt", ...them });
  assert.equal(kq.ok, true, kq.text);
  return { args: JSON.parse(kq.text), kq };
};

test("Codex ≥ 0.145, Chỉ trò chuyện: -c agents.enabled=false (tắt cả bộ agent V2 của GPT-6.x), không có số agent", async () => {
  const c = taoCodex("codex-moi");
  // Chia agent + Không giới hạn còn sót từ lúc phòng ở mức cao hơn.
  const { args, kq } = await hoiCodex(c, { quyen: "chat", chiaAgent: true, agentKhongGioiHan: true });
  assert.ok(coC(args, "agents.enabled=false"));
  assert.ok(coC(args, "features.multi_agent=false"));
  assert.ok(args.includes("--ignore-user-config"));
  assert.ok(!args.some((x) => NUT_SO_AGENT.test(x)), "Chỉ trò chuyện không nhận số agent");
  assert.ok(!coC(args, "features.multi_agent=true"));
  assert.equal(kq.thongBao, undefined);
});

test("Codex: Chia agent + số N → agents.max_threads=N và features.multi_agent_v2…=N+1; Không giới hạn → 1000/1001", async () => {
  const c = taoCodex("codex-so");
  const { args } = await hoiCodex(c, { quyen: "sua", chiaAgent: true, soAgentToiDa: 7 });
  assert.ok(coC(args, "agents.max_threads=7"));
  assert.ok(coC(args, "features.multi_agent_v2.max_concurrent_threads_per_session=8"), "V2 tính cả agent gốc");
  assert.ok(coC(args, "features.multi_agent=true"));
  assert.ok(!coC(args, "agents.enabled=false"));
  const voHan = (await hoiCodex(c, { quyen: "doc", chiaAgent: true, soAgentToiDa: 7, agentKhongGioiHan: true })).args;
  assert.ok(coC(voHan, "agents.max_threads=1000"));
  assert.ok(coC(voHan, "features.multi_agent_v2.max_concurrent_threads_per_session=1001"));
  const lon = (await hoiCodex(c, { quyen: "toan", chiaAgent: true, soAgentToiDa: "1e400" })).args;
  assert.ok(coC(lon, "agents.max_threads=9007199254740991"), "số nguyên TOML, không phải 1e+21");
  assert.ok(coC(lon, "features.multi_agent_v2.max_concurrent_threads_per_session=9007199254740992"));
  for (const so of [1, 16, 17, 64, 5000]) {
    assert.deepEqual(cli.thamSoGioiHanCodex({ khongGioiHan: false, so }), ["-c", `agents.max_threads=${so}`, "-c", `features.multi_agent_v2.max_concurrent_threads_per_session=${so + 1}`]);
  }
});

test("Codex: Chia agent tắt ở mức cao hơn hoặc phòng chưa đặt số → giữ mặc định (không cờ mới, không hỏi --version)", async () => {
  const c = taoCodex("codex-mac-dinh");
  const tat = (await hoiCodex(c, { quyen: "sua", chiaAgent: false, soAgentToiDa: 7 })).args;
  assert.ok(!tat.some((x) => /^agents\.|multi_agent/.test(x)), JSON.stringify(tat));
  const chuaDat = (await hoiCodex(c, { quyen: "sua", chiaAgent: true })).args;
  assert.ok(coC(chuaDat, "features.multi_agent=true"));
  assert.ok(!chuaDat.some((x) => NUT_SO_AGENT.test(x)));
  assert.equal(c.soLanHoiBan(), 0, "không cần biết phiên bản");
});

test("Codex bản cũ (≤ 0.144): không truyền khóa mới (bản cũ sẽ lỗi cấu hình) và báo cần cập nhật", async () => {
  const c = taoCodex("codex-cu", { ban: "0.144.0" });
  const chat = await hoiCodex(c, { quyen: "chat" });
  assert.ok(!chat.args.some((x) => /^agents\./.test(x)), "agents.enabled làm Codex ≤ 0.144 không chạy được");
  assert.ok(coC(chat.args, "features.multi_agent=false"), "vẫn giữ các cờ cũ");
  assert.match(chat.kq.thongBao, /^⚠️ Codex CLI trên máy là bản cũ \(0\.144\.0\)/);
  assert.match(chat.kq.thongBao, /Chỉ trò chuyện/);
  assert.match(chat.kq.thongBao, /0\.145/);
  const chia = await hoiCodex(c, { quyen: "sua", chiaAgent: true, soAgentToiDa: 7 });
  assert.ok(!chia.args.some((x) => NUT_SO_AGENT.test(x)));
  assert.ok(coC(chia.args, "features.multi_agent=true"));
  assert.match(chia.kq.thongBao, /chưa nhận số agent chạy song song/);
  // Đúng mốc 0.145.0 thì dùng được.
  const moc = taoCodex("codex-moc", { ban: "0.145.0" });
  assert.ok(coC((await hoiCodex(moc, { quyen: "chat" })).args, "agents.enabled=false"));
  assert.equal(cli.duPhienBan([0, 144, 9], [0, 145, 0]), false);
  assert.equal(cli.duPhienBan([1, 0, 0], [0, 145, 0]), true);
  assert.equal(cli.duPhienBan(null, [0, 145, 0]), false);
  assert.deepEqual(cli.soPhienBan("codex-cli 0.172.0\r\n"), [0, 172, 0]);
  assert.equal(cli.soPhienBan('{"type":"thread.started"}'), null);
});

test("Codex chưa rõ bản (--version không trả số): an toàn — không cờ mới, không báo", async () => {
  const c = taoCodex("codex-la", { ban: null });
  const { args, kq } = await hoiCodex(c, { quyen: "chat" });
  assert.ok(!args.some((x) => /^agents\./.test(x)));
  assert.equal(kq.thongBao, undefined);
});

test("Codex: đọc --version một lần (lưu đệm, dùng chung khi chạy song song); Thử kết nối cũng ghi vào bộ đệm", async () => {
  const c = taoCodex("codex-dem");
  const [a, b] = await Promise.all([hoiCodex(c, { quyen: "chat" }), hoiCodex(c, { quyen: "chat" })]);
  await hoiCodex(c, { quyen: "sua", chiaAgent: true, soAgentToiDa: 3 });
  assert.ok(coC(a.args, "agents.enabled=false") && coC(b.args, "agents.enabled=false"));
  assert.equal(c.soLanHoiBan(), 1);
  const c2 = taoCodex("codex-thu-ket-noi", { ban: "0.150.0" });
  const kt = await cli.kiemTra({ engine: "codex", lenh: c2.lenh });
  assert.equal(kt.daCai, true);
  assert.equal(kt.phienBan, "codex-cli 0.150.0");
  assert.ok(coC((await hoiCodex(c2, { quyen: "chat" })).args, "agents.enabled=false"));
  assert.equal(c2.soLanHoiBan(), 1, "lượt chat dùng phiên bản Thử kết nối vừa đọc");
});

test("Codex: bấm Dừng trong lúc app đang đọc phiên bản → dừng ngay, không chạy lượt nào", async () => {
  const c = taoCodex("codex-treo", { treo: true });
  const t0 = Date.now();
  const p = hoi("codex", c.lenh, { quyen: "chat" }, { id: "gpt", ma: "gh-dung" });
  setTimeout(() => cli.dung("gh-dung"), 200);
  const kq = await p;
  assert.equal(kq.daDung, true);
  assert.ok(Date.now() - t0 < 1000, "không chờ đọc xong phiên bản");
  await cho(1800);
  assert.equal(c.soLuot(), 0, "lượt đã dừng thì không được chạy sau khi đọc xong phiên bản");
});

// ---------------------------------------------------------------- Gemini CLI & Antigravity
const geminiGia = taoGia(
  "gemini-gh",
  String.raw`const fs = require("fs");
const a = process.argv.slice(2);
let s = "";
process.stdin.on("data", (d) => (s += d));
process.stdin.on("end", () => {
  const f = process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH;
  const caiDat = f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  const out = (x) => process.stdout.write(JSON.stringify(x) + "\n");
  out({ type: "init", session_id: "g", model: "auto" });
  out({ type: "message", role: "assistant", content: JSON.stringify({ args: a, caiDat }), delta: true });
  out({ type: "result", status: "success", stats: {} });
});`,
);
const hoiGemini = async (phong) => JSON.parse((await hoi("gemini-cli", geminiGia, phong, { id: "gemini" })).text);

test("Gemini CLI: Chỉ trò chuyện tắt hẳn agent con (experimental.enableAgents=false); mức khác giữ mặc định, không có nút số", async () => {
  const chat = await hoiGemini({ quyen: "chat", chiaAgent: true, agentKhongGioiHan: true });
  assert.deepEqual(chat.caiDat.experimental, { enableAgents: false });
  assert.deepEqual(chat.caiDat.tools, { core: [] });
  const chia = await hoiGemini({ quyen: "sua", chiaAgent: true, soAgentToiDa: 7 });
  assert.ok(!chia.caiDat?.experimental, "Gemini CLI không có nút giới hạn: giữ mặc định");
  assert.ok(!JSON.stringify(chia).includes("\"7\""));
  const tat = await hoiGemini({ quyen: "doc", chiaAgent: false });
  assert.ok(!tat.caiDat?.experimental);
});

test("Antigravity: không có nút giới hạn — số agent không làm đổi dòng lệnh", async () => {
  const agy = taoGia(
    "agy-gh",
    String.raw`const a = process.argv.slice(2);
process.stdout.write(JSON.stringify({ type: "result", conversation_id: "c", status: "SUCCESS", response: JSON.stringify(a) }) + "\n");`,
  );
  const lay = async (phong) => JSON.parse((await hoi("agy", agy, phong, { id: "gemini" })).text);
  const goc = await lay({ quyen: "sua", chiaAgent: true });
  assert.deepEqual(await lay({ quyen: "sua", chiaAgent: true, soAgentToiDa: 7 }), goc);
  assert.deepEqual(await lay({ quyen: "sua", chiaAgent: true, agentKhongGioiHan: true }), goc);
});

// ---------------------------------------------------------------- chưa tự đặt số → giữ giới hạn sẵn có của công cụ
test("Phòng chưa tự đặt số agent (agentDaDat false): không ép giới hạn xuống Claude Code / Codex, ranh giới Chỉ trò chuyện vẫn giữ", async () => {
  assert.equal(gioiHan.gioiHanCongCu({ soAgentToiDa: 4 }), null);
  assert.equal(gioiHan.gioiHanCongCu({ soAgentToiDa: 40, agentDaDat: false }), null);
  assert.deepEqual(gioiHan.gioiHanCongCu({ soAgentToiDa: 40, agentDaDat: true }), { khongGioiHan: false, so: 40 });
  assert.deepEqual(gioiHan.gioiHanCongCu({ agentKhongGioiHan: true, agentDaDat: true }), { khongGioiHan: true, so: null });

  // Claude: Chia agent bật, chưa đặt số → không có file --settings (không Ultracode) hay khối env giới hạn.
  const cl = await hoiClaude({ quyen: "doc", chiaAgent: true, soAgentToiDa: 4, agentDaDat: false });
  assert.ok(!cl.args.includes("--settings"), "chưa đặt số thì không cần file --settings");
  const clUc = await hoiClaude({ quyen: "doc", chiaAgent: false, soAgentToiDa: 4, agentDaDat: false }, { effort: "low", ultracode: true });
  assert.equal(clUc.caiDat.ultracode, true);
  assert.equal(clUc.caiDat.env, undefined, "Ultracode, chưa đặt số: không có env giới hạn");
  assert.equal(clUc.caiDat.workflowSizeGuideline, undefined);

  // Codex: không có nút số agent; Chỉ trò chuyện vẫn tắt hẳn agent con.
  const c = taoCodex("codex-chua-dat");
  const chia = (await hoiCodex(c, { quyen: "sua", chiaAgent: true, soAgentToiDa: 4, agentDaDat: false })).args;
  assert.ok(!chia.some((x) => NUT_SO_AGENT.test(x)), "chưa đặt số thì không truyền agents.max_threads");
  const chat = (await hoiCodex(c, { quyen: "chat", chiaAgent: true, agentDaDat: false })).args;
  assert.ok(coC(chat, "agents.enabled=false"), "Chỉ trò chuyện vẫn tắt agent con của Codex dù chưa đặt số");
});
