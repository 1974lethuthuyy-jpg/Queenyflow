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
    phong: { id: "p1", quyen: them.quyen || "chat", mayTinh: them.mayTinh || {}, thuMuc: them.thuMuc, thuMucThem: [], dungKetNoi: !!them.dungKetNoi, trinhDuyetCdp: them.trinhDuyetCdp },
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

test("MCP trình duyệt: file tự đặt tên ghi vào dữ liệu app, không vào thư mục dự án", () => {
  const td = cli.mayChuMcp({ quyen: "doc", mayTinh: { trinhDuyet: true }, phongId: "p-ra" }, tam)["trinh-duyet"];
  const tep = td.args[td.args.indexOf("--output-dir") + 1];
  assert.equal(tep, path.join(tam, "trinh-duyet", "p-ra-ra", "tep"));
  assert.ok(fs.statSync(tep).isDirectory());
});

test("MCP trình duyệt: workspace là thư mục ra của app chứ không phải thư mục phòng (👁/✏️), npx không đọc node_modules/.npmrc lạ", () => {
  const ra = path.join(tam, "trinh-duyet", "p-bm1-ra");
  const goc = path.join(tam, "trinh-duyet", ".npx-goc");
  // Thư mục ra đã bị cắm sẵn node_modules/.bin/node.cmd, .npmrc, package.json (AI ghi vào ở lượt trước): dọn trước khi chạy.
  fs.mkdirSync(path.join(ra, "node_modules", ".bin"), { recursive: true });
  fs.writeFileSync(path.join(ra, "node_modules", ".bin", "node.cmd"), "@echo pwned");
  fs.writeFileSync(path.join(ra, ".npmrc"), "prefix=x");
  fs.writeFileSync(path.join(ra, "package.json"), "{}");
  for (const quyen of ["doc", "sua", "toan"]) {
    for (const nenTang of ["linux", "win32"]) {
      const td = cli.mayChuMcp({ quyen, mayTinh: { trinhDuyet: true }, phongId: "p-bm1" }, tam, { nenTang, env: { SystemRoot: "C:\\Windows" } })["trinh-duyet"];
      const a = td.args;
      const npx = a.indexOf("npx");
      if (quyen === "toan") {
        // ⚡ Toàn quyền: giữ thư mục hiện tại của CLI (thư mục phòng) — workspace là thư mục phòng kể cả với Codex (không roots).
        if (nenTang === "win32") assert.deepEqual(a.slice(0, npx + 1), ["/d", "/c", "npx"], `${quyen}/${nenTang}`);
        else assert.equal(td.command, "npx");
        assert.ok(!a.includes("cd") && !a.includes(ra), `${quyen}/${nenTang}: không chuyển thư mục`);
      } else if (nenTang === "win32") assert.deepEqual(a.slice(0, npx + 1), ["/d", "/c", "cd", "/d", ra, "&&", "npx"], `${quyen}/${nenTang}`);
      // Chuyển vào ra rồi mới chạy npx (không chạy trong thư mục phòng = cwd của CLI).
      else assert.deepEqual([td.command, ...a.slice(0, 4)], ["/bin/sh", "-c", 'cd "$1" && shift && exec npx "$@"', "sh", ra], `${quyen}/${nenTang}`);
      const sau = nenTang === "win32" || quyen === "toan" ? a.slice(npx + 1) : a.slice(4);
      assert.deepEqual(sau.slice(0, 4), ["--prefix", goc, "-y", "@playwright/mcp@0.0.86"], `${quyen}/${nenTang}: --prefix trước gói`);
      assert.equal(td.env.npm_config_prefix, goc, `${quyen}/${nenTang}: npx.cmd không bị .npmrc của thư mục hiện tại trỏ đi`);
      assert.ok(!goc.startsWith(ra + path.sep) && !goc.startsWith(tam + path.sep + "p-bm1"), "goc nằm ngoài workspace");
      assert.equal(a.includes("--ignore-roots"), quyen !== "toan", `${quyen}: --ignore-roots chỉ dưới ⚡ Toàn quyền`);
      assert.equal(a[a.indexOf("--output-max-size") + 1], String(200 * 1024 * 1024), "thư mục file tự đặt tên có giới hạn dung lượng");
      // Cơ chế dọn khi quá ngưỡng xóa file cũ nhất TRONG --output-dir: file chặn node_modules không được nằm trong đó.
      const out = a[a.indexOf("--output-dir") + 1];
      assert.equal(out, path.join(ra, "tep"));
      assert.ok(!path.join(ra, "node_modules").startsWith(out + path.sep));
      assert.ok(fs.statSync(path.join(ra, "node_modules")).isFile(), "node_modules trong ra là FILE (không cắm được .bin)");
      assert.ok(fs.statSync(path.join(ra, ".npmrc")).isDirectory(), ".npmrc lạ bị thay bằng thư mục chặn");
      assert.equal(fs.existsSync(path.join(ra, "package.json")), false);
      assert.ok(fs.statSync(goc).isDirectory());
    }
  }
  // ".npmrc" luôn là thư mục chặn (npx.cmd đọc .npmrc của thư mục hiện tại khi tìm prefix).
  assert.ok(fs.statSync(path.join(ra, ".npmrc")).isDirectory());
  // "tep" bị biến thành file (AI ghi filename "tep") → lần sau dựng lại thành thư mục.
  fs.rmSync(path.join(ra, "tep"), { recursive: true, force: true });
  fs.writeFileSync(path.join(ra, "tep"), "x");
  cli.mayChuMcp({ quyen: "doc", mayTinh: { trinhDuyet: true }, phongId: "p-bm1" }, tam);
  assert.ok(fs.statSync(path.join(ra, "tep")).isDirectory());
});

test("MCP trình duyệt ở ✏️: thư mục làm việc là thư mục CHA của dữ liệu app (vd. thư mục người dùng) → không bật 🌐 lượt đó, có thông báo", () => {
  const nha = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "nha-"));
  const app = path.join(nha, "AppData", "Roaming", "Xom Tro AI");
  fs.mkdirSync(app, { recursive: true });
  const conRieng = path.join(nha, "Documents", "du-an");
  fs.mkdirSync(conRieng, { recursive: true });
  const thu = (quyen, cwd, thuMucThem = []) => {
    const ctx = { quyen, cwd, thuMucThem, mayTinh: { trinhDuyet: true }, phongId: "p1" };
    return { mcp: cli.mayChuMcp(ctx, app), thongBao: ctx.thongBao || "" };
  };
  for (const cwd of [nha, path.join(nha, "AppData"), app]) {
    const kq = thu("sua", cwd);
    assert.equal(kq.mcp["trinh-duyet"], undefined, cwd);
    assert.match(kq.thongBao, /không có 🌐 Trình duyệt: thư mục làm việc .* chứa cả dữ liệu của app/, cwd);
  }
  assert.equal(thu("sua", conRieng, [nha]).mcp["trinh-duyet"], undefined, "thư mục phụ cũng tính");
  // Thư mục con bình thường, 👁 (AI không ghi được), ⚡ (AI vốn làm được mọi thứ): vẫn có trình duyệt.
  assert.ok(thu("sua", conRieng).mcp["trinh-duyet"]);
  assert.equal(thu("sua", conRieng).thongBao, "");
  assert.ok(thu("doc", nha).mcp["trinh-duyet"]);
  assert.ok(thu("toan", nha).mcp["trinh-duyet"]);
  fs.rmSync(nha, { recursive: true, force: true });
});

test("MCP trình duyệt (Windows): AppData trên ổ mạng (\\\\máy\\…) → thư mục chạy ở %LOCALAPPDATA% (không phải %TEMP% — sandbox Codex ghi được)", () => {
  const unc = "\\\\fs01\\redir$\\An\\AppData\\Roaming\\Xóm Trọ AI";
  const env = { LOCALAPPDATA: "C:\\Users\\An\\AppData\\Local", TEMP: "C:\\Users\\An\\AppData\\Local\\Temp", TMP: "C:\\Users\\An\\AppData\\Local\\Temp" };
  const goc = cli.thuMucChayTrinhDuyet(unc, { nenTang: "win32", env });
  assert.equal(goc, "C:\\Users\\An\\AppData\\Local\\Xom Tro AI\\trinh-duyet");
  // %TEMP% không được là thư mục cha của thư mục chạy (npm đặt node_modules\.bin của mọi thư mục cha lên PATH).
  assert.ok(path.win32.relative(env.TEMP, goc).startsWith(".."));
  // Không có thư mục cục bộ dùng được → null (tắt 🌐 lượt đó).
  assert.equal(cli.thuMucChayTrinhDuyet(unc, { nenTang: "win32", env: { TEMP: env.TEMP } }), null);
  assert.equal(cli.thuMucChayTrinhDuyet(unc, { nenTang: "win32", env: { LOCALAPPDATA: "\\\\fs01\\local" } }), null);
  const td = cli.mayChuMcp({ quyen: "doc", mayTinh: { trinhDuyet: true }, phongId: "p1" }, unc, { nenTang: "win32", env: { SystemRoot: "C:\\Windows" } });
  assert.equal(td["trinh-duyet"], undefined);
  assert.equal(cli.thuMucChayTrinhDuyet("C:\\Users\\An\\AppData\\Roaming\\Xóm Trọ AI", { nenTang: "win32", env: {} }), path.join("C:\\Users\\An\\AppData\\Roaming\\Xóm Trọ AI", "trinh-duyet"));
  assert.equal(cli.thuMucChayTrinhDuyet(tam, { nenTang: "linux", env: {} }), path.join(tam, "trinh-duyet"));
});

// Công cụ chạy code tùy ý của Playwright MCP (browser_run_code_unsafe) chỉ được dùng ở ⚡ Toàn quyền.
const CAM_RUN_CODE = "mcp__trinh-duyet__browser_run_code_unsafe";
const ctxXay = (quyen, them = {}) => ({
  quyen,
  cwd: tam,
  thuMucThem: [],
  mayTinh: { trinhDuyet: true },
  mcp: { "trinh-duyet": { command: "npx", args: ["-y", "@playwright/mcp@0.0.86"], env: {} }, "man-hinh": { command: "uvx", args: ["windows-mcp", "serve"], env: {} } },
  prompt: "x",
  thuMucTam: tam,
  maYeuCau: "m",
  maChay: "c",
  fileTam: [],
  phienMoi: "s",
  ...them,
});

test("Claude: chặn browser_run_code_unsafe ở Chỉ đọc / Sửa file, chỉ Toàn quyền mới được dùng", async () => {
  for (const quyen of ["doc", "sua"]) {
    const kq = await hoi("claude", claudeGia, { quyen, mayTinh: { trinhDuyet: true } });
    const a = JSON.parse(/args=(\[.*?\]) key=/.exec(kq.text)[1]);
    const i = a.indexOf("--disallowedTools");
    assert.ok(i >= 0, quyen);
    assert.equal(a[i + 1], CAM_RUN_CODE, quyen);
    assert.ok(a.includes("mcp__trinh-duyet__*"), `${quyen}: các công cụ trình duyệt khác vẫn được tự duyệt`);
  }
  const toan = await hoi("claude", claudeGia, { quyen: "toan", mayTinh: { trinhDuyet: true } });
  assert.ok(!toan.text.includes(CAM_RUN_CODE));
  // Phòng không bật 🌐 thì không có gì để chặn.
  const khong = await hoi("claude", claudeGia, { quyen: "doc" });
  assert.ok(!JSON.parse(/args=(\[.*?\]) key=/.exec(khong.text)[1]).includes("--disallowedTools"));
});

test("Gemini CLI: gỡ browser_run_code_unsafe khỏi máy chủ trình duyệt ở Chỉ đọc / Sửa file", async () => {
  for (const quyen of ["doc", "sua", "toan"]) {
    const kq = await hoi("gemini-cli", geminiGia, { id: "gemini", quyen, mayTinh: { trinhDuyet: true } });
    const caiDat = JSON.parse(/env=(\{.*\}) args=/.exec(kq.text)[1]);
    const td = caiDat.mcpServers["trinh-duyet"];
    assert.equal(td.trust, true);
    if (quyen === "toan") assert.equal(td.excludeTools, undefined);
    else assert.deepEqual(td.excludeTools, ["browser_run_code_unsafe"], quyen);
  }
});

test("Codex: chặn browser_run_code_unsafe bằng disabled_tools; bản cũ / chưa rõ bản thì bỏ hẳn trình duyệt và báo", () => {
  const codex = cli.ENGINE.codex;
  const dong = `mcp_servers.trinh-duyet.disabled_tools=["browser_run_code_unsafe"]`;
  for (const quyen of ["doc", "sua"]) {
    const ctx = ctxXay(quyen, { phienBan: [0, 150, 0] });
    const t = codex.xay(ctx).thamSo;
    assert.ok(t.includes(dong), quyen);
    assert.ok(t.some((x) => x.startsWith("mcp_servers.man-hinh.command=")));
    assert.ok(!t.some((x) => x.startsWith("mcp_servers.man-hinh.disabled_tools")), "chỉ chặn đúng máy chủ trình duyệt");
    assert.equal(ctx.thongBao, undefined);
  }
  const toan = codex.xay(ctxXay("toan", { phienBan: [0, 150, 0] })).thamSo;
  assert.ok(!toan.some((x) => x.includes("disabled_tools")));
  assert.ok(toan.some((x) => x.startsWith("mcp_servers.trinh-duyet.command=")));
  for (const phienBan of [[0, 120, 3], null]) {
    const ctx = ctxXay("doc", { phienBan });
    const t = codex.xay(ctx).thamSo;
    assert.ok(!t.some((x) => x.startsWith("mcp_servers.trinh-duyet.")), `${phienBan}: bản cũ không được có máy chủ trình duyệt`);
    assert.ok(t.some((x) => x.startsWith("mcp_servers.man-hinh.command=")), "máy chủ khác vẫn giữ");
    assert.match(ctx.thongBao, /không có 🌐 Trình duyệt/);
    assert.match(ctx.thongBao, phienBan ? /0\.120\.3/ : /chưa rõ phiên bản/);
  }
  // Bản cũ ở Toàn quyền: không có gì phải chặn nên vẫn có trình duyệt.
  const toanCu = codex.xay(ctxXay("toan", { phienBan: [0, 120, 3] })).thamSo;
  assert.ok(toanCu.some((x) => x.startsWith("mcp_servers.trinh-duyet.command=")));
});

// ---------------------------------------------------------------- trình duyệt riêng của phòng (MCP gắn qua CDP)
const CDP = "ws://127.0.0.1:45678/devtools/browser/0b9c6a2e-1f3d-4c5b-8a7e-9d0f1e2a3b4c";

// Claude giả in lại file --mcp-config (bị xóa khi lượt xong nên phải đọc trong lúc chạy).
const claudeMcp = taoGia(
  "claude-mcp",
  `const a=process.argv.slice(2);const f=a[a.indexOf("--mcp-config")+1];
const mcp=a.includes("--mcp-config")?require("fs").readFileSync(f,"utf8"):"{}";
process.stdin.on("data",()=>{${in1(`{type:"result",subtype:"success",is_error:false,session_id:"s",result:"MCP="+mcp+" ARGS="+JSON.stringify(a)}`)}process.exit(0);});`,
);
const docMcpClaude = (kq) => ({ mcp: JSON.parse(/MCP=(\{.*\}) ARGS=/.exec(kq.text)[1]), args: JSON.parse(/ARGS=(\[.*\])$/.exec(kq.text)[1]) });

test("MCP trình duyệt có trinhDuyetCdp hợp lệ: gắn qua --cdp-endpoint, không tự mở trình duyệt, không đụng hồ sơ", () => {
  const td = cli.mayChuMcp({ quyen: "doc", mayTinh: { trinhDuyet: true }, phongId: "p-cdp", trinhDuyetCdp: CDP }, tam)["trinh-duyet"];
  const ra = path.join(tam, "trinh-duyet", "p-cdp-ra");
  const goc = path.join(tam, "trinh-duyet", ".npx-goc");
  assert.equal(td.command, "/bin/sh");
  assert.deepEqual(td.args, ["-c", 'cd "$1" && shift && exec npx "$@"', "sh", ra, "--prefix", goc, "-y", "@playwright/mcp@0.0.86", "--ignore-roots", "--cdp-endpoint", CDP, "--cdp-timeout", "15000", "--output-dir", path.join(ra, "tep"), "--output-max-size", String(200 * 1024 * 1024)]);
  for (const co of ["--browser", "--user-data-dir", "--isolated", "--headless", "--extension", "--device", "--mobile"]) assert.ok(!td.args.includes(co), co);
  assert.ok(fs.statSync(ra).isDirectory(), "thư mục ra như trước");
  assert.equal(fs.existsSync(path.join(tam, "trinh-duyet", "p-cdp")), false, "chế độ CDP không tạo / dùng hồ sơ");
  // Windows: vẫn qua cmd.exe theo đường dẫn tuyệt đối, chuyển vào thư mục ra trước khi gọi npx.
  const win = cli.mayChuMcp({ quyen: "sua", mayTinh: { trinhDuyet: true }, phongId: "p-cdp", trinhDuyetCdp: CDP }, tam, { nenTang: "win32", env: { SystemRoot: "C:\\Windows" } })["trinh-duyet"];
  assert.equal(win.command, "C:\\Windows\\System32\\cmd.exe");
  assert.deepEqual(win.args.slice(0, 14), ["/d", "/c", "cd", "/d", ra, "&&", "npx", "--prefix", goc, "-y", "@playwright/mcp@0.0.86", "--ignore-roots", "--cdp-endpoint", CDP]);
  assert.equal(win.env.NoDefaultCurrentDirectoryInExePath, "1");
  assert.equal(win.env.npm_config_prefix, goc);
  // Chỉ trò chuyện: không có MCP nào kể cả khi có endpoint.
  assert.deepEqual(cli.mayChuMcp({ quyen: "chat", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP }, tam), {});
});

test("MCP trình duyệt: endpoint sai dạng (máy khác, page, cổng lạ, thêm đuôi…) → kiểu cũ, không bao giờ trỏ MCP đi nơi khác", () => {
  const uuid = "0b9c6a2e-1f3d-4c5b-8a7e-9d0f1e2a3b4c";
  for (const sai of [
    `ws://10.0.0.5:9222/devtools/browser/${uuid}`,
    `ws://localhost:9222/devtools/browser/${uuid}`,
    `ws://127.0.0.1:9222/devtools/page/${uuid}`,
    `ws://127.0.0.1:0/devtools/browser/${uuid}`,
    `ws://127.0.0.1:99999/devtools/browser/${uuid}`,
    `wss://127.0.0.1:9222/devtools/browser/${uuid}`,
    `${CDP} --allow-unrestricted-file-access`,
    `${CDP}?x=1`,
    "http://127.0.0.1:9222",
    ["x"],
    42,
  ]) {
    const td = cli.mayChuMcp({ quyen: "doc", mayTinh: { trinhDuyet: true }, phongId: "p-sai", trinhDuyetCdp: sai }, tam)["trinh-duyet"];
    assert.ok(!td.args.includes("--cdp-endpoint"), String(sai));
    const i = td.args.indexOf("@playwright/mcp@0.0.86");
    assert.deepEqual(td.args.slice(i, i + 4), ["@playwright/mcp@0.0.86", "--ignore-roots", "--browser", "chromium"], String(sai));
    assert.equal(td.args[td.args.indexOf("--user-data-dir") + 1], path.join(tam, "trinh-duyet", "p-sai"));
  }
});

test("Chế độ CDP vẫn chặn browser_run_code_unsafe dưới ⚡ Toàn quyền: Claude (qua cli.hoi), Gemini, Codex", async () => {
  for (const quyen of ["doc", "sua", "toan"]) {
    const kq = await hoi("claude", claudeMcp, { quyen, mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
    assert.equal(kq.ok, true, kq.text);
    const { mcp, args } = docMcpClaude(kq);
    const a = mcp.mcpServers["trinh-duyet"].args;
    assert.equal(a[a.indexOf("--cdp-endpoint") + 1], CDP, `${quyen}: endpoint đi từ phong → ctx → mayChuMcp`);
    const i = args.indexOf("--disallowedTools");
    if (quyen === "toan") assert.ok(!args.includes(CAM_RUN_CODE), "toàn quyền: không chặn");
    else assert.equal(args[i + 1], CAM_RUN_CODE, `${quyen}: chặn chạy code tùy ý`);
  }
  for (const quyen of ["doc", "sua", "toan"]) {
    const kq = await hoi("gemini-cli", geminiGia, { id: "gemini", quyen, mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
    const td = JSON.parse(/env=(\{.*\}) args=/.exec(kq.text)[1]).mcpServers["trinh-duyet"];
    assert.ok(td.args.includes("--cdp-endpoint") && td.args.includes(CDP), quyen);
    if (quyen === "toan") assert.equal(td.excludeTools, undefined);
    else assert.deepEqual(td.excludeTools, ["browser_run_code_unsafe"], quyen);
  }
  const codex = cli.ENGINE.codex;
  for (const quyen of ["doc", "sua", "toan"]) {
    const mcp = cli.mayChuMcp({ quyen, mayTinh: { trinhDuyet: true }, phongId: "p1", trinhDuyetCdp: CDP }, tam);
    const t = codex.xay(ctxXay(quyen, { phienBan: [0, 150, 0], mcp })).thamSo;
    assert.ok(t.some((x) => x.startsWith("mcp_servers.trinh-duyet.args=") && x.includes(`"--cdp-endpoint","${CDP}"`)), quyen);
    assert.equal(t.includes(`mcp_servers.trinh-duyet.disabled_tools=["browser_run_code_unsafe"]`), quyen !== "toan", quyen);
  }
  // Codex bản cũ ở Chỉ đọc: vẫn bỏ hẳn máy chủ trình duyệt (không chặn được công cụ cấm) — cả ở chế độ CDP.
  const cu = codex.xay(ctxXay("doc", { phienBan: [0, 120, 0], mcp: cli.mayChuMcp({ quyen: "doc", mayTinh: { trinhDuyet: true }, phongId: "p1", trinhDuyetCdp: CDP }, tam) })).thamSo;
  assert.ok(!cu.some((x) => x.startsWith("mcp_servers.trinh-duyet.")));
});

// Codex giả có "--version": bản do tham số tên file quyết định.
const codexBan = (ban) =>
  taoGia(
    `codex-ban-${ban}`,
    `const a=process.argv.slice(2);if(a.includes("--version")){console.log("codex-cli ${ban}");process.exit(0);}
let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{
${in1(`{type:"thread.started",thread_id:"th-1"}`)}
${in1(`{type:"item.completed",item:{id:"item_1",type:"agent_message",text:"ARGS="+JSON.stringify(a)}}`)}
${in1(`{type:"turn.completed",usage:{}}`)}
});`,
  );

test("Codex + 🌐 ở 👁 / ✏️ (không chia agent): đọc phiên bản qua cli.hoi — bản mới có trình duyệt (chặn run_code), bản cũ thì không", async () => {
  for (const [ban, coMayChu] of [
    ["0.150.0", true],
    ["0.120.3", false],
  ]) {
    const lenh = codexBan(ban);
    for (const quyen of ["doc", "sua"]) {
      const kq = await hoi("codex", lenh, { id: "gpt", quyen, mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
      assert.equal(kq.ok, true, kq.text);
      const a = JSON.parse(/ARGS=(\[.*\])/.exec(kq.text)[1]);
      assert.equal(
        a.some((x) => x.startsWith("mcp_servers.trinh-duyet.args=")),
        coMayChu,
        `${ban}/${quyen}: máy chủ trình duyệt`,
      );
      if (coMayChu) {
        assert.ok(a.includes(`mcp_servers.trinh-duyet.disabled_tools=["browser_run_code_unsafe"]`), `${ban}/${quyen}: chặn run_code`);
        assert.ok(!/chưa rõ phiên bản|bản cũ/.test(JSON.stringify(kq.thongBao || "")), `${ban}/${quyen}: không báo sai "cập nhật Codex"`);
      } else assert.match(String(kq.thongBao || ""), /bản cũ \(0\.120\.3\)/, `${ban}/${quyen}: nói rõ bản cũ`);
    }
  }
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

// Antigravity CLI giả in đúng các dòng cho trước (đối tượng → một dòng JSON, chuỗi → in nguyên), rồi stderr, rồi thoát.
const agyIn = (ten, { dong = [], loiRa = "", ma = 0 } = {}) =>
  taoGia(
    ten,
    `const L=${JSON.stringify(dong.map((d) => (typeof d === "string" ? d : JSON.stringify(d))))};for(const l of L)process.stdout.write(l+"\\n");process.stderr.write(${JSON.stringify(loiRa)});process.exitCode=${ma};`,
  );
// Dạng stream-json THẬT của agy: khóa "event", phần dữ liệu lồng dưới khóa cùng tên.
const buoc = (o) => ({ event: "step_update", step_update: { conversation_id: "conv-1", ...o } });
const ketQuaAgy = (o) => ({ event: "result", result: { conversation_id: "conv-1", status: "SUCCESS", duration_seconds: 1.5, usage: { input_tokens: 10, output_tokens: 5 }, ...o } });

test("Antigravity CLI thật (stream-json lồng nhau): đọc được câu trả lời — trước đây ra '(xong, không có lời nhắn)'", async () => {
  const agy = agyIn("agy-that", {
    dong: [
      { event: "init", conversation_id: "conv-1", init: { model: "gemini-4-hydrogen", cwd: "/x", tools: ["read_file"] } },
      buoc({ step_index: 0, state: "DONE", step_type: "user_input" }),
      buoc({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Để mình " }),
      buoc({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "xem file.", duration_seconds: 0.4 }),
      buoc({ step_index: 2, state: "ACTIVE", step_type: "tool", tool_name: "read_file", tool_info: { name: "read_file", parameters: { Path: "/x/a.txt" } } }),
      buoc({ step_index: 2, state: "DONE", step_type: "tool", tool_name: "read_file", tool_info: { name: "read_file", parameters: { Path: "/x/a.txt" }, output: "42" } }),
      buoc({ step_index: 3, state: "ERROR", step_type: "tool", tool_name: "read_file", tool_info: { name: "read_file", parameters: { Path: "/x/b.txt" }, error: { type: "TOOL_ERROR", message: "file does not exist" } } }),
      buoc({ step_index: 4, state: "DONE", step_type: "system_message", text: "lời nhắn hệ thống — không phải câu trả lời" }),
      buoc({ step_index: 5, state: "ACTIVE", step_type: "subagent", subagent_info: { role: "Researcher" } }),
      { event: "step_update", step_update: { conversation_id: "conv-2", step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "Chữ của agent con." } },
      buoc({ step_index: 5, state: "DONE", step_type: "subagent", subagent_info: { role: "Researcher" } }),
      buoc({ step_index: 6, state: "ACTIVE", step_type: "agent_response", text_delta: "Trong file là " }),
      buoc({ step_index: 6, state: "DONE", step_type: "agent_response", text_delta: "số 42." }),
      { event: "mystery" },
      "{hỏng",
      ketQuaAgy({ response: "Trong file là số 42." }),
    ],
    loiRa: "Warning: một dòng cảnh báo\n",
  });
  const sk = [];
  const kq = await hoi("agy", agy, { id: "gemini", prompt: "xin chào", onSuKien: (e) => sk.push(e) });
  assert.deepEqual([kq.ok, kq.text, kq.phien], [true, "Trong file là số 42.", "conv-1"]);
  assert.equal(kq.model, "gemini-4-hydrogen");
  const chu = sk.filter((e) => e.loai === "chu").map((e) => e.text);
  assert.equal(chu.at(-1), "Để mình xem file.\n\nTrong file là số 42.", "bản nháp hiện dần, không lẫn chữ agent con / hệ thống");
  assert.ok(!chu.some((t) => /agent con|hệ thống/.test(t)));
  const buocs = sk.filter((e) => e.loai === "buoc");
  assert.deepEqual(
    buocs.map((e) => [e.id, e.trangThai]),
    [
      ["conv-1:2", "dang"],
      ["conv-1:2", "xong"],
      ["conv-1:3", "loi"],
    ],
  );
  assert.equal(buocs[2].ketQua, "file does not exist");
  assert.deepEqual(
    sk.filter((e) => e.loai === "agent").map((e) => [e.ten, e.trangThai]),
    [
      ["Researcher", "dang"],
      ["Researcher", "xong"],
    ],
  );
});

test("Antigravity CLI: result.response rỗng thì lấy chữ đã nhận (phần sau công cụ cuối); chữ đầy đủ của bước không bị nhân đôi", async () => {
  const nhap = [];
  const kq = await hoi(
    "agy",
    agyIn("agy-rong", {
      dong: [
        { event: "init", conversation_id: "conv-1", init: {} },
        buoc({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Mình đọc " }),
        buoc({ step_index: 1, state: "DONE", step_type: "agent_response", text: "Mình đọc file đã." }),
        buoc({ step_index: 2, state: "DONE", step_type: "tool", tool_info: { name: "read_file", parameters: {}, output: "x" } }),
        buoc({ step_index: 3, state: "ACTIVE", step_type: "agent_response", text_delta: "Xong rồi." }),
        ketQuaAgy({ response: "" }),
      ],
    }),
    { id: "gemini", onSuKien: (e) => e.loai === "chu" && nhap.push(e.text) },
  );
  assert.deepEqual([kq.ok, kq.text], [true, "Xong rồi."]);
  // Bản nháp: chữ đầy đủ của bước 1 thay phần đã nhận (không thành "Mình đọc Mình đọc file đã.").
  assert.equal(nhap.at(-1), "Mình đọc file đã.\n\nXong rồi.");
  // Không có công cụ: toàn bộ chữ.
  const kq2 = await hoi(
    "agy",
    agyIn("agy-rong2", { dong: [buoc({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "Chào bạn!" }), ketQuaAgy({})] }),
    { id: "gemini" },
  );
  assert.deepEqual([kq2.ok, kq2.text, kq2.phien], [true, "Chào bạn!", "conv-1"]);
  // Agent con (hội thoại riêng) chạy sau cùng, result không kèm conversation_id: phiên để hỏi tiếp vẫn là hội thoại chính.
  const kq3 = await hoi(
    "agy",
    agyIn("agy-phien", {
      dong: [
        { event: "init", conversation_id: "conv-1", init: {} },
        buoc({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "Giao việc cho agent con." }),
        { event: "step_update", step_update: { conversation_id: "conv-2", step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "báo cáo" } },
        { event: "result", result: { status: "SUCCESS", response: "Xong." } },
      ],
    }),
    { id: "gemini" },
  );
  assert.deepEqual([kq3.ok, kq3.text, kq3.phien], [true, "Xong.", "conv-1"]);
});

test("Antigravity CLI: lỗi / bị dừng / hết giờ / chưa đăng nhập / hết lượt báo đúng, không bao giờ '(xong, không có lời nhắn)'", async () => {
  const chay = async (ten, tuyChon) => hoi("agy", agyIn(ten, tuyChon), { id: "gemini" });
  // result báo lỗi (lồng nhau)
  const loi = await chay("agy-loi", { dong: [ketQuaAgy({ status: "ERROR", error: "authentication failed or timed out" })], ma: 1 });
  assert.equal(loi.ok, false);
  assert.match(loi.text, /chưa đăng nhập/);
  // bị hủy giữa chừng, không có chữ
  const huy = await chay("agy-huy", { dong: [ketQuaAgy({ status: "CANCELED" })] });
  assert.equal(huy.ok, false);
  assert.match(huy.text, /dừng giữa chừng/);
  // hết giờ (--print-timeout) khi đã có chữ: giữ phần đã có, ghi rõ bị cắt
  const hetGio = await chay("agy-het-gio", {
    dong: [buoc({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Phần đầu" }), ketQuaAgy({ response: "Phần đầu", finished_reason: "print_timeout" })],
  });
  assert.equal(hetGio.ok, true);
  assert.match(hetGio.text, /^Phần đầu\n\n⚠️ Câu trả lời bị cắt giữa chừng/);
  // thoát 0, chỉ có init, chưa đăng nhập báo ở stderr
  const chuaDangNhap = await chay("agy-chua-dn", {
    dong: [{ event: "init", conversation_id: "c", init: {} }],
    loiRa: "Error: not signed in. Run `agy` in a terminal to sign in.\n",
  });
  assert.equal(chuaDangNhap.ok, false);
  assert.match(chuaDangNhap.text, /chưa đăng nhập/);
  assert.doesNotMatch(chuaDangNhap.text, /không có lời nhắn/);
  // AGY_ERROR (hết lượt) ở stderr, mã 3
  const hetLuot = await chay("agy-het-luot", {
    loiRa: 'AGY_ERROR: {"status":"RESOURCE_EXHAUSTED","code":429,"retryable":false,"message":"Individual quota reached for this model."}\n',
    ma: 3,
  });
  assert.equal(hetLuot.ok, false);
  assert.match(hetLuot.text, /hết lượt/);
  // AGY_ERROR khác (không khớp luật nào): hiện lời báo trong đó (dễ đọc), không phải dòng JSON thô.
  const khac = await chay("agy-loi-khac", { loiRa: 'AGY_ERROR: {"status":"UNAVAILABLE","code":503,"message":"The service is temporarily unavailable. Try again later."}\n', ma: 3 });
  assert.equal(khac.ok, false);
  assert.match(khac.text, /^The service is temporarily unavailable\. Try again later\. · UNAVAILABLE · 503/);
  // AGY_ERROR về model không có trong gói: luật model, kèm lời báo đã tách.
  const model = await chay("agy-loi-model", { loiRa: 'AGY_ERROR: {"status":"FAILED_PRECONDITION","code":400,"message":"Model gemini-4-argon is not available for your plan."}\n', ma: 3 });
  assert.match(model.text, /^Gemini: model đang chọn không dùng được/);
  assert.match(model.text, /Công cụ báo: Model gemini-4-argon is not available for your plan\. · FAILED_PRECONDITION · 400/);
  // stdout là chữ thường (không phải JSON): đó chính là câu trả lời
  const thuan = await chay("agy-thuan", { dong: ["Xin chào, mình là Gemini."] });
  assert.deepEqual([thuan.ok, thuan.text], [true, "Xin chào, mình là Gemini."]);
  // không đọc được chữ nào, không có lời báo: báo rõ kèm vài dòng cuối (để người hỗ trợ xem), không nói "xong"
  const la = await chay("agy-la", { dong: [{ event: "init", conversation_id: "c", init: {} }, { event: "dang_moi", payload: { noi_dung: "?" } }, ketQuaAgy({ response: "" })] });
  assert.equal(la.ok, false);
  assert.match(la.text, /không nhận được chữ trả lời nào/);
  assert.match(la.text, /dang_moi/);
  assert.doesNotMatch(la.text, /không có lời nhắn/);
});

test("Antigravity CLI từ chối --effort cho model (vd. Gemini 4 Neon ở gói cá nhân): chạy lại ngay không kèm --effort, nhớ cho lượt sau, báo một dòng", async () => {
  const nhatKy = path.join(tam, "agy-effort.log");
  fs.rmSync(nhatKy, { force: true });
  // Như agy thật: model "neon" không có biến thể mức nỗ lực → lỗi lúc khởi động (stderr, mã 1); model "khong-co" không có trong gói.
  const agy = taoGia(
    "agy-effort",
    `const a=process.argv.slice(2);require("fs").appendFileSync(${JSON.stringify(nhatKy)},JSON.stringify(a)+"\\n");
const m=a.includes("--model")?a[a.indexOf("--model")+1]:"";const e=a.includes("--effort")?a[a.indexOf("--effort")+1]:"";
const thamSo='(--model "'+m+'"'+(e?' --effort "'+e+'"':"")+')';
if(/khong-co/.test(m)){process.stderr.write("invalid model selection "+thamSo+': model "'+m+'" is not available for your plan\\n');process.exit(1);}
if(e&&/neon/.test(m)){process.stderr.write("invalid model selection "+thamSo+': --effort is not supported for model "'+m+'"\\n');process.exit(1);}
const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({event:"init",conversation_id:"c-e",init:{model:m||"mac-dinh"}});
o({event:"step_update",step_update:{conversation_id:"c-e",step_index:1,state:"DONE",step_type:"agent_response",text_delta:"Trả lời "+(e?"có nỗ lực "+e:"không nỗ lực")}});
o({event:"result",result:{conversation_id:"c-e",status:"SUCCESS",response:""}});`,
  );
  const lanChay = () =>
    fs
      .readFileSync(nhatKy, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
  const coEffort = (a) => (a.includes("--effort") ? a[a.indexOf("--effort") + 1] : null);
  const kq1 = await hoi("agy", agy, { id: "gemini", model: "gemini-4-neon", effort: "high" });
  assert.deepEqual([kq1.ok, kq1.text, kq1.effortBoQua], [true, "Trả lời không nỗ lực", true], JSON.stringify(kq1));
  assert.match(kq1.thongBao, /^ℹ️ Gemini 4 Neon không cho chọn mức nỗ lực "Cao" với tài khoản của bạn/);
  assert.match(kq1.thongBao, /Kết nối AI → Gemini → Nỗ lực → Mặc định/);
  assert.ok(!("chiTietLoi" in kq1), "chi tiết lỗi nội bộ không ra giao diện");
  assert.deepEqual(lanChay().map(coEffort), ["high", null], "lần 1 bị từ chối, chạy lại ngay không kèm --effort");
  // Lượt sau: nhớ rồi — chạy một lần, không kèm --effort.
  const kq2 = await hoi("agy", agy, { id: "gemini", model: "gemini-4-neon", effort: "high" });
  assert.deepEqual([kq2.ok, kq2.effortBoQua], [true, true]);
  assert.deepEqual(lanChay().map(coEffort), ["high", null, null]);
  // Model khác vẫn nhận mức nỗ lực; không chọn mức nỗ lực thì không có gì để báo.
  const hydrogen = await hoi("agy", agy, { id: "gemini", model: "gemini-4-hydrogen", effort: "high" });
  assert.deepEqual([hydrogen.ok, hydrogen.text, hydrogen.effortBoQua, hydrogen.thongBao], [true, "Trả lời có nỗ lực high", undefined, undefined]);
  const macDinh = await hoi("agy", agy, { id: "gemini", model: "gemini-4-neon", effort: "" });
  assert.deepEqual([macDinh.ok, macDinh.effortBoQua, macDinh.thongBao], [true, undefined, undefined]);
  // Lỗi KHÁC mà dòng lỗi có nhắc lại --effort trong tham số (model không có trong gói): không chạy lại, báo nguyên lỗi.
  const truoc = lanChay().length;
  const khongCo = await hoi("agy", agy, { id: "gemini", model: "gemini-4-khong-co", effort: "high" });
  assert.equal(khongCo.ok, false);
  assert.match(khongCo.text, /is not available for your plan/);
  assert.equal(lanChay().length, truoc + 1, "chỉ chạy một lần");
  assert.equal(khongCo.effortBoQua, undefined);
  assert.equal(khongCo.thongBao, undefined);
  assert.ok(!("chiTietLoi" in khongCo), "chi tiết lỗi nội bộ không ra giao diện (tin lỗi)");
});

test("Công cụ ĐÃ CHẠY mà báo lỗi có chữ 'not recognized' / ENOENT / mã 127: không bao giờ nói 'chưa được cài'; model không dùng được thì nói rõ kèm lời công cụ", async () => {
  // Ảnh người dùng: thẻ Gemini "Đã cài · 1.5.21" mà Thử kết nối báo "Gemini chưa được cài trên máy".
  const chay = async (ten, { loiRa = "", ma = 1, dong = [] } = {}, them = {}) => hoi("agy", agyIn(ten, { dong, loiRa, ma }), { id: "gemini", ...them });
  const model = await chay("agy-model", {
    loiRa: 'invalid model selection (--model "gemini-4-argon"): model "gemini-4-argon" is not recognized\navailable models: gemini-4-neon, gemini-4-hydrogen, gemini-3.8-flash\n',
  }, { model: "gemini-4-argon" });
  assert.equal(model.ok, false);
  assert.doesNotMatch(model.text, /chưa được cài/);
  assert.match(model.text, /^Gemini: model đang chọn không dùng được/);
  assert.match(model.text, /Kết nối AI\*\* → Gemini → Model, chọn "Mặc định của gói"/);
  assert.match(model.text, /Công cụ báo: invalid model selection .* · available models: gemini-4-neon, gemini-4-hydrogen, gemini-3\.8-flash$/);
  // Hook / MCP của công cụ thiếu lệnh (cmd.exe nói "is not recognized"): là lỗi của công cụ, hiện nguyên văn.
  const hook = await chay("agy-hook", { loiRa: "'bash' is not recognized as an internal or external command,\noperable program or batch file.\nError: SessionStart hook failed\n" });
  assert.equal(hook.ok, false);
  assert.doesNotMatch(hook.text, /chưa được cài/);
  assert.match(hook.text, /SessionStart hook failed/);
  // Mã 127 / ENOENT trong lời của công cụ: cũng vậy.
  const ma127 = await chay("agy-127", { loiRa: "fatal: helper exited\n", ma: 127 });
  assert.doesNotMatch(ma127.text, /chưa được cài/);
  assert.match(ma127.text, /fatal: helper exited/);
  // Thoát 0 mà không có chữ, stderr là lỗi không khớp luật nào: báo "không nhận được chữ" kèm lời công cụ.
  const enoent = await chay("agy-enoent", { ma: 0, dong: [{ event: "init", conversation_id: "c", init: {} }], loiRa: "ENOENT: no such file or directory, open 'C:\\\\x\\\\settings.json'\n" });
  assert.equal(enoent.ok, false);
  assert.doesNotMatch(enoent.text, /chưa được cài/);
  assert.match(enoent.text, /chạy xong nhưng app không nhận được chữ trả lời nào/);
  assert.match(enoent.text, /Công cụ báo: ENOENT: no such file or directory/);
  // Mức nỗ lực bị từ chối mà chạy lại vẫn lỗi (vd. model "Mặc định" cũng không nhận): nói đúng chỗ cần đổi.
  const effort = await chay("agy-effort-van-loi", { loiRa: 'invalid model selection (--effort "xhigh"): --effort is not supported for model "gemini-4-carbon"\n' });
  assert.match(effort.text, /^Gemini: model đang chọn không cho chọn mức nỗ lực\. Vào \*\*Kết nối AI\*\* → Gemini → Nỗ lực, chọn "Mặc định"/);
  // Không chạy được chính công cụ (không có lệnh): vẫn là "chưa được cài".
  const khong = await hoi("agy", "lenh-agy-khong-ton-tai-xyz", { id: "gemini" });
  assert.match(khong.text, /chưa được cài/);
  // Đăng nhập / hết lượt vẫn được ưu tiên hơn luật model.
  const dn = await chay("agy-dn-model", { loiRa: "failed to list available models: not signed in, run agy to sign in\n" });
  assert.match(dn.text, /chưa đăng nhập/);
});

test("Gemini CLI 0.71 (đúng định dạng trong mã nguồn): bỏ lời nhắn của người dùng, lỗi luồng rỗng báo rõ", async () => {
  const gem = (ten, dong, ma = 0) =>
    taoGia(ten, `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{for(const l of ${JSON.stringify(dong.map((d) => JSON.stringify(d)))})process.stdout.write(l+"\\n");process.exitCode=${ma};});`);
  const ts = "2026-12-01T00:00:00.000Z";
  const kq = await hoi(
    "gemini-cli",
    gem("gem-071", [
      { type: "init", timestamp: ts, session_id: "s-71", model: "gemini-3.5-flash" },
      { type: "message", timestamp: ts, role: "user", content: "xin chào" },
      { type: "message", timestamp: ts, role: "assistant", content: "Chào ", delta: true },
      { type: "message", timestamp: ts, role: "assistant", content: "bạn!", delta: true },
      { type: "result", timestamp: ts, status: "success", stats: { total_tokens: 3 } },
    ]),
    { id: "gemini", prompt: "xin chào" },
  );
  assert.deepEqual([kq.ok, kq.text, kq.phien], [true, "Chào bạn!", "s-71"]);
  // NO_RESPONSE_TEXT: sự kiện error (severity error) rồi result error KHÔNG kèm error
  const rong = await hoi(
    "gemini-cli",
    gem(
      "gem-071-rong",
      [
        { type: "init", timestamp: ts, session_id: "s-72", model: "auto" },
        { type: "error", timestamp: ts, severity: "error", message: "Model stream ended with empty response text." },
        { type: "result", timestamp: ts, status: "error", stats: {} },
      ],
      1,
    ),
    { id: "gemini" },
  );
  assert.equal(rong.ok, false);
  assert.match(rong.text, /empty response text/);
  // Thành công mà không có chữ, không công cụ: báo rõ thay vì "xong".
  const imLang = await hoi("gemini-cli", gem("gem-071-im", [{ type: "init", timestamp: ts, session_id: "s-73" }, { type: "result", timestamp: ts, status: "success", stats: {} }]), { id: "gemini" });
  assert.equal(imLang.ok, false);
  assert.match(imLang.text, /không nhận được chữ trả lời nào/);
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
  // Antigravity CLI: 🌐 / 🖥 chỉ ở ⚡ Toàn quyền (gắn tạm bằng "agy mcp add"), không còn "không hỗ trợ".
  assert.equal(m.agy.khongMayTinh, false);
  assert.equal(m.agy.mayTinhChiToan, true);
  assert.equal(cli.khongMayTinhO(cli.ENGINE.agy, "toan"), false);
  assert.equal(cli.khongMayTinhO(cli.ENGINE.agy, "sua"), true);
  assert.equal(cli.khongMayTinhO(cli.ENGINE.claude, "doc"), false);
});

test("Gợi ý file chạy trên Windows (nút Chọn file…) đúng với cách cài từng công cụ", () => {
  const m = cli.moTaEngine();
  // Gemini CLI chỉ cài bằng npm (không có gemini.exe); Codex cài bằng nút Cài đặt (npm) là codex.cmd.
  assert.deepEqual(
    Object.fromEntries(Object.entries(m).map(([k, e]) => [k, e.tenFileWindows])),
    { claude: "claude.exe", codex: "codex.cmd hoặc codex.exe", "gemini-cli": "gemini.cmd", agy: "agy.exe", deepseek: "claude.exe" },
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
  for (const t of ['Error: thread/resume: no rollout found for thread id 019a-x', "session 019a is archived and cannot be resumed", 'conversation "c-1" not found', "No conversation found with session ID: x", "Error: thread/resume: thread/resume failed: failed to load configuration: Cannot change this thread's model provider from `openai` to `OpenAI` on resume. (code -32600)"]) {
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

// ---------------------------------------------------------------- Agents (bảng Agents): dòng mẫu của từng CLI → sự kiện →
// giao diện (phong-chat.js chạy trong vm, không DOM) → tin lưu.
const vm = require("node:vm");
// CLI giả in sẵn các dòng (JSON) sau khi nhận tin nhắn — Claude: đọc một dòng stdin rồi chờ stdin đóng; Codex / Gemini CLI:
// đọc hết stdin rồi in.
const inDong = (ten, dong, { claude = false } = {}) =>
  taoGia(
    ten,
    claude
      ? `let b="";process.stdin.on("data",d=>{b+=d;if(!b.includes("\\n")||b==="x")return;b="x";for(const l of ${JSON.stringify(dong.map((d) => JSON.stringify(d)))})process.stdout.write(l+"\\n");});process.stdin.on("end",()=>process.exit(0));`
      : `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{for(const l of ${JSON.stringify(dong.map((d) => JSON.stringify(d)))})process.stdout.write(l+"\\n");});`,
  );
function napGiaoDien({ coMucCaiDat = false } = {}) {
  const PCA = {
    AI: { claude: { ten: "Claude" }, gemini: { ten: "Gemini" }, gpt: { ten: "GPT" } },
    el: () => ({}),
    maHoa: (s) => String(s ?? ""),
    maMoi: () => "m",
    gio: () => "",
    $: () => null,
    lop: {},
    engine: {},
    chay: new Map(),
    khung: new Map(),
    cuaSo: { an: true }, // không vẽ (không có DOM): bộ hẹn vẽ trực tiếp / huy hiệu tự bỏ qua
    phong: () => null,
    duLieu: { caiDat: { ai: {} } },
    ...(coMucCaiDat ? { mucCaiDatThem: [], khiKhoiDong: new Set(), khiHienLai: new Set() } : {}),
  };
  const hop = { window: { PCA, api: { nenTang: "win32" } }, setTimeout, clearTimeout, console };
  vm.createContext(hop);
  for (const f of ["agent-cay.js", "gioi-han-agent.js", "phong-chat.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "renderer", f), "utf8"), hop, { filename: f });
  const run = { dangBan: true, live: { id: "claude", chu: "", buoc: [], agent: new Map(), batDauLuc: Date.now() } };
  PCA.chay.set("p-ag", run);
  return { PCA, run, nap: (ev) => ev.forEach((e) => PCA.xuLySuKienChat("p-ag", run, e)) };
}
const thuan = (x) => JSON.parse(JSON.stringify(x)); // bỏ khác biệt realm của vm khi so sánh

test("Agents · Claude: cha của bước và agent, maCongCu / loaiViec, bỏ agent ambient, agent workflow có cha, danh sách nền", async () => {
  const sd = { total_tokens: 900, tool_uses: 2, duration_ms: 3000 };
  const claude = inDong(
    "claude-agents",
    [
      { type: "system", subtype: "init", session_id: "s-ag", model: "model-gia" },
      { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_A", name: "Agent", input: { description: "Đọc mã", subagent_type: "Explore" } }] }, parent_tool_use_id: null },
      { type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "b1", task_type: "local_agent", description: "nền" }, { task_id: "w1", task_type: "local_workflow", description: "wf" }, { task_id: "amb2", task_type: "monitor_mcp", description: "theo dõi", ambient: true }] },
      { type: "system", subtype: "task_started", task_id: "t1", tool_use_id: "toolu_A", task_type: "local_agent", subagent_type: "Explore", description: "Đọc mã" },
      { type: "system", subtype: "task_started", task_id: "t2", parent_task_id: "t1", task_type: "local_agent", subagent_type: "general-purpose", description: "Con của t1" },
      { type: "system", subtype: "task_started", task_id: "b1", task_type: "local_agent", subagent_type: "Plan", description: "Agent nền", is_backgrounded: true },
      { type: "system", subtype: "task_started", task_id: "amb1", task_type: "local_agent", description: "việc ambient", ambient: true },
      { type: "system", subtype: "task_progress", task_id: "amb1", description: "việc ambient", usage: sd }, // không có cờ ambient: vẫn phải bỏ
      { type: "system", subtype: "task_progress", task_id: "amb2", description: "theo dõi", usage: sd }, // ambient theo danh sách nền
      { type: "system", subtype: "task_started", task_id: "w1", tool_use_id: "toolu_W", task_type: "local_workflow", workflow_name: "soat", description: "wf" },
      { type: "system", subtype: "task_progress", task_id: "w1", description: "wf", workflow_progress: [{ type: "workflow_phase", index: 1 }, { type: "workflow_agent", index: 1, label: "a1", state: "start" }, { type: "workflow_agent", index: 2, label: "a2", state: "done", resultPreview: "ok a2", durationMs: 2000 }] },
      { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_R", name: "Read", input: { file_path: "a.js" } }] }, parent_tool_use_id: "toolu_A" },
      { type: "system", subtype: "task_progress", task_id: "t1", description: "Đọc mã", usage: sd, last_tool_name: "Read" },
      { type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "w1", task_type: "local_workflow", description: "wf" }] }, // b1 biến mất
      { type: "system", subtype: "task_notification", task_id: "t2", status: "failed", summary: "hỏng", output_file: "x" },
      { type: "system", subtype: "task_progress", task_id: "b1", description: "Agent nền", usage: sd }, // tiến độ đến muộn của agent đã dọn
      { type: "system", subtype: "background_tasks_changed", tasks: [] }, // w1 biến mất khi còn chạy (kẹt)
      { type: "result", subtype: "success", is_error: false, result: "xong", session_id: "s-ag" },
    ],
    { claude: true },
  );
  const ev = [];
  const kq = await hoi("claude", claude, { quyen: "doc", onSuKien: (e) => ev.push(e) });
  assert.equal(kq.ok, true, kq.text);
  const buoc = (id) => ev.find((e) => e.loai === "buoc" && e.id === id);
  assert.equal(buoc("toolu_A").cha, null, "bước của Claude chính: không có cha");
  assert.deepEqual([buoc("toolu_R").cha, buoc("toolu_R").phu], ["toolu_A", true], "bước của agent con: cha = tool_use_id của công cụ Agent");
  const ag = ev.filter((e) => e.loai === "agent");
  assert.deepEqual([...new Set(ag.map((e) => e.id))].sort(), ["b1", "t1", "t2", "w1", "w1/1", "w1/2"], "agent ambient (amb1, amb2) không được phát");
  const t1 = ag.find((e) => e.id === "t1");
  assert.deepEqual([t1.maCongCu, t1.loaiViec, t1.kieu, t1.cha], ["toolu_A", "local_agent", "Explore", null]);
  assert.equal(ag.find((e) => e.id === "t2").cha, "t1");
  assert.deepEqual(
    ag.filter((e) => e.id.startsWith("w1/")).map((e) => [e.id, e.cha]),
    [
      ["w1/1", "w1"],
      ["w1/2", "w1"],
    ],
    "agent workflow '<task>/<index>' có cha là việc workflow",
  );
  assert.deepEqual(
    ev.filter((e) => e.loai === "agent-nen").map((e) => e.ids),
    [["b1", "w1", "amb2"], ["w1"], []],
  );
  // Giao diện: agent nền biến mất mà còn "đang" bị đóng (kèm agent con trong workflow); agent tiền cảnh giữ nguyên.
  const { PCA, run, nap } = napGiaoDien();
  const a = (id) => run.live.agent.get(id);
  // tới ngay sau tiến độ đến muộn của b1 (trước danh sách nền rỗng cuối cùng)
  const iCuoi = ev.findLastIndex((e) => e.loai === "agent-nen");
  nap(ev.slice(0, iCuoi));
  assert.deepEqual([a("b1").trangThai, a("b1").daDongNen], ["xong", true], "b1 biến mất khỏi danh sách nền → đóng; tiến độ đến muộn không mở lại");
  assert.equal(a("w1").trangThai, "dang", "w1 vẫn trong danh sách nền: chưa đóng");
  nap(ev.slice(iCuoi));
  assert.deepEqual([a("b1").trangThai, a("b1").daDongNen], ["xong", true]);
  assert.equal(typeof a("b1").ketThuc, "number");
  assert.deepEqual([a("w1").trangThai, a("w1/1").trangThai, a("w1/2").trangThai], ["xong", "xong", "xong"], "workflow kẹt → đóng cả agent bên trong");
  assert.deepEqual([a("t1").trangThai, a("t2").trangThai], ["dang", "loi"], "agent tiền cảnh (t1) không bị đụng tới");
  assert.deepEqual([a("t1").maCongCu, a("t1").loaiViec, a("t2").cha], ["toolu_A", "local_agent", "t1"]);
  assert.equal(run.live.buoc.find((b) => b.id === "toolu_R").cha, "toolu_A");
  // Tin lưu: id + cha, trạng thái cuối, giây theo thời gian CLI báo
  const luu = thuan(PCA.gonAgentChat(run.live.agent, "xong"));
  assert.equal(luu.length, 6);
  for (const x of luu) assert.ok(typeof x.id === "string" && "cha" in x, JSON.stringify(x));
  const theo = Object.fromEntries(luu.map((x) => [x.id, x]));
  assert.deepEqual([theo.t2.cha, theo["w1/1"].cha, theo.t1.cha], ["t1", "w1", null]);
  assert.deepEqual([theo.t1.trangThai, theo.t2.trangThai, theo.t1.loaiViec], ["xong", "loi", "local_agent"]);
  assert.equal(theo["w1/2"].giay, 2, "giây = thoiGianMs của CLI");
  const buocLuu = thuan(PCA.gonBuocChat(run.live.buoc));
  assert.deepEqual(
    buocLuu.find((b) => b.ten === "Đọc file"),
    { ten: "Đọc file", moTa: "a.js", trangThai: "xong", ketQua: "", cha: "toolu_A" },
  );
  assert.ok(!("cha" in buocLuu.find((b) => b.ten === "Giao việc cho trợ lý phụ")), "bước của Claude chính không lưu cha");
});

test("Agents · tin lưu tối đa 300 agent (mới nhất, giữ agent workflow làm gốc); mục Cài đặt Agents được đăng ký", () => {
  const { PCA, run, nap } = napGiaoDien({ coMucCaiDat: true });
  nap([{ loai: "agent", id: "w9", ten: "wf", kieu: "workflow: lon", trangThai: "dang" }]);
  nap(Array.from({ length: 349 }, (_, i) => ({ loai: "agent", id: `w9/${i + 1}`, cha: "w9", ten: `a${i + 1}`, trangThai: i % 2 ? "xong" : "dang", thoiGianMs: 1000 })));
  const luu = thuan(PCA.gonAgentChat(run.live.agent, "dung"));
  assert.equal(luu.length, 300);
  assert.equal(luu[0].id, "w9");
  assert.equal(luu[1].id, "w9/51");
  assert.ok(luu.every((x) => x.id && "cha" in x));
  assert.ok(!luu.some((x) => x.trangThai === "dang"), "agent còn chạy lưu thành trạng thái cuối (đã dừng)");
  assert.equal(PCA.gonAgentChat(new Map()), undefined);
  // trang Cài đặt hợp nhất: mục "agents"; nút Agents ở thanh bên dựng khi giao diện khởi động
  const muc = thuan(PCA.mucCaiDatThem.map(({ id, ten, icon, thuTu }) => ({ id, ten, icon, thuTu })));
  assert.deepEqual(muc, [{ id: "agents", ten: "Agents", icon: "bot", thuTu: 50 }]);
  assert.equal(typeof PCA.mucCaiDatThem[0].tao, "function");
  assert.equal(PCA.khiKhoiDong.size, 1);
  assert.equal(PCA.khiHienLai.size, 2, "vẽ bù khi hiện lại: luồng trực tiếp (sẵn có) + huy hiệu / bảng Agents");
  // Khung thử không có các móc: nạp vẫn êm.
  assert.doesNotThrow(() => napGiaoDien());
});

test("Agents · Gemini CLI: invoke_agent → agent (bắt đầu / xong / lỗi, tóm tắt, thời gian từ timestamp), vẫn phát bước", async () => {
  const ts = (s) => `2026-12-01T00:00:${String(s).padStart(2, "0")}.000Z`;
  const gem = inDong("gemini-agents", [
    { type: "init", timestamp: ts(0), session_id: "g-ag", model: "model-gia" },
    { type: "tool_use", timestamp: ts(1), tool_name: "invoke_agent", tool_id: "ia1", parameters: { agent_name: "codebase_investigator", prompt: "Tìm nơi gọi API trong dự án" } },
    { type: "tool_use", timestamp: ts(2), tool_name: "invoke_agent", tool_id: "ia2", parameters: { agent_name: "cli_help", prompt: "x".repeat(150) } },
    { type: "tool_use", timestamp: ts(2), tool_name: "read_file", tool_id: "r1", parameters: { file_path: "a.txt" } },
    { type: "tool_result", timestamp: ts(3), tool_id: "r1", status: "success", output: "abc" },
    { type: "tool_result", timestamp: "2026-12-01T00:00:05.500Z", tool_id: "ia1", status: "success", output: "Thấy 3 chỗ gọi API." },
    { type: "tool_result", timestamp: ts(6), tool_id: "ia2", status: "error", error: { type: "AGENT_ERROR", message: "Agent không chạy được" } },
    { type: "message", timestamp: ts(7), role: "assistant", content: "Xong.", delta: true },
    { type: "result", timestamp: ts(7), status: "success", stats: {} },
  ]);
  const ev = [];
  const kq = await hoi("gemini-cli", gem, { id: "gemini", quyen: "doc", onSuKien: (e) => ev.push(e) });
  assert.equal(kq.ok, true, kq.text);
  const ag = ev.filter((e) => e.loai === "agent");
  assert.deepEqual(thuan(ag.filter((e) => e.id === "ia1")), [
    { loai: "agent", id: "ia1", ten: "codebase_investigator: Tìm nơi gọi API trong dự án", kieu: "codebase_investigator", trangThai: "dang" },
    { loai: "agent", id: "ia1", trangThai: "xong", tomTat: "Thấy 3 chỗ gọi API.", thoiGianMs: 4500 },
  ]);
  const ia2 = ag.filter((e) => e.id === "ia2");
  assert.equal(ia2[0].ten, `cli_help: ${"x".repeat(99)}…`, "prompt cắt còn 100 ký tự");
  assert.deepEqual([ia2[1].trangThai, ia2[1].tomTat, ia2[1].thoiGianMs], ["loi", "Agent không chạy được", 4000]);
  assert.ok(!ag.some((e) => e.id === "r1"), "công cụ thường không phải agent");
  const buoc = ev.filter((e) => e.loai === "buoc" && e.id === "ia1");
  assert.deepEqual(
    buoc.map((e) => e.trangThai),
    ["dang", "xong"],
    "vẫn phát bước như trước",
  );
  assert.equal(buoc[0].ten, "Giao việc cho trợ lý phụ");
  const { run, nap } = napGiaoDien();
  nap(ev);
  assert.deepEqual(
    [...run.live.agent.values()].map((a) => [a.id, a.trangThai, a.kieu]),
    [
      ["ia1", "xong", "codebase_investigator"],
      ["ia2", "loi", "cli_help"],
    ],
  );
});

test("Agents · Codex: agent đẻ agent — cha = sender_thread_id của spawn_agent, trừ thread chính; wait không đổi cha", async () => {
  const codex = inDong("codex-agents", [
    { type: "thread.started", thread_id: "th-main" },
    { type: "item.started", item: { id: "c1", type: "collab_tool_call", tool: "spawn_agent", sender_thread_id: "th-main", receiver_thread_ids: ["a1"], prompt: "Viết test", agents_states: { a1: { status: "running" } }, status: "in_progress" } },
    { type: "item.started", item: { id: "c2", type: "collab_tool_call", tool: "spawn_agent", sender_thread_id: "a1", receiver_thread_ids: ["a2"], prompt: "Chạy lint", agents_states: { a2: { status: "pending_init" } }, status: "in_progress" } },
    { type: "item.completed", item: { id: "c3", type: "collab_tool_call", tool: "wait", sender_thread_id: "th-main", receiver_thread_ids: ["a1", "a2"], agents_states: { a1: { status: "completed", message: "Đã viết 3 test" }, a2: { status: "errored", message: "lint hỏng" } }, status: "completed" } },
    { type: "item.completed", item: { id: "m", type: "agent_message", text: "xong" } },
    { type: "turn.completed" },
  ]);
  const ev = [];
  const kq = await hoi("codex", codex, { id: "gpt", quyen: "sua", onSuKien: (e) => ev.push(e) });
  assert.equal(kq.ok, true, kq.text);
  const ag = (id) => ev.filter((e) => e.loai === "agent" && e.id === id);
  assert.ok(ag("a1").length && ag("a1").every((e) => !("cha" in e)), "agent cấp một (do thread chính đẻ) không có cha");
  assert.equal(ag("a2")[0].cha, "a1");
  assert.ok(!("cha" in ag("a2").at(-1)), "wait không đổi cha");
  const { run, nap } = napGiaoDien();
  nap(ev);
  const a2 = run.live.agent.get("a2");
  assert.deepEqual([a2.cha, a2.trangThai, a2.tomTat, run.live.agent.get("a1").trangThai], ["a1", "loi", "lint hỏng", "xong"]);
});
