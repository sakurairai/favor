import type {
  ExtensionMessage,
  GetFocusModeResponse,
} from "../shared/messages";
import type { FocusTabState } from "../shared/types";
import { handleDbMessage } from "../db/handler";
import type { DBMessage } from "../db/protocol";
import { installGlobalErrorHandlers, log } from "../shared/log";

installGlobalErrorHandlers("background");

const focusKey = (tabId: number) => `focusTab:${tabId}`;

// content script の挙動に影響する CreatorSetting フィールド
const CONTENT_RELEVANT_FIELDS = new Set([
  "enabled",
  "autoCollectLinks",
  "showAutoLoadPanel",
]);

function shouldBroadcastCreatorsUpdated(message: DBMessage): boolean {
  switch (message.op) {
    case "enableCreator":
    case "disableCreator":
    case "deleteCreator":
      return true;
    case "updateCreatorSetting": {
      // patch 内に content script に影響するフィールドが含まれる時のみ broadcast
      const patch = message.patch as Record<string, unknown>;
      if (!patch) return false;
      return Object.keys(patch).some((k) => CONTENT_RELEVANT_FIELDS.has(k));
    }
    default:
      return false;
  }
}

async function broadcastCreatorsUpdated() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://note.com/*" });
    log.info("broadcasting CREATORS_UPDATED to", tabs.length, "tabs");
    for (const tab of tabs) {
      if (typeof tab.id !== "number") continue;
      // 受信側が居ない場合 "Receiving end does not exist" が出るが正常系
      chrome.tabs
        .sendMessage(tab.id, { type: "CREATORS_UPDATED" })
        .catch(() => {});
    }
  } catch (err) {
    log.error("broadcastCreatorsUpdated failed", err);
  }
}

type IncomingMessage = ExtensionMessage | DBMessage;

chrome.runtime.onMessage.addListener(
  (
    rawMessage: unknown,
    sender,
    sendResponse: (response?: unknown) => void
  ) => {
    const message = rawMessage as IncomingMessage | undefined;
    if (!message || typeof message !== "object") return false;

    if (message.type === "DB_OP") {
      const op = message.op;
      handleDbMessage(message)
        .then((result) => {
          sendResponse({ result });
          if (shouldBroadcastCreatorsUpdated(message)) {
            broadcastCreatorsUpdated();
          }
        })
        .catch((err) => {
          log.error(`DB op '${op}' failed`, err);
          sendResponse({ error: String(err?.message ?? err ?? "DB error") });
        });
      return true;
    }

    if (message.type === "OPEN_FOCUS_ARTICLE") {
      handleOpenFocusArticle(message.payload).catch((err) => {
        log.error("OPEN_FOCUS_ARTICLE failed", err);
      });
      return false;
    }

    if (message.type === "OPEN_URL") {
      chrome.tabs.create({ url: message.payload.url }).catch((err) => {
        log.error("OPEN_URL failed", err);
      });
      return false;
    }

    if (message.type === "GET_FOCUS_MODE") {
      const tabId = sender.tab?.id;
      if (!tabId) {
        sendResponse({ enabled: false } satisfies GetFocusModeResponse);
        return false;
      }

      chrome.storage.session
        .get(focusKey(tabId))
        .then((result) => {
          const state = result[focusKey(tabId)] as FocusTabState | undefined;
          const response: GetFocusModeResponse = {
            enabled: Boolean(state?.enabled),
            slug: state?.slug,
            noteId: state?.noteId,
          };
          sendResponse(response);
        })
        .catch(() => {
          sendResponse({ enabled: false } satisfies GetFocusModeResponse);
        });

      return true;
    }

    return false;
  }
);

async function handleOpenFocusArticle(payload: {
  url: string;
  slug: string;
  noteId: string;
}) {
  const tab = await chrome.tabs.create({ url: payload.url });
  if (!tab.id) return;

  const state: FocusTabState = {
    enabled: true,
    slug: payload.slug,
    noteId: payload.noteId,
    createdAt: Date.now(),
  };

  await chrome.storage.session.set({ [focusKey(tab.id)]: state });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(focusKey(tabId)).catch(() => {});
  chrome.storage.session.remove(pendingOverlayKey(tabId)).catch(() => {});
});

const pendingOverlayKey = (tabId: number) => `pendingOverlay:${tabId}`;

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  // note.com 以外は session 読みもスキップ
  if (!tab.url || !tab.url.startsWith("https://note.com/")) return;

  const key = pendingOverlayKey(tabId);
  chrome.storage.session
    .get(key)
    .then((result) => {
      const slug = result[key] as string | undefined;
      if (!slug) return;
      chrome.storage.session.remove(key).catch(() => {});
      log.info("opening pending overlay for tab", tabId, slug);
      chrome.tabs
        .sendMessage(tabId, {
          type: "OPEN_OVERLAY",
          payload: { slug },
        })
        .catch((err) =>
          log.warn("pending OPEN_OVERLAY send failed", err)
        );
    })
    .catch((err) => log.warn("pendingOverlay read failed", err));
});
