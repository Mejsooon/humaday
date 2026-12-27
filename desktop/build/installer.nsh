; The name of the value stays from before the change of the name, so that a start turned off in the system settings, which
; Windows remembers under it, stays off
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define RUN_VALUE "pl.rhytm.desktop"

!macro customInstall
  ; 0.5.1 and older started Rhytm.exe, which is gone. The program repairs the link itself, but only when it is started
  ReadRegStr $0 HKCU "${RUN_KEY}" "${RUN_VALUE}"
  ${if} $0 != ""
    WriteRegStr HKCU "${RUN_KEY}" "${RUN_VALUE}" '"$appExe" --hidden'
  ${endIf}
  ReadRegStr $0 HKCU "Software\Classes\rhytm\shell\open\command" ""
  ${if} $0 != ""
    WriteRegStr HKCU "Software\Classes\rhytm\shell\open\command" "" '"$appExe" "%1"'
  ${endIf}
!macroend

!macro customUnInstall
  ; An update keeps rhytm://, because a sign-in in the browser may be about to come back, and "Start z systemem", because
  ; it is the person's choice
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\rhytm"
    DeleteRegKey HKCU "Software\Classes\humaday"
    DeleteRegValue HKCU "${RUN_KEY}" "${RUN_VALUE}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${RUN_VALUE}"
  ${endIf}
!macroend
