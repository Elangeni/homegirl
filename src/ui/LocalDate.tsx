"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** The day something happened, in the reader's own time zone (the server only knows UTC). */
export function LocalDate({ iso }: { iso: string }) {
  const zone = useSyncExternalStore(
    never,
    () => undefined,
    () => "UTC",
  );
  return <time dateTime={iso}>{new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: zone })}</time>;
}
