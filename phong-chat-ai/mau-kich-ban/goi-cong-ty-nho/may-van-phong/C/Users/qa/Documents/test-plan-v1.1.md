# Test plan QuanLyKho 1.1

1. Cài vào thư mục có dấu cách: `install-windows.bat "C:\Program Files\QuanLyKho"` → cài đúng thư mục, `qlk ton` chạy được (cần quyền admin: nếu không có, thử `"%USERPROFILE%\Ung dung\QuanLyKho"`).
2. `qlk xuat NS500 999` khi tồn 120 → phải báo lỗi tiếng Việt, mã thoát 1, tồn giữ nguyên 120.
3. `qlk bao-cao "%USERPROFILE%\Desktop\ton-kho.csv"` → mở bằng Excel, chữ tiếng Việt hiển thị đúng, có dòng tổng.
4. Nhờ SAO-DEV chạy lại test tự động trên máy build: `~/.venv/bin/pytest -q` → tất cả đạt.
5. Ghi kết quả vào `Documents\ket-qua-test-v1.1.md` và báo trên #saomai trước khi PM báo khách.
