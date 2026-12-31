; Al-Rahma NSIS installer hooks. Everything the app needs is set up by the installer:
; stop/remove an old service, trust the internal root, open firewall ports, prepare the shared
; ProgramData folder, then write the WinSW service XML and install/start the service.

!macro NSIS_HOOK_PREINSTALL
  nsExec::ExecToLog '"$INSTDIR\AlRahmaService.exe" stop "$INSTDIR\AlRahmaService.xml"'
  nsExec::ExecToLog '"$INSTDIR\AlRahmaService.exe" uninstall "$INSTDIR\AlRahmaService.xml"'
  nsExec::ExecToLog 'sc.exe stop AlRahmaHospital'
  nsExec::ExecToLog 'sc.exe delete AlRahmaHospital'
  ; Previous broken build put data under Program Files\$COMMONAPPDATA; migrate it safely first.
  nsExec::ExecToLog 'robocopy "$INSTDIR\$$COMMONAPPDATA\AlRahmaHospital" "$%PROGRAMDATA%\AlRahmaHospital" /E /MOVE /NFL /NDL /NJH /NJS /NP'
  RMDir /r "$INSTDIR\$$COMMONAPPDATA"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Shared runtime folder: ProgramData\AlRahmaHospital (writable by users and the SYSTEM service).
  CreateDirectory "$%PROGRAMDATA%\AlRahmaHospital"
  CreateDirectory "$%PROGRAMDATA%\AlRahmaHospital\data"
  CreateDirectory "$%PROGRAMDATA%\AlRahmaHospital\data\logs"
  CreateDirectory "$%PROGRAMDATA%\AlRahmaHospital\Backups"
  nsExec::ExecToLog 'icacls "$%PROGRAMDATA%\AlRahmaHospital" /grant *S-1-5-32-545:(OI)(CI)M /T /Q'

  ; Trust the internal signing root and TLS certificate issuer.
  nsExec::ExecToLog 'certutil -addstore -f Root "$INSTDIR\trust\AlRahmaRoot.cer"'
  nsExec::ExecToLog 'certutil -addstore -f TrustedPublisher "$INSTDIR\trust\AlRahmaRoot.cer"'

  ; LAN firewall rules for all network profiles (Windows often marks home Wi-Fi as Public).
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTPS"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTPS Alt"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTP"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTP Alt"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital mDNS"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="AlRahma Hospital HTTPS" dir=in action=allow protocol=TCP localport=443 profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="AlRahma Hospital HTTPS Alt" dir=in action=allow protocol=TCP localport=8443-8462 profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="AlRahma Hospital HTTP" dir=in action=allow protocol=TCP localport=80 profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="AlRahma Hospital HTTP Alt" dir=in action=allow protocol=TCP localport=8080-8099 profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="AlRahma Hospital mDNS" dir=in action=allow protocol=UDP localport=5353 profile=any'

  ; Windows service (WinSW) so the server starts at boot without a signed-in user.
  FileOpen $0 "$INSTDIR\AlRahmaService.xml" w
  FileWrite $0 "<service>$\r$\n"
  FileWrite $0 "  <id>AlRahmaHospital</id>$\r$\n"
  FileWrite $0 "  <name>AlRahma Hospital Server</name>$\r$\n"
  FileWrite $0 "  <description>Al-Rahma Hospital treasury and accounting server (alrahma.local).</description>$\r$\n"
  FileWrite $0 "  <executable>$INSTDIR\node.exe</executable>$\r$\n"
  FileWrite $0 "  <arguments>$\"$INSTDIR\server\tls-entry.mjs$\"</arguments>$\r$\n"
  FileWrite $0 "  <workingdirectory>$INSTDIR</workingdirectory>$\r$\n"
  FileWrite $0 "  <env name=$\"NODE_ENV$\" value=$\"production$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_APP$\" value=$\"1$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_SERVICE$\" value=$\"1$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"PORT$\" value=$\"443$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"HOST$\" value=$\"0.0.0.0$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_HOST$\" value=$\"alrahma.local$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_MDNS$\" value=$\"1$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_DATA_DIR$\" value=$\"$%PROGRAMDATA%\AlRahmaHospital\data$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_BACKUP_DIR$\" value=$\"$%PUBLIC%\Documents\AlRahmaHospitalBackups\$%COMPUTERNAME%$\"/>$\r$\n"
  FileWrite $0 "  <env name=$\"ALRAHMA_VERSION$\" value=$\"${VERSION}$\"/>$\r$\n"
  FileWrite $0 "  <logpath>$%PROGRAMDATA%\AlRahmaHospital\data\logs</logpath>$\r$\n"
  FileWrite $0 "  <log mode=$\"roll-by-size$\"/>$\r$\n"
  FileWrite $0 "  <onfailure action=$\"restart$\" delay=$\"10 sec$\"/>$\r$\n"
  FileWrite $0 "  <startmode>Automatic</startmode>$\r$\n"
  FileWrite $0 "  <delayedAutoStart>true</delayedAutoStart>$\r$\n"
  FileWrite $0 "  <stoptimeout>20 sec</stoptimeout>$\r$\n"
  FileWrite $0 "</service>$\r$\n"
  FileClose $0
  nsExec::ExecToLog '"$INSTDIR\AlRahmaService.exe" install "$INSTDIR\AlRahmaService.xml"'
  nsExec::ExecToLog '"$INSTDIR\AlRahmaService.exe" start "$INSTDIR\AlRahmaService.xml"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::ExecToLog '"$INSTDIR\AlRahmaService.exe" stop "$INSTDIR\AlRahmaService.xml"'
  nsExec::ExecToLog '"$INSTDIR\AlRahmaService.exe" uninstall "$INSTDIR\AlRahmaService.xml"'
  nsExec::ExecToLog 'sc.exe delete AlRahmaHospital'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTPS"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTPS Alt"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTP"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital HTTP Alt"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="AlRahma Hospital mDNS"'
  Delete "$INSTDIR\AlRahmaService.xml"
!macroend
