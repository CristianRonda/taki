import type { ReactionKind } from "@taki/protocol";

export const REACTIONS: { kind: ReactionKind; label: string; color: string }[] = [
  { kind: "fire", label: "Fuego", color: "var(--react-fire)" },
  { kind: "clap", label: "Aplausos", color: "var(--react-clap)" },
  { kind: "dale", label: "¡Dale!", color: "var(--react-dale)" },
  { kind: "boo", label: "Buh", color: "var(--react-boo)" },
];

export function ReactionIcon({ kind, size = 28 }: { kind: ReactionKind; size?: number }) {
  const p = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (kind) {
    case "fire":
      return (
        <svg {...p}>
          <path
            d="M12 22c4 0 7-2.7 7-7 0-3.5-2.4-6-4-8-.4 2-1.5 3.3-3 4 .3-3-1-6.5-4-9 0 4-5 6.5-5 13 0 4.3 4 7 9 7z"
            fill="currentColor"
            fillOpacity=".25"
          />
        </svg>
      );
    case "clap":
      return (
        <svg {...p}>
          <path d="M8 13l-2-2a1.5 1.5 0 012-2l4 4M10 9L8 7a1.5 1.5 0 012-2l5 5M13 7l-1-1a1.5 1.5 0 012-2l4 4c2 2 2 6-1 9s-7 2-9 0l-4-4a1.5 1.5 0 012-2l2 2" />
          <path d="M18 2l1-1M21 5l1.5-.5M20 2.5L22 1" />
        </svg>
      );
    case "dale":
      return (
        <svg {...p}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" fillOpacity=".25" />
        </svg>
      );
    case "boo":
      return (
        <svg {...p}>
          <path d="M7 15a4 4 0 01-.5-8A5.5 5.5 0 0117 6.5 4.3 4.3 0 0117 15H7z" fill="currentColor" fillOpacity=".25" />
          <path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3" />
        </svg>
      );
  }
}
