import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";

vi.mock("./pages/dashboard", () => ({
  Dashboard: () => <h1>管理工作台</h1>,
}));
vi.mock("./pages/netlab/programs", () => ({
  LabProgramsPage: () => <h1>实训列表</h1>,
}));
vi.mock("./components/notifications/notification-center", () => ({
  NotificationCenter: () => null,
}));

afterEach(() => {
  localStorage.removeItem("access_token");
  localStorage.removeItem("user");
  window.history.replaceState({}, "", "/");
});

it("opens the training list from the platform administrator's navigation", async () => {
  localStorage.setItem("access_token", "test-token");
  localStorage.setItem(
    "user",
    JSON.stringify({ id: "admin", full_name: "管理员", primary_org: { role_name: "platform_admin" } }),
  );
  window.history.replaceState({}, "", "/dashboard");

  render(<App />);
  await screen.findByRole("heading", { name: "管理工作台" });
  fireEvent.click(screen.getByText("实训列表", { exact: true }));

  expect(await screen.findByRole("heading", { name: "实训列表" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/labs");
});
