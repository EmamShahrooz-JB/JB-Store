#!/bin/sh
set -eu
cd "$(dirname "$0")/../../backend"
exec ../.venv/bin/python -m app.bots.worker telegram
