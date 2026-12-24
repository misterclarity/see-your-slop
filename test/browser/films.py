"""Taking films apart, for the walk-throughs that let the page make some.

ffmpeg and ffprobe read the films; they know nothing of how the page writes them. And a film whose every picture and every
sound is known beforehand, to be made by the page's film maker, so that each can be looked for in the file.
"""
import array
import json
import math
import operator
import shutil
import subprocess
import sys

RATE = 48000
if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
    sys.exit("This needs ffmpeg and ffprobe, to take the films apart.")


def run(*args):
    return subprocess.run(args, capture_output=True)


def about(path):
    """What ffprobe says of it: the picture's stream, the sound's, and whether anything was wrong with it."""
    got = run("ffprobe", "-v", "error", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration,start_time,sample_rate,channels", "-of", "json", str(path))
    streams = {s["codec_type"]: s for s in json.loads(got.stdout or "{}").get("streams", [])}
    told = run("ffmpeg", "-v", "error", "-i", str(path), "-f", "null", "-")
    return streams.get("video", {}), streams.get("audio", {}), (got.stderr + told.stderr).decode()[:300]


def pictures(path, w=320, h=180):
    raw = run("ffmpeg", "-v", "error", "-i", str(path), "-vf", f"scale={w}:{h}:flags=area", "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo", "-").stdout
    return [raw[at:at + w * h * 3] for at in range(0, len(raw) - w * h * 3 + 1, w * h * 3)]


def times(path):
    return [float(t.strip(",")) for t in run("ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", str(path)).stdout.decode().split()]


def sound(path):
    out = array.array("f")
    out.frombytes(run("ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-").stdout)
    return out


def alike(a, b):
    return sum(map(operator.mul, a, b)) / math.sqrt(sum(map(operator.mul, a, a)) * sum(map(operator.mul, b, b)) + 1e-12)


def late(got, want, at, long=2400, most=2600):
    """By how many samples what is heard comes later than what was put in, looked for around one place, and how alike they are then."""
    piece = want[at:at + long]
    return max((alike(piece, got[at + k:at + k + long]), k) for k in range(-min(most, at), most + 1, 1))[::-1]


def apart(a, b):
    """How much two pictures differ, on average, 0 to 255."""
    return sum(map(abs, map(operator.sub, a, b))) / len(a)


# ---- the film maker by itself. Each picture has its number in it, in squares: red is 1 and black is 0. The sound is a tone that rises, with a click every half second
MADE = """async ({ seconds = 3, fps = 30, stopAt = 0 }) => {
  const film = await import("/film.js"), width = 640, height = 360, many = Math.round(seconds * fps), sound = new Float32Array(Math.round(many / fps * film.RATE)), told = [], stop = new AbortController();
  let turn = 0, begun = 0, ended = 0;
  for (let i = 0; i < sound.length; i++) { const t = i / film.RATE; turn += (220 + 60 * t) / film.RATE * 2 * Math.PI; sound[i] = t < 0.4 ? 0 : 0.25 * Math.sin(turn) + (((t * 2) % 1) < 0.01 ? 0.5 * Math.sin(turn * 9) : 0); }
  const open = () => { begun++; return { many, fps, sound, end() { ended++; }, draw(k, g) {
    if (k && k === stopAt) stop.abort();
    g.fillStyle = "#f3efe6"; g.fillRect(0, 0, width, height);
    for (let b = 0; b < 12; b++) { g.fillStyle = k >> b & 1 ? "#c6322b" : "#262426"; g.fillRect(width * (0.04 + b * 0.078), height * 0.1, width * 0.06, height * 0.2); }
    g.fillStyle = "#2f7d4f"; g.fillRect(width * k / many, height * 0.5, width * 0.05, height * 0.4);
  } }; };
  try {
    const made = await film.makeFilm({ open, width, height, signal: stop.signal, progress: (done, left) => told.push(done) });
    const b = new Uint8Array(await made.film.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return { name: made.name, seconds: made.seconds, kinds: made.kinds, seen: made.seen, type: made.film.type, rises: told.every((v, i) => !i || v >= told[i - 1] || v === 0), done: told[told.length - 1], begun, ended, data: btoa(s) };
  } catch (e) { return { code: e.code, begun, ended }; }
}"""
def known(seconds):
    out, turn = array.array("f"), 0.0
    for i in range(round(seconds * RATE)):
        t = i / RATE; turn += (220 + 60 * t) / RATE * 2 * math.pi
        out.append(0.0 if t < 0.4 else 0.25 * math.sin(turn) + (0.5 * math.sin(turn * 9) if (t * 2) % 1 < 0.01 else 0.0))
    return out
def number(picture, w=320):
    n = 0
    for b in range(12):
        k = (36 * w + int(w * (0.04 + b * 0.078 + 0.03))) * 3
        n |= (picture[k] > 110 and picture[k + 1] < 100) << b
    return n


def judge(check, what, got, kinds, missing=(), seen=("good",), seconds=3, fps=30):
    """Whether the film that was made with MADE is as it should be. `got` is what MADE gave, with the film's `path`; `seen` is what the page may say of it after looking it over."""
    if "path" not in got:
        check(False, f"{what}: there is a film", got)
        return
    video, audio, wrong = about(got["path"]); shown = [number(p) for p in pictures(got["path"])]; at = times(got["path"]); there = [k for k in range(round(seconds * fps)) if k not in missing]
    check(got["seen"] in seen and got["seconds"] == seconds and got["kinds"] == kinds and got["ended"] == got["begun"] and got["rises"] and got["done"] == 1, f"{what}: it says what it has made", {k: v for k, v in got.items() if k != "path"})
    check(not wrong and (video.get("width"), video.get("height")) == (640, 360) and abs(float(video.get("duration", 0)) - seconds) < 0.001 and abs(float(audio.get("duration", 0)) - seconds) < 0.03 and audio.get("channels") == 2, f"{what}: another program can read it, and it is as long as it was", [wrong, video, audio])
    check(shown == there, f"{what}: every picture is the one that was drawn", [k for k in zip(shown, there) if k[0] != k[1]][:6] or len(shown))
    check(all(abs(t - k / fps) < 0.002 for t, k in zip(at, there)), f"{what}: and is seen at its moment", at[:4])
    heard, want = sound(got["path"]), known(seconds); off = [late(heard, want, round(s * RATE) - 300) for s in (0.5, 1.5, 2.5)]
    check(all(abs(k) <= 2 and much > 0.97 for k, much in off), f"{what}: the sound is in step with them, to a sample or two", off)
