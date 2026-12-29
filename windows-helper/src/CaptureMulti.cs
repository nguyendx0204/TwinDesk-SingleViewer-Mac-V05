// TwinDesk — Copyright (C) 2026 inukaasith, Erdoğan Yeşil. GPL-3.0, see LICENSE.
// Capture with several watched sides, for Multi-device (docs/multi-device.md, docs/mesh.md "Shared
// layout"): built into macshare-winhelper-multi.exe only (build.cmd, /define:MULTI), which the mesh app
// starts (windows/mesh/helper.js). Each side of this PC can lead to another device: the edge push is
// summed per side, and the edge and return events say which side. In macshare-winhelper.exe (no MULTI)
// this file is empty and Capture.cs keeps its one-side versions of these members.
#if MULTI
using System;
using System.Collections.Generic;
using System.Drawing;

namespace MacShare
{
    partial class Capture
    {
        // Sides of this PC whose outer edge is watched for a crossing (kvmConfig sides; each one leads
        // to another device). The first one is also Side: the file-drag strip (DropEdge) uses it.
        public readonly List<string> Sides = new List<string>();
        public string Side { get { return Sides.Count > 0 ? Sides[0] : null; } }

        // edge push (home) per watched side, and the return edge (driven)
        class EdgePush { public double Amount; public DateTime Last, Since; }
        readonly Dictionary<string, EdgePush> pushes = new Dictionary<string, EdgePush>();
        // The return watch (this PC is driven): every side that has a device behind it, the push per side.
        readonly List<string> retSides = new List<string>();
        readonly Dictionary<string, EdgePush> retPushes = new Dictionary<string, EdgePush>();
        bool retArmed; double retResistance;
        Point injectedPrevious; DateTime injectedPreviousAt;
        int viewerInjectedCount, viewerRawCount;
        bool viewerAbsoluteMotion;
        void ViewerCapturedMotion(Native.MSLLHOOKSTRUCT m, ref int dx, ref int dy)
        {
            if (!SingleViewerEscape || (m.flags & Native.LLMHF_INJECTED) == 0) return;
            // Absolute remote tools repeat screen coordinates after our pointer park.
            // A large injected displacement switches this capture to coordinate deltas.
            DateTime now = DateTime.UtcNow;
            bool nearPark = Math.Abs(dx) <= StalePx && Math.Abs(dy) <= StalePx;
            if (!viewerAbsoluteMotion && nearPark) return;
            int mx = m.pt.x - injectedPrevious.X, my = m.pt.y - injectedPrevious.Y;
            // An absolute tool can recenter while a relative mouse is moving.
            // Never treat the jump between coordinate systems as a mouse stroke.
            bool continuous = viewerAbsoluteMotion && (now - injectedPreviousAt).TotalMilliseconds <= 1000
                && Math.Abs(mx) <= StalePx && Math.Abs(my) <= StalePx;
            if (!continuous && nearPark) { viewerAbsoluteMotion = false; return; }
            viewerAbsoluteMotion = true;
            dx = continuous ? mx : 0;
            dy = continuous ? my : 0;
            injectedPrevious = new Point(m.pt.x, m.pt.y); injectedPreviousAt = now;
        }
        Point viewerSample; bool viewerSampled; DateTime viewerMovedAt;
        bool HomeEdge(int x, int y, string side)
        {
            if (!SingleViewerEscape) return Screens.OnOuterEdge(x, y, side);
            foreach (Rectangle m in Screens.All())
                if (m.Contains(x, y)) return side == "right" ? x >= m.Right - 2 : side == "left" ? x <= m.Left + 1 :
                    side == "top" ? y <= m.Top + 1 : side == "bottom" && y >= m.Bottom - 2;
            return false;
        }
        public string ViewerEdgeStatus() { Native.POINT p; Native.GetCursorPos(out p); EdgePush e; pushes.TryGetValue("right", out e); return "viewer=" + SingleViewerEscape + " armed=" + EmergencyActive + " drive=" + DriveOther + " capturing=" + capturing + " return=" + retArmed + " sides=" + string.Join(",", Sides.ToArray()) + " cursor=" + p.x + "," + p.y + " right=" + HomeEdge(p.x,p.y,"right") + " injected=" + viewerInjectedCount + " raw=" + viewerRawCount + " buttons=" + AnyButtonDown() + " push=" + (e == null ? "none" : e.Amount.ToString()) + " secure=" + secure; }
        string viewerApproach;
        void ViewerPush(int x, int y, ref int dx, ref int dy)
        {
            if (dx != 0 || dy != 0)
            {
                viewerApproach = null;
                double best = 0;
                foreach (string side in Sides)
                {
                    double speed = Screens.Outward(side, dx, dy);
                    if (speed > best && HomeEdge(x, y, side)) { viewerApproach = side; best = speed; }
                }
            }
            if (viewerApproach == null || !HomeEdge(x, y, viewerApproach)) return;
            if (viewerApproach == "right") dx = Math.Max(dx, 4);
            if (viewerApproach == "left") dx = Math.Min(dx, -4);
            if (viewerApproach == "top") dy = Math.Min(dy, -4);
            if (viewerApproach == "bottom") dy = Math.Max(dy, 4);
        }
        void SingleViewerCursorTick()
        {
            if (!SingleViewerEscape || !EmergencyActive || !DriveOther || capturing || retArmed)
            { viewerSampled = false; return; }
            Native.POINT p; Native.GetCursorPos(out p);
            DateTime now = DateTime.UtcNow;
            if (!viewerSampled) { viewerSample = new Point(p.x, p.y); viewerSampled = true; viewerMovedAt = DateTime.MinValue; return; }
            int dx = p.x - viewerSample.X, dy = p.y - viewerSample.Y;
            if (dx != 0 || dy != 0) viewerMovedAt = now;
            viewerSample = new Point(p.x, p.y);
            // A recent approach to the boundary gives absolute remote pointers
            // time to satisfy dwell even when their final coordinate is clamped.
            if ((now - viewerMovedAt).TotalMilliseconds > 300) return;
            ViewerPush(p.x, p.y, ref dx, ref dy);
            FeedHomeMove(dx, dy, p);
        }
        // Remote desktop tools commonly inject absolute moves, which Raw Input
        // intentionally ignores. Only Single Viewer opts into this hook path.
        bool SingleViewerInjectedMove(Native.MSLLHOOKSTRUCT m)
        {
            viewerInjectedCount++;
            if (!SingleViewerEscape || !EmergencyActive || !DriveOther || capturing || retArmed)
            { injectedPreviousAt = DateTime.MinValue; return false; }
            DateTime now = DateTime.UtcNow;
            int dx = 0, dy = 0;
            if ((now - injectedPreviousAt).TotalMilliseconds <= 300)
            {
                dx = m.pt.x - injectedPrevious.X; dy = m.pt.y - injectedPrevious.Y;
                // Absolute tools can repeat the clamped boundary coordinate.

            }
            injectedPrevious = new Point(m.pt.x, m.pt.y); injectedPreviousAt = now;
            Native.POINT current; Native.GetCursorPos(out current);
            Point clamped = Screens.Clamp(m.pt.x, m.pt.y, current.x, current.y);
            ViewerPush(clamped.X, clamped.Y, ref dx, ref dy);
            FeedHomeMove(dx, dy, new Native.POINT(clamped.X, clamped.Y));
            return capturing;
        }

        // Watches these sides (valid names only, no repeats). Empty: no edge crossing.
        public void SetSides(IEnumerable<string> list)
        {
            Sides.Clear();
            foreach (string s in list)
                if ((s == "left" || s == "right" || s == "top" || s == "bottom") && !Sides.Contains(s)) Sides.Add(s);
        }

        // The watched side whose outer edge the point is on (null: none).
        string EdgeAt(int x, int y)
        {
            foreach (string s in Sides) if (Screens.OnOuterEdge(x, y, s)) return s;
            return null;
        }

        public void Begin(bool mouse, bool keys)
        {
            Begin(mouse, keys, null);
        }

        // edge: the side that was crossed (null: the pointer's own edge, or none), for the animation.
        public void Begin(bool mouse, bool keys, string edge)
        {
            if (capturing) { bool more = keys && !capKeys; capMouse = mouse; capKeys = keys; if (more) KeysFirst(); return; }
            viewerApproach = null; viewerSampled = false; viewerAbsoluteMotion = false;
            mouseArrivalGuard = false;
            capturing = true; capMouse = mouse; capKeys = keys;
            CrossingReset();
            heldVks.Clear(); heldButtons.Clear();
            hkPending = 0; hkRemote.Clear();
            Touch();
            if (mouse)
            {
                Native.POINT p;
                Native.GetCursorPos(out p);
                saved = new Point(p.x, p.y);
                // Leaving: the animation where it goes, then the pointer hides and stays put for
                // the eye (it is parked in the middle only to measure motion).
                if (Flash != null) Flash.Play(saved, edge ?? EdgeAt(p.x, p.y), true);
                HideCursor.Hide();
                // Park in the middle so outward motion isn't clamped by the screen edge.
                parked = Screens.Center();
                parkedAt = DateTime.UtcNow;
                parkPad.Cover(parked);
                Native.SetCursorPos(parked.X, parked.Y);
            }
            pushes.Clear();
            lastCross = DateTime.UtcNow; arrivalSide = null;
            KeysFirst();
        }

        // side == null: put the pointer back where capture began.
        public void Stop(string side, double offset)
        {
            // Not capturing here can still mean a blank cursor: the agent that hid it may
            // have exited on a desktop change (#473). Shown again only if it is blank, so the
            // other stops (home, a refused take) don't log and retry for nothing.
            if (!capturing) { HideCursor.ShowIfBlank(); return; }
            // Moves the hook already worked out from the parked spot (the middle) are dropped once the
            // pointer is home (MouseArrivalGuard): let through, a fast move threw it back to the middle.
            // Armed before capturing goes off, so the hook never sees one without the other.
            Point p = side != null ? Screens.EdgePoint(side, offset) : saved;
            if (SingleViewerEscape && side != null)
                foreach (Rectangle monitor in Screens.All())
                    if (monitor.Contains(saved))
                    {
                        double fraction = Math.Max(0, Math.Min(1, offset));
                        p = side == "top" || side == "bottom"
                            ? new Point(monitor.Left + (int)Math.Round(fraction * (monitor.Width - 1)), side == "top" ? monitor.Top + 2 : monitor.Bottom - 3)
                            : new Point(side == "left" ? monitor.Left + 2 : monitor.Right - 3, monitor.Top + (int)Math.Round(fraction * (monitor.Height - 1)));
                        break;
                    }
            if (capMouse)
            {
                arrivedAt = p;
                mouseCaptureStoppedAt = unchecked((uint)Environment.TickCount);
                mouseArrivalGuard = true;
            }
            capturing = false;
            CrossingReset();
            // Rule 5: whatever is still held was pressed remotely; its release stays swallowed here.
            uint stopAt = unchecked((uint)Environment.TickCount);
            foreach (uint vk in heldVks) { swallowVks.Add(vk); swallowSeen[vk] = stopAt; }
            foreach (int b in heldButtons) swallowButtons.Add(b);
            heldVks.Clear(); heldButtons.Clear();
            hkPending = 0; hkRemote.Clear(); // a sent hotkey's release is in swallowVks (heldVks) now
            if (capMouse)
            {
                parkPad.Uncover();
                Native.SetCursorPos(p.X, p.Y);
                HideCursor.Show();
                if (Flash != null) Flash.Play(p, side ?? EdgeAt(p.X, p.Y), false); // arriving
            }
            Arrived(side);
        }

        // Watches these sides for the pointer leaving this PC (valid names only, no repeats). Off, or none
        // given: nothing is watched.
        void DisarmForEmergency() { retArmed = false; retSides.Clear(); retPushes.Clear(); pushes.Clear(); WatchLocal(false); }

        public void ArmReturn(bool on, IEnumerable<string> sides, double resistance)
        {
            WatchLocal(on);
            retSides.Clear();
            retPushes.Clear();
            if (on && sides != null)
            {
                foreach (string s in sides)
                    if ((s == "left" || s == "right" || s == "top" || s == "bottom") && !retSides.Contains(s)) retSides.Add(s);
            }
            retArmed = retSides.Count > 0;
            retResistance = resistance;
        }

        void OnRawMove(int dx, int dy)
        {
            viewerRawCount++;
            Watchdog();
            if (capturing) return;
            if (NoteLocal(dx, dy, false)) return;
            Native.POINT p;
            Native.GetCursorPos(out p);
            FeedHomeMove(dx, dy, p);
        }

        void FeedHomeMove(int dx, int dy, Native.POINT p)
        {
            if (retArmed) { FeedReturn(p.x, p.y, dx, dy); return; }
            if (!DriveOther || HoldReturn || (AnyButtonDown() && !AppWindows.Grabbing)) { pushes.Clear(); return; } // Rule 6: no crossing mid-drag
            if (!EdgeAllowed()) { pushes.Clear(); return; } // hold-to-cross: not without the key (Crossing.cs)
            if (PortalStep(new Point(p.x, p.y), dx, dy)) return; // through a cursor portal (Portals.cs)
            foreach (string side in Sides)
            {
                double outward = Screens.Outward(side, dx, dy);
                if (!MayCross(side, outward)) { pushes.Remove(side); continue; }
                if (outward <= 0 || !HomeEdge(p.x, p.y, side) || !InZone(EdgeZones, p.x, p.y, side) || PortalCovers(p.x, p.y, side)) { pushes.Remove(side); continue; }
                DateTime now = DateTime.UtcNow;
                EdgePush e;
                if (!pushes.TryGetValue(side, out e)) { e = new EdgePush(); pushes[side] = e; }
                if ((now - e.Last).TotalMilliseconds > 300) e.Amount = 0;
                e.Last = now;
                if (e.Amount == 0) e.Since = now;
                e.Amount += outward;
                if (e.Amount < ResistancePx || !Dwelt(ResistancePx, e.Since, now)) continue;
                double offset = Screens.Offset(p.x, p.y, side);
                if (SingleViewerEscape)
                    foreach (Rectangle monitor in Screens.All())
                        if (monitor.Contains(p.x, p.y))
                        {
                            offset = side == "top" || side == "bottom"
                                ? (p.x - monitor.Left) / (double)Math.Max(1, monitor.Width - 1)
                                : (p.y - monitor.Top) / (double)Math.Max(1, monitor.Height - 1);
                            break;
                        }
                Begin(true, EdgeKeyboard, side); // start capturing at once so no motion leaks, then tell main
                saved = new Point(p.x, p.y);
                Dictionary<string, object> d = Ev("edge");
                AppWindows.AddMoving(d, true); // a window grabbed with the move key goes over with the pointer (pcapps.js)
                d["offset"] = Math.Round(offset, 4);
                d["side"] = side;
                if (SingleViewerEscape) { d["screenX"] = p.x; d["screenY"] = p.y; }
                d["crossingFlags"] = LocalCrossingBits();
                emit(d);
                return;
            }
        }

        // Injected moves report here too (Injector.Moved): the owner's hand reaches the edge.
        // The return event names the side it left by. Pushes are summed per side; the first side to reach
        // the resistance wins and the watch is off until main arms it again.
        public void FeedReturn(int x, int y, double dx, double dy)
        {
            if (!retArmed || HoldReturn) return;
            if (!ReturnAllowed()) { retPushes.Clear(); return; } // hold-to-cross on the way back (Crossing.cs)
            if (PortalReturnStep(x, y, dx, dy)) return; // came in through a portal: its stretch only (Portals.cs)
            DateTime now = DateTime.UtcNow;
            foreach (string side in retSides)
            {
                double outward = Screens.Outward(side, dx, dy);
                if (!MayCross(side, outward)) { retPushes.Remove(side); continue; }
                if (outward <= 0 || !Screens.OnOuterEdge(x, y, side) || !InZone(ReturnZones, x, y, side)) { retPushes.Remove(side); continue; }
                EdgePush e;
                if (!retPushes.TryGetValue(side, out e)) { e = new EdgePush(); retPushes[side] = e; }
                if ((now - e.Last).TotalMilliseconds > 300) e.Amount = 0;
                e.Last = now;
                if (e.Amount == 0) e.Since = now;
                e.Amount += outward;
                if (e.Amount < retResistance || !Dwelt(retResistance, e.Since, now)) continue;
                retArmed = false;
                retPushes.Clear();
                lastCross = now;
                if (Flash != null) Flash.Play(new Point(x, y), side, true); // leaving this PC for another device
                Dictionary<string, object> d = Ev("return");
                AppWindows.AddMoving(d, false); // a window grabbed with the move key goes over with the pointer (pcapps.js)
                d["offset"] = Math.Round(Screens.Offset(x, y, side), 4);
                d["side"] = side;
                emit(d);
                return;
            }
        }
    }
}
#endif
