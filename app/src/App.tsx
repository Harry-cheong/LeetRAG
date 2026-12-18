import { useCallback, useState, type SubmitEvent } from 'react'
import { api, setAuthToken } from "./lib/api"
import { QuestionCard, type Question } from "./components/QuestionCard"
import { ListsPage } from "./components/ListsPage"
import { CreateAttemptPage } from "./components/CreateAttemptPage"

function App() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [loginSuccess, setLoginSuccess] = useState(false);
  const [showLists, setShowLists] = useState(false);
  const [showCreateAttempt, setShowCreateAttempt] = useState(false);
  const [questionSorted, setQuestionSorted] = useState<Map<string, Question[]>>(new Map());
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionsError, setQuestionsError] = useState("");
  const [filterTopic, setFilterTopic] = useState("Show All");
  const [filterKeyword, setFilterKeyword] = useState("");
  const [showProficiency, setShowProficiency] = useState("Show All");

  const allQuestions = Array.from(questionSorted.values()).flat();
  const totalAttempts = allQuestions.reduce((total, question) => total + question.attempts.length, 0);
  const proficiencyCounts = { Excellent: 0, Good: 0, Poor: 0 };
  const closeCreateAttempt = useCallback(() => setShowCreateAttempt(false), []);
  const topics = Array.from(questionSorted.keys()).sort((a, b) => a.localeCompare(b));
  const searchTerm = filterKeyword.trim().toLocaleLowerCase();
  const topicsToShow = filterTopic === "Show All"
    ? questionSorted
    : new Map<string, Question[]>([[filterTopic, questionSorted.get(filterTopic) ?? []]]);
  const shownQuestions = new Map<string, Question[]>();

  topicsToShow.forEach((questions, topic) => {
    const matchingQuestions = searchTerm
      ? questions.filter((question) => {
          const number = Number.isFinite(question.no) ? String(question.no) : "";
          return `${number} ${question.name}`.toLocaleLowerCase().includes(searchTerm);
        })
      : questions;

      const proficiencyQuestions = showProficiency == "Show All"
        ? matchingQuestions
        : matchingQuestions.filter((question) => {
          return question.attempts[0].proficiency.toLocaleLowerCase() === showProficiency;
        })

    if (matchingQuestions.length > 0) shownQuestions.set(topic, proficiencyQuestions);
  });

  allQuestions.forEach((question) => {
    const latestAttempt = question.attempts.reduce((latest, attempt) => {
      if (!latest) return attempt;
      return new Date(attempt.created_at).getTime() > new Date(latest.created_at).getTime()
        ? attempt
        : latest;
    }, question.attempts[0]);
    const proficiency = latestAttempt?.proficiency.toLowerCase();
    if (proficiency === "excellent") proficiencyCounts.Excellent++;
    if (proficiency === "good") proficiencyCounts.Good++;
    if (proficiency === "poor") proficiencyCounts.Poor++;
  });

  async function handleLoginSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");

    try {
        const result = await api.post<{ token: string }>("/login", {username, "pwd": password});
        if (!result?.token) throw new Error("Login response did not include a token");
        setAuthToken(result.token);
        setLoginSuccess(true);
        void getQuestions();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message: "Login Failed. Please try again.")
    }
  }

  async function getQuestions() {
    setQuestionsLoading(true);
    setQuestionsError("");
    try {
      const result = await api.get<Question[]>("/all");
      const sortedQuestions = sortQuestionsByTopic(
        (result ?? []).filter((question) => question.attempts.length > 0),
      );
      setQuestionSorted(sortedQuestions);
    } catch (error) {
      setQuestionsError(error instanceof Error ? error.message : "Retrieve Questions Failed");
    } finally {
      setQuestionsLoading(false);
    }
  }

  function filterByTopic(topic: string) {
    setFilterTopic(topic);
  }

  function sortQuestionsByTopic(questions: Question[]): Map<string, Question[]> {
    const sortedQuestions = new Map<string, Question[]>();
    questions.forEach((q) => {
      let topic = q.topic;
      if (!topic) {
        topic = "No Topic";
      }
      const [no, ...name] = q.name.split(" ")
      q.name = name.join(" ")
      q.no = parseInt(no.replace("#", ""))

      const topicQuestions = sortedQuestions.get(topic) ?? [];
      topicQuestions.push(q);
      sortedQuestions.set(topic, topicQuestions);

    })

    for (const key of sortedQuestions.keys()) {
      sortedQuestions.get(key)?.sort((a, b) => {
        return a.no - b.no
      })
    }
    return sortedQuestions
  }
    
  if (!loginSuccess) {
    return (
      <main className="login-page">
        <section className="login-modal" aria-labelledby="login-title">
          <h2 id="login-title">Welcome back</h2>
          <p>Log in to continue</p>
          <form onSubmit={handleLoginSubmit}>
            <label htmlFor="username">Username</label>
            <input
              id="username"
              name="username"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
            />

            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            <button className="login-submit" type="submit">Log In</button>
            {loginError && <p className="login-fail-msg" role="alert">{loginError}</p>}
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-home">
      <header className="app-home__header">
        <p>Welcome, {username}</p>
        <div>
          <button
            className={!showLists && !showCreateAttempt ? "topbar-button topbar-button--active" : "topbar-button"}
            onClick={() => { setShowLists(false); setShowCreateAttempt(false); }}
          >
            Questions
          </button>
          <button
            className={showLists ? "topbar-button topbar-button--active" : "topbar-button"}
            onClick={() => { setShowLists(true); setShowCreateAttempt(false); }}
          >
            Lists
          </button>
          <button
            className={showCreateAttempt ? "topbar-button topbar-button--active" : "topbar-button"}
            onClick={() => { setShowLists(false); setShowCreateAttempt(true); }}
          >
            New Attempt
          </button>
        </div>
      </header>

      {showLists ? <ListsPage /> : (
        <>
          {questionsLoading && <p className="questions-status" role="status">Loading questions…</p>}
          {questionsError && <p className="questions-status questions-status--error" role="alert">{questionsError}</p>}
          {!questionsLoading && !questionsError && questionSorted.size === 0 && (
            <p className="questions-status">No questions with attempts found.</p>
          )}
          {!questionsLoading && !questionsError && questionSorted.size > 0 && shownQuestions.size === 0 && (
            <p className="questions-status">No questions match your search and topic filter.</p>
          )}
          <section className="question-stats" aria-label="Question attempt statistics">
            <article className="question-stat question-stat--total" onClick={() => setShowProficiency("Show All")}>
              <div className="question-stat__metric">
                <strong className="question-stat__value">{allQuestions.length.toLocaleString()}</strong>
                <span className="question-stat__label">Questions</span>
              </div>
              <div className="question-stat__metric">
                <strong className="question-stat__value">{totalAttempts.toLocaleString()}</strong>
                <span className="question-stat__label">Attempts</span>
              </div>
            </article>
            <article className="question-stat question-stat--excellent" onClick={() => setShowProficiency("excellent")}>
              <span className="question-stat__label">Excellent</span>
              <strong className="question-stat__value">{proficiencyCounts.Excellent.toLocaleString()}</strong>
              <span className="question-stat__description">questions</span>
            </article>
            <article className="question-stat question-stat--good" onClick={() => setShowProficiency("good")}>
              <span className="question-stat__label">Good</span>
              <strong className="question-stat__value">{proficiencyCounts.Good.toLocaleString()}</strong>
              <span className="question-stat__description">questions</span>
            </article>
            <article className="question-stat question-stat--poor" onClick={() => setShowProficiency("poor")}>
              <span className="question-stat__label">Poor</span>
              <strong className="question-stat__value">{proficiencyCounts.Poor.toLocaleString()}</strong>
              <span className="question-stat__description">questions</span>
            </article>
          <div className="question-section__filters">
            <label className="question-section__filter-control">
              <span>Find question</span>
              <input
                type="search"
                value={filterKeyword}
                onChange={(event) => setFilterKeyword(event.target.value)}
                placeholder="Name or LeetCode number"
              />
            </label>
            <label htmlFor="show-topic" className="question-section__filter-control">
              <span>Filter by topic</span>
              <select
                id="show-topic"
                value={filterTopic}
                onChange={(event) => filterByTopic(event.target.value)}
              >
                <option value="Show All">Show All</option>
                {topics.map((topic) => (
                  <option key={topic} value={topic}>{topic}</option>
                ))}
              </select>
            </label>
          </div>
          </section>
          {Array.from(shownQuestions.entries())
            .sort(([topicA], [topicB]) => topicA.localeCompare(topicB))
            .map(([topic, questions]) => (
              <section
                key={topic}
                className="question-section"
                aria-label={`Questions about ${topic}`}
              >
                <div className="question-section__header">
                  <h2>{topic}</h2>
                  <span className="question-section__count">{questions.length}</span>
                </div>
                <div className="question-table-wrapper">
                  <table className="question-table">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Question</th>
                        <th scope="col">Difficulty</th>
                        <th scope="col">Proficiency</th>
                        <th scope="col">Attempts</th>
                        <th scope="col">Last Attempted</th>
                      </tr>
                    </thead>
                    <tbody>
                      {questions.map((question) => (
                        <QuestionCard key={question.id} question={question} showProficiency />
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
        </>
      )}
      {showCreateAttempt && (
        <CreateAttemptPage onSaved={getQuestions} onClose={closeCreateAttempt} />
      )}
    </main>
  );
}

export default App
