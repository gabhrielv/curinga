"""The version of the game rules a match was played under.

Bump it whenever the same seed and the same actions would re-simulate a different match (a new
trigger, a changed rule). Matches store it; recovery and the verify CLI refuse any other version.
"""

# 2: random chaos triggers for every card (F2). 3: a short big blind keeps the full call.
# 4: short all-ins that add up to a full raise reopen the action (TDA).
# 5: chess terrain as the mockup plays it: it falls near the fight, the Ice's slide knocks out an
# enemy piece and the Ice holds the pieces it forms under; the Fog hides only the other half.
# 6: poker chaos is personal: cards dealt to each hand, played on the turn, acting at once; Três
# cartas replaces Blinds dobram; no scheduler, Draft or carried hands in poker.
# 7: the 21's bet has no ceiling but the stack; no double or split once a hand drew (the bust
# insurance no longer gives them back); a split cursed card keeps its toll.
# 8: the 21's wave 1 cards join the rooms' catalog.
# 9: the poker's wave 1 cards join the rooms' catalog, the Mordaça goes with the bet, the Coringa
# from the flop.
# 10: the 21's chaos cards are dealt to each hand and played on their owner's own turn, acting at
# once; no scheduler in the 21; a split ace is judged by its own card.
# 11: chess has ten chaos cards, each a file of its own: both sides are dealt the same (the AI too),
# the personal ones act at once, and the Lava burns at its owner's next turn (wave 1 spec §12).
# 12: a piece on the Ice stops before a wall; the move used to be refused.
RULES_VERSION = 12

# The run's own rules (its map, deals, bosses and numbers), apart from the games': tuning the run
# never ends a room's match, and a new card never touches a run in progress.
# 2: the run keeps which fights of the act were lost, for the red crosses on the map.
# 3: at the shop a deal is paid in full, or for less money with something in exchange.
# 4: the Gravedigger's Lava and the Ice Queen's Ice come back sooner; the Fortune Teller and the
# Magnate bring fewer chips.
RUN_VERSION = 4
