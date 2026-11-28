#!/usr/bin/env python3
"""Little Tracks local helper: adds "From a YouTube video" to the Little Tracks page.

    python3 little-tracks/helper.py [--port 8765] [--no-open]

Serves index.html next to it on 127.0.0.1 (the same page as tools.robbiehickey.com/little-tracks/)
and lets it download YouTube audio with yt-dlp, returning a starting track list taken from the
video's chapters or description. Needs yt-dlp and ffmpeg on PATH. Stdlib only.
"""
import argparse
import json
import os
import shutil
import time
import re
import subprocess
import tempfile
import threading
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
PAGE = HERE / "index.html"
JOBS = {}  # job id -> {"stage", "pct", "result" | "error"}; ponytail: never pruned, fine for a local session
CACHE = Path(tempfile.gettempdir()) / "tracksplit-yt"
YT_HOSTS = ("youtube.com", "youtu.be")
TIME = r"(\d{1,2}:\d{2}(?::\d{2})?)"


def fmt(sec):
    sec = int(round(sec))
    h, rest = divmod(sec, 3600)
    m, s = divmod(rest, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def tracklist(info):
    """Best starting track list from a yt-dlp info dict, as (text, source).

    Prefers chapters, then description lines with timestamps, then a list of names under a
    "Songs included:"-style heading (no times: the page then lets you tap along to place them).
    """
    chapters = info.get("chapters") or []
    if len(chapters) >= 2:
        return "".join(f"{fmt(c['start_time'])} {c['title'].strip()}\n" for c in chapters), "chapters"
    lines = [line.strip() for line in (info.get("description") or "").splitlines()]
    timed = []
    for line in lines:
        m = re.search(TIME, line)
        title = m and (line[:m.start()] + " " + line[m.end():]).strip(" -–—|:.,)([]\t")
        if title:
            timed.append(f"{m.group(1)} {title}")
    if len(timed) >= 2:
        return "\n".join(timed) + "\n", "description-times"
    for i, line in enumerate(lines):
        if line.endswith(":") and re.search(r"\b(songs?|tracks?|track ?list|set ?list|includ\w*)\b", line, re.I):
            names = []
            for x in lines[i + 1:]:
                if not x:
                    if names:
                        break
                    continue
                if len(x) > 80 or "http" in x or x.startswith("#"):
                    break
                names.append(x)
            if len(names) >= 2:
                return "\n".join(names) + "\n", "description-names"
    return "", None


def update_ytdlp():
    """Upgrade yt-dlp: through Homebrew if Homebrew installed it, else yt-dlp's own updater."""
    exe = os.path.realpath(shutil.which("yt-dlp") or "")
    brew = shutil.which("brew")
    cmd = [brew, "upgrade", "yt-dlp"] if brew and "/Cellar/" in exe else ["yt-dlp", "-U"]
    try:
        ok = subprocess.run(cmd, capture_output=True, timeout=600).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        ok = False
    CACHE.mkdir(exist_ok=True)
    (CACHE / ".yt-dlp-updated").touch()
    print("yt-dlp update:", "ok" if ok else "failed", flush=True)
    return ok


def update_daily():
    stamp = CACHE / ".yt-dlp-updated"
    if not stamp.exists() or time.time() - stamp.stat().st_mtime > 86400:
        threading.Thread(target=update_ytdlp, daemon=True).start()


def fetch(url, job, retry=True):
    """Download url's audio, updating job["stage"]/job["pct"] as it goes. Returns the result dict.

    YouTube changes often break older yt-dlp versions, so one failure triggers an upgrade and a retry.
    """
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or not any(host == h or host.endswith("." + h) for h in YT_HOSTS):
        raise ValueError("That doesn't look like a YouTube link.")
    CACHE.mkdir(exist_ok=True)
    with tempfile.TemporaryFile("w+") as errf:
        proc = subprocess.Popen(
            ["yt-dlp", "--no-playlist", "-x", "--audio-format", "mp3", "--write-info-json", "--no-simulate",
             "--write-thumbnail", "--convert-thumbnails", "jpg",
             "--newline", "--progress", "--progress-template", "download:PCT %(progress._percent_str)s",
             "--print", "after_move:ID %(id)s", "-o", str(CACHE / "%(id)s.%(ext)s"), url],
            stdout=subprocess.PIPE, stderr=errf, text=True,
        )
        vid = None
        for line in proc.stdout:
            word, _, rest = line.strip().partition(" ")
            if word == "PCT":
                try:
                    job["pct"] = float(re.sub(r"\x1b\[[0-9;]*m", "", rest).strip().rstrip("%"))
                except ValueError:
                    pass
                if job["pct"] >= 100:
                    job["stage"] = "convert"
            elif word == "ID":
                vid = rest
        proc.wait(timeout=1800)
        errf.seek(0)
        if proc.returncode or not vid:
            err = (errf.read().strip().splitlines() or ["yt-dlp failed"])[-1]
            if retry and update_ytdlp():
                job.update(stage="download", pct=0)
                return fetch(url, job, retry=False)
            raise RuntimeError(f"{err} (if YouTube changed something, `brew upgrade yt-dlp` usually fixes it)")
    job["stage"] = "tracks"
    info = json.loads((CACHE / f"{vid}.info.json").read_text())
    text, source = tracklist(info)
    thumb = f"/api/audio/{vid}.jpg" if (CACHE / f"{vid}.jpg").is_file() else None
    return {"title": info.get("title") or vid, "tracks": text, "source": source, "audio": f"/api/audio/{vid}.mp3", "thumb": thumb}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, obj, code=200):
        self.send(code, json.dumps(obj).encode(), "application/json")

    def local_only(self):
        """Refuse requests from other sites (Origin) or via DNS rebinding (Host)."""
        ok = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
        origin = self.headers.get("Origin")
        if self.headers.get("Host", "") not in ok or (origin and urlparse(origin).netloc not in ok):
            self.send_json({"error": "forbidden"}, 403)
            return False
        return True

    def do_GET(self):
        if not self.local_only():
            return
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            return self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        if path == "/api/helper":
            return self.send_json({"youtube": True})
        m = re.fullmatch(r"/api/job/([0-9a-f]+)", path)
        if m and m[1] in JOBS:
            return self.send_json(JOBS[m[1]])
        m = re.fullmatch(r"/api/audio/([\w-]+\.(mp3|jpg))", path)
        if m and (CACHE / m[1]).is_file():
            return self.send(200, (CACHE / m[1]).read_bytes(), "audio/mpeg" if m[2] == "mp3" else "image/jpeg")
        self.send_json({"error": "not found"}, 404)

    def do_POST(self):
        if not self.local_only():
            return
        if urlparse(self.path).path != "/api/youtube":
            return self.send_json({"error": "not found"}, 404)
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        except ValueError:
            return self.send_json({"error": "bad request"}, 400)
        url = str(body.get("url", "")).strip()
        jid = uuid.uuid4().hex
        job = JOBS[jid] = {"stage": "download", "pct": 0}

        def run():
            try:
                job.update(result=fetch(url, job), stage="done")
            except Exception as e:  # report every failure to the page instead of leaving it polling
                job.update(error=str(e), stage="error")

        threading.Thread(target=run, daemon=True).start()
        self.send_json({"job": jid})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-open", action="store_true", help="don't open a browser")
    a = ap.parse_args()
    if not PAGE.is_file():
        raise SystemExit(f"can't find the page at {PAGE}")
    update_daily()
    url = f"http://127.0.0.1:{a.port}/"
    server = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    print("Little Tracks helper:", url, flush=True)
    if not a.no_open:
        webbrowser.open(url)
    server.serve_forever()


if __name__ == "__main__":
    main()
