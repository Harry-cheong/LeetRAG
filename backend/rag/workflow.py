from dataclasses import dataclass
import re
from typing import Literal

from pydantic import BaseModel
from pydantic_ai import Agent, ModelRetry, RunContext
from sqlalchemy.orm import Session

from rag.retrieve import retrieve_all_attempted, retrieve_attempted_by_topic

import os
from dotenv import load_dotenv
from pydantic_ai.models.openrouter import OpenRouterModel
from pydantic_ai.providers.openrouter import OpenRouterProvider

load_dotenv()

class Question(BaseModel):
    leetcode_no: int
    name: str
    difficulty: Literal["easy", "medium", "hard"]


class Quiz(BaseModel):
    questions: list[Question]


class AttemptedQuestion(BaseModel):
    leetcode_no: int | None = None
    name: str
    difficulty: Literal["easy", "medium", "hard"]


class AttemptedQuiz(BaseModel):
    questions: list[AttemptedQuestion]


@dataclass
class Deps:
    db: Session
    user_id: int
    n_questions: int
    topic: str


model = OpenRouterModel(
    os.environ["OPENROUTER_MODEL"],
    provider=OpenRouterProvider(api_key=os.environ["OPENROUTER_API_KEY"]),
)
agent = Agent(model, deps_type=Deps, output_type=Quiz, retries=3)

@agent.instructions
def agent_instructions(ctx: RunContext[Deps]) -> str:
    return f"Recommend {ctx.deps.n_questions} LeetCode Questions for {ctx.deps.topic}. Always call find_attempted_questions before answering. Make sure recommended questions do not repeat already attempted questions. Every recommendation must include its integer LeetCode number in leetcode_no; never use null."

def split_question(name: str) -> tuple[int | None, str]:
    match = re.match(r"^\s*#?(\d+)\s+(.+?)\s*$", name)
    if match is None:
        return None, name.strip()
    return int(match.group(1)), match.group(2)

def normalize_question_name(name: str) -> str:
    _, title = split_question(name)
    return re.sub(r"[^a-z0-9]+", " ", title.casefold()).strip()

def repeated_question_names(
    recommendations: list[Question], attempted_names: list[str]
) -> list[str]:
    seen_numbers: set[int] = set()
    seen_names: set[str] = set()
    for name in attempted_names:
        leetcode_no, title = split_question(name)
        if leetcode_no is not None:
            seen_numbers.add(leetcode_no)
        seen_names.add(normalize_question_name(title))

    repeated = []
    for question in recommendations:
        parsed_no, _ = split_question(question.name)
        leetcode_no = question.leetcode_no or parsed_no
        if (
            leetcode_no in seen_numbers
            or normalize_question_name(question.name) in seen_names
        ):
            repeated.append(question.name)
    return repeated

@agent.tool
async def find_attempted_questions(ctx: RunContext[Deps]) -> AttemptedQuiz:
    """
    Search the database for all questions that the user has attempted. Do not repeat them

    Args:
        topic: A single keyword
    """
    attempted = retrieve_attempted_by_topic(ctx.deps.db, ctx.deps.user_id, ctx.deps.topic)

    return AttemptedQuiz(
        questions=[
            AttemptedQuestion(
                name=split_question(question.name)[1],
                leetcode_no=split_question(question.name)[0],
                difficulty=question.difficulty.lower(),
            )
            for question in attempted
        ]
    )

@agent.output_validator
async def no_repeats(ctx: RunContext[Deps], output: Quiz) -> Quiz:
    attempted = retrieve_all_attempted(ctx.deps.db, ctx.deps.user_id)
    repeated = repeated_question_names(
        output.questions, [question.name for question in attempted]
    )
    if repeated:
        raise ModelRetry(f"Already attempted, replace these: {repeated}")
    return output
