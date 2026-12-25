(function () {
  "use strict";

  const {
    ACTION_SELECTOR,
    FIXED_CONTROL_SELECTOR,
    PLATFORM_REJECT_SELECTORS,
    PLATFORM_SAVE_SELECTOR,
    PREFERENCES_PANEL_SELECTOR,
    SWITCH_SELECTOR,
    TOGGLE_CLASS_SELECTOR,
    UNREADABLE_CHOICE_SELECTOR,
  } = globalThis.mirageContent.selectors;
  const {
    ACCEPT_PATTERNS,
    controlKind,
    isNecessaryName,
    isPurposeName,
    labelledByText,
    normalizeLabel,
  } = globalThis.mirageContent.labels;
  const { isTrustedContainer, isVisible, isWholePage, survey } = globalThis.mirageContent.detection;
  const {
    activate,
    findControl,
    findNamedControl,
    findReject,
    isSubmitControl,
    isUnsafeNavigationClick,
  } = globalThis.mirageContent.actions;
  const { createStateMachine } = globalThis.mirageContent;

  const FLOW_TRANSITIONS = Object.freeze({
    opening: ["clearing", "abandoned"],
    clearing: ["confirming", "finished", "abandoned"],
    confirming: ["clearing", "finished", "abandoned"],
    finished: [],
    abandoned: [],
  });

  const PREFERENCES_FIRST_CHECK_MS = 800;

  const PREFERENCES_RECHECK_MS = 600;

  const MAX_PREFERENCES_CHECKS = 6;

  function findPreferencesPanels() {
    return [...document.querySelectorAll(PREFERENCES_PANEL_SELECTOR)].filter(
      (el) => !isWholePage(el),
    );
  }

  function findOpenedPanel(container, openBefore) {
    const opened = findPreferencesPanels().filter(
      (panel) => isTrustedContainer(panel) || !openBefore.has(panel),
    );
    return [...opened, container].find(
      (panel) =>
        panel.isConnected && isVisible(panel) && panel.querySelector(SWITCH_SELECTOR) !== null,
    );
  }

  function findPanelReject(panel) {
    const known = panel.querySelectorAll(PLATFORM_REJECT_SELECTORS.join(", "));
    return findNamedControl(known, "reject", panel) ?? findReject(panel);
  }

  function findConfirmedSave(panel, switches) {
    if (!areAllChoicesOff(panel, switches)) return null;
    const known = panel.querySelectorAll(PLATFORM_SAVE_SELECTOR);
    return (
      findNamedControl(known, "save", panel) ?? findControl(survey(panel).saves, "save", panel)
    );
  }

  function startPreferencesFlow({ control, container, schedule, onFinished, onAbandoned }) {
    const openBefore = new Set(findPreferencesPanels().filter((panel) => panel.offsetHeight > 0));
    const changed = new Set();
    let checks = 0;
    const flow = createStateMachine({
      name: "consent preferences",
      initial: "opening",
      transitions: FLOW_TRANSITIONS,
      onEnter({ to, detail }) {
        if (to === "finished") {
          activate(detail);
          onFinished();
        }
        if (to === "abandoned") onAbandoned(detail);
      },
    });

    const advance = (panel) => {
      if (flow.is("opening")) flow.moveTo("clearing");
      const reject = findPanelReject(panel);
      if (reject) {
        flow.moveTo("finished", reject);
        return;
      }
      const switches = readSwitches(panel);
      if (turnOffChoices(panel, switches, changed) > 0) {
        if (flow.is("confirming")) flow.moveTo("clearing");
        return;
      }
      if (flow.is("clearing")) flow.moveTo("confirming");
      const save = findConfirmedSave(panel, switches);
      if (save) flow.moveTo("finished", save);
    };

    const check = () => {
      checks++;
      const panel = findOpenedPanel(container, openBefore);
      const isPaid = Boolean(panel) && survey(panel).isPayOrConsent;
      if (panel && !isPaid) advance(panel);
      if (flow.isFinished) return;
      if (isPaid || checks >= MAX_PREFERENCES_CHECKS) flow.moveTo("abandoned", panel);
      else schedule(check, PREFERENCES_RECHECK_MS);
    };

    activate(control);
    schedule(check, PREFERENCES_FIRST_CHECK_MS);
  }

  const MAX_LOCKED_NAME_LENGTH = 80;

  const SWITCH_MARK = "\uFFFC";

  const OPTIONAL_PURPOSE_RE =
    /marketing|advert|analy|statist|personali|performance|social|partner|vendor|target|preferen/i;

  const OBJECTION_NAME_RE = /^(?:i )?(?:object|opt out|do not|don't|reject|decline|refuse)\b/;

  function readSwitch(el) {
    if (el.matches('input[type="checkbox"]')) {
      if (el.indeterminate) return "mixed";
      return el.checked ? "on" : "off";
    }
    const value = el.getAttribute("aria-checked") ?? el.getAttribute("aria-pressed");
    if (value === "true") return "on";
    return value === "false" ? "off" : "unknown";
  }

  function countSwitches(switches, panel) {
    const counts = new Map();
    for (const el of switches) {
      for (let node = el.parentElement; node && node !== panel; node = node.parentElement) {
        counts.set(node, (counts.get(node) ?? 0) + 1);
      }
    }
    return counts;
  }

  function findSwitchRow(el, counts) {
    let row = el;
    while (counts.get(row.parentElement) === 1) row = row.parentElement;
    return row;
  }

  function isKnownAction(el) {
    return el.matches(ACTION_SELECTOR) && controlKind(el) !== "unknown";
  }

  function visibleText(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    if (node.matches(SWITCH_SELECTOR)) return SWITCH_MARK;
    const { display } = document.defaultView.getComputedStyle(node);
    if (display === "none" || node.localName === "br" || isKnownAction(node)) return " ";
    const text = [...node.childNodes].map(visibleText).join("");
    return display === "inline" ? text : ` ${text} `;
  }

  function textsToward(el, step) {
    const texts = [];
    for (let node = el[step]; node; node = node[step]) {
      const text = visibleText(node);
      texts.push(text);
      if (text.includes(SWITCH_MARK)) break;
    }
    return texts;
  }

  function textBeside(el) {
    const before = textsToward(el, "previousSibling").toReversed().join("");
    const after = textsToward(el, "nextSibling").join("");
    return `${before.split(SWITCH_MARK).at(-1)} ${after.split(SWITCH_MARK)[0]}`;
  }

  function switchNames(el, row) {
    return [
      labelledByText(el),
      el.getAttribute("aria-label") || "",
      ...[...(el.labels ?? [])].map((label) => label.textContent),
      el.textContent,
      row === el ? textBeside(el) : visibleText(row).replaceAll(SWITCH_MARK, " "),
    ]
      .filter((text) => /[\p{L}\p{N}]/u.test(text))
      .map(normalizeLabel);
  }

  function nameMeaning(name) {
    if (isNecessaryName(name)) return "necessary";
    const purpose = name.replace(OBJECTION_NAME_RE, "");
    if (!isPurposeName(purpose)) return "unknown";
    if (purpose === name) return "consent";
    return ACCEPT_PATTERNS.test(name) ? "unknown" : "objection";
  }

  function agreedMeaning(names) {
    const [meaning, ...others] = new Set(names.map(nameMeaning));
    return others.length === 0 ? meaning : "unknown";
  }

  function readSwitches(panel) {
    const switches = [...panel.querySelectorAll(SWITCH_SELECTOR)];
    const counts = countSwitches(switches, panel);
    return switches.map((el) => {
      const names = switchNames(el, findSwitchRow(el, counts));
      return { el, names, meaning: agreedMeaning(names) };
    });
  }

  function readChoice({ el, meaning }) {
    const state = readSwitch(el);
    if (meaning === "objection" && state === "on") return "off";
    return meaning === "consent" ? state : "unknown";
  }

  function findOptionalSwitches(switches) {
    return switches.filter(
      ({ el, meaning }) =>
        isAdjustable(el) && !(meaning === "necessary" && readSwitch(el) === "on"),
    );
  }

  function belongsToReadableControl(el) {
    return Boolean(
      el.closest(`${SWITCH_SELECTOR}, [aria-expanded], [aria-haspopup]`) ||
      el.querySelector(`${SWITCH_SELECTOR}, ${TOGGLE_CLASS_SELECTOR}`) ||
      el.closest("label")?.control?.matches(SWITCH_SELECTOR) ||
      [...el.parentElement.children].some((sibling) => sibling.matches(SWITCH_SELECTOR)),
    );
  }

  function isAdjustable(el) {
    return !el.matches(FIXED_CONTROL_SELECTOR);
  }

  function hasUnreadableChoice(panel) {
    return (
      [...panel.querySelectorAll(UNREADABLE_CHOICE_SELECTOR)].some(isAdjustable) ||
      [...panel.querySelectorAll(TOGGLE_CLASS_SELECTOR)].some(
        (el) => isAdjustable(el) && !belongsToReadableControl(el),
      )
    );
  }

  function hasLockedOptionalSwitch(switches) {
    return switches.some(
      ({ el, names }) =>
        !isAdjustable(el) &&
        readSwitch(el) !== "off" &&
        names.some((name) => OPTIONAL_PURPOSE_RE.test(name.slice(0, MAX_LOCKED_NAME_LENGTH))),
    );
  }

  function areAllChoicesOff(panel, switches) {
    if (switches.length === 0) return false;
    if (hasUnreadableChoice(panel) || hasLockedOptionalSwitch(switches)) return false;
    return findOptionalSwitches(switches).every((choice) => readChoice(choice) === "off");
  }

  function turnOffChoices(panel, switches, changed) {
    let changes = 0;
    for (const choice of findOptionalSwitches(switches)) {
      const { el } = choice;
      const outer = el.parentElement.closest(SWITCH_SELECTOR);
      if (outer && panel.contains(outer)) continue;
      if (changed.has(el) || readChoice(choice) !== "on") continue;
      if (isSubmitControl(el) || isUnsafeNavigationClick(el)) continue;
      changed.add(el);
      el.click();
      changes++;
    }
    return changes;
  }

  globalThis.mirageContent.preferences = { startPreferencesFlow };
})();
