const BADGES = Object.freeze({
  off: { text: "OFF", color: "#666" },
  applying: { text: "" },
  on: { text: "" },
  degraded: { text: "!", color: "#a8371f" },
});

export async function showBadge(state) {
  const { text, color } = BADGES[state];
  await chrome.action.setBadgeText({ text });
  if (color) await chrome.action.setBadgeBackgroundColor({ color });
}
