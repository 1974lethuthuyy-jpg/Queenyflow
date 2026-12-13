// Kiểm thử đầu-cuối (Electron thật, Playwright) cho mục Kết nối AI: nút Cập nhật / Cập nhật tất cả, công tắc Ultracode và
// Chế độ nhanh của Claude, đổi dữ liệu cũ (effort "ultracode") lúc mở app.
//
// Chạy (Linux, có Xvfb):  NODE_PATH=<thư mục có playwright> xvfb-run -a node e2e/kiem-cap-nhat.js
//   APP       thư mục app (mặc định: thư mục cha của e2e/)
//   ELECTRON  file chạy Electron (mặc định: electron trong node_modules của app)
// Dữ liệu tạm nằm dưới os.tmpdir(), xóa khi xong. Không cài / cập nhật gì thật: claude / codex / agy là script giả chỉ trả
// lời "--version", và x-terminal-emulator giả chỉ ghi lại lệnh của cửa sổ — đặt trước PATH của app. Hàm dựng cửa sổ lệnh
// (cli.cuaSoLenh) được bọc trong tiến trình chính để ghi lại loại / lệnh / tiêu đề mà nút gửi tới.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron } = require("playwright");

const APP = path.resolve(process.env.APP || path.join(__dirname, ".."));
const ELECTRON = process.env.ELECTRON || require(path.join(APP, "node_modules", "electron"));

let soLoi = 0;
const kiem = (dung, ten, chiTiet = "") => {
  if (!dung) soLoi++;
  console.log(`${dung ? "PASS" : "FAIL"} ${ten}${chiTiet ? ` — ${chiTiet}` : ""}`);
};
const cho = (ms) => new Promise((r) => setTimeout(r, ms));

// Script giả (POSIX sh): "<lệnh> --version" in số phiên bản; mọi lệnh khác thoát lỗi ngay.
function taoCongCuGia(thuMuc) {
  const viet = (ten, noiDung) => {
    const f = path.join(thuMuc, ten);
    fs.writeFileSync(f, noiDung);
    fs.chmodSync(f, 0o755);
  };
  const phienBan = { claude: "2.1.400 (Claude Code)", codex: "codex-cli 0.180.0", agy: "1.2.0" };
  for (const [ten, pb] of Object.entries(phienBan)) viet(ten, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${pb}"; exit 0; fi\nexit 1\n`);
  const nhatKy = path.join(thuMuc, "cua-so.log");
  viet("x-terminal-emulator", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(nhatKy)}\nexit 0\n`);
  return nhatKy;
}

async function main() {
  if (process.platform === "win32") {
    console.log("SKIP: kịch bản này dùng script giả kiểu POSIX (chạy trên Linux / macOS với Xvfb).");
    return;
  }
  const goc = fs.mkdtempSync(path.join(os.tmpdir(), "pca-e2e-cap-nhat-"));
  const ud = path.join(goc, "du-lieu-app");
  const bin = path.join(goc, "bin");
  fs.mkdirSync(ud, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const nhatKyCuaSo = taoCongCuGia(bin);
  const bayGio = Date.now();
  // Dữ liệu cũ: Claude lưu Ultracode như một mức nỗ lực.
  fs.writeFileSync(
    path.join(ud, "du-lieu.json"),
    JSON.stringify({
      phong: [{ id: "p1", loai: "chat", ten: "Phòng", taoLuc: bayGio, tinNhan: [], phien: {}, quyen: "doc" }],
      caiDat: {
        tenNguoiDung: "Thùy",
        aiMacDinh: "claude",
        soLuotTuDongToiDa: 0,
        ai: {
          claude: { batDau: true, engine: "claude", effort: "ultracode" },
          gemini: { batDau: true, engine: "agy" },
          gpt: { batDau: true, engine: "codex" },
          deepseek: { batDau: true, engine: "deepseek" },
        },
        chayNgam: true,
        daBaoChayNgam: true,
      },
    }),
  );
  const docFile = () => JSON.parse(fs.readFileSync(path.join(ud, "du-lieu.json"), "utf8"));

  const app = await _electron.launch({
    executablePath: ELECTRON,
    args: ["--no-sandbox", `--user-data-dir=${ud}`, APP],
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH || ""}` },
  });
  const loiTrang = [];
  try {
    const w = await app.firstWindow();
    w.on("pageerror", (e) => loiTrang.push(e.message));
    await w.waitForSelector(".khung-phong .o-nhap", { timeout: 30000 });

    // ---------- đổi dữ liệu cũ lúc mở app
    const claudeLucMo = await w.evaluate(() => ({ ...window.PCA.duLieu.caiDat.ai.claude }));
    kiem(claudeLucMo.effort === "max" && claudeLucMo.ultracode === true, 'dữ liệu cũ effort "ultracode" → { effort: "max", ultracode: true } trong giao diện', JSON.stringify(claudeLucMo));
    await cho(1200);
    const claudeTrenDia = docFile().caiDat.ai.claude;
    kiem(claudeTrenDia.effort === "max" && claudeTrenDia.ultracode === true, "đã lưu dữ liệu đổi xuống du-lieu.json", JSON.stringify({ effort: claudeTrenDia.effort, ultracode: claudeTrenDia.ultracode }));

    // ---------- bọc hàm dựng cửa sổ lệnh ở tiến trình chính (ghi lại loại / lệnh / tiêu đề)
    const daBoc = await app.evaluate(() => {
      const M = process.getBuiltinModule("module");
      const khoa = Object.keys(M._cache).find((k) => /[\\/]cli\.js$/.test(k));
      const cli = M._cache[khoa].exports;
      const goc = cli.cuaSoLenh;
      globalThis.__cuaSoDaMo = [];
      cli.cuaSoLenh = (loai, cauHinh, tuyChon) => {
        const r = goc(loai, cauHinh, tuyChon);
        globalThis.__cuaSoDaMo.push({ loai, engine: cauHinh?.engine, lenh: r.lenh, tieuDe: r.tieuDe });
        return r;
      };
      return !!khoa;
    });
    kiem(daBoc, "bọc cli.cuaSoLenh trong tiến trình chính");
    const cuaSoDaMo = () => app.evaluate(() => globalThis.__cuaSoDaMo);

    // ---------- mở Kết nối AI
    await w.click("#nut-ket-noi");
    await w.waitForSelector(".ket-noi .the-ai", { timeout: 15000 });
    const the = w.locator(".ket-noi .the-ai").first();
    kiem((await w.locator(".ket-noi .ket-noi-dau .cap-nhat-tat-ca").count()) === 1, 'nút "Cập nhật tất cả" ở đầu mục Kết nối AI');
    await the.locator(".cap-nhat").waitFor({ state: "visible", timeout: 20000 });
    kiem((await the.locator(".cai").isHidden()) && (await the.locator(".cap-nhat").isVisible()), 'Claude Code đã cài: hiện "Cập nhật", ẩn "Cài đặt"');
    kiem(await the.locator(".tuy-chon-claude").isVisible(), "thẻ Claude có hàng công tắc Ultracode / Chế độ nhanh");
    kiem((await the.locator(".chon-effort").inputValue()) === "max", "ô Nỗ lực hiện Tối đa (dữ liệu cũ)");
    kiem((await the.locator(".chon-effort option[value='ultracode']").count()) === 0, "Ultracode không còn là một mức nỗ lực");
    kiem(await the.locator("input.bat-ultracode").isChecked(), "công tắc Ultracode đang bật (dữ liệu cũ)");
    kiem(!(await the.locator("input.bat-nhanh").isChecked()), "Chế độ nhanh đang tắt");
    kiem(await the.locator(".ghi-ultracode").isVisible(), "ghi chú / kiểm tra Ultracode hiện theo công tắc");
    const theGemini = w.locator(".ket-noi .the-ai").nth(1);
    kiem(await theGemini.locator(".tuy-chon-claude").isHidden(), "thẻ Gemini không có công tắc của Claude");

    // ---------- bấm Cập nhật (Claude)
    await the.locator(".cap-nhat").click();
    await cho(800);
    let ds = await cuaSoDaMo();
    const c1 = ds[0] || {};
    kiem(ds.length === 1 && c1.loai === "cap-nhat" && c1.engine === "claude" && c1.lenh === "claude update" && c1.tieuDe === "Cap nhat Claude Code", "Cập nhật (Claude) tới tiến trình chính", JSON.stringify(ds));
    const dongCuaSo = fs.existsSync(nhatKyCuaSo) ? fs.readFileSync(nhatKyCuaSo, "utf8").trim().split("\n") : [];
    kiem(dongCuaSo.length === 1 && /claude update; exec bash/.test(dongCuaSo[0]), "cửa sổ lệnh (x-terminal-emulator) nhận đúng lệnh, ở lại sau khi chạy", JSON.stringify(dongCuaSo));

    // ---------- Cập nhật tất cả: Claude + DeepSeek chung Claude Code → một cửa sổ; Antigravity; Codex
    await w.click(".ket-noi .cap-nhat-tat-ca");
    await w.waitForFunction(() => /Đã mở|Chưa có/.test(document.querySelector(".ket-noi .kq-cap-nhat")?.textContent || ""), null, { timeout: 15000 });
    ds = (await cuaSoDaMo()).slice(1);
    const tom = ds.map((x) => `${x.engine}:${x.lenh}`);
    kiem(
      ds.length === 3 && tom.includes("claude:claude update") && tom.includes("codex:codex update") && ds.some((x) => x.engine === "agy" && /antigravity/.test(x.lenh)) && !ds.some((x) => x.engine === "deepseek"),
      "Cập nhật tất cả: mỗi công cụ một cửa sổ (DeepSeek trùng Claude Code)",
      JSON.stringify(tom),
    );
    console.log(`     chữ báo: ${await w.locator(".ket-noi .kq-cap-nhat").textContent()}`);

    // ---------- công tắc lưu xuống du-lieu.json
    await the.locator("label.cong-tac:has(input.bat-nhanh)").click();
    await the.locator("label.cong-tac:has(input.bat-ultracode)").click();
    await the.locator(".chon-effort").selectOption("xhigh");
    await cho(1200);
    let cd = docFile().caiDat.ai.claude;
    kiem(cd.nhanh === true && cd.ultracode === false && cd.effort === "xhigh", "Chế độ nhanh bật, Ultracode tắt, mức Rất cao — đã lưu", JSON.stringify({ effort: cd.effort, ultracode: cd.ultracode, nhanh: cd.nhanh }));
    kiem(await the.locator(".ghi-ultracode").isHidden(), "tắt Ultracode thì ẩn ghi chú Ultracode");
    await the.locator("label.cong-tac:has(input.bat-ultracode)").click();
    await cho(1200);
    cd = docFile().caiDat.ai.claude;
    kiem(cd.ultracode === true && cd.effort === "xhigh", "bật lại Ultracode giữ nguyên mức Rất cao (Ultracode dùng kèm mức bất kỳ)", JSON.stringify({ effort: cd.effort, ultracode: cd.ultracode }));
    kiem(!JSON.stringify(docFile()).includes('"effort":"ultracode"') && !JSON.stringify(docFile()).includes('"effort": "ultracode"'), 'du-lieu.json không còn effort "ultracode"');

    kiem(loiTrang.length === 0, "không có lỗi trang", JSON.stringify(loiTrang));
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(goc, { recursive: true, force: true });
  }
  console.log(soLoi ? `KẾT QUẢ: FAIL (${soLoi} mục lỗi)` : "KẾT QUẢ: PASS");
  process.exitCode = soLoi ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
