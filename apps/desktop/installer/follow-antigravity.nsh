!define AGPET_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define AGPET_RUN_NAME "AntigravityDesktopPetWatcher"
!define AGPET_WATCHER "$INSTDIR\resources\AntigravityPetWatcher.exe"

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${AGPET_RUN_KEY}" "${AGPET_RUN_NAME}" '"${AGPET_WATCHER}" "${APP_EXECUTABLE_FILENAME}"'
  ${StdUtils.ExecShellAsUser} $0 "${AGPET_WATCHER}" "open" '"${APP_EXECUTABLE_FILENAME}"'
!macroend

!macro customUnInstall
  DeleteRegValue SHELL_CONTEXT "${AGPET_RUN_KEY}" "${AGPET_RUN_NAME}"
  IfFileExists "${AGPET_WATCHER}" 0 +2
  ExecWait '"${AGPET_WATCHER}" --stop'
!macroend
