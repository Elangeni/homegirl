// The shell's map. Pattern Library is the only app in V1; the system
// destinations are shared by every future module.

export const apps = [
  {
    href: "/patterns",
    name: "Pattern Library",
    description: "Sewing, knitting & crochet",
    iconSrc: "/icons/app-pattern-library.svg",
  },
];

export const systemDestinations = [
  { href: "/sources", label: "Sources", iconSrc: "/icons/sources.svg" },
  { href: "/review", label: "Review imports", iconSrc: "/icons/review.svg" },
  { href: "/settings", label: "Settings & account", iconSrc: "/icons/account.svg" },
  { href: "/export", label: "Data export", iconSrc: "/icons/export.svg" },
];
