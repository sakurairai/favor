import { getEnabledCreatorMap, updateCreatorSetting } from "../db";
import type { CreatorSetting } from "../shared/types";
import { randomSleepMs, sleep } from "../shared/time";
import { parseNotePage } from "../shared/url";
import { collectUniqueNoteIdsForSlug, collectVisibleManagedLinks } from "./collect";
import { escapeHtml } from "../shared/escape";
import { log } from "../shared/log";

const PANEL_ID = "note-rm-autoload-panel";

function hasMoreText(el: Element): boolean {
  const t = (el.textContent ?? "").trim();
  return t.includes("もっとみる") || t.includes("もっと見る");
}

export function findMoreButton(): HTMLButtonElement | null {
  return (
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        'button[data-name="Button"]'
      ),
    ].find(hasMoreText) ?? null
  );
}

export function findMoreButtonFallback(): HTMLElement | null {
  const text = [
    ...document.querySelectorAll<HTMLElement>(
      "button, a, [role='button']"
    ),
  ].find(hasMoreText);
  return text ?? null;
}

export function findMoreButtonAny(): HTMLElement | null {
  return findMoreButton() ?? findMoreButtonFallback();
}

// 末尾までスクロール (新規記事読み込み後の追従用)
function scrollToBottom(): number {
  const target = document.documentElement.scrollHeight;
  document.documentElement.scrollTop = target;
  document.body.scrollTop = target;
  return target;
}


type AutoLoadParams = {
  slug: string;
  maxClicks: number;
  baseSleepMs: number;
  jitterMs: number;
  stopIfNoNewArticles: boolean;
  onProgress?: (message: string) => void;
};

let autoLoadAbort = false;

export function abortAutoLoad() {
  autoLoadAbort = true;
}

// 1 回の "iteration" 内で、新規記事が確認できるまで複数回トリガを試みる。
// 戻り値: 新規記事が増えたら true。
// 「もっとみる」が disabled でないか。可視性 (offsetParent) は厳密チェックしない —
// 一時的に offscreen / display:none に近い状態でも click 自体は届くため。
function findActiveMoreButton(): HTMLElement | null {
  const button = findMoreButtonAny();
  if (!button) return null;
  if (button instanceof HTMLButtonElement && button.disabled) return null;
  if (button.getAttribute("aria-disabled") === "true") return null;
  return button;
}

// React-rendered ボタンに確実にクリックを届けるため複数方法を併用。
// 各 event は pointerType / button / clientX,Y などを埋めて「現実的な」ものに。
function clickButton(button: HTMLElement) {
  // フォーカスを当てる (一部実装は active 状態を要求する)
  try {
    button.focus();
  } catch {
    /* noop */
  }

  const rect = button.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  const baseOpts = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    button: 0,
    buttons: 1,
    clientX: cx,
    clientY: cy,
    screenX: cx,
    screenY: cy,
  };

  const pointerOpts = {
    ...baseOpts,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  };

  try {
    button.dispatchEvent(new PointerEvent("pointerdown", pointerOpts));
    button.dispatchEvent(new MouseEvent("mousedown", baseOpts));
    button.dispatchEvent(
      new PointerEvent("pointerup", { ...pointerOpts, buttons: 0 })
    );
    button.dispatchEvent(
      new MouseEvent("mouseup", { ...baseOpts, buttons: 0 })
    );
  } catch (err) {
    log.warn("pointer/mouse event dispatch failed", err);
  }

  // native click() — React のルートリスナーに届く既定パス
  if (typeof (button as HTMLButtonElement).click === "function") {
    try {
      (button as HTMLButtonElement).click();
    } catch (err) {
      log.warn("button.click() threw", err);
    }
  }

  // synthetic click も併発 (上記いずれも届かない実装の保険)
  try {
    button.dispatchEvent(new MouseEvent("click", baseOpts));
  } catch {
    /* noop */
  }
}

// 「もっとみる」がアクティブ状態 (非 disabled) で出現するのを待つ。
// MutationObserver + 末端スクロール + 500ms ポーリング で取りこぼし防止。
// タイムアウト時 null。
function waitForActiveMoreButton(
  timeoutMs: number
): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    let resolved = false;
    let observer: MutationObserver | undefined;
    let timer: number | undefined;
    let poll: number | undefined;

    const finish = (val: HTMLElement | null) => {
      if (resolved) return;
      resolved = true;
      observer?.disconnect();
      if (timer) window.clearTimeout(timer);
      if (poll) window.clearInterval(poll);
      resolve(val);
    };

    const check = () => {
      const button = findActiveMoreButton();
      if (button) finish(button);
    };

    observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-disabled", "class", "style", "hidden"],
    });

    // ボタンが lazy-render される可能性に備えて、ポーリングごとに末端へ scroll し
    // 隠れているレンダリングをトリガする。
    poll = window.setInterval(() => {
      scrollToBottom();
      check();
    }, 500);

    timer = window.setTimeout(() => {
      // タイムアウト直前に DOM 状態を吐く (デバッグ用)
      const all = document.querySelectorAll<HTMLElement>(
        'button[data-name="Button"]'
      );
      log.warn(
        `autoload: waitForActiveMoreButton timeout. data-name="Button" 数=${all.length}, テキストにもっとみる含む=${[...all].filter(hasMoreText).length}`
      );
      finish(null);
    }, timeoutMs);

    // 開始直後にも一度末端スクロール + チェック
    scrollToBottom();
    check();
  });
}

// クリックしたボタンが「居なくなる」または「disable される」のを待つ。
// これで note 側のローディング状態への遷移を確認 → 同じボタンの二重クリックを防ぐ。
function waitForButtonGoneOrDisabled(
  button: HTMLElement,
  timeoutMs: number
): Promise<void> {
  return new Promise((resolve) => {
    let resolved = false;
    let observer: MutationObserver | undefined;
    let timer: number | undefined;

    const finish = () => {
      if (resolved) return;
      resolved = true;
      observer?.disconnect();
      if (timer) window.clearTimeout(timer);
      resolve();
    };

    const check = () => {
      // 同じノードがまだアクティブなら待機継続
      if (!button.isConnected) return finish();
      if (button instanceof HTMLButtonElement && button.disabled) return finish();
      if (button.getAttribute("aria-disabled") === "true") return finish();
      if (!button.offsetParent) return finish();
    };

    observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-disabled", "class", "style", "hidden"],
    });

    timer = window.setTimeout(finish, timeoutMs);
    check();
  });
}

export async function autoLoadMore(params: AutoLoadParams): Promise<number> {
  autoLoadAbort = false;

  // 「次のボタン出現」を待つ最大時間 (越えたら末端と判断)
  const BUTTON_TIMEOUT_MS = Math.max(
    8000,
    params.baseSleepMs + params.jitterMs + 5000
  );
  // クリック直後に「ボタンが消える/disable される」のを待つ最大時間。
  // これを超えても遷移しない場合、ボタンは再利用型と判断して既定 sleep にフォールバック。
  const POST_CLICK_TRANSITION_MS = 2000;

  // 末端と判断するための連続 stall (count 増えず) 許容回数
  // (note は時々レスポンスが遅延して 1 回スカッと無増加になることがあるので緩めに)
  const STALL_LIMIT = 6;

  let clicks = 0;
  let prevCount = collectUniqueNoteIdsForSlug(params.slug).length;
  let consecutiveStalls = 0;

  log.info(
    `autoload start: maxClicks=${params.maxClicks}, prevCount=${prevCount}`
  );

  while (clicks < params.maxClicks) {
    if (autoLoadAbort) {
      params.onProgress?.(`停止: ${clicks}回 (記事数 ${prevCount})`);
      return clicks;
    }

    params.onProgress?.(
      `${clicks === 0 ? "ボタン待機中" : "次のボタン待機中"} (${clicks}/${params.maxClicks}, 記事数 ${prevCount})`
    );

    const button = await waitForActiveMoreButton(BUTTON_TIMEOUT_MS);
    if (autoLoadAbort) {
      params.onProgress?.(`停止: ${clicks}回 (記事数 ${prevCount})`);
      return clicks;
    }

    if (!button) {
      params.onProgress?.(
        `完了: もっとみるボタン来ず (${clicks}回 / 記事数 ${prevCount})`
      );
      log.info(`autoload finish: button timeout after ${clicks} clicks`);
      return clicks;
    }

    log.info(`autoload click #${clicks + 1} on`, button);
    clickButton(button);
    clicks++;
    params.onProgress?.(
      `クリック ${clicks}/${params.maxClicks} (記事数 ${prevCount})`
    );

    // クリック後、ボタンが消える/disable されるのを待つ。これにより
    // 同じインスタンスへの二重クリックを避ける。遷移しない (note が状態を
    // 変えない) 場合は POST_CLICK_TRANSITION_MS で抜ける。
    await waitForButtonGoneOrDisabled(button, POST_CLICK_TRANSITION_MS);

    // 通常 sleep (jitter 含む) で note 側のロード完了を待つ
    await sleep(randomSleepMs(params.baseSleepMs, params.jitterMs));

    // 記事保存 + 末尾追従
    try {
      const creators = await getEnabledCreatorMap();
      await collectVisibleManagedLinks(parseNotePage(), creators);
    } catch (err) {
      log.warn("collect during autoload failed", err);
    }
    scrollToBottom();

    const nextCount = collectUniqueNoteIdsForSlug(params.slug).length;
    log.info(
      `autoload click #${clicks} done: count ${prevCount} -> ${nextCount}`
    );

    if (nextCount <= prevCount) {
      consecutiveStalls++;
      log.info(
        `autoload stall ${consecutiveStalls}/${STALL_LIMIT} after click #${clicks}`
      );
      if (params.stopIfNoNewArticles && consecutiveStalls >= STALL_LIMIT) {
        params.onProgress?.(
          `完了: ${STALL_LIMIT}回連続で増えず (${clicks}回 / 記事数 ${nextCount}) — 末端到達と判断`
        );
        log.info(`autoload finish: ${STALL_LIMIT} consecutive stalls`);
        return clicks;
      }
    } else {
      consecutiveStalls = 0;
    }
    prevCount = nextCount;
  }

  params.onProgress?.(
    `完了: 上限 ${params.maxClicks}回 (記事数 ${prevCount})`
  );
  return params.maxClicks;
}

// クリエイターページのナビゲーション (ホーム / 記事 / メンバーシップ / マガジン / スキ / 月別) を探す。
// data-id="NavigationItem" を持つリンクを内包する <nav> がそれ。
// note は SSR/モバイル/デスクトップで複数 nav が存在しうるので、表示中かつ DOM 順で最後のものを選ぶ。
function findCreatorNav(): HTMLElement | null {
  const candidates = [
    ...document.querySelectorAll<HTMLElement>("nav"),
  ].filter((n) => n.querySelector('a[data-id="NavigationItem"]'));

  if (candidates.length === 0) return null;

  // 表示中 (offsetParent != null) のものを優先
  const visible = candidates.filter((n) => n.offsetParent !== null);
  const pool = visible.length > 0 ? visible : candidates;

  // DOM 順で最後のものを採用 (記事一覧に物理的に近い)
  return pool[pool.length - 1] ?? null;
}

let loggedNoNav = false;

export function mountAutoLoadPanel(
  slug: string,
  setting: CreatorSetting
): boolean {
  const nav = findCreatorNav();
  if (!nav || !nav.parentElement) {
    if (!loggedNoNav) {
      log.info("autoload: creator nav not found yet, waiting…");
      loggedNoNav = true;
    }
    return false;
  }

  // 既にマウント済みで、かつ正しい nav の直後にいるならそのまま
  const existing = document.getElementById(PANEL_ID);
  if (existing) {
    if (existing.previousElementSibling === nav) {
      return true;
    }
    // 場所がずれている (別の nav の直後など) → 一旦剥がして再配置
    log.info("autoload: re-positioning panel (was in wrong place)");
    existing.remove();
  }

  log.info("autoload: mounting panel below creator nav");

  const panel = document.createElement("nav");
  panel.id = PANEL_ID;
  panel.className = "note-rm-autoload-panel";
  panel.setAttribute("aria-label", "note Read Manager 自動読み込みパネル");

  panel.innerHTML = `
    <div class="note-rm-panel-title">記事一覧の自動読み込み (@${escapeHtml(slug)})</div>

    <div class="note-rm-panel-row">
      <label>
        <span>最大読み込み回数</span>
        <input id="note-rm-max-clicks" type="number" min="1" max="200">
      </label>
      <label>
        <span>待機時間(ms)</span>
        <input id="note-rm-base-sleep" type="number" min="300" max="10000">
      </label>
      <label>
        <span>揺らぎ幅(ms)</span>
        <input id="note-rm-jitter" type="number" min="0" max="5000">
      </label>
    </div>

    <label class="note-rm-checkbox">
      <input id="note-rm-stop-if-no-new" type="checkbox">
      <span>新しい記事が 2 回連続で増えなければ停止</span>
    </label>

    <div class="note-rm-panel-actions">
      <button type="button" id="note-rm-start-autoload" class="note-rm-button-primary">開始</button>
      <button type="button" id="note-rm-stop-autoload" class="note-rm-button-secondary">停止</button>
      <span id="note-rm-autoload-status" class="note-rm-autoload-status"></span>
    </div>
  `;

  // nav の直後 (兄弟要素として) に挿入。viewport に依存せず安定して可視。
  nav.parentElement.insertBefore(panel, nav.nextSibling);

  const maxClicks = panel.querySelector<HTMLInputElement>(
    "#note-rm-max-clicks"
  )!;
  const baseSleep = panel.querySelector<HTMLInputElement>(
    "#note-rm-base-sleep"
  )!;
  const jitter = panel.querySelector<HTMLInputElement>("#note-rm-jitter")!;
  const stopIfNoNew = panel.querySelector<HTMLInputElement>(
    "#note-rm-stop-if-no-new"
  )!;

  maxClicks.value = String(setting.autoLoad.maxClicks);
  baseSleep.value = String(setting.autoLoad.baseSleepMs);
  jitter.value = String(setting.autoLoad.jitterMs);
  stopIfNoNew.checked = setting.autoLoad.stopIfNoNewArticles;

  panel
    .querySelector("#note-rm-start-autoload")
    ?.addEventListener("click", async () => {
      const params = {
        slug,
        maxClicks: clampInt(maxClicks.value, 1, 200, 30),
        baseSleepMs: clampInt(baseSleep.value, 300, 10000, 1200),
        jitterMs: clampInt(jitter.value, 0, 5000, 400),
        stopIfNoNewArticles: stopIfNoNew.checked,
      };

      await updateCreatorSetting(slug, {
        autoLoad: {
          maxClicks: params.maxClicks,
          baseSleepMs: params.baseSleepMs,
          jitterMs: params.jitterMs,
          stopIfNoNewArticles: params.stopIfNoNewArticles,
        },
      });

      // status 要素は panel の再生成で参照が変わる可能性があるため、毎回 DOM から取り直す
      await autoLoadMore({
        ...params,
        onProgress: (message) => {
          const liveStatus = document.getElementById(
            "note-rm-autoload-status"
          );
          if (liveStatus) liveStatus.textContent = message;
        },
      });
    });

  panel
    .querySelector("#note-rm-stop-autoload")
    ?.addEventListener("click", () => {
      abortAutoLoad();
    });

  return true;
}

export function mountAutoLoadPanelWhenReady(
  slug: string,
  setting: CreatorSetting
): () => void {
  let disposed = false;
  let timer: number | undefined;

  const tryMount = () => {
    if (disposed) return;
    mountAutoLoadPanel(slug, setting);
  };

  const schedule = () => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(tryMount, 200);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  tryMount();

  return () => {
    disposed = true;
    if (timer) window.clearTimeout(timer);
    observer.disconnect();
  };
}

function clampInt(
  raw: string,
  min: number,
  max: number,
  fallback: number
): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}
