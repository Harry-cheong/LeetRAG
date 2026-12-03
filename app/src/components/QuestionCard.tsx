import "./QuestionCard.css";

export interface QuestionAttempt {
  id: number;
  question_id: number;
  body: string;
  proficiency: string;
  created_at: string;
}

export interface Question {
  id: number;
  name: string;
  topic: string | null;
  difficulty: string;
  attempts: QuestionAttempt[];
}

interface QuestionCardProps {
  question: Question;
  showTopic?: boolean;
}

export function QuestionCard({ question, showTopic = true }: QuestionCardProps) {
  const difficultyClass = question.difficulty.toLowerCase();
  const attemptLabel = question.attempts.length === 1 ? "attempt" : "attempts";

  return (
    <article className="question-card">
      <div className="question-card__meta">
        {showTopic && (
          <span className="question-card__topic">
            {question.topic || "Uncategorized"}
          </span>
        )}
        <span
          className={`question-card__difficulty question-card__difficulty--${difficultyClass}`}
        >
          {question.difficulty}
        </span>
      </div>

      <h3 className="question-card__title">{question.name}</h3>

      <div className="question-card__footer">
        {question.attempts.length} {attemptLabel}
      </div>
    </article>
  );
}
