(function () {
  "use strict";

  const { CHECKED_SELECTOR, PRE_HIDDEN_SELECTOR, SCROLL_LOCK_CLASSES } =
    globalThis.mirageContent.selectors;
  const { canServeAs, controlKind, describeControl, isAlreadyOn, normalizeLabel } =
    globalThis.mirageContent.labels;
  const { isCollapsedBySite, isTrustedContainer, isWholePage, survey, visibilityWithin } =
    globalThis.mirageContent.detection;

  const budget = { actions: 12 };

  function isUnsafeNavigationClick(el) {
    const link = el?.closest?.("a[href], area[href]");
    if (!link) return false;
    const href = link.getAttribute("href") || "";
    const target = (link.getAttribute("target") || "").toLowerCase();
    if (target && target !== "_self") return true;
    if (/^(?:javascript:|#|$)/i.test(href)) return false;
    try {
      const url = new URL(href, location.href);
      return url.href !== location.href;
    } catch {
      return true;
    }
  }

  function isSubmitControl(el) {
    const control = el.closest?.("button, input") ?? el;
    return Boolean(control.form) && /^(?:submit|image)$/.test(control.type);
  }

  function submitsWithin(el, container) {
    const { form } = el.closest("button, input");
    return isTrustedContainer(container) && container.contains(form);
  }

  function canActivate(el, container) {
    if (!el || el.disabled || budget.actions <= 0 || isCollapsedBySite(el)) return false;
    if (el.matches(CHECKED_SELECTOR) || isAlreadyOn(el)) return false;
    if (isSubmitControl(el) && !submitsWithin(el, container)) return false;
    return !isUnsafeNavigationClick(el) && !describeControl(el).paid;
  }

  function activate(el) {
    budget.actions--;
    el.click();
  }

  function resolveControl(el, kind) {
    const inner = [
      ...(el.querySelectorAll?.(
        'button:not([disabled]), [role="button"]:not([aria-disabled="true"])',
      ) ?? []),
    ];
    if (inner.length === 0) return el;
    const matching = inner.filter((control) => controlKind(control) === kind);
    if (matching.length === 1) return matching[0];
    return inner.length === 1 && !describeControl(inner[0]).labelled ? inner[0] : null;
  }

  function findControl(candidates, kind, container) {
    const isShown = visibilityWithin(container);
    for (const el of candidates) {
      const control = isShown(el) ? resolveControl(el, kind) : null;
      if (canActivate(control, container)) return control;
    }
    return null;
  }

  function findReject(container) {
    return findControl(survey(container).rejects, "reject", container);
  }

  function findNamedControl(candidates, kind, container) {
    const isShown = visibilityWithin(container);
    return (
      [...candidates].find(
        (el) => canServeAs(el, kind) && isShown(el) && canActivate(el, container),
      ) ?? null
    );
  }

  function findPlatformReject({ element, platform }) {
    if (!platform) return null;
    const refusals = [...element.querySelectorAll("button")].filter(
      (button) => normalizeLabel(button.textContent || "") === platform.plainRefusal,
    );
    const known = platform.reject.flatMap((selector) => [...element.querySelectorAll(selector)]);
    return findNamedControl([...known, ...refusals], "reject", element);
  }

  function findManage({ element, platform }) {
    const labelled = platform?.manage
      ? [...element.querySelectorAll(platform.manage)].filter((el) => controlKind(el) === "manage")
      : [];
    return findNamedControl([...survey(element).manages, ...labelled], "manage", element);
  }

  function holdsOnly(dialog, el) {
    return dialog.textContent.trim() === el.textContent.trim();
  }

  function closeModal(el) {
    const around = el.closest?.("dialog[open]");
    const dialogs = [...el.querySelectorAll("dialog[open]")];
    if (around && (around === el || holdsOnly(around, el))) dialogs.push(around);
    for (const dialog of dialogs) dialog.close();
  }

  function hidePrompt(el) {
    closeModal(el);
    el.style.setProperty("display", "none", "important");
  }

  function hideLeftovers() {
    for (const el of document.querySelectorAll(PRE_HIDDEN_SELECTOR)) {
      if (!isWholePage(el)) hidePrompt(el);
    }
  }

  function pageRoots() {
    return [document.body, document.documentElement].filter(Boolean);
  }

  function overflowOf(el) {
    return document.defaultView.getComputedStyle(el).overflowY;
  }

  function isClipped(el) {
    return /^(?:hidden|clip)$/.test(overflowOf(el));
  }

  function overflowsItself(el) {
    return el.scrollHeight > el.clientHeight + 1;
  }

  function isViewportLocked() {
    const { body, documentElement } = document;
    if (isClipped(documentElement)) return true;
    if (!body || !isClipped(body)) return false;
    return overflowOf(documentElement) === "visible" || overflowsItself(body);
  }

  function isScrollLocked() {
    return (
      isViewportLocked() ||
      pageRoots().some((root) => SCROLL_LOCK_CLASSES.some((name) => root.classList.contains(name)))
    );
  }

  function scrollsInside() {
    const { innerWidth, innerHeight } = document.defaultView;
    let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    while (el && !isWholePage(el)) {
      if (/^(?:auto|scroll)$/.test(overflowOf(el)) && overflowsItself(el)) return true;
      el = el.parentElement;
    }
    return false;
  }

  function isAppShell() {
    return isViewportLocked() && !pageRoots().some(overflowsItself) && scrollsInside();
  }

  function restoreScrolling() {
    for (const root of pageRoots()) root.classList.remove(...SCROLL_LOCK_CLASSES);
    if (isAppShell()) return;
    for (const root of pageRoots()) root.style.overflow = "";
  }

  function unlockScrolling() {
    restoreScrolling();
    if (!isViewportLocked() || !pageRoots().some(overflowsItself)) return;
    for (const root of pageRoots().filter(isClipped)) {
      root.style.setProperty("overflow-x", "clip", "important");
      root.style.setProperty("overflow-y", "visible", "important");
    }
  }

  globalThis.mirageContent.actions = {
    activate,
    findControl,
    findManage,
    findNamedControl,
    findPlatformReject,
    findReject,
    hideLeftovers,
    hidePrompt,
    isScrollLocked,
    isSubmitControl,
    isUnsafeNavigationClick,
    restoreScrolling,
    unlockScrolling,
  };
})();
