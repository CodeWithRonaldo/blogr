import styles from "./SafetyPage.module.css";

export default function SafetyPage() {
  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>Safety</p>
      <h1>What DBlogr is allowed to do</h1>
      <div className={styles.grid}>
        <section><span>01</span><h2>Stop when ready</h2><p>A ready post returns <code>NO_ACTION</code>. It is not researched or rewritten.</p></section>
        <section><span>02</span><h2>Draft only</h2><p>Dev.to drafts are always created with <code>published: false</code>. Publishing is disabled.</p></section>
        <section><span>03</span><h2>Review first</h2><p>The browser shows readiness, research count, generated content, image placeholders, and trace before a write.</p></section>
        <section><span>04</span><h2>Kill switch</h2><p>Set <code>KILL_SWITCH=true</code> on the server to block every external write and run.</p></section>
      </div>
      <div className={styles.note}>
        <strong>Known limitation</strong>
        <p>Public post content is untrusted input. Browser mode is a draft-management tool, not a guarantee of factual accuracy or plagiarism-free output.</p>
      </div>
    </div>
  );
}
