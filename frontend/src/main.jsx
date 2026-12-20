import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/theme.css";
import "./styles/layout.css";
import "./styles/light.css";
import App from "./App";
import { applyTheme, resolveTheme } from "./context/ThemeContext";

// Pick light or dark before React renders so the page never flashes the wrong colors.
applyTheme(resolveTheme());

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
