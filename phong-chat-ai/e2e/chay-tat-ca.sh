#!/bin/bash
# Chạy lần lượt mọi bộ kiểm thử E2E (e2e/kiem-*.js) bằng Electron thật trong xvfb, in tóm tắt; thoát 1 nếu có bộ hỏng.
# Dùng (trong phong-chat-ai):  e2e/chay-tat-ca.sh [tên bộ…]     — cần xvfb-run, ffmpeg, playwright (NODE_PATH).
cd "$(dirname "$0")/.." || exit 2
export NODE_PATH="${NODE_PATH:-/opt/node-tools/node_modules}"
RA="${TMPDIR:-/tmp}/ucn-e2e-ket-qua"
mkdir -p "$RA"
DS=("$@")
[ ${#DS[@]} -eq 0 ] && DS=(e2e/kiem-*.js)
hong=0
for f in "${DS[@]}"; do
  [ -f "$f" ] || f="e2e/kiem-$f.js"
  ten=$(basename "$f" .js)
  t0=$(date +%s)
  timeout 1500 xvfb-run -a node "$f" > "$RA/$ten.out" 2>&1
  ma=$?
  [ $ma -ne 0 ] && hong=1
  echo "$ten exit=$ma $(( $(date +%s) - t0 ))s :: $(grep -E 'TẤT CẢ ĐẠT|HỎNG|KẾT QUẢ|^(PASS|FAIL) [0-9]+\/[0-9]+' "$RA/$ten.out" | tail -1 | cut -c1-160)"
done
echo "Chi tiết: $RA"
exit $hong
