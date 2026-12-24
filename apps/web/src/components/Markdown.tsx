import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import "./Markdown.css";

/** What the course uses. Anything else shows as its text only. */
const ELEMENTS = [
  ...["p", "br", "strong", "em", "code", "pre", "ul", "ol", "li", "a", "img"],
  ...["table", "thead", "tbody", "tr", "th", "td"],
];

const COMPONENTS: Components = {
  a: ({ href = "", children }) => {
    const url = URL.parse(href);
    if (url?.protocol !== "https:") return <>{children}</>;
    return (
      <a href={url.href} target="_blank" rel="noopener noreferrer">
        {children}
        <span aria-hidden="true">{"\u00a0↗"}</span>
        <span className="sr-only"> : {url.hostname.replace(/^www\./, "")} (nouvel onglet)</span>
      </a>
    );
  },
  // Never loaded: its address could follow the student.
  img: ({ alt }) => <>{alt}</>,
  // Scrolls sideways, so the keyboard must reach it.
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  table: ({ children }) => (
    <div className="table">
      <table>{children}</table>
    </div>
  ),
};

/**
 * Course texts, hints and replies: the only component that shows Markdown. The text is data. It becomes React elements,
 * never HTML: raw HTML shows as text, and only `https` links can be followed.
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        allowedElements={ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
