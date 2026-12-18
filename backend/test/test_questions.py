import sys
import types
import unittest
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.questions import get_db, router  # noqa: E402
from db.models import Attempt, Base, Question, User, QuestionList, QuestionListItem  # noqa: E402
from auth.security import hash_password, verify_password, get_token
from auth.dependencies import get_user
from rag.retrieve import retrieve_all_attempted, retrieve_attempted_by_topic

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

database_connect = types.ModuleType("db.connect")
database_connect.SessionLocal = lambda: None
sys.modules.setdefault("db.connect", database_connect)

@compiles(BigInteger, "sqlite")
def _compile_bigint_for_sqlite(_type, _compiler, **_kwargs):
    return "INTEGER"

TEST_USERNAME = "tester"
TEST_PWD = "password"
token = get_token("1", TEST_USERNAME)
headers = {"Authorization": f"Bearer {token}"}

class QuestionEndpointTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)

        app = FastAPI()
        app.include_router(router)

        def override_get_db():
            with self.session_factory() as db:
                yield db

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)
        self._seed_database()

    def tearDown(self):
        self.client.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def _seed_database(self):
        with self.session_factory.begin() as db:
            # Add user
            test_user = User(
                id=1, username=TEST_USERNAME, hashed_pwd=hash_password(TEST_PWD)
            )
            db.add(test_user)

            # Add questions
            two_sum = Question(
                id=1, name="Two Sum", topic="Arrays", difficulty="Easy"
            )
            add_numbers = Question(
                id=2,
                name="Add Two Numbers",
                topic="Linked List",
                difficulty="Medium",
            )
            binary_search = Question(
                id=3,
                name="Binary Search",
                topic="Arrays",
                difficulty="Easy",
            )
            db.add_all([two_sum, add_numbers, binary_search])

            # Add Attempts
            db.add_all(
                [
                    Attempt(
                        id=1,
                        user_id=1,
                        question_id=1,
                        body="First solution",
                        proficiency="Poor",
                        created_at=datetime(2025, 1, 1, 10, tzinfo=timezone.utc),
                    ),
                    Attempt(
                        id=2,
                        user_id=1,
                        question_id=1,
                        body="Improved solution",
                        proficiency="Good",
                        created_at=datetime(2025, 1, 2, 10, tzinfo=timezone.utc),
                    ),
                    Attempt(
                        id=3,
                        user_id=1,
                        question_id=2,
                        body="Linked list solution",
                        proficiency="Poor",
                        created_at=datetime(2025, 1, 2, 12, tzinfo=timezone.utc),
                    ),
                ]
            )

            # Add a list
            my_list = QuestionList(
                id=1,
                user_id=1,
                name="Strong 10",
            )
            db.add(my_list)

            # Add list items
            db.add_all([
                QuestionListItem(
                    user_id=1,
                    list_id=1,
                    question_id=1,
                ),
                QuestionListItem(
                    user_id=1,
                    list_id=1,
                    question_id=2,
                )
            ])

    def test_topics_are_unique_and_sorted(self):
        response = self.client.get("/topics")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), ["Arrays", "Linked List"])

    def test_recommendation_retrieval_only_returns_this_users_attempts(self):
        with self.session_factory.begin() as db:
            db.add(User(id=2, username="other", hashed_pwd="hash"))
            db.add(
                Attempt(
                    user_id=2,
                    question_id=3,
                    body="Binary search solution",
                    proficiency="Good",
                )
            )

        with self.session_factory() as db:
            topic_questions = retrieve_attempted_by_topic(db, 1, "Arrays")
            all_questions = retrieve_all_attempted(db, 1)
            other_user_questions = retrieve_attempted_by_topic(db, 2, "Arrays")

        self.assertEqual([question.name for question in topic_questions], ["Two Sum"])
        self.assertEqual(
            [question.name for question in all_questions],
            ["Two Sum", "Add Two Numbers"],
        )
        self.assertEqual(
            [question.name for question in other_user_questions], ["Binary Search"]
        )

    def test_attempts_are_returned_newest_first(self):
        response = self.client.get("/1/attempts", headers=headers)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [attempt["body"] for attempt in response.json()],
            ["Improved solution", "First solution"],
        )

    def test_all_questions_include_attempts(self):
        response = self.client.get("/all", headers=headers)
        self.assertEqual(response.status_code, 200)
        questions = response.json()
        self.assertEqual([question["name"] for question in questions], [
            "Two Sum", "Add Two Numbers", "Binary Search"
        ])
        self.assertEqual(questions[0]["attempts"][0]["proficiency"], "Good")
        self.assertEqual(questions[2]["attempts"], [])

    def test_search_supports_question_filters(self):
        response = self.client.get(
            "search", params={"name": "sum", "difficulty": "Easy"},
            headers=headers
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual([question["name"] for question in response.json()], ["Two Sum"])

    def test_search_proficiency_uses_latest_attempt(self):
        response = self.client.get(
            "/search", params={"proficiency": "Good"}, headers=headers
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual([question["name"] for question in response.json()], ["Two Sum"])

    def test_search_can_filter_by_attempt_day(self):
        response = self.client.get(
            "/search", params={"created_at": "2025-01-02T00:00:00Z", "user_id": 1}, headers=headers
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [question["name"] for question in response.json()],
            ["Two Sum", "Add Two Numbers"],
        )

    def test_new_question_creates_question_and_first_attempt(self):
        response = self.client.post(
            "/new/question",
            json={
                "name": "Valid Parentheses",
                "topic": "Stack",
                "difficulty": "Easy",
                "body": "Use a stack to match brackets.",
                "proficiency": "Good",
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 201, response.text)
        created = response.json()
        self.assertGreater(created["question_id"], 0)
        self.assertGreater(created["attempt_id"], 0)

        stored = self.client.get(f"{created['question_id']}/attempts", headers=headers)
        self.assertEqual(stored.status_code, 200)
        self.assertEqual(stored.json()[0]["body"], "Use a stack to match brackets.")

    def test_new_question_number_conflict_keeps_earliest_name(self):
        with self.session_factory.begin() as db:
            original = Question(
                name="#42 Earlier Name",
                topic="Arrays",
                difficulty="Hard",
            )
            duplicate = Question(
                name="#042 Slightly Different Name",
                topic="Arrays",
                difficulty="Hard",
            )
            db.add_all([original, duplicate])
            db.flush()
            original_id = original.id

        response = self.client.post(
            "/new/question",
            json={
                "name": "#42 New Alternate Name",
                "topic": "Arrays",
                "difficulty": "Hard",
                "body": "Submission details",
                "proficiency": "Good",
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["question_id"], original_id)
        questions = self.client.get("/all", headers=headers).json()
        conflict_questions = [question for question in questions if "Earlier Name" in question["name"]]
        self.assertEqual(len(conflict_questions), 1)
        self.assertEqual(conflict_questions[0]["name"], "#42 Earlier Name")
        self.assertEqual(len(conflict_questions[0]["attempts"]), 1)

    def test_new_attempt_can_be_added_to_an_existing_question(self):
        response = self.client.post(
            "/1/attempts",
            json={"body": "Used a hash map.", "proficiency": "Excellent"},
            headers=headers,
        )

        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["question_id"], 1)
        self.assertGreater(response.json()["attempt_id"], 0)

        stored = self.client.get("/1/attempts", headers=headers)
        self.assertEqual(stored.status_code, 200)
        self.assertEqual(stored.json()[0]["body"], "Used a hash map.")
        self.assertEqual(stored.json()[0]["proficiency"], "Excellent")

    def test_new_attempt_returns_404_for_missing_question(self):
        response = self.client.post(
            "/999/attempts",
            json={"body": "Attempt", "proficiency": "Good"},
            headers=headers,
        )

        self.assertEqual(response.status_code, 404)

    def test_upload_question_list_csv(self):
        csv_content = "ID,Title,Difficulty\n42,Trapping Rain Water,Hard\n"

        response = self.client.post(
            "/new/list",
            params={"list_name": "Array Problems"},
            files={
                "file": (
                    "questions.csv",
                    csv_content,
                    "text/csv",
                )
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["count"], 1)
        self.assertEqual(
            response.json()["questions"][0]["name"],
            "#42 Trapping Rain Water",
        )

        lists = self.client.get("/mylists", headers=headers)
        self.assertEqual(lists.json()[0]["name"], "Array Problems")

    def test_upload_question_list_reuses_existing_question(self):
        existing_name = "#42 Trapping Rain Water"
        with self.session_factory.begin() as db:
            existing_question = Question(
                name=existing_name,
                topic="Arrays",
                difficulty="Hard",
            )
            db.add(existing_question)
            db.flush()
            existing_question_id = existing_question.id

        response = self.client.post(
            "/new/list",
            params={"list_name": "Array Problems"},
            files={
                "file": (
                    "questions.csv",
                    "ID,Title,Difficulty\n42,Trapping Rain Water,Hard\n",
                    "text/csv",
                )
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 200, response.text)
        lists = self.client.get("/mylists", headers=headers)
        list_id = next(
            question_list["id"]
            for question_list in lists.json()
            if question_list["name"] == "Array Problems"
        )
        questions = self.client.get(f"/list/{list_id}", headers=headers)
        self.assertEqual(
            [question["id"] for question in questions.json()],
            [existing_question_id],
        )

    def test_create_list_from_existing_questions_and_csv(self):
        response = self.client.post(
            "/lists",
            data={
                "name": "Interview Prep",
                "description": "Questions to revisit",
                "question_ids": "[1]",
            },
            files={
                "file": (
                    "questions.csv",
                    "name,no,difficulty\nLongest Substring,3,Medium\n",
                    "text/csv",
                )
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 201, response.text)
        created = response.json()
        self.assertEqual(created["description"], "Questions to revisit")
        self.assertEqual(created["question_count"], 2)

        lists = self.client.get("/mylists", headers=headers)
        self.assertEqual(lists.json()[0]["question_count"], 2)
        self.assertEqual(lists.json()[0]["description"], "Questions to revisit")

        members = self.client.get(f"/list/{created['id']}", headers=headers)
        self.assertEqual(
            [question["name"] for question in members.json()],
            ["Two Sum", "#3 Longest Substring"],
        )

    def test_create_list_csv_reuses_question_by_number_when_title_differs(self):
        with self.session_factory.begin() as db:
            existing_question = Question(
                name="#42 Trapping Rain Water",
                topic="Arrays",
                difficulty="Hard",
            )
            db.add(existing_question)
            db.flush()
            existing_question_id = existing_question.id

        response = self.client.post(
            "/lists",
            data={"name": "CSV Import"},
            files={
                "file": (
                    "questions.csv",
                    "name,no,difficulty\nTrapping Rainwater,42,Hard\n",
                    "text/csv",
                )
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 201, response.text)
        members = self.client.get(f"/list/{response.json()['id']}", headers=headers)
        self.assertEqual([question["id"] for question in members.json()], [existing_question_id])

    def test_create_list_keeps_earliest_name_when_question_numbers_conflict(self):
        with self.session_factory.begin() as db:
            earlier = Question(name="#42 Earlier Name", topic="Arrays", difficulty="Hard")
            later = Question(name="#042 Later Name", topic="Arrays", difficulty="Hard")
            db.add_all([earlier, later])
            db.flush()
            earlier_id = earlier.id

        response = self.client.post(
            "/lists",
            data={"name": "Canonical Name"},
            files={
                "file": (
                    "questions.csv",
                    "name,no,difficulty\nAlternate Name,42,Hard\n",
                    "text/csv",
                )
            },
            headers=headers,
        )

        self.assertEqual(response.status_code, 201, response.text)
        members = self.client.get(f"/list/{response.json()['id']}", headers=headers)
        self.assertEqual([question["id"] for question in members.json()], [earlier_id])
        self.assertEqual(members.json()[0]["name"], "#42 Earlier Name")

    def test_list_items(self):
        response = self.client.get("/list/1", headers=headers)

        self.assertEqual(
            [question["name"] for question in response.json()],
            ["Two Sum", "Add Two Numbers"],
        )

    def test_delete_list_removes_list_and_memberships_only(self):
        response = self.client.delete("/lists/1", headers=headers)

        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.client.get("/mylists", headers=headers).json(), [])
        self.assertEqual(self.client.get("/list/1", headers=headers).status_code, 404)
        self.assertEqual(len(self.client.get("/all", headers=headers).json()), 3)

    def test_delete_list_cannot_delete_another_users_list(self):
        with self.session_factory.begin() as db:
            db.add(User(id=2, username="other", hashed_pwd="hash"))
            db.add(QuestionList(id=2, user_id=2, name="Other user's list"))
            db.add(QuestionListItem(user_id=2, list_id=2, question_id=3))

        response = self.client.delete("/lists/2", headers=headers)

        self.assertEqual(response.status_code, 404)
        with self.session_factory() as db:
            self.assertIsNotNone(db.get(QuestionList, 2))
            self.assertIsNotNone(db.get(QuestionListItem, (2, 3)))


if __name__ == "__main__":
    unittest.main(verbosity=2)
