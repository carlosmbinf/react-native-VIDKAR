export const iosCoursesVisibilityConfigId = (userId) => `VIDKAR_IOS_COURSES_VISIBILITY:${userId}`;

export const isIosCoursesVisibilityEnabled = (config, userId) =>
  !!userId && config?._id === iosCoursesVisibilityConfigId(userId) &&
  config?.type === "APP_FEATURE" &&
  config?.clave === "IOS_COURSES_VISIBILITY" &&
  config?.active === true &&
  config?.valor === "true";

export const shouldShowCoursesOnPlatform = (platform, enabled) =>
  platform !== "ios" || enabled === true;
