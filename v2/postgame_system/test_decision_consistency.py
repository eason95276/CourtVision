import pytest

from .article_contract import validate_article
from .decision_consistency import explicit_conflicts


def facts():
    return dict(
        game=dict(
            home={"name": "黄蜂"},
            away={"name": "开拓者"},
            home_score=108,
            away_score=119,
        ),
        public_market_reference_review=dict(
            quote=dict(home_spread=4.5, away_spread=-4.5),
            spread=dict(lean_side="home", lean_line=4.5, settlement="loss"),
            total=dict(lean="over", settlement="win"),
        ),
        prediction=dict(expected_total=216),
        team_boxscores=[dict(side="home", assists=23), dict(side="away", assists=33)],
        key_players=[dict(name="库珀·弗拉格", points=48)],
    )


@pytest.mark.parametrize(
    "field,bad,code",
    [
        (
            "article",
            "大分方向命中，但赛前以防守强度和疲劳为由看小。",
            "selected_total_direction_mismatch",
        ),
        ("article", "开拓者让4.5分方向未命中", "selected_spread_direction_mismatch"),
        ("article", "赛前预计总分低220s", "total_band_mismatch"),
        ("short_review", "让分方向命中", "settlement_mismatch"),
        ("article", "大小分同样落空", "settlement_mismatch"),
        (
            "title",
            "篮板虽多难换分\n助攻更少却赢球",
            "title_team_stat_direction_mismatch",
        ),
        ("title", "弗拉格独揽四十\n公牛后场哑火难", "title_points_mismatch"),
        ("title", "弗拉格独得42分", "title_points_mismatch"),
    ],
)
def test_explicit_claims(field, bad, code):
    issues = validate_article({"article": "常规时间打平。", field: bad}, facts())
    assert any(i["code"] == code for i in issues)


@pytest.mark.parametrize(
    "field,good",
    [
        ("article", "开拓者让4.5分，选择黄蜂受让4.5分，大分方向命中。"),
        ("article", "如果赛前看小，这场会错。"),
        ("article", "赛前看好小分差取胜。"),
        ("article", "我赛前看好大比分取胜。"),
        ("article", "全场实际总分偏低，赛前选大。"),
        ("title", "篮板更多却输球"),
        ("title", "助攻更多却输球？"),
        ("title", "弗拉格独揽四十八"),
        ("title", "弗拉格拿下四十多分"),
        ("title", "弗拉格末节拿下16分"),
        ("title", "弗拉格砍下48分"),
    ],
)
def test_contextual_clauses(field, good):
    assert explicit_conflicts({field: good}, facts()) == []


def test_unknown_never_implies_contradiction():
    assert not explicit_conflicts(
        {"title": "助攻更少却赢球", "article": "赛前选小。"}, {}
    )


def test_unattended_headline(monkeypatch):
    from v2.pregame_system.editorial_titles import normalize_poem_title

    monkeypatch.setenv("COURTVISION_AUTONOMOUS", "1")
    assert normalize_poem_title("谁能挡住弗拉格？") == "谁能挡住弗拉格？"
    assert normalize_poem_title("弗拉格拿下48分") == "弗拉格拿下48分"
    assert normalize_poem_title("x") is None
    monkeypatch.delenv("COURTVISION_AUTONOMOUS")
    assert normalize_poem_title("谁能挡住弗拉格？") is None
