// Genera tokens.css (variables CSS) y tokens.ts desde tokens.json.
// Correr: bun run tokens. El test verifica que estén al día.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dir, "..");
type Tok = { name: string; value: string };
const src = JSON.parse(readFileSync(join(dir, "tokens.json"), "utf8"));

export function build(json: any) {
  const all: Tok[] = [...json.color.tokens, ...json.spacing.tokens, ...json.radius.tokens, ...json.shadow.tokens];
  const byName = new Map(all.map((t) => [t.name, t.value]));
  // "{coral}" → valor de coral (alias).
  const resolve = (v: string): string => {
    const m = /^\{(.+)\}$/.exec(v);
    return m ? resolve(byName.get(m[1]) ?? v) : v;
  };
  const vars = all.map((t) => `  --${t.name}: ${resolve(t.value)};`);
  vars.push(`  --font-display: ${json.type.families.display};`, `  --font-sans: ${json.type.families.sans};`);
  for (const g of json.type.groups)
    for (const s of g.styles) vars.push(`  --type-${s.name}: ${s.fontWeight} ${s.fontSize}/${s.lineHeight} var(--font-${g.family});`);
  const css = `/* Generado desde tokens.json — no editar a mano (bun run tokens). */\n:root {\n${vars.join("\n")}\n}\n`;
  const players = all.filter((t) => t.name.startsWith("player-")).map((t) => resolve(t.value));
  const color = Object.fromEntries(json.color.tokens.map((t: Tok) => [t.name, resolve(t.value)]));
  const ts = `// Generado desde tokens.json — no editar a mano (bun run tokens).\nexport const color = ${JSON.stringify(color, null, 2)} as const;\n\n/** Colores de jugador, en orden (player-1 … player-12). */\nexport const playerColors = ${JSON.stringify(players)} as const;\n\nexport const fonts = ${JSON.stringify(json.type.families, null, 2)} as const;\n`;
  return { css, ts };
}

if (import.meta.main) {
  const { css, ts } = build(src);
  writeFileSync(join(dir, "tokens.css"), css);
  writeFileSync(join(dir, "tokens.ts"), ts);
  console.log("✓ tokens.css y tokens.ts generados");
}
