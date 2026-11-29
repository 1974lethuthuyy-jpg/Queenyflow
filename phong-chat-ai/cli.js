// Gọi các công cụ AI chính chủ (Claude Code, Codex CLI, Gemini CLI / Antigravity CLI) ở chế độ không tương tác.
// Mỗi "engine" biết cách: dựng tham số (model, mức nỗ lực, quyền, thư mục, phiên, điều khiển máy tính)
// và đọc luồng sự kiện JSONL để báo tiến độ trực tiếp về giao diện.
const { spawn, execFile } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const LA_WINDOWS = process.platform === "win32";

// Biến môi trường khiến công cụ dùng API key / nhà cung cấp khác thay vì tài khoản gói tháng,
// hoặc làm công cụ tưởng đang chạy lồng trong công cụ khác.
const BIEN_XOA = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_PROFILE",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDE_CODE_EFFORT_LEVEL",
  "CLAUDECODE",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GOOGLE_GEMINI_BASE_URL",
  "GEMINI_CLI_USE_COMPUTE_ADC",
  "GEMINI_CLI_IN_SHELL",
  "GEMINI_CLI_NESTED_SESSION",
  "GEMINI_CLI_SYSTEM_SETTINGS_PATH",
  "CLOUD_SHELL",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "CODEX_ACCESS_TOKEN",
];

const QUYEN = ["chat", "doc", "sua", "toan"];

// ---------------------------------------------------------------- tiện ích

function moiTruongSach(them = {}) {
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };
  for (const k of BIEN_XOA) delete env[k];
  return { ...env, ...them };
}

function tachLenh(s) {
  const ra = [];
  String(s || "").replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (_m, a, b, c) => {
    ra.push(a ?? b ?? c);
    return "";
  });
  return ra;
}

function trichDanCmd(s) {
  const t = String(s);
  if (t && !/[\s"&|<>^%!()]/.test(t)) return t;
  return `"${t.replace(/"/g, '""')}"`;
}

// Tìm file thực thi thật. Trên Windows ưu tiên .exe; với shim .cmd của npm thì chạy thẳng file .js bằng node,
// để tham số (kể cả chuỗi rỗng, đường dẫn có dấu cách) đi nguyên vẹn, không qua cmd.exe.
function giaiLenh(lenhDayDu) {
  const [chuongTrinh, ...thamSoDau] = tachLenh(lenhDayDu);
  if (!chuongTrinh) return null;
  if (!LA_WINDOWS) return { file: chuongTrinh, thamSoDau, shell: false };
  if (/\.(exe|com)$/i.test(chuongTrinh) && fs.existsSync(chuongTrinh)) return { file: chuongTrinh, thamSoDau, shell: false };
  const ds = timTrongPath(chuongTrinh);
  const exe = ds.find((p) => /\.(exe|com)$/i.test(p));
  if (exe) return { file: exe, thamSoDau, shell: false };
  const shim = ds.find((p) => /\.(cmd|bat)$/i.test(p));
  if (shim) {
    try {
      const nd = fs.readFileSync(shim, "utf8");
      const m = nd.match(/"%~?dp0%?\\([^"]+?\.(?:js|cjs|mjs))"/i);
      if (m) {
        const js = path.join(path.dirname(shim), m[1]);
        if (fs.existsSync(js)) {
          const nodeCanh = path.join(path.dirname(shim), "node.exe");
          return { file: fs.existsSync(nodeCanh) ? nodeCanh : "node", thamSoDau: [js, ...thamSoDau], shell: false };
        }
      }
    } catch {
      // đọc shim lỗi: chạy qua cmd
    }
    return { file: shim, thamSoDau, shell: true };
  }
  return { file: chuongTrinh, thamSoDau, shell: true };
}

function chayTienTrinh(giai, thamSo, tuyChon) {
  const tatCa = [...giai.thamSoDau, ...thamSo];
  if (giai.shell) {
    // cmd.exe cắt dòng lệnh ở ký tự xuống dòng → các cờ phía sau bị mất. Không chạy kiểu này.
    if (tatCa.some((t) => /[\r\n]/.test(String(t))))
      throw new Error("Không chạy được qua cmd.exe với câu hỏi nhiều dòng. Vào Kết nối AI → Nâng cao, đặt Lệnh trỏ thẳng tới file .exe của công cụ.");
    const dong = [trichDanCmd(giai.file), ...tatCa.map(trichDanCmd)].join(" ");
    return spawn(dong, { ...tuyChon, shell: true, windowsHide: true });
  }
  return spawn(giai.file, tatCa, { ...tuyChon, shell: false, windowsHide: true, detached: !LA_WINDOWS });
}

function dungTienTrinh(child) {
  if (!child || child.pid === undefined) return;
  if (LA_WINDOWS) {
    if (child.exitCode === null) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {});
    return;
  }
  // POSIX: luôn gửi cho cả nhóm (cháu chắt còn giữ ống dẫn vẫn bị dừng), rồi SIGKILL nếu vẫn còn.
  const gui = (tinHieu) => {
    try {
      process.kill(-child.pid, tinHieu);
    } catch {
      try {
        if (child.exitCode === null) child.kill(tinHieu);
      } catch {
        // đã thoát
      }
    }
  };
  gui("SIGTERM");
  setTimeout(() => gui("SIGKILL"), 3000).unref?.();
}

// Tìm file thực thi theo PATH × PATHEXT (giống where.exe nhưng không phụ thuộc bảng mã của console).
function timTrongPath(ten) {
  const ds = [];
  const duoi = LA_WINDOWS ? ["", ...String(process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)] : [""];
  const thu = (p) => {
    for (const d of duoi) {
      const f = p + d.toLowerCase();
      try {
        if (fs.statSync(f).isFile() && !ds.includes(f)) ds.push(f);
      } catch {
        // không có
      }
    }
  };
  if (/[\\/]/.test(ten)) thu(ten);
  else for (const thuMuc of String(process.env.PATH || process.env.Path || "").split(path.delimiter).filter(Boolean)) thu(path.join(thuMuc.replace(/^"|"$/g, ""), ten));
  return ds;
}

function catNgan(s, n = 160) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

// Mô tả ngắn một lần gọi công cụ cho giao diện.
function moTaCongCu(ten, input) {
  const i = input && typeof input === "object" ? input : {};
  const giaTri =
    i.command ??
    i.cmd ??
    i.file_path ??
    i.absolute_path ??
    i.path ??
    i.notebook_path ??
    i.pattern ??
    i.url ??
    i.query ??
    i.description ??
    i.prompt ??
    (Object.keys(i).length ? JSON.stringify(i) : "");
  return catNgan(Array.isArray(giaTri) ? giaTri.join(" ") : giaTri);
}

const TEN_CONG_CU = {
  Read: "Đọc file",
  read_file: "Đọc file",
  read_many_files: "Đọc nhiều file",
  Write: "Tạo file",
  write_file: "Tạo file",
  Edit: "Sửa file",
  MultiEdit: "Sửa file",
  replace: "Sửa file",
  NotebookEdit: "Sửa notebook",
  Bash: "Chạy lệnh",
  PowerShell: "Chạy PowerShell",
  run_shell_command: "Chạy lệnh",
  Glob: "Tìm file",
  glob: "Tìm file",
  Grep: "Tìm trong file",
  grep_search: "Tìm trong file",
  list_directory: "Xem thư mục",
  LS: "Xem thư mục",
  WebFetch: "Mở trang web",
  web_fetch: "Mở trang web",
  WebSearch: "Tìm trên web",
  google_web_search: "Tìm trên web",
  Task: "Giao việc cho trợ lý phụ",
  Agent: "Giao việc cho trợ lý phụ",
  TodoWrite: "Lập danh sách việc",
};

function tenDep(ten) {
  if (TEN_CONG_CU[ten]) return TEN_CONG_CU[ten];
  const mcp = /^mcp__([^_]+(?:[-_][^_]+)*?)__(.+)$/.exec(ten || "");
  if (mcp) return `${tenMayChu(mcp[1])}: ${mcp[2]}`;
  return ten || "Công cụ";
}

function tenMayChu(ten) {
  if (ten === "trinh-duyet") return "Trình duyệt";
  if (ten === "man-hinh") return "Màn hình";
  return ten;
}

// ---------------------------------------------------------------- điều khiển máy tính (MCP)

// Hai máy chủ MCP dùng chung cho mọi AI: Playwright (trình duyệt) và Windows-MCP (chuột, bàn phím, màn hình).
function mayChuMcp(ctx, thuMucApp) {
  const ds = {};
  if (ctx.quyen === "chat") return ds;
  const qua = (lenh, thamSo) => (LA_WINDOWS ? { command: "cmd", args: ["/c", lenh, ...thamSo] } : { command: lenh, args: thamSo });
  if (ctx.mayTinh?.trinhDuyet) {
    const hoSo = path.join(thuMucApp, "trinh-duyet", String(ctx.phongId || "chung").replace(/[^\w-]/g, ""));
    fs.mkdirSync(hoSo, { recursive: true });
    ds["trinh-duyet"] = {
      ...qua("npx", ["-y", "@playwright/mcp@0.0.86", "--browser", LA_WINDOWS ? "msedge" : "chromium", "--user-data-dir", hoSo]),
      env: {},
    };
  }
  if (ctx.mayTinh?.manHinh) {
    const env = { ANONYMIZED_TELEMETRY: "false" };
    // Chỉ đọc: chỉ được NHÌN màn hình. Sửa file: thêm chuột/bàn phím nhưng không mở chương trình, không tắt tiến trình,
    // không PowerShell/Registry/FileSystem (những thứ đó bỏ qua mọi giới hạn). Toàn quyền: đủ công cụ.
    if (ctx.quyen === "doc") env.WINDOWS_MCP_TOOLS = "Snapshot,Screenshot,Scrape,DisplayInventory,ControlStatus";
    else if (ctx.quyen !== "toan") env.WINDOWS_MCP_EXCLUDE_TOOLS = "PowerShell,Registry,FileSystem,App,Process,Shortcut";
    ds["man-hinh"] = { command: "uvx", args: ["windows-mcp", "serve"], env };
  }
  return ds;
}

function tomlChuoi(s) {
  return JSON.stringify(String(s));
}

// Mốc thời gian có thể là giây (epoch) hoặc mili-giây hoặc chuỗi ISO → mili-giây.
function thoiDiemMs(x) {
  if (x === null || x === undefined || x === "") return null;
  if (typeof x === "number") return x < 1e12 ? x * 1000 : x;
  const t = Date.parse(x);
  return Number.isFinite(t) ? t : null;
}

const TRANG_THAI_AGENT_CODEX = { pending_init: "dang", running: "dang", completed: "xong", errored: "loi", not_found: "loi", interrupted: "dung", shutdown: "dung" };

// Codex: mỗi agent con là một "thread"; collab_tool_call mang trạng thái của chúng.
function phatAgentCodex(it, phat) {
  const states = it.agents_states || {};
  const ids = new Set([...(it.receiver_thread_ids || []), ...Object.keys(states)]);
  for (const id of ids) {
    const st = states[id];
    const trangThai = st ? TRANG_THAI_AGENT_CODEX[st.status] || "dang" : it.status === "failed" ? "loi" : "dang";
    phat({ loai: "agent", id, ten: it.tool === "spawn_agent" && it.prompt ? catNgan(it.prompt, 120) : undefined, kieu: "codex", trangThai, tomTat: st?.message ? catNgan(st.message, 300) : "" });
  }
}

// ---------------------------------------------------------------- các engine

const ENGINE = {
  // ------------------------------------------------------------ Claude Code
  claude: {
    ten: "Claude Code",
    lenh: "claude",
    caiDat: 'powershell -NoExit -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex"',
    dangNhap: "claude auth login",
    models: [
      ["", "Mặc định của gói"],
      ["opus", "Opus 5.5 — mạnh nhất"],
      ["sonnet", "Sonnet 5.5 — cân bằng"],
      ["haiku", "Haiku 5.5 — nhanh, tiết kiệm"],
      ["fable", "Fable 5.2 — tính vào usage credits"],
      ["opusplan", "Opus lập kế hoạch + Sonnet làm"],
    ],
    efforts: ["", "low", "medium", "high", "xhigh", "max"],
    xay(ctx) {
      const t = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
      if (ctx.model && ctx.model !== "default") t.push("--model", ctx.model);
      if (ctx.effort) t.push("--effort", ctx.effort);
      const choPhep = [];
      const mcp = Object.keys(ctx.mcp);
      if (ctx.quyen === "chat") {
        // Không công cụ nào, kể cả MCP người dùng tự cài (--strict-mcp-config không kèm --mcp-config = không có máy chủ MCP).
        t.push("--tools", "", "--disallowedTools", "mcp__*", "--strict-mcp-config", "--permission-mode", "dontAsk");
      } else if (ctx.quyen === "doc") {
        const congCu = ["Read", "Glob", "Grep", "WebFetch", "WebSearch", "TodoWrite", "Agent", "Skill", ...(ctx.chiaAgent ? ["Workflow"] : [])];
        t.push("--tools", congCu.join(","), "--permission-mode", "dontAsk");
        choPhep.push(...congCu);
      } else if (ctx.quyen === "sua") {
        // Bật "Plugin & kết nối": chế độ auto — Claude tự đánh giá an toàn từng thao tác (kể cả gọi plugin/MCP/kết nối claude.ai).
        t.push("--permission-mode", ctx.dungKetNoi ? "auto" : "acceptEdits");
        choPhep.push("WebFetch", "WebSearch", "TodoWrite", "Agent", "Skill", ...(ctx.chiaAgent ? ["Workflow"] : []));
      } else {
        t.push("--permission-mode", "bypassPermissions");
      }
      if (ctx.quyen !== "toan") for (const ten of mcp) choPhep.push(`mcp__${ten}__*`);
      if (choPhep.length) t.push("--allowedTools", ...choPhep);
      for (const d of ctx.thuMucThem) t.push("--add-dir", d);
      if (mcp.length) {
        const file = path.join(ctx.thuMucTam, `mcp-${ctx.maYeuCau}.json`);
        fs.writeFileSync(file, JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(ctx.mcp).map(([k, v]) => [k, { type: "stdio", ...v }])) }));
        ctx.fileTam.push(file);
        t.push("--mcp-config", file);
      }
      if (ctx.motLan) t.push("--no-session-persistence");
      else if (ctx.phien) t.push("--resume", ctx.phien);
      else t.push("--session-id", ctx.phienMoi);
      const stdin = `${JSON.stringify({ type: "user", message: { role: "user", content: ctx.prompt }, parent_tool_use_id: null })}\n`;
      return { thamSo: t, stdin, giuStdin: true };
    },
    doc(o, tt, phat) {
      if (o.type === "system" && o.subtype === "init") {
        tt.phien = o.session_id || tt.phien;
        phat({ loai: "thong-tin", model: o.model, effort: o.effort, quyen: o.permissionMode, mcp: o.mcp_servers });
      } else if (o.type === "stream_event") {
        const e = o.event || {};
        if (!o.parent_tool_use_id && e.type === "content_block_delta" && e.delta?.type === "text_delta") {
          tt.nhap += e.delta.text || "";
          phat({ loai: "chu", text: tt.daXong + tt.nhap });
        }
      } else if (o.type === "assistant") {
        const noiDung = o.message?.content || [];
        let chu = "";
        for (const b of noiDung) {
          if (b.type === "text") chu += b.text || "";
          if (b.type === "tool_use") phat({ loai: "buoc", id: b.id, ten: tenDep(b.name), moTa: moTaCongCu(b.name, b.input), trangThai: "dang", phu: !!o.parent_tool_use_id });
        }
        if (!o.parent_tool_use_id) {
          if (chu) tt.daXong += `${chu}\n\n`;
          tt.nhap = "";
          phat({ loai: "chu", text: tt.daXong });
        }
      } else if (o.type === "user") {
        for (const b of o.message?.content || []) {
          if (b?.type === "tool_result") {
            const kq = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((x) => x.text || "").join(" ") : "";
            phat({ loai: "buoc", id: b.tool_use_id, trangThai: b.is_error ? "loi" : "xong", ketQua: catNgan(kq, 200) });
          }
        }
      } else if (o.type === "system" && o.subtype === "permission_denied") {
        phat({ loai: "buoc", id: o.tool_use_id || `tu-choi-${Math.random()}`, ten: tenDep(o.tool_name), moTa: "Bị chặn vì mức quyền của phòng", trangThai: "loi" });
      } else if (o.type === "system" && o.subtype === "api_retry") {
        phat({ loai: "ghi-chu", text: `Máy chủ bận, đang thử lại (${o.error || o.error_status})…` });
      } else if (o.type === "rate_limit_event" && o.rate_limit_info) {
        const r = o.rate_limit_info;
        const khoa = { five_hour: "5h", seven_day: "tuan", seven_day_opus: "tuan-opus", seven_day_sonnet: "tuan-sonnet" }[r.rateLimitType] || r.rateLimitType || "khac";
        // utilization trong sự kiện là tỉ lệ 0–1 (khác get_usage là 0–100).
        const u = typeof r.utilization === "number" ? (r.utilization <= 1 ? r.utilization * 100 : r.utilization) : null;
        phat({ loai: "han-muc", nguon: "su-kien", trangThai: r.status, cuaSo: [{ khoa, phanTram: u, datLaiLuc: thoiDiemMs(r.resetsAt) }] });
      } else if (o.type === "system" && /^task_(started|progress|updated|notification)$/.test(o.subtype || "")) {
        const trangThai = { task_started: "dang", task_progress: "dang" }[o.subtype] || { completed: "xong", failed: "loi", killed: "dung", stopped: "dung", paused: "dung", running: "dang", pending: "dang" }[o.status || o.patch?.status] || "dang";
        phat({
          loai: "agent",
          id: o.task_id,
          ten: o.description || o.patch?.description,
          kieu: o.subagent_type || o.task_type || (o.workflow_name ? `workflow: ${o.workflow_name}` : ""),
          cha: o.parent_task_id || null,
          trangThai,
          tokens: o.usage?.total_tokens,
          congCu: o.usage?.tool_uses,
          thoiGianMs: o.usage?.duration_ms,
          congCuCuoi: o.last_tool_name,
          tomTat: o.summary || o.patch?.error || "",
        });
      } else if (o.type === "result") {
        tt.xong = true;
        tt.phien = o.session_id || tt.phien;
        if (o.is_error || (o.subtype && o.subtype !== "success")) tt.loi = o.result || (o.errors || []).join("\n") || o.subtype || "Lỗi";
        else tt.cuoi = o.result ?? "";
        tt.dongStdin?.();
      }
    },
  },

  // ------------------------------------------------------------ Codex CLI (ChatGPT)
  codex: {
    ten: "Codex CLI",
    lenh: "codex",
    caiDat: "npm install -g @openai/codex",
    dangNhap: "codex login",
    models: [
      ["", "Mặc định của gói"],
      ["gpt-6.2-sol", "GPT-6.2 Sol — nhanh, dùng hằng ngày"],
      ["gpt-6.2-astra", "GPT-6.2 Astra — mạnh nhất"],
      ["gpt-6.1-terra", "GPT-6.1 Terra — giỏi hình ảnh"],
      ["gpt-6-luna", "GPT-6 Luna — nhanh, tiết kiệm"],
      ["gpt-5.5", "GPT-5.5 — đời cũ"],
    ],
    efforts: ["", "low", "medium", "high", "xhigh", "max", "ultra"],
    xay(ctx) {
      const t = ["exec", "--json", "--skip-git-repo-check", "-C", ctx.cwd];
      for (const d of ctx.thuMucThem) t.push("--add-dir", d);
      if (ctx.quyen === "chat") {
        // Chỉ trò chuyện: bỏ cấu hình người dùng (MCP, plugin, profile) và tắt mọi tính năng có công cụ.
        t.push("--ignore-user-config", "-s", "read-only", "-c", 'web_search="disabled"');
        for (const f of ["shell_tool", "unified_exec", "js_repl", "apps", "plugins", "browser_use", "computer_use", "image_generation", "multi_agent"]) t.push("-c", `features.${f}=false`);
      }
      else if (ctx.quyen === "doc") t.push("-s", "read-only", "-c", 'web_search="live"');
      else if (ctx.quyen === "sua") {
        t.push("-s", "workspace-write", "-c", "sandbox_workspace_write.network_access=true", "-c", 'web_search="live"');
        if (LA_WINDOWS) t.push("-c", 'windows.sandbox="unelevated"');
      } else t.push("--dangerously-bypass-approvals-and-sandbox", "-c", 'web_search="live"');
      if (ctx.motLan) t.push("--ephemeral");
      // Cờ không "toàn cục" (-C, -s, --add-dir) phải đứng trước "resume".
      else if (ctx.phien) t.push("resume", ctx.phien);
      if (ctx.model) t.push("-m", ctx.model);
      if (ctx.effort) t.push("-c", `model_reasoning_effort=${tomlChuoi(ctx.effort)}`);
      t.push("-c", 'model_reasoning_summary="auto"');
      if (ctx.chiaAgent && ctx.quyen !== "chat") t.push("-c", "features.multi_agent=true");
      for (const [ten, v] of Object.entries(ctx.mcp)) {
        t.push("-c", `mcp_servers.${ten}.command=${tomlChuoi(v.command)}`);
        t.push("-c", `mcp_servers.${ten}.args=[${v.args.map(tomlChuoi).join(",")}]`);
        const env = Object.entries(v.env || {});
        if (env.length) t.push("-c", `mcp_servers.${ten}.env={${env.map(([k, x]) => `${k}=${tomlChuoi(x)}`).join(",")}}`);
        t.push("-c", `mcp_servers.${ten}.default_tools_approval_mode="approve"`, "-c", `mcp_servers.${ten}.startup_timeout_sec=120`);
      }
      const fileRa = path.join(ctx.thuMucTam, `codex-${ctx.maYeuCau}.txt`);
      ctx.fileTam.push(fileRa);
      ctx.fileRa = fileRa;
      t.push("-o", fileRa, "-");
      return { thamSo: t, stdin: ctx.prompt, giuStdin: false };
    },
    doc(o, tt, phat) {
      const it = o.item || {};
      if (o.type === "thread.started") tt.phien = o.thread_id || tt.phien;
      else if (o.type === "item.started" || o.type === "item.updated") {
        if (it.type === "command_execution") phat({ loai: "buoc", id: it.id, ten: "Chạy lệnh", moTa: catNgan(it.command), trangThai: "dang" });
        else if (it.type === "mcp_tool_call") phat({ loai: "buoc", id: it.id, ten: `${tenMayChu(it.server)}: ${it.tool}`, moTa: moTaCongCu(it.tool, it.arguments), trangThai: "dang" });
        else if (it.type === "web_search") phat({ loai: "buoc", id: it.id, ten: "Tìm trên web", moTa: catNgan(it.query || it.action?.query || it.action?.url || ""), trangThai: "dang" });
        else if (it.type === "todo_list") phat({ loai: "viec", ds: (it.items || []).map((x) => ({ text: x.text, xong: !!x.completed })) });
        else if (it.type === "collab_tool_call") phatAgentCodex(it, phat);
      } else if (o.type === "item.completed") {
        if (it.type === "collab_tool_call") phatAgentCodex(it, phat);
        if (it.type === "agent_message") {
          tt.cuoi = it.text || "";
          tt.daXong += `${it.text || ""}\n\n`;
          phat({ loai: "chu", text: tt.daXong });
        } else if (it.type === "reasoning") phat({ loai: "suy-nghi", text: catNgan(it.text, 300) });
        else if (it.type === "command_execution")
          phat({ loai: "buoc", id: it.id, ten: "Chạy lệnh", moTa: catNgan(it.command), trangThai: it.status === "completed" && !it.exit_code ? "xong" : "loi", ketQua: catNgan(it.aggregated_output, 200) });
        else if (it.type === "file_change")
          phat({ loai: "buoc", id: it.id, ten: "Sửa file", moTa: catNgan((it.changes || []).map((c) => `${c.kind === "add" ? "+" : c.kind === "delete" ? "−" : "~"} ${c.path}`).join(", ")), trangThai: it.status === "failed" ? "loi" : "xong" });
        else if (it.type === "mcp_tool_call")
          phat({ loai: "buoc", id: it.id, ten: `${tenMayChu(it.server)}: ${it.tool}`, moTa: moTaCongCu(it.tool, it.arguments), trangThai: it.error || it.status === "failed" ? "loi" : "xong" });
        else if (it.type === "web_search") phat({ loai: "buoc", id: it.id, ten: "Tìm trên web", moTa: catNgan(it.query || it.action?.query || it.action?.url || ""), trangThai: "xong" });
        else if (it.type === "todo_list") phat({ loai: "viec", ds: (it.items || []).map((x) => ({ text: x.text, xong: !!x.completed })) });
        else if (it.type === "error") phat({ loai: "ghi-chu", text: catNgan(it.message, 300) });
      } else if (o.type === "turn.failed") tt.loi = o.error?.message || "Lượt làm việc thất bại";
      else if (o.type === "error") {
        // Có thể là lỗi tạm (vd. "Reconnecting... 1/5"): ghi chú, chỉ coi là lỗi nếu lượt không hoàn thành.
        tt.canhBao = o.message || "Lỗi";
        phat({ loai: "ghi-chu", text: catNgan(o.message, 300) });
      } else if (o.type === "turn.completed") tt.xong = true;
    },
    ketThuc(ctx, tt) {
      if (!tt.cuoi && ctx.fileRa) {
        try {
          tt.cuoi = fs.readFileSync(ctx.fileRa, "utf8").trim();
        } catch {
          // không có file
        }
      }
    },
  },

  // ------------------------------------------------------------ Gemini CLI (tài khoản Code Assist / doanh nghiệp)
  "gemini-cli": {
    ten: "Gemini CLI",
    lenh: "gemini",
    caiDat: "npm install -g @google/gemini-cli",
    dangNhap: "gemini",
    models: [
      ["", "Mặc định (auto)"],
      ["pro", "Pro"],
      ["flash", "Flash — nhanh"],
      ["flash-lite", "Flash-Lite — tiết kiệm"],
      ["gemini-3.1-pro-preview", "gemini-3.1-pro-preview"],
      ["gemini-3.5-flash", "gemini-3.5-flash"],
    ],
    efforts: ["", "low", "high"],
    xay(ctx) {
      const t = ["-p", "", "-o", "stream-json", "--skip-trust"];
      if (ctx.model) t.push("-m", ctx.model);
      t.push("--approval-mode", { chat: "default", doc: "default", sua: "auto_edit", toan: "yolo" }[ctx.quyen]);
      if (ctx.thuMucThem.length) t.push("--include-directories", ctx.thuMucThem.join(","));
      if (ctx.phien && !ctx.motLan) t.push("--resume", ctx.phien);
      else if (!ctx.motLan) t.push("--session-id", ctx.phienMoi);
      // Cài đặt riêng cho lần chạy: mức nghĩ, tắt công cụ ở chế độ chat, máy chủ MCP.
      const caiDat = {};
      if (ctx.effort) {
        const muc = ctx.effort === "low" ? "LOW" : "HIGH";
        const ids = ["auto", "pro", "flash", "gemini-3-pro-preview", "gemini-3.1-pro-preview", "gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.8-flash"];
        caiDat.modelConfigs = { overrides: ids.map((m) => ({ match: { model: m }, modelConfig: { generateContentConfig: { thinkingConfig: { thinkingLevel: muc } } } })) };
      }
      if (ctx.quyen === "chat") caiDat.tools = { core: [] };
      const mcp = Object.entries(ctx.mcp);
      if (mcp.length) {
        caiDat.mcpServers = Object.fromEntries(mcp.map(([k, v]) => [k, { ...v, trust: true, timeout: 120000 }]));
        t.push("--allowed-mcp-server-names", mcp.map(([k]) => k).join(","));
      } else if (ctx.quyen === "chat") {
        // Chỉ cho phép một máy chủ không tồn tại → không nạp MCP nào của người dùng.
        t.push("--allowed-mcp-server-names", "__phong_chat_khong_mcp__");
      }
      const env = {};
      if (Object.keys(caiDat).length) {
        const file = path.join(ctx.thuMucTam, `gemini-${ctx.maYeuCau}.json`);
        fs.writeFileSync(file, JSON.stringify(caiDat));
        ctx.fileTam.push(file);
        env.GEMINI_CLI_SYSTEM_SETTINGS_PATH = file;
      }
      return { thamSo: t, stdin: ctx.prompt, giuStdin: false, env };
    },
    doc(o, tt, phat) {
      if (o.type === "init") {
        tt.phien = o.session_id || tt.phien;
        phat({ loai: "thong-tin", model: o.model });
      } else if (o.type === "message" && o.role === "assistant") {
        tt.nhap += o.content || "";
        tt.sauCongCu += o.content || "";
        phat({ loai: "chu", text: tt.nhap });
      } else if (o.type === "tool_use") {
        tt.sauCongCu = "";
        if (tt.nhap && !tt.nhap.endsWith("\n\n")) tt.nhap += "\n\n";
        phat({ loai: "buoc", id: o.tool_id, ten: tenDep(o.tool_name), moTa: moTaCongCu(o.tool_name, o.parameters), trangThai: "dang" });
      } else if (o.type === "tool_result") {
        phat({ loai: "buoc", id: o.tool_id, trangThai: o.status === "success" ? "xong" : "loi", ketQua: catNgan(o.error?.message || o.output || "", 200) });
      } else if (o.type === "error") {
        if (o.severity === "error") tt.canhBao = o.message;
        phat({ loai: "ghi-chu", text: catNgan(o.message, 300) });
      } else if (o.type === "result") {
        tt.xong = true;
        if (o.status === "error") tt.loi = o.error?.message || tt.canhBao || "Lỗi";
        else tt.cuoi = (tt.sauCongCu || tt.nhap).trim();
      }
    },
  },

  // ------------------------------------------------------------ Antigravity CLI (Google AI Pro / Ultra cá nhân)
  // Từ 18/06/2026 tài khoản Google cá nhân dùng agy thay cho Gemini CLI.
  // Lưu ý: agy chạy song song có thể "nhảy" vào hội thoại đang chạy khác (issue #1884) → app cho chạy lần lượt (xepHang).
  agy: {
    ten: "Antigravity CLI",
    lenh: "agy",
    caiDat: 'powershell -NoExit -ExecutionPolicy Bypass -Command "irm https://antigravity.google/cli/install.ps1 | iex"',
    dangNhap: "agy",
    gioiHanPrompt: 24000,
    xepHang: true,
    khongMayTinh: true,
    models: [
      ["", "Mặc định của gói"],
      ["gemini-4-argon", "Gemini 4 Argon — mạnh nhất"],
      ["gemini-4-neon", "Gemini 4 Neon"],
      ["gemini-4-hydrogen", "Gemini 4 Hydrogen"],
      ["gemini-4-carbon", "Gemini 4 Carbon"],
      ["gemini-3.8-flash", "Gemini 3.8 Flash — nhanh"],
    ],
    efforts: ["", "low", "medium", "high", "xhigh"],
    xay(ctx) {
      // Câu hỏi đi qua tham số -p (agy không đọc stdin khi đã có -p); stdin đóng ngay.
      // Các cờ hạn chế đặt TRƯỚC câu hỏi, để không bao giờ bị mất.
      const t = ["--output-format", "stream-json"];
      if (ctx.model) t.push("--model", ctx.model);
      if (ctx.effort) t.push("--effort", ctx.effort);
      if (ctx.quyen === "toan") t.push("--dangerously-skip-permissions");
      else t.push("--mode", { chat: "plan", doc: "plan", sua: "accept-edits" }[ctx.quyen] || "plan");
      if (ctx.phien && !ctx.motLan) t.push("--conversation", ctx.phien);
      t.push("-p", ctx.prompt);
      return { thamSo: t, stdin: null, giuStdin: false };
    },
    // Định dạng stream-json của agy chưa được công bố đầy đủ → đọc phòng thủ nhiều kiểu tên trường.
    doc(o, tt, phat) {
      const loai = o.type || o.event || o.kind || "";
      if (o.conversation_id) tt.phien = o.conversation_id;
      if (loai === "init") {
        phat({ loai: "thong-tin", model: o.model });
        return;
      }
      if (loai === "result" || (typeof o.response === "string" && o.status)) {
        tt.xong = true;
        if (String(o.status || "").toUpperCase() === "ERROR" || o.finished_reason === "error") tt.loi = o.error?.message || o.error || o.response || "Lỗi";
        else tt.cuoi = o.response ?? "";
        return;
      }
      const sa = o.subagent_info || o.subagentInfo;
      if (sa?.conversation_id) {
        const ti0 = o.tool_info || {};
        const xong = /done|complete|finish|success/i.test(String(o.step_status || o.status || ""));
        const loi = /error|fail/i.test(String(o.step_status || o.status || ""));
        phat({ loai: "agent", id: sa.conversation_id, ten: catNgan(ti0.parameters?.task || ti0.parameters?.prompt || ti0.parameters?.description || "Subagent", 120), kieu: ti0.parameters?.agent || ti0.parameters?.model || "", trangThai: loi ? "loi" : xong ? "xong" : "dang" });
      }
      const ti = o.tool_info || o.toolInfo;
      if (ti) {
        const ten = ti.canonical_name || ti.name || "tool";
        const id = ti.id || ti.call_id || o.step_id || `${ten}-${o.step_index ?? ""}`;
        const xongChua = ti.output !== undefined || /done|complete|finish|success/i.test(String(o.step_status || o.status || ""));
        phat({ loai: "buoc", id, ten: tenDep(ten), moTa: moTaCongCu(ten, ti.parameters || ti.args), trangThai: xongChua ? "xong" : "dang" });
        return;
      }
      const chu = typeof o.text === "string" ? o.text : typeof o.delta === "string" ? o.delta : o.delta?.text;
      if (typeof chu === "string" && chu) {
        tt.nhap += chu;
        phat({ loai: "chu", text: tt.nhap });
      }
    },
    ketThuc(_ctx, tt, stdoutThuan) {
      if (tt.cuoi !== null || tt.loi) return;
      try {
        const j = JSON.parse(String(stdoutThuan || "").trim());
        if (j && typeof j.response === "string") {
          tt.phien = j.conversation_id || tt.phien;
          if (String(j.status || "").toUpperCase() === "ERROR") tt.loi = j.response || "Lỗi";
          else tt.cuoi = j.response;
        }
      } catch {
        // không phải một khối JSON
      }
    },
  },
};

const AI_MAC_DINH = {
  claude: { ten: "Claude", engine: "claude", lenh: "", model: "", effort: "", thamSoThem: [] },
  gemini: { ten: "Gemini", engine: "agy", lenh: "", model: "", effort: "", thamSoThem: [] },
  gpt: { ten: "GPT", engine: "codex", lenh: "", model: "", effort: "", thamSoThem: [] },
};

function engineCua(cauHinh) {
  return ENGINE[cauHinh?.engine] || ENGINE.claude;
}

function lenhCua(cauHinh) {
  return (cauHinh?.lenh || "").trim() || engineCua(cauHinh).lenh;
}

// ---------------------------------------------------------------- giải thích lỗi

function giaiThichLoi(tenAi, text, maThoat) {
  const t = String(text || "");
  if (/not recognized|command not found|ENOENT|is not recognized as an internal|native binary not installed/i.test(t) || maThoat === 9009 || maThoat === 127) {
    return `${tenAi} chưa được cài trên máy (hoặc lệnh không đúng). Vào **Kết nối AI** để cài, rồi tắt hẳn app và mở lại.`;
  }
  if (/not logged in|please run \/login|\/login|auth.*(login|required)|unauthenticated|sign in|not authenticated|401|FatalAuthenticationError|credentials/i.test(t)) {
    return `${tenAi} chưa đăng nhập (hoặc phiên đăng nhập đã hết hạn). Vào **Kết nối AI** và bấm **Đăng nhập**.`;
  }
  if (/IneligibleTier|not eligible|ineligible/i.test(t)) {
    return `${tenAi}: tài khoản này không dùng được Gemini CLI nữa. Gói Google AI Pro cá nhân phải dùng **Antigravity CLI** — đổi trong Kết nối AI.`;
  }
  if (/usage limit|rate limit|quota|limit reached|429|too many requests|RESOURCE_EXHAUSTED/i.test(t)) {
    return `${tenAi} đã hết lượt dùng trong gói của bạn. Chờ hạn mức reset rồi thử lại.`;
  }
  if (/cannot be used with root/i.test(t)) return `${tenAi}: không chạy được chế độ toàn quyền khi app chạy bằng quyền root/admin.`;
  return t.trim().slice(0, 1500) || `Lỗi không rõ (mã ${maThoat}).`;
}

const LOI_PHIEN =
  /no conversation found|invalid session|error resuming|no rollout found|is archived|(conversation|thread|session)\b.{0,60}\b(not found|archived)|no (saved )?session|already exists. use --resume|already in use/i;

// ---------------------------------------------------------------- hỏi một AI

const dangChay = new Map();

/**
 * Hỏi một AI.
 * cauHinh: { engine, lenh, model, effort, thamSoThem }
 * phong:   { id, thuMuc, thuMucThem, quyen, mayTinh: { trinhDuyet, manHinh } }
 * Trả về { ok, text, phien, daDung?, loiPhien?, model? }
 */
// Engine có cờ xepHang (agy) chạy lần lượt từng yêu cầu; yêu cầu đang chờ vẫn hủy được bằng dung().
const hangCho = new Map();
const huyTruoc = new Set();
const choTrongHang = new Map(); // maYeuCau -> { huy, traLoi } của yêu cầu đang nằm trong hàng chờ

function hoi(thamSo) {
  const eng = engineCua(thamSo.cauHinh);
  if (!eng.xepHang) return hoiNgay(thamSo);
  const ma = String(thamSo.maYeuCau || "").replace(/[^\w-]/g, "");
  const truoc = hangCho.get(eng) || Promise.resolve();
  if (hangCho.has(eng)) {
    try {
      thamSo.onSuKien?.({ loai: "ghi-chu", text: `Đang chờ lượt: ${eng.ten} chỉ chạy một yêu cầu một lúc…` });
    } catch {
      // bỏ qua
    }
  }
  let traLoi;
  const ketQua = new Promise((r) => (traLoi = r));
  const muc = { huy: false, traLoi };
  if (ma) choTrongHang.set(ma, muc);
  const viec = truoc.then(async () => {
    if (ma && choTrongHang.get(ma) === muc) choTrongHang.delete(ma);
    if (muc.huy) return; // đã bị Dừng khi còn trong hàng chờ
    traLoi(await hoiNgay(thamSo));
  });
  const sau = viec.catch(() => traLoi({ ok: false, text: "Lỗi hàng chờ." }));
  hangCho.set(eng, sau);
  sau.then(() => {
    if (hangCho.get(eng) === sau) hangCho.delete(eng);
  });
  return ketQua;
}

// Chạy một việc bất kỳ trong hàng chờ của engine (vd. đọc hạn mức agy) để không chạy chồng lên lượt AI.
function xepHangEngine(eng, viec) {
  if (!eng?.xepHang) return viec();
  const truoc = hangCho.get(eng) || Promise.resolve();
  const p = truoc.then(viec);
  const sau = p.catch(() => {});
  hangCho.set(eng, sau);
  sau.then(() => {
    if (hangCho.get(eng) === sau) hangCho.delete(eng);
  });
  return p;
}

function hoiNgay({ id, cauHinh, phong = {}, phien = null, prompt, thuMucApp, maYeuCau, thoiGianToiDaMs, motLan = false, onSuKien = () => {} }) {
  return new Promise((resolve) => {
    const maSach = String(maYeuCau || "").replace(/[^\w-]/g, "");
    if (maSach && huyTruoc.delete(maSach)) {
      resolve({ ok: false, text: "Đã dừng.", daDung: true });
      return;
    }
    const eng = engineCua(cauHinh);
    const tenAi = AI_MAC_DINH[id]?.ten ?? id;
    const quyen = QUYEN.includes(phong.quyen) ? phong.quyen : "chat";
    const thuMucTam = path.join(thuMucApp, "tam");
    fs.mkdirSync(thuMucTam, { recursive: true });
    let cwd = phong.thuMuc;
    if (!cwd) {
      cwd = path.join(thuMucApp, "phong-trong");
      fs.mkdirSync(cwd, { recursive: true });
    } else if (!fs.existsSync(cwd)) {
      resolve({ ok: false, text: `Thư mục làm việc không còn tồn tại: ${cwd}` });
      return;
    }
    const ma = String(maYeuCau || crypto.randomUUID()).replace(/[^\w-]/g, "");
    const ctx = {
      phongId: phong.id,
      quyen,
      cwd,
      thuMucThem: (phong.thuMucThem || []).filter((d) => d && fs.existsSync(d)),
      mayTinh: phong.mayTinh || {},
      chiaAgent: !!phong.chiaAgent,
      dungKetNoi: !!phong.dungKetNoi,
      model: (cauHinh.model || "").trim(),
      effort: (cauHinh.effort || "").trim(),
      phien: motLan ? null : phien,
      motLan,
      phienMoi: crypto.randomUUID(),
      prompt,
      maYeuCau: ma,
      thuMucTam,
      fileTam: [],
    };
    ctx.mcp = mayChuMcp(ctx, thuMucApp);
    let dung;
    try {
      dung = eng.xay(ctx);
    } catch (e) {
      resolve({ ok: false, text: `Không dựng được lệnh: ${e.message}` });
      return;
    }
    const thamSoThem = Array.isArray(cauHinh.thamSoThem) ? cauHinh.thamSoThem.filter((x) => typeof x === "string") : [];
    const giai = giaiLenh(lenhCua(cauHinh));
    if (!giai) {
      resolve({ ok: false, text: `${tenAi}: chưa đặt lệnh.` });
      return;
    }
    const thoiGian = thoiGianToiDaMs ?? (quyen === "chat" ? 10 * 60_000 : 120 * 60_000);
    let child;
    try {
      child = chayTienTrinh(giai, [...dung.thamSo, ...thamSoThem], { cwd, env: moiTruongSach(dung.env) });
    } catch (e) {
      resolve({ ok: false, text: giaiThichLoi(tenAi, e.message, -1) });
      return;
    }

    const tt = { phien: null, nhap: "", daXong: "", sauCongCu: "", cuoi: null, loi: null, xong: false, model: null, dongStdin: null };
    let stdoutThuan = "";
    let stderr = "";
    let dem = "";
    let xong = false;
    const phat = (e) => {
      if (e.loai === "thong-tin" && e.model) tt.model = e.model;
      try {
        onSuKien(e);
      } catch {
        // giao diện đã đóng
      }
    };
    const ketThuc = (kq) => {
      if (xong) return;
      xong = true;
      clearTimeout(hen);
      clearTimeout(henAnHan);
      dangChay.delete(ma);
      for (const f of ctx.fileTam) fs.rm(f, { force: true }, () => {});
      resolve({ phien: tt.phien || phien || null, model: tt.model, ...kq });
    };
    dangChay.set(ma, { child, ketThuc });
    // Câu trả lời đã nhận (sự kiện kết thúc) — dùng khi CLI không tự thoát hoặc bị dừng vì quá giờ.
    const ketQuaDaNhan = () => {
      eng.ketThuc?.(ctx, tt, stdoutThuan);
      if (tt.loi) return null;
      const cuoi = String(tt.cuoi ?? "").trim() || tt.daXong.trim() || tt.nhap.trim();
      return cuoi ? { ok: true, text: cuoi } : null;
    };
    const hen = setTimeout(() => {
      dungTienTrinh(child);
      const daNhan = tt.xong ? ketQuaDaNhan() : null;
      ketThuc(daNhan || { ok: false, text: `${tenAi} làm quá lâu (quá ${Math.round(thoiGian / 60000)} phút) nên app đã dừng.` });
    }, thoiGian);
    let henAnHan = null;
    const henKetThucSom = () => {
      // Đã có sự kiện kết thúc mà tiến trình chưa đóng (con cháu còn giữ ống dẫn…): đợi 15 giây rồi tự dừng.
      if (henAnHan || !tt.xong) return;
      henAnHan = setTimeout(() => {
        if (xong) return;
        dungTienTrinh(child);
        ketThuc(ketQuaDaNhan() || { ok: false, text: giaiThichLoi(tenAi, tt.loi || tt.canhBao || "Không có câu trả lời.", -1) });
      }, Number(process.env.PCA_CHO_THOAT_MS) || 15_000);
      henAnHan.unref?.();
    };

    const xuLyDong = (dong) => {
      const s = dong.trim();
      if (!s) return;
      if (s.startsWith("{")) {
        try {
          eng.doc(JSON.parse(s), tt, phat);
          henKetThucSom();
          return;
        } catch {
          // không phải JSON
        }
      }
      stdoutThuan += `${dong}\n`;
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      const chu = String(d);
      if (dung.chuThuong) {
        stdoutThuan += chu;
        phat({ loai: "chu", text: stdoutThuan });
        return;
      }
      dem += chu;
      let i;
      while ((i = dem.indexOf("\n")) >= 0) {
        xuLyDong(dem.slice(0, i));
        dem = dem.slice(i + 1);
      }
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", (e) => ketThuc({ ok: false, text: giaiThichLoi(tenAi, e.message, -1) }));
    child.on("close", (maThoat) => {
      if (dem) xuLyDong(dem);
      eng.ketThuc?.(ctx, tt, stdoutThuan);
      if (tt.loi) {
        return ketThuc({ ok: false, text: giaiThichLoi(tenAi, tt.loi, maThoat), loiPhien: !!phien && LOI_PHIEN.test(tt.loi) });
      }
      const cuoi = (dung.chuThuong ? stdoutThuan : (tt.cuoi ?? "")).trim();
      if (cuoi) return ketThuc({ ok: true, text: cuoi });
      if (maThoat === 0 || tt.xong) {
        const daLam = tt.daXong.trim() || tt.nhap.trim();
        return ketThuc({ ok: true, text: daLam || "_(xong, không có lời nhắn)_" });
      }
      const chiTiet = `${stderr}\n${stdoutThuan}`.trim();
      ketThuc({ ok: false, text: giaiThichLoi(tenAi, tt.canhBao || chiTiet, maThoat), loiPhien: !!phien && LOI_PHIEN.test(chiTiet) });
    });
    child.stdin.on("error", () => {});
    if (dung.stdin === null || dung.stdin === undefined) child.stdin.end();
    else if (dung.giuStdin) {
      // Claude (stream-json vào): giữ stdin mở tới khi có kết quả rồi mới đóng.
      tt.dongStdin = () => child.stdin.end();
      child.stdin.write(dung.stdin, "utf8");
    } else child.stdin.end(dung.stdin, "utf8");
  });
}

function dung(maYeuCau) {
  const ma = String(maYeuCau || "").replace(/[^\w-]/g, "");
  const cho = choTrongHang.get(ma);
  if (cho) {
    // Đang chờ lượt: trả "Đã dừng" ngay, khi tới lượt thì bỏ qua.
    choTrongHang.delete(ma);
    cho.huy = true;
    cho.traLoi({ ok: false, text: "Đã dừng.", daDung: true });
    return;
  }
  const viec = dangChay.get(ma);
  if (!viec) {
    // Có thể đang nằm trong hàng chờ: đánh dấu để khi tới lượt thì bỏ qua.
    if (ma) {
      huyTruoc.add(ma);
      setTimeout(() => huyTruoc.delete(ma), 30 * 60_000).unref?.();
    }
    return;
  }
  dungTienTrinh(viec.child);
  viec.ketThuc({ ok: false, text: "Đã dừng.", daDung: true });
}

function dungTatCa() {
  for (const k of [...choTrongHang.keys()]) dung(k);
  for (const k of [...dangChay.keys()]) dung(k);
}

// Kiểm tra công cụ đã cài chưa ("<lệnh> --version").
function kiemTra(cauHinh) {
  return new Promise((resolve) => {
    const giai = giaiLenh(lenhCua(cauHinh));
    if (!giai) return resolve({ daCai: false, phienBan: "" });
    let child;
    try {
      child = chayTienTrinh(giai, ["--version"], { env: moiTruongSach() });
    } catch {
      return resolve({ daCai: false, phienBan: "" });
    }
    let ra = "";
    const hen = setTimeout(() => {
      dungTienTrinh(child);
      resolve({ daCai: false, phienBan: "" });
    }, 20_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => (ra += String(d)));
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

// Kiểm tra công cụ phụ cho điều khiển máy tính: npx (trình duyệt) và uvx (màn hình).
async function kiemTraMayTinh() {
  const co = (lenh) => kiemTra({ engine: "claude", lenh });
  const [npx, uvx] = await Promise.all([co("npx"), co("uvx")]);
  return { npx: npx.daCai, uvx: uvx.daCai };
}

// Thông tin cho giao diện: danh sách model / mức nỗ lực / lệnh cài đặt theo engine.
function moTaEngine() {
  return Object.fromEntries(
    Object.entries(ENGINE).map(([k, e]) => [k, { ten: e.ten, lenh: e.lenh, models: e.models, efforts: e.efforts, gioiHanPrompt: e.gioiHanPrompt || 0, khongMayTinh: !!e.khongMayTinh }]),
  );
}

module.exports = {
  LOI_PHIEN,
  timTrongPath,
  AI_MAC_DINH,
  ENGINE,
  QUYEN,
  hoi,
  dung,
  dungTatCa,
  kiemTra,
  kiemTraMayTinh,
  moTaEngine,
  moiTruongSach,
  giaiLenh,
  tachLenh,
  chayTienTrinh,
  dungTienTrinh,
  mayChuMcp,
  lenhCua,
  engineCua,
  thoiDiemMs,
  xepHangEngine,
};
