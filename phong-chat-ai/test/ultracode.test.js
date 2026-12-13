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
  out({ type: "system", subtype: "init", session_id: sid, model: model(), tools: congCu(), permissionMode: lay("--permission-mode"), effort: lay("--effort") });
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

// Mặc định: Ultracode bật (công tắc riêng) ở mức Tối đa. Truyền effort mà không truyền ultracode = Ultracode tắt
// (effort "ultracode" = dữ liệu cũ).
const hoi = (them = {}) =>
  cli.hoi({
    id: "claude",
    cauHinh: { engine: "claude", lenh: them.lenh || claudeUc, model: them.model ?? "opus", effort: them.effort ?? "max", ultracode: them.ultracode ?? them.effort === undefined, thamSoThem: [] },
    phong: { id: "p-uc", quyen: them.quyen || "doc", mayTinh: {}, thuMucThem: [], chiaAgent: !!them.chiaAgent, dungKetNoi: !!them.dungKetNoi },
    phien: them.phien ?? null,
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

test("Ultracode là công tắc riêng: không còn là mức nỗ lực của engine nào (Claude vẫn có đủ mức tới Tối đa)", () => {
  const m = cli.moTaEngine();
  assert.ok(!m.claude.efforts.includes("ultracode"));
  assert.ok(m.claude.efforts.includes("max") && m.claude.efforts.includes("xhigh"));
  for (const k of Object.keys(m)) assert.ok(!m[k].efforts.includes("ultracode"), k);
});

test("Ultracode bật + mức Rất cao (xhigh): --effort xhigh, file --settings bật Ultracode, Workflow được phép, nhãn '· ultracode'", async () => {
  const suKien = [];
  const kq = await hoi({ quyen: "doc", effort: "xhigh", ultracode: true, onSuKien: (e) => suKien.push(e) });
  assert.equal(kq.ok, true, kq.text);
  const { args, caiDat, daNhan } = thongTin(kq);
  assert.equal(giaTri(args, "--effort"), "xhigh", "Ultracode dùng kèm mức nỗ lực đã chọn, không ép lên max");
  assert.deepEqual(caiDat, { ultracode: true, enableWorkflows: true });
  assert.ok(giaTri(args, "--tools").split(",").includes("Workflow"));
  assert.ok(sauCo(args, "--allowedTools").includes("Workflow"));
  assert.ok(daNhan.includes("control:get_settings"), "vẫn hỏi lại Ultracode có bật thật không");
  assert.equal(kq.ultracode, true);
  assert.ok(suKien.some((e) => e.loai === "thong-tin" && e.effort === "xhigh · ultracode"), JSON.stringify(suKien.filter((e) => e.loai === "thong-tin")));
  // Mức "Mặc định" ("") + Ultracode: không có --effort, vẫn bật Ultracode.
  const md = thongTin(await hoi({ quyen: "sua", effort: "", ultracode: true }));
  assert.ok(!md.args.includes("--effort"));
  assert.deepEqual(md.caiDat, { ultracode: true, enableWorkflows: true });
  // Ultracode tắt: không đụng tới khóa ultracode, không có Workflow (Chia agent tắt).
  const tat = thongTin(await hoi({ quyen: "sua", effort: "xhigh", ultracode: false }));
  assert.equal(giaTri(tat.args, "--effort"), "xhigh");
  assert.ok(!tat.args.includes("--settings"));
  assert.ok(!sauCo(tat.args, "--allowedTools").includes("Workflow"));
});

test("Dữ liệu cũ effort 'ultracode' vẫn chạy: --effort max + Ultracode bật; ở Chỉ trò chuyện tắt hẳn", async () => {
  const cu = await hoi({ quyen: "doc", effort: "ultracode" });
  assert.equal(cu.ok, true, cu.text);
  const t = thongTin(cu);
  assert.equal(giaTri(t.args, "--effort"), "max");
  assert.ok(!t.args.includes("ultracode"));
  assert.deepEqual(t.caiDat, { ultracode: true, enableWorkflows: true });
  assert.equal(cu.ultracode, true);
  const chat = thongTin(await hoi({ quyen: "chat", effort: "ultracode" }));
  assert.equal(giaTri(chat.args, "--effort"), "max");
  assert.deepEqual(chat.caiDat, { ultracode: false });
  assert.deepEqual(chat.daNhan, ["user"]);
});

test("Ultracode bật + Rất cao ở Chỉ trò chuyện: không công cụ, Ultracode tắt hẳn, giữ mức nỗ lực đã chọn", async () => {
  const kq = await hoi({ quyen: "chat", effort: "xhigh", ultracode: true, chiaAgent: true });
  assert.equal(kq.ok, true, kq.text);
  const { args, caiDat, daNhan } = thongTin(kq);
  assert.deepEqual(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2), ["--tools", ""]);
  assert.ok(!args.includes("Workflow") && !args.includes("--allowedTools"));
  assert.equal(giaTri(args, "--effort"), "xhigh");
  assert.deepEqual(caiDat, { ultracode: false });
  assert.deepEqual(daNhan, ["user"]);
  assert.equal(kq.ultracode, undefined);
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
  const con = suKien.find((e) => e.loai === "agent" && e.id === "w1/1"); // khóa theo index của agent trong workflow
  assert.ok(con, "agent bên trong workflow hiện trong Tác vụ nền");
  assert.equal(con.cha, "w1");
  assert.equal(con.ten, "a1");
  assert.equal(con.trangThai, "xong");
  assert.equal(con.tokens, 1200);
  assert.ok(suKien.some((e) => e.loai === "ghi-chu" && /chạy nền/.test(e.text)));
  assert.ok(suKien.some((e) => e.loai === "thong-tin" && e.effort === "max · ultracode"));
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
  // Ultracode dùng kèm mức khác: lời báo nói đúng mức đang chạy.
  const xh = await hoi({ quyen: "doc", prompt: "tat-workflow", effort: "xhigh", ultracode: true });
  assert.match(xh.thongBao || "", /mức nỗ lực Rất cao\.$/);
});

test("Hỏi Claude Code xem tài khoản dùng được Ultracode không (không chạy lượt AI)", async () => {
  const cauHinh = { engine: "claude", lenh: claudeUc, model: "opus", effort: "high", ultracode: true };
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

// ---------------------------------------------------------------- Claude Code giả viết riêng cho từng kịch bản
// Phần đầu chung: đọc tham số, in JSON từng dòng; sid = phiên app đưa (--resume / --session-id).
const DAU_GIA = String.raw`const fs = require("fs");
const a = process.argv.slice(2);
const lay = (co) => (a.includes(co) ? a[a.indexOf(co) + 1] : undefined);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const sid = lay("--resume") || lay("--session-id") || "s";
const init = () => out({ type: "system", subtype: "init", session_id: sid, model: "claude-opus-5-5", tools: ["Read", "Agent", "Workflow"] });
const noi = (t) => { out({ type: "assistant", message: { content: [{ type: "text", text: t }] } }); out({ type: "result", subtype: "success", is_error: false, session_id: sid, result: t }); };
`;
function lenhGia(ten, than) {
  const f = path.join(tam, `${ten}.js`);
  fs.writeFileSync(f, DAU_GIA + than);
  return `${node} ${JSON.stringify(f)}`;
}

test("Phiên cũ không mở lại được → hỏi lại phiên mới với CÙNG maYeuCau (như main.js): file --settings của lần hỏi lại không bị xóa mất", async () => {
  // Như Claude Code 2.1.332 thật: file --settings không có → báo lỗi, thoát 1 ngay lúc khởi động;
  // --resume phiên không còn (transcript bị dọn sau 30 ngày…) → result lỗi "No conversation found…", thoát 1.
  const lenh = lenhGia(
    "gia-phien-mat",
    String.raw`
const s = lay("--settings");
if (s && !fs.existsSync(s)) { process.stderr.write("Error: Settings file not found: " + s + "\n"); process.exit(1); }
const caiDat = s ? fs.readFileSync(s, "utf8") : "-";
if (lay("--resume")) {
  out({ type: "result", subtype: "error_during_execution", is_error: true, session_id: sid, errors: ["No conversation found with session ID: " + sid] });
  process.exit(1);
}
process.stdin.once("data", () => { init(); noi("PHIEN MOI " + caiDat); });
process.stdin.on("end", () => process.exit(0));
`,
  );
  for (const [effort, quyen, ultracode] of [
    ["max", "doc", true],
    ["xhigh", "chat", true],
    ["ultracode", "doc", false],
    ["max", "doc", false],
  ]) {
    const chung = { lenh, effort, ultracode, quyen, ma: `phien-mat-${effort}-${quyen}-${ultracode}` };
    // --- y hệt main.js "ai:hoi" ---
    const lan1 = await hoi({ ...chung, phien: "phien-da-bi-don" });
    assert.equal(lan1.ok, false);
    assert.equal(lan1.loiPhien, true, lan1.text);
    const lan2 = await hoi({ ...chung, phien: null });
    assert.equal(lan2.ok, true, `${effort}/${quyen}: ${lan2.text}`);
    assert.match(lan2.text, /^PHIEN MOI/);
  }
});

test("Lượt tự chạy tiếp (sau khi workflow xong) bị lỗi: giữ câu trả lời đã có kèm cảnh báo, vẫn ok để phòng lưu phiên", async () => {
  const lenh = lenhGia(
    "gia-loi-luot-sau",
    String.raw`
process.stdin.once("data", () => {
  init();
  out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "w1", task_type: "local_workflow", description: "wf" }] });
  noi("Đã chạy workflow soát code (chạy khoảng 2 giờ).");
  setTimeout(() => {
    out({ type: "system", subtype: "task_notification", task_id: "w1", status: "completed" });
    out({ type: "system", subtype: "background_tasks_changed", tasks: [] });
    init();
    out({ type: "result", subtype: "success", is_error: true, session_id: sid, result: "Claude AI usage limit reached|1796100000", origin: { kind: "task-notification" } });
    process.exit(1);
  }, 200);
});
`,
  );
  const kq = await hoi({ lenh, quyen: "doc", effort: "high" });
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^Đã chạy workflow soát code/, "giữ câu trả lời đã có");
  assert.match(kq.text, /hết lượt/, "kèm lỗi của lượt tự chạy tiếp");
  assert.ok(kq.phien, "có phiên để phòng lưu lại (đã chứa kết quả workflow)");
  assert.notEqual(kq.chuaXong, true, "workflow đã xong");
});

test("Claude Code chết hoặc quá giờ khi workflow còn chạy nền: không coi câu trả lời tạm là câu trả lời xong", async () => {
  const than = (chet, loiDau = false) => String.raw`
process.stdin.once("data", () => {
  init();
  out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "w1", task_type: "local_workflow", description: "wf" }] });
  out({ type: "system", subtype: "task_started", task_id: "w1", task_type: "local_workflow", workflow_name: "uc", description: "wf" });
  out({ type: "system", subtype: "task_progress", task_id: "w1", workflow_progress: [{ type: "workflow_agent", index: 1, label: "a1", agentId: "x1", state: "start" }] });
  ${loiDau ? 'out({ type: "assistant", message: { content: [{ type: "text", text: "API Error: 529 overloaded" }] } }); out({ type: "result", subtype: "success", is_error: true, session_id: sid, result: "API Error: 529 overloaded" });' : 'noi("Mình đã khởi chạy workflow, sẽ báo kết quả khi xong.");'}
  ${chet ? 'setTimeout(() => { process.stderr.write("FATAL: out of memory\\n"); process.exit(134); }, 300);' : ""}
  setInterval(() => {}, 1000);
});
`;
  const chet = await hoi({ lenh: lenhGia("gia-chet-giua", than(true)), quyen: "doc", ms: 20_000 });
  assert.equal(chet.chuaXong, true, chet.text);
  assert.match(chet.text, /chưa xong/);
  assert.match(chet.text, /134/, "nói rõ Claude Code thoát mã bao nhiêu");
  const quaGio = await hoi({ lenh: lenhGia("gia-qua-gio", than(false)), quyen: "doc", ms: 1500 });
  assert.equal(quaGio.chuaXong, true, quaGio.text);
  assert.match(quaGio.text, /chưa xong/);
  assert.match(quaGio.text, /quá/);
  // Chỉ có result lỗi (vd. API lỗi) mà workflow vẫn chạy rồi CLI chết: vẫn là lỗi, kèm lý do, không thành "trả lời tạm".
  const loi = await hoi({ lenh: lenhGia("gia-loi-roi-chet", than(true, true)), quyen: "doc", ms: 20_000 });
  assert.equal(loi.ok, false, loi.text);
  assert.equal(loi.chuaXong, true);
  assert.match(loi.text, /529 overloaded/);
  assert.match(loi.text, /chưa xong/);
});

test("Nhiều agent nền xong ở các thời điểm khác nhau: câu trả lời giữ kết quả của MỌI lượt tự chạy tiếp", async () => {
  const lenh = lenhGia(
    "gia-nhieu-ket-qua",
    String.raw`
process.stdin.once("data", () => {
  init();
  out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "A", task_type: "local_agent", description: "soat bao mat" }, { task_id: "B", task_type: "local_agent", description: "chay test" }] });
  noi("Đã giao 2 việc cho agent con chạy nền.");
  setTimeout(() => {
    out({ type: "system", subtype: "task_notification", task_id: "A", status: "completed" });
    out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "B", task_type: "local_agent", description: "chay test" }] });
    init();
    noi("Agent A xong: phát hiện lỗ hổng SQL injection ở api/login.js dòng 42.");
    setTimeout(() => {
      out({ type: "system", subtype: "task_notification", task_id: "B", status: "completed" });
      out({ type: "system", subtype: "background_tasks_changed", tasks: [] });
      init();
      noi("Agent B xong: 120/120 test đều qua.");
      process.exit(0);
    }, 300);
  }, 300);
});
`,
  );
  const kq = await hoi({ lenh, quyen: "sua", effort: "high", chiaAgent: true });
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /Agent A xong: phát hiện lỗ hổng SQL injection/);
  assert.match(kq.text, /Agent B xong: 120\/120 test đều qua/);
  assert.ok(!kq.text.includes("Đã giao 2 việc"), "câu trả lời tạm ban đầu không lẫn vào kết quả");
});

test("Agent của workflow phải xếp hàng (chưa có agentId) rồi mới chạy: không bị tính hai lần", async () => {
  // CLI thật 2.1.332: agent vượt số chạy song song được báo trước ở trạng thái "queued" (state "start", CHƯA có
  // agentId), khi chạy thì cùng index đó mới có agentId (CLI gộp theo type:index).
  const lenh = lenhGia(
    "gia-agent-xep-hang",
    String.raw`
const ph = { type: "workflow_phase", index: 1, title: "A" };
const ag = (index, label, them) => ({ type: "workflow_agent", index, label, phaseIndex: 1, model: "claude-opus-5-5", ...them });
const tp = (ds) => out({ type: "system", subtype: "task_progress", task_id: "w1", description: "A", workflow_progress: [ph, ...ds] });
process.stdin.once("data", () => {
  init();
  out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "w1", task_type: "local_workflow", description: "wf" }] });
  out({ type: "system", subtype: "task_started", task_id: "w1", task_type: "local_workflow", workflow_name: "uc", description: "wf" });
  noi("TAM");
  tp([ag(1, "a", { agentId: "id-a", state: "start" }), ag(2, "b", { agentId: "id-b", state: "start" }), ag(3, "c", { state: "start", queuedAt: 1 })]);
  setTimeout(() => {
    tp([ag(1, "a", { agentId: "id-a", state: "done" }), ag(2, "b", { agentId: "id-b", state: "progress" }), ag(3, "c", { agentId: "id-c", state: "start" })]);
    tp([ag(1, "a", { agentId: "id-a", state: "done" }), ag(2, "b", { agentId: "id-b", state: "done" }), ag(3, "c", { agentId: "id-c", state: "done" })]);
    out({ type: "system", subtype: "task_updated", task_id: "w1", patch: { status: "completed" } });
    out({ type: "system", subtype: "task_notification", task_id: "w1", status: "completed" });
    out({ type: "system", subtype: "background_tasks_changed", tasks: [] });
    init();
    noi("CUOI");
    process.exit(0);
  }, 200);
});
`,
  );
  const agent = new Map();
  const kq = await hoi({ lenh, quyen: "doc", onSuKien: (e) => e.loai === "agent" && e.cha === "w1" && agent.set(e.id, { ...agent.get(e.id), ...e }) });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "CUOI");
  const ds = [...agent.values()];
  assert.equal(ds.length, 3, `3 agent, không phải ${ds.length}: ${ds.map((x) => `${x.id}=${x.ten}:${x.trangThai}`).join(", ")}`);
  assert.ok(
    ds.every((x) => x.trangThai === "xong"),
    "agent xếp hàng không được kẹt ở 'đang chạy'",
  );
});

test("Lượt lỗi trước khi Claude Code kịp báo (chưa có system/init): không nói Ultracode đã bật", async () => {
  const lenh = lenhGia("gia-loi-som", 'process.stderr.write("boom\\n");\nprocess.exit(3);\n');
  const kq = await hoi({ lenh, quyen: "doc" });
  assert.equal(kq.ok, false);
  assert.equal(kq.ultracode, undefined, "chưa biết Ultracode có bật không thì không gửi kq.ultracode");
});

test("Kết nối AI hỏi Ultracode khi Claude Code CHƯA đăng nhập: không báo 'Tài khoản này dùng được'", async () => {
  // initialize trả về account như CLI thật: chưa đăng nhập = không có email / tokenSource / apiKeySource, gói "Claude API".
  const lenh = lenhGia(
    "gia-tai-khoan",
    String.raw`
const tk = JSON.parse(process.env.UC_TAI_KHOAN || "null");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    const tra = (response) => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
    if (m.request?.subtype === "initialize") tra({ models: [{ value: "opus", resolvedModel: "claude-opus-5-5", supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"] }], ...(tk ? { account: tk } : {}) });
    else if (m.request?.subtype === "get_settings") tra({ applied: { model: "claude-opus-5-5", ultracode: true, ultracodeRequested: true, ultracodeAvailable: true } });
  }
});
process.stdin.on("end", () => process.exit(0));
`,
  );
  const cauHinh = { engine: "claude", lenh, model: "opus", effort: "max", ultracode: true };
  const cu = process.env.UC_TAI_KHOAN;
  try {
    process.env.UC_TAI_KHOAN = JSON.stringify({ subscriptionType: "Claude API", apiProvider: "firstParty" });
    const chuaDangNhap = await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam });
    assert.notEqual(chuaDangNhap.hoTro, true, chuaDangNhap.text);
    assert.equal(chuaDangNhap.lyDo, "dang-nhap");
    assert.match(chuaDangNhap.text, /chưa đăng nhập/);
    assert.ok(!/Tài khoản này dùng được/.test(chuaDangNhap.text));
    process.env.UC_TAI_KHOAN = JSON.stringify({ email: "an@vi.du", subscriptionType: "Claude Max", apiProvider: "firstParty" });
    const daDangNhap = await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam });
    assert.equal(daDangNhap.hoTro, true, daDangNhap.text);
    assert.match(daDangNhap.text, /^Tài khoản này dùng được Ultracode với claude-opus-5-5/);
    delete process.env.UC_TAI_KHOAN; // Claude Code cũ không gửi account: giữ cách báo cũ
    assert.equal((await cli.kiemTraUltracode(cauHinh, { thuMucApp: tam })).hoTro, true);
  } finally {
    if (cu === undefined) delete process.env.UC_TAI_KHOAN;
    else process.env.UC_TAI_KHOAN = cu;
  }
});
