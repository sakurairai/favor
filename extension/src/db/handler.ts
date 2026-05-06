import * as server from "./server";
import type { DBMessage } from "./protocol";

export async function handleDbMessage(msg: DBMessage): Promise<unknown> {
  switch (msg.op) {
    case "getAllCreatorSettings":
      return server.getAllCreatorSettings();
    case "getEnabledCreators":
      return server.getEnabledCreators();
    case "getCreatorSetting":
      return server.getCreatorSetting(msg.slug);
    case "enableCreator":
      return server.enableCreator(msg.slug);
    case "disableCreator":
      return server.disableCreator(msg.slug);
    case "deleteCreator":
      return server.deleteCreator(msg.slug);
    case "updateCreatorSetting":
      return server.updateCreatorSetting(msg.slug, msg.patch);
    case "upsertArticle":
      return server.upsertArticle(msg.partial);
    case "upsertArticles":
      return server.upsertArticles(msg.records);
    case "updateArticle":
      return server.updateArticle(msg.slug, msg.noteId, msg.patch);
    case "getArticlesBySlug":
      return server.getArticlesBySlug(msg.slug);
    case "getArticleStats":
      return server.getArticleStats(msg.slug);
    case "deleteArticlesBySlug":
      return server.deleteArticlesBySlug(msg.slug);
  }
}
