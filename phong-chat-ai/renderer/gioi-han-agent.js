// Số agent con chạy song song của một phòng ("⚙ Tác vụ nền"): đọc số người dùng gõ, chuẩn hóa cài đặt đã lưu,
// câu nhắc cho AI và dòng "giới hạn cứng" của từng công cụ. Không có trần của app: số nguyên dương nào cũng được,
// hoặc "Không giới hạn". Dùng chung cho giao diện (window.gioiHanAgent) và tiến trình chính (cli.js require file này).
(function () {
  const MAC_DINH = 4;
  // Số nguyên lớn nhất máy tính đếm chính xác được; ghi ra vẫn là dãy chữ số (không thành "1e+21").
  const SO_LON_NHAT = Number.MAX_SAFE_INTEGER;
  // Giới hạn cứng của Claude Code (không đổi được từ bên ngoài): agent() chạy cùng lúc trong một workflow
  // (CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS chỉ nhận 1..256) và tổng agent() của một lần chạy workflow.
  const CLAUDE_WORKFLOW_TOI_DA = 256;
  const CLAUDE_AGENT_MOI_WORKFLOW = 1000;

  // Số người dùng gõ (hoặc đã lưu) → số nguyên dương; không hợp lệ (trống, 0, âm, chữ, NaN…) → null.
  // "1.000" / "1,000" / "10 000" là một nghìn (cách viết số của người Việt); "2,5" hay "2.5" bỏ phần lẻ → 2;
  // "1e3" → 1000; số quá lớn giữ ở SO_LON_NHAT.
  function docSoAgent(giaTri) {
    let n;
    if (typeof giaTri === "number") n = giaTri;
    else if (typeof giaTri === "string") {
      let t = giaTri.trim().replace(/^\+/, "");
      if (/^\d{1,3}(?:[.,'_   ]\d{3})+$/.test(t)) t = t.replace(/\D/g, "");
      else t = t.replace(",", ".");
      if (!/^(?:\d+\.?\d*|\.\d+)(?:e\+?\d+)?$/i.test(t)) return null;
      n = Number(t);
    } else return null;
    if (Number.isNaN(n) || n < 1) return null;
    return Math.min(Math.floor(n), SO_LON_NHAT);
  }

  // Cài đặt của phòng → { khongGioiHan: true, so: null } | { khongGioiHan: false, so }.
  // Phòng chưa đặt gì (hoặc giá trị hỏng) → null: khi đó app không truyền gì xuống công cụ.
  function gioiHanPhong(phong) {
    if (!phong || typeof phong !== "object") return null;
    if (phong.agentKhongGioiHan === true) return { khongGioiHan: true, so: null };
    const so = docSoAgent(phong.soAgentToiDa);
    return so === null ? null : { khongGioiHan: false, so };
  }

  // Số app đưa thẳng xuống công cụ (Claude Code / Codex): chỉ khi người dùng đã tự đặt số hoặc "Không giới hạn"
  // (agentDaDat). Chưa đặt → null: công cụ giữ giới hạn sẵn có của nó như bản trước (Claude Code 20 agent con, workflow
  // theo số nhân CPU, tối đa 16; Codex 6) — app chỉ nhắc AI bằng lời.
  function gioiHanCongCu(phong) {
    return phong && typeof phong === "object" && phong.agentDaDat === true ? gioiHanPhong(phong) : null;
  }

  // Câu về số agent trong lời nhắn "Chia agent" (phần còn lại của câu giữ nguyên ở phong-chat.js).
  function cauNhacAgent(gh) {
    if (gh?.khongGioiHan) return "There is no fixed cap on how many sub-agents run at once: use as many parallel sub-agents as the task genuinely benefits from, and don't start swarm modes.";
    const so = docSoAgent(gh?.so) ?? MAC_DINH;
    return `Run at most ${so} ${so === 1 ? "sub-agent" : "sub-agents"} at once and don't start swarm modes.`;
  }

  // Một dòng cho ngăn Tác vụ nền: trần mà công cụ giữ cứng, theo engine của các AI trong phòng ("" nếu không có).
  // DeepSeek (engine "deepseek") chạy bằng chính Claude Code nên chịu cùng trần với Claude.
  function ghiChuGioiHanCung(dsEngine) {
    const co = new Set(dsEngine || []);
    const phan = [];
    const quaClaudeCode = [co.has("claude") && "Claude", co.has("deepseek") && "DeepSeek"].filter(Boolean);
    if (quaClaudeCode.length)
      phan.push(
        `${quaClaudeCode.join(" và ")}${co.has("deepseek") ? " (Claude Code)" : ""} tối đa ${CLAUDE_WORKFLOW_TOI_DA} agent cùng lúc trong một workflow, ${CLAUDE_AGENT_MOI_WORKFLOW} agent mỗi workflow`,
      );
    if (co.has("agy") || co.has("gemini-cli")) phan.push("Gemini không có nút giới hạn, con số chỉ nằm trong lời nhắn cho AI");
    return phan.length ? `Giới hạn cứng của công cụ: ${phan.join("; ")}.` : "";
  }

  const api = { MAC_DINH, SO_LON_NHAT, CLAUDE_WORKFLOW_TOI_DA, CLAUDE_AGENT_MOI_WORKFLOW, docSoAgent, gioiHanPhong, gioiHanCongCu, cauNhacAgent, ghiChuGioiHanCung };
  if (typeof module === "object" && module?.exports) module.exports = api;
  if (typeof window === "object" && window) window.gioiHanAgent = api;
})();
