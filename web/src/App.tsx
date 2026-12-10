import { AppearanceControl } from "./appearance";
import { useEffect, useState } from "react";
import { Scale } from "lucide-react";
import { AdminPanel } from "./components/AdminPanel";
import { LandingPage } from "./components/LandingPage";

const ADMIN_ROUTE = "/lp/admin-panel/login";

function resolveRouteFromLocation(): "landing" | "admin" {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return path === ADMIN_ROUTE ? "admin" : "landing";
}

/**
 * Root web application switching between the public LawYours Landing Page and the hidden Admin Console route.
 */
export function App() {
  const [route, setRoute] = useState<"landing" | "admin">(resolveRouteFromLocation);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onPopState = () => setRoute(resolveRouteFromLocation());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  function navigateLanding() {
    setRoute("landing");
    window.history.pushState({}, "", "/");
  }

  return (
    <div>
      <header className="site-nav">
        <div className="site-nav-inner">
          <div className="brand-lockup" onClick={navigateLanding}>
            <div className="brand-crest">
              <Scale size={20} />
            </div>
            <div>
              <div className="brand-name">LawYours</div>
              <div className="brand-sub">Chambers Platform · India</div>
            </div>
          </div>

          <div className="nav-links">
            <AppearanceControl />
            <a href="/#features" className="btn btn-ghost" style={{ textDecoration: "none" }} onClick={navigateLanding}>
              Features
            </a>
            <a href="/#pricing" className="btn btn-gold" style={{ textDecoration: "none" }} onClick={navigateLanding}>
              Plans &amp; Pricing
            </a>
          </div>
        </div>
      </header>

      <main>
        {route === "landing" ? (
          <LandingPage onNotify={setToast} />
        ) : (
          <AdminPanel onNotify={setToast} />
        )}
      </main>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
