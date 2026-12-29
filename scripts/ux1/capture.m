// Linked only into the recording build. Capture the requesting webview, never the desktop.
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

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
