"""Automated tests for the dependency-free mathematical core.

Run: python -m unittest discover -s tests -v
"""
import datetime as dt
import math
import unittest

from cliniccast.core_math import (bias_pct, classify_reliability, expanding_origins,
                                  mae, mape, monday_of, prediction_intervals,
                                  reconcile_bottom_up, required_beds, rmse,
                                  scenario_multiplier, wape)


class TestCoreMath(unittest.TestCase):
    def test_monday_of(self):
        self.assertEqual(monday_of(dt.date(2026, 12, 7)), dt.date(2026, 12, 7))
        self.assertEqual(monday_of(dt.date(2026, 12, 13)), dt.date(2026, 12, 7))

    def test_required_beds(self):
        self.assertAlmostEqual(required_beds(700, 5.2, 0.82), 700 * 5.2 / (7 * 0.82))
        with self.assertRaises(ValueError):
            required_beds(10, 5, 0)

    def test_metrics(self):
        f, a = [10, 20, 30], [12, 18, 30]
        self.assertAlmostEqual(mae(f, a), (2 + 2 + 0) / 3)
        self.assertAlmostEqual(rmse(f, a), math.sqrt((4 + 4 + 0) / 3))
        self.assertAlmostEqual(wape(f, a), 4 / 60 * 100)
        self.assertAlmostEqual(bias_pct(f, a), 0.0)
        m, exclusions = mape(f, [0, 18, 30])
        self.assertEqual(exclusions, 1)
        self.assertAlmostEqual(m, (2 / 18) * 100 / 2)

    def test_bias_formula(self):
        self.assertAlmostEqual(bias_pct([110, 90], [100, 100]), 0.0)
        self.assertAlmostEqual(bias_pct([120, 120], [100, 100]), 20.0)

    def test_prediction_intervals_ordering(self):
        out = prediction_intervals([100] * 13, [-10, -5, 0, 5, 10, -8, 3, 7, -2, 2])
        self.assertEqual(len(out["lower_80"]), 13)
        for i in range(13):
            self.assertLessEqual(out["lower_95"][i], out["lower_80"][i])
            self.assertLessEqual(out["lower_80"][i], 100)
            self.assertGreaterEqual(out["upper_80"][i], 100)
            self.assertGreaterEqual(out["upper_95"][i], out["upper_80"][i])
            self.assertGreaterEqual(out["lower_95"][i], 0)

    def test_reconciliation_coherence(self):
        leaves = {"NET|H1|D1|S1": [1, 2, 3], "NET|H1|D1|S2": [4, 5, 6], "NET|H2|D2|S1": [10, 10, 10]}
        out = reconcile_bottom_up(leaves, 3)
        self.assertEqual(out["NET"], [15, 17, 19])
        self.assertEqual(out["NET|H1"], [5, 7, 9])
        self.assertEqual(out["NET|H1|D1"], [5, 7, 9])

    def test_scenario_multiplier(self):
        self.assertAlmostEqual(scenario_multiplier(100), 100)
        self.assertAlmostEqual(scenario_multiplier(100, dengue_pct=50), 130)
        self.assertAlmostEqual(scenario_multiplier(100, promotion_pct=10, price_pct=10, elasticity=-0.4), 106)
        self.assertEqual(scenario_multiplier(100, holiday_pct=-200), 0)

    def test_reliability(self):
        self.assertEqual(classify_reliability(0.98, 6, 2, 1000, 0.3, 2), "High")
        self.assertEqual(classify_reliability(0.5, 35, 25, 10, 2.0, 20), "Low")

    def test_expanding_origins_no_leakage(self):
        origins = expanding_origins(200, 13, 3, 52)
        self.assertEqual(origins, [187, 174, 161])
        self.assertTrue(all(o + 13 <= 200 for o in origins))


if __name__ == "__main__":
    unittest.main()
