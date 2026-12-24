"""Export the album with ffmpeg: much faster than the in-browser encoder.

  python3 export_album.py ~/Downloads/FamilyTapes          # web copy: 128 kbps 01.mp3… + index.html
  python3 export_album.py ~/Downloads/FamilyTapes --full   # 192 kbps "01 Name.mp3" files

Reads album.json and each side's tracks the same way the app does (album entries point at a frame
inside a track), cuts from the original WAVs, and adds a 30 ms fade at each edge so cuts never click.
Writes Album/<name> (web)/ or Album/<name>/, replacing only files an earlier export made.
ponytail: this page is richer than the app's albumPage() (shared player, B-sides); port it there if the in-app export is still used.
"""
import html, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RATE, FADE = 44100, 0.03


def timecode(s):
    return f"{int(s // 60):02d}:{int(s % 60):02d}"


def place(root, item):
    """The app's placeOf(): which track covers item['At'], and its start/end frames."""
    key = item['Key']
    path = root / key[:-2] / f'{key}.json'
    if not path.exists():
        return None
    d = json.loads(path.read_text(encoding='utf-8'))
    start = d.get('TrimStartFrame', d.get('StartFrame', 0))
    last = d.get('TrimEndFrame', d.get('EndFrame', round(d.get('Seconds', 0) * RATE)))
    saved = d.get('Tracks') or [{'Start': c['Frame'], 'Title': c.get('Title', '')} for c in d.get('Chapters', [])]
    tracks = sorted((dict(t) for t in saved if t['Start'] < last), key=lambda t: t['Start'])
    while len(tracks) > 1 and tracks[1]['Start'] <= start:
        tracks.pop(0)
    tracks = tracks or [{'Title': ''}]
    tracks[0]['Start'] = start
    i = max((n for n, t in enumerate(tracks) if t['Start'] <= item['At']), default=-1)
    if i < 0 or item['At'] >= last:
        return None
    end = tracks[i + 1]['Start'] if i + 1 < len(tracks) else last
    return d, tracks[i], tracks[i]['Start'], end, start


def main():
    root, web = Path(sys.argv[1]).expanduser(), '--full' not in sys.argv
    album = json.loads((root / 'album.json').read_text(encoding='utf-8'))
    name = (album.get('Title') or 'Family Tapes').strip()
    safe = lambda t: re.sub(r'[. ]+$', '', re.sub(r'[\\/:*?"<>|\x00-\x1f]', '-', t))[:100] or 'Untitled'
    out = root / 'Album' / (safe(name) + (' (web)' if web else ''))
    out.mkdir(parents=True, exist_ok=True)
    for f in out.iterdir():
        if re.match(r'^\d\d+[ .].*mp3$', f.name) or f.name in ('Liner notes.txt', 'index.html'):
            f.unlink()
    items = [(x, p) for x in album['Items'] if (p := place(root, x)) and not p[1].get('Skip')]
    count, jobs, rows = len(items), [], []
    notes = [name, '=' * len(name), ''] + ([album['Intro'].strip(), ''] if (album.get('Intro') or '').strip() else [])
    for n, (x, (d, t, s, e, frm)) in enumerate(items, 1):
        track_name = (x.get('Name') or t.get('Title') or d.get('Title') or 'Untitled').strip()
        date, people = t.get('Date') or d.get('Date') or '', t.get('People') or d.get('People') or ''
        label = f"Tape {d.get('Tape')} · Side {d.get('Side')}"
        origin = label + (f' (“{d["Title"]}”)' if d.get('Title') else '') + f', {timecode((s - frm) / RATE)}–{timecode((e - frm) / RATE)}'
        file = f'{n:02d}.mp3' if web else f'{n:02d} {safe(track_name)}.mp3'
        length = (e - s) / RATE
        year = re.search(r'\b(?:19|20)\d\d\b', date)
        comment = ' · '.join(v for v in [date, (x.get('Context') or '').strip(), 'From ' + origin] if v)
        jobs.append(['ffmpeg', '-v', 'error', '-y', '-ss', f'{s / RATE:.4f}', '-t', f'{length:.4f}',
                     '-i', str(root / x['Key'][:-2] / (x['Key'][:-2] + '-' + x['Key'][-1] + '.wav')),
                     '-af', f'afade=t=in:d={FADE},afade=t=out:st={max(0, length - FADE):.4f}:d={FADE}',
                     '-c:a', 'libmp3lame', '-b:a', '128k' if web else '192k', '-id3v2_version', '3',
                     '-metadata', f'title={track_name}', '-metadata', f'album={name}', '-metadata', f'artist={people or "Family Tapes"}',
                     '-metadata', f'track={n}/{count}', '-metadata', f'comment={comment}',
                     *(['-metadata', f'date={year[0]}'] if year else []), str(out / file)])
        rows.append(dict(number=n, seconds=length, name=track_name, meta=' · '.join(v for v in [date, people] if v),
                         context=(x.get('Context') or '').strip(), origin=origin, file=file))
        notes += [f'{n:02d}. {track_name}'] + [f'    {v}' for v in [' · '.join(v for v in [date, people, t.get('Quality')] if v)] if v]
        notes += ['    ' + x['Context'].strip().replace('\n', '\n    ')] if (x.get('Context') or '').strip() else []
        notes += [f"    From {origin}, {x['Key'][:-2]}-{x['Key'][-1]}.wav", '']
    with ThreadPoolExecutor(os.cpu_count() or 4) as pool:
        for n, _ in enumerate(pool.map(lambda j: subprocess.run(j, check=True), jobs), 1):
            print(f'\r{n}/{count} tracks', end='', flush=True)
    (out / 'Liner notes.txt').write_text('\n'.join(notes), encoding='utf-8')
    if web:
        (out / 'index.html').write_text(page(name, (album.get('Intro') or '').strip(), rows), encoding='utf-8')
    print(f'\nExported {count} tracks to {out}')


def page(name, intro, rows):
    """Album page: one shared player that plays straight through, B-sides in their own section."""
    e = html.escape
    def card(r):
        title = re.sub(r'^B-side:\s*', '', r['name'])
        return (f'<li data-src="{r["file"]}" data-title="{e(title)}"><button class="play" aria-label="Play {e(title)}"><span>{r["number"]}</span></button>'
                f'<div class="body"><h3>{e(title)}</h3>' + (f'<div class="meta">{e(r["meta"])}</div>' if r['meta'] else '')
                + (f'<p class="context">{e(r["context"])}</p>' if r['context'] else '')
                + f'<div class="from">{e(r["origin"])}</div></div><time>{timecode(r["seconds"])}</time></li>')
    main = [r for r in rows if not r['name'].startswith('B-side')]
    bside = [r for r in rows if r['name'].startswith('B-side')]
    total = sum(r['seconds'] for r in rows)
    span = sorted(int(y) for r in rows for y in re.findall(r'\b(?:19|20)\d\d\b', r['meta']))
    years = f'{span[0]}–{span[-1]}' if span else ''
    sub = ' · '.join(v for v in [years, f'{len(rows)} recordings', f'{int(total // 3600)} h {int(total % 3600 // 60)} min'] if v)
    return f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<meta name="theme-color" content="#24124a"><title>{e(name)}</title>
<style>
:root{{--ink:#1d1236;--soft:#6a5f80;--bg:#f7f2ea;--card:#fffdf9;--accent:#e2553f;--deep:#24124a;--line:#e8dfd2}}
*{{box-sizing:border-box}}body{{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;color:var(--ink);background:var(--bg);padding-bottom:120px}}
header{{background:var(--deep);color:#fff;padding:56px 20px 40px}}header>div,main{{max-width:760px;margin:0 auto}}
.reel{{display:flex;gap:10px;margin-bottom:18px}}.reel i{{width:34px;height:34px;border-radius:50%;border:5px solid #f3c86a;display:block;position:relative}}
.reel i::after{{content:"";position:absolute;inset:7px;border-radius:50%;background:#f3c86a}}body.playing .reel i{{animation:spin 2.4s linear infinite}}
@keyframes spin{{to{{transform:rotate(360deg)}}}}@media (prefers-reduced-motion:reduce){{body.playing .reel i{{animation:none}}}}
h1{{font-size:clamp(32px,7vw,48px);line-height:1.05;margin:0 0 10px;letter-spacing:-.02em}}.sub{{color:#d8cdef}}.intro{{white-space:pre-wrap;margin:16px 0 0;color:#efe8ff}}
#all{{margin-top:22px;background:var(--accent);color:#fff;border:0;border-radius:999px;padding:12px 22px;font:600 16px system-ui;cursor:pointer}}
main{{padding:8px 12px}}h2{{font-size:14px;text-transform:uppercase;letter-spacing:.08em;color:var(--soft);margin:32px 8px 10px}}
ol{{list-style:none;margin:0;padding:0;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}}
li{{display:grid;grid-template-columns:44px 1fr auto;gap:14px;padding:14px;border-top:1px solid var(--line);align-items:start}}li:first-child{{border-top:0}}
li.on{{background:#fff3df}}h3{{font-size:17px;margin:2px 0 0;line-height:1.3}}.meta{{color:var(--soft);font-size:14px}}.context{{margin:6px 0 0;font-size:15px;white-space:pre-wrap}}
.from{{color:var(--soft);font-size:12px;margin-top:4px;opacity:.8}}time{{color:var(--soft);font-size:14px;font-variant-numeric:tabular-nums;padding-top:4px}}
.play{{width:44px;height:44px;border-radius:50%;border:2px solid var(--line);background:#fff;color:var(--ink);font:600 14px system-ui;cursor:pointer;display:grid;place-items:center}}
li:hover .play span,li.on .play span{{display:none}}li:hover .play::before,li.on .play::before{{content:"▶"}}li.on.live .play::before{{content:"❚❚";font-size:12px}}
li.on .play{{background:var(--accent);border-color:var(--accent);color:#fff}}
#bar{{position:fixed;left:0;right:0;bottom:0;background:var(--deep);color:#fff;padding:10px 16px calc(10px + env(safe-area-inset-bottom));box-shadow:0 -4px 20px #0003}}
#bar[hidden]{{display:none}}#bar>div{{max-width:760px;margin:0 auto;display:grid;grid-template-columns:auto 1fr;gap:4px 14px;align-items:center}}
.ctl{{display:flex;gap:6px;grid-row:span 2}}.ctl button{{width:40px;height:40px;border-radius:50%;border:0;background:#ffffff1f;color:#fff;font-size:15px;cursor:pointer}}
.ctl #toggle{{background:var(--accent);width:46px;height:46px}}#now{{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
.seek{{display:flex;gap:10px;align-items:center;font-size:12px;font-variant-numeric:tabular-nums;color:#d8cdef}}input[type=range]{{flex:1;accent-color:var(--accent)}}
button:focus-visible{{outline:3px solid #f3c86a;outline-offset:2px}}
@media (max-width:520px){{li{{grid-template-columns:40px 1fr;gap:12px}}li time{{display:none}}.from{{display:none}}}}
</style>
<header><div><div class="reel" aria-hidden="true"><i></i><i></i></div><h1>{e(name)}</h1><div class="sub">{e(sub)}</div>
{f'<p class="intro">{e(intro)}</p>' if intro else ''}<button id="all">▶ Play from the start</button></div></header>
<main><h2>The recordings</h2><ol>{''.join(card(r) for r in main)}</ol>
{f'<h2>B-sides</h2><ol>{"".join(card(r) for r in bside)}</ol>' if bside else ''}</main>
<div id="bar" hidden><div><div class="ctl"><button id="prev" aria-label="Previous">⏮</button><button id="toggle" aria-label="Play or pause">▶</button><button id="next" aria-label="Next">⏭</button></div>
<div id="now"></div><div class="seek"><span id="at">0:00</span><input id="pos" type="range" min="0" max="1" step="any" value="0" aria-label="Position"><span id="len">0:00</span></div></div></div>
<audio id="audio" preload="none"></audio>
<script>
const items=[...document.querySelectorAll('li')],a=document.getElementById('audio'),$=id=>document.getElementById(id);let cur=-1
const t=s=>isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'0:00'
function play(i){{if(i<0||i>=items.length)return;if(i===cur){{a.paused?a.play():a.pause();return}}
 cur=i;items.forEach((li,n)=>li.classList.toggle('on',n===i));a.src=items[i].dataset.src;a.play();$('bar').hidden=false;$('now').textContent=items[i].dataset.title
 if('mediaSession'in navigator)navigator.mediaSession.metadata=new MediaMetadata({{title:items[i].dataset.title,album:document.title}})}}
items.forEach((li,i)=>li.querySelector('.play').onclick=()=>play(i))
$('all').onclick=()=>play(0);$('toggle').onclick=()=>play(cur);$('next').onclick=()=>play(cur+1);$('prev').onclick=()=>a.currentTime>3?a.currentTime=0:play(cur-1)
a.onended=()=>play(cur+1);a.onplay=a.onpause=()=>{{const on=!a.paused;$('toggle').textContent=on?'❚❚':'▶';document.body.classList.toggle('playing',on);items[cur]?.classList.toggle('live',on)}}
a.ontimeupdate=a.onloadedmetadata=()=>{{$('at').textContent=t(a.currentTime);$('len').textContent=t(a.duration);$('pos').max=a.duration||1;$('pos').value=a.currentTime}}
$('pos').oninput=e=>a.currentTime=e.target.value
if('mediaSession'in navigator){{navigator.mediaSession.setActionHandler('nexttrack',()=>play(cur+1));navigator.mediaSession.setActionHandler('previoustrack',()=>play(cur-1))}}
</script>
"""


if __name__ == '__main__':
    main()
