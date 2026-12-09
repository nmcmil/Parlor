#!/bin/sh
# Parlor launcher: native Wayland when available; app_id matches the desktop file.
exec /usr/lib/parlor/parlor --ozone-platform-hint=auto --class=com.simplyluma.Parlor --name=com.simplyluma.Parlor "$@"
