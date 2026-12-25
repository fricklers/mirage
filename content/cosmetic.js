(async function () {
  "use strict";

  const PASS_INTERVAL_MS = 300;
  const PASS_BUDGET_MS = 50;
  const PAGE_BUDGET_MS = 10000;
  const hidden = new Map();

  function selectFrom(root, selector) {
    if (root === document) return document.querySelectorAll(selector);
    return root.querySelectorAll(`:scope ${selector}`);
  }

  function matchesStep(element, step, deadline) {
    if (performance.now() > deadline) throw new Error("the page is too large for this rule");
    if (step.type === "text") return element.textContent.includes(step.value);
    if (step.type === "regex") {
      step.pattern ??= new RegExp(step.source, step.flags);
      return step.pattern.test(element.textContent.trim());
    }
    return step.alternatives.some((steps) => runSteps(element, steps, deadline).length > 0);
  }

  function runSteps(root, steps, deadline) {
    let elements = [root];
    for (const step of steps) {
      elements =
        step.type === "css"
          ? [...new Set(elements.flatMap((element) => [...selectFrom(element, step.selector)]))]
          : elements.filter((element) => matchesStep(element, step, deadline));
      if (elements.length === 0) break;
    }
    return elements;
  }

  function hide(element) {
    if (hidden.has(element)) return;
    const original = {
      attribute: element.getAttribute("style"),
      value: element.style.getPropertyValue("display"),
      priority: element.style.getPropertyPriority("display"),
    };
    element.style.setProperty("display", "none", "important");
    hidden.set(element, { ...original, written: element.getAttribute("style") });
  }

  function restore(element) {
    const { attribute, value, priority, written } = hidden.get(element);
    hidden.delete(element);
    if (element.getAttribute("style") !== written) {
      element.style.setProperty("display", value, priority);
    } else if (attribute === null) element.removeAttribute("style");
    else element.setAttribute("style", attribute);
  }

  function applyProceduralFilters(filters, deadline, readsStyle) {
    const matched = new Set();
    const uncovered = readsStyle ? [...hidden.keys()] : [];
    for (const element of uncovered) restore(element);
    let isComplete = true;
    for (const filter of filters) {
      try {
        for (const steps of filter) {
          for (const element of runSteps(document, steps, deadline)) matched.add(element);
        }
      } catch (err) {
        filters.delete(filter);
        console.debug("[Mirage] skipped procedural filter:", err?.message || err);
      }
      if (performance.now() > deadline) {
        filters.delete(filter);
        isComplete = false;
        break;
      }
    }
    if (isComplete) {
      for (const element of hidden.keys()) {
        if (!matched.has(element)) restore(element);
      }
    } else {
      for (const element of uncovered) matched.add(element);
    }
    for (const element of matched) hide(element);
    return isComplete;
  }

  function watchProceduralFilters(filters, attributes) {
    const pass = globalThis.mirageContent.createStateMachine({
      name: "text rule pass",
      initial: "running",
      transitions: {
        running: ["idle", "stopped"],
        idle: ["scheduled"],
        scheduled: ["running"],
        stopped: [],
      },
    });
    let spentMs = 0;
    const run = () => {
      const started = performance.now();
      const isComplete = applyProceduralFilters(
        filters,
        started + PASS_BUDGET_MS,
        attributes.includes("style"),
      );
      observer.takeRecords();
      spentMs += performance.now() - started;
      if (spentMs > PAGE_BUDGET_MS) {
        pass.moveTo("stopped");
        observer.disconnect();
        return;
      }
      pass.moveTo("idle");
      if (!isComplete) schedule();
    };
    const schedule = () => {
      if (!pass.is("idle")) return;
      pass.moveTo("scheduled");
      setTimeout(() => {
        pass.moveTo("running");
        run();
      }, PASS_INTERVAL_MS);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: attributes,
    });
    run();
  }

  try {
    const response = await chrome.runtime.sendMessage({ type: "APPLY_COSMETIC_FILTERS" });
    if (response?.procedural?.length > 0) {
      watchProceduralFilters(new Set(response.procedural), response.attributes);
    }
  } catch (err) {
    console.debug("[Mirage] cosmetic filters unavailable:", err?.message || err);
  }
})();
