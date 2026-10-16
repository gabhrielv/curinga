"""Fallback messages per error code. The frontend translates by code; these are fallbacks."""

from __future__ import annotations

from typing import Literal

Locale = Literal["pt-BR", "en"]
DEFAULT_LOCALE: Locale = "pt-BR"

MESSAGES: dict[str, dict[Locale, str]] = {
    "UNAUTHENTICATED": {
        "pt-BR": "Entre na sua conta para continuar.",
        "en": "Please sign in to continue.",
    },
    "FORBIDDEN": {
        "pt-BR": "Você não tem permissão para isso.",
        "en": "You are not allowed to do that.",
    },
    "VALIDATION_ERROR": {"pt-BR": "Dados inválidos.", "en": "Invalid data."},
    "BAD_REQUEST": {"pt-BR": "Requisição inválida.", "en": "Bad request."},
    "RATE_LIMITED": {
        "pt-BR": "Muitas tentativas. Espere um pouco.",
        "en": "Too many attempts. Please wait.",
    },
    "NOT_FOUND": {"pt-BR": "Não encontrado.", "en": "Not found."},
    "METHOD_NOT_ALLOWED": {"pt-BR": "Método não permitido.", "en": "Method not allowed."},
    "USERNAME_TAKEN": {"pt-BR": "Esse nome de usuário já existe.", "en": "That username is taken."},
    "INVALID_CREDENTIALS": {
        "pt-BR": "Usuário ou senha incorretos.",
        "en": "Wrong username or password.",
    },
    "NOT_A_GUEST": {
        "pt-BR": "Esta conta já é completa.",
        "en": "This account is already a full account.",
    },
    "ROOM_NOT_FOUND": {"pt-BR": "Sala não encontrada.", "en": "Room not found."},
    "ROOM_FULL": {"pt-BR": "A sala está cheia.", "en": "The room is full."},
    "ROOM_CLOSED": {"pt-BR": "A sala foi fechada.", "en": "The room is closed."},
    "NOT_HOST": {
        "pt-BR": "Só o dono da sala pode fazer isso.",
        "en": "Only the room host can do that.",
    },
    "MATCH_NOT_FOUND": {"pt-BR": "Partida não encontrada.", "en": "Match not found."},
    "MATCH_IN_PROGRESS": {
        "pt-BR": "Já existe uma partida em andamento.",
        "en": "A match is already in progress.",
    },
    "NOT_ENOUGH_PLAYERS": {
        "pt-BR": "Faltam jogadores para começar.",
        "en": "Not enough players to start.",
    },
    "SEAT_TAKEN": {"pt-BR": "Essa cadeira já está ocupada.", "en": "That seat is taken."},
    "NOT_YOUR_TURN": {"pt-BR": "Não é a sua vez.", "en": "It is not your turn."},
    "ILLEGAL_ACTION": {"pt-BR": "Jogada inválida.", "en": "Illegal action."},
    "STALE_ACTION": {
        "pt-BR": "A mesa mudou antes da sua jogada chegar.",
        "en": "The table changed before your action arrived.",
    },
    "GAME_PAUSED": {
        "pt-BR": "A mesa está pausada.",
        "en": "The table is paused.",
    },
    "ALREADY_PAUSED": {
        "pt-BR": "A mesa já está pausada.",
        "en": "The table is already paused.",
    },
    "NOT_PAUSED": {
        "pt-BR": "A mesa não está pausada.",
        "en": "The table is not paused.",
    },
    "PAUSE_LIMIT": {
        "pt-BR": "Você já usou as suas pausas desta partida.",
        "en": "You have used your pauses for this match.",
    },
    "CARD_NOT_PLAYABLE": {
        "pt-BR": "Essa carta não pode ser jogada agora.",
        "en": "That card cannot be played now.",
    },
    "REPLAY_NOT_AVAILABLE": {
        "pt-BR": "O replay fica disponível quando a partida termina.",
        "en": "The replay is available once the match ends.",
    },
    "REPLAY_ABORTED": {
        "pt-BR": "Essa partida foi interrompida antes do fim e não tem replay.",
        "en": "This match was stopped before the end and has no replay.",
    },
    "REPLAY_OUTDATED": {
        "pt-BR": "Replay indisponível: regras antigas.",
        "en": "Replay unavailable: old rules.",
    },
    "INTERNAL_ERROR": {
        "pt-BR": "Algo deu errado do nosso lado.",
        "en": "Something went wrong on our side.",
    },
}


def message_for(code: str, locale: str) -> str:
    entry = MESSAGES.get(code, MESSAGES["INTERNAL_ERROR"])
    return entry.get("en" if locale == "en" else "pt-BR", entry["pt-BR"])


def pick_locale(accept_language: str | None, user_locale: str | None = None) -> Locale:
    if user_locale in ("pt-BR", "en"):
        return user_locale  # type: ignore[return-value]
    if accept_language and accept_language.lower().startswith("en"):
        return "en"
    return DEFAULT_LOCALE
