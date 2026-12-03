import { useState } from "react";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { createRandomId } from "@/lib/random-id";
import { useSurveyResource, writeSurvey, type PublicSurvey } from "./api";
import { SurveyResponseForm } from "./response-form";

function FillSurvey({ code }: { code: string }) {
  const path = `/public/surveys/${encodeURIComponent(code)}`;
  const form = useSurveyResource<PublicSurvey>(path);
  const [submissionKey] = useState(createRandomId);

  return (
    <main className="min-h-dvh bg-muted/30 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl">
        {form.error ? (
          <div role="alert">
            {form.error}{" "}
            <Button variant="link" onClick={form.reload}>
              重新加载
            </Button>
          </div>
        ) : form.data ? (
          <SurveyResponseForm
            survey={form.data}
            onSubmit={(answers) => writeSurvey<void>(path, { submission_key: submissionKey, answers })}
          />
        ) : (
          <p role="status">正在打开问卷…</p>
        )}
      </div>
    </main>
  );
}

export function PublicSurveyPage() {
  const { code = "" } = useParams();
  return <FillSurvey key={code} code={code} />;
}
