@echo off
rem Enciende Dogui en modo desarrollo: Postgres (Docker) + API + web.
cd /d "%~dp0.."
docker compose up -d postgres
timeout /t 8 /nobreak >nul
call pnpm db:migrate
call pnpm dev
pause
