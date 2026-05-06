import type { ArticleRecord, CreatorSetting } from "../shared/types";

export type ArticleUpsert = Partial<ArticleRecord> & {
  slug: string;
  noteId: string;
};

export type ArticleStats = {
  total: number;
  unread: number;
  read: number;
  liked: number;
  notLiked: number;
  unknownLike: number;
  opened: number;
};

export type DBOp =
  | { op: "getAllCreatorSettings" }
  | { op: "getEnabledCreators" }
  | { op: "getCreatorSetting"; slug: string }
  | { op: "enableCreator"; slug: string }
  | { op: "disableCreator"; slug: string }
  | { op: "deleteCreator"; slug: string }
  | { op: "updateCreatorSetting"; slug: string; patch: Partial<CreatorSetting> }
  | { op: "upsertArticle"; partial: ArticleUpsert }
  | { op: "upsertArticles"; records: ArticleUpsert[] }
  | {
      op: "updateArticle";
      slug: string;
      noteId: string;
      patch: Partial<ArticleRecord>;
    }
  | { op: "getArticlesBySlug"; slug: string }
  | { op: "getArticleStats"; slug: string }
  | { op: "deleteArticlesBySlug"; slug: string };

export type DBMessage = { type: "DB_OP" } & DBOp;

export type DBResponse<T = unknown> = { result: T } | { error: string };
