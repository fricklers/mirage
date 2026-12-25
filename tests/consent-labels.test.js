import { expect, test } from "bun:test";

import { readConsentModules } from "../scripts/consent-css.mjs";

const { labels } = await readConsentModules(["content/consent-labels.js"]);
const isPurposeName = (name) => labels.isPurposeName(labels.normalizeLabel(name));
const isNecessaryName = (name) => labels.isNecessaryName(labels.normalizeLabel(name));

test.each([
  "Marketing",
  "Analytics & performance cookies",
  "Allow personalised advertising",
  "Non-essential cookies",
  "Statistiken und Marketing",
  "Personalisierte Werbung",
  "Publicité personnalisée",
  "Cookies de marketing",
  "マーケティング",
])('"%s" names a purpose, so on means consent', (name) => {
  expect(isPurposeName(name)).toBe(true);
});

test.each([
  "Disable personalized ads",
  "Keine personalisierte Werbung",
  "Désactiver la publicité personnalisée",
  "Desactivar publicidad",
  "All cookies except marketing",
  "Not strictly necessary",
  "Non-personalized ads",
  "Tracking protection",
  "Ad-free",
  "All cookies",
  "On",
  "",
])('"%s" does not say that on means consent', (name) => {
  expect(isPurposeName(name)).toBe(false);
});

test.each([
  "Strictly necessary cookies",
  "Necessary and essential",
  "Unbedingt erforderliche Cookies",
  "Cookies strictement nécessaires",
  "Strikt noodzakelijk",
])('"%s" names necessary cookies', (name) => {
  expect(isNecessaryName(name)).toBe(true);
});

test.each([
  "Disable all except essential cookies",
  "Only necessary cookies",
  "Allow more than necessary cookies",
  "Not strictly necessary",
  "Non-essential cookies",
  "Necessary and marketing",
  "Always active",
  "Cookies",
])('"%s" is not understood as necessary', (name) => {
  expect(isNecessaryName(name)).toBe(false);
});
