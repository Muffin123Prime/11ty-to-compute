#!/bin/sh
# Startet deine KI als Desktop-App (Linux/Mac).
cd "$(dirname "$0")"
exec python3 desktop.py "$@"
