// Kiểm thử han-muc.js (đọc hạn mức 5 giờ / tuần) bằng CLI giả — không gọi dịch vụ thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const hanMuc = require("../han-muc");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-hm-"));
const node = JSON.stringify(process.execPath);
function taoGia(ten, code) {
  const f = path.join(tam, `${ten}.js`);
  fs.writeFileSync(f, code);
  return `${node} ${JSON.stringify(f)}`;
}

// Claude giả: trả lời control_request initialize + get_usage (dạng cũ five_hour/seven_day hoặc dạng mới limits[]).
const claudeGia = (dang) =>
  taoGia(
    `claude-${dang}`,
    `let buf="";process.stdin.on("data",d=>{buf+=d;let i;while((i=buf.indexOf("\\n"))>=0){const o=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);
if(o.type!=="control_request")continue;
const ok=(r)=>process.stdout.write(JSON.stringify({type:"control_response",response:{subtype:"success",request_id:o.request_id,response:r}})+"\\n");
if(o.request.subtype==="initialize"){ok({commands:[]});continue;}
if(o.request.subtype==="get_usage"){
 if(${JSON.stringify(dang)}==="cu") ok({subscription_type:"max",rate_limits_available:true,rate_limits:{five_hour:{utilization:42.5,resets_at:"2026-11-29T15:00:00Z"},seven_day:{utilization:63,resets_at:"2026-12-01T09:00:00Z"},seven_day_opus:null,model_scoped:[{display_name:"Fable",utilization:10,resets_at:null}]}});
 else if(${JSON.stringify(dang)}==="moi") ok({subscription_type:"pro",rate_limits:{limits:[{kind:"session",group:"session",percent:91,resets_at:"2026-11-29T15:00:00Z",severity:"warning",is_active:true},{kind:"weekly_all",group:"weekly",percent:30,resets_at:"2026-12-02T09:00:00Z",severity:"normal",is_active:false}]}});
 else ok({rate_limits_available:false,rate_limits:null});
}}});`,
  );

// Codex app-server giả: JSON-RPC theo dòng.
const codexGia = (hong) =>
  taoGia(
    `codex-${hong ? "hong" : "ok"}`,
    `let buf="";process.stdin.on("data",d=>{buf+=d;let i;while((i=buf.indexOf("\\n"))>=0){const o=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);
const tra=(m)=>process.stdout.write(JSON.stringify(m)+"\\n");
if(o.method==="initialize")tra({id:o.id,result:{userAgent:"codex"}});
else if(o.method==="account/rateLimits/read"){ ${hong ? 'tra({id:o.id,error:{code:-32600,message:"not logged in"}});' : 'tra({id:o.id,result:{rateLimits:{limitId:"codex",primary:{usedPercent:12,windowDurationMins:300,resetsAt:1764428400},secondary:{usedPercent:55,windowDurationMins:10080,resetsAt:1764900000},planType:"plus"},rateLimitsByLimitId:{codex:{limitId:"codex"}}}});'} }
}});`,
  );

const agyGia = taoGia(
  "agy",
  `const a=process.argv.slice(2);const lenh=a[a.indexOf("-p")+1];
if(lenh==="/usage")process.stdout.write(JSON.stringify({plan:"Google AI Pro",models:[{model:"Gemini 4 Argon",quota:{remainingFraction:0.25,resetTime:"2026-11-29T16:00:00Z",window:"5 hours"}},{model:"Weekly limit",remainingFraction:0.8,resetTime:"2026-12-03T00:00:00Z"}]},null,2));
else process.exit(2);`,
);

test("Claude: get_usage dạng five_hour/seven_day + model_scoped", async () => {
  const kq = await hanMuc.layHanMuc({ engine: "claude", lenh: claudeGia("cu") });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.goi, "max");
  const nam = kq.cuaSo.find((c) => c.khoa === "5h");
  assert.equal(nam.phanTram, 42.5);
  assert.equal(nam.datLaiLuc, Date.parse("2026-11-29T15:00:00Z"));
  assert.equal(kq.cuaSo.find((c) => c.khoa === "tuan").phanTram, 63);
  assert.ok(kq.cuaSo.some((c) => c.nhan === "Tuần · Fable"));
});

test("Claude: get_usage dạng limits[] mới và tài khoản không có hạn mức gói", async () => {
  const kq = await hanMuc.layHanMuc({ engine: "claude", lenh: claudeGia("moi") });
  assert.equal(kq.ok, true);
  assert.equal(kq.cuaSo.find((c) => c.khoa === "5h").phanTram, 91);
  assert.equal(kq.cuaSo.find((c) => c.khoa === "tuan").phanTram, 30);
  const khong = await hanMuc.layHanMuc({ engine: "claude", lenh: claudeGia("api") });
  assert.equal(khong.ok, false);
  assert.match(khong.loi, /không có hạn mức gói/);
});

test("Codex: app-server account/rateLimits/read", async () => {
  const kq = await hanMuc.layHanMuc({ engine: "codex", lenh: codexGia(false) });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.cuaSo.find((c) => c.khoa === "5h").phanTram, 12);
  assert.equal(kq.cuaSo.find((c) => c.khoa === "tuan").phanTram, 55);
  assert.equal(kq.cuaSo.find((c) => c.khoa === "5h").datLaiLuc, 1764428400 * 1000);
  assert.equal(kq.goi, "plus");
});

test("Codex: app-server lỗi → đọc token_count trong nhật ký phiên", async () => {
  const home = path.join(tam, "codex-home");
  const dir = path.join(home, "sessions", "2026", "11", "29");
  fs.mkdirSync(dir, { recursive: true });
  const dong = [
    { timestamp: "2026-11-29T10:00:00Z", type: "event_msg", payload: { type: "token_count", info: null, rate_limits: { primary: { used_percent: 10, window_minutes: 300, resets_at: 1764428400 } } } },
    { timestamp: "2026-11-29T11:00:00Z", type: "event_msg", payload: { type: "token_count", info: null, rate_limits: { primary: { used_percent: 77, window_minutes: 300, resets_at: 1764428400 }, secondary: { used_percent: 20, window_minutes: 10080, resets_at: 1764900000 } } } },
    { timestamp: "2026-11-29T11:00:01Z", type: "event_msg", payload: { type: "turn_complete" } },
  ];
  fs.writeFileSync(path.join(dir, "rollout-2026-11-29T10-00-00-abc.jsonl"), dong.map((x) => JSON.stringify(x)).join("\n"));
  const cu = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    const kq = await hanMuc.layHanMuc({ engine: "codex", lenh: codexGia(true) });
    assert.equal(kq.ok, true, kq.loi);
    assert.equal(kq.nguon, "Nhật ký phiên Codex");
    assert.equal(kq.cuaSo.find((c) => c.khoa === "5h").phanTram, 77);
    assert.equal(kq.cuaSo.find((c) => c.khoa === "tuan").phanTram, 20);
  } finally {
    if (cu === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = cu;
  }
});

test("Antigravity: /usage JSON lạ → tìm xô hạn mức, đổi 'còn lại' thành 'đã dùng'", async () => {
  const kq = await hanMuc.layHanMuc({ engine: "agy", lenh: agyGia });
  assert.equal(kq.ok, true, kq.loi);
  assert.equal(kq.goi, "Google AI Pro");
  const nam = kq.cuaSo.find((c) => c.khoa === "5h");
  assert.equal(nam.phanTram, 75);
  assert.equal(nam.datLaiLuc, Date.parse("2026-11-29T16:00:00Z"));
  assert.equal(kq.cuaSo.find((c) => c.khoa === "tuan").phanTram, 20);
});

test("hopNhat: sự kiện trong lúc chạy cập nhật đúng cửa sổ, giữ cửa sổ khác", () => {
  const cu = { ok: true, cuaSo: [{ khoa: "5h", nhan: "Giới hạn 5 giờ", phanTram: 40, datLaiLuc: 1 }, { khoa: "tuan", nhan: "Hạn mức tuần", phanTram: 60, datLaiLuc: 2 }], nguon: "x" };
  const moi = hanMuc.hopNhat(cu, { cuaSo: [{ khoa: "5h", phanTram: 85, datLaiLuc: null }], trangThai: "allowed_warning" });
  assert.equal(moi.cuaSo.find((c) => c.khoa === "5h").phanTram, 85);
  assert.equal(moi.cuaSo.find((c) => c.khoa === "5h").datLaiLuc, 1);
  assert.equal(moi.cuaSo.find((c) => c.khoa === "tuan").phanTram, 60);
  assert.equal(moi.trangThai, "allowed_warning");
});

test("cli: Claude phát sự kiện hạn mức + vòng đời agent con; Codex phát agent con", async () => {
  const claude = taoGia(
    "claude-su-kien",
    `let b="";process.stdin.on("data",d=>{b+=d;if(!b.includes("\\n")||b==="x")return;b="x";const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({type:"system",subtype:"init",session_id:"s"});
o({type:"rate_limit_event",rate_limit_info:{status:"allowed_warning",rateLimitType:"five_hour",utilization:0.82,resetsAt:1764428400}});
o({type:"system",subtype:"task_started",task_id:"t1",description:"Đọc mã nguồn",subagent_type:"Explore"});
o({type:"system",subtype:"task_progress",task_id:"t1",description:"Đọc mã nguồn",usage:{total_tokens:5000,tool_uses:3,duration_ms:2000},last_tool_name:"Grep"});
o({type:"system",subtype:"task_notification",task_id:"t1",status:"completed",summary:"Xong",output_file:"x"});
o({type:"result",subtype:"success",is_error:false,result:"ok",session_id:"s"});});process.stdin.on("end",()=>process.exit(0));`,
  );
  const ev = [];
  const kq = await cli.hoi({ id: "claude", cauHinh: { engine: "claude", lenh: claude }, phong: { quyen: "doc", chiaAgent: true }, prompt: "x", thuMucApp: tam, onSuKien: (e) => ev.push(e) });
  assert.equal(kq.ok, true, kq.text);
  const hm = ev.find((e) => e.loai === "han-muc");
  assert.equal(hm.cuaSo[0].khoa, "5h");
  assert.equal(Math.round(hm.cuaSo[0].phanTram), 82);
  assert.equal(hm.cuaSo[0].datLaiLuc, 1764428400000);
  const ag = ev.filter((e) => e.loai === "agent" && e.id === "t1");
  assert.equal(ag[0].trangThai, "dang");
  assert.equal(ag[1].congCuCuoi, "Grep");
  assert.equal(ag.at(-1).trangThai, "xong");
  assert.equal(ag.at(-1).tomTat, "Xong");

  const codex = taoGia(
    "codex-agent",
    `let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const o=(x)=>process.stdout.write(JSON.stringify(x)+"\\n");
o({type:"thread.started",thread_id:"t"});
o({type:"item.started",item:{id:"i1",type:"collab_tool_call",tool:"spawn_agent",sender_thread_id:"t",receiver_thread_ids:["a1"],prompt:"Viết test",agents_states:{a1:{status:"running"}},status:"in_progress"}});
o({type:"item.completed",item:{id:"i2",type:"collab_tool_call",tool:"wait",sender_thread_id:"t",receiver_thread_ids:["a1"],agents_states:{a1:{status:"completed",message:"Đã viết 3 test"}},status:"completed"}});
o({type:"item.completed",item:{id:"i3",type:"agent_message",text:"xong. args="+JSON.stringify(process.argv.slice(2))}});o({type:"turn.completed"});});`,
  );
  const ev2 = [];
  const kq2 = await cli.hoi({ id: "gpt", cauHinh: { engine: "codex", lenh: codex }, phong: { quyen: "sua", chiaAgent: true }, prompt: "x", thuMucApp: tam, onSuKien: (e) => ev2.push(e) });
  assert.equal(kq2.ok, true, kq2.text);
  assert.ok(kq2.text.includes("features.multi_agent=true"));
  const a1 = ev2.filter((e) => e.loai === "agent" && e.id === "a1");
  assert.equal(a1[0].ten, "Viết test");
  assert.equal(a1.at(-1).trangThai, "xong");
  assert.equal(a1.at(-1).tomTat, "Đã viết 3 test");
});

test("cli: Claude mức Chỉ đọc dùng tên công cụ Agent (không còn Task); chia agent thêm Workflow", async () => {
  const claude = taoGia(
    "claude-args",
    `let b="";process.stdin.on("data",d=>{b+=d;if(!b.includes("\\n")||b==="x")return;b="x";process.stdout.write(JSON.stringify({type:"result",subtype:"success",is_error:false,result:JSON.stringify(process.argv.slice(2))})+"\\n");});process.stdin.on("end",()=>process.exit(0));`,
  );
  const kq = await cli.hoi({ id: "claude", cauHinh: { engine: "claude", lenh: claude }, phong: { quyen: "doc", chiaAgent: true }, prompt: "x", thuMucApp: tam });
  const args = JSON.parse(kq.text);
  const tools = args[args.indexOf("--tools") + 1].split(",");
  assert.ok(tools.includes("Agent") && tools.includes("Workflow"));
  assert.ok(!tools.includes("Task"));
  const kq2 = await cli.hoi({ id: "claude", cauHinh: { engine: "claude", lenh: claude }, phong: { quyen: "sua", chiaAgent: false }, prompt: "x", thuMucApp: tam });
  const a2 = JSON.parse(kq2.text);
  assert.ok(a2.includes("Agent") && !a2.includes("Workflow") && !a2.includes("Task"));
});
