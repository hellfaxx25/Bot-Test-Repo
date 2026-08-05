$results = Get-ChildItem -Recurse -Filter *.js commands | ForEach-Object {
    $content = Get-Content $_.FullName -Raw
    # Grabs the FIRST .setName('...') or .setName("...") anywhere in the file.
    # This is the top-level slash command name in practice, since subcommands
    # are always added via .addSubcommand() AFTER the main .setName() call.
    if ($content -match "\.setName\(\s*['`"]([^'`"]+)['`"]\s*\)") {
        [PSCustomObject]@{ File = $_.FullName; Command = $matches[1] }
    } else {
        [PSCustomObject]@{ File = $_.FullName; Command = "(none found)" }
    }
}

Write-Host "=== Every command file and its registered name ===" -ForegroundColor Cyan
$results | Sort-Object Command | Format-Table Command, File -AutoSize

Write-Host ""
Write-Host "=== Duplicates ===" -ForegroundColor Red
$results | Group-Object Command | Where-Object { $_.Count -gt 1 } | ForEach-Object {
    Write-Host "DUPLICATE: $($_.Name)" -ForegroundColor Red
    $_.Group | ForEach-Object { Write-Host "  $($_.File)" }
}
