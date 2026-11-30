import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./RunPage.module.css";

export default function RunPage() {
  const navigate = useNavigate();
  const [platform] = useState(sessionStorage.getItem("gapilot_platform") || "devto");
  const [connection, setConnection] = useState(null);
  const [running, setRunning] = useState(false);
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (platform === "blogger") {
      fetch("/api/blogger/status")
        .then((response) => response.json())
        .then(setConnection)
        .catch(() => setConnection({ connected: false }));
    } else {
      setConnection(
        sessionStorage.getItem("gapilot_devto_key")
          ? { connected: true }
          : { connected: false },
      );
    }
  }, [platform]);

  async function runPost(event) {
    event.preventDefault();
    setRunning(true);
    setError("");
    setResult(null);
    try {
      if (platform === "blogger" && !connection?.selectedBlog && !connection?.blog) {
        throw new Error("Connect and select a Blogger blog first");
      }
      if (platform === "devto" && !sessionStorage.getItem("gapilot_devto_key")) {
        throw new Error("Connect your Dev.to account first");
      }
      const today = new Date().toISOString().slice(0, 10);
      if (localStorage.getItem("gapilot_last_run_date") === today) {
        throw new Error("DBlogr already ran once today");
      }
      const response = await fetch("/api/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform,
          apiKey: sessionStorage.getItem("gapilot_devto_key"),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Run failed");
      setResult(body);
      sessionStorage.setItem("gapilot_last_trace", JSON.stringify(body));
      localStorage.setItem("gapilot_last_run_date", today);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunning(false);
    }
  }

  async function createBloggerDraft() {
    setCreating(true);
    setError("");
    try {
      const response = await fetch("/api/blogger/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          draft: {
            title: result.draft.title,
            content: result.draft.html,
            labels: result.draft.tags,
            sourcePostId: result.post.id,
          },
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Blogger draft creation failed");
      const withDestination = {
        ...result,
        destination: { ...body, provider: "blogger" },
        trace: { ...result.trace, destination: body, completedAt: new Date().toISOString() },
      };
      setResult(withDestination);
      sessionStorage.setItem("gapilot_last_trace", JSON.stringify(withDestination));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setCreating(false);
    }
  }

  async function createDevtoDraft() {
    const apiKey = sessionStorage.getItem("gapilot_devto_key");
    if (!apiKey) {
      navigate("/connect/devto");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const response = await fetch("/api/devto/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey, sourcePostId: result.post.id, draft: result.draft }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Draft creation failed");
      const withDestination = {
        ...result,
        destination: body,
        trace: { ...result.trace, destination: body, completedAt: new Date().toISOString() },
      };
      setResult(withDestination);
      sessionStorage.setItem("gapilot_last_trace", JSON.stringify(withDestination));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setCreating(false);
    }
  }

  const destinationLabel = platform === "blogger" ? "Blogger" : "Dev.to";

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Unattended run</p>
        <h1>Run on my connected account</h1>
        <p>DBlogr selects one existing post, checks readiness, and stops unless an update is needed.</p>
      </header>

      <section className={styles.connectionCard}>
        <div>
          <span className={styles.status}>{platform === "blogger" ? "Blogger" : "Dev.to"}</span>
          <strong>{connection?.connected ? "Account connected" : "Connection required"}</strong>
        </div>
        {!connection?.connected && (
          <button
            type="button"
            onClick={() => navigate(platform === "blogger" ? "/connect/blogger" : "/connect/devto")}
          >
            Connect
          </button>
        )}
      </section>

      <form className={styles.runForm} onSubmit={runPost}>
        <button type="submit" disabled={running || !connection?.connected}>
          {running ? "Scanning…" : "Run one-post check"}
        </button>
      </form>

      {error && <div className={styles.error} role="alert">{error}</div>}

      {result && (
        <section className={styles.result}>
          {result.post ? (
            <div className={styles.resultHeader}>
              <div>
                <span className={styles.status}>{result.action}</span>
                <h2>{result.post.title}</h2>
              </div>
              {result.check && (
                <div className={styles.score}>
                  <strong>{result.check.score}</strong><span>/100</span>
                </div>
              )}
            </div>
          ) : (
            <h2>{result.action === "NO_RUN_TODAY" ? "Already ran today" : "No posts available"}</h2>
          )}
          {result.check?.reasons?.length > 0 && (
            <ul className={styles.reasons}>
              {result.check.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          )}
          {result.action === "NO_ACTION" && (
            <div className={styles.noAction}>This post is ready. DBlogr made no changes.</div>
          )}
          {result.action === "CREATE_DRAFT" && (
            <>
              <div className={styles.preview}>
                <h3>{result.draft.title}</h3>
                <p>{result.draft.summary}</p>
                <div className={styles.markdown}>{result.draft.markdown}</div>
              </div>
              {result.destination ? (
                <a className={styles.create} href={result.destination.url} target="_blank" rel="noreferrer">
                  View {destinationLabel} draft
                </a>
              ) : (
                <button
                  className={styles.create}
                  type="button"
                  onClick={platform === "blogger" ? createBloggerDraft : createDevtoDraft}
                  disabled={creating}
                >
                  {creating ? "Creating…" : `Create ${destinationLabel} draft`}
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
