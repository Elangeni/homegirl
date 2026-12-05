"use client";

import { useEffect } from "react";
import { DEPLOYMENT_ID, isNewDeployment } from "@/lib/deployment/version";

const CHECK_EVERY_MS = 5 * 60 * 1000;

function isTyping() {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * Keeps always-on screens (the Pi kiosk) current: every few minutes, and when the
 * tab becomes visible again, asks which deployment is live and reloads if it's newer.
 * Waits while someone is typing so a half-filled form isn't lost. Renders nothing.
 */
export function DeploymentWatcher() {
  useEffect(() => {
    if (!DEPLOYMENT_ID) return; // Local development: nothing to compare against.
    let reloadPending = false;

    async function check() {
      if (document.visibilityState !== "visible") return;
      if (!reloadPending) {
        try {
          const response = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
          if (!response.ok) return; // Signed out or offline: try again next time.
          const body: { deploymentId?: unknown } = await response.json();
          reloadPending = isNewDeployment(DEPLOYMENT_ID, body.deploymentId);
        } catch {
          return;
        }
      }
      if (reloadPending && !isTyping()) window.location.reload();
    }

    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  return null;
}
