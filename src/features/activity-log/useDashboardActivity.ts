import { useEffect } from "react";
import { activitySection, type DashboardPage } from "../../../shared/dashboardActivity";
import { isAliAdministratorName } from "../../../shared/dashboardAccess";
import type { DashboardSession } from "../../../shared/types";

export function useDashboardActivity(apiBase: string, session: DashboardSession | null, page: DashboardPage) {
  const username = session?.username;
  const section = session?.role === "transaction-reviewer" ? null : activitySection(page, new URLSearchParams(window.location.search));
  useEffect(() => {
    if (!username || isAliAdministratorName(username)) return;
    const visitId = crypto.randomUUID();
    let recordedVisit = false, lastMinute = -1, busy = false, stopped = false, lastAttempt = 0;
    async function report() {
      if (stopped || busy || !document.hasFocus() || document.visibilityState !== "visible") return;
      const now = Date.now(), minute = Math.floor(now / 60_000);
      if (minute === lastMinute || now - lastAttempt < 5_000) return;
      lastAttempt = now;
      busy = true;
      try {
        const response = await fetch(apiBase + "/activity-log/visit", {
          method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
          body: JSON.stringify({ kind: recordedVisit ? "pulse" : "view", page, section, visitId })
        });
        if (response.ok) { recordedVisit = true; lastMinute = minute; }
      } catch { /* The next foreground interaction can retry this same visit. */ }
      finally { busy = false; }
    }
    // A foreground visit, focus, or interaction marks one minute. An idle tab has no timer that advances usage.
    const timer = window.setTimeout(report, 0);
    const events = ["focus", "pointerdown", "keydown", "scroll", "pointermove"];
    for (const event of events) window.addEventListener(event, report, { capture: true, passive: true });
    document.addEventListener("visibilitychange", report);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, report, true);
      document.removeEventListener("visibilitychange", report);
    };
  }, [username, page, section, apiBase]);
}
