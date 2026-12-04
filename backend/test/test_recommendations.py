import unittest

from pydantic import ValidationError

from rag.workflow import Question, repeated_question_names


class RecommendationValidationTests(unittest.TestCase):
    def test_recommendation_requires_a_leetcode_number(self):
        with self.assertRaises(ValidationError):
            Question(name="Two Sum", difficulty="easy")

    def test_excludes_by_number_even_if_title_differs(self):
        recommendations = [
            Question(leetcode_no=1, name="Different title", difficulty="easy")
        ]

        self.assertEqual(
            repeated_question_names(recommendations, ["#1 Two Sum"]),
            ["Different title"],
        )

    def test_excludes_case_and_punctuation_variants_by_name(self):
        recommendations = [
            Question(leetcode_no=99, name=" two-sum! ", difficulty="easy")
        ]

        self.assertEqual(
            repeated_question_names(recommendations, ["#1 Two Sum"]),
            [" two-sum! "],
        )

    def test_keeps_unattempted_questions(self):
        recommendations = [
            Question(leetcode_no=15, name="3Sum", difficulty="medium")
        ]

        self.assertEqual(
            repeated_question_names(recommendations, ["#1 Two Sum"]), []
        )


if __name__ == "__main__":
    unittest.main()
