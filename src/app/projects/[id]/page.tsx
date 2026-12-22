import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { readProject } from "@/lib/projects/server";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { Celebrations } from "@/ui/Celebration";
import { SystemBar } from "@/ui/SystemBar";
import { ProjectForm } from "./ProjectForm";
import styles from "./project.module.css";

export const metadata: Metadata = { title: "Project" };

async function Detail({ params }: { params: PageProps<"/projects/[id]">["params"] }) {
  const { id } = await params;
  const { project, patterns } = await readProject(id);
  if (!project) notFound();
  return (
    <>
      <PageHeader eyebrow={project.archivedAt ? "Project Studio · Archived" : "Project Studio"} title={project.name} />
      <div className={styles.layout}>
        {project.imagePath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={styles.photo}
            src={`/projects/image/${project.id}?v=${encodeURIComponent(project.imagePath.split("/").pop() ?? "")}`}
            alt={`Photo of ${project.name}`}
          />
        ) : null}
        <div>
          {project.commitment ? (
            <p className={styles.note}>
              In{" "}
              <Link href={`/projects/windows/${project.commitment.windowId}`} className={styles.link}>
                {project.commitment.windowName ? `“${project.commitment.windowName}”` : "a project window"}
              </Link>{" "}
              · {project.commitment.xp} XP{project.commitment.earned ? " earned" : " when it’s completed"}.
            </p>
          ) : null}
          {project.patternId ? (
            <p className={styles.note}>
              Pattern:{" "}
              <Link href={`/patterns/${project.patternId}`} className={styles.link}>
                {project.patternName}
              </Link>
            </p>
          ) : null}
          <ProjectForm project={project} patterns={patterns} />
        </div>
      </div>
    </>
  );
}

export default function ProjectPage(props: PageProps<"/projects/[id]">) {
  return (
    <>
      <SystemBar />
      <Celebrations />
      <PageContent>
        <Link href="/projects" className={styles.back}>
          ← All projects
        </Link>
        <Suspense fallback={<p className={styles.note}>Loading…</p>}>
          <Detail params={props.params} />
        </Suspense>
      </PageContent>
    </>
  );
}
