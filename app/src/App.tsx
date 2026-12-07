import { useState, type SubmitEvent } from 'react'
import { api, setAuthToken } from "./lib/api"
import { QuestionCard, type Question } from "./components/QuestionCard"
import { ListsPage } from "./components/ListsPage"

function App() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [loginSuccess, setLoginSuccess] = useState(false);
  const [showLists, setShowLists] = useState(false);
  const [questionSorted, setQuestionSorted] = useState<Map<string, Question[]>>(new Map());
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionsError, setQuestionsError] = useState("");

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
      setQuestionSorted(sortQuestionsByTopic(result ?? []));
    } catch (error) {
      setQuestionsError(error instanceof Error ? error.message : "Retrieve Questions Failed");
    } finally {
      setQuestionsLoading(false);
    }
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
          <button className={!showLists ? "topbar-button topbar-button--active" : "topbar-button"} onClick={() => setShowLists(false)}>Questions</button>
          <button className={showLists ? "topbar-button topbar-button--active" : "topbar-button"} onClick={() => setShowLists(true)}>Lists</button>
        </div>
      </header>

      {showLists ? <ListsPage /> : (
        <>
          {questionsLoading && <p className="questions-status" role="status">Loading questions…</p>}
          {questionsError && <p className="questions-status questions-status--error" role="alert">{questionsError}</p>}
          {!questionsLoading && !questionsError && questionSorted.size === 0 && (
            <p className="questions-status">No questions found.</p>
          )}
          {Array.from(questionSorted.entries())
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
                        <th scope="col">Attempts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {questions.map((question) => (
                        <QuestionCard key={question.id} question={question} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
        </>
      )}
    </main>
  );
}

export default App
