export async function devtoRequest(path, apiKey, options = {}) {
  const response = await fetch(`https://dev.to/api${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      "api-key": apiKey,
      ...options.headers,
    },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    throw new Error(`Dev.to ${response.status}: ${typeof body === "string" ? body : JSON.stringify(body)}`);
  }
  return body;
}

export async function testDevto(apiKey) {
  const user = await devtoRequest("/users/me", apiKey);
  return {
    username: user.username,
    name: user.name,
    profileImage: user.profile_image,
  };
}

export async function createDevtoDraft(apiKey, draft, options = {}) {
  return devtoRequest("/articles", apiKey, {
    ...options,
    method: "POST",
    body: JSON.stringify({
      article: {
        title: draft.title,
        body_markdown: draft.markdown,
        published: false,
        tags: draft.tags?.slice(0, 4) ?? [],
        ...(draft.canonicalUrl ? { canonical_url: draft.canonicalUrl } : {}),
        ...(draft.description ? { description: draft.description } : {}),
      },
    }),
  });
}

export async function listDevtoArticles(apiKey, options = {}) {
  return devtoRequest("/articles/me?per_page=100", apiKey, options);
}
