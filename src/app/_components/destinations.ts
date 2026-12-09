// The shell's map: the apps on the home screen, and the system utilities that live
// inside Settings.

export const apps = [
  { href: "/patterns", name: "Pattern Library", iconSrc: "/icons/apps/pattern-library.svg" },
  { href: "/projects", name: "Project Studio", iconSrc: "/icons/apps/project-studio.svg" },
  { href: "/books", name: "Book Counter", iconSrc: "/icons/apps/book-counter.svg" },
  { href: "/shop", name: "Whimsy Shop", iconSrc: "/icons/apps/whimsy-shop.svg" },
  { href: "/settings", name: "Settings", iconSrc: "/icons/apps/settings.svg" },
];

export const settingsDestinations = [
  { href: "/sources", label: "Sources", iconSrc: "/icons/sources.svg" },
  { href: "/review", label: "Review imports", iconSrc: "/icons/review.svg" },
  { href: "/export", label: "Data export", iconSrc: "/icons/export.svg" },
];

export const shopSettings = [{ href: "/settings/reward-tiers", label: "Reward tiers", iconSrc: "/icons/reward-tiers.svg" }];
