// Cây agent (cha–con) cho bảng Agents: hàm thuần, dùng được cả trong giao diện (window.agentCay) lẫn unit test (require).
// (Bước 17 — chưa có nội dung.)
(function (goc) {
  const agentCay = {};
  if (typeof module !== "undefined" && module.exports) module.exports = agentCay;
  else goc.agentCay = agentCay;
})(typeof window !== "undefined" ? window : globalThis);
