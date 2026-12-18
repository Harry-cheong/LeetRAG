import { useState } from "react";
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
  number?: number | string;
  title?: string;
  highlightAttempted?: boolean;
  showProficiency?: boolean;
}


function formatAttemptDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "Unknown date";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatAttemptDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "Unknown date";

  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

export function QuestionCard({
  question,
  number = question.no,
  title = question.name,
  highlightAttempted = false,
  showProficiency = false,
}: QuestionCardProps) {
  const [expanded, setExpanded] = useState(false);
  const difficultyClass = question.difficulty.toLowerCase();
  const detailsId = `question-attempts-${question.id}`;
  const latestAttempt = question.attempts.reduce((latest, attempt) => {
    if (!latest) return attempt;
    const attemptTime = new Date(attempt.created_at).getTime();
    const latestTime = new Date(latest.created_at).getTime();
    if (!Number.isFinite(latestTime)) return Number.isFinite(attemptTime) ? attempt : latest;
    return attemptTime > latestTime ? attempt : latest;
  }, question.attempts[0]);

  return (
    <>
      <tr className={`question-card${expanded ? " question-card--expanded" : ""}${highlightAttempted && question.attempts.length > 0 ? " question-card--attempted" : ""}`}>
        <th scope="row">{number}</th>
        <th className="question-card__title" scope="row">
          {title}
        </th>
        <td>
          <span
            className={`question-card__difficulty question-card__difficulty--${difficultyClass}`}
          >
            {question.difficulty}
          </span>
        </td>
        {showProficiency && (
          <td className="question-card__proficiency-cell">
            {latestAttempt?.proficiency ? (
              <span
                className={`question-card__proficiency question-card__proficiency--${latestAttempt.proficiency.toLowerCase()}`}
                title="Proficiency from the most recent attempt"
              >
                {latestAttempt.proficiency}
              </span>
            ) : "—"}
          </td>
        )}
        <td className="question-card__attempts">
          <span className="question-card__attempt-count">{question.attempts.length}</span>
        </td>
        <td className="question-card__last-attempt-cell">
          {latestAttempt ? (
            <div className="question-card__last-attempt-content">
              <time
                className="question-card__last-attempt"
                dateTime={latestAttempt.created_at}
              >
                {formatAttemptDay(latestAttempt.created_at)}
              </time>
              <button
                aria-label={`${expanded ? "Hide" : "Show"} attempts for ${title}`}
                aria-controls={detailsId}
                aria-expanded={expanded}
                className="question-card__expand"
                onClick={() => setExpanded((isExpanded) => !isExpanded)}
                type="button"
              >
                <span className="question-card__expand-icon" aria-hidden="true">
                  {expanded ? "−" : "+"}
                </span>
              </button>
            </div>
          ) : "—"}
        </td>
      </tr>
      {expanded && (
        <tr className="question-card__details-row" id={detailsId}>
          <td colSpan={showProficiency ? 6 : 5}>
            <div className="question-card__details">
              {question.attempts.map((attempt, index) => (
                <article className="question-card__attempt" key={attempt.id}>
                  <h3>Attempt {index + 1}</h3>
                  <dl>
                    <div>
                      <dt>Proficiency</dt>
                      <dd>{attempt.proficiency || "Not recorded"}</dd>
                    </div>
                    <div>
                      <dt>Date</dt>
                      <dd>{formatAttemptDate(attempt.created_at)}</dd>
                    </div>
                    <div className="question-card__attempt-body">
                      <dt>Body</dt>
                      <dd>{attempt.body || "No body recorded."}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
