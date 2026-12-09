#!/bin/sh
# Electron's Chromium sandbox through zypak (from the Electron BaseApp); native Wayland when available.
exec zypak-wrapper /app/parlor/parlor --ozone-platform-hint=auto --class=com.simplyluma.Parlor --name=com.simplyluma.Parlor "$@"
