import unittest
from datetime import datetime, timezone

from sqlalchemy import BigInteger, create_engine, select
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

from db.models import Attempt, Base, Question, User
from migration.sqlite_to_postgres import Entry, build_target_questions


@compiles(BigInteger, "sqlite")
def _compile_bigint_for_sqlite(_type, _compiler, **_kwargs):
    return "INTEGER"


class MigrationAttemptTests(unittest.TestCase):
    def test_attempts_are_assigned_to_target_user_and_question(self):
        older_created_at = datetime(2025, 1, 1, 10, tzinfo=timezone.utc)
        newer_created_at = datetime(2025, 1, 3, 10, tzinfo=timezone.utc)
        source_entries = [
            Entry(
                id="newer-entry",
                date="2025-01-03",
                title="Two Sum",
                notes=(
                    "#1 Two Sum\nTopic: Arrays\nDifficulty: Easy\n"
                    "Proficiency: Good\nUsed a hash map."
                ),
                category_id="cat-leetcode",
                created_at=newer_created_at,
            ),
            Entry(
                id="older-entry",
                date="2025-01-01",
                title="Two Sum",
                notes=(
                    "#1 Two Sum\nTopic: Arrays\nDifficulty: Easy\n"
                    "Proficiency: Poor\nFirst attempt."
                ),
                category_id="cat-leetcode",
                created_at=older_created_at,
            ),
        ]

        questions = build_target_questions(source_entries, user_id=7)
        self.assertEqual(len(questions), 1)
        self.assertEqual(len(questions[0].attempts), 2)
        self.assertEqual(
            {attempt.proficiency for attempt in questions[0].attempts},
            {"Good", "Poor"},
        )
        self.assertTrue(all(attempt.user_id == 7 for attempt in questions[0].attempts))

        engine = create_engine("sqlite://")
        Base.metadata.create_all(engine)
        try:
            with Session(engine) as db:
                db.add(User(id=7, username="migrated-user", hashed_pwd="hash"))
                db.add_all(questions)
                db.commit()

                question = db.scalar(select(Question).where(Question.name == "#1 Two Sum"))
                attempts = db.scalars(
                    select(Attempt)
                    .where(Attempt.question_id == question.id)
                    .order_by(Attempt.created_at.desc())
                ).all()

                self.assertEqual(len(attempts), 2)
                self.assertTrue(all(attempt.user_id == 7 for attempt in attempts))
                self.assertEqual(
                    [attempt.proficiency for attempt in attempts],
                    ["Good", "Poor"],
                )
                self.assertEqual(
                    [attempt.body for attempt in attempts],
                    ["Used a hash map.", "First attempt."],
                )
        finally:
            Base.metadata.drop_all(engine)
            engine.dispose()


if __name__ == "__main__":
    unittest.main()
