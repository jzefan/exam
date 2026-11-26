import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Filter,
  Globe,
  Monitor,
  Network,
  Play,
  Radio,
  RotateCcw,
  Server,
  Shield,
  StepForward,
  Terminal,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type CliDialect = "vrp" | "ios";

export interface SimNode {
  id: string;
  label: string;
  subLabel?: string;
  kind: "pc" | "server" | "switch" | "router" | "firewall" | "dns";
  x: number; // 0..640 SVG viewBox coordinates
  y: number; // 0..240 SVG viewBox coordinates
  status?: "up" | "down" | "warn";
  hasCli?: boolean;
}

export interface SimLink {
  id: string;
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  label?: string;
  status: "up" | "down" | "trunk" | "warn";
}

export interface SimPacketHop {
  hopIndex: number;
  timeSec: string;
  linkId: string;
  fromNode: string;
  toNode: string;
  proto: string;
  srcAddr: string;
  dstAddr: string;
  srcMac: string;
  dstMac: string;
  vlanTag?: number | null;
  ttl?: number;
  len: number;
  info: string;
  decisionNote: string;
  dropped?: boolean;
  filterTags: string[];
  detailTree: string[];
  hexDump: string;
}

export interface SimDeviceConsoleSpec {
  id: string;
  name: string;
  osType: "pc" | "net_os";
  promptContext?: string; // e.g. "" | "vlan10" | "g0/1"
  logs: string[];
  syntaxManual: {
    vrp: string[];
    ios: string[];
    pc?: string[];
  };
  autocompleteHints?: string[];
  stateBadges?: { label: string; value: string; tone?: "default" | "amber" | "emerald" | "rose" }[];
}

export interface ProbeActionItem {
  key: string;
  label: string;
}

export interface NetSimWorkbenchProps {
  nodes: SimNode[];
  links: SimLink[];
  devices: SimDeviceConsoleSpec[];
  probeActions: ProbeActionItem[];
  onExecCommand: (deviceId: string, command: string, dialect: CliDialect) => {
    triggerProbeKey?: string;
  } | void;
  onRunProbe: (probeKey: string) => SimPacketHop[];
  onResetLab: () => void;
  defaultTappedLinkId?: string;
  extraControls?: ReactNode;
  forensicsPanel?: ReactNode;
}

function formatPrompt(dev: SimDeviceConsoleSpec, dialect: CliDialect): string {
  if (dev.osType === "pc") {
    return `${dev.name}>`;
  }
  const ctx = dev.promptContext ?? "";
  if (dialect === "vrp") {
    if (!ctx) return `[${dev.name}]`;
    return `[${dev.name}-${ctx}]`;
  }
  if (!ctx) return `${dev.name}(config)#`;
  return `${dev.name}(config-${ctx})#`;
}

export function NetSimWorkbench({
  nodes,
  links,
  devices,
  probeActions,
  onExecCommand,
  onRunProbe,
  onResetLab,
  defaultTappedLinkId = "ALL",
  extraControls,
  forensicsPanel,
}: NetSimWorkbenchProps) {
  const [dialect, setDialect] = useState<CliDialect>("vrp");
  const [activeDeviceId, setActiveDeviceId] = useState<string>(devices[0]?.id ?? "");
  const [cmdInput, setCmdInput] = useState("");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histCursor, setHistCursor] = useState(-1);

  const [simMode, setSimMode] = useState<"realtime" | "step">("realtime");
  const [tappedLinkId, setTappedLinkId] = useState<string>(defaultTappedLinkId);
  const [activeTrace, setActiveTrace] = useState<SimPacketHop[]>([]);
  const [activeHopIdx, setActiveHopIdx] = useState<number>(-1);
  const [capturedPackets, setCapturedPackets] = useState<SimPacketHop[]>([]);
  const [selectedPktIdx, setSelectedPktIdx] = useState<number>(0);
  const [wsFilter, setWsFilter] = useState("");

  const logBoxRef = useRef<HTMLDivElement>(null);
  const stepTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!devices.some((d) => d.id === activeDeviceId) && devices[0]) {
      setActiveDeviceId(devices[0].id);
    }
  }, [devices, activeDeviceId]);

  const activeDevice = useMemo(
    () => devices.find((d) => d.id === activeDeviceId) ?? devices[0],
    [devices, activeDeviceId],
  );

  // Auto-scroll CLI terminal output
  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [activeDevice?.logs]);

  // Clear animation timer on unmount
  useEffect(() => {
    return () => {
      if (stepTimerRef.current !== null) {
        window.clearInterval(stepTimerRef.current);
      }
    };
  }, []);

  const launchProbe = (probeKey: string) => {
    if (stepTimerRef.current !== null) {
      window.clearInterval(stepTimerRef.current);
      stepTimerRef.current = null;
    }
    const hops = onRunProbe(probeKey);
    setActiveTrace(hops);
    if (hops.length === 0) {
      setActiveHopIdx(-1);
      return;
    }

    // Record packets matching wiretap into Wireshark buffer
    const tapped = hops.filter(
      (h) => tappedLinkId === "ALL" || h.linkId === tappedLinkId,
    );
    setCapturedPackets(tapped);
    setSelectedPktIdx(0);

    if (simMode === "step") {
      setActiveHopIdx(0);
    } else {
      setActiveHopIdx(0);
      let idx = 0;
      stepTimerRef.current = window.setInterval(() => {
        idx += 1;
        if (idx >= hops.length) {
          if (stepTimerRef.current !== null) {
            window.clearInterval(stepTimerRef.current);
            stepTimerRef.current = null;
          }
          setActiveHopIdx(hops.length - 1);
        } else {
          setActiveHopIdx(idx);
        }
      }, 620);
    }
  };

  // Re-filter captured packets when student moves the physical wiretap probe
  const handleSelectWiretap = (linkId: string) => {
    setTappedLinkId(linkId);
    if (activeTrace.length > 0) {
      const next = activeTrace.filter((h) => linkId === "ALL" || h.linkId === linkId);
      setCapturedPackets(next);
      setSelectedPktIdx(0);
    }
  };

  const handleTerminalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDevice || !cmdInput.trim()) return;
    const raw = cmdInput.trim();
    setCmdHistory((prev) => [...prev.slice(-29), raw]);
    setHistCursor(-1);
    setCmdInput("");
    const res = onExecCommand(activeDevice.id, raw, dialect);
    if (res && res.triggerProbeKey) {
      window.setTimeout(() => launchProbe(res.triggerProbeKey!), 30);
    }
  };

  const handleTerminalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!activeDevice) return;
    if (e.key === "Tab") {
      e.preventDefault();
      const prefix = cmdInput.trim().toLowerCase();
      if (!prefix) return;
      const pool = [
        ...(activeDevice.autocompleteHints ?? []),
        ...(activeDevice.osType === "pc"
          ? ["ipconfig", "ipconfig /renew", "arp -a", "ping ", "tracert ", "nslookup ", "curl -i "]
          : dialect === "vrp"
            ? [
                "system-view",
                "vlan batch ",
                "interface GigabitEthernet0/0/",
                "port link-type access",
                "port default vlan ",
                "port link-type trunk",
                "port trunk allow-pass vlan ",
                "port trunk pvid vlan ",
                "ip address ",
                "undo shutdown",
                "ip route-static ",
                "dhcp select relay",
                "dhcp relay server-ip ",
                "display vlan",
                "display mac-address",
                "display ip interface brief",
                "display ip routing-table",
                "display current-configuration",
                "quit",
              ]
            : [
                "enable",
                "configure terminal",
                "vlan ",
                "interface g0/",
                "switchport mode access",
                "switchport access vlan ",
                "switchport mode trunk",
                "switchport trunk allowed vlan ",
                "switchport trunk native vlan ",
                "ip address ",
                "no shutdown",
                "ip route ",
                "ip helper-address ",
                "show vlan brief",
                "show mac address-table",
                "show ip interface brief",
                "show ip route",
                "show running-config",
                "exit",
              ]),
      ];
      const match = pool.find((cand) => cand.toLowerCase().startsWith(prefix));
      if (match) {
        setCmdInput(match);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const nextIdx = histCursor < 0 ? cmdHistory.length - 1 : Math.max(0, histCursor - 1);
      setHistCursor(nextIdx);
      setCmdInput(cmdHistory[nextIdx]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histCursor < 0) return;
      const nextIdx = histCursor + 1;
      if (nextIdx >= cmdHistory.length) {
        setHistCursor(-1);
        setCmdInput("");
      } else {
        setHistCursor(nextIdx);
        setCmdInput(cmdHistory[nextIdx]);
      }
    }
  };

  const nodeMap = useMemo(() => {
    const map: Record<string, SimNode> = {};
    for (const n of nodes) map[n.id] = n;
    return map;
  }, [nodes]);

  const currentHop = activeHopIdx >= 0 ? activeTrace[activeHopIdx] ?? null : null;

  const filteredPackets = useMemo(() => {
    const q = wsFilter.trim().toLowerCase();
    if (!q) return capturedPackets;
    return capturedPackets.filter(
      (p) =>
        p.proto.toLowerCase().includes(q) ||
        p.info.toLowerCase().includes(q) ||
        p.srcAddr.toLowerCase().includes(q) ||
        p.dstAddr.toLowerCase().includes(q) ||
        p.filterTags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [capturedPackets, wsFilter]);

  const selectedPacket =
    filteredPackets[selectedPktIdx] ?? filteredPackets[0] ?? null;

  const renderNodeIcon = (kind: SimNode["kind"]) => {
    switch (kind) {
      case "pc":
        return <Monitor size={15} />;
      case "server":
        return <Server size={15} />;
      case "dns":
        return <Globe size={15} />;
      case "switch":
        return <Network size={15} />;
      case "router":
        return <Cpu size={15} />;
      case "firewall":
        return <Shield size={15} />;
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Interactive Virtual Network Topology Stage */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#0b0c10] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
              <Activity size={15} className="text-emerald-400" />
              虚拟网络拓扑实验台
            </span>
            <span className="text-xs text-zinc-500">
              点击设备切换终端 · 点击链路挂接抓包探针
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Real-time vs Step-by-step mode switcher */}
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSimMode("realtime")}
                className={cn(
                  "rounded-md px-2.5 py-1 font-medium transition-colors",
                  simMode === "realtime"
                    ? "bg-amber-400/15 text-amber-300"
                    : "text-zinc-400 hover:text-zinc-200",
                )}
              >
                实时仿真
              </button>
              <button
                type="button"
                onClick={() => setSimMode("step")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors",
                  simMode === "step"
                    ? "bg-sky-400/15 text-sky-300"
                    : "text-zinc-400 hover:text-zinc-200",
                )}
              >
                <StepForward size={12} />
                单步逐跳
              </button>
            </div>

            {probeActions.map((act) => (
              <button
                key={act.key}
                type="button"
                onClick={() => launchProbe(act.key)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/35 transition-colors hover:bg-emerald-500/25"
              >
                <Play size={12} />
                {act.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setActiveTrace([]);
                setActiveHopIdx(-1);
                setCapturedPackets([]);
                onResetLab();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
            >
              <RotateCcw size={13} />
              重置拓扑
            </button>
          </div>
        </div>

        {/* SVG Topology Canvas (kept as dark monitor screen in both themes) */}
        <div className="netlab-keep-dark relative overflow-hidden rounded-lg border border-zinc-800/70 bg-[#08090d] p-2">
          <svg
            viewBox="0 0 660 235"
            className="mx-auto block h-auto max-h-[245px] w-full select-none"
            aria-label="可交互网络设备拓扑图"
          >
            {/* Subtle engineering grid */}
            <defs>
              <pattern id="netlab-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#18181b" strokeWidth="0.7" />
              </pattern>
            </defs>
            <rect width="660" height="235" fill="url(#netlab-grid)" rx="8" />

            {/* Links & Wiretap Probes */}
            {links.map((lnk) => {
              const a = nodeMap[lnk.from];
              const b = nodeMap[lnk.to];
              if (!a || !b) return null;
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2;
              const isTapped = tappedLinkId === lnk.id;
              const isActiveHopLink = currentHop?.linkId === lnk.id;

              const strokeColor =
                lnk.status === "down"
                  ? "#f43f5e"
                  : lnk.status === "trunk"
                    ? "#fbbf24"
                    : lnk.status === "warn"
                      ? "#fb923c"
                      : "#3f3f46";

              return (
                <g key={lnk.id}>
                  {isTapped ? (
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="#38bdf8"
                      strokeOpacity={0.24}
                      strokeWidth={9}
                      strokeLinecap="round"
                    />
                  ) : null}
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={isActiveHopLink ? "#34d399" : strokeColor}
                    strokeWidth={lnk.status === "trunk" ? 2.6 : 2}
                    strokeDasharray={lnk.status === "down" ? "5 4" : undefined}
                  />

                  {/* Port endpoint LEDs */}
                  <circle
                    cx={a.x + (b.x - a.x) * 0.22}
                    cy={a.y + (b.y - a.y) * 0.22}
                    r={3.2}
                    fill={lnk.status === "down" ? "#f43f5e" : "#34d399"}
                  />
                  <circle
                    cx={b.x - (b.x - a.x) * 0.22}
                    cy={b.y - (b.y - a.y) * 0.22}
                    r={3.2}
                    fill={lnk.status === "down" ? "#f43f5e" : "#34d399"}
                  />

                  {/* Port names */}
                  {lnk.fromPort ? (
                    <text
                      x={a.x + (b.x - a.x) * 0.27}
                      y={a.y + (b.y - a.y) * 0.27 - 6}
                      textAnchor="middle"
                      className="fill-zinc-400 font-mono text-[0.625rem]"
                    >
                      {lnk.fromPort}
                    </text>
                  ) : null}
                  {lnk.toPort ? (
                    <text
                      x={b.x - (b.x - a.x) * 0.27}
                      y={b.y - (b.y - a.y) * 0.27 - 6}
                      textAnchor="middle"
                      className="fill-zinc-400 font-mono text-[0.625rem]"
                    >
                      {lnk.toPort}
                    </text>
                  ) : null}

                  {/* Clickable Wiretap Probe Badge */}
                  <g
                    className="cursor-pointer"
                    onClick={() => handleSelectWiretap(isTapped ? "ALL" : lnk.id)}
                  >
                    <rect
                      x={mx - 33}
                      y={my - 10}
                      width={66}
                      height={20}
                      rx={5}
                      fill={isTapped ? "#0c4a6e" : "#18181b"}
                      stroke={isTapped ? "#38bdf8" : "#3f3f46"}
                      strokeWidth={1}
                    />
                    <text
                      x={mx}
                      y={my + 3.5}
                      textAnchor="middle"
                      className={cn(
                        "font-mono text-[0.625rem]",
                        isTapped ? "fill-sky-300 font-semibold" : "fill-zinc-300",
                      )}
                    >
                      {isTapped ? "● 嗅探中" : lnk.label || "挂接探针"}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Animated Packet Capsule for Current Hop */}
            {currentHop && nodeMap[currentHop.fromNode] && nodeMap[currentHop.toNode] ? (() => {
              const src = nodeMap[currentHop.fromNode];
              const dst = nodeMap[currentHop.toNode];
              const px = src.x + (dst.x - src.x) * 0.62;
              const py = src.y + (dst.y - src.y) * 0.62 - 16;
              return (
                <g>
                  <circle
                    cx={src.x + (dst.x - src.x) * 0.62}
                    cy={src.y + (dst.y - src.y) * 0.62}
                    r={6}
                    fill={currentHop.dropped ? "#f43f5e" : "#fbbf24"}
                  />
                  <rect
                    x={px - 38}
                    y={py - 11}
                    width={76}
                    height={19}
                    rx={4}
                    fill={currentHop.dropped ? "#881337" : "#422006"}
                    stroke={currentHop.dropped ? "#fb7185" : "#fbbf24"}
                    strokeWidth={1}
                  />
                  <text
                    x={px}
                    y={py + 1.5}
                    textAnchor="middle"
                    className="fill-amber-200 font-mono text-[0.625rem] font-semibold"
                  >
                    {currentHop.proto}
                    {currentHop.vlanTag ? `·V${currentHop.vlanTag}` : ""}
                  </text>
                </g>
              );
            })() : null}

            {/* Device Nodes */}
            {nodes.map((node) => {
              const isSelected = activeDeviceId === node.id;
              const canClick = devices.some((d) => d.id === node.id);
              const borderCol =
                node.status === "down"
                  ? "#f43f5e"
                  : isSelected
                    ? "#fbbf24"
                    : "#52525b";
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onClick={() => {
                    if (canClick) setActiveDeviceId(node.id);
                  }}
                  className={canClick ? "cursor-pointer" : "cursor-default"}
                >
                  <rect
                    x={-44}
                    y={-25}
                    width={88}
                    height={50}
                    rx={10}
                    fill={isSelected ? "#1c1917" : "#121318"}
                    stroke={borderCol}
                    strokeWidth={isSelected ? 2 : 1.2}
                  />
                  <text
                    x={0}
                    y={-3}
                    textAnchor="middle"
                    className={cn(
                      "font-mono text-xs font-semibold",
                      isSelected ? "fill-amber-300" : "fill-zinc-100",
                    )}
                  >
                    {node.label}
                  </text>
                  {node.subLabel ? (
                    <text
                      x={0}
                      y={13}
                      textAnchor="middle"
                      className="fill-zinc-400 font-mono text-[0.625rem]"
                    >
                      {node.subLabel}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Step-by-Step Packet Inspector Bar */}
        {currentHop ? (
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm",
              currentHop.dropped
                ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                : "border-zinc-800 bg-zinc-950/90 text-zinc-200",
            )}
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded bg-amber-400/15 px-2 py-0.5 text-amber-300">
                  Hop {activeHopIdx + 1}/{activeTrace.length}
                </span>
                <span className="font-semibold">
                  {currentHop.fromNode} → {currentHop.toNode}
                </span>
                <span className="text-zinc-400">|</span>
                <span className="text-sky-300">
                  L2: {currentHop.srcMac}→{currentHop.dstMac}
                  {currentHop.vlanTag ? ` [802.1Q VLAN ${currentHop.vlanTag}]` : ""}
                </span>
                <span className="text-zinc-400">|</span>
                <span className="text-emerald-300">
                  L3: {currentHop.srcAddr}→{currentHop.dstAddr}
                  {currentHop.ttl !== undefined ? ` (TTL=${currentHop.ttl})` : ""}
                </span>
              </div>
              <div className="text-xs text-zinc-400">
                设备转发决策：{currentHop.decisionNote}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={activeHopIdx <= 0}
                onClick={() => setActiveHopIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 disabled:opacity-40"
              >
                <ChevronLeft size={13} /> 上一跳
              </button>
              <button
                type="button"
                disabled={activeHopIdx >= activeTrace.length - 1}
                onClick={() => setActiveHopIdx((i) => Math.min(activeTrace.length - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 disabled:opacity-40"
              >
                下一跳 <ChevronRight size={13} />
              </button>
            </div>
          </div>
        ) : null}

        {extraControls ? <div>{extraControls}</div> : null}
      </div>

      {/* 2. Split Console + Live Wireshark Sniffer */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Multi-Device Stateful CLI Console */}
        <div className="flex flex-col rounded-xl border border-zinc-800/90 bg-[#08090c] p-4 lg:col-span-6 space-y-3">
          {/* Device Tabs (modern-web-guidance: tabs — single row scroll + underline indicator) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
            <div
              role="tablist"
              aria-label="选择实验设备控制台"
              className="flex items-center gap-1 overflow-x-auto"
            >
              {devices.map((dev) => {
                const selected = dev.id === activeDevice?.id;
                const nodeKind = nodeMap[dev.id]?.kind ?? (dev.osType === "pc" ? "pc" : "router");
                return (
                  <button
                    key={dev.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={(e) => {
                      setActiveDeviceId(dev.id);
                      e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                    }}
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-1.5 font-mono text-sm transition-colors",
                      selected
                        ? "border-amber-400 text-amber-300"
                        : "border-transparent text-zinc-400 hover:text-zinc-200",
                    )}
                  >
                    {renderNodeIcon(nodeKind)}
                    <span>{dev.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Dual-Syntax Dialect Switcher: Huawei VRP (eNSP) vs Cisco IOS */}
            {activeDevice?.osType === "net_os" ? (
              <div
                className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs"
                aria-label="CLI 命令语法风格切换"
              >
                <button
                  type="button"
                  onClick={() => setDialect("vrp")}
                  className={cn(
                    "rounded px-2.5 py-1 font-mono transition-colors",
                    dialect === "vrp"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  华为 VRP
                </button>
                <button
                  type="button"
                  onClick={() => setDialect("ios")}
                  className={cn(
                    "rounded px-2.5 py-1 font-mono transition-colors",
                    dialect === "ios"
                      ? "bg-sky-500/15 text-sky-300"
                      : "text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  Cisco IOS
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1 font-mono text-xs text-zinc-500">
                <Terminal size={13} /> 主机终端
              </span>
            )}
          </div>

          {/* Device Live State Badges */}
          {activeDevice?.stateBadges && activeDevice.stateBadges.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {activeDevice.stateBadges.map((b, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-3 py-2 font-mono text-xs"
                >
                  <div className="text-xs text-zinc-500">{b.label}</div>
                  <div
                    className={cn(
                      "mt-0.5 truncate font-semibold",
                      b.tone === "emerald"
                        ? "text-emerald-400"
                        : b.tone === "rose"
                          ? "text-rose-400"
                          : b.tone === "amber"
                            ? "text-amber-300"
                            : "text-zinc-200",
                    )}
                  >
                    {b.value}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Terminal Output Scrollbox (kept as dark terminal screen in both themes) */}
          <div
            ref={logBoxRef}
            className="netlab-keep-dark h-56 space-y-1.5 overflow-y-auto rounded-lg border border-zinc-800/80 bg-[#0b0d13] p-3.5 font-mono text-[0.8125rem] leading-relaxed text-zinc-200"
          >
            {activeDevice?.logs.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "whitespace-pre-wrap break-words",
                  line.includes("Error") || line.includes("失败") || line.includes("timed out")
                    ? "text-rose-400"
                    : line.startsWith("%") || line.startsWith("Info:") || line.includes("!!!!!")
                      ? "text-emerald-400"
                      : "text-zinc-200",
                )}
              >
                {line}
              </div>
            ))}
          </div>

          {/* Command Input Form */}
          {activeDevice ? (
            <form onSubmit={handleTerminalSubmit} className="flex gap-2">
              <span className="flex shrink-0 items-center rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 font-mono text-xs text-amber-300">
                {formatPrompt(activeDevice, dialect)}
              </span>
              <input
                type="text"
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
                onKeyDown={handleTerminalKeyDown}
                placeholder="输入命令回车执行（支持 Tab 补全、? 查看帮助、↑↓ 历史命令）"
                aria-label={`${activeDevice.name} 命令输入框`}
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg bg-zinc-800 px-3.5 py-2 text-sm font-medium text-zinc-100 transition-colors hover:bg-zinc-700"
              >
                执行
              </button>
            </form>
          ) : null}

          {/* Native <details> Syntax Reference Manual (modern-web-guidance: search-hidden-content) */}
          {activeDevice ? (
            <details className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5 text-sm">
              <summary className="cursor-pointer select-none font-medium text-zinc-400 hover:text-zinc-200">
                命令语法手册（{activeDevice.osType === "pc" ? "终端诊断命令" : dialect === "vrp" ? "华为 eNSP VRP 语法模板" : "Cisco IOS 语法模板"}）
              </summary>
              <div className="mt-2 space-y-1.5 border-t border-zinc-800/70 pt-2.5 font-mono text-[0.8125rem] text-zinc-300">
                {(activeDevice.osType === "pc"
                  ? activeDevice.syntaxManual.pc ?? []
                  : activeDevice.syntaxManual[dialect]
                ).map((tpl, idx) => (
                  <div key={idx} className="text-zinc-400">
                    • <span className="text-amber-200/90">{tpl}</span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>

        {/* Right: Dynamic Live Wireshark Sniffer */}
        <div className="flex flex-col rounded-xl border border-zinc-800/90 bg-[#0b0c10] p-4 lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-sky-300">
              <Radio size={15} />
              <span>Wireshark 实时链路抓包仪</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-zinc-500">当前探针：</span>
              <select
                value={tappedLinkId}
                onChange={(e) => handleSelectWiretap(e.target.value)}
                aria-label="选择抓包探针挂载链路"
                className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-sky-300"
              >
                <option value="ALL">全拓扑链路汇总</option>
                {links.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.from} ⇄ {l.to} {l.label ? `(${l.label})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Wireshark Display Filter */}
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
            <Filter size={14} className="shrink-0 text-sky-400" />
            <input
              type="text"
              value={wsFilter}
              onChange={(e) => {
                setWsFilter(e.target.value);
                setSelectedPktIdx(0);
              }}
              placeholder="输入显示过滤器，如 arp / icmp / vlan / tcp / dns / dhcp / http"
              aria-label="Wireshark 显示过滤器"
              className="min-w-0 flex-1 bg-transparent font-mono text-sm text-emerald-300 outline-none placeholder:text-zinc-500"
            />
            {wsFilter ? (
              <button
                type="button"
                onClick={() => setWsFilter("")}
                className="font-mono text-xs text-zinc-400 hover:text-zinc-200"
              >
                清空
              </button>
            ) : null}
          </div>

          {/* Accessible Scrollable Packet Table (modern-web-guidance: responsive-table) */}
          <div
            tabIndex={0}
            role="region"
            aria-label="实时捕获的数据包列表"
            className="h-48 overflow-auto rounded-lg border border-zinc-800 bg-[#08090d] font-mono text-[0.8125rem]"
          >
            {filteredPackets.length === 0 ? (
              <div className="flex h-full items-center justify-center px-4 text-center font-sans text-sm text-zinc-500">
                暂无捕获报文。请在左侧终端执行命令或点击拓扑上方“发起流量”按钮产生真实通信帧。
              </div>
            ) : (
              <table className="w-full border-separate border-spacing-0 text-left">
                <thead className="sticky top-0 z-10 bg-zinc-900 text-xs text-zinc-400">
                  <tr>
                    <th className="px-2.5 py-2">No.</th>
                    <th className="px-2.5 py-2">Time</th>
                    <th className="px-2.5 py-2">Src</th>
                    <th className="px-2.5 py-2">Dst</th>
                    <th className="px-2.5 py-2">Proto</th>
                    <th className="px-2.5 py-2">Info</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {filteredPackets.map((pkt, idx) => {
                    const isSel = selectedPacket === pkt;
                    return (
                      <tr
                        key={`${pkt.hopIndex}-${idx}`}
                        onClick={() => setSelectedPktIdx(idx)}
                        className={cn(
                          "cursor-pointer transition-colors",
                          isSel
                            ? "bg-sky-500/20 text-sky-100"
                            : pkt.dropped
                              ? "bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                              : "text-zinc-300 hover:bg-zinc-900",
                        )}
                      >
                        <td className="px-2.5 py-1.5">{idx + 1}</td>
                        <td className="px-2.5 py-1.5">{pkt.timeSec}</td>
                        <td className="whitespace-nowrap px-2.5 py-1.5">{pkt.srcAddr}</td>
                        <td className="whitespace-nowrap px-2.5 py-1.5">{pkt.dstAddr}</td>
                        <td className="px-2.5 py-1.5 font-semibold text-amber-300">{pkt.proto}</td>
                        <td className="max-w-[220px] truncate px-2.5 py-1.5">{pkt.info}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Protocol Layer Tree + Hex Dump */}
          {selectedPacket ? (
            <div className="grid gap-3 rounded-lg border border-zinc-800 bg-zinc-950/90 p-3.5 font-mono text-xs sm:grid-cols-12">
              <div className="space-y-1 text-zinc-300 sm:col-span-7">
                <div className="text-zinc-500">
                  协议分层解析树（链路 {selectedPacket.fromNode}→{selectedPacket.toNode}）
                </div>
                {selectedPacket.detailTree.map((line, i) => (
                  <div
                    key={i}
                    className={cn(
                      "leading-relaxed",
                      i === 0
                        ? "text-amber-300"
                        : line.includes("802.1Q") || line.includes("Alert") || line.includes("Drop")
                          ? "text-sky-300 font-semibold"
                          : "pl-2 text-zinc-300",
                    )}
                  >
                    ▸ {line}
                  </div>
                ))}
              </div>
              <pre className="overflow-x-auto border-t border-zinc-800 pt-2 leading-relaxed text-zinc-500 sm:col-span-5 sm:border-t-0 sm:border-l sm:pl-3 sm:pt-0">
                {selectedPacket.hexDump}
              </pre>
            </div>
          ) : null}
        </div>
      </div>

      {forensicsPanel ? <div>{forensicsPanel}</div> : null}
    </div>
  );
}
