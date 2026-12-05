import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { DeploymentWatcher } from "./_components/DeploymentWatcher";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["700"],
});

export const metadata: Metadata = {
  title: { default: "homegirl.", template: "%s · homegirl." },
  description: "A personal space that stays organized in the background.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#181c1b",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body>
        {children}
        <DeploymentWatcher />
      </body>
    </html>
  );
}
