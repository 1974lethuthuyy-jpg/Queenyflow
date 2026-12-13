// Markdown tối giản của giao diện (renderer/markdown.js): an toàn (mã hóa HTML trước) và bảng kiểu GitHub.
const test = require("node:test");
const assert = require("node:assert");
const md = require("../renderer/markdown");

test("Bảng: tiêu đề, căn lề, định dạng trong ô, kết thúc ở dòng không có |", () => {
  const h = md.render("| Cách | Thời gian |\n|:---|---:|\n| filter + reduce | 9,8 ms |\n| vòng `for` | **3,1** ms |\nhết");
  assert.match(h, /^<div class="bang-md"><table><thead><tr><th>Cách<\/th><th data-can="phai">Thời gian<\/th><\/tr><\/thead>/);
  assert.match(h, /<td>vòng <code>for<\/code><\/td><td data-can="phai"><strong>3,1<\/strong> ms<\/td>/);
  assert.equal((h.match(/<tr>/g) || []).length, 3);
  assert.match(h, /<\/table><\/div><p>hết<\/p>$/);
  assert.match(md.render("a | b\n--- | :---:\n1 | 2"), /<th data-can="giua">b<\/th>/);
  // ô thiếu → ô trống; ô thừa bị bỏ (theo số cột tiêu đề)
  assert.match(md.render("|a|b|\n|---|---|\n|1|\n|1|2|3|"), /<tr><td>1<\/td><td><\/td><\/tr><tr><td>1<\/td><td>2<\/td><\/tr>/);
});

test("Không phải bảng: thiếu dòng kẻ, số cột lệch, | trong câu thường", () => {
  assert.doesNotMatch(md.render("chọn A | B\nrồi làm tiếp"), /<table/);
  assert.doesNotMatch(md.render("a | b\n---"), /<table/);
  // GFM: mỗi ô dòng kẻ chỉ cần một gạch.
  assert.match(md.render("|a|b|\n|:-|-:|\n|1|2|"), /<th>a<\/th><th data-can="phai">b<\/th>/);
  assert.match(md.render("a | b\n- | -\n1 | 2"), /<table>/);
  assert.doesNotMatch(md.render("| a |\n-"), /<table/);
  assert.doesNotMatch(md.render("a | b | c\n|---|---|"), /<table/);
});

test("An toàn: HTML trong bảng / đoạn / code luôn bị mã hóa", () => {
  const h = md.render('| <img src=x onerror=alert(1)> | a\\|b |\n|---|---|\n| <script>x</script> | "q" |');
  assert.doesNotMatch(h, /<img|<script/);
  assert.match(h, /<th>a\|b<\/th>/);
  assert.match(h, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(md.render("```html\n<b onclick=x>\n```"), /<b onclick/);
  assert.doesNotMatch(md.render("[x](javascript:alert(1))"), /href="javascript/);
});

test("Các khối cũ vẫn như trước: code, tiêu đề, danh sách, trích dẫn, @nhắc", () => {
  assert.match(md.render("```js\nlet a = 1;\n```"), /<div class="khoi-code" data-khoi="0" data-ngon-ngu="js">.*<pre><code>let a = 1;<\/code><\/pre><\/div>/);
  assert.equal(md.render("# Tiêu đề"), "<h3>Tiêu đề</h3>");
  assert.equal(md.render("- a\n- b"), "<ul><li>a</li><li>b</li></ul>");
  assert.equal(md.render("> trích"), "<blockquote>trích</blockquote>");
  // Nhiều dòng "> " liền nhau: một khối trích dẫn, không phải nhiều vạch rời.
  assert.equal(md.render("> dòng 1\n> **dòng 2**\nsau"), "<blockquote>dòng 1<br><strong>dòng 2</strong></blockquote><p>sau</p>");
  assert.match(md.render("hỏi @claude nhé"), /<span class="nhac nhac-claude">@claude<\/span>/);
});

test("@nhắc DeepSeek: @deepseek tô màu như các AI khác (cả khi viết hoa); chữ dính liền hay e-mail thì không", () => {
  assert.equal(md.render("hỏi @deepseek nhé"), '<p>hỏi <span class="nhac nhac-deepseek">@deepseek</span> nhé</p>');
  assert.match(md.render("(@DeepSeek)"), /\(<span class="nhac nhac-deepseek">@DeepSeek<\/span>\)/);
  assert.match(md.render("@claude và @deepseek, @all"), /nhac-claude.*nhac-deepseek.*nhac-all/);
  assert.doesNotMatch(md.render("@deepseeker"), /nhac-/);
  assert.doesNotMatch(md.render("ai@deepseek.com"), /nhac-/);
});
