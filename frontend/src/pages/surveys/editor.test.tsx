import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, within } from "@/test/test-utils";
import { expect, it, vi } from "vitest";
import { writeSurvey, type Suggestion } from "./api";
import { SurveyEditor } from "./editor";

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  writeSurvey: vi.fn(),
}));

it("keeps AI suggestion edits separate until the teacher adopts the validated question", async () => {
  const suggestion: Suggestion = {
    prompt: "哪种活动最有帮助？",
    kind: "single",
    options: ["课堂讲解", "小组练习"],
    required: true,
    rationale: "了解活动体验",
  };
  vi.mocked(writeSurvey).mockResolvedValueOnce(suggestion);
  render(
    <MemoryRouter>
      <SurveyEditor onSave={vi.fn()} />
    </MemoryRouter>
  );

  fireEvent.change(screen.getByLabelText(/问卷目标/), { target: { value: "了解课堂体验" } });
  fireEvent.click(screen.getByRole("button", { name: "AI 建议下一题" }));
  fireEvent.click(await screen.findByRole("button", { name: "编辑建议" }));

  let dialog = within(screen.getByRole("dialog", { name: "编辑 AI 建议" }));
  expect(dialog.getByLabelText("题干")).toHaveValue(suggestion.prompt);
  fireEvent.change(dialog.getByLabelText("题干"), { target: { value: "取消的修改" } });
  fireEvent.click(dialog.getByRole("button", { name: "取消" }));
  expect(screen.getByRole("navigation", { name: "题目导航" })).toHaveTextContent("共 0 题");

  fireEvent.click(screen.getByRole("button", { name: "编辑建议" }));
  dialog = within(screen.getByRole("dialog", { name: "编辑 AI 建议" }));
  expect(dialog.getByLabelText("题干")).toHaveValue(suggestion.prompt);
  fireEvent.change(dialog.getByLabelText("题干"), { target: { value: "哪种课堂活动最有帮助？" } });
  fireEvent.change(dialog.getByLabelText("选项 2"), { target: { value: "课堂讲解" } });
  fireEvent.click(dialog.getByRole("button", { name: "采用修改后的题目" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("请填写 2 至 15 个不同选项");

  fireEvent.change(dialog.getByLabelText("选项 2"), { target: { value: "独立练习" } });
  fireEvent.click(dialog.getByRole("switch", { name: "必答" }));
  fireEvent.click(dialog.getByRole("button", { name: "采用修改后的题目" }));

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "第 1 题" })).toHaveAttribute("aria-current", "step");
  expect(screen.getByLabelText("题干")).toHaveValue("哪种课堂活动最有帮助？");
  expect(screen.getByLabelText("选项 2")).toHaveValue("独立练习");
  expect(screen.getByRole("switch", { name: "必答" })).not.toBeChecked();
});

it("replaces suggestions with or without a one-time instruction", async () => {
  const suggest = vi.mocked(writeSurvey);
  suggest.mockReset();
  const initial: Suggestion = {
    prompt: "课堂节奏如何？",
    kind: "text",
    options: [],
    required: true,
    rationale: "了解节奏",
  };
  suggest
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce({ ...initial, prompt: "哪个环节需要放慢？" })
    .mockRejectedValueOnce(new Error("模型暂不可用"))
    .mockResolvedValueOnce({ ...initial, prompt: "请评价课堂练习的节奏", kind: "rating" })
    .mockResolvedValueOnce({ ...initial, prompt: "有哪些改进建议？" });
  render(
    <MemoryRouter>
      <SurveyEditor onSave={vi.fn()} />
    </MemoryRouter>
  );
  const goal = screen.getByLabelText(/问卷目标/);
  fireEvent.change(goal, { target: { value: "了解课堂节奏" } });
  fireEvent.click(screen.getByRole("button", { name: "AI 建议下一题" }));

  const replace = await screen.findByRole("button", { name: "换一题试试" });
  fireEvent.keyDown(replace, { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "换一题" }));
  await screen.findByText("哪个环节需要放慢？");
  expect(suggest).toHaveBeenNthCalledWith(2, "/teacher/surveys/suggest", {
    goal: "了解课堂节奏",
    existing: [],
    skipped: ["课堂节奏如何？"],
  });

  fireEvent.keyDown(replace, { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "输入提示词换一题" }));
  const dialog = within(screen.getByRole("dialog", { name: "输入提示词换一题" }));
  const generate = dialog.getByRole("button", { name: "生成新题" });
  expect(generate).toBeDisabled();
  const instruction = dialog.getByLabelText("提示词");
  fireEvent.change(instruction, { target: { value: "  改为评分题  " } });
  fireEvent.click(generate);
  expect(await dialog.findByRole("alert")).toHaveTextContent("模型暂不可用");
  expect(instruction).toHaveValue("  改为评分题  ");
  expect(screen.getByText("哪个环节需要放慢？")).toBeInTheDocument();
  fireEvent.click(generate);
  await screen.findByText("请评价课堂练习的节奏");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(goal).toHaveValue("了解课堂节奏");
  expect(suggest).toHaveBeenNthCalledWith(4, "/teacher/surveys/suggest", {
    goal: "了解课堂节奏",
    existing: [],
    skipped: ["课堂节奏如何？", "哪个环节需要放慢？"],
    instruction: "改为评分题",
  });

  fireEvent.keyDown(replace, { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "换一题" }));
  await screen.findByText("有哪些改进建议？");
  expect(suggest).toHaveBeenNthCalledWith(5, "/teacher/surveys/suggest", {
    goal: "了解课堂节奏",
    existing: [],
    skipped: ["课堂节奏如何？", "哪个环节需要放慢？", "请评价课堂练习的节奏"],
  });
});

it("shows the draft opening before the first question without counting it as a question", async () => {
  const save = vi.mocked(writeSurvey);
  save.mockReset();
  const openingText = "同学们好！\n这份问卷用于改进课程。";
  save.mockResolvedValueOnce({ id: "survey-1" });
  render(
    <MemoryRouter>
      <SurveyEditor onSave={vi.fn()} />
    </MemoryRouter>
  );

  fireEvent.change(screen.getByLabelText("问卷标题"), { target: { value: "期中反馈" } });
  fireEvent.change(screen.getByLabelText(/开场白/), { target: { value: openingText } });
  fireEvent.click(screen.getByRole("button", { name: "手动添加题目" }));
  fireEvent.change(screen.getByLabelText("题干"), { target: { value: "你对课堂有什么建议？" } });
  fireEvent.click(screen.getByRole("button", { name: "预览问卷" }));

  const preview = within(screen.getByRole("dialog", { name: "问卷预览" }));
  expect(preview.getByText(/这份问卷用于改进课程/)).toBeVisible();
  expect(preview.getByRole("progressbar", { name: "答题进度" })).toHaveAttribute("aria-valuemax", "1");
  expect(preview.getByRole("textbox", { name: "你对课堂有什么建议？" })).toBeInTheDocument();
  expect(preview.getAllByRole("textbox")).toHaveLength(1);
  fireEvent.click(preview.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
  await screen.findByText("草稿已保存");
  expect(save).toHaveBeenCalledWith(
    "/teacher/surveys",
    expect.objectContaining({
      opening_text: openingText,
      questions: [expect.objectContaining({ prompt: "你对课堂有什么建议？" })],
    }),
    "POST"
  );
});
