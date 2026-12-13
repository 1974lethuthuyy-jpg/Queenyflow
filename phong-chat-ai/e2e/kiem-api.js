// E2E kết nối bằng API key (Ultraconnector), app thật + máy chủ API giả (SDK thật của app gọi tới) + CLI giả:
//  1) Kết nối AI: 4 thẻ, chế độ Gói / API key / Tự động; lưu key qua giao diện (mã hóa, ô nhập xóa ngay), key quá ngắn bị
//     từ chối; Kiểm tra key (Claude: models.list, DeepSeek: số dư); key không nằm trong du-lieu.json / DOM / localStorage.
//  2) Phòng 💬 gọi API trực tiếp: Claude, DeepSeek, GPT (Tự động → API trước).
//  3) Tự động: OpenAI hết tiền → lượt chạy bằng gói tháng (Codex), API tạm ngưng; API key: Claude hết tiền → báo lỗi, không
//     chuyển gói.
//  4) Phòng có công cụ: Claude Code chạy bằng key Claude; DeepSeek chạy Claude Code với key DeepSeek, thư mục cấu hình
//     riêng (không lộ key Claude). Xóa key. Không lỗi JS.
// Dùng: xvfb-run -a node e2e/kiem-api.js     (NET_FETCH=1: ép gọi API qua fetch của Electron như máy dùng proxy)
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { thuMucTam, taoBaoCao, duLieuMau, phongMau, moApp, guiVaCho, docJsonl } = require("./chung");
const { moMayChu, CHE_DO_LOI } = require("./may-chu-api");

const D = thuMucTam(`api${process.env.NET_FETCH ? "-net" : ""}`);
const GHI = path.join(D, "cli.jsonl");
const KHOA = { anthropic: "sk-ant-api03-E2E-THU-NGHIEM-ABCDEFGH-1111", openai: "sk-proj-E2E-THU-NGHIEM-ABCDEFGH-2222", deepseek: "sk-E2E-DEEPSEEK-THU-NGHIEM-3333" };
const { kiem, ket } = taoBaoCao();

(async () => {
  const mc = await moMayChu();
  const ud = path.join(D, "ud");
  const thuMuc = path.join(D, "du-an");
  fs.mkdirSync(thuMuc, { recursive: true });
  const { app, w, loi } = await moApp({
    ud,
    duLieu: duLieuMau({
      phong: [phongMau("p1", { ten: "Chat API" }), phongMau("p2", { ten: "Có công cụ", taoLuc: Date.now() - 1000, quyen: "doc", thuMuc })],
      ai: { claude: { batDau: true, engine: "claude", ketNoi: "api" }, gpt: { batDau: true, engine: "codex", ketNoi: "tu-dong" }, deepseek: { batDau: true, engine: "deepseek" } },
    }),
    env: {
      XTA_GIA_GHI: GHI,
      XTA_API_NGUON_ANTHROPIC: mc.url,
      XTA_API_NGUON_OPENAI: `${mc.url}/v1`,
      XTA_API_NGUON_GOOGLE: mc.url,
      XTA_API_NGUON_DEEPSEEK: mc.url,
      ...(process.env.NET_FETCH ? { XTA_DUNG_NET_FETCH: "1" } : {}),
    },
  });

  // ---------------------------------------------------------------- 1) Kết nối AI
  await w.click("#nut-ket-noi");
  await w.waitForSelector(".lop-phu .ket-noi", { state: "visible", timeout: 8000 });
  await w.waitForTimeout(600);
  const the = (i) => `.ket-noi .the-ai[data-ai="${["claude", "gemini", "gpt", "deepseek"][i]}"]`;
  const dsThe = await w.evaluate(() =>
    [...document.querySelectorAll(".ket-noi > .the-ai")].map((t) => ({
      ten: t.querySelector(".the-ai-ten .ten")?.textContent,
      cheDo: t.querySelector(".che-do")?.value,
      khoa: t.querySelector(".che-do")?.disabled,
      api: !t.querySelector(".khung-api")?.hidden,
      ttKhoa: t.querySelector(".tt-khoa")?.textContent,
      dangNhap: !t.querySelector(".dang-nhap")?.hidden,
    })),
  );
  kiem(dsThe.length === 4 && dsThe.map((t) => t.ten).join() === "Claude,Gemini,GPT,DeepSeek", "1) 4 thẻ AI, DeepSeek cuối", dsThe.map((t) => t.ten));
  kiem(dsThe[0].cheDo === "api" && dsThe[0].api && /Chưa có key Claude API/.test(dsThe[0].ttKhoa), "1) Claude: API key, hiện khung key, chưa có key", dsThe[0]);
  kiem(dsThe[1].cheDo === "goi" && !dsThe[1].api, "1) Gemini: gói tháng, ẩn khung key", dsThe[1]);
  kiem(dsThe[2].cheDo === "tu-dong" && dsThe[2].api, "1) GPT: Tự động", dsThe[2]);
  kiem(dsThe[3].cheDo === "api" && dsThe[3].khoa && dsThe[3].api && !dsThe[3].dangNhap, "1) DeepSeek: chỉ API key (khóa ô chọn), không có Đăng nhập", dsThe[3]);
  const luuKhoa = async (i, khoa, cuoi) => {
    await w.fill(`${the(i)} .o-khoa`, khoa);
    await w.press(`${the(i)} .o-khoa`, "Enter");
    await w.waitForFunction((s) => document.querySelector(`${s.t} .tt-khoa`)?.textContent.includes(`…${s.c}`), { t: the(i), c: cuoi }, { timeout: 10000 }).catch(() => {});
    return w.evaluate((t) => ({ o: document.querySelector(`${t} .o-khoa`).value, tt: document.querySelector(`${t} .tt-khoa`).textContent, kq: document.querySelector(`${t} .ket-qua-khoa`).textContent }), the(i));
  };
  const lc = await luuKhoa(0, KHOA.anthropic, "1111");
  kiem(lc.o === "" && /Đã lưu key Claude API \(Anthropic\) …1111/.test(lc.tt) && /mã hóa/.test(lc.kq), "1) lưu key Claude: ô nhập trống ngay, hiện …1111", lc);
  kiem(/…2222/.test((await luuKhoa(2, KHOA.openai, "2222")).tt), "1) lưu key OpenAI", null);
  kiem(/…3333/.test((await luuKhoa(3, KHOA.deepseek, "3333")).tt), "1) lưu key DeepSeek", null);
  await w.fill(`${the(0)} .o-khoa`, "abc");
  await w.click(`${the(0)} .luu-khoa`);
  await w.waitForTimeout(500);
  const ngan = await w.evaluate((t) => ({ kq: document.querySelector(`${t} .ket-qua-khoa`).textContent, tt: document.querySelector(`${t} .tt-khoa`).textContent }), the(0));
  kiem(/⚠️/.test(ngan.kq) && /…1111/.test(ngan.tt), "1) key quá ngắn: báo lỗi, giữ key cũ", ngan);
  const kiemKhoa = async (i) => {
    await w.click(`${the(i)} .kiem-khoa`);
    await w.waitForFunction((t) => !/Đang kiểm tra/.test(document.querySelector(`${t} .ket-qua-khoa`).textContent), the(i), { timeout: 15000 }).catch(() => {});
    return w.textContent(`${the(i)} .ket-qua-khoa`);
  };
  kiem(/✅ Key hợp lệ/.test(await kiemKhoa(0)), "1) Kiểm tra key Claude → hợp lệ", null);
  const kds = await kiemKhoa(3);
  kiem(/số dư 12\.34 USD/.test(kds), "1) Kiểm tra key DeepSeek → số dư", kds);
  // SDK Anthropic gửi key ở x-api-key hoặc Authorization (tùy bản) — chỉ cần đúng key.
  const coKhoa = (r, k) => [r.headers["x-api-key"], r.headers.authorization].some((h) => h === k || h === `Bearer ${k}`);
  kiem(mc.nhatKy.some((r) => r.url.startsWith("/v1/models") && coKhoa(r, KHOA.anthropic)), "1) Kiểm tra key gửi đúng key Claude tới API", null);
  await w.screenshot({ path: path.join(D, "1-ket-noi-api.png") });
  await w.waitForTimeout(800);
  const duLieu = fs.readFileSync(path.join(ud, "du-lieu.json"), "utf8");
  const fileKhoa = fs.readFileSync(path.join(ud, "khoa-api.json"), "utf8");
  const dom = await w.evaluate(() => document.documentElement.outerHTML + JSON.stringify(localStorage));
  kiem(![duLieu, fileKhoa, dom].some((s) => Object.values(KHOA).some((k) => s.includes(k) || s.includes("THU-NGHIEM"))), "1) key không nằm trong du-lieu.json, khoa-api.json (bản rõ), DOM, localStorage", null);
  await w.keyboard.press("Escape");
  await w.waitForTimeout(400);

  // ---------------------------------------------------------------- 2) Phòng 💬 gọi API trực tiếp
  const c1 = await guiVaCho(w, "p1", "@claude chào em", { ai: "claude" });
  const rc = mc.nhatKy.filter((r) => r.url.startsWith("/v1/messages")).at(-1);
  kiem(c1 && !c1.loi && c1.text === "Xin chào anh!" && /· API/.test(c1.model || "") && !!rc && coKhoa(rc, KHOA.anthropic), "2) Claude qua API: trả lời, nhãn · API, đúng key", { c1 });
  const d1 = await guiVaCho(w, "p1", "@deepseek chào nhé", { ai: "deepseek" });
  const rd = mc.nhatKy.filter((r) => r.url.startsWith("/chat/completions")).at(-1);
  kiem(d1 && !d1.loi && /Chào từ DeepSeek/.test(d1.text) && rd?.headers.authorization === `Bearer ${KHOA.deepseek}`, "2) DeepSeek qua API: trả lời, đúng key", { d1 });
  const g1 = await guiVaCho(w, "p1", "@gpt chào", { ai: "gpt" });
  const rg = mc.nhatKy.filter((r) => r.url.startsWith("/v1/responses")).at(-1);
  kiem(g1 && !g1.loi && /Chào từ GPT/.test(g1.text) && rg?.headers.authorization === `Bearer ${KHOA.openai}`, "2) GPT Tự động: gọi API trước, đúng key", { g1 });

  // ---------------------------------------------------------------- 3) Hết tiền
  CHE_DO_LOI.openai = "het-tien";
  const truocCli = docJsonl(GHI).length;
  const g2 = await guiVaCho(w, "p1", "@gpt lần hai", { ai: "gpt", cho: 30000 });
  const cx = docJsonl(GHI).slice(truocCli).find((l) => l.cli === "codex");
  kiem(g2 && !g2.loi && /CODEX-CLI apiKey=khong/.test(g2.text) && cx && !cx.codexKey, "3) Tự động: OpenAI hết tiền → chạy bằng gói tháng (Codex, không key)", { g2, cx: !!cx });
  const tt = await w.evaluate(() => window.api.khoaApi.trangThai());
  kiem(tt?.openai?.tamNgung?.ma === "het-tien", "3) API OpenAI tạm ngưng sau khi hết tiền", tt?.openai);
  delete CHE_DO_LOI.openai;
  CHE_DO_LOI.anthropic = "het-tien";
  const c2 = await guiVaCho(w, "p1", "@claude lần hai", { ai: "claude" });
  kiem(c2 && c2.loi && /hết tiền|credit|nạp/i.test(c2.text) && !docJsonl(GHI).slice(truocCli).some((l) => l.cli === "claude"), "3) API key: Claude hết tiền → báo lỗi, không chuyển gói", c2);
  delete CHE_DO_LOI.anthropic;

  // ---------------------------------------------------------------- 4) Phòng có công cụ
  const truoc4 = docJsonl(GHI).length;
  const c3 = await guiVaCho(w, "p2", "@claude đọc thư mục", { ai: "claude" });
  const lcl = docJsonl(GHI).slice(truoc4).find((l) => l.cli === "claude");
  kiem(c3 && !c3.loi && lcl?.env.ANTHROPIC_API_KEY === KHOA.anthropic, "4) phòng có công cụ: Claude Code chạy bằng key Claude", { c3: c3?.text, env: lcl?.env && { key: lcl.env.ANTHROPIC_API_KEY?.slice(-4) } });
  const truoc5 = docJsonl(GHI).length;
  const d2 = await guiVaCho(w, "p2", "@deepseek đọc thư mục", { ai: "deepseek" });
  const lds = docJsonl(GHI).slice(truoc5).find((l) => l.cli === "claude");
  kiem(
    d2 && !d2.loi && lds?.env.ANTHROPIC_AUTH_TOKEN === KHOA.deepseek && lds.env.ANTHROPIC_API_KEY !== KHOA.anthropic && !!lds.env.CLAUDE_CONFIG_DIR && !!lds.env.ANTHROPIC_BASE_URL,
    "4) DeepSeek: Claude Code với key DeepSeek, thư mục cấu hình riêng, máy chủ DeepSeek (không lộ key Claude)",
    { d2: d2?.text, env: lds?.env && { token: lds.env.ANTHROPIC_AUTH_TOKEN?.slice(-4), key: lds.env.ANTHROPIC_API_KEY?.slice(-4), cfg: !!lds.env.CLAUDE_CONFIG_DIR, url: lds.env.ANTHROPIC_BASE_URL } },
  );

  // Xóa key
  await w.click("#nut-ket-noi");
  await w.waitForSelector(".lop-phu .ket-noi", { state: "visible", timeout: 8000 });
  await w.waitForTimeout(500);
  await w.click(`${the(0)} .xoa-khoa`);
  await w.waitForFunction((t) => /Chưa có key/.test(document.querySelector(`${t} .tt-khoa`).textContent), the(0), { timeout: 8000 }).catch(() => {});
  kiem(/Chưa có key Claude API/.test(await w.textContent(`${the(0)} .tt-khoa`)), "4) xóa key Claude", null);
  kiem(loi.length === 0, "không có lỗi JS trong giao diện", loi);
  await app.close().catch(() => {});
  mc.sv.close();
  process.exit(ket());
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
