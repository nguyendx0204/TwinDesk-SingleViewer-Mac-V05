// TwinDesk — GPL-3.0, see LICENSE.
// Reannounce the server's logical CRTC geometry to LXQt. RandR's normal CRTC
// event contains the PANEL mode size, whereas GetCrtcInfo includes its transform.
// Qt 5 caches the event size, leaving the wallpaper/panel at the old dimensions.
// No process restart, window resize, wallpaper/config edit or display change.
#include <X11/Xlib.h>
#include <X11/Xatom.h>
#include <X11/Xutil.h>
#include <X11/extensions/Xrandr.h>
#include <xcb/xcb.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// RandR 1.2 RRNotify_CrtcChange wire event (32 bytes, native connection byte order).
typedef struct {
    uint8_t type, subtype;
    uint16_t sequence;
    uint32_t timestamp, window, crtc, mode;
    uint16_t rotation, pad;
    int16_t x, y;
    uint16_t width, height;
} CrtcEvent;
_Static_assert(sizeof(CrtcEvent) == 32, "RandR event size");

static int ignore_gone_window(Display *d, XErrorEvent *event) {
    (void)d; (void)event;
    return 0; // A shell window can disappear between enumeration and notification.
}

static int pixels(const char *text) {
    char *end;
    long value = strtol(text, &end, 10);
    return *text && !*end && value >= 320 && value <= 7680 ? (int)value : 0;
}

int main(int argc, char **argv) {
    int width = argc == 3 ? pixels(argv[1]) : 0;
    int height = argc == 3 ? pixels(argv[2]) : 0;
    if (!width || !height) {
        fprintf(stderr, "Usage: twindesk-desktop-sync <current desktop width> <height>\n");
        return 2;
    }
    int result = 1, base, error_base;
    Display *d = XOpenDisplay(NULL);
    if (!d) { fprintf(stderr, "Cannot connect to X11 desktop\n"); return 1; }
    XSetErrorHandler(ignore_gone_window);
    Window root = DefaultRootWindow(d);
    XWindowAttributes root_attr;
    XRRScreenResources *res = NULL;
    XRRCrtcInfo *active = NULL;
    RRCrtc active_id = None;
    xcb_connection_t *connection = NULL;
    unsigned char *data = NULL;
    if (!XGetWindowAttributes(d, root, &root_attr) || root_attr.width != width || root_attr.height != height) {
        fprintf(stderr, "Desktop changed before LXQt synchronization\n"); goto done;
    }
    if (!XRRQueryExtension(d, &base, &error_base) || !(res = XRRGetScreenResourcesCurrent(d, root))) {
        fprintf(stderr, "XRandR is unavailable\n"); goto done;
    }
    for (int i = 0; i < res->ncrtc; i++) {
        XRRCrtcInfo *info = XRRGetCrtcInfo(d, res, res->crtcs[i]);
        if (!info) { fprintf(stderr, "Cannot query CRTC\n"); goto done; }
        if (!info->mode) { XRRFreeCrtcInfo(info); continue; }
        if (active) { XRRFreeCrtcInfo(info); fprintf(stderr, "LXQt synchronization requires one active CRTC\n"); goto done; }
        active = info; active_id = res->crtcs[i];
    }
    if (!active || active->x || active->y || active->rotation != RR_Rotate_0 ||
        active->width != (unsigned)width || active->height != (unsigned)height) {
        fprintf(stderr, "Logical CRTC does not match the requested desktop\n"); goto done;
    }
    Atom type;
    int format;
    unsigned long count, remaining;
    if (XGetWindowProperty(d, root, XInternAtom(d, "_NET_CLIENT_LIST", False), 0, 4096,
                           False, XA_WINDOW, &type, &format, &count, &remaining, &data) != Success ||
        type != XA_WINDOW || format != 32 || remaining) {
        // No EWMH shell (e.g. Xvfb CI). There is no LXQt layout to refresh.
        result = 0; goto done;
    }
    connection = xcb_connect(NULL, NULL);
    if (xcb_connection_has_error(connection)) { fprintf(stderr, "Cannot open X11 notification connection\n"); goto done; }
    CrtcEvent event = { .type = (uint8_t)(base + RRNotify), .subtype = RRNotify_CrtcChange,
        .timestamp = (uint32_t)active->timestamp, .window = (uint32_t)root,
        .crtc = (uint32_t)active_id, .mode = (uint32_t)active->mode,
        .rotation = active->rotation, .x = active->x, .y = active->y,
        .width = active->width, .height = active->height };
    Window *windows = (Window *)data;
    Window desktop = None;
    int notified = 0;
    for (unsigned long i = 0; i < count; i++) {
        XClassHint hint = {0};
        if (!XGetClassHint(d, windows[i], &hint)) continue;
        int is_desktop = hint.res_class && hint.res_name &&
            !strcmp(hint.res_class, "pcmanfm-qt") && !strcmp(hint.res_name, "pcmanfm-qt");
        int is_panel = hint.res_class && !strcmp(hint.res_class, "lxqt-panel");
        if (hint.res_class) XFree(hint.res_class);
        if (hint.res_name) XFree(hint.res_name);
        // File-manager windows share the same Qt connection; target only the
        // desktop window, never touch their geometry or close/reopen them.
        if (is_desktop) {
            char *name = NULL;
            is_desktop = XFetchName(d, windows[i], &name) && name && !strncmp(name, "pcmanfm-desktop", 15);
            if (name) XFree(name);
        }
        if (!is_desktop && !is_panel) continue;
        xcb_void_cookie_t cookie = xcb_send_event_checked(connection, 0, (xcb_window_t)windows[i],
                                                          XCB_EVENT_MASK_NO_EVENT, (const char *)&event);
        xcb_generic_error_t *error = xcb_request_check(connection, cookie);
        if (error) { free(error); fprintf(stderr, "LXQt notification was rejected\n"); goto done; }
        if (is_desktop) desktop = windows[i];
        notified++;
    }
    // Wait for the desktop's Qt geometryChanged handler, not a forced XResizeWindow.
    // Qt must update QScreen too, otherwise it keeps scaling the wallpaper to the old size.
    if (desktop) {
        int ready = 0;
        for (int i = 0; i < 100; i++) {
            XWindowAttributes attr;
            if (XGetWindowAttributes(d, desktop, &attr) && attr.width == width && attr.height == height) { ready = 1; break; }
            usleep(20000);
        }
        if (!ready) { fprintf(stderr, "LXQt desktop did not adopt the current resolution\n"); goto done; }
    }
    printf("LXQt geometry refreshed: %dx%d, %d shell windows notified\n", width, height, notified);
    result = 0;
done:
    if (data) XFree(data);
    if (connection) xcb_disconnect(connection);
    if (active) XRRFreeCrtcInfo(active);
    if (res) XRRFreeScreenResources(res);
    XCloseDisplay(d);
    return result;
}
