"""Checks for explicit claims about the selected side, result and headline.

No quality scoring here. Skip ambiguous claims, conditionals and incomplete stats.
"""

from __future__ import annotations

import re

NUM = r"\d+(?:\.\d+)?"
WORDS = "零〇一二三四五六七八九十两"
POINTS = re.compile(
    r"(?:独揽|砍下|独砍|拿下|得到|轰下|独得|拿到)\s*(\d{1,3}|["
    + WORDS
    + r"]{1,3})(?:分)?(?![\d多余+＋])"
)
PICK = re.compile(
    r"(?:(?:赛前|临场|当时|原稿|首稿)(?:我(?:们)?)?(?:[^，。！？；\n]{0,22}?)(?:看好|看|选了?|偏向|倾向于?)|(?:大小分|总分)(?:方向|选择|看好|选|看)(?:为|是|了)?)\s*([大小])(?:分(?!差)|盘|(?=\s*\d)|(?=$|[，。；、\s]))"
)
OUTCOME = r"(未命中|没有命中|没中|看错|判断落空|落空|命中|看对|走盘)"
RESULT = re.compile(
    r"(大小分|总分|大分|小分|让分)(?:方向|判断|这项)?(?:也|都|同样|最终|却)?" + OUTCOME
)
TEAM_RESULT = re.compile(
    r"(助攻|失误|篮板|盖帽|抢断)(?:数)?(?:更|还|反而)(多|少)(?:却|仍|反倒|反而|也)?(?:能|能把比赛)?(赢球|取胜|赢了|输球|输了|落败)"
)
METRICS = dict(
    助攻="assists", 失误="turnovers", 篮板="reboundsTotal", 盖帽="blocks", 抢断="steals"
)


def points_number(raw):
    if raw.isdigit():
        return int(raw)
    digits = dict(zip("零〇一二三四五六七八九两", (0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 2)))
    if raw in digits:
        return digits[raw]
    if re.fullmatch("[一二三四五六七八九]?十[一二三四五六七八九]?", raw):
        a, b = raw.split("十")
        return digits.get(a, 1) * 10 + digits.get(b, 0)


def explicit_conflicts(editorial, context):
    game = context.get("game") or {}
    market = context.get("public_market_reference_review") or {}
    spread = market.get("spread") or {}
    total = market.get("total") or {}
    expected = {"over": "大", "under": "小"}.get(total.get("lean"))
    issues = []

    def emit(code, field, found, want):
        issues.append(dict(code=code, field=field, quote=found, expected=want))

    for field in ("title", "short_review", "article"):
        text = str(editorial.get(field) or "")
        for part in re.split(r"[；。！？\n]", text):
            if re.search(
                "假如|一旦|如果|假设|倘若|若是|原本可以|本可以|并非|并未|没有选|不是|不该|未必|假使|有人|外界|球迷|市场看|有人说|不看|没选|没看|原本以为",
                part,
            ):
                continue
            for m in PICK.finditer(part):
                if re.search(
                    "三分|篮板|分差|比分|领先|场面|阵容|体能看|节奏看", m[0]
                ) and not m[0].endswith(("大分", "小分")):
                    continue
                if expected and expected != m[1]:
                    emit(
                        "selected_total_direction_mismatch",
                        field,
                        m[0],
                        expected + "分",
                    )
            for m in RESULT.finditer(part):
                if re.search(
                    "误差|点估计|比分|球员|个人|单节|半场", part[: m.start()][-9:]
                ):
                    continue
                chosen = spread if m[1] == "让分" else total
                wanted = chosen.get("settlement")
                if wanted not in ("win", "loss", "push"):
                    continue
                if m[1] in ("大分", "小分") and (not expected or m[1][0] != expected):
                    continue
                claim = (
                    "win"
                    if m[2] in ("命中", "看对")
                    else "push"
                    if m[2] == "走盘"
                    else "loss"
                )
                if claim != wanted:
                    emit("settlement_mismatch", field, m[0], wanted)
            for side in ("away", "home"):
                name = (game.get(side) or {}).get("name")
                if not name or spread.get("lean_side") not in ("away", "home"):
                    continue
                for m in re.finditer(
                    re.escape(name)
                    + r"(?:队)?\s*(?:受让|让|[+-])\s*"
                    + NUM
                    + r"\s*分?(?:的)?方向(?:也|却)?"
                    + OUTCOME,
                    part,
                ):
                    # A quoted line by itself is not a chosen side.
                    if side != spread["lean_side"] and not re.search(
                        r"盘口|假如|若|反选|改选", part[: m.start()][-6:]
                    ):
                        emit(
                            "selected_spread_direction_mismatch",
                            field,
                            m[0],
                            spread["lean_side"],
                        )
            projected = (context.get("prediction") or {}).get("expected_total")
            if type(projected) in (float, int) and re.search(
                "赛前|当时|原稿|临场", part
            ):
                for m in re.finditer(
                    r"(?:预计总分|总分预计|总分预测(?:为|是)?|总分留在|总分落在)\s*低(\d{2}0)[sS]",
                    part,
                ):
                    if not int(m[1]) <= projected < int(m[1]) + 5:
                        emit("total_band_mismatch", field, m[0], projected)

    title = str(editorial.get("title") or "")
    if not re.search(
        r"？|\?|末节|单节|半场|上半|下半|首节|加时|第.节|前三节|替补|首发|若|能否",
        title,
    ):
        h, a = game.get("home_score"), game.get("away_score")
        if all(type(n) in (float, int) for n in (h, a)) and h != a:
            win = "home" if h > a else "away"
            for m in TEAM_RESULT.finditer(title):
                key = METRICS[m[1]]
                scores = {}
                for side in ("away", "home"):
                    rr = [
                        r
                        for r in context.get("team_boxscores") or []
                        if r.get("side") == side
                    ]
                    if len(rr) == 1 and type(rr[0].get(key)) in (float, int):
                        scores[side] = rr[0][key]
                if len(scores) != 2:
                    continue
                diff = scores[win] - scores["away" if win == "home" else "home"]
                if m[3] in ("输球", "输了", "落败"):
                    diff = -diff
                if diff == 0 or (diff > 0) != (m[2] == "多"):
                    emit("title_team_stat_direction_mismatch", "title", m[0], scores)
    for clause in re.split(r"[\n，。：,、；]", title):
        if re.search(
            "三分|罚球|末节|半场|篮板|助攻|单节|首节|加时|第.节|合力|合砍|联手|生涯|\\?|？|若|前三节|半节|上半|下半",
            clause,
        ):
            continue
        for m in POINTS.finditer(clause):
            if re.match(
                r"[零〇一二三四五六七八九十多余+＋次个记投板]", clause[m.end() :]
            ):
                continue
            name = clause[: m.start()].strip()
            rows = [
                x
                for x in context.get("key_players") or []
                if len(name) >= 2 and name in (x["name"], x["name"].split("·")[-1])
            ]
            val = points_number(m[1])
            if (
                len(rows) == 1
                and type(rows[0].get("points")) in (float, int)
                and val is not None
                and val != rows[0]["points"]
            ):
                emit("title_points_mismatch", "title", clause, rows[0]["points"])
    return issues
