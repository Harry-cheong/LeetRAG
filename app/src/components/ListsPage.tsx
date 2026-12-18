import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { api } from "../lib/api";
import { QuestionCard, type Question } from "./QuestionCard";
import "./ListsPage.css";

interface SavedList {
  id: number;
  name: string;
  description: string | null;
  question_count: number;
}

type QuestionSort = "number" | "difficulty" | "not-attempted";

function questionNumber(question: Question): number | null {
  if (Number.isFinite(question.no)) return question.no;
  const match = question.name.match(/^#(\d+)\s+/);
  return match ? Number(match[1]) : null;
}

function questionTitle(question: Question): string {
  return question.name.replace(/^#\d+\s+/, "");
}

function compareByQuestionNumber(questionA: Question, questionB: Question): number {
  const numberA = questionNumber(questionA);
  const numberB = questionNumber(questionB);

  if (numberA !== null && numberB !== null) {
    return numberA - numberB || questionA.name.localeCompare(questionB.name);
  }
  if (numberA !== null) return -1;
  if (numberB !== null) return 1;
  return questionA.name.localeCompare(questionB.name);
}

export function ListsPage() {
  const [lists, setLists] = useState<SavedList[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [activeList, setActiveList] = useState<SavedList | null>(null);
  const [memberIds, setMemberIds] = useState<Set<number>>(new Set());
  const [questionSort, setQuestionSort] = useState<QuestionSort>("number");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [listName, setListName] = useState("");
  const [description, setDescription] = useState("");
  const [createMemberIds, setCreateMemberIds] = useState<Set<number>>(new Set());
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadLists() {
    const result = await api.get<SavedList[]>("/mylists");
    setLists(result ?? []);
  }

  useEffect(() => {
    async function loadData() {
      try {
        const [listResult, questionResult] = await Promise.all([
          api.get<SavedList[]>("/mylists"),
          api.get<Question[]>("/all"),
        ]);
        setLists(listResult ?? []);
        setQuestions(questionResult ?? []);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Could not load lists");
      } finally {
        setIsLoading(false);
      }
    }

    void loadData();
  }, []);

  async function openList(list: SavedList) {
    setError("");
    setNotice("");
    setActiveList(list);
    try {
      const members = await api.get<Question[]>(`/list/${list.id}`);
      const ids = new Set((members ?? []).map((question) => question.id));
      setMemberIds(ids);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not open this list");
    }
  }

  async function createList(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setIsSaving(true);

    const formData = new FormData();
    formData.set("name", listName.trim());
    formData.set("description", description.trim());
    formData.set("question_ids", JSON.stringify([...createMemberIds]));
    if (csvFile) formData.set("file", csvFile);

    try {
      const created = await api.postForm<SavedList>("/lists", formData);
      await loadLists();
      setShowCreateForm(false);
      setListName("");
      setDescription("");
      setCreateMemberIds(new Set());
      clearCsvFile();
      if (csvFile) {
        const imported = await api.get<Question[]>(`/list/${created?.id}`);
        setQuestions((existing) => {
          const all = new Map(existing.map((question) => [question.id, question]));
          (imported ?? []).forEach((question) => all.set(question.id, question));
          return [...all.values()];
        });
      }
      if (created) await openList(created);
      setNotice("List created.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create list");
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteList() {
    if (!activeList || !window.confirm(`Delete "${activeList.name}"? The questions themselves will remain in your collection.`)) return;

    setError("");
    setNotice("");
    setIsDeleting(true);
    try {
      await api.delete(`/lists/${activeList.id}`);
      setLists((currentLists) => currentLists.filter((list) => list.id !== activeList.id));
      setActiveList(null);
      setMemberIds(new Set());
      setNotice("List deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete list");
    } finally {
      setIsDeleting(false);
    }
  }

  const displayedQuestions = questions
    .filter((question) => memberIds.has(question.id))
    .slice()
    .sort((questionA, questionB) => {
      if (questionSort === "difficulty") {
        const difficultyOrder: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
        const difficultyDifference =
          (difficultyOrder[questionA.difficulty.toLowerCase()] ?? 3) -
          (difficultyOrder[questionB.difficulty.toLowerCase()] ?? 3);
        return difficultyDifference || compareByQuestionNumber(questionA, questionB);
      }

      if (questionSort === "not-attempted") {
        const attemptedDifference =
          Number(questionA.attempts.length > 0) - Number(questionB.attempts.length > 0);
        return attemptedDifference || compareByQuestionNumber(questionA, questionB);
      }

      return compareByQuestionNumber(questionA, questionB);
    });

  function toggleId(id: number, selected: Set<number>, update: (next: Set<number>) => void) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  }

  function clearCsvFile() {
    setCsvFile(null);
    if (csvInputRef.current) csvInputRef.current.value = "";
  }

  return (
    <section className="lists-page" aria-labelledby="lists-title">
      <div className="lists-page__heading">
        <div>
          <p className="lists-page__eyebrow">Your collection</p>
          <h1 id="lists-title">{activeList ? activeList.name : "Question lists"}</h1>
          {activeList?.description && <p>{activeList.description}</p>}
        </div>
        {activeList ? (
          <div className="lists-page__heading-actions">
            <button className="danger-button" onClick={deleteList} disabled={isDeleting}>
              {isDeleting ? "Deleting…" : "Delete list"}
            </button>
            <button className="secondary-button" onClick={() => { setActiveList(null); setNotice(""); }}>
              All lists
            </button>
          </div>
        ) : (
          <button onClick={() => { setShowCreateForm(true); setError(""); setNotice(""); }}>
            <span>＋</span> New list
          </button>
        )}
      </div>

      {error && <p className="lists-message lists-message--error" role="alert">{error}</p>}
      {notice && <p className="lists-message lists-message--success" role="status">{notice}</p>}

      {isLoading ? (
        <p className="lists-empty">Loading lists…</p>
      ) : activeList ? (
        <section className="list-members" aria-label={`Questions in ${activeList.name}`}>
          <div className="list-members__heading">
            <div>
              <h2>Questions in this list</h2>
              <p>{memberIds.size} {memberIds.size === 1 ? "question" : "questions"}</p>
            </div>
            <label className="list-sort-control">
              Sort by
              <select
                aria-label="Sort questions in this list"
                value={questionSort}
                onChange={(event) => setQuestionSort(event.target.value as QuestionSort)}
              >
                <option value="number">LeetCode number (ascending)</option>
                <option value="difficulty">Difficulty (Easy to Hard)</option>
                <option value="not-attempted">Not yet attempted first</option>
              </select>
            </label>
          </div>
          {questions.length === 0 || memberIds.size === 0 ? (
            <p className="lists-empty">
              {questions.length === 0 ? "No questions are available yet." : "This list has no questions."}
            </p>
          ) : (
            <div className="question-table-wrapper list-members__table-wrapper">
              <table className="question-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Question</th>
                    <th scope="col">Difficulty</th>
                    <th scope="col">Attempts</th>
                    <th scope="col">Last Attempted</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedQuestions.map((question) => {
                    return (
                      <QuestionCard
                        key={question.id}
                        question={question}
                        number={questionNumber(question) ?? "—"}
                        title={questionTitle(question)}
                        highlightAttempted
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <>
          {lists.length === 0 ? (
            <div className="lists-empty-state">
              <div className="lists-empty-state__icon" aria-hidden="true">☷</div>
              <h2>No lists yet</h2>
              <p>Create a list to group questions for your next study session.</p>
              <button onClick={() => setShowCreateForm(true)}>Create your first list</button>
            </div>
          ) : (
            <div className="saved-lists">
              {lists.map((list) => (
                <button className="saved-list" key={list.id} onClick={() => void openList(list)}>
                  <span className="saved-list__icon" aria-hidden="true">☷</span>
                  <span className="saved-list__body">
                    <strong>{list.name}</strong>
                    {list.description && <span>{list.description}</span>}
                    <small>{list.question_count} {list.question_count === 1 ? "question" : "questions"}</small>
                  </span>
                  <span className="saved-list__arrow" aria-hidden="true">→</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {showCreateForm && (
        <div className="list-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !isSaving) setShowCreateForm(false);
        }}>
          <section className="list-dialog" role="dialog" aria-modal="true" aria-labelledby="create-list-title">
            <div className="list-dialog__heading">
              <div>
                <p className="lists-page__eyebrow">Start a collection</p>
                <h2 id="create-list-title">Create a new list</h2>
              </div>
              <button className="list-dialog__close" type="button" aria-label="Close" onClick={() => setShowCreateForm(false)}>×</button>
            </div>
            <form className="create-list-form" onSubmit={createList}>
              <label>
                List name
                <input value={listName} onChange={(event) => setListName(event.target.value)} required maxLength={120} placeholder="e.g. Dynamic programming" />
              </label>
              <label>
                Description <span className="optional-label">Optional</span>
                <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={500} placeholder="What are you practicing?" />
              </label>
              <div className="create-list-form__section">
                <div>
                  <h3>Add existing questions</h3>
                  <p>Choose the questions to include in this list.</p>
                </div>
                <div className="create-list-form__question-list">
                  {questions.map((question) => (
                    <label className="list-question-option" key={question.id}>
                      <input
                        type="checkbox"
                        checked={createMemberIds.has(question.id)}
                        onChange={() => toggleId(question.id, createMemberIds, setCreateMemberIds)}
                      />
                      <span className="list-question-option__name">{question.name}</span>
                      <span>{question.topic || "No topic"}</span>
                      <span className={`list-difficulty list-difficulty--${question.difficulty.toLowerCase()}`}>
                        {question.difficulty}
                      </span>
                    </label>
                  ))}
                  {questions.length === 0 && <p className="lists-empty">No existing questions to select.</p>}
                </div>
              </div>
              <div className="csv-upload-control">
                <label className="csv-upload">
                  <span className="csv-upload__icon" aria-hidden="true">↑</span>
                  <span className="csv-upload__copy">
                    <strong>{csvFile ? csvFile.name : "Import questions from CSV"}</strong>
                    <small>Optional · required columns: name, no, difficulty · topic is optional</small>
                  </span>
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => setCsvFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                {csvFile && (
                  <button className="csv-upload__remove" type="button" onClick={clearCsvFile}>
                    Remove file
                  </button>
                )}
              </div>
              <div className="create-list-form__actions">
                <button className="secondary-button" type="button" disabled={isSaving} onClick={() => setShowCreateForm(false)}>Cancel</button>
                <button type="submit" disabled={isSaving || !listName.trim()}>
                  {isSaving ? "Creating…" : "Create list"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
