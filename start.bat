@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is niet gevonden. Installeer Node.js 22.13 of nieuwer.
  pause
  exit /b 1
)
node -e "const [major,minor]=process.versions.node.split('.').map(Number); if (major<22 || (major===22 && minor<13)) process.exit(1)"
if errorlevel 1 (
  echo Je hebt Node.js 22.13 of nieuwer nodig.
  pause
  exit /b 1
)
echo Start Nebula en open daarna http://127.0.0.1:3000 in je browser.
node server.js
pause
