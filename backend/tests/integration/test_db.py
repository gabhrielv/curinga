import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError


async def test_sql_errors_never_carry_bound_parameters(app: FastAPI) -> None:
    """Seeds, password hashes and token hashes must not reach logs through SQL error text."""
    async with app.state.db.session() as session:
        with pytest.raises(DBAPIError) as exc:
            await session.execute(
                text("SELECT CAST(:secret AS text) FROM no_such_table"),
                {"secret": "SECRET-SEED-1234"},
            )
    assert "no_such_table" in str(exc.value)
    assert "SECRET-SEED-1234" not in str(exc.value)
