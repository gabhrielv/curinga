FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/app/.venv
COPY --from=ghcr.io/astral-sh/uv:0.12 /uv /usr/local/bin/uv
WORKDIR /app
# Stockfish plays the chess positions without chaos (spec F3 §6.1), from /usr/games/stockfish
# (CURINGA_STOCKFISH_PATH); without it our own search plays them all.
RUN apt-get update && apt-get install -y --no-install-recommends stockfish \
    && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
# Root owns the code; the process runs as an unprivileged user that can only read it.
RUN useradd --no-create-home --uid 10001 curinga
USER curinga
EXPOSE 8000
# Migrate, then serve. Only Caddy reaches this port (never published); its fixed address is the
# only one trusted for X-Forwarded-For. Frames above 8 KB are refused by uvicorn itself.
CMD ["sh", "-c", "/app/.venv/bin/alembic upgrade head && exec /app/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips=\"$CURINGA_PROXY_IP\" --ws-max-size 8192"]
