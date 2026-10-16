"""A stand-in UCI engine for the Stockfish client's tests. The first argument picks how it answers
``go``: ``ok`` with the move in the second argument, ``lines`` with two lines as a review asks,
``hang`` never, ``die`` by exiting, ``none`` with "bestmove (none)", and ``slow`` after 0.3 s
with a pawn move of the side to move. Every line it receives is appended to the file in the
third argument, so a test can read what the client said."""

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
            elif mode == "lines":  # a review: two lines, reported at two depths
                print("info depth 1 seldepth 1 multipv 1 score cp 10 nodes 20 pv e2e4", flush=True)
                print(
                    "info depth 12 seldepth 16 multipv 1 score cp 35 nodes 9000 pv d2d4 d7d5",
                    flush=True,
                )
                print(
                    "info depth 12 seldepth 15 multipv 2 score mate -3 nodes 9000 pv f2f3 e7e5",
                    flush=True,
                )
                print("bestmove d2d4 ponder d7d5", flush=True)
            elif mode == "none":
                print("bestmove (none)", flush=True)
            elif mode == "slow":
                time.sleep(0.3)
                print(f"bestmove {'e2e4' if ' w ' in position else 'e7e5'}", flush=True)
        elif line == "quit":
            return


if __name__ == "__main__":
    main()
