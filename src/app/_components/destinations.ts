// The shell's map: every Homegirl app, and the system utilities that live inside Settings.
// To add an app: give it a line here and its own folder under src/app. The home screen
// and the app switcher both read this list.

export type HomegirlApp = {
  href: string;
  name: string;
  iconSrc: string;
  /** Which part of life it belongs to; the switcher groups by this. */
  family: "Reading" | "Making" | "Homegirl";
  /** Other addresses that belong to this app. */
  also?: string[];
};

export const apps: HomegirlApp[] = [
  { href: "/bookshelf", name: "The Bookshelf", iconSrc: "/icons/apps/bookshelf.svg", family: "Reading" },
  { href: "/patterns", name: "Pattern Library", iconSrc: "/icons/apps/pattern-library.svg", family: "Making" },
  { href: "/projects", name: "Project Studio", iconSrc: "/icons/apps/project-studio.svg", family: "Making" },
  { href: "/shop", name: "Whimsy Shop", iconSrc: "/icons/apps/whimsy-shop.svg", family: "Making" },
  { href: "/books", name: "Book Counter", iconSrc: "/icons/apps/book-counter.svg", family: "Reading" },
  { href: "/settings", name: "Settings", iconSrc: "/icons/apps/settings.svg", family: "Homegirl", also: ["/sources", "/review", "/export"] },
];

export const families = ["Reading", "Making", "Homegirl"] as const;

/** The app an address belongs to, or null on the home screen. */
export function appAt(pathname: string): HomegirlApp | null {
  const within = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  return apps.find((a) => [a.href, ...(a.also ?? [])].some(within)) ?? null;
}

export const settingsDestinations = [
  { href: "/sources", label: "Sources", iconSrc: "/icons/sources.svg" },
  { href: "/review", label: "Review imports", iconSrc: "/icons/review.svg" },
  { href: "/export", label: "Data export", iconSrc: "/icons/export.svg" },
];

export const shopSettings = [{ href: "/settings/reward-tiers", label: "Reward tiers", iconSrc: "/icons/reward-tiers.svg" }];
