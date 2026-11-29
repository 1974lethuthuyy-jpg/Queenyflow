// Kiểm thử cli.js bằng các "CLI giả" (script node) thay cho Claude/Gemini/Codex thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-test-"));
const node = JSON.stringify(process.execPath);

function taoGia(ten, code) {
  const f = path.join(tam, `${ten}.js`);
  fs.writeFileSync(f, code);
  return `${node} ${JSON.stringify(f)}`;
}

const docStdin = `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>main(s));`;

const claudeGia = taoGia(
  "claude",
  `${docStdin}function main(s){const a=process.argv.slice(2);process.stdout.write(JSON.stringify({type:"result",is_error:false,result:"Xin chào! args="+JSON.stringify(a)+" key="+(process.env.ANTHROPIC_API_KEY||"none")+" len="+s.length}));}`,
);
const geminiGia = taoGia("gemini", `${docStdin}function main(s){console.log("Loaded cached credentials.");console.log(JSON.stringify({response:"Gemini đây: "+s.split("\\n")[0]}));}`);
const codexGia = taoGia(
  "codex",
  `${docStdin}function main(s){const a=process.argv.slice(2);const f=a[a.indexOf("--output-last-message")+1];require("fs").writeFileSync(f,"GPT trả lời: "+s.trim());console.log("[log] thinking...");}`,
);
const chuaDangNhap = taoGia("login", `console.error("Error: Not logged in. Please run /login");process.exit(1);`);
const hetLuot = taoGia("quota", `console.log(JSON.stringify({is_error:true,result:"Claude AI usage limit reached"}));process.exit(1);`);
const cham = taoGia("slow", `setTimeout(()=>console.log(JSON.stringify({result:"muộn"})),20000);`);

const hoi = (cauHinh, prompt, them = {}) =>
  cli.hoi({ id: them.id || "claude", cauHinh: { model: "", ...cauHinh }, prompt, thuMucApp: tam, maYeuCau: them.ma, thoiGianToiDaMs: them.ms });

test("Claude: đọc .result, xóa API key, bỏ --model rỗng, prompt qua stdin", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-gia";
  const kq = await hoi({ ...cli.AI_MAC_DINH.claude, lenh: claudeGia, model: "" }, "Chào cả nhà — có dấu “ngoặc” và 'nháy' & | > <");
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^Xin chào!/);
  assert.match(kq.text, /key=none/);
  assert.ok(!kq.text.includes('"--model"'), kq.text);
  assert.ok(kq.text.includes('"--tools",""'), kq.text);
  assert.match(kq.text, /len=\d+/);
});

test("Claude: giữ --model khi có giá trị", async () => {
  const kq = await hoi({ ...cli.AI_MAC_DINH.claude, lenh: claudeGia, model: "sonnet" }, "hi");
  assert.ok(kq.text.includes('"--model","sonnet"'), kq.text);
});

test("Gemini: bỏ qua dòng log, đọc .response", async () => {
  const kq = await hoi({ ...cli.AI_MAC_DINH.gemini, lenh: geminiGia, model: "auto" }, "Dòng đầu\nDòng hai", { id: "gemini" });
  assert.deepEqual(kq, { ok: true, text: "Gemini đây: Dòng đầu" });
});

test("Codex: đọc câu trả lời từ file --output-last-message", async () => {
  const kq = await hoi({ ...cli.AI_MAC_DINH.gpt, lenh: codexGia }, "Ping", { id: "gpt" });
  assert.deepEqual(kq, { ok: true, text: "GPT trả lời: Ping" });
});

test("Lỗi: chưa cài / chưa đăng nhập / hết lượt", async () => {
  const chuaCai = await hoi({ ...cli.AI_MAC_DINH.claude, lenh: "lenh-khong-ton-tai-xyz" }, "hi");
  assert.equal(chuaCai.ok, false);
  assert.match(chuaCai.text, /chưa được cài/);
  const dn = await hoi({ ...cli.AI_MAC_DINH.claude, lenh: chuaDangNhap }, "hi");
  assert.match(dn.text, /chưa đăng nhập/);
  const ql = await hoi({ ...cli.AI_MAC_DINH.claude, lenh: hetLuot }, "hi");
  assert.match(ql.text, /hết lượt/);
});

test("Dừng giữa chừng và quá thời gian", async () => {
  const p = hoi({ ...cli.AI_MAC_DINH.claude, lenh: cham }, "hi", { ma: "m1" });
  setTimeout(() => cli.dung("m1"), 300);
  const t0 = Date.now();
  const kq = await p;
  assert.equal(kq.daDung, true);
  assert.ok(Date.now() - t0 < 5000);
  const qua = await hoi({ ...cli.AI_MAC_DINH.claude, lenh: cham }, "hi", { ms: 500 });
  assert.match(qua.text, /quá lâu/);
});

test("kiemTra: có và không có công cụ", async () => {
  assert.equal((await cli.kiemTra({ lenh: node })).daCai, true);
  assert.equal((await cli.kiemTra({ lenh: "lenh-khong-ton-tai-xyz" })).daCai, false);
});
