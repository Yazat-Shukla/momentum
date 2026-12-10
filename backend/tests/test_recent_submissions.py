import unittest
from unittest.mock import Mock, patch

from leetcode import (
    LeetCodeClient,
    UserNotFound,
    normalize_recent_accepted_submissions,
)


class RecentAcceptedSubmissionTests(unittest.TestCase):
    def setUp(self):
        self.client = LeetCodeClient(min_delay=0, max_retries=1)
        self.addCleanup(self.client._session.close)

    def test_normalizes_and_sorts_recent_accepted_rows(self):
        rows = [
            {"id": 1, "title": "Older", "titleSlug": "older-problem", "timestamp": "1700000000"},
            {"id": 2, "title": "Newer", "titleSlug": "newer-problem", "timestamp": 1790000000},
            {"id": 3, "title": "", "titleSlug": "empty-title", "timestamp": "1790000001"},
            {"id": 4, "title": "Bad slug", "titleSlug": "../bad", "timestamp": "1790000002"},
            {"id": 5, "title": "Bad timestamp", "titleSlug": "bad-time", "timestamp": "not-a-time"},
        ]

        result = normalize_recent_accepted_submissions(rows)

        self.assertEqual([item["title"] for item in result], ["Newer", "Older"])
        self.assertEqual(result[0]["timestamp"], 1790000000)
        self.assertEqual(result[1]["id"], "1")

    def test_fetches_recent_accepted_submissions(self):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {
            "data": {
                "matchedUser": {"username": "example"},
                "recentAcSubmissionList": [
                    {"id": "22", "title": "Two Sum", "titleSlug": "two-sum", "timestamp": "1790000000"}
                ],
            }
        }
        with patch.object(self.client, "_throttle"), patch.object(
            self.client._session, "post", return_value=response
        ) as post:
            result = self.client._recent_from_network("example", 20)

        self.assertEqual(result[0]["titleSlug"], "two-sum")
        self.assertEqual(result[0]["timestamp"], 1790000000)
        post.assert_called_once()

    def test_unknown_user_is_reported(self):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {"data": {"matchedUser": None, "recentAcSubmissionList": []}}
        with patch.object(self.client, "_throttle"), patch.object(
            self.client._session, "post", return_value=response
        ):
            with self.assertRaises(UserNotFound):
                self.client._recent_from_network("missing-user", 20)

    def test_rejects_invalid_graphql_response(self):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {
            "data": {"matchedUser": {"username": "example"}},
            "errors": [{"message": "upstream query failure"}],
        }
        with patch.object(self.client, "_throttle"), patch.object(
            self.client._session, "post", return_value=response
        ):
            with self.assertRaises(Exception):
                self.client._recent_from_network("example", 20)


if __name__ == "__main__":
    unittest.main()
