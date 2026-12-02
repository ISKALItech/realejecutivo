import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./styles/homepage.css";
import "./styles/workspace.css";
import "./styles/login.css";
import "./styles/operations.css";
import "./styles/role-experience.css";
import "./styles/inventory.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
