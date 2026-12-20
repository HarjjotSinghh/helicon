import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { en } from "../src/i18n/en.js";
import { zhCN } from "../src/i18n/zh-CN.js";
import { getLocale, setLocale, t } from "../src/i18n/index.js";

describe("i18n catalogues", () => {
  it("covers every English key in zh-CN, with nothing extra", () => {
    assert.deepEqual(Object.keys(zhCN).sort(), Object.keys(en).sort());
  });

  it("has no empty values in either catalogue", () => {
    for (const [key, value] of Object.entries(en)) {
      assert.notEqual(value.trim(), "", `en ${key} is empty`);
    }
    for (const [key, value] of Object.entries(zhCN)) {
      assert.notEqual(value.trim(), "", `zh-CN ${key} is empty`);
    }
  });

  it("keeps the same placeholders in zh-CN as in English", () => {
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      assert.deepEqual(placeholders(zhCN[key]), placeholders(en[key]), `placeholders differ for ${key}`);
    }
  });
});

describe("t()", () => {
  it("defaults to English", () => {
    setLocale("en");
    assert.equal(getLocale(), "en");
    assert.equal(t("settings.language.label"), "Language");
  });

  it("reads the active locale and interpolates variables", () => {
    setLocale("zh-CN");
    try {
      assert.equal(t("settings.language.label"), "语言");
      assert.equal(t("whatsNew.releasesSince", { count: 3, seen: "0.20.0" }), "自 v0.20.0 以来有 3 个版本");
    } finally {
      setLocale("en");
    }
  });
});
