"""Review regressions: honest recovery confirmation."""
import datetime
import tempfile
import unittest
from pathlib import Path

import test_monitor as f

mod = f.mod


class ReviewRegressions(unittest.TestCase):
    def stabilizer(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        return mod.Stabilizer(f.settings(hysteresis=True), {}, mod.Journal(Path(directory.name) / 'journal', 1024, 2))

    def observe(self, stabilizer, status, seconds):
        now = f.NOW + datetime.timedelta(seconds=seconds)
        return stabilizer.apply([mod.Check('archiver', status, 'synthetic', now,
                                          prompt=status == mod.CRITICAL)], now)[0]

    def test_warning_time_cannot_count_as_confirmed_ok(self):
        stable = self.stabilizer()
        self.observe(stable, mod.CRITICAL, 0)
        for t in (60, 120, 180):
            self.observe(stable, mod.WARNING, t)
        for t in (240, 300, 360):
            self.assertEqual(self.observe(stable, mod.OK, t).status, mod.CRITICAL)
        self.assertEqual(self.observe(stable, mod.OK, 420).status, mod.OK)

    def test_blind_gap_cannot_count_as_confirmed_recovery(self):
        stable = self.stabilizer()
        self.observe(stable, mod.CRITICAL, 0)
        self.observe(stable, mod.OK, 60)
        self.assertEqual(self.observe(stable, mod.OK, 420).status, mod.CRITICAL)
        for t in (480, 540):
            self.assertEqual(self.observe(stable, mod.OK, t).status, mod.CRITICAL)
        self.assertEqual(self.observe(stable, mod.OK, 600).status, mod.OK)


if __name__ == '__main__':
    unittest.main()
