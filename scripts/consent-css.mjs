#!/usr/bin/env bun
import { resolve } from "node:path";
import vm from "node:vm";

const root = resolve(import.meta.dir, "..");
export const CSS_PATH = resolve(root, "cookie-banners.css");
const LIST_RE = /:is\(\n[^]*?\n\) \{/;

export async function readConsentModules(files) {
  const context = vm.createContext({ mirageContent: {} });
  for (const file of files) vm.runInContext(await Bun.file(resolve(root, file)).text(), context);
  return context.mirageContent;
}

export async function readPreHiddenSelectors() {
  const { selectors } = await readConsentModules(["content/consent-selectors.js"]);
  return [...selectors.PRE_HIDDEN_SELECTORS];
}

export function renderConsentCss(css, selectors) {
  if (!LIST_RE.test(css)) throw new Error("cookie-banners.css has no :is(...) selector list");
  const list = selectors.map((selector) => `  ${selector}`).join(",\n");
  return css.replace(LIST_RE, () => `:is(\n${list}\n) {`);
}

if (import.meta.main) {
  const css = await Bun.file(CSS_PATH).text();
  await Bun.write(CSS_PATH, renderConsentCss(css, await readPreHiddenSelectors()));
  console.log("cookie-banners.css matches content/consent-selectors.js.");
}
