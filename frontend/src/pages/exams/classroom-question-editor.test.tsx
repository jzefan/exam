import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { ClassroomQuestionEditor } from "./classroom-question-editor";

vi.mock("@/pages/questions/edit", () => ({
  QuestionEditFormContent: ({ question, submitLabel, onSubmit }: {
    question: { title: string };
    submitLabel: string;
    onSubmit: (question: { title: string }) => void;
  }) => <button onClick={() => onSubmit(question)}>{submitLabel} {question.title}</button>,
}));

afterEach(() => vi.unstubAllGlobals());

it("previews one AI question and publishes it as a classroom-only question", async () => {
  const generated = {
    type: "choice",
    title: "Python 列表题",
    content: { text: "哪个字面量表示列表？" },
    options: { A: "[]", B: "{}" },
    answer: { correct: "A" },
    difficulty: 3,
  };
  const fetchMock = vi.fn().mockResolvedValue(new Response(
    `data: ${JSON.stringify({ type: "question", data: generated })}\n\n`,
  ));
  vi.stubGlobal("fetch", fetchMock);
  const publish = vi.fn();
  const user = userEvent.setup();
  render(<ClassroomQuestionEditor courseId="course-1" courseName="Python"
    title="随堂练习" publishing={false} publishLabel="发布这道题" onPublish={publish} onCancel={() => {}} />);

  await user.click(screen.getByRole("tab", { name: "AI 出题" }));
  await user.type(screen.getByLabelText("知识点或出题要求"), "列表字面量");
  await user.click(screen.getByRole("button", { name: "生成一道题" }));

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe("/api/questions/ai-generate/stream");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
    total_count: 1,
    type_distribution: { single_choice: 1 },
    knowledge_point_ids: ["course-1"],
    prompt: "列表字面量",
  });
  expect(publish).not.toHaveBeenCalled();

  await user.click(await screen.findByRole("button", { name: "发布这道题 Python 列表题" }));
  expect(publish).toHaveBeenCalledWith({
    source: "ai",
    question: expect.objectContaining({ title: generated.title, question_bank_id: null }),
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
