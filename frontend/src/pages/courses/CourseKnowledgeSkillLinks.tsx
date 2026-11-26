import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import { fetchKnowledgePointSkills } from "@/pages/job-models/graph-workspace/graph-api";
import type { KnowledgePointSkill } from "@/pages/job-models/graph-workspace/types";

export function CourseKnowledgeSkillLinks({ nodeId }: { nodeId: string }) {
  const [links, setLinks] = useState<KnowledgePointSkill[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchKnowledgePointSkills(nodeId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setLinks(items);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "关联技能加载失败");
        }
      });
    return () => controller.abort();
  }, [nodeId]);

  return (
    <section className="flex flex-col gap-2" aria-label="关联岗位技能">
      <h3 className="text-sm font-semibold">关联岗位技能</h3>
      {error ? (
        <p role="alert" className="text-sm text-destructive">{error}</p>
      ) : !links ? (
        <p role="status" className="text-sm text-muted-foreground">正在加载关联技能…</p>
      ) : links.length === 0 ? (
        <p className="text-sm text-muted-foreground">暂无关联岗位技能</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
          {links.map((skill) => {
            const params = new URLSearchParams({ job: skill.job_model_id, skill: skill.skill_id });
            return (
              <li key={skill.skill_id}>
                <Link
                  to={`/courses/job-graph?${params}`}
                  className="flex items-center gap-2 px-3 py-2.5 transition-colors hover:bg-muted/60"
                >
                  <div className="min-w-0 flex-1 break-words">
                    <p className="text-sm font-medium text-primary">{skill.skill_name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{skill.job_role} · {skill.dimension_name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {skill.links.map((link) =>
                        link.skill_knowledge_point_name + (["confirmed", "active"].includes(link.status) ? "" : "（待确认）"),
                      ).join("、")}
                    </p>
                  </div>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
