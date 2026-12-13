// E2E GPT dùng key dịch vụ trung gian tương thích OpenAI (địa chỉ API tùy chỉnh), app thật + máy chủ API giả + Codex giả:
//  1) Cài đặt → Kết nối AI → GPT: ô "Địa chỉ API" (chỉ GPT), địa chỉ sai bị từ chối, lưu địa chỉ + key cùng lúc, trạng
//     thái ghi "qua <máy chủ>"; Kiểm tra key → danh sách model của máy chủ; đổi địa chỉ mà không dán lại key → báo.
//  2) Phòng 💬: gọi Responses API của máy chủ đó với đúng key, đúng tên model gõ tay (gpt-6.1-sol).
//  3) Phòng có công cụ: Codex chạy với nhà cung cấp riêng (-c model_providers…), key qua biến môi trường (không ở tham
//     số); phiên Codex cũ tạo bằng nhà cung cấp khác → app tự mở phiên mới.
//  4) Key không nằm trong du-lieu.json / khoa-api.json (chỉ bản mã hóa); không lỗi JS.
// Dùng: xvfb-run -a node e2e/kiem-dia-chi.js
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { thuMucTam, taoBaoCao, duLieuMau, phongMau, moApp, guiVaCho, docJsonl } = require("./chung");
const { moMayChu } = require("./may-chu-api");

const D = thuMucTam("dia-chi");
const GHI = path.join(D, "codex.jsonl");
const KHOA = "sk-relay-E2E-THU-NGHIEM-ABCDEFGH-ZZ77";
const { kiem, ket } = taoBaoCao();

(async () => {
  const mc = await moMayChu();
  const DIA_CHI = `${mc.url}/v1`;
  const may = new URL(mc.url).host;
  const ud = path.join(D, "ud");
  const thuMuc = path.join(D, "du-an");
  fs.mkdirSync(thuMuc, { recursive: true });
  const { app, w, loi } = await moApp({
    ud,
    duLieu: duLieuMau({
      phong: [
        phongMau("p1", { ten: "Chat GPT relay" }),
        phongMau("p2", { ten: "Toàn quyền", tinNhan: [{ id: "t0", tu: "nguoi", text: "tin cũ", luc: Date.now() - 5000 }], phien: { gpt: { id: "th-cu", den: 1, thuMuc } }, quyen: "toan", thuMuc }),
      ],
      ai: { claude: { batDau: true, engine: "claude", ketNoi: "api" }, gpt: { batDau: true, engine: "codex", ketNoi: "goi" } },
      caiDat: { aiMacDinh: "gpt" },
    }),
    env: { XTA_GIA_GHI: GHI },
  });

  // ---------------------------------------------------------------- 1) Cài đặt
  await w.click("#nut-ket-noi");
  await w.waitForSelector(".lop-phu .ket-noi", { state: "visible", timeout: 8000 });
  await w.waitForTimeout(500);
  const GPT = '.ket-noi .the-ai[data-ai="gpt"]';
  const CLAUDE = '.ket-noi .the-ai[data-ai="claude"]';
  await w.selectOption(`${GPT} .che-do`, "api");
  await w.waitForTimeout(500);
  const o1 = await w.evaluate(({ G, C }) => ({ gpt: !document.querySelector(`${G} .hang-dia-chi`).hidden, claude: !document.querySelector(`${C} .hang-dia-chi`).hidden }), { G: GPT, C: CLAUDE });
  kiem(o1.gpt && !o1.claude, "1) ô Địa chỉ API chỉ có ở thẻ GPT", o1);
  const ketQua = () =>
    w.evaluate(
      (G) => ({
        tt: document.querySelector(`${G} .tt-khoa`).textContent,
        kq: document.querySelector(`${G} .ket-qua-khoa`).textContent,
        dc: document.querySelector(`${G} .o-dia-chi`).value,
        khoa: document.querySelector(`${G} .o-khoa`).value,
      }),
      GPT,
    );
  await w.fill(`${GPT} .o-dia-chi`, "http://xa.example.com/v1");
  await w.fill(`${GPT} .o-khoa`, KHOA);
  await w.click(`${GPT} .luu-khoa`);
  await w.waitForTimeout(600);
  const sai = await ketQua();
  kiem(/⚠️.*https:\/\//.test(sai.kq) && /Chưa có key/.test(sai.tt), "1) địa chỉ http (không phải máy này) bị từ chối, không lưu key", sai);
  await w.fill(`${GPT} .o-dia-chi`, `${DIA_CHI}/`);
  await w.fill(`${GPT} .o-khoa`, KHOA);
  await w.press(`${GPT} .o-khoa`, "Enter");
  await w.waitForFunction((G) => /…ZZ77/.test(document.querySelector(`${G} .tt-khoa`).textContent), GPT, { timeout: 8000 }).catch(() => {});
  const luu = await ketQua();
  const reMay = may.replace(/\./g, "\\.");
  kiem(new RegExp(`API tương thích OpenAI \\(qua ${reMay}\\) …ZZ77`).test(luu.tt) && luu.dc === DIA_CHI && luu.khoa === "" && new RegExp(`cho ${reMay}`).test(luu.kq), "1) lưu địa chỉ + key: trạng thái ghi qua máy chủ, địa chỉ chuẩn hóa, ô key trống", luu);
  await w.click(`${GPT} .kiem-khoa`);
  await w.waitForFunction((G) => !/Đang kiểm tra/.test(document.querySelector(`${G} .ket-qua-khoa`).textContent), GPT, { timeout: 15000 }).catch(() => {});
  const kt = await ketQua();
  const reqModels = mc.nhatKy.filter((r) => r.url.startsWith("/v1/models"));
  kiem(/✅ Key hợp lệ với .*Máy chủ có \d+ model: gpt-6\.1-sol/.test(kt.kq) && reqModels.at(-1)?.headers.authorization === `Bearer ${KHOA}`, "1) Kiểm tra key: gửi key tới máy chủ đó, liệt kê model", { kq: kt.kq });
  // Model tự gõ (ô Model trong thẻ GPT).
  await w.selectOption(`${GPT} .chon-model`, "__khac");
  await w.fill(`${GPT} .model-khac`, "gpt-6.1-sol");
  await w.press(`${GPT} .model-khac`, "Tab");
  await w.waitForTimeout(400);
  // Đổi địa chỉ mà không dán lại key.
  await w.fill(`${GPT} .o-dia-chi`, "https://khac.example.com/v1");
  await w.click(`${GPT} .luu-khoa`);
  await w.waitForTimeout(400);
  const doi = await ketQua();
  kiem(/dán lại key/.test(doi.kq) && /…ZZ77/.test(doi.tt), "1) đổi địa chỉ không dán lại key: báo, giữ nguyên", doi);
  const giuDiaChi = JSON.parse(fs.readFileSync(path.join(ud, "khoa-api.json"), "utf8")).khoa.openai.diaChi;
  kiem(giuDiaChi === DIA_CHI, "1) khoa-api.json vẫn giữ địa chỉ cũ", giuDiaChi);
  await w.screenshot({ path: path.join(D, "1-the-gpt.png") });
  await w.keyboard.press("Escape");
  await w.waitForTimeout(500);
  const model = await w.evaluate(() => window.PCA.duLieu.caiDat.ai.gpt.model);
  kiem(model === "gpt-6.1-sol", "1) model tự gõ đã lưu", model);

  // ---------------------------------------------------------------- 2) Phòng 💬
  const t1 = await guiVaCho(w, "p1", "@gpt chào", { ai: "gpt" });
  const r = mc.nhatKy.filter((x) => x.url.startsWith("/v1/responses")).at(-1);
  kiem(t1 && !t1.loi && r?.headers.authorization === `Bearer ${KHOA}` && r.body.model === "gpt-6.1-sol" && /gpt-6\.1-sol · API/.test(t1.model || ""), "2) phòng 💬: gọi Responses API của máy chủ trung gian, đúng key, đúng model", { t1, model: r?.body?.model });

  // ---------------------------------------------------------------- 3) Phòng có công cụ: Codex + nhà cung cấp riêng
  const t2 = await guiVaCho(w, "p2", "@gpt làm việc đi", { ai: "gpt" });
  const lc = docJsonl(GHI);
  const c = (l) => l.a.filter((x, i) => l.a[i - 1] === "-c");
  const coNcc = (l) => c(l).includes('model_provider="ultraconnector"') && c(l).includes(`model_providers.ultraconnector.base_url="${DIA_CHI}"`) && c(l).includes('model_providers.ultraconnector.env_key="XTA_OPENAI_API_KEY"');
  kiem(lc.length === 2 && lc[0].a.includes("resume") && !lc[1].a.includes("resume"), "3) phiên Codex cũ (nhà cung cấp khác) lỗi → app tự mở phiên mới", lc.map((l) => l.a.includes("resume")));
  kiem(
    lc.length >= 1 && lc.every((l) => coNcc(l) && l.xta === KHOA && !l.codexKey && !l.a.some((x) => x.includes(KHOA)) && l.a[l.a.indexOf("-m") + 1] === "gpt-6.1-sol"),
    "3) Codex: nhà cung cấp riêng trỏ tới máy chủ trung gian, key qua biến môi trường (không ở tham số), model gpt-6.1-sol",
    lc.map((l) => ({ c: c(l), codexKey: !!l.codexKey })),
  );
  const p2 = await w.evaluate(() => ({ phien: window.PCA.phong("p2").phien?.gpt?.id, loi: window.PCA.phong("p2").tinNhan.filter((t) => t.loi).length }));
  kiem(t2 && !t2.loi && /CODEX-CLI apiKey=…ZZ77/.test(t2.text) && p2.phien === "th-moi" && p2.loi === 0, "3) trả lời bình thường, phòng nhớ phiên mới, không có tin lỗi", { t2, p2 });

  // ---------------------------------------------------------------- 4) Key không lộ
  await w.waitForTimeout(800);
  const duLieu = fs.readFileSync(path.join(ud, "du-lieu.json"), "utf8");
  const fileKhoa = fs.readFileSync(path.join(ud, "khoa-api.json"), "utf8");
  kiem(!duLieu.includes("ABCDEFGH") && !fileKhoa.includes("ABCDEFGH") && fileKhoa.includes(DIA_CHI), "4) key không nằm trong du-lieu.json / khoa-api.json (chỉ bản mã hóa + địa chỉ)", { duLieu: duLieu.includes("ABCDEFGH"), fileKhoa: fileKhoa.includes("ABCDEFGH") });
  kiem(loi.length === 0, "4) không lỗi JS", loi);
  await app.close().catch(() => {});
  mc.sv.close();
  process.exit(ket());
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
