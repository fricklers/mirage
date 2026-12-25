import { describeList, describeProtection, onChoose, onStoredChange, send } from "./lib/ui.js";
import { coveringSite } from "./lib/site-policy.js";

const $ = (id) => document.getElementById(id);
const sun = $("sun");
const updateLists = $("update-lists");
const manifest = chrome.runtime.getManifest();

let overview;
let toastTimer;

function toast(message) {
  const box = $("toast");
  box.textContent = message;
  box.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("is-visible"), 3000);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function createRow({ name, onToggle, actions = [] }) {
  const item = element("li");
  const text = element("div", "row-text");
  const detail = element("div", "row-detail");
  text.append(element("div", "row-name", name), detail);
  const buttons = actions.map(({ label }, index) => {
    const button = element("button", "link", label);
    button.type = "button";
    button.setAttribute("aria-label", `${label} ${name}`);
    onChoose(button, () => shown.actions[index].run());
    return button;
  });
  item.append(text, ...buttons);
  const input = element("input", "switch");
  if (onToggle) {
    input.type = "checkbox";
    input.setAttribute("role", "switch");
    input.setAttribute("aria-label", name);
    onChoose(input, () => shown.onToggle(input.checked));
    item.append(input);
  }

  let shown;
  const show = (values) => {
    shown = values;
    detail.textContent = values.detail;
    detail.classList.toggle("is-problem", Boolean(values.problem));
    buttons.forEach((button, index) => (button.hidden = Boolean(values.actions[index].hidden)));
    input.checked = values.checked;
  };
  return { item, show };
}

function createRows(list) {
  const rows = new Map();
  return (all) => {
    const ids = new Set(all.map(({ id }) => id));
    for (const [id, { item }] of rows) {
      if (ids.has(id)) continue;
      item.remove();
      rows.delete(id);
    }
    all.forEach((values, index) => {
      if (!rows.has(values.id)) rows.set(values.id, createRow(values));
      const { item, show } = rows.get(values.id);
      show(values);
      if (list.children[index] !== item) list.insertBefore(item, list.children[index]);
    });
  };
}

const showLists = createRows($("lists"));
const showSites = createRows($("sites"));
const showGroups = createRows($("groups"));
const showRules = createRows($("rules"));

async function save(type, payload, done) {
  const response = await send(type, payload);
  toast(
    response.ok
      ? typeof done === "function"
        ? done(response)
        : done
      : `Could not save that: ${response.error}`,
  );
  await loadAll();
  return response.ok;
}

function describeException(site, { allowlist, cookieAllowlist }) {
  const own = [
    allowlist.includes(site) && "Ads",
    cookieAllowlist.includes(site) && "Cookie banners",
  ].filter(Boolean);
  const inherited = [
    ["Ads", allowlist],
    ["Cookie banners", cookieAllowlist],
  ].flatMap(([name, sites]) => {
    const entry = coveringSite(site, sites);
    return entry && !own.includes(name) ? [`${name} shown because of ${entry}`] : [];
  });
  const shown = own.length === 2 ? "Ads and cookie banners shown" : `${own[0]} shown`;
  return [shown, ...inherited].join(". ");
}

async function loadOverview() {
  overview = await send("GET_OVERVIEW");
  sun.disabled = !overview.ok;
  if (!overview.ok) {
    document.body.dataset.state = "off";
    $("status").textContent = "Mirage is not responding";
    $("hint").textContent = "Reload this page to try again.";
    $("problems").hidden = true;
    return;
  }
  document.body.dataset.state = overview.active ? "on" : "off";
  const { status, problems, canRetry, hasUnusableRules } = describeProtection(overview);
  $("retry").hidden = !canRetry;
  $("see-rules").hidden = !hasUnusableRules;
  $("status").textContent = status;
  $("problems").hidden = problems.length === 0;
  $("problem-list").replaceChildren(...problems.map((problem) => element("li", "", problem)));
  $("hint").textContent = overview.active ? "Turn off everywhere" : "Turn Mirage on";

  const sites = [...new Set([...overview.allowlist, ...overview.cookieAllowlist])].sort();
  $("sites-empty").hidden = sites.length > 0;
  showSites(
    sites.map((site) => {
      const ads = overview.allowlist.includes(site);
      const cookies = overview.cookieAllowlist.includes(site);
      return {
        id: site,
        name: site,
        detail: describeException(site, overview),
        actions: [
          {
            label: "Remove",
            run: async () => {
              const results = [];
              if (ads) results.push(await send("REMOVE_FROM_ALLOWLIST", { domain: site }));
              if (cookies) results.push(await send("COOKIE_BLOCK_SITE", { domain: site }));
              const failed = results.find((result) => !result.ok);
              toast(failed ? `Could not save that: ${failed.error}` : `${site} removed`);
              await loadOverview();
            },
          },
        ],
      };
    }),
  );

  showGroups(
    overview.productSurfaceExceptions.map((group) => ({
      id: group.id,
      name: group.vendor,
      detail: `${group.reason} ${group.domains.join(", ")}`,
      checked: group.active,
      onToggle: (value) =>
        save(
          "SET_COMPATIBILITY_GROUP_ACTIVE",
          { id: group.id, active: value },
          `${group.vendor}: ads are ${value ? "left alone" : "now blocked"}`,
        ),
    })),
  );
}

async function loadLists() {
  const response = await send("GET_FILTER_LISTS");
  if (!response.ok) return [];
  showLists(
    response.lists.map((list) => {
      const { text, problem } = describeList(list);
      return {
        id: list.id,
        name: list.name,
        detail: text,
        problem,
        checked: list.active,
        onToggle: (value) =>
          save(
            "SET_FILTER_LIST_ACTIVE",
            { id: list.id, active: value },
            `${list.name} turned ${value ? "on" : "off"}`,
          ),
        actions: list.builtIn
          ? []
          : [
              { label: "Update", hidden: !list.active, run: () => update(list.id) },
              {
                label: "Remove",
                run: async () => {
                  if (!confirm(`Remove ${list.name}?`)) return;
                  await save("REMOVE_FILTER_LIST", { id: list.id }, `${list.name} removed`);
                },
              },
            ],
      };
    }),
  );
  return response.lists;
}

async function loadRules() {
  const response = await send("GET_CUSTOM_RULES");
  if (!response.ok) return;
  const actions = { block: "Blocked", allow: "Allowed", redirect: "Sent to" };
  showRules(
    response.rules.map((rule) => ({
      id: rule.id,
      name: rule.pattern,
      detail:
        rule.invalid ||
        [actions[rule.type], rule.redirectUrl, rule.description && `(${rule.description})`]
          .filter(Boolean)
          .join(" "),
      problem: Boolean(rule.invalid),
      checked: rule.active,
      onToggle: (value) =>
        save(
          "SET_CUSTOM_RULE_ACTIVE",
          { id: rule.id, active: value },
          `Rule turned ${value ? "on" : "off"}`,
        ),
      actions: [
        {
          label: "Remove",
          run: async () => {
            if (!confirm(`Remove the rule ${rule.pattern}?`)) return;
            await save("DELETE_CUSTOM_RULE", { id: rule.id }, "Rule removed");
          },
        },
      ],
    })),
  );
}

function loadAll() {
  return Promise.all([loadOverview(), loadLists(), loadRules()]);
}

async function update(id) {
  const response = await send("SYNC_FILTER_LISTS", { id });
  if (!response.ok) {
    toast(`Could not update: ${response.error}`);
    return;
  }
  const failed = (await loadLists()).some(
    (list) => list.active && (id ? list.id === id : list.builtIn) && describeList(list).problem,
  );
  toast(failed ? "Some lists could not be updated" : "Up to date");
}

onChoose(updateLists, async () => {
  updateLists.textContent = "Updating";
  await update();
  updateLists.textContent = "Update now";
});

$("list-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const name = $("list-name").value.trim();
  const added = await save(
    "ADD_FILTER_LIST",
    { name, url: $("list-url").value.trim() },
    `${name} added`,
  );
  if (!added) return;
  form.reset();
  form.closest("details").open = false;
});

$("rule-type").addEventListener("change", () => {
  const redirect = $("rule-type").value === "redirect";
  $("rule-target-field").hidden = !redirect;
  $("rule-target").required = redirect;
});

$("rule-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const ruleType = $("rule-type").value;
  const payload = { pattern: $("rule-pattern").value.trim(), ruleType };
  if (ruleType === "redirect") payload.redirectUrl = $("rule-target").value.trim();
  if (!(await save("ADD_CUSTOM_RULE", payload, "Rule added"))) return;
  form.reset();
  $("rule-type").dispatchEvent(new Event("change"));
  form.closest("details").open = false;
});

$("source").href = manifest.homepage_url;
$("report").href = `${manifest.homepage_url}/issues`;
$("version").textContent = `Version ${manifest.version}`;

onStoredChange("protection", loadOverview);
onStoredChange("filterListsConfig", loadLists);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) loadAll();
});
await loadAll();

onChoose(sun, () => {
  const active = !overview.active;
  return save("SET_ACTIVE", { value: active }, ({ protection }) =>
    protection.state === "off"
      ? "Mirage is off. Reload open pages to see their ads."
      : describeProtection({ active, protection }).status,
  );
});

onChoose($("retry"), () =>
  save(
    "RETRY_PROTECTION",
    {},
    ({ protection }) => describeProtection({ active: overview.active, protection }).status,
  ),
);
