#!/bin/sh
set -eu
unset ELECTRON_RUN_AS_NODE
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
mkdir "$profile/workspace"
"/Applications/Visual Studio Code.app/Contents/MacOS/Code" --new-window --disable-workspace-trust --skip-welcome --skip-release-notes --user-data-dir="$profile/data" --extensions-dir="$profile/extensions" --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/test/host.js" "$profile/workspace"
