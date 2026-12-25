(async function () {
  "use strict";

  if (window.top === window || !/[?&]message_id=/.test(location.search)) return;

  const POLL_MS = 250;
  const MAX_POLLS = 60;
  const OPTIONS_AFTER_POLLS = 6;
  const REJECT_SELECTOR = ".sp_choice_type_13, .sp_choice_type_REJECT_ALL";
  const OPTIONS_SELECTOR = ".sp_choice_type_12";
  const CHOICE_SELECTOR = 'button, a, [role="button"]';

  const { createStateMachine } = globalThis.mirageContent;
  const { canServeAs, describeControl, isAlreadyOn } = globalThis.mirageContent.labels;

  const TRANSITIONS = Object.freeze({
    looking: ["closing", "optionsOpen", "leftAlone", "gaveUp"],
    optionsOpen: ["closing", "leftAlone", "gaveUp"],
    closing: ["done", "leftAlone", "gaveUp"],
    done: [],
    leftAlone: [],
    gaveUp: [],
  });

  function describeChoices() {
    return [...document.querySelectorAll(CHOICE_SELECTOR)].map(describeControl);
  }

  let answer;
  try {
    answer = await chrome.runtime.sendMessage({ type: "GET_CONSENT_HANDLING" });
  } catch (err) {
    console.debug("[Mirage] left the consent frame alone:", err?.message || err);
    return;
  }
  if (!answer?.ok || !answer.handle) return;

  const frame = createStateMachine({
    name: "Sourcepoint frame",
    initial: "looking",
    transitions: TRANSITIONS,
  });
  const budget = { polls: MAX_POLLS };

  function useReject(reject) {
    if (isAlreadyOn(reject) || !canServeAs(reject, "reject")) {
      frame.moveTo("leftAlone");
      return;
    }
    frame.moveTo("closing");
    reject.click();
  }

  function openOptions() {
    const options = document.querySelector(OPTIONS_SELECTOR);
    const isPaid = describeChoices().some(({ paid }) => paid);
    if (isPaid || (options && !canServeAs(options, "manage"))) {
      frame.moveTo("leftAlone");
      return;
    }
    if (!options) return;
    frame.moveTo("optionsOpen");
    options.click();
  }

  function look() {
    budget.polls--;
    const reject = document.querySelector(REJECT_SELECTOR);
    if (describeChoices().some(({ paidRefusal }) => paidRefusal)) frame.moveTo("leftAlone");
    else if (frame.is("closing")) {
      if (!reject) frame.moveTo("done");
    } else if (reject) useReject(reject);
    else if (frame.is("looking") && budget.polls <= MAX_POLLS - OPTIONS_AFTER_POLLS) openOptions();
    if (frame.isFinished) return;
    if (budget.polls > 0) setTimeout(look, POLL_MS);
    else frame.moveTo("gaveUp");
  }

  setTimeout(look, POLL_MS);
})();
