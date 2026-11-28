# Little Tracks

Turn one long YouTube video or MP3 into numbered, card-ready tracks for a Yoto Make Your Own card.
Live at https://tools.robbiehickey.com/little-tracks/

Everything except the YouTube download runs in the browser: decoding, the waveform editor,
frame-accurate MP3 cuts (no re-encode), the zip/folder export, and card art/printing.

**From a YouTube video** calls the passcode-protected yt-dlp service on the NAS
(`ytdl.robbiehickey.com`, source in `nas-ops/ytdlp-api`). The page asks for the passcode once
and remembers it in that browser. The song list comes from the video's chapters, then
timestamps in its description, then a list of song names under a "Songs:"-style heading.

To test against a local copy of the service, set `localStorage['little-tracks:dl-base']`
(for example to `http://127.0.0.1:18767`) and serve this folder from `http://127.0.0.1:8765`,
which the service allows as an origin.
