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
  no: number;
  name: string;
  topic: string | null;
  difficulty: string;
  attempts: QuestionAttempt[];
}

interface QuestionCardProps {
  question: Question;
}


export function QuestionCard({ question }: QuestionCardProps) {
  const difficultyClass = question.difficulty.toLowerCase();

  return (
    <tr className="question-card">
      <th scope="row">{question.no}</th>
      <th className="question-card__title" scope="row">{question.name}</th>
      <td>
        <span
          className={`question-card__difficulty question-card__difficulty--${difficultyClass}`}
        >
          {question.difficulty}
        </span>
      </td>
      <td className="question-card__attempts">{question.attempts.length}</td>
    </tr>
  );
}
