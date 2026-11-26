import { useEffect, useMemo, useState } from "react";
import { NetSimWorkbench, type CliDialect, type SimLink, type SimNode, type SimPacketHop } from "../engine/NetSimWorkbench";
import type { LabRuntimeProps } from "../types";

/* ========================================================================= */
/*  ch03_04: 交换机自学习与 VLAN 广播域隔离拓扑仿真                             */
/* ========================================================================= */
export function LabCh0304({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const finVlan = tier === "foundation" ? 10 : 10 + ((seed % 3) * 10);
  const devVlan = tier === "foundation" ? 20 : finVlan + 20;

  const [portVlans, setPortVlans] = useState<Record<string, number>>({
    "g0/1": 1,
    "g0/2": 1,
    "g0/3": 1,
    "g0/4": 1,
  });
  const [curPort, setCurPort] = useState<string>("");
  const [macTable, setMacTable] = useState<{ mac: string; port: string; vlan: number }[]>([]);
  const [unicastVerified, setUnicastVerified] = useState(false);
  const [isolationVerified, setIsolationVerified] = useState(false);

  const [pcLogs, setPcLogs] = useState<string[]>([
    `PC1> ipconfig -> 192.168.10.11/24 (MAC: 00-AA-01)，对端财务机 PC2 为 192.168.10.12`,
    `PC1> 当前四台主机均处于默认 VLAN 1 同广播域，广播帧将泛洪至全部端口。`,
  ]);
  const [swLogs, setSwLogs] = useState<string[]>([
    `[SW1] 二层交换机就绪。目标：将 g0/1、g0/2 划入财务 VLAN ${finVlan}，将 g0/3、g0/4 划入研发 VLAN ${devVlan}。`,
    `[SW1] 配置后请发包验证：同 VLAN 学习单播命中，跨 VLAN 广播彻底隔离。`,
  ]);

  const resetLab = () => {
    setPortVlans({ "g0/1": 1, "g0/2": 1, "g0/3": 1, "g0/4": 1 });
    setCurPort("");
    setMacTable([]);
    setUnicastVerified(false);
    setIsolationVerified(false);
    setSwLogs([`% SW1 已恢复出厂设置（全部端口归属 VLAN 1，MAC 表已清空）。`]);
    setPcLogs([`PC1> 缓存已清空。可执行 ping 192.168.10.12 或 ping 192.168.10.13 测试。`]);
  };

  const nodes: SimNode[] = [
    { id: "PC1", label: "PC1(财务)", subLabel: `G0/1 · V${portVlans["g0/1"]}`, kind: "pc", x: 105, y: 55 },
    { id: "PC2", label: "PC2(财务)", subLabel: `G0/2 · V${portVlans["g0/2"]}`, kind: "pc", x: 105, y: 175 },
    { id: "SW1", label: "SW1 交换机", subLabel: `MAC表:${macTable.length}条`, kind: "switch", x: 330, y: 115 },
    { id: "PC3", label: "PC3(研发)", subLabel: `G0/3 · V${portVlans["g0/3"]}`, kind: "pc", x: 555, y: 55 },
    { id: "PC4", label: "PC4(研发)", subLabel: `G0/4 · V${portVlans["g0/4"]}`, kind: "pc", x: 555, y: 175 },
  ];

  const links: SimLink[] = [
    { id: "L1", from: "PC1", to: "SW1", toPort: "G0/1", label: `V${portVlans["g0/1"]}`, status: "up" },
    { id: "L2", from: "PC2", to: "SW1", toPort: "G0/2", label: `V${portVlans["g0/2"]}`, status: "up" },
    { id: "L3", from: "SW1", to: "PC3", fromPort: "G0/3", label: `V${portVlans["g0/3"]}`, status: "up" },
    { id: "L4", from: "SW1", to: "PC4", fromPort: "G0/4", label: `V${portVlans["g0/4"]}`, status: "up" },
  ];

  const runProbe = (probeKey: string): SimPacketHop[] => {
    const v1 = portVlans["g0/1"];
    const hops: SimPacketHop[] = [];

    if (probeKey === "pc1_to_pc2") {
      // Learn PC1 MAC on g0/1
      const knownPc2 = macTable.some((m) => m.mac === "00-AA-02" && m.vlan === v1);
      const nextMac = [
        ...macTable.filter((m) => m.mac !== "00-AA-01"),
        { mac: "00-AA-01", port: "g0/1", vlan: v1 },
      ];

      hops.push({
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "L1",
        fromNode: "PC1",
        toNode: "SW1",
        proto: knownPc2 ? "ICMP" : "ARP",
        srcAddr: "192.168.10.11",
        dstAddr: "192.168.10.12",
        srcMac: "00-AA-01",
        dstMac: knownPc2 ? "00-AA-02" : "FF-FF-FF-FF-FF-FF",
        vlanTag: v1,
        len: 64,
        info: knownPc2 ? "Echo (ping) request id=0x01" : "Who has 192.168.10.12? Tell 192.168.10.11",
        decisionNote: `SW1 从 g0/1 收到帧，逆向学习源 MAC 00-AA-01 → (g0/1, VLAN ${v1})`,
        filterTags: ["arp", "icmp", `vlan == ${v1}`],
        detailTree: [
          `Ethernet II, Src: 00-AA-01, Dst: ${knownPc2 ? "00-AA-02" : "Broadcast (FF:FF:FF:FF:FF:FF)"}`,
          `Switch Ingress Port: g0/1 (Access PVID = VLAN ${v1})`,
          knownPc2 ? "Internet Control Message Protocol (Echo Request)" : "Address Resolution Protocol (request)",
        ],
        hexDump: "0000  ff ff ff ff ff ff 00 aa 01 00 00 01 08 06 00 01",
      });

      const sameVlanPorts = (["g0/2", "g0/3", "g0/4"] as const).filter((p) => portVlans[p] === v1);
      if (knownPc2 && portVlans["g0/2"] === v1) {
        setUnicastVerified(true);
        hops.push({
          hopIndex: 1,
          timeSec: "0.003",
          linkId: "L2",
          fromNode: "SW1",
          toNode: "PC2",
          proto: "ICMP",
          srcAddr: "192.168.10.11",
          dstAddr: "192.168.10.12",
          srcMac: "00-AA-01",
          dstMac: "00-AA-02",
          vlanTag: v1,
          len: 64,
          info: "Unicast Direct Hit → g0/2 (零泛洪单播直达)",
          decisionNote: `命中 MAC 表项 00-AA-02 → 仅从 g0/2 单播转发，其余端口零干扰！`,
          filterTags: ["icmp"],
          detailTree: [
            "Ethernet II, Src: 00-AA-01, Dst: 00-AA-02",
            `Forwarding Decision: Unicast Hit on g0/2 (VLAN ${v1})`,
          ],
          hexDump: "0000  00 aa 02 00 aa 01 08 00 45 00 00 3c 00 01 00 00",
        });
        setPcLogs((prev) => [...prev.slice(-10), "PC1> Reply from 192.168.10.12: bytes=32 time=1ms (单播命中 MAC 表)"]);
      } else {
        for (const p of sameVlanPorts) {
          const targetNode = p === "g0/2" ? "PC2" : p === "g0/3" ? "PC3" : "PC4";
          const linkId = p === "g0/2" ? "L2" : p === "g0/3" ? "L3" : "L4";
          hops.push({
            hopIndex: hops.length,
            timeSec: "0.002",
            linkId,
            fromNode: "SW1",
            toNode: targetNode,
            proto: "ARP",
            srcAddr: "192.168.10.11",
            dstAddr: "192.168.10.12",
            srcMac: "00-AA-01",
            dstMac: "FF-FF-FF-FF-FF-FF",
            vlanTag: v1,
            len: 64,
            info: `Flood within VLAN ${v1} → ${p} (${targetNode})`,
            decisionNote: `未知/广播帧仅向同属 VLAN ${v1} 的端口 ${sameVlanPorts.join(",")} 泛洪`,
            filterTags: ["arp", "broadcast"],
            detailTree: [
              "Ethernet II, Dst: Broadcast (FF:FF:FF:FF:FF:FF)",
              `VLAN ${v1} Broadcast Domain Flood -> ${p}`,
            ],
            hexDump: "0000  ff ff ff ff ff ff 00 aa 01 08 06 00 01 08 00 06",
          });
        }
        if (portVlans["g0/2"] === v1) {
          // PC2 replies and SW1 learns PC2 MAC!
          nextMac.push({ mac: "00-AA-02", port: "g0/2", vlan: v1 });
          hops.push({
            hopIndex: hops.length,
            timeSec: "0.004",
            linkId: "L2",
            fromNode: "PC2",
            toNode: "SW1",
            proto: "ARP",
            srcAddr: "192.168.10.12",
            dstAddr: "192.168.10.11",
            srcMac: "00-AA-02",
            dstMac: "00-AA-01",
            vlanTag: v1,
            len: 64,
            info: "192.168.10.12 is at 00-AA-02 (SW1 学习 PC2 MAC)",
            decisionNote: `PC2 单播回复 ARP，SW1 学习 00-AA-02 → (g0/2, VLAN ${v1})；再次发包即可观察单播直通！`,
            filterTags: ["arp"],
            detailTree: [
              "Ethernet II, Src: 00-AA-02, Dst: 00-AA-01",
              `Switch Learned: 00-AA-02 on g0/2 (VLAN ${v1})`,
            ],
            hexDump: "0000  00 aa 01 00 aa 02 08 06 00 01 08 00 06 04 00 02",
          });
          setPcLogs((prev) => [
            ...prev.slice(-10),
            `PC1> ARP 解析完成，SW1 已学习 PC1/PC2 MAC（泛洪端口数=${sameVlanPorts.length}）。请再点一次“PC1 Ping PC2”验证单播命中！`,
          ]);
        } else {
          setPcLogs((prev) => [
            ...prev.slice(-10),
            `PC1> Request timed out: PC1(VLAN ${v1}) 与 PC2(VLAN ${portVlans["g0/2"]}) 不在同一 VLAN！`,
          ]);
        }
      }
      setMacTable(
        Array.from(new Map(nextMac.map((item) => [item.mac, item])).values()),
      );
    } else if (probeKey === "pc1_to_pc3_iso") {
      const isolated = portVlans["g0/1"] !== portVlans["g0/3"];
      if (isolated && portVlans["g0/1"] === finVlan && portVlans["g0/3"] === devVlan) {
        setIsolationVerified(true);
      }
      hops.push({
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "L1",
        fromNode: "PC1",
        toNode: "SW1",
        proto: "ARP",
        srcAddr: "192.168.10.11",
        dstAddr: "192.168.10.13",
        srcMac: "00-AA-01",
        dstMac: "FF-FF-FF-FF-FF-FF",
        vlanTag: v1,
        dropped: isolated,
        len: 64,
        info: isolated
          ? `VLAN ${v1} 广播被阻断，未泄露至研发部 VLAN ${portVlans["g0/3"]}`
          : `危险：PC3 仍与 PC1 同处 VLAN ${v1}，研发端口收到财务广播！`,
        decisionNote: isolated
          ? `二层隔离生效：SW1 严禁将 VLAN ${v1} 广播帧转发至 VLAN ${portVlans["g0/3"]} 端口 g0/3、g0/4`
          : `隔离未生效：g0/1 与 g0/3 同属 VLAN ${v1}，广播泄露至 PC3`,
        filterTags: ["arp", "vlan"],
        detailTree: [
          `Ingress VLAN: ${v1}, Target Port g0/3 VLAN: ${portVlans["g0/3"]}`,
          isolated ? "Action: ISOLATED (Blocked across VLAN boundary)" : "Action: FLOODED to g0/3 (Same VLAN!)",
        ],
        hexDump: "0000  ff ff ff ff ff ff 00 aa 01 81 00 00 0a 08 06 00",
      });
      setPcLogs((prev) => [
        ...prev.slice(-10),
        isolated
          ? `PC1> 跨部门隔离测试通过：ARP 广播被限制在 VLAN ${v1} 内，PC3(VLAN ${portVlans["g0/3"]}) 零抓包泄露。`
          : `PC1> 警告：PC3 仍收到了财务部广播帧，请划分 VLAN ${finVlan} 与 VLAN ${devVlan}！`,
      ]);
    }
    return hops;
  };

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (devId === "PC1") {
      if (lower.includes("192.168.10.12")) {
        return { triggerProbeKey: "pc1_to_pc2" };
      }
      if (lower.includes("192.168.10.13")) {
        return { triggerProbeKey: "pc1_to_pc3_iso" };
      }
      if (lower === "ipconfig") {
        setPcLogs((p) => [...p.slice(-10), "PC1> IPv4: 192.168.10.11/24  MAC: 00-AA-01"]);
        return;
      }
      setPcLogs((p) => [...p.slice(-10), `PC1> ${cmd} -> 支持 ping 192.168.10.12 或 ping 192.168.10.13`]);
      return;
    }

    // SW1 CLI
    const nextLogs = [`${dialect === "vrp" ? `[SW1${curPort ? `-${curPort}` : ""}]` : `SW1(config${curPort ? "-if" : ""})#`} ${cmd}`];
    if (cmd === "?") {
      nextLogs.push(
        dialect === "vrp"
          ? "支持命令: interface g0/1..g0/4 | port link-type access | port default vlan <id> | display mac-address | display vlan | quit"
          : "支持命令: interface g0/1..g0/4 | switchport mode access | switchport access vlan <id> | show mac address-table | show vlan brief | exit",
      );
    } else if (/^(int|interface)\s+/.test(lower)) {
      const m = lower.match(/0\/(?:0\/)?([1-4])/);
      if (m) {
        const p = `g0/${m[1]}`;
        setCurPort(p);
        nextLogs.push(`% 已进入接口 ${p} 视图。`);
      } else {
        nextLogs.push("% Error: 请输入有效端口 g0/1 ~ g0/4（或 GigabitEthernet0/0/1 ~ 4）。");
      }
    } else if (lower === "quit" || lower === "exit" || lower === "system-view" || lower === "enable" || lower === "configure terminal") {
      if (lower === "quit" || lower === "exit") setCurPort("");
      nextLogs.push("% 视图切换成功。");
    } else if (lower.includes("link-type access") || lower.includes("mode access")) {
      nextLogs.push(curPort ? `Info: 接口 ${curPort} 已确认为 Access 接入模式。` : "% Error: 请先进入接口视图。");
    } else if (/vlan\s+(\d+)/.test(lower) && (lower.includes("default") || lower.includes("access"))) {
      if (!curPort) {
        nextLogs.push("% Error: 请先通过 interface g0/x 进入对应端口视图！");
      } else {
        const vid = Number(lower.match(/(\d+)\s*$/)?.[1] ?? 1);
        setPortVlans((prev) => ({ ...prev, [curPort]: vid }));
        nextLogs.push(`Info: 端口 ${curPort} 已划入 VLAN ${vid}。`);
      }
    } else if (lower.startsWith("vlan ")) {
      nextLogs.push(`Info: VLAN 已就绪，请进入接口 g0/1~g0/4 绑定对应 VLAN。`);
    } else if (lower.includes("mac")) {
      if (macTable.length === 0) {
        nextLogs.push("MAC Address Table is empty.");
      } else {
        macTable.forEach((r) => nextLogs.push(`  ${r.mac}   DYNAMIC   ${r.port}   VLAN ${r.vlan}`));
      }
    } else if (lower.includes("display vlan") || lower.includes("show vlan")) {
      Object.entries(portVlans).forEach(([p, v]) => nextLogs.push(`  Port ${p}  -->  Access VLAN ${v}`));
    } else {
      nextLogs.push("% Unknown command. 输入 ? 查看当前设备支持命令。");
    }
    setSwLogs((p) => [...p.slice(-14), ...nextLogs]);
  };

  useEffect(() => {
    const finOk = portVlans["g0/1"] === finVlan && portVlans["g0/2"] === finVlan;
    const devOk = portVlans["g0/3"] === devVlan && portVlans["g0/4"] === devVlan;
    const checks = [
      { label: `财务端口 g0/1,g0/2 划入 VLAN ${finVlan}`, done: finOk, detail: `当前 V${portVlans["g0/1"]}/V${portVlans["g0/2"]}` },
      { label: `研发端口 g0/3,g0/4 划入 VLAN ${devVlan}`, done: devOk, detail: `当前 V${portVlans["g0/3"]}/V${portVlans["g0/4"]}` },
      { label: "触发发包完成 MAC 表自学习与单播直通", done: unicastVerified },
      { label: "触发跨部门测试验证二层广播隔离", done: isolationVerified },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = finOk && devOk && unicastVerified && (tier === "foundation" || isolationVerified);
    const stars: 0 | 1 | 2 | 3 = passed && isolationVerified ? 3 : passed ? 2 : doneCount >= 2 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 4) * 100),
      statusText: passed
        ? `VLAN ${finVlan}/${devVlan} 广播域隔离生效，MAC 自学习单播命中验证通过`
        : `已完成 ${doneCount}/4 项验收（需划分两个部门 VLAN 并分别运行同部门单播测试与跨部门隔离验证）`,
      metrics: { portVlans, learnedMacs: macTable.length, unicastVerified, isolationVerified },
      checks,
      stateDiffs: [
        { label: "财务部端口 (g0/1,g0/2)", before: "默认全混杂 VLAN 1", after: `Access VLAN ${portVlans["g0/1"]}, ${portVlans["g0/2"]}`, ok: finOk },
        { label: "研发部端口 (g0/3,g0/4)", before: "默认全混杂 VLAN 1", after: `Access VLAN ${portVlans["g0/3"]}, ${portVlans["g0/4"]}`, ok: devOk },
        { label: "同 VLAN 转发行为", before: "未知目的泛洪全网", after: unicastVerified ? "命中 MAC 表零泛洪单播" : "尚未触发第二次单播命中", ok: unicastVerified },
      ],
      debriefSummary:
        "交换机收到帧先按入端口与源 MAC 逆向建表，首次未知目的向同 VLAN 广播；二次通信直接查表点对点单播，异 VLAN 连 ARP 广播都无法跨越。",
    });
  }, [portVlans, finVlan, devVlan, unicastVerified, isolationVerified, macTable.length, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={nodes}
      links={links}
      devices={[
        {
          id: "SW1",
          name: "SW1",
          osType: "net_os",
          promptContext: curPort,
          logs: swLogs,
          stateBadges: [
            { label: "财务目标 VLAN", value: `VLAN ${finVlan}`, tone: "amber" },
            { label: "研发目标 VLAN", value: `VLAN ${devVlan}`, tone: "amber" },
            { label: "已学 MAC 表项", value: `${macTable.length} 条`, tone: macTable.length >= 2 ? "emerald" : "default" },
          ],
          syntaxManual: {
            vrp: [
              `interface GigabitEthernet0/0/1  (或简写 int g0/1 ~ g0/4)`,
              `port link-type access`,
              `port default vlan <vlan-id>   (目标: g0/1,2 设为 ${finVlan}；g0/3,4 设为 ${devVlan})`,
              `display vlan / display mac-address`,
            ],
            ios: [
              `interface g0/1  (支持 g0/1 ~ g0/4)`,
              `switchport mode access`,
              `switchport access vlan <vlan-id>  (目标: g0/1,2 设为 ${finVlan}；g0/3,4 设为 ${devVlan})`,
              `show vlan brief / show mac address-table`,
            ],
          },
        },
        {
          id: "PC1",
          name: "PC1",
          osType: "pc",
          logs: pcLogs,
          syntaxManual: {
            vrp: [],
            ios: [],
            pc: ["ipconfig", "ping 192.168.10.12  (测试同部门 PC2)", "ping 192.168.10.13  (验证跨部门 PC3 隔离)"],
          },
        },
      ]}
      probeActions={[
        { key: "pc1_to_pc2", label: "PC1 Ping PC2 (同部门学习)" },
        { key: "pc1_to_pc3_iso", label: "PC1 Ping PC3 (跨VLAN隔离检验)" },
      ]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={resetLab}
    />
  );
}

/* ========================================================================= */
/*  ch03_05: 双交换机 CLI 配置与 802.1Q Trunk 标签透传仿真                      */
/* ========================================================================= */
interface SwTrunkState {
  vlans: number[];
  curIf: string;
  accessVlanG1: number;
  accessModeG1: "access" | "unconfigured";
  trunkModeG24: "trunk" | "access" | "unconfigured";
  trunkAllowed: number[];
  nativeVlan: number;
  logs: string[];
}

export function LabCh0305({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const targetVlan = tier === "foundation" ? 10 : 10 + ((seed % 4) * 10);
  // L3 injects a subtle Native VLAN (PVID) mismatch on SW2 (PVID=99 instead of 1)
  const initialSw2Native = tier === "advanced" ? 99 : 1;

  const makeInitSw1 = (): SwTrunkState => ({
    vlans: [1],
    curIf: "",
    accessVlanG1: 1,
    accessModeG1: "unconfigured",
    trunkModeG24: "unconfigured",
    trunkAllowed: [1],
    nativeVlan: 1,
    logs: [
      `[SW1] 楼宇 A 接入交换机：PC1 连接 g0/1，上联楼宇 B 干道口为 g0/24。`,
      `[SW1] 待办：创建 VLAN ${targetVlan}，配置 g0/1 为 Access VLAN ${targetVlan}，配置 g0/24 为 Trunk 并放行 VLAN ${targetVlan}。`,
    ],
  });

  const makeInitSw2 = (): SwTrunkState => ({
    vlans: tier === "foundation" ? [1, targetVlan] : [1],
    curIf: "",
    accessVlanG1: tier === "foundation" ? targetVlan : 1,
    accessModeG1: tier === "foundation" ? "access" : "unconfigured",
    trunkModeG24: tier === "foundation" ? "trunk" : "unconfigured",
    trunkAllowed: tier === "foundation" ? [1, targetVlan] : [1],
    nativeVlan: initialSw2Native,
    logs:
      tier === "foundation"
        ? [`[SW2] 楼宇 B 交换机已预配就绪（g0/1 Access VLAN ${targetVlan}, g0/24 Trunk），请重点完成左侧 SW1 配置！`]
        : [
            `[SW2] 楼宇 B 交换机尚未配置（点击顶部 SW2 标签切换配置）${tier === "advanced" ? "，且存在隐藏 PVID/Native VLAN 错配隐患，请用 display/show 排查" : ""}！`,
          ],
  });

  const [sw1, setSw1] = useState<SwTrunkState>(makeInitSw1);
  const [sw2, setSw2] = useState<SwTrunkState>(makeInitSw2);
  const [pingVerified, setPingVerified] = useState(false);

  useEffect(() => {
    setSw1(makeInitSw1());
    setSw2(makeInitSw2());
    setPingVerified(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier, targetVlan]);

  const applySwCli = (
    devName: string,
    prev: SwTrunkState,
    rawCmd: string,
    dialect: CliDialect,
  ): SwTrunkState => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    const next: SwTrunkState = {
      ...prev,
      vlans: [...prev.vlans],
      trunkAllowed: [...prev.trunkAllowed],
      logs: [
        ...prev.logs.slice(-14),
        `${dialect === "vrp" ? `[${devName}${prev.curIf ? `-${prev.curIf}` : ""}]` : `${devName}(config${prev.curIf ? "-if" : ""})#`} ${cmd}`,
      ],
    };

    if (cmd === "?") {
      next.logs.push(
        dialect === "vrp"
          ? "命令: vlan batch <id> | int g0/1 | int g0/24 | port link-type access/trunk | port default vlan <id> | port trunk allow-pass vlan <id> | port trunk pvid vlan 1 | display port vlan"
          : "命令: vlan <id> | int g0/1 | int g0/24 | switchport mode access/trunk | switchport access vlan <id> | switchport trunk allowed vlan <id> | switchport trunk native vlan 1 | show interfaces trunk",
      );
      return next;
    }

    if (lower.startsWith("vlan batch") || /^vlan\s+\d+/.test(lower)) {
      const nums = (lower.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= 4094);
      nums.forEach((n) => {
        if (!next.vlans.includes(n)) next.vlans.push(n);
      });
      next.logs.push(`Info: 已创建 VLAN ${nums.join(", ")}。`);
    } else if (/^(int|interface)\s+/.test(lower)) {
      if (lower.includes("24")) {
        next.curIf = "g0/24";
        next.logs.push("% 进入上联干道口 g0/24 视图。");
      } else if (lower.includes("1")) {
        next.curIf = "g0/1";
        next.logs.push("% 进入终端接入端口 g0/1 视图。");
      } else {
        next.logs.push("% Error: 本机活跃端口仅 g0/1 (接主机) 与 g0/24 (交换机互联)。");
      }
    } else if (lower === "quit" || lower === "exit") {
      next.curIf = "";
    } else if (lower.includes("link-type access") || lower.includes("mode access")) {
      if (next.curIf === "g0/1") {
        next.accessModeG1 = "access";
        next.logs.push("Info: g0/1 已设为 Access 模式。");
      } else {
        next.logs.push("% Error: 请先进入 g0/1 接口视图设置 Access。");
      }
    } else if (lower.includes("default vlan") || lower.includes("access vlan")) {
      const vid = Number(lower.match(/(\d+)\s*$/)?.[1] ?? 1);
      if (next.curIf === "g0/1") {
        next.accessModeG1 = "access";
        next.accessVlanG1 = vid;
        if (!next.vlans.includes(vid)) next.vlans.push(vid);
        next.logs.push(`Info: g0/1 已绑定 Access VLAN ${vid}。`);
      } else {
        next.logs.push("% Error: 请先进入 g0/1 接口视图。");
      }
    } else if (lower.includes("link-type trunk") || lower.includes("mode trunk")) {
      if (next.curIf === "g0/24") {
        next.trunkModeG24 = "trunk";
        if (dialect === "ios" && !next.trunkAllowed.includes(targetVlan)) {
          // Cisco IOS trunks allow all VLANs by default unless pruned, keep explicit check in VRP or require allow
          if (tier === "foundation") next.trunkAllowed.push(targetVlan);
        }
        next.logs.push("Info: g0/24 已设为 802.1Q Trunk 模式（请确认放行目标业务 VLAN）。");
      } else {
        next.logs.push("% Error: 请先进入 g0/24 接口视图配置 Trunk。");
      }
    } else if (lower.includes("allow-pass vlan") || lower.includes("allowed vlan")) {
      if (next.curIf !== "g0/24") {
        next.logs.push("% Error: 请在 g0/24 接口视图下放行 Trunk VLAN。");
      } else if (lower.includes("all")) {
        next.trunkAllowed = Array.from(new Set([...next.trunkAllowed, 1, targetVlan]));
        next.logs.push(`Info: g0/24 Trunk 已放行全部活跃 VLAN。`);
      } else {
        const nums = (lower.match(/\d+/g) ?? []).map(Number);
        next.trunkAllowed = Array.from(new Set([...next.trunkAllowed, ...nums]));
        next.logs.push(`Info: g0/24 Trunk 允许列表更新为: ${next.trunkAllowed.join(", ")}。`);
      }
    } else if (lower.includes("pvid vlan") || lower.includes("native vlan")) {
      const vid = Number(lower.match(/(\d+)\s*$/)?.[1] ?? 1);
      if (next.curIf === "g0/24") {
        next.nativeVlan = vid;
        next.logs.push(`Info: g0/24 Trunk Native VLAN (PVID) 已设为 ${vid}。`);
      } else {
        next.logs.push("% Error: 请在 g0/24 接口下配置 Trunk PVID / Native VLAN。");
      }
    } else if (lower.includes("display") || lower.includes("show")) {
      next.logs.push(
        `VLANs: [${next.vlans.join(",")}] | g0/1: ${next.accessModeG1} (VLAN ${next.accessVlanG1}) | g0/24: ${next.trunkModeG24} (Allow: ${next.trunkAllowed.join(",")}, PVID/Native: ${next.nativeVlan})`,
      );
    } else {
      next.logs.push("% Unknown command. 输入 ? 查看帮助，或展开下方语法手册。");
    }
    return next;
  };

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    if (devId === "SW1") {
      setSw1((prev) => applySwCli("SW1", prev, rawCmd, dialect));
    } else if (devId === "SW2") {
      setSw2((prev) => applySwCli("SW2", prev, rawCmd, dialect));
    }
  };

  const sw1Ready =
    sw1.vlans.includes(targetVlan) &&
    sw1.accessModeG1 === "access" &&
    sw1.accessVlanG1 === targetVlan &&
    sw1.trunkModeG24 === "trunk" &&
    sw1.trunkAllowed.includes(targetVlan);

  const sw2Ready =
    sw2.vlans.includes(targetVlan) &&
    sw2.accessModeG1 === "access" &&
    sw2.accessVlanG1 === targetVlan &&
    sw2.trunkModeG24 === "trunk" &&
    sw2.trunkAllowed.includes(targetVlan);

  const nativeMatched = sw1.nativeVlan === sw2.nativeVlan;

  const runProbe = (): SimPacketHop[] => {
    const hops: SimPacketHop[] = [];
    // Hop 1: PC1 -> SW1 (Untagged on Access link)
    hops.push({
      hopIndex: 0,
      timeSec: "0.001",
      linkId: "PC1_SW1",
      fromNode: "PC1",
      toNode: "SW1",
      proto: "ICMP",
      srcAddr: "10.10.1.11",
      dstAddr: "10.10.1.22",
      srcMac: "00-11-AA",
      dstMac: "00-22-BB",
      vlanTag: null,
      len: 74,
      info: "Echo (ping) request [标准无标签以太网帧]",
      decisionNote:
        sw1.accessModeG1 === "access" && sw1.accessVlanG1 === targetVlan
          ? `g0/1 Access 入站打上内部 PVID=${targetVlan} 标签`
          : `g0/1 尚未划入 VLAN ${targetVlan}（当前为 ${sw1.accessModeG1} VLAN ${sw1.accessVlanG1}）`,
      dropped: !(sw1.accessModeG1 === "access" && sw1.accessVlanG1 === targetVlan),
      filterTags: ["icmp"],
      detailTree: [
        "Ethernet II, Src: 00-11-AA, Dst: 00-22-BB (Type: 0x0800 IPv4 — 无 802.1Q 标签)",
        "Internet Protocol Version 4, Src: 10.10.1.11, Dst: 10.10.1.22",
      ],
      hexDump: "0000  00 22 bb 00 11 aa 08 00 45 00 00 3c 00 01 00 00",
    });

    if (!(sw1.accessModeG1 === "access" && sw1.accessVlanG1 === targetVlan)) {
      setPingVerified(false);
      return hops;
    }

    const trunkOk = sw1Ready && sw2.trunkModeG24 === "trunk" && sw2.trunkAllowed.includes(targetVlan) && nativeMatched;
    hops.push({
      hopIndex: 1,
      timeSec: "0.003",
      linkId: "SW1_SW2",
      fromNode: "SW1",
      toNode: "SW2",
      proto: "802.1Q",
      srcAddr: "10.10.1.11",
      dstAddr: "10.10.1.22",
      srcMac: "00-11-AA",
      dstMac: "00-22-BB",
      vlanTag: targetVlan,
      len: 78,
      dropped: !trunkOk,
      info: trunkOk
        ? `[802.1Q VLAN=${targetVlan}] Echo request 跨干道透传 (+4B Tag)`
        : !nativeMatched
          ? `告警：Native VLAN 不匹配 (SW1=${sw1.nativeVlan} vs SW2=${sw2.nativeVlan}) 触发 STP/VLAN 阻塞！`
          : `丢弃：g0/24 Trunk 未开启或未放行 VLAN ${targetVlan}`,
      decisionNote: trunkOk
        ? `SW1 g0/24 插入 0x8100 802.1Q Tag (VID=${targetVlan}) 经干道送达 SW2`
        : !nativeMatched
          ? `两端干道口 PVID/Native VLAN 失配 (${sw1.nativeVlan} ≠ ${sw2.nativeVlan})，请修正一致！`
          : `干道阻塞：请检查 SW1/SW2 的 g0/24 Trunk 模式及 allow-pass 列表`,
      filterTags: ["vlan", "802.1q", "icmp"],
      detailTree: [
        "Ethernet II, Src: 00-11-AA, Dst: 00-22-BB, Type: 802.1Q Virtual LAN (0x8100)",
        `802.1Q Virtual LAN, PRI: 0, DEI: 0, ID: ${targetVlan}`,
        "Internet Protocol Version 4, Src: 10.10.1.11, Dst: 10.10.1.22",
      ],
      hexDump: `0000  00 22 bb 00 11 aa 81 00 00 ${targetVlan.toString(16).padStart(2, "0")} 08 00 45 00 00 3c`,
    });

    if (!trunkOk) {
      setPingVerified(false);
      return hops;
    }

    const dstOk = sw2Ready;
    hops.push({
      hopIndex: 2,
      timeSec: "0.005",
      linkId: "SW2_PC2",
      fromNode: "SW2",
      toNode: "PC2",
      proto: "ICMP",
      srcAddr: "10.10.1.11",
      dstAddr: "10.10.1.22",
      srcMac: "00-11-AA",
      dstMac: "00-22-BB",
      vlanTag: null,
      len: 74,
      dropped: !dstOk,
      info: dstOk ? "Echo (ping) request [SW2 剥离 Tag 交付 PC2] → 100% 连通" : `丢弃：SW2 g0/1 未配 Access VLAN ${targetVlan}`,
      decisionNote: dstOk
        ? `SW2 在 Access g0/1 出口剥离 802.1Q Tag，PC2 正常接收并回包！`
        : `SW2 g0/1 当前为 VLAN ${sw2.accessVlanG1}，与帧 Tag ${targetVlan} 不符而丢弃`,
      filterTags: ["icmp"],
      detailTree: [
        "Ethernet II, Src: 00-11-AA, Dst: 00-22-BB (802.1Q Tag Stripped on Egress Access Port)",
        "Internet Control Message Protocol (Echo Request -> Reply OK)",
      ],
      hexDump: "0000  00 22 bb 00 11 aa 08 00 45 00 00 3c 00 01 00 00",
    });

    setPingVerified(dstOk);
    return hops;
  };

  useEffect(() => {
    const checks = [
      { label: `SW1 创建 VLAN ${targetVlan} 且 g0/1 Access + g0/24 Trunk 放行`, done: sw1Ready },
      { label: `SW2 对应 VLAN ${targetVlan} Access 与 Trunk 完备`, done: sw2Ready },
      ...(tier === "advanced"
        ? [{ label: "修复双端 Trunk Native VLAN (PVID) 一致性", done: nativeMatched, detail: `SW1:${sw1.nativeVlan} / SW2:${sw2.nativeVlan}` }]
        : []),
      { label: "发起跨交换机探测验证 802.1Q Tag 连通", done: pingVerified },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = sw1Ready && sw2Ready && nativeMatched && pingVerified;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : sw1Ready && sw2Ready ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / checks.length) * 100),
      statusText: passed
        ? `双交换机 802.1Q Trunk (VLAN ${targetVlan}) 全链路贯通，抓包已验证干道带 Tag、接入剥 Tag`
        : `已完成 ${doneCount}/${checks.length} 项检查（配置完成后请点击“PC1 跨楼宇 Ping PC2”触发连通验证）`,
      metrics: { targetVlan, sw1Ready, sw2Ready, nativeMatched, pingVerified },
      checks,
      stateDiffs: [
        { label: "SW1 端口状态", before: "g0/1, g0/24 未配置", after: `g0/1:${sw1.accessModeG1}(V${sw1.accessVlanG1}) · g0/24:${sw1.trunkModeG24}`, ok: sw1Ready },
        { label: "SW2 端口与 PVID", before: `Native VLAN=${initialSw2Native}`, after: `g0/1:V${sw2.accessVlanG1} · g0/24:${sw2.trunkModeG24}(PVID=${sw2.nativeVlan})`, ok: sw2Ready && nativeMatched },
        { label: "干道 802.1Q 透传验证", before: "跨交换机不通", after: pingVerified ? `携带 4B 802.1Q Tag(V${targetVlan}) 互通` : "待发起探测验证", ok: pingVerified },
      ],
      debriefSummary:
        "把抓包探针分别切到 PC1—SW1 与 SW1—SW2 可以清晰看到：4 字节 802.1Q 标签仅存在于交换机之间的 Trunk 干道链路上，进入终端网卡前已被 Access 口剥离。",
    });
  }, [sw1Ready, sw2Ready, nativeMatched, pingVerified, targetVlan, sw1, sw2, tier, initialSw2Native, onEvaluate]);

  const nodes: SimNode[] = [
    { id: "PC1", label: "PC1(楼宇A)", subLabel: `10.10.1.11 · V${targetVlan}`, kind: "pc", x: 95, y: 115 },
    { id: "SW1", label: "SW1", subLabel: `g0/1:V${sw1.accessVlanG1} g0/24:${sw1.trunkModeG24}`, kind: "switch", x: 255, y: 115 },
    { id: "SW2", label: "SW2", subLabel: `g0/24:${sw2.trunkModeG24} PVID:${sw2.nativeVlan}`, kind: "switch", x: 425, y: 115 },
    { id: "PC2", label: "PC2(楼宇B)", subLabel: `10.10.1.22 · V${targetVlan}`, kind: "pc", x: 575, y: 115 },
  ];

  const links: SimLink[] = [
    { id: "PC1_SW1", from: "PC1", to: "SW1", toPort: "G0/1", label: "Access", status: sw1.accessVlanG1 === targetVlan ? "up" : "warn" },
    {
      id: "SW1_SW2",
      from: "SW1",
      to: "SW2",
      fromPort: "G0/24",
      toPort: "G0/24",
      label: "802.1Q Trunk",
      status: sw1.trunkModeG24 === "trunk" && sw2.trunkModeG24 === "trunk" && nativeMatched ? "trunk" : "down",
    },
    { id: "SW2_PC2", from: "SW2", to: "PC2", fromPort: "G0/1", label: "Access", status: sw2.accessVlanG1 === targetVlan ? "up" : "warn" },
  ];

  const syntaxManual = {
    vrp: [
      `vlan batch ${targetVlan}`,
      `interface g0/1  ->  port link-type access  ->  port default vlan ${targetVlan}`,
      `interface g0/24 ->  port link-type trunk   ->  port trunk allow-pass vlan ${targetVlan}`,
      ...(tier === "advanced" ? [`port trunk pvid vlan 1   (修复 Native VLAN 错配)`] : []),
      `display port vlan`,
    ],
    ios: [
      `vlan ${targetVlan}`,
      `interface g0/1  ->  switchport mode access  ->  switchport access vlan ${targetVlan}`,
      `interface g0/24 ->  switchport mode trunk   ->  switchport trunk allowed vlan ${targetVlan}`,
      ...(tier === "advanced" ? [`switchport trunk native vlan 1  (修复 Native VLAN 错配)`] : []),
      `show interfaces trunk`,
    ],
  };

  return (
    <NetSimWorkbench
      nodes={nodes}
      links={links}
      defaultTappedLinkId="SW1_SW2"
      devices={[
        {
          id: "SW1",
          name: "SW1",
          osType: "net_os",
          promptContext: sw1.curIf,
          logs: sw1.logs,
          stateBadges: [
            { label: "目标业务 VLAN", value: `VLAN ${targetVlan}`, tone: "amber" },
            { label: "SW1 g0/1", value: `${sw1.accessModeG1} (V${sw1.accessVlanG1})`, tone: sw1.accessVlanG1 === targetVlan ? "emerald" : "rose" },
            { label: "SW1 g0/24", value: `${sw1.trunkModeG24} [${sw1.trunkAllowed.join(",")}]`, tone: sw1Ready ? "emerald" : "amber" },
          ],
          syntaxManual,
        },
        {
          id: "SW2",
          name: "SW2",
          osType: "net_os",
          promptContext: sw2.curIf,
          logs: sw2.logs,
          stateBadges: [
            { label: "SW2 g0/1", value: `${sw2.accessModeG1} (V${sw2.accessVlanG1})`, tone: sw2.accessVlanG1 === targetVlan ? "emerald" : "rose" },
            { label: "SW2 g0/24", value: `${sw2.trunkModeG24} [${sw2.trunkAllowed.join(",")}]`, tone: sw2Ready ? "emerald" : "amber" },
            { label: "Trunk Native/PVID", value: `VLAN ${sw2.nativeVlan}`, tone: nativeMatched ? "emerald" : "rose" },
          ],
          syntaxManual,
        },
      ]}
      probeActions={[{ key: "ping_across_trunk", label: "PC1 跨楼宇 Ping PC2 (抓包验Tag)" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setSw1(makeInitSw1());
        setSw2(makeInitSw2());
        setPingVerified(false);
      }}
    />
  );
}

/* ========================================================================= */
/*  ch04_02: 跨网段 ARP 网关解析与三跳 MAC 重写仿真                             */
/* ========================================================================= */
export function LabCh0402({ tier, onEvaluate }: LabRuntimeProps) {
  const [pcGw, setPcGw] = useState<string>(tier === "foundation" ? "10.0.1.1" : "0.0.0.0");
  const [tracedAllHops, setTracedAllHops] = useState(false);
  const [quizGwTarget, setQuizGwTarget] = useState("");
  const [quizHop2SrcMac, setQuizHop2SrcMac] = useState("");
  const [pcLogs, setPcLogs] = useState<string[]>([
    `H1> 本机 IP: 10.0.1.2/24 (MAC: AA-11)，默认网关: ${tier === "foundation" ? "10.0.1.1" : "未配置 (0.0.0.0)"}`,
    `H1> 远端目标服务器 H2: 10.0.3.9/24 (MAC: BB-99)。${tier === "foundation" ? "请执行 ping 10.0.3.9 并结合单步追踪回答下方取证问题。" : "请先配置正确默认网关 (gateway 10.0.1.1)，再执行 ping 10.0.3.9 抓包取证！"}`,
  ]);

  useEffect(() => {
    setPcGw(tier === "foundation" ? "10.0.1.1" : "0.0.0.0");
    setTracedAllHops(false);
  }, [tier]);

  const gwOk = pcGw === "10.0.1.1";

  const runProbe = (): SimPacketHop[] => {
    if (!gwOk) {
      setPcLogs((p) => [...p.slice(-10), "H1> Transmit failed: 跨网段通信未配置有效默认网关 (10.0.1.1)！"]);
      return [
        {
          hopIndex: 0,
          timeSec: "0.001",
          linkId: "H1_R1",
          fromNode: "H1",
          toNode: "R1",
          proto: "DROP",
          srcAddr: "10.0.1.2",
          dstAddr: "10.0.3.9",
          srcMac: "AA-11",
          dstMac: "00-00",
          ttl: 64,
          len: 60,
          dropped: true,
          info: "Network Unreachable: 默认网关缺失或不在 10.0.1.0/24 本子网内",
          decisionNote: "H1 掩码相与判定 10.0.3.9 属异网段，但默认网关未指向 10.0.1.1，无法发起网关 ARP",
          filterTags: ["icmp"],
          detailTree: ["Host Routing Error: No valid default gateway in 10.0.1.0/24"],
          hexDump: "0000  00 00 00 00 00 00 aa 11 08 00 45 00",
        },
      ];
    }

    setTracedAllHops(true);
    setPcLogs((p) => [
      ...p.slice(-10),
      "H1> ARP Request: Who has 10.0.1.1 (网关)? -> R1-G0 回复 MAC R1-00",
      "H1> Reply from 10.0.3.9: bytes=32 time=3ms TTL=62 (全程三跳抓包已生成)",
    ]);

    return [
      {
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "H1_R1",
        fromNode: "H1",
        toNode: "R1",
        proto: "ARP",
        srcAddr: "10.0.1.2",
        dstAddr: "10.0.1.1",
        srcMac: "AA-11",
        dstMac: "FF-FF-FF-FF-FF-FF",
        len: 42,
        info: "Who has 10.0.1.1 (默认网关)? Tell 10.0.1.2",
        decisionNote: "10.0.3.9 不在本网段，H1 广播 ARP 查询本网段网关 10.0.1.1 的 MAC（绝不查 10.0.3.9）",
        filterTags: ["arp"],
        detailTree: [
          "Ethernet II, Src: AA-11, Dst: Broadcast (FF-FF-FF-FF-FF-FF)",
          "Address Resolution Protocol: Target IP = 10.0.1.1 (Default Gateway)",
        ],
        hexDump: "0000  ff ff ff ff ff ff aa 11 08 06 00 01 0a 00 01 01",
      },
      {
        hopIndex: 1,
        timeSec: "0.002",
        linkId: "H1_R1",
        fromNode: "H1",
        toNode: "R1",
        proto: "ICMP",
        srcAddr: "10.0.1.2",
        dstAddr: "10.0.3.9",
        srcMac: "AA-11",
        dstMac: "R1-00",
        ttl: 64,
        len: 74,
        info: "Hop 1: IP(10.0.1.2→10.0.3.9, TTL=64) | Eth(AA-11→R1-00)",
        decisionNote: "第 1 跳：目的 IP 为远端 H2，但二层目的 MAC 封装为网关入接口 R1-00",
        filterTags: ["icmp"],
        detailTree: [
          "Ethernet II, Src: AA-11, Dst: R1-00",
          "IPv4, Src: 10.0.1.2, Dst: 10.0.3.9, TTL: 64",
        ],
        hexDump: "0000  r1 00 aa 11 08 00 45 00 00 3c 40 01 0a 00 01 02",
      },
      {
        hopIndex: 2,
        timeSec: "0.004",
        linkId: "R1_R2",
        fromNode: "R1",
        toNode: "R2",
        proto: "ICMP",
        srcAddr: "10.0.1.2",
        dstAddr: "10.0.3.9",
        srcMac: "R1-01",
        dstMac: "R2-00",
        ttl: 63,
        len: 74,
        info: "Hop 2: IP(10.0.1.2→10.0.3.9, TTL=63) | Eth(R1-01→R2-00)",
        decisionNote: "R1 剥离旧帧头、TTL 减为 63，改用出接口源 MAC (R1-01) 与下一跳目的 MAC (R2-00) 重新封装",
        filterTags: ["icmp"],
        detailTree: [
          "Ethernet II, Src: R1-01, Dst: R2-00 (MAC Rewritten at Router R1)",
          "IPv4, Src: 10.0.1.2, Dst: 10.0.3.9, TTL: 63",
        ],
        hexDump: "0000  r2 00 r1 01 08 00 45 00 00 3c 3f 01 0a 00 01 02",
      },
      {
        hopIndex: 3,
        timeSec: "0.006",
        linkId: "R2_H2",
        fromNode: "R2",
        toNode: "H2",
        proto: "ICMP",
        srcAddr: "10.0.1.2",
        dstAddr: "10.0.3.9",
        srcMac: "R2-01",
        dstMac: "BB-99",
        ttl: 62,
        len: 74,
        info: "Hop 3: IP(10.0.1.2→10.0.3.9, TTL=62) | Eth(R2-01→BB-99)",
        decisionNote: "R2 直连交付：TTL 减为 62，二层目的 MAC 改写为终点主机 BB-99！",
        filterTags: ["icmp"],
        detailTree: [
          "Ethernet II, Src: R2-01, Dst: BB-99 (Final Host MAC)",
          "IPv4, Src: 10.0.1.2, Dst: 10.0.3.9, TTL: 62",
        ],
        hexDump: "0000  bb 99 r2 01 08 00 45 00 00 3c 3e 01 0a 00 01 02",
      },
    ];
  };

  const handleExecCommand = (_devId: string, rawCmd: string) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (lower.startsWith("gateway ") || lower.startsWith("route add") || lower.includes("10.0.1.1")) {
      setPcGw("10.0.1.1");
      setPcLogs((p) => [...p.slice(-10), `H1> ${cmd} -> 默认网关已设为 10.0.1.1。`]);
      return;
    }
    if (lower.startsWith("ping")) {
      return { triggerProbeKey: "walk_3hops" };
    }
    if (lower === "ipconfig") {
      setPcLogs((p) => [...p.slice(-10), `H1> IP: 10.0.1.2/24 | MAC: AA-11 | Default Gateway: ${pcGw}`]);
      return;
    }
    setPcLogs((p) => [...p.slice(-10), `H1> ${cmd} -> 支持 gateway 10.0.1.1 / ipconfig / ping 10.0.3.9`]);
  };

  useEffect(() => {
    const q1Ok = quizGwTarget.trim() === "10.0.1.1";
    const q2Ok = quizHop2SrcMac.trim().toUpperCase() === "R1-01";
    const checks = [
      { label: "H1 默认网关指向本网段路由器接口 10.0.1.1", done: gwOk, detail: pcGw },
      { label: "触发跨网段三跳抓包仿真", done: tracedAllHops },
      { label: "取证核验：首次 ARP 目标 IP 与第 2 跳源 MAC", done: q1Ok && q2Ok },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = gwOk && tracedAllHops && (tier === "foundation" ? q1Ok || q2Ok : q1Ok && q2Ok);
    const stars: 0 | 1 | 2 | 3 = gwOk && tracedAllHops && q1Ok && q2Ok ? 3 : passed ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 3) * 100),
      statusText: passed
        ? "三跳 ARP 与帧头改写取证通过：源/目的 IP 全程不变，MAC 逐跳重封装，TTL 逐跳递减"
        : `已完成 ${doneCount}/3 项（请配好网关、发起三跳探测并填写下方两项抓包取证字段）`,
      metrics: { pcGw, tracedAllHops, q1Ok, q2Ok },
      checks,
      stateDiffs: [
        { label: "H1 默认网关", before: "0.0.0.0 (不可达)", after: pcGw, ok: gwOk },
        { label: "第 1→3 跳网络层 IP", before: "—", after: "10.0.1.2 → 10.0.3.9 (恒定)", ok: tracedAllHops },
        { label: "第 2 跳 (R1→R2) 源 MAC", before: "待抓包取证", after: quizHop2SrcMac || "未填写", ok: q2Ok },
      ],
      debriefSummary:
        "跨网段转发黄金铁律：三层 IP 首部决定最终去哪（全程不变），二层 MAC 帧头决定下一跳交给谁（每过一台路由器重写一次源目 MAC 且 TTL-1）。",
    });
  }, [gwOk, pcGw, tracedAllHops, quizGwTarget, quizHop2SrcMac, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "H1", label: "主机 H1", subLabel: "10.0.1.2 (AA-11)", kind: "pc", x: 90, y: 115 },
        { id: "R1", label: "网关 R1", subLabel: "R1-00 | R1-01", kind: "router", x: 250, y: 115 },
        { id: "R2", label: "核心 R2", subLabel: "R2-00 | R2-01", kind: "router", x: 420, y: 115 },
        { id: "H2", label: "服务器 H2", subLabel: "10.0.3.9 (BB-99)", kind: "server", x: 575, y: 115 },
      ]}
      links={[
        { id: "H1_R1", from: "H1", to: "R1", toPort: "10.0.1.1", label: "网段1", status: gwOk ? "up" : "warn" },
        { id: "R1_R2", from: "R1", to: "R2", fromPort: "G0/1", toPort: "G0/0", label: "骨干网", status: "up" },
        { id: "R2_H2", from: "R2", to: "H2", fromPort: "G0/1", label: "网段3", status: "up" },
      ]}
      devices={[
        {
          id: "H1",
          name: "H1",
          osType: "pc",
          logs: pcLogs,
          stateBadges: [
            { label: "H1 本机地址", value: "10.0.1.2/24", tone: "emerald" },
            { label: "默认网关", value: pcGw, tone: gwOk ? "emerald" : "rose" },
          ],
          syntaxManual: {
            vrp: [],
            ios: [],
            pc: ["gateway 10.0.1.1   (设置本网段默认网关)", "ping 10.0.3.9      (触发跨网段三跳通信)", "ipconfig"],
          },
        },
      ]}
      probeActions={[{ key: "walk_3hops", label: "H1 Ping H2 (触发三跳抓包)" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setPcGw(tier === "foundation" ? "10.0.1.1" : "0.0.0.0");
        setTracedAllHops(false);
        setQuizGwTarget("");
        setQuizHop2SrcMac("");
      }}
      forensicsPanel={
        <div className="grid gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-4 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">取证 1：H1 发出的 ARP 广播请求查询的目标 IP 是？</span>
            <input
              type="text"
              value={quizGwTarget}
              onChange={(e) => setQuizGwTarget(e.target.value)}
              placeholder="从抓包 Packet #1 读取 IP"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-amber-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">取证 2：数据包在 R1→R2 链路上封装的二层源 MAC 是？</span>
            <input
              type="text"
              value={quizHop2SrcMac}
              onChange={(e) => setQuizHop2SrcMac(e.target.value)}
              placeholder="如 R1-01"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-amber-300"
            />
          </label>
        </div>
      }
    />
  );
}

/* ========================================================================= */
/*  ch04_03: 多路由器路由环路排障与 Traceroute TTL 归零仿真                     */
/* ========================================================================= */
export function LabCh0403({ tier, onEvaluate }: LabRuntimeProps) {
  // Topology: PC1 -> R1 -> (direct R3 OR via R2) -> R3 -> Server (10.0.3.10)
  // Initial fault: R1 -> R2 (10.0.12.2), R2 -> R1 (10.0.12.1) => Routing Loop!
  const [r1NextHop, setR1NextHop] = useState<"R2" | "R3">("R2");
  const [r2NextHop, setR2NextHop] = useState<"R1" | "R3">("R1");
  const [verifiedOk, setVerifiedOk] = useState(false);

  const [r1Logs, setR1Logs] = useState<string[]>([
    "[R1] 当前静态路由: 10.0.3.0/24 -> 下一跳 10.0.12.2 (R2)。直连 R3 高速口下一跳为 10.0.13.3。",
  ]);
  const [r2Logs, setR2Logs] = useState<string[]>([
    "[R2] 当前静态路由: 10.0.3.0/24 -> 下一跳 10.0.12.1 (R1) [存在互指环路隐患！]。去往 R3 下一跳为 10.0.23.3。",
  ]);
  const [pcLogs, setPcLogs] = useState<string[]>([
    "PC1> 业务报障：访问 10.0.3.10 超时。可执行 tracert 10.0.3.10 定位环路节点，再进路由器 CLI 修复。",
  ]);

  const runProbe = (): SimPacketHop[] => {
    const hops: SimPacketHop[] = [];
    let cur: "R1" | "R2" | "R3" = "R1";
    let prevNode = "PC1";
    let ttl = 5;

    hops.push({
      hopIndex: 0,
      timeSec: "0.001",
      linkId: "PC1_R1",
      fromNode: "PC1",
      toNode: "R1",
      proto: "ICMP",
      srcAddr: "10.0.1.10",
      dstAddr: "10.0.3.10",
      srcMac: "PC1-AA",
      dstMac: "R1-G0",
      ttl,
      len: 64,
      info: `Traceroute Probe -> 10.0.3.10 (Initial TTL=${ttl})`,
      decisionNote: "PC1 将探测包发往默认网关 R1",
      filterTags: ["icmp"],
      detailTree: [`IPv4 Src: 10.0.1.10 -> Dst: 10.0.3.10, TTL=${ttl}`],
      hexDump: "0000  r1 g0 pc 1a 08 00 45 00 00 3c 05 01",
    });

    for (let step = 1; step <= 6; step++) {
      ttl -= 1;
      if (ttl <= 0) {
        hops.push({
          hopIndex: hops.length,
          timeSec: `0.00${step + 1}`,
          linkId: "R1_R2",
          fromNode: cur,
          toNode: "PC1",
          proto: "ICMP",
          srcAddr: cur === "R1" ? "10.0.12.1" : "10.0.12.2",
          dstAddr: "10.0.1.10",
          srcMac: `${cur}-MAC`,
          dstMac: "PC1-AA",
          ttl: 64,
          dropped: true,
          len: 70,
          info: `ICMP Time-to-live exceeded (TTL=0 at ${cur} — 路由环路死循环！)`,
          decisionNote: `${cur} 将 TTL 减至 0，丢弃数据包并向源主机回送 ICMP Time Exceeded 告警！`,
          filterTags: ["icmp"],
          detailTree: [
            "Internet Control Message Protocol: Type 11 (Time-to-live exceeded)",
            `Loop Detected between R1 and R2!`,
          ],
          hexDump: "0000  pc 1a r1 00 08 00 45 c0 00 38 0b 00",
        });
        setVerifiedOk(false);
        setPcLogs((p) => [...p.slice(-10), "PC1> tracert: R1 ⇄ R2 往返死循环，收到 ICMP Time Exceeded！"]);
        return hops;
      }

      const nextTarget: "R1" | "R2" | "R3" | "SRV" =
        cur === "R1" ? r1NextHop : cur === "R2" ? r2NextHop : "SRV";
      const linkId =
        (cur === "R1" && nextTarget === "R2") || (cur === "R2" && nextTarget === "R1")
          ? "R1_R2"
          : cur === "R1" && nextTarget === "R3"
            ? "R1_R3"
            : cur === "R2" && nextTarget === "R3"
              ? "R2_R3"
              : "R3_SRV";

      hops.push({
        hopIndex: hops.length,
        timeSec: `0.00${step + 1}`,
        linkId,
        fromNode: cur,
        toNode: nextTarget,
        proto: "ICMP",
        srcAddr: "10.0.1.10",
        dstAddr: "10.0.3.10",
        srcMac: `${cur}-TX`,
        dstMac: `${nextTarget}-RX`,
        ttl,
        len: 64,
        info: `${cur} → ${nextTarget} (TTL=${ttl})`,
        decisionNote: `${cur} 查路由表转发至 ${nextTarget}，TTL 递减为 ${ttl}`,
        filterTags: ["icmp"],
        detailTree: [`Hop via ${cur} -> ${nextTarget}, Remaining TTL=${ttl}`],
        hexDump: `0000  00 01 00 02 08 00 45 00 00 3c 0${ttl} 01`,
      });

      if (nextTarget === "SRV") {
        setVerifiedOk(true);
        setPcLogs((p) => [
          ...p.slice(-10),
          `PC1> Reply from 10.0.3.10: 路径 PC1 → ${hops.map((h) => h.toNode).join(" → ")} 连通！(剩余 TTL=${ttl})`,
        ]);
        return hops;
      }
      prevNode = cur;
      void prevNode;
      cur = nextTarget;
    }
    return hops;
  };

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (devId === "PC1") {
      if (lower.startsWith("tracert") || lower.startsWith("traceroute") || lower.startsWith("ping")) {
        return { triggerProbeKey: "trace_route" };
      }
      setPcLogs((p) => [...p.slice(-10), `PC1> ${cmd} -> 支持 tracert 10.0.3.10 或 ping 10.0.3.10`]);
      return;
    }

    if (devId === "R1") {
      const logs = [`${dialect === "vrp" ? "[R1]" : "R1(config)#"} ${cmd}`];
      if (lower.includes("10.0.13.3") || lower.includes("r3")) {
        setR1NextHop("R3");
        logs.push("Info: R1 静态路由已更新: 10.0.3.0/24 -> 10.0.13.3 (直连 R3 最短路径)。");
      } else if (lower.includes("10.0.12.2")) {
        setR1NextHop("R2");
        logs.push("Info: R1 静态路由更新: 10.0.3.0/24 -> 10.0.12.2 (经 R2)。");
      } else if (lower.includes("display ip routing") || lower.includes("show ip route")) {
        logs.push(`Static  10.0.3.0/24  via ${r1NextHop === "R3" ? "10.0.13.3 (R3)" : "10.0.12.2 (R2)"}`);
      } else {
        logs.push("% 示例: ip route-static 10.0.3.0 255.255.255.0 10.0.13.3 (或 Cisco ip route ...)");
      }
      setR1Logs((p) => [...p.slice(-12), ...logs]);
    } else if (devId === "R2") {
      const logs = [`${dialect === "vrp" ? "[R2]" : "R2(config)#"} ${cmd}`];
      if (lower.includes("10.0.23.3") || lower.includes("r3")) {
        setR2NextHop("R3");
        logs.push("Info: R2 静态路由已修复: 10.0.3.0/24 -> 10.0.23.3 (转发至 R3，消除指回 R1 环路)。");
      } else if (lower.includes("display ip routing") || lower.includes("show ip route")) {
        logs.push(`Static  10.0.3.0/24  via ${r2NextHop === "R3" ? "10.0.23.3 (R3)" : "10.0.12.1 (R1 - 环路!)"}`);
      } else {
        logs.push("% 示例: ip route-static 10.0.3.0 255.255.255.0 10.0.23.3");
      }
      setR2Logs((p) => [...p.slice(-12), ...logs]);
    }
  };

  useEffect(() => {
    const loopFree = !(r1NextHop === "R2" && r2NextHop === "R1");
    const shortestPath = r1NextHop === "R3";
    const backupClean = r2NextHop === "R3";
    const checks = [
      { label: "消除 R1⇄R2 静态路由互指死循环", done: loopFree },
      { label: "优选 R1→R3 最短两跳路径", done: shortestPath },
      ...(tier === "advanced" ? [{ label: "同步清理 R2 备用路径指回隐患 (R2→R3)", done: backupClean }] : []),
      { label: "运行 Tracert/Ping 验证到达目的端", done: verifiedOk },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = loopFree && verifiedOk && (tier !== "advanced" || (shortestPath && backupClean));
    const stars: 0 | 1 | 2 | 3 = passed && shortestPath && backupClean ? 3 : passed ? 2 : loopFree ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / checks.length) * 100),
      statusText: passed
        ? `路由环路已彻底清除，最短路径 PC1→R1→R3→SRV 验证通过`
        : `已完成 ${doneCount}/${checks.length} 项（请进入 R1/R2 修正静态路由并执行 Tracert 探测验证）`,
      metrics: { r1NextHop, r2NextHop, verifiedOk },
      checks,
      stateDiffs: [
        { label: "R1 去往 10.0.3.0/24", before: "10.0.12.2 (R2)", after: r1NextHop === "R3" ? "10.0.13.3 (直连 R3)" : "10.0.12.2 (R2)", ok: shortestPath },
        { label: "R2 去往 10.0.3.0/24", before: "10.0.12.1 (指回 R1 成环)", after: r2NextHop === "R3" ? "10.0.23.3 (R3)" : "10.0.12.1 (R1)", ok: backupClean || shortestPath },
        { label: "端到端探测状态", before: "TTL=0 ICMP 超时丢弃", after: verifiedOk ? "直达 SRV (无环路)" : "待发起探测", ok: verifiedOk },
      ],
      debriefSummary:
        "路由表由各台路由器独立查表转发，一旦 A 指 B、B 指 A 就会形成乒乓环路，直至 IP 首部 TTL 递减归零并回弹 ICMP Time Exceeded。",
    });
  }, [r1NextHop, r2NextHop, verifiedOk, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "PC1", label: "PC1", subLabel: "10.0.1.10", kind: "pc", x: 80, y: 120 },
        { id: "R1", label: "R1", subLabel: `Next:${r1NextHop}`, kind: "router", x: 230, y: 120 },
        { id: "R2", label: "R2", subLabel: `Next:${r2NextHop}`, kind: "router", x: 350, y: 45 },
        { id: "R3", label: "R3", subLabel: "10.0.13.3", kind: "router", x: 450, y: 155 },
        { id: "SRV", label: "SRV", subLabel: "10.0.3.10", kind: "server", x: 585, y: 155 },
      ]}
      links={[
        { id: "PC1_R1", from: "PC1", to: "R1", label: "LAN", status: "up" },
        { id: "R1_R2", from: "R1", to: "R2", label: "10.0.12.0/30", status: r1NextHop === "R2" && r2NextHop === "R1" ? "down" : "up" },
        { id: "R2_R3", from: "R2", to: "R3", label: "10.0.23.3", status: "up" },
        { id: "R1_R3", from: "R1", to: "R3", label: "高速 10.0.13.3", status: "up" },
        { id: "R3_SRV", from: "R3", to: "SRV", label: "10.0.3.0/24", status: "up" },
      ]}
      devices={[
        {
          id: "PC1",
          name: "PC1",
          osType: "pc",
          logs: pcLogs,
          syntaxManual: { vrp: [], ios: [], pc: ["tracert 10.0.3.10", "ping 10.0.3.10"] },
        },
        {
          id: "R1",
          name: "R1",
          osType: "net_os",
          logs: r1Logs,
          syntaxManual: {
            vrp: ["display ip routing-table", "ip route-static 10.0.3.0 255.255.255.0 10.0.13.3"],
            ios: ["show ip route", "ip route 10.0.3.0 255.255.255.0 10.0.13.3"],
          },
        },
        {
          id: "R2",
          name: "R2",
          osType: "net_os",
          logs: r2Logs,
          syntaxManual: {
            vrp: ["display ip routing-table", "ip route-static 10.0.3.0 255.255.255.0 10.0.23.3"],
            ios: ["show ip route", "ip route 10.0.3.0 255.255.255.0 10.0.23.3"],
          },
        },
      ]}
      probeActions={[{ key: "trace_route", label: "PC1 执行 Tracert 探测" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setR1NextHop("R2");
        setR2NextHop("R1");
        setVerifiedOk(false);
      }}
    />
  );
}

/* ========================================================================= */
/*  ch04_05: 双路由器 CLI 双向静态路由与“有去无回”单向通排障仿真                  */
/* ========================================================================= */
export function LabCh0405({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const hostThirdOctet = tier === "foundation" ? 1 : 10 + (seed % 8);
  const pcSubnet = `192.168.${hostThirdOctet}.0`;
  const pcGwIp = `192.168.${hostThirdOctet}.1`;
  const pcIp = `192.168.${hostThirdOctet}.10`;

  const [r1G0Ip, setR1G0Ip] = useState<string | null>(null);
  const [r1G0Up, setR1G0Up] = useState(false);
  const [r1CurIf, setR1CurIf] = useState("");
  const [r1ForwardRoute, setR1ForwardRoute] = useState(false);
  // In L1 R2 already has return route; in L2/L3 R2 lacks return route ("有去无回" classic fault!)
  const [r2ReturnRoute, setR2ReturnRoute] = useState(tier === "foundation");
  const [pingSuccess, setPingSuccess] = useState(false);

  const [r1Logs, setR1Logs] = useState<string[]>([]);
  const [r2Logs, setR2Logs] = useState<string[]>([]);

  const initDevices = () => {
    setR1G0Ip(null);
    setR1G0Up(false);
    setR1CurIf("");
    setR1ForwardRoute(false);
    setR2ReturnRoute(tier === "foundation");
    setPingSuccess(false);
    setR1Logs([
      `[R1] 故障现象：连接内网 PC1 (${pcIp}/24) 的接口 g0/0 处于 DOWN 状态且未配网关 IP (${pcGwIp}/24)；去往服务器网段 172.16.1.0/24 (下一跳 10.0.0.2) 路由缺失。`,
    ]);
    setR2Logs(
      tier === "foundation"
        ? [`[R2] 核心路由器 R2 (10.0.0.2) 已预配回程路由，请重点完成 R1 配置并执行 ping 172.16.1.10。`]
        : [`[R2] 核心路由器 R2 (互联 IP 10.0.0.2，对端 R1 为 10.0.0.1)。请用 display ip routing-table / show ip route 检查是否存在回程路由缺失！`],
    );
  };

  useEffect(() => {
    initDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier, pcSubnet]);

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (devId === "R1") {
      const logs = [`${dialect === "vrp" ? `[R1${r1CurIf ? `-${r1CurIf}` : ""}]` : `R1(config${r1CurIf ? "-if" : ""})#`} ${cmd}`];
      if (/^(int|interface)\s+/.test(lower) && lower.includes("0/0")) {
        setR1CurIf("g0/0");
        logs.push("% 已进入内网网关接口 g0/0 视图。");
      } else if (lower === "quit" || lower === "exit") {
        setR1CurIf("");
      } else if (lower.includes(`ip address ${pcGwIp}`) || lower.includes(`ip add ${pcGwIp}`)) {
        setR1G0Ip(`${pcGwIp}/24`);
        logs.push(`Info: g0/0 接口已绑定网关地址 ${pcGwIp}/24。`);
      } else if (lower === "no shutdown" || lower === "undo shutdown") {
        setR1G0Up(true);
        logs.push("%LINEPROTO-5-UPDOWN: Interface g0/0 state changed to UP.");
      } else if (
        (lower.startsWith("ip route") || lower.startsWith("ip route-static")) &&
        lower.includes("172.16.1.0") &&
        lower.includes("10.0.0.2")
      ) {
        setR1ForwardRoute(true);
        logs.push("Info: 已写入去程静态路由 172.16.1.0/24 -> 10.0.0.2。");
      } else if (lower.startsWith("ping 172.16.1.10")) {
        setR1Logs((p) => [...p.slice(-12), ...logs]);
        return { triggerProbeKey: "ping_srv" };
      } else if (lower.includes("display") || lower.includes("show")) {
        logs.push(`g0/0: ${r1G0Ip ?? "unassigned"} (${r1G0Up ? "UP" : "DOWN"}) | Route 172.16.1.0/24: ${r1ForwardRoute ? "via 10.0.0.2" : "MISSING"}`);
      } else {
        logs.push(`% 请检查命令参数（内网网关 ${pcGwIp} 255.255.255.0，目标网段 172.16.1.0 255.255.255.0 10.0.0.2）。`);
      }
      setR1Logs((p) => [...p.slice(-12), ...logs]);
    } else if (devId === "R2") {
      const logs = [`${dialect === "vrp" ? "[R2]" : "R2(config)#"} ${cmd}`];
      if (
        (lower.startsWith("ip route") || lower.startsWith("ip route-static")) &&
        lower.includes(pcSubnet) &&
        lower.includes("10.0.0.1")
      ) {
        setR2ReturnRoute(true);
        logs.push(`Info: 已写入回程静态路由 ${pcSubnet}/24 -> 10.0.0.1 (R1)！`);
      } else if (lower.includes("display") || lower.includes("show")) {
        logs.push(
          `Direct: 10.0.0.0/30, 172.16.1.0/24 | Return Route ${pcSubnet}/24: ${r2ReturnRoute ? "via 10.0.0.1" : "MISSING (回程黑洞!)"}`,
        );
      } else {
        logs.push(`% 回程路由提示: 目标网段 ${pcSubnet} 255.255.255.0 下一跳 10.0.0.1`);
      }
      setR2Logs((p) => [...p.slice(-12), ...logs]);
    }
  };

  const runProbe = (): SimPacketHop[] => {
    const hops: SimPacketHop[] = [];
    if (!r1G0Ip || !r1G0Up) {
      setPingSuccess(false);
      hops.push({
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "PC1_R1",
        fromNode: "PC1",
        toNode: "R1",
        proto: "DROP",
        srcAddr: pcIp,
        dstAddr: "172.16.1.10",
        srcMac: "PC1-MAC",
        dstMac: "R1-G0",
        dropped: true,
        len: 60,
        info: `R1 g0/0 接口处于 ${r1G0Up ? "未配IP" : "DOWN"} 状态，二层链路不通`,
        decisionNote: "网关物理端口未开启或 IP 未配置",
        filterTags: ["icmp"],
        detailTree: [`Interface g0/0 status: ${r1G0Up ? "UP" : "Administratively DOWN"}, IP: ${r1G0Ip ?? "None"}`],
        hexDump: "0000  00 00 00 00 00 00",
      });
      return hops;
    }

    if (!r1ForwardRoute) {
      setPingSuccess(false);
      hops.push({
        hopIndex: 0,
        timeSec: "0.002",
        linkId: "PC1_R1",
        fromNode: "PC1",
        toNode: "R1",
        proto: "ICMP",
        srcAddr: pcIp,
        dstAddr: "172.16.1.10",
        srcMac: "PC1-MAC",
        dstMac: "R1-G0",
        dropped: true,
        len: 74,
        info: "Destination Host Unreachable (R1 缺少去往 172.16.1.0/24 的路由)",
        decisionNote: "R1 查路由表未命中 172.16.1.0/24，丢包并回发 ICMP 目的不可达",
        filterTags: ["icmp"],
        detailTree: ["R1 FIB Lookup Miss for 172.16.1.10 -> Drop"],
        hexDump: "0000  r1 g0 pc 01 08 00 45 00",
      });
      return hops;
    }

    // Forward path reaches SRV!
    hops.push(
      {
        hopIndex: 0,
        timeSec: "0.002",
        linkId: "R1_R2",
        fromNode: "R1",
        toNode: "R2",
        proto: "ICMP",
        srcAddr: pcIp,
        dstAddr: "172.16.1.10",
        srcMac: "R1-G1",
        dstMac: "R2-G0",
        ttl: 63,
        len: 74,
        info: "Echo (ping) request (去程命中 10.0.0.2)",
        decisionNote: "去程路由正常：R1 将请求转发给下一跳 R2 (10.0.0.2)",
        filterTags: ["icmp"],
        detailTree: [`IPv4 ${pcIp} -> 172.16.1.10 (Echo Request)`],
        hexDump: "0000  r2 g0 r1 g1 08 00 45 00",
      },
      {
        hopIndex: 1,
        timeSec: "0.004",
        linkId: "R2_SRV",
        fromNode: "R2",
        toNode: "SRV",
        proto: "ICMP",
        srcAddr: pcIp,
        dstAddr: "172.16.1.10",
        srcMac: "R2-G1",
        dstMac: "SRV-MAC",
        ttl: 62,
        len: 74,
        info: "Echo (ping) request 抵达服务器 SRV",
        decisionNote: "SRV 成功收到 Echo Request 并立即构造 Echo Reply 交回 R2",
        filterTags: ["icmp"],
        detailTree: ["SRV received Echo Request, sending Echo Reply back to R2"],
        hexDump: "0000  sr vm r2 g1 08 00 45 00",
      },
    );

    if (!r2ReturnRoute) {
      setPingSuccess(false);
      hops.push({
        hopIndex: 2,
        timeSec: "0.006",
        linkId: "R2_SRV",
        fromNode: "SRV",
        toNode: "R2",
        proto: "ICMP",
        srcAddr: "172.16.1.10",
        dstAddr: pcIp,
        srcMac: "SRV-MAC",
        dstMac: "R2-G1",
        ttl: 64,
        dropped: true,
        len: 74,
        info: `Echo reply 在 R2 被丢弃！（R2 缺少回往 ${pcSubnet}/24 的回程静态路由）`,
        decisionNote: `经典“有去无回”故障：R2 路由表无 ${pcSubnet}/24 表项，回包在此黑洞丢弃！`,
        filterTags: ["icmp"],
        detailTree: [
          `ICMP Echo Reply: 172.16.1.10 -> ${pcIp}`,
          `Alert: Dropped at R2 — No route back to ${pcSubnet}/24!`,
        ],
        hexDump: "0000  r2 g1 sr vm 08 00 45 00 00 00",
      });
      setR1Logs((p) => [...p.slice(-12), "Sending 5 ICMP Echoes: ..... (超时！请挂接 R2—SRV 探针查看是否“有去无回”)"]);
      return hops;
    }

    setPingSuccess(true);
    hops.push({
      hopIndex: 2,
      timeSec: "0.007",
      linkId: "R1_R2",
      fromNode: "R2",
      toNode: "R1",
      proto: "ICMP",
      srcAddr: "172.16.1.10",
      dstAddr: pcIp,
      srcMac: "R2-G0",
      dstMac: "R1-G1",
      ttl: 63,
      len: 74,
      info: "Echo (ping) reply 双向路由完备 → 100% 连通 (!!!!!)",
      decisionNote: `R2 命中回程路由 ${pcSubnet}/24 -> 10.0.0.1，Ping 往返闭环达成！`,
      filterTags: ["icmp"],
      detailTree: [`ICMP Echo Reply delivered back via 10.0.0.1`],
      hexDump: "0000  r1 g1 r2 g0 08 00 45 00 00 00",
    });
    setR1Logs((p) => [...p.slice(-12), "Sending 5, 100-byte ICMP Echos to 172.16.1.10: !!!!! (Success rate is 100%)"]);
    return hops;
  };

  useEffect(() => {
    const checks = [
      { label: `R1 g0/0 配置网关 ${pcGwIp}/24 并开启端口`, done: Boolean(r1G0Ip) && r1G0Up },
      { label: "R1 添加去往 172.16.1.0/24 的去程静态路由", done: r1ForwardRoute },
      ...(tier !== "foundation"
        ? [{ label: `R2 添加回往 ${pcSubnet}/24 的回程静态路由`, done: r2ReturnRoute }]
        : []),
      { label: "执行双向 Ping 连通性验证通过", done: pingSuccess },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = Boolean(r1G0Ip) && r1G0Up && r1ForwardRoute && r2ReturnRoute && pingSuccess;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : doneCount >= checks.length - 1 ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / checks.length) * 100),
      statusText: passed
        ? `双向静态路由与接口激活全部通过，${pcIp} ⇄ 172.16.1.10 往返 100% 连通`
        : `已完成 ${doneCount}/${checks.length} 项检查`,
      metrics: { pcSubnet, r1G0Ip, r1G0Up, r1ForwardRoute, r2ReturnRoute, pingSuccess },
      checks,
      stateDiffs: [
        { label: "R1 g0/0 网关口", before: "未配 IP / DOWN", after: `${r1G0Ip ?? "未配"} (${r1G0Up ? "UP" : "DOWN"})`, ok: Boolean(r1G0Ip) && r1G0Up },
        { label: "R1 去程路由", before: "缺失", after: r1ForwardRoute ? "172.16.1.0/24 via 10.0.0.2" : "缺失", ok: r1ForwardRoute },
        { label: "R2 回程路由", before: tier === "foundation" ? "已预置" : "缺失 (有去无回)", after: r2ReturnRoute ? `${pcSubnet}/24 via 10.0.0.1` : "缺失", ok: r2ReturnRoute },
      ],
      debriefSummary:
        "工程排障中 50% 的静态路由不通都源于“只配了去程、漏配了对端回程”。在远端链路抓包看到有 Echo Request 却无回包到达源端，即可秒断回程路由缺失。",
    });
  }, [r1G0Ip, r1G0Up, r1ForwardRoute, r2ReturnRoute, pingSuccess, pcGwIp, pcSubnet, pcIp, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "PC1", label: "PC1", subLabel: `${pcIp}/24`, kind: "pc", x: 90, y: 115 },
        { id: "R1", label: "R1", subLabel: `g0/0:${r1G0Up ? "UP" : "DOWN"}`, kind: "router", x: 250, y: 115 },
        { id: "R2", label: "R2", subLabel: "10.0.0.2", kind: "router", x: 425, y: 115 },
        { id: "SRV", label: "Server", subLabel: "172.16.1.10/24", kind: "server", x: 580, y: 115 },
      ]}
      links={[
        { id: "PC1_R1", from: "PC1", to: "R1", toPort: "G0/0", label: `${pcSubnet}/24`, status: r1G0Up && r1G0Ip ? "up" : "down" },
        { id: "R1_R2", from: "R1", to: "R2", fromPort: "10.0.0.1", toPort: "10.0.0.2", label: "WAN", status: "up" },
        { id: "R2_SRV", from: "R2", to: "SRV", fromPort: "G0/1", label: "172.16.1.0/24", status: "up" },
      ]}
      defaultTappedLinkId="R2_SRV"
      devices={[
        {
          id: "R1",
          name: "R1",
          osType: "net_os",
          promptContext: r1CurIf,
          logs: r1Logs,
          stateBadges: [
            { label: "g0/0 网关 IP", value: r1G0Ip ?? "未配", tone: r1G0Ip ? "emerald" : "rose" },
            { label: "g0/0 状态", value: r1G0Up ? "UP" : "DOWN", tone: r1G0Up ? "emerald" : "rose" },
            { label: "去程静态路由", value: r1ForwardRoute ? "已就绪" : "缺失", tone: r1ForwardRoute ? "emerald" : "rose" },
          ],
          syntaxManual: {
            vrp: [
              `interface g0/0  ->  ip address ${pcGwIp} 255.255.255.0  ->  undo shutdown`,
              `quit  ->  ip route-static 172.16.1.0 255.255.255.0 10.0.0.2`,
              `ping 172.16.1.10`,
            ],
            ios: [
              `interface g0/0  ->  ip address ${pcGwIp} 255.255.255.0  ->  no shutdown`,
              `exit  ->  ip route 172.16.1.0 255.255.255.0 10.0.0.2`,
              `ping 172.16.1.10`,
            ],
          },
        },
        {
          id: "R2",
          name: "R2",
          osType: "net_os",
          logs: r2Logs,
          stateBadges: [
            { label: "回程静态路由", value: r2ReturnRoute ? `${pcSubnet}/24` : "缺失!", tone: r2ReturnRoute ? "emerald" : "rose" },
          ],
          syntaxManual: {
            vrp: ["display ip routing-table", `ip route-static ${pcSubnet} 255.255.255.0 10.0.0.1`],
            ios: ["show ip route", `ip route ${pcSubnet} 255.255.255.0 10.0.0.1`],
          },
        },
      ]}
      probeActions={[{ key: "ping_srv", label: "发起端到端 Ping 连通测试" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={initDevices}
    />
  );
}

/* ========================================================================= */
/*  ch04_06: 【L3 拔尖专属】OSPF 多区域 ABR 超网路由聚合与 Null0 防环仿真        */
/* ========================================================================= */
export function LabCh0406({ seed, onEvaluate }: LabRuntimeProps) {
  const baseBlock = ((seed % 4) + 1) * 4; // 4, 8, 12, or 16
  const subnets = useMemo(
    () => [0, 1, 2, 3].map((i) => `172.16.${baseBlock + i}.0/24`),
    [baseBlock],
  );
  const expectedPrefix = `172.16.${baseBlock}.0/22`;
  const expectedMask = "255.255.252.0";

  const [summaryConfigured, setSummaryConfigured] = useState<string | null>(null);
  const [null0Configured, setNull0Configured] = useState(false);
  const [probePassed, setProbePassed] = useState(false);
  const [abrLogs, setAbrLogs] = useState<string[]>([
    `[ABR-R1] Area 1 下挂 4 个连续子网: ${subnets.join(", ")}。`,
    `[ABR-R1] 当前骨干 Area 0 路由器 Core-R2 被细碎路由刷屏，且未分配子网缺防环黑洞路由！`,
    `[ABR-R1] 请配置最精确超网聚合（abr-summary / area 1 range）及本地 Null0 防环黑洞路由。`,
  ]);

  const exactSummary = summaryConfigured === expectedPrefix;

  const handleExecCommand = (_devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    const logs = [`${dialect === "vrp" ? "[ABR-R1-ospf-area1]" : "ABR-R1(config-router)#"} ${cmd}`];

    if (lower.includes("abr-summary") || lower.includes("range")) {
      if (lower.includes(`172.16.${baseBlock}.0`) && (lower.includes("255.255.252.0") || lower.includes("/22") || lower.includes("22"))) {
        setSummaryConfigured(expectedPrefix);
        logs.push(`Info: Area 1 ABR 精确超网汇总生效 -> ${expectedPrefix}（Core-R2 路由表由 4 条缩减为 1 条 LSA-3）。`);
      } else {
        setSummaryConfigured("non-optimal");
        logs.push(`% Warning: 聚合前缀或掩码不够精确！请核算 ${subnets[0]} ~ ${subnets[3]} 的最长公共前缀位数。`);
      }
    } else if (lower.includes("null") && lower.includes(`172.16.${baseBlock}.0`)) {
      setNull0Configured(true);
      logs.push(`Info: 已注入防环黑洞路由 ${expectedPrefix} -> Null0（避免默认路由引发汇总环路）。`);
    } else if (lower.includes("display") || lower.includes("show")) {
      logs.push(`Area 1 Summary: ${summaryConfigured ?? "未聚合 (4 条 /24 明细)"} | Null0 Guard: ${null0Configured ? "Enabled" : "Missing"}`);
    } else {
      logs.push(`% 支持 abr-summary <ip> <mask> (或 area 1 range <ip> <mask>) 与 ip route-static <ip> <mask> NULL0`);
    }
    setAbrLogs((p) => [...p.slice(-12), ...logs]);
  };

  const runProbe = (): SimPacketHop[] => {
    const ok = exactSummary && null0Configured;
    setProbePassed(ok);
    return [
      {
        hopIndex: 0,
        timeSec: "0.002",
        linkId: "ABR_CORE",
        fromNode: "ABR_R1",
        toNode: "CORE_R2",
        proto: "OSPF",
        srcAddr: "10.0.0.1",
        dstAddr: "224.0.0.5",
        srcMac: "ABR-01",
        dstMac: "01-00-5E-00-00-05",
        len: 84,
        dropped: !ok,
        info: exactSummary
          ? `OSPF Type-3 Summary LSA: ${expectedPrefix} (1 条汇总替代 4 条明细)`
          : "OSPF Flooding 4 unaggregated /24 Type-3 LSAs (核心表膨胀)",
        decisionNote: ok
          ? `ABR 通告单一超网 ${expectedPrefix} 且本地具备 Null0 黑洞防环保护`
          : !exactSummary
            ? `尚未完成精确 /22 聚合`
            : `缺少本地指向 Null0 的汇总丢弃路由，遇扫描流量将同默认路由成环！`,
        filterTags: ["ospf"],
        detailTree: [
          "Open Shortest Path First (Type 3 Summary-LSA)",
          `Advertised Prefix: ${summaryConfigured ?? subnets.join(", ")}`,
          `ABR Null0 Anti-Loop Guard: ${null0Configured ? "Active" : "Missing"}`,
        ],
        hexDump: "0000  01 00 5e 00 00 05 ab r1 08 00 45 c0 00 54 59",
      },
    ];
  };

  useEffect(() => {
    const checks = [
      { label: `精确计算并配置 /22 超网汇总 (${expectedPrefix})`, done: exactSummary },
      { label: "配置 ABR 本地 Null0 黑洞防环路由", done: null0Configured },
      { label: "触发 LSA 通告与防环探测验证", done: probePassed },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = exactSummary && null0Configured && probePassed;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : exactSummary ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 3) * 100),
      statusText: passed
        ? `OSPF 区域间超网聚合 ${expectedPrefix} 与 Null0 防环路由全部达标`
        : `已完成 ${doneCount}/3 项拔尖指标`,
      metrics: { expectedPrefix, summaryConfigured, null0Configured, probePassed },
      checks,
      stateDiffs: [
        { label: "Area 0 核心路由表规模", before: "4 条 /24 细碎路由", after: exactSummary ? `1 条 ${expectedPrefix}` : "未精确聚合", ok: exactSummary },
        { label: "ABR 汇总环路防护", before: "无 Null0 保护", after: null0Configured ? "Null0 丢弃兜底生效" : "缺失", ok: null0Configured },
      ],
      debriefSummary: `4 个连续 /24 子网退 2 位主机位合并为 /22 (${expectedMask})，配合指向 Null0 的次长匹配黑洞路由，是大型 OSPF/BGP 网络标准防环范式。`,
    });
  }, [exactSummary, null0Configured, probePassed, expectedPrefix, expectedMask, summaryConfigured, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "AREA1", label: "Area 1 子网群", subLabel: `${subnets[0]}..`, kind: "switch", x: 110, y: 115 },
        { id: "ABR_R1", label: "ABR-R1", subLabel: summaryConfigured ?? "未汇总", kind: "router", x: 330, y: 115 },
        { id: "CORE_R2", label: "Core-R2", subLabel: "Area 0 骨干", kind: "router", x: 550, y: 115 },
      ]}
      links={[
        { id: "A1_ABR", from: "AREA1", to: "ABR_R1", label: "Area 1", status: "up" },
        { id: "ABR_CORE", from: "ABR_R1", to: "CORE_R2", label: "Area 0 LSA-3", status: exactSummary ? "trunk" : "warn" },
      ]}
      devices={[
        {
          id: "ABR_R1",
          name: "ABR-R1",
          osType: "net_os",
          promptContext: "ospf-area1",
          logs: abrLogs,
          syntaxManual: {
            vrp: [
              `abr-summary <聚合网络号> <点分十进制掩码>   (聚合 ${subnets[0]} ~ ${subnets[3]})`,
              `ip route-static <聚合网络号> <点分十进制掩码> NULL0`,
            ],
            ios: [
              `area 1 range <聚合网络号> <点分十进制掩码>`,
              `ip route <聚合网络号> <点分十进制掩码> Null0`,
            ],
          },
        },
      ]}
      probeActions={[{ key: "verify_ospf", label: "洪泛 LSA-3 并验证防环" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setSummaryConfigured(null);
        setNull0Configured(false);
        setProbePassed(false);
      }}
    />
  );
}
