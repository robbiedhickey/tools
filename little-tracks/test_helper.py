"""Check for the track-list extraction: python3 little-tracks/test_helper.py"""
from helper import fmt, tracklist

assert fmt(3725) == "1:02:05" and fmt(59.6) == "1:00" and fmt(70) == "1:10"

# chapters win
info = {"chapters": [{"start_time": 0, "title": "Intro"}, {"start_time": 95.4, "title": " Song A "}],
        "description": "0:00 nope\n1:00 nope"}
assert tracklist(info) == ("0:00 Intro\n1:35 Song A\n", "chapters")

# timestamped description lines, either side of the title
info = {"description": "Great album!\n\n0:00 - Jingle Bells\nDeck The Halls 2:40\n1:02:03 | Finale\nhttps://x.y"}
assert tracklist(info) == ("0:00 Jingle Bells\n2:40 Deck The Halls\n1:02:03 Finale\n", "description-times")

# names under a heading (the Ms Rachel shape)
info = {"description": "Sing along!\n\nSongs included in this episode: \n\nJingle Bells\nUp On The Housetop\n"
                       "12 Days of Christmas\n\nAfter our songs we include learning.\n#christmas"}
assert tracklist(info) == ("Jingle Bells\nUp On The Housetop\n12 Days of Christmas\n", "description-names")

assert tracklist({"description": "Just a video."}) == ("", None)
print("ok")
