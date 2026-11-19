@echo off
cd /d "%~dp0.."
echo Reconstruyendo doGui... > actualizar.log
docker compose up -d --build >> actualizar.log 2>&1
echo FIN codigo=%ERRORLEVEL% >> actualizar.log
docker compose ps >> actualizar.log 2>&1
docker compose exec -T web sh -c "grep -l DORADO /srv/assets/*.js" >> actualizar.log 2>&1
echo LISTO >> actualizar.log
