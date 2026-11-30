import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import styles from "./ConnectPage.module.css";

function utcTimeToLocal(utcTime) {
  if (typeof utcTime !== "string" || !utcTime.includes(":")) return utcTime;
  const [hh, mm] = utcTime.split(":").map(Number);
  const d = new Date();
  d.setUTCHours(hh, mm, 0, 0);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function localTimeToUtc(localTime) {
  if (typeof localTime !== "string" || !localTime.includes(":")) return localTime;
  const [hh, mm] = localTime.split(":").map(Number);
  const d = new Date();
  d.setHours(hh, mm, 0, 0);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export default function ConnectPage() {
  const { platform } = useParams();
  const navigate = useNavigate();
  const [apiKey, setApiKey] = useState(sessionStorage.getItem("gapilot_devto_key") || "");
  const [account, setAccount] = useState(null);
  const [error, setError] = useState("");
  const [testing, setTesting] = useState(false);
  const [bloggerStatus, setBloggerStatus] = useState(null);
  const [bloggerLoading, setBloggerLoading] = useState(false);
  const [blogNiche, setBlogNiche] = useState("");
  const [competitorDomains, setCompetitorDomains] = useState("");
  const [maintenanceCadence, setMaintenanceCadence] = useState("daily");
  const [maintenanceTime, setMaintenanceTime] = useState("08:00");
  const [newPostCadence, setNewPostCadence] = useState("weekly");
  const [newPostTime, setNewPostTime] = useState("09:00");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState("");

  useEffect(() => {
    if (!["devto", "blogger", "sandbox"].includes(platform)) navigate("/", { replace: true });
  }, [navigate, platform]);

  useEffect(() => {
    fetch("/api/agent/settings")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return;
        setBlogNiche(data.blogNiche || "");
        setCompetitorDomains(data.competitorDomains || "");
        setMaintenanceCadence(data.maintenanceCadence || "daily");
        setMaintenanceTime(utcTimeToLocal(data.maintenanceTime || "08:00"));
        setNewPostCadence(data.newPostCadence || "weekly");
        setNewPostTime(utcTimeToLocal(data.newPostTime || "09:00"));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (platform !== "blogger") return;
    setBloggerLoading(true);
    fetch("/api/blogger/status")
      .then((response) => response.json())
      .then(setBloggerStatus)
      .catch(() => setBloggerStatus({ connected: false }))
      .finally(() => setBloggerLoading(false));
  }, [platform]);

  async function testConnection(event) {
    event.preventDefault();
    setTesting(true);
    setError("");
    setAccount(null);
    try {
      const response = await fetch("/api/devto/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ apiKey }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Dev.to connection failed");
      sessionStorage.setItem("gapilot_devto_key", apiKey);
      sessionStorage.setItem("gapilot_platform", "devto");
      await saveBlogProfile();
      setAccount(body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setTesting(false);
    }
  }

  async function disconnectBlogger() {
      await fetch("/api/blogger/status", { method: "DELETE" });
      setBloggerStatus({ connected: false });
    }

  async function selectBlog(blogId) {
      setBloggerLoading(true);
      setError("");
      try {
        const response = await fetch("/api/blogger/status", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ blogId }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not select the blog");
        setBloggerStatus(body);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setBloggerLoading(false);
      }
  }

  function connectBlogger() {
      sessionStorage.setItem("gapilot_platform", "blogger");
      window.location.href = "/api/blogger/auth";
  }

  async function saveBlogProfile() {
    setSavingProfile(true);
    setProfileSaved("");
    try {
      const response = await fetch("/api/agent/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blogNiche,
          competitorDomains,
          maintenanceCadence,
          maintenanceTime: localTimeToUtc(maintenanceTime),
          newPostCadence,
          newPostTime: localTimeToUtc(newPostTime),
        }),
      });
      if (response.ok) {
        const data = await response.json();
        setBlogNiche(data.blogNiche || "");
        setCompetitorDomains(data.competitorDomains || "");
        setMaintenanceCadence(data.maintenanceCadence || "daily");
        setMaintenanceTime(utcTimeToLocal(data.maintenanceTime || "08:00"));
        setNewPostCadence(data.newPostCadence || "weekly");
        setNewPostTime(utcTimeToLocal(data.newPostTime || "09:00"));
        setProfileSaved("Blog niche, competitors & schedules saved");
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function openDashboard() {
    await saveBlogProfile();
    navigate("/dashboard");
  }

  async function connectSandbox(event) {
    event.preventDefault();
    setSavingProfile(true);
    setError("");
    try {
      const response = await fetch("/api/sandbox/connect", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not connect Sandbox Blog");
      sessionStorage.setItem("gapilot_platform", "sandbox");
      await saveBlogProfile();
      navigate("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSavingProfile(false);
    }
  }

  if (platform === "sandbox") {
    return (
      <div className={styles.page}>
        <div className={styles.content}>
          <Link className={styles.back} to="/">← All platforms</Link>
          <p className={styles.eyebrow}>Sandbox setup (No OAuth)</p>
          <h1>Connect local Sandbox Blog</h1>
          <p className={styles.intro}>Pre-loaded with 3 sample blog posts (one ready, two needing updates). DBlogr runs real Treg research, Groq drafting, live monitoring, kill switch, and audit logging locally.</p>
          <div className={styles.permissionGrid}>
            <div><strong>Read</strong><span>3 local sample blog posts</span></div>
            <div><strong>Write</strong><span>Save unpublished drafts to data/sandbox-drafts.json</span></div>
            <div><strong>Never</strong><span>Requires personal OAuth or external keys</span></div>
          </div>
          <form className={styles.form} onSubmit={connectSandbox}>
            <label htmlFor="sandboxNiche">Blog niche / category</label>
            <input
              id="sandboxNiche"
              type="text"
              value={blogNiche}
              onChange={(event) => { setBlogNiche(event.target.value); setProfileSaved(""); }}
              maxLength={240}
              placeholder="e.g. Linux servers, Docker, TypeScript"
            />
            <label htmlFor="sandboxCompetitors">Competitor domains (optional, up to 3)</label>
            <input
              id="sandboxCompetitors"
              type="text"
              value={competitorDomains}
              onChange={(event) => { setCompetitorDomains(event.target.value); setProfileSaved(""); }}
              maxLength={240}
              placeholder="e.g. digitalocean.com, betterstack.com"
            />
            <label htmlFor="sandboxNewCadence">Automated run schedule (local time)</label>
            <div className={styles.scheduleGrid}>
              <div>
                <select
                  id="sandboxNewCadence"
                  value={newPostCadence}
                  onChange={(event) => { setNewPostCadence(event.target.value); setProfileSaved(""); }}
                >
                  <option value="daily">Daily</option>
                  <option value="3x_weekly">Every 2–3 days (3x/week)</option>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Bi-weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="off">Off</option>
                </select>
              </div>
              <div>
                <input
                  aria-label="Run time (UTC)"
                  type="time"
                  value={newPostTime}
                  onChange={(event) => { setNewPostTime(event.target.value); setProfileSaved(""); }}
                  disabled={newPostCadence === "off"}
                />
              </div>
            </div>
            {error && <div className={styles.error} role="alert">{error}</div>}
            <div className={styles.actions}>
              <button type="submit" disabled={savingProfile}>
                {savingProfile ? "Connecting…" : "Connect Sandbox & open dashboard"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (platform === "blogger") {
      return (
        <div className={styles.page}>
          <div className={styles.content}>
            <Link className={styles.back} to="/">← All platforms</Link>
            <p className={styles.eyebrow}>Blogger setup</p>
            <h1>Connect Google and choose a blog</h1>
            <p className={styles.intro}>DBlogr uses Google OAuth to verify account access and create Blogger drafts only.</p>
            <div className={styles.permissionGrid}>
              <div><strong>Read</strong><span>Verify the connected Blogger blog</span></div>
              <div><strong>Write</strong><span>Create unpublished posts</span></div>
              <div><strong>Never</strong><span>Publish or edit existing posts</span></div>
            </div>
            <div className={styles.form}>
              {bloggerLoading ? (
                <p className={styles.help}>Checking connection…</p>
              ) : bloggerStatus?.connected ? (
                <>
                  {bloggerStatus.selectedBlog || bloggerStatus.blog ? (
                    <div className={styles.success} role="status">
                      Connected to <strong>{(bloggerStatus.selectedBlog || bloggerStatus.blog).name}</strong>
                      {(bloggerStatus.selectedBlog || bloggerStatus.blog).url &&
                        <span>{(bloggerStatus.selectedBlog || bloggerStatus.blog).url}</span>}
                    </div>
                  ) : (
                    <>
                      <p className={styles.help}>Choose a blog</p>
                      {error && <div className={styles.error} role="alert">{error}</div>}
                      <div className={styles.permissionGrid}>
                        {(bloggerStatus.blogs || []).map((blog) => (
                          <button key={blog.id} type="button" onClick={() => selectBlog(blog.id)}>
                            <strong>{blog.name}</strong>
                            <span>{blog.url}</span>
                          </button>
                        ))}
                      </div>
                      {!bloggerStatus.blogs?.length && (
                        <div className={styles.error} role="alert">No Blogger blogs were found for this account.</div>
                      )}
                    </>
                  )}
                  <label htmlFor="bloggerNiche">Blog niche / category</label>
                  <input
                    id="bloggerNiche"
                    type="text"
                    value={blogNiche}
                    onChange={(event) => { setBlogNiche(event.target.value); setProfileSaved(""); }}
                    maxLength={240}
                    placeholder="e.g. Android troubleshooting, mobile tech tips"
                  />
                  <label htmlFor="bloggerCompetitors">Competitor domains (optional, up to 3)</label>
                  <input
                    id="bloggerCompetitors"
                    type="text"
                    value={competitorDomains}
                    onChange={(event) => { setCompetitorDomains(event.target.value); setProfileSaved(""); }}
                    maxLength={240}
                    placeholder="e.g. makeuseof.com, howtogeek.com, androidpolice.com"
                  />
                  <p className={styles.help}>DBlogr uses your niche and competitors to find content gaps automatically without asking for a research focus later.</p>
                  <label htmlFor="bloggerNewCadence">Automated run schedule (local time)</label>
                  <div className={styles.scheduleGrid}>
                    <div>
                      <select
                        id="bloggerNewCadence"
                        value={newPostCadence}
                        onChange={(event) => { setNewPostCadence(event.target.value); setProfileSaved(""); }}
                      >
                        <option value="daily">Daily</option>
                        <option value="3x_weekly">Every 2–3 days (3x/week)</option>
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Bi-weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="off">Off</option>
                      </select>
                    </div>
                    <div>
                      <input
                        aria-label="Run time (UTC)"
                        type="time"
                        value={newPostTime}
                        onChange={(event) => { setNewPostTime(event.target.value); setProfileSaved(""); }}
                        disabled={newPostCadence === "off"}
                      />
                    </div>
                  </div>
                  <p className={styles.help}>DBlogr runs unattended at your chosen UTC time to spy on competitors and draft new gap posts.</p>
                  {profileSaved && <div className={styles.success} role="status">{profileSaved}</div>}
                  <div className={styles.actions}>
                    <button type="button" onClick={openDashboard} disabled={savingProfile}>
                      {savingProfile ? "Saving…" : "Save & open dashboard"}
                    </button>
                    <button type="button" className={styles.secondary} onClick={disconnectBlogger}>Disconnect</button>
                  </div>
                </>
              ) : (
                <>
                  {bloggerStatus?.error && <div className={styles.error} role="alert">{bloggerStatus.error}</div>}
                  <p className={styles.help}>DBlogr discovers your blogs after Google authorization. You do not enter a blog ID.</p>
                  <button type="button" onClick={connectBlogger}>Connect with Google</button>
                </>
              )}
            </div>
          </div>
        </div>
      );
  }

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <Link className={styles.back} to="/">← All platforms</Link>
        <p className={styles.eyebrow}>Dev.to setup</p>
        <h1>Connect your account</h1>
        <p className={styles.intro}>DBlogr uses a Dev.to API key to verify access and create unpublished drafts only.</p>
        <div className={styles.permissionGrid}>
          <div><strong>Read</strong><span>Verify the connected account</span></div>
          <div><strong>Write</strong><span>Create unpublished articles</span></div>
          <div><strong>Never</strong><span>Publish, delete, or modify articles</span></div>
        </div>
        <form className={styles.form} onSubmit={testConnection}>
          <label htmlFor="apiKey">Dev.to API key</label>
          <input
            id="apiKey"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="Enter your API key"
            autoComplete="off"
            required
          />
          <p className={styles.help}>Create a key in Dev.to settings. DBlogr stores it only for this browser session.</p>
          <label htmlFor="devtoNiche">Blog niche / category</label>
          <input
            id="devtoNiche"
            type="text"
            value={blogNiche}
            onChange={(event) => { setBlogNiche(event.target.value); setProfileSaved(""); }}
            maxLength={240}
            placeholder="e.g. Web performance, TypeScript, DevOps"
          />
          <label htmlFor="devtoCompetitors">Competitor domains (optional, up to 3)</label>
          <input
            id="devtoCompetitors"
            type="text"
            value={competitorDomains}
            onChange={(event) => { setCompetitorDomains(event.target.value); setProfileSaved(""); }}
            maxLength={240}
            placeholder="e.g. css-tricks.com, web.dev, smashingmagazine.com"
          />
          <p className={styles.help}>DBlogr uses your niche and competitors to find content gaps automatically.</p>
          <label htmlFor="devtoNewCadence">Automated run schedule (local time)</label>
          <div className={styles.scheduleGrid}>
            <div>
              <select
                id="devtoNewCadence"
                value={newPostCadence}
                onChange={(event) => { setNewPostCadence(event.target.value); setProfileSaved(""); }}
              >
                <option value="daily">Daily</option>
                <option value="3x_weekly">Every 2–3 days (3x/week)</option>
                <option value="weekly">Weekly</option>
                <option value="biweekly">Bi-weekly</option>
                <option value="monthly">Monthly</option>
                <option value="off">Off</option>
              </select>
            </div>
            <div>
              <input
                aria-label="Run time (UTC)"
                type="time"
                value={newPostTime}
                onChange={(event) => { setNewPostTime(event.target.value); setProfileSaved(""); }}
                disabled={newPostCadence === "off"}
              />
            </div>
          </div>
          <p className={styles.help}>DBlogr runs unattended at your chosen UTC time to spy on competitors and draft new gap posts.</p>
          {error && <div className={styles.error} role="alert">{error}</div>}
          {account && (
            <div className={styles.success} role="status">
              Connected as <strong>{account.name || account.username}</strong>
              {account.username && <span>@{account.username}</span>}
            </div>
          )}
          <div className={styles.actions}>
            <button type="submit" disabled={testing || !apiKey.trim()}>
              {testing ? "Testing…" : "Test connection"}
            </button>
            {account && <button type="button" className={styles.secondary} onClick={openDashboard}>Save &amp; open dashboard</button>}
          </div>
        </form>
      </div>
    </div>
  );
}
