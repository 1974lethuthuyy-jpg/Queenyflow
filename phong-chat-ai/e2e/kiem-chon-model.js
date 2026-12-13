// Kiểm thử E2E (Electron thật + Playwright) cho bảng chọn model kiểu app chính chủ (renderer/chon-model.js): mở cả bốn
// bảng từ chip ở đầu khung và từ nút model ở ô soạn tin của phòng chat riêng, bấm hết các nút, kiểm tra du-lieu.json ghi
// đúng { model, effort, ultracode, nhanh }, bàn phím, Esc / bấm ra ngoài / đổi phòng đóng bảng, không tràn ngang khi
// cửa sổ hẹp, không lỗi trang; chụp ảnh chủ đề tối và sáng.
// Chạy (Linux không màn hình):  NODE_PATH=<thư mục có playwright> xvfb-run -a node e2e/kiem-chon-model.js
// Biến môi trường: APP (thư mục app; mặc định thư mục cha của e2e/), ELECTRON (file chạy Electron; mặc định
// require("electron")), ANH_RA (thư mục lưu ảnh chụp; mặc định <tmp>/kiem-chon-model-anh). Dữ liệu tạm nằm trong
// os.tmpdir() và được xóa khi xong. Không nằm trong bản đóng gói (package.json "build.files" là danh sách trắng).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert");
const { _electron } = require("playwright");

const APP = path.resolve(process.env.APP || path.join(__dirname, ".."));
const ELECTRON = process.env.ELECTRON || require(require.resolve("electron", { paths: [APP] }));
const ANH_RA = path.resolve(process.env.ANH_RA || path.join(os.tmpdir(), "kiem-chon-model-anh"));

const ketQua = [];
async function buoc(ten, fn) {
  try {
    await fn();
    ketQua.push(true);
    console.log(`PASS ${ten}`);
  } catch (e) {
    ketQua.push(false);
    console.log(`FAIL ${ten}\n  ${String(e?.stack || e)
      .split("\n")
      .slice(0, 4)
      .join("\n  ")}`);
  }
}

function duLieuMau() {
  const t = Date.now();
  const phong = (id, ten, quyen, rieng) => ({ id, loai: "chat", ten, taoLuc: t, tinNhan: [], phien: {}, quyen, ...(rieng ? { rieng } : {}) });
  return {
    phong: [phong("p1", "Phòng nhóm", "doc"), phong("p2", "Riêng Claude", "chat", "claude"), phong("p3", "Riêng GPT", "doc", "gpt"), phong("p4", "Riêng Gemini", "doc", "gemini"), phong("p5", "Riêng DeepSeek", "doc", "deepseek")],
    bocCuc: { khung: [{ id: "k1", phongId: "p1", rong: 1 }], chon: "k1" },
    caiDat: {
      tenNguoiDung: "Thùy",
      aiMacDinh: "claude",
      soLuotTuDongToiDa: 0,
      giaoDien: { chuDe: "toi", chatLieu: "kinh", daChuyenKinh25: true },
      // Claude mang dữ liệu cũ effort "ultracode" (= Tối đa + Ultracode): bảng phải hiện đúng và ghi lại theo dạng mới.
      ai: {
        claude: { batDau: true, engine: "claude", model: "", effort: "ultracode" },
        gemini: { batDau: true, engine: "agy", model: "", effort: "" },
        gpt: { batDau: true, engine: "codex", model: "", effort: "" },
        deepseek: { batDau: true, engine: "deepseek", model: "", effort: "" },
      },
      chayNgam: true,
      daBaoChayNgam: true,
    },
  };
}

(async () => {
  fs.mkdirSync(ANH_RA, { recursive: true });
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), "kiem-chon-model-"));
  fs.writeFileSync(path.join(ud, "du-lieu.json"), JSON.stringify(duLieuMau()));
  const app = await _electron.launch({ executablePath: ELECTRON, args: ["--no-sandbox", `--user-data-dir=${ud}`, APP] });
  const w = await app.firstWindow();
  const loiTrang = [];
  w.on("pageerror", (e) => loiTrang.push(`pageerror: ${e.message}`));
  w.on("console", (m) => m.type() === "error" && loiTrang.push(`console: ${m.text()}`));
  const coCuaSo = (rong, cao) => app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setContentSize(a, b), [rong, cao]);
  await coCuaSo(1280, 860);
  await w.waitForSelector(".khung-phong .o-nhap", { timeout: 30000 });
  await w.waitForTimeout(700);

  // ---------------------------------------------------------------- tiện ích
  const ngu = (ms) => w.waitForTimeout(ms);
  const chup = async (ten) => {
    await ngu(220);
    await w.screenshot({ path: path.join(ANH_RA, `${ten}.png`) });
  };
  const doc = async () => {
    await w.evaluate(() => window.PCA.luuNgay());
    return JSON.parse(fs.readFileSync(path.join(ud, "du-lieu.json"), "utf8"));
  };
  const cd = async (id) => (await doc()).caiDat.ai[id];
  const chinh = ".cm-bang:not(.cm-phu)";
  const trong = (khoa, phu = false) => `${phu ? ".cm-phu" : chinh} [data-khoa="${khoa}"]`;
  const dangMo = () => w.evaluate(() => window.PCA.chonModel.dangMo());
  const tieuDiem = () => w.evaluate(() => document.activeElement?.dataset?.khoa || document.activeElement?.className || "");
  const tieuDiemLaNeo = (sel) => w.evaluate((s) => document.activeElement === document.querySelector(s), sel);
  const chip = (id) => `.khung-phong .chip-tv[data-ai="${id}"]`;
  const tomTatChip = (id) => w.locator(`${chip(id)} .tv-tom-tat`).textContent();
  const moChip = async (id) => {
    await w.click(chip(id));
    await w.waitForSelector(chinh);
    await ngu(150);
  };
  const phim = async (...ds) => {
    for (const k of ds) await w.keyboard.press(k);
    await ngu(80);
  };
  const dongBang = async () => {
    if (await dangMo()) await phim("Escape");
    if (await dangMo()) await phim("Escape");
  };
  const tatCaTrongCuaSo = () =>
    w.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      return [...document.querySelectorAll(".cm-bang")].every((b) => {
        const r = b.getBoundingClientRect();
        return r.left >= 0 && r.right <= vw && r.top >= 0 && r.bottom <= vh;
      });
    });
  const chonModelHanMuc = (duLieu) => w.evaluate((d) => (window.PCA.hanMuc.gemini = d), duLieu);

  // ---------------------------------------------------------------- chip ở đầu khung (phòng nhóm)
  await buoc("chip đầu khung: tóm tắt kiểu app chính chủ cho cả bốn AI (Claude dữ liệu cũ = Tối đa · Ultracode)", async () => {
    assert.equal(await tomTatChip("claude"), "Opus 5.5 Tối đa · Ultracode");
    assert.equal(await tomTatChip("gpt"), "6.2 Sol");
    assert.equal(await tomTatChip("gemini"), "Gemini 4 Neon");
    assert.equal(await tomTatChip("deepseek"), "V4.1 Flash");
    assert.equal(await w.getAttribute(chip("gpt"), "aria-haspopup"), "dialog");
    assert.equal(await w.getAttribute(chip("claude"), "aria-haspopup"), "menu");
    assert.equal(await w.getAttribute(chip("claude"), "aria-expanded"), "false");
    assert.ok(await w.evaluate(() => {
      const tv = document.querySelector(".khung-phong .thanh-vien");
      return tv.scrollWidth <= tv.clientWidth + 1;
    }), "bốn chip không bị cắt ở cửa sổ 1280px");
    await chup("toi-dau-khung");
  });

  // ---------------------------------------------------------------- Claude
  await buoc("Claude: menu 4 model chính (✓ thay số), Mức nỗ lực / Mô hình khác / Chế độ nhanh; tiêu điểm ở dòng đang chọn", async () => {
    await moChip("claude");
    assert.equal(await w.getAttribute(chinh, "role"), "menu");
    assert.equal(await w.getAttribute(chip("claude"), "aria-expanded"), "true");
    const ten = await w.locator(`${chinh} [data-khoa^="model:"] .cm-ten`).allTextContents();
    assert.deepEqual(ten, ["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]);
    assert.equal(await w.getAttribute(trong("model:opus"), "aria-checked"), "true", "model trống = Opus");
    assert.equal(await w.locator(`${trong("model:opus")} .cm-dau`).count(), 1);
    assert.deepEqual(await w.locator(`${chinh} .cm-phim`).allTextContents(), ["2", "3", "4"]);
    assert.equal((await w.locator(`${trong("con:effort")} .cm-phai`).textContent()).trim(), "Tối đa · Ultracode");
    assert.equal(await w.getAttribute(trong("nhanh"), "role"), "menuitemcheckbox");
    assert.equal(await w.locator(trong("co-mat")).count(), 1, "phòng nhóm có 'Có mặt trong phòng này'");
    assert.equal(await tieuDiem(), "model:opus");
    await chup("toi-claude");
  });

  await buoc("Claude: bàn phím ↑ ↓ Home End, → mở bảng Mức nỗ lực (dòng Tối đa đang chọn), ← đóng về dòng mở", async () => {
    await phim("ArrowDown");
    assert.equal(await tieuDiem(), "model:fable");
    await phim("ArrowUp");
    assert.equal(await tieuDiem(), "model:opus");
    await phim("End");
    assert.equal(await tieuDiem(), "nang-cao");
    await phim("Home", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown");
    assert.equal(await tieuDiem(), "con:effort");
    await phim("ArrowRight");
    await w.waitForSelector(".cm-phu");
    assert.equal(await w.getAttribute(trong("con:effort"), "aria-expanded"), "true");
    assert.equal(await tieuDiem(), "effort:max", "dữ liệu cũ ultracode = Tối đa");
    assert.match(await w.locator(".cm-phu .cm-ghi").first().textContent(), /^Mức nỗ lực cao hơn đồng nghĩa với phản hồi kỹ lưỡng hơn/);
    assert.match(await w.locator(trong("effort:medium", true)).textContent(), /Trung bìnhĐược đề xuất/);
    assert.match(await w.locator(trong("effort:max", true)).textContent(), /⚠ Mức sử dụng gấp 3\.5× trở lên/);
    assert.equal(await w.getAttribute(trong("ultracode", true), "aria-checked"), "true");
    await chup("toi-claude-effort");
    await phim("ArrowLeft");
    assert.equal(await w.locator(".cm-phu").count(), 0);
    assert.equal(await tieuDiem(), "con:effort");
  });

  await buoc("Claude: chọn Cao hơn bằng Enter ghi { effort: xhigh, ultracode: true } (dữ liệu cũ đổi sang dạng mới), bảng vẫn mở", async () => {
    await phim("ArrowRight", "ArrowUp", "Enter");
    const c = await cd("claude");
    assert.equal(c.effort, "xhigh");
    assert.equal(c.ultracode, true);
    assert.ok(await dangMo());
    assert.equal(await w.getAttribute(trong("effort:xhigh", true), "aria-checked"), "true");
    assert.equal(await tieuDiem(), "effort:xhigh");
    assert.equal(await tomTatChip("claude"), "Opus 5.5 Cao hơn · Ultracode");
  });

  await buoc("Claude: công tắc Ultracode (chuột + phím cách) ghi cd.ultracode; Chia agent theo Ultracode", async () => {
    await w.click(trong("ultracode", true));
    assert.equal((await cd("claude")).ultracode, false);
    assert.equal(await w.getAttribute(trong("ultracode", true), "aria-checked"), "false");
    assert.equal(await tomTatChip("claude"), "Opus 5.5 Cao hơn");
    assert.equal(await w.evaluate(() => document.querySelector(".khung-phong .bat-chia-agent").indeterminate), false);
    await w.focus(trong("ultracode", true));
    await phim(" ");
    assert.equal((await cd("claude")).ultracode, true);
    assert.equal(await w.evaluate(() => document.querySelector(".khung-phong .bat-chia-agent").indeterminate), true, "Ultracode bật: Chia agent 'bật một phần'");
    assert.equal(await tieuDiem(), "ultracode");
  });

  await buoc("Claude: rê chuột 'Mô hình khác' mở bảng phụ; Tự gõ tên model… + Enter ghi model, đóng bảng, tiêu điểm về chip", async () => {
    await w.hover(trong("con:khac"));
    await w.waitForSelector(".cm-phu-khac");
    const ds = await w.locator(".cm-phu [data-khoa^='model:'] .cm-ten").allTextContents();
    assert.ok(ds.includes("Opus 4.8") && ds.includes("Haiku 4.5") && !ds.includes("Opus 5.5"), ds.join(", "));
    await chup("toi-claude-khac");
    await w.click(trong("go", true));
    await w.waitForSelector(".cm-phu .cm-o-model");
    assert.equal(await tieuDiem(), "o-go");
    await w.keyboard.type("claude-opus-9-thu");
    await phim("Enter");
    assert.equal(await dangMo(), false);
    assert.equal((await cd("claude")).model, "claude-opus-9-thu");
    assert.equal(await tomTatChip("claude"), "claude-opus-9-thu Cao hơn · Ultracode");
    assert.ok(await tieuDiemLaNeo(chip("claude")), "tiêu điểm về chip");
  });

  await buoc("Claude: phím 1–4 chọn model chính (2 = Fable, có ghi chú usage credits; 1 = Opus)", async () => {
    await moChip("claude");
    assert.equal((await w.locator(`${trong("con:khac")} .cm-phai`).textContent()).trim(), "claude-opus-9-thu");
    await phim("2");
    assert.equal(await dangMo(), false);
    assert.equal((await cd("claude")).model, "fable");
    await moChip("claude");
    assert.equal(await w.getAttribute(trong("model:fable"), "aria-checked"), "true");
    assert.match(await w.locator(`${chinh} .cm-ghi-nho`).textContent(), /usage credits/);
    await phim("4");
    assert.equal((await cd("claude")).model, "haiku");
    await moChip("claude");
    await phim("1");
    assert.equal((await cd("claude")).model, "opus");
  });

  await buoc("Claude: Chế độ nhanh (chuột rồi Enter) ghi cd.nhanh, nhãn thêm '· Nhanh'", async () => {
    await moChip("claude");
    await w.click(trong("nhanh"));
    assert.equal((await cd("claude")).nhanh, true);
    assert.equal(await tomTatChip("claude"), "Opus 5.5 Cao hơn · Ultracode · Nhanh");
    assert.equal(await tieuDiem(), "nhanh");
    await phim("Enter");
    assert.equal((await cd("claude")).nhanh, false);
    await w.click(trong("nhanh"));
    assert.equal((await cd("claude")).nhanh, true);
  });

  await buoc("đóng bảng: Esc (tiêu điểm về chip), bấm ra ngoài, bấm lại chip, mất focus cửa sổ, đổi phòng trong khung", async () => {
    await phim("Escape");
    assert.equal(await dangMo(), false);
    assert.ok(await tieuDiemLaNeo(chip("claude")));
    assert.equal(await w.getAttribute(chip("claude"), "aria-expanded"), "false");
    await moChip("claude");
    await w.mouse.click(640, 600);
    assert.equal(await dangMo(), false);
    await moChip("claude");
    await w.click(chip("claude"));
    await ngu(100);
    assert.equal(await dangMo(), false, "bấm lại chip đang mở: đóng (không mở lại)");
    await moChip("claude");
    await w.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.equal(await dangMo(), false);
    await moChip("gpt");
    await w.evaluate(() => window.PCA.moPhong("p5"));
    await ngu(300);
    assert.equal(await dangMo(), false, "khung vẽ lại phòng khác: bảng đóng");
    assert.equal(await w.locator(".cm-bang").count(), 0);
    await w.evaluate(() => window.PCA.moPhong("p1"));
    await ngu(300);
  });

  // ---------------------------------------------------------------- Codex
  await buoc("Codex: hộp nhỏ — tiêu đề mức, model ›, ↻, thanh trượt (role slider) + ∞; ← → đổi nấc ghi effort", async () => {
    await moChip("gpt");
    assert.equal(await w.getAttribute(chinh, "role"), "dialog");
    assert.equal(await tieuDiem(), "truot");
    assert.equal(await w.locator(".cm-cx-tieu-de").textContent(), "Mặc định");
    assert.equal(await w.locator(".cm-cx-model").textContent(), "6.2 Sol›");
    assert.equal(await w.getAttribute(".cm-truot", "aria-valuetext"), "Mặc định");
    await phim("ArrowRight");
    assert.equal((await cd("gpt")).effort, "high");
    assert.equal(await w.locator(".cm-cx-tieu-de").textContent(), "Cao");
    await phim("ArrowRight");
    assert.equal(await w.getAttribute(".cm-truot", "aria-valuetext"), "Rất cao");
    await phim("ArrowRight", "ArrowRight");
    assert.equal((await cd("gpt")).effort, "max");
    assert.equal(await w.getAttribute(".cm-truot", "aria-valuenow"), "4");
    await phim("ArrowLeft");
    assert.equal((await cd("gpt")).effort, "xhigh");
    assert.equal(await tomTatChip("gpt"), "6.2 Sol Rất cao");
  });

  await buoc("Codex: ∞ chọn Ultra (bấm lại về Tối đa); kéo / bấm thanh trượt chọn nấc theo vị trí", async () => {
    await w.click(".cm-vo-cuc");
    assert.equal((await cd("gpt")).effort, "ultra");
    assert.equal(await w.getAttribute(".cm-vo-cuc", "aria-pressed"), "true");
    assert.equal(await w.locator(".cm-cx-tieu-de").textContent(), "Ultra");
    assert.equal(await tomTatChip("gpt"), "6.2 Sol Ultra");
    await chup("toi-codex-ultra");
    await w.click(".cm-vo-cuc");
    assert.equal((await cd("gpt")).effort, "max");
    const r = await w.locator(".cm-truot").boundingBox();
    await w.mouse.move(r.x + r.width - 6, r.y + r.height / 2);
    await w.mouse.down();
    await w.mouse.move(r.x + 4, r.y + r.height / 2, { steps: 6 });
    await w.mouse.up();
    assert.equal((await cd("gpt")).effort, "low");
    assert.ok(await dangMo(), "kéo xong bảng vẫn mở");
    await w.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    assert.equal((await cd("gpt")).effort, "high");
  });

  await buoc("Codex: model › mở danh sách (tên gọn 6.3 Astra…), chọn → về bảng chính; Luna tắt ∞; tự gõ; ↻ đặt lại", async () => {
    await w.click(".cm-cx-model");
    await w.waitForSelector(".cm-phu-model");
    const ds = await w.locator(".cm-phu [data-khoa^='model:'] .cm-ten").allTextContents();
    assert.deepEqual(ds.slice(0, 3), ["6.3 Astra", "6.2 Sol", "6.2 Astra"]);
    assert.equal(await w.getAttribute(trong("model:gpt-6.2-sol", true), "aria-checked"), "true", "mặc định của gói = 6.2 Sol");
    await chup("toi-codex-model");
    await w.click(trong("model:gpt-6.3-astra", true));
    assert.equal(await w.locator(".cm-phu").count(), 0);
    assert.equal((await cd("gpt")).model, "gpt-6.3-astra");
    assert.equal(await tieuDiem(), "con:model");
    await phim("Enter");
    await w.waitForSelector(".cm-phu-model");
    await w.click(trong("model:gpt-6-luna", true));
    assert.equal(await w.getAttribute(".cm-vo-cuc", "aria-disabled"), "true");
    assert.match(await w.getAttribute(".cm-vo-cuc", "title"), /Luna không có mức Ultra/);
    await w.click(".cm-vo-cuc", { force: true });
    assert.equal((await cd("gpt")).effort, "high", "∞ tắt: không đổi");
    await w.click(".cm-cx-model");
    await w.click(trong("go", true));
    await w.fill(".cm-phu .cm-o-model", "gpt-7-thu");
    await w.click(trong("luu-go", true));
    assert.equal((await cd("gpt")).model, "gpt-7-thu");
    assert.equal(await w.locator(".cm-cx-model").textContent(), "gpt-7-thu›");
    await w.click(".cm-cx-dat-lai");
    const c = await cd("gpt");
    assert.deepEqual([c.model, c.effort], ["", ""]);
    assert.equal(await w.locator(".cm-cx-tieu-de").textContent(), "Mặc định");
  });

  await buoc("Codex: Enter trên thanh trượt đóng hộp, tiêu điểm về chip; nhãn '6.3 Astra Ultra'", async () => {
    await w.click(".cm-cx-model");
    await w.click(trong("model:gpt-6.3-astra", true));
    await w.click(".cm-vo-cuc");
    await w.focus(".cm-truot");
    await phim("Enter");
    assert.equal(await dangMo(), false);
    assert.ok(await tieuDiemLaNeo(chip("gpt")));
    assert.equal(await tomTatChip("gpt"), "6.3 Astra Ultra");
    await moChip("gpt");
    await chup("toi-codex");
    await dongBang();
  });

  // ---------------------------------------------------------------- Antigravity
  await buoc("Antigravity: danh sách 'Model', dòng đang chọn có mức · ⓘ · ✓; chọn model đóng bảng", async () => {
    await moChip("gemini");
    assert.equal((await w.locator(`${chinh} .cm-nhom`).first().textContent()).trim(), "Model");
    assert.equal(await w.getAttribute(trong("model:gemini-4-neon"), "aria-checked"), "true", "mặc định của gói = Gemini 4 Neon");
    assert.equal(await w.locator(`${chinh} .cm-ag-hang .cm-ag-i`).count(), 1);
    await w.click(trong("model:gemini-4-hydrogen"));
    assert.equal(await dangMo(), false);
    assert.equal((await cd("gemini")).model, "gemini-4-hydrogen");
  });

  await buoc("Antigravity: bấm mức ở dòng đang chọn mở bảng mức (Mặc định / Low … Max), chọn High; → / ← mở / đóng", async () => {
    await moChip("gemini");
    assert.equal((await w.locator(".cm-ag-muc").textContent()).trim(), "Mặc định");
    await w.click(".cm-ag-muc");
    await w.waitForSelector(".cm-phu-effort");
    assert.deepEqual(await w.locator(".cm-phu [data-khoa^='effort:'] .cm-ten").allTextContents(), ["Mặc định", "Low", "Medium", "High", "XHigh", "Max"]);
    await chup("toi-agy-effort");
    await w.click(trong("effort:high", true));
    assert.equal(await w.locator(".cm-phu").count(), 0);
    assert.equal((await cd("gemini")).effort, "high");
    assert.equal((await w.locator(".cm-ag-muc").textContent()).trim(), "High");
    assert.equal(await tieuDiem(), "con:effort");
    await phim("ArrowRight");
    assert.equal(await tieuDiem(), "effort:high");
    await phim("ArrowLeft");
    assert.equal(await w.locator(".cm-phu").count(), 0);
    assert.equal(await tomTatChip("gemini"), "Gemini 4 Hydrogen High");
    await chup("toi-agy");
  });

  await buoc("Antigravity: Xem hạn mức › — từng cửa sổ 'x% còn lại' + vòng nhỏ; chưa có số liệu thì báo", async () => {
    await chonModelHanMuc({ ok: true, cuaSo: [{ khoa: "tuan", nhan: "Gemini Models", phanTram: 0, datLaiLuc: Date.now() + 3 * 864e5 }, { khoa: "5h", nhan: "Giới hạn 5 giờ", phanTram: 62, datLaiLuc: Date.now() + 2 * 36e5 }] });
    await w.hover(trong("con:han-muc"));
    await w.waitForSelector(".cm-phu-hanMuc");
    const hang = await w.locator(".cm-phu .cm-hm").allTextContents();
    assert.match(hang[0], /^Gemini Models.*Reset sau .*100% còn lại$/);
    assert.match(hang[1], /^Giới hạn 5 giờ.*38% còn lại$/);
    assert.equal(await w.locator(".cm-phu .cm-vong").count(), 2);
    await chup("toi-agy-han-muc");
    await phim("Escape");
    assert.equal(await w.locator(".cm-phu").count(), 0, "Esc khi đang mở bảng phụ: đóng bảng phụ trước");
    assert.ok(await dangMo());
    assert.equal(await tieuDiem(), "con:han-muc");
    await chonModelHanMuc({});
    await w.hover(trong("model:gemini-4-carbon"));
    await w.hover(trong("con:han-muc"));
    await w.waitForSelector(".cm-phu-hanMuc");
    assert.match(await w.locator(".cm-phu").textContent(), /Chưa có dữ liệu hạn mức/);
    await dongBang();
  });

  // ---------------------------------------------------------------- DeepSeek
  await buoc("DeepSeek: hai thẻ model (✓), 'Suy nghĩ' Mặc định / Cao / Tối đa → '' / high / max (chuột + ← →)", async () => {
    await moChip("deepseek");
    assert.deepEqual(await w.locator(`${chinh} .cm-the .cm-ten`).allTextContents(), ["DeepSeek V4.1 Flash", "DeepSeek V4 Pro"]);
    assert.equal(await w.getAttribute(trong("model:deepseek-flash"), "aria-checked"), "true");
    await w.click(trong("model:deepseek-v4-pro"));
    assert.ok(await dangMo(), "chọn thẻ: bảng vẫn mở để chỉnh Suy nghĩ");
    assert.equal((await cd("deepseek")).model, "deepseek-v4-pro");
    await w.click(trong("effort:high"));
    assert.equal((await cd("deepseek")).effort, "high");
    await phim("ArrowRight");
    assert.equal(await tieuDiem(), "effort:max");
    await phim("Enter");
    assert.equal((await cd("deepseek")).effort, "max");
    assert.equal(await w.getAttribute(trong("effort:max"), "aria-checked"), "true");
    assert.equal(await tomTatChip("deepseek"), "V4 Pro · Tối đa");
    await chup("toi-deepseek");
  });

  const chipKhongCat = () =>
    w.evaluate(() => {
      const tv = document.querySelector(".khung-phong .thanh-vien");
      return tv.scrollWidth <= tv.clientWidth + 1;
    });
  const chuHienCuaChip = (id) =>
    w.evaluate(
      (x) =>
        [...document.querySelectorAll(`.khung-phong .chip-tv[data-ai="${x}"] .tv-tom-tat > span`)]
          .filter((e) => getComputedStyle(e).display !== "none")
          .map((e) => e.textContent)
          .join(" "),
      id,
    );
  await buoc("đầu khung: 1280px chip chỉ ghi tên model (không bị cắt); 1600px ghi đủ nhãn", async () => {
    await dongBang();
    assert.ok(await chipKhongCat(), "1280px: bốn chip nhãn dài vẫn không bị cắt");
    assert.equal(await chuHienCuaChip("claude"), "Opus 5.5");
    assert.match(await w.getAttribute(chip("claude"), "title"), /Opus 5\.5 Cao hơn · Ultracode · Nhanh/, "nhãn đủ trong title");
    await coCuaSo(1600, 860);
    await ngu(500);
    assert.ok(await chipKhongCat());
    assert.equal(await chuHienCuaChip("claude"), "Opus 5.5 Cao hơn · Ultracode · Nhanh");
    assert.equal(await chuHienCuaChip("gpt"), "6.3 Astra Ultra");
    await chup("toi-dau-khung-rong");
    await coCuaSo(1280, 860);
    await ngu(500);
  });

  await buoc("phòng nhóm: 'Có mặt trong phòng này' tắt / bật AI trong phòng (chip mờ, mất @deepseek)", async () => {
    await moChip("deepseek");
    await w.click(trong("co-mat"));
    assert.equal((await doc()).phong.find((p) => p.id === "p1").thanhVien.deepseek, false);
    assert.ok(await w.locator(chip("deepseek")).evaluate((e) => e.classList.contains("tat")));
    assert.equal(await w.locator(".khung-phong .chip-gui", { hasText: "@deepseek" }).count(), 0);
    await w.click(trong("co-mat"));
    assert.equal((await doc()).phong.find((p) => p.id === "p1").thanhVien.deepseek, true);
    assert.equal(await w.locator(".khung-phong .chip-gui", { hasText: "@deepseek" }).count(), 1);
  });

  await buoc("'Kết nối & cài đặt nâng cao…' đóng bảng, mở Kết nối AI", async () => {
    await w.click(trong("nang-cao"));
    assert.equal(await dangMo(), false);
    await w.waitForSelector(".the-ai", { timeout: 5000 });
    await phim("Escape");
    await ngu(300);
  });

  // ---------------------------------------------------------------- phòng chat riêng: nút model ở ô soạn tin
  const moNutSoan = async () => {
    await w.click(".khung-phong .cm-nut-soan:not([hidden])");
    await w.waitForSelector(chinh);
    await ngu(150);
  };
  await buoc("phòng riêng Claude: nút model ngay trái nút Gửi/Dừng, mở bảng lên trên; không có 'Có mặt'; ghi chú Ultracode ở 💬", async () => {
    await w.evaluate(() => window.PCA.moPhong("p2"));
    await ngu(400);
    const vt = await w.evaluate(() => {
      const n = document.querySelector(".khung-phong .cm-nut-soan");
      const gui = document.querySelector(".khung-phong .nut-gui").getBoundingClientRect();
      const r = n.getBoundingClientRect();
      return { sau: n.nextElementSibling.className, truoc: n.previousElementSibling.className, khoang: gui.left - r.right, hien: !n.hidden && r.width > 0, caoSoan: getComputedStyle(n.closest(".khung-phong")).getPropertyValue("--cao-soan") };
    });
    assert.ok(vt.hien);
    assert.match(vt.sau, /nut-dung/);
    assert.match(vt.truoc, /nut-noi/);
    assert.ok(vt.khoang >= 0 && vt.khoang <= 14, `cách nút Gửi ${vt.khoang}px`);
    assert.ok(parseFloat(vt.caoSoan) > 40, "ô soạn kính vẫn đo chiều cao (--cao-soan)");
    assert.equal((await w.locator(".cm-nut-soan .cm-nut-chu").textContent()).trim(), "Opus 5.5 Cao hơn · Nhanh", "💬 Chỉ trò chuyện: nhãn không ghi Ultracode");
    await moNutSoan();
    const [b, n] = await Promise.all([w.locator(chinh).boundingBox(), w.locator(".cm-nut-soan").boundingBox()]);
    assert.ok(b.y + b.height <= n.y, "mở lên trên");
    assert.ok(Math.abs(b.x + b.width - (n.x + n.width)) < 2, "canh phải theo nút");
    assert.equal(await w.locator(trong("co-mat")).count(), 0);
    await chup("toi-rieng-claude");
    await w.hover(trong("con:effort"));
    await w.waitForSelector(".cm-phu-effort");
    assert.match(await w.locator(".cm-phu .cm-ghi-uc").textContent(), /Chỉ trò chuyện/);
    assert.ok(await tatCaTrongCuaSo());
    await chup("toi-rieng-claude-effort");
    await dongBang();
    assert.ok(await tieuDiemLaNeo(".khung-phong .cm-nut-soan"));
  });

  for (const [pid, id, ten] of [
    ["p3", "gpt", "codex"],
    ["p4", "gemini", "agy"],
    ["p5", "deepseek", "deepseek"],
  ])
    await buoc(`phòng riêng ${id}: nút model ở ô soạn mở đúng kiểu bảng (${ten}), trong cửa sổ`, async () => {
      await w.evaluate((x) => window.PCA.moPhong(x), pid);
      await ngu(400);
      await moNutSoan();
      assert.match(await w.getAttribute(chinh, "class"), new RegExp(`cm-${ten === "agy" ? "antigravity" : ten}`));
      assert.ok(await tatCaTrongCuaSo());
      await chup(`toi-rieng-${ten}`);
      await dongBang();
    });

  // ---------------------------------------------------------------- chủ đề sáng
  await buoc("chủ đề sáng: chụp cả bốn bảng (chip đầu khung) và nút ở ô soạn", async () => {
    await w.evaluate(() => {
      window.PCA.duLieu.caiDat.giaoDien.chuDe = "sang";
      window.PCA.apDungGiaoDien();
      window.PCA.moPhong("p1");
    });
    await ngu(500);
    await moChip("claude");
    await w.hover(trong("con:effort"));
    await w.waitForSelector(".cm-phu");
    await chup("sang-claude-effort");
    await dongBang();
    await moChip("gpt");
    await chup("sang-codex");
    await dongBang();
    await chonModelHanMuc({ ok: true, cuaSo: [{ khoa: "tuan", nhan: "Gemini Models", phanTram: 0 }] });
    await moChip("gemini");
    await w.hover(trong("con:han-muc"));
    await w.waitForSelector(".cm-phu");
    await chup("sang-agy-han-muc");
    await dongBang();
    await moChip("deepseek");
    await chup("sang-deepseek");
    await dongBang();
    await w.evaluate(() => window.PCA.moPhong("p2"));
    await ngu(400);
    await moNutSoan();
    await chup("sang-rieng-claude");
    await dongBang();
  });

  // ---------------------------------------------------------------- cửa sổ hẹp, tương phản cao
  await buoc("cửa sổ hẹp nhất (860px), ẩn thanh bên, chia hai khung: bảng / bảng phụ trọn trong cửa sổ, không tràn ngang, nút ở ô soạn gọn", async () => {
    await coCuaSo(860, 640);
    await w.evaluate(() => {
      window.PCA.duLieu.caiDat.giaoDien.thanhBen = false;
      window.PCA.apDungGiaoDien();
      window.PCA.moPhong("p1");
      window.PCA.moPhong("p3", { tach: "phai" });
    });
    await ngu(600);
    assert.equal(await w.locator(".khung-phong").count(), 2);
    await moChip("claude");
    await w.hover(trong("con:effort"));
    await w.waitForSelector(".cm-phu");
    assert.ok(await tatCaTrongCuaSo());
    assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth));
    await chup("sang-hep-claude");
    await dongBang();
    const nut = await w.evaluate(() => {
      const n = document.querySelector(".cm-nut-soan:not([hidden])");
      const hang = n.closest(".hang-nut");
      return {
        trongHang: n.getBoundingClientRect().right <= hang.getBoundingClientRect().right + 1,
        hangKhongTran: hang.scrollWidth <= hang.clientWidth + 1,
        chu: [...n.querySelectorAll(".cm-nut-chu > span")].filter((x) => getComputedStyle(x).display !== "none").map((x) => x.textContent).join(" "),
      };
    });
    assert.deepEqual(nut, { trongHang: true, hangKhongTran: true, chu: "6.3 Astra Ultra" }, "khung hẹp: nút gọn trong hàng nút");
    await moNutSoan();
    await w.click(".cm-cx-model");
    await w.waitForSelector(".cm-phu");
    assert.ok(await tatCaTrongCuaSo());
    await chup("sang-hep-codex");
    await dongBang();
    await w.evaluate(() => {
      window.PCA.dongKhung(window.PCA.bocCuc.khung[1].id);
      window.PCA.duLieu.caiDat.giaoDien.thanhBen = true;
      window.PCA.apDungGiaoDien();
    });
    await coCuaSo(1280, 860);
    await ngu(500);
  });

  await buoc("tương phản cao (forced-colors) + giảm chuyển động: công tắc, thanh trượt vẫn thấy", async () => {
    await w.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    await w.evaluate(() => window.PCA.moPhong("p1"));
    await ngu(300);
    await moChip("gpt");
    const nen = await w.locator(".cm-truot-day").evaluate((e) => getComputedStyle(e).backgroundColor);
    assert.notEqual(nen, "rgba(0, 0, 0, 0)");
    assert.ok(parseFloat(await w.locator(".cm-truot-num").evaluate((e) => getComputedStyle(e).transitionDuration)) < 0.001, "không chuyển động");
    await chup("tuong-phan-codex");
    await dongBang();
    await moChip("claude");
    await w.hover(trong("con:effort"));
    await w.waitForSelector(".cm-phu");
    await chup("tuong-phan-claude-effort");
    await dongBang();
    await w.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
  });

  // ---------------------------------------------------------------- lỗi tìm ra ở vòng rà soát 2.5.2 (không quay lại)
  await buoc("mở hộp Cài đặt (Ctrl+,) khi bảng đang mở: bảng đóng, không giành phím của hộp", async () => {
    await w.evaluate(() => window.PCA.moPhong("p1"));
    await ngu(300);
    await moChip("claude");
    await phim("Control+,");
    await w.waitForSelector(".lop-phu .hop", { timeout: 5000 });
    assert.equal(await dangMo(), false, "bảng chọn model phải đóng khi mở hộp");
    await phim("Escape");
    await ngu(250);
  });

  await buoc("Codex: ←/→ chỉ đổi mức khi tiêu điểm ở thanh trượt (không đổi khi ở 'Kết nối & cài đặt nâng cao…')", async () => {
    const truoc = (await cd("gpt")).effort;
    await moChip("gpt");
    await w.focus(trong("nang-cao"));
    await phim("ArrowLeft", "ArrowRight", "ArrowLeft");
    assert.equal((await cd("gpt")).effort, truoc);
    await dongBang();
  });

  await buoc("đổi mức quyền phòng: nhãn ở nút model ô soạn ghi / bỏ '· Ultracode' ngay", async () => {
    await w.evaluate(() => window.PCA.moPhong("p2"));
    await ngu(300);
    const nhan = () => w.locator(".khung-phong .cm-nut-soan .cm-nut-chu").textContent();
    assert.doesNotMatch(await nhan(), /Ultracode/, "💬 Chỉ trò chuyện không ghi Ultracode");
    await w.selectOption(".khung-phong .chon-quyen", "doc");
    await ngu(250);
    assert.match(await nhan(), /Ultracode/, "👁 Chỉ đọc: có Ultracode");
    await w.selectOption(".khung-phong .chon-quyen", "chat");
    await ngu(250);
    assert.doesNotMatch(await nhan(), /Ultracode/);
    await w.evaluate(() => window.PCA.moPhong("p1"));
    await ngu(300);
  });

  await buoc("nhãn 'API→gói' trên nhiều chip: đầu khung 1300–1600px vẫn không chip nào bị cắt", async () => {
    await w.evaluate(() => {
      for (const id of ["claude", "gemini", "gpt"]) window.PCA.duLieu.caiDat.ai[id].ketNoi = "tu-dong";
      window.PCA.capNhatPhong("p1", "dau");
    });
    for (const rong of [1300, 1450, 1600]) {
      await coCuaSo(rong, 900);
      await ngu(400);
      const kq = await w.evaluate(() => {
        const tv = document.querySelector(".khung-phong .thanh-vien");
        return [tv.scrollWidth, tv.clientWidth];
      });
      assert.ok(kq[0] <= kq[1] + 1, `${rong}px: ${kq}`);
    }
    await w.evaluate(() => {
      for (const id of ["claude", "gemini", "gpt"]) window.PCA.duLieu.caiDat.ai[id].ketNoi = "goi";
      window.PCA.capNhatPhong("p1", "dau");
    });
    await coCuaSo(1280, 860);
    await ngu(300);
  });

  await buoc("chip dời chỗ khi ẩn / hiện thanh bên (Ctrl+B) lúc bảng đang mở: bảng đi theo chip", async () => {
    await moChip("deepseek");
    const lech = () =>
      w.evaluate(() => {
        const c = document.querySelector('.khung-phong .chip-tv[data-ai="deepseek"]').getBoundingClientRect();
        const b = document.querySelector(".cm-bang:not(.cm-phu)").getBoundingClientRect();
        return Math.round(Math.abs(b.left - c.left));
      });
    const dau = await lech();
    await phim("Control+b");
    await ngu(500);
    const sau = await lech();
    await phim("Control+b");
    await ngu(400);
    assert.ok(sau <= dau + 2, `lệch trước ${dau}px, sau ${sau}px`);
    await dongBang();
  });

  await buoc("không bao giờ ghi effort 'ultracode'; không lỗi trang", async () => {
    const d = await doc();
    assert.notEqual(d.caiDat.ai.claude.effort, "ultracode");
    assert.deepEqual(
      Object.fromEntries(["model", "effort", "ultracode", "nhanh"].map((k) => [k, d.caiDat.ai.claude[k]])),
      { model: "opus", effort: "xhigh", ultracode: true, nhanh: true },
    );
    assert.deepEqual(loiTrang, []);
  });

  await app.close();
  fs.rmSync(ud, { recursive: true, force: true });
  const hong = ketQua.filter((x) => !x).length;
  console.log(`\n${hong ? "FAIL" : "PASS"} ${ketQua.length - hong}/${ketQua.length} bước · ảnh: ${ANH_RA}`);
  process.exit(hong ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
