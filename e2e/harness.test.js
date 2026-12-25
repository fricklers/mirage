import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { startHarness } from "./harness.js";

setDefaultTimeout(30000);

let mirage;

beforeAll(async () => {
  mirage = await startHarness({ pages: {} });
});

afterAll(async () => {
  await mirage?.stop();
});

test.each(["https://example.com/", "http://example.com:8080/", "https://1.1.1.1/"])(
  "a request to %s never leaves the machine",
  async (url) => {
    await expect(mirage.open(url)).rejects.toThrow("net::ERR_NAME_NOT_RESOLVED");
  },
);
