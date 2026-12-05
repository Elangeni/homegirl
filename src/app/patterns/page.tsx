import type { Metadata } from "next";
import { Placeholder } from "../_components/Placeholder";

export const metadata: Metadata = { title: "Pattern Library" };

export default function PatternLibraryPage() {
  return (
    <Placeholder
      context={"PATTERN LIBRARY  /  INDEX 02"}
      eyebrow="Pattern Library"
      title="Your patterns."
      arrives="Your patterns appear here once the seed catalog is imported (milestone 2)."
    />
  );
}
