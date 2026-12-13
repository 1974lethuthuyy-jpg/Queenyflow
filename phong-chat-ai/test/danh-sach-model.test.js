// Kiểm thử danh sách model / mức nỗ lực của từng engine (gói Claude Max/Ultra, ChatGPT Pro, Google AI Ultra, Gemini CLI)
// và việc Antigravity CLI không bao giờ nhận --effort khi chọn Orchestrator. Không gọi AI thật: agy giả là script node.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-model-"));
const node = JSON.stringify(process.execPath);

const giaTri = (eng) => eng.models.map(([v]) => v);
const nhan = (eng, v) => eng.models.find(([x]) => x === v)?.[1];

test("Mọi engine: model đầu tiên là \"\" (mặc định), giá trị model và mức nỗ lực không trùng, nhãn đúng kiểu \"Tên — ghi chú\"", () => {
  const m = cli.moTaEngine();
  assert.deepEqual(Object.keys(m).sort(), Object.keys(cli.ENGINE).sort());
  for (const [k, eng] of Object.entries(m)) {
    assert.ok(Array.isArray(eng.models) && eng.models.length >= 2, k);
    assert.equal(eng.models[0][0], "", `${k}: model đầu tiên phải là "" (mặc định)`);
    assert.match(eng.models[0][1], /^Mặc định/, `${k}: nhãn model mặc định`);
    const v = giaTri(eng);
    assert.equal(new Set(v).size, v.length, `${k}: giá trị model bị trùng: ${v.join(", ")}`);
    for (const [gt, tenNhan] of eng.models) {
      assert.equal(typeof gt, "string", k);
      assert.equal(gt, gt.trim(), `${k}: giá trị model có khoảng trắng thừa: "${gt}"`);
      assert.ok(typeof tenNhan === "string" && tenNhan.trim(), `${k}: model "${gt}" thiếu nhãn`);
      // Chip / thông báo lấy tên ngắn = phần trước " — ".
      assert.ok(tenNhan.split(" — ")[0].trim(), `${k}: nhãn "${tenNhan}" thiếu tên trước " — "`);
    }
    // "mạnh nhất" chỉ cho đúng một model mỗi engine (không để nhãn cũ sót lại).
    assert.ok(eng.models.filter(([, t]) => /mạnh nhất/.test(t)).length <= 1, `${k}: nhiều model cùng ghi "mạnh nhất"`);
    assert.equal(eng.efforts[0], "", `${k}: mức nỗ lực đầu tiên phải là "" (mặc định)`);
    assert.equal(new Set(eng.efforts).size, eng.efforts.length, `${k}: mức nỗ lực bị trùng`);
  }
});

test("Mọi mức nỗ lực của mọi engine đều có tên tiếng Việt trong giao diện (TEN_EFFORT của renderer)", () => {
  const nguon = fs.readFileSync(path.join(__dirname, "..", "renderer", "phong-chat.js"), "utf8");
  const khop = nguon.match(/const TEN_EFFORT = (\{[^\n]*\});/);
  assert.ok(khop, "không tìm thấy TEN_EFFORT trong renderer/phong-chat.js");
  const TEN_EFFORT = JSON.parse(khop[1].replace(/([{,]\s*)([A-Za-z]\w*)\s*:/g, '$1"$2":'));
  for (const [k, eng] of Object.entries(cli.ENGINE))
    for (const e of eng.efforts) assert.ok(TEN_EFFORT[e], `${k}: mức nỗ lực "${e}" chưa có tên trong TEN_EFFORT`);
});

test("Claude Code (Pro / Max / Ultra): Fable 5.2 mạnh nhất kèm cách tính hạn mức đúng gói, model Opus là khuyên dùng", () => {
  const c = cli.ENGINE.claude;
  for (const v of ["", "opus", "sonnet", "haiku", "fable", "opusplan"]) assert.ok(giaTri(c).includes(v), v);
  const fable = nhan(c, "fable");
  assert.match(fable, /^Fable 5\.2 — mạnh nhất/);
  assert.match(fable, /Max\/Ultra: tới 50% hạn mức tuần rồi tính usage credits/);
  assert.match(fable, /Pro: chỉ usage credits/);
  assert.match(nhan(c, "opus"), /^Opus 5\.5 — khuyên dùng/);
  assert.doesNotMatch(nhan(c, "opus"), /mạnh nhất/);
  // Ultracode là công tắc riêng (caiDat.ai.claude.ultracode), không còn là một mức nỗ lực.
  assert.deepEqual(c.efforts, ["", "low", "medium", "high", "xhigh", "max"]);
});

test("Codex CLI (ChatGPT Pro): có GPT-6.3 Astra mạnh nhất; GPT-6.2 Astra là đời trước; GPT-5.5 chỉ còn API key", () => {
  const c = cli.ENGINE.codex;
  assert.equal(giaTri(c)[1], "gpt-6.3-astra", "model mạnh nhất đứng ngay sau Mặc định");
  assert.match(nhan(c, "gpt-6.3-astra"), /^GPT-6\.3 Astra — mạnh nhất .*0\.177\.1/);
  assert.doesNotMatch(nhan(c, "gpt-6.2-astra"), /mạnh nhất/);
  for (const v of ["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"]) assert.ok(giaTri(c).includes(v), v);
  assert.match(nhan(c, "gpt-5.5"), /API key/);
  assert.deepEqual(c.efforts, ["", "low", "medium", "high", "xhigh", "max", "ultra"]);
});

test("Antigravity CLI (Google AI Ultra): Gemini 4 Neon / Carbon / Hydrogen, Claude trong Antigravity, Orchestrator; bỏ Argon; có mức Tối đa", () => {
  const a = cli.ENGINE.agy;
  assert.deepEqual(giaTri(a), ["", "gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen", "claude-opus-5-5", "claude-sonnet-5-5", "gemini-pro-orchestrator"]);
  for (const cu of ["gemini-4-argon", "gemini-3.8-flash"]) assert.ok(!giaTri(a).includes(cu), `${cu} đã bị gỡ khỏi gói`);
  assert.ok(a.models.every(([, t]) => !/^Gemini 4 Argon\b/.test(t)));
  assert.match(nhan(a, "gemini-pro-orchestrator"), /không chọn được mức nỗ lực/);
  assert.deepEqual(a.efforts, ["", "low", "medium", "high", "xhigh", "max"]);
});

test("Gemini CLI: ghi rõ không còn cho gói cá nhân; có Gemini 3.8 Flash và Gemini 4 (cần API key / Vertex); mức nỗ lực giữ nguyên", () => {
  const g = cli.ENGINE["gemini-cli"];
  assert.equal(g.models[0][1], "Mặc định (auto)");
  for (const v of ["pro", "flash", "flash-lite", "gemini-3.1-pro-preview", "gemini-3.8-flash", "gemini-3.5-flash", "gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"])
    assert.ok(giaTri(g).includes(v), v);
  for (const v of ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"]) assert.match(nhan(g, v), /API key/, v);
  assert.deepEqual(g.efforts, ["", "low", "high"]);
  // Ghi chú ngay trên engine trong cli.js: đăng nhập Google AI Pro/Ultra cá nhân không còn dùng được cho Gemini CLI.
  const nguon = fs.readFileSync(path.join(__dirname, "..", "cli.js"), "utf8");
  const viTri = nguon.indexOf('"gemini-cli": {');
  const ghiChu = nguon.slice(Math.max(0, viTri - 800), viTri);
  assert.match(ghiChu, /KHÔNG còn nhận đăng nhập tài khoản Google cá nhân/);
  assert.match(ghiChu, /Antigravity CLI/);
  assert.match(ghiChu, /API key/);
});

// ---------------------------------------------------------------- agy + Orchestrator
const ctxAgy = (them = {}) => ({ quyen: "chat", model: "", effort: "", phien: null, motLan: false, prompt: "Xin chào", ...them });
const layCo = (t, co) => (t.includes(co) ? t[t.indexOf(co) + 1] : null);

test("agy.xay: Orchestrator (mã hoặc tên ở bảng chọn) không bao giờ kèm --effort; model khác vẫn kèm, kể cả mức Tối đa", () => {
  const a = cli.ENGINE.agy;
  for (const model of ["gemini-pro-orchestrator", "Orchestrator (Carbon)", "GEMINI-PRO-ORCHESTRATOR"])
    for (const effort of ["low", "high", "xhigh", "max"]) {
      const t = a.xay(ctxAgy({ model, effort })).thamSo;
      assert.equal(layCo(t, "--model"), model);
      assert.ok(!t.includes("--effort"), `${model} + ${effort}: ${JSON.stringify(t)}`);
      assert.equal(t[t.length - 1], "Xin chào", "câu hỏi vẫn ở cuối");
    }
  assert.equal(layCo(a.xay(ctxAgy({ model: "claude-sonnet-5-5", effort: "max" })).thamSo, "--effort"), "max");
  assert.equal(layCo(a.xay(ctxAgy({ model: "gemini-4-hydrogen", effort: "high" })).thamSo, "--effort"), "high");
  assert.equal(layCo(a.xay(ctxAgy({ model: "", effort: "medium" })).thamSo, "--effort"), "medium");
  assert.ok(!a.xay(ctxAgy({ model: "gemini-pro-orchestrator", effort: "" })).thamSo.includes("--effort"));
  // Báo "đã bỏ mức nỗ lực" (nhãn tin không ghi mức đó) chỉ khi người dùng có chọn mức.
  assert.equal(a.daBoEffort({ model: "gemini-pro-orchestrator", effort: "high" }), true);
  assert.equal(a.daBoEffort({ model: " gemini-pro-orchestrator ", effort: " max " }), true);
  assert.equal(a.daBoEffort({ model: "gemini-pro-orchestrator", effort: "" }), false);
  assert.equal(a.daBoEffort({ model: "gemini-4-carbon", effort: "high" }), false);
});

test("agy.thuLaiKhongEffort: vẫn chạy lại không kèm --effort và nhớ (theo model + mức); riêng Orchestrator không chạy lại", () => {
  const a = cli.ENGINE.agy;
  const loi = (model, effort = "high") => ({ ok: false, text: "", chiTietLoi: `invalid model selection (--model "${model}" --effort "${effort}"): --effort is not supported for model "${model}"` });
  assert.equal(a.thuLaiKhongEffort(loi("gemini-pro-orchestrator"), { model: "gemini-pro-orchestrator", effort: "high" }), false);
  assert.equal(a.daBoEffort({ model: "gemini-4-thu-lai", effort: "high" }), false);
  assert.equal(a.thuLaiKhongEffort(loi("gemini-4-thu-lai"), { model: "gemini-4-thu-lai", effort: "high" }), true);
  assert.equal(a.daBoEffort({ model: "gemini-4-thu-lai", effort: "high" }), true, "nhớ model đã từ chối");
  assert.ok(!a.xay(ctxAgy({ model: "gemini-4-thu-lai", effort: "high" })).thamSo.includes("--effort"));
  // Đã nhớ rồi thì không xin chạy lại nữa; không chọn mức nỗ lực thì cũng không.
  assert.equal(a.thuLaiKhongEffort(loi("gemini-4-thu-lai"), { model: "gemini-4-thu-lai", effort: "high" }), false);
  assert.equal(a.thuLaiKhongEffort(loi("gemini-4-khac"), { model: "gemini-4-khac", effort: "" }), false);
  // Mới thêm mức "max": model chỉ thiếu biến thể Max từ chối "max" thì lượt sau chọn "high" vẫn phải kèm --effort high.
  assert.equal(a.thuLaiKhongEffort(loi("gemini-4-khong-max", "max"), { model: "gemini-4-khong-max", effort: "max" }), true);
  assert.equal(a.daBoEffort({ model: "gemini-4-khong-max", effort: "max" }), true);
  assert.equal(a.daBoEffort({ model: "gemini-4-khong-max", effort: "high" }), false);
  assert.equal(layCo(a.xay(ctxAgy({ model: "gemini-4-khong-max", effort: "high" })).thamSo, "--effort"), "high");
  assert.ok(!a.xay(ctxAgy({ model: "gemini-4-khong-max", effort: "max" })).thamSo.includes("--effort"));
});

test("Hỏi Gemini qua agy với Orchestrator + mức Tối đa: chạy một lần không kèm --effort, nhãn tin bỏ mức đó, báo một dòng", async () => {
  const nhatKy = path.join(tam, "agy-orchestrator.log");
  const file = path.join(tam, "agy-orchestrator.js");
  // Như agy thật: model cấu hình cố định mà nhận --effort thì thoát lỗi ngay lúc khởi động.
  fs.writeFileSync(
    file,
    `const a=process.argv.slice(2);require("fs").appendFileSync(${JSON.stringify(nhatKy)},JSON.stringify(a)+"\\n");
const m=a.includes("--model")?a[a.indexOf("--model")+1]:"";const e=a.includes("--effort")?a[a.indexOf("--effort")+1]:"";
if(e&&/orchestrator/.test(m)){process.stderr.write('invalid model selection (--model "'+m+'" --effort "'+e+'"): --effort is not supported for model "'+m+'"\\n');process.exit(1);}
const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({event:"init",conversation_id:"c-o",init:{model:m||"mac-dinh"}});
o({event:"step_update",step_update:{conversation_id:"c-o",step_index:1,state:"DONE",step_type:"agent_response",text_delta:"Orchestrator trả lời "+(e?"có nỗ lực "+e:"không nỗ lực")}});
o({event:"result",result:{conversation_id:"c-o",status:"SUCCESS",response:""}});`,
  );
  const kq = await cli.hoi({
    id: "gemini",
    cauHinh: { engine: "agy", lenh: `${node} ${JSON.stringify(file)}`, model: "gemini-pro-orchestrator", effort: "max", thamSoThem: [] },
    phong: { id: "p-orchestrator", quyen: "chat", mayTinh: {}, thuMucThem: [] },
    phien: null,
    motLan: false,
    prompt: "Xin chào",
    thuMucApp: tam,
    onSuKien: () => {},
  });
  assert.deepEqual([kq.ok, kq.text, kq.effortBoQua], [true, "Orchestrator trả lời không nỗ lực", true], JSON.stringify(kq));
  assert.match(kq.thongBao, /^ℹ️ Orchestrator không cho chọn mức nỗ lực "Tối đa"/);
  assert.match(kq.thongBao, /Kết nối AI → Gemini → Nỗ lực → Mặc định/);
  assert.ok(!("chiTietLoi" in kq));
  const lan = fs.readFileSync(nhatKy, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lan.length, 1, "chỉ chạy một lần");
  assert.ok(!lan[0].includes("--effort"), JSON.stringify(lan[0]));
});
