import json
import tempfile
import unittest
from pathlib import Path

from scripts.edition import comparison, prepare
from v2.shot_checks import impossible_shots


class EditionTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(__file__).resolve().parents[2]
        self.notes = json.loads((self.root / "config/edition_notes.json").read_text(encoding="utf-8"))

    def test_periods_are_bound_to_the_published_postgame(self):
        gid = next(iter(self.notes))
        def lookup():
            rows = prepare(self.root / "public_data", self.notes)["games"]
            return next(row for row in rows if row["game_id"] == gid)
        self.assertEqual(lookup()["linescore"]["away"], self.notes[gid]["away"])
        self.notes[gid]["version"] = "outdated"
        self.assertNotIn("linescore", lookup())

    def test_invalid_period_totals_are_rejected(self):
        next(iter(self.notes.values()))["home"][0] += 1
        with self.assertRaisesRegex(ValueError, "Invalid quarter totals"):
            prepare(self.root / "public_data", self.notes)

    def test_recap_revision_is_bound_to_its_source(self):
        gid = "espn:401909884"
        def line():
            return next(row['linescore'] for row in prepare(self.root / 'public_data', self.notes)['games']
                        if row['game_id'] == gid)
        revised = line()['recap']
        self.assertNotIn('source', revised)
        self.assertIn('前三节10中4', ''.join(revised['paragraphs']))
        self.notes[gid]['recap']['source'] = 'different'
        self.assertNotIn('recap', line())

    def test_blank_edited_copy_is_rejected(self):
        self.notes["espn:401909884"]["recap"]["paragraphs"] = ["  "]
        with self.assertRaisesRegex(ValueError, "Invalid edited recap"):
            prepare(self.root / "public_data", self.notes)

    def test_correction_must_match_archived_text(self):
        next(iter(self.notes.values()))["edit"] = ["missing phrase", "corrected phrase"]
        with self.assertRaisesRegex(ValueError, "Unmatched score correction"):
            prepare(self.root / "public_data", self.notes)

    def test_made_shots_must_match_score_and_team(self):
        first = next(iter(self.notes.values()))["made"]["away"]
        for field, value in (("team", "OTHER"), ("free", first["free"]+1), ("twos", -1)):
            original = first[field]
            first[field] = value
            with self.assertRaisesRegex(ValueError, "Invalid scoring breakdown"):
                prepare(self.root / "public_data", self.notes)
            first[field] = original

    def fixture(self):
        version = dict(input_cutoff_at="2026-11-01T06:00:00+08:00",
                       generated_at="2026-11-01T07:00:00+08:00",
                       published_at="2026-11-01T07:30:00+08:00",
                       judgment={"final_prediction":dict(winner_side="away",expected_margin=6.5,expected_total=220)})
        return dict(prediction={"version":version},game=dict(status="final",tipoff="2026-11-01T00:00:00Z",
                    home={"score":110},away={"score":105}))

    def test_wrong_side_uses_signed_margin(self):
        result = comparison(self.fixture())
        self.assertFalse(result["correct"])
        self.assertEqual(result["margin_error"],11.5)
        self.assertEqual(result["total_error"],5)

    def test_retroactively_archived_drafts_are_readable_but_unscored(self):
        row = self.fixture()
        row['game']['archive_entry'] = {'kind':'pregame_draft'}
        self.assertIsNone(comparison(row))
        archive = prepare(self.root / 'public_data',self.notes)['games']
        drafts = [r for r in archive if r.get('home_record',{}).get('game',{}).get('archive_entry')]
        for entry in drafts:
            self.assertIsNone(entry.get('outcome'))
            self.assertEqual(entry['home_record']['prediction']['version']['stage'],'EARLY_PREVIEW')

    def test_late_prediction_is_excluded(self):
        row=self.fixture()
        row["prediction"]["version"]["published_at"]=row["game"]["tipoff"]
        self.assertIsNone(comparison(row))

    def test_unknowns_and_unfinished_games(self):
        row=self.fixture()
        row["game"]["status"]="in"
        self.assertIsNone(comparison(row))
        row["game"]["status"]="final"
        row["game"]["home"]["score"]=None
        self.assertIsNone(comparison(row))

    def test_modified_archive_fails_before_publish(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/"games").mkdir()
            (root/"games/g.json").write_text('{"public_sha256":"old"}')
            (root/"index.json").write_text(json.dumps({"games":[dict(game_id="g", file="games/g.json")]}))
            with self.assertRaisesRegex(ValueError,"Content hash"):
                prepare(root)

    def test_shots(self):
        self.assertEqual([r['quote'] for r in impossible_shots('三分0投4中，13 投 20 中，1罚2中。')],
                         ['0投4中','13 投 20 中','1罚2中'])
        for line in ['三分4投0中','20投13中，11罚11中','场均3.5投6中','上场20分钟抢下8个篮板','0罚0中']:
            self.assertFalse(impossible_shots(line))

    def test_johnson_source_preserved_and_display_fixed(self):
        row = next(r for r in prepare(self.root / "public_data", self.notes)["games"]
                   if r["game_id"] == "espn:401909843")
        raw = json.loads((self.root / "public_data" / row["file"]).read_bytes())["postgame"]["postgame"]["article"]
        original, replacement = row["linescore"]["edit"]
        self.assertEqual(impossible_shots(raw)[0]["quote"],"9投16中")
        self.assertIn("16投9中", replacement)
        self.assertFalse(impossible_shots(raw.replace(original, replacement)))
        self.assertEqual(row["linescore"]["edit_basis"],"球员技术统计")

    def test_pregame_note_requires_the_same_version_reference_and_text(self):
        gid = 'espn:401909838'
        def active():
            game = next(r for r in prepare(self.root / 'public_data', self.notes)['games']
                        if r['game_id'] == gid)
            return game['linescore'].get('pregame_correction')

        original = self.notes[gid]['pregame_correction'].copy()
        self.assertEqual(active(), original)
        self.notes[gid]['pregame_correction'] = dict(original, version='obsolete')
        self.assertIsNone(active())
        for bad_field in ({'line': -original['line']}, {'side': 'home'},
                          {'quote': 'missing from this article'}):
            with self.subTest(bad_field=bad_field):
                self.notes[gid]['pregame_correction'] = {**original, **bad_field}
                with self.assertRaisesRegex(ValueError, 'Unmatched pregame correction'):
                    active()
