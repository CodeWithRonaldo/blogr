import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  analyzePost,
  createDraft,
  createResearchDraft,
  searchTreg,
} from "./lib/pipeline.js";
import { createDevtoDraft, listDevtoArticles } from "./lib/devto.js";
import { credentialSession, getBloggerClient } from "./lib/blogger.js";
import {
  devtoAccountId,
  getAgentSetting,
  listPostHistory,
  listResearchIdeas,
  recordDraftCreated,
  recordResearchIdea,
  recordPostAssessment,
  saveAgentRun,
  selectNextPost,
} from "./lib/post-history.js";
import {
  failRun,
  finishRun,
  getRuntimeState,
  recordEvent,
  startRun,
  updateRunStep,
} from "./lib/runtime-state.js";
import {
  listSandboxPosts,
  SANDBOX_ACCOUNT_ID,
  SANDBOX_BLOG_ID,
  saveSandboxDraft,
} from "./lib/sandbox.js";

function normalizeBloggerPost(item) {
  return {
    id: item.id,
    title: item.title || "",
    content: item.content || "",
    html: item.content || "",
    url: item.url,
    labels: item.labels ?? [],
    ...(item.updated ? { updated: item.updated } : {}),
  };
}

function hostForUrl(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function isOnBlog(source, posts) {
  const sourceHost = hostForUrl(source.url);
  if (!sourceHost) return true;
  return posts.some((post) => {
    const postHost = hostForUrl(post.url);
    return (
      postHost &&
      (sourceHost === postHost || sourceHost.endsWith(`.${postHost}`))
    );
  });
}

async function assertRunActive(signal) {
  if (signal.aborted)
    throw signal.reason || new Error("Agent run was cancelled");
  if (
    process.env.KILL_SWITCH === "true" ||
    (await getAgentSetting("paused", "false")) === "true"
  ) {
    throw new Error("Agent is paused or the kill switch is active");
  }
}

async function runResearchMode({ request, platform, runId, trace, signal }) {
  let posts;
  let accountId;
  let blogId;
  if (platform === "blogger") {
    const session = credentialSession(request);
    if (!session?.blogId) throw new Error("Choose a Blogger blog first");
    const blogger = await getBloggerClient(request);
    const listed = await blogger.posts.list(
      {
        blogId: session.blogId,
        status: ["LIVE"],
        fetchBodies: true,
        orderBy: "updated",
        maxResults: 100,
      },
      { signal },
    );
    posts = (listed.data.items ?? [])
      .map(normalizeBloggerPost)
      .filter((post) => post.id);
    accountId = session.blogId;
    blogId = session.blogId;
    trace.toolCalls.push({
      tool: "blogger.posts.list",
      status: "ok",
      resultCount: posts.length,
    });
  } else if (platform === "devto") {
    const apiKey = request.body?.apiKey;
    if (!apiKey) throw new Error("Connect your Dev.to account first");
    const articles = await listDevtoArticles(apiKey, { signal });
    posts = articles.map((item) => ({
      id: String(item.id),
      title: item.title || "",
      content: item.body_markdown || item.description || "",
      url: item.url,
    }));
    accountId = devtoAccountId(apiKey);
    blogId = "devto";
    trace.toolCalls.push({
      tool: "devto.articles.me",
      status: "ok",
      resultCount: posts.length,
    });
  } else if (platform === "sandbox") {
    posts = listSandboxPosts();
    accountId = SANDBOX_ACCOUNT_ID;
    blogId = SANDBOX_BLOG_ID;
    trace.toolCalls.push({
      tool: "sandbox.posts.list",
      status: "ok",
      resultCount: posts.length,
    });
  } else {
    throw new Error("Unsupported platform");
  }

  const recentIdeas = await listResearchIdeas({
    platform,
    accountId,
    blogId,
    limit: 30,
  });
  const titles = posts.map((post) => post.title).filter(Boolean);
  const requestedFocus =
    typeof request.body?.researchFocus === "string"
      ? request.body.researchFocus.trim().slice(0, 240)
      : "";
  const requestedNiche =
    typeof request.body?.blogNiche === "string"
      ? request.body.blogNiche.trim().slice(0, 240)
      : "";
  const savedNiche =
    requestedNiche ||
    (requestedFocus
      ? ""
      : (await getAgentSetting("blog_niche", "")).trim().slice(0, 240));
  const topLabels = [
    ...new Set(posts.flatMap((post) => post.labels ?? []).filter(Boolean)),
  ]
    .slice(0, 4)
    .join(" ");
  const fallbackFocus =
    savedNiche || topLabels || (titles[0] ? titles[0].slice(0, 120) : "");
  const focus = requestedFocus || fallbackFocus;
  if (!focus)
    throw new Error(
      "Add a blog niche or research focus before looking for a new post topic",
    );

  const rawCompetitors =
    typeof request.body?.competitorDomains === "string"
      ? request.body.competitorDomains
      : await getAgentSetting("competitor_domains", "");
  const competitors = rawCompetitors
    .split(/[,\n]+/)
    .map(
      (entry) =>
        entry
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, "")
          .replace(/^www\./, "")
          .split("/")[0],
    )
    .filter((host) => host.includes("."))
    .slice(0, 3);

  const year = new Date().getUTCFullYear();
  const queries = competitors.length
    ? [
        ...competitors.map((domain) => `site:${domain} ${focus}`),
        `${focus} latest developments unanswered questions ${year}`,
      ]
    : [
        `${focus} competitor articles guides coverage`,
        `${focus} latest developments unanswered questions practical problems ${year}`,
      ];
  updateRunStep(`Researching "${focus}" via Treg`);
  recordEvent(
    `Loaded ${posts.length} existing posts for ${platform}`,
    "info",
    `Niche: "${focus}" · Competitors: ${competitors.length ? competitors.join(", ") : "auto-discovery"}`,
  );
  const researchCalls = queries.map((query) => ({
    tool: "treg.web.search",
    status: "running",
    query,
  }));
  trace.toolCalls.push(...researchCalls);
  let researchResults;
  try {
    researchResults = await Promise.all(
      queries.map((query) => searchTreg(query, { limit: 8, signal })),
    );
    researchCalls.forEach((call, index) => {
      call.status = "ok";
      call.resultCount = researchResults[index].length;
    });
  } catch (error) {
    researchCalls.forEach((call) => {
      call.status = "error";
    });
    throw error;
  }
  const seen = new Set();
  const seenHosts = new Set();
  const rawCount = researchResults.flat().length;
  const sources = researchResults
    .flat()
    .filter((source) => {
      if (!source.url || !source.summary?.trim() || isOnBlog(source, posts))
        return false;
      let normalizedUrl;
      try {
        normalizedUrl = new URL(source.url).href;
      } catch {
        return false;
      }
      const host = hostForUrl(normalizedUrl);
      if (seen.has(normalizedUrl) || !host || seenHosts.has(host)) return false;
      seen.add(normalizedUrl);
      seenHosts.add(host);
      return true;
    })
    .slice(0, 8);
  recordEvent(
    `Treg found ${sources.length} independent sources (from ${rawCount} raw results)`,
    sources.length >= 3 ? "info" : "warning",
    sources.map((s) => hostForUrl(s.url)).join(" · "),
  );
  if (sources.length < 3) {
    return {
      action: "NO_OPPORTUNITY",
      reason:
        "Treg did not find at least three useful independent sources. No draft was generated.",
      focus,
      sources,
    };
  }

  updateRunStep("Synthesizing Treg research into an original draft");
  const writingCall = { tool: "llm.create-research-draft", status: "running" };
  trace.toolCalls.push(writingCall);
  const styleSamples = posts
    .filter((post) => post.content && post.content.trim().length > 100)
    .slice(0, 3)
    .map((post) => ({
      title: post.title,
      excerpt: post.content
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 700),
    }));

  let result;
  try {
    result = await createResearchDraft(
      {
        platform,
        focus,
        existingTitles: titles,
        previousIdeas: recentIdeas.map((idea) => idea.title),
        styleSamples,
        sources,
      },
      signal,
    );
    writingCall.status = "ok";
  } catch (error) {
    writingCall.status = "error";
    throw error;
  }
  if (result.skipped) {
    return {
      action: "NO_OPPORTUNITY",
      reason: result.reason,
      focus,
      sources,
    };
  }

  const normalizeTitle = (title) =>
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const proposedTitle = normalizeTitle(result.draft.title);
  if (
    [...titles, ...recentIdeas.map((idea) => idea.title)].some(
      (title) => normalizeTitle(title) === proposedTitle,
    )
  ) {
    return {
      action: "NO_OPPORTUNITY",
      reason:
        "The researched title matches an existing or recently proposed post. No duplicate draft was generated.",
      focus,
      sources,
    };
  }

  await recordResearchIdea({
    platform,
    accountId,
    blogId,
    title: result.draft.title,
    runId,
  });

  const appUrl = (process.env.APP_URL || "http://127.0.0.1:5173").replace(
    /\/$/,
    "",
  );
  recordEvent(
    `Draft synthesized: "${result.draft.title}"`,
    "info",
    `${result.draft.wordCount} words · ${result.draft.images?.length || 0} placeholder images · Keyword: ${result.draft.seoKeyword || "n/a"}`,
  );

  const autonomous =
    request.body?.autonomous === true &&
    process.env.APPROVAL_REQUIRED !== "true";
  let action = "NEW_POST_DRAFT";
  let destination;
  if (autonomous) {
    await assertRunActive(signal);
    if (platform === "blogger") {
      const session = credentialSession(request);
      const blogger = await getBloggerClient(request);
      updateRunStep("Saving unpublished Blog draft");
      const insertCall = { tool: "blogger.posts.insert", status: "running" };
      trace.toolCalls.push(insertCall);
      const created = await blogger.posts.insert(
        {
          blogId: session.blogId,
          isDraft: true,
          requestBody: {
            title: result.draft.title,
            content: result.draft.html,
            labels: result.draft.tags,
          },
        },
        { signal },
      );
      if (!created.data.id)
        throw new Error("Blogger did not return the created draft ID");
      insertCall.status = "ok";
      insertCall.draftId = created.data.id;
      destination = { id: created.data.id, url: created.data.url };
      action = "DRAFT_CREATED";
    } else if (platform === "devto") {
      const apiKey = request.body?.apiKey;
      updateRunStep("Saving unpublished Blog draft");
      const createCall = {
        tool: "devto.articles.createDraft",
        status: "running",
      };
      trace.toolCalls.push(createCall);
      const created = await createDevtoDraft(apiKey, result.draft, { signal });
      if (!created.id)
        throw new Error("Dev.to did not return the created draft ID");
      createCall.status = "ok";
      createCall.draftId = String(created.id);
      destination = { id: created.id, url: created.url };
      action = "DRAFT_CREATED";
    } else if (platform === "sandbox") {
      updateRunStep("Saving unpublished Blog draft");
      const createCall = { tool: "sandbox.drafts.save", status: "running" };
      trace.toolCalls.push(createCall);
      const created = saveSandboxDraft(result.draft);
      createCall.status = "ok";
      createCall.draftId = created.id;
      destination = { id: created.id, url: created.url };
      action = "DRAFT_CREATED";
    }
    if (destination) {
      trace.destination = destination;
      recordEvent(
        `Saved unpublished Blog draft (${destination.id})`,
        "success",
        `Open in dashboard: ${appUrl}/dashboard`,
      );
    }
  }

  return {
    action,
    focus,
    opportunity: result.draft.opportunity,
    sources,
    draft: result.draft,
  };
}

export default async function handler(request, response) {
  if (request.method !== "POST")
    return response.status(405).json({ error: "Method not allowed" });
  if (process.env.KILL_SWITCH === "true")
    return response.status(403).json({ error: "Kill switch is active" });
  if (getRuntimeState().paused)
    return response.status(403).json({ error: "Agent is paused" });
  const platform = request.body?.platform || "devto";
  const mode =
    request.body?.mode === "maintenance" ? "maintenance" : "new-post";
  const session = platform === "blogger" ? credentialSession(request) : null;
  const apiKey = request.body?.apiKey;
  const accountId =
    platform === "blogger"
      ? session?.blogId || ""
      : platform === "sandbox"
        ? SANDBOX_ACCOUNT_ID
        : apiKey
          ? devtoAccountId(apiKey)
          : "";
  const runId = crypto.randomUUID();
  const trace = {
    id: runId,
    startedAt: new Date().toISOString(),
    toolCalls: [],
  };
  const controller = new AbortController();
  let sendRunResponse;
  try {
    if ((await getAgentSetting("paused", "false")) === "true") {
      return response.status(403).json({ error: "Agent is paused" });
    }
    startRun(runId, controller);
    await saveAgentRun({
      runId,
      platform,
      accountId,
      mode,
      status: "running",
      trace,
      startedAt: trace.startedAt,
    });
    sendRunResponse = async (status, body) => {
      trace.finishedAt ||= new Date().toISOString();
      const tregSearches = trace.toolCalls.filter(
        (c) => c.tool === "treg.web.search",
      ).length;
      const llmCalls = trace.toolCalls.filter((c) =>
        c.tool?.startsWith("llm."),
      ).length;
      trace.metrics = {
        toolCalls: trace.toolCalls.length,
        tregSearches,
        llmCalls,
        estimatedCostUsd: "$0.00 (Groq free tier / Treg credits)",
      };
      if (!process.env.VERCEL && !process.env.DATA_DIR?.includes("/tmp")) {
        try {
          mkdirSync(resolve("traces"), { recursive: true });
          writeFileSync(
            resolve("traces/latest-run.json"),
            JSON.stringify(
              {
                runId,
                platform,
                mode,
                status: status >= 400 ? "failed" : "completed",
                action: body.action || null,
                trace,
              },
              null,
              2,
            ),
          );
        } catch {
          // Ignore read-only filesystem errors in sandboxed/serverless environments.
        }
      }
      await saveAgentRun({
        runId,
        platform,
        accountId,
        mode,
        status: status >= 400 ? "failed" : "completed",
        action: body.action || null,
        summary: body.reason || body.error || body.action || "Run completed",
        trace,
        result: body,
        startedAt: trace.startedAt,
        finishedAt: trace.finishedAt,
      });
      return response.status(status).json(body);
    };

    await assertRunActive(controller.signal);
    if (mode === "new-post") {
      const result = await runResearchMode({
        request,
        platform,
        runId,
        trace,
        signal: controller.signal,
      });
      finishRun(
        result.action === "DRAFT_CREATED"
          ? "Unpublished Blog draft created"
          : result.action === "NEW_POST_DRAFT"
            ? "New post draft is ready for review"
            : result.reason,
      );
      return await sendRunResponse(200, { ...result, trace, platform });
    }
    if (platform === "blogger") {
      updateRunStep("Listing Blogger posts");
      if (!session?.blogId) throw new Error("Choose a Blogger blog first");
      await assertRunActive(controller.signal);
      const blogger = await getBloggerClient(request);
      const listed = await blogger.posts.list(
        {
          blogId: session.blogId,
          status: ["LIVE"],
          fetchBodies: true,
          orderBy: "updated",
          maxResults: 500,
        },
        { signal: controller.signal },
      );
      const allPosts = (listed.data.items ?? [])
        .map(normalizeBloggerPost)
        .filter((post) => post.id);
      const post = await selectNextPost({
        platform: "blogger",
        accountId: session.blogId,
        blogId: session.blogId,
        posts: allPosts,
        allowRepeatedRuns: process.env.ALLOW_MULTIPLE_RUNS_PER_DAY === "true",
      });
      if (!post) {
        finishRun("No posts available");
        return await sendRunResponse(200, {
          post: null,
          check: null,
          action: "NO_POSTS_DUE",
          trace,
        });
      }
      updateRunStep(`Checking: ${post.title}`);
      trace.toolCalls.push({
        tool: "blogger.posts.list",
        status: "ok",
        resultCount: allPosts.length,
      });
      const check = analyzePost(post);
      trace.toolCalls.push({
        tool: "analyze-post",
        status: "ok",
        result: check,
      });
      if (check.readiness === "READY") {
        await recordPostAssessment({
          platform: "blogger",
          accountId: session.blogId,
          blogId: session.blogId,
          post,
          readiness: check.readiness,
          action: "NO_ACTION",
          runId,
        });
        const history = await listPostHistory({
          platform: "blogger",
          accountId: session.blogId,
          blogId: session.blogId,
          limit: 20,
        });
        finishRun("Post is ready; no changes made");
        return await sendRunResponse(200, {
          post,
          check,
          action: "NO_ACTION",
          history,
          trace,
          platform,
        });
      }
      await assertRunActive(controller.signal);
      const sources = await searchTreg(
        `${post.title} latest sources ${new Date().getUTCFullYear()}`,
        { signal: controller.signal },
      );
      updateRunStep("Drafting updated post");
      trace.toolCalls.push({
        tool: "treg.web.search",
        status: "ok",
        resultCount: sources.length,
      });
      await assertRunActive(controller.signal);
      const draft = await createDraft(
        post,
        sources,
        controller.signal,
        "blogger",
      );
      trace.toolCalls.push({ tool: "llm.create-draft", status: "ok" });
      const autonomous = request.body?.autonomous === true;
      await recordPostAssessment({
        platform: "blogger",
        accountId: session.blogId,
        blogId: session.blogId,
        post,
        readiness: check.readiness,
        action: autonomous ? "DRAFT_PENDING" : "DRAFT_PREPARED",
        runId,
      });
      let action = "CREATE_DRAFT";
      let destination;
      if (autonomous) {
        await assertRunActive(controller.signal);
        updateRunStep("Creating unpublished Blogger draft");
        const insertCall = { tool: "blogger.posts.insert", status: "running" };
        trace.toolCalls.push(insertCall);
        const created = await blogger.posts.insert(
          {
            blogId: session.blogId,
            isDraft: true,
            requestBody: {
              title: draft.title,
              content: draft.html,
              labels: draft.tags,
            },
          },
          { signal: controller.signal },
        );
        if (!created.data.id)
          throw new Error("Blogger did not return the created draft ID");
        insertCall.status = "ok";
        insertCall.draftId = created.data.id;
        await recordDraftCreated({
          platform: "blogger",
          accountId: session.blogId,
          blogId: session.blogId,
          postId: post.id,
          draftId: created.data.id,
        });
        action = "DRAFT_CREATED";
        destination = { id: created.data.id, url: created.data.url };
      }
      const history = await listPostHistory({
        platform: "blogger",
        accountId: session.blogId,
        blogId: session.blogId,
        limit: 20,
      });
      finishRun(
        autonomous
          ? "Unpublished Blogger draft created"
          : "Draft prepared for review",
      );
      trace.destination = destination;
      return await sendRunResponse(200, {
        post,
        check,
        action,
        sources,
        draft,
        history,
        trace,
        platform,
      });
    }

    if (platform === "sandbox") {
      updateRunStep("Listing Sandbox Blog posts");
      await assertRunActive(controller.signal);
      const allPosts = listSandboxPosts();
      trace.toolCalls.push({
        tool: "sandbox.posts.list",
        status: "ok",
        resultCount: allPosts.length,
      });
      const post = await selectNextPost({
        platform: "sandbox",
        accountId: SANDBOX_ACCOUNT_ID,
        blogId: SANDBOX_BLOG_ID,
        posts: allPosts,
        allowRepeatedRuns: true,
      });
      if (!post) {
        finishRun("No posts available");
        return await sendRunResponse(200, {
          post: null,
          check: null,
          action: "NO_POSTS_DUE",
          trace,
          platform,
        });
      }
      updateRunStep(`Checking: ${post.title}`);
      const check = analyzePost(post);
      trace.toolCalls.push({
        tool: "analyze-post",
        status: "ok",
        result: check,
      });
      if (check.readiness === "READY") {
        await recordPostAssessment({
          platform: "sandbox",
          accountId: SANDBOX_ACCOUNT_ID,
          blogId: SANDBOX_BLOG_ID,
          post,
          readiness: check.readiness,
          action: "NO_ACTION",
          runId,
        });
        const history = await listPostHistory({
          platform: "sandbox",
          accountId: SANDBOX_ACCOUNT_ID,
          blogId: SANDBOX_BLOG_ID,
          limit: 20,
        });
        finishRun("Post is ready; no changes made");
        return await sendRunResponse(200, {
          post,
          check,
          action: "NO_ACTION",
          history,
          trace,
          platform,
        });
      }
      await assertRunActive(controller.signal);
      updateRunStep(`Researching updates via Treg for "${post.title}"`);
      const sources = await searchTreg(
        `${post.title} latest sources ${new Date().getUTCFullYear()}`,
        { signal: controller.signal },
      );
      trace.toolCalls.push({
        tool: "treg.web.search",
        status: "ok",
        resultCount: sources.length,
      });
      await assertRunActive(controller.signal);
      updateRunStep("Drafting updated post via LLM");
      const draft = await createDraft(
        post,
        sources,
        controller.signal,
        "blogger",
      );
      trace.toolCalls.push({ tool: "llm.create-draft", status: "ok" });
      const autonomous =
        request.body?.autonomous === true &&
        process.env.APPROVAL_REQUIRED !== "true";
      await recordPostAssessment({
        platform: "sandbox",
        accountId: SANDBOX_ACCOUNT_ID,
        blogId: SANDBOX_BLOG_ID,
        post,
        readiness: check.readiness,
        action: autonomous ? "DRAFT_PENDING" : "DRAFT_PREPARED",
        runId,
      });
      let action = "CREATE_DRAFT";
      let destination;
      if (autonomous) {
        await assertRunActive(controller.signal);
        updateRunStep("Saving unpublished Sandbox draft");
        const created = saveSandboxDraft(draft);
        trace.toolCalls.push({
          tool: "sandbox.drafts.save",
          status: "ok",
          draftId: created.id,
        });
        await recordDraftCreated({
          platform: "sandbox",
          accountId: SANDBOX_ACCOUNT_ID,
          blogId: SANDBOX_BLOG_ID,
          postId: post.id,
          draftId: created.id,
        });
        action = "DRAFT_CREATED";
        destination = { id: created.id, url: created.url };
      }
      const history = await listPostHistory({
        platform: "sandbox",
        accountId: SANDBOX_ACCOUNT_ID,
        blogId: SANDBOX_BLOG_ID,
        limit: 20,
      });
      finishRun(
        autonomous
          ? "Unpublished Sandbox draft saved"
          : "Draft prepared for review",
      );
      trace.destination = destination;
      return await sendRunResponse(200, {
        post,
        check,
        action,
        sources,
        draft,
        history,
        trace,
        platform,
      });
    }

    if (!apiKey) throw new Error("Connect your Dev.to account first");
    await assertRunActive(controller.signal);
    const articles = await listDevtoArticles(apiKey, {
      signal: controller.signal,
    });
    trace.toolCalls.push({
      tool: "devto.articles.me",
      status: "ok",
      resultCount: articles.length,
    });
    const posts = articles.filter((item) => item.published !== false);
    if (!posts.length) {
      finishRun("No posts available");
      return await sendRunResponse(200, {
        post: null,
        check: null,
        action: "NO_POSTS",
        trace,
        platform,
      });
    }
    const candidates = posts.map((item) => ({
      id: String(item.id),
      title: item.title || "",
      content: item.body_markdown || item.description || "",
      html: item.body_markdown || "",
      url: item.url,
    }));
    const devtoId = devtoAccountId(apiKey);
    const post = await selectNextPost({
      platform: "devto",
      accountId: devtoId,
      blogId: "devto",
      posts: candidates,
      allowRepeatedRuns: process.env.ALLOW_MULTIPLE_RUNS_PER_DAY === "true",
    });
    if (!post) {
      finishRun("No posts due today");
      return await sendRunResponse(200, {
        post: null,
        check: null,
        action: "NO_POSTS_DUE",
        trace,
        platform,
      });
    }
    updateRunStep(`Checking: ${post.title}`);
    const check = analyzePost(post);
    trace.toolCalls.push({ tool: "analyze-post", status: "ok", result: check });
    if (check.readiness === "READY") {
      await recordPostAssessment({
        platform: "devto",
        accountId,
        blogId: "devto",
        post,
        readiness: check.readiness,
        action: "NO_ACTION",
        runId,
      });
      const history = await listPostHistory({
        platform: "devto",
        accountId,
        blogId: "devto",
        limit: 20,
      });
      finishRun("Post is ready; no changes made");
      return await sendRunResponse(200, {
        post,
        check,
        action: "NO_ACTION",
        history,
        trace,
        platform,
      });
    }
    await assertRunActive(controller.signal);
    const sources = await searchTreg(
      `${post.title} latest sources ${new Date().getUTCFullYear()}`,
      { signal: controller.signal },
    );
    updateRunStep("Drafting updated post");
    trace.toolCalls.push({
      tool: "treg.web.search",
      status: "ok",
      resultCount: sources.length,
    });
    await assertRunActive(controller.signal);
    const draft = await createDraft(post, sources, controller.signal, "devto");
    trace.toolCalls.push({ tool: "llm.create-draft", status: "ok" });
    const autonomous = request.body?.autonomous === true;
    await recordPostAssessment({
      platform: "devto",
      accountId,
      blogId: "devto",
      post,
      readiness: check.readiness,
      action: autonomous ? "DRAFT_PENDING" : "DRAFT_PREPARED",
      runId,
    });
    let action = "CREATE_DRAFT";
    let destination;
    if (autonomous) {
      await assertRunActive(controller.signal);
      updateRunStep("Creating unpublished Dev.to draft");
      const createCall = {
        tool: "devto.articles.createDraft",
        status: "running",
      };
      trace.toolCalls.push(createCall);
      const created = await createDevtoDraft(apiKey, draft, {
        signal: controller.signal,
      });
      if (!created.id)
        throw new Error("Dev.to did not return the created draft ID");
      createCall.status = "ok";
      createCall.draftId = String(created.id);
      await recordDraftCreated({
        platform: "devto",
        accountId,
        blogId: "devto",
        postId: post.id,
        draftId: String(created.id),
      });
      action = "DRAFT_CREATED";
      destination = { id: created.id, url: created.url };
    }
    const history = await listPostHistory({
      platform: "devto",
      accountId,
      blogId: "devto",
      limit: 20,
    });
    finishRun(
      autonomous
        ? "Unpublished Dev.to draft created"
        : "Draft prepared for review",
    );
    trace.destination = destination;
    return await sendRunResponse(200, {
      post,
      check,
      action,
      sources,
      draft,
      history,
      trace,
      platform,
    });
  } catch (error) {
    failRun(error instanceof Error ? error.message : "Agent run failed");
    trace.finishedAt = new Date().toISOString();
    trace.error = error instanceof Error ? error.message : String(error);
    const status = controller.signal.aborted ? 409 : 502;
    if (sendRunResponse)
      return await sendRunResponse(status, { error: trace.error, trace });
    return response.status(status).json({ error: trace.error, trace });
  }
}
