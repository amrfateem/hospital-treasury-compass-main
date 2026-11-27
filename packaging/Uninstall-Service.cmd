@echo off
rem Double-click: removes the Windows service (data and backups are kept).
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File ""{0}uninstall-service.ps1""' -f '%~dp0')"
if errorlevel 1 pause
