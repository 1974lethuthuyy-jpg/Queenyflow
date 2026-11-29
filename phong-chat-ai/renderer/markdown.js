// Markdown tối giản và an toàn: mã hóa HTML trước, rồi mới thêm định dạng.
(function () {
  const maHoa = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function trongDong(s) {
    const ma = [];
    s = s.replace(/`([^`\n]+)`/g, (_m, c) => {
      ma.push(`<code>${c}</code>`);
      return `\u0000${ma.length - 1}\u0000`;
    });
    s = s
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, "$1<em>$2</em>")
      .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>')
      .replace(/(^|[\s(])@(claude|gemini|gpt|all)\b/gi, (_m, a, t) => `${a}<span class="nhac nhac-${t.toLowerCase()}">@${t}</span>`);
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => ma[Number(i)]);
  }

  function render(text) {
    const dong = maHoa(String(text ?? "")).replace(/\r\n/g, "\n").split("\n");
    const ra = [];
    let doan = [];
    let ds = null;
    let soKhoi = 0;
    const dongDoan = () => {
      if (doan.length) ra.push(`<p>${doan.map(trongDong).join("<br>")}</p>`);
      doan = [];
    };
    const dongDs = () => {
      if (ds) ra.push(`<${ds.loai}>${ds.muc.map((m) => `<li>${trongDong(m)}</li>`).join("")}</${ds.loai}>`);
      ds = null;
    };
    for (let i = 0; i < dong.length; i++) {
      const l = dong[i];
      const rao = l.match(/^\s*```\s*([\w+-]*)\s*$/);
      if (rao) {
        dongDoan();
        dongDs();
        const code = [];
        i++;
        while (i < dong.length && !/^\s*```\s*$/.test(dong[i])) code.push(dong[i++]);
        soKhoi++;
        ra.push(
          `<div class="khoi-code" data-khoi="${soKhoi - 1}" data-ngon-ngu="${rao[1] || ""}"><div class="dau-code"><span>${rao[1] || "code"}</span><span class="nut-code"><button class="nut-giai-thich" type="button" title="Giải thích / tóm tắt đoạn code bằng tiếng Việt">Giải thích</button><button class="nut-chep" type="button">Chép</button></span></div><pre><code>${code.join("\n")}</code></pre></div>`,
        );
        continue;
      }
      const td = l.match(/^(#{1,4})\s+(.*)$/);
      if (td) {
        dongDoan();
        dongDs();
        ra.push(`<h${td[1].length + 2}>${trongDong(td[2])}</h${td[1].length + 2}>`);
        continue;
      }
      const ul = l.match(/^\s*[-*•]\s+(.*)$/);
      const ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        dongDoan();
        const loai = ul ? "ul" : "ol";
        if (ds && ds.loai !== loai) dongDs();
        if (!ds) ds = { loai, muc: [] };
        ds.muc.push((ul || ol)[1]);
        continue;
      }
      if (/^\s*&gt;\s?/.test(l)) {
        dongDoan();
        dongDs();
        ra.push(`<blockquote>${trongDong(l.replace(/^\s*&gt;\s?/, ""))}</blockquote>`);
        continue;
      }
      if (/^\s*(---|\*\*\*)\s*$/.test(l)) {
        dongDoan();
        dongDs();
        ra.push("<hr>");
        continue;
      }
      if (!l.trim()) {
        dongDoan();
        dongDs();
        continue;
      }
      dongDs();
      doan.push(l);
    }
    dongDoan();
    dongDs();
    return ra.join("");
  }

  window.markdown = { render };
})();
