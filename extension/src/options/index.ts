import {
  deleteArticlesBySlug,
  deleteCreator,
  enableCreator,
  getAllCreatorSettings,
  getArticleStats,
  getGlobalSettings,
  setGlobalSettings,
  updateCreatorSetting,
} from "../db";
import { escapeHtml } from "../shared/escape";
import type { CreatorSetting } from "../shared/types";
import { installGlobalErrorHandlers, log } from "../shared/log";

installGlobalErrorHandlers("options");

document.addEventListener("DOMContentLoaded", () => {
  render().catch((err) => {
    log.error("options render failed", err);
    showError(err);
  });
});

function showError(err: unknown) {
  const app = document.getElementById("app");
  if (!app) return;
  const message = err instanceof Error ? err.message : String(err);
  const banner = document.createElement("div");
  banner.className = "options-error";
  banner.textContent = `エラー: ${message}`;
  app.prepend(banner);
}

async function render() {
  const app = document.getElementById("app");
  if (!app) return;

  const creators = (await getAllCreatorSettings()).sort((a, b) =>
    a.slug.localeCompare(b.slug, "ja")
  );

  const globalSettings = await getGlobalSettings();
  const rows = await Promise.all(
    creators.map(async (creator) => renderCreatorRow(creator))
  );

  app.innerHTML = `
    <div class="options-header">
      <h1>note Read Manager — 設定</h1>
    </div>

    <section class="options-section">
      <h2>クリエイターを追加</h2>
      <div class="options-help">
        slug は <code>https://note.com/{slug}</code> の <code>{slug}</code> 部分です。
      </div>
      <div class="options-row">
        <input type="text" id="add-slug" placeholder="例: shu_yamaguchi" />
        <button type="button" class="options-button options-button-primary" id="add-button">追加</button>
        <span class="options-flash" id="add-flash"></span>
      </div>
    </section>

    <section class="options-section">
      <h2>全体設定</h2>
      <label class="options-toggle">
        <input type="checkbox" id="global-enabled" ${globalSettings.enabled ? "checked" : ""} />
        <span>拡張機能を有効化する</span>
      </label>
      <label class="options-toggle">
        <input type="checkbox" id="global-debug" ${globalSettings.debug ? "checked" : ""} />
        <span>デバッグログを出力する</span>
      </label>
    </section>

    <section class="options-section">
      <div class="options-creators-head">
        <h2>クリエイター一覧 <span class="options-creators-count">${creators.length}件</span></h2>
      </div>

      <div class="options-help">
        <strong>ピン</strong> を入れると、拡張アイコンの popup の「クイックアクセス」(最大10件) に表示されます。
      </div>

      <div class="options-creators" id="creator-list">
        <div class="options-creators-row options-creators-headrow">
          <span class="col-toggle">有効</span>
          <span class="col-pin" title="popup のクイックアクセスに表示">ピン</span>
          <span class="col-slug">slug</span>
          <span class="col-stats">記事数</span>
          <span class="col-stats">既読</span>
          <span class="col-stats">未読</span>
          <span class="col-stats">スキ</span>
          <span class="col-actions"></span>
        </div>

        ${rows.length > 0 ? rows.join("") : `<div class="options-empty">まだ管理対象のクリエイターはいません。</div>`}
      </div>
    </section>
  `;

  bindGlobal();
  bindAdd();
  bindCreatorList();
}

function bindGlobal() {
  document
    .getElementById("global-enabled")
    ?.addEventListener("change", async (event) => {
      const target = event.target as HTMLInputElement;
      await setGlobalSettings({ enabled: target.checked });
    });

  document
    .getElementById("global-debug")
    ?.addEventListener("change", async (event) => {
      const target = event.target as HTMLInputElement;
      await setGlobalSettings({ debug: target.checked });
    });
}

function bindAdd() {
  const input = document.getElementById("add-slug") as HTMLInputElement | null;
  const button = document.getElementById("add-button");
  const flash = document.getElementById("add-flash");

  button?.addEventListener("click", async () => {
    try {
      const raw = input?.value?.trim();
      if (!raw) return;

      if (!/^[A-Za-z0-9_-]+$/.test(raw)) {
        if (flash) {
          flash.style.color = "#b91c1c";
          flash.textContent = "slug に使えない文字が含まれています。";
        }
        return;
      }

      await enableCreator(raw);
      if (input) input.value = "";
      if (flash) {
        flash.style.color = "#047857";
        flash.textContent = `@${raw} を追加しました。`;
      }
      await render();
    } catch (err) {
      log.error("add creator failed", err);
      showError(err);
    }
  });
}

function bindCreatorList() {
  const list = document.getElementById("creator-list");
  if (!list) return;

  list.addEventListener("change", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    const slug = target.getAttribute("data-slug");
    const field = target.getAttribute("data-field");
    if (!slug || !field) return;

    try {
      if (target.type === "checkbox") {
        await applyToggle(slug, field, target.checked);
        // 行内更新で済ませる (再render するとスクロールがリセットされるので)
        if (field === "enabled") {
          target
            .closest(".options-creators-row")
            ?.classList.toggle("disabled", !target.checked);
        }
      } else if (target.type === "number") {
        await applyAutoLoadNumber(slug, field, target.value);
      }
    } catch (err) {
      log.error("creator setting update failed", err);
      showError(err);
    }
  });

  list.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const slug = target.getAttribute("data-slug");
    if (!slug) return;

    const action = target.getAttribute("data-action");
    if (!action) return;

    try {
      if (action === "toggle-details") {
        const row = target.closest(".options-creators-row");
        const body = row?.querySelector<HTMLElement>(
          ".options-creators-body"
        );
        if (!body) return;
        const expanded = !body.hidden;
        body.hidden = expanded;
        if (target instanceof HTMLButtonElement) {
          target.setAttribute("aria-expanded", String(!expanded));
          target.textContent = expanded ? "詳細" : "閉じる";
        }
        return;
      }

      if (action === "open-list") {
        await openListView(slug);
        return;
      }

      if (action === "delete-articles") {
        if (
          !confirm(
            `@${slug} の記事レコードをすべて削除します。よろしいですか？`
          )
        ) {
          return;
        }
        await deleteArticlesBySlug(slug);
        await render();
        return;
      }

      if (action === "delete-creator") {
        if (
          !confirm(
            `@${slug} をクリエイター設定ごと削除します。記事レコードは残ります。よろしいですか？`
          )
        ) {
          return;
        }
        await deleteCreator(slug);
        await render();
        return;
      }
    } catch (err) {
      log.error(`creator action '${action}' failed`, err);
      showError(err);
    }
  });
}

async function openListView(slug: string) {
  const tab = await chrome.tabs.create({
    url: `https://note.com/${slug}/all`,
  });
  if (typeof tab.id === "number") {
    await chrome.storage.session.set({
      [`pendingOverlay:${tab.id}`]: slug,
    });
  }
}

async function applyToggle(slug: string, field: string, value: boolean) {
  const allowed: Array<keyof CreatorSetting> = [
    "enabled",
    "autoCollectLinks",
    "showAutoLoadPanel",
    "focusMode",
    "pinned",
  ];

  if (!allowed.includes(field as keyof CreatorSetting)) return;

  await updateCreatorSetting(slug, {
    [field]: value,
  } as Partial<CreatorSetting>);
}

async function applyAutoLoadNumber(
  slug: string,
  field: string,
  raw: string
) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return;

  const list = await getAllCreatorSettings();
  const current = list.find((c) => c.slug === slug);
  if (!current) return;

  const next = { ...current.autoLoad };
  if (field === "maxClicks") next.maxClicks = clamp(n, 1, 200);
  else if (field === "baseSleepMs") next.baseSleepMs = clamp(n, 300, 10000);
  else if (field === "jitterMs") next.jitterMs = clamp(n, 0, 5000);
  else return;

  await updateCreatorSetting(slug, { autoLoad: next });
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(n)));
}

async function renderCreatorRow(creator: CreatorSetting): Promise<string> {
  const stats = await getArticleStats(creator.slug);
  const slug = escapeHtml(creator.slug);

  return `
    <div class="options-creators-row ${creator.enabled ? "" : "disabled"}">
      <div class="options-creators-summary">
        <label class="options-row-toggle col-toggle">
          <input type="checkbox" data-slug="${slug}" data-field="enabled" ${creator.enabled ? "checked" : ""} />
        </label>
        <label class="options-row-pin col-pin" title="popup クイックアクセスに表示">
          <input type="checkbox" data-slug="${slug}" data-field="pinned" ${creator.pinned ? "checked" : ""} />
        </label>
        <a class="col-slug" href="https://note.com/${slug}" target="_blank" rel="noopener" title="note.com/${slug} を開く">@${slug}</a>
        <span class="col-stats">${stats.total}</span>
        <span class="col-stats">${stats.read}</span>
        <span class="col-stats">${stats.unread}</span>
        <span class="col-stats">${stats.liked}</span>
        <span class="col-actions">
          <button type="button" class="options-button options-button-primary" data-slug="${slug}" data-action="open-list">一覧</button>
          <button type="button" class="options-button options-row-expand" data-slug="${slug}" data-action="toggle-details" aria-expanded="false">詳細</button>
        </span>
      </div>

      <div class="options-creators-body" hidden>
        <div class="options-creators-toggles">
          ${toggleHtml(slug, "autoCollectLinks", "リンクを自動収集", creator.autoCollectLinks)}
          ${toggleHtml(slug, "showAutoLoadPanel", "/all で自動読み込みパネル", creator.showAutoLoadPanel)}
          ${toggleHtml(slug, "focusMode", "集中表示でおすすめ非表示", creator.focusMode)}
        </div>

        <div class="options-creators-autoload">
          <label>
            <span>最大クリック数</span>
            <input type="number" min="1" max="200" data-slug="${slug}" data-field="maxClicks" value="${creator.autoLoad.maxClicks}" />
          </label>
          <label>
            <span>sleep 基準 (ms)</span>
            <input type="number" min="300" max="10000" data-slug="${slug}" data-field="baseSleepMs" value="${creator.autoLoad.baseSleepMs}" />
          </label>
          <label>
            <span>揺らぎ幅 (ms)</span>
            <input type="number" min="0" max="5000" data-slug="${slug}" data-field="jitterMs" value="${creator.autoLoad.jitterMs}" />
          </label>
        </div>

        <div class="options-creators-row-actions">
          <span class="options-creators-meta">記事 ${stats.total} / 既読 ${stats.read} / 開封済み ${stats.opened} / スキ ${stats.liked} / 未スキ ${stats.notLiked} / 未確認 ${stats.unknownLike}</span>
          <button type="button" class="options-button options-button-danger" data-slug="${slug}" data-action="delete-articles">記事レコードを削除</button>
          <button type="button" class="options-button options-button-danger" data-slug="${slug}" data-action="delete-creator">クリエイター削除</button>
        </div>
      </div>
    </div>
  `;
}

function toggleHtml(
  slug: string,
  field: keyof CreatorSetting,
  label: string,
  checked: boolean
): string {
  return `
    <label class="options-toggle">
      <input type="checkbox" data-slug="${slug}" data-field="${field}" ${checked ? "checked" : ""} />
      <span>${escapeHtml(label)}</span>
    </label>
  `;
}
