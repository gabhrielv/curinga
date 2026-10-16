"""A stand-in UCI engine for the Stockfish client's tests. The first argument picks how it answers
``go``: ``ok`` with the move in the second argument, ``hang`` never, ``die`` by exiting,
``none`` with "bestmove (none)", and ``slow`` after 0.3 s with a pawn move of the side to move.
Every line it receives is appended to the file in the third argument, so a test can read what
the client said."""

from __future__ import annotations

import sys
import time


def main() -> None:
    mode, move, transcript = sys.argv[1], sys.argv[2], sys.argv[3]
    position = ""
    for raw in sys.stdin:
        line = raw.strip()
        with open(transcript, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
        if line == "uci":
            print("id name Fake", flush=True)
            print("uciok", flush=True)
        elif line == "isready":
            print("readyok", flush=True)
        elif line.startswith("position"):
            position = line
        elif line.startswith("go"):
            if mode == "die":
                return
            if mode == "ok":
                print("info depth 1 score cp 20", flush=True)
                print(f"bestmove {move}", flush=True)
            elif mode == "none":
                print("bestmove (none)", flush=True)
            elif mode == "slow":
                time.sleep(0.3)
                print(f"bestmove {'e2e4' if ' w ' in position else 'e7e5'}", flush=True)
        elif line == "quit":
            return


if __name__ == "__main__":
    main()
