// WindowServer owns dragging, so the cursor has to move on the actual test desktop.
import AppKit

let args = CommandLine.arguments
let pid = pid_t(args[1])!
precondition(args[2] == "Vertex UX0")
if ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] != "github-hosted" || !CGPreflightPostEventAccess() {
    print("MANUAL: macOS pointer input requires an authorized, isolated GitHub-hosted desktop.")
    exit(77)
}

func bounds() -> CGRect {
    precondition(NSWorkspace.shared.frontmostApplication?.processIdentifier == pid, "Workspace lost foreground")
    let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as! [[String: Any]]
    let window = windows.first { $0[kCGWindowLayer as String] as? Int == 0 }!
    precondition(window[kCGWindowOwnerPID as String] as? pid_t == pid, "Unexpected front window")
    return CGRect(dictionaryRepresentation: window[kCGWindowBounds as String] as! CFDictionary)!
}

func drag(_ name: String, _ index: Int, _ dx: CGFloat, _ dy: CGFloat) {
    let before = bounds()
    let start = CGPoint(x: before.minX + CGFloat(Int(args[index])!), y: before.minY + CGFloat(Int(args[index + 1])!))
    let end = CGPoint(x: start.x + dx, y: start.y + dy)
    precondition(before.contains(start) && before.contains(end))
    func send(_ type: CGEventType, _ point: CGPoint) {
        let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)!
        event.setIntegerValueField(.mouseEventClickState, value: 1)
        event.post(tap: .cghidEventTap)
        usleep(50000)
    }
    send(.mouseMoved, start)
    precondition(bounds() == before && CGEvent(source: nil)?.location == start, "Pointer missed test window")
    send(.leftMouseDown, start)
    for i in 1...8 {
        send(.leftMouseDragged, CGPoint(x: start.x + dx * CGFloat(i) / 8, y: start.y + dy * CGFloat(i) / 8))
    }
    send(.leftMouseUp, end)
    usleep(200000)
    let after = bounds()
    print("macOS \(name) drag: \(before) -> \(after)")
    guard name == "caption" ? after.minX > before.minX && after.minY > before.minY : after == before else {
        print("Unexpected window movement for \(name) at \(start) -> \(end)")
        exit(1)
    }
}

drag("tab", 5, 44, 0)
drag("Files", 7, 0, 55)
drag("caption", 3, 24, 40)
print("MANUAL: verify close, minimize and zoom traffic lights and native resizing.")
