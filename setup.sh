#!/usr/bin/env bash
set -euo pipefail

echo "=== Nyx 1-Command Setup ==="
npm install --ignore-scripts

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "[setup] Created .env from .env.example — fill in SONAR_TOKEN and TARGET_SONAR_PROJECT_KEY."
fi

mkdir -p sandbox runs state
if [[ ! -d sandbox/express/.git ]]; then
  echo "[setup] Cloning expressjs/express into ./sandbox/express..."
  git clone --depth 1 https://github.com/expressjs/express.git sandbox/express
fi

echo "[setup] Installing Express.js dependencies for Gatekeeper test suite..."
(cd sandbox/express && npm install --ignore-scripts)

echo "=== Setup Complete! ==="
echo "1. Edit .env with your SONAR_TOKEN and TARGET_SONAR_PROJECT_KEY"
echo "2. Run 'npm run ui' for Mission Control (http://localhost:3333) or 'node index.js --max-tasks=2'"
