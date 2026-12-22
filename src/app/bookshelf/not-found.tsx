import { ButtonLink } from "@/ui/Button";
import { PageContent } from "@/ui/PageContent";
import { Empty } from "./_ui/Page";

export default function NotOnTheShelf() {
  return (
    <PageContent>
      <Empty title="That isn’t on the shelf." action={<ButtonLink href="/bookshelf/library">Go to your library</ButtonLink>}>
        It may have been deleted, or the link may be mistyped.
      </Empty>
    </PageContent>
  );
}
