import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { createRoot } from "react-dom/client";
import { PageTitle } from "../src/components/PageTitle.tsx";
import "./helpers.ts";

it("has named the document and taken the focus by the time the title is on the page", async () => {
  const { container } = render(<div />);
  const seen = new Promise((resolve) =>
    new MutationObserver(() => {
      const h1 = container.querySelector("h1");
      if (h1) resolve([document.title, document.activeElement === h1]);
    }).observe(container, { childList: true, subtree: true }),
  );
  // Without the `act` of the testing library, which would run every effect first.
  const root = createRoot(container.appendChild(document.createElement("div")));
  root.render(<PageTitle>Une page</PageTitle>);
  expect(await seen).toEqual(["Une page · Boussole", true]);
  root.unmount();
});
