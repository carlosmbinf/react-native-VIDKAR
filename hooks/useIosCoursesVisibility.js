import MeteorBase from "@meteorrn/core";

import { ConfigCollection } from "../components/collections/collections";
import {
  iosCoursesVisibilityConfigId,
  isIosCoursesVisibilityEnabled,
} from "../services/courses/iosCourseVisibilityConfig";

const Meteor = MeteorBase;

export function useIosCoursesVisibilityForUser(targetUserId) {
  return Meteor.useTracker(() => {
    const sessionUserId = Meteor.userId();
    const userId = targetUserId === undefined ? sessionUserId : targetUserId;
    if (!sessionUserId || !userId) return { userId: null, enabled: false, ready: true };

    const subscription = Meteor.subscribe("cursos.iosVisibility", userId);
    const ready = subscription.ready();
    const config = ready ? ConfigCollection.findOne({ _id: iosCoursesVisibilityConfigId(userId) }) : null;

    return {
      userId,
      enabled: isIosCoursesVisibilityEnabled(config, userId),
      ready,
    };
  }, [targetUserId]);
}

export default function useIosCoursesVisibility() {
  return useIosCoursesVisibilityForUser();
}
