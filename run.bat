@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 提示词生成器 webui

if "%PORT%"=="" set "PORT=8801"
set "URL=http://127.0.0.1:%PORT%/dist/index.html"

rem 解释器：py -3 优先。PATH 里的 python 在部分机器上是应用商店的转发器，
rem 会直接弹商店而不是跑脚本。
set "PY="
where py >nul 2>nul && set "PY=py -3"
if defined PY goto have_py
where python >nul 2>nul && set "PY=python"
if not defined PY goto no_python

:have_py
%PY% -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if errorlevel 1 goto no_python

rem 双击就是重启：先结束本项目在这个端口上的实例。
rem 认实例靠 tools\serve.py 自己写的 .server-<port>.pid，不按端口乱杀。
%PY% tools\serve.py --stop --port %PORT%
if errorlevel 2 goto restart_failed
if errorlevel 1 goto port_taken

%PY% tools\serve.py --port %PORT%
if not errorlevel 1 exit /b 0

rem 退出码非 0：是被后来双击的实例杀掉了，还是真起不来？看端口上有没有活实例。
%PY% tools\serve.py --status --wait 4 --port %PORT%
if not errorlevel 1 goto superseded
goto start_failed

:superseded
echo 这个实例已被新的 run.bat 接管，窗口可以关了。
exit /b 0

:port_taken
echo.
echo [x] 端口 %PORT% 被别的程序占着，没有动它。
echo     换个端口：set PORT=8802 后重开 run.bat
goto fail

:restart_failed
echo.
echo [x] 旧实例没结束，端口还占着。看上面那行提示，必要时手动结束那个进程再试。
goto fail

:start_failed
echo.
echo [x] 服务已退出。若是你自己停的，忽略这行；否则看上面的报错。
goto fail

:no_python
echo [x] 需要 Python 3.8 或更高版本，装好后重开这个窗口。
echo     当前 py：
py --version 2>nul
echo     当前 python：
python --version 2>nul
goto fail

:fail
echo.
pause
exit /b 1
