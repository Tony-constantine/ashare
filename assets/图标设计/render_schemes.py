from pathlib import Path
import resvg_py

svg = Path(__file__).with_name("color-schemes.svg")
data = resvg_py.svg_to_bytes(svg_path=str(svg), width=1000, height=380)
out = Path(__file__).with_name("color-schemes.png")
with open(out, "wb") as fh:
    fh.write(data)
print("written", out, len(data))
