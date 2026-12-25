"""A make-believe tablet for the walk-throughs: it is turned, and touched with one finger or more."""
import math
import time


# The angles it would report, from R = Z(alpha) X(beta) Y(gamma) as the web defines them
def angles(heading, pitch, screen, roll=0):
    """For a device whose back points `heading` degrees to the right of north and `pitch` up, while the page is shown turned by `screen` degrees."""
    h, p, t = (math.radians(v) for v in (heading, pitch + 0.01, screen + roll + 0.01))      # exactly upright, the three angles have no single answer
    f = (math.sin(h) * math.cos(p), math.cos(h) * math.cos(p), math.sin(p)); u = (-math.sin(h) * math.sin(p), -math.cos(h) * math.sin(p), math.cos(p))
    r = (f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0])
    x = [r[i] * math.cos(t) + u[i] * math.sin(t) for i in range(3)]; y = [-r[i] * math.sin(t) + u[i] * math.cos(t) for i in range(3)]; z = [-v for v in f]
    if z[2] > 0:
        a, b, g = math.atan2(-y[0], y[1]), math.asin(max(-1, min(1, y[2]))), math.atan2(-x[2], z[2])
    else:
        a, b, g = math.atan2(y[0], -y[1]), -math.asin(max(-1, min(1, y[2]))), math.atan2(x[2], -z[2])
        b += math.pi if b < 0 else -math.pi
    a, b, g = math.degrees(a) % 360, math.degrees(b), math.degrees(g)
    return {"alpha": a if a < 360 else 0, "beta": b - 360 if b >= 180 else b, "gamma": min(g, 89.9999)}


class Tablet:
    def __init__(self, context, page, width, height, screen):
        self.cdp, self.screen = context.new_cdp_session(page), screen
        kind = {0: "portraitPrimary", 90: "landscapePrimary", 270: "landscapeSecondary"}[screen]
        self.cdp.send("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": True, "screenOrientation": {"type": kind, "angle": screen}})

    def turn(self, heading, pitch=0, roll=0):
        self.cdp.send("DeviceOrientation.setDeviceOrientationOverride", angles(heading, pitch, self.screen, roll))

    def fingers(self, kind, *points):
        """Fingers come down, move or are lifted: [(which, x, y), ...]. touchEnd lifts the ones it names, or all."""
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": n} for n, x, y in points]})

    def pinch(self, start, end, at=(190, 260), rest=()):
        """Two fingers come down one after the other, `start` pixels apart, move until they are `end` apart, and are lifted. `rest`: fingers that lie on the glass meanwhile."""
        pair = lambda d: (*rest, (1, at[0] - d / 2, at[1]), (2, at[0] + d / 2, at[1]))
        self.fingers("touchStart", *pair(start)[:-1]); time.sleep(0.04); self.fingers("touchStart", *pair(start))
        for n in range(1, 13):
            self.fingers("touchMove", *pair(start + (end - start) * n / 12)); time.sleep(0.016)
        first, second = pair(end)[-2:]; self.fingers("touchEnd", second); time.sleep(0.02)
        slipped = (1, first[1] - 12, first[2] + 9); self.fingers("touchMove", *rest, slipped); self.fingers("touchEnd", slipped)      # the last finger slips a little as it is lifted
