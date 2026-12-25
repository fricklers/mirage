export const LOG_TAG = "[Mirage]";

export function logErr(context, err) {
  console.warn(`${LOG_TAG} ${context}:`, err?.message || err);
}

export function fireAndForget(promise, context) {
  Promise.resolve(promise).catch((err) => logErr(context, err));
}
