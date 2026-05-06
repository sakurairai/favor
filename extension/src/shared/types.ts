export type ArticleSource =
  | "creator_all"
  | "creator_likes"
  | "note_top"
  | "article_page"
  | "other";

export type ArticleRecord = {
  slug: string;
  noteId: string;

  title?: string;
  coverImageUrl?: string;
  createdAt?: string;

  liked?: boolean;
  likeCheckedAt?: number;

  firstSeenAt: number;
  lastSeenAt: number;

  openedAt?: number;
  readAt?: number;

  sources: ArticleSource[];

  updatedAt: number;
};

export type AutoLoadConfig = {
  maxClicks: number;
  baseSleepMs: number;
  jitterMs: number;
  stopIfNoNewArticles: boolean;
};

export type CreatorSetting = {
  slug: string;
  enabled: boolean;
  autoCollectLinks: boolean;
  showAutoLoadPanel: boolean;
  showLikesOverlay: boolean;
  focusMode: boolean;
  pinned: boolean;
  autoLoad: AutoLoadConfig;
  createdAt: number;
  updatedAt: number;
};

export const DEFAULT_CREATOR_SETTING: Omit<
  CreatorSetting,
  "slug" | "createdAt" | "updatedAt"
> = {
  enabled: true,
  autoCollectLinks: true,
  showAutoLoadPanel: true,
  showLikesOverlay: true,
  focusMode: true,
  pinned: false,
  autoLoad: {
    maxClicks: 30,
    baseSleepMs: 1200,
    jitterMs: 400,
    stopIfNoNewArticles: true,
  },
};

export type GlobalSettings = {
  version: number;
  enabled: boolean;
  debug: boolean;
};

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  version: 1,
  enabled: true,
  debug: false,
};

export type FocusTabState = {
  enabled: boolean;
  slug: string;
  noteId: string;
  createdAt: number;
};

export type NotePage =
  | { type: "creator_all"; slug: string }
  | { type: "creator_likes"; slug: string }
  | { type: "article_page"; slug: string; noteId: string }
  | { type: "note_top" }
  | { type: "other"; slug?: string };

export type ParsedArticleUrl = {
  slug: string;
  noteId: string;
  url: string;
};
