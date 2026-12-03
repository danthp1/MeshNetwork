import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./mesh-motion.css";
import "./minimal.css";
import "./appearance.css";
import "./settings-modal.css";
import App from "./App.tsx";

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
