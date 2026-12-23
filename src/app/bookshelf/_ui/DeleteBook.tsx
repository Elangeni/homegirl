"use client";

import { useRouter } from "next/navigation";
import { deleteBooks } from "../actions";
import { Confirm } from "@/ui/Confirm";
import { FormError } from "./fields";
import { useAct } from "@/ui/useAct";

export function DeleteBook({ id, title, readings, then }: { id: string; title: string; readings: number; then?: string }) {
  const router = useRouter();
  const { busy, error, run } = useAct();
  return (
    <>
      <Confirm
        label="Delete book"
        busy={busy}
        question={`Delete “${title}”${readings ? ` and ${readings === 1 ? "its reading" : `all ${readings} readings`}` : ""}? This can’t be undone.`}
        onYes={() => run(() => deleteBooks([id]), () => then && router.replace(then))}
      />
      <FormError>{error}</FormError>
    </>
  );
}
