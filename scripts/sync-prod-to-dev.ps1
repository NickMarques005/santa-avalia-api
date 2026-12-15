# Copia o banco de produção (Atlas, só leitura) para o Mongo local do docker-compose (santa_avalia_dev),
# SUBSTITUINDO as coleções locais. A URI de produção vem do .env e não é impressa.
# Uso, na pasta da API, com os bancos de pé (docker compose up -d --wait mongo redis):
#   powershell -ExecutionPolicy Bypass -File .\scripts\sync-prod-to-dev.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)

$line = Select-String -Path .env -Pattern '^MONGO_URI=' | Select-Object -First 1
if (-not $line) { throw 'MONGO_URI não encontrada no .env' }
$env:PROD_MONGO_URI = ($line.Line -replace '^MONGO_URI=', '').Trim().Trim('"', "'")
if ($env:PROD_MONGO_URI -notmatch '^mongodb(\+srv)?://[^/]+/([^/?]+)') { throw 'MONGO_URI do .env sem nome de banco' }
$env:PROD_DB = $Matches[2]

Write-Host "Copiando $($env:PROD_DB) (produção) -> santa_avalia_dev (local)..."
docker compose exec -T -e PROD_MONGO_URI -e PROD_DB mongo bash -c 'set -o pipefail; mongodump --uri "$PROD_MONGO_URI" --archive --quiet | mongorestore --uri "mongodb://localhost:27017/?directConnection=true" --archive --nsFrom "$PROD_DB.*" --nsTo "santa_avalia_dev.*" --drop'
if ($LASTEXITCODE -ne 0) { throw "Falhou (código $LASTEXITCODE)" }

# Tokens de push são dos aparelhos de usuários reais (mesmo projeto Firebase): o dev não pode notificá-los.
docker compose exec -T mongo mongosh --quiet "mongodb://localhost:27017/santa_avalia_dev?directConnection=true" --eval 'db.push_devices.deleteMany({})'
if ($LASTEXITCODE -ne 0) { throw "Falhou ao limpar os tokens de push (código $LASTEXITCODE)" }
Write-Host 'Pronto.'
