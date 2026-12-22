import type { Metadata } from "next";
import { Young_Serif } from "next/font/google";
import { Suspense } from "react";
import { SystemBar } from "@/ui/SystemBar";
import { CurrentShelfNav, ShelfNav } from "./_ui/ShelfNav";
import styles from "./layout.module.css";

const youngSerif = Young_Serif({ variable: "--font-young-serif", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = { title: { default: "The Bookshelf", template: "%s · The Bookshelf" } };

/** The Bookshelf's own look and navigation, inside the shared Homegirl shell. */
export default function BookshelfLayout({ children }: LayoutProps<"/bookshelf">) {
  return (
    <div data-app="bookshelf" className={`${youngSerif.variable} ${styles.app}`}>
      <SystemBar />
      <Suspense fallback={<ShelfNav pathname={null} />}>
        <CurrentShelfNav />
      </Suspense>
      {children}
    </div>
  );
}
