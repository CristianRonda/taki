import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "./scripts/build";

const dir = import.meta.dir;

test("tokens.css y tokens.ts están al día con tokens.json", () => {
  const { css, ts } = build(JSON.parse(readFileSync(join(dir, "tokens.json"), "utf8")));
  expect(readFileSync(join(dir, "tokens.css"), "utf8")).toBe(css);
  expect(readFileSync(join(dir, "tokens.ts"), "utf8")).toBe(ts);
});

test("los alias se resuelven y los colores de jugador coinciden con el servidor", () => {
  const { css } = build(JSON.parse(readFileSync(join(dir, "tokens.json"), "utf8")));
  expect(css).toContain("--react-fire: #FF7A59;");
  // Debe coincidir con PALETTE en crates/taki-core/src/lib.rs
  const rust = readFileSync(join(dir, "../../crates/taki-core/src/lib.rs"), "utf8");
  const palette = [...rust.matchAll(/"(#[0-9A-F]{6})"/g)].map((m) => m[1]);
  const { playerColors } = require("./tokens.ts");
  expect(playerColors).toEqual(palette);
});
