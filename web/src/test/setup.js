import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(cleanup);

// jsdom has no scrollIntoView; components call it to reveal cited lines and the newest message.
// Pure-logic test files opt into the node environment, where there is no DOM at all.
if (typeof Element !== "undefined") Element.prototype.scrollIntoView = () => {};
