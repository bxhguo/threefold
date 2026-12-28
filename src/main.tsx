import "./look.css";
import "./ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import { arrive } from "./ui/arrival.ts";

const first = await arrive();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App first={first} />
  </StrictMode>,
);
