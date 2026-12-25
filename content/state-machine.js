function createStateMachine({ name, initial, transitions, onEnter }) {
  const table = Object.freeze(
    Object.fromEntries(
      Object.entries(transitions).map(([state, next]) => [state, Object.freeze([...next])]),
    ),
  );
  const unknown = [initial, ...Object.values(table).flat()].find((state) => !(state in table));
  if (unknown !== undefined) throw new Error(`${name}: unknown state "${unknown}"`);

  let current = initial;

  return Object.freeze({
    get state() {
      return current;
    },
    get isFinished() {
      return table[current].length === 0;
    },
    is: (...candidates) => candidates.includes(current),
    moveTo(next, detail) {
      const from = current;
      if (!table[from].includes(next)) {
        console.warn(`[Mirage] ${name}: refused ${from} to ${next}`);
        return false;
      }
      current = next;
      onEnter?.({ from, to: next, detail });
      return true;
    },
  });
}

globalThis.mirageContent ??= {};
globalThis.mirageContent.createStateMachine = createStateMachine;
