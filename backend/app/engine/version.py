"""The version of the game rules a match was played under.

Bump it whenever the same seed and the same actions would re-simulate a different match (a new
trigger, a changed rule). Matches store it; recovery and the verify CLI refuse any other version.
"""

# 2: random chaos triggers for every card (F2). 3: a short big blind keeps the full call.
# 4: short all-ins that add up to a full raise reopen the action (TDA).
RULES_VERSION = 4
