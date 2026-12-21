"""Regression guards for the public, version-bound reading edition."""
import copy
import json
from pathlib import Path
from unittest import TestCase

from scripts.edition import prepare, verified_reading


class ReadingEdition(TestCase):
    def setUp(self):
        self.root = Path(__file__).resolve().parents[2]
        self.notes = json.loads((self.root / "config/edition_notes.json").read_bytes())
        self.note = self.notes["espn:401910145"]
        self.row = json.loads((self.root / "public_data/games/espn_401910145.json").read_bytes())

    def check(self):
        return verified_reading(self.row, self.row["public_sha256"], self.note)

    def test_no_correction_bleed(self):
        self.note["reading"]["base"] = "another-version"
        self.assertIsNone(self.check())

    def test_revised_payload_prevents_stale_overlay(self):
        self.row["public_sha256"] = "new"
        self.assertIsNone(self.check())

    def test_forged_postgame_and_timing_rejected(self):
        self.row["postgame"]["postgame"]["base_prediction_version_id"] = "different"
        with self.assertRaises(ValueError):
            self.check()

    def test_frozen_history(self):
        self.assertEqual([v["side"] for v in self.check()["history"]], ["home","away"])
        self.note["reading"]["history"][0]["at"] = self.row["game"]["tipoff"]
        with self.assertRaises(ValueError):
            self.check()

    def test_reviewed_text_has_separate_origin(self):
        before = copy.deepcopy(self.notes)
        index = prepare(self.root / "public_data", self.notes)
        self.assertEqual(before, self.notes)
        edits = [e["reading"] for e in index["games"] if e.get("reading")]
        self.assertEqual(len(edits), 3)
        for e in edits:
            self.assertTrue(e["correction"])
            self.assertNotIn("助攻更少却赢球", e["headline"])
            self.assertNotIn("低220s", "".join(e["paragraphs"]))
            self.assertNotIn("赛前以防守强度和疲劳为由看小", "".join(e["paragraphs"]))
