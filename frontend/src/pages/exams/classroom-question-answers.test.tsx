import { Refine } from "@refinedev/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { apiClient } from "@/lib/api";
import { dataProvider } from "@/providers/data-provider";
import { ClassroomTeacherPage } from "./classroom";
import { ClassroomQuestionAnswersPage, type SubmittedQuestionAnswer } from "./classroom-question-answers";

vi.mock("./classroom-question-editor", () => ({ ClassroomQuestionEditor: () => null }));
vi.mock("./components/ClassStudentSelector", () => ({ ClassStudentSelector: () => null }));

const classroomPath = "/exams/exam-1/classroom";
const answersPath = `${classroomPath}/questions/q1/answers`;
const classroom = {
  exam: {
    title: "课堂练习示例", status: "ongoing", category: "practice", total_score: 10, total_students: 5,
    questions: [{ question_id: "q1", order: 0, question_title: "用自己的话概括这节课", question_score: 10 }],
  },
  submissions_by_question: { q1: 4 },
  ai_grading: { enabled: false, prompt: "" },
};

function renderClassroom(path: string, basename = "/", classroomReadError?: number) {
  let answers: SubmittedQuestionAnswer[] = [
    { student_id: "s1", student_name: "李明", answer_content: {
      html: '<p>李明的答案</p><img src="/api/uploads/files/answer.png" alt="答题截图" />',
      attachments: [{ name: "补充图片", url: "/api/uploads/files/evidence.jpg" }],
    },
      score_awarded: 8, feedback: { ai_score: 8 }, ai_status: "completed" },
    { student_id: "s2", student_name: "王宁", answer_content: { html: "<p>王宁的答案</p>" },
      score_awarded: 6, feedback: { ai_score: 9, manual_score: { score_awarded: 6 } }, ai_status: "running" },
    { student_id: "s3", student_name: "陈洁", answer_content: { html: "<p>陈洁的答案</p>" },
      score_awarded: 0, feedback: { awaiting_manual_grade: true }, ai_status: null },
    { student_id: "s4", student_name: "刘芳", answer_content: { html: "<p>刘芳的答案</p>" },
      score_awarded: 0, feedback: { ai_score: 0 }, ai_status: "completed" },
  ];
  const getOne = vi.fn().mockImplementation(async ({ id }: { id: string }) => {
    if (id === "exam-1/classroom") {
      if (classroomReadError) {
        throw Object.assign(new Error("Classroom request failed"), {
          isAxiosError: true,
          response: { status: classroomReadError },
        });
      }
      return { data: classroom };
    }
    if (id === "exam-1/classroom/questions/q1/answers") {
      return { data: { answers, total_score: 10, grading_prompt: null, default_grading_prompt: "" } };
    }
    throw new Error(`Unexpected request for ${id}`);
  });
  const save = vi.spyOn(apiClient, "patch").mockImplementation(async (url, grade) => {
    const { score_awarded, feedback_comment } = grade as { score_awarded: number; feedback_comment: string };
    answers = answers.map((answer) => url.includes(`/students/${answer.student_id}/`) ? {
      ...answer,
      score_awarded,
      feedback: { ...answer.feedback, awaiting_manual_grade: false, manual_score: { score_awarded }, teacher_comment: feedback_comment },
    } : answer);
    return { data: {} };
  });
  const entry = {
    pathname: basename.replace(/\/$/, "") + path,
    state: path === classroomPath ? { backTo: "/courses/course-1?tab=assignments", backLabel: "返回课程详情" } : null,
  };
  render(
    <MemoryRouter initialEntries={[entry]} basename={basename}>
      <Refine dataProvider={{ ...dataProvider, getOne }} resources={[{ name: "exams" }]} options={{ disableTelemetry: true }}>
        <Routes>
          <Route path="/exams/:id/classroom" element={<ClassroomTeacherPage />} />
          <Route path="/exams/:id/classroom/questions/:questionId/answers" element={<ClassroomQuestionAnswersPage />} />
        </Routes>
      </Refine>
    </MemoryRouter>,
  );
  return save;
}

afterEach(() => vi.restoreAllMocks());

it.each([
  [403, "当前登录身份无权查看课堂活动。"],
  [404, "找不到此课堂活动，或当前账号无权查看。"],
])("shows a classroom access error immediately for HTTP %s", async (status, message) => {
  renderClassroom(classroomPath, "/", status);

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.queryByText("正在加载课堂活动…")).not.toBeInTheDocument();
});

it("opens all submitted answers on a page, saves a student's score, and returns to the classroom", async () => {
  const save = renderClassroom(classroomPath, "/c/sample");
  const user = userEvent.setup();
  const questionLink = await screen.findByRole("link", { name: /第 1 题 · 用自己的话概括这节课/ });
  expect(questionLink).toHaveAttribute("href", `/c/sample${answersPath}`);
  await user.click(questionLink);
  expect(await screen.findByRole("heading", { name: "第 1 题 · 学生答案" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  const all = within(await screen.findByRole("tabpanel", { name: "全部答案" }));
  expect(all.getAllByRole("article")).toHaveLength(4);
  const answer = within(all.getByRole("article", { name: "李明" }));
  expect(answer.getByText("李明的答案")).toBeInTheDocument();
  const score = answer.getByRole("spinbutton", { name: /得分/ });
  await user.clear(score);
  await user.type(score, "7.5");
  await user.type(answer.getByLabelText("教师评语"), "请补充示例");
  await user.click(answer.getByRole("button", { name: "保存评分" }));
  expect(await answer.findByText("已保存")).toBeInTheDocument();
  expect(save).toHaveBeenCalledWith("/api/exams/exam-1/students/s1/questions/q1/score", {
    score_awarded: 7.5, feedback_comment: "请补充示例",
  });

  await user.click(screen.getByRole("tab", { name: "按学生查看" }));
  expect(screen.getByRole("button", { name: "李明 7.5 分" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "返回课堂逐题" }));
  expect(await screen.findByRole("heading", { name: "课堂练习示例" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "返回课程详情" })).toBeInTheDocument();
});

it("shows one answer at a time with current scores and retains drafts across student and view changes", async () => {
  const save = renderClassroom(answersPath);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: "按学生查看" }));
  const nav = () => within(screen.getByRole("navigation", { name: "学生导航" }));
  expect(nav().getByRole("button", { name: "李明 8 分" })).toBeInTheDocument();
  expect(nav().getByRole("button", { name: "王宁 6 分" })).toBeInTheDocument();
  expect(nav().getByRole("button", { name: "刘芳 0 分" })).toBeInTheDocument();
  await user.click(nav().getByRole("button", { name: "陈洁 待评分" }));
  expect(screen.queryByText("李明的答案")).not.toBeInTheDocument();
  expect(screen.getByText("陈洁的答案")).toBeInTheDocument();
  const ungraded = screen.getByRole("spinbutton", { name: /得分/ });
  expect(ungraded).toHaveValue(null);
  await user.type(ungraded, "0");

  await user.click(nav().getByRole("button", { name: "王宁 6 分" }));
  expect(screen.getByText("王宁的答案")).toBeInTheDocument();
  expect(screen.getByRole("spinbutton", { name: /得分/ })).toHaveValue(6);
  await user.click(screen.getByRole("tab", { name: "全部答案" }));
  expect(within(screen.getByRole("article", { name: "陈洁" })).getByRole("spinbutton", { name: /得分/ })).toHaveValue(0);
  await user.click(screen.getByRole("tab", { name: "按学生查看" }));
  await user.click(nav().getByRole("button", { name: "陈洁 待评分" }));
  await user.click(screen.getByRole("button", { name: "保存评分" }));
  expect(await nav().findByRole("button", { name: "陈洁 0 分" })).toHaveAttribute("aria-current", "true");
  expect(save).toHaveBeenCalledWith("/api/exams/exam-1/students/s3/questions/q1/score", {
    score_awarded: 0, feedback_comment: "",
  });

  await user.click(screen.getByRole("button", { name: "返回课堂逐题" }));
  expect(await screen.findByRole("heading", { name: "课堂练习示例" })).toBeInTheDocument();
});

it("enlarges inline and attached images in the answer views and restores focus on close", async () => {
  renderClassroom(answersPath);
  const user = userEvent.setup();
  const thumbnail = await screen.findByRole("button", { name: "放大图片：答题截图" });
  await user.click(thumbnail);
  const preview = screen.getByRole("dialog", { name: "图片预览" });
  expect(within(preview).getByAltText("答题截图")).toHaveAttribute("src", "/api/uploads/files/answer.png");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(thumbnail).toHaveFocus());
  expect(screen.queryByRole("dialog", { name: "图片预览" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("tab", { name: "按学生查看" }));
  await user.click(screen.getByRole("button", { name: "放大图片：补充图片" }));
  const attachment = screen.getByRole("dialog", { name: "图片预览" });
  expect(within(attachment).getByAltText("补充图片")).toHaveAttribute("src", "/api/uploads/files/evidence.jpg");
  await user.click(within(attachment).getByRole("button", { name: "Close" }));
  expect(screen.getByRole("tabpanel", { name: "按学生查看" })).toBeVisible();
});
