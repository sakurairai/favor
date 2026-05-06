import {
  type ArticleRecord,
  type CreatorSetting,
  DEFAULT_GLOBAL_SETTINGS,
  type GlobalSettings,
} from "../shared/types";
import type {
  ArticleStats,
  ArticleUpsert,
  DBOp,
  DBResponse,
} from "./protocol";

export type { ArticleStats, ArticleUpsert };

async function call<T>(req: DBOp): Promise<T> {
  const response = (await chrome.runtime.sendMessage({
    type: "DB_OP",
    ...req,
  })) as DBResponse<T> | undefined;

  if (!response) {
    throw new Error("DB request returned no response");
  }

  if ("error" in response) {
    throw new Error(response.error);
  }

  return response.result;
}

export async function getAllCreatorSettings(): Promise<CreatorSetting[]> {
  return call<CreatorSetting[]>({ op: "getAllCreatorSettings" });
}

export async function getEnabledCreatorMap(): Promise<
  Map<string, CreatorSetting>
> {
  const arr = await call<CreatorSetting[]>({ op: "getEnabledCreators" });
  const map = new Map<string, CreatorSetting>();
  for (const c of arr ?? []) map.set(c.slug, c);
  return map;
}

export async function getCreatorSetting(
  slug: string
): Promise<CreatorSetting | undefined> {
  return call<CreatorSetting | undefined>({ op: "getCreatorSetting", slug });
}

export async function enableCreator(slug: string): Promise<CreatorSetting> {
  return call<CreatorSetting>({ op: "enableCreator", slug });
}

export async function disableCreator(slug: string): Promise<void> {
  await call<void>({ op: "disableCreator", slug });
}

export async function deleteCreator(slug: string): Promise<void> {
  await call<void>({ op: "deleteCreator", slug });
}

export async function updateCreatorSetting(
  slug: string,
  patch: Partial<CreatorSetting>
): Promise<void> {
  await call<void>({ op: "updateCreatorSetting", slug, patch });
}

export async function upsertArticle(partial: ArticleUpsert): Promise<void> {
  await call<void>({ op: "upsertArticle", partial });
}

export async function upsertArticles(records: ArticleUpsert[]): Promise<void> {
  if (records.length === 0) return;
  await call<void>({ op: "upsertArticles", records });
}

export async function updateArticle(
  slug: string,
  noteId: string,
  patch: Partial<ArticleRecord>
): Promise<void> {
  await call<void>({ op: "updateArticle", slug, noteId, patch });
}

export async function getArticlesBySlug(
  slug: string
): Promise<ArticleRecord[]> {
  return call<ArticleRecord[]>({ op: "getArticlesBySlug", slug });
}

export async function getArticleStats(slug: string): Promise<ArticleStats> {
  return call<ArticleStats>({ op: "getArticleStats", slug });
}

export async function deleteArticlesBySlug(slug: string): Promise<number> {
  return call<number>({ op: "deleteArticlesBySlug", slug });
}

export async function getGlobalSettings(): Promise<GlobalSettings> {
  const stored = await chrome.storage.local.get("globalSettings");
  const value = stored["globalSettings"] as GlobalSettings | undefined;
  return { ...DEFAULT_GLOBAL_SETTINGS, ...(value ?? {}) };
}

export async function setGlobalSettings(
  patch: Partial<GlobalSettings>
): Promise<GlobalSettings> {
  const current = await getGlobalSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ globalSettings: next });
  return next;
}
