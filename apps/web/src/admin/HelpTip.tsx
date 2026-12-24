import { Icon } from "../ui/bits";
import { HELP } from "./icons";

/** Un «?» que explica con un tooltip (en vez de un párrafo que ocupa lugar). `up`: el tooltip va arriba. */
export function HelpTip({ text, up }: { text: string; up?: boolean }) {
  return (
    <span className={`help-tip tip-wrap tip-end ${up ? "" : "tip-below"}`} tabIndex={0} role="note" aria-label={text} data-tip={text}>
      <Icon d={HELP} size={16} />
    </span>
  );
}
