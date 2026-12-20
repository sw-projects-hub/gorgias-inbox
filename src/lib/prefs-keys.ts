/** Browser settings that are also saved in the database: localStorage key → the event its readers listen to. */
export const SYNCED_PREFS = {
  "notify-prefs": "notify:prefs",
  "casey-settings": "casey-session",
  "casey-goal": "casey-goal",
  "notif-state": "notif-state",
} as const;
export type SyncedPref = keyof typeof SYNCED_PREFS;
