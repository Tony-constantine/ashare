from pathlib import Path
import resvg_py

svg = Path(__file__).with_name("health-states.svg")
data = resvg_py.svg_to_bytes(svg_path=str(svg), width=820, height=330)
out = Path(__file__).with_name("health-states.png")
with open(out, "wb") as fh:
    fh.write(data)
print("written", out, len(data))
