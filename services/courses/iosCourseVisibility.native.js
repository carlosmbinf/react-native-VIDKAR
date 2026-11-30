import Meteor from "@meteorrn/core";

import { VidkarMCP } from "../../modules/vidkar-mcp/src";
import { syncCourseSpotlightIndex } from "../spotlight/spotlight";

let lastSyncedVisibility = null;
let syncQueue = Promise.resolve();

export const syncIosCourseVisibility = (userId, enabled) => {
  syncQueue = syncQueue.catch(() => undefined).then(async () => {
    if ((Meteor.userId() || null) !== userId) return;
    if (lastSyncedVisibility?.userId === userId && lastSyncedVisibility.enabled === enabled) return;
    if (typeof VidkarMCP?.setCourseCatalogVisibilityForUser !== "function") {
      throw new Error("El módulo nativo de VIDKAR no puede actualizar la visibilidad de cursos.");
    }

    await VidkarMCP.setCourseCatalogVisibilityForUser(userId ?? "", enabled);
    if (!enabled) await syncCourseSpotlightIndex([]);
    lastSyncedVisibility = { userId, enabled };
  });

  return syncQueue;
};
