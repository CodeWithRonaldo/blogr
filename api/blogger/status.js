import {
  clearCredentialCookie,
  credentialSession,
  getBloggerClient,
  setSelectedBlog,
} from "../lib/blogger.js";
import {
  deleteConnectedAccount,
  getAgentSetting,
  saveConnectedAccount,
  setAgentSetting,
} from "../lib/post-history.js";

export default async function handler(request, response) {
  if (request.method === "DELETE") {
    await deleteConnectedAccount("blogger");
    if (await getAgentSetting("active_platform", "") === "blogger") {
      await setAgentSetting("scheduler_enabled", "false");
      await setAgentSetting("active_platform", "");
    }
    clearCredentialCookie(response);
    return response.status(200).json({ connected: false });
  }
  if (request.method === "POST") {
    const blogId = request.body?.blogId;
    if (!blogId) return response.status(400).json({ error: "Choose a blog" });
    try {
      setSelectedBlog(response, request, blogId);
      const blogger = await getBloggerClient(request);
      const blog = await blogger.blogs.get({ blogId });
      const session = credentialSession(request);
      if (!session?.credentials) throw new Error("Blogger is not connected");
      await saveConnectedAccount("blogger", { credentials: session.credentials, blogId });
      await setAgentSetting("active_platform", "blogger");
      await setAgentSetting("scheduler_enabled", "true");
      return response.status(200).json({
        connected: true,
        blog: { id: blog.data.id, name: blog.data.name, url: blog.data.url },
      });
    } catch (error) {
      return response.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (request.method !== "GET") return response.status(405).json({ error: "Method not allowed" });
  try {
    const blogger = await getBloggerClient(request);
    const session = credentialSession(request);
    const blogs = await blogger.blogs.listByUser({ userId: "self" });
    const items = (blogs.data.items ?? []).map((blog) => ({
      id: blog.id,
      name: blog.name,
      url: blog.url,
    }));
    if (!session?.blogId) {
      return response.status(200).json({ connected: true, blogs: items, selectedBlog: null });
    }
    const selected = items.find((blog) => blog.id === session.blogId);
    if (!selected) {
      return response.status(200).json({ connected: true, blogs: items, selectedBlog: null });
    }
    await saveConnectedAccount("blogger", {
      credentials: session.credentials,
      blogId: session.blogId,
    });
    await setAgentSetting("active_platform", "blogger");
    await setAgentSetting("scheduler_enabled", "true");
    return response.status(200).json({
      connected: true,
      blogs: items,
      selectedBlog: selected,
      blog: selected,
    });
  } catch (error) {
    return response.status(200).json({
      connected: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
