import { initializeAppearance } from "./appearance";
import { createRoot } from "react-dom/client";
import "./styles/theme.css";
import { App } from "./App";

initializeAppearance();
createRoot(document.getElementById("root")!).render(<App />);
