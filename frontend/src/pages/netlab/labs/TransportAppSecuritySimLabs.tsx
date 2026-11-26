import { useEffect, useMemo, useState } from "react";
import { LabSlider, LabToggleGroup, MetricTile } from "../components/LabPrimitives";
import { NetSimWorkbench, type CliDialect, type SimPacketHop } from "../engine/NetSimWorkbench";
import type { LabRuntimeProps } from "../types";

/* ========================================================================= */
/*  ch05_05: Wireshark TCP 握手协商与丢包重传（RTO vs 3-DupACK）实时抓包仿真   */
/* ========================================================================= */
export function LabCh0505({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const negotiatedMss = tier === "foundation" ? 1460 : seed % 2 === 0 ? 1460 : 1420;
  // L3 tests discriminating Fast Retransmit (3 Dup ACKs) vs RTO; L1/L2 defaults to isolated loss -> RTO
  const [lossProfile, setLossProfile] = useState<"rto_tail" | "fast_3ack">(
    tier === "advanced" ? "fast_3ack" : "rto_tail",
  );
  const [hasCaptured, setHasCaptured] = useState(false);

  const [qRetransNo, setQRetransNo] = useState("");
  const [qMss, setQMss] = useState("");
  const [qMechanism, setQMechanism] = useState("");

  useEffect(() => {
    setLossProfile(tier === "advanced" ? "fast_3ack" : "rto_tail");
    setHasCaptured(false);
    setQRetransNo("");
    setQMss("");
    setQMechanism("");
  }, [tier]);

  const expectedRetransFrame = lossProfile === "rto_tail" ? "6" : "8";
  const expectedMechanism = lossProfile === "rto_tail" ? "rto" : "fast";

  const runProbe = (): SimPacketHop[] => {
    setHasCaptured(true);
    const base: SimPacketHop[] = [
      {
        hopIndex: 0,
        timeSec: "0.000",
        linkId: "CLI_WAN",
        fromNode: "Client",
        toNode: "Server",
        proto: "TCP",
        srcAddr: "192.168.1.10:54321",
        dstAddr: "93.184.216.34:443",
        srcMac: "CLI-01",
        dstMac: "GW-00",
        len: 74,
        info: `[SYN] Seq=0 Win=64240 Len=0 MSS=${negotiatedMss}`,
        decisionNote: `三次握手第 1 步：客户端宣告本端 MSS=${negotiatedMss} B`,
        filterTags: ["tcp", "tcp.flags.syn == 1"],
        detailTree: [
          "Transmission Control Protocol, Flags: 0x002 (SYN), Seq=0",
          `Options: Maximum segment size = ${negotiatedMss} bytes`,
        ],
        hexDump: "0000  00 50 56 c0 08 00 45 00 00 3c d4 31 01 bb 00 00",
      },
      {
        hopIndex: 1,
        timeSec: "0.020",
        linkId: "WAN_SRV",
        fromNode: "Server",
        toNode: "Client",
        proto: "TCP",
        srcAddr: "93.184.216.34:443",
        dstAddr: "192.168.1.10:54321",
        srcMac: "GW-00",
        dstMac: "CLI-01",
        len: 74,
        info: `[SYN, ACK] Seq=0 Ack=1 Win=65160 Len=0 MSS=${negotiatedMss}`,
        decisionNote: `三次握手第 2 步：服务端确认 Ack=1，协商一致 MSS=${negotiatedMss} B`,
        filterTags: ["tcp", "tcp.flags.syn == 1"],
        detailTree: [
          "Transmission Control Protocol, Flags: 0x012 (SYN, ACK), Seq=0, Ack=1",
          `Negotiated MSS: ${negotiatedMss} bytes`,
        ],
        hexDump: "0000  00 0c 29 4a 08 00 45 00 00 3c 01 bb d4 31 00 01",
      },
      {
        hopIndex: 2,
        timeSec: "0.021",
        linkId: "CLI_WAN",
        fromNode: "Client",
        toNode: "Server",
        proto: "TCP",
        srcAddr: "192.168.1.10:54321",
        dstAddr: "93.184.216.34:443",
        srcMac: "CLI-01",
        dstMac: "GW-00",
        len: 54,
        info: "[ACK] Seq=1 Ack=1 Win=64240 Len=0 (ESTABLISHED)",
        decisionNote: "三次握手完成，连接进入 ESTABLISHED",
        filterTags: ["tcp"],
        detailTree: ["Flags: 0x010 (ACK), Seq=1, Ack=1"],
        hexDump: "0000  00 50 56 c0 08 00 45 00 00 28 d4 31 01 bb 00 01",
      },
      {
        hopIndex: 3,
        timeSec: "0.023",
        linkId: "CLI_WAN",
        fromNode: "Client",
        toNode: "WAN",
        proto: "TCP",
        srcAddr: "192.168.1.10:54321",
        dstAddr: "93.184.216.34:443",
        srcMac: "CLI-01",
        dstMac: "GW-00",
        dropped: true,
        len: 554,
        info: "[PSH, ACK] Seq=1 Ack=1 Len=500 (在 WAN 队列丢弃!)",
        decisionNote: "数据段 Seq=1..500 在广域网路由器拥塞队列中被丢弃",
        filterTags: ["tcp"],
        detailTree: ["Seq: 1, Len: 500 -> Dropped in WAN queue!"],
        hexDump: "0000  00 50 56 c0 08 00 45 00 02 1c d4 31 01 bb 00 01",
      },
    ];

    if (lossProfile === "rto_tail") {
      base.push(
        {
          hopIndex: 4,
          timeSec: "0.048",
          linkId: "WAN_SRV",
          fromNode: "Server",
          toNode: "Client",
          proto: "TCP",
          srcAddr: "93.184.216.34:443",
          dstAddr: "192.168.1.10:54321",
          srcMac: "GW-00",
          dstMac: "CLI-01",
          len: 60,
          info: "[TCP Dup ACK #1] Ack=1 (仅收到 1 个后续包，未凑齐 3 个 Dup ACK)",
          decisionNote: "仅产生 1 次重复确认，不足以触发快重传，客户端只能等待 RTO 定时器超时",
          filterTags: ["tcp", "tcp.analysis.duplicate_ack"],
          detailTree: ["[TCP Dup ACK #1] Ack=1 (Need 3 Dup ACKs for Fast Retransmit)"],
          hexDump: "0000  00 0c 29 4a 08 00 45 00 00 28 01 bb d4 31 00 01",
        },
        {
          hopIndex: 5,
          timeSec: "0.252",
          linkId: "CLI_WAN",
          fromNode: "Client",
          toNode: "Server",
          proto: "TCP",
          srcAddr: "192.168.1.10:54321",
          dstAddr: "93.184.216.34:443",
          srcMac: "CLI-01",
          dstMac: "GW-00",
          len: 554,
          info: "[TCP Retransmission] Seq=1 Ack=1 Len=500 (间隔 204ms RTO 超时重传)",
          decisionNote: "Packet #6：经历 ~204ms 静默等待后触发 RTO 超时重传",
          filterTags: ["tcp", "tcp.analysis.retransmission"],
          detailTree: [
            "SEQ/ACK analysis: [TCP Retransmission] (Frame #6)",
            "RTO Elapsed: 0.229 seconds -> Timeout Retransmission",
          ],
          hexDump: "0000  00 50 56 c0 08 00 45 00 02 1c d4 31 01 bb 00 01",
        },
      );
    } else {
      // 3 consecutive Dup ACKs -> Fast Retransmission at Frame #8!
      [1, 2, 3].forEach((n) => {
        base.push({
          hopIndex: 3 + n,
          timeSec: `0.04${n * 2}`,
          linkId: "WAN_SRV",
          fromNode: "Server",
          toNode: "Client",
          proto: "TCP",
          srcAddr: "93.184.216.34:443",
          dstAddr: "192.168.1.10:54321",
          srcMac: "GW-00",
          dstMac: "CLI-01",
          len: 60,
          info: `[TCP Dup ACK #${n}] Ack=1 Win=65160 (乱序段到达触发第 ${n} 次重复确认)`,
          decisionNote: `服务端收到后续乱序段，立即回发第 ${n} 个 Dup ACK (Ack=1)`,
          filterTags: ["tcp", "tcp.analysis.duplicate_ack"],
          detailTree: [`[TCP Dup ACK #${n}] Ack=1`],
          hexDump: "0000  00 0c 29 4a 08 00 45 00 00 28 01 bb d4 31 00 01",
        });
      });
      base.push({
        hopIndex: 7,
        timeSec: "0.047",
        linkId: "CLI_WAN",
        fromNode: "Client",
        toNode: "Server",
        proto: "TCP",
        srcAddr: "192.168.1.10:54321",
        dstAddr: "93.184.216.34:443",
        srcMac: "CLI-01",
        dstMac: "GW-00",
        len: 554,
        info: "[TCP Fast Retransmission] Seq=1 Ack=1 Len=500 (收满3个DupACK后 1ms 极速重传!)",
        decisionNote: "Packet #8：无需等待 200ms RTO，收到第 3 个 Dup ACK 立即执行快重传！",
        filterTags: ["tcp", "tcp.analysis.retransmission", "tcp.analysis.fast_retransmission"],
        detailTree: [
          "SEQ/ACK analysis: [TCP Fast Retransmission] (Frame #8)",
          "Triggered immediately by 3 Duplicate ACKs (Delta = 0.001s)",
        ],
        hexDump: "0000  00 50 56 c0 08 00 45 00 02 1c d4 31 01 bb 00 01",
      });
    }
    return base;
  };

  useEffect(() => {
    const ok1 = qRetransNo.trim() === expectedRetransFrame;
    const ok2 = qMss.trim() === String(negotiatedMss);
    const ok3 = qMechanism === expectedMechanism;
    const checks = [
      { label: "发起 TCP 传输并捕获完整握手与重传流", done: hasCaptured },
      { label: `定位重传报文帧号 No.`, done: ok1 },
      { label: "读取 SYN 握手协商的 MSS 字节数", done: ok2 },
      { label: "根据 Dup ACK 数量与时间差判定重传类型", done: ok3 },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = hasCaptured && ok1 && ok2 && ok3;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : hasCaptured && doneCount >= 3 ? 2 : hasCaptured ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 4) * 100),
      statusText: passed
        ? `Wireshark 动态抓包取证全部正确：No.${expectedRetransFrame} 重传、MSS=${negotiatedMss}B、机制为 ${expectedMechanism === "rto" ? "RTO 超时重传" : "3-DupACK 快重传"}`
        : `已完成 ${doneCount}/4 项取证（请先点击“发起 TCP 抓包流”，再利用过滤器读取真实报文信息）`,
      metrics: { lossProfile, qRetransNo, qMss, qMechanism },
      checks,
      stateDiffs: [
        { label: "重传帧序号 No.", before: "未取证", after: qRetransNo || "—", ok: ok1 },
        { label: "三次握手 MSS", before: "未取证", after: qMss ? `${qMss} B` : "—", ok: ok2 },
        { label: "重传触发机制", before: "待鉴别", after: qMechanism || "—", ok: ok3 },
      ],
      debriefSummary:
        "在真实 Wireshark 排障中，看重传帧前是否有满 3 个 Dup ACK 以及与前帧的时间差（1~2ms vs >200ms），是区分网络轻微乱序丢包（快重传）与严重拥塞断流（RTO）的核心依据。",
    });
  }, [hasCaptured, qRetransNo, qMss, qMechanism, expectedRetransFrame, negotiatedMss, expectedMechanism, lossProfile, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "Client", label: "Client", subLabel: "192.168.1.10", kind: "pc", x: 110, y: 115 },
        { id: "WAN", label: "WAN 损伤仪", subLabel: lossProfile === "rto_tail" ? "孤立丢包" : "多包连续流", kind: "router", x: 330, y: 115 },
        { id: "Server", label: "WebServer", subLabel: `MSS=${negotiatedMss}`, kind: "server", x: 550, y: 115 },
      ]}
      links={[
        { id: "CLI_WAN", from: "Client", to: "WAN", label: "上行链路", status: "up" },
        { id: "WAN_SRV", from: "WAN", to: "Server", label: "有损骨干", status: "warn" },
      ]}
      extraControls={
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs">
          <span className="text-zinc-400">WAN 链路丢包流量模型：</span>
          <LabToggleGroup
            value={lossProfile}
            options={[
              { value: "rto_tail", label: "模型 A：尾部单包丢失（后续仅1包）" },
              { value: "fast_3ack", label: "模型 B：窗口首包丢失（后续连到3包）" },
            ]}
            onChange={(v) => {
              setLossProfile(v);
              setHasCaptured(false);
            }}
          />
        </div>
      }
      devices={[
        {
          id: "Client",
          name: "Client",
          osType: "pc",
          logs: [
            `Client> 目标服务 93.184.216.34:443。点击上方“发起 TCP 抓包流”或输入 tcp-send 生成真实报文序列。`,
            `Client> 提示：可在右侧 Wireshark 输入 tcp.flags.syn == 1 或 tcp.analysis.retransmission 过滤分析。`,
          ],
          syntaxManual: { vrp: [], ios: [], pc: ["tcp-send 93.184.216.34:443"] },
        },
      ]}
      probeActions={[{ key: "tcp_stream", label: "发起 TCP 传输并实时抓包" }]}
      onExecCommand={(_id, cmd) => {
        if (cmd.trim()) return { triggerProbeKey: "tcp_stream" };
      }}
      onRunProbe={runProbe}
      onResetLab={() => {
        setHasCaptured(false);
        setQRetransNo("");
        setQMss("");
        setQMechanism("");
      }}
      forensicsPanel={
        <div className="grid gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-4 sm:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">1. 发生重传 (Retransmission) 的报文 No. 是？</span>
            <input
              type="text"
              value={qRetransNo}
              onChange={(e) => setQRetransNo(e.target.value)}
              placeholder="填写抓包表第一列编号"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-amber-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">2. 握手报文 Options 中协商的 MSS 字节数是？</span>
            <input
              type="text"
              value={qMss}
              onChange={(e) => setQMss(e.target.value)}
              placeholder="展开 No.1/No.2 解析树查看"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-amber-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">3. 本次抓包中触发该重传的真实机制是？</span>
            <select
              value={qMechanism}
              onChange={(e) => setQMechanism(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-zinc-100"
            >
              <option value="">请选择取证结论...</option>
              <option value="rto">RTO 超时重传（Dup ACK 不足 3 个，等待 &gt;200ms）</option>
              <option value="fast">3 次重复 ACK 触发快重传（毫秒级立即补发）</option>
            </select>
          </label>
        </div>
      }
    />
  );
}

/* ========================================================================= */
/*  ch05_06: 【L3 拔尖专属】高 BDP 长肥管道与 TCP Window Scale 移位因子调优       */
/* ========================================================================= */
export function LabCh0506({ seed, onEvaluate }: LabRuntimeProps) {
  const bwMbps = seed % 2 === 0 ? 500 : 800;
  const rttMs = 80;
  const [winScaleShift, setWinScaleShift] = useState(0); // 0..10 -> max rwnd = 65535 * 2^shift
  const [sackEnabled, setSackEnabled] = useState<"off" | "on">("off");

  const calc = useMemo(() => {
    const bdpBytes = (bwMbps * 1e6 * (rttMs / 1000)) / 8; // 500Mbps*0.08s/8 = 5,000,000 B (~4.77 MiB)
    const maxRwndBytes = 65535 * Math.pow(2, winScaleShift);
    const rawThroughputMbps = Math.min(bwMbps, (maxRwndBytes * 8) / (rttMs / 1000) / 1e6);
    const effectiveMbps = rawThroughputMbps * (sackEnabled === "on" ? 0.96 : 0.78);
    const utilPct = (effectiveMbps / bwMbps) * 100;
    // minimal shift so maxRwndBytes >= bdpBytes
    const minShift = Math.ceil(Math.log2(bdpBytes / 65535));
    return { bdpBytes, maxRwndBytes, effectiveMbps, utilPct, minShift };
  }, [bwMbps, winScaleShift, sackEnabled]);

  useEffect(() => {
    const windowCoversBdp = calc.maxRwndBytes >= calc.bdpBytes;
    const notOverbloated = winScaleShift <= calc.minShift + 1;
    const sackOk = sackEnabled === "on";
    const checks = [
      { label: `启用 Window Scale 使通告窗口 ≥ BDP (${(calc.bdpBytes / 1e6).toFixed(2)} MB)`, done: windowCoversBdp },
      { label: `控制移位因子紧凑不过度膨胀 (最优 n=${calc.minShift})`, done: windowCoversBdp && notOverbloated },
      { label: "启用 TCP SACK 选择性确认抵御长肥管道随机丢包", done: sackOk },
    ];
    const passed = windowCoversBdp && sackOk;
    const stars: 0 | 1 | 2 | 3 = passed && notOverbloated ? 3 : passed ? 2 : windowCoversBdp ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 85 : stars === 1 ? 65 : 25,
      statusText: passed
        ? `长肥管道跑满！Window Scale=2^${winScaleShift}，有效吞吐 ${calc.effectiveMbps.toFixed(0)}/${bwMbps} Mbps (${calc.utilPct.toFixed(1)}%)`
        : `未达标：当前最大通告窗口 ${(calc.maxRwndBytes / 1024).toFixed(0)} KB，吞吐锁死在 ${calc.effectiveMbps.toFixed(1)} Mbps`,
      metrics: { bwMbps, winScaleShift, sackEnabled, utilPct: Number(calc.utilPct.toFixed(1)) },
      checks,
      stateDiffs: [
        { label: "通告接收窗口上限", before: "64 KB (无缩放)", after: `${(calc.maxRwndBytes / 1024 / 1024).toFixed(2)} MiB (shift=${winScaleShift})`, ok: windowCoversBdp },
        { label: "跨洋专线利用率", before: `${((65535 * 8) / 0.08 / 1e6 / bwMbps * 100).toFixed(1)}%`, after: `${calc.utilPct.toFixed(1)}%`, ok: calc.utilPct >= 90 },
      ],
      debriefSummary:
        "经典 16-bit TCP 窗口最大仅 64KB，在 80ms 跨洋专线上每秒最多跑 ~6.5 Mbps；必须在 SYN 阶段通过 Window Scale 左移扩展窗口以覆盖 BDP。",
    });
  }, [calc, winScaleShift, sackEnabled, bwMbps, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-zinc-200">
          跨洋专线基线：带宽 {bwMbps} Mbps · RTT {rttMs} ms
        </div>
        <LabSlider
          label="SYN 协商 Window Scale 移位因子 n"
          value={winScaleShift}
          min={0}
          max={10}
          step={1}
          onChange={setWinScaleShift}
        />
        <LabToggleGroup
          label="TCP SACK 选择性确认选项"
          value={sackEnabled}
          options={[
            { value: "off", label: "关闭 SACK" },
            { value: "on", label: "启用 SACK Permitted" },
          ]}
          onChange={setSackEnabled}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
        <MetricTile label="管道带宽时延积 BDP" value={`${(calc.bdpBytes / 1e6).toFixed(2)} MB`} sub={`${bwMbps}Mbps × 0.08s / 8`} tone="amber" />
        <MetricTile label="缩放后最大接收窗口" value={`${(calc.maxRwndBytes / 1024 / 1024).toFixed(2)} MiB`} sub={`65535 × 2^${winScaleShift} B`} tone={calc.maxRwndBytes >= calc.bdpBytes ? "emerald" : "rose"} />
        <MetricTile label="实测有效吞吐率" value={`${calc.effectiveMbps.toFixed(1)} Mbps`} tone={calc.utilPct >= 90 ? "emerald" : "rose"} />
        <MetricTile label="专线带宽利用率" value={`${calc.utilPct.toFixed(1)}%`} sub="目标 ≥ 90% 且不过度膨胀" tone={calc.utilPct >= 90 ? "emerald" : "amber"} />
      </div>
    </div>
  );
}

/* ========================================================================= */
/*  ch06_01: DNS 递归/迭代四级寻踪与本地 TTL 缓存拓扑仿真                         */
/* ========================================================================= */
export function LabCh0601({ tier, onEvaluate }: LabRuntimeProps) {
  const [upstreamMode, setUpstreamMode] = useState<"recursive_overload" | "iterative">("recursive_overload");
  const [ttlCacheOn, setTtlCacheOn] = useState(false);
  const [cachedRecords, setCachedRecords] = useState<string[]>([]);
  const [cacheHitVerified, setCacheHitVerified] = useState(false);
  const [pcLogs, setPcLogs] = useState<string[]>([
    "PC1> 执行 nslookup www.univ.edu.cn 解析目标域名。",
    "PC1> 当前 LocalDNS 错误配置为向根服务器强求全递归且关闭了 TTL 缓存，每次解析耗时高达 92 ms！",
  ]);
  const [dnsLogs, setDnsLogs] = useState<string[]>([
    "[LocalDNS] 待优化：将上游查询模式设为标准迭代查询 (iterative)，并开启 TTL 缓存，然后连续两次执行 nslookup 验证首查四级迭代、次查本地秒回！",
  ]);

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (devId === "PC1") {
      if (lower.startsWith("nslookup") || lower.startsWith("dig")) {
        return { triggerProbeKey: "dns_lookup" };
      }
      setPcLogs((p) => [...p.slice(-10), `PC1> ${cmd} -> 支持 nslookup www.univ.edu.cn`]);
      return;
    }

    const logs = [`${dialect === "vrp" ? "[LocalDNS]" : "LocalDNS(config)#"} ${cmd}`];
    if (lower.includes("iterative")) {
      setUpstreamMode("iterative");
      logs.push("Info: 上游根/TLD 查询模式已切换为标准迭代查询 (Iterative)。");
    } else if (lower.includes("cache enable") || lower.includes("ttl-cache on")) {
      setTtlCacheOn(true);
      logs.push("Info: DNS 本地正向 TTL 缓存已开启 (TTL=300s)。");
    } else if (lower.includes("flush") || lower.includes("reset")) {
      setCachedRecords([]);
      logs.push("Info: 本地 DNS 缓存表已清空。");
    } else if (lower.includes("display") || lower.includes("show")) {
      logs.push(`Upstream: ${upstreamMode} | Cache: ${ttlCacheOn ? "ON" : "OFF"} | Entries: [${cachedRecords.join(",")}]`);
    } else {
      logs.push("% 支持命令: dns forward-mode iterative | dns cache enable | display dns cache");
    }
    setDnsLogs((p) => [...p.slice(-12), ...logs]);
  };

  const runProbe = (): SimPacketHop[] => {
    const isHit = ttlCacheOn && cachedRecords.includes("www.univ.edu.cn");
    if (isHit) {
      setCacheHitVerified(true);
      setPcLogs((p) => [...p.slice(-10), "PC1> Non-authoritative answer: www.univ.edu.cn -> 202.114.0.88 (TTL 缓存命中，仅耗时 2 ms！)"]);
      return [
        {
          hopIndex: 0,
          timeSec: "0.001",
          linkId: "PC_LDNS",
          fromNode: "PC1",
          toNode: "LocalDNS",
          proto: "DNS",
          srcAddr: "10.1.1.5",
          dstAddr: "10.1.1.2",
          srcMac: "PC1",
          dstMac: "LDNS",
          len: 74,
          info: "Standard query A www.univ.edu.cn (RD=1 递归请求)",
          decisionNote: "主机向本地 DNS 发起递归查询",
          filterTags: ["dns"],
          detailTree: ["DNS Query: www.univ.edu.cn, Recursion Desired = 1"],
          hexDump: "0000  12 34 01 00 00 01",
        },
        {
          hopIndex: 1,
          timeSec: "0.002",
          linkId: "PC_LDNS",
          fromNode: "LocalDNS",
          toNode: "PC1",
          proto: "DNS",
          srcAddr: "10.1.1.2",
          dstAddr: "10.1.1.5",
          srcMac: "LDNS",
          dstMac: "PC1",
          len: 90,
          info: "Standard query response A 202.114.0.88 [TTL Cache HIT · 0 外网请求!]",
          decisionNote: "本地 DNS 命中内存 TTL 缓存，无需访问根/TLD/权威服务器，2ms 直接响应！",
          filterTags: ["dns"],
          detailTree: ["DNS Response (Cached): A 202.114.0.88, Remaining TTL=296s"],
          hexDump: "0000  12 34 81 80 00 01 ca 72 00 58",
        },
      ];
    }

    if (ttlCacheOn) {
      setCachedRecords(["www.univ.edu.cn"]);
    }
    setPcLogs((p) => [
      ...p.slice(-10),
      `PC1> 冷启动解析完成: 202.114.0.88 (外网 ${upstreamMode === "iterative" ? "迭代" : "违规递归"} 耗时 48 ms)${ttlCacheOn ? " —— 已写入本地缓存，请再点一次测试缓存命中！" : ""}`,
    ]);

    return [
      {
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "PC_LDNS",
        fromNode: "PC1",
        toNode: "LocalDNS",
        proto: "DNS",
        srcAddr: "10.1.1.5",
        dstAddr: "10.1.1.2",
        srcMac: "PC1",
        dstMac: "LDNS",
        len: 74,
        info: "Standard query A www.univ.edu.cn (主机→本地DNS 递归)",
        decisionNote: "缓存未命中，LocalDNS 开始向上游根域名服务器寻踪",
        filterTags: ["dns"],
        detailTree: ["DNS Standard Query A www.univ.edu.cn"],
        hexDump: "0000  ab cd 01 00 00 01",
      },
      {
        hopIndex: 1,
        timeSec: "0.016",
        linkId: "LDNS_ROOT",
        fromNode: "LocalDNS",
        toNode: "RootDNS",
        proto: "DNS",
        srcAddr: "10.1.1.2",
        dstAddr: "198.41.0.4",
        srcMac: "LDNS",
        dstMac: "ROOT",
        dropped: upstreamMode !== "iterative",
        len: 74,
        info:
          upstreamMode === "iterative"
            ? "Iterative Query -> 根返回 .cn TLD NS 指引"
            : "告警：根服务器拒绝代办递归查询 (RA=0)！",
        decisionNote:
          upstreamMode === "iterative"
            ? "根服务器仅返回下一级 .cn 顶级域地址（迭代指路）"
            : "全球根服务器不提供递归代查，请切换 LocalDNS 为 iterative 模式！",
        filterTags: ["dns"],
        detailTree: [`Upstream Mode: ${upstreamMode}`],
        hexDump: "0000  ab cd 00 00 00 01",
      },
      {
        hopIndex: 2,
        timeSec: "0.032",
        linkId: "LDNS_AUTH",
        fromNode: "LocalDNS",
        toNode: "AuthDNS",
        proto: "DNS",
        srcAddr: "10.1.1.2",
        dstAddr: "202.114.0.1",
        srcMac: "LDNS",
        dstMac: "AUTH",
        len: 90,
        info: "Iterative Query -> 权威 DNS 返回 A 202.114.0.88 (TTL=300s)",
        decisionNote: ttlCacheOn ? "权威记录已存入 LocalDNS TTL 缓存（再次查询即可 2ms 命中）" : "未开启缓存，下次查询仍需重跑四级外网",
        filterTags: ["dns"],
        detailTree: ["Authoritative Answer: www.univ.edu.cn -> 202.114.0.88"],
        hexDump: "0000  ab cd 85 00 00 01 ca 72 00 58",
      },
    ];
  };

  useEffect(() => {
    const modeOk = upstreamMode === "iterative";
    const checks = [
      { label: "LocalDNS 上游查询改为标准迭代模式 (iterative)", done: modeOk },
      { label: "开启 LocalDNS 本地 TTL 缓存", done: ttlCacheOn },
      { label: "连续执行两次 nslookup 验证缓存 2ms 命中", done: cacheHitVerified },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = modeOk && ttlCacheOn && (tier === "foundation" ? cachedRecords.length > 0 || cacheHitVerified : cacheHitVerified);
    const stars: 0 | 1 | 2 | 3 = modeOk && ttlCacheOn && cacheHitVerified ? 3 : passed ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 3) * 100),
      statusText: passed
        ? "DNS 主机递归 + 上游迭代 + TTL 缓存命中验证全部通过（解析耗时由 48ms 降至 2ms）"
        : `已完成 ${doneCount}/3 项（配置完成后请点击两次“PC1 执行 nslookup”观察冷启动与缓存命中差异）`,
      metrics: { upstreamMode, ttlCacheOn, cacheHitVerified },
      checks,
      stateDiffs: [
        { label: "外网根/TLD 查询方式", before: "错误要求全递归", after: upstreamMode, ok: modeOk },
        { label: "二次查询往返耗时", before: "每次 48~92 ms (3跳外网)", after: cacheHitVerified ? "2 ms (本地缓存零外网流量)" : "待二次查询验证", ok: cacheHitVerified },
      ],
      debriefSummary:
        "DNS 采用“主机→本地 DNS 递归、本地 DNS→根/TLD/权威 迭代”混合架构保护根服务器负载，并依靠 TTL 缓存消解 90% 以上的重复外网查询。",
    });
  }, [upstreamMode, ttlCacheOn, cacheHitVerified, cachedRecords.length, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "PC1", label: "PC1", subLabel: "10.1.1.5", kind: "pc", x: 95, y: 120 },
        { id: "LocalDNS", label: "LocalDNS", subLabel: ttlCacheOn ? `缓存:${cachedRecords.length}条` : "缓存关闭", kind: "dns", x: 295, y: 120 },
        { id: "RootDNS", label: "根 / TLD", subLabel: ". / .edu.cn", kind: "dns", x: 525, y: 55 },
        { id: "AuthDNS", label: "权威 DNS", subLabel: "univ.edu.cn", kind: "server", x: 525, y: 180 },
      ]}
      links={[
        { id: "PC_LDNS", from: "PC1", to: "LocalDNS", label: "递归查询", status: "up" },
        { id: "LDNS_ROOT", from: "LocalDNS", to: "RootDNS", label: "迭代指路", status: upstreamMode === "iterative" ? "up" : "warn" },
        { id: "LDNS_AUTH", from: "LocalDNS", to: "AuthDNS", label: "权威应答", status: "up" },
      ]}
      devices={[
        {
          id: "LocalDNS",
          name: "LocalDNS",
          osType: "net_os",
          logs: dnsLogs,
          syntaxManual: {
            vrp: ["dns forward-mode iterative", "dns cache enable", "display dns cache"],
            ios: ["dns forward-mode iterative", "dns cache enable", "show dns cache"],
          },
        },
        {
          id: "PC1",
          name: "PC1",
          osType: "pc",
          logs: pcLogs,
          syntaxManual: { vrp: [], ios: [], pc: ["nslookup www.univ.edu.cn"] },
        },
      ]}
      probeActions={[{ key: "dns_lookup", label: "PC1 执行 nslookup (测缓存)" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setUpstreamMode("recursive_overload");
        setTtlCacheOn(false);
        setCachedRecords([]);
        setCacheHitVerified(false);
      }}
    />
  );
}

/* ========================================================================= */
/*  ch06_03: 跨网段 DHCP DORA 四步租约与网关中继 (DHCP Relay) 排障仿真            */
/* ========================================================================= */
export function LabCh0603({ tier, onEvaluate }: LabRuntimeProps) {
  const dhcpServerIp = "172.16.50.10";
  const [relayOn, setRelayOn] = useState(false);
  const [relayTargetIp, setRelayTargetIp] = useState<string | null>(null);
  const [pcAssignedIp, setPcAssignedIp] = useState("169.254.88.4 (APIPA 断网)");
  const [r1Logs, setR1Logs] = useState<string[]>([
    `[R1-Gateway] 客户端网段网关 g0/0 (192.168.20.1/24)，企业核心 DHCP 服务器位于跨三层网段 ${dhcpServerIp}。`,
    `[R1-Gateway] 路由器默认隔离 255.255.255.255 受限广播！请在网关接口开启 DHCP 中继并指向 ${dhcpServerIp}。`,
  ]);
  const [pcLogs, setPcLogs] = useState<string[]>([
    "PC1> 当前自动获取 IP 失败，已回退为链路本地地址 169.254.88.4。修复网关中继后请执行 ipconfig /renew！",
  ]);

  const relayValid = relayOn && relayTargetIp === dhcpServerIp;

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (devId === "PC1") {
      if (lower.includes("renew") || lower.includes("dhcp")) {
        return { triggerProbeKey: "dora_renew" };
      }
      setPcLogs((p) => [...p.slice(-10), `PC1> IP: ${pcAssignedIp} (输入 ipconfig /renew 重新发起 DORA 租约)`]);
      return;
    }

    const logs = [`${dialect === "vrp" ? "[R1-g0/0]" : "R1(config-if)#"} ${cmd}`];
    if (lower.includes("dhcp select relay")) {
      setRelayOn(true);
      logs.push("Info: 接口已启用 DHCP Relay 模式，请继续指定远端 DHCP 服务器地址。");
    } else if (lower.includes("relay server-ip") || lower.includes("ip helper-address")) {
      const m = lower.match(/\d+\.\d+\.\d+\.\d+/);
      const ip = m ? m[0] : "";
      setRelayOn(true);
      setRelayTargetIp(ip);
      logs.push(
        ip === dhcpServerIp
          ? `Info: DHCP 中继目标服务器已指向 ${ip} (GIADDR=192.168.20.1)。`
          : `% Warning: 服务器 IP ${ip} 与核心 DHCP 服务器 (${dhcpServerIp}) 不一致！`,
      );
    } else if (lower.includes("display") || lower.includes("show")) {
      logs.push(`DHCP Relay: ${relayOn ? "Enabled" : "Disabled"} | Helper Server: ${relayTargetIp ?? "None"}`);
    } else {
      logs.push(`% VRP: dhcp select relay + dhcp relay server-ip ${dhcpServerIp} | IOS: ip helper-address ${dhcpServerIp}`);
    }
    setR1Logs((p) => [...p.slice(-12), ...logs]);
  };

  const runProbe = (): SimPacketHop[] => {
    if (!relayValid) {
      setPcAssignedIp("169.254.88.4 (APIPA 断网)");
      setPcLogs((p) => [...p.slice(-10), "PC1> DHCP Discover timed out: 广播报文在网关 R1 被拦截丢弃！"]);
      return [
        {
          hopIndex: 0,
          timeSec: "0.001",
          linkId: "PC_R1",
          fromNode: "PC1",
          toNode: "R1",
          proto: "DHCP",
          srcAddr: "0.0.0.0:68",
          dstAddr: "255.255.255.255:67",
          srcMac: "PC1-MAC",
          dstMac: "FF-FF-FF-FF-FF-FF",
          dropped: true,
          len: 342,
          info: "DHCP Discover (广播在三层路由器 R1 边界终止丢弃!)",
          decisionNote: !relayOn
            ? "三层路由器默认不转发 255.255.255.255 受限广播帧，远端 DHCP 服务器收不到请求"
            : `中继目标 IP (${relayTargetIp}) 错误，未能送达 ${dhcpServerIp}`,
          filterTags: ["dhcp", "bootp"],
          detailTree: [
            "IPv4 Src: 0.0.0.0, Dst: 255.255.255.255",
            "Dynamic Host Configuration Protocol (Discover) -> Dropped at Router Boundary",
          ],
          hexDump: "0000  ff ff ff ff ff ff 08 00 45 00 01 48 00 44 00 43",
        },
      ];
    }

    setPcAssignedIp("192.168.20.105/24 (租期 8h)");
    setPcLogs((p) => [
      ...p.slice(-10),
      "PC1> DORA 四步交互成功！获配 IP: 192.168.20.105/24, GW: 192.168.20.1 (T1=4h 单播续约, T2=7h 广播续约)。",
    ]);

    return [
      {
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "PC_R1",
        fromNode: "PC1",
        toNode: "R1",
        proto: "DHCP",
        srcAddr: "0.0.0.0",
        dstAddr: "255.255.255.255",
        srcMac: "PC1-MAC",
        dstMac: "FF-FF-FF-FF-FF-FF",
        len: 342,
        info: "[1/4] DHCP Discover (客户端广播寻租)",
        decisionNote: "R1 g0/0 截获广播，填入 GIADDR=192.168.20.1 封装为单播发往 DHCP 服务器",
        filterTags: ["dhcp"],
        detailTree: ["DHCP Discover (Broadcast 0.0.0.0 -> 255.255.255.255)"],
        hexDump: "0000  ff ff ff ff ff ff 08 00 45 00 01 48 01 01",
      },
      {
        hopIndex: 1,
        timeSec: "0.003",
        linkId: "R1_DHCP",
        fromNode: "R1",
        toNode: "DHCP_SRV",
        proto: "DHCP",
        srcAddr: "192.168.20.1",
        dstAddr: dhcpServerIp,
        srcMac: "R1-G1",
        dstMac: "DHCP-MAC",
        len: 342,
        info: `[Relay 单播] Discover (GIADDR=192.168.20.1 → ${dhcpServerIp})`,
        decisionNote: "服务器根据 GIADDR=192.168.20.1 自动匹配 192.168.20.0/24 地址池分配 IP",
        filterTags: ["dhcp"],
        detailTree: [`Unicast Relay: Relay agent IP (GIADDR) = 192.168.20.1`],
        hexDump: "0000  dh cp r1 g1 08 00 45 00 c0 a8 14 01",
      },
      {
        hopIndex: 2,
        timeSec: "0.006",
        linkId: "R1_DHCP",
        fromNode: "DHCP_SRV",
        toNode: "R1",
        proto: "DHCP",
        srcAddr: dhcpServerIp,
        dstAddr: "192.168.20.1",
        srcMac: "DHCP-MAC",
        dstMac: "R1-G1",
        len: 348,
        info: "[2/4] DHCP Offer (提供预留 192.168.20.105/24)",
        decisionNote: "服务器单播回送 Offer 给中继网关 R1，R1 转发至客户端",
        filterTags: ["dhcp"],
        detailTree: ["DHCP Offer: Your (client) IP address = 192.168.20.105"],
        hexDump: "0000  r1 g1 dh cp 08 00 45 00 c0 a8 14 69",
      },
      {
        hopIndex: 3,
        timeSec: "0.010",
        linkId: "PC_R1",
        fromNode: "R1",
        toNode: "PC1",
        proto: "DHCP",
        srcAddr: "192.168.20.1",
        dstAddr: "192.168.20.105",
        srcMac: "R1-G0",
        dstMac: "PC1-MAC",
        len: 348,
        info: "[3/4 Request → 4/4 DHCP ACK] 租约正式生效 (Lease=8h, T1=4h)",
        decisionNote: "完成 Request 确认与 ACK 授权，PC1 脱离 169.254 APIPA 恢复上网！",
        filterTags: ["dhcp"],
        detailTree: ["DHCP ACK: IP=192.168.20.105, Mask=/24, Router=192.168.20.1, Lease=8h"],
        hexDump: "0000  pc 01 r1 g0 08 00 45 00 05 01",
      },
    ];
  };

  useEffect(() => {
    const leaseOk = pcAssignedIp.startsWith("192.168.20.");
    const checks = [
      { label: `在网关 R1 开启 DHCP Relay 并指向 ${dhcpServerIp}`, done: relayValid },
      { label: "在 PC1 执行 ipconfig /renew 完成 DORA 四步获配 IP", done: leaseOk },
    ];
    const passed = relayValid && leaseOk;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : relayValid ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: passed ? 100 : relayValid ? 65 : 20,
      statusText: passed
        ? `跨子网 DHCP 中继与 DORA 四步租约成功，PC1 已获配 ${pcAssignedIp}`
        : `已完成 ${checks.filter((c) => c.done).length}/2 项（配置网关中继后请在 PC1 执行续约）`,
      metrics: { relayValid, pcAssignedIp, tier },
      checks,
      stateDiffs: [
        { label: "网关广播处理", before: "丢弃 255.255.255.255 广播", after: relayValid ? `GIADDR 单播中继至 ${dhcpServerIp}` : "未就绪", ok: relayValid },
        { label: "客户端网卡地址", before: "169.254.88.4 (APIPA 自立地址)", after: pcAssignedIp, ok: leaseOk },
      ],
      debriefSummary:
        "一旦看到 Windows/Linux 客户端变成 169.254.x.x，立刻断定是 DHCP Discover 未获响应；跨 VLAN/跨路由器集中部署 DHCP 时必须在三层网关配置 ip helper-address / dhcp relay。",
    });
  }, [relayValid, pcAssignedIp, dhcpServerIp, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "PC1", label: "PC1 客户端", subLabel: pcAssignedIp.split(" ")[0], kind: "pc", x: 110, y: 115 },
        { id: "R1", label: "R1 网关", subLabel: relayValid ? "Relay ON" : "广播阻断", kind: "router", x: 335, y: 115 },
        { id: "DHCP_SRV", label: "DHCP 服务器", subLabel: dhcpServerIp, kind: "server", x: 555, y: 115 },
      ]}
      links={[
        { id: "PC_R1", from: "PC1", to: "R1", toPort: "192.168.20.1", label: "广播域", status: "up" },
        { id: "R1_DHCP", from: "R1", to: "DHCP_SRV", label: "三层骨干单播", status: relayValid ? "up" : "down" },
      ]}
      devices={[
        {
          id: "R1",
          name: "R1",
          osType: "net_os",
          promptContext: "g0/0",
          logs: r1Logs,
          syntaxManual: {
            vrp: [`dhcp select relay`, `dhcp relay server-ip ${dhcpServerIp}`, `display dhcp relay`],
            ios: [`ip helper-address ${dhcpServerIp}`, `show ip interface g0/0`],
          },
        },
        {
          id: "PC1",
          name: "PC1",
          osType: "pc",
          logs: pcLogs,
          syntaxManual: { vrp: [], ios: [], pc: ["ipconfig /renew", "ipconfig"] },
        },
      ]}
      probeActions={[{ key: "dora_renew", label: "PC1 发起 DHCP DORA 寻租" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setRelayOn(false);
        setRelayTargetIp(null);
        setPcAssignedIp("169.254.88.4 (APIPA 断网)");
      }}
    />
  );
}

/* ========================================================================= */
/*  ch06_04: 全链路 DNS NXDOMAIN 与网关 HTTP 502 双重故障抓包排障仿真             */
/* ========================================================================= */
export function LabCh0604({ tier, onEvaluate }: LabRuntimeProps) {
  const internalDns = "10.0.0.53";
  const realBackendPort = 8080;

  const [pcDns, setPcDns] = useState("8.8.8.8"); // Fault 1: Public DNS doesn't know portal.corp.internal
  const [proxyPort, setProxyPort] = useState(8081); // Fault 2: Reverse proxy points to dead port 8081 instead of 8080
  const [http200Verified, setHttp200Verified] = useState(false);

  const [pcLogs, setPcLogs] = useState<string[]>([
    `PC1> 员工报障：无法打开内网门户 http://portal.corp.internal/status 。`,
    `PC1> 当前本机 DNS=${"8.8.8.8"}（内网权威 DNS 为 ${internalDns}）。请结合 curl / nslookup 与 Wireshark 抓包逐层修复故障！`,
  ]);
  const [gwLogs, setGwLogs] = useState<string[]>([
    `[Gateway-Nginx] 反向代理监听 172.16.8.20:80，当前 upstream 转发至 172.16.8.99:8081（真实业务容器监听在 ${realBackendPort} 端口）。`,
  ]);

  const dnsFixed = pcDns === internalDns;
  const proxyFixed = proxyPort === realBackendPort;

  const handleExecCommand = (devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    if (devId === "PC1") {
      if (lower.startsWith("dns ") || lower.includes(internalDns)) {
        setPcDns(internalDns);
        setPcLogs((p) => [...p.slice(-10), `PC1> 本机首选 DNS 已切换为内网 DNS ${internalDns}。`]);
        return;
      }
      if (lower.startsWith("curl") || lower.startsWith("nslookup")) {
        return { triggerProbeKey: "curl_portal" };
      }
      setPcLogs((p) => [...p.slice(-10), `PC1> 支持命令: dns ${internalDns} | nslookup portal.corp.internal | curl -i http://portal.corp.internal/status`]);
      return;
    }

    const logs = [`${dialect === "vrp" ? "[Gateway]" : "Gateway(config)#"} ${cmd}`];
    if (lower.includes("8080")) {
      setProxyPort(8080);
      logs.push("Info: 反向代理 upstream 后端端口已修正为 172.16.8.99:8080。");
    } else if (lower.includes("display") || lower.includes("show")) {
      logs.push(`Upstream backend: 172.16.8.99:${proxyPort} (Healthy port is 8080)`);
    } else {
      logs.push("% 修复命令: upstream-server 172.16.8.99 port 8080");
    }
    setGwLogs((p) => [...p.slice(-12), ...logs]);
  };

  const runProbe = (): SimPacketHop[] => {
    const hops: SimPacketHop[] = [];
    if (!dnsFixed) {
      setHttp200Verified(false);
      setPcLogs((p) => [...p.slice(-10), "PC1> curl: (6) Could not resolve host: portal.corp.internal (DNS 返回 NXDOMAIN!)"]);
      hops.push({
        hopIndex: 0,
        timeSec: "0.004",
        linkId: "PC_DNS",
        fromNode: "DNS",
        toNode: "PC1",
        proto: "DNS",
        srcAddr: pcDns,
        dstAddr: "10.0.2.15",
        srcMac: "DNS-MAC",
        dstMac: "PC1-MAC",
        dropped: true,
        len: 92,
        info: "Standard query response No such name A portal.corp.internal (NXDOMAIN, rcode=3)",
        decisionNote: `公网 DNS (${pcDns}) 无法解析企业私有内网域名，需将 PC1 DNS 改为内网 ${internalDns}`,
        filterTags: ["dns", "nxdomain"],
        detailTree: [
          "Domain Name System (response)",
          "Reply code: No such name (3) [NXDOMAIN]",
        ],
        hexDump: "0000  1a 2b 81 83 00 01 00 00",
      });
      return hops;
    }

    hops.push({
      hopIndex: 0,
      timeSec: "0.002",
      linkId: "PC_DNS",
      fromNode: "DNS",
      toNode: "PC1",
      proto: "DNS",
      srcAddr: internalDns,
      dstAddr: "10.0.2.15",
      srcMac: "DNS-MAC",
      dstMac: "PC1-MAC",
      len: 90,
      info: "Standard query response A portal.corp.internal -> 172.16.8.20",
      decisionNote: "内网 DNS 成功将域名解析为网关 IP 172.16.8.20",
      filterTags: ["dns"],
      detailTree: ["DNS Answer: portal.corp.internal -> A 172.16.8.20"],
      hexDump: "0000  1a 2b 81 80 00 01 ac 10 08 14",
    });

    if (!proxyFixed) {
      setHttp200Verified(false);
      setPcLogs((p) => [...p.slice(-10), "PC1> HTTP/1.1 502 Bad Gateway (域名已通，但网关连接上游 8081 被拒 RST！)"]);
      hops.push(
        {
          hopIndex: 1,
          timeSec: "0.008",
          linkId: "GW_APP",
          fromNode: "AppSrv",
          toNode: "Gateway",
          proto: "TCP",
          srcAddr: `172.16.8.99:${proxyPort}`,
          dstAddr: "172.16.8.20:49100",
          srcMac: "APP-MAC",
          dstMac: "GW-MAC",
          dropped: true,
          len: 54,
          info: `[RST, ACK] Connection Refused on port ${proxyPort} (业务真实监听在 8080)`,
          decisionNote: "网关向后端错误的 8081 端口发 SYN 被内核回发 TCP RST 拒绝",
          filterTags: ["tcp", "rst"],
          detailTree: [`TCP Flags: 0x014 (RST, ACK) from 172.16.8.99:${proxyPort}`],
          hexDump: "0000  gw 01 ap p1 08 00 45 00 50 14",
        },
        {
          hopIndex: 2,
          timeSec: "0.010",
          linkId: "PC_GW",
          fromNode: "Gateway",
          toNode: "PC1",
          proto: "HTTP",
          srcAddr: "172.16.8.20",
          dstAddr: "10.0.2.15",
          srcMac: "GW-MAC",
          dstMac: "PC1-MAC",
          dropped: true,
          len: 210,
          info: "HTTP/1.1 502 Bad Gateway (X-Upstream-Error: connection-refused)",
          decisionNote: "网关将上游连接失败转换为 HTTP 502 返回给客户端，请进入 Gateway 修正 upstream 端口！",
          filterTags: ["http", "http.response.code >= 400"],
          detailTree: ["Hypertext Transfer Protocol: Status Code 502 Bad Gateway"],
          hexDump: "0000  48 54 54 50 2f 31 2e 31 20 35 30 32",
        },
      );
      return hops;
    }

    setHttp200Verified(true);
    setPcLogs((p) => [...p.slice(-10), 'PC1> HTTP/1.1 200 OK {"service":"exam-core","healthy":true} (全链路恢复正常！)']);
    hops.push({
      hopIndex: 1,
      timeSec: "0.011",
      linkId: "PC_GW",
      fromNode: "Gateway",
      toNode: "PC1",
      proto: "HTTP",
      srcAddr: "172.16.8.20",
      dstAddr: "10.0.2.15",
      srcMac: "GW-MAC",
      dstMac: "PC1-MAC",
      len: 240,
      info: "HTTP/1.1 200 OK (application/json) — 门户业务完全恢复",
      decisionNote: "DNS 解析与反向代理上游 8080 全部打通，返回 200 OK！",
      filterTags: ["http"],
      detailTree: ["Hypertext Transfer Protocol: HTTP/1.1 200 OK"],
      hexDump: "0000  48 54 54 50 2f 31 2e 31 20 32 30 30 20 4f 4b",
    });
    return hops;
  };

  useEffect(() => {
    const checks = [
      { label: `修复 PC1 内网 DNS 指向 (${internalDns}) 消除 NXDOMAIN`, done: dnsFixed },
      { label: "修复 Gateway 反向代理上游端口 (8080) 消除 502", done: proxyFixed },
      { label: "执行 curl 探测获得 HTTP 200 OK 抓包凭证", done: http200Verified },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = dnsFixed && proxyFixed && http200Verified;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : doneCount >= 2 ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 3) * 100),
      statusText: passed
        ? "全链路双故障（DNS NXDOMAIN + Nginx 502）均已修复并获 HTTP 200 OK"
        : `已完成 ${doneCount}/3 项排障步骤`,
      metrics: { pcDns, proxyPort, http200Verified, tier },
      checks,
      stateDiffs: [
        { label: "域名解析层 (DNS)", before: "8.8.8.8 → NXDOMAIN", after: `${pcDns} → ${dnsFixed ? "172.16.8.20" : "NXDOMAIN"}`, ok: dnsFixed },
        { label: "应用网关层 (HTTP)", before: "Upstream :8081 → 502 Bad Gateway", after: `Upstream :${proxyPort} → ${http200Verified ? "200 OK" : "待验证"}`, ok: proxyFixed && http200Verified },
      ],
      debriefSummary:
        "复杂 Web 故障排障必须自底向上剥离：连 IP 都解不出先修 DNS（NXDOMAIN），TCP 能连上网关却报 502 则顺藤摸瓜查网关背后的 upstream 服务端口。",
    });
  }, [dnsFixed, proxyFixed, http200Verified, pcDns, proxyPort, internalDns, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "PC1", label: "PC1", subLabel: `DNS:${pcDns}`, kind: "pc", x: 95, y: 120 },
        { id: "DNS", label: "内网 DNS", subLabel: internalDns, kind: "dns", x: 260, y: 45 },
        { id: "Gateway", label: "Gateway", subLabel: `-> :${proxyPort}`, kind: "router", x: 370, y: 145 },
        { id: "AppSrv", label: "AppBackend", subLabel: ":8080 监听中", kind: "server", x: 565, y: 145 },
      ]}
      links={[
        { id: "PC_DNS", from: "PC1", to: "DNS", label: "UDP 53", status: dnsFixed ? "up" : "down" },
        { id: "PC_GW", from: "PC1", to: "Gateway", label: "HTTP 80", status: "up" },
        { id: "GW_APP", from: "Gateway", to: "AppSrv", label: `TCP :${proxyPort}`, status: proxyFixed ? "up" : "down" },
      ]}
      devices={[
        {
          id: "PC1",
          name: "PC1",
          osType: "pc",
          logs: pcLogs,
          syntaxManual: {
            vrp: [],
            ios: [],
            pc: [`dns ${internalDns}   (切换内网 DNS)`, `curl -i http://portal.corp.internal/status`],
          },
        },
        {
          id: "Gateway",
          name: "Gateway",
          osType: "net_os",
          logs: gwLogs,
          syntaxManual: {
            vrp: ["display current-configuration", "upstream-server 172.16.8.99 port 8080"],
            ios: ["show running-config", "upstream-server 172.16.8.99 port 8080"],
          },
        },
      ]}
      probeActions={[{ key: "curl_portal", label: "PC1 执行 curl 访问门户" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setPcDns("8.8.8.8");
        setProxyPort(8081);
        setHttp200Verified(false);
      }}
    />
  );
}

/* ========================================================================= */
/*  ch07_03: 边界防火墙五元组 ACL 首次命中排序与 SYN Cookie 抗洪泛仿真             */
/* ========================================================================= */
export function LabCh0703({ tier, onEvaluate }: LabRuntimeProps) {
  // Initial broken rule order: rule 5 permit ip any any is at the top, shadowing deny rules!
  const [denyAttackerTop, setDenyAttackerTop] = useState(false);
  const [restrictSshAdminOnly, setRestrictSshAdminOnly] = useState(tier !== "advanced");
  const [permitWebExplicit, setPermitWebExplicit] = useState(true);
  const [synCookieOn, setSynCookieOn] = useState(false);
  const [trafficVerified, setTrafficVerified] = useState(false);

  const [fwLogs, setFwLogs] = useState<string[]>([
    "[FW1] 告警：僵尸网络 203.0.113.0/24 正在发起 80 kpps SYN Flood！且当前 ACL 第一条为宽泛 permit ip any any，导致后续黑名单全部失效！",
    `[FW1] 请通过 CLI 将精确拦截规则置顶、开启 syn-cookie${tier === "advanced" ? "、并限制 22 端口 SSH 仅允许运维机 10.0.0.5 访问（拦截外网扫 SSH）" : ""}，然后发起混合流量验证。`,
  ]);

  const handleExecCommand = (_devId: string, rawCmd: string, dialect: CliDialect) => {
    const cmd = rawCmd.trim();
    const lower = cmd.toLowerCase();
    const logs = [`${dialect === "vrp" ? "[FW1-acl-3000]" : "FW1(config-ext-nacl)#"} ${cmd}`];

    if (lower.includes("deny") && lower.includes("203.0.113.0")) {
      setDenyAttackerTop(true);
      logs.push("Info: 高优先级黑名单规则已置顶 -> rule 5 deny ip source 203.0.113.0 0.0.0.255。");
    } else if (lower.includes("ssh") || lower.includes("22")) {
      setRestrictSshAdminOnly(true);
      logs.push("Info: SSH 最小权限规则已生效 -> 仅放行 10.0.0.5 访问 TCP 22，拒绝其余外部主机连接 22 端口。");
    } else if (lower.includes("syn-cookie") || lower.includes("tcp intercept")) {
      setSynCookieOn(true);
      logs.push("Info: 防火墙无状态 SYN Cookie 源认证已开启（半连接队列零内存占用）。");
    } else if (lower.includes("permit") && (lower.includes("443") || lower.includes("any"))) {
      setPermitWebExplicit(true);
      logs.push("Info: 正常公众 HTTPS (TCP 443) 业务放行规则已确认位于黑名单之后。");
    } else if (lower.includes("display") || lower.includes("show")) {
      logs.push(
        `ACL Order: ${denyAttackerTop ? "10:deny 203.0.113.0/24 -> " : "5:permit any (遮蔽漏洞!) -> "}${restrictSshAdminOnly ? "20:lock SSH 22 -> " : ""}30:permit tcp 443 | SYN-Cookie: ${synCookieOn ? "ON" : "OFF"}`,
      );
    } else {
      logs.push("% 支持命令: rule 5 deny ip 203.0.113.0/24 | rule 15 deny tcp any eq 22 | firewall syn-cookie enable | display acl all");
    }
    setFwLogs((p) => [...p.slice(-12), ...logs]);
  };

  const runProbe = (): SimPacketHop[] => {
    const allClean = denyAttackerTop && synCookieOn && permitWebExplicit && restrictSshAdminOnly;
    setTrafficVerified(allClean);
    return [
      {
        hopIndex: 0,
        timeSec: "0.001",
        linkId: "ATK_FW",
        fromNode: "Attacker",
        toNode: "FW1",
        proto: "TCP",
        srcAddr: "203.0.113.66:19999",
        dstAddr: "172.16.10.80:443",
        srcMac: "BOT-99",
        dstMac: "FW-OUT",
        dropped: denyAttackerTop,
        len: 60,
        info: denyAttackerTop
          ? "[ACL Rule #5 HIT: DENY] 恶意网段 203.0.113.66 SYN 洪泛被首条规则直接丢弃"
          : "危险：恶意流量命中顶部的 permit any 穿透防火墙打满服务器 Backlog！",
        decisionNote: denyAttackerTop
          ? "首次命中置顶黑名单规则立即丢弃，并由 SYN Cookie 兜底伪造源 IP 攻击"
          : "ACL 顺序错误：宽泛 permit 位于 deny 之前，导致黑名单成摆设！",
        filterTags: ["tcp", "acl.drop"],
        detailTree: [
          `Source IP: 203.0.113.66 -> Firewall Action: ${denyAttackerTop ? "DROP (Rule 5)" : "PERMITTED BY MISTAKE"}`,
          `SYN Cookie Guard: ${synCookieOn ? "Enabled (Backlog 3%)" : "Disabled (Backlog 99% Overflow!)"}`,
        ],
        hexDump: "0000  fw 00 bo t9 08 00 45 00 cb 00 71 42",
      },
      {
        hopIndex: 1,
        timeSec: "0.003",
        linkId: "FW_SRV",
        fromNode: "UserPC",
        toNode: "WebSrv",
        proto: "TCP",
        srcAddr: "114.114.8.8:51200",
        dstAddr: "172.16.10.80:443",
        srcMac: "FW-IN",
        dstMac: "SRV-80",
        dropped: !synCookieOn || !denyAttackerTop,
        len: 74,
        info:
          synCookieOn && denyAttackerTop
            ? "[ACL PERMIT] 正常用户 HTTPS 443 握手畅通无阻 (100% 放行)"
            : "正常用户连接超时：后端半连接队列已被 SYN Flood 塞满！",
        decisionNote:
          synCookieOn && denyAttackerTop
            ? "攻击流已被前置清洗，正常客户请求命中后续 permit tcp 443 顺利建连"
            : "需同时置顶 ACL 拒绝规则并开启 SYN Cookie 才能保住正常业务",
        filterTags: ["tcp"],
        detailTree: ["Normal User HTTPS :443 -> Permitted"],
        hexDump: "0000  sr v8 fw 01 08 00 45 00 01 bb",
      },
    ];
  };

  useEffect(() => {
    const checks = [
      { label: "将精确拒绝恶意网段 203.0.113.0/24 规则置顶", done: denyAttackerTop },
      { label: "启用防火墙 SYN Cookie 无状态抗洪泛保护", done: synCookieOn },
      ...(tier === "advanced" ? [{ label: "收紧高危端口 TCP 22 (SSH) 外部访问权限", done: restrictSshAdminOnly }] : []),
      { label: "运行攻防混合流量压测验证 100% 拦截且零误伤", done: trafficVerified },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = denyAttackerTop && synCookieOn && restrictSshAdminOnly && trafficVerified;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : denyAttackerTop && synCookieOn ? 2 : doneCount >= 1 ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / checks.length) * 100),
      statusText: passed
        ? "五元组 ACL 顺序编排与 SYN Cookie 防护生效：100% 阻断洪泛且正常 HTTPS 零丢包"
        : `已完成 ${doneCount}/${checks.length} 项安全加固指标`,
      metrics: { denyAttackerTop, synCookieOn, restrictSshAdminOnly, trafficVerified },
      checks,
      stateDiffs: [
        { label: "ACL 首条命中顺序", before: "permit any 置顶 (黑名单失效)", after: denyAttackerTop ? "精确 deny 置顶优先匹配" : "未调整", ok: denyAttackerTop },
        { label: "TCP 半连接队列占用", before: "99% 溢出瘫痪", after: synCookieOn ? "3% 健康水位 (SYN Cookie)" : "99% 溢出", ok: synCookieOn },
      ],
      debriefSummary:
        "防火墙 ACL 按序号自上而下“首次命中即停止往下查”，必须遵循“先精细特例、后宽泛通配”的铁律，并留意末尾隐式 deny any。",
    });
  }, [denyAttackerTop, synCookieOn, restrictSshAdminOnly, trafficVerified, tier, onEvaluate]);

  return (
    <NetSimWorkbench
      nodes={[
        { id: "Attacker", label: "僵尸网络", subLabel: "203.0.113.0/24", kind: "pc", status: "down", x: 95, y: 60 },
        { id: "UserPC", label: "正常客户", subLabel: "HTTPS :443", kind: "pc", x: 95, y: 175 },
        { id: "FW1", label: "FW1 防火墙", subLabel: synCookieOn ? "SYN-Cookie ON" : "Backlog 告警", kind: "firewall", x: 335, y: 115 },
        { id: "WebSrv", label: "DMZ 服务器", subLabel: "443 / SSH 22", kind: "server", x: 560, y: 115 },
      ]}
      links={[
        { id: "ATK_FW", from: "Attacker", to: "FW1", label: "80kpps SYN", status: denyAttackerTop ? "down" : "warn" },
        { id: "USR_FW", from: "UserPC", to: "FW1", label: "正常业务", status: "up" },
        { id: "FW_SRV", from: "FW1", to: "WebSrv", label: "DMZ 内网", status: trafficVerified ? "up" : "warn" },
      ]}
      devices={[
        {
          id: "FW1",
          name: "FW1",
          osType: "net_os",
          promptContext: "acl-3000",
          logs: fwLogs,
          syntaxManual: {
            vrp: [
              "rule 5 deny ip source 203.0.113.0 0.0.0.255",
              ...(tier === "advanced" ? ["rule 15 deny tcp any destination-port eq 22"] : []),
              "firewall syn-cookie enable",
              "display acl all",
            ],
            ios: [
              "10 deny ip 203.0.113.0 0.0.0.255 any",
              ...(tier === "advanced" ? ["15 deny tcp any any eq 22"] : []),
              "ip tcp synwait-time / syn-cookie enable",
              "show access-lists",
            ],
          },
        },
      ]}
      probeActions={[{ key: "attack_sim", label: "注入攻防混合流量验证" }]}
      onExecCommand={handleExecCommand}
      onRunProbe={runProbe}
      onResetLab={() => {
        setDenyAttackerTop(false);
        setSynCookieOn(false);
        setRestrictSshAdminOnly(tier !== "advanced");
        setTrafficVerified(false);
      }}
    />
  );
}
