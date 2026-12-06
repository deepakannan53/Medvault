@echo off
title MedVault Smart Healthcare & GeoCare Launcher
echo ======================================================
echo   MedVault - Blockchain-Assisted Smart Healthcare
echo ======================================================

if not exist node_modules (
  echo [1/3] Installing Node.js dependencies...
  call npm install
)

echo [2/3] Launching MedVault Full-Stack Server on http://localhost:3000 ...
start "MedVault Server" cmd /k "npm run dev"

if exist backend\requirements.txt (
  where python >nul 2>nul
  if %errorlevel%==0 (
    echo [Optional] Python detected. To run the FastAPI mirror on port 8000:
    echo   cd backend ^&^& pip install -r requirements.txt ^&^& uvicorn app.main:app --port 8000
  )
)

timeout /t 3 /nobreak >nul
start http://localhost:3000
echo [3/3] MedVault opened in default browser at http://localhost:3000
