"""N投M中 and N罚M中 use attempts first, unlike a US box score."""
import re

_SHOTS = re.compile(r'(?<![\d.])(?P<attempted>\d{1,3})\s*[投罚]\s*(?P<made>\d{1,3})\s*中(?![锋场])')


def impossible_shots(text):
    return [
        {"code": "made_exceeds_attempts", "quote": match[0],
         "attempts": int(match["attempted"]), "made": int(match["made"])}
        for match in _SHOTS.finditer(text)
        if int(match["made"]) > int(match["attempted"])
    ]
