# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["mlx-whisper"]
# ///
"""Improve older Family Tapes transcripts from the command line (Apple chips only).

  uv run transcribe.py ~/Downloads/FamilyTapes [--list] [T0004-A ...]

Close the Family Tapes tab first: an open tab keeps its own copy and can write the old text back.
Recordings are only read. The old transcript is kept as PreviousTranscript. Safe to stop and rerun.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path

MODEL = "mlx-community/whisper-large-v3-turbo"

def samples(wav, start, end):
    """Mono 16 kHz audio with quiet passages lifted, like the browser version. The file is not changed."""
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-ss", str(start / 44100), "-t", str((end - start) / 44100), "-i", str(wav),
        "-af", "highpass=f=60,dynaudnorm=f=500:g=31:m=20", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32)

def recognize(audio):
    import mlx_whisper
    # Keep faint speech: no silence filter. Each window stands alone so one mistake cannot spread.
    return mlx_whisper.transcribe(audio, path_or_hf_repo=MODEL, language="en", condition_on_previous_text=False, no_speech_threshold=None)["segments"]

def lines(segments):
    out = []
    for s in segments:
        text = re.sub(r"\b(.{2,60}?)(?:[\s,.!?]+\1\b){7,}", r"\1 [possible Whisper loop truncated]", s["text"].strip(), flags=re.I)
        if re.search(r"\w", text):
            out.append(f"[{int(s['start'] // 60):02d}:{int(s['start'] % 60):02d}] {text}")
    return "\n".join(out)

def old(d):
    return d.get("TranscriptModel") != "large"

def improve(path, listen=lambda wav, a, b: recognize(samples(wav, a, b))):
    before = path.read_text(encoding="utf-8")
    d = json.loads(before)
    start = d.get("TrimStartFrame") or d.get("StartFrame") or 0
    end = d.get("TrimEndFrame") or d.get("EndFrame") or round(d["Seconds"] * 44100)
    text = lines(listen(path.with_suffix(".wav"), start, end))
    if path.read_text(encoding="utf-8") != before:
        return "changed meanwhile, left alone"
    was = d.get("Transcript") or ""
    if text and was and text != was:
        d.setdefault("PreviousTranscript", was)
    d["Transcript"], d["TranscriptModel"] = text or was, "large"
    temp = path.with_suffix(".json.tmp")
    temp.write_text(json.dumps(d, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(temp, path)
    return f"{len(text.splitlines())} lines"

def main(args):
    if not args or args[0].startswith("-"):
        sys.exit(__doc__)
    root, listing, only = Path(args[0]).expanduser(), "--list" in args, [a for a in args[1:] if a != "--list"]
    todo = []
    for path in sorted(root.glob("T*/T*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        if (path.stem in only) if only else old(d):
            if "Segments" in d: print(path.stem, "is split into parts: improve it in the browser")
            elif path.with_suffix(".wav").exists(): todo.append((path, d))
    print(f"{len(todo)} to improve, {sum(d['Seconds'] for _, d in todo) / 60:.0f} minutes of audio")
    for path, d in todo:
        if listing:
            print(" ", path.stem, d.get("Title") or "no title")
            continue
        if next(root.glob("T*/*.crswap"), None):
            sys.exit("A recording is in progress. Run this again when it is saved.")
        began = time.time()
        print(path.stem, d.get("Title") or "no title", "...", flush=True)
        print("  ", improve(path), f"in {time.time() - began:.0f}s", flush=True)

if __name__ == "__main__":
    main(sys.argv[1:])
