// Canonical metadata for Mirage-managed filter-list sources. Keep licensing
// and attribution here so the extension UI and the published mirror
// describe upstream material consistently.

export const LIST_MIRROR_ORIGIN = "https://updates.mirageblocker.com";

const EASYLIST_LICENSE = Object.freeze({
  name: "GPL-3.0-or-later OR CC-BY-SA-3.0-or-later",
  url: "https://easylist.to/pages/licence.html",
});

export const MANAGED_FILTER_LISTS = Object.freeze([
  Object.freeze({
    id: "easylist",
    url: `${LIST_MIRROR_ORIGIN}/easylist.txt`,
    name: "EasyList",
    sourceUrl: "https://easylist.to/easylist/easylist.txt",
    minimum: Object.freeze({ domains: 25000, network: 2000, cosmetic: 12000 }),
    category: "ads",
    description: "Primary filter list — removes most adverts.",
    attribution: "The EasyList authors (https://easylist.to/)",
    license: EASYLIST_LICENSE,
  }),
  Object.freeze({
    id: "easyprivacy",
    url: `${LIST_MIRROR_ORIGIN}/easyprivacy.txt`,
    name: "EasyPrivacy",
    sourceUrl: "https://easylist.to/easylist/easyprivacy.txt",
    minimum: Object.freeze({ domains: 25000, network: 4500, cosmetic: 0 }),
    category: "tracking",
    description: "Removes tracking and analytics scripts.",
    attribution: "The EasyList authors (https://easylist.to/)",
    license: EASYLIST_LICENSE,
  }),
]);
