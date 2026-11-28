# Little Tracks

Turn one long video or MP3 into numbered, card-ready tracks for a Yoto Make Your Own card.
Live at https://tools.robbiehickey.com/little-tracks/ — everything runs in the browser.

## Local helper (adds "From a YouTube video")

```bash
python3 little-tracks/helper.py
```

Opens http://127.0.0.1:8765/ with the same page plus a YouTube box: yt-dlp downloads the audio as MP3
and the page starts you off with a song list from the video's chapters, timestamps in its description,
or song names in its description (then you tap along to place them). It also grabs the thumbnail for
the card picture.

Needs `yt-dlp` and `ffmpeg` on PATH. If downloads start failing, run `brew upgrade yt-dlp`.
Downloads are cached in `$TMPDIR/tracksplit-yt/`.

Check: `python3 little-tracks/test_helper.py`
