import type { ArticleSource, NotePage, ParsedArticleUrl } from "./types";

export function parseNotePage(url: string = location.href): NotePage {
  let u: URL;

  try {
    u = new URL(url);
  } catch {
    return { type: "other" };
  }

  if (u.hostname !== "note.com") {
    return { type: "other" };
  }

  const parts = u.pathname.split("/").filter(Boolean);

  if (parts.length === 0) {
    return { type: "note_top" };
  }

  if (parts.length >= 2 && parts[1] === "all") {
    return { type: "creator_all", slug: parts[0] };
  }

  if (parts.length >= 2 && parts[1] === "likes") {
    return { type: "creator_likes", slug: parts[0] };
  }

  if (parts.length >= 3 && parts[1] === "n") {
    return { type: "article_page", slug: parts[0], noteId: parts[2] };
  }

  return { type: "other", slug: parts[0] };
}

export function parseNoteArticleUrl(rawUrl: string): ParsedArticleUrl | null {
  try {
    const url = new URL(rawUrl, location.href);

    if (url.hostname !== "note.com") {
      return null;
    }

    const parts = url.pathname.split("/").filter(Boolean);

    if (parts.length < 3) return null;
    if (parts[1] !== "n") return null;

    const slug = parts[0];
    const noteId = parts[2];

    if (!slug || !noteId) return null;

    return {
      slug,
      noteId,
      url: `https://note.com/${slug}/n/${noteId}`,
    };
  } catch {
    return null;
  }
}

export function getArticleSource(page: NotePage): ArticleSource {
  switch (page.type) {
    case "creator_all":
      return "creator_all";
    case "creator_likes":
      return "creator_likes";
    case "note_top":
      return "note_top";
    case "article_page":
      return "article_page";
    default:
      return "other";
  }
}
