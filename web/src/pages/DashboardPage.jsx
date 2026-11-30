import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./DashboardPage.module.css";

export default function DashboardPage() {
  const navigate = useNavigate();
  const [platform] = useState(sessionStorage.getItem("gapilot_platform") || "devto");
  const [mode, setMode] = useState("maintenance");
  const [runtime, setRuntime] = useState({
    paused: false,
    activeRun: null,
    recentEvents: [],
    allowMultipleRunsPerDay: false,
    schedulerEnabled: false,
    nextScheduledRunAt: "",
    blogNiche: "",
    competitorDomains: "",
  });
  const [result, setResult] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("gapilot_last_trace") || "null");
    } catch {
      return null;
    }
  });
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [history, setHistory] = useState([]);
  const [recentRuns, setRecentRuns] = useState([]);

  async function refreshHistory() {
    try {
      const response = await fetch("/api/history", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform,
          apiKey: sessionStorage.getItem("gapilot_devto_key"),
        }),
      });
      const body = await response.json();
      if (response.ok) setHistory(body.history || []);
    } catch {
      setHistory([]);
    }
  }

  async function refreshRuns() {
    try {
      const response = await fetch("/api/agent/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform,
          apiKey: sessionStorage.getItem("gapilot_devto_key"),
        }),
      });
      const body = await response.json();
      if (!response.ok) return;
      const runs = body.runs || [];
      setRecentRuns(runs);
      if (runs[0]?.result) {
        setResult(runs[0].result);
        sessionStorage.setItem("gapilot_last_trace", JSON.stringify(runs[0].result));
      }
    } catch {
      setRecentRuns([]);
    }
  }

  async function refreshRuntime() {
    try {
      const response = await fetch("/api/agent/status");
      if (response.ok) setRuntime(await response.json());
    } catch {
      // The dashboard remains usable if the status endpoint is temporarily unavailable.
    }
  }

  useEffect(() => {
    refreshRuntime();
    refreshHistory();
    refreshRuns();
    const timer = window.setInterval(refreshRuntime, 1500);
    return () => window.clearInterval(timer);
  }, []);

  async function togglePause() {
    setError("");
    try {
      const response = await fetch("/api/agent/pause", {
        method: runtime.paused ? "DELETE" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform,
          apiKey: sessionStorage.getItem("gapilot_devto_key"),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not change agent state");
      setRuntime(body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function runNow() {
    setRunning(true);
    setError("");
    try {
      const response = await fetch("/api/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform,
          mode: mode === "new-post" ? "new-post" : "maintenance",
          autonomous: true,
          apiKey: sessionStorage.getItem("gapilot_devto_key"),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Run failed");
      setResult(body);
      sessionStorage.setItem("gapilot_last_trace", JSON.stringify(body));
      await refreshRuntime();
      await refreshHistory();
      await refreshRuns();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunning(false);
    }
  }

  async function saveDraft() {
    if (!result?.draft || savingDraft) return;
    setSavingDraft(true);
    setError("");
    try {
      const sourcePostId = result.post?.id;
      const requestBody = platform === "blogger"
        ? {
          draft: {
            title: result.draft.title,
            content: result.draft.html,
            labels: result.draft.tags,
            ...(sourcePostId ? { sourcePostId } : {}),
          },
        }
        : {
          apiKey: sessionStorage.getItem("gapilot_devto_key"),
          draft: {
            title: result.draft.title,
            markdown: result.draft.markdown,
            tags: result.draft.tags,
            description: result.draft.description,
            canonicalUrl: result.draft.canonicalUrl,
          },
          ...(sourcePostId ? { sourcePostId } : {}),
        };
      const response = await fetch(platform === "blogger" ? "/api/blogger/draft" : "/api/devto/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save draft");
      const nextResult = {
        ...result,
        action: "DRAFT_CREATED",
        trace: {
          ...result.trace,
          destination: { id: body.id, url: body.url },
        },
      };
      setResult(nextResult);
      sessionStorage.setItem("gapilot_last_trace", JSON.stringify(nextResult));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSavingDraft(false);
    }
  }

  const statusLabel = runtime.paused
    ? "Paused"
    : runtime.activeRun
      ? "Running"
      : "Idle";

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <button className={styles.brand} type="button" onClick={() => navigate("/")}>
          <span className={styles.logo}>D</span>
          <strong>DBlogr</strong>
        </button>
        <div className={styles.topActions}>
          <span className={`${styles.statusDot} ${runtime.paused ? styles.paused : ""}`} />
          <span>{statusLabel}</span>
          <button
            className={`${styles.pauseButton} ${runtime.paused ? styles.resumeButton : ""}`}
            type="button"
            onClick={togglePause}
          >
            {runtime.paused ? "Resume agent" : "Pause agent"}
          </button>
        </div>
      </header>

      <main className={styles.content}>
        <div className={styles.heading}>
          <div>
            <p className={styles.eyebrow}>Blog agent</p>
            <h1>Agent dashboard</h1>
          </div>
          <button className={styles.runButton} type="button" onClick={runNow} disabled={running || runtime.paused}>
            {running ? "Working…" : mode === "new-post" ? "Research & draft" : "Check next post"}
          </button>
        </div>

        {error && <div className={styles.error} role="alert">{error}</div>}

        <section className={styles.modePanel}>
          <div>
            <p className={styles.eyebrow}>Choose a task</p>
            <h2>What should the agent work on?</h2>
          </div>
          <div className={styles.modeButtons} role="group" aria-label="Agent task">
            <button
              type="button"
              className={mode === "maintenance" ? styles.selectedMode : ""}
              onClick={() => setMode("maintenance")}
            >
              Maintain existing posts
            </button>
            <button
              type="button"
              className={mode === "new-post" ? styles.selectedMode : ""}
              onClick={() => setMode("new-post")}
            >
              Find a new post opportunity
            </button>
          </div>
          {mode === "new-post" && (
            <p className={styles.nicheHint}>
              {runtime.blogNiche
                ? <>Using saved niche: <strong>{runtime.blogNiche}</strong>{runtime.competitorDomains ? ` · Competitors: ${runtime.competitorDomains}` : ""} · </>
                : "No niche saved yet (inferring from your posts) · "}
              <button type="button" className={styles.linkButton} onClick={() => navigate(`/connect/${platform}`)}>
                Edit in setup
              </button>
            </p>
          )}
        </section>

        <section className={styles.metrics}>
          <article>
            <span>Agent status</span>
            <strong>{statusLabel}</strong>
            <small>{runtime.activeRun ? runtime.activeRun.step : "Waiting for the next check"}</small>
          </article>
          <article>
            <span>Platform</span>
            <strong>{platform === "blogger" ? "Blogger" : "Dev.to"}</strong>
            <small>Connected account</small>
          </article>
          <article>
            <span>Cadence</span>
            <strong>
              {runtime.schedulerEnabled
                ? `Check: ${runtime.maintenanceCadence || "daily"} · New: ${runtime.newPostCadence || "weekly"}`
                : "Schedule off"}
            </strong>
            <small>
              {runtime.nextScheduledRunAt
                ? `Next run ${new Date(runtime.nextScheduledRunAt).toLocaleString()}`
                : runtime.allowMultipleRunsPerDay ? "Repeat runs enabled for testing" : "Independent maintenance & gap schedules"}
            </small>
          </article>
          <article>
            <span>Write policy</span>
            <strong>Draft only</strong>
            <small>Nothing publishes automatically</small>
          </article>
        </section>

        <div className={styles.grid}>
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div>
                <p>Live monitor</p>
                <h2>{runtime.activeRun?.step || "No active task"}</h2>
              </div>
              <span className={`${styles.liveBadge} ${runtime.activeRun ? styles.live : ""}`}>
                {runtime.activeRun ? "Working" : "Watching"}
              </span>
            </div>

            {result ? (
              <div className={styles.lastRun}>
                <div>
                  <span>Latest decision</span>
                  <strong>{result.action?.replaceAll("_", " ")}</strong>
                </div>
                {result.post && (
                  <div>
                    <span>Selected post</span>
                    <strong>{result.post.title}</strong>
                  </div>
                )}
                {result.check && (
                  <div>
                    <span>Readiness</span>
                    <strong>{result.check.score}/100 · {result.check.readiness}</strong>
                  </div>
                )}
                {result.trace?.metrics && (
                  <div>
                    <span>Tool calls &amp; cost</span>
                    <strong>{result.trace.metrics.toolCalls} calls · {result.trace.metrics.estimatedCostUsd}</strong>
                  </div>
                )}
                {result.reason && (
                  <div>
                    <span>Why no draft?</span>
                    <strong>{result.reason}</strong>
                  </div>
                )}
              </div>
            ) : (
              <div className={styles.empty}>No run has been recorded yet.</div>
            )}
          </section>

          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div><p>Safety controls</p><h2>Agent guardrails</h2></div>
            </div>
            <div className={styles.safetyList}>
              <div><span>Publishing</span><strong>Blocked</strong></div>
              <div><span>Daily schedule</span><strong>{runtime.schedulerEnabled ? "Enabled" : "Disabled"}</strong></div>
              <div><span>Ready posts</span><strong>Skip research</strong></div>
              <div><span>Draft writes</span><strong>Allowed</strong></div>
              <div><span>Cost limit</span><strong>Server configured</strong></div>
            </div>
            <button
              className={`${styles.pauseWide} ${runtime.paused ? styles.resumeWide : ""}`}
              type="button"
              onClick={togglePause}
            >
              {runtime.paused ? "Resume agent" : "Pause agent now"}
            </button>
          </section>
        </div>

        {result?.draft && (
          <section className={styles.draftPanel}>
            <div className={styles.panelHeader}>
              <div>
                <p>{result.action === "NEW_POST_DRAFT" ? "Research opportunity" : "Prepared update"}</p>
                <h2>{result.draft.title}</h2>
              </div>
              {result.trace?.destination ? (
                <a className={styles.destinationButton} href={result.trace.destination.url} target="_blank" rel="noreferrer">
                  Open saved draft
                </a>
              ) : (
                <button className={styles.destinationButton} type="button" onClick={saveDraft} disabled={savingDraft}>
                  {savingDraft ? "Saving…" : `Save as ${platform === "blogger" ? "Blogger" : "Dev.to"} draft`}
                </button>
              )}
            </div>
            {result.draft.opportunity && <p className={styles.opportunity}>{result.draft.opportunity}</p>}
            {(result.draft.seoKeyword || result.draft.description || result.draft.tags?.length > 0 || result.draft.wordCount) && (
              <div className={styles.seoMeta}>
                {result.draft.wordCount > 0 && <span><strong>Words:</strong> {result.draft.wordCount}</span>}
                {result.draft.seoKeyword && <span><strong>Target keyword:</strong> {result.draft.seoKeyword}</span>}
                {result.draft.tags?.length > 0 && <span><strong>{platform === "blogger" ? "Labels" : "Tags"}:</strong> {result.draft.tags.join(", ")}</span>}
                {result.draft.description && <p className={styles.metaDescription}><strong>Meta description:</strong> {result.draft.description}</p>}
              </div>
            )}
            {result.draft.summary && result.draft.summary !== result.draft.description && (
              <p className={styles.draftSummary}>{result.draft.summary}</p>
            )}
            <details className={styles.draftContent} open>
              <summary>Draft preview</summary>
              {result.draft.html ? (
                <div
                  className={styles.draftHtml}
                  dangerouslySetInnerHTML={{ __html: result.draft.html }}
                />
              ) : (
                <pre>{result.draft.markdown}</pre>
              )}
            </details>
            {result.draft.images?.length > 0 && (
              <div className={styles.sourceList}>
                <h3>Image plan (placeholders for human review)</h3>
                <ul>
                  {result.draft.images.map((image, index) => (
                    <li key={`${image.placement}-${index}`}>
                      <strong>[{image.placement}]</strong> {image.brief} — <em>Alt:</em> &ldquo;{image.alt}&rdquo; ({image.licenseStatus})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.sources?.length > 0 && (
              <div className={styles.sourceList}>
                <h3>Treg research sources</h3>
                <ul>
                  {result.sources.map((source) => (
                    <li key={source.url}>
                      <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        <section className={styles.timelinePanel}>
          <div className={styles.panelHeader}>
            <div><p>Durable audit trail</p><h2>Recent agent runs</h2></div>
          </div>
          {recentRuns.length ? (
            <div className={styles.historyList}>
              {recentRuns.map((run) => (
                <div className={styles.historyRow} key={run.run_id}>
                  <div>
                    <strong>{run.summary || run.action || run.status}</strong>
                    <small>{new Date(run.started_at).toLocaleString()} · {run.mode} · {run.status}</small>
                  </div>
                  <button type="button" onClick={() => navigate(`/runs/${run.run_id}`)}>Inspect trace</button>
                </div>
              ))}
            </div>
          ) : (
            <div className={styles.empty}>No completed runs have been recorded.</div>
          )}
        </section>

        <section className={styles.timelinePanel}>
          <div className={styles.panelHeader}>
            <div><p>Persistent history</p><h2>Recently checked posts</h2></div>
            <button type="button" onClick={() => navigate("/runs/latest")}>View trace</button>
          </div>
          {history.length ? (
            <div className={styles.historyList}>
              {history.map((item) => (
                <div className={styles.historyRow} key={item.post_id}>
                  <div>
                    <strong>{item.post_title || item.post_id}</strong>
                    <small>{new Date(item.last_assessed_at).toLocaleString()}</small>
                  </div>
                  <div className={styles.historyMeta}>
                    <span>{item.readiness}</span>
                    <small>{item.action.replaceAll("_", " ")}</small>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={styles.empty}>No posts have been checked yet.</div>
          )}
        </section>
      </main>
    </div>
  );
}
