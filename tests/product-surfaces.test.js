import { describe, expect, test } from "bun:test";

import {
  PRODUCT_SURFACE_DOMAINS,
  PRODUCT_SURFACE_EXCEPTIONS,
  PRODUCT_SURFACE_GROUPS,
  activeCompatibilityGroups,
  compatibilityGroupFor,
} from "../lib/product-surfaces.js";
import { isValidDomain } from "../lib/parser.js";
import { buildContentScripts } from "../lib/content-scripts.js";
import { setCompatibilityGroupActive } from "../lib/settings.js";
import { buildUserRules } from "../lib/user-rules.js";

describe("compatibility groups", () => {
  const off = ["observability"];

  test("are on unless the user turned them off", () => {
    expect(activeCompatibilityGroups(undefined)).toEqual([...PRODUCT_SURFACE_EXCEPTIONS]);
    expect(activeCompatibilityGroups(["unknown", null])).toHaveLength(
      PRODUCT_SURFACE_EXCEPTIONS.length,
    );
    expect(activeCompatibilityGroups(off).map(({ id }) => id)).not.toContain("observability");
  });

  test("are found for a site and its subdomains while they are on", () => {
    expect(compatibilityGroupFor("app.sentry.io", []).id).toBe("observability");
    expect(compatibilityGroupFor("app.sentry.io", off)).toBeNull();
    expect(compatibilityGroupFor("github.com", off).id).toBe("github");
    expect(compatibilityGroupFor("news.test", [])).toBeNull();
  });

  test("leave no rule and no script exclusion behind when off", () => {
    const { rules } = buildUserRules({ compatibilityGroupsOff: off });
    const scripts = JSON.stringify(buildContentScripts({ compatibilityGroupsOff: off }));
    expect(JSON.stringify(rules)).not.toContain("sentry.io");
    expect(scripts).not.toContain("sentry.io");
    expect(rules).toHaveLength(
      PRODUCT_SURFACE_DOMAINS.length - PRODUCT_SURFACE_GROUPS.observability.length,
    );
    expect(scripts).toContain("*://github.com/*");
  });

  test("are switched one at a time, by a known id", () => {
    const { reduce, touches } = setCompatibilityGroupActive;
    const turn = (stored, id, active) => reduce({ compatibilityGroupsOff: stored }, { id, active });
    expect(touches).toEqual(["userRules", "scripts"]);
    expect(turn(undefined, "observability", false)).toEqual({
      patch: { compatibilityGroupsOff: off },
    });
    expect(turn(off, "github", false)).toEqual({
      patch: { compatibilityGroupsOff: ["observability", "github"] },
    });
    expect(turn(off, "observability", false)).toEqual({});
    expect(turn(off, "observability", true)).toEqual({ patch: { compatibilityGroupsOff: [] } });
    expect(turn(off, "nothing", false).error).toBe("unknown group");
    expect(turn(off, "github", "no").error).toBe("active must be boolean");
  });
});

describe("product surface domains", () => {
  test("derive the flat domain list from exception metadata", () => {
    expect(PRODUCT_SURFACE_EXCEPTIONS.length).toBeGreaterThan(0);
    expect(PRODUCT_SURFACE_DOMAINS).toEqual(
      PRODUCT_SURFACE_EXCEPTIONS.flatMap((entry) => entry.domains),
    );
  });

  test("are valid, deduplicated domains", () => {
    expect(PRODUCT_SURFACE_DOMAINS.length).toBeGreaterThan(0);
    expect(new Set(PRODUCT_SURFACE_DOMAINS).size).toBe(PRODUCT_SURFACE_DOMAINS.length);
    for (const domain of PRODUCT_SURFACE_DOMAINS) {
      expect(isValidDomain(domain)).toBe(true);
      expect(domain).toBe(domain.toLowerCase());
    }
  });

  test("do not include broad roots", () => {
    for (const domain of [
      "amazon.com",
      "amazonaws.com",
      "apple.com",
      "atlassian.com",
      "aws.amazon.com",
      "azure.com",
      "circleci.com",
      "cloud.google.com",
      "cloudflare.com",
      "criteo.com",
      "datadoghq.com",
      "docker.com",
      "facebook.com",
      "google.com",
      "instagram.com",
      "linkedin.com",
      "microsoft.com",
      "netlify.com",
      "newrelic.com",
      "outbrain.com",
      "paypal.com",
      "reddit.com",
      "shopify.com",
      "snapchat.com",
      "taboola.com",
      "tiktok.com",
      "workspace.google.com",
      "stripe.com",
      "supabase.com",
      "twitter.com",
      "x.com",
    ]) {
      expect(PRODUCT_SURFACE_DOMAINS).not.toContain(domain);
    }
  });

  test("keeps compatibility domains grouped by vendor", () => {
    expect(PRODUCT_SURFACE_GROUPS.google).toContain("ads.google.com");
    expect(PRODUCT_SURFACE_GROUPS.google).toContain("admanager.google.com");
    expect(PRODUCT_SURFACE_GROUPS.google).toContain("tagmanager.google.com");
    expect(PRODUCT_SURFACE_GROUPS.meta).toContain("business.facebook.com");
    expect(PRODUCT_SURFACE_GROUPS.meta).toContain("adsmanager.facebook.com");
    expect(PRODUCT_SURFACE_GROUPS.meta).toContain("eventsmanager.facebook.com");
    expect(PRODUCT_SURFACE_GROUPS.microsoft).toContain("ads.microsoft.com");
    expect(PRODUCT_SURFACE_GROUPS.microsoft).toContain("clarity.microsoft.com");
    expect(PRODUCT_SURFACE_GROUPS.tiktok).toContain("ads.tiktok.com");
    expect(PRODUCT_SURFACE_GROUPS.tiktok).toContain("business.tiktok.com");
    expect(PRODUCT_SURFACE_GROUPS.linkedin).toContain("campaignmanager.linkedin.com");
    expect(PRODUCT_SURFACE_GROUPS.amazon).toContain("advertising.amazon.com");
    expect(PRODUCT_SURFACE_GROUPS.amazon).toContain("sellercentral.amazon.com");
    expect(PRODUCT_SURFACE_GROUPS.amazon).toContain("vendorcentral.amazon.com");
    expect(PRODUCT_SURFACE_GROUPS.x).toContain("ads.x.com");
    expect(PRODUCT_SURFACE_GROUPS.apple).toContain("searchads.apple.com");
    expect(PRODUCT_SURFACE_GROUPS.criteo).toContain("marketing.criteo.com");
    expect(PRODUCT_SURFACE_GROUPS.outbrain).toContain("amplify.outbrain.com");
    expect(PRODUCT_SURFACE_GROUPS.taboola).toContain("backstage.taboola.com");
    expect(PRODUCT_SURFACE_GROUPS.github).toContain("github.com");
    expect(PRODUCT_SURFACE_GROUPS["google-workspace"]).toContain("mail.google.com");
    expect(PRODUCT_SURFACE_GROUPS["google-workspace"]).toContain("drive.google.com");
    expect(PRODUCT_SURFACE_GROUPS["google-workspace"]).toContain("docs.google.com");
    expect(PRODUCT_SURFACE_GROUPS["google-workspace"]).toContain("meet.google.com");
    expect(PRODUCT_SURFACE_GROUPS["google-workspace"]).toContain("admin.google.com");
    expect(PRODUCT_SURFACE_GROUPS.developer).toContain("gitlab.com");
    expect(PRODUCT_SURFACE_GROUPS.developer).toContain("bitbucket.org");
    expect(PRODUCT_SURFACE_GROUPS.developer).toContain("npmjs.com");
    expect(PRODUCT_SURFACE_GROUPS.developer).toContain("hub.docker.com");
    expect(PRODUCT_SURFACE_GROUPS["work-management"]).toContain("linear.app");
    expect(PRODUCT_SURFACE_GROUPS["work-management"]).toContain("atlassian.net");
    expect(PRODUCT_SURFACE_GROUPS["work-management"]).toContain("notion.so");
    expect(PRODUCT_SURFACE_GROUPS["ci-deploy"]).toContain("vercel.com");
    expect(PRODUCT_SURFACE_GROUPS["ci-deploy"]).toContain("app.netlify.com");
    expect(PRODUCT_SURFACE_GROUPS["ci-deploy"]).toContain("app.circleci.com");
    expect(PRODUCT_SURFACE_GROUPS.cloud).toContain("dash.cloudflare.com");
    expect(PRODUCT_SURFACE_GROUPS.cloud).toContain("console.aws.amazon.com");
    expect(PRODUCT_SURFACE_GROUPS.cloud).toContain("console.cloud.google.com");
    expect(PRODUCT_SURFACE_GROUPS.cloud).toContain("app.supabase.com");
    expect(PRODUCT_SURFACE_GROUPS.observability).toContain("sentry.io");
    expect(PRODUCT_SURFACE_GROUPS.observability).toContain("app.datadoghq.com");
    expect(PRODUCT_SURFACE_GROUPS.observability).toContain("one.newrelic.com");
    expect(PRODUCT_SURFACE_GROUPS.payments).toContain("dashboard.stripe.com");
    expect(PRODUCT_SURFACE_GROUPS.payments).toContain("business.paypal.com");
    expect(PRODUCT_SURFACE_GROUPS.design).toContain("figma.com");
    expect(PRODUCT_SURFACE_GROUPS.design).toContain("miro.com");
  });

  test("exposes read-only display metadata for every group", () => {
    for (const entry of PRODUCT_SURFACE_EXCEPTIONS) {
      expect(typeof entry.id).toBe("string");
      expect(entry.id.length).toBeGreaterThan(0);
      expect(typeof entry.vendor).toBe("string");
      expect(entry.vendor.length).toBeGreaterThan(0);
      expect(typeof entry.reason).toBe("string");
      expect(entry.reason.length).toBeGreaterThan(0);
      expect(Array.isArray(entry.domains)).toBe(true);
      expect(entry.domains).toBe(PRODUCT_SURFACE_GROUPS[entry.id]);
    }
  });
});
