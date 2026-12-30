// Native Xvfb test: emulate LXQt's windows and consume the actual RandR event.
#include <X11/Xlib.h>
#include <X11/Xatom.h>
#include <X11/Xutil.h>
#include <X11/extensions/Xrandr.h>
#include <assert.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/wait.h>
#include <unistd.h>

static Window window(Display *d, Window root, const char *name, const char *cls) {
    Window w = XCreateSimpleWindow(d, root, 0, 0, 640, 480, 0, 0, 0);
    XClassHint hint = { (char *)cls, (char *)cls };
    XSetClassHint(d, w, &hint); XStoreName(d, w, name); XMapWindow(d, w);
    return w;
}

int main(int argc, char **argv) {
    assert(argc == 2);
    Display *d = XOpenDisplay(NULL);
    assert(d);
    Window root = DefaultRootWindow(d);
    int base, errors;
    assert(XRRQueryExtension(d, &base, &errors));
    XWindowAttributes attr;
    assert(XGetWindowAttributes(d, root, &attr));
    int width = attr.width, height = attr.height;
    Window windows[] = { window(d, root, "pcmanfm-desktop0", "pcmanfm-qt"),
        window(d, root, "LXQt Panel", "lxqt-panel"),
        window(d, root, "Keep this folder open", "pcmanfm-qt") };
    XChangeProperty(d, root, XInternAtom(d, "_NET_CLIENT_LIST", False), XA_WINDOW, 32,
                    PropModeReplace, (unsigned char *)windows, 3);
    XSync(d, False);
    pid_t child = fork();
    assert(child >= 0);
    if (!child) {
        char w[16], h[16];
        snprintf(w, sizeof(w), "%d", width); snprintf(h, sizeof(h), "%d", height);
        execl(argv[1], argv[1], w, h, NULL); _exit(127);
    }
    int status = 0, notified = 0, exited = 0;
    for (int tick = 0; tick < 250; tick++) {
        while (XPending(d)) {
            XEvent event; XNextEvent(d, &event);
            if (event.type != base + RRNotify) continue;
            XRRCrtcChangeNotifyEvent *change = (XRRCrtcChangeNotifyEvent *)&event;
            assert(change->subtype == RRNotify_CrtcChange);
            assert(change->send_event);
            assert(change->width == (unsigned)width && change->height == (unsigned)height);
            assert(change->window == root && change->mode != None);
            notified++;
            XMoveResizeWindow(d, windows[0], 0, 0, width, height);
            XMoveResizeWindow(d, windows[1], 0, height - 32, width, 32);
            XFlush(d);
        }
        if (waitpid(child, &status, WNOHANG) == child) { exited = 1; break; }
        usleep(20000);
    }
    if (!exited) { kill(child, SIGKILL); waitpid(child, &status, 0); }
    assert(exited && WIFEXITED(status) && WEXITSTATUS(status) == 0);
    assert(notified == 2); // Only desktop/panel, not the folder window.
    assert(XGetWindowAttributes(d, windows[0], &attr) && attr.width == width && attr.height == height);
    assert(XGetWindowAttributes(d, windows[2], &attr) && attr.width == 640 && attr.height == 480);
    child = fork(); assert(child >= 0);
    if (!child) { execl(argv[1], argv[1], "320", "320", NULL); _exit(127); }
    waitpid(child, &status, 0);
    assert(WIFEXITED(status) && WEXITSTATUS(status) != 0);
    XCloseDisplay(d);
    puts("desktop-sync native: real CRTC event, shell-only delivery, unchanged folder window and stale-size rejection passed");
    return 0;
}
