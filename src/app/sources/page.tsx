import type { Metadata } from "next";
import { Placeholder } from "../_components/Placeholder";

export const metadata: Metadata = { title: "Sources" };

export default function SourcesPage() {
  return (
    <Placeholder
      context={"SYSTEM  /  SOURCES"}
      eyebrow="02 / System"
      title="Sources."
      arrives="Your forwarding address, recognized shops, the last nightly run and unreadable receipts will show here once live intake is set up (milestone 4)."
    />
  );
}
