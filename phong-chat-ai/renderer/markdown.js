// Markdown tối giản và an toàn: mã hóa HTML trước, rồi mới thêm định dạng.
(function () {
  const maHoa = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function trongDong(s) {
    const ma = [];
    s = s.replace(/`([^`\n]+)`/g, (_m, c) => {
      ma.push(`<code>${c}</code>`);
      return `\u0000${ma.length - 1}\u0000`;
    });
    // ![chú thích](đường dẫn) — file trên máy: chỗ chờ, media-tin.js thay bằng ảnh / video thật (chỉ khi file có thật).
    // Ảnh trên mạng: không tải (riêng tư) — thành liên kết. Cất riêng như code để _ * trong đường dẫn không thành in nghiêng.
    // Giới hạn độ dài, chú thích không chứa [ ], đích không chứa ( ) hay &lt; giữa chừng: chữ dài bất thường của AI không
    // làm biểu thức chạy lâu (mỗi lần vẽ lại khi đang chạy chữ đều qua đây).
    s = s.replace(/!\[([^[\]\n]{0,300})\]\(\s{0,8}(&lt;(?:(?!&gt;|&lt;)[^\n]){1,1024}?&gt;|(?:[^()\n]|\([^()\n]{0,255}\)){1,1024}?)\s{0,8}\)/g, (m, alt, dich) => {
      const d = dich.replace(/^&lt;|&gt;$/g, "").trim();
      if (/^https?:\/\//i.test(d)) ma.push(`<a href="${d}" target="_blank" rel="noreferrer">${alt || d}</a>`);
      else if (/^(?:[A-Za-z]:[\\/]|\/(?!\/)|file:\/\/\/)/.test(d)) ma.push(`<span class="media-cho" data-duong="${d}" data-alt="${alt}"></span>`);
      else return m;
      return `\u0000${ma.length - 1}\u0000`;
    });
    s = s
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, "$1<em>$2</em>")
      .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
      .replace(/\[([^[\]\n]{1,500})\]\((https?:\/\/[^\s()]{1,2048})\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>')
      .replace(/(^|[\s(])@(claude|gemini|gpt|deepseek|all)\b/gi, (_m, a, t) => `${a}<span class="nhac nhac-${t.toLowerCase()}">@${t}</span>`);
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => ma[Number(i)]);
  }

  // Bảng kiểu GitHub: dòng tiêu đề có "|", dòng ngay sau là dòng kẻ (-, :-, -:, :-: — mỗi ô ít nhất một gạch như GFM).
  // Dòng kẻ không có "|" thì phải từ 3 gạch (một "-" lẻ là gạch đầu dòng / tiêu đề kiểu setext, không phải bảng).
  const DONG_KE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  const laDongKe = (l) => DONG_KE.test(l) && (l.includes("|") || /-{3,}/.test(l));
  const oBang = (l) => {
    const s = l.trim().replace(/\\\|/g, "\u0001");
    return s
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((o) => o.trim().replace(/\u0001/g, "|"));
  };
  const canLe = (o) => (/^:-+:$/.test(o) ? "giua" : /^-+:$/.test(o) ? "phai" : "");
  function bang(dauBang, ke, than) {
    const can = oBang(ke).map(canLe);
    const tieuDe = oBang(dauBang);
    const o = (the, x, i) => `<${the}${can[i] ? ` data-can="${can[i]}"` : ""}>${trongDong(x)}</${the}>`;
    const hang = than.map((l) => {
      const ds = oBang(l);
      return `<tr>${tieuDe.map((_x, i) => o("td", ds[i] ?? "", i)).join("")}</tr>`;
    });
    return `<div class="bang-md"><table><thead><tr>${tieuDe.map((x, i) => o("th", x, i)).join("")}</tr></thead><tbody>${hang.join("")}</tbody></table></div>`;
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
      if (l.includes("|") && i + 1 < dong.length && laDongKe(dong[i + 1]) && oBang(dong[i + 1]).length === oBang(l).length) {
        dongDoan();
        dongDs();
        const than = [];
        let j = i + 2;
        while (j < dong.length && dong[j].includes("|") && dong[j].trim()) than.push(dong[j++]);
        ra.push(bang(l, dong[i + 1], than));
        i = j - 1;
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
        // Các dòng "> …" liền nhau là MỘT trích dẫn (một vạch liền), mỗi dòng một dòng.
        const trich = [];
        while (i < dong.length && /^\s*&gt;\s?/.test(dong[i])) trich.push(trongDong(dong[i++].replace(/^\s*&gt;\s?/, "")));
        i--;
        ra.push(`<blockquote>${trich.join("<br>")}</blockquote>`);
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

  const api = { render };
  if (typeof module === "object" && module?.exports) module.exports = api;
  if (typeof window === "object" && window) window.markdown = api;
})();
