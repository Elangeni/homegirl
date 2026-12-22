"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Popover } from "@/ui/Popover";
import styles from "./ShelfNav.module.css";

const MAIN = [
  { href: "/bookshelf", label: "Overview" },
  { href: "/bookshelf/library", label: "Library", also: ["/bookshelf/books"] },
  { href: "/bookshelf/tbr", label: "To read" },
  { href: "/bookshelf/series", label: "Series" },
  { href: "/bookshelf/discover", label: "Discover" },
  { href: "/bookshelf/insights", label: "Insights" },
];
const MORE = [
  { href: "/bookshelf/borrowing", label: "Borrowing & holds" },
  { href: "/bookshelf/subscriptions", label: "Subscriptions" },
  { href: "/bookshelf/clubs", label: "Book clubs" },
  { href: "/bookshelf/tags", label: "Genres & tags" },
  { href: "/bookshelf/data", label: "Import & export" },
];

const within = (pathname: string | null, base: string) => pathname === base || (base !== "/bookshelf" && Boolean(pathname?.startsWith(`${base}/`)));

export function CurrentShelfNav() {
  return <ShelfNav pathname={usePathname()} />;
}

export function ShelfNav({ pathname }: { pathname: string | null }) {
  const current = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "center" });
    // Lets the server say "due tomorrow" by the owner's calendar rather than its own.
    document.cookie = `tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}; path=/bookshelf; max-age=31536000; samesite=lax`;
  }, [pathname]);
  const inMore = MORE.find((m) => within(pathname, m.href));
  return (
    <nav className={styles.nav} aria-label="The Bookshelf">
      <ul className={styles.list}>
        {MAIN.map(({ href, label, also }) => {
          const here = [href, ...(also ?? [])].some((b) => within(pathname, b));
          return (
            <li key={href}>
              <Link href={href} ref={here ? current : undefined} className={styles.link} aria-current={here ? "page" : undefined}>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      <Popover button={<>{inMore?.label ?? "More"} <span aria-hidden="true">▾</span></>} buttonClassName={`${styles.link} ${inMore ? styles.here : ""}`}>
        {(close) => (
          <ul className={styles.more}>
            {MORE.map(({ href, label }) => (
              <li key={href}>
                <Link href={href} className={styles.moreLink} aria-current={within(pathname, href) ? "page" : undefined} onClick={close}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Popover>
    </nav>
  );
}
