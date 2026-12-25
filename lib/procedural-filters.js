const TEXT_OPERATOR_RE = /^:(?:has-text|-abp-contains)\(/;
const REGEX_ARGUMENT_RE = /^\/(.+)\/([imsu]*)$/;
const PROCEDURAL_RE = /:(?:has-text|-abp-contains)\(/;
const MAX_REGEX_LENGTH = 500;
const MAX_OPTIONAL_PARTS = 5;
const RELATIVE_START_RE = /^\s*[>\s]/;
const ATTRIBUTE_RE =
  /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|(?<mark>[.#])|\[\s*(?<name>[^\s=~|^$*\]]+)/g;
const ATTRIBUTE_OF_MARK = Object.freeze({ ".": "class", "#": "id" });

export function isProceduralSelector(selector) {
  return PROCEDURAL_RE.test(selector);
}

function closingParen(text, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (char === "\\") i++;
    else if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"') quote = char;
    else if (char === "(") depth++;
    else if (char === ")" && --depth === 0) return i;
  }
  return -1;
}

function isCheapRegex(source) {
  const bare = source.replace(/\\[^1-9k]/g, "");
  const count = (quantifiers) => bare.match(quantifiers)?.length ?? 0;
  return (
    source.length <= MAX_REGEX_LENGTH &&
    !/\)[*+]|\\/.test(bare) &&
    count(/[*+]/g) <= 1 &&
    count(/(?<!\()\?/g) <= MAX_OPTIONAL_PARTS
  );
}

function compileText(argument) {
  const regex = argument.match(REGEX_ARGUMENT_RE);
  if (!regex) return argument.length > 0 ? { type: "text", value: argument } : null;
  if (!isCheapRegex(regex[1])) return null;
  try {
    void new RegExp(regex[1], regex[2]);
  } catch {
    return null;
  }
  return { type: "regex", source: regex[1], flags: regex[2] };
}

function splitAlternatives(selector) {
  const parts = [];
  let brackets = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (char === "\\") i++;
    else if (char === "(") {
      i = closingParen(selector, i);
      if (i === -1) return null;
    } else if (char === "[") brackets++;
    else if (char === "]") brackets--;
    else if (char === "," && brackets === 0) {
      parts.push(selector.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, selector.slice(start)].map((part) => part.trim());
}

function compileSteps(selector) {
  const steps = [];
  let css = "";
  const flushCss = () => {
    if (css.trim()) {
      if (steps.length > 0 && !RELATIVE_START_RE.test(css)) return false;
      steps.push({ type: "css", selector: css.trim() });
    }
    css = "";
    return true;
  };

  for (let i = 0; i < selector.length; i++) {
    const rest = selector.slice(i);
    const isText = TEXT_OPERATOR_RE.test(rest);
    const isHas = rest.startsWith(":has(");
    if (isText || isHas) {
      const open = i + rest.indexOf("(");
      const close = closingParen(selector, open);
      if (close === -1) return null;
      const argument = selector.slice(open + 1, close);
      if (isText || isProceduralSelector(argument)) {
        if (!flushCss() || steps.length === 0) return null;
        const step = isText ? compileText(argument) : compileHas(argument);
        if (!step) return null;
        steps.push(step);
      } else {
        css += selector.slice(i, close + 1);
      }
      i = close;
    } else if (selector[i] === "\\") {
      css += selector.slice(i, i + 2);
      i++;
    } else if (selector[i] === "(") {
      const close = closingParen(selector, i);
      if (close === -1 || isProceduralSelector(selector.slice(i, close))) return null;
      css += selector.slice(i, close + 1);
      i = close;
    } else {
      css += selector[i];
    }
  }
  return flushCss() && steps.length > 0 ? steps : null;
}

function compileHas(argument) {
  const alternatives = compileProceduralSelector(argument);
  return alternatives ? { type: "has", alternatives } : null;
}

export function compileProceduralSelector(selector) {
  const alternatives = splitAlternatives(selector)?.map(compileSteps);
  return alternatives?.every(Boolean) ? alternatives : null;
}

function selectorsOf(steps) {
  return steps.flatMap(({ type, selector, alternatives }) =>
    type === "css" ? [selector] : (alternatives ?? []).flatMap(selectorsOf),
  );
}

export function watchedAttributes(filters) {
  const names = filters
    .flat()
    .flatMap(selectorsOf)
    .flatMap((selector) => [...selector.matchAll(ATTRIBUTE_RE)])
    .map(({ groups: { mark, name } }) => name?.toLowerCase() ?? ATTRIBUTE_OF_MARK[mark]);
  return [...new Set(names.filter(Boolean))];
}
