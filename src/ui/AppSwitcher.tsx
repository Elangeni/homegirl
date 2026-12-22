"use client";

import Link from "next/link";
import { useState } from "react";
import { appAt, apps, families } from "@/app/_components/destinations";
import styles from "./AppSwitcher.module.css";
import { Popover } from "./Popover";

/** Every app, one tap away from any other. Grouped by the part of life it belongs to. */
export function AppSwitcher() {
  // Read when the menu opens, so the header itself stays static.
  const [here, setHere] = useState<string | null>(null);
  return (
    <Popover
      className={styles.menu}
      onOpen={() => setHere(appAt(window.location.pathname)?.href ?? null)}
      button={
        <>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            {[2, 10].flatMap((x) => [2, 10].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="6" height="6" rx="2" fill="currentColor" />))}
          </svg>
          Apps
        </>
      }
    >
      {(close) => (
        <nav aria-label="Switch app">
          {families.map((family) => (
            <section key={family} className={styles.family}>
              <h2 className={styles.heading}>{family}</h2>
              <ul className={styles.list}>
                {apps
                  .filter((a) => a.family === family)
                  .map((a) => (
                    <li key={a.href}>
                      <Link href={a.href} className={styles.app} aria-current={here === a.href ? "true" : undefined} onClick={close}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={a.iconSrc} alt="" width={36} height={36} />
                        <span>{a.name}</span>
                        {here === a.href ? <span className={styles.here}>You’re here</span> : null}
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </nav>
      )}
    </Popover>
  );
}
