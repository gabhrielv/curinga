"""The engine imports only the stdlib and itself, and never a source of I/O, time or entropy.

import-linter forbids the platform packages; this test closes the stdlib gap (``random``,
``time``, ``os``...) so replays stay deterministic.
"""

import ast
import sys
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[3] / "app" / "engine"

IMPURE = frozenset(
    {
        "asyncio",
        "datetime",
        "http",
        "io",
        "logging",
        "multiprocessing",
        "os",
        "pathlib",
        "random",
        "secrets",
        "shutil",
        "socket",
        "sqlite3",
        "subprocess",
        "sys",
        "tempfile",
        "threading",
        "time",
        "urllib",
        "uuid",
        "zoneinfo",
    }
)


def _imported_modules(tree: ast.AST) -> list[str]:
    modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            modules.append(node.module)
    return modules


def _is_allowed(module: str) -> bool:
    if module == "app.engine" or module.startswith("app.engine."):
        return True
    top = module.split(".")[0]
    return top in sys.stdlib_module_names and top not in IMPURE


def test_engine_imports_only_pure_stdlib_and_itself() -> None:
    files = sorted(ENGINE.rglob("*.py"))
    assert files, f"no engine sources under {ENGINE}"
    violations = [
        f"{path.relative_to(ENGINE)}: {module}"
        for path in files
        for module in _imported_modules(ast.parse(path.read_text(), filename=str(path)))
        if not _is_allowed(module)
    ]
    assert violations == []
