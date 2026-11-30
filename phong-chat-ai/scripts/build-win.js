// Đóng gói bộ cài Windows "Xom-Tro-AI-Setup-<phiên bản>.exe" (NSIS, cài một chạm) — chạy được trên Linux/macOS mà
// không cần Wine.
//
// Bộ cài NSIS của electron-builder cần một bản gỡ cài đặt dựng sẵn. Ngoài Windows, electron-builder lấy bản này bằng
// cách CHẠY một bộ cài trung gian qua Wine; riêng trên macOS mới nó đọc thẳng bản gỡ cài đặt ra khỏi file đó bằng
// UninstallerReader (thuần JavaScript, không chạy file nào). Script này bật luôn cách đọc thẳng đó cho mọi nền tảng.
// isMacOsCatalina chỉ được dùng ở đúng chỗ này (targets/nsis/NsisTarget.js), nên ghi đè không ảnh hưởng gì khác.
//
// Cách chạy (trong thư mục phong-chat-ai):  npm run build:win   →  dist/Xom-Tro-AI-Setup-<phiên bản>.exe
"use strict";

if (process.platform !== "win32") {
  require("app-builder-lib/out/util/macosVersion").isMacOsCatalina = () => true;
}

const { build, Platform, Arch } = require("electron-builder");

build({ targets: Platform.WINDOWS.createTarget("nsis", Arch.x64), publish: "never" })
  .then((files) => {
    for (const f of files) console.log(`Đã tạo: ${f}`);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
