import unittest

from leetcode import filter_accepted_submissions_for_day


class DailyAcceptedSubmissionTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            {"id": "1", "title": "Late UTC", "titleSlug": "late-utc", "timestamp": "1796513400"},
            {"id": "2", "title": "Earlier", "titleSlug": "earlier", "timestamp": "1796472000"},
        ]

    def test_filters_using_requested_local_timezone(self):
        # The first timestamp is near midnight UTC and belongs to the next date in Asia/Kolkata.
        result = filter_accepted_submissions_for_day(
            self.rows, "2026-12-06", "Asia/Kolkata"
        )
        self.assertEqual([row["titleSlug"] for row in result], ["late-utc"])

    def test_rejects_invalid_date(self):
        with self.assertRaises(ValueError):
            filter_accepted_submissions_for_day(self.rows, "06-12-2026", "Asia/Kolkata")

    def test_rejects_invalid_timezone(self):
        with self.assertRaises(ValueError):
            filter_accepted_submissions_for_day(self.rows, "2026-12-06", "Not/A_Timezone")


if __name__ == "__main__":
    unittest.main()
