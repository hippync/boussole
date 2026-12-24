import { useId } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import "./Markdown.css";

/** What a text may show. Anything else shows as its text only. */
const ELEMENTS = [
  ...["p", "br", "strong", "em", "code", "pre", "ul", "ol", "li", "a", "img"],
  ...["table", "thead", "tbody", "tr", "th", "td"],
  ...["del", "blockquote", "input"],
  // Footnotes: their number, their list and its title.
  ...["sup", "section", "h2"],
];

/** Not URL.parse: Safari has it only since version 18. */
function httpsUrl(href: string): URL | null {
  try {
    const url = new URL(href);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

const COMPONENTS: Components = {
  a: ({ href = "", id, node, children, "aria-label": label }) => {
    // Set by the footnotes only: a text cannot write them.
    const { dataFootnoteRef, dataFootnoteBackref } = node?.properties ?? {};
    if (dataFootnoteRef !== undefined || dataFootnoteBackref !== undefined)
      return (
        <a href={href} id={id} aria-label={label}>
          {dataFootnoteRef !== undefined && <span className="sr-only">Note </span>}
          {children}
        </a>
      );
    const url = httpsUrl(href);
    if (!url) return <>{children}</>;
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
  // These two scroll sideways, so the keyboard must reach them.
  pre: ({ children }) => (
    <pre tabIndex={0} role="group" aria-label="Code">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="table" tabIndex={0} role="group" aria-label="Tableau">
      <table>{children}</table>
    </div>
  ),
  // The boxes of a task list, never a field to fill in.
  input: ({ checked }) => (
    <input type="checkbox" checked={checked} disabled aria-label={checked ? "Fait" : "À faire"} />
  ),
  // The title of the footnotes is the only one kept. Its ID would be the same in every text.
  h2: ({ id, children }) => (id === "footnote-label" ? <p className="notes">{children}</p> : <>{children}</>),
};

/**
 * Course texts, hints and replies: the only component that shows Markdown. The text is data. It becomes React elements,
 * never HTML: raw HTML shows as text, and only `https` links can be followed.
 */
export function Markdown({ text }: { text: string }) {
  // Several texts share a page: each has its own footnote IDs.
  const id = useId();
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        allowedElements={ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
        remarkRehypeOptions={{
          clobberPrefix: `${id}-`,
          footnoteLabel: "Notes",
          footnoteBackLabel: (i) => `Retour au texte, note ${i + 1}`,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
