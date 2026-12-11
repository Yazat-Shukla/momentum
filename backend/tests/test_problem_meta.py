import unittest
from unittest.mock import Mock, patch

import requests

import problem_meta


class ProblemMetaTests(unittest.TestCase):
    def setUp(self):
        problem_meta._fetch_cached.cache_clear()

    def tearDown(self):
        problem_meta._fetch_cached.cache_clear()

    def test_extracts_full_problem_url(self):
        self.assertEqual(
            problem_meta.extract_slug("https://leetcode.com/problems/employee-bonus/"),
            "employee-bonus",
        )

    def test_accepts_bare_slug(self):
        self.assertEqual(problem_meta.extract_slug("two-sum"), "two-sum")

    def test_rejects_untrusted_or_invalid_slug(self):
        with self.assertRaises(ValueError):
            problem_meta.extract_slug("https://example.com/not-a-problem")
        with self.assertRaises(ValueError):
            problem_meta.extract_slug("../bad")
        with self.assertRaises(ValueError):
            problem_meta.extract_slug("https://example.com/leetcode.com/problems/two-sum/")

    @patch("problem_meta.requests.post")
    def test_fetches_and_normalizes_metadata(self, post):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {
            "data": {
                "question": {
                    "questionFrontendId": "577",
                    "title": "Employee Bonus",
                    "titleSlug": "employee-bonus",
                    "difficulty": "Easy",
                    "isPaidOnly": False,
                    "topicTags": [{"name": "Database", "slug": "database"}],
                }
            }
        }
        post.return_value = response

        result = problem_meta._fetch("employee-bonus")

        self.assertEqual(result["questionFrontendId"], "577")
        self.assertEqual(result["title"], "Employee Bonus")
        self.assertEqual(result["topicTags"][0]["slug"], "database")
        self.assertFalse(result["isPaidOnly"])
        post.assert_called_once()

    @patch("problem_meta.requests.post")
    def test_successful_metadata_is_cached(self, post):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {"data": {"question": {
            "questionFrontendId": "1",
            "title": "Two Sum",
            "titleSlug": "two-sum",
            "difficulty": "Easy",
            "isPaidOnly": False,
            "topicTags": [],
        }}}
        post.return_value = response

        problem_meta._fetch("two-sum")
        problem_meta._fetch("two-sum")

        post.assert_called_once()

    @patch("problem_meta.requests.post", side_effect=requests.RequestException("offline"))
    def test_network_failure_is_reported(self, _post):
        with self.assertRaises(problem_meta.UpstreamUnavailable):
            problem_meta._fetch("two-sum")


if __name__ == "__main__":
    unittest.main()
