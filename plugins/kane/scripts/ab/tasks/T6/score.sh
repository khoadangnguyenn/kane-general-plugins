#!/usr/bin/env bash
# exit 0 = success. cwd = workspace; hidden tests were copied to ./_hidden/.
set -u
python3 _hidden/check.py
