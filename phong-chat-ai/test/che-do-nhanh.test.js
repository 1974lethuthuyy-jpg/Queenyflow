// Kiểm thử "Chế độ nhanh" của Claude (caiDat.ai.claude.nhanh) qua Claude Code: khóa fastMode trong file --settings của
// lần chạy ở mọi mức quyền (không phải công cụ), không bao giờ cho DeepSeek; trạng thái thật Claude Code báo trong
// system/init / result (fast_mode_state, fast_mode_disabled_reason) → báo MỘT lần mỗi lượt bằng tiếng Việt khi không bật
// được. Dùng Claude Code giả, không gọi AI thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-nhanh-"));
const node = JSON.stringify(process.execPath);

// Kịch bản theo câu hỏi: "init:<trạng thái>/<lý do>" và "ket:<trạng thái>/<lý do>" — trạng thái báo trong system/init và
// result ("-" = không báo). Trả về { args, caiDat } trong câu trả lời.
const MA_GIA = String.raw`const fs = require("fs");
const a = process.argv.slice(2);
const lay = (co) => (a.includes(co) ? a[a.indexOf(co) + 1] : undefined);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const caiDat = lay("--settings") ? JSON.parse(fs.readFileSync(lay("--settings"), "utf8")) : null;
const sid = lay("--resume") || lay("--session-id") || "s";
const trangThai = (cau, khoa) => {
  const m = new RegExp(khoa + ":([\\w-]+)/?([\\w-]*)").exec(cau);
  if (!m || m[1] === "-") return {};
  return { fast_mode_state: m[1], ...(m[2] ? { fast_mode_disabled_reason: m[2] } : {}) };
};
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  const i = buf.indexOf("\n");
  if (i < 0) return;
  const m = JSON.parse(buf.slice(0, i));
  buf = "";
  const cau = typeof m.message.content === "string" ? m.message.content : "";
  const model = { sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" }[lay("--model")] || "claude-opus-5-5";
  out({ type: "system", subtype: "init", session_id: sid, model, tools: [], ...trangThai(cau, "init") });
  out({ type: "result", subtype: "success", is_error: false, session_id: sid, result: "OK " + JSON.stringify({ args: a, caiDat }), ...trangThai(cau, "ket") });
});
process.stdin.on("end", () => process.exit(0));
`;
const fileGia = path.join(tam, "claude-nhanh.js");
fs.writeFileSync(fileGia, MA_GIA);
const claudeGia = `${node} ${JSON.stringify(fileGia)}`;

const hoi = (them = {}) => {
  const ghiChu = [];
  return cli
    .hoi({
      id: them.id || "claude",
      cauHinh: { engine: them.engine || "claude", lenh: claudeGia, model: them.model || "", effort: them.effort ?? "high", nhanh: them.nhanh ?? true, ultracode: them.ultracode, thamSoThem: [] },
      phong: { id: "p-nhanh", quyen: them.quyen || "doc", mayTinh: {}, thuMucThem: [] },
      prompt: them.prompt || "init:on",
      thuMucApp: tam,
      motLan: true,
      khoaApi: them.khoaApi ?? null,
      onSuKien: (e) => e.loai === "ghi-chu" && ghiChu.push(e.text),
    })
    .then((kq) => ({ kq, ghiChu, ...(kq.ok ? JSON.parse(kq.text.replace(/^OK /, "")) : {}) }));
};

test("Chế độ nhanh bật: fastMode trong file --settings ở MỌI mức quyền, Chỉ trò chuyện vẫn không có công cụ nào", async () => {
  for (const quyen of ["chat", "doc", "sua", "toan"]) {
    const { kq, args, caiDat } = await hoi({ quyen });
    assert.equal(kq.ok, true, `${quyen}: ${kq.text}`);
    assert.deepEqual(caiDat, { fastMode: true }, quyen);
    assert.ok(!args.includes("fastMode") && !args.includes("--fast"), "đi qua FILE cài đặt, không phải cờ");
    if (quyen === "chat") {
      assert.deepEqual(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2), ["--tools", ""], "chế độ nhanh không mở công cụ nào");
      assert.ok(!args.includes("--allowedTools"));
    }
  }
  // Kèm Ultracode: một file chứa cả hai.
  const uc = await hoi({ quyen: "sua", effort: "xhigh", ultracode: true });
  assert.deepEqual(uc.caiDat, { ultracode: true, enableWorkflows: true, fastMode: true });
  assert.equal(uc.args[uc.args.indexOf("--effort") + 1], "xhigh");
});

test("Chế độ nhanh tắt: không có khóa fastMode (không có file --settings nếu không cần)", async () => {
  const { kq, args, caiDat } = await hoi({ nhanh: false, quyen: "sua" });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(caiDat, null);
  assert.ok(!args.includes("--settings"));
});

test("DeepSeek (Claude Code trỏ tới DeepSeek) không bao giờ nhận fastMode hay Ultracode", async () => {
  const { kq, caiDat } = await hoi({ id: "deepseek", engine: "deepseek", quyen: "sua", nhanh: true, ultracode: true, khoaApi: { ncc: "deepseek", khoa: "sk-thu-0123456789abcdef" } });
  assert.equal(kq.ok, true, kq.text);
  assert.ok(!caiDat || (!("fastMode" in caiDat) && !("ultracode" in caiDat)), JSON.stringify(caiDat));
});

test("Claude Code báo chế độ nhanh không bật: ghi chú MỘT lần mỗi lượt, đúng lý do bằng tiếng Việt", async () => {
  for (const [cau, mau] of [
    ["init:off/free ket:off/free", /gói hiện tại không có chế độ nhanh/],
    ["init:off/extra_usage_disabled", /chưa bật dùng thêm \(extra usage\)/],
    ["init:off/model_not_allowed ket:off/model_not_allowed", /model này không có chế độ nhanh/],
    ["init:off/sdk_opt_in_required", /Claude Code chưa cho bật chế độ nhanh khi app chạy nền/],
    ["init:cooldown", /tạm nghỉ sau khi chạm giới hạn tốc độ/],
    ["init:off/la_qua", /lý do: la_qua/],
    // Đang xét ("pending") lúc init: chờ result.
    ["init:off/pending ket:off/free", /gói hiện tại không có chế độ nhanh/],
  ]) {
    const { kq, ghiChu } = await hoi({ prompt: cau });
    assert.equal(kq.ok, true, `${cau}: ${kq.text}`);
    const nhanh = ghiChu.filter((t) => t.includes("Chế độ nhanh chưa bật được"));
    assert.equal(nhanh.length, 1, `${cau}: ${JSON.stringify(ghiChu)}`);
    assert.match(nhanh[0], /^⚡ Chế độ nhanh chưa bật được: /);
    assert.match(nhanh[0], mau, cau);
    assert.match(nhanh[0], /tốc độ thường\.$/);
  }
});

test("Chế độ nhanh đang chạy ('on'), chưa rõ, hoặc không bật trong cài đặt: không báo gì", async () => {
  for (const [cau, nhanh] of [
    ["init:on ket:on", true],
    ["init:- ket:-", true],
    ["init:off/pending ket:off/pending", true],
    ["init:off/free ket:off/free", false],
  ]) {
    const { kq, ghiChu } = await hoi({ prompt: cau, nhanh });
    assert.equal(kq.ok, true, kq.text);
    assert.deepEqual(
      ghiChu.filter((t) => /Chế độ nhanh/.test(t)),
      [],
      cau,
    );
  }
});

test("Claude Code thật báo 'off' KHÔNG kèm lý do khi model không có chế độ nhanh (Sonnet / Haiku): ghi chú nói đúng lý do đó", async () => {
  for (const model of ["sonnet", "haiku"]) {
    const { ghiChu } = await hoi({ model, prompt: "init:off ket:off" });
    assert.equal(ghiChu.length, 1, model);
    assert.match(ghiChu[0], /model này không có chế độ nhanh/, `${model}: ${ghiChu[0]}`);
  }
  // Opus báo "off" không lý do: không đoán bừa.
  const { ghiChu } = await hoi({ prompt: "init:off" });
  assert.match(ghiChu[0], /chưa rõ lý do/);
});
