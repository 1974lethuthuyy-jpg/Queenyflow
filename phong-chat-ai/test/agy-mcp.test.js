// Kiểm thử 🌐 / 🖥 cho Gemini qua Antigravity CLI (Ultraconnector, thử nghiệm): agy không có cờ nạp MCP cho một lần chạy,
// nên app "agy mcp add" máy chủ của phòng ngay trước lượt và "agy mcp remove" ngay sau (cả khi lỗi), chỉ ở ⚡ Toàn quyền.
// Dùng agy giả ghi cấu hình MCP vào một file JSON — không chạy agy thật, không đụng cấu hình thật.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cli = require("../cli");

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "pca-agy-mcp-"));
const thuMucApp = path.join(tam, "app");
fs.mkdirSync(thuMucApp, { recursive: true });
const cauHinhMcp = path.join(tam, "mcp_config.json");
const nhatKy = path.join(tam, "nhat-ky.jsonl");
process.env.XTA_GIA_MCP = cauHinhMcp;
process.env.XTA_GIA_NHAT_KY = nhatKy;

// agy giả: "mcp add [--env K=V]… <tên> -- <lệnh> <tham số…>" / "mcp remove <tên>" sửa file cấu hình; lượt chạy (-p) trả
// về danh sách máy chủ đang có. XTA_GIA_ADD_LOI=1 → add báo lỗi; XTA_GIA_REMOVE_LOI=1 → remove báo lỗi khác "not found".
const agyGia = path.join(tam, "agy.js");
fs.writeFileSync(
  agyGia,
  `const fs=require("fs");const a=process.argv.slice(2);const f=process.env.XTA_GIA_MCP;
const doc=()=>{try{return JSON.parse(fs.readFileSync(f,"utf8"))}catch{return {mcpServers:{}}}};
fs.appendFileSync(process.env.XTA_GIA_NHAT_KY,JSON.stringify(a)+"\\n");
if(a[0]==="mcp"){const c=doc();
 if(a[1]==="add"){if(process.env.XTA_GIA_ADD_LOI){process.stderr.write("error: invalid server command\\n");process.exit(1)}
  const i=a.indexOf("--");const env={};for(let k=2;k<i;k++){if(a[k]==="--env"){const[x,...y]=a[++k].split("=");env[x]=y.join("=")}}
  const ten=a[i-1];if(c.mcpServers[ten]){process.stderr.write("server already exists\\n");process.exit(1)}
  c.mcpServers[ten]={command:a[i+1],args:a.slice(i+2),env};fs.writeFileSync(f,JSON.stringify(c));process.exit(0)}
 if(a[1]==="remove"){if(process.env.XTA_GIA_REMOVE_LOI){process.stderr.write("keyring locked\\n");process.exit(1)}
  if(!c.mcpServers[a[2]]){process.stderr.write("MCP server "+a[2]+" not found\\n");process.exit(1)}
  delete c.mcpServers[a[2]];fs.writeFileSync(f,JSON.stringify(c));process.exit(0)}}
const c=doc();
process.stdout.write(JSON.stringify({event:"result",result:{conversation_id:"c",status:"SUCCESS",response:"OK "+JSON.stringify(Object.keys(c.mcpServers))}})+"\\n");`,
);
const lenh = `${JSON.stringify(process.execPath)} ${JSON.stringify(agyGia)}`;
const UUID = "0123abcd-0123-4567-89ab-0123456789ab";
const CDP = `ws://127.0.0.1:9333/devtools/browser/${UUID}`;

const datLai = () => {
  fs.rmSync(cauHinhMcp, { force: true });
  fs.rmSync(nhatKy, { force: true });
  fs.rmSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY), { force: true });
  delete process.env.XTA_GIA_ADD_LOI;
  delete process.env.XTA_GIA_REMOVE_LOI;
};
const docNhatKy = () => (fs.existsSync(nhatKy) ? fs.readFileSync(nhatKy, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const mayChuCon = () => (fs.existsSync(cauHinhMcp) ? Object.keys(JSON.parse(fs.readFileSync(cauHinhMcp, "utf8")).mcpServers) : []);
const hoi = (phong, them = {}) => {
  const suKien = [];
  return cli
    .hoi({
      id: "gemini",
      cauHinh: { engine: "agy", lenh, model: "", effort: "", thamSoThem: [] },
      phong: { id: "p1", thuMucThem: [], ...phong },
      prompt: "xin chào",
      thuMucApp,
      maYeuCau: them.ma || `m${Math.random().toString(36).slice(2)}`,
      onSuKien: (e) => suKien.push(e),
    })
    .then((kq) => ({ kq, suKien }));
};

test("⚡ Toàn quyền + 🌐: gắn máy chủ trình duyệt (qua CDP của phòng) trước lượt, gỡ ngay sau; lượt thấy máy chủ đó", async () => {
  datLai();
  const { kq, suKien } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, `OK ${JSON.stringify([cli.TEN_MCP_AGY["trinh-duyet"]])}`, "trong lượt chạy, agy có máy chủ trình duyệt");
  assert.deepEqual(mayChuCon(), [], "xong lượt: đã gỡ");
  assert.equal(fs.existsSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY)), false, "gỡ xong thì xóa dấu");
  const nk = docNhatKy();
  const add = nk.find((a) => a[0] === "mcp" && a[1] === "add");
  assert.ok(add, "có gọi agy mcp add");
  const i = add.indexOf("--");
  assert.equal(add[i - 1], "xtai-trinh-duyet");
  assert.ok(add.includes("--env") && add.some((x) => x.startsWith("npm_config_prefix=")), "biến môi trường của máy chủ đi qua --env");
  const lenhMcp = add.slice(i + 1);
  assert.ok(lenhMcp.includes("@playwright/mcp@0.0.86"));
  assert.equal(lenhMcp[lenhMcp.indexOf("--cdp-endpoint") + 1], CDP, "gắn vào trình duyệt riêng của phòng");
  assert.ok(!lenhMcp.includes("--ignore-roots"), "⚡ giữ workspace như các AI khác ở mức này");
  // Thứ tự: dọn sót → add → lượt chạy (-p) → remove.
  const thuTu = nk.map((a) => (a[0] === "mcp" ? `${a[1]}` : "chay"));
  assert.deepEqual(thuTu, ["remove", "add", "chay", "remove"]);
  assert.ok(suKien.some((e) => e.loai === "ghi-chu" && /Đã gắn tạm 🌐 Trình duyệt cho Antigravity CLI \(thử nghiệm\)/.test(e.text)));
});

test("⚡ + 🌐 + 🖥: gắn cả hai máy chủ, gỡ cả hai", async () => {
  datLai();
  const { kq } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true, manHinh: true }, trinhDuyetCdp: CDP });
  assert.equal(kq.ok, true, kq.text);
  assert.deepEqual(JSON.parse(kq.text.slice(3)).sort(), ["xtai-man-hinh", "xtai-trinh-duyet"]);
  assert.deepEqual(mayChuCon(), []);
});

test("Mức khác ⚡ (👁 / ✏️ / 💬): không đụng cấu hình MCP của agy", async () => {
  for (const quyen of ["doc", "sua", "chat"]) {
    datLai();
    const { kq } = await hoi({ quyen, mayTinh: { trinhDuyet: true, manHinh: true }, trinhDuyetCdp: CDP });
    assert.equal(kq.ok, true, kq.text);
    assert.equal(kq.text, "OK []");
    assert.deepEqual(docNhatKy().filter((a) => a[0] === "mcp"), [], quyen);
  }
  // ⚡ nhưng không bật 🌐 / 🖥: cũng không.
  datLai();
  await hoi({ quyen: "toan", mayTinh: {} });
  assert.deepEqual(docNhatKy().filter((a) => a[0] === "mcp"), []);
});

test("agy mcp add báo lỗi: lượt vẫn chạy (không có trình duyệt) và báo một dòng; không để lại gì", async () => {
  datLai();
  process.env.XTA_GIA_ADD_LOI = "1";
  const { kq } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.text, "OK []");
  assert.match(kq.thongBao, /Antigravity CLI chưa nhận công cụ máy tính \(thử nghiệm\) — 🌐 Trình duyệt: error: invalid server command/);
  assert.deepEqual(mayChuCon(), []);
  assert.equal(fs.existsSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY)), false);
});

test("Gỡ không được (agy lỗi): giữ dấu; lần mở app sau donMcpAgySot gỡ nốt rồi xóa dấu", async () => {
  datLai();
  process.env.XTA_GIA_REMOVE_LOI = "1";
  // Lần dọn sót đầu lượt cũng lỗi "keyring locked" — không sao, add vẫn chạy được vì chưa có.
  const { kq } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
  assert.equal(kq.ok, true, kq.text);
  assert.deepEqual(mayChuCon(), ["xtai-trinh-duyet"], "agy không gỡ được");
  const dau = JSON.parse(fs.readFileSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY), "utf8"));
  assert.deepEqual(dau.ten, ["xtai-trinh-duyet"]);
  delete process.env.XTA_GIA_REMOVE_LOI;
  assert.equal(await cli.donMcpAgySot(thuMucApp, { engine: "agy", lenh }), true);
  assert.deepEqual(mayChuCon(), []);
  assert.equal(fs.existsSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY)), false);
  // Không có dấu: không chạy agy.
  fs.rmSync(nhatKy, { force: true });
  assert.equal(await cli.donMcpAgySot(thuMucApp, { engine: "agy", lenh }), false);
  assert.deepEqual(docNhatKy(), []);
});

test("Dấu ghi tên lạ (không phải của app): donMcpAgySot không gỡ máy chủ của người dùng", async () => {
  datLai();
  fs.writeFileSync(cauHinhMcp, JSON.stringify({ mcpServers: { "cua-toi": { command: "x" } } }));
  fs.writeFileSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY), JSON.stringify({ ten: ["cua-toi"] }));
  assert.equal(await cli.donMcpAgySot(thuMucApp, { engine: "agy", lenh }), false);
  assert.deepEqual(mayChuCon(), ["cua-toi"]);
  assert.deepEqual(docNhatKy(), []);
});

test("Sót từ lần trước (app tắt ngang): lượt mới gỡ trước rồi gắn lại, không báo trùng tên", async () => {
  datLai();
  fs.writeFileSync(cauHinhMcp, JSON.stringify({ mcpServers: { "xtai-trinh-duyet": { command: "cu" }, "cua-toi": { command: "x" } } }));
  const { kq } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
  assert.equal(kq.ok, true, kq.text);
  assert.equal(kq.thongBao, undefined, "gắn được, không có cảnh báo");
  assert.deepEqual(mayChuCon(), ["cua-toi"], "máy chủ của người dùng còn nguyên");
});

test("Bấm Dừng trước lượt: không gắn gì", async () => {
  datLai();
  cli.dung("dung-som");
  const { kq } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP }, { ma: "dung-som" });
  assert.equal(kq.daDung, true);
  assert.deepEqual(docNhatKy(), []);
});

test("Dấu là tập hợp: gỡ lỗi ở lượt trước, lượt sau đổi 🖥 → 🌐 vẫn gỡ nốt máy chủ cũ; lượt không ⚡ cũng dọn trước khi chạy", async () => {
  datLai();
  process.env.XTA_GIA_REMOVE_LOI = "1";
  await hoi({ quyen: "toan", mayTinh: { manHinh: true } });
  assert.deepEqual(mayChuCon(), ["xtai-man-hinh"], "lượt 1: gỡ không được");
  delete process.env.XTA_GIA_REMOVE_LOI;
  const { kq } = await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
  assert.equal(kq.text, `OK ${JSON.stringify(["xtai-trinh-duyet"])}`, "lượt 2 chỉ có 🌐 — 🖥 cũ đã được gỡ TRƯỚC khi chạy");
  assert.deepEqual(mayChuCon(), []);
  assert.equal(fs.existsSync(path.join(thuMucApp, cli.FILE_DAU_MCP_AGY)), false);
  // Sót lại rồi người dùng hạ về 👁: lượt đó vẫn dọn trước khi chạy agy
  process.env.XTA_GIA_REMOVE_LOI = "1";
  await hoi({ quyen: "toan", mayTinh: { manHinh: true } });
  delete process.env.XTA_GIA_REMOVE_LOI;
  const { kq: kq3 } = await hoi({ quyen: "doc", mayTinh: {} });
  assert.equal(kq3.text, "OK []", "lượt 👁 không thấy công cụ máy tính của lượt ⚡ trước");
  assert.deepEqual(mayChuCon(), []);
});

test("Gắn lỗi / quá giờ vẫn được gỡ sau lượt (add có thể đã ghi vào cấu hình)", async () => {
  datLai();
  process.env.XTA_GIA_ADD_LOI = "1";
  await hoi({ quyen: "toan", mayTinh: { trinhDuyet: true }, trinhDuyetCdp: CDP });
  delete process.env.XTA_GIA_ADD_LOI;
  const nk = docNhatKy().filter((a) => a[0] === "mcp").map((a) => a[1]);
  assert.deepEqual(nk, ["remove", "add", "remove"], "vẫn gỡ sau lượt dù add báo lỗi");
});

test.after(() => fs.rmSync(tam, { recursive: true, force: true }));
