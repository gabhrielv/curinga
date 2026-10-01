"""Print the OpenAPI schema (used by the frontend's `npm run gen:api`)."""

from __future__ import annotations

import json

from app.main import create_app


def main() -> None:
    print(json.dumps(create_app().openapi(), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
