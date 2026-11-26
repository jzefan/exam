import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "playwright-token");
    localStorage.setItem("user", JSON.stringify({ id: "code-editor-student" }));
  });
  await page.route("**/api/student/exams/code-editor/answers", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/student/exams/code-editor/start", (route) =>
    route.fulfill({
      json: {
        exam_id: "code-editor",
        title: "编程考试",
        category: "exam",
        started_at: new Date().toISOString(),
        duration_minutes: 60,
        end_time: null,
        max_switch_count: 0,
        switch_count: 0,
        allow_retake: false,
        saved_answers: {},
        questions: [1, 2].map((number) => ({
          question_id: `code-${number}`,
          order: number,
          score: 10,
          type: "code",
          title: `编程题 ${number}`,
          content: { starter_code: { python: `# problem_${number}` } },
          options: null,
        })),
      },
    }),
  );
  await page.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
});

test("switches between code questions with the public CDN blocked", async ({ page }) => {
  await page.goto("/my-exams/code-editor/take");

  const editor = page.locator(".monaco-editor");
  const code = editor.locator(".view-lines");
  await expect(code).toContainText("problem_1", { timeout: 15_000 });
  await editor.locator(".view-line").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" saved");
  await expect(code).toContainText("saved");

  await page.getByRole("button", { name: "下一题", exact: true }).click();
  await expect(code).toContainText("problem_2");
  await expect(code).not.toContainText("saved");
  await page.getByRole("button", { name: "上一题", exact: true }).click();
  await expect(code).toContainText("saved");
});

for (const failure of ["fail", "stall"] as const) {
  test(`keeps code editable when Monaco assets ${failure}`, async ({ page }) => {
    await page.route("**/monaco-runtime*", (route) => {
      // Leaving the request pending exercises the loading timeout.
      if (failure === "fail") return route.abort();
    });
    await page.goto("/my-exams/code-editor/take");

    const input = page.getByRole("textbox", { name: "代码编辑器" });
    await expect(input).toHaveValue("# problem_1", { timeout: 10_000 });
    await input.fill("print(1)");
    await input.press("ArrowRight");
    await expect(input).toHaveValue("print(1)");

    await page.getByRole("button", { name: "下一题", exact: true }).click();
    await expect(input).toHaveValue("# problem_2", { timeout: 3_000 });
    await page.getByRole("button", { name: "上一题", exact: true }).click();
    await expect(input).toHaveValue("print(1)");
  });
}
