import { useNavigate } from "react-router-dom";
import styles from "./PlatformPage.module.css";

const platforms = [
  { id: "sandbox", name: "Sandbox Blog", description: "Instant local demo blog for judges — no OAuth or blog API key required.", status: "Available", icon: "S" },
  { id: "blogger", name: "Blogger", description: "Create drafts in a connected Blogger account.", status: "Available", icon: "B" },
  { id: "devto", name: "Dev.to", description: "Create and review unpublished draft articles.", status: "Available", icon: "D" },
  { id: "github", name: "GitHub Pages", description: "Generate a Markdown file and pull-request workflow.", status: "Next", icon: "GH" },
  { id: "wordpress", name: "WordPress", description: "Create drafts through the WordPress REST API.", status: "Later", icon: "W" },
];

export default function PlatformPage() {
  const navigate = useNavigate();
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Workspace</p>
        <h1>Choose a publishing platform</h1>
        <p>DBlogr will only create drafts or pull requests. Nothing publishes automatically.</p>
      </header>
      <div className={styles.grid}>
        {platforms.map((platform) => {
          const card = (
            <div className={styles.cardTop}>
              <span className={styles.icon}>{platform.icon}</span>
              <span className={`${styles.status} ${platform.status === "Available" ? styles.available : ""}`}>
                {platform.status}
              </span>
            </div>
          );
          return platform.status === "Available" ? (
            <button key={platform.id} type="button" onClick={() => navigate(`/connect/${platform.id}`)} className={styles.card}>
              {card}
              <h2>{platform.name}</h2>
              <p>{platform.description}</p>
            </button>
          ) : (
            <div key={platform.id} className={`${styles.card} ${styles.disabled}`} aria-disabled="true">
              {card}
              <h2>{platform.name}</h2>
              <p>{platform.description}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
