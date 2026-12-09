!include "nsDialogs.nsh"

!ifdef BUILD_UNINSTALLER
!define BALONG_DATA_CLEANUP "${__FILEDIR__}\uninstallData.ps1"
Var BalongDeleteLocalData
Var BalongDeleteLocalDataCheck

!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.BalongDataPage un.BalongDataPageLeave
!macroend

!macro customHeader
Function un.BalongDataPage
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "卸载数据选项" "选择是否保留这台电脑上的巴龙数据"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "默认保留本机数据，重新安装后可以继续使用。"
  Pop $0
  ${NSD_CreateCheckbox} 0 35u 100% 14u "同时删除巴龙的本机数据"
  Pop $BalongDeleteLocalDataCheck
  ${If} $BalongDeleteLocalData == ${BST_CHECKED}
    ${NSD_Check} $BalongDeleteLocalDataCheck
  ${EndIf}
  ${NSD_CreateLabel} 10u 55u 92% 42u "包括默认数据目录中的店铺登录状态、设置、会话和知识库。删除后无法从本机恢复。"
  Pop $0
  nsDialogs::Show
FunctionEnd

Function un.BalongDataPageLeave
  ${NSD_GetState} $BalongDeleteLocalDataCheck $BalongDeleteLocalData
FunctionEnd
!macroend

!macro customUnInstall
  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
  ${AndIf} $BalongDeleteLocalData == ${BST_CHECKED}
    InitPluginsDir
    File "/oname=$PLUGINSDIR\balong-uninstall-data.ps1" "${BALONG_DATA_CLEANUP}"
    ClearErrors
    ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "$PLUGINSDIR\balong-uninstall-data.ps1"' $0
    ${If} ${Errors}
    ${OrIf} $0 != 0
      DetailPrint "部分本机数据未能删除。"
      MessageBox MB_OK|MB_ICONEXCLAMATION "部分本机数据未能删除，请关闭占用文件的程序后检查 %APPDATA%\balong-ai。"
    ${Else}
      DetailPrint "已删除巴龙默认目录中的本机数据。"
    ${EndIf}
  ${EndIf}
!macroend
!endif
