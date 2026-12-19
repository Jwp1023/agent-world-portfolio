#!/usr/bin/env bash
# One-time setup for Model Builder: a private Python environment with openpyxl
# (inside ~/AgentWorld/office-model/.venv, nothing installed system-wide) and
# a check for LibreOffice, which recalculates the workbooks.
set -euo pipefail

BASE="${AGENT_WORLD_HOME:-$HOME/AgentWorld}"
DIR="$BASE/office-model"
mkdir -p "$DIR"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is missing. Install it with: brew install python"
  exit 1
fi

if [ ! -x "$DIR/.venv/bin/python" ]; then
  echo "Creating Model Builder's Python environment in $DIR/.venv"
  python3 -m venv "$DIR/.venv"
fi
"$DIR/.venv/bin/python" -m pip install --quiet --upgrade pip
"$DIR/.venv/bin/python" -m pip install --quiet "openpyxl>=3.1,<4"
echo "✓ Python $("$DIR/.venv/bin/python" -c 'import sys; print(sys.version.split()[0])') with openpyxl $("$DIR/.venv/bin/python" -c 'import openpyxl; print(openpyxl.__version__)')"

if [ -x "/Applications/LibreOffice.app/Contents/MacOS/soffice" ] || command -v soffice >/dev/null 2>&1; then
  echo "✓ LibreOffice found"
else
  echo "LibreOffice is missing. Install it with: brew install --cask libreoffice"
  echo "Then run npm run model:setup again."
  exit 1
fi
echo "Model Builder is ready."
