import json
import unittest

from main import normalize


class NormalizeProfileTests(unittest.TestCase):
    def test_normalizes_profile_and_nested_calendar_json(self):
        raw = {
            "username": "Yazat_Shukla",
            "profile": {"ranking": 3490842},
            "submitStatsGlobal": {"acSubmissionNum": [
                {"difficulty": "All", "count": 36, "submissions": 43},
                {"difficulty": "Easy", "count": 26, "submissions": 31},
                {"difficulty": "Medium", "count": 8, "submissions": 10},
                {"difficulty": "Hard", "count": 2, "submissions": 2},
            ]},
            "tagProblemCounts": {
                "fundamental": [{"tagName": "Array", "problemsSolved": 11}],
                "intermediate": [{"tagName": "Database", "problemsSolved": 5}],
                "advanced": [{"tagName": "Dynamic Programming", "problemsSolved": 1}],
            },
            "userCalendar": {
                "streak": 7,
                "totalActiveDays": 2,
                "submissionCalendar": json.dumps({"1796083200": 2, "1796169600": 1}),
            },
        }

        result = normalize(raw)

        self.assertEqual(result["username"], "Yazat_Shukla")
        self.assertEqual(result["ranking"], 3490842)
        self.assertEqual(result["totalSolved"], 36)
        self.assertEqual(result["difficulty"], {"easy": 26, "medium": 8, "hard": 2})
        self.assertEqual(result["streak"], 7)
        self.assertEqual(result["totalActiveDays"], 2)
        self.assertEqual(result["submissionCalendar"], {"1796083200": 2, "1796169600": 1})
        self.assertEqual(result["tagCounts"]["Array"], 11)
        self.assertEqual(result["tagCounts"]["Database"], 5)
        self.assertTrue(result["lastSynced"])

    def test_accepts_already_parsed_calendar(self):
        raw = {
            "username": "sample",
            "profile": {},
            "submitStatsGlobal": {"acSubmissionNum": []},
            "tagProblemCounts": {},
            "userCalendar": {
                "streak": 0,
                "totalActiveDays": 1,
                "submissionCalendar": {"1234567890": "3", "bad": 9},
            },
        }
        result = normalize(raw)
        self.assertEqual(result["submissionCalendar"], {"1234567890": 3})


if __name__ == "__main__":
    unittest.main()
