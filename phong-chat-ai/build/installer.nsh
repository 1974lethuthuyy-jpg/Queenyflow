; Bổ sung cho bộ cài / gỡ cài đặt NSIS (electron-builder tự nạp file build/installer.nsh).
;
; Gỡ app thật (không phải bộ cài bản mới gỡ bản cũ khi cập nhật): xóa mục "Mở cùng Windows" mà app ghi vào khóa Run
; của người dùng qua app.setLoginItemSettings — tên giá trị là AppUserModelId của app (= build.appId = ${APP_ID}),
; kèm trạng thái bật/tắt mà Task Manager lưu ở StartupApproved\Run. Không xóa thì Windows còn cố chạy một file .exe
; đã bị gỡ mỗi lần đăng nhập. Lúc cập nhật thì giữ nguyên (bản mới tự đồng bộ lại khi mở).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
  ${endIf}
!macroend

; 2.5: app đổi tên "Xom Tro AI.exe" → "Ultraconnector.exe". Bộ cài chỉ tự đóng app theo tên MỚI, nên bản cũ đang chạy (kể
; cả chạy ngầm ở khay) phải được đóng ở đây, không thì file bị khóa khi gỡ bản cũ. taskkill không /F gửi WM_CLOSE: app
; tự thoát gọn (WM_CLOSE từ chương trình khác = thoát thật, xem main.js); còn sót thì buộc dừng.
!macro customInit
  nsExec::Exec 'taskkill /IM "Xom Tro AI.exe"'
  Pop $0
  Sleep 1500
  nsExec::Exec 'taskkill /F /T /IM "Xom Tro AI.exe"'
  Pop $0
!macroend
