@echo off
rem Double-click: installs the Windows service with administrator rights.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File ""{0}install-service.ps1""' -f '%~dp0')"
if errorlevel 1 pause
