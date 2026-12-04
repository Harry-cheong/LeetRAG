from sqlalchemy import select
from sqlalchemy.orm import Session

from db.models import Attempt, Question

def retrieve_attempted_by_topic(db: Session, user_id: int, topic: str) -> list[Question]:
    return db.scalars(
        select(Question)
        .join(Attempt, Attempt.question_id == Question.id)
        .where(Attempt.user_id == user_id, Question.topic == topic)
        .distinct()
        .order_by(Question.id)
    ).all()

def retrieve_all_attempted(db: Session, user_id: int) -> list[Question]:
    """
    Topics like Graphs and Advanced Graphs are very similar. Recommended Questions by one topic may overlap with already attempted questions from another topic.
    """
    return db.scalars(
        select(Question)
        .join(Attempt, Attempt.question_id == Question.id)
        .where(Attempt.user_id == user_id)
        .distinct()
        .order_by(Question.id)
    ).all()