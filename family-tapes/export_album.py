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
        rows.append(dict(number=n, seconds=length, people=who(people), nice=f'{n:02d} {safe(track_name)}.mp3', name=track_name, meta=' · '.join(v for v in [date, people] if v),
                         context=(x.get('Context') or '').strip(), origin=origin, file=file))
        notes += [f'{n:02d}. {track_name}'] + [f'    {v}' for v in [' · '.join(v for v in [date, people, t.get('Quality')] if v)] if v]
        notes += ['    ' + x['Context'].strip().replace('\n', '\n    ')] if (x.get('Context') or '').strip() else []
        notes += [f"    From {origin}, {x['Key'][:-2]}-{x['Key'][-1]}.wav", '']
    with ThreadPoolExecutor(os.cpu_count() or 4) as pool:
        for n, _ in enumerate(pool.map(lambda j: subprocess.run(j, check=True), jobs), 1):
            print(f'\r{n}/{count} tracks', end='', flush=True)
    (out / 'Liner notes.txt').write_text('\n'.join(notes), encoding='utf-8')
    for r in rows:
        r['bytes'] = (out / r['file']).stat().st_size
    if web:
        (out / 'index.html').write_text(page(name, (album.get('Intro') or '').strip(), rows), encoding='utf-8')
    print(f'\nExported {count} tracks to {out}')


def who(people):
    """'Grandma Smith?, Adam' -> ['Grandma Smith', 'Adam']: one filter tab per person, guesses included."""
    names = (p.replace('?', '').strip() for p in re.split(r',|&|\band\b', people))
    return list(dict.fromkeys(n for n in names if n))


DL = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 4v11m0 0l-5-5m5 5l5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'


CORN = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" class="corn" aria-hidden="true" viewBox="0 0 24 24"><path fill="#ffcd00" d="M11 12H8.82c.8.5 1.53 1.07 2.18 1.68zm-4-1c.27-5.12 2.37-9 5-9c2.66 0 4.77 3.94 5 9.12c1.5-.69 3.17-1.12 5-1.12c-5.75 2.57-3.75 12-10 12c-6 0-4.07-9.43-10-12c1.82 0 3.5.4 5 1m4 0V9H8.24l-.21 2zm0-3V6H9.05c-.25.6-.45 1.27-.62 2zm0-3V3.3c-.55.33-1.05.92-1.5 1.7zm1-2v2h1v1h-1v2h2v1h-2v2h3v1h-3v2h2v1h-1.77c1.19 1.45 1.92 3 2.09 4.23c.99-1.67 1.64-4.39 1.68-7.47C15.94 7 14.13 3 12 3"/></svg>'  # mdi:corn, Material Design Icons, Apache-2.0
FIELD = '<svg class="field" viewBox="0 0 1200 220" preserveAspectRatio="xMidYMax slice" width="100%" height="220" aria-hidden="true"><defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcd00" stop-opacity="0"/><stop offset=".35" stop-color="#ffcd00" stop-opacity=".12"/><stop offset="1" stop-color="#ffcd00" stop-opacity=".75"/></linearGradient></defs><g stroke="url(#fade)" stroke-width="1.6"><line x1="378.7" y1="0" x2="-3826.1" y2="220"/><line x1="416.8" y1="0" x2="-3064.9" y2="220"/><line x1="448.3" y1="0" x2="-2434.2" y2="220"/><line x1="474.4" y1="0" x2="-1911.4" y2="220"/><line x1="496.1" y1="0" x2="-1478.1" y2="220"/><line x1="514.1" y1="0" x2="-1118.6" y2="220"/><line x1="529.0" y1="0" x2="-820.3" y2="220"/><line x1="541.4" y1="0" x2="-572.6" y2="220"/><line x1="551.7" y1="0" x2="-366.6" y2="220"/><line x1="560.3" y1="0" x2="-195.0" y2="220"/><line x1="567.4" y1="0" x2="-51.6" y2="220"/><line x1="573.4" y1="0" x2="68.5" y2="220"/><line x1="578.5" y1="0" x2="169.8" y2="220"/><line x1="582.8" y1="0" x2="255.8" y2="220"/><line x1="586.5" y1="0" x2="329.6" y2="220"/><line x1="589.7" y1="0" x2="393.9" y2="220"/><line x1="592.5" y1="0" x2="450.9" y2="220"/><line x1="595.1" y1="0" x2="503.0" y2="220"/><line x1="597.6" y1="0" x2="552.0" y2="220"/><line x1="600.0" y1="0" x2="600.0" y2="220"/><line x1="602.4" y1="0" x2="648.0" y2="220"/><line x1="604.9" y1="0" x2="697.0" y2="220"/><line x1="607.5" y1="0" x2="749.1" y2="220"/><line x1="610.3" y1="0" x2="806.1" y2="220"/><line x1="613.5" y1="0" x2="870.4" y2="220"/><line x1="617.2" y1="0" x2="944.2" y2="220"/><line x1="621.5" y1="0" x2="1030.2" y2="220"/><line x1="626.6" y1="0" x2="1131.5" y2="220"/><line x1="632.6" y1="0" x2="1251.6" y2="220"/><line x1="639.7" y1="0" x2="1395.0" y2="220"/><line x1="648.3" y1="0" x2="1566.6" y2="220"/><line x1="658.6" y1="0" x2="1772.6" y2="220"/><line x1="671.0" y1="0" x2="2020.3" y2="220"/><line x1="685.9" y1="0" x2="2318.6" y2="220"/><line x1="703.9" y1="0" x2="2678.1" y2="220"/><line x1="725.6" y1="0" x2="3111.4" y2="220"/><line x1="751.7" y1="0" x2="3634.2" y2="220"/><line x1="783.2" y1="0" x2="4264.9" y2="220"/><line x1="821.3" y1="0" x2="5026.1" y2="220"/></g></svg>'  # field rows, evenly spaced, meeting at the centre


def page(name, intro, rows):
    """Album page: one shared player that plays straight through, B-sides in their own section."""
    e = html.escape
    def card(r):
        title = re.sub(r'^B-side:\s*', '', r['name'])
        return (f'<li data-src="{r["file"]}" data-title="{e(title)}" data-people="{e("|".join(r["people"]))}"><button class="play" aria-label="Play {e(title)}"><span>{r["number"]}</span></button>'
                f'<div class="body"><h3>{e(title)}</h3>' + (f'<div class="meta">{e(r["meta"])}</div>' if r['meta'] else '')
                + (f'<p class="context">{e(r["context"])}</p>' if r['context'] else '')
                + f'<div class="from">{e(r["origin"])}</div></div><div class="side"><time>{timecode(r["seconds"])}</time>'
                f'<a class="dl" href="{r["file"]}" download="{e(r["nice"])}" data-name="{e(r["nice"])}" aria-label="Download {e(title)}">{DL}</a></div></li>')
    main = [r for r in rows if not r['name'].startswith('B-side')]
    bside = [r for r in rows if r['name'].startswith('B-side')]
    total = sum(r['seconds'] for r in rows)
    counts = {}
    for r in rows:
        for p in r['people']:
            counts[p] = counts.get(p, 0) + 1
    tabs = '<button class="on" data-who="">Everyone</button>' + ''.join(
        f'<button data-who="{e(p)}">{e(p)} <small>{c}</small></button>' for p, c in sorted(counts.items(), key=lambda pc: (-pc[1], pc[0])))
    span = sorted(int(y) for r in rows for y in re.findall(r'\b(?:19|20)\d\d\b', r['meta']))
    years = f'{span[0]}–{span[-1]}' if span else ''
    sub = ' · '.join(v for v in [years, f'{len(rows)} recordings', f'{int(total // 3600)} h {int(total % 3600 // 60)} min'] if v)
    return f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<meta name="theme-color" content="#0b0b0b"><title>{e(name)}</title>
<style>
:root{{--ink:#111;--soft:#5c5543;--bg:#f6f1e3;--card:#fffdf6;--accent:#ffcd00;--deep:#0b0b0b;--line:#e6dcc2}}
*{{box-sizing:border-box}}body{{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;color:var(--ink);background:var(--bg);padding-bottom:120px}}
header{{background:var(--deep);color:#fff;padding:56px 20px 40px}}header>div,main{{max-width:760px;margin:0 auto}}
.tape{{display:block;margin-bottom:18px}}.tape .r{{transform-box:fill-box;transform-origin:center}}body.playing .tape .r{{animation:spin 2.4s linear infinite}}
@keyframes spin{{to{{transform:rotate(360deg)}}}}@media (prefers-reduced-motion:reduce){{body.playing .tape .r{{animation:none}}}}
h1{{font-size:clamp(32px,7vw,48px);line-height:1.05;margin:0 0 10px;letter-spacing:-.02em}}.sub{{color:#d8cdef}}.intro{{white-space:pre-wrap;margin:16px 0 0;color:#efe8ff}}
.acts{{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}}#zip{{display:inline-flex;align-items:center;gap:8px;background:#ffffff1f;color:#fff;border:0;border-radius:999px;padding:12px 20px;font:600 16px system-ui;cursor:pointer}}#zip:disabled{{opacity:.8;cursor:progress}}
.side{{display:flex;flex-direction:column;align-items:flex-end;gap:6px}}.dl{{color:var(--soft);display:grid;place-items:center;width:36px;height:36px;border-radius:50%}}.dl:hover{{background:var(--line);color:var(--ink)}}
#all{{background:var(--accent);color:#fff;border:0;border-radius:999px;padding:12px 22px;font:600 16px system-ui;cursor:pointer}}
#who{{display:flex;flex-wrap:wrap;gap:8px;max-width:760px;margin:0 auto;padding:18px 12px 0}}
#who button{{flex:none;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:7px 14px;font:600 14px system-ui;cursor:pointer}}
#who button small{{color:var(--soft);font-weight:500;margin-left:2px}}#who button.on{{background:var(--deep);border-color:var(--deep);color:#fff}}#who button.on small{{color:#d8cdef}}
@media (max-width:520px){{li{{grid-template-columns:40px 1fr auto}}.side time{{display:none}}}}
li[hidden],section[hidden]{{display:none}}main{{padding:8px 12px}}h2{{font-size:14px;text-transform:uppercase;letter-spacing:.08em;color:var(--soft);margin:32px 8px 10px}}
ol{{list-style:none;margin:0;padding:0;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}}
li{{display:grid;grid-template-columns:44px 1fr auto;gap:14px;padding:14px;border-top:1px solid var(--line);align-items:start}}li:first-child{{border-top:0}}
li.on{{background:#fff3df}}h3{{font-size:17px;margin:2px 0 0;line-height:1.3}}.meta{{color:var(--soft);font-size:14px}}.context{{margin:6px 0 0;font-size:15px;white-space:pre-wrap}}
.from{{color:var(--soft);font-size:12px;margin-top:4px;opacity:.8}}time{{color:var(--soft);font-size:14px;font-variant-numeric:tabular-nums;padding-top:4px}}
.play{{width:44px;height:44px;border-radius:50%;border:2px solid var(--line);background:#fff;color:var(--ink);font:600 14px system-ui;cursor:pointer;display:grid;place-items:center}}
li:hover .play span,li.on .play span{{display:none}}li:hover .play::before,li.on .play::before{{content:"▶"}}li.on.live .play::before{{content:"❚❚";font-size:12px}}
li.on .play{{background:var(--accent);border-color:var(--accent);color:#fff}}
#bar{{position:fixed;left:0;right:0;bottom:0;background:var(--deep);color:#fff;padding:10px 16px calc(10px + env(safe-area-inset-bottom));box-shadow:0 -4px 20px #0003}}
#bar[hidden]{{display:none}}#bar>div{{max-width:760px;margin:0 auto;display:grid;grid-template-columns:auto 1fr;gap:4px 14px;align-items:center}}
.ctl{{display:flex;gap:2px;align-items:center;grid-row:span 2}}.ctl button{{width:40px;height:40px;border-radius:50%;border:0;background:none;color:#d8cdef;cursor:pointer;display:grid;place-items:center;padding:0}}
.ctl button:hover{{color:#fff;background:#ffffff14}}.ctl #toggle{{background:#fff;color:var(--deep);width:48px;height:48px;margin:0 4px}}.ctl #toggle:hover{{background:#f3c86a}}#now{{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
.seek{{display:flex;gap:10px;align-items:center;font-size:12px;font-variant-numeric:tabular-nums;color:#d8cdef}}input[type=range]{{flex:1;accent-color:var(--accent)}}
button:focus-visible{{outline:3px solid #f3c86a;outline-offset:2px}}
@media (max-width:520px){{li{{gap:12px}}.from{{display:none}}}}
#all{{color:#111}}li.on .play{{color:#111}}.ctl #toggle{{background:var(--accent);color:#111}}#who button.on{{background:#111;border-color:#111}}
header{{position:relative;padding-bottom:150px;border-bottom:6px solid var(--accent);background:radial-gradient(120% 90% at 50% 0%,#232016 0%,#0b0b0b 70%)}}
header .kicker{{display:inline-block;color:var(--accent);font:800 13px system-ui;letter-spacing:.22em;text-transform:uppercase;margin-bottom:8px}}header .kicker .corn{{vertical-align:-3px;margin-right:6px}}
header h1{{font-family:Georgia,'Times New Roman',serif;font-weight:700}}.sub{{color:#d9cfa8}}
.field{{position:absolute;left:0;right:0;bottom:0;display:block}}
.tape rect:first-child{{fill:#2a2a2a}}
header>div{{position:relative;z-index:1}}
</style>
<header><div><span class="kicker">{CORN}From Iowa, with love</span><svg class="tape" viewBox="0 0 120 76" width="96" height="61" aria-hidden="true"><rect x="2" y="2" width="116" height="72" rx="6" fill="#5b3fa0"/><rect x="10" y="8" width="100" height="40" rx="3" fill="#f7f2ea"/><rect x="10" y="8" width="100" height="9" fill="#e2553f"/><rect x="30" y="23" width="60" height="20" rx="10" fill="#1d1236"/><g class="r"><circle cx="42" cy="33" r="7" fill="#f3c86a"/><path d="M42 27v12M36 33h12" stroke="#1d1236" stroke-width="2"/></g><g class="r"><circle cx="78" cy="33" r="7" fill="#f3c86a"/><path d="M78 27v12M72 33h12" stroke="#1d1236" stroke-width="2"/></g><path d="M26 74l6-16h56l6 16z" fill="#00000033"/><circle cx="40" cy="66" r="3" fill="#00000055"/><circle cx="80" cy="66" r="3" fill="#00000055"/></svg><h1>{e(name)}</h1><div class="sub">{e(sub)}</div>
{f'<p class="intro">{e(intro)}</p>' if intro else ''}<div class="acts"><button id="all">▶ Play from the start</button><button id="zip">{DL} Download all · {sum(r['bytes'] for r in rows) / 1e6:.0f} MB</button></div></div>{FIELD}</header>
<nav id="who" aria-label="Filter by person">{tabs}</nav>
<main><h2>The recordings</h2><ol>{''.join(card(r) for r in main)}</ol>
{f'<section><h2>B-sides</h2><ol>{"".join(card(r) for r in bside)}</ol></section>' if bside else ''}</main>
<div id="bar" hidden><div><div class="ctl"><button id="prev" aria-label="Previous"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor"/></svg></button><button id="toggle" aria-label="Play"></button><button id="next" aria-label="Next"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor"/></svg></button></div>
<div id="now"></div><div class="seek"><span id="at">0:00</span><input id="pos" type="range" min="0" max="1" step="any" value="0" aria-label="Position"><span id="len">0:00</span></div></div></div>
<audio id="audio" preload="none"></audio>
<script>
const items=[...document.querySelectorAll('li')],a=document.getElementById('audio'),$=id=>document.getElementById(id);let cur=-1
const ICON={{play:'<svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',pause:'<svg viewBox="0 0 24 24" width="22" height="22"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>'}}
$('toggle').innerHTML=ICON.play
const t=s=>isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'0:00'
function play(i){{if(i<0||i>=items.length)return;if(i===cur){{a.paused?a.play():a.pause();return}}
 cur=i;items.forEach((li,n)=>li.classList.toggle('on',n===i));a.src=items[i].dataset.src;a.play();$('bar').hidden=false;$('now').textContent=items[i].dataset.title
 if('mediaSession'in navigator)navigator.mediaSession.metadata=new MediaMetadata({{title:items[i].dataset.title,album:document.title}})}}
items.forEach((li,i)=>li.querySelector('.play').onclick=()=>play(i))
// Next/previous and play-through skip tracks hidden by the person filter.
const step=d=>{{let i=cur+d;while(items[i]?.hidden)i+=d;play(i)}}
$('all').onclick=()=>{{cur=-1;step(1)}};$('toggle').onclick=()=>play(cur);$('next').onclick=()=>step(1);$('prev').onclick=()=>a.currentTime>3?a.currentTime=0:step(-1)
document.querySelectorAll('#who button').forEach(b=>b.onclick=()=>{{const w=b.dataset.who
 document.querySelectorAll('#who button').forEach(x=>x.classList.toggle('on',x===b))
 items.forEach(li=>li.hidden=!!w&&!li.dataset.people.split('|').includes(w))
 document.querySelectorAll('main ol').forEach(ol=>{{const box=ol.closest('section')||ol;box.hidden=![...ol.children].some(li=>!li.hidden);if(!ol.closest('section'))ol.previousElementSibling.hidden=box.hidden}})
 $('all').textContent=w?'▶ Play '+w+'’s recordings':'▶ Play from the start'}})
a.onended=()=>step(1);
// Download all: fetch each MP3 and pack an uncompressed zip in the browser (one big file is over the host's 25 MB limit).
const CRC=new Uint32Array(256).map((_,n)=>{{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0}})
const crc32=b=>{{let c=~0;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return ~c>>>0}}
function zip(files){{const parts=[],dir=[];let off=0
 for(const f of files){{const name=new TextEncoder().encode(f.name),c=crc32(f.data),h=new DataView(new ArrayBuffer(30))
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint32(14,c,true);h.setUint32(18,f.data.length,true);h.setUint32(22,f.data.length,true);h.setUint16(26,name.length,true)
  const d=new DataView(new ArrayBuffer(46));d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,c,true);d.setUint32(20,f.data.length,true);d.setUint32(24,f.data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,off,true)
  parts.push(h,name,f.data);dir.push(d,name);off+=30+name.length+f.data.length}}
 const size=dir.reduce((n,p)=>n+p.byteLength,0),e=new DataView(new ArrayBuffer(22))
 e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,size,true);e.setUint32(16,off,true)
 return new Blob([...parts,...dir,e],{{type:'application/zip'}})}}
$('zip').onclick=async()=>{{const b=$('zip'),label=b.innerHTML,links=[...document.querySelectorAll('.dl')],files=[]
 b.disabled=true
 try{{for(const [i,l] of links.entries()){{b.textContent='Preparing '+(i+1)+' of '+links.length+'…';files.push({{name:l.dataset.name,data:new Uint8Array(await (await fetch(l.href)).arrayBuffer())}})}}
  const notes=await fetch('Liner notes.txt');if(notes.ok)files.push({{name:'Liner notes.txt',data:new Uint8Array(await notes.arrayBuffer())}})
  const url=URL.createObjectURL(zip(files)),x=document.createElement('a');x.href=url;x.download=document.title+'.zip';x.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
 }}catch(err){{console.error(err);b.innerHTML=label;b.disabled=false;b.textContent='Download failed, try again';setTimeout(()=>b.innerHTML=label,4000);return}}
 b.disabled=false;b.innerHTML=label}}
a.onplay=a.onpause=()=>{{const on=!a.paused;$('toggle').innerHTML=on?ICON.pause:ICON.play;$('toggle').ariaLabel=on?'Pause':'Play';document.body.classList.toggle('playing',on);items[cur]?.classList.toggle('live',on)}}
a.ontimeupdate=a.onloadedmetadata=()=>{{$('at').textContent=t(a.currentTime);$('len').textContent=t(a.duration);$('pos').max=a.duration||1;$('pos').value=a.currentTime}}
$('pos').oninput=e=>a.currentTime=e.target.value
if('mediaSession'in navigator){{navigator.mediaSession.setActionHandler('nexttrack',()=>step(1));navigator.mediaSession.setActionHandler('previoustrack',()=>step(-1))}}
</script>
"""


if __name__ == '__main__':
    main()
