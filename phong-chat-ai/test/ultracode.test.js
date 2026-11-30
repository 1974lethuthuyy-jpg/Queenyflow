// Kiểm thử Ultracode của Claude Code bằng một "Claude Code giả" (script node): đọc --settings, trả lời get_settings,
// mô phỏng workflow chạy nền (kết quả tạm → workflow xong → lượt tiếp theo → kết quả cuối). Không gọi AI thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-uc-"));
const node = JSON.stringify(process.execPath);

// Kịch bản lấy từ câu hỏi (lượt chat) hoặc biến UC_GIA (khi chỉ hỏi cài đặt):
//   "workflow"      → gọi Workflow chạy nền, kết quả tạm, rồi lượt tiếp theo với kết quả cuối
//   "tat-workflow"  → dynamic workflows tắt: system/init không có Workflow, ultracodeAvailable = false
//   "model-cu"      → model không hỗ trợ: có Workflow nhưng ultracodeAvailable = false
//   "ban-cu"        → Claude Code cũ: get_settings báo lỗi
//   "bash-nen"      → lệnh shell chạy nền không bao giờ xong và CLI không tự thoát
const MA_GIA = String.raw`const fs = require("fs");
const a = process.argv.slice(2);
const lay = (co) => (a.includes(co) ? a[a.indexOf(co) + 1] : undefined);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
let caiDat = null;
if (lay("--settings")) caiDat = JSON.parse(fs.readFileSync(lay("--settings"), "utf8"));
const sid = lay("--resume") || lay("--session-id") || "none";
let cauHoi = null;
const kichBan = () => String(cauHoi ?? process.env.UC_GIA ?? "");
const model = () => (kichBan().includes("model-cu") ? "claude-sonnet-4-5" : "claude-opus-5-5");
const congCu = () => {
  const t = lay("--tools");
  let ds = t === undefined ? ["Bash", "Read", "Edit", "Agent", "Skill", "Workflow"] : t ? t.split(",") : [];
  if (kichBan().includes("tat-workflow")) ds = ds.filter((x) => x !== "Workflow");
  return ds;
};
const daNhan = [];
const thongTin = () => JSON.stringify({ args: a, caiDat, daNhan });
let dangNen = false;
let hetStdin = false;
const thoat = () => setTimeout(() => process.exit(0), 20);
function traLoiCaiDat(id) {
  const kb = kichBan();
  if (kb.includes("ban-cu")) return out({ type: "control_response", response: { subtype: "error", request_id: id, error: "Unknown control request subtype: get_settings" } });
  const yeuCau = caiDat?.ultracode === true;
  const khaDung = !kb.includes("tat-workflow") && !kb.includes("model-cu");
  out({ type: "control_response", response: { subtype: "success", request_id: id, response: { effective: caiDat || {}, sources: [], applied: { model: model(), effort: lay("--effort") || null, ultracode: yeuCau && khaDung, ultracodeRequested: yeuCau, ultracodeAvailable: khaDung } } } });
}
function luot() {
  const kb = kichBan();
  out({ type: "system", subtype: "init", session_id: sid, model: model(), tools: congCu(), permissionMode: lay("--permission-mode") });
  if (kb.includes("workflow") && !kb.includes("tat-workflow")) {
    out({ type: "assistant", message: { content: [{ type: "tool_use", id: "wf1", name: "Workflow", input: { script: "phase('A')" } }] } });
    out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "w1", task_type: "local_workflow", description: "kiem tra gia" }] });
    out({ type: "system", subtype: "task_started", task_id: "w1", task_type: "local_workflow", workflow_name: "thu-gia", description: "kiem tra gia" });
    out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "wf1", content: "Workflow launched in background. Task ID: w1" }] } });
    out({ type: "assistant", message: { content: [{ type: "text", text: "Đã chạy workflow, chờ kết quả." }] } });
    out({ type: "result", subtype: "success", is_error: false, session_id: sid, result: "TAM THOI" });
    dangNen = true;
    setTimeout(() => {
      out({ type: "system", subtype: "task_progress", task_id: "w1", description: "A: a1", workflow_progress: [{ type: "workflow_phase", index: 1, title: "A" }, { type: "workflow_agent", index: 1, label: "a1", agentId: "ag1", model: "claude-opus-5-5", state: "done", tokens: 1200, toolCalls: 3, durationMs: 900, resultPreview: "ok a1" }] });
      out({ type: "system", subtype: "task_updated", task_id: "w1", patch: { status: "completed" } });
      out({ type: "system", subtype: "task_notification", task_id: "w1", status: "completed", summary: "Dynamic workflow completed" });
      out({ type: "system", subtype: "background_tasks_changed", tasks: [] });
      out({ type: "system", subtype: "init", session_id: sid, model: model(), tools: congCu(), permissionMode: lay("--permission-mode") });
      setTimeout(() => {
        out({ type: "assistant", message: { content: [{ type: "text", text: "CUOI CUNG" }] } });
        out({ type: "result", subtype: "success", is_error: false, session_id: sid, result: "CUOI CUNG " + thongTin(), origin: { kind: "task-notification" } });
        dangNen = false;
        if (hetStdin) thoat();
      }, 700);
    }, 700);
    return;
  }
  if (kb.includes("bash-nen")) {
    out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "b1", task_type: "local_bash", description: "npm run dev" }] });
    out({ type: "result", subtype: "success", is_error: false, session_id: sid, result: "XONG " + thongTin() });
    setInterval(() => {}, 1000);
    dangNen = true;
    return;
  }
  out({ type: "result", subtype: "success", is_error: false, session_id: sid, result: "XONG " + thongTin() });
}
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const dong = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!dong) continue;
    const m = JSON.parse(dong);
    daNhan.push(m.type === "control_request" ? "control:" + m.request.subtype : m.type);
    if (m.type === "user") {
      cauHoi = m.message.content;
      setTimeout(luot, 30);
    } else if (m.type === "control_request" && m.request.subtype === "get_settings") traLoiCaiDat(m.request_id);
    else if (m.type === "control_request" && m.request.subtype === "initialize") {
      // Giống CLI thật: model lạ/cũ có supportedEffortLevels rỗng (gợi ý của /effort thì vẫn có xhigh nên không dùng được).
      const mucNoLuc = kichBan().includes("model-cu") ? [] : ["low", "medium", "high", "xhigh", "max"];
      out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: { commands: [{ name: "effort", argumentHint: "<low|medium|high|xhigh|max|auto>" }], models: [{ value: "opus", resolvedModel: model(), supportedEffortLevels: mucNoLuc }] } } });
    }
  }
});
process.stdin.on("end", () => {
  hetStdin = true;
  if (!dangNen) thoat();
});
`;
const fileGia = path.join(tam, "claude-uc.js");
fs.writeFileSync(fileGia, MA_GIA);
const claudeUc = `${node} ${JSON.stringify(fileGia)}`;

const hoi = (them = {}) =>
  cli.hoi({
    id: "claude",
    cauHinh: { engine: "claude", lenh: them.lenh || claudeUc, model: them.model ?? "opus", effort: them.effort ?? "ultracode", thamSoThem: [] },
    phong: { id: "p-uc", quyen: them.quyen || "doc", mayTinh: {}, thuMucThem: [], chiaAgent: !!them.chiaAgent, dungKetNoi: !!them.dungKetNoi },
    prompt: them.prompt || "binh thuong",
    thuMucApp: tam,
    maYeuCau: them.ma,
    thoiGianToiDaMs: them.ms,
    onSuKien: them.onSuKien || (() => {}),
  });

const cho = (ms) => new Promise((r) => setTimeout(r, ms));

// Thông tin Claude Code giả gửi lại trong câu trả lời: { args, caiDat, daNhan }
const thongTin = (kq) => JSON.parse(kq.text.slice(kq.text.indexOf("{")));
const giaTri = (args, co) => args[args.indexOf(co) + 1];
const sauCo = (args, co) => {
  const sau = args.slice(args.indexOf(co) + 1);
  const het = sau.findIndex((x) => x.startsWith("--"));
  return het < 0 ? sau : sau.slice(0, het);
};

test("Ultracode chỉ có trong danh sách nỗ lực của Claude Code", () => {
  const m = cli.moTaEngine();
  assert.ok(m.claude.efforts.includes("ultracode"));
  assert.ok(m.claude.efforts.includes("max"));
  for (const k of ["codex", "gemini-cli", "agy"]) assert.ok(!m[k].efforts.includes("ultracode"), k);
});

test("Ultracode ở Chỉ đọc: --effort max + file --settings, Workflow và Agent được phép, hỏi lại get_settings", async () => {
  const kq = await hoi({ quyen: "doc" });
  assert.equal(kq.ok, true, kq.text);
  const { args, caiDat, daNhan } = thongTin(kq);
  assert.equal(giaTri(args, "--effort"), "max", "Ultracode giữ nỗ lực tối đa");
  assert.ok(!args.includes("ultracode"), "không dùng --effort ultracode (CLI sẽ hạ xuống xhigh)");
  assert.deepEqual(caiDat, { ultracode: true, enableWorkflows: true });
  const fileCaiDat = giaTri(args, "--settings");
  assert.ok(path.isAbsolute(fileCaiDat) && fileCaiDat.endsWith(".json"), "cài đặt đi qua FILE, không phải JSON trong dòng lệnh");
  await cho(100); // dọn file tạm chạy bất đồng bộ
  assert.equal(fs.existsSync(fileCaiDat), false, "file cài đặt tạm phải được dọn");
  const congCu = giaTri(args, "--tools").split(",");
  for (const c of ["Workflow", "Agent", "Read"]) assert.ok(congCu.includes(c), c);
  assert.ok(!congCu.includes("Bash") && !congCu.includes("Edit"), "Chỉ đọc vẫn không có công cụ sửa");
  const choPhep = sauCo(args, "--allowedTools");
  assert.ok(choPhep.includes("Workflow") && choPhep.includes("Agent"));
  assert.equal(giaTri(args, "--permission-mode"), "dontAsk");
  assert.deepEqual(daNhan.slice(0, 2), ["user", "control:get_settings"]);
  assert.equal(kq.ultracode, true);
  assert.equal(kq.thongBao, undefined);
});

test("Ultracode ở Sửa file (acceptEdits / auto) và Toàn quyền: Workflow + Agent được phép, có file cài đặt", async () => {
  const sua = thongTin(await hoi({ quyen: "sua" })).args;
  assert.equal(giaTri(sua, "--permission-mode"), "acceptEdits");
  assert.equal(giaTri(sua, "--effort"), "max");
  assert.ok(sauCo(sua, "--allowedTools").includes("Workflow") && sauCo(sua, "--allowedTools").includes("Agent"));
  assert.ok(!sua.includes("--tools"), "Sửa file không giới hạn --tools");
  const ketNoi = thongTin(await hoi({ quyen: "sua", dungKetNoi: true })).args;
  assert.equal(giaTri(ketNoi, "--permission-mode"), "auto");
  assert.ok(sauCo(ketNoi, "--allowedTools").includes("Workflow"));
  const toan = thongTin(await hoi({ quyen: "toan" }));
  assert.equal(giaTri(toan.args, "--permission-mode"), "bypassPermissions");
  assert.deepEqual(toan.caiDat, { ultracode: true, enableWorkflows: true });
  assert.ok(toan.daNhan.includes("control:get_settings"));
  // Không chọn Ultracode thì Workflow chỉ có khi bật "Chia agent" (như trước).
  const thuong = thongTin(await hoi({ quyen: "sua", effort: "high" })).args;
  assert.ok(!sauCo(thuong, "--allowedTools").includes("Workflow"));
  assert.equal(giaTri(thuong, "--effort"), "high");
  assert.ok(!thuong.includes("--settings"));
});

test("Ultracode ở Chỉ trò chuyện: không công cụ nào, Ultracode bị tắt hẳn, chỉ chạy mức max", async () => {
  // "Chia agent" còn bật từ lúc phòng ở mức cao hơn cũng không được mở công cụ nào.
  const kq = await hoi({ quyen: "chat", chiaAgent: true });
  assert.equal(kq.ok, true, kq.text);
  const { args, caiDat, daNhan } = thongTin(kq);
  assert.deepEqual(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2), ["--tools", ""]);
  assert.ok(args.includes("--strict-mcp-config") && args.includes("--disallowedTools"));
  assert.ok(!args.includes("Workflow") && !args.includes("Agent") && !args.includes("--allowedTools"), "lời hứa: Chỉ trò chuyện không có công cụ");
  assert.equal(giaTri(args, "--effort"), "max");
  assert.deepEqual(caiDat, { ultracode: false });
  assert.deepEqual(daNhan, ["user"], "không hỏi get_settings khi Ultracode không bật");
  assert.equal(kq.ultracode, undefined);
  assert.equal(kq.thongBao, undefined);
});

test("Workflow chạy nền: không cắt sau kết quả tạm, lấy kết quả CUỐI, hiện agent của workflow", async () => {
  process.env.PCA_CHO_THOAT_MS = "300";
  const suKien = [];
  const t0 = Date.now();
  const kq = await hoi({ quyen: "sua", prompt: "workflow", onSuKien: (e) => suKien.push(e) });
  delete process.env.PCA_CHO_THOAT_MS;
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^CUOI CUNG/, "câu trả lời là kết quả cuối, không phải kết quả tạm");
  assert.ok(Date.now() - t0 >= 1300, "phải chờ workflow chạy nền xong");
  const wf = suKien.filter((e) => e.loai === "agent" && e.id === "w1");
  assert.equal(wf[0].kieu, "workflow: thu-gia");
  assert.equal(wf.at(-1).trangThai, "xong");
  const con = suKien.find((e) => e.loai === "agent" && e.id === "w1/ag1");
  assert.ok(con, "agent bên trong workflow hiện trong Tác vụ nền");
  assert.equal(con.cha, "w1");
  assert.equal(con.ten, "a1");
  assert.equal(con.trangThai, "xong");
  assert.equal(con.tokens, 1200);
  assert.ok(suKien.some((e) => e.loai === "ghi-chu" && /chạy nền/.test(e.text)));
  assert.ok(suKien.some((e) => e.loai === "thong-tin" && e.effort === "ultracode"));
  assert.ok(suKien.some((e) => e.loai === "chu" && e.text.includes("CUOI CUNG")));
});

test("Lệnh shell chạy nền (dev server) không giữ lượt: vẫn tự kết thúc sau kết quả", async () => {
  process.env.PCA_CHO_THOAT_MS = "300";
  const t0 = Date.now();
  const kq = await hoi({ quyen: "sua", effort: "high", prompt: "bash-nen", ms: 20_000 });
  delete process.env.PCA_CHO_THOAT_MS;
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^XONG/);
  assert.ok(Date.now() - t0 < 5000);
});

test("Ultracode không bật được: báo MỘT lần bằng tiếng Việt, lượt vẫn chạy bình thường", async () => {
  for (const [kichBan, mau] of [
    ["tat-workflow", /dynamic workflows/],
    ["model-cu", /claude-sonnet-4-5 không hỗ trợ Ultracode/],
    ["ban-cu", /bản cũ/],
  ]) {
    const ghiChu = [];
    const kq = await hoi({ quyen: "doc", prompt: kichBan, onSuKien: (e) => e.loai === "ghi-chu" && ghiChu.push(e.text) });
    assert.equal(kq.ok, true, `${kichBan}: ${kq.text}`);
    assert.match(kq.text, /^XONG/);
    assert.match(kq.thongBao || "", /^⚠️ Ultracode chưa bật được: /, kichBan);
    assert.match(kq.thongBao, mau, kichBan);
    assert.match(kq.thongBao, /mức nỗ lực Tối đa/);
    assert.equal(kq.ultracode, false, kichBan);
    assert.equal(ghiChu.filter((t) => t.includes("Ultracode chưa bật được")).length, 1, `${kichBan}: chỉ báo một lần`);
  }
});

test("Hỏi Claude Code xem tài khoản dùng được Ultracode không (không chạy lượt AI)", async () => {
  const cauHinh = { engine: "claude", lenh: claudeUc, model: "opus", effort: "ultracode" };
  const cu = process.env.UC_GIA;
  try {
    delete process.env.UC_GIA;
    const co = await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam });
    assert.equal(co.hoTro, true, co.text);
    assert.equal(co.model, "claude-opus-5-5");
    process.env.UC_GIA = "tat-workflow";
    const tat = await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam });
    assert.equal(tat.hoTro, false);
    assert.equal(tat.lyDo, "workflow");
    assert.match(tat.text, /dynamic workflows/);
    process.env.UC_GIA = "model-cu";
    const m = await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam });
    assert.equal(m.lyDo, "model");
    assert.match(m.text, /claude-sonnet-4-5/);
    process.env.UC_GIA = "ban-cu";
    assert.equal((await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam })).lyDo, "cu");
  } finally {
    if (cu === undefined) delete process.env.UC_GIA;
    else process.env.UC_GIA = cu;
  }
  const chuaCai = await cli.kiemTraUltracode({ engine: "claude", lenh: "lenh-khong-ton-tai-xyz" }, { thuMucApp: tam });
  assert.equal(chuaCai.hoTro, null);
  assert.match(chuaCai.text, /chưa được cài|Chưa thấy/);
  await cho(100);
  assert.deepEqual(
    fs.readdirSync(path.join(tam, "tam")).filter((f) => f.startsWith("uc-")),
    [],
    "file cài đặt tạm của lần hỏi phải được dọn",
  );
});
