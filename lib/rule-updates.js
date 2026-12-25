const NAMED_RULE_RE = /^Rule with id (\d+) (.*)$/s;
const GROUP_SIZE = 100;

function rejectedRule(err) {
  const match = NAMED_RULE_RE.exec(err?.message ?? "");
  return match && { id: Number(match[1]), reason: `it ${match[2]}` };
}

export async function applyRules({
  rules,
  removeRuleIds,
  update,
  singles = rules.length,
  groupFrom = 0,
}) {
  const rejected = [];
  let groupable = 0;
  let remaining = rules;
  for (;;) {
    try {
      await update({ removeRuleIds, addRules: remaining });
      return { applied: remaining, rejected };
    } catch (err) {
      const named = rejectedRule(err);
      if (!named || !remaining.some(({ id }) => id === named.id)) throw err;
      const group = Math.floor(named.id / GROUP_SIZE);
      const isGivenUp =
        named.id < groupFrom || groupable < singles
          ? ({ id }) => id === named.id
          : ({ id }) => id >= groupFrom && Math.floor(id / GROUP_SIZE) === group;
      if (named.id >= groupFrom) groupable++;
      rejected.push(...remaining.filter(isGivenUp).map(({ id }) => ({ id, reason: named.reason })));
      remaining = remaining.filter((rule) => !isGivenUp(rule));
    }
  }
}
