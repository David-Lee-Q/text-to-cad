import { StrictMode, useEffect, useSyncExternalStore, useState } from "react";
import { createRoot } from "react-dom/client";
import CadWorkspace from "./components/CadWorkspace";
import HelpPage from "./components/workbench/HelpPage";
import McpSettingsPage from "./components/mcp/McpSettingsPage";
import faviconUrl from "./assets/favicon.ico";
import "./styles/globals.css";
import { I18nProvider } from "./i18n";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import AuthPage from "./components/auth/AuthPage";
import { getCadManifestSnapshot, startCadManifestRefresh, subscribeCadManifest } from "./workbench/cadManifestStore.js";

const ROOT_ID = "root";
const ROOT_CACHE_KEY = "__cadViewerRoot";

function ensureFavicon() {
  if (typeof document === "undefined") {
    return;
  }

  let icon = document.querySelector('link[rel="icon"]');
  if (!icon) {
    icon = document.createElement("link");
    icon.rel = "icon";
    document.head.appendChild(icon);
  }
  icon.type = "image/x-icon";
  icon.href = `${faviconUrl}?v=planetary-gear-workbench`;
}

function bootstrap() {
  const rootElement = document.getElementById(ROOT_ID);
  if (!rootElement) {
    throw new Error(`Missing #${ROOT_ID} mount point.`);
  }
  ensureFavicon();
  document.title = "iCAD丨智能化、参数化 CAD 工作台";
  const cachedRoot = globalThis[ROOT_CACHE_KEY];
  const root = cachedRoot?.element === rootElement && cachedRoot?.root
    ? cachedRoot.root
    : createRoot(rootElement);
  globalThis[ROOT_CACHE_KEY] = {
    element: rootElement,
    root
  };
  root.render(
    <StrictMode>
      <I18nProvider>
        <AuthProvider>
          <AppRoot />
        </AuthProvider>
      </I18nProvider>
    </StrictMode>,
  );
}

function BootSplash() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-[#050b1a] text-white">
      <div className="flex flex-col items-center gap-4">
        <img src="/icad-logo.svg" alt="" className="size-12 rounded-2xl shadow-lg shadow-black/40" />
        <span className="text-sm font-medium tracking-[0.2em] text-white/60">iCAD</span>
        <span className="size-5 animate-spin rounded-full border-2 border-white/20 border-t-white/80" aria-hidden="true" />
      </div>
    </div>
  );
}

function readRoute() {
  const pathname = window.location.pathname;
  if (pathname === "/mcp" || pathname === "/mcp/") {
    return "/mcp";
  }
  return window.location.hash || "";
}

function AppRoot() {
  const [route, setRoute] = useState(readRoute);
  const { user, loading } = useAuth();
  const { manifest, generationStatus, revision, catalogHydrated, catalogRefreshing, catalogError, activeDir } = useSyncExternalStore(
    subscribeCadManifest,
    getCadManifestSnapshot,
    getCadManifestSnapshot,
  );

  useEffect(() => {
    const onRouteChange = () => setRoute(readRoute());
    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("popstate", onRouteChange);
    window.addEventListener("icad:routechange", onRouteChange);
    return () => {
      window.removeEventListener("hashchange", onRouteChange);
      window.removeEventListener("popstate", onRouteChange);
      window.removeEventListener("icad:routechange", onRouteChange);
    };
  }, []);

  useEffect(() => {
    if (user) {
      startCadManifestRefresh();
    }
  }, [user]);

  if (loading) {
    return <BootSplash />;
  }

  if (!user) {
    return <AuthPage />;
  }

  if (route === "/mcp") {
    return (
      <McpSettingsPage
        onBack={() => {
          if (window.history.state?.mcpFromWorkspace) {
            window.history.back();
            return;
          }
          window.history.pushState({}, "", "/");
          window.dispatchEvent(new Event("icad:routechange"));
        }}
      />
    );
  }

  if (route.startsWith("#/help")) {
    return (
      <HelpPage
        onBack={() => {
          window.location.hash = "";
        }}
      />
    );
  }

  return (
    <CadWorkspace
      key={user.id}
      manifestRevision={revision}
      manifestEntries={manifest.entries}
      generationStatus={generationStatus}
      catalogHydrated={catalogHydrated}
      catalogRefreshing={catalogRefreshing}
      catalogError={catalogError}
      activeDir={activeDir}
    />
  );
}

bootstrap();
