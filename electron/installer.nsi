; SPDX-License-Identifier: MIT
; Copyright (c) 2026 N2UGS and The sm00Z Authors
; sm00Z CPS (a fork of the N2UGS CPS editor): a per-user installer, no administrator rights needed
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!ifndef VER
!define VER "0.0.0"
!endif
!ifndef VER4
!define VER4 "0.0.0.0"
!endif
!ifndef APP
!define APP "sm00Z CPS - Scanner Version"
!endif
!define EXE "${APP}.exe"
; The program's ID for Windows (package.json appId). It never changes after the launch; another version has its own
!ifndef ID
!define ID "org.sm00z.scanner"
!endif
; the program's files, the list of them (uninstall-list.mjs), and where the installer goes. sm00z/qa/installer.py gives its own
!ifndef FILES
!define FILES "dist\win-unpacked"
!define LIST "dist\uninstall-list.nsh"
!define OUT "dist\sm00Z-CPS-Scanner-Setup-${VER}.exe"
!endif
; up to v2.1 build 7 the program was called "sm00Z CPS" and had this key
!define OLDKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\sm00ZCPS"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ID}"
Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
RequestExecutionLevel user
!define MUI_ICON "dist\.icon-ico\icon.ico"
!define MUI_UNICON "dist\.icon-ico\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
VIProductVersion "${VER4}"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} installer"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "(c) 2026 The sm00Z Authors and the authors in NOTICE. GPL-3.0-or-later"

Section "Install"
  ReadRegStr $0 HKCU "${OLDKEY}" "UninstallString"
  StrCmp $0 "" noold
  ReadRegStr $1 HKCU "Software\sm00Z CPS" "InstallDir"
  ; that one's uninstaller removes its whole folder, so the question names it
  MessageBox MB_YESNO|MB_ICONQUESTION "An older sm00Z CPS is installed. Remove it now?$\r$\n$\r$\nThis deletes its whole folder. If you keep files of your own in there, choose No and move them first:$\r$\n$1$\r$\n$\r$\nIts settings and your backups are elsewhere and stay." /SD IDNO IDNO noold
  ExecWait $0
  noold:
  ; an earlier version of this program: its uninstaller goes first, so no file of it is left over. Only one that
  ; removes just its own files (v2.1 build 9 and later) has this value
  ReadRegDWORD $0 HKCU "${UNKEY}" "OwnFilesOnly"
  ReadRegStr $1 HKCU "Software\${APP}" "InstallDir"
  StrCmp $0 "1" 0 noearlier
  StrCmp $1 "" noearlier
  IfFileExists "$1\Uninstall.exe" 0 noearlier
  ExecWait '"$1\Uninstall.exe" /S _?=$1'
  Delete "$1\Uninstall.exe"
  RMDir "$1"
  noearlier:
  SetOutPath "$INSTDIR"
  File /r "${FILES}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "sm00Z"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "OwnFilesOnly" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortCut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"
SectionEnd

Section "Uninstall"
  ; only what the installer put there: never RMDir /r, the folder may hold files of the user's
  !include "${LIST}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${APP}\${APP}.lnk"
  RMDir "$SMPROGRAMS\${APP}"
  Delete "$DESKTOP\${APP}.lnk"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "Software\${APP}"
SectionEnd
