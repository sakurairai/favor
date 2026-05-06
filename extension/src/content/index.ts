import { getEnabledCreatorMap, getGlobalSettings } from "../db";
import type { CreatorSetting, NotePage } from "../shared/types";
import { parseNotePage } from "../shared/url";
import { collectVisibleManagedLinks } from "./collect";
import { abortAutoLoad, mountAutoLoadPanelWhenReady } from "./autoload";
import {
  markOpened,
  observeLikeState,
  observeReadCompletion,
} from "./article";
import {
  getFocusModeFromBackground,
  hideRecommendedAsideWhenAppears,
} from "./focus";
import { mountLikesOverlay, unmountOverlay } from "./overlay";
import { observeUrlChange } from "./spa";
import { installGlobalErrorHandlers, log } from "../shared/log";

type Disposable = () => void;

const state: {
  pageKey: string;
  // ページ単位の disposer (URL 変化時に解放する)
  pageDisposers: Disposable[];
  // content script の生存期間中ずっと持続する disposer
  globalDisposers: Disposable[];
  collectionTimer?: number;
  collectionObserver?: MutationObserver;
} = {
  pageKey: "",
  pageDisposers: [],
  globalDisposers: [],
};

installGlobalErrorHandlers("content");

// runForCurrentPage を直列化するキュー。bootstrap, SPA 観察, CREATORS_UPDATED 受信
// が並行発火してもレースを起こさないようにする。
let runQueue: Promise<void> = Promise.resolve();

function queueRun(reason: string): Promise<void> {
  runQueue = runQueue
    .then(() => {
      log.info("running setup:", reason);
      return runForCurrentPage();
    })
    .catch((err) => log.error(`queued run (${reason}) failed`, err));
  return runQueue;
}

// メッセージリスナーは top-level に置く。bootstrap 失敗時にも応答できるよう独立。
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "CREATORS_UPDATED") {
    log.info("CREATORS_UPDATED received");
    state.pageKey = "";
    queueRun("creators-updated");
    return false;
  }

  if (msg.type === "OPEN_OVERLAY") {
    const slug = (msg as { payload?: { slug?: string } }).payload?.slug;
    log.info("OPEN_OVERLAY received for", slug);
    if (slug) {
      try {
        mountLikesOverlay(slug);
        sendResponse({ ok: true });
      } catch (err) {
        log.error("mountLikesOverlay failed", err);
        sendResponse({ ok: false, error: String(err) });
      }
    } else {
      sendResponse({ ok: false, error: "missing slug" });
    }
    return false;
  }

  if (msg.type === "CLOSE_OVERLAY") {
    unmountOverlay();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

bootstrap().catch((err) => log.error("bootstrap failed", err));

async function bootstrap() {
  const settings = await getGlobalSettings();
  if (!settings.enabled) {
    log.info("content disabled by global settings");
    return;
  }

  log.info("content bootstrap on", location.href);

  const cleanupSpa = observeUrlChange(() => {
    queueRun("spa-navigation");
  });

  state.globalDisposers.push(cleanupSpa);

  await queueRun("bootstrap");
}

function pageKeyOf(page: NotePage): string {
  switch (page.type) {
    case "article_page":
      return `${page.type}:${page.slug}/${page.noteId}`;
    case "creator_all":
    case "creator_likes":
      return `${page.type}:${page.slug}`;
    case "note_top":
      return "note_top";
    default:
      return `other:${page.slug ?? ""}`;
  }
}

function disposePageState() {
  // 走行中の autoLoad があれば停止する (URL 離脱時に意図せぬクリック継続を防ぐ)
  abortAutoLoad();

  for (const fn of state.pageDisposers) {
    try {
      fn();
    } catch (err) {
      log.warn("disposer threw", err);
    }
  }
  state.pageDisposers = [];

  if (state.collectionObserver) {
    state.collectionObserver.disconnect();
    state.collectionObserver = undefined;
  }
  if (state.collectionTimer) {
    window.clearTimeout(state.collectionTimer);
    state.collectionTimer = undefined;
  }

  document.getElementById("note-rm-autoload-panel")?.remove();
  // overlay は明示クローズのみ。ページ遷移では維持しない設計のため一旦剥がす。
  unmountOverlay();
}

async function runForCurrentPage() {
  const page = parseNotePage(location.href);
  const key = pageKeyOf(page);

  if (state.pageKey === key) {
    await scanLinksOnce(page);
    return;
  }

  disposePageState();
  state.pageKey = key;

  const creators = await getEnabledCreatorMap();
  log.info(
    "page",
    page.type,
    "slug" in page ? page.slug : "",
    "enabled creators:",
    Array.from(creators.keys())
  );

  await scanLinksOnce(page);
  setupLinkCollectionObserver(page);

  if (page.type === "creator_all") {
    await setupCreatorAllPage(page.slug, creators);
  } else if (page.type === "article_page") {
    await setupArticlePage(page.slug, page.noteId);
  }
}

async function scanLinksOnce(page: NotePage) {
  const creators = await getEnabledCreatorMap();
  await collectVisibleManagedLinks(page, creators);
}

function setupLinkCollectionObserver(page: NotePage) {
  const schedule = () => {
    if (state.collectionTimer) window.clearTimeout(state.collectionTimer);
    state.collectionTimer = window.setTimeout(async () => {
      try {
        const creators = await getEnabledCreatorMap();
        await collectVisibleManagedLinks(page, creators);
      } catch (err) {
        log.warn("link collection failed", err);
      }
    }, 400);
  };

  state.collectionObserver = new MutationObserver(schedule);
  state.collectionObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

async function setupCreatorAllPage(
  slug: string,
  creators: Map<string, CreatorSetting>
) {
  const setting = creators.get(slug);
  if (!setting) {
    log.warn(`creator_all: slug "${slug}" not in enabled creator map`);
    return;
  }
  if (!setting.showAutoLoadPanel) {
    log.info("creator_all: showAutoLoadPanel is false");
    return;
  }

  log.info("creator_all: mounting autoload panel for", slug);
  const cleanup = mountAutoLoadPanelWhenReady(slug, setting);

  state.pageDisposers.push(cleanup);
}

async function setupArticlePage(slug: string, noteId: string) {
  try {
    await markOpened(slug, noteId);
  } catch (err) {
    log.warn("markOpened failed", err);
  }

  const cleanupRead = observeReadCompletion(slug, noteId);
  const cleanupLike = observeLikeState(slug, noteId);

  state.pageDisposers.push(cleanupRead, cleanupLike);

  try {
    const focus = await getFocusModeFromBackground();
    if (focus.enabled) {
      const cleanup = hideRecommendedAsideWhenAppears();
      state.pageDisposers.push(cleanup);
    }
  } catch (err) {
    log.warn("focus mode setup failed", err);
  }
}

