#!/usr/bin/env bash
# exit 0 = success. cwd = workspace; hidden tests were copied to ./_hidden/.
set -u
node --test _hidden/queue.test.js
