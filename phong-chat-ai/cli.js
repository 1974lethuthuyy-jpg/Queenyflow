// Gọi các công cụ AI chính chủ (Claude Code, Gemini CLI, Codex CLI) ở chế độ chỉ trò chuyện.
// Câu hỏi luôn đi qua stdin để tránh lỗi trích dẫn trên Windows; không chạy lệnh nào khác.
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const LA_WINDOWS = process.platform === "win32";

// Biến môi trường sẽ khiến công cụ dùng API key (tính tiền riêng) thay vì tài khoản gói tháng.
const BIEN_API_KEY = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
];

const AI_MAC_DINH = {
  claude: {
    ten: "Claude",
    lenh: "claude",
    // --tools "" tắt mọi công cụ: chỉ trả lời bằng chữ.
    thamSo: ["-p", "--tools", "", "--output-format", "json", "--no-session-persistence", "--model", "{model}"],
    model: "sonnet",
    docKetQua: "json:result",
    caiDat: 'powershell -NoExit -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex"',
    dangNhap: "claude auth login",
  },
  gemini: {
    ten: "Gemini",
    lenh: "gemini",
    thamSo: ["--skip-trust", "--output-format", "json", "--model", "{model}", "-p", "Reply now as described above."],
    model: "auto",
    docKetQua: "json:response",
    caiDat: "npm install -g @google/gemini-cli",
    dangNhap: "gemini",
  },
  gpt: {
    ten: "GPT",
    lenh: "codex",
    thamSo: ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--output-last-message", "{fileRa}", "-"],
    model: "",
    docKetQua: "file",
    caiDat: "npm install -g @openai/codex",
    dangNhap: "codex",
  },
};

function trichDan(s) {
  const t = String(s);
  if (LA_WINDOWS) return `"${t.replace(/"/g, '""')}"`;
  return `'${t.replace(/'/g, "'\\''")}'`;
}

function moiTruongSach() {
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "1" };
  for (const k of BIEN_API_KEY) delete env[k];
  return env;
}

function thuMucTrong(goc) {
  const d = path.join(goc, "phong-trong");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function giaiThichLoi(id, text, maThoat) {
  const t = String(text || "");
  if (/not recognized|command not found|ENOENT|is not recognized as an internal/i.test(t) || maThoat === 9009 || maThoat === 127) {
    return `${AI_MAC_DINH[id]?.ten ?? id} chưa được cài trên máy. Vào Kết nối để cài.`;
  }
  if (/not logged in|please run \/login|auth.*(login|required)|unauthenticated|sign in|not authenticated|401/i.test(t)) {
    return `${AI_MAC_DINH[id]?.ten ?? id} chưa đăng nhập. Vào Kết nối và bấm Đăng nhập.`;
  }
  if (/usage limit|rate limit|quota|limit reached|429|too many requests/i.test(t)) {
    return `${AI_MAC_DINH[id]?.ten ?? id} đã hết lượt dùng trong gói của bạn. Chờ hạn mức reset rồi thử lại.`;
  }
  return t.trim().slice(0, 600) || `Lỗi không rõ (mã ${maThoat}).`;
}

function docTraLoi(cauHinh, stdout, fileRa) {
  if (cauHinh.docKetQua === "file") {
    try {
      const t = fs.readFileSync(fileRa, "utf8").trim();
      if (t) return { ok: true, text: t };
    } catch {
      // không có file: thử đọc stdout
    }
    return stdout.trim() ? { ok: true, text: stdout.trim() } : { ok: false, text: "" };
  }
  if (cauHinh.docKetQua.startsWith("json:")) {
    const truong = cauHinh.docKetQua.slice(5);
    const dau = stdout.indexOf("{");
    const cuoi = stdout.lastIndexOf("}");
    if (dau >= 0 && cuoi > dau) {
      try {
        const j = JSON.parse(stdout.slice(dau, cuoi + 1));
        if (j.is_error || j.error) return { ok: false, text: String(j.result ?? j.error?.message ?? JSON.stringify(j.error)) };
        if (typeof j[truong] === "string") return { ok: true, text: j[truong].trim() };
      } catch {
        // không phải JSON hợp lệ
      }
    }
    return stdout.trim() ? { ok: true, text: stdout.trim() } : { ok: false, text: "" };
  }
  return { ok: !!stdout.trim(), text: stdout.trim() };
}

const dangChay = new Map();

function dungTienTrinh(child) {
  if (!child || child.exitCode !== null) return;
  if (LA_WINDOWS) {
    execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {});
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM"); // cả nhóm tiến trình (shell + công cụ AI)
  } catch {
    child.kill("SIGTERM");
  }
}

// Hỏi một AI. cauHinh = { lenh, thamSo, model, docKetQua }. Trả về { ok, text }.
function hoi({ id, cauHinh, prompt, thuMucApp, maYeuCau, thoiGianToiDaMs = 240_000 }) {
  return new Promise((resolve) => {
    const cwd = thuMucTrong(thuMucApp);
    const fileRa = path.join(os.tmpdir(), `phong-chat-ai-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    const thamSo = cauHinh.thamSo.map((t) => t.replace("{model}", cauHinh.model || "").replace("{fileRa}", fileRa));
    // Bỏ cặp "--model" + giá trị rỗng.
    const sach = [];
    for (let i = 0; i < thamSo.length; i++) {
      if ((thamSo[i] === "--model" || thamSo[i] === "-m") && !thamSo[i + 1]) {
        i++;
        continue;
      }
      sach.push(thamSo[i]);
    }
    const dongLenh = [cauHinh.lenh, ...sach.map(trichDan)].join(" ");
    const child = spawn(dongLenh, { cwd, env: moiTruongSach(), shell: true, windowsHide: true, detached: !LA_WINDOWS });
    let stdout = "";
    let stderr = "";
    let xong = false;
    const ketThuc = (kq) => {
      if (xong) return;
      xong = true;
      clearTimeout(hen);
      if (maYeuCau) dangChay.delete(maYeuCau);
      fs.rm(fileRa, { force: true }, () => {});
      resolve(kq);
    };
    if (maYeuCau) dangChay.set(maYeuCau, { child, ketThuc });
    const hen = setTimeout(() => {
      dungTienTrinh(child);
      ketThuc({ ok: false, text: `${AI_MAC_DINH[id]?.ten ?? id} trả lời quá lâu (quá ${Math.round(thoiGianToiDaMs / 1000)} giây).` });
    }, thoiGianToiDaMs);
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("error", (e) => ketThuc({ ok: false, text: giaiThichLoi(id, e.message, -1) }));
    child.on("close", (ma, tinHieu) => {
      if (tinHieu === "SIGTERM") return ketThuc({ ok: false, text: "Đã dừng.", daDung: true });
      const kq = docTraLoi(cauHinh, stdout, fileRa);
      if (ma === 0 && kq.ok && kq.text) return ketThuc(kq);
      ketThuc({ ok: false, text: giaiThichLoi(id, kq.text || stderr || stdout, ma) });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt, "utf8");
  });
}

function dung(maYeuCau) {
  const viec = dangChay.get(maYeuCau);
  if (!viec) return;
  dungTienTrinh(viec.child);
  viec.ketThuc({ ok: false, text: "Đã dừng.", daDung: true });
}

function dungTatCa() {
  for (const k of [...dangChay.keys()]) dung(k);
}

// Kiểm tra công cụ đã cài chưa (chạy "<lệnh> --version").
function kiemTra(cauHinh) {
  return new Promise((resolve) => {
    const child = spawn(`${cauHinh.lenh} --version`, { env: moiTruongSach(), shell: true, windowsHide: true, detached: !LA_WINDOWS });
    let ra = "";
    const hen = setTimeout(() => {
      dungTienTrinh(child);
      resolve({ daCai: false, phienBan: "" });
    }, 20_000);
    child.stdout.on("data", (d) => (ra += d.toString("utf8")));
    child.on("error", () => {
      clearTimeout(hen);
      resolve({ daCai: false, phienBan: "" });
    });
    child.on("close", (ma) => {
      clearTimeout(hen);
      resolve({ daCai: ma === 0 && !!ra.trim(), phienBan: ra.trim().split(/\r?\n/)[0].slice(0, 80) });
    });
  });
}

module.exports = { AI_MAC_DINH, hoi, dung, dungTatCa, kiemTra, moiTruongSach };
