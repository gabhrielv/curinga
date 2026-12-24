# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.2.6", "numpy==2.5.5", "pillow==13.0.0", "scikit-image==0.26.0"]
# ///
"""Renders the chess chaos cards' pictures into frontend/public/cards/chess/.

uv run tools/card-art/render.py <card> ...   the cards named (ice, wall...)
uv run tools/card-art/render.py --all        every card, and the buttons' plaques
"""

import argparse
import tempfile
from pathlib import Path

from figures import FIGURES
from PIL import Image, ImageChops, ImageFilter
from plaque import PLAQUES
from studio import render, reset

OUT = Path(__file__).resolve().parents[2] / "frontend/public/cards/chess"
SIDE = 512
SAMPLES = 420
# How much of the picture each figure fills: the airy ones a little more.
FILL = dict(role_swap=0.97, metamorphosis=0.95, coronation=0.96, fog=0.95, haste=0.96)


def fit(path: Path, fill: float) -> Image.Image:
    """Cropped to the figure, centred, with its shadow baked in below it."""
    picture = Image.open(path).convert("RGBA")
    solid = picture.getchannel("A").point(lambda v: 255 if v > 24 else 0)
    picture = picture.crop(solid.getbbox())
    k = SIDE * fill / max(picture.size)
    size = round(picture.width * k), round(picture.height * k)
    picture = picture.resize(size, Image.LANCZOS)
    figure = Image.new("RGBA", (SIDE, SIDE))
    at = (SIDE - picture.width) // 2, max(0, (SIDE - picture.height) // 2 - 6)
    figure.alpha_composite(picture, at)
    shade = ImageChops.offset(figure.getchannel("A"), 0, 10)
    shade = shade.filter(ImageFilter.GaussianBlur(9)).point(lambda v: int(v * 0.55))
    out = Image.new("RGBA", (SIDE, SIDE), (5, 0, 18, 0))
    out.putalpha(shade)
    out.alpha_composite(figure)
    return out


def main() -> None:
    cards = {figure.__name__: figure for figure in FIGURES}
    args = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    args.add_argument("cards", nargs="*", metavar="card", choices=[*cards, []])
    args.add_argument("--all", action="store_true")
    args.add_argument("--samples", type=int, default=SAMPLES, help="fewer for a quick look")
    args.add_argument("--out", type=Path, default=OUT)
    asked = args.parse_args()
    if not asked.cards and not asked.all:
        args.error("name a card, or --all")
    asked.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        for name in cards if asked.all else asked.cards:
            path = Path(folder, f"{name}.png")
            reset(asked.samples, 640)
            cards[name]()
            render(str(path))
            fit(path, FILL.get(name, 0.92)).save(
                asked.out / f"{name}.webp", quality=90, method=6, alpha_quality=95
            )
            print(name)
        for name, draw in PLAQUES.items() if asked.all else ():
            path = Path(folder, f"{name}.png")
            draw(str(path), asked.samples)
            Image.open(path).save(
                asked.out / f"{name}.webp", quality=92, method=6, alpha_quality=100
            )
            print(name)


if __name__ == "__main__":
    main()
