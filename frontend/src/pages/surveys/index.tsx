import { ClipboardList, Plus } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageIntroHeader } from "@/components/ui/page-intro-header";
import { SurveyEditor } from "./editor";
import { SurveyResults } from "./results";
import { statuses, surveysPath, useSurveyResource, type Survey, type SurveyListItem } from "./api";

export function SurveyListPage() {
  const list = useSurveyResource<SurveyListItem[]>(surveysPath);
  return (
    <>
      <PageIntroHeader
        title="我的问卷"
        actions={
          <Button size="sm" asChild>
            <Link to="/surveys/new">
              <Plus />
              新建问卷
            </Link>
          </Button>
        }
      />
      <section className="mx-auto mt-6 max-w-4xl">
        {list.error && (
          <div role="alert">
            {list.error}{" "}
            <Button variant="link" onClick={list.reload}>
              重试
            </Button>
          </div>
        )}
        {!list.data && !list.error && <p role="status">正在加载问卷…</p>}
        {list.data?.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-lg bg-card px-5 py-12">
            <ClipboardList aria-hidden="true" className="size-7 text-muted-foreground" />
            <h2 className="font-medium">还没有问卷</h2>
            <Button variant="outline" size="sm" asChild>
              <Link to="/surveys/new">创建第一份问卷</Link>
            </Button>
          </div>
        )}
        {!!list.data?.length && (
          <ul className="divide-y divide-border/70 rounded-lg bg-card">
            {list.data.map((item) => (
              <li key={item.id}>
                <Link
                  to={`/surveys/${item.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 hover:bg-muted/40"
                >
                  <span className="min-w-0 flex-1 break-words font-medium">{item.title}</span>
                  <span className="whitespace-nowrap text-sm text-muted-foreground">
                    {item.response_count} 份答卷
                  </span>
                  <Badge variant="outline">{statuses[item.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function SavedSurvey({ id }: { id: string }) {
  const { data, setData, error, reload } = useSurveyResource<Survey>(`${surveysPath}/${id}`);
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <Button variant="link" onClick={reload}>
          重试
        </Button>
      </div>
    );
  if (!data) return <p role="status">正在加载问卷…</p>;
  if (data.status === "draft") return <SurveyEditor survey={data} onSave={setData} />;
  return <SurveyResults survey={data} onChange={setData} />;
}

export function SurveyPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  return id ? (
    <SavedSurvey key={id} id={id} />
  ) : (
    <SurveyEditor key="new" onSave={(survey) => navigate(`/surveys/${survey.id}`, { replace: true })} />
  );
}
