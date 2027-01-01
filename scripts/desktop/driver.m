// The real keyboard, mouse, displays and input sources of a Mac nobody uses. Called by driver.mjs: one JSON line in, one out.
// `stage FILE` is another app instead: a page to write in, which says in FILE what was written. SIGUSR1: full screen and back.
#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>

// CoreGraphics' own, without a header.
@interface CGVirtualDisplayDescriptor : NSObject
@property(strong) dispatch_queue_t queue;
@property(copy) NSString *name;
@property unsigned int maxPixelsWide, maxPixelsHigh, serialNum, productID, vendorID;
@property CGSize sizeInMillimeters;
@end
@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(unsigned int)width height:(unsigned int)height refreshRate:(double)rate;
@end
@interface CGVirtualDisplaySettings : NSObject
@property unsigned int hiDPI;
@property(strong) NSArray *modes;
@end
@interface CGVirtualDisplay : NSObject
@property(readonly) unsigned int displayID;
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)descriptor;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)settings;
@end

static NSDictionary<NSString *, NSNumber *> *codes(void) {
    NSArray *names = [@"a s d f h g z x c v § b q w e r y t 1 2 3 4 6 5 = 9 7 - 8 0 ] o u [ i p enter l j ' k ; \\ , / n m . tab space ` backspace" componentsSeparatedByString:@" "];
    NSMutableDictionary *codes = [@{@"escape": @53, @"f5": @96, @"left": @123, @"right": @124, @"down": @125, @"up": @126} mutableCopy];
    for (NSUInteger i = 0; i < names.count; i++) codes[names[i]] = @(i);
    return codes;
}

static void press(NSString *combo) {
    static NSDictionary *all;
    all = all ?: codes();
    NSMutableArray *held = [[combo componentsSeparatedByString:@"+"] mutableCopy];
    NSString *key = held.lastObject;
    [held removeLastObject];
    NSDictionary *flags = @{@"cmd": @(kCGEventFlagMaskCommand), @"shift": @(kCGEventFlagMaskShift), @"alt": @(kCGEventFlagMaskAlternate), @"ctrl": @(kCGEventFlagMaskControl)};
    CGEventFlags mask = 0;
    for (NSString *name in held) mask |= [flags[name] unsignedLongLongValue];
    NSCAssert(all[key], @"no key %@", key);
    for (int down = 1; down >= 0; down--) {
        CGEventRef event = CGEventCreateKeyboardEvent(NULL, [all[key] unsignedShortValue], down);
        CGEventSetFlags(event, mask);
        CGEventPost(kCGHIDEventTap, event);
        CFRelease(event);
        usleep(25000);
    }
}

static void mouse(CGEventType type, CGPoint at, int clicks, CGEventFlags flags) {
    CGEventRef event = CGEventCreateMouseEvent(NULL, type, at, kCGMouseButtonLeft);
    CGEventSetIntegerValueField(event, kCGMouseEventClickState, clicks);
    CGEventSetFlags(event, flags);
    CGEventPost(kCGHIDEventTap, event);
    CFRelease(event);
    usleep(60000);
}

static NSArray *windowsOf(int pid) {
    NSMutableArray *found = [NSMutableArray new];
    for (NSDictionary *window in CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID))) {
        if ([window[(id)kCGWindowOwnerPID] intValue] != pid || [window[(id)kCGWindowAlpha] doubleValue] == 0) continue;
        NSDictionary *at = window[(id)kCGWindowBounds];
        [found addObject:@{@"x": at[@"X"], @"y": at[@"Y"], @"w": at[@"Width"], @"h": at[@"Height"], @"layer": window[(id)kCGWindowLayer], @"title": window[(id)kCGWindowName] ?: @""}];
    }
    return found;
}

static id select_source(NSString *name) {
    NSArray *all = CFBridgingRelease(TISCreateInputSourceList(NULL, true));
    for (id source in all) {
        TISInputSourceRef ref = (__bridge TISInputSourceRef)source;
        if (![(__bridge NSString *)TISGetInputSourceProperty(ref, kTISPropertyInputSourceID) isEqual:name]) continue;
        int enabled = TISEnableInputSource(ref), selected = TISSelectInputSource(ref);
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, .5, false);
        TISInputSourceRef now = TISCopyCurrentKeyboardInputSource();
        NSString *current = (__bridge NSString *)TISGetInputSourceProperty(now, kTISPropertyInputSourceID);
        return @{@"enabled": @(enabled), @"selected": @(selected), @"now": current ?: @""};
    }
    return @{@"missing": name};
}

static CGVirtualDisplay *second;
static id display(BOOL on) {
    if (!on) second = nil;
    else {
        CGVirtualDisplayDescriptor *what = [NSClassFromString(@"CGVirtualDisplayDescriptor") new];
        what.queue = dispatch_get_main_queue();
        what.name = @"Second";
        what.maxPixelsWide = 1600;
        what.maxPixelsHigh = 900;
        what.sizeInMillimeters = CGSizeMake(500, 280);
        what.serialNum = what.productID = what.vendorID = 0x1234;
        second = [[NSClassFromString(@"CGVirtualDisplay") alloc] initWithDescriptor:what];
        CGVirtualDisplaySettings *how = [NSClassFromString(@"CGVirtualDisplaySettings") new];
        how.modes = @[[[NSClassFromString(@"CGVirtualDisplayMode") alloc] initWithWidth:1600 height:900 refreshRate:60]];
        if (!second || ![second applySettings:how]) return @{@"refused": @YES};
    }
    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 2, false);
    CGDirectDisplayID ids[8];
    uint32_t count = 0;
    CGGetActiveDisplayList(8, ids, &count);
    NSMutableArray *found = [NSMutableArray new];
    for (uint32_t i = 0; i < count; i++) {
        CGRect at = CGDisplayBounds(ids[i]);
        [found addObject:@{@"x": @(at.origin.x), @"y": @(at.origin.y), @"w": @(at.size.width), @"h": @(at.size.height), @"second": @(second && ids[i] == second.displayID)}];
    }
    return found;
}

static id act(NSDictionary *ask) {
    NSString *what = ask[@"do"];
    if ([what isEqual:@"key"]) press(ask[@"key"]);
    else if ([what isEqual:@"click"] || [what isEqual:@"move"]) {
        CGPoint at = CGPointMake([ask[@"x"] doubleValue], [ask[@"y"] doubleValue]);
        CGEventFlags flags = [ask[@"alt"] boolValue] ? kCGEventFlagMaskAlternate : 0;
        mouse(kCGEventMouseMoved, at, 0, flags);
        for (int i = 1; i <= ([what isEqual:@"move"] ? 0 : [ask[@"count"] intValue] ?: 1); i++) {
            mouse(kCGEventLeftMouseDown, at, i, flags);
            mouse(kCGEventLeftMouseUp, at, i, flags);
        }
    } else if ([what isEqual:@"drag"]) {
        CGPoint from = CGPointMake([ask[@"x"] doubleValue], [ask[@"y"] doubleValue]);
        double dx = [ask[@"dx"] doubleValue], dy = [ask[@"dy"] doubleValue];
        mouse(kCGEventMouseMoved, from, 0, 0);
        mouse(kCGEventLeftMouseDown, from, 1, 0);
        for (int i = 1; i <= 8; i++) mouse(kCGEventLeftMouseDragged, CGPointMake(from.x + dx * i / 8, from.y + dy * i / 8), 1, 0);
        mouse(kCGEventLeftMouseUp, CGPointMake(from.x + dx, from.y + dy), 1, 0);
    } else if ([what isEqual:@"front"]) return @(NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier);
    else if ([what isEqual:@"windows"]) return windowsOf([ask[@"pid"] intValue]);
    else if ([what isEqual:@"input"]) return select_source(ask[@"name"]);
    else if ([what isEqual:@"display"]) return display([ask[@"on"] boolValue]);
    else if ([what isEqual:@"may"]) return @{@"keys": @(CGPreflightPostEventAccess()), @"accessibility": @(AXIsProcessTrusted()), @"screen": @(CGPreflightScreenCaptureAccess())};
    else return @{@"error": [@"no " stringByAppendingString:what]};
    return @YES;
}

@interface Stage : NSObject <NSTextViewDelegate>
@property NSString *file;
@end
@implementation Stage
- (void)textDidChange:(NSNotification *)note {
    [[note.object string] writeToFile:self.file atomically:YES encoding:NSUTF8StringEncoding error:nil];
}
@end

static void stage(NSString *file) {
    static Stage *player;
    static NSWindow *window;
    static dispatch_source_t whole;
    player = [Stage new];
    player.file = file;
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    window = [[NSWindow alloc] initWithContentRect:NSMakeRect(120, 200, 700, 420) styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    window.title = @"Stage";
    window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
    NSTextView *page = [[NSTextView alloc] initWithFrame:window.contentView.bounds];
    page.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    page.font = [NSFont systemFontOfSize:28];
    page.delegate = player;
    [window.contentView addSubview:page];
    [window makeKeyAndOrderFront:nil];
    [window makeFirstResponder:page];
    [NSApp activateIgnoringOtherApps:YES];
    signal(SIGUSR1, SIG_IGN);
    whole = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGUSR1, 0, dispatch_get_main_queue());
    dispatch_source_set_event_handler(whole, ^{ [window toggleFullScreen:nil]; });
    dispatch_resume(whole);
}

int main(int count, const char **args) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        if (count == 3) stage(@(args[2]));
        else {
            [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
                char *line = NULL;
                size_t size = 0;
                while (getline(&line, &size, stdin) > 0) {
                    NSDictionary *ask = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:line length:strlen(line)] options:0 error:nil];
                    __block id answer;
                    dispatch_sync(dispatch_get_main_queue(), ^{ answer = act(ask); });
                    NSData *data = [NSJSONSerialization dataWithJSONObject:@[answer, ask[@"n"] ?: @0] options:0 error:nil];
                    fwrite(data.bytes, 1, data.length, stdout);
                    fputc('\n', stdout);
                    fflush(stdout);
                }
                exit(0);
            });
        }
        [NSApp run];
    }
}
