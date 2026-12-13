// Kiểm thử cli.js khi app CLI chạy bằng API key (Ultraconnector): key chỉ vào đúng biến của công cụ đó cho lần chạy,
// DeepSeek chạy Claude Code trỏ tới cổng Anthropic của DeepSeek với thư mục cấu hình riêng, Gemini CLI / Antigravity bật
// chế độ API key, lỗi hết tiền / key sai trong lời báo của công cụ được nhận ra (loiApi). Dùng CLI giả, không gọi AI thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-cli-api-"));
const node = JSON.stringify(process.execPath);
const taoGia = (ten, code) => {
  const f = path.join(tam, `${ten}.js`);
  fs.writeFileSync(f, code);
  return `${node} ${JSON.stringify(f)}`;
};
const in1 = (o) => `process.stdout.write(JSON.stringify(${o})+"\\n");`;
const ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_EFFORT_LEVEL", "CODEX_API_KEY", "XTA_OPENAI_API_KEY", "GEMINI_API_KEY", "GEMINI_CLI_HOME"];
const inEnv = `const env=Object.fromEntries(${JSON.stringify(ENV)}.map(k=>[k,process.env[k]||null]));`;

// Claude giả: trả về args + biến môi trường quan trọng; prompt "het-tien" → lỗi Credit balance is too low.
const claudeGia = taoGia(
  "claude",
  `const a=process.argv.slice(2);let buf="";${inEnv}
process.stdin.on("data",d=>{buf+=d;const i=buf.indexOf("\\n");if(i<0)return;const m=JSON.parse(buf.slice(0,i));buf="";
${in1(`{type:"system",subtype:"init",session_id:"s1",model:env.ANTHROPIC_MODEL||"claude-opus-5-5"}`)}
if(m.message.content==="het-tien"){${in1(`{type:"result",subtype:"error_during_execution",is_error:true,result:"API Error: 400 Credit balance is too low to access the Anthropic API"}`)}process.exit(1);}
${in1(`{type:"result",subtype:"success",is_error:false,session_id:"s1",result:"OK "+JSON.stringify({a,env})}`)}
});process.stdin.on("end",()=>process.exit(0));`,
);
const codexGia = taoGia(
  "codex",
  `const a=process.argv.slice(2);${inEnv}let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{
${in1(`{type:"thread.started",thread_id:"th"}`)}
if(s.trim()==="het-tien"){${in1(`{type:"turn.failed",error:{message:"Quota exceeded. Check your plan and billing details."}}`)}process.exit(1);}
${in1(`{type:"item.completed",item:{id:"i",type:"agent_message",text:"OK "+JSON.stringify({a,env})}}`)}
${in1(`{type:"turn.completed",usage:{}}`)}});`,
);
const geminiGia = taoGia(
  "gemini",
  `const a=process.argv.slice(2);${inEnv}let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{
const f=env.GEMINI_CLI_HOME?require("path").join(env.GEMINI_CLI_HOME,".gemini","settings.json"):null;
const caiDat=f&&require("fs").existsSync(f)?JSON.parse(require("fs").readFileSync(f,"utf8")):null;
${in1(`{type:"init",session_id:"g",model:"auto"}`)}
${in1(`{type:"message",role:"assistant",content:"OK "+JSON.stringify({a,env,caiDat}),delta:true}`)}
${in1(`{type:"result",status:"success",stats:{}}`)}});`,
);
const agyGia = taoGia(
  "agy",
  `const a=process.argv.slice(2);${inEnv}const i=a.indexOf("--settings");const caiDat=i>=0?JSON.parse(require("fs").readFileSync(a[i+1],"utf8")):null;
${in1(`{event:"result",result:{conversation_id:"c",status:"SUCCESS",response:"OK "+JSON.stringify({a,env,caiDat})}}`)}`,
);

const doc = (kq) => JSON.parse(kq.text.replace(/^OK /, ""));
const hoi = (engine, lenh, them = {}) =>
  cli.hoi({
    id: them.id || "claude",
    cauHinh: { engine, lenh, model: them.model || "", effort: them.effort || "", thamSoThem: [] },
    phong: { id: them.phongId || "p1", quyen: them.quyen || "chat", mayTinh: them.mayTinh || {}, thuMucThem: [] },
    prompt: them.prompt || "Xin chào",
    thuMucApp: tam,
    motLan: true,
    khoaApi: them.khoaApi ?? null,
    onSuKien: () => {},
  });
const KHOA = "sk-thu-0123456789abcdef";

test("Claude Code + API key: ANTHROPIC_API_KEY chỉ cho lần chạy đó; gói tháng thì key thừa hưởng từ máy bị xóa", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-cua-may";
  process.env.ANTHROPIC_AUTH_TOKEN = "token-cua-may";
  try {
    const api = doc(await hoi("claude", claudeGia, { quyen: "sua", khoaApi: { ncc: "anthropic", khoa: KHOA, baseURL: null } }));
    assert.equal(api.env.ANTHROPIC_API_KEY, KHOA);
    assert.equal(api.env.ANTHROPIC_AUTH_TOKEN, null, "token của máy không được đè key");
    assert.equal(api.env.ANTHROPIC_BASE_URL, null);
    const goi = doc(await hoi("claude", claudeGia, { quyen: "sua" }));
    assert.equal(goi.env.ANTHROPIC_API_KEY, null);
    assert.equal(goi.env.ANTHROPIC_AUTH_TOKEN, null);
    // key của nhà cung cấp khác không lọt vào Claude Code
    const sai = doc(await hoi("claude", claudeGia, { quyen: "sua", khoaApi: { ncc: "openai", khoa: KHOA } }));
    assert.equal(sai.env.ANTHROPIC_API_KEY, null);
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
  }
});

test("DeepSeek: Claude Code trỏ tới cổng Anthropic của DeepSeek, key là AUTH_TOKEN, model / mức nỗ lực qua biến, cấu hình riêng", async () => {
  const kq = await hoi("deepseek", claudeGia, { id: "deepseek", quyen: "toan", model: "deepseek-v4-pro", effort: "max", mayTinh: { trinhDuyet: true }, khoaApi: { ncc: "deepseek", khoa: KHOA } });
  assert.equal(kq.ok, true, kq.text);
  const { a, env } = doc(kq);
  assert.equal(env.ANTHROPIC_BASE_URL, "https://api.deepseek.com/anthropic");
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, KHOA);
  assert.equal(env.ANTHROPIC_API_KEY, null);
  assert.equal(env.ANTHROPIC_MODEL, "deepseek-v4-pro[1m]");
  assert.equal(env.ANTHROPIC_DEFAULT_HAIKU_MODEL, "deepseek-flash");
  assert.equal(env.CLAUDE_CODE_EFFORT_LEVEL, "max");
  assert.equal(env.CLAUDE_CONFIG_DIR, path.join(tam, "deepseek-claude"));
  assert.ok(fs.existsSync(env.CLAUDE_CONFIG_DIR));
  assert.ok(!a.includes("--model") && !a.includes("--effort"), "model / mức nỗ lực đi qua biến môi trường");
  assert.ok(a.includes("--mcp-config"), "🌐 trình duyệt: có máy chủ MCP như Claude");
  assert.equal(a[a.indexOf("--permission-mode") + 1], "bypassPermissions");
  // Mặc định: Flash; ✏️ Sửa file + Plugin & kết nối: không dùng chế độ auto (cần model Claude)
  const md = doc(await hoi("deepseek", claudeGia, { id: "deepseek", quyen: "sua", khoaApi: { ncc: "deepseek", khoa: KHOA } }));
  assert.equal(md.env.ANTHROPIC_MODEL, "deepseek-flash[1m]");
  assert.equal(md.a[md.a.indexOf("--permission-mode") + 1], "acceptEdits");
});

test("DeepSeek không có key → lỗi rõ ràng, không chạy Claude Code (không bao giờ dùng đăng nhập Claude)", async () => {
  const kq = await hoi("deepseek", claudeGia, { id: "deepseek", quyen: "doc" });
  assert.equal(kq.ok, false);
  assert.match(kq.text, /API key DeepSeek/);
});

test("Codex + API key: CODEX_API_KEY (codex exec ưu tiên nó hơn đăng nhập ChatGPT)", async () => {
  const kq = await hoi("codex", codexGia, { id: "gpt", quyen: "doc", khoaApi: { ncc: "openai", khoa: KHOA } });
  assert.equal(doc(kq).env.CODEX_API_KEY, KHOA);
  assert.equal(doc(await hoi("codex", codexGia, { id: "gpt", quyen: "doc" })).env.CODEX_API_KEY, null);
});

test("Codex + địa chỉ API tùy chỉnh: nhà cung cấp riêng (Responses API), key qua biến XTA_OPENAI_API_KEY, không ở tham số", async () => {
  const kq = await hoi("codex", codexGia, { id: "gpt", quyen: "toan", model: "gpt-6.1-sol", khoaApi: { ncc: "openai", khoa: KHOA, baseURL: "https://api.trung-gian.com/v1" } });
  assert.equal(kq.ok, true, kq.text);
  const { a, env } = doc(kq);
  assert.deepEqual([env.XTA_OPENAI_API_KEY, env.CODEX_API_KEY], [KHOA, null]);
  const c = a.filter((x, i) => a[i - 1] === "-c");
  for (const x of ['model_provider="ultraconnector"', 'model_providers.ultraconnector.base_url="https://api.trung-gian.com/v1"', 'model_providers.ultraconnector.env_key="XTA_OPENAI_API_KEY"', 'model_providers.ultraconnector.wire_api="responses"', 'shell_environment_policy.exclude=["XTA_OPENAI_API_KEY","CODEX_API_KEY"]'])
    assert.ok(c.includes(x), x);
  assert.ok(!a.some((x) => x.includes(KHOA)), "key không nằm trong tham số dòng lệnh");
  assert.ok(a.indexOf("-o") < a.indexOf("-") && a.lastIndexOf("-c") < a.indexOf("-o"), "các -c đứng trước -o … -");
  assert.equal(a[a.indexOf("-m") + 1], "gpt-6.1-sol");
  // Không có địa chỉ: CODEX_API_KEY như cũ, vẫn chặn biến key xuống lệnh AI chạy; gói tháng: không đụng gì.
  const cu = doc(await hoi("codex", codexGia, { id: "gpt", quyen: "toan", khoaApi: { ncc: "openai", khoa: KHOA } }));
  assert.deepEqual([cu.env.CODEX_API_KEY, cu.env.XTA_OPENAI_API_KEY, cu.a.includes('model_provider="ultraconnector"')], [KHOA, null, false]);
  assert.ok(cu.a.includes('shell_environment_policy.exclude=["XTA_OPENAI_API_KEY","CODEX_API_KEY"]'));
  const goiThang = doc(await hoi("codex", codexGia, { id: "gpt", quyen: "toan" }));
  assert.ok(!goiThang.a.some((x) => /shell_environment_policy|model_provider/.test(x)));
});

test("Gemini CLI + API key: thư mục nhà riêng mỗi phòng, settings chọn gemini-api-key + máy chủ MCP trình duyệt", async () => {
  const kq = await hoi("gemini-cli", geminiGia, { id: "gemini", quyen: "doc", phongId: "phong/1", mayTinh: { trinhDuyet: true }, khoaApi: { ncc: "google", khoa: KHOA } });
  assert.equal(kq.ok, true, kq.text);
  const { env, caiDat } = doc(kq);
  assert.equal(env.GEMINI_API_KEY, KHOA);
  assert.equal(env.GEMINI_CLI_HOME, path.join(tam, "gemini-cli-api", "phong_1"));
  assert.deepEqual(caiDat.security, { auth: { selectedType: "gemini-api-key" } });
  assert.ok(caiDat.mcpServers?.["trinh-duyet"], "trình duyệt ghi vào settings người dùng (luôn được đọc)");
  // Chỉ trò chuyện: khóa công cụ cũng nằm trong settings đó
  const chat = doc(await hoi("gemini-cli", geminiGia, { id: "gemini", quyen: "chat", khoaApi: { ncc: "google", khoa: KHOA } }));
  assert.deepEqual(chat.caiDat.tools, { core: [] });
  const goi = doc(await hoi("gemini-cli", geminiGia, { id: "gemini", quyen: "doc" }));
  assert.equal(goi.env.GEMINI_API_KEY, null);
  assert.equal(goi.env.GEMINI_CLI_HOME, null);
});

test("Antigravity + API key: --settings riêng { modelProvider: gemini } + GEMINI_API_KEY", async () => {
  const kq = await hoi("agy", agyGia, { id: "gemini", quyen: "doc", khoaApi: { ncc: "google", khoa: KHOA } });
  assert.equal(kq.ok, true, kq.text);
  const { a, env, caiDat } = doc(kq);
  assert.deepEqual(caiDat, { modelProvider: "gemini" });
  assert.equal(env.GEMINI_API_KEY, KHOA);
  assert.ok(a.indexOf("--settings") < a.indexOf("-p"));
  const goi = doc(await hoi("agy", agyGia, { id: "gemini", quyen: "doc" }));
  assert.equal(goi.caiDat, null);
  assert.equal(goi.env.GEMINI_API_KEY, null);
});

test("Lỗi phía API trong lời báo của công cụ (chạy bằng key) → loiApi + lời giải thích đúng; gói tháng thì không gắn loiApi", async () => {
  const kq = await hoi("claude", claudeGia, { quyen: "sua", prompt: "het-tien", khoaApi: { ncc: "anthropic", khoa: KHOA } });
  assert.equal(kq.ok, false);
  assert.equal(kq.loiApi?.ma, "het-tien");
  assert.match(kq.text, /hết tiền/);
  const goi = await hoi("claude", claudeGia, { quyen: "sua", prompt: "het-tien" });
  assert.equal(goi.ok, false);
  assert.equal(goi.loiApi, undefined);
  const cx = await hoi("codex", codexGia, { id: "gpt", quyen: "doc", prompt: "het-tien", khoaApi: { ncc: "openai", khoa: KHOA } });
  assert.equal(cx.loiApi?.ma, "het-tien");
});

test("moTaEngine: nhà cung cấp API, DeepSeek chỉ API (không có Đăng nhập)", () => {
  const m = cli.moTaEngine();
  assert.deepEqual(
    Object.fromEntries(Object.entries(m).map(([k, e]) => [k, [e.ncc, e.chiApi, e.coDangNhap]])),
    { claude: ["anthropic", false, true], codex: ["openai", false, true], "gemini-cli": ["google", false, true], agy: ["google", false, true], deepseek: ["deepseek", true, false] },
  );
  assert.deepEqual(cli.AI_MAC_DINH.deepseek, { ten: "DeepSeek", engine: "deepseek", lenh: "", model: "", effort: "", thamSoThem: [], ketNoi: "api" });
  assert.ok(!m.deepseek.efforts.includes("ultracode"));
});

// ---------------------------------------------------------------- dịch vụ trung gian chỉ nhận app tương tác chính chủ
// Lời báo người dùng gặp thật (Codex CLI, key của một trang trung gian): app nhận ra và giải thích bằng tiếng Việt —
// KHÔNG giả danh app khác để lách.
const LOI_403 =
  "unexpected status 403 Forbidden: 本站 OpenAI 模型仅支持最新交互式官方编程客户端使用（Codex Desktop/TUI/VSCode、Codex CLI >=0.150、OpenCode 1.x/2.x、DeepSeek Harness、ZCode、pi/omp、Cursor、Kilo/Cline/Roo、Trae、GitHub Copilot、Grok CLI）。不支持 Claude Code 跨协议调用、旧版 Codex CLI (<0.150)、无头批处理（codex exec / Batch / SDK）及破坏缓存的客户端, url: https://api.xingchiapi.com/v1/responses, request id: 00dc9c3ea2f20a568db366a98fa91b96";
// "su-kien": lỗi qua sự kiện error + turn.failed (như codex exec --json); "stderr": chỉ in ra stderr rồi thoát mã 1.
const codex403 = taoGia(
  "codex-403",
  `const loi=${JSON.stringify(LOI_403)};let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{
if(s.trim()==="stderr"){process.stderr.write("2026-12-13T10:00:00Z ERROR codex_core: "+loi+"\\n");process.exit(1);}
${in1(`{type:"thread.started",thread_id:"th"}`)}
${in1(`{type:"turn.started"}`)}
${in1(`{type:"error",message:loi}`)}
${in1(`{type:"turn.failed",error:{message:loi}}`)}
process.exit(1);});`,
);
const hoiCodex403 = (prompt, khoaApi) => {
  const ghiChu = [];
  return cli
    .hoi({
      id: "gpt",
      cauHinh: { engine: "codex", lenh: codex403, model: "gpt-6.1-sol", effort: "", thamSoThem: [] },
      phong: { id: "p403", quyen: "sua", mayTinh: {}, thuMucThem: [] },
      prompt,
      thuMucApp: tam,
      motLan: true,
      khoaApi,
      onSuKien: (e) => e.loai === "ghi-chu" && ghiChu.push(e.text),
    })
    .then((kq) => ({ kq, ghiChu }));
};

test("Codex + key của trang trung gian chỉ nhận app chính chủ (403): loiApi chan-may-khach, người dùng thấy lời tiếng Việt thay vì nguyên văn tiếng Trung", async () => {
  const khoa = { ncc: "openai", khoa: KHOA, baseURL: "https://api.xingchiapi.com/v1" };
  for (const cach of ["su-kien", "stderr"]) {
    const { kq, ghiChu } = await hoiCodex403(cach, khoa);
    assert.equal(kq.ok, false);
    assert.equal(kq.loiApi?.ma, "chan-may-khach", `${cach}: ${kq.text}`);
    assert.match(kq.text, /^GPT: Máy chủ API api\.xingchiapi\.com chỉ cho các app tương tác chính chủ của nó dùng và từ chối cách Ultraconnector gọi \(codex exec \/ SDK\)/);
    assert.match(kq.text, /Máy chủ báo: "unexpected status 403 Forbidden: 本站/, "nguyên văn chỉ ở đuôi, đã cắt ngắn");
    // Ghi chú trong lúc chạy: tiếng Việt, một lần; không có ghi chú nào chỉ là nguyên văn tiếng Trung.
    assert.ok(!ghiChu.some((t) => t.startsWith("unexpected status 403")), JSON.stringify(ghiChu));
    if (cach === "su-kien") assert.equal(ghiChu.filter((t) => t.startsWith("Máy chủ API api.xingchiapi.com")).length, 1);
  }
  // Gói tháng (không có key): không gắn loiApi — lỗi giữ như cũ.
  const { kq: goi } = await hoiCodex403("su-kien", null);
  assert.equal(goi.loiApi, undefined);
});
