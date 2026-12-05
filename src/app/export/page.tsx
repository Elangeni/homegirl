import type { Metadata } from "next";
import { Placeholder } from "../_components/Placeholder";

export const metadata: Metadata = { title: "Data export" };

export default function ExportPage() {
  return (
    <Placeholder
      context={"SYSTEM  /  EXPORT"}
      eyebrow="02 / System"
      title="Data export."
      arrives="Download every table as CSV and JSON, plus a zip of your images. Export arrives once there’s a library to export (milestone 2)."
    />
  );
}
