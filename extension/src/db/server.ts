import Dexie, { type Table } from "dexie";
import {
  type ArticleRecord,
  type ArticleSource,
  type CreatorSetting,
  DEFAULT_CREATOR_SETTING,
} from "../shared/types";
import { maxOptionalTimestamp } from "../shared/time";
import type { ArticleStats, ArticleUpsert } from "./protocol";

export type { ArticleUpsert } from "./protocol";

class NoteReadManagerDB extends Dexie {
  creators!: Table<CreatorSetting, string>;
  articles!: Table<ArticleRecord, [string, string]>;

  constructor() {
    super("note-read-manager");

    this.version(1).stores({
      creators: "slug, enabled, updatedAt",
      articles:
        "[slug+noteId], slug, liked, openedAt, readAt, lastSeenAt, createdAt",
    });
  }
}

export const db = new NoteReadManagerDB();

export async function getAllCreatorSettings(): Promise<CreatorSetting[]> {
  return db.creators.toArray();
}

export async function getEnabledCreators(): Promise<CreatorSetting[]> {
  const all = await db.creators.toArray();
  return all.filter((c) => c.enabled);
}

export async function getCreatorSetting(
  slug: string
): Promise<CreatorSetting | undefined> {
  return db.creators.get(slug);
}

export async function enableCreator(slug: string): Promise<CreatorSetting> {
  const now = Date.now();
  const existing = await db.creators.get(slug);

  if (existing) {
    const updated: CreatorSetting = {
      ...existing,
      enabled: true,
      updatedAt: now,
    };
    await db.creators.put(updated);
    return updated;
  }

  const created: CreatorSetting = {
    slug,
    ...DEFAULT_CREATOR_SETTING,
    createdAt: now,
    updatedAt: now,
  };
  await db.creators.put(created);
  return created;
}

export async function disableCreator(slug: string): Promise<void> {
  const existing = await db.creators.get(slug);
  if (!existing) return;
  await db.creators.put({
    ...existing,
    enabled: false,
    updatedAt: Date.now(),
  });
}

export async function deleteCreator(slug: string): Promise<void> {
  await db.creators.delete(slug);
}

export async function updateCreatorSetting(
  slug: string,
  patch: Partial<CreatorSetting>
): Promise<void> {
  const existing = await db.creators.get(slug);
  if (!existing) return;
  await db.creators.put({
    ...existing,
    ...patch,
    slug,
    updatedAt: Date.now(),
  });
}

export async function upsertArticle(partial: ArticleUpsert): Promise<void> {
  const now = Date.now();
  const existing = await db.articles.get([partial.slug, partial.noteId]);

  if (!existing) {
    const record: ArticleRecord = {
      slug: partial.slug,
      noteId: partial.noteId,

      title: partial.title,
      coverImageUrl: partial.coverImageUrl,
      createdAt: partial.createdAt,

      liked: partial.liked,
      likeCheckedAt:
        partial.liked === undefined ? undefined : partial.likeCheckedAt ?? now,

      firstSeenAt: partial.firstSeenAt ?? now,
      lastSeenAt: partial.lastSeenAt ?? now,

      openedAt: partial.openedAt,
      readAt: partial.readAt,

      sources: dedupSources(partial.sources ?? ["other"]),

      updatedAt: now,
    };

    await db.articles.put(record);
    return;
  }

  const merged: ArticleRecord = {
    slug: existing.slug,
    noteId: existing.noteId,

    title: pickValue(partial.title, existing.title),
    coverImageUrl: pickValue(partial.coverImageUrl, existing.coverImageUrl),
    createdAt: pickValue(partial.createdAt, existing.createdAt),

    liked: partial.liked === undefined ? existing.liked : partial.liked,
    likeCheckedAt:
      partial.liked === undefined
        ? existing.likeCheckedAt
        : partial.likeCheckedAt ?? now,

    firstSeenAt: Math.min(
      existing.firstSeenAt,
      partial.firstSeenAt ?? existing.firstSeenAt
    ),
    lastSeenAt: Math.max(existing.lastSeenAt, partial.lastSeenAt ?? now),

    openedAt: maxOptionalTimestamp(existing.openedAt, partial.openedAt),
    readAt: maxOptionalTimestamp(existing.readAt, partial.readAt),

    sources: dedupSources([...existing.sources, ...(partial.sources ?? [])]),

    updatedAt: now,
  };

  await db.articles.put(merged);
}

export async function upsertArticles(records: ArticleUpsert[]): Promise<void> {
  for (const r of records) {
    await upsertArticle(r);
  }
}

export async function updateArticle(
  slug: string,
  noteId: string,
  patch: Partial<ArticleRecord>
): Promise<void> {
  await upsertArticle({ ...patch, slug, noteId });
}

export async function getArticlesBySlug(slug: string): Promise<ArticleRecord[]> {
  return db.articles.where("slug").equals(slug).toArray();
}

export async function getArticleStats(slug: string): Promise<ArticleStats> {
  const articles = await getArticlesBySlug(slug);
  let read = 0;
  let opened = 0;
  let liked = 0;
  let notLiked = 0;
  let unknownLike = 0;

  for (const a of articles) {
    if (a.readAt) read++;
    if (a.openedAt) opened++;
    if (a.liked === true) liked++;
    else if (a.liked === false) notLiked++;
    else unknownLike++;
  }

  return {
    total: articles.length,
    unread: articles.length - read,
    read,
    opened,
    liked,
    notLiked,
    unknownLike,
  };
}

export async function deleteArticlesBySlug(slug: string): Promise<number> {
  return db.articles.where("slug").equals(slug).delete();
}

function dedupSources(sources: ArticleSource[]): ArticleSource[] {
  return [...new Set(sources)];
}

function pickValue<T>(next: T | undefined, prev: T | undefined): T | undefined {
  if (next === undefined || next === null) return prev;
  if (typeof next === "string" && next.length === 0) return prev;
  return next;
}
