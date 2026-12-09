$ErrorActionPreference = 'Stop'

function Remove-BalongDataItem([System.IO.FileSystemInfo] $Item, [string] $Root) {
    $fullPath = [System.IO.Path]::GetFullPath($Item.FullName)
    if ($fullPath -ne $Root -and -not $fullPath.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Path is outside the Balong data directory.'
    }

    $attributes = $Item.Attributes
    if ($attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        if ($fullPath -eq $Root) { throw 'Balong data directory is a link.' }
        if ($attributes -band [System.IO.FileAttributes]::Directory) {
            [System.IO.Directory]::Delete($fullPath, $false)
        } else {
            [System.IO.File]::Delete($fullPath)
        }
        return
    }

    if ($attributes -band [System.IO.FileAttributes]::Directory) {
        foreach ($child in ([System.IO.DirectoryInfo]::new($fullPath)).EnumerateFileSystemInfos()) {
            Remove-BalongDataItem $child $Root
        }
        [System.IO.Directory]::Delete($fullPath, $false)
    } else {
        if ($attributes -band [System.IO.FileAttributes]::ReadOnly) {
            $Item.Attributes = $attributes -bxor [System.IO.FileAttributes]::ReadOnly
        }
        [System.IO.File]::Delete($fullPath)
    }
}

try {
    $appDataFolder = $env:APPDATA
    if (-not $appDataFolder -or $appDataFolder -notmatch '^[A-Za-z]:\\') {
        throw 'AppData is not an absolute local path.'
    }
    $appDataPath = [System.IO.Path]::GetFullPath($appDataFolder).TrimEnd('\')
    if ($appDataPath -eq [System.IO.Path]::GetPathRoot($appDataPath).TrimEnd('\')) {
        throw 'AppData cannot be a drive root.'
    }
    $root = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($appDataPath, 'balong-ai'))
    if ([System.IO.Path]::GetDirectoryName($root) -ne $appDataPath -or [System.IO.Path]::GetFileName($root) -ne 'balong-ai') {
        throw 'Unexpected Balong data directory.'
    }
    try {
        $item = Get-Item -LiteralPath $root -Force
    } catch [System.Management.Automation.ItemNotFoundException] {
        exit 0
    }
    if (-not $item.PSIsContainer) { throw 'Expected a Balong data directory.' }
    Remove-BalongDataItem $item $root
    exit 0
} catch {
    Write-Error -ErrorRecord $_ -ErrorAction Continue
    exit 1
}
