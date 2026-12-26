import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { packPython } from './pack-python.mjs'

let backend
const put = (path, text) => {
  mkdirSync(dirname(join(backend, path)), { recursive: true })
  writeFileSync(join(backend, path), text)
}

beforeEach(() => {
  backend = mkdtempSync(join(tmpdir(), 'pack-'))
  for (const name of ['', '/engine', '/services', '/core', '/local', '/db']) put(`app${name}/__init__.py`, '')
  put('app/engine/rules.py', 'import json\n')
  put('app/engine/cards.py', 'CARDS = ("é",)\n') // found by the engine by itself: it always goes
  put('app/services/runs.py', 'from app.core import tokens\nfrom app.services import (\n    games,\n)\n')
  put('app/services/games.py', 'from app.engine.rules import x\n')
  put('app/services/auth.py', 'import sqlalchemy\n')
  put('app/core/tokens.py', 'import hashlib\n')
  put('app/core/config.py', 'import pydantic\n')
  put('app/local/game.py', 'from app.services.runs import RunService\n')
})
afterEach(() => rmSync(backend, { recursive: true }))

describe('packPython', () => {
  it('takes the engine whole, and of the rest only what the local game reaches', () => {
    const files = packPython(backend)
    expect(Object.keys(files)).toEqual([
      'app/__init__.py',
      'app/core/__init__.py',
      'app/core/tokens.py',
      'app/engine/__init__.py',
      'app/engine/cards.py',
      'app/engine/rules.py',
      'app/local/__init__.py',
      'app/local/game.py',
      'app/services/__init__.py',
      'app/services/games.py',
      'app/services/runs.py',
    ])
    expect(files['app/engine/cards.py']).toBe('CARDS = ("é",)\n')
  })

  it.each([
    'from sqlalchemy import select\n',
    'import json, pydantic\n',
    'def later():\n    from fastapi.responses import Response\n',
    'from app.db import models\n',
    'import app.core.config\n',
  ])('refuses what the browser does not have: %j', (line) => {
    put('app/services/games.py', line)
    if (line.includes('app.db')) put('app/db/models.py', 'import sqlalchemy\n')
    expect(() => packPython(backend)).toThrow(/sqlalchemy|pydantic|fastapi/)
  })

  it('does not follow an import that is there for the types alone', () => {
    put(
      'app/services/games.py',
      'from typing import TYPE_CHECKING\n\nif TYPE_CHECKING:\n    import pydantic\n\n    from app.core.config import Settings\n\nX = 1\n',
    )
    expect(Object.keys(packPython(backend))).not.toContain('app/core/config.py')
  })

  it('says which module is missing', () => {
    put('app/services/games.py', 'from app.services.nothing import x\n')
    expect(() => packPython(backend)).toThrow('app.services.nothing')
  })

  it('packs the real backend', () => {
    const files = Object.keys(packPython(join(import.meta.dirname, '../../backend')))
    expect(files).toEqual(expect.arrayContaining(['app/local/game.py', 'app/services/runs.py', 'app/core/tokens.py']))
    expect(files.filter((file) => /auth|maintenance|verification|room_config|core\/(config|security|errors)/.test(file))).toEqual([])
  })
})
