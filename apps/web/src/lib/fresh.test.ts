import { expect, test } from "bun:test";
import { bundleIn } from "./fresh";

test("encuentra el JS principal en el HTML que arma Vite", () => {
  const html =
    '<head><script type="module" crossorigin src="/assets/index-DRsYp_VP.js"></script><link rel="stylesheet" href="/assets/index-x.css"></head>';
  expect(bundleIn(html)).toBe("/assets/index-DRsYp_VP.js");
});

test("en desarrollo (Vite sin build) no hay JS con hash", () => {
  expect(bundleIn('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
});
