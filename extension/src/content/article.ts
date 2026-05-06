import { updateArticle, upsertArticle } from "../db";
import {
  extractCoverImageUrl,
  extractCreatedAt,
  extractLikedState,
  extractTitle,
  getArticleActionRoot,
} from "./metadata";
import { log } from "../shared/log";

export async function markOpened(slug: string, noteId: string) {
  const now = Date.now();

  const titleEl = document.querySelector<HTMLElement>("h1");
  const cover = extractCoverImageUrl(document);
  const createdAt = extractCreatedAt(document);

  await upsertArticle({
    slug,
    noteId,
    title: titleEl
      ? extractTitle(titleEl, document) ?? titleEl.textContent?.trim()
      : undefined,
    coverImageUrl: cover,
    createdAt,
    openedAt: now,
    lastSeenAt: now,
    sources: ["article_page"],
  });
}

export function observeReadCompletion(
  slug: string,
  noteId: string,
  options: { dwellMs: number } = { dwellMs: 1000 }
): () => void {
  let done = false;
  let timer: number | undefined;
  let intersectionObserver: IntersectionObserver | undefined;

  const mark = async () => {
    if (done) return;
    done = true;
    cleanup();

    await updateArticle(slug, noteId, {
      readAt: Date.now(),
    });

    const root = getArticleActionRoot() ?? document;
    const liked = extractLikedState(root);

    if (liked !== undefined) {
      await updateArticle(slug, noteId, {
        liked,
        likeCheckedAt: Date.now(),
      });
    }
  };

  const cleanup = () => {
    if (timer) window.clearTimeout(timer);
    mutationObserver.disconnect();
    intersectionObserver?.disconnect();
  };

  const attach = () => {
    if (done) return;

    const action = document.querySelector<HTMLElement>(".p-article__action");
    if (!action) return;

    intersectionObserver?.disconnect();

    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.some(
          (entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5
        );

        if (timer) window.clearTimeout(timer);

        if (visible) {
          timer = window.setTimeout(() => {
            mark().catch((err) => log.error("read mark failed", err));
          }, options.dwellMs);
        }
      },
      { threshold: [0, 0.5] }
    );

    intersectionObserver.observe(action);
  };

  const mutationObserver = new MutationObserver(attach);
  mutationObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  attach();

  return cleanup;
}

export function observeLikeState(slug: string, noteId: string): () => void {
  let actionObserver: MutationObserver | undefined;
  let attached = false;

  const update = async () => {
    const root = getArticleActionRoot() ?? document;
    const liked = extractLikedState(root);

    if (liked === undefined) return;

    await updateArticle(slug, noteId, {
      liked,
      likeCheckedAt: Date.now(),
    });
  };

  const attach = (): boolean => {
    if (attached) return true;
    const root = getArticleActionRoot();
    if (!root) return false;

    attached = true;
    update().catch((err) => log.error("like update failed", err));

    actionObserver = new MutationObserver(() => {
      update().catch((err) =>
        log.error("like update failed", err)
      );
    });

    actionObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-label", "aria-pressed", "class"],
    });

    root.addEventListener(
      "click",
      () => {
        window.setTimeout(() => {
          update().catch((err) =>
            log.error("like update failed", err)
          );
        }, 500);
      },
      true
    );

    return true;
  };

  if (attach()) {
    return () => actionObserver?.disconnect();
  }

  const waiter = new MutationObserver(() => {
    if (attach()) {
      waiter.disconnect();
    }
  });

  waiter.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  return () => {
    waiter.disconnect();
    actionObserver?.disconnect();
  };
}
