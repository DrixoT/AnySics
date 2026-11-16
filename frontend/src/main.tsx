import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./index.css";

import React from "react";
import Konva from "konva";
import ReactDOM from "react-dom/client";
import App from "./app/App";

// Konva measures canvas text once, when a node is made. The mono face loads only when something uses it, so a canvas
// drawn first measured "1.0 kg" in a fallback font and centred it off by the difference. Load it before the first
// render (at most a second), and if a face still arrives later, measure every canvas text again.
document.fonts.addEventListener("loadingdone", () => {
  for (const stage of Konva.stages) {
    for (const text of stage.find<Konva.Text>("Text")) (text as unknown as { _setTextData?: () => void })._setTextData?.();
    stage.batchDraw();
  }
});
const fonts = Promise.all(["12px \"Geist Mono Variable\"", "14px \"Geist Variable\""].map((font) => document.fonts.load(font)));
Promise.race([fonts, new Promise((resolve) => setTimeout(resolve, 1000))]).catch(() => undefined).then(() => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
