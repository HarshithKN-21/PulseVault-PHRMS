#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"

echo ""
echo "========================================="
echo "  Starting PulseVault PHRMS..."
echo "========================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[!] Node.js is not installed."
  echo "    Download Node.js LTS from https://nodejs.org and run this script again."
  exit 1
fi

if [ ! -f "node_modules/.bin/tsx" ]; then
  echo "[*] Installing packages for the first time. Please wait..."
  npm install --no-audit --no-fund || npm install --no-audit --no-fund --legacy-peer-deps
  echo "[*] Packages installed successfully!"
  echo ""
fi

# Open browser after server finishes booting
(
  sleep 5
  if command -v open >/dev/null 2>&1; then
    open "http://localhost:3000" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://localhost:3000" >/dev/null 2>&1 || true
  fi
) &

echo "[*] Server is starting at http://localhost:3000"
echo "    Keep this terminal open while using PulseVault. Press Ctrl+C to stop."
echo ""
npm run dev
