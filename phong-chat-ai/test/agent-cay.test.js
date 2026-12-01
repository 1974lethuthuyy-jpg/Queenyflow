// Kiểm thử cây agent của bảng Agents (renderer/agent-cay.js — hàm thuần, không DOM): dựng cây cha–con (mồ côi, vòng
// lặp, 1000 agent), đếm, lọc, đóng agent nền biến mất, chọn agent giữ lại khi lưu, chữ số liệu.
const test = require("node:test");
const assert = require("node:assert");
const cay = require("../renderer/agent-cay");

const ag = (id, them = {}) => ({ id, ten: id, trangThai: "xong", ...them });
// Cây → [id, [con…]] cho dễ so.
const hinh = (ds) => ds.map((n) => (n.con.length ? [n.a.id, hinh(n.con)] : n.a.id));

test("dem: đếm theo 4 trạng thái, bỏ trạng thái lạ, nhận cả Map.values()", () => {
  const ds = [ag("a", { trangThai: "dang" }), ag("b"), ag("c", { trangThai: "loi" }), ag("d", { trangThai: "dung" }), ag("e", { trangThai: "dang" }), ag("f", { trangThai: "constructor" }), null];
  assert.deepEqual(cay.dem(ds), { dang: 2, xong: 1, loi: 1, dung: 1 });
  assert.deepEqual(cay.dem(new Map(ds.filter(Boolean).map((a) => [a.id, a])).values()), { dang: 2, xong: 1, loi: 1, dung: 1 });
  assert.deepEqual(cay.dem(undefined), { dang: 0, xong: 0, loi: 0, dung: 0 });
});

test("loc: Đang chạy / Lỗi / Tất cả (bộ lọc lạ = Tất cả), trả mảng mới", () => {
  const ds = [ag("a", { trangThai: "dang" }), ag("b"), ag("c", { trangThai: "loi" }), ag("d", { trangThai: "dang" })];
  assert.deepEqual(cay.loc(ds, "dang").map((a) => a.id), ["a", "d"]);
  assert.deepEqual(cay.loc(ds, "loi").map((a) => a.id), ["c"]);
  assert.deepEqual(cay.loc(ds, "tat-ca").map((a) => a.id), ["a", "b", "c", "d"]);
  assert.deepEqual(cay.loc(ds, "la").map((a) => a.id), ["a", "b", "c", "d"]);
  assert.notEqual(cay.loc(ds, "tat-ca"), ds);
  assert.deepEqual(cay.loc(new Set(ds), "loi").map((a) => a.id), ["c"]);
});

test("dungCay: con nằm dưới cha; anh em đang chạy trước rồi theo lúc bắt đầu; tin đã lưu (không batDau) theo thứ tự vào", () => {
  const ds = [
    ag("w1", { trangThai: "dang", batDau: 100 }),
    ag("w1/1", { cha: "w1", batDau: 110 }),
    ag("w1/2", { cha: "w1", trangThai: "dang", batDau: 130 }),
    ag("w1/3", { cha: "w1", trangThai: "dang", batDau: 120 }),
    ag("t1", { batDau: 50 }),
    ag("t2", { cha: "t1", trangThai: "loi", batDau: 60 }),
  ];
  assert.deepEqual(hinh(cay.dungCay(ds)), [["w1", ["w1/3", "w1/2", "w1/1"]], ["t1", ["t2"]]]);
  // Đã lưu: không có batDau → giữ thứ tự vào; đang chạy vẫn lên trước.
  const luu = [ag("x"), ag("y", { cha: "x" }), ag("z", { cha: "x" }), ag("q", { trangThai: "dang" })];
  assert.deepEqual(hinh(cay.dungCay(luu)), ["q", ["x", ["y", "z"]]]);
});

test("dungCay: mồ côi (cha lạ), tự làm cha, cha rỗng → gốc; agent không id không làm cha được nhưng vẫn có chỗ", () => {
  const ds = [
    ag("a", { cha: "khong-co" }),
    ag("b", { cha: "b" }),
    { ten: "không id, có cha", trangThai: "xong", cha: "a" },
    ag("c", { cha: "a" }),
    ag("d", { cha: "" }),
    ag("e", { cha: null }),
    { ten: "không id, không cha", trangThai: "xong" },
  ];
  const g = cay.dungCay(ds);
  assert.deepEqual(
    g.map((n) => n.a.id ?? n.a.ten),
    ["a", "b", "d", "e", "không id, không cha"],
  );
  assert.deepEqual(
    g[0].con.map((n) => n.a.id ?? n.a.ten),
    ["không id, có cha", "c"],
  );
  assert.equal(cay.phang(g).tong, ds.length);
});

test("dungCay: vòng lặp bị cắt ở agent vào sớm nhất của vòng; mọi agent đều có mặt đúng một lần", () => {
  // A ↔ B
  assert.deepEqual(hinh(cay.dungCay([ag("A", { cha: "B" }), ag("B", { cha: "A" })])), [["A", ["B"]]]);
  // vòng 3 + một đuôi đi vào vòng: T → C → A → B → C …
  const ds = [ag("B", { cha: "A" }), ag("C", { cha: "B" }), ag("A", { cha: "C" }), ag("T", { cha: "C" })];
  const g = cay.dungCay(ds);
  assert.deepEqual(hinh(g), [["B", [["C", ["A", "T"]]]]]);
  const dem = (ns) => ns.reduce((s, n) => s + 1 + dem(n.con), 0);
  assert.equal(dem(g), 4);
  // vòng không chạm thứ tự đầu
  const g2 = cay.dungCay([ag("x"), ag("p", { cha: "q" }), ag("q", { cha: "p" }), ag("r", { cha: "q" })]);
  assert.deepEqual(hinh(g2), ["x", ["p", [["q", ["r"]]]]]);
});

test("dungCay: 1000 agent (workflow + agent con nhiều tầng + mồ côi + vòng) dưới 5 ms", () => {
  const ds = [];
  ds.push(ag("w1", { trangThai: "dang", batDau: 1 }));
  for (let i = 1; i <= 900; i++) ds.push(ag(`w1/${i}`, { cha: "w1", trangThai: i % 3 ? "dang" : i % 7 ? "xong" : "loi", batDau: 1000 - i }));
  for (let i = 0; i < 60; i++) ds.push(ag(`t${i}`, { cha: i ? `t${i - 1}` : null, batDau: i }));
  for (let i = 0; i < 30; i++) ds.push(ag(`m${i}`, { cha: `khong-co-${i}`, batDau: i }));
  for (let i = 0; i < 9; i++) ds.push(ag(`v${i}`, { cha: `v${(i + 1) % 9}`, batDau: i }));
  assert.equal(ds.length, 1000);
  for (let k = 0; k < 5; k++) cay.dungCay(ds); // làm nóng JIT
  const lan = [];
  for (let k = 0; k < 9; k++) {
    const t0 = performance.now();
    const g = cay.dungCay(ds);
    cay.phang(g, 200);
    lan.push(performance.now() - t0);
  }
  lan.sort((a, b) => a - b);
  assert.ok(lan[4] < 5, `trung vị ${lan[4].toFixed(2)} ms (các lần: ${lan.map((x) => x.toFixed(2)).join(", ")})`);
  const g = cay.dungCay(ds);
  const { tong } = cay.phang(g);
  assert.equal(tong, 1000, "không mất / lặp agent nào");
  assert.equal(g.find((n) => n.a.id === "w1").con.length, 900);
  assert.equal(g.find((n) => n.a.id === "w1").con[0].a.trangThai, "dang", "con đang chạy lên trước");
});

test("phang: đường nối cây (│ ├ └), cắt ở toiDa nhưng vẫn đếm đủ", () => {
  const ds = [ag("R"), ag("A", { cha: "R" }), ag("A1", { cha: "A" }), ag("A2", { cha: "A" }), ag("B", { cha: "R" }), ag("B1", { cha: "B" }), ag("S")];
  const { dong, tong } = cay.phang(cay.dungCay(ds));
  assert.equal(tong, 7);
  assert.deepEqual(
    dong.map((d) => [d.a.id, d.sau, d.ke]),
    [
      ["R", 0, ""],
      ["A", 1, "├"],
      ["A1", 2, "│├"],
      ["A2", 2, "│└"],
      ["B", 1, "└"],
      ["B1", 2, " └"],
      ["S", 0, ""],
    ],
  );
  assert.deepEqual(
    dong.filter((d) => d.coCon).map((d) => d.a.id),
    ["R", "A", "B"],
  );
  const cat = cay.phang(cay.dungCay(ds), 3);
  assert.deepEqual([cat.dong.length, cat.tong], [3, 7]);
});

test("canDongNen: chỉ đóng agent từng ở danh sách nền, nay biến mất mà còn 'đang' — kèm con cháu còn 'đang'", () => {
  const ds = [
    ag("b1", { trangThai: "dang" }), // nền, biến mất → đóng
    ag("b2", { trangThai: "dang" }), // nền, vẫn còn → giữ
    ag("b3"), // nền, biến mất nhưng đã xong → không đụng
    ag("t1", { trangThai: "dang" }), // tiền cảnh (chưa từng ở danh sách nền) → không đụng
    ag("w1", { trangThai: "dang" }), // workflow nền biến mất
    ag("w1/1", { cha: "w1", trangThai: "dang" }), // agent trong workflow → đóng theo
    ag("w1/2", { cha: "w1", trangThai: "loi" }), // đã lỗi → giữ nguyên
    ag("w1/1/x", { cha: "w1/1", trangThai: "dang" }), // cháu → đóng theo
    ag("b4", { cha: "w1", trangThai: "dang" }), // con của w1 nhưng vẫn ở danh sách nền mới → giữ
  ];
  const daThay = new Set(["b1", "b2", "b3", "w1", "b4", "chua-co-agent"]);
  assert.deepEqual(cay.canDongNen(ds, daThay, ["b2", "b4"]).sort(), ["b1", "w1", "w1/1", "w1/1/x"]);
  assert.deepEqual(cay.canDongNen(ds, daThay, ["b1", "b2", "w1", "b4"]), [], "không ai biến mất");
  assert.deepEqual(cay.canDongNen(ds, new Set(), []), [], "chưa từng có danh sách nền: không đóng gì (agent tiền cảnh)");
  assert.deepEqual(cay.canDongNen(new Map(ds.map((a) => [a.id, a])).values(), daThay, []).sort(), ["b1", "b2", "b4", "w1", "w1/1", "w1/1/x"]);
});

test("chonGiuLai: tối đa N agent, ưu tiên mới nhất kèm đủ tổ tiên, giữ thứ tự, chịu được vòng lặp", () => {
  const ds = [ag("w1")];
  for (let i = 1; i <= 1000; i++) ds.push(ag(`w1/${i}`, { cha: "w1" }));
  const giu = cay.chonGiuLai(ds, 300);
  assert.equal(giu.length, 300);
  assert.equal(giu[0].id, "w1", "agent workflow (gốc) vẫn còn");
  assert.equal(giu[1].id, "w1/702");
  assert.equal(giu.at(-1).id, "w1/1000");
  // tổ tiên nhiều tầng
  const sau = [ag("a"), ag("x1"), ag("x2"), ag("b", { cha: "a" }), ag("c", { cha: "b" }), ag("d", { cha: "c" })];
  assert.deepEqual(cay.chonGiuLai(sau, 4).map((a) => a.id), ["a", "b", "c", "d"]);
  // d cần cả chuỗi a → b → c (4 agent) không vừa 3: bỏ d, giữ chuỗi a → b → c trọn vẹn thay vì một d mồ côi
  assert.deepEqual(cay.chonGiuLai(sau, 3).map((a) => a.id), ["a", "b", "c"]);
  assert.deepEqual(cay.chonGiuLai(sau, 5).map((a) => a.id), ["a", "x2", "b", "c", "d"]);
  // vòng lặp
  const vong = [ag("p", { cha: "q" }), ag("q", { cha: "p" }), ag("r", { cha: "q" })];
  assert.deepEqual(cay.chonGiuLai(vong, 2).map((a) => a.id), ["p", "q"]);
  assert.equal(cay.chonGiuLai(sau, 10).length, sau.length);
  assert.notEqual(cay.chonGiuLai(sau, 10), sau);
});

test("Chữ số liệu: giây, token, dòng số; thiếu số liệu thì '—', không đoán", () => {
  assert.equal(cay.dinhDangGiay(0), "0s");
  assert.equal(cay.dinhDangGiay(12.4), "12s");
  assert.equal(cay.dinhDangGiay(65), "1p 05s");
  assert.equal(cay.dinhDangGiay(3725), "1g 02p");
  assert.equal(cay.dinhDangToken(850), "850");
  assert.equal(cay.dinhDangToken(1500), "1,5k");
  assert.equal(cay.dinhDangToken(2000), "2k");
  assert.equal(cay.dinhDangToken(34000), "34k");
  assert.equal(cay.dinhDangToken(999999), "1M");
  assert.equal(cay.dinhDangToken(1250000), "1,3M");
  assert.equal(cay.dinhDangToken(undefined), "");
  const bayGio = 100000;
  // Claude: đủ số liệu, đang chạy → đồng hồ giao diện (không nhỏ hơn thời gian CLI báo) + công cụ đang dùng
  assert.equal(cay.dongSo({ trangThai: "dang", batDau: bayGio - 12000, thoiGianMs: 9000, congCu: 8, tokens: 34000, congCuCuoi: "Read" }, bayGio), "12s · 8 công cụ · 34k token · đang: Read");
  assert.equal(cay.giayCua({ trangThai: "dang", batDau: bayGio - 2000, thoiGianMs: 30000 }, bayGio), 30, "agent bắt đầu trước khi app thấy");
  // CLI báo 30 s lúc mocThoiGian; 5 s sau (chưa có báo mới) đồng hồ vẫn trôi: 35 s
  assert.equal(cay.giayCua({ trangThai: "dang", batDau: bayGio - 6000, thoiGianMs: 30000, mocThoiGian: bayGio - 5000 }, bayGio), 35);
  // đã xong: thời gian CLI báo
  assert.equal(cay.dongSo({ trangThai: "xong", batDau: 0, ketThuc: 50000, thoiGianMs: 4000, congCu: 0, tokens: 1500 }, bayGio), "4s · 0 công cụ · 1,5k token");
  // Codex / Gemini CLI: không có số công cụ / token
  assert.equal(cay.dongSo({ trangThai: "dang", batDau: bayGio - 3000 }, bayGio), "3s · —");
  assert.equal(cay.dongSo({ trangThai: "xong", batDau: bayGio - 9000, ketThuc: bayGio - 4000 }, bayGio), "5s · —");
  // tin đã lưu
  assert.equal(cay.dongSo({ trangThai: "xong", giay: 75, tokens: 2000 }), "1p 15s · 2k token");
  assert.equal(cay.dongSo({ trangThai: "dung" }), "—");
});
