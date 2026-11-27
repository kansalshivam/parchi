import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

function App() {
  return <p>Parchi is starting…</p>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
