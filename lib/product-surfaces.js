// Business/product dashboards and developer work surfaces where ad-tech
// requests or ad-like markup are first-party app functionality. These are
// curated compatibility exceptions, not a popularity based allowlist: broad
// consumer roots and top-site datasets do not belong here. Cookie-banner
// handling remains controlled by cookieAllowlist.

import { coveringSite } from "./site-policy.js";

const GOOGLE_PRODUCT_DOMAINS = Object.freeze([
  "ads.google.com",
  "admanager.google.com",
  "admob.google.com",
  "analytics.google.com",
  "business.google.com",
  "merchantcenter.google.com",
  "search.google.com",
  "searchconsole.google.com",
  "tagmanager.google.com",
]);

const META_PRODUCT_DOMAINS = Object.freeze([
  "adsmanager.facebook.com",
  "business.facebook.com",
  "business.instagram.com",
  "business.meta.com",
  "eventsmanager.facebook.com",
]);

const MICROSOFT_PRODUCT_DOMAINS = Object.freeze([
  "about.ads.microsoft.com",
  "ads.microsoft.com",
  "clarity.microsoft.com",
  "ui.ads.microsoft.com",
]);

const TIKTOK_PRODUCT_DOMAINS = Object.freeze([
  "ads.tiktok.com",
  "adsmanager.tiktok.com",
  "business.tiktok.com",
]);

const LINKEDIN_PRODUCT_DOMAINS = Object.freeze([
  "ads.linkedin.com",
  "business.linkedin.com",
  "campaignmanager.linkedin.com",
]);

const PINTEREST_PRODUCT_DOMAINS = Object.freeze(["ads.pinterest.com", "business.pinterest.com"]);

const X_PRODUCT_DOMAINS = Object.freeze(["ads.twitter.com", "ads.x.com", "business.twitter.com"]);

const SNAPCHAT_PRODUCT_DOMAINS = Object.freeze(["ads.snapchat.com", "business.snapchat.com"]);

const REDDIT_PRODUCT_DOMAINS = Object.freeze(["ads.reddit.com", "business.reddit.com"]);

const AMAZON_PRODUCT_DOMAINS = Object.freeze([
  "advertising.amazon.com",
  "advertising.amazon.co.uk",
  "sellercentral.amazon.com",
  "vendorcentral.amazon.com",
]);

const SHOPIFY_PRODUCT_DOMAINS = Object.freeze([
  "admin.shopify.com",
  "analytics.shopify.com",
  "partners.shopify.com",
]);

const APPLE_PRODUCT_DOMAINS = Object.freeze(["searchads.apple.com"]);

const CRITEO_PRODUCT_DOMAINS = Object.freeze(["marketing.criteo.com"]);

const OUTBRAIN_PRODUCT_DOMAINS = Object.freeze(["amplify.outbrain.com", "my.outbrain.com"]);

const TABOOLA_PRODUCT_DOMAINS = Object.freeze(["ads.taboola.com", "backstage.taboola.com"]);

const GITHUB_PRODUCT_DOMAINS = Object.freeze(["github.com"]);

const GOOGLE_WORKSPACE_PRODUCT_DOMAINS = Object.freeze([
  "accounts.google.com",
  "admin.google.com",
  "calendar.google.com",
  "chat.google.com",
  "classroom.google.com",
  "contacts.google.com",
  "docs.google.com",
  "drive.google.com",
  "forms.google.com",
  "groups.google.com",
  "keep.google.com",
  "mail.google.com",
  "meet.google.com",
  "myaccount.google.com",
  "script.google.com",
  "sheets.google.com",
  "sites.google.com",
  "slides.google.com",
  "tasks.google.com",
  "voice.google.com",
]);

const DEVELOPER_PRODUCT_DOMAINS = Object.freeze([
  "app.docker.com",
  "bitbucket.org",
  "gitlab.com",
  "hub.docker.com",
  "npmjs.com",
]);

const WORK_MANAGEMENT_PRODUCT_DOMAINS = Object.freeze([
  "admin.atlassian.com",
  "atlassian.net",
  "linear.app",
  "notion.so",
  "trello.com",
]);

const CI_DEPLOY_PRODUCT_DOMAINS = Object.freeze([
  "app.circleci.com",
  "app.netlify.com",
  "buildkite.com",
  "vercel.com",
]);

const CLOUD_PRODUCT_DOMAINS = Object.freeze([
  "app.supabase.com",
  "console.aws.amazon.com",
  "console.cloud.google.com",
  "console.firebase.google.com",
  "dash.cloudflare.com",
  "portal.azure.com",
]);

const OBSERVABILITY_PRODUCT_DOMAINS = Object.freeze([
  "app.datadoghq.com",
  "app.datadoghq.eu",
  "grafana.com",
  "grafana.net",
  "login.newrelic.com",
  "one.newrelic.com",
  "sentry.io",
]);

const PAYMENTS_PRODUCT_DOMAINS = Object.freeze([
  "business.paypal.com",
  "dashboard.stripe.com",
  "merchant.paypal.com",
]);

const DESIGN_PRODUCT_DOMAINS = Object.freeze(["figma.com", "miro.com"]);

export const PRODUCT_SURFACE_EXCEPTIONS = Object.freeze([
  {
    id: "google",
    vendor: "Google",
    domains: GOOGLE_PRODUCT_DOMAINS,
    reason: "Ads, Ad Manager, Analytics, Merchant Center, Search Console, and Tag Manager.",
  },
  {
    id: "meta",
    vendor: "Meta",
    domains: META_PRODUCT_DOMAINS,
    reason: "Business Manager, Ads Manager, Instagram business, and events dashboards.",
  },
  {
    id: "microsoft",
    vendor: "Microsoft",
    domains: MICROSOFT_PRODUCT_DOMAINS,
    reason: "Microsoft Ads and Clarity dashboards.",
  },
  {
    id: "tiktok",
    vendor: "TikTok",
    domains: TIKTOK_PRODUCT_DOMAINS,
    reason: "Ads Manager and business dashboards.",
  },
  {
    id: "linkedin",
    vendor: "LinkedIn",
    domains: LINKEDIN_PRODUCT_DOMAINS,
    reason: "Campaign Manager and business dashboards.",
  },
  {
    id: "pinterest",
    vendor: "Pinterest",
    domains: PINTEREST_PRODUCT_DOMAINS,
    reason: "Ads and business dashboards.",
  },
  {
    id: "x",
    vendor: "X",
    domains: X_PRODUCT_DOMAINS,
    reason: "Ads and business dashboards.",
  },
  {
    id: "snapchat",
    vendor: "Snapchat",
    domains: SNAPCHAT_PRODUCT_DOMAINS,
    reason: "Ads and business dashboards.",
  },
  {
    id: "reddit",
    vendor: "Reddit",
    domains: REDDIT_PRODUCT_DOMAINS,
    reason: "Ads and business dashboards.",
  },
  {
    id: "amazon",
    vendor: "Amazon",
    domains: AMAZON_PRODUCT_DOMAINS,
    reason: "Advertising, Seller Central, and Vendor Central surfaces.",
  },
  {
    id: "shopify",
    vendor: "Shopify",
    domains: SHOPIFY_PRODUCT_DOMAINS,
    reason: "Admin, analytics, and partner dashboards.",
  },
  {
    id: "apple",
    vendor: "Apple",
    domains: APPLE_PRODUCT_DOMAINS,
    reason: "Apple Search Ads dashboard.",
  },
  {
    id: "criteo",
    vendor: "Criteo",
    domains: CRITEO_PRODUCT_DOMAINS,
    reason: "Advertiser management dashboard.",
  },
  {
    id: "outbrain",
    vendor: "Outbrain",
    domains: OUTBRAIN_PRODUCT_DOMAINS,
    reason: "Amplify and advertiser management dashboards.",
  },
  {
    id: "taboola",
    vendor: "Taboola",
    domains: TABOOLA_PRODUCT_DOMAINS,
    reason: "Ads and Backstage management dashboards.",
  },
  {
    id: "github",
    vendor: "GitHub",
    domains: GITHUB_PRODUCT_DOMAINS,
    reason: "Repository, pull request, issue, and Actions work surfaces.",
  },
  {
    id: "google-workspace",
    vendor: "Google Workspace",
    domains: GOOGLE_WORKSPACE_PRODUCT_DOMAINS,
    reason: "Workspace app surfaces such as Gmail, Drive, Docs, Meet, Calendar, and Admin.",
  },
  {
    id: "developer",
    vendor: "Developer tools",
    domains: DEVELOPER_PRODUCT_DOMAINS,
    reason: "Source hosting, package registry, and container registry work surfaces.",
  },
  {
    id: "work-management",
    vendor: "Work management",
    domains: WORK_MANAGEMENT_PRODUCT_DOMAINS,
    reason: "Project, issue, documentation, and collaboration app surfaces.",
  },
  {
    id: "ci-deploy",
    vendor: "CI and deploy tools",
    domains: CI_DEPLOY_PRODUCT_DOMAINS,
    reason: "Build, deployment, and hosting dashboard surfaces.",
  },
  {
    id: "cloud",
    vendor: "Cloud platforms",
    domains: CLOUD_PRODUCT_DOMAINS,
    reason: "Cloud provider admin consoles and app dashboards.",
  },
  {
    id: "observability",
    vendor: "Observability",
    domains: OBSERVABILITY_PRODUCT_DOMAINS,
    reason: "Monitoring, error tracking, logging, and metrics dashboards.",
  },
  {
    id: "payments",
    vendor: "Payments",
    domains: PAYMENTS_PRODUCT_DOMAINS,
    reason: "Merchant and payment dashboard surfaces.",
  },
  {
    id: "design",
    vendor: "Design tools",
    domains: DESIGN_PRODUCT_DOMAINS,
    reason: "Collaborative design and whiteboard work surfaces.",
  },
]);

export const PRODUCT_SURFACE_GROUPS = Object.freeze(
  Object.fromEntries(PRODUCT_SURFACE_EXCEPTIONS.map((entry) => [entry.id, entry.domains])),
);

export const PRODUCT_SURFACE_DOMAINS = Object.freeze(Object.values(PRODUCT_SURFACE_GROUPS).flat());

export function activeCompatibilityGroups(groupsOff) {
  const off = new Set(Array.isArray(groupsOff) ? groupsOff : []);
  return PRODUCT_SURFACE_EXCEPTIONS.filter(({ id }) => !off.has(id));
}

export function compatibilityDomains(groupsOff) {
  return activeCompatibilityGroups(groupsOff).flatMap(({ domains }) => domains);
}

export function compatibilityGroupFor(hostname, groupsOff) {
  const groups = activeCompatibilityGroups(groupsOff);
  return groups.find(({ domains }) => coveringSite(hostname, domains)) ?? null;
}
