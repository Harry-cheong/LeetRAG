from fastapi import APIRouter, Depends, HTTPException, Query, File, Form, UploadFile, Response
from sqlalchemy import select, and_, delete, func
from sqlalchemy.orm import Session, selectinload
from pydantic import BaseModel, AwareDatetime
import csv
import io
import json
import re
from pathlib import Path

from datetime import timedelta

from typing import Literal, Annotated

from db.connect import SessionLocal
from db.models import Attempt, Question, QuestionList, QuestionListItem

from auth.dependencies import get_user

from rag.workflow import agent, Deps

router = APIRouter()

def get_db():
    db = SessionLocal()

    try:
        yield db
    finally:
        db.close()


def _serialize_attempt(attempt: Attempt) -> dict:
    return {
        "id": attempt.id,
        "question_id": attempt.question_id,
        "body": attempt.body,
        "proficiency": attempt.proficiency,
        "created_at": attempt.created_at,
    }


def _question_number(name: str) -> str | None:
    match = re.match(r"#?(\d+)(?:\s|$)", name.strip())
    return str(int(match.group(1))) if match else None


def _questions_by_number(db: Session) -> dict[str, Question]:
    """Return the earliest stored question for each LeetCode number."""
    numbered_questions: dict[str, Question] = {}
    for question in db.scalars(select(Question).order_by(Question.id)).all():
        number = _question_number(question.name)
        if number is not None:
            numbered_questions.setdefault(number, question)
    return numbered_questions


@router.get("/{question_id}/attempts")
def get_attempts(question_id: int, db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    attempts = db.scalars(
        select(Attempt)
        .where(
            and_(
                Attempt.question_id == question_id,
                Attempt.user_id == user_id
            )
        )
        .order_by(Attempt.created_at.desc())
    ).all()

    return [_serialize_attempt(attempt) for attempt in attempts]


class AttemptRequest(BaseModel):
    body: str
    proficiency: Literal["Excellent", "Good", "Poor"]


@router.post("/{question_id}/attempts", status_code=201)
def add_attempt(
    question_id: int,
    attempt_request: AttemptRequest,
    db: Session = Depends(get_db),
    user_id: int = Depends(get_user),
):
    with db.begin():
        question = db.get(Question, question_id)
        if question is None:
            raise HTTPException(status_code=404, detail="Question not found")

        attempt = Attempt(
            user_id=user_id,
            question_id=question_id,
            body=attempt_request.body,
            proficiency=attempt_request.proficiency,
        )
        db.add(attempt)
        db.flush()

    return {"question_id": question_id, "attempt_id": attempt.id}


@router.get("/topics")
def unique_topics(db: Session = Depends(get_db)):
    topics = db.scalars(
        select(Question.topic)
        .distinct()
        .order_by(Question.topic)
    ).all()
    return topics


class SearchRequest(BaseModel):
    # question db
    name: str | None = None
    topic: str | None = None
    difficulty: str | None = None

    # attempt db
    proficiency: Literal["Excellent", "Good", "Poor"] | None = None
    created_at: AwareDatetime | None = None


@router.get("/search")
def search_question(search_request: Annotated[SearchRequest, Query()], db: Session=Depends(get_db), user_id: int = Depends(get_user)):
    search_stmt = select(Question).options(
        selectinload(Question.attempts.and_(Attempt.user_id == user_id))
    )
    if search_request.name is not None:
        search_stmt = search_stmt.where(Question.name.ilike(f"%{search_request.name}%"))
    if search_request.topic is not None:
        search_stmt = search_stmt.where(Question.topic == search_request.topic)
    if search_request.difficulty is not None:
        search_stmt = search_stmt.where(Question.difficulty == search_request.difficulty)

    if search_request.proficiency:
        latest_proficiency = (
            select(Attempt.proficiency)
            .where(
                Attempt.question_id == Question.id,
                Attempt.user_id == user_id,
            )
            .order_by(Attempt.created_at.desc(), Attempt.id.desc())
            .limit(1)
            .scalar_subquery()
        )
        search_stmt = search_stmt.where(latest_proficiency == search_request.proficiency)

    if search_request.created_at is not None:
        day_start = search_request.created_at.replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        next_day = day_start + timedelta(days=1)

        search_stmt = search_stmt.where(Question.attempts.any(
            and_(Attempt.created_at >= day_start, 
                Attempt.created_at < next_day,
                Attempt.user_id == user_id)
        ))

    questions = db.scalars(search_stmt.order_by(Question.id)).all()

    return questions


@router.get("/all")
def get_all_questions(db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    questions = db.scalars(
        select(Question)
        .options(selectinload(Question.attempts.and_(Attempt.user_id == user_id)))
        .order_by(Question.id)
    ).all()

    return [
        {
            "id": question.id,
            "name": question.name,
            "topic": question.topic,
            "difficulty": question.difficulty,
            "attempts": [
                _serialize_attempt(attempt) for attempt in question.attempts
            ],
        }
        for question in questions
    ]

class QuestionRequest(BaseModel):
    # question table
    name: str
    topic: str
    difficulty: Literal["Easy", "Medium", "Hard"]

    # attempt table
    body: str
    proficiency: str


@router.post("/new/question", status_code=201)
def add_new_question(question_request: QuestionRequest, db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    # atomic transaction
    with db.begin():
        number = _question_number(question_request.name)
        question = _questions_by_number(db).get(number) if number is not None else None
        if question is None:
            question = Question(
                name=question_request.name,
                topic=question_request.topic,
                difficulty=question_request.difficulty,
            )
            db.add(question)
            db.flush()

        attempt = Attempt(
            user_id=user_id,
            question_id=question.id,
            body=question_request.body,
            proficiency=question_request.proficiency,
        )
        db.add(attempt)
        db.flush()

    return {"question_id": question.id, "attempt_id": attempt.id}


@router.post("/new/list")
async def add_list(list_name: str, file: UploadFile = File(...), db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    if not file.filename or Path(file.filename).suffix.lower() != ".csv":
        raise HTTPException(status_code=415, detail="Only CSV files are supported")

    contents = await file.read()
    rows = csv.DictReader(io.StringIO(contents.decode("utf-8")))

    try:
        questions = [
            {
                "name": f"#{row['ID']} {row['Title']}",
                "difficulty": row["Difficulty"]
            } for row in rows
        ]
    except:
        raise HTTPException(status_code=500, detail="Invalid Table Column Names")

    names = list(dict.fromkeys(question["name"] for question in questions))

    with db.begin():
        existing_questions = db.scalars(select(Question).where(Question.name.in_(names))).all()
        questions_by_name = {question.name: question for question in existing_questions}

        for question_data in questions:
            if question_data["name"] not in questions_by_name:
                question = Question(
                    name=question_data["name"],
                    difficulty=question_data["difficulty"],
                )
                db.add(question)
                questions_by_name[question_data["name"]] = question

        new_list = QuestionList(user_id=user_id, name=list_name)
        db.add(new_list)
        db.flush()

        db.add_all(
            QuestionListItem(
                user_id=user_id,
                list_id=new_list.id,
                question_id=questions_by_name[name].id,
            )
            for name in names
        )

    return {"count": len(questions), "questions": questions}


def _parse_list_csv(contents: bytes) -> list[dict[str, str | None]]:
    try:
        text = contents.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
    except UnicodeDecodeError as error:
        raise HTTPException(status_code=400, detail="CSV must be UTF-8 encoded") from error

    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV must include a header row")

    normalized_headers = {header.strip().lower(): header for header in reader.fieldnames if header}
    required_headers = {"name", "no", "difficulty"}
    if not required_headers.issubset(normalized_headers):
        raise HTTPException(
            status_code=400,
            detail="CSV must include name, no, and difficulty columns",
        )

    questions: list[dict[str, str | None]] = []
    for row_number, row in enumerate(reader, start=2):
        name = (row.get(normalized_headers["name"]) or "").strip()
        question_no = (row.get(normalized_headers["no"]) or "").strip().lstrip("#")
        topic_header = normalized_headers.get("topic")
        topic = (row.get(topic_header) or "").strip() if topic_header else ""
        difficulty = (row.get(normalized_headers["difficulty"]) or "").strip().title()

        if not name:
            raise HTTPException(status_code=400, detail=f"Question name is missing on CSV row {row_number}")
        if not question_no.isdecimal():
            raise HTTPException(status_code=400, detail=f"Question number is invalid on CSV row {row_number}")
        if difficulty not in {"Easy", "Medium", "Hard"}:
            raise HTTPException(
                status_code=400,
                detail=f"Difficulty must be Easy, Medium, or Hard on CSV row {row_number}",
            )

        normalized_no = str(int(question_no))
        full_name = name if name.startswith(f"#{normalized_no} ") else f"#{normalized_no} {name}"
        questions.append({
            "name": full_name,
            "no": normalized_no,
            "topic": topic or None,
            "difficulty": difficulty,
        })

    return questions


@router.post("/lists", status_code=201)
async def create_list(
    name: str = Form(...),
    description: str = Form(""),
    question_ids: str = Form("[]"),
    file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    user_id: int = Depends(get_user),
):
    name = name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="List name is required")

    try:
        parsed_ids = json.loads(question_ids)
        if not isinstance(parsed_ids, list) or any(type(question_id) is not int for question_id in parsed_ids):
            raise ValueError
    except (json.JSONDecodeError, ValueError) as error:
        raise HTTPException(status_code=400, detail="question_ids must be a JSON array of integers") from error

    if file is not None:
        if not file.filename or Path(file.filename).suffix.lower() != ".csv":
            raise HTTPException(status_code=415, detail="Only CSV files are supported")
        imported_questions = _parse_list_csv(await file.read())
    else:
        imported_questions = []

    selected_ids = set(parsed_ids)
    imported_by_number: dict[str, dict[str, str | None]] = {}
    for question in imported_questions:
        imported_by_number.setdefault(question["no"], question)

    with db.begin():
        if db.scalar(
            select(QuestionList.id)
            .where(
                QuestionList.user_id == user_id,
                QuestionList.name == name,
            )
        ) is not None:
            raise HTTPException(status_code=409, detail="A list with this name already exists")

        # Validate all selected questions before creating the list.
        if selected_ids:
            selected_questions = db.scalars(
                select(Question).where(Question.id.in_(selected_ids))
            ).all()
            if {question.id for question in selected_questions} != selected_ids:
                raise HTTPException(status_code=404, detail="One or more selected questions were not found")

        new_list = QuestionList(
            user_id=user_id,
            name=name,
            description=description.strip() or None,
        )
        db.add(new_list)
        db.flush()

        imported_question_ids: set[int] = set()
        if imported_by_number:
            numbered_questions = _questions_by_number(db)

            for question_no, imported in imported_by_number.items():
                question = numbered_questions.get(question_no)
                if question is None:
                    question = Question(
                        name=imported["name"],
                        topic=imported["topic"],
                        difficulty=imported["difficulty"],
                    )
                    db.add(question)
                    db.flush()
                    numbered_questions[question_no] = question
                imported_question_ids.add(question.id)

        membership_ids = selected_ids | imported_question_ids
        db.add_all(
            QuestionListItem(user_id=user_id, list_id=new_list.id, question_id=question_id)
            for question_id in membership_ids
        )

    return {
        "id": new_list.id,
        "name": new_list.name,
        "description": new_list.description,
        "question_count": len(membership_ids),
    }


@router.get("/mylists")
def get_my_list(db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    questions_lists = db.scalars(
        select(QuestionList).where(QuestionList.user_id == user_id).order_by(QuestionList.name)
    ).all()
    item_counts = dict(
        db.execute(
            select(QuestionListItem.list_id, func.count())
            .where(QuestionListItem.user_id == user_id)
            .group_by(QuestionListItem.list_id)
        ).all()
    )

    return [
        {
            "name": l.name,
            "id": l.id,
            "description": l.description,
            "question_count": item_counts.get(l.id, 0),
        }
        for l in questions_lists
    ]


@router.delete("/lists/{list_id}", status_code=204)
def delete_list(list_id: int, db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    with db.begin():
        question_list = db.scalar(
            select(QuestionList).where(
                QuestionList.id == list_id,
                QuestionList.user_id == user_id,
            )
        )
        if question_list is None:
            raise HTTPException(status_code=404, detail="List not found")

        db.execute(
            delete(QuestionListItem).where(
                QuestionListItem.list_id == list_id,
                QuestionListItem.user_id == user_id,
            )
        )
        db.delete(question_list)

    return Response(status_code=204)


@router.get("/list/{id}")
def get_list(id: int, db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    question_list = db.scalar(
        select(QuestionList).where(QuestionList.id == id, QuestionList.user_id == user_id)
    )
    if question_list is None:
        raise HTTPException(status_code=404, detail="List not found")

    question_ids = db.scalars(
        select(QuestionListItem.question_id)
        .where(
            and_(
                QuestionListItem.list_id == id,
                QuestionListItem.user_id == user_id,
            )
        )
        .order_by(QuestionListItem.question_id)
    ).all()

    questions = db.scalars(
        select(Question)
        .options(selectinload(Question.attempts.and_(Attempt.user_id == user_id)))
        .where(Question.id.in_(question_ids))
        .order_by(Question.id)
    ).all()

    return [
        {
            "id": question.id,
            "name": question.name,
            "topic": question.topic,
            "difficulty": question.difficulty,
            "attempts": [_serialize_attempt(attempt) for attempt in question.attempts],
        }
        for question in questions
    ]

@router.get("/recommend/{topic}")
async def recommend(topic: str, db: Session = Depends(get_db), user_id: int = Depends(get_user)):
    result = await agent.run(deps=Deps(db=db, user_id=user_id, n_questions=10, topic=topic))
    return result.output
