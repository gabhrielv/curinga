import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]
URL = "postgresql+asyncpg://curinga:curinga@localhost:5433/{}"


@pytest.mark.parametrize(("database", "refused"), [("curinga", True), ("curinga_test", False)])
def test_suite_refuses_databases_not_named_test(database: str, refused: bool) -> None:
    """The fixtures drop and truncate every table, so a dev or prod URL must never be used."""
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "--collect-only", "-q", "-p", "no:cacheprovider"],
        cwd=BACKEND,
        env={**os.environ, "CURINGA_TEST_DATABASE_URL": URL.format(database)},
        capture_output=True,
        text=True,
        timeout=120,
    )
    output = result.stdout + result.stderr
    assert (result.returncode != 0) is refused, output
    assert ("database name must end with _test" in output) is refused, output
