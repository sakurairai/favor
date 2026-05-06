import {
  disableCreator,
  enableCreator,
  getAllCreatorSettings,
  getArticleStats,
  getCreatorSetting,
} from "../db";
import { escapeHtml } from "../shared/escape";
import { parseNotePage } from "../shared/url";
import { installGlobalErrorHandlers, log } from "../shared/log";

type PageInfo =
  | { type: "creator"; slug: string }
  | { type: "article"; slug: string }
  | { type: "note_top" }
  | { type: "non_note" };

installGlobalErrorHandlers("popup");

document.addEventListener("DOMContentLoaded", () => {
  render().catch((err) => {
    log.error("popup render failed", err);
    showError(err);
  });
});

async function render() {
  const app = document.getElementById("app");
  if (!app) return;

  const tab = await getActiveTab();
  const pageInfo = inferPageInfo(tab?.url);

  // 全コンテキストで共通のクイックアクセス HTML を取得
  const pinnedHtml = await renderPinnedSection();

  if (pageInfo.type === "non_note") {
    app.innerHTML = `
      <div class="popup-header">
        <div class="popup-title">note Read Manager</div>
      </div>
      <div class="popup-message">note.com のページで使用できます。</div>
      <div class="popup-actions">
        <button type="button" class="popup-button" id="popup-options">設定を開く</button>
      </div>
      ${pinnedHtml}
    `;
    bindCommon();
    return;
  }

  if (pageInfo.type === "note_top") {
    app.innerHTML = `
      <div class="popup-header">
        <div class="popup-title">note Read Manager</div>
        <div class="popup-message">note トップページです。クリエイターのページを開くと管理対象に追加できます。</div>
      </div>
      <div class="popup-actions">
        <button type="button" class="popup-button" id="popup-options">設定を開く</button>
      </div>
      ${pinnedHtml}
    `;
    bindCommon();
    return;
  }

  const slug = pageInfo.slug;
  const setting = await getCreatorSetting(slug);
  const stats = await getArticleStats(slug);
  const enabled = !!setting?.enabled;

  app.innerHTML = `
    <div class="popup-header">
      <div class="popup-title">note Read Manager</div>
      <div class="popup-slug">@${escapeHtml(slug)}</div>
      <div class="popup-message">${enabled ? "管理対象として登録されています。" : "このクリエイターはまだ管理対象ではありません。"}</div>
    </div>

    <div class="popup-actions">
      ${
        enabled
          ? `<button type="button" class="popup-button popup-button-danger" id="popup-disable">管理対象から外す</button>`
          : `<button type="button" class="popup-button popup-button-primary" id="popup-enable">管理対象にする</button>`
      }
      ${
        enabled
          ? `<button type="button" class="popup-button popup-button-primary" id="popup-open-list">一覧</button>`
          : ""
      }
      <button type="button" class="popup-button" id="popup-options">設定を開く</button>
    </div>

    <div class="popup-section-title">記事の状態</div>

    <dl class="popup-stats">
      <dt>記事数</dt><dd>${stats.total}</dd>
      <dt>未読</dt><dd>${stats.unread}</dd>
      <dt>既読</dt><dd>${stats.read}</dd>
      <dt>開封済み</dt><dd>${stats.opened}</dd>
      <dt>スキ済み</dt><dd>${stats.liked}</dd>
      <dt>未スキ</dt><dd>${stats.notLiked}</dd>
      <dt>未確認</dt><dd>${stats.unknownLike}</dd>
    </dl>

    ${pinnedHtml}
  `;

  document
    .getElementById("popup-enable")
    ?.addEventListener("click", () => {
      handleClick("enable", async () => {
        await enableCreator(slug);
        await render();
      });
    });

  document
    .getElementById("popup-disable")
    ?.addEventListener("click", () => {
      handleClick("disable", async () => {
        await disableCreator(slug);
        await render();
      });
    });

  document
    .getElementById("popup-open-list")
    ?.addEventListener("click", () => {
      handleClick("open-list", async () => {
        const tabId = tab?.id;
        if (typeof tabId !== "number") {
          throw new Error("active tab not found");
        }
        const targetUrl = `https://note.com/${slug}/all`;

        if (tab?.url === targetUrl) {
          // 既に /all にいる場合は遷移せずにオーバーレイだけ出す
          await chrome.tabs.sendMessage(tabId, {
            type: "OPEN_OVERLAY",
            payload: { slug },
          });
        } else {
          await chrome.storage.session.set({
            [`pendingOverlay:${tabId}`]: slug,
          });
          await chrome.tabs.update(tabId, { url: targetUrl });
        }
        window.close();
      });
    });

  bindCommon();
}

async function renderPinnedSection(): Promise<string> {
  try {
    const all = await getAllCreatorSettings();
    const pinned = all
      .filter((c) => c.pinned)
      .sort((a, b) => a.slug.localeCompare(b.slug, "ja"))
      .slice(0, 10);

    if (pinned.length === 0) {
      return "";
    }

    const items = pinned
      .map((c) => {
        const slug = escapeHtml(c.slug);
        return `
          <li>
            <button type="button" class="popup-pinned-item" data-pinned-slug="${slug}" title="@${slug} のページを開く">
              @${slug}
            </button>
          </li>
        `;
      })
      .join("");

    return `
      <div class="popup-section-title">クイックアクセス</div>
      <ul class="popup-pinned">
        ${items}
      </ul>
    `;
  } catch (err) {
    log.warn("renderPinnedSection failed", err);
    return "";
  }
}

function bindCommon() {
  bindOpenOptions();
  bindPinnedItems();
}

function bindPinnedItems() {
  document.querySelectorAll<HTMLButtonElement>(
    "[data-pinned-slug]"
  ).forEach((button) => {
    button.addEventListener("click", () => {
      handleClick("open-pinned", async () => {
        const slug = button.getAttribute("data-pinned-slug");
        if (!slug) return;
        await chrome.tabs.create({
          url: `https://note.com/${slug}`,
        });
        window.close();
      });
    });
  });
}

function handleClick(
  label: string,
  handler: () => Promise<void>
) {
  handler().catch((err) => {
    log.error(`popup action '${label}' failed`, err);
    showError(err);
  });
}

function bindOpenOptions() {
  document.getElementById("popup-options")?.addEventListener("click", () => {
    log.info("opening options page");
    try {
      const result = chrome.runtime.openOptionsPage();
      // openOptionsPage returns Promise in MV3
      if (result && typeof result.then === "function") {
        result.catch((err: unknown) => {
          log.error("openOptionsPage failed", err);
          fallbackOpenOptions();
        });
      }
    } catch (err) {
      log.error("openOptionsPage threw", err);
      fallbackOpenOptions();
    }
  });
}

function fallbackOpenOptions() {
  const url = chrome.runtime.getURL("options.html");
  log.info("fallback opening", url);
  chrome.tabs
    .create({ url })
    .catch((err) => log.error("fallback options open failed", err));
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  return tabs[0];
}

// note.com のシステム系セグメント (ユーザー slug でないもの)
const NOTE_RESERVED_SEGMENTS = new Set([
  "search",
  "settings",
  "notifications",
  "help",
  "info",
  "about",
  "terms",
  "policy",
  "company",
  "privacy",
  "magazine",
  "magazines",
  "hashtag",
  "topic",
  "topics",
  "events",
  "membership",
  "memberships",
  "premium",
  "login",
  "signup",
  "logout",
  "auth",
  "follow",
  "followers",
  "following",
  "creator",
  "creators",
  "users",
  "user",
  "tags",
  "tag",
  "n",
  "all",
  "likes",
]);

function inferPageInfo(rawUrl: string | undefined): PageInfo {
  if (!rawUrl) return { type: "non_note" };

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { type: "non_note" };
  }

  if (url.hostname !== "note.com") return { type: "non_note" };

  const page = parseNotePage(rawUrl);

  switch (page.type) {
    case "creator_all":
    case "creator_likes":
      return { type: "creator", slug: page.slug };
    case "article_page":
      return { type: "article", slug: page.slug };
    case "note_top":
      return { type: "note_top" };
    default: {
      // /{slug} や /{slug}/something の slug を抽出するが、note の予約セグメントは除外
      if (page.slug && !NOTE_RESERVED_SEGMENTS.has(page.slug.toLowerCase())) {
        return { type: "creator", slug: page.slug };
      }
      return { type: "note_top" };
    }
  }
}

function showError(err: unknown) {
  const app = document.getElementById("app");
  if (!app) return;
  const message = err instanceof Error ? err.message : String(err);
  const banner = document.createElement("div");
  banner.className = "popup-error";
  banner.textContent = `エラー: ${message}`;
  app.prepend(banner);
}
