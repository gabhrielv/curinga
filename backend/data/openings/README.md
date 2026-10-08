# Opening names

`a.tsv` to `e.tsv` come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings),
commit `a6189a30dc273ccb21fc2536a9a2fefd5592a67a`,
a collection of facts in the public domain (CC0 1.0 Universal). Each row is an ECO code, a name and
the moves in PGN.

`scripts/gen_openings.py` turns them into `app/engine/chess/openings_data.py` (the engine reads no
files). Regenerate after updating the TSVs:

```bash
cd backend && uv run python scripts/gen_openings.py
```
