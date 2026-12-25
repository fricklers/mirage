(async function () {
  "use strict";

  const hostname = location.hostname.replace(/^www\./, "");

  const { cookieAllowlist = [], active } = await chrome.storage.local.get([
    "cookieAllowlist",
    "active",
  ]);
  if (active === false) return;
  if (Array.isArray(cookieAllowlist) && cookieAllowlist.includes(hostname)) return;

  const { createStateMachine } = globalThis.mirageContent;
  const {
    canHide,
    containerRole,
    forgetSurveys,
    hasFrame,
    hasShownControls,
    innermost,
    isGone,
    isPageLevelConsent,
    isPreHidden,
    isVisible,
    survey,
  } = globalThis.mirageContent.detection;
  const {
    WATCHED_CHANGES,
    absorbMutations,
    findFloatingBars,
    findPreHiddenAreas,
    findPrompts,
    forgetTracked,
    hasProbablePrompt,
    startTracking,
  } = globalThis.mirageContent.tracking;
  const {
    activate,
    findManage,
    findPlatformReject,
    findReject,
    hideLeftovers,
    hidePrompt,
    isScrollLocked,
    restoreScrolling,
    unlockScrolling,
  } = globalThis.mirageContent.actions;
  const { startPreferencesFlow } = globalThis.mirageContent.preferences;

  const TRANSITIONS = Object.freeze({
    detecting: ["identified", "absent"],
    identified: ["rejecting", "hidden", "unsupported", "detecting"],
    rejecting: ["verifying", "identified", "hidden"],
    verifying: ["rejected", "hidden", "unsupported"],
    rejected: [],
    hidden: [],
    unsupported: [],
    absent: [],
  });

  const DETECTION_WINDOW_MS = 15000;
  const COALESCE_MS = 100;
  const MAX_STRANDED_CHECKS = 3;
  const FALLBACK_DELAY_MS = 2000;
  const VERIFICATION_DELAYS_MS = [100, 400, 500, 1000, 1000];
  const FRAME_POLL_MS = 250;
  const FRAME_WINDOW_MS = 8000;
  const SCROLL_RECHECK_DELAYS_MS = [1000, 3000];

  const API_ANSWER_MS = 3000;
  const API_REQUEST_TRANSITIONS = Object.freeze({
    waiting: ["called", "unavailable", "expired"],
    called: [],
    unavailable: [],
    expired: [],
  });

  const RECHECK_TRANSITIONS = Object.freeze({ idle: ["scheduled"], scheduled: ["idle"] });

  const timers = new Set();
  const detectionWindow = createStateMachine({
    name: "consent detection window",
    initial: "open",
    transitions: { open: ["closed"], closed: [] },
    onEnter: endDetection,
  });
  const budget = { apiRequests: 1, looksBeforeApi: 1 };
  const patience = { delays: [500, 500, 1000, 2000, 2500, 2500], strandedChecks: 0 };

  function schedule(callback, delay) {
    const id = setTimeout(() => {
      timers.delete(id);
      callback();
    }, delay);
    timers.add(id);
  }

  const lifecycle = createStateMachine({
    name: "consent lifecycle",
    initial: "detecting",
    transitions: TRANSITIONS,
    onEnter: enter,
  });
  globalThis.mirageContent.lifecycle = lifecycle;

  const entryActions = {
    identified: () => schedule(fallBack, FALLBACK_DELAY_MS),
    rejecting(action) {
      restoreScrolling();
      perform(action);
    },
    verifying: (prompt) => verify(prompt, 0),
    rejected: restoreScrolling,
    hidden: hide,
  };

  function enter({ to, detail }) {
    if (lifecycle.isFinished) stop();
    entryActions[to]?.(detail);
  }

  function stop() {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    observer.disconnect();
    forgetSurveys();
    forgetTracked();
  }

  function hide(elements) {
    for (const el of elements) hidePrompt(el);
    hideLeftovers();
    unlockScrolling();
    for (const delay of SCROLL_RECHECK_DELAYS_MS) {
      setTimeout(() => {
        if (isScrollLocked()) unlockScrolling();
      }, delay);
    }
  }

  function asksInFrame(prompt) {
    return Boolean(prompt.platform?.usesFrames) && hasFrame(prompt);
  }

  function isActionable(prompt) {
    if (isPageLevelConsent()) return findReject(prompt.element) !== null;
    return hasShownControls(prompt) || asksInFrame(prompt);
  }

  function findApiPrompt(prompts) {
    if (budget.apiRequests <= 0) return null;
    return prompts.find((prompt) => prompt.platform?.hasApi && !asksInFrame(prompt));
  }

  function chooseAction(prompts) {
    if (!isPageLevelConsent()) {
      const paid = prompts.filter(({ element }) => survey(element).isPayOrConsent);
      if (paid.length > 0) return { type: "hide", elements: findHideable([innermost(paid)]) };
    }
    const apiPrompt = findApiPrompt(prompts);
    if (apiPrompt) {
      if (hasShownControls(apiPrompt, 2) || budget.looksBeforeApi <= 0) {
        return { type: "api", prompt: apiPrompt };
      }
      budget.looksBeforeApi--;
      return null;
    }
    for (const prompt of prompts) {
      const control = findPlatformReject(prompt);
      if (control) return { type: "control", prompt, control };
    }
    const rejectable = innermost(prompts.filter(({ element }) => findReject(element)));
    if (rejectable) {
      return { type: "control", prompt: rejectable, control: findReject(rejectable.element) };
    }
    if (isPageLevelConsent()) return null;
    const manageable = innermost(prompts.filter(canOpenPreferences));
    if (manageable) {
      return { type: "preferences", prompt: manageable, control: findManage(manageable) };
    }
    const framed = prompts.find(asksInFrame);
    return framed ? { type: "frame", prompt: framed } : null;
  }

  function canOpenPreferences(prompt) {
    if (prompt.isUnnamedBar) return false;
    const isNamed = containerRole(prompt.element) !== "none" && isVisible(prompt.element);
    return (isNamed || hasShownControls(prompt, 2)) && findManage(prompt) !== null;
  }

  function act(action) {
    if (action.type === "hide") finishWithoutChoice(action.elements);
    else lifecycle.moveTo("rejecting", action);
  }

  function findHideable(prompts) {
    return [...prompts.map(({ element }) => element).filter(canHide), ...findFloatingBars()];
  }

  function finishWithoutChoice(elements) {
    if (elements.length > 0) lifecycle.moveTo("hidden", elements);
    else lifecycle.moveTo("unsupported");
  }

  async function askForApiReject(platform) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "CONSENT_API_REJECT",
        platform: platform.id,
      });
      return response?.ok && response.called ? "called" : "unavailable";
    } catch {
      return "unavailable";
    }
  }

  function requestApiReject(prompt) {
    budget.apiRequests--;
    const request = createStateMachine({
      name: "consent API request",
      initial: "waiting",
      transitions: API_REQUEST_TRANSITIONS,
      onEnter({ to }) {
        if (!lifecycle.is("rejecting")) return;
        if (to !== "unavailable") {
          lifecycle.moveTo("verifying", prompt);
          return;
        }
        lifecycle.moveTo("identified");
        look();
      },
    });
    const answer = (state) => {
      if (request.is("waiting")) request.moveTo(state);
    };
    askForApiReject(prompt.platform).then(answer);
    schedule(() => answer("expired"), API_ANSWER_MS);
  }

  function perform({ type, prompt, control }) {
    if (type === "api") requestApiReject(prompt);
    if (type === "control") {
      activate(control);
      lifecycle.moveTo("verifying", prompt);
    }
    if (type === "preferences") {
      startPreferencesFlow({
        control,
        container: prompt.element,
        schedule,
        onFinished: () => lifecycle.moveTo("verifying", prompt),
        onAbandoned: (panel) => lifecycle.moveTo("hidden", [panel, prompt.element].filter(Boolean)),
      });
    }
    if (type === "frame") awaitFrame(prompt, FRAME_WINDOW_MS / FRAME_POLL_MS);
  }

  function awaitFrame(prompt, checksLeft) {
    if (isGone(prompt)) lifecycle.moveTo("verifying", prompt);
    else if (checksLeft === 0) lifecycle.moveTo("hidden", [prompt.element]);
    else schedule(() => awaitFrame(prompt, checksLeft - 1), FRAME_POLL_MS);
  }

  function nameOf(el) {
    return [el.localName, el.getAttribute("id"), el.getAttribute("class")].join("|");
  }

  function isReplaced({ element, platform }) {
    return findPrompts().some(
      (other) =>
        other.element !== element &&
        isActionable(other) &&
        ((platform && other.platform === platform) || nameOf(other.element) === nameOf(element)),
    );
  }

  function verify(prompt, check) {
    schedule(() => {
      if (isGone(prompt) && !isReplaced(prompt)) lifecycle.moveTo("rejected");
      else if (check + 1 < VERIFICATION_DELAYS_MS.length) verify(prompt, check + 1);
      else if (isPageLevelConsent()) lifecycle.moveTo("unsupported");
      else lifecycle.moveTo("hidden", [prompt.element]);
    }, VERIFICATION_DELAYS_MS[check]);
  }

  function evaluate() {
    if (!lifecycle.is("detecting", "identified")) return;
    const prompts = findPrompts().filter(isActionable);
    if (prompts.length === 0) return;
    if (lifecycle.is("detecting")) lifecycle.moveTo("identified");
    const action = chooseAction(prompts);
    if (action) act(action);
  }

  function fallBack() {
    if (!lifecycle.is("identified")) return;
    const prompts = findPrompts().filter(isActionable);
    if (prompts.length === 0) {
      lifecycle.moveTo("detecting");
      endDetection();
      return;
    }
    const preHidden = prompts.filter(({ element }) => isPreHidden(element));
    finishWithoutChoice(findHideable(preHidden));
  }

  function endDetection() {
    if (lifecycle.is("detecting") && detectionWindow.is("closed")) lifecycle.moveTo("absent");
  }

  function createRecheck(name, run) {
    const recheck = createStateMachine({
      name,
      initial: "idle",
      transitions: RECHECK_TRANSITIONS,
    });
    return (delay) => {
      if (!recheck.is("idle")) return;
      recheck.moveTo("scheduled");
      schedule(() => {
        recheck.moveTo("idle");
        run();
      }, delay);
    };
  }

  function isDeciding() {
    return lifecycle.is("detecting", "identified");
  }

  const recheckSoon = createRecheck("consent recheck after a change", look);

  const recheckLater = createRecheck("consent recheck of a probable prompt", () => {
    hideStranded();
    look();
  });

  function look() {
    evaluate();
    if (isDeciding() && patience.delays.length > 0 && hasProbablePrompt()) {
      recheckLater(patience.delays.shift());
    }
  }

  function hideStranded() {
    if (!lifecycle.is("detecting") || !isScrollLocked()) return;
    const stranded = findPreHiddenAreas();
    if (stranded.length === 0) return;
    patience.strandedChecks++;
    if (patience.strandedChecks < MAX_STRANDED_CHECKS) return;
    lifecycle.moveTo("identified");
    finishWithoutChoice(stranded);
  }

  const observer = new MutationObserver((records) => {
    if (absorbMutations(records) && isDeciding()) recheckSoon(COALESCE_MS);
  });

  observer.observe(document.documentElement, WATCHED_CHANGES);
  schedule(() => detectionWindow.moveTo("closed"), DETECTION_WINDOW_MS);
  startTracking();
  look();
})();
