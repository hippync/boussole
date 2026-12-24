import { useLayoutEffect, useRef } from "react";

/**
 * The `<h1>` of every page. It names the document, and takes the focus when the previous page took it away, so a
 * screen reader reads the new page's title. It never takes it from a field or a button.
 */
export function PageTitle({ children, id }: { children: string; id?: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  // Layout effects: the title and the focus are there as soon as the page is.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body) title.current?.focus();
  }, []);
  useLayoutEffect(() => {
    const previous = document.title;
    document.title = children.includes("Boussole") ? children : `${children} · Boussole`;
    // The sign-in dialog closes over a page that is still there.
    return () => void (document.title = previous);
  }, [children]);
  return (
    <h1 id={id} ref={title} tabIndex={-1}>
      {children}
    </h1>
  );
}
