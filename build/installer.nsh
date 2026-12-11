!macro customInstall
  ; Point Desktop & Start Menu shortcuts directly to FanDuck AI.exe with the unpacked multi-size icon.ico
  IfFileExists "$INSTDIR\resources\app.asar.unpacked\build\icon.ico" 0 +6
    Delete "$DESKTOP\FanDuck AI.lnk"
    CreateShortCut "$DESKTOP\FanDuck AI.lnk" "$INSTDIR\FanDuck AI.exe" "" "$INSTDIR\resources\app.asar.unpacked\build\icon.ico" 0
    IfFileExists "$SMPROGRAMS\FanDuck AI.lnk" 0 +3
      Delete "$SMPROGRAMS\FanDuck AI.lnk"
      CreateShortCut "$SMPROGRAMS\FanDuck AI.lnk" "$INSTDIR\FanDuck AI.exe" "" "$INSTDIR\resources\app.asar.unpacked\build\icon.ico" 0

  ; Immediately flush Windows 10/11 Explorer shortcut icon cache so previously cached Electron icons update on the spot
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ExecWait '"$SYSDIR\ie4uinit.exe" -ClearIconCache'
  ExecWait '"$SYSDIR\ie4uinit.exe" -show'
!macroend
