"use client";

import { useEffect } from "react";
import { pullPrefs } from "@/lib/prefs-sync";

/** Loads the saved settings into this browser once per page load. */
export function PrefsSync() {
  useEffect(() => {
    void pullPrefs();
  }, []);
  return null;
}
