import "./Markdown.css";

/** Stand-in until #82's component is on main: plain text, with its line breaks. */
export function Markdown({ text }: { text: string }) {
  return <div className="markdown">{text}</div>;
}
