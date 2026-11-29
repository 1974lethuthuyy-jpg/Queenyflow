@echo off
rem Cai QuanLyKho len may Windows cua Minh Phat.
rem Cach dung: install-windows.bat [thu muc cai]   (mac dinh C:\QuanLyKho)
setlocal
set TARGET=%1
if "%TARGET%"=="" set TARGET=C:\QuanLyKho
echo Cai dat vao %TARGET% ...
mkdir %TARGET% 2>nul
copy /Y "%~dp0..\quanlykho.py" %TARGET%\ >nul
xcopy /E /I /Y "%~dp0..\data" %TARGET%\data >nul
where python >nul 2>nul || (echo Can cai Python 3.10 tro len truoc & exit /b 1)
echo @python %TARGET%\quanlykho.py %%* > %TARGET%\qlk.bat
echo Xong. Them %TARGET% vao PATH roi go "qlk ton" de xem ton kho.
endlocal
