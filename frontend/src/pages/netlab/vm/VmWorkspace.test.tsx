import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { VmWorkspace } from "./VmWorkspace";
import { openConsole } from "./console-session";

vi.mock("./console-session", () => ({ openConsole: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

it("keeps the running guest across topics and discards a check from the previous task", async () => {
  let finishCheck!: (result: [boolean, boolean]) => void;
  const pending = new Promise<[boolean, boolean]>((resolve) => {
    finishCheck = resolve;
  });
  const check = vi.fn().mockReturnValueOnce(pending).mockResolvedValue([true, true]);
  const dispose = vi.fn();
  vi.mocked(openConsole).mockReturnValue({ check, dispose, interrupt: vi.fn() });
  const onSubmit = vi.fn().mockResolvedValue(true);
  const props = { tier: "standard" as const, onSubmit, onReset: vi.fn() };
  const view = render(<VmWorkspace {...props} topic="ch01_vm" />);
  expect(openConsole).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "检查并提交" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "启动虚拟机" }));
  await vi.waitFor(() => expect(openConsole).toHaveBeenCalledTimes(1));
  act(() => vi.mocked(openConsole).mock.calls[0][1]());
  fireEvent.click(screen.getByRole("button", { name: "检查并提交" }));
  view.rerender(<VmWorkspace {...props} topic={null} />);
  view.rerender(<VmWorkspace {...props} topic="ch04_vm" />);
  await act(async () => finishCheck([true, true]));
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "检查并提交" }));
  await screen.findByText("实训成绩已保存。");
  expect(check.mock.calls).toEqual([["ch01_vm"], ["ch04_vm"]]);
  expect(openConsole).toHaveBeenCalledTimes(1);
  expect(dispose).not.toHaveBeenCalled();
  view.unmount();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("releases an exited guest and lets the student start a fresh one", async () => {
  const dispose = vi.fn();
  vi.mocked(openConsole).mockReturnValue({ check: vi.fn(), dispose, interrupt: vi.fn() });
  render(<VmWorkspace topic="ch01_vm" tier="standard" onSubmit={vi.fn()} onReset={vi.fn()} />);
  const start = () => fireEvent.click(screen.getByRole("button", { name: "启动虚拟机" }));

  start();
  await vi.waitFor(() => expect(openConsole).toHaveBeenCalledTimes(1));
  const [, ready, , exit] = vi.mocked(openConsole).mock.calls[0];
  act(() => ready());
  expect(screen.getByRole("button", { name: "检查并提交" })).toBeEnabled();

  act(() => exit());
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(screen.getByText("已退出")).toBeVisible();
  expect(screen.getByRole("button", { name: "检查并提交" })).toBeDisabled();
  start();
  await vi.waitFor(() => expect(openConsole).toHaveBeenCalledTimes(2));
  act(() => vi.mocked(openConsole).mock.calls[1][1]());
  expect(screen.getByText("运行中")).toBeVisible();
});
