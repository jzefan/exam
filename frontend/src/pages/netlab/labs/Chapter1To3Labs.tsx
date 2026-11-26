import { useEffect, useMemo, useState } from "react";
import { LabSlider, LabToggleGroup, MetricTile, SvgLineChart } from "../components/LabPrimitives";
import type { LabRuntimeProps } from "../types";

/* ------------------------------------------------------------------ */
/*  ch01_01 电路交换与分组交换最优分片权衡                                */
/* ------------------------------------------------------------------ */
export function LabCh0101({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const fixedMsgKb = tier === "foundation" ? 120 : 160 + (seed % 4) * 60;
  const fixedHops = tier === "foundation" ? 3 : 4 + (seed % 3);
  const fixedSetupMs = tier === "advanced" ? 8 : 18;

  const [pktBytes, setPktBytes] = useState(128);
  const [headerBytes, setHeaderBytes] = useState(64);
  const rateMbps = 10;

  const calc = useMemo(() => {
    const mBits = fixedMsgKb * 8 * 1000;
    const payloadBytes = Math.max(16, pktBytes - headerBytes);
    const numPkts = Math.ceil((fixedMsgKb * 1000) / payloadBytes);
    const pktTotalBits = (payloadBytes + headerBytes) * 8;
    const rateBps = rateMbps * 1e6;
    const tCirMs = fixedSetupMs + (mBits / rateBps) * 1000 + fixedHops * 1.5;
    const tPktMs =
      ((numPkts * pktTotalBits) / rateBps + ((fixedHops - 1) * pktTotalBits) / rateBps) * 1000 +
      fixedHops * 1.5;
    const overheadPct = (headerBytes / pktBytes) * 100;
    const baselineMs = ((Math.ceil((fixedMsgKb * 1000) / 64) * 128 * 8) / rateBps) * 1000;
    return { numPkts, tCirMs, tPktMs, overheadPct, baselineMs };
  }, [fixedMsgKb, fixedHops, fixedSetupMs, pktBytes, headerBytes]);

  useEffect(() => {
    const faster = calc.tPktMs < calc.tCirMs;
    const maxOverhead = tier === "advanced" ? 6 : 10;
    const lowOverhead = calc.overheadPct <= maxOverhead;
    const pipelineSweetSpot = pktBytes >= 400 && pktBytes <= 1200;
    const checks = [
      { label: `分组交换端到端耗时低于电路交换 (${calc.tCirMs.toFixed(1)} ms)`, done: faster },
      { label: `协议首部开销占比 ≤ ${maxOverhead}%`, done: lowOverhead, detail: `${calc.overheadPct.toFixed(1)}%` },
      ...(tier !== "foundation" ? [{ label: "兼顾流水线并行度（避免单包过大退化为报文交换）", done: pipelineSweetSpot }] : []),
    ];
    const passed = faster && lowOverhead && (tier === "foundation" || pipelineSweetSpot);
    const stars: 0 | 1 | 2 | 3 = passed && pipelineSweetSpot ? 3 : faster && lowOverhead ? 2 : faster ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 85 : stars === 1 ? 65 : 30,
      statusText: passed
        ? `最优流水线达成：切分 ${calc.numPkts} 片，分组总耗时 ${calc.tPktMs.toFixed(1)} ms < 电路 ${calc.tCirMs.toFixed(1)} ms，首部仅占 ${calc.overheadPct.toFixed(1)}%`
        : `待调优：当前分组耗时 ${calc.tPktMs.toFixed(1)} ms，首部开销 ${calc.overheadPct.toFixed(1)}%（需同时满足低开销与高并行度）`,
      metrics: { pktBytes, headerBytes, tPktMs: Number(calc.tPktMs.toFixed(1)), overheadPct: Number(calc.overheadPct.toFixed(1)) },
      checks,
      stateDiffs: [
        { label: "首部开销占比 h/P", before: "50.0% (P=128B, h=64B)", after: `${calc.overheadPct.toFixed(1)}%`, ok: lowOverhead },
        { label: "端到端传输总时延", before: `${calc.baselineMs.toFixed(1)} ms (碎片膨胀)`, after: `${calc.tPktMs.toFixed(1)} ms`, ok: faster },
      ],
      debriefSummary:
        "分组长度过小会导致重复首部吞噬有效带宽，分组过大则会损失多跳路由器并行转发的流水线红利，工程上需取两者的极小值平衡点。",
    });
  }, [calc, pktBytes, headerBytes, tier, onEvaluate]);

  const maxBar = Math.max(calc.tCirMs, calc.tPktMs, 1);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-zinc-200">
          工单链路基线：报文 M={fixedMsgKb} KB · 跳数 k={fixedHops} 跳 · 建连 {fixedSetupMs} ms
        </div>
        <LabSlider label="单分组总长度 P" value={pktBytes} min={128} max={1500} step={32} unit="B" onChange={setPktBytes} />
        <LabSlider label="封装首部长度 h" value={headerBytes} min={20} max={80} step={4} unit="B" onChange={setHeaderBytes} />
      </div>
      <div className="space-y-4 lg:col-span-7">
        <div className="grid grid-cols-3 gap-3">
          <MetricTile label="电路交换总耗时" value={`${calc.tCirMs.toFixed(1)} ms`} sub={`含呼叫建立 ${fixedSetupMs} ms`} />
          <MetricTile
            label="分组交换总耗时"
            value={`${calc.tPktMs.toFixed(1)} ms`}
            sub={`共 ${calc.numPkts} 个分组`}
            tone={calc.tPktMs < calc.tCirMs ? "emerald" : "rose"}
          />
          <MetricTile label="首部开销占比" value={`${calc.overheadPct.toFixed(1)}%`} tone={calc.overheadPct <= 10 ? "amber" : "rose"} />
        </div>
        <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 text-sm">
          <div className="font-medium text-zinc-200">存储转发流水线 vs 电路独占时间轴</div>
          <div className="flex min-h-7 overflow-hidden rounded bg-zinc-900 text-xs">
            <div className="flex items-center justify-center bg-zinc-600/80 px-1 text-zinc-100" style={{ width: `${(fixedSetupMs / maxBar) * 100}%` }}>建连</div>
            <div className="flex items-center justify-center bg-sky-500/75 px-1 font-medium text-zinc-950" style={{ width: `${((calc.tCirMs - fixedSetupMs) / maxBar) * 100}%` }}>电路直传</div>
          </div>
          <div className="flex min-h-7 overflow-hidden rounded bg-zinc-900 text-xs">
            <div className="flex items-center justify-center bg-amber-400/90 px-1 font-medium text-zinc-950" style={{ width: `${(calc.tPktMs / maxBar) * 100}%` }}>
              {calc.numPkts} 片多跳并行流水线 ({calc.tPktMs.toFixed(1)} ms)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch01_02 四大时延瓶颈诊断与带宽时延积 BDP 核算                        */
/* ------------------------------------------------------------------ */
export function LabCh0102({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const fixedDistKm = 1000 + (seed % 3) * 1000; // 1000, 2000, or 3000 km -> d_prop = 5, 10, or 15 ms
  const [rateMbps, setRateMbps] = useState(20);
  const [pktBits, setPktBits] = useState(8000);
  const [arrivalRate, setArrivalRate] = useState(2400); // Initial a = 0.96 -> severe queuing congestion!
  const [bdpInputMb, setBdpInputMb] = useState("");

  const calc = useMemo(() => {
    const rBps = rateMbps * 1e6;
    const dTransMs = (pktBits / rBps) * 1000;
    const dPropMs = ((fixedDistKm * 1000) / 2e8) * 1000;
    const intensity = Math.min(0.99, (pktBits * arrivalRate) / rBps);
    const dQueueMs = intensity >= 0.95 ? 92 : (intensity / (1 - intensity)) * dTransMs * 1.4;
    const dProcMs = 0.25;
    const totalMs = dTransMs + dPropMs + dQueueMs + dProcMs;
    const bdpMb = (rBps * (dPropMs / 1000)) / 1e6;
    return { dTransMs, dPropMs, dQueueMs, dProcMs, totalMs, intensity, bdpMb };
  }, [rateMbps, fixedDistKm, pktBits, arrivalRate]);

  useEffect(() => {
    const queueHealthy = calc.intensity <= (tier === "advanced" ? 0.65 : 0.78);
    const highThroughput = arrivalRate >= 2000;
    const bdpParsed = Number(bdpInputMb.trim());
    const bdpVerified = bdpInputMb.trim() !== "" && Math.abs(bdpParsed - calc.bdpMb) <= 0.15;

    const checks = [
      { label: "消除输出队列拥塞（流量强度 a 降至安全水位）", done: queueHealthy, detail: `a=${calc.intensity.toFixed(2)}` },
      { label: "维持业务到达速率 λ ≥ 2000 pkt/s 不限流误杀", done: highThroughput },
      { label: "准确计算并填入当前链路带宽时延积 BDP (Mb)", done: bdpVerified },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = queueHealthy && highThroughput && bdpVerified;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : queueHealthy && highThroughput ? 2 : queueHealthy ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 3) * 100),
      statusText: passed
        ? `拥塞已消除 (a=${calc.intensity.toFixed(2)})，总时延压降至 ${calc.totalMs.toFixed(2)} ms，BDP=${calc.bdpMb.toFixed(2)} Mb 核算准确`
        : `已完成 ${doneCount}/3 项（需扩容带宽消除排队尖峰，并手工核算填入当前 BDP 数值）`,
      metrics: { rateMbps, fixedDistKm, intensity: Number(calc.intensity.toFixed(2)), bdpMb: calc.bdpMb },
      checks,
      stateDiffs: [
        { label: "路由器排队时延", before: "92.00 ms (a=0.96 队列饱和)", after: `${calc.dQueueMs.toFixed(2)} ms (a=${calc.intensity.toFixed(2)})`, ok: queueHealthy },
        { label: "物理光速传播时延", before: `${calc.dPropMs.toFixed(2)} ms`, after: `${calc.dPropMs.toFixed(2)} ms (与带宽无关)`, ok: true },
        { label: "管道容量 BDP 核算", before: "待计算", after: bdpInputMb ? `${bdpInputMb} Mb` : "未填写", ok: bdpVerified },
      ],
      debriefSummary:
        "扩容带宽 R 让发送时延与排队拥塞迅速归零，但传播时延由光纤长度固定锁死；带宽越高，链路管道在途容量 BDP 反而越大。",
    });
  }, [calc, arrivalRate, bdpInputMb, tier, rateMbps, fixedDistKm, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-zinc-200">
          跨城专线光纤长度 d = {fixedDistKm} km（波速 2×10⁸ m/s）
        </div>
        <LabSlider label="链路带宽 R" value={rateMbps} min={20} max={200} step={20} unit="Mbps" onChange={setRateMbps} />
        <LabSlider label="分组长度 L" value={pktBits} min={2000} max={10000} step={1000} unit="bit" onChange={setPktBits} />
        <LabSlider label="业务到达率 λ" value={arrivalRate} min={1000} max={4000} step={200} unit="pkt/s" onChange={setArrivalRate} />
        <label className="block space-y-1 text-xs">
          <span className="text-zinc-400">核算验证：当前链路的带宽时延积 BDP 是多少 Mb？（1 Mb = 10⁶ bit）</span>
          <input
            type="text"
            value={bdpInputMb}
            onChange={(e) => setBdpInputMb(e.target.value)}
            placeholder="利用 R × d_prop 计算填入数字"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300"
          />
        </label>
      </div>
      <div className="space-y-4 lg:col-span-7">
        <div className="grid grid-cols-3 gap-3">
          <MetricTile label="发送时延 d_trans" value={`${calc.dTransMs.toFixed(2)} ms`} />
          <MetricTile label="传播时延 d_prop" value={`${calc.dPropMs.toFixed(2)} ms`} tone="amber" />
          <MetricTile label="排队时延 d_queue" value={`${calc.dQueueMs.toFixed(2)} ms`} tone={calc.intensity > 0.78 ? "rose" : "emerald"} />
        </div>
        <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4">
          <div className="flex justify-between text-sm">
            <span className="font-medium text-zinc-200">总时延堆叠（{calc.totalMs.toFixed(2)} ms）</span>
            <span className="font-mono text-zinc-400">流量强度 a = {calc.intensity.toFixed(2)}</span>
          </div>
          <div className="flex min-h-7 w-full overflow-hidden rounded-lg bg-zinc-900 text-xs font-medium text-zinc-950">
            <div className="flex items-center justify-center bg-amber-400" style={{ width: `${(calc.dTransMs / calc.totalMs) * 100}%` }}>发</div>
            <div className="flex items-center justify-center bg-sky-400" style={{ width: `${(calc.dPropMs / calc.totalMs) * 100}%` }}>传播</div>
            <div className="flex items-center justify-center bg-rose-400" style={{ width: `${(calc.dQueueMs / calc.totalMs) * 100}%` }}>排队</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch01_03 五层协议封装与隧道 MTU 零分片规划                            */
/* ------------------------------------------------------------------ */
export function LabCh0103({ tier, seed, onEvaluate }: LabRuntimeProps) {
  // L1 standard Ethernet 1500B; L2 GRE tunnel 1476B; L3 IPsec VPN tunnel 1420B
  const pathMtu = tier === "foundation" ? 1500 : tier === "standard" ? (seed % 2 === 0 ? 1476 : 1460) : 1420;
  const [payload, setPayload] = useState(1480); // Initially causes fragmentation!
  const [proto, setProto] = useState<"TCP" | "UDP">("TCP");

  const calc = useMemo(() => {
    const hTrans = proto === "TCP" ? 20 : 8;
    const hIp = 20;
    const hEth = 18;
    const ipTotal = payload + hTrans + hIp;
    const fragments = Math.ceil((payload + hTrans) / Math.max(64, pathMtu - hIp));
    const totalWire = payload + hTrans + fragments * (hIp + hEth);
    const efficiency = (payload / totalWire) * 100;
    const maxUnfragPayload = pathMtu - hIp - hTrans;
    return { hTrans, hIp, hEth, ipTotal, fragments, efficiency, maxUnfragPayload };
  }, [payload, proto, pathMtu]);

  useEffect(() => {
    const noFrag = calc.fragments === 1;
    const minEff = tier === "advanced" ? 95.5 : 92.0;
    const highEff = calc.efficiency >= minEff;
    const requireTcp = tier !== "advanced" || proto === "TCP";

    const checks = [
      { label: `IP 总长不超过路径 MTU (${pathMtu} B)，保持 1 片零分片`, done: noFrag, detail: `IP总长 ${calc.ipTotal}B` },
      { label: `链路层有效载荷率 η ≥ ${minEff}%`, done: highEff, detail: `${calc.efficiency.toFixed(1)}%` },
      ...(tier === "advanced" ? [{ label: "在可靠 TCP (20B首部) 约束下精确卡住 MSS 上界", done: proto === "TCP" && payload === calc.maxUnfragPayload }] : []),
    ];
    const passed = noFrag && highEff && requireTcp;
    const stars: 0 | 1 | 2 | 3 = passed && payload >= calc.maxUnfragPayload - 16 ? 3 : passed ? 2 : noFrag ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 86 : stars === 1 ? 65 : 30,
      statusText: passed
        ? `零分片高效率达成：IP 总长 ${calc.ipTotal}/${pathMtu} B (1 片)，有效载荷率 ${calc.efficiency.toFixed(2)}%`
        : !noFrag
          ? `超限分片告警：IP 总长 ${calc.ipTotal} B > 隧道 MTU ${pathMtu} B，被拆成 ${calc.fragments} 片！`
          : `虽未分片但载荷偏小（效率 ${calc.efficiency.toFixed(1)}% < ${minEff}%），请继续逼近 MSS 上限`,
      metrics: { pathMtu, payload, proto, fragments: calc.fragments, efficiency: Number(calc.efficiency.toFixed(2)) },
      checks,
      stateDiffs: [
        { label: "IP 层分片数", before: "2 片 (1520B 超出 MTU)", after: `${calc.fragments} 片 (IP=${calc.ipTotal}B)`, ok: noFrag },
        { label: "物理帧有效载荷率 η", before: "92.7% (双倍 IP+MAC 头损耗)", after: `${calc.efficiency.toFixed(2)}%`, ok: highEff },
      ],
      debriefSummary: `路径 MTU=${pathMtu}B 时，扣除 20B IP 头与 ${calc.hTrans}B ${proto} 头后，单包不触发分片的最大应用净荷精确为 ${calc.maxUnfragPayload}B。`,
    });
  }, [calc, pathMtu, payload, proto, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-amber-300">
          当前链路路径 MTU 约束：{pathMtu} B {pathMtu < 1500 ? "(含 VPN/GRE 隧道封装扣减)" : "(标准以太网)"}
        </div>
        <LabToggleGroup
          label="运输层协议"
          value={proto}
          options={[{ value: "TCP", label: "TCP (20B 首部)" }, { value: "UDP", label: "UDP (8B 首部)" }]}
          onChange={setProto}
        />
        <LabSlider label="单次发送应用净荷 D" value={payload} min={500} max={1500} step={4} unit="B" onChange={setPayload} />
      </div>
      <div className="space-y-4 lg:col-span-7">
        <div className="grid grid-cols-3 gap-3">
          <MetricTile label="IP 数据报总长" value={`${calc.ipTotal} B`} sub={`上限 ${pathMtu} B`} tone={calc.fragments === 1 ? "emerald" : "rose"} />
          <MetricTile label="IP 分片数" value={`${calc.fragments} 片`} tone={calc.fragments === 1 ? "emerald" : "rose"} />
          <MetricTile label="有效载荷率 η" value={`${calc.efficiency.toFixed(2)}%`} tone={calc.efficiency >= 95 ? "emerald" : "amber"} />
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 space-y-2">
          <div className="text-sm font-medium text-zinc-200">五层协议帧字节分布透视</div>
          <div className="flex min-h-10 w-full overflow-hidden rounded-lg border border-zinc-800 font-mono text-xs">
            <div className="flex items-center justify-center bg-zinc-700 px-2 py-1 text-zinc-200">MAC 14B</div>
            <div className="flex items-center justify-center bg-sky-500/80 px-2 py-1 font-semibold text-zinc-950">IP 20B</div>
            <div className="flex items-center justify-center bg-indigo-400/85 px-2 py-1 font-semibold text-zinc-950">{proto} {calc.hTrans}B</div>
            <div className="flex flex-1 items-center justify-center bg-amber-400/90 py-1 font-semibold text-zinc-950">Payload {payload}B</div>
            <div className="flex items-center justify-center bg-zinc-700 px-2 py-1 text-zinc-200">FCS 4B</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch02_01 基带编码、长连 0 时钟同步与双绞线极性反转抗干扰                */
/* ------------------------------------------------------------------ */
export function LabCh0201({ tier, onEvaluate }: LabRuntimeProps) {
  const [bits, setBits] = useState("1000001101");
  const [encoding, setEncoding] = useState<"NRZ" | "Manchester" | "DiffManchester">("NRZ");
  const [polarityInverted, setPolarityInverted] = useState<"normal" | "inverted">(
    tier === "advanced" ? "inverted" : "normal",
  );

  useEffect(() => {
    setPolarityInverted(tier === "advanced" ? "inverted" : "normal");
  }, [tier]);

  const analysis = useMemo(() => {
    const clean = bits.replace(/[^01]/g, "").slice(0, 12) || "100001";
    let maxZeroRun = 0;
    let cur = 0;
    for (const b of clean) {
      if (b === "0") {
        cur += 1;
        maxZeroRun = Math.max(maxZeroRun, cur);
      } else {
        cur = 0;
      }
    }
    const clockDrift = encoding === "NRZ" && maxZeroRun >= 4;
    const polarityCorrupted = polarityInverted === "inverted" && encoding !== "DiffManchester";
    const baudMultiplier = encoding === "NRZ" ? 1 : 2;
    return { clean, maxZeroRun, clockDrift, polarityCorrupted, baudMultiplier };
  }, [bits, encoding, polarityInverted]);

  useEffect(() => {
    const synced = !analysis.clockDrift;
    const decodedRight = synced && !analysis.polarityCorrupted;
    const checks = [
      { label: "消除长连 0 引起的接收端锁相环失步", done: synced },
      ...(tier === "advanced" || polarityInverted === "inverted"
        ? [{ label: "抵抗双绞线正负极接反（极性反转）实现无误译码", done: !analysis.polarityCorrupted }]
        : []),
    ];
    const passed = decodedRight && encoding !== "NRZ";
    const stars: 0 | 1 | 2 | 3 = passed && (tier !== "advanced" || encoding === "DiffManchester") ? 3 : decodedRight ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 80 : 25,
      statusText: passed
        ? `${encoding} 同步锁相且译码 100% 准确（波特率 = ${analysis.baudMultiplier}×Rb）`
        : analysis.clockDrift
          ? `NRZ 遇连续 ${analysis.maxZeroRun} 个 0 无跳变导致时钟失步！`
          : `线路发生极性反转：标准曼彻斯特将 0/1 全部颠倒，请切换差分曼彻斯特编码！`,
      metrics: { encoding, polarityInverted, maxZeroRun: analysis.maxZeroRun },
      checks,
      stateDiffs: [
        { label: "时钟同步锁相", before: "NRZ 直流漂移失步", after: synced ? "中心必跳变自同步" : "失步", ok: synced },
        { label: "极性反转译码准确性", before: polarityInverted === "inverted" ? "电平颠倒误码" : "正常", after: analysis.polarityCorrupted ? "0/1 颠倒错误!" : "译码完全正确", ok: !analysis.polarityCorrupted },
      ],
      debriefSummary:
        "曼彻斯特靠每周期中心跳变方向区分 0/1，遇正负极接反会全部译反；差分曼彻斯特靠起始边界“有无跳变”判别，天然免疫极性反转。",
    });
  }, [analysis, encoding, polarityInverted, tier, onEvaluate]);

  const wavePath = useMemo(() => {
    const bitW = 36;
    const highY = polarityInverted === "inverted" ? 74 : 26;
    const lowY = polarityInverted === "inverted" ? 26 : 74;
    let d = "";
    let prevLevel = 1;
    for (let i = 0; i < analysis.clean.length; i++) {
      const bit = analysis.clean[i];
      const x0 = 20 + i * bitW;
      const xMid = x0 + bitW / 2;
      const x1 = x0 + bitW;
      if (encoding === "NRZ") {
        const y = bit === "1" ? highY : lowY;
        d += i === 0 ? `M ${x0} ${y} L ${x1} ${y}` : ` L ${x0} ${y} L ${x1} ${y}`;
      } else if (encoding === "Manchester") {
        const y1 = bit === "1" ? highY : lowY;
        const y2 = bit === "1" ? lowY : highY;
        d += i === 0 ? `M ${x0} ${y1}` : ` L ${x0} ${y1}`;
        d += ` L ${xMid} ${y1} L ${xMid} ${y2} L ${x1} ${y2}`;
      } else {
        if (bit === "0") prevLevel = prevLevel === 1 ? 0 : 1;
        const y1 = prevLevel === 1 ? highY : lowY;
        prevLevel = prevLevel === 1 ? 0 : 1;
        const y2 = prevLevel === 1 ? highY : lowY;
        d += i === 0 ? `M ${x0} ${y1}` : ` L ${x0} ${y1}`;
        d += ` L ${xMid} ${y1} L ${xMid} ${y2} L ${x1} ${y2}`;
      }
    }
    return d;
  }, [analysis.clean, encoding, polarityInverted]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <label className="block space-y-1 text-xs">
          <span className="text-zinc-400">发送端比特序列（含长串连 0）</span>
          <input
            type="text"
            value={bits}
            onChange={(e) => setBits(e.target.value.replace(/[^01]/g, "").slice(0, 12))}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-sm text-amber-300"
          />
        </label>
        <LabToggleGroup
          label="基带线路编码"
          value={encoding}
          options={[
            { value: "NRZ", label: "NRZ 不归零" },
            { value: "Manchester", label: "曼彻斯特" },
            { value: "DiffManchester", label: "差分曼彻斯特" },
          ]}
          onChange={setEncoding}
        />
        <LabToggleGroup
          label="物理双绞线极性状态"
          value={polarityInverted}
          options={[
            { value: "normal", label: "极性正常" },
            { value: "inverted", label: "A/B 线接反 (极性反转)" },
          ]}
          onChange={setPolarityInverted}
        />
      </div>
      <div className="space-y-4 lg:col-span-7">
        <div className="grid grid-cols-3 gap-3">
          <MetricTile label="PLL 时钟同步" value={analysis.clockDrift ? "失步告警" : "锁相稳定"} tone={analysis.clockDrift ? "rose" : "emerald"} />
          <MetricTile label="接收译码结果" value={analysis.polarityCorrupted ? "0/1 颠倒误码" : "准确无误"} tone={analysis.polarityCorrupted ? "rose" : "emerald"} />
          <MetricTile label="波特率代价" value={`${analysis.baudMultiplier}× Rb`} tone="amber" />
        </div>
        <div className="netlab-keep-dark rounded-xl border border-zinc-800/80 bg-[#0b0d13] p-4">
          <div className="mb-2 text-sm font-medium text-zinc-200">数字示波器接收端实时波形</div>
          <svg viewBox="0 0 480 110" className="w-full">
            {analysis.clean.split("").map((b, idx) => (
              <g key={idx}>
                <line x1={20 + idx * 36} y1={14} x2={20 + idx * 36} y2={88} stroke="#27272a" strokeDasharray="2 3" />
                <text x={38 + idx * 36} y={102} textAnchor="middle" className="fill-zinc-400 font-mono text-xs">{b}</text>
              </g>
            ))}
            <path d={wavePath} fill="none" stroke={analysis.clockDrift || analysis.polarityCorrupted ? "#fb7185" : "#fbbf24"} strokeWidth={2.2} />
          </svg>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch02_02 数字调制与自适应 QAM 星座图                                  */
/* ------------------------------------------------------------------ */
export function LabCh0202({ tier, seed, onEvaluate }: LabRuntimeProps) {
  // Fixed noisy radio environment budget unless amplified within power cap!
  const maxPowerSnr = tier === "advanced" ? 19 : 24 + (seed % 4);
  const [order, setOrder] = useState<"4" | "16" | "64">("64");
  const [snrDb, setSnrDb] = useState(11);

  const calc = useMemo(() => {
    const M = Number(order);
    const snrLin = Math.pow(10, snrDb / 10);
    const ber = Math.min(0.45, 0.2 * Math.exp((-1.5 * snrLin) / (M - 1)));
    const bitsPerSymbol = Math.log2(M);
    const berLimit = tier === "advanced" ? 1e-4 : 1e-3;
    return { M, ber, bitsPerSymbol, berLimit };
  }, [order, snrDb, tier]);

  useEffect(() => {
    const berOk = calc.ber < calc.berLimit;
    const highOrder = calc.M >= 16;
    const checks = [
      { label: `误码率 BER < ${calc.berLimit.toExponential(0)}`, done: berOk, detail: calc.ber.toExponential(1) },
      { label: `在发射功率上限 (SNR ≤ ${maxPowerSnr} dB) 内最大化频谱效率 (≥ 4 bit/sym)`, done: berOk && highOrder },
    ];
    const passed = berOk && highOrder;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : berOk ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 78 : 30,
      statusText: passed
        ? `AMC 自适应匹配达标：${calc.M}-QAM (${calc.bitsPerSymbol} bit/symbol) 在 ${snrDb} dB 下 BER=${calc.ber.toExponential(1)}`
        : !berOk
          ? `星座云团越过判决边界，BER=${calc.ber.toExponential(1)} 超标！请降阶调制或提升发射 SNR`
          : `虽误码达标但 QPSK 频谱效率偏低，请尝试在功率预算内升至 16-QAM`,
      metrics: { modulation: `${calc.M}-QAM`, snrDb, ber: calc.ber },
      checks,
      stateDiffs: [
        { label: "解调误码率 BER", before: "1.5e-1 (64-QAM 严重串扰)", after: calc.ber.toExponential(2), ok: berOk },
        { label: "频谱效率", before: "6 bit/s/Hz (不可用)", after: `${calc.bitsPerSymbol} bit/s/Hz`, ok: highOrder },
      ],
      debriefSummary: "发射功率受限时无法强上 64-QAM，适度降阶至 16-QAM 可成倍拉大星座点欧氏间距，兼顾可靠性与速率。",
    });
  }, [calc, snrDb, maxPowerSnr, onEvaluate]);

  const points = useMemo(() => {
    const side = Math.sqrt(calc.M);
    const jitter = Math.max(1.5, 22 / Math.sqrt(Math.pow(10, snrDb / 10)));
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < side; i++) {
      for (let j = 0; j < side; j++) {
        const cx = 35 + (i / (side - 1 || 1)) * 130;
        const cy = 35 + (j / (side - 1 || 1)) * 130;
        pts.push({
          x: cx + Math.sin(i * 7 + j * 13 + snrDb) * jitter,
          y: cy + Math.cos(i * 11 + j * 5 + snrDb) * jitter,
        });
      }
    }
    return pts;
  }, [calc.M, snrDb]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <LabToggleGroup
          label="QAM 调制阶数 M"
          value={order}
          options={[{ value: "4", label: "QPSK (4)" }, { value: "16", label: "16-QAM" }, { value: "64", label: "64-QAM" }]}
          onChange={setOrder}
        />
        <LabSlider label={`信道信噪比 SNR (设备上限 ${maxPowerSnr} dB)`} value={snrDb} min={6} max={maxPowerSnr} step={1} unit="dB" onChange={setSnrDb} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
        <div className="space-y-3">
          <MetricTile label="频谱效率" value={`${calc.bitsPerSymbol} bit/symbol`} tone="amber" />
          <MetricTile label="实测误码率 BER" value={calc.ber.toExponential(2)} sub={`门限 < ${calc.berLimit.toExponential(0)}`} tone={calc.ber < calc.berLimit ? "emerald" : "rose"} />
        </div>
        <div className="netlab-keep-dark flex flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-[#0b0d13] p-3.5">
          <div className="mb-1 text-xs text-zinc-400">I / Q 星座判决平面</div>
          <svg viewBox="0 0 200 200" className="h-44 w-44">
            <line x1={100} y1={10} x2={100} y2={190} stroke="#27272a" />
            <line x1={10} y1={100} x2={190} y2={100} stroke="#27272a" />
            {points.map((p, idx) => (
              <circle key={idx} cx={p.x} cy={p.y} r={calc.M === 64 ? 2.2 : 3.4} fill={calc.ber < calc.berLimit ? "#34d399" : "#fb7185"} opacity={0.9} />
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch02_03 奈氏准则与香农极限双定理联合规划                              */
/* ------------------------------------------------------------------ */
export function LabCh0203({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const targetMbps = tier === "advanced" ? 160 : 100 + (seed % 3) * 20;
  const [bwMhz, setBwMhz] = useState(10);
  const [snrDb, setSnrDb] = useState(12);
  const [levelsM, setLevelsM] = useState<"4" | "8" | "16" | "32">("4");

  const calc = useMemo(() => {
    const M = Number(levelsM);
    const snrLin = Math.pow(10, snrDb / 10);
    const shannonMbps = bwMhz * Math.log2(1 + snrLin);
    const nyquistMbps = 2 * bwMhz * Math.log2(M);
    const achievableMbps = Math.min(shannonMbps, nyquistMbps);
    return { M, shannonMbps, nyquistMbps, achievableMbps };
  }, [bwMhz, snrDb, levelsM]);

  useEffect(() => {
    const shannonOk = calc.shannonMbps >= targetMbps;
    const nyquistOk = calc.nyquistMbps >= targetMbps;
    const economical = calc.achievableMbps <= targetMbps * 1.3;
    const checks = [
      { label: `有噪香农容量 C_Shannon ≥ ${targetMbps} Mbps`, done: shannonOk, detail: `${calc.shannonMbps.toFixed(1)} Mbps` },
      { label: `码元进制奈氏上限 C_Nyquist ≥ ${targetMbps} Mbps`, done: nyquistOk, detail: `${calc.nyquistMbps.toFixed(1)} Mbps` },
      { label: "频谱与功率预算紧凑不浪费（余量 ≤ 30%）", done: shannonOk && nyquistOk && economical },
    ];
    const passed = shannonOk && nyquistOk;
    const stars: 0 | 1 | 2 | 3 = passed && economical ? 3 : passed ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 85 : 30,
      statusText: passed
        ? `双定理联合达标：实际可达上限 min(${calc.nyquistMbps.toFixed(0)}, ${calc.shannonMbps.toFixed(0)}) = ${calc.achievableMbps.toFixed(1)} Mbps ≥ ${targetMbps} Mbps`
        : `未满足目标速率 ${targetMbps} Mbps：当前受限于 ${calc.shannonMbps < calc.nyquistMbps ? "香农噪声极限" : "奈氏码元进制 M 不足"}`,
      metrics: { bwMhz, snrDb, levelsM: calc.M, achievableMbps: Number(calc.achievableMbps.toFixed(1)) },
      checks,
      stateDiffs: [
        { label: "香农极限容量", before: "40.9 Mbps", after: `${calc.shannonMbps.toFixed(1)} Mbps`, ok: shannonOk },
        { label: "奈氏码元容量", before: "40.0 Mbps (M=4)", after: `${calc.nyquistMbps.toFixed(1)} Mbps (M=${calc.M})`, ok: nyquistOk },
      ],
      debriefSummary: "有噪信道的实际最高速率永远受奈氏准则与香农公式双重夹击（取两者较小值），单拉高一边无法突破另一边短板。",
    });
  }, [calc, targetMbps, bwMhz, snrDb, onEvaluate]);

  const curve = useMemo(() => {
    const snrLin = Math.pow(10, snrDb / 10);
    return [10, 20, 30, 40, 50].map((w) => ({ x: w, y: Math.round(w * Math.log2(1 + snrLin)) }));
  }, [snrDb]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-amber-300">业务目标无差错速率：{targetMbps} Mbps</div>
        <LabSlider label="分配频谱带宽 W" value={bwMhz} min={10} max={50} step={5} unit="MHz" onChange={setBwMhz} />
        <LabSlider label="信噪比 SNR" value={snrDb} min={6} max={30} step={2} unit="dB" onChange={setSnrDb} />
        <LabToggleGroup
          label="离散码元调制进制 M"
          value={levelsM}
          options={[{ value: "4", label: "M=4" }, { value: "8", label: "M=8" }, { value: "16", label: "M=16" }, { value: "32", label: "M=32" }]}
          onChange={setLevelsM}
        />
      </div>
      <div className="space-y-4 lg:col-span-7">
        <div className="grid grid-cols-3 gap-3">
          <MetricTile label="香农容量上限" value={`${calc.shannonMbps.toFixed(1)} Mbps`} tone={calc.shannonMbps >= targetMbps ? "emerald" : "rose"} />
          <MetricTile label="奈氏码元上限" value={`${calc.nyquistMbps.toFixed(1)} Mbps`} tone={calc.nyquistMbps >= targetMbps ? "emerald" : "rose"} />
          <MetricTile label="综合可达上限" value={`${calc.achievableMbps.toFixed(1)} Mbps`} tone={calc.achievableMbps >= targetMbps ? "amber" : "rose"} />
        </div>
        <SvgLineChart
          title="香农极限随带宽变化 vs 业务目标红线"
          xLabel="带宽 W (MHz)"
          yLabel="Mbps"
          series={[
            { label: "Shannon C", color: "#fbbf24", points: curve },
            { label: "目标速率", color: "#38bdf8", points: [10, 50].map((x) => ({ x, y: targetMbps })) },
          ]}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch03_01 帧定界与手动零比特填充校验台                                  */
/* ------------------------------------------------------------------ */
export function LabCh0301({ tier, onEvaluate }: LabRuntimeProps) {
  const sourcePayload = tier === "advanced" ? "01111110111110" : "0111111001";
  const expectedStuffed = useMemo(() => {
    let out = "";
    let ones = 0;
    for (const ch of sourcePayload) {
      out += ch;
      if (ch === "1") {
        ones += 1;
        if (ones === 5) {
          out += "0";
          ones = 0;
        }
      } else {
        ones = 0;
      }
    }
    return out;
  }, [sourcePayload]);

  const [studentTx, setStudentTx] = useState(sourcePayload);

  useEffect(() => {
    setStudentTx(sourcePayload);
  }, [sourcePayload]);

  const hasFalseFlag = studentTx.includes("01111110");
  // Simulate receiver de-stuffing!
  const receiverDestuffed = useMemo(() => {
    let out = "";
    let ones = 0;
    for (let i = 0; i < studentTx.length; i++) {
      const b = studentTx[i];
      if (ones === 5) {
        if (b === "0") {
          // Drop stuffed 0
          ones = 0;
          continue;
        }
        if (b === "1" && studentTx[i + 1] === "0") {
          return "ABORTED_BY_FALSE_FLAG";
        }
      }
      out += b;
      ones = b === "1" ? ones + 1 : 0;
    }
    return out;
  }, [studentTx]);

  useEffect(() => {
    const exactMatch = studentTx === expectedStuffed;
    const restoredOk = receiverDestuffed === sourcePayload && !hasFalseFlag;
    const checks = [
      { label: "消除帧内部伪造定界符 01111110", done: !hasFalseFlag },
      { label: "严格按“连续5个1后无条件插0”构造发送序列，使接收端100%无损还原", done: exactMatch && restoredOk },
    ];
    const passed = exactMatch && restoredOk;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : !hasFalseFlag ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: passed ? 100 : !hasFalseFlag ? 55 : 20,
      statusText: passed
        ? `零比特填充完全精确！发送比特流 ${studentTx} 经接收端去填充后 100% 还原原始载荷`
        : hasFalseFlag
          ? "帧内仍存在连续 6 个 1 (01111110)，接收端提前误判帧结束！"
          : `去填充还原结果 (${receiverDestuffed}) 与原始数据 (${sourcePayload}) 不一致，请检查每处连续 5 个 1 后的插 0 位置！`,
      metrics: { sourcePayload, studentTx, exactMatch },
      checks,
      stateDiffs: [
        { label: "发送端线上载荷", before: `${sourcePayload} (含伪边界)`, after: studentTx, ok: exactMatch },
        { label: "接收端去填充还原", before: "提前截断丢数", after: receiverDestuffed, ok: restoredOk },
      ],
      debriefSummary:
        tier === "advanced"
          ? "注意后半段 111110：即便原本第 6 位就是真 0，发送端遇到前 5 个 1 也必须插 0 变成 1111100，否则真 0 会被接收端误删！"
          : "发送端硬件扫描到连续 5 个 1 即刻插 0，把伪定界符 01111110 拆解为 011111010，彻底保障透明传输。",
    });
  }, [studentTx, expectedStuffed, receiverDestuffed, sourcePayload, hasFalseFlag, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-6">
        <div className="text-xs text-zinc-400">
          原始上层数据载荷：<strong className="font-mono text-zinc-100">{sourcePayload}</strong>
        </div>
        <label className="block space-y-1.5 text-xs">
          <span className="text-zinc-300">请亲手编辑下方发送比特流（在连续 5 个 1 后插入填充 0）：</span>
          <input
            type="text"
            value={studentTx}
            onChange={(e) => setStudentTx(e.target.value.replace(/[^01]/g, "").slice(0, 28))}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm tracking-wider text-amber-300"
          />
        </label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setStudentTx(sourcePayload)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200"
          >
            重置回原始载荷
          </button>
        </div>
      </div>
      <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-4 lg:col-span-6">
        <div className="text-xs font-medium text-zinc-200">物理链路成帧与接收端实时硬件去填充译码器</div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
          <span className="rounded bg-sky-500/20 px-2 py-1 text-sky-300">Flag 01111110</span>
          <span className="rounded bg-zinc-900 px-2.5 py-1 text-amber-300 ring-1 ring-zinc-700">{studentTx}</span>
          <span className="rounded bg-sky-500/20 px-2 py-1 text-sky-300">Flag 01111110</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <MetricTile label="接收端去填充结果" value={receiverDestuffed === "ABORTED_BY_FALSE_FLAG" ? "截断报错!" : receiverDestuffed} tone={receiverDestuffed === sourcePayload ? "emerald" : "rose"} />
          <MetricTile label="对比原始载荷" value={receiverDestuffed === sourcePayload ? "100% 吻合" : "比特失真"} tone={receiverDestuffed === sourcePayload ? "emerald" : "rose"} />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch03_02 CRC 模 2 除法生成 FCS 与误码注入检错实验                       */
/* ------------------------------------------------------------------ */
function mod2Rem(dividendBits: string, polyBits: string): string {
  const arr = dividendBits.split("").map(Number);
  const poly = polyBits.split("").map(Number);
  const k = poly.length;
  for (let i = 0; i <= arr.length - k; i++) {
    if (arr[i] === 1) {
      for (let j = 0; j < k; j++) arr[i + j] ^= poly[j];
    }
  }
  return arr.slice(arr.length - (k - 1)).join("");
}

export function LabCh0302({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const dataBits = tier === "foundation" ? "101001" : seed % 2 === 0 ? "11010110" : "10110011";
  const poly = tier === "foundation" ? "1101" : "10011"; // r=3 or r=4
  const r = poly.length - 1;
  const trueFcs = useMemo(() => mod2Rem(dataBits + "0".repeat(r), poly), [dataBits, poly, r]);

  const [fcsInput, setFcsInput] = useState("");
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);

  useEffect(() => {
    setFcsInput(tier === "foundation" ? trueFcs : "");
    setFlippedIndices([]);
  }, [tier, trueFcs]);

  const fcsCorrect = fcsInput.trim() === trueFcs;
  const txFrame = dataBits + (fcsCorrect ? trueFcs : "0".repeat(r));
  const rxFrame = useMemo(() => {
    const arr = txFrame.split("");
    flippedIndices.forEach((idx) => {
      if (idx >= 0 && idx < arr.length) arr[idx] = arr[idx] === "1" ? "0" : "1";
    });
    return arr.join("");
  }, [txFrame, flippedIndices]);

  const syndrome = useMemo(() => mod2Rem(rxFrame, poly), [rxFrame, poly]);
  const errorCaught = flippedIndices.length > 0 && Number(syndrome) !== 0;

  useEffect(() => {
    const checks = [
      { label: `计算并填入正确的 ${r} 位 FCS 帧检验序列`, done: fcsCorrect },
      { label: "点击传输帧比特注入信道干扰，验证接收端非零余数检错", done: errorCaught, detail: `余数 R=${syndrome}` },
    ];
    const passed = fcsCorrect && errorCaught;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : fcsCorrect ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: passed ? 100 : fcsCorrect ? 70 : 25,
      statusText: passed
        ? `FCS=${trueFcs} 核算正确，且注入 ${flippedIndices.length} 比特翻转后接收端检出非零余数 R=${syndrome} 丢弃坏帧`
        : !fcsCorrect
          ? `请先对数据 ${dataBits} 补 ${r} 个 0 除以 G(x)=${poly} 算出 ${r} 位模 2 余数 FCS！`
          : `FCS 正确（无误码余数 000），请点击右侧任意比特注入翻转验证检错！`,
      metrics: { dataBits, poly, fcsInput, syndrome },
      checks,
      stateDiffs: [
        { label: "发送端生成 FCS", before: "未填充", after: fcsInput || "—", ok: fcsCorrect },
        { label: "干扰后接收端余数 R(x)", before: "0".repeat(r) + " (无错)", after: `${syndrome} (${errorCaught ? "成功检出丢弃" : "未注入干扰"})`, ok: errorCaught },
      ],
      debriefSummary: "CRC 利用模 2 异或除法（不进位不借位）生成 r 位余数 FCS；接收端重除余数非 0 即判定传输受损并静默丢弃。",
    });
  }, [fcsCorrect, errorCaught, trueFcs, r, syndrome, flippedIndices.length, dataBits, poly, fcsInput, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-3.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="space-y-1 text-xs">
          <div className="text-zinc-400">待发送原始数据 D(x)：<strong className="font-mono text-zinc-100">{dataBits}</strong></div>
          <div className="text-zinc-400">约定生成多项式 G(x)：<strong className="font-mono text-amber-300">{poly}</strong>（阶数 r = {r}）</div>
        </div>
        <label className="block space-y-1 text-xs">
          <span className="text-zinc-300">1. 计算并输入 {r} 位二进制 FCS 校验序列：</span>
          <input
            type="text"
            value={fcsInput}
            onChange={(e) => setFcsInput(e.target.value.replace(/[^01]/g, "").slice(0, r))}
            placeholder={`填写 ${r} 位 0/1 余数`}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300"
          />
        </label>
      </div>
      <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-4 lg:col-span-7">
        <div className="flex items-center justify-between text-xs">
          <span className="text-zinc-300">2. 点击任意比特位注入信道翻转干扰（可多点模拟突发差错）：</span>
          <button type="button" onClick={() => setFlippedIndices([])} className="text-amber-300 hover:underline">清除干扰</button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {rxFrame.split("").map((b, idx) => {
            const flipped = flippedIndices.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  setFlippedIndices((prev) =>
                    prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx],
                  )
                }
                className={`h-8 w-7 rounded font-mono text-xs transition-colors ${
                  flipped
                    ? "bg-rose-500/25 text-rose-300 ring-1 ring-rose-400"
                    : idx >= dataBits.length
                      ? "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30"
                      : "bg-zinc-900 text-zinc-200 ring-1 ring-zinc-700"
                }`}
              >
                {b}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <MetricTile label="FCS 核验状态" value={fcsCorrect ? `${trueFcs} ✓` : "待算对 FCS"} tone={fcsCorrect ? "emerald" : "rose"} />
          <MetricTile label="接收端模 2 余数" value={syndrome} sub={Number(syndrome) !== 0 ? "检出坏帧并丢弃" : "余数为 0"} tone={errorCaught ? "emerald" : "amber"} />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch03_03 CSMA/CD 2τ 争用期与最短帧长下界核算                          */
/* ------------------------------------------------------------------ */
export function LabCh0303({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const fixedBusMeters = tier === "advanced" ? 2000 : 1000 + (seed % 2) * 500;
  const fixedRateMbps = 100;
  const [frameBytes, setFrameBytes] = useState(64); // 64B is too short for 100Mbps @ 1000m-2000m!

  const calc = useMemo(() => {
    const tauUs = (fixedBusMeters / 2e8) * 1e6;
    const contentionUs = 2 * tauUs;
    const minFrameBits = Math.ceil(contentionUs * fixedRateMbps);
    const minFrameBytes = Math.ceil(minFrameBits / 8);
    const frameBits = frameBytes * 8;
    const txUs = frameBits / fixedRateMbps;
    const safe = frameBytes >= minFrameBytes;
    return { tauUs, contentionUs, minFrameBits, minFrameBytes, frameBits, txUs, safe };
  }, [fixedBusMeters, frameBytes]);

  useEffect(() => {
    const tight = calc.safe && frameBytes <= calc.minFrameBytes + 32;
    const checks = [
      { label: `满足发送时长 T_tx ≥ 争用期 2τ (${calc.contentionUs.toFixed(1)} µs)`, done: calc.safe },
      { label: `紧凑贴合最短帧长下界 (${calc.minFrameBytes} B)，不无故膨胀填充开销`, done: tight },
    ];
    const passed = calc.safe && (tier !== "advanced" || tight);
    const stars: 0 | 1 | 2 | 3 = tight ? 3 : calc.safe ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 82 : 25,
      statusText: passed
        ? `碰撞检测窗口锁定：最小帧长设为 ${frameBytes} B (${calc.frameBits} bit)，T_tx=${calc.txUs.toFixed(1)} µs ≥ 2τ=${calc.contentionUs.toFixed(1)} µs`
        : !calc.safe
          ? `漏检风险：64B 在百兆 ${fixedBusMeters}m 总线下仅需 5.12 µs 发完，小于争用期 ${calc.contentionUs.toFixed(1)} µs！`
          : `虽安全但帧长 (${frameBytes} B) 远大于理论下界 ${calc.minFrameBytes} B，请收敛至精确下界`,
      metrics: { fixedBusMeters, frameBytes, minFrameBytes: calc.minFrameBytes },
      checks,
      stateDiffs: [
        { label: "发送耗时 vs 争用期", before: `5.1 µs < ${calc.contentionUs.toFixed(1)} µs (漏检碰撞)`, after: `${calc.txUs.toFixed(1)} µs ≥ ${calc.contentionUs.toFixed(1)} µs`, ok: calc.safe },
      ],
      debriefSummary: `这正是百兆以太网升级速率 10 倍后必须把最大总线距离缩短 10 倍的原因：速率 R 越快，维持相同 64B 最短帧长所能覆盖的 2τ 距离越短。`,
    });
  }, [calc, frameBytes, fixedBusMeters, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-zinc-200">
          半双工总线基线：距离 d = {fixedBusMeters} m · 速率 R = {fixedRateMbps} Mbps
        </div>
        <LabSlider label="设定以太网最短帧长 L_min" value={frameBytes} min={64} max={400} step={2} unit="B" onChange={setFrameBytes} />
      </div>
      <div className="space-y-3 lg:col-span-7">
        <div className="grid grid-cols-3 gap-3">
          <MetricTile label="双向争用期 2τ" value={`${calc.contentionUs.toFixed(1)} µs`} />
          <MetricTile label="理论最小帧长" value={`${calc.minFrameBits} bit (${calc.minFrameBytes}B)`} tone="amber" />
          <MetricTile label="当前帧发送时长" value={`${calc.txUs.toFixed(1)} µs`} tone={calc.safe ? "emerald" : "rose"} />
        </div>
      </div>
    </div>
  );
}
