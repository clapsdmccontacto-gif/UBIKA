; Instalador de %%PRODUCT%% (generado por construir.js)
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define PRODUCT "%%PRODUCT%%"
!define REGKEY "%%REGKEY%%"
!define VERSION "%%VERSION%%"
!define DOCDIR "$DOCUMENTS\%%PRODUCT%%%%SUBDIR%%"

Name "${PRODUCT}"
Caption "Instalar ${PRODUCT}"
BrandingText "UBIKA · Cada producto en su lugar"
OutFile "%%OUTFILE%%"
InstallDir "$LOCALAPPDATA\Programs\${PRODUCT}"
InstallDirRegKey HKCU "Software\${REGKEY}" "InstallDir"
RequestExecutionLevel user
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1034 "ProductName" "${PRODUCT}"
VIAddVersionKey /LANG=1034 "CompanyName" "UBIKA"
VIAddVersionKey /LANG=1034 "FileDescription" "Instalador de ${PRODUCT}"
VIAddVersionKey /LANG=1034 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1034 "LegalCopyright" "© 2026 UBIKA"

!include "MUI2.nsh"
!define MUI_ICON "%%BUILD%%/ubika.ico"
!define MUI_UNICON "%%BUILD%%/ubika.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "%%BUILD%%/welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "%%BUILD%%/welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "%%BUILD%%/header.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Instalar ${PRODUCT}"
!define MUI_WELCOMEPAGE_TEXT "Este asistente instalará ${PRODUCT} ${VERSION} en este computador.$\r$\n$\r$\n%%PLANTEXT%%$\r$\n$\r$\nAl abrir UBIKA por primera vez se pedirá la clave de licencia.$\r$\n$\r$\nTodo lo que registre se guardará también en Documentos\${PRODUCT}, ordenado en carpetas."
!define MUI_FINISHPAGE_RUN "$INSTDIR\UBIKA.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${PRODUCT}"
!define MUI_FINISHPAGE_SHOWREADME "${DOCDIR}"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Ver la carpeta de documentos"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "%%BUILD%%/licencia-de-uso.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Section "${PRODUCT}" SecMain
  SectionIn RO
  nsExec::Exec 'taskkill /F /IM UBIKA.exe /FI "WINDOWTITLE eq ${PRODUCT}*"'
  SetOutPath "$INSTDIR"
  File /r "%%SRC%%/*.*"

  ; Carpetas donde UBIKA guarda una copia de todo lo que se registra
  CreateDirectory "${DOCDIR}"
%%FOLDERS%%

  CreateDirectory "$SMPROGRAMS\${PRODUCT}"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\${PRODUCT}.lnk" "$INSTDIR\UBIKA.exe" "" "$INSTDIR\UBIKA.exe" 0
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\Documentos de ${PRODUCT}.lnk" "$DOCUMENTS\${PRODUCT}"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\Desinstalar ${PRODUCT}.lnk" "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\${PRODUCT}.lnk" "$INSTDIR\UBIKA.exe" "" "$INSTDIR\UBIKA.exe" 0

  WriteRegStr HKCU "Software\${REGKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "Publisher" "UBIKA"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "DisplayIcon" "$INSTDIR\UBIKA.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}" "NoRepair" 1
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM UBIKA.exe /FI "WINDOWTITLE eq ${PRODUCT}*"'
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\${PRODUCT}.lnk"
  RMDir /r "$SMPROGRAMS\${PRODUCT}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${REGKEY}"
  DeleteRegKey HKCU "Software\${REGKEY}"
  MessageBox MB_OK|MB_ICONINFORMATION "Se desinstaló ${PRODUCT}.$\r$\n$\r$\nSus documentos, respaldos y la licencia se mantienen en este computador (Documentos\${PRODUCT}). Si vuelve a instalar, todo sigue donde estaba."
SectionEnd
