import {
  type ArticleUpsert,
  upsertArticles,
} from "../db";
import type { CreatorSetting, NotePage, ParsedArticleUrl } from "../shared/types";
import { getArticleSource, parseNoteArticleUrl } from "../shared/url";
import {
  canConfirmLikeState,
  extractCoverImageUrl,
  extractCreatedAt,
  extractLikedState,
  extractTitle,
  findArticleCardRoot,
} from "./metadata";

export function isManagedArticle(
  parsed: ParsedArticleUrl,
  creators: Map<string, CreatorSetting>
): boolean {
  const setting = creators.get(parsed.slug);
  if (!setting) return false;
  if (!setting.enabled) return false;
  if (!setting.autoCollectLinks) return false;
  return true;
}

export async function collectVisibleManagedLinks(
  page: NotePage,
  creators: Map<string, CreatorSetting>
): Promise<number> {
  const source = getArticleSource(page);
  const anchors = [
    ...document.querySelectorAll<HTMLAnchorElement>("a[href]"),
  ];

  const records: ArticleUpsert[] = [];
  const seen = new Set<string>();
  const now = Date.now();

  for (const anchor of anchors) {
    const parsed = parseNoteArticleUrl(anchor.href);
    if (!parsed) continue;
    if (!isManagedArticle(parsed, creators)) continue;

    const key = `${parsed.slug}:${parsed.noteId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const card = findArticleCardRoot(anchor);
    const liked = extractLikedState(card);

    records.push({
      slug: parsed.slug,
      noteId: parsed.noteId,
      title: extractTitle(anchor, card),
      coverImageUrl: extractCoverImageUrl(card),
      createdAt: extractCreatedAt(card),
      liked,
      likeCheckedAt: canConfirmLikeState(card) ? now : undefined,
      firstSeenAt: now,
      lastSeenAt: now,
      sources: [source],
      updatedAt: now,
    });
  }

  if (records.length > 0) {
    await upsertArticles(records);
  }

  return records.length;
}

export function collectUniqueNoteIdsForSlug(slug: string): string[] {
  const ids = new Set<string>();
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>(
    "a[href]"
  )) {
    const parsed = parseNoteArticleUrl(anchor.href);
    if (!parsed) continue;
    if (parsed.slug !== slug) continue;
    ids.add(parsed.noteId);
  }
  return [...ids];
}
