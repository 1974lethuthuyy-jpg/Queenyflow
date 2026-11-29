// Tạo lại hai file mẫu từ mã nguồn trong thư mục này (chạy tay, không chạy khi app chạy):
//   cong-ty-nho.kichban.zip  ← nén nguyên thư mục goi-cong-ty-nho/ (kich-ban.json, tep/, may-van-phong/, nhan-vat/)
//   chay-nhanh-mau.bat       ← taoBat(): mở ba-ai-nuoi-server.kichban.json bằng app và bấm chạy luôn
// Cách chạy:  node mau-kich-ban/tao-zip-mau.js   (trong thư mục phong-chat-ai)
// Chỉ đọc/ghi file trong thư mục mau-kich-ban/; không chạy file nào trong gói.
const fs = require("node:fs");
const path = require("node:path");
const { zipSync } = require("fflate");
const { docGoi, taoBat, phanTichBat } = require("../mo-phong/goi");

const THU_MUC = __dirname;
const NGUON_GOI = path.join(THU_MUC, "goi-cong-ty-nho");
const FILE_ZIP = path.join(THU_MUC, "cong-ty-nho.kichban.zip");
const FILE_BAT = path.join(THU_MUC, "chay-nhanh-mau.bat");
const KICH_BAN_BAT = "ba-ai-nuoi-server.kichban.json";
const MTIME = new Date("2026-11-29T00:00:00Z"); // cố định để tạo lại ra đúng cùng một file

// Mọi file trong thư mục (đường dẫn tương đối, dấu /), sắp xếp để zip luôn giống nhau.
function dsTep(goc, con = "") {
  const ra = [];
  for (const muc of fs.readdirSync(path.join(goc, con), { withFileTypes: true })) {
    const p = con ? `${con}/${muc.name}` : muc.name;
    if (muc.isDirectory()) ra.push(...dsTep(goc, p));
    else if (muc.isFile()) ra.push(p);
  }
  return ra.sort();
}

function taoZip() {
  const tep = dsTep(NGUON_GOI);
  const vao = {};
  for (const p of ["kich-ban.json", ...tep.filter((x) => x !== "kich-ban.json")]) {
    vao[p] = new Uint8Array(fs.readFileSync(path.join(NGUON_GOI, ...p.split("/"))));
  }
  const zip = Buffer.from(zipSync(vao, { level: 9, mtime: MTIME }));
  fs.writeFileSync(FILE_ZIP, zip);
  const kq = docGoi(zip, path.basename(FILE_ZIP));
  console.log(`${path.basename(FILE_ZIP)}: ${tep.length} file, ${zip.length} byte, ok=${kq.ok}, soTep=${kq.soTep}`);
  for (const l of kq.loi) console.log(`  LỖI: ${l}`);
  for (const c of kq.canhBao) console.log(`  cảnh báo: ${c}`);
  return kq.ok;
}

function taoFileBat() {
  const kichBan = JSON.parse(fs.readFileSync(path.join(THU_MUC, KICH_BAN_BAT), "utf8"));
  const bat = taoBat({ duongDanKichBan: KICH_BAN_BAT, ten: kichBan.ten, tuyChon: { chay: true } });
  fs.writeFileSync(FILE_BAT, bat, "utf8"); // UTF-8 không BOM: cmd đọc sai dòng đầu nếu có BOM
  const doc = phanTichBat(bat, { thuMucBat: THU_MUC });
  const ok = doc.ok && fs.existsSync(doc.duongDanKichBan);
  console.log(`${path.basename(FILE_BAT)}: ok=${ok} → ${path.relative(THU_MUC, doc.duongDanKichBan || "")} ${JSON.stringify(doc.tuyChon)}`);
  return ok;
}

const ok = [taoZip(), taoFileBat()].every(Boolean);
process.exitCode = ok ? 0 : 1;
