#!/usr/bin/env bash
# Called by run.mjs on a private Xvfb display. Never send pointer events to a user's desktop.
set -euo pipefail
export LC_ALL=C

fail() { echo "Linux input failed: $*" >&2; exit 1; }
unavailable() { echo "Linux input manual: $*" >&2; exit 77; }

[[ $# == 7 && $2 == 'Vertex UX0' ]] || fail 'expected PID, probe title, tab X/Y, Files X/Y and scale'
for n in "$1" "$3" "$4" "$5" "$6" "${VERTEX_WEBVIEW_HEIGHT:-}"; do
    [[ $n =~ ^[0-9]+$ ]] || fail 'invalid PID, coordinates or viewport height'
done
pid=$1 title=$2 scale=$7
[[ $scale =~ ^[0-9]+([.][0-9]+)?$ ]] || fail 'invalid scale'
px() { awk -v n="$1" -v scale="$scale" 'BEGIN { print int(n * scale + 0.5) }'; }

[[ ${DISPLAY:-} =~ ^:([0-9]+)(\.0)?$ ]] || unavailable 'use xvfb-run with Openbox'
read -r server < "/tmp/.X${BASH_REMATCH[1]}-lock" || unavailable 'no local X server lock'
[[ $server =~ ^[0-9]+$ && $(<"/proc/$server/comm") == Xvfb ]] || unavailable 'not an isolated Xvfb display'
[[ $(xdpyinfo) == *XTEST* ]] || unavailable 'XTEST unavailable'
[[ $(xprop -root _NET_SUPPORTING_WM_CHECK) == *'window id #'* ]] || unavailable 'no X11 window manager'
window=$(xdotool getactivewindow) || fail 'no foreground window'

geometry() {
    # xwininfo reports absolute client coordinates even when Openbox reparents the window.
    read -r x y width height < <(xwininfo -id "$window" | awk '
        /Absolute upper-left X:/ { x = $NF }
        /Absolute upper-left Y:/ { y = $NF }
        /Width:/ { w = $NF }
        /Height:/ { h = $NF }
        END { if (w && h) print x, y, w, h }
    ') || fail 'cannot read workspace geometry'
}

pointer_at() {
    [[ $(xdotool getmouselocation) == "x:$1 y:$2 "* ]] || fail "pointer did not reach ($1,$2)"
}

drag() {
    local label=$1 sx=$2 sy=$3 dx=$4 dy=$5 before_x=$x before_y=$y
    [[ $(xdotool getactivewindow) == "$window" && $(xdotool getwindowpid "$window") == "$pid" &&
       $(xdotool getwindowname "$window") == "$title" ]] || fail 'foreground window is not the probe workspace'
    if [[ $label != caption ]]; then
        (( sx >= x && sx < x + width && sy >= y + menu && sy < y + height )) || fail "$label outside webview"
    fi
    xdotool mousemove "$sx" "$sy" sleep 0.1
    pointer_at "$sx" "$sy"
    trap 'xdotool mouseup 1' EXIT
    xdotool mousedown 1 sleep 0.15 \
        mousemove "$((sx + dx/4))" "$((sy + dy/4))" sleep 0.08 \
        mousemove "$((sx + dx/2))" "$((sy + dy/2))" sleep 0.08 \
        mousemove "$((sx + dx))" "$((sy + dy))" sleep 0.1 mouseup 1
    trap - EXIT
    pointer_at "$((sx + dx))" "$((sy + dy))"
    sleep 0.25
    geometry
    echo "Linux $label drag ($sx,$sy) -> ($((sx + dx)),$((sy + dy))): window ($before_x,$before_y) -> ($x,$y)"
    if [[ $label == caption ]]; then
        (( (x - before_x) * dx >= dx * dx / 2 && (y - before_y) * dy >= dy * dy / 2 )) || fail 'caption did not move the window with the pointer'
    else
        (( x == before_x && y == before_y )) || fail "$label moved the window"
    fi
}

geometry
top=$(xprop -id "$window" _NET_FRAME_EXTENTS | awk -F', ' '/CARDINAL/ { print $3 }')
(( top > 6 )) || fail 'no native title bar'
# GTK can put the native menu inside the X11 client, above the webview.
menu=$((height - $(px "$VERTEX_WEBVIEW_HEIGHT")))
(( menu >= 0 && menu < height )) || fail 'inconsistent webview height'
echo "Linux X11 PID=$pid window=$window client=${width}x${height} caption=$top menu=$menu scale=$scale"
read -r screen_w screen_h < <(xdotool getdisplaygeometry)
cx=$((x + width/2)) cy=$((y - top/2))
drag caption "$cx" "$cy" "$((cx < screen_w/2 ? 96 : -96))" "$((cy < screen_h/2 ? 48 : -48))"
drag Files "$((x + $(px "$5")))" "$((y + menu + $(px "$6")))" 0 "$(px 55)"
tab=$(px "$3")
drag tab "$((x + tab))" "$((y + menu + $(px "$4")))" "$((tab < width/2 ? 80 : -80))" 0
echo 'Linux manual: confirm tab reorder and Files selection, caption buttons, maximize/restore, resizing and Wayland behavior.'
