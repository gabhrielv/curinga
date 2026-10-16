"""The engine imports only an allow-list of pure stdlib modules and itself.

import-linter forbids the platform packages; this test closes the stdlib gap. An allow-list (not a
deny-list) also stops back doors such as ``_random``, ``posix`` or ``importlib``, and dynamic code
(``__import__``, ``eval``, ``open``...) is rejected outright, so the outcome of a match can only
derive from the committed seed.
"""

import ast
from pathlib import Path

import pytest

ENGINE = Path(__file__).resolve().parents[3] / "app" / "engine"

# Extend deliberately, only with modules that do no I/O and hold no clock or entropy source.
ALLOWED_STDLIB = frozenset(
    {
        "__future__",
        "collections",
        "dataclasses",
        "enum",
        "functools",
        "hashlib",
        "hmac",
        "itertools",
        "math",  # the review's winning-chance curve (spec F3 §6.5); pure functions only
        "typing",
    }
)
FORBIDDEN_NAMES = frozenset(
    {"__builtins__", "__import__", "breakpoint", "compile", "eval", "exec", "input", "open"}
)
# Only calls: ``hash()`` is salted per process, ``id()`` is a memory address and ``globals()``
# reaches module state. Attributes with these names (``card.id``) are fine.
FORBIDDEN_CALLS = frozenset({"globals", "hash", "id"})


def _module_allowed(module: str) -> bool:
    if module == "app.engine" or module.startswith("app.engine."):
        return True
    return module.split(".")[0] in ALLOWED_STDLIB


def violations(source: str) -> list[str]:
    found: list[str] = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            found += [f"import {a.name}" for a in node.names if not _module_allowed(a.name)]
        elif isinstance(node, ast.ImportFrom):
            if node.level > 0:
                found.append(f"relative import {'.' * node.level}{node.module or ''}")
            elif not _module_allowed(node.module or ""):
                found.append(f"from {node.module} import")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            found.append(f"name {node.id}")
        elif isinstance(node, ast.Attribute) and node.attr in FORBIDDEN_NAMES:
            found.append(f"attribute {node.attr}")
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id in FORBIDDEN_CALLS
        ):
            found.append(f"call {node.func.id}()")
    return found


@pytest.mark.parametrize(
    "snippet",
    [
        "import random",
        "import _random",
        "import posix",
        "import locale",
        "import importlib",
        "from importlib import import_module",
        "import fastapi",
        "import app",
        "from app.core import config",
        "from ..core import config",
        "from . import rng",
        "__import__('random')",
        "eval('1')",
        "exec('x = 1')",
        "compile('1', 'f', 'eval')",
        "open('/dev/urandom', 'rb')",
        "__builtins__.__import__('time')",
        "hash('x')",  # salted per process: differs between server runs
        "id(state)",  # a memory address
        "globals()['x']",
    ],
)
def test_impure_code_is_detected(snippet: str) -> None:
    assert violations(snippet)


def test_pure_code_passes() -> None:
    source = (
        "from __future__ import annotations\n"
        "import hashlib\n"
        "from collections.abc import Sequence\n"
        "from app.engine.core.rng import Rng\n"
        "card_id = card.id\n"  # attributes named like the forbidden calls are fine
        "digest = hashlib.sha256(b'x').hexdigest()\n"
    )
    assert violations(source) == []


def test_engine_imports_only_pure_stdlib_and_itself() -> None:
    files = sorted(ENGINE.rglob("*.py"))
    assert files, f"no engine sources under {ENGINE}"
    found = [
        f"{path.relative_to(ENGINE)}: {problem}"
        for path in files
        for problem in violations(path.read_text())
    ]
    assert found == []
