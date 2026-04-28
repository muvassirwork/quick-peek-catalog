import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Check for legacy or custom auth tokens in the URL to prevent leakage
const url = new URL(window.location.href);
const token = url.searchParams.get("t");

if (token) {
  localStorage.setItem("access_token", token);

  // clean URL
  url.searchParams.delete("t");
  window.history.replaceState({}, "", url.pathname + url.search);
}

createRoot(document.getElementById("root")!).render(<App />);
