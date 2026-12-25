; Installationsprogramm für "Meine KI" (wird mit installer/bauen.sh gebaut)
; Installiert ohne Administrator-Rechte nach %LOCALAPPDATA%\MeineKI.
; Bei einem Update bleiben Gelerntes, Modelle und Lernmaterial erhalten.

Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "1.0"
!endif

Name "Meine KI"
OutFile "MeineKI-Setup.exe"
InstallDir "$LOCALAPPDATA\MeineKI"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show
BrandingText "Meine KI ${VERSION}"

!define MUI_ICON "bau\app\web\symbol.ico"
!define MUI_UNICON "bau\app\web\symbol.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Meine KI installieren"
!define MUI_WELCOMEPAGE_TEXT "Deine eigene KI, die nur auf deinem PC läuft.$\r$\n$\r$\nDie Installation lädt einmal PyTorch herunter (die Rechen-Bibliothek, etwa 2-3 GB mit Grafikkarte). Danach braucht die KI kein Internet mehr.$\r$\n$\r$\nWenn Meine KI schon installiert ist, bleibt alles Gelernte erhalten.$\r$\n$\r$\nKlicke auf „Weiter“."
!define MUI_FINISHPAGE_TITLE "Fertig!"
!define MUI_FINISHPAGE_TEXT "Meine KI ist installiert. Du findest sie auf dem Desktop und im Startmenü."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION JetztStarten
!define MUI_FINISHPAGE_RUN_TEXT "Meine KI jetzt starten"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"

Function JetztStarten
  SetOutPath "$INSTDIR\app"
  Exec '"$INSTDIR\python\pythonw.exe" "$INSTDIR\app\desktop.py"'
FunctionEnd

!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MeineKI"

!macro BeendeLaufende WAS
  ; Läuft Meine KI noch (Fenster offen oder sie lernt gerade)? Dann sind ihre Dateien gesperrt.
  ; PowerShell gibt die Anzahl als Exit-Code zurück (sicherer als Text zu vergleichen).
  nsExec::Exec `powershell -NoProfile -NonInteractive -Command "exit @(Get-Process | Where-Object { $$_.Path -like '$INSTDIR\python\*' }).Count"`
  Pop $0
  ${If} $0 != "error"
  ${AndIf} $0 != "timeout"
  ${AndIf} $0 > 0
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Meine KI ist noch offen oder lernt gerade.$\r$\n$\r$\nZum ${WAS} wird sie beendet. Beim Lernen geht höchstens der letzte Abschnitt verloren, beim nächsten „Jetzt lernen“ macht sie weiter." /SD IDOK IDOK +2
    Abort
    nsExec::Exec `powershell -NoProfile -NonInteractive -Command "Get-Process | Where-Object { $$_.Path -like '$INSTDIR\python\*' } | Stop-Process -Force"`
    Sleep 1500
  ${EndIf}
!macroend

Section "Meine KI"
  !insertmacro BeendeLaufende "Aktualisieren"

  DetailPrint "Kopiere Python ..."
  SetOutPath "$INSTDIR\python"
  File /r "bau\python\*.*"

  DetailPrint "Kopiere die App ..."
  ; Nur Programmdateien überschreiben. Gelerntes (arbeit, modelle, daten, gespraeche/gemerkt) bleibt.
  SetOutPath "$INSTDIR\app"
  File /r "bau\app\*.*"

  DetailPrint "Richte PyTorch ein (passend zu deiner Grafikkarte) ..."
  System::Call 'Kernel32::SetEnvironmentVariable(t "PYTHONIOENCODING", t "mbcs:replace")'
  System::Call 'Kernel32::SetEnvironmentVariable(t "PYTHONNOUSERSITE", t "1")'
  nsExec::ExecToLog '"$INSTDIR\python\python.exe" -u "$INSTDIR\app\installer\einrichten_hilfe.py"'
  Pop $0
  ${If} $0 != "0"
    MessageBox MB_ICONEXCLAMATION|MB_OK "PyTorch konnte nicht installiert werden.$\r$\n$\r$\nPrüfe die Internetverbindung und starte die Installation noch einmal. Schick sonst ein Foto der Meldungen an Claude." /SD IDOK
    Abort
  ${EndIf}

  DetailPrint "Lege Verknüpfungen an ..."
  SetOutPath "$INSTDIR\app"
  CreateShortcut "$DESKTOP\Meine KI.lnk" "$INSTDIR\python\pythonw.exe" '"$INSTDIR\app\desktop.py"' "$INSTDIR\app\web\symbol.ico" 0
  CreateDirectory "$SMPROGRAMS\Meine KI"
  CreateShortcut "$SMPROGRAMS\Meine KI\Meine KI.lnk" "$INSTDIR\python\pythonw.exe" '"$INSTDIR\app\desktop.py"' "$INSTDIR\app\web\symbol.ico" 0
  CreateShortcut "$SMPROGRAMS\Meine KI\Meine KI im Browser.lnk" "$INSTDIR\python\pythonw.exe" '"$INSTDIR\app\app.py"' "$INSTDIR\app\web\symbol.ico" 0
  CreateShortcut "$SMPROGRAMS\Meine KI\Meine KI entfernen.lnk" "$INSTDIR\Deinstallieren.exe"

  WriteUninstaller "$INSTDIR\Deinstallieren.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "Meine KI"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Meine KI"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\app\web\symbol.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Deinstallieren.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  !insertmacro BeendeLaufende "Entfernen"
  Delete "$DESKTOP\Meine KI.lnk"
  RMDir /r "$SMPROGRAMS\Meine KI"
  RMDir /r "$INSTDIR\python"
  MessageBox MB_YESNO|MB_ICONQUESTION "Auch alles Gelernte löschen?$\r$\n$\r$\nDas sind das Gehirn der KI (Modelle), dein hinzugefügtes Lernmaterial und gemerkte Antworten.$\r$\n$\r$\n„Nein“ behält es, falls du sie später wieder installierst." /SD IDNO IDYES alles IDNO behalten
  alles:
    RMDir /r "$INSTDIR\app"
    Goto weiter
  behalten:
    ; Nur Programmdateien entfernen
    Delete "$INSTDIR\app\*.py"
    Delete "$INSTDIR\app\*.txt"
    RMDir /r "$INSTDIR\app\web"
    RMDir /r "$INSTDIR\app\werkzeuge"
    RMDir /r "$INSTDIR\app\installer"
    RMDir /r "$INSTDIR\app\__pycache__"
  weiter:
  Delete "$INSTDIR\Deinstallieren.exe"
  RMDir "$INSTDIR\app"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
SectionEnd
