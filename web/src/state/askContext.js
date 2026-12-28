import { createContext } from "react";

/** The ask provider's value (see AskProvider.jsx). Kept in its own file so the provider file exports only a component. */
export const AskContext = createContext(null);
