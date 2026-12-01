// Kiểm thử cli.js bằng các "CLI giả" (script node) mô phỏng định dạng luồng sự kiện của Claude Code,
// Codex CLI, Gemini CLI và Antigravity CLI. Không gọi AI thật.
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

const in1 = (o) => `process.stdout.write(JSON.stringify(${o})+"\\n");`;

// Claude giả: đọc 1 dòng stream-json từ stdin, phát init → delta → assistant(tool_use) → tool_result → result.
const claudeGia = taoGia(
  "claude",
  `const a=process.argv.slice(2);let buf="";
if(a.includes("--resume")&&a[a.indexOf("--resume")+1]==="hong"){${in1(`{type:"result",subtype:"success",is_error:true,result:"No conversation found with session ID: hong"}`)}process.exit(1);}
process.stdin.on("data",d=>{buf+=d;const i=buf.indexOf("\\n");if(i<0)return;const m=JSON.parse(buf.slice(0,i));buf="__done__";
const sid=a.includes("--resume")?a[a.indexOf("--resume")+1]:(a[a.indexOf("--session-id")+1]||"none");
${in1(`{type:"system",subtype:"init",session_id:sid,model:"claude-opus-5-5",effort:"high",permissionMode:"default"}`)}
${in1(`{type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"Đang "}}}`)}
${in1(`{type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"đọc."}}}`)}
${in1(`{type:"assistant",message:{content:[{type:"text",text:"Đang đọc."},{type:"tool_use",id:"t1",name:"Read",input:{file_path:"/x/a.txt"}}]}}`)}
${in1(`{type:"user",message:{content:[{type:"tool_result",tool_use_id:"t1",content:"abc",is_error:false}]}}`)}
${in1(`{type:"result",subtype:"success",is_error:false,session_id:sid,result:"XONG args="+JSON.stringify(a)+" key="+(process.env.ANTHROPIC_API_KEY||"none")+" prompt="+m.message.content}`)}
});process.stdin.on("end",()=>process.exit(0));`,
);

// Codex giả: đọc hết stdin, phát JSONL, ghi -o.
const codexGia = taoGia(
  "codex",
  `const a=process.argv.slice(2);let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{
${in1(`{type:"thread.started",thread_id:"th-1"}`)}
${in1(`{type:"item.started",item:{id:"item_0",type:"command_execution",command:"ls",status:"in_progress"}}`)}
${in1(`{type:"item.completed",item:{id:"item_0",type:"command_execution",command:"ls",aggregated_output:"a.txt",exit_code:0,status:"completed"}}`)}
${in1(`{type:"item.completed",item:{id:"item_1",type:"agent_message",text:"GPT xong: "+s.trim()+" args="+JSON.stringify(a)}}`)}
${in1(`{type:"turn.completed",usage:{}}`)}
const o=a[a.indexOf("-o")+1];if(o)require("fs").writeFileSync(o,"tu file");});`,
);

// Gemini CLI giả.
const geminiGia = taoGia(
  "gemini",
  `const a=process.argv.slice(2);let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{
${in1(`{type:"init",session_id:"g-1",model:"auto"}`)}
${in1(`{type:"message",role:"assistant",content:"Để mình xem. ",delta:true}`)}
${in1(`{type:"tool_use",tool_name:"read_file",tool_id:"r1",parameters:{file_path:"a.txt"}}`)}
${in1(`{type:"tool_result",tool_id:"r1",status:"success",output:"abc"}`)}
${in1(`{type:"message",role:"assistant",content:"Gemini xong. env="+(process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH?require("fs").readFileSync(process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH,"utf8"):"none")+" args="+JSON.stringify(a),delta:true}`)}
${in1(`{type:"result",status:"success",stats:{}}`)}
});`,
);

// Antigravity giả: prompt trong argv sau -p, stdin đóng; ghi thời điểm chạy để kiểm tra hàng chờ.
const nhatKyAgy = path.join(tam, "agy-log.txt");
const agyGia = taoGia(
  "agy",
  `const a=process.argv.slice(2);const fs=require("fs");fs.appendFileSync(${JSON.stringify(nhatKyAgy)},"start "+Date.now()+"\\n");
setTimeout(()=>{fs.appendFileSync(${JSON.stringify(nhatKyAgy)},"end "+Date.now()+"\\n");
const p=a[a.indexOf("-p")+1];
if(p==="nhieu-dong"){process.stdout.write(JSON.stringify({conversation_id:"c-9",status:"SUCCESS",response:"nhiều dòng ok"},null,2));return;}
${in1(`{type:"init",model:"gemini-4-argon"}`)}
${in1(`{type:"step_update",tool_info:{name:"read_file",parameters:{path:"a.txt"},output:"x"}}`)}
${in1(`{type:"result",conversation_id:"c-1",status:"SUCCESS",response:"AGY: "+p+" args="+JSON.stringify(a)}`)}
},250);`,
);

const cham = taoGia("slow", `setTimeout(()=>{},60000);process.stdin.resume();`);

const hoi = (engine, lenh, them = {}) =>
  cli.hoi({
    id: them.id || "claude",
    cauHinh: { engine, lenh, model: them.model || "", effort: them.effort || "", thamSoThem: [] },
    phong: { id: "p1", quyen: them.quyen || "chat", mayTinh: them.mayTinh || {}, thuMuc: them.thuMuc, thuMucThem: [], dungKetNoi: !!them.dungKetNoi },
    phien: them.phien || null,
    motLan: !!them.motLan,
    prompt: them.prompt || "Xin chào",
    thuMucApp: tam,
    maYeuCau: them.ma,
    thoiGianToiDaMs: them.ms,
    onSuKien: them.onSuKien || (() => {}),
  });

test("Claude: stream-json vào/ra, sự kiện trực tiếp, xóa API key, chế độ chat tắt công cụ", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-gia";
  const suKien = [];
  const kq = await hoi("claude", claudeGia, { prompt: "Chào “bạn” & | <x>", onSuKien: (e) => suKien.push(e) });
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^XONG/);
  assert.match(kq.text, /key=none/);
  assert.match(kq.text, /prompt=Chào “bạn” & \| <x>/);
  const args = JSON.parse(/args=(\[.*?\]) key=/.exec(kq.text)[1]);
  assert.deepEqual(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2), ["--tools", ""]);
  assert.ok(args.includes("--disallowedTools"));
  assert.ok(args.includes("--strict-mcp-config"), "chế độ chat không được nạp MCP người dùng");
  assert.ok(args.includes("--session-id"));
  assert.ok(kq.phien && kq.phien !== "none");
  assert.equal(kq.model, "claude-opus-5-5");
  assert.ok(suKien.some((e) => e.loai === "chu" && e.text.includes("Đang đọc.")));
  const buoc = suKien.filter((e) => e.loai === "buoc" && e.id === "t1");
  assert.equal(buoc[0].trangThai, "dang");
  assert.equal(buoc[0].ten, "Đọc file");
  assert.equal(buoc.at(-1).trangThai, "xong");
});

test("Claude: model/effort, toàn quyền, MCP máy tính, nối phiên, một lần", async () => {
  const kq = await hoi("claude", claudeGia, { model: "opus", effort: "max", quyen: "toan", mayTinh: { trinhDuyet: true, manHinh: true }, phien: "abc" });
  const args = JSON.parse(/args=(\[.*?\]) key=/.exec(kq.text)[1]);
  const lay = (co) => args[args.indexOf(co) + 1];
  assert.equal(lay("--model"), "opus");
  assert.equal(lay("--effort"), "max");
  assert.equal(lay("--permission-mode"), "bypassPermissions");
  assert.equal(lay("--resume"), "abc");
  assert.ok(args.includes("--mcp-config"));
  const sua = await hoi("claude", claudeGia, { quyen: "sua", mayTinh: { trinhDuyet: true } });
  const a2 = JSON.parse(/args=(\[.*?\]) key=/.exec(sua.text)[1]);
  assert.equal(a2[a2.indexOf("--permission-mode") + 1], "acceptEdits");
  assert.ok(a2.includes("Skill"), "skill của người dùng phải dùng được");
  assert.ok(a2.includes("mcp__trinh-duyet__*"));
  const ketNoi = await hoi("claude", claudeGia, { quyen: "sua", dungKetNoi: true });
  const ak = JSON.parse(/args=(\[.*?\]) key=/.exec(ketNoi.text)[1]);
  assert.equal(ak[ak.indexOf("--permission-mode") + 1], "auto", "Plugin & kết nối ở mức Sửa file dùng chế độ auto");
  const motLan = await hoi("claude", claudeGia, { motLan: true, phien: "abc" });
  const a3 = JSON.parse(/args=(\[.*?\]) key=/.exec(motLan.text)[1]);
  assert.ok(a3.includes("--no-session-persistence"));
  assert.ok(!a3.includes("--resume"));
});

test("MCP: Windows-MCP dưới mức toàn quyền bị loại PowerShell/Registry/FileSystem; chat thì không có MCP", () => {
  const d = cli.mayChuMcp({ quyen: "sua", mayTinh: { trinhDuyet: true, manHinh: true }, phongId: "p/../x" }, tam);
  assert.ok(d["trinh-duyet"] && d["man-hinh"]);
  assert.equal(d["man-hinh"].env.WINDOWS_MCP_EXCLUDE_TOOLS, "PowerShell,Registry,FileSystem,App,Process,Shortcut");
  assert.ok(d["trinh-duyet"].args.join(" ").includes(path.join(tam, "trinh-duyet", "px")));
  const toan = cli.mayChuMcp({ quyen: "toan", mayTinh: { manHinh: true } }, tam);
  assert.equal(toan["man-hinh"].env.WINDOWS_MCP_EXCLUDE_TOOLS, undefined);
  assert.deepEqual(cli.mayChuMcp({ quyen: "chat", mayTinh: { trinhDuyet: true } }, tam), {});
});

test("Claude: phiên hỏng → loiPhien để app thử lại phiên mới", async () => {
  const kq = await hoi("claude", claudeGia, { phien: "hong" });
  assert.equal(kq.ok, false);
  assert.equal(kq.loiPhien, true);
});

test("Codex: JSONL, bước lệnh, câu trả lời cuối, cờ sandbox theo mức quyền", async () => {
  const suKien = [];
  const kq = await hoi("codex", codexGia, { id: "gpt", quyen: "sua", effort: "high", model: "gpt-6.2-sol", prompt: "Ping", onSuKien: (e) => suKien.push(e) });
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^GPT xong: Ping/);
  assert.equal(kq.phien, "th-1");
  const args = JSON.parse(/args=(\[.*\])$/.exec(kq.text)[1]);
  assert.equal(args[args.indexOf("-s") + 1], "workspace-write");
  assert.ok(args.includes('model_reasoning_effort="high"'));
  assert.equal(args.at(-1), "-");
  assert.ok(suKien.some((e) => e.loai === "buoc" && e.trangThai === "xong" && e.moTa === "ls"));
  const tiep = await hoi("codex", codexGia, { id: "gpt", quyen: "toan", phien: "th-1", prompt: "Tiếp" });
  const a2 = JSON.parse(/args=(\[.*\])$/.exec(tiep.text)[1]);
  assert.ok(a2.includes("--dangerously-bypass-approvals-and-sandbox"));
  assert.ok(a2.indexOf("-C") < a2.indexOf("resume"), "cờ -C phải đứng trước resume");
  assert.equal(a2[a2.indexOf("resume") + 1], "th-1");
  const chat = await hoi("codex", codexGia, { id: "gpt", quyen: "chat", motLan: true });
  const a3 = JSON.parse(/args=(\[.*\])$/.exec(chat.text)[1]);
  for (const f of ["shell_tool", "apps", "plugins", "computer_use", "browser_use", "multi_agent"]) assert.ok(a3.includes(`features.${f}=false`), f);
  assert.ok(a3.includes("--ignore-user-config"), "chế độ chat phải bỏ MCP/plugin của người dùng");
  assert.ok(a3.includes("--ephemeral"));
});

test("Gemini CLI: stream-json, văn bản sau công cụ cuối, file cài đặt riêng cho chat/effort", async () => {
  const kq = await hoi("gemini-cli", geminiGia, { id: "gemini", quyen: "chat", effort: "low" });
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^Gemini xong\./);
  assert.match(kq.text, /"core":\[\]/);
  assert.match(kq.text, /"thinkingLevel":"LOW"/);
  assert.match(kq.text, /"--allowed-mcp-server-names","__phong_chat_khong_mcp__"/);
  assert.equal(kq.phien, "g-1");
});

test("Antigravity: prompt qua -p, đọc result, JSON nhiều dòng, chế độ theo mức quyền", async () => {
  const kq = await hoi("agy", agyGia, { id: "gemini", quyen: "sua", prompt: "câu hỏi" });
  assert.equal(kq.ok, true, kq.text);
  assert.match(kq.text, /^AGY: câu hỏi/);
  assert.equal(kq.phien, "c-1");
  const args = JSON.parse(/args=(\[.*\])$/.exec(kq.text)[1]);
  assert.equal(args[args.indexOf("--mode") + 1], "accept-edits");
  const nhieu = await hoi("agy", agyGia, { id: "gemini", prompt: "nhieu-dong" });
  assert.equal(nhieu.text, "nhiều dòng ok");
  assert.equal(nhieu.phien, "c-9");
});

test("Antigravity: chạy lần lượt (hàng chờ) và hủy được yêu cầu đang chờ", async () => {
  fs.rmSync(nhatKyAgy, { force: true });
  const p1 = hoi("agy", agyGia, { id: "gemini", ma: "q1" });
  const p2 = hoi("agy", agyGia, { id: "gemini", ma: "q2" });
  const p3 = hoi("agy", agyGia, { id: "gemini", ma: "q3" });
  const t0 = Date.now();
  cli.dung("q3");
  const k3som = await p3;
  assert.ok(Date.now() - t0 < 100, "yêu cầu đang chờ phải dừng ngay, không đợi lượt trước");
  const [k1, k2, k3] = await Promise.all([p1, p2, Promise.resolve(k3som)]);
  assert.equal(k1.ok, true);
  assert.equal(k2.ok, true);
  assert.equal(k3.daDung, true);
  const dong = fs.readFileSync(nhatKyAgy, "utf8").trim().split("\n");
  assert.deepEqual(dong.map((d) => d.split(" ")[0]), ["start", "end", "start", "end"], "không được chạy chồng nhau");
});

test("Dừng giữa chừng và quá thời gian", async () => {
  const p = hoi("codex", cham, { id: "gpt", ma: "m1" });
  setTimeout(() => cli.dung("m1"), 300);
  const t0 = Date.now();
  const kq = await p;
  assert.equal(kq.daDung, true);
  assert.ok(Date.now() - t0 < 5000);
  const qua = await hoi("codex", cham, { id: "gpt", ms: 500 });
  assert.match(qua.text, /quá lâu/);
});

test("Lỗi: chưa cài / thư mục không tồn tại", async () => {
  const chuaCai = await hoi("claude", "lenh-khong-ton-tai-xyz");
  assert.equal(chuaCai.ok, false);
  assert.match(chuaCai.text, /chưa được cài/);
  assert.match(chuaCai.text, /Cài đặt.*Thử kết nối/, "hướng dẫn: bấm Cài đặt rồi Thử kết nối");
  const thuMuc = await hoi("claude", claudeGia, { thuMuc: path.join(tam, "khong-co") });
  assert.match(thuMuc.text, /không còn tồn tại/);
});

test("giaiLenh/tachLenh và kiemTra", async () => {
  assert.deepEqual(cli.tachLenh(`node "a b.js" --x 'y z'`), ["node", "a b.js", "--x", "y z"]);
  const g = cli.giaiLenh(`${node} x.js`);
  assert.equal(g.file, process.execPath);
  assert.deepEqual(g.thamSoDau, ["x.js"]);
  assert.equal((await cli.kiemTra({ engine: "claude", lenh: node })).daCai, true);
  assert.equal((await cli.kiemTra({ engine: "claude", lenh: "lenh-khong-ton-tai-xyz" })).daCai, false);
});

test("kiemTra phân biệt: không tìm thấy lệnh / tìm thấy mà chạy lỗi (kèm dòng lỗi ngắn) / đã cài", async () => {
  const khong = await cli.kiemTra({ engine: "claude", lenh: "lenh-khong-ton-tai-xyz" });
  assert.equal(khong.daCai, false);
  assert.equal(khong.khongThay, true, JSON.stringify(khong));
  // Có file, nhưng --version báo lỗi (vd. thiếu Git for Windows, bản hỏng): không được nói "chưa cài".
  const hong = taoGia(
    "cc-hong",
    `process.stderr.write("\\x1b[31mError:\\x1b[0m Claude Code on Windows requires git-bash (https://git-scm.com/downloads/win).\\nchi tiet dong 2\\n");process.exit(1);`,
  );
  const loi = await cli.kiemTra({ engine: "claude", lenh: hong });
  assert.equal(loi.daCai, false);
  assert.equal(loi.khongThay, false, JSON.stringify(loi));
  assert.equal(loi.loi, "Error: Claude Code on Windows requires git-bash (https://git-scm.com/downloads/win).", "dòng lỗi đầu, bỏ mã màu");
  assert.ok(loi.duongDan, "kèm file đã thử");
  // Thoát mã ≠ 0 mà không in gì: vẫn có lời báo.
  const imLang = await cli.kiemTra({ engine: "claude", lenh: taoGia("cc-im", "process.exit(3);") });
  assert.equal(imLang.khongThay, false);
  assert.match(imLang.loi, /mã 3/);
  const tot = await cli.kiemTra({ engine: "claude", lenh: taoGia("cc-tot", `console.log("2.1.400 (Claude Code)");`) });
  assert.deepEqual([tot.daCai, tot.phienBan, tot.khongThay, tot.loi], [true, "2.1.400 (Claude Code)", false, ""]);
});

test("kiemTra: file có thật nhưng lệnh/trình thông dịch bên trong không có (mã 127, 9009) → 'tìm thấy mà chạy lỗi', kèm dòng lỗi", async () => {
  // vd. shim gọi node mà máy chưa có Node.js, file .bat tự viết gọi chương trình đã gỡ: file app tìm được vẫn ở đó
  // (title "File đã thử: …"), nên không được nói "Chưa thấy … trên máy" (HUONG-DAN: "Chưa thấy" = không tìm ra file).
  const thieu = taoGia("cc-thieu-ben-trong", `process.stderr.write("/usr/bin/env: 'node': No such file or directory\\n");process.exit(127);`);
  const kq = await cli.kiemTra({ engine: "claude", lenh: thieu });
  assert.equal(kq.daCai, false);
  assert.equal(kq.khongThay, false, JSON.stringify(kq));
  assert.equal(kq.loi, "/usr/bin/env: 'node': No such file or directory");
  assert.ok(kq.duongDan);
});

test("kiemTra: file có thật nhưng không khởi chạy được (ENOENT vì trình thông dịch trong #! không có) → 'tìm thấy mà chạy lỗi'", async () => {
  const f = path.join(tam, "cc-thong-dich-mat");
  fs.writeFileSync(f, "#!/khong/co/trinh-thong-dich-nay\necho 2.1.400\n");
  fs.chmodSync(f, 0o755);
  const kq = await cli.kiemTra({ engine: "claude", lenh: f });
  assert.equal(kq.daCai, false);
  assert.equal(kq.khongThay, false, JSON.stringify(kq));
  assert.match(kq.loi, /ENOENT/);
  assert.equal(kq.duongDan, f);
  // File không có thật (đường dẫn hay tên lệnh) thì vẫn là "không thấy".
  assert.equal((await cli.kiemTra({ engine: "claude", lenh: path.join(tam, "khong-co", "claude") })).khongThay, true);
  assert.equal((await cli.kiemTra({ engine: "claude", lenh: "lenh-khong-co-xyz-123" })).khongThay, true);
});

test("Shim npm (Codex / Gemini CLI) tìm thấy nhưng máy không có Node.js: báo thiếu Node.js, không nói 'Chưa thấy' / 'chưa được cài'", async () => {
  // Windows: shim codex.cmd có, node.exe không thấy ở đâu → giaiShim trả { file: "node", thamSoDau: [codex.js] }.
  const js = path.join(tam, "codex-can-node.js");
  fs.writeFileSync(js, "console.log('codex-cli 0.150.0')");
  const rong = fs.mkdtempSync(path.join(tam, "khong-co-node-"));
  const pathCu = process.env.PATH;
  process.env.PATH = rong;
  try {
    const kq = await cli.kiemTra({ engine: "codex", lenh: `node ${JSON.stringify(js)}` });
    assert.equal(kq.daCai, false);
    assert.equal(kq.khongThay, false, JSON.stringify(kq));
    assert.match(kq.loi, /chưa có Node\.js/);
    assert.equal(kq.duongDan, js, "hover: file của công cụ, không phải 'node'");
    // Lượt chat / Thử kết nối: "spawn node ENOENT" được giải thích là thiếu Node.js (Cài đặt bằng npm cũng cần Node.js).
    const chat = await hoi("codex", `node ${JSON.stringify(js)}`);
    assert.equal(chat.ok, false);
    assert.match(chat.text, /chưa có Node\.js/);
    assert.match(chat.text, /nodejs\.org/);
    assert.doesNotMatch(chat.text, /chưa được cài/);
    // Lệnh khác không có: vẫn "chưa được cài"; lệnh "node" không kèm script: vẫn "không thấy".
    assert.match((await hoi("codex", "lenh-khong-co-abc")).text, /chưa được cài/);
    assert.equal((await cli.kiemTra({ engine: "codex", lenh: "node" })).khongThay, true);
  } finally {
    process.env.PATH = pathCu;
  }
});

test("kiemTra: chương trình in không ngừng (chọn nhầm file) không làm bộ nhớ của app phình theo", async () => {
  // 60 MB ra stdout rồi thoát lỗi. Giữ hết thì tiến trình phình thêm hơn 150 MB; chỉ giữ phần đầu thì vài MB.
  const lu = taoGia("cc-lu", `const b=Buffer.alloc(1<<20,97);let n=0;const g=()=>{while(n<60){n++;if(!process.stdout.write(b))return process.stdout.once("drain",g);}process.exit(1);};g();`);
  const truoc = process.memoryUsage().rss;
  const kq = await cli.kiemTra({ engine: "claude", lenh: lu });
  const tang = (process.memoryUsage().rss - truoc) / 1e6;
  assert.equal(kq.daCai, false);
  assert.equal(kq.khongThay, false);
  assert.equal(kq.phienBan, "a".repeat(80));
  assert.ok(tang < 60, `bộ nhớ tăng ${Math.round(tang)} MB`);
});

test("Lỗi thiếu Git for Windows của Claude Code: giải thích bằng tiếng Việt, chỉ chỗ tải", async () => {
  const thieuGit = taoGia(
    "cc-thieu-git",
    `process.stderr.write("Claude Code on Windows requires git-bash (https://git-scm.com/downloads/win). If installed but not in PATH, set environment variable pointing to your bash.exe, similar to: CLAUDE_CODE_GIT_BASH_PATH=C:\\\\Program Files\\\\Git\\\\bin\\\\bash.exe\\n");process.exit(1);`,
  );
  const kq = await hoi("claude", thieuGit);
  assert.equal(kq.ok, false);
  assert.match(kq.text, /Git for Windows/);
  assert.match(kq.text, /https:\/\/git-scm\.com\/downloads\/win/);
  assert.doesNotMatch(kq.text, /chưa được cài/, "không nhầm thành chưa cài Claude Code");
});

test("Lỗi shell của Claude Code trên Windows: Git for Windows là tùy chọn (từ 2.1.120) — giải thích đúng từng trường hợp", async () => {
  const loiCua = async (ten, stderr) => {
    const f = taoGia(ten, `process.stderr.write(${JSON.stringify(stderr)});process.exit(1);`);
    const kq = await hoi("claude", f);
    assert.equal(kq.ok, false);
    return kq.text;
  };
  // (a) Bản hiện tại (nguyên văn trong Claude Code 2.1.332): không thấy cả PowerShell lẫn Git Bash.
  const moi = await loiCua(
    "cc-shell-moi",
    "Claude Code on Windows requires either Git for Windows (for bash) or PowerShell. Install one of:\n  - Git for Windows: https://git-scm.com/downloads/win\n  - PowerShell 7: https://aka.ms/powershell\nOr set CLAUDE_CODE_GIT_BASH_PATH to your bash.exe location.\n",
  );
  assert.match(moi, /PowerShell/);
  assert.ok(moi.includes("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\"), moi);
  assert.match(moi, /https:\/\/aka\.ms\/powershell/);
  assert.match(moi, /Git for Windows/);
  assert.match(moi, /\*\*Thử kết nối\*\*/);
  assert.doesNotMatch(moi, /cần \*\*Git for Windows\*\*|chưa được cài|bản Claude Code này cũ/i, moi);
  // (b) Bản cũ (trước 2.1.120) còn đòi Git: lên bản mới (không cần Git) hoặc cài Git.
  const cu = await loiCua(
    "cc-shell-cu",
    "Claude Code on Windows requires git-bash (https://git-scm.com/downloads/win). If installed but not in PATH, set environment variable pointing to your bash.exe, similar to: CLAUDE_CODE_GIT_BASH_PATH=C:\\Program Files\\Git\\bin\\bash.exe\n",
  );
  assert.match(cu, /trước 2\.1\.120/);
  assert.match(cu, /\*\*Cài đặt\*\*/);
  assert.match(cu, /Git for Windows/);
  assert.match(cu, /https:\/\/git-scm\.com\/downloads\/win/);
  assert.doesNotMatch(cu, /chưa được cài|PowerShell lẫn/, cu);
  // (c) Biến CLAUDE_CODE_GIT_BASH_PATH trỏ tới file không có (bản trước 2.1.219 dừng hẳn): sửa / xóa biến, không phải cài Git.
  const bien = await loiCua("cc-shell-bien", 'Claude Code was unable to find CLAUDE_CODE_GIT_BASH_PATH path "D:\\Git\\bin\\bash.exe"\n');
  assert.match(bien, /CLAUDE_CODE_GIT_BASH_PATH/);
  assert.match(bien, /settings\.json/);
  assert.match(bien, /tắt hẳn app/);
  assert.doesNotMatch(bien, /git-scm\.com|chưa được cài|trước 2\.1\.120/, bien);
  // Dòng nhắc tới biến đó trong lỗi KHÁC (vd. cảnh báo bị bỏ qua) không che lời giải thích đúng (chưa đăng nhập).
  const dangNhap = await loiCua("cc-shell-canh-bao", 'warn: CLAUDE_CODE_GIT_BASH_PATH "D:\\x\\git-bash.exe" is not bash.exe; ignoring it\nInvalid API key · Please run /login\n');
  assert.match(dangNhap, /chưa đăng nhập/);
  assert.doesNotMatch(dangNhap, /Git/);
});

test("Đăng nhập Claude Code: bản cũ chưa có 'claude auth login' (trước 2.1.41) thì mở chính Claude Code; bản mới / chưa rõ bản giữ 'claude auth login'", async () => {
  // "claude" giả trong một thư mục đứng đầu PATH (lệnh mặc định, không tự đặt đường dẫn).
  const thuMuc = fs.mkdtempSync(path.join(tam, "dang-nhap-"));
  const f = path.join(thuMuc, "claude");
  const datBan = (ban) => {
    fs.writeFileSync(f, `#!/bin/sh\necho "${ban} (Claude Code)"\n`);
    fs.chmodSync(f, 0o755);
  };
  const pathCu = process.env.PATH;
  process.env.PATH = `${thuMuc}${path.delimiter}${pathCu}`;
  try {
    datBan("2.1.40");
    const cc = { engine: "claude", lenh: "" };
    assert.equal(cli.cuaSoLenh("dang-nhap", cc).lenh, "claude auth login", "chưa rõ bản: giữ lệnh mới");
    assert.equal((await cli.kiemTra(cc)).phienBan, "2.1.40 (Claude Code)");
    const cu = cli.cuaSoLenh("dang-nhap", cc);
    assert.equal(cu.lenh, "claude");
    assert.match(cu.tieuDe, /\/login/);
    assert.ok(!/"/.test(cu.tieuDe), "tiêu đề nằm trong start \"…\" của cmd.exe");
    assert.equal(cli.cuaSoLenh("dang-nhap", { engine: "claude", lenh: "claude" }).lenh, "claude", "lệnh = tên mặc định cũng vậy");
    // Lệnh tự đặt: như cũ (mở chính lệnh đó); Mở terminal không đổi.
    assert.equal(cli.cuaSoLenh("dang-nhap", { engine: "claude", lenh: f }).lenh, f);
    assert.equal(cli.cuaSoLenh("terminal", cc).lenh, "claude");
    datBan("2.1.41");
    await cli.kiemTra(cc);
    assert.equal(cli.cuaSoLenh("dang-nhap", cc).lenh, "claude auth login");
    datBan("10.0.0");
    await cli.kiemTra(cc);
    assert.equal(cli.cuaSoLenh("dang-nhap", cc).lenh, "claude auth login");
    // Đọc phiên bản lỗi (không còn chạy được): quên bản cũ đã biết → chưa rõ bản → giữ lệnh mới.
    datBan("2.1.12");
    await cli.kiemTra(cc);
    assert.equal(cli.cuaSoLenh("dang-nhap", cc).lenh, "claude");
    fs.writeFileSync(f, "#!/bin/sh\nexit 3\n");
    assert.equal((await cli.kiemTra(cc)).daCai, false);
    assert.equal(cli.cuaSoLenh("dang-nhap", cc).lenh, "claude auth login");
    // Codex / Gemini không bị ảnh hưởng.
    assert.equal(cli.cuaSoLenh("dang-nhap", { engine: "codex" }).lenh, "codex login");
  } finally {
    process.env.PATH = pathCu;
  }
});

test("moTaEngine có đủ 4 engine với model và mức nỗ lực", () => {
  const m = cli.moTaEngine();
  for (const k of ["claude", "codex", "gemini-cli", "agy"]) {
    assert.ok(m[k].models.length >= 1, k);
    assert.ok(Array.isArray(m[k].efforts), k);
  }
  assert.equal(m.agy.khongMayTinh, true);
});

test("Gợi ý file chạy trên Windows (nút Chọn file…) đúng với cách cài từng công cụ", () => {
  const m = cli.moTaEngine();
  // Gemini CLI chỉ cài bằng npm (không có gemini.exe); Codex cài bằng nút Cài đặt (npm) là codex.cmd.
  assert.deepEqual(
    Object.fromEntries(Object.entries(m).map(([k, e]) => [k, e.tenFileWindows])),
    { claude: "claude.exe", codex: "codex.cmd hoặc codex.exe", "gemini-cli": "gemini.cmd", agy: "agy.exe" },
  );
  for (const [k, e] of Object.entries(cli.ENGINE)) {
    if (/^npm /.test(e.caiDat)) assert.match(e.tenFileWindows, new RegExp(`\\b${e.lenh}\\.cmd\\b`), `${k}: cài bằng npm thì có ${e.lenh}.cmd`);
    else assert.match(e.tenFileWindows, new RegExp(`^${e.lenh}\\.exe`), k);
  }
});

// ---------------------------------------------------------------- các lỗi từ đợt soát (cli-engines)
test("Codex: lỗi luồng tạm thời (Reconnecting) không vứt câu trả lời đã xong", async () => {
  const codex = taoGia(
    "codex-reconnect",
    `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({type:"thread.started",thread_id:"t"});o({type:"error",message:"Reconnecting... 1/5 (stream disconnected)"});
o({type:"item.completed",item:{id:"i",type:"agent_message",text:"Xong rồi"}});o({type:"turn.completed"});});`,
  );
  const ghiChu = [];
  const kq = await hoi("codex", codex, { id: "gpt", onSuKien: (e) => e.loai === "ghi-chu" && ghiChu.push(e.text) });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Xong rồi");
  assert.match(ghiChu.join(" "), /Reconnecting/);
});

test("Tiếng Việt không bị vỡ khi một ký tự bị cắt đôi giữa hai gói dữ liệu", async () => {
  const claude = taoGia(
    "claude-utf8",
    `let b="";process.stdin.on("data",d=>{b+=d;if(!b.includes("\\n")||b==="x")return;b="x";
const dong=Buffer.from(JSON.stringify({type:"result",subtype:"success",is_error:false,result:"một hai ba Việt Nam"})+"\\n","utf8");
const cat=dong.indexOf(Buffer.from("ộ","utf8"))+1; process.stdout.write(dong.subarray(0,cat)); setTimeout(()=>process.stdout.write(dong.subarray(cat)),50);});
process.stdin.on("end",()=>process.exit(0));`,
  );
  const kq = await hoi("claude", claude);
  assert.equal(kq.text, "một hai ba Việt Nam");
});

test("Nhận ra phiên hỏng của Codex và Antigravity để mở phiên mới", () => {
  for (const t of ['Error: thread/resume: no rollout found for thread id 019a-x', "session 019a is archived and cannot be resumed", 'conversation "c-1" not found', "No conversation found with session ID: x"]) {
    assert.ok(cli.LOI_PHIEN.test(t), t);
  }
  assert.ok(!cli.LOI_PHIEN.test("Rate limit reached"));
});

test("CLI in kết quả xong mà không tự thoát: giữ câu trả lời, không coi là quá giờ", async () => {
  process.env.PCA_CHO_THOAT_MS = "300";
  const codex = taoGia(
    "codex-khong-thoat",
    `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({type:"thread.started",thread_id:"t"});o({type:"item.completed",item:{id:"i",type:"agent_message",text:"Có kết quả"}});o({type:"turn.completed"});
setInterval(()=>{},1000);});`,
  );
  const t0 = Date.now();
  const kq = await hoi("codex", codex, { id: "gpt", ms: 20_000 });
  delete process.env.PCA_CHO_THOAT_MS;
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "Có kết quả");
  assert.ok(Date.now() - t0 < 5000);
});

test("Điều khiển màn hình: Chỉ đọc chỉ được nhìn, Sửa file không mở chương trình", () => {
  const doc = cli.mayChuMcp({ quyen: "doc", mayTinh: { manHinh: true } }, tam)["man-hinh"].env;
  assert.equal(doc.WINDOWS_MCP_TOOLS, "Snapshot,Screenshot,Scrape,DisplayInventory,ControlStatus");
  const sua = cli.mayChuMcp({ quyen: "sua", mayTinh: { manHinh: true } }, tam)["man-hinh"].env;
  for (const c of ["App", "Process", "Shortcut", "PowerShell", "Registry", "FileSystem"]) assert.ok(sua.WINDOWS_MCP_EXCLUDE_TOOLS.split(",").includes(c), c);
});

test("Tìm lệnh theo PATH bằng JS (không qua where.exe)", () => {
  const ds = cli.timTrongPath(path.basename(process.execPath));
  assert.ok(ds.length >= 1);
  assert.deepEqual(cli.timTrongPath("lenh-khong-ton-tai-xyz"), []);
});

test("Gemini CLI: lỗi luồng (bị chặn an toàn) báo đúng lý do", async () => {
  const gemini = taoGia(
    "gemini-chan",
    `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({type:"init",session_id:"g"});o({type:"error",severity:"error",message:"The model response was blocked due to safety settings."});o({type:"result",status:"error",stats:{}});process.exit(1);});`,
  );
  const kq = await hoi("gemini-cli", gemini, { id: "gemini" });
  assert.equal(kq.ok, false);
  assert.match(kq.text, /safety settings/);
});
