"""The version of the game rules a match was played under.

Bump it whenever the same seed and the same actions would replay to a different match (a new
trigger, a changed rule). Matches store it; replays and recovery refuse any other version.
"""

RULES_VERSION = 2  # 2: random chaos triggers for every card (F2)
