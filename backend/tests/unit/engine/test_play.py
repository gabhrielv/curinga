import pytest

from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact
from app.engine.events.catalog import Catalog, ChaosCardDef, Rarity, Trigger, WhenPlayed
from app.engine.events.play import play_from_hand, playable_indices
from app.engine.events.scheduler import SchedulerState


def card(card_id: str, game: str = "t", **kw: object) -> ChaosCardDef:
    return ChaosCardDef(
        id=card_id,
        game=game,
        rarity=Rarity.COMMON,
        trigger=Trigger("never"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
        **kw,  # type: ignore[arg-type]
    )


CATALOG = Catalog(
    [
        card("t.a"),
        card("t.gated", can_play=lambda state, seat: bool(state["open"])),
        card("other.x", game="other"),
    ]
)
HAND = ("t.a", "t.gated", "other.x")
EMPTY = SchedulerState(pool=())


def playable(scheduler: SchedulerState, open_: bool = True) -> tuple[int, ...]:
    return playable_indices(
        HAND, game="t", owner=0, scheduler=scheduler, catalog=CATALOG, game_state={"open": open_}
    )


def play(
    index: int, scheduler: SchedulerState = EMPTY, open_: bool = True
) -> tuple[SchedulerState, tuple[str, ...], tuple[Fact, ...]]:
    return play_from_hand(
        HAND,
        index,
        game="t",
        owner=0,
        scheduler=scheduler,
        catalog=CATALOG,
        game_state={"open": open_},
        rng=Rng.from_seed(bytes(16), "events"),
        secret_rng=Rng.from_seed(bytes(16), "secret"),
    )


def test_playable_cards_belong_to_the_game_fit_the_table_and_pass_can_play() -> None:
    assert playable(EMPTY) == (0, 1)
    assert playable(EMPTY, open_=False) == (0,)  # can_play refuses
    after_a, _, _ = play(0)
    assert playable(after_a) == (1,)  # "t.a" is already announced


@pytest.mark.parametrize(("index", "open_"), [(3, True), (-1, True), (2, True), (1, False)])
def test_unplayable_cards_raise_card_not_playable(index: int, open_: bool) -> None:
    with pytest.raises(EngineError) as exc:
        play(index, open_=open_)
    assert exc.value.code == "CARD_NOT_PLAYABLE"


def test_playing_removes_the_card_and_announces_it_for_its_owner() -> None:
    scheduler, hand, facts = play(1)
    assert hand == ("t.a", "other.x")
    assert [(e.card_id, e.owner) for e in scheduler.pending] == [("t.gated", 0)]
    assert [f.name for f in facts] == ["card_played", "event_announced"]
