import { previewTarget } from "../../shared/dashboardAccess";

export const activePreview = previewTarget(/^\/preview\/([^/]+)\/?$/.exec(window.location.pathname)?.[1] ?? "");
export const dashboardApiBase = activePreview
  ? "/api/preview/" + activePreview.toLowerCase()
  : import.meta.env.VITE_API_BASE || "/api";
