import { getRoadmaps } from "@/lib/catalog";
import { getRoadmapCourseNodes } from "@/lib/roadmap";

// Roadmap aktif yang memuat course tertentu, termasuk di dalam cabang.
export function getRoadmapsForCourse(courseSlug: string) {
  return getRoadmaps().filter(
    (roadmap) =>
      roadmap.status === "active" &&
      getRoadmapCourseNodes(roadmap).some((node) => node.courseSlug === courseSlug)
  ).map((roadmap) => ({ id: roadmap.id, title: roadmap.title }));
}
