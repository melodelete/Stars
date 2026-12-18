import "./lib/storageMigration";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import "./styles/analyzer.css";
import "./styles/mini-player.css";
import "./styles/themes.css";

// WebKitGTK 2.54 leaks memory rapidly when compositing backdrop-filter layers.
// The bundled Linux WebView cannot be upgraded independently, so use the opaque
// fallbacks defined in index.css on that platform.
if (
  navigator.userAgent.includes("Linux") ||
  navigator.platform.includes("Linux")
) {
  document.documentElement.dataset.platform = "linux";
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
