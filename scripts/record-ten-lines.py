# /// script
# dependencies = ["pillow==11.3.0"]
# ///
"""Replay the README commands in a fresh folder. Only recording needs uv and npm access."""
import json
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1]
example = root / "examples/ten-lines"
source = (example / "render.mjs").read_bytes()
doc = (example / "doc.json").read_bytes()
package = "@portable-doc/react"
install = ["npm", "i", package]
render = ["node", "render.mjs"]

with TemporaryDirectory() as folder:
    app = Path(folder)
    (app / "doc.json").write_bytes(doc)
    (app / "render.mjs").write_bytes(source)
    check_output(install, cwd=app)
    version = json.loads((app / "node_modules" / package / "package.json").read_text())["version"]
    if version != json.loads((example / "package.json").read_text())["dependencies"][package]:
        raise ValueError("Check the new npm release and update the example pin before recording")
    html = check_output(render, cwd=app)
    (app / "doc.html").write_bytes(html)
    output = check_output(["cat", "doc.html"], cwd=app).decode()
    if not output or json.loads(doc)["blocks"][0]["text"] not in output:
        raise ValueError("Missing example heading in doc.html")

# Keep npm's local messages and timings out of the replay. Show the installed version instead.
menlo = Path("/System/Library/Fonts/Menlo.ttc")
font = ImageFont.truetype(menlo if menlo.exists() else "DejaVuSansMono.ttf", 19)
rose, ink, muted, green = "#ff99b1", "#fafafa", "#bcbcbc", "#85e3a6"
rows = [
    ("$ " + " ".join(install), ink),
    (f"  {package}@{version}", green),
    ("$ " + " ".join(render) + " > doc.html", ink),
    ("$ cat doc.html", ink),
    (output, green),
]
frame = Image.new("RGB", (1056, 484), "#181818")
draw = ImageDraw.Draw(frame)


def line(y, text, color):
    if draw.textlength(text, font) > frame.width - 64 or y + 26 > frame.height:
        raise ValueError(f"Recording would clip {text!r}")
    draw.text((32, y), text, color, font)


draw.rectangle((0, 0, frame.width, 257), fill="#282828")
line(20, "render.mjs    +    doc.json", rose)
for i, code in enumerate(source.decode().splitlines()):
    line(64 + i * 29, code, ink)
line(278, "Terminal", muted)
frames = []
for i, (text, color) in enumerate(rows):
    line(318 + i * 30, text, color)
    frames.append(frame.copy())

# Hash the example and the entire animation with the checksum field zeroed.
placeholder = b"F05 " + b"0" * 64
gif = BytesIO()
frames[0].save(gif, "GIF", save_all=True, append_images=frames[1:], comment=placeholder,
               duration=[1800, 1300, 2000, 700, 4800], loop=0)
data = gif.getvalue()
stamp = sha256(b"\0".join([version.encode(), source, doc, html, data])).hexdigest()
recording = data.replace(placeholder, b"F05 " + stamp.encode(), 1)
with Image.open(BytesIO(recording)) as replay:
    if replay.n_frames != len(rows):
        raise ValueError("Incomplete recording")
    replay.seek(len(rows) - 1)
    replay.load()
(root / "docs/images/ten-lines.gif").write_bytes(recording)
print(version, output, stamp, sep="\n")
