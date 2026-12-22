"use client";

import { Button } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Empty } from "./_ui/Page";

/** Something failed while reading the shelf. Nothing is lost; trying again usually does it. */
export default function BookshelfError({ retry }: { error: Error; retry: () => void }) {
  return (
    <PageContent>
      <Empty title="A page got stuck." action={<Button onClick={() => retry()}>Try again</Button>}>
        Your books are safe. This page just couldn’t be read right now.
      </Empty>
    </PageContent>
  );
}
