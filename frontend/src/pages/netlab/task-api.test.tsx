import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { labPublicationStatus, useLabClock, type LabTask } from "./task-api";

it("changes a published task from scheduled to open to closed without reloading", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-11-28T08:00:00+08:00"));
    const task: LabTask = {
      id: "task-1",
      class_id: "class-1",
      title: "网络实训",
      topic: { key: "ch01_vm", title: "网络实训", chapter_title: "概述", is_vm: true },
      tier: "standard",
      starts_at: "2026-11-28T00:00:01Z",
      due_at: "2026-11-28T00:00:02Z",
      published_at: "2026-11-28T00:00:00Z",
      closed: false,
    };
    const { result, unmount } = renderHook(() => labPublicationStatus(task, useLabClock()));
    expect(result.current).toBe("未开始");
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe("进行中");
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe("已截止");
    unmount();
  } finally {
    vi.useRealTimers();
  }
});
