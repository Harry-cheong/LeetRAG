import { useEffect, useMemo, useRef, useState, type MouseEvent, type SubmitEvent } from "react";
import { api } from "../lib/api";
import type { Question } from "./QuestionCard";
import "./CreateAttemptPage.css";

interface CreateAttemptPageProps {
  onSaved: () => void | Promise<void>;
  onClose: () => void;
}

function questionNumber(question: Question): string {
  if (Number.isFinite(question.no)) return String(question.no);
  return question.name.match(/^#?(\d+)(?:\s|$)/)?.[1] ?? "";
}

function questionTitle(question: Question): string {
  return question.name.replace(/^#?\d+\s*/, "");
}

export function CreateAttemptPage({ onSaved, onClose }: CreateAttemptPageProps) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [searchNumber, setSearchNumber] = useState("");
  const [selectedQuestion, setSelectedQuestion] = useState<Question | null>(null);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState("Easy");
  const [body, setBody] = useState("");
  const [proficiency, setProficiency] = useState("Good");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }

      if (event.key === "Tab") {
        const focusableElements = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusableElements?.length) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        if (event.shiftKey && document.activeElement === firstElement) {
          event.preventDefault();
          lastElement.focus();
        } else if (!event.shiftKey && document.activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let isActive = true;

    async function loadQuestions() {
      try {
        const result = await api.get<Question[]>("/all");
        if (isActive) setQuestions(result ?? []);
      } catch (loadError) {
        if (isActive) {
          setError(loadError instanceof Error ? loadError.message : "Could not load questions for search.");
        }
      } finally {
        if (isActive) setQuestionsLoading(false);
      }
    }

    void loadQuestions();
    return () => {
      isActive = false;
    };
  }, []);

  const suggestions = useMemo(() => {
    const query = searchNumber.trim().replace(/^#/, "");
    if (!query || selectedQuestion || !/^\d+$/.test(query)) return [];

    return questions
      .filter((question) => questionNumber(question).startsWith(query))
      .sort((questionA, questionB) => Number(questionNumber(questionA)) - Number(questionNumber(questionB)))
      .slice(0, 8);
  }, [questions, searchNumber, selectedQuestion]);

  function selectQuestion(question: Question) {
    setSelectedQuestion(question);
    setSearchNumber(questionNumber(question));
    setTitle(questionTitle(question));
    setTopic(question.topic ?? "");
    setDifficulty(question.difficulty);
    setError("");
    setNotice("");
  }

  function updateSearchNumber(value: string) {
    setSearchNumber(value);
    setNotice("");
    if (selectedQuestion) {
      setSelectedQuestion(null);
      setTitle("");
      setTopic("");
      setDifficulty("Easy");
    }
  }

  async function submitAttempt(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    const normalizedNumber = Number(searchNumber);
    if (!Number.isSafeInteger(normalizedNumber) || normalizedNumber < 1) {
      setError("Enter a valid LeetCode question number.");
      return;
    }
    if (!selectedQuestion && !title.trim()) {
      setError("Enter the question title.");
      return;
    }

    setIsSaving(true);
    try {
      const attemptDetails = { body: body.trim(), proficiency };
      if (selectedQuestion) {
        await api.post(`/${selectedQuestion.id}/attempts`, attemptDetails);
      } else {
        await api.post("/new/question", {
          name: `#${normalizedNumber} ${title.trim()}`,
          topic: topic.trim(),
          difficulty,
          ...attemptDetails,
        });
      }

      setNotice("Attempt saved successfully.");
      setBody("");
      await onSaved();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not save this attempt.");
    } finally {
      setIsSaving(false);
    }
  }

  function handleBackdropMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <div className="create-attempt-backdrop" onMouseDown={handleBackdropMouseDown}>
      <section
        ref={dialogRef}
        className="create-attempt-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-attempt-title"
      >
        <header className="create-attempt-page__heading">
          <div>
            <p className="create-attempt-page__eyebrow">Question log</p>
            <h1 id="create-attempt-title">Create a new attempt</h1>
            <p>Find a question by its LeetCode number or enter a new question.</p>
          </div>
          <button className="create-attempt-dialog__close" type="button" aria-label="Close dialog" onClick={onClose}>
            ×
          </button>
        </header>

        <form className="create-attempt-form" onSubmit={submitAttempt}>
        <section className="create-attempt-form__section" aria-labelledby="attempt-question-heading">
          <div className="create-attempt-form__section-heading">
            <h2 id="attempt-question-heading">Question</h2>
            {selectedQuestion && <span className="create-attempt-form__matched">Existing question selected</span>}
          </div>

          <label className="create-attempt-form__field" htmlFor="attempt-question-number">
            LeetCode number
            <div className="create-attempt-search">
              <input
                id="attempt-question-number"
                inputMode="numeric"
                pattern="[0-9]+"
                autoFocus
                value={searchNumber}
                onChange={(event) => updateSearchNumber(event.target.value)}
                placeholder="Start typing a question number"
                required
              />
              {suggestions.length > 0 && (
                <ul className="create-attempt-search__suggestions" role="listbox" aria-label="Matching questions">
                  {suggestions.map((question) => (
                    <li key={question.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected="false"
                        onClick={() => selectQuestion(question)}
                      >
                        <strong>#{questionNumber(question)} {questionTitle(question)}</strong>
                        <span>{[question.topic, question.difficulty].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <small>
              {questionsLoading
                ? "Loading existing questions…"
                : searchNumber && !selectedQuestion && suggestions.length === 0
                  ? "No matching question found. Enter its details below to create it."
                  : "Matching question numbers will appear as you type."}
            </small>
          </label>

          <div className="create-attempt-form__grid">
            <label className="create-attempt-form__field" htmlFor="attempt-question-title">
              Question title
              <input
                id="attempt-question-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Two Sum"
                readOnly={Boolean(selectedQuestion)}
                required
              />
            </label>
            <label className="create-attempt-form__field" htmlFor="attempt-question-topic">
              Topic (Optional)
              <input
                id="attempt-question-topic"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder="e.g. Arrays"
                readOnly={Boolean(selectedQuestion)}
              />
            </label>
            <label className="create-attempt-form__field" htmlFor="attempt-question-difficulty">
              Difficulty
              <select
                id="attempt-question-difficulty"
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value)}
                disabled={Boolean(selectedQuestion)}
              >
                <option>Easy</option>
                <option>Medium</option>
                <option>Hard</option>
              </select>
            </label>
            <label>
              
            </label>
          </div>
        </section>

        <section className="create-attempt-form__section" aria-labelledby="attempt-details-heading">
          <h2 id="attempt-details-heading">Submission details</h2>
          <label className="create-attempt-form__field" htmlFor="attempt-body">
            Solution, notes, or submission details
            <textarea
              id="attempt-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Describe your approach or paste your submission details…"
              rows={7}
              required
            />
          </label>
          <label className="create-attempt-form__field" htmlFor="attempt-proficiency">
            Proficiency
            <select
              id="attempt-proficiency"
              value={proficiency}
              onChange={(event) => setProficiency(event.target.value)}
            >
              <option>Excellent</option>
              <option>Good</option>
              <option>Poor</option>
            </select>
          </label>
        </section>

        {error && <p className="create-attempt-message create-attempt-message--error" role="alert">{error}</p>}
        {notice && <p className="create-attempt-message create-attempt-message--success" role="status">{notice}</p>}
        <div className="create-attempt-form__actions">
          <button className="create-attempt-form__cancel" type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={isSaving}>
            {isSaving ? "Saving…" : "Save attempt"}
          </button>
        </div>
        </form>
      </section>
    </div>
  );
}
