import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExamPaperViewPage } from "./view";

const { useOne, useList, update, toast } = vi.hoisted(() => ({
  useOne: vi.fn(),
  useList: vi.fn(),
  update: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@refinedev/core", () => ({
  useOne,
  useList,
  useUpdate: () => ({ mutate: update, mutation: { isPending: false } }),
  useGetIdentity: () => ({ data: null }),
}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

function renderExam(category: "exam" | "practice", scores: number[]) {
  const questions = scores.map((score, index) => ({
    id: `question-${index + 1}`,
    type: "true_false",
    title: `题目 ${index + 1}`,
    content: { text: `题目 ${index + 1}` },
    answer: { correct: true },
    difficulty: 3,
    score,
    knowledge_points: [],
    tags: [],
  }));
  useOne.mockReturnValue({
    result: {
      id: "exam-1",
      category,
      title: "课程测验",
      status: "upcoming",
      students: [],
      questions: questions.map(({ id, score }, order) => ({
        question_id: id,
        order,
        score_override: score,
      })),
    },
    query: { isLoading: false },
  });
  const emptyQuery = { isLoading: false, data: { data: [] } };
  const questionQuery = { isLoading: false, data: { data: questions } };
  useList.mockImplementation(({ resource }: { resource: string }) => ({
    query: resource === "exams/exam-1/question-details" ? questionQuery : emptyQuery,
  }));

  render(
    <MemoryRouter initialEntries={["/exams/exam-1/view"]}>
      <Routes>
        <Route path="/exams/:id/view" element={<ExamPaperViewPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ExamPaperViewPage question removal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ["exam", "考试"],
    ["practice", "练习"],
  ] as const)("keeps the only question in a %s", (category, label) => {
    renderExam(category, [10]);

    fireEvent.click(screen.getByRole("button", { name: "删除第 1 题" }));
    act(() => vi.advanceTimersByTime(700));

    expect(update).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "删除第 1 题" })).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: `${label}至少保留一道题目`,
    }));
  });

  it("automatically saves after removing one of two questions", () => {
    renderExam("exam", [10, 5]);

    fireEvent.click(screen.getByRole("button", { name: "删除第 1 题" }));
    act(() => vi.advanceTimersByTime(700));

    expect(update).toHaveBeenCalledWith({
      resource: "exams",
      id: "exam-1",
      values: {
        total_score: 5,
        question_items: [expect.objectContaining({
          question_id: "question-2",
          order: 0,
          score_override: 5,
        })],
      },
    }, expect.any(Object));
  });
});
