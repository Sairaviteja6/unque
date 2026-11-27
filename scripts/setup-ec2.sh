#!/usr/bin/env bash
set -euo pipefail

# Setup script for Amazon Linux 2023 or Ubuntu EC2 instances.
# Usage: bash scripts/setup-ec2.sh

echo "=== 1. Installing Node.js 20 LTS (if missing) ==="
if ! command -v node >/dev/null 2>&1; then
  if command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs20 npm git || {
      curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
      sudo dnf install -y nodejs git
    }
  elif command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs git
  else
    echo "Unsupported package manager. Install Node.js 20+ manually."
    exit 1
  fi
fi

echo "Node version: $(node -v)"
echo "NPM version: $(npm -v)"

echo "=== 2. Installing project dependencies ==="
npm install --omit=dev

echo "=== 3. Downloading AWS DocumentDB global CA bundle ==="
curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o global-bundle.pem
echo "Saved global-bundle.pem"

echo "=== 4. Preparing .env ==="
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example — edit .env with your DocumentDB URI and JWT_SECRET."
fi

echo "=== 5. Installing PM2 globally (if missing) ==="
if ! command -v pm2 >/dev/null 2>&1; then
  sudo npm install -g pm2
fi

echo "Setup complete! Edit .env, then start the server with:"
echo "  pm2 start index.js --name unque-api"
echo "  pm2 save"
