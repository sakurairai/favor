import {
  getArticlesBySlug,
  updateArticle,
} from "../db";
import type { ArticleRecord } from "../shared/types";
import { escapeHtml } from "../shared/escape";
import { formatDate } from "../shared/time";
import { log } from "../shared/log";

const OVERLAY_ID = "note-rm-overlay";

type ReadFilter = "all" | "unread" | "read" | "opened" | "unopened";
type LikeFilter = "all" | "liked" | "not_liked" | "unknown";
type SortKey =
  | "createdAtDesc"
  | "createdAtAsc"
  | "lastSeenAtDesc"
  | "readAtDesc"
  | "titleAsc";

type OverlayState = {
  readFilter: ReadFilter;
  likeFilter: LikeFilter;
  sort: SortKey;
  search: string;
};

export function isOverlayMounted(): boolean {
  return document.getElementById(OVERLAY_ID) !== null;
}

export function unmountOverlay() {
  document.getElementById(OVERLAY_ID)?.remove();
}

export function mountLikesOverlay(slug: string) {
  if (isOverlayMounted()) return;

  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.className = "note-rm-overlay";

  overlay.innerHTML = `
    <div class="note-rm-overlay-inner">
      <div class="note-rm-overlay-header">
        <div>
          <div class="note-rm-overlay-title">note Read Manager</div>
          <div class="note-rm-overlay-subtitle">@${escapeHtml(slug)} の記事一覧</div>
        </div>
        <button type="button" id="note-rm-overlay-close" class="note-rm-button-secondary">閉じる</button>
      </div>

      <div class="note-rm-toolbar">
        <select id="note-rm-read-filter">
          <option value="all">既読: 全部</option>
          <option value="unread">未読</option>
          <option value="read">既読</option>
          <option value="opened">開封済み</option>
          <option value="unopened">未開封</option>
        </select>

        <select id="note-rm-like-filter">
          <option value="all">スキ: 全部</option>
          <option value="liked">スキ済み</option>
          <option value="not_liked">未スキ</option>
          <option value="unknown">未確認</option>
        </select>

        <select id="note-rm-sort">
          <option value="createdAtDesc">公開日 新しい順</option>
          <option value="createdAtAsc">公開日 古い順</option>
          <option value="lastSeenAtDesc">検出 新しい順</option>
          <option value="readAtDesc">読了 新しい順</option>
          <option value="titleAsc">タイトル順</option>
        </select>

        <input id="note-rm-search" type="search" placeholder="タイトル検索" />

        <button type="button" id="note-rm-refresh" class="note-rm-button-secondary">再読込</button>
      </div>

      <div id="note-rm-stats" class="note-rm-stats"></div>
      <div id="note-rm-list" class="note-rm-list"></div>
    </div>
  `;

  document.body.appendChild(overlay);

  const state: OverlayState = {
    readFilter: "all",
    likeFilter: "all",
    sort: "createdAtDesc",
    search: "",
  };

  overlay
    .querySelector("#note-rm-overlay-close")
    ?.addEventListener("click", () => unmountOverlay());

  const readFilter = overlay.querySelector<HTMLSelectElement>(
    "#note-rm-read-filter"
  )!;
  const likeFilter = overlay.querySelector<HTMLSelectElement>(
    "#note-rm-like-filter"
  )!;
  const sortSelect = overlay.querySelector<HTMLSelectElement>(
    "#note-rm-sort"
  )!;
  const search = overlay.querySelector<HTMLInputElement>(
    "#note-rm-search"
  )!;
  const refresh = overlay.querySelector<HTMLButtonElement>(
    "#note-rm-refresh"
  )!;

  readFilter.addEventListener("change", () => {
    state.readFilter = readFilter.value as ReadFilter;
    refreshList(slug, overlay, state).catch((err) =>
      log.error("overlay refresh failed", err)
    );
  });

  likeFilter.addEventListener("change", () => {
    state.likeFilter = likeFilter.value as LikeFilter;
    refreshList(slug, overlay, state).catch((err) =>
      log.error("overlay refresh failed", err)
    );
  });

  sortSelect.addEventListener("change", () => {
    state.sort = sortSelect.value as SortKey;
    refreshList(slug, overlay, state).catch((err) =>
      log.error("overlay refresh failed", err)
    );
  });

  search.addEventListener("input", () => {
    state.search = search.value;
    refreshList(slug, overlay, state).catch((err) =>
      log.error("overlay refresh failed", err)
    );
  });

  refresh.addEventListener("click", () => {
    refreshList(slug, overlay, state).catch((err) =>
      log.error("overlay refresh failed", err)
    );
  });

  overlay.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const focusUrl = target.getAttribute("data-open-focus");
    if (focusUrl) {
      const meta = parseDataKey(target.getAttribute("data-key"));
      if (!meta) return;
      chrome.runtime
        .sendMessage({
          type: "OPEN_FOCUS_ARTICLE",
          payload: { url: focusUrl, slug: meta.slug, noteId: meta.noteId },
        })
        .catch((err) => log.error("OPEN_FOCUS_ARTICLE send failed", err));
      return;
    }

    const normalUrl = target.getAttribute("data-open-normal");
    if (normalUrl) {
      chrome.runtime
        .sendMessage({ type: "OPEN_URL", payload: { url: normalUrl } })
        .catch((err) => log.error("OPEN_URL send failed", err));
      return;
    }

    const markRead = target.getAttribute("data-mark-read");
    if (markRead) {
      const meta = parseDataKey(markRead);
      if (!meta) return;
      await updateArticle(meta.slug, meta.noteId, { readAt: Date.now() });
      await refreshList(slug, overlay, state);
      return;
    }

    const markUnread = target.getAttribute("data-mark-unread");
    if (markUnread) {
      const meta = parseDataKey(markUnread);
      if (!meta) return;
      const articles = await getArticlesBySlug(meta.slug);
      const found = articles.find((a) => a.noteId === meta.noteId);
      if (!found) return;
      await updateArticle(meta.slug, meta.noteId, {
        readAt: undefined,
        openedAt: undefined,
      });
      await refreshList(slug, overlay, state);
      return;
    }
  });

  refreshList(slug, overlay, state).catch((err) =>
    log.error("overlay initial refresh failed", err)
  );
}

async function refreshList(
  slug: string,
  overlay: HTMLElement,
  state: OverlayState
) {
  const articles = await getArticlesBySlug(slug);
  const filtered = applyFilter(articles, state);
  const sorted = applySort(filtered, state.sort);

  const list = overlay.querySelector<HTMLElement>("#note-rm-list");
  if (list) {
    list.innerHTML = sorted.map(renderArticleCard).join("");
    if (sorted.length === 0) {
      list.innerHTML = `<div class="note-rm-empty">該当する記事がありません。</div>`;
    }
  }

  const stats = overlay.querySelector<HTMLElement>("#note-rm-stats");
  if (stats) {
    const total = articles.length;
    const read = articles.filter((a) => a.readAt).length;
    const liked = articles.filter((a) => a.liked === true).length;
    const unknown = articles.filter((a) => a.liked === undefined).length;
    stats.textContent = `表示: ${sorted.length} / 全${total}件 — 既読 ${read}, スキ済み ${liked}, スキ未確認 ${unknown}`;
  }
}

function applyFilter(
  articles: ArticleRecord[],
  state: OverlayState
): ArticleRecord[] {
  return articles.filter((a) => {
    if (state.readFilter === "unread" && a.readAt) return false;
    if (state.readFilter === "read" && !a.readAt) return false;
    if (state.readFilter === "opened" && !a.openedAt) return false;
    if (state.readFilter === "unopened" && a.openedAt) return false;

    if (state.likeFilter === "liked" && a.liked !== true) return false;
    if (state.likeFilter === "not_liked" && a.liked !== false) return false;
    if (state.likeFilter === "unknown" && a.liked !== undefined) return false;

    if (state.search) {
      const q = state.search.toLowerCase();
      const title = (a.title ?? "").toLowerCase();
      if (!title.includes(q)) return false;
    }

    return true;
  });
}

function applySort(
  articles: ArticleRecord[],
  sort: SortKey
): ArticleRecord[] {
  const arr = [...articles];

  switch (sort) {
    case "createdAtDesc":
      arr.sort((a, b) => createdAtMs(b) - createdAtMs(a));
      break;
    case "createdAtAsc":
      arr.sort((a, b) => createdAtMs(a) - createdAtMs(b));
      break;
    case "lastSeenAtDesc":
      arr.sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));
      break;
    case "readAtDesc":
      arr.sort((a, b) => (b.readAt ?? 0) - (a.readAt ?? 0));
      break;
    case "titleAsc":
      arr.sort((a, b) =>
        (a.title ?? a.noteId).localeCompare(b.title ?? b.noteId, "ja")
      );
      break;
  }

  return arr;
}

function createdAtMs(a: ArticleRecord): number {
  if (!a.createdAt) return 0;
  const t = new Date(a.createdAt).getTime();
  return Number.isFinite(t) ? t : 0;
}

function renderArticleCard(article: ArticleRecord): string {
  const url = `https://note.com/${article.slug}/n/${article.noteId}`;
  const title = escapeHtml(article.title || article.noteId);
  const cover = article.coverImageUrl
    ? escapeHtml(article.coverImageUrl)
    : "";
  const createdAt = article.createdAt ? formatDate(article.createdAt) : "";
  const readLabel = article.readAt
    ? "既読"
    : article.openedAt
      ? "開封済み"
      : "未読";
  const likeLabel =
    article.liked === true
      ? "スキ済み"
      : article.liked === false
        ? "未スキ"
        : "未確認";
  const key = `${article.slug}:${article.noteId}`;

  return `
    <article class="note-rm-article-card">
      <div class="note-rm-cover">
        ${cover ? `<img src="${cover}" alt="" loading="lazy">` : ""}
      </div>

      <div class="note-rm-card-body">
        <a class="note-rm-card-title" href="${escapeHtml(url)}" target="_blank" rel="noopener">${title}</a>

        <div class="note-rm-card-meta">
          ${createdAt ? `<span>${escapeHtml(createdAt)}</span>` : ""}
          <span class="note-rm-tag note-rm-tag-${article.readAt ? "read" : article.openedAt ? "opened" : "unread"}">${escapeHtml(readLabel)}</span>
          <span class="note-rm-tag note-rm-tag-${article.liked === true ? "liked" : article.liked === false ? "notliked" : "unknown"}">${escapeHtml(likeLabel)}</span>
        </div>

        <div class="note-rm-card-actions">
          <button type="button" class="note-rm-button-primary" data-open-focus="${escapeHtml(url)}" data-key="${escapeHtml(key)}">集中表示で開く</button>
          <button type="button" class="note-rm-button-secondary" data-open-normal="${escapeHtml(url)}">通常で開く</button>
          <button type="button" class="note-rm-button-secondary" data-mark-read="${escapeHtml(key)}">既読にする</button>
          <button type="button" class="note-rm-button-secondary" data-mark-unread="${escapeHtml(key)}">未読に戻す</button>
        </div>
      </div>
    </article>
  `;
}

function parseDataKey(
  raw: string | null
): { slug: string; noteId: string } | null {
  if (!raw) return null;
  const idx = raw.indexOf(":");
  if (idx <= 0) return null;
  const slug = raw.slice(0, idx);
  const noteId = raw.slice(idx + 1);
  if (!slug || !noteId) return null;
  return { slug, noteId };
}
