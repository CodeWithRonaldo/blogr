import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import styles from "./RunTracePage.module.css";

export default function RunTracePage() {
  const { runId } = useParams();
  const [trace, setTrace] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("gapilot_last_trace") || "null");
    } catch {
      return null;
    }
  });
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadRun() {
      try {
        const platform = sessionStorage.getItem("gapilot_platform") || "devto";
        const response = await fetch("/api/agent/runs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            platform,
            apiKey: sessionStorage.getItem("gapilot_devto_key"),
          }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load run history");
        const run = runId === "latest"
          ? body.runs?.[0]
          : body.runs?.find((item) => item.run_id === runId);
        if (run?.result) {
          setTrace(run.result);
          sessionStorage.setItem("gapilot_last_trace", JSON.stringify(run.result));
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    }
    loadRun();
  }, [runId]);

  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>Run trace</p>
      <h1>{runId === "latest" ? "Latest run" : `Run ${runId}`}</h1>
      {!trace ? (
        <div className={styles.empty}>{error || "No run has been recorded for this account."}</div>
      ) : (
        <div className={styles.trace}>
          <div className={styles.summary}>
            <div><span>Action</span><strong>{trace.action}</strong></div>
            <div><span>Readiness</span><strong>{trace.check?.readiness}</strong></div>
            <div><span>Score</span><strong>{trace.check?.score}/100</strong></div>
          </div>
          <h2>Tool calls</h2>
          {(trace.trace?.toolCalls || []).map((call, index) => (
            <div className={styles.call} key={`${call.tool}-${index}`}>
              <span className={styles.index}>{index + 1}</span>
              <div><strong>{call.tool}</strong><code>{call.status}</code></div>
              {call.resultCount !== undefined && <span>{call.resultCount} sources</span>}
              {call.result?.reasons?.length > 0 && <span>{call.result.reasons.join("; ")}</span>}
            </div>
          ))}
          {trace.trace?.destination && (
            <a className={styles.destination} href={trace.trace.destination.url} target="_blank" rel="noreferrer">
              View created draft
            </a>
          )}
        </div>
      )}
    </div>
  );
}
