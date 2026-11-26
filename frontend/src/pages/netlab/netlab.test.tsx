import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import * as netlabApi from "./api";
import { NetLabPage } from "./index";
import { LabCh0305 } from "./labs/SimulatorAndWiresharkLabs";
import { getTopicMissionTicket } from "./topic-guides";
import type { NetLabOverview } from "./types";

describe("NetLab Tiered Mission Tickets & Virtual Simulator", () => {
  it("generates distinct L1 / L2 / L3 mission briefs and SLA targets", () => {
    const l1 = getTopicMissionTicket("ch03_05", "foundation", 1024);
    const l2 = getTopicMissionTicket("ch03_05", "standard", 1024);
    const l3 = getTopicMissionTicket("ch03_05", "advanced", 1024);

    expect(l1.ticketCode.startsWith("L1-")).toBe(true);
    expect(l2.ticketCode.startsWith("L2-")).toBe(true);
    expect(l3.ticketCode.startsWith("L3-")).toBe(true);
    expect(l1.missionBrief).not.toEqual(l3.missionBrief);
    expect(l3.missionBrief).toContain("Native VLAN");
  });

  it("supports Huawei VRP / Cisco IOS CLI switching and live 802.1Q Wireshark capture", () => {
    const evaluations: Array<{ passed: boolean; stars: number }> = [];
    render(
      <LabCh0305
        tier="foundation"
        seed={1000}
        onEvaluate={(ev) => evaluations.push({ passed: ev.passed, stars: ev.stars })}
      />,
    );

    // Switch CLI dialect from VRP to Cisco IOS and back
    const iosBtn = screen.getByRole("button", { name: "Cisco IOS" });
    fireEvent.click(iosBtn);
    expect(screen.getByText("SW1(config)#")).toBeInTheDocument();

    const vrpBtn = screen.getByRole("button", { name: "华为 VRP" });
    fireEvent.click(vrpBtn);
    expect(screen.getByText("[SW1]")).toBeInTheDocument();

    // Configure SW1 via CLI commands
    const input = screen.getByLabelText("SW1 命令输入框");
    const execCmd = (cmd: string) => {
      fireEvent.change(input, { target: { value: cmd } });
      fireEvent.submit(input.closest("form")!);
    };

    execCmd("vlan batch 10");
    execCmd("int g0/1");
    execCmd("port link-type access");
    execCmd("port default vlan 10");
    execCmd("int g0/24");
    execCmd("port link-type trunk");
    execCmd("port trunk allow-pass vlan 10");

    // Trigger live topology probe to capture 802.1Q tagged frame on SW1_SW2 trunk
    const probeBtn = screen.getByRole("button", { name: /PC1 跨楼宇 Ping PC2/ });
    fireEvent.click(probeBtn);

    expect(screen.getAllByText(/802\.1Q/i).length).toBeGreaterThan(0);
    expect(evaluations.at(-1)?.passed).toBe(true);
    expect(evaluations.at(-1)?.stars).toBe(3);
  });

  it("defaults to standard platform style and toggles to dark lab style with persistence", async () => {
    localStorage.clear();
    const mockOverview: NetLabOverview = {
      tier_context: {
        active_tier: "standard",
        tier_label: "L2 标准应用层",
        tier_badge: "普通本科",
        tier_subtitle: "工程排障与定量规划",
        locked: true,
        lock_source: "已按班级锁定",
        can_manage_tiers: false,
        user_seed: 2026,
        available_tiers: [],
      },
      chapters: [
        {
          key: "ch01",
          order: "01",
          title: "计算机网络体系结构",
          en_title: "Overview",
          description: "第一章",
          topics: [
            {
              key: "ch01_01",
              order: "1.1",
              title: "电路交换与分组交换权衡",
              en_title: "Switching",
              summary: "分析分组长度对流水线时延与首部开销的影响",
              sim_mode: "protocol_bench",
              is_sandbox: false,
              takeaway_title: "分组交换核心折中",
              takeaway_rule: "分片过小首部膨胀，分片过大丧失多跳并行。",
            },
          ],
        },
      ],
      progress_map: {},
      quiz_map: {},
      stats: {
        total_topics: 1,
        completed_topics: 0,
        mastered_challenges: 0,
        total_stars: 0,
        max_stars: 3,
        passed_quizzes: 0,
        total_quizzes: 1,
      },
    };
    const spy = vi.spyOn(netlabApi, "fetchNetLabOverview").mockResolvedValue(mockOverview);

    const { container } = render(
      <MemoryRouter>
        <NetLabPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "电路交换与分组交换权衡" })).toBeInTheDocument();
    });

    const rootEl = container.firstElementChild as HTMLElement;
    expect(rootEl.className).toContain("netlab-theme-standard");
    expect(container.querySelectorAll(".netlab-formula-box").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".katex").length).toBeGreaterThan(0);

    const darkBtn = screen.getByRole("button", { name: "深色实验台" });
    fireEvent.click(darkBtn);
    expect(rootEl.className).not.toContain("netlab-theme-standard");
    expect(localStorage.getItem("netlab-style:guest")).toBe("dark");

    const standardBtn = screen.getByRole("button", { name: "常规样式" });
    fireEvent.click(standardBtn);
    expect(rootEl.className).toContain("netlab-theme-standard");
    expect(localStorage.getItem("netlab-style:guest")).toBeNull();

    spy.mockRestore();
  });
});
