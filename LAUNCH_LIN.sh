#!/bin/sh
# Scanner for Linux: run it (or «Run in terminal» from the file manager). Everything it needs is prepared in
# the .scanner folder.
here=$(dirname "$0")
case " $* " in *" --check "*) SCANNER_IN_TERMINAL=1 ;; esac
# Started from a file manager without a terminal the launch would be invisible: it asks for one.
if [ ! -t 1 ] && [ -z "${SCANNER_IN_TERMINAL:-}" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
  export SCANNER_IN_TERMINAL=1
  for terminal in x-terminal-emulator gnome-terminal konsole xfce4-terminal mate-terminal xterm; do
    command -v "$terminal" >/dev/null 2>&1 || continue
    case "$terminal" in
      gnome-terminal | mate-terminal) exec "$terminal" -- /bin/sh "$0" "$@" ;;
      *) exec "$terminal" -e /bin/sh "$0" "$@" ;;
    esac
  done
fi
exec /bin/sh "$here/scripts/launch/bootstrap.sh" "$@"
