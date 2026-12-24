# Card art

The figures of the chess chaos cards are small 3D models, rendered with Blender's Python package. CI never runs this: the pictures are committed in `frontend/public/cards/chess/`.

```bash
uv run tools/card-art/render.py ice     # one card, a minute or so on the CPU
uv run tools/card-art/render.py --all   # every card, and the plaques of the buttons
```

`uv` installs Blender's package (about 1 GB) the first time.

**A new card** is one function in `figures.py`, named as the end of the card's id (`chess.ice` is drawn by `ice`), added to `FIGURES`. `studio.py` has the shapes, the materials, the lamps and the camera. The figure must read at 50 px: one object, a clear outline, its colours from the table (brass, crystal, obsidian, mint, violet). `--samples 40 --out /tmp/look` gives a quick look.
