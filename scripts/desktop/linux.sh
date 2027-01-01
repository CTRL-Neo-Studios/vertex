#!/usr/bin/env bash
# A Linux desktop for system.mjs on GitHub's machines: X with two monitors, and XFCE, whose session it logs out of and into.
set -euo pipefail
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || { echo 'Only on a GitHub-hosted machine.' >&2; exit 1; }
sudo apt-get install -y --no-install-recommends xserver-xorg-core xserver-xorg-video-dummy dbus-x11 xfce4-session xfce4-panel xfwm4 \
    xfdesktop4 xfce4-settings adwaita-icon-theme xterm imagemagick x11-xserver-utils x11-xkb-utils libglib2.0-bin
config=$(mktemp --suffix .conf)
cat > "$config" <<'EOF'
Section "Device"
    Identifier "Device"
    Driver "dummy"
    VideoRam 256000
EndSection
Section "Monitor"
    Identifier "Monitor"
    HorizSync 5.0-1000.0
    VertRefresh 5.0-200.0
    Modeline "1920x1080" 148.50 1920 2008 2052 2200 1080 1084 1089 1125
EndSection
Section "Screen"
    Identifier "Screen"
    Device "Device"
    Monitor "Monitor"
    DefaultDepth 24
    SubSection "Display"
        Depth 24
        Modes "1920x1080"
        Virtual 3840 1080
    EndSubSection
EndSection
EOF
chmod a+r "$config"
sudo Xorg :77 -config "$config" -noreset -ac > /dev/null 2>&1 &
export DISPLAY=:77 GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1
for _ in $(seq 40); do xdpyinfo > /dev/null 2>&1 && break; sleep .5; done
dbus-run-session -- node scripts/desktop/system.mjs
