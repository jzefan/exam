import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { MemoryRouter } from "react-router-dom"

import { JobModelGraphWorkspace } from "./index"
import type { JobAnalysis, JobModelGraphOverview, SkillDetail } from "./types"

// React Flow needs a sized container + ResizeObserver that jsdom lacks, so we
// mock it: nodes render as buttons exposing their label and forwarding clicks.
vi.mock("@xyflow/react", async () => {
  const React = await import("react")
  return {
    ReactFlow: ({
      nodes,
      onNodeClick,
    }: {
      nodes: Array<{ id: string; data: { label: string } }>
      onNodeClick?: (event: unknown, node: unknown) => void
    }) => (
      <div data-testid="rf-canvas">
        {nodes.map((node) => (
          <button
            key={node.id}
            type="button"
            data-node-id={node.id}
            onClick={(event) => onNodeClick?.(event, node)}
          >
            {node.data.label}
          </button>
        ))}
      </div>
    ),
    Background: () => null,
    Controls: () => null,
    Handle: () => null,
    Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
    BackgroundVariant: { Dots: "dots", Lines: "lines", Cross: "cross" },
    useNodesState: (initial: unknown[]) => {
      const [value, setValue] = React.useState(initial)
      return [value, setValue, () => {}]
    },
    useEdgesState: (initial: unknown[]) => {
      const [value, setValue] = React.useState(initial)
      return [value, setValue, () => {}]
    },
  }
})

const fetchMock = vi.fn()

const overview: JobModelGraphOverview = {
  jobs: [
    {
      id: "job-1",
      current_version_id: "version-1",
      job_role: "后端工程师",
      model_type: "standard",
      status: "published",
      industry_name: "互联网",
      direction_name: "研发",
      skill_count: 1,
      version: 3,
    },
  ],
  skills: [
    {
      id: "skill-1",
      job_model_id: "job-1",
      dimension_name: "工程能力",
      name: "服务端架构",
      level: "L4",
      knowledge_point_count: 12,
      course_mapping_count: 1,
    },
  ],
  courses: [
    {
      id: "course-1",
      name: "Java 微服务",
      major_name: "软件技术",
      direction_name: "研发",
      child_knowledge_point_count: 20,
      mapped_skill_count: 1,
      resource_count: 5,
    },
  ],
  skill_course_mappings: [
    {
      id: "mapping-1",
      skill_id: "skill-1",
      course_root_knowledge_point_id: "course-1",
      relation_type: "recommended",
      match_type: "manual",
      status: "active",
      source_type: "skill",
      target_type: "course",
    },
  ],
  layout_scope: {
    scope_type: "org_overview",
    scope_id: "org-1",
  },
  layout: null,
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem("access_token", "token-1")
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

function mockJsonResponse(body: unknown) {
  return {
    ok: true,
    json: async () => body,
  } as Response
}

describe("JobModelGraphWorkspace", () => {
  it("loads overview with auth and renders required workspace controls", async () => {
    fetchMock.mockResolvedValueOnce(mockJsonResponse(overview))

    render(
      <MemoryRouter>
        <JobModelGraphWorkspace />
      </MemoryRouter>,
    )

    expect(await screen.findByRole("heading", { name: "岗位-课程图谱" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "返回岗位列表" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "企业快速生成" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "保存布局" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "自动排版" })).toBeInTheDocument()
    // Jobs live in the categorized tree; the focused job's mapped course is on the canvas.
    const tree = await screen.findByTestId("job-tree")
    expect(await within(tree).findByRole("button", { name: /后端工程师/ })).toBeInTheDocument()
    const canvas = screen.getByTestId("rf-canvas")
    expect(await within(canvas).findByRole("button", { name: /Java 微服务/ })).toBeInTheDocument()

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/job-models/graph/overview",
      expect.objectContaining({
        headers: { Authorization: "Bearer token-1" },
      }),
    )
  })

  it("switches the detail panel from job details to course details", async () => {
    fetchMock.mockResolvedValueOnce(mockJsonResponse(overview))

    render(
      <MemoryRouter>
        <JobModelGraphWorkspace />
      </MemoryRouter>,
    )

    const tree = await screen.findByTestId("job-tree")
    await userEvent.click(await within(tree).findByRole("button", { name: /后端工程师/ }))

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "岗位详情" })).toBeInTheDocument(),
    )
    expect(screen.getAllByText("服务端架构").length).toBeGreaterThan(0)

    const canvas = screen.getByTestId("rf-canvas")
    await userEvent.click(await within(canvas).findByRole("button", { name: /Java 微服务/ }))

    const detail = screen.getByRole("heading", { name: "课程详情" }).closest("aside")
    expect(detail).not.toBeNull()
    expect(within(detail as HTMLElement).getByText("软件技术", { exact: false })).toBeInTheDocument()
  })

  it("shows course-only mappings and knowledge-point question evidence from a skill node", async () => {
    const skillDetail: SkillDetail = {
      description: "设计和调试微服务",
      skill_knowledge_points: [{ id: "skill-point", name: "服务故障隔离" }],
      can_edit_mappings: false,
      can_read_questions: true,
      courses: [
        { id: "course-1", name: "Java 微服务", mapping_status: "confirmed", knowledge_points: [] },
        {
          id: "course-2",
          name: "分布式系统",
          mapping_status: null,
          knowledge_points: [{
            id: "course-point",
            name: "熔断与恢复",
            parent_name: "服务治理",
            links: [{
              skill_knowledge_point_id: "skill-point",
              skill_knowledge_point_name: "服务故障隔离",
              status: "confirmed",
            }],
            question_count: 2,
            questions: [{ id: "question-1", title: "何时触发熔断？" }],
            assessments: [],
          }],
        },
      ],
    }
    fetchMock
      .mockResolvedValueOnce(mockJsonResponse(overview))
      .mockResolvedValueOnce(mockJsonResponse(skillDetail))

    render(<MemoryRouter><JobModelGraphWorkspace /></MemoryRouter>)
    const canvas = await screen.findByTestId("rf-canvas")
    await userEvent.click(await within(canvas).findByRole("button", { name: "服务端架构" }))

    expect(await screen.findByText("仅关联课程")).toBeInTheDocument()
    expect(screen.getByText("待关联具体课程知识点")).toBeInTheDocument()
    expect(screen.getByText("熔断与恢复")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "何时触发熔断？" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "打开知识点题库" })).toHaveAttribute(
      "href", "/questions?knowledge_point_id=course-point",
    )
    expect(screen.queryByRole("button", { name: "补录映射" })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/job-models/graph/skills/skill-1",
      expect.objectContaining({ headers: { Authorization: "Bearer token-1" } }),
    )
    await userEvent.click(screen.getByRole("button", { name: "返回岗位详情" }))
    expect(screen.getByRole("heading", { name: "岗位详情" })).toBeInTheDocument()
  })

  it("keeps coverage and reviewed results separate and opens the selected skill", async () => {
    const metrics = {
      course: { total_points: 2, mapped_points: 1, course_count: 1, course_only_count: 0 },
      assessment: { assessed_points: 1, question_count: 2, exam_count: 0, practice_count: 1 },
      performance: { score_rate: 0, student_count: 2, answer_count: 4, question_count: 2 },
    }
    const analysis: JobAnalysis = {
      ...metrics,
      skills: [{ ...metrics, skill_id: "skill-1", skill_name: "服务端架构", dimension_name: "工程能力" }],
    }
    fetchMock
      .mockResolvedValueOnce(mockJsonResponse(overview))
      .mockResolvedValueOnce(mockJsonResponse(analysis))
      .mockResolvedValueOnce(mockJsonResponse({ description: "架构设计", courses: [], skill_knowledge_points: [], can_edit_mappings: false, can_read_questions: true }))

    render(<MemoryRouter><JobModelGraphWorkspace /></MemoryRouter>)
    await userEvent.click(await screen.findByRole("button", { name: "岗位分析" }))
    const row = await screen.findByRole("row", { name: /服务端架构/ })
    expect(within(row).getByText("2 道题 · 0 场考试 · 1 项练习")).toBeInTheDocument()
    expect(within(row).getByText("0.0%")).toBeInTheDocument()
    expect(within(row).getByText("2 人 · 2 道题 · 4 次作答")).toBeInTheDocument()
    await userEvent.click(within(row).getByRole("button", { name: "服务端架构" }))
    expect(await screen.findByText("架构设计")).toBeInTheDocument()
  })

  it("saves layout using the overview layout scope", async () => {
    fetchMock
      .mockResolvedValueOnce(mockJsonResponse(overview))
      .mockResolvedValueOnce(mockJsonResponse({}))

    render(
      <MemoryRouter>
        <JobModelGraphWorkspace />
      </MemoryRouter>,
    )

    const canvas = await screen.findByTestId("rf-canvas")
    await within(canvas).findByRole("button", { name: /后端工程师/ })
    await userEvent.click(screen.getByRole("button", { name: "保存布局" }))

    await waitFor(() => expect(screen.getByText("布局已保存")).toBeInTheDocument())
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/job-models/graph/layouts/org_overview/org-1",
      expect.objectContaining({
        method: "PUT",
        body: expect.stringContaining("layout_json"),
      }),
    )
  })
})
