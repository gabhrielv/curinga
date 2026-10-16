"""Re-simulate a finished match from the database and check its seed (spec §4, F2 §5).

    uv run python -m app.scripts.verify <match_id>

Exit code 0 when verified, 1 otherwise. Reads the database named by CURINGA_DATABASE_URL.
"""

from __future__ import annotations

import asyncio
import sys
import uuid

from app.core.config import get_settings
from app.db.session import Database
from app.services.verification import verify_match


async def run(match_id: uuid.UUID) -> int:
    db = Database(get_settings().database_url)
    try:
        result = await verify_match(db, match_id)
    finally:
        await db.dispose()
    print(result.message)
    return 0 if result.ok else 1


def main(argv: list[str]) -> int:
    try:
        (raw,) = argv
        match_id = uuid.UUID(raw)
    except ValueError:
        print("uso: python -m app.scripts.verify <match_id>", file=sys.stderr)
        return 2
    return asyncio.run(run(match_id))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
