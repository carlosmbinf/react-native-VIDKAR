import assert from "node:assert/strict";
import test from "node:test";

import {
  isIosCoursesVisibilityEnabled,
  iosCoursesVisibilityConfigId,
  shouldShowCoursesOnPlatform,
} from "../services/courses/iosCourseVisibilityConfig.js";

test("solo la cuenta habilitada ve cursos y no hereda el antiguo valor global", () => {
  const config = { _id: iosCoursesVisibilityConfigId("prueba"), type: "APP_FEATURE", clave: "IOS_COURSES_VISIBILITY", active: true, valor: "true" };
  assert.equal(isIosCoursesVisibilityEnabled(config, "prueba"), true);
  assert.equal(isIosCoursesVisibilityEnabled(config, "otra-cuenta"), false);
  assert.equal(isIosCoursesVisibilityEnabled(config, null), false);
  assert.equal(isIosCoursesVisibilityEnabled(null, "prueba"), false);
  assert.equal(isIosCoursesVisibilityEnabled({ ...config, _id: "VIDKAR_IOS_COURSES_VISIBILITY" }, "prueba"), false);
  assert.equal(isIosCoursesVisibilityEnabled({ ...config, valor: true }, "prueba"), false);
});

test("el control por cuenta oculta cursos solo en iOS", () => {
  assert.equal(shouldShowCoursesOnPlatform("ios", false), false);
  assert.equal(shouldShowCoursesOnPlatform("ios", true), true);
  assert.equal(shouldShowCoursesOnPlatform("android", false), true);
  assert.equal(shouldShowCoursesOnPlatform("web", false), true);
});
