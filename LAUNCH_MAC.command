#!/bin/sh
# Scanner for macOS: double-click to start. Everything it needs is prepared in the .scanner folder.
exec /bin/sh "$(dirname "$0")/scripts/launch/bootstrap.sh" "$@"
