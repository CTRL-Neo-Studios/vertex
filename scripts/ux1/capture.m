// Linked only into the recording build. Capture the requesting webview, never the desktop.
#import <Carbon/Carbon.h>
#import <WebKit/WebKit.h>
#import <execinfo.h>
#import <objc/objc-exception.h>
#import <objc/runtime.h>

// A crash of this copy is for the log. macOS would tell whoever is at the desk that Vertex quit unexpectedly.
static void crashed(int signal) {
    void *frames[64];
    backtrace_symbols_fd(frames, backtrace(frames, 64), 2);
    _exit(128 + signal);
}
// Rust can't say what an Objective-C exception was about.
static id thrown(id exception) {
    NSLog(@"UX2 exception: %@\n%@", exception, [exception respondsToSelector:@selector(callStackSymbols)] ? NSThread.callStackSymbols : nil);
    return exception;
}
// The background tour's host asks by a signal: Vertex has no page to ask then. The question is in `ask`, beside the app.
static unsigned int lastKeys;
void press_everywhere(unsigned int id);
void dock(void);
static void asked(void) {
    NSArray<NSString *> *ask = [[NSString stringWithContentsOfFile:@"ask" encoding:NSUTF8StringEncoding error:nil] componentsSeparatedByString:@" "];
    NSMenu *first = NSApp.mainMenu.itemArray.firstObject.submenu;
    if ([ask[0] isEqual:@"dock"]) dock();
    if ([ask[0] isEqual:@"keys"]) press_everywhere(lastKeys);
    NSMutableArray *windows = [NSMutableArray new], *menu = [NSMutableArray new];
    for (NSWindow *window in NSApp.windows) if (window.visible && window.contentView.subviews.count) [windows addObject:window.title];
    for (NSMenuItem *item in first.itemArray) [menu addObject:[item.title stringByAppendingString:item.keyEquivalent.length ? [@"⌘" stringByAppendingString:item.keyEquivalent.uppercaseString] : @""]];
    [[NSJSONSerialization dataWithJSONObject:@{@"windows": windows, @"menu": menu} options:0 error:nil] writeToFile:@"answer" atomically:YES];
    if ([ask[0] isEqual:@"choose"]) [first performActionForItemAtIndex:ask[1].integerValue];
}
__attribute__((constructor)) static void quietly(void) {
    static dispatch_source_t asking;
    signal(SIGUSR1, SIG_IGN);
    asking = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGUSR1, 0, dispatch_get_main_queue());
    dispatch_source_set_event_handler(asking, ^{ asked(); });
    dispatch_resume(asking);
    objc_setExceptionPreprocessor(thrown);
    int signals[] = {SIGABRT, SIGSEGV, SIGBUS, SIGILL, SIGTRAP};
    for (int i = 0; i < 5; i++) signal(signals[i], crashed);
}

// WebKit pauses its animation timeline on an occluded desktop. Only the disposable app's
// own window class participates; no system input or display changes. Keep real frame callbacks.
static NSWindowOcclusionState rendering(NSWindow *window, SEL selector) {
    return NSWindowOcclusionStateVisible;
}

void render_offscreen(WKWebView *view) {
    NSWindow *window = view.window;
    Class cls = window.class;
    NSCAssert(cls && cls != NSWindow.class, @"Expected a dedicated app window subclass");
    SEL state = @selector(occlusionState);
    class_addMethod(cls, state, (IMP)rendering, method_getTypeEncoding(class_getInstanceMethod(NSWindow.class, state)));
    [[NSNotificationCenter defaultCenter] postNotificationName:NSWindowDidChangeOcclusionStateNotification object:window];
}

void capture(WKWebView *view) {
    WKSnapshotConfiguration *config = [WKSnapshotConfiguration new];
    config.afterScreenUpdates = YES;
    [view takeSnapshotWithConfiguration:config completionHandler:^(NSImage *image, NSError *error) {
        if (error) NSLog(@"UX2: %@", error);
        NSBitmapImageRep *rep = [NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
        NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        BOOL ok = [png writeToFile:@"capture.png" atomically:YES];
        [view evaluateJavaScript:ok ? @"window.uxCaptured(true)" : @"window.uxCaptured(false)" completionHandler:nil];
    }];
}

// The system's own event for keys an app registered, given to this app alone: no other app hears it.
void press_everywhere(unsigned int id) {
    lastKeys = id;
    for (NSNumber *kind in @[@(kEventHotKeyPressed), @(kEventHotKeyReleased)]) {
        EventRef event;
        EventHotKeyID keys = {.signature = 'htrs', .id = id};
        CreateEvent(NULL, kEventClassKeyboard, kind.unsignedIntValue, 0, kEventAttributeNone, &event);
        SetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, sizeof keys, &keys);
        SendEventToEventTarget(event, GetApplicationEventTarget());
        ReleaseEvent(event);
    }
}

// A click on the window's own red or yellow button, where nothing of the page may lie over it.
bool light(WKWebView *view, int which) {
    NSButton *button = [view.window standardWindowButton:which];
    NSView *frame = view.window.contentView.superview;
    NSPoint middle = [button convertPoint:NSMakePoint(NSMidX(button.bounds), NSMidY(button.bounds)) toView:frame.superview];
    if (button.hidden || [frame hitTest:middle] != button) return false;
    dispatch_async(dispatch_get_main_queue(), ^{ [button performClick:nil]; });
    return true;
}
void dock(void) {
    [NSApp.delegate applicationShouldHandleReopen:NSApp hasVisibleWindows:NO];
}

void elsewhere(void) {
    [[NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.apple.finder"].firstObject activateWithOptions:0];
}

const char *front(void) {
    return NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier.UTF8String ?: "none";
}

// What a layout of this Mac writes for a key. It's read, not selected.
static NSString *written(const UCKeyboardLayout *layout, unsigned short code, unsigned long flags) {
    UInt32 dead = 0, held = (flags & NSEventModifierFlagShift ? shiftKey >> 8 : 0) | (flags & NSEventModifierFlagOption ? optionKey >> 8 : 0) | (flags & NSEventModifierFlagCommand ? cmdKey >> 8 : 0);
    UniChar characters[4];
    UniCharCount length = 0;
    UCKeyTranslate(layout, code, kUCKeyActionDown, held, LMGetKbdType(), kUCKeyTranslateNoDeadKeysMask, &dead, 4, &length, characters);
    return [NSString stringWithCharacters:characters length:length];
}
void strike(WKWebView *view, unsigned short code, const char *typed, const char *plain, unsigned long flags);
/// Presses the key that says `key` on a layout, or the one at a place (`#18`).
void strike_on(WKWebView *view, const char *name, const char *key, unsigned long flags) {
    CFArrayRef sources = TISCreateInputSourceList((__bridge CFDictionaryRef)@{(__bridge id)kTISPropertyInputSourceID: @(name)}, true);
    NSCAssert(sources && CFArrayGetCount(sources), @"no layout %s", name);
    CFDataRef data = TISGetInputSourceProperty((TISInputSourceRef)CFArrayGetValueAtIndex(sources, 0), kTISPropertyUnicodeKeyLayoutData);
    const UCKeyboardLayout *layout = (const UCKeyboardLayout *)CFDataGetBytePtr(data);
    int code = key[0] == '#' && key[1] ? atoi(key + 1) : -1;
    for (int i = 0; code < 0 && i < 51; i++) if ([written(layout, i, 0) isEqual:@(key)]) code = i;
    NSCAssert(code >= 0, @"no key %s on %s", key, name);
    strike(view, code, written(layout, code, flags).UTF8String, written(layout, code, flags & NSEventModifierFlagShift).UTF8String, flags);
    CFRelease(sources);
}

// A stand-in for an input method, where AppKit asks one: letters are composed, Space chooses 你好, Enter keeps the letters,
// Escape drops them. What the page then hears is WebKit's own doing.
static NSMutableString *composed;
static void (*asks)(id, SEL, NSEvent *, void (^)(BOOL));
static void composes(NSTextInputContext *context, SEL selector, NSEvent *event, void (^done)(BOOL)) {
    NSRange nowhere = NSMakeRange(NSNotFound, 0);
    unichar key = event.type == NSEventTypeKeyDown && event.characters.length ? [event.characters characterAtIndex:0] : 0;
    BOOL letter = key >= 'a' && key <= 'z';
    if (!composed || !key || event.modifierFlags & (NSEventModifierFlagCommand | NSEventModifierFlagControl) || (!letter && !composed.length)) return asks(context, selector, event, done);
    id<NSTextInputClient> client = context.client;
    if (letter) [composed appendFormat:@"%C", key];
    if (key == 0x1b) [composed setString:@""];
    if (letter || key == 0x1b) [client setMarkedText:composed.copy selectedRange:NSMakeRange(composed.length, 0) replacementRange:nowhere];
    if (key == ' ' || key == '\r') {
        [client insertText:key == ' ' ? @"你好" : composed.copy replacementRange:nowhere];
        [composed setString:@""];
    }
    done(YES);
}
void compose(bool on) {
    composed = on ? [NSMutableString new] : nil;
    if (asks) return;
    Method method = class_getInstanceMethod(NSTextInputContext.class, NSSelectorFromString(@"handleEventByInputMethod:completionHandler:"));
    NSCAssert(method, @"AppKit asks input methods another way now");
    asks = (void *)method_setImplementation(method, (IMP)composes);
}

// A key press given to this window alone, as AppKit gives it one: the page first, then the menu. The system hears nothing.
void strike(WKWebView *view, unsigned short code, const char *typed, const char *plain, unsigned long flags) {
    NSWindow *window = view.window;
    if (window.firstResponder != view) [window makeFirstResponder:view];
    for (NSNumber *type in @[@(NSEventTypeKeyDown), @(NSEventTypeKeyUp)]) {
        [NSApp sendEvent:[NSEvent keyEventWithType:type.unsignedIntegerValue location:NSZeroPoint modifierFlags:flags
            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil
            characters:@(typed) charactersIgnoringModifiers:@(plain) isARepeat:NO keyCode:code]];
    }
}
