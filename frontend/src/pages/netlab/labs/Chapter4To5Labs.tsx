import { useEffect, useMemo, useState } from "react";
import { LabSlider, LabToggleGroup, MetricTile, SvgLineChart } from "../components/LabPrimitives";
import type { LabRuntimeProps } from "../types";

/* ------------------------------------------------------------------ */
/*  ch04_01 CIDR 与 VLSM 变长子网规划 + 最长前缀匹配校验                  */
/* ------------------------------------------------------------------ */
export function LabCh0401({ tier, seed, onEvaluate }: LabRuntimeProps) {
  // Tiered host requirements inside a single /24 (256 addresses)
  const reqs = useMemo(() => {
    if (tier === "foundation") return [50, 20, 10]; // /26, /27, /28
    if (tier === "advanced") return [110, 52, 26]; // /25 (126), /26 (62), /27 (30) -> total 224/256!
    return seed % 2 === 0 ? [55, 25, 12] : [100, 28, 12];
  }, [tier, seed]);

  const optimalPrefixes = useMemo(
    () =>
      reqs.map((r) => {
        let hostBits = 2;
        while (Math.pow(2, hostBits) - 2 < r) hostBits += 1;
        return 32 - hostBits;
      }),
    [reqs],
  );

  const [p1, setP1] = useState(24);
  const [p2, setP2] = useState(25);
  const [p3, setP3] = useState(25);
  const [lpmChoice, setLpmChoice] = useState("");

  const calc = useMemo(() => {
    const prefixes = [p1, p2, p3];
    const sizes = prefixes.map((p) => Math.pow(2, 32 - p));
    const usable = sizes.map((s) => s - 2);
    const totalUsed = sizes.reduce((a, b) => a + b, 0);
    const fitsIn24 = totalUsed <= 256;
    const meetsReq = usable.every((u, i) => u >= reqs[i]);
    const exactCompact = prefixes.every((p, i) => p === optimalPrefixes[i]);
    return { sizes, usable, totalUsed, fitsIn24, meetsReq, exactCompact };
  }, [p1, p2, p3, reqs, optimalPrefixes]);

  useEffect(() => {
    const lpmOk = tier === "foundation" || lpmChoice === "r3_27";
    const checks = [
      { label: `三个子网可用主机数分别满足 ≥${reqs[0]}、≥${reqs[1]}、≥${reqs[2]}`, done: calc.meetsReq },
      { label: "总占用地址空间不溢出 192.168.10.0/24 (≤ 256)", done: calc.fitsIn24, detail: `${calc.totalUsed}/256` },
      { label: "紧凑零冗余掩码分配", done: calc.exactCompact },
      ...(tier !== "foundation" ? [{ label: "完成最长前缀匹配 (LPM) 路由查表核验", done: lpmOk }] : []),
    ];
    const passed = calc.fitsIn24 && calc.meetsReq && lpmOk && (tier !== "advanced" || calc.exactCompact);
    const stars: 0 | 1 | 2 | 3 = passed && calc.exactCompact ? 3 : passed ? 2 : calc.meetsReq ? 1 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 85 : stars === 1 ? 60 : 25,
      statusText: passed
        ? `VLSM 规划通过：/${p1}、/${p2}、/${p3} 共占 ${calc.totalUsed}/256 地址，LPM 查表准确`
        : !calc.fitsIn24
          ? `地址空间溢出：共占用 ${calc.totalUsed} > 256！请加大掩码前缀长度缩小冗余块`
          : !calc.meetsReq
            ? "存在部门可用主机数（2^(32-n)-2）不足！"
            : "请完成下方最长前缀匹配 (LPM) 转发出口判定",
      metrics: { prefixes: [p1, p2, p3], totalUsed: calc.totalUsed, lpmChoice },
      checks,
      stateDiffs: [
        { label: "子网掩码组合", before: "/24 + /25 + /25 (512 溢出)", after: `/${p1} + /${p2} + /${p3} (${calc.totalUsed}/256)`, ok: calc.fitsIn24 && calc.meetsReq },
      ],
      debriefSummary: "VLSM 先分最大部门再分小部门以保证二进制块边界自然对齐；路由器查表遇到多条匹配前缀时一律取掩码最长者。",
    });
  }, [calc, p1, p2, p3, reqs, lpmChoice, tier, onEvaluate]);

  const blocks = [
    { name: `研发部 (需 ${reqs[0]} 台)`, prefix: p1, size: calc.sizes[0], usable: calc.usable[0], req: reqs[0], color: "bg-amber-400/80" },
    { name: `测试部 (需 ${reqs[1]} 台)`, prefix: p2, size: calc.sizes[1], usable: calc.usable[1], req: reqs[1], color: "bg-sky-400/80" },
    { name: `运维部 (需 ${reqs[2]} 台)`, prefix: p3, size: calc.sizes[2], usable: calc.usable[2], req: reqs[2], color: "bg-emerald-400/80" },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
          <div className="text-xs font-medium text-zinc-200">192.168.10.0/24 地址块切分</div>
          <LabSlider label={`研发部掩码 / (需 ≥${reqs[0]} 台)`} value={p1} min={24} max={28} step={1} onChange={setP1} />
          <LabSlider label={`测试部掩码 / (需 ≥${reqs[1]} 台)`} value={p2} min={25} max={29} step={1} onChange={setP2} />
          <LabSlider label={`运维部掩码 / (需 ≥${reqs[2]} 台)`} value={p3} min={25} max={29} step={1} onChange={setP3} />
        </div>
        <div className="space-y-4 lg:col-span-7">
          <div className="grid grid-cols-3 gap-3">
            {blocks.map((b) => (
              <MetricTile
                key={b.name}
                label={b.name}
                value={`/${b.prefix} (${b.usable}台)`}
                sub={`占 ${b.size} IP`}
                tone={b.usable >= b.req && calc.fitsIn24 ? "emerald" : "rose"}
              />
            ))}
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 space-y-2">
            <div className="flex justify-between text-xs text-zinc-400">
              <span>256 地址刻度尺</span>
              <span className="font-mono">已分配 {calc.totalUsed} / 256</span>
            </div>
            <div className="flex h-8 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
              {blocks.map((b) => (
                <div
                  key={b.name}
                  className={`${b.color} flex items-center justify-center border-r border-zinc-950 font-mono text-[10px] font-semibold text-zinc-950`}
                  style={{ width: `${Math.min(100, (b.size / 256) * 100)}%` }}
                >
                  /{b.prefix}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {tier !== "foundation" ? (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-4 text-xs space-y-2">
          <div className="text-zinc-300">
            LPM 查表核验：核心路由器存在 `192.168.10.0/24 → G0/1`、`192.168.10.128/25 → G0/2`、`192.168.10.192/27 → G0/3` 三条表项，目的 IP `192.168.10.205` 将从哪个接口转发？
          </div>
          <LabToggleGroup
            value={lpmChoice}
            options={[
              { value: "r1_24", label: "G0/1 (命中 /24)" },
              { value: "r2_25", label: "G0/2 (命中 /25)" },
              { value: "r3_27", label: "G0/3 (命中 /27 最长前缀)" },
            ]}
            onChange={setLpmChoice}
          />
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch04_04 RIP 坏消息慢收敛与 OSPF 链路状态收敛对比                      */
/* ------------------------------------------------------------------ */
export function LabCh0404({ tier, onEvaluate }: LabRuntimeProps) {
  const [linkBroken, setLinkBroken] = useState<"normal" | "broken">("broken");
  const [poisonReverse, setPoisonReverse] = useState<"off" | "on">("off");
  const [unreachableMetricInput, setUnreachableMetricInput] = useState("");

  const data = useMemo(() => {
    const ripPoints =
      linkBroken === "normal"
        ? [1, 2, 3, 4, 5, 6].map((t) => ({ x: t, y: 2 }))
        : poisonReverse === "on"
          ? [1, 2, 3, 4, 5, 6].map((t) => ({ x: t, y: t <= 2 ? 16 : 3 }))
          : [1, 2, 3, 4, 5, 6].map((t) => ({ x: t, y: Math.min(16, 2 + t * 2) }));
    const ospfPoints =
      linkBroken === "normal"
        ? [1, 2, 3, 4, 5, 6].map((t) => ({ x: t, y: 2 }))
        : [1, 2, 3, 4, 5, 6].map((t) => ({ x: t, y: t === 1 ? 2 : 3 }));
    return { ripPoints, ospfPoints };
  }, [linkBroken, poisonReverse]);

  useEffect(() => {
    const fixed = linkBroken === "broken" && poisonReverse === "on";
    const metricOk = tier !== "advanced" || unreachableMetricInput.trim() === "16";
    const checks = [
      { label: "模拟主链路故障并开启毒性逆转抑制 RIP 计数到无穷", done: fixed },
      ...(tier === "advanced" ? [{ label: "填入 RIP 协议代表“目的不可达”的无穷大跳数阈值", done: metricOk }] : []),
    ];
    const passed = fixed && metricOk;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : poisonReverse === "on" ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 80 : 25,
      statusText: passed
        ? "毒性逆转已启用：故障时立即通告跳数=16 截断邻居误导，消除慢收敛环路"
        : !fixed
          ? "主链路断开状态下关闭毒性逆转正引发 RIP 计数到无穷慢收敛！"
          : "请填入 RIP 规定代表不可达的跳数常量",
      metrics: { linkBroken, poisonReverse, unreachableMetricInput },
      checks,
      stateDiffs: [
        { label: "RIP 故障收敛行为", before: "逐轮 +2 慢爬升至 16 (路由环路)", after: fixed ? "立即置 16 毒化切换备份路径" : "未抑制", ok: fixed },
      ],
      debriefSummary: "距离向量仅知邻居不知全貌，易被邻居缓存的旧路径反向误导；OSPF 洪泛 LSA 让每台路由器各自运行 Dijkstra，从根源杜绝慢收敛。",
    });
  }, [linkBroken, poisonReverse, unreachableMetricInput, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-4">
        <LabToggleGroup
          label="主干光纤状态"
          value={linkBroken}
          options={[{ value: "normal", label: "链路正常" }, { value: "broken", label: "主链路中断" }]}
          onChange={setLinkBroken}
        />
        <LabToggleGroup
          label="RIP 环路抑制策略"
          value={poisonReverse}
          options={[{ value: "off", label: "关闭" }, { value: "on", label: "开启毒性逆转" }]}
          onChange={setPoisonReverse}
        />
        {tier === "advanced" ? (
          <label className="block space-y-1 text-xs">
            <span className="text-zinc-400">毒性逆转通告“不可达”时的 RIP 跳数值是？</span>
            <input
              type="text"
              value={unreachableMetricInput}
              onChange={(e) => setUnreachableMetricInput(e.target.value)}
              placeholder="整数跳数"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300"
            />
          </label>
        ) : null}
      </div>
      <div className="lg:col-span-8">
        <SvgLineChart
          title="RIP vs OSPF 链路断开收敛轮次对比"
          xLabel="路由广播轮次"
          yLabel="跳数度量"
          series={[
            { label: "RIP (距离向量)", color: "#fb7185", points: data.ripPoints },
            { label: "OSPF (链路状态)", color: "#34d399", points: data.ospfPoints },
          ]}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch05_01 停止等待、GBN 与选择重传 SR 窗口及序号空间边界                  */
/* ------------------------------------------------------------------ */
export function LabCh0501({ tier, onEvaluate }: LabRuntimeProps) {
  // k=4 bit sequence number -> 0..15 -> SR max safe window = 2^(4-1) = 8!
  const seqBitsK = 4;
  const maxSafeSrWin = Math.pow(2, seqBitsK - 1); // 8

  const [mode, setMode] = useState<"SW" | "GBN" | "SR">("SW");
  const [winSize, setWinSize] = useState(1);
  const rttMs = 120;
  const lossPct = tier === "foundation" ? 4 : 8;

  const calc = useMemo(() => {
    const tTrans = 12;
    const p = lossPct / 100;
    const effectiveWin = mode === "SW" ? 1 : winSize;
    const rawU = Math.min(1, (effectiveWin * tTrans) / (tTrans + rttMs));
    const penalty = mode === "GBN" ? Math.max(0.15, 1 - p * effectiveWin * 0.55) : 1 - p;
    const effU = rawU * penalty * 100;
    const seqAmbiguity = mode === "SR" && winSize > maxSafeSrWin;
    return { effU, seqAmbiguity };
  }, [mode, winSize, lossPct, maxSafeSrWin]);

  useEffect(() => {
    const highUtil = calc.effU >= (tier === "foundation" ? 55 : 65);
    const noAmbiguity = !calc.seqAmbiguity;
    const checks = [
      { label: `高丢包 (${lossPct}%) 长延迟链路上有效利用率达标`, done: highUtil, detail: `${calc.effU.toFixed(1)}%` },
      { label: `遵守 ${seqBitsK} 比特序号空间窗口上界 (SR W_s ≤ ${maxSafeSrWin}) 防新旧帧混淆`, done: noAmbiguity },
    ];
    const passed = highUtil && noAmbiguity && (tier === "foundation" || mode === "SR");
    const stars: 0 | 1 | 2 | 3 = passed && mode === "SR" && winSize === maxSafeSrWin ? 3 : passed ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 85 : 25,
      statusText: calc.seqAmbiguity
        ? `序号重叠告警：4 比特序号空间下 SR 发送窗口 (${winSize}) > 2^(4-1)=8，重传时接收端无法区分新旧帧！`
        : passed
          ? `${mode} 窗口 W=${winSize} 调优通过：有效信道利用率 ${calc.effU.toFixed(1)}% 且无序号歧义`
          : `当前有效利用率仅 ${calc.effU.toFixed(1)}%（高丢包下 GBN 整窗重传损耗巨大，建议切换 SR 并合理调大窗口）`,
      metrics: { mode, winSize, effU: Number(calc.effU.toFixed(1)), seqAmbiguity: calc.seqAmbiguity },
      checks,
      stateDiffs: [
        { label: "信道有效利用率", before: "8.3% (停止等待空等)", after: `${calc.effU.toFixed(1)}% (${mode}, W=${winSize})`, ok: highUtil },
        { label: "4-bit 序号窗口安全性", before: "安全", after: calc.seqAmbiguity ? `越界 (${winSize} > 8 混淆!)` : `合规 (W ≤ 8)`, ok: noAmbiguity },
      ],
      debriefSummary: "4 位序号共 16 个编号，SR 协议收发窗口之和不能超过 16（对等时 W_s ≤ 8），否则 ACK 丢失会导致新旧窗口序号重叠。",
    });
  }, [calc, mode, winSize, lossPct, maxSafeSrWin, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs text-zinc-300">
          链路条件：RTT={rttMs} ms · 丢包率 p={lossPct}% · 帧序号位数 k={seqBitsK} bit (0~15)
        </div>
        <LabToggleGroup
          label="ARQ 可靠传输协议"
          value={mode}
          options={[{ value: "SW", label: "停止等待" }, { value: "GBN", label: "回退N步 GBN" }, { value: "SR", label: "选择重传 SR" }]}
          onChange={setMode}
        />
        <LabSlider label="发送窗口大小 W_s" value={winSize} min={1} max={14} step={1} unit="帧" onChange={setWinSize} />
      </div>
      <div className="space-y-4 lg:col-span-7">
        <div className="grid grid-cols-2 gap-3">
          <MetricTile label="有效信道利用率" value={`${calc.effU.toFixed(1)}%`} tone={calc.effU >= 65 ? "emerald" : "amber"} />
          <MetricTile label="序号环防重叠校验" value={calc.seqAmbiguity ? "窗口越界重叠!" : "无歧义安全"} tone={calc.seqAmbiguity ? "rose" : "emerald"} />
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 space-y-2">
          <div className="text-xs text-zinc-400">4-bit 循环序号槽位（0~15，琥珀色为当前发送窗口）</div>
          <div className="flex flex-wrap gap-1.5 font-mono text-xs">
            {Array.from({ length: 16 }).map((_, idx) => {
              const w = mode === "SW" ? 1 : winSize;
              const inWin = idx >= 2 && idx < 2 + w;
              return (
                <div
                  key={idx}
                  className={`flex h-8 w-7 items-center justify-center rounded border ${
                    idx < 2
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : inWin
                        ? calc.seqAmbiguity
                          ? "border-rose-500 bg-rose-500/20 text-rose-200"
                          : "border-amber-400 bg-amber-400/20 text-amber-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-500"
                  }`}
                >
                  {idx}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch05_02 TCP 三次握手、数据传输与四次挥手序号状态机                      */
/* ------------------------------------------------------------------ */
export function LabCh0502({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const clientIsn = tier === "foundation" ? 100 : 200 + (seed % 5) * 100;
  const serverIsn = tier === "foundation" ? 300 : 500 + (seed % 4) * 100;
  const dataPayloadLen = 200;

  const [synAckNum, setSynAckNum] = useState("");
  const [clientAckNum, setClientAckNum] = useState("");
  const [dataAckNum, setDataAckNum] = useState("");
  const [timeWaitEnabled, setTimeWaitEnabled] = useState<"on" | "off">("off");

  const okSynAck = Number(synAckNum) === clientIsn + 1;
  const okClientAck = Number(clientAckNum) === serverIsn + 1;
  const okDataAck = tier === "foundation" || Number(dataAckNum) === clientIsn + 1 + dataPayloadLen;
  const okTimeWait = timeWaitEnabled === "on";

  useEffect(() => {
    const checks = [
      { label: `第2次握手 SYN+ACK 确认号 ack = ${clientIsn + 1}`, done: okSynAck },
      { label: `第3次握手 ACK 确认号 ack = ${serverIsn + 1}`, done: okClientAck },
      ...(tier !== "foundation"
        ? [{ label: `首段 ${dataPayloadLen}B 数据传输后服务端累积确认号核算`, done: okDataAck }]
        : []),
      { label: "主动关闭方保留 2MSL TIME_WAIT 保护", done: okTimeWait },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = okSynAck && okClientAck && okDataAck && okTimeWait;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : okSynAck && okClientAck ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / checks.length) * 100),
      statusText: passed
        ? `TCP 状态机全流程闭合：ISN(${clientIsn}/${serverIsn}) 握手、${dataPayloadLen}B 载荷确认与 2MSL 断连全部精确`
        : `已完成 ${doneCount}/${checks.length} 项序号与状态校验`,
      metrics: { clientIsn, serverIsn, synAckNum, clientAckNum, dataAckNum, timeWaitEnabled },
      checks,
      stateDiffs: [
        { label: "三次握手双端状态", before: "SYN_SENT / LISTEN", after: okSynAck && okClientAck ? "ESTABLISHED" : "确认号失配", ok: okSynAck && okClientAck },
        { label: "四次挥手末尾防护", before: "无 2MSL 易丢末次 ACK", after: okTimeWait ? "TIME_WAIT (2MSL)" : "直接关闭风险", ok: okTimeWait },
      ],
      debriefSummary: "TCP 确认号永远表示“期望收到对方下一个字节的序号”：SYN 和 FIN 各占 1 个序号，应用数据按字节数累加。",
    });
  }, [okSynAck, okClientAck, okDataAck, okTimeWait, clientIsn, serverIsn, dataPayloadLen, synAckNum, clientAckNum, dataAckNum, timeWaitEnabled, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-3.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs font-medium text-amber-300">
          工单参数：Client ISN = {clientIsn} · Server ISN = {serverIsn}
        </div>
        <label className="block space-y-1 text-xs">
          <span className="text-zinc-400">1. 第2次握手（Server 回 SYN+ACK）确认号 ack：</span>
          <input type="text" value={synAckNum} onChange={(e) => setSynAckNum(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300" />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-zinc-400">2. 第3次握手（Client 回 ACK）确认号 ack：</span>
          <input type="text" value={clientAckNum} onChange={(e) => setClientAckNum(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300" />
        </label>
        {tier !== "foundation" ? (
          <label className="block space-y-1 text-xs">
            <span className="text-zinc-400">3. 建连后 Client 发送首段 (seq={clientIsn + 1}, Len={dataPayloadLen}B)，Server 回复的 ack 应为：</span>
            <input type="text" value={dataAckNum} onChange={(e) => setDataAckNum(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300" />
          </label>
        ) : null}
        <LabToggleGroup
          label="主动关闭方四次挥手末尾状态"
          value={timeWaitEnabled}
          options={[{ value: "off", label: "立即 CLOSED" }, { value: "on", label: "保留 2MSL TIME_WAIT" }]}
          onChange={setTimeWaitEnabled}
        />
      </div>
      <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 font-mono text-xs lg:col-span-7">
        <div className="font-sans font-medium text-zinc-200">TCP 双端报文交互轨迹</div>
        <div className="rounded-lg bg-zinc-900/90 px-3 py-2 text-zinc-300">Client ── SYN=1, seq={clientIsn} ──▶ Server</div>
        <div className={`rounded-lg px-3 py-2 ${okSynAck ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"}`}>
          Client ◀── SYN=1, ACK=1, seq={serverIsn}, ack={synAckNum || "?"} ── Server
        </div>
        <div className={`rounded-lg px-3 py-2 ${okClientAck ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"}`}>
          Client ── ACK=1, seq={clientIsn + 1}, ack={clientAckNum || "?"} ──▶ Server (ESTABLISHED)
        </div>
        {tier !== "foundation" ? (
          <div className={`rounded-lg px-3 py-2 ${okDataAck ? "bg-emerald-500/10 text-emerald-300" : "bg-zinc-900 text-zinc-400"}`}>
            Client ── PSH, seq={clientIsn + 1}, Len={dataPayloadLen} ──▶ Server (回 ack={dataAckNum || "?"})
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch05_03 慢开始、拥塞避免与快恢复（含 L3 rwnd 流量控制耦合约束）        */
/* ------------------------------------------------------------------ */
export function LabCh0503({ tier, onEvaluate }: LabRuntimeProps) {
  const rwndCap = tier === "advanced" ? 20 : 64;
  const [initSsthresh, setInitSsthresh] = useState(8);
  const [lossRound, setLossRound] = useState(5);
  const [lossType, setLossType] = useState<"rto" | "3ack">("rto");
  const [nextCwndQuiz, setNextCwndQuiz] = useState("");

  const sim = useMemo(() => {
    const pts: { x: number; y: number }[] = [];
    let cwnd = 1;
    let ssthresh = initSsthresh;
    let totalSent = 0;
    let postLossCwnd = 1;
    for (let rtt = 1; rtt <= 14; rtt++) {
      const swnd = Math.min(cwnd, rwndCap);
      pts.push({ x: rtt, y: swnd });
      totalSent += swnd;
      if (rtt === lossRound) {
        ssthresh = Math.max(2, Math.floor(cwnd / 2));
        cwnd = lossType === "3ack" ? ssthresh : 1;
        postLossCwnd = Math.min(cwnd, rwndCap);
      } else if (cwnd < ssthresh) {
        cwnd = Math.min(ssthresh, cwnd * 2);
      } else {
        cwnd += 1;
      }
    }
    return { pts, totalSent, postLossCwnd };
  }, [initSsthresh, lossRound, lossType, rwndCap]);

  useEffect(() => {
    const targetSent = tier === "advanced" ? 155 : 165;
    const throughputOk = lossType === "3ack" && sim.totalSent >= targetSent;
    const quizOk = tier !== "advanced" || Number(nextCwndQuiz.trim()) === sim.postLossCwnd;

    const checks = [
      { label: `启用 3-ACK 快恢复使 14 轮累计发送量 ≥ ${targetSent} MSS`, done: throughputOk, detail: `${sim.totalSent} MSS` },
      ...(tier === "advanced"
        ? [{ label: `准确推算第 ${lossRound} 轮丢包恢复后的下一轮发送窗口 swnd`, done: quizOk }]
        : []),
    ];
    const passed = throughputOk && quizOk;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : throughputOk ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 82 : 30,
      statusText: passed
        ? `拥塞轨迹与快恢复调优达标：14 轮发送 ${sim.totalSent} MSS`
        : `待调优：当前累计发送 ${sim.totalSent} MSS（目标 ≥ ${targetSent} MSS${tier === "advanced" ? " 并填对丢包后窗口值" : ""}）`,
      metrics: { initSsthresh, lossRound, lossType, totalSent: sim.totalSent },
      checks,
      stateDiffs: [
        { label: "丢包恢复策略", before: "RTO 超时打回 cwnd=1", after: lossType === "3ack" ? "快恢复减半线性增长" : "RTO 归1", ok: lossType === "3ack" },
        { label: "14 轮累计吞吐", before: "96 MSS", after: `${sim.totalSent} MSS`, ok: throughputOk },
      ],
      debriefSummary: "快重传与快恢复避免了轻微丢包时将 cwnd 粗暴归 1 的吞吐断崖，且实际发送窗口永远受接收端 rwnd 上限钳制。",
    });
  }, [sim, lossType, lossRound, nextCwndQuiz, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-4">
        {tier === "advanced" ? (
          <div className="text-xs text-amber-300">对端接收窗口上限约束：rwnd = {rwndCap} MSS</div>
        ) : null}
        <LabSlider label="初始慢开始门限 ssthresh" value={initSsthresh} min={6} max={24} step={2} unit="MSS" onChange={setInitSsthresh} />
        <LabSlider label="拥塞丢包发生轮次" value={lossRound} min={4} max={12} step={1} unit="RTT" onChange={setLossRound} />
        <LabToggleGroup
          label="丢包检测信号"
          value={lossType}
          options={[{ value: "rto", label: "RTO 超时" }, { value: "3ack", label: "3 次重复 ACK" }]}
          onChange={setLossType}
        />
        {tier === "advanced" ? (
          <label className="block space-y-1 text-xs">
            <span className="text-zinc-400">推演核验：第 {lossRound} 轮触发恢复后，第 {lossRound + 1} 轮实际 swnd 为多少 MSS？</span>
            <input type="text" value={nextCwndQuiz} onChange={(e) => setNextCwndQuiz(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300" />
          </label>
        ) : null}
      </div>
      <div className="lg:col-span-8">
        <SvgLineChart
          title="发送窗口 swnd = min(cwnd, rwnd) 锯齿演化曲线"
          xLabel="RTT 轮次"
          yLabel="MSS"
          height={225}
          series={[{ label: "swnd", color: "#fbbf24", points: sim.pts }]}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch05_04 弱网队头阻塞（HOL Blocking）与实时音视频协议选型              */
/* ------------------------------------------------------------------ */
export function LabCh0504({ tier, onEvaluate }: LabRuntimeProps) {
  const fixedLossPct = tier === "advanced" ? 6 : 4;
  const fixedJitterMs = 25;
  const [proto, setProto] = useState<"TCP" | "UDP">("TCP");
  const [jitterBufMs, setJitterBufMs] = useState(10);

  const calc = useMemo(() => {
    const latency =
      proto === "TCP"
        ? 50 + fixedLossPct * 24 + fixedJitterMs * 1.5
        : 26 + jitterBufMs + fixedJitterMs * 0.4;
    const stallRate =
      proto === "TCP"
        ? Math.min(45, fixedLossPct * 4.2 + 8)
        : Math.max(1.2, fixedLossPct * 0.9 + (jitterBufMs < 20 ? 9 : 1.5));
    return { latency, stallRate };
  }, [proto, jitterBufMs, fixedLossPct]);

  useEffect(() => {
    const lowLat = calc.latency <= 90;
    const lowStall = calc.stallRate <= 8;
    const checks = [
      { label: "消除传输层重传队头阻塞，端到端延迟 ≤ 90 ms", done: lowLat, detail: `${calc.latency.toFixed(0)} ms` },
      { label: "配置适度播放抖动缓冲使卡顿率 ≤ 8%", done: lowStall, detail: `${calc.stallRate.toFixed(1)}%` },
    ];
    const passed = lowLat && lowStall;
    const stars: 0 | 1 | 2 | 3 = passed && proto === "UDP" ? 3 : passed ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : 30,
      statusText: passed
        ? `UDP + ${jitterBufMs}ms Jitter Buffer 达成实时通话 SLA（延迟 ${calc.latency.toFixed(0)} ms，卡顿 ${calc.stallRate.toFixed(1)}%）`
        : proto === "TCP"
          ? `TCP 强保序重传引发队头阻塞，延迟飙升至 ${calc.latency.toFixed(0)} ms！`
          : `播放抖动缓冲 (${jitterBufMs} ms) 过小未能吸收 25ms 网络抖动，请适度调优缓冲区间`,
      metrics: { proto, jitterBufMs, latency: Math.round(calc.latency), stallRate: Number(calc.stallRate.toFixed(1)) },
      checks,
      stateDiffs: [
        { label: "实时通话端到端延迟", before: `${(50 + fixedLossPct * 24 + fixedJitterMs * 1.5).toFixed(0)} ms (TCP 队头阻塞)`, after: `${calc.latency.toFixed(0)} ms`, ok: lowLat },
        { label: "音频丢字卡顿率", before: "24.8%", after: `${calc.stallRate.toFixed(1)}%`, ok: lowStall },
      ],
      debriefSummary: "实时音视频架构（如 WebRTC）在无阻塞 UDP 之上配合应用层自适应 Jitter Buffer 与 FEC 前向纠错，平衡毫秒级延迟与平滑度。",
    });
  }, [calc, proto, jitterBufMs, fixedLossPct, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs text-zinc-300">弱网现场：丢包率 p = {fixedLossPct}% · 抖动 σ = {fixedJitterMs} ms</div>
        <LabToggleGroup
          label="传输层承载协议"
          value={proto}
          options={[{ value: "TCP", label: "TCP (严格按序重传)" }, { value: "UDP", label: "UDP (无队头阻塞)" }]}
          onChange={setProto}
        />
        <LabSlider label="应用层 Jitter Buffer 缓冲时长" value={jitterBufMs} min={5} max={80} step={5} unit="ms" onChange={setJitterBufMs} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
        <MetricTile label="通话端到端延迟" value={`${calc.latency.toFixed(0)} ms`} sub="SLA ≤ 90 ms" tone={calc.latency <= 90 ? "emerald" : "rose"} />
        <MetricTile label="画面/语音卡顿率" value={`${calc.stallRate.toFixed(1)}%`} sub="SLA ≤ 8%" tone={calc.stallRate <= 8 ? "emerald" : "rose"} />
      </div>
    </div>
  );
}
