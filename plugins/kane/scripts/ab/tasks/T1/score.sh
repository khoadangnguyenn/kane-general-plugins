#!/usr/bin/env bash
# exit 0 = success. cwd = workspace; hidden tests were copied to ./_hidden/.
set -u
PYTHONPATH=. python3 -m unittest discover -s _hidden -q
