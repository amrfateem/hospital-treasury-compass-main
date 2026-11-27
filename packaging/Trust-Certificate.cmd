@echo off
rem Double-click: trusts the hospital certificate so browsers show no warning.
rem The desktop app itself does not need it (it ignores the internal certificate).
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File ""{0}Trust-AlRahma.ps1""' -f '%~dp0')"
if errorlevel 1 pause
