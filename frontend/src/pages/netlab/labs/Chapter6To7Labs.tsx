import { useEffect, useMemo, useState } from "react";
import { LabSlider, LabToggleGroup, MetricTile } from "../components/LabPrimitives";
import type { LabRuntimeProps } from "../types";

/* ------------------------------------------------------------------ */
/*  ch06_02 HTTP 连接演进与页面瀑布流 RTT 核算                           */
/* ------------------------------------------------------------------ */
export function LabCh0602({ tier, seed, onEvaluate }: LabRuntimeProps) {
  const fixedObjects = tier === "foundation" ? 5 : 5 + (seed % 4) * 2; // 5, 7, 9, or 11 embedded assets (+ 1 index.html)
  const fixedRttMs = 30;
  const [mode, setMode] = useState<"http10" | "http11" | "http2">("http10");
  const [http10RttQuiz, setHttp10RttQuiz] = useState("");

  const calc = useMemo(() => {
    const totalAssets = fixedObjects + 1; // HTML + N images
    const expectedHttp10Rtts = 2 * totalAssets;
    const rtts =
      mode === "http10"
        ? expectedHttp10Rtts
        : mode === "http11"
          ? 2 + fixedObjects
          : 2; // 1 RTT TCP + 1 RTT multiplexed
    const totalMs = rtts * fixedRttMs;
    const savedPct = ((expectedHttp10Rtts - rtts) / expectedHttp10Rtts) * 100;
    return { totalAssets, expectedHttp10Rtts, rtts, totalMs, savedPct };
  }, [fixedObjects, mode]);

  useEffect(() => {
    const muxOk = mode === "http2";
    const quizOk = tier === "foundation" || Number(http10RttQuiz.trim()) === calc.expectedHttp10Rtts;
    const checks = [
      { label: "切换至 HTTP/2 二进制分帧多路复用消除串行建连等待", done: muxOk },
      ...(tier !== "foundation"
        ? [{ label: `准确核算 1 个 HTML + ${fixedObjects} 张图在 HTTP/1.0 短连接下的总 RTT 数`, done: quizOk }]
        : []),
    ];
    const passed = muxOk && quizOk;
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : muxOk ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 80 : 25,
      statusText: passed
        ? `瀑布流压缩达成：总耗时从 ${calc.expectedHttp10Rtts * fixedRttMs} ms 降至 ${calc.totalMs} ms（节省 ${calc.savedPct.toFixed(0)}%）`
        : !muxOk
          ? "请升级至 HTTP/2 多路复用消除重复握手与串行请求等待"
          : `请核算填入 HTTP/1.0 串行加载全部 ${calc.totalAssets} 个对象所需的 RTT 总数`,
      metrics: { mode, fixedObjects, totalMs: calc.totalMs, http10RttQuiz },
      checks,
      stateDiffs: [
        { label: "页面完全加载耗时", before: `${calc.expectedHttp10Rtts * fixedRttMs} ms (${calc.expectedHttp10Rtts} RTT)`, after: `${calc.totalMs} ms (${calc.rtts} RTT)`, ok: muxOk },
      ],
      debriefSummary: "HTTP/1.0 每取 1 个对象都要重走 1 RTT 握手 + 1 RTT 请求；HTTP/2 在单条 TCP 连接上用 Stream ID 并发交错传输全部静态资源帧。",
    });
  }, [calc, mode, fixedObjects, http10RttQuiz, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <div className="text-xs text-zinc-300">
          页面构成：1 个主 HTML + {fixedObjects} 张静态图片（单程往返 RTT = {fixedRttMs} ms）
        </div>
        <LabToggleGroup
          label="HTTP 传输架构"
          value={mode}
          options={[
            { value: "http10", label: "HTTP/1.0 短连接" },
            { value: "http11", label: "HTTP/1.1 Keep-Alive" },
            { value: "http2", label: "HTTP/2 多路复用" },
          ]}
          onChange={setMode}
        />
        {tier !== "foundation" ? (
          <label className="block space-y-1 text-xs">
            <span className="text-zinc-400">定量核验：HTTP/1.0 非持久串行拉取这 {calc.totalAssets} 个对象共需几个 RTT？</span>
            <input type="text" value={http10RttQuiz} onChange={(e) => setHttp10RttQuiz(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-amber-300" />
          </label>
        ) : null}
      </div>
      <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 lg:col-span-7">
        <div className="grid grid-cols-2 gap-3">
          <MetricTile label="总加载耗时" value={`${calc.totalMs} ms (${calc.rtts} RTT)`} tone={mode === "http2" ? "emerald" : "amber"} />
          <MetricTile label="相比 1.0 压缩比" value={`${calc.savedPct.toFixed(0)}%`} />
        </div>
        <div className="space-y-1.5 pt-1">
          {Array.from({ length: Math.min(6, calc.totalAssets) }).map((_, idx) => {
            const leftPct = mode === "http2" ? (idx === 0 ? 0 : 25) : (idx / 6) * 76;
            const widthPct = mode === "http2" ? 30 : 18;
            return (
              <div key={idx} className="flex items-center gap-2 font-mono text-[11px]">
                <span className="w-16 text-zinc-400">{idx === 0 ? "index.html" : `img_${idx}.webp`}</span>
                <div className="relative h-4 flex-1 rounded bg-zinc-900">
                  <div className={`absolute top-0.5 h-3 rounded ${idx === 0 ? "bg-sky-400" : "bg-amber-400"}`} style={{ left: `${leftPct}%`, width: `${widthPct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch07_01 混合数字信封组装台（密钥保护算法 + 正文加密算法配对）           */
/* ------------------------------------------------------------------ */
export function LabCh0701({ tier, onEvaluate }: LabRuntimeProps) {
  const [keyWrapAlg, setKeyWrapAlg] = useState<"plain_key" | "bob_pub_rsa" | "alice_priv_rsa">("plain_key");
  const [bodyCipher, setBodyCipher] = useState<"none" | "rsa_2048" | "aes_256_gcm">("none");

  const calc = useMemo(() => {
    const keySecret = keyWrapAlg === "bob_pub_rsa";
    const bodySecret = bodyCipher !== "none" && keySecret;
    const cpuMs = bodyCipher === "rsa_2048" ? 480 : bodyCipher === "aes_256_gcm" ? 5 : 1;
    return { keySecret, bodySecret, cpuMs };
  }, [keyWrapAlg, bodyCipher]);

  useEffect(() => {
    const checks = [
      { label: "使用接收方 Bob 的公钥封装对称会话密钥（仅 Bob 私钥可解）", done: calc.keySecret },
      { label: "使用高速对称密码 AES-256-GCM 加密海量业务正文 (耗时 ≤ 10ms)", done: bodyCipher === "aes_256_gcm" },
    ];
    const passed = calc.keySecret && bodyCipher === "aes_256_gcm";
    const stars: 0 | 1 | 2 | 3 = passed ? 3 : calc.bodySecret ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: stars === 3 ? 100 : stars === 2 ? 70 : 20,
      statusText: passed
        ? "标准 TLS 数字信封组装成功：Bob 公钥保护会话密钥 + AES-256-GCM 高速加密正文 (5 ms)"
        : keyWrapAlg === "alice_priv_rsa"
          ? "密钥泄露！用 Alice 私钥加密的会话密钥可被全网任何人用 Alice 公开公钥解开（那是签名而非保密）！"
          : !calc.keySecret
            ? "明文传输会话密钥已被中间人 Eve 直接截获！"
            : "纯 RSA 加密大块正文算力耗时高达 480 ms，请改用 AES-256-GCM 加密数据流",
      metrics: { keyWrapAlg, bodyCipher, cpuMs: calc.cpuMs, tier },
      checks,
      stateDiffs: [
        { label: "中间人 Eve 嗅探结果", before: "截获明文会话密钥与正文", after: calc.bodySecret ? "全密文不可破译" : "密钥暴露!", ok: calc.bodySecret },
        { label: "10MB 数据加解密耗时", before: "480 ms (纯非对称)", after: `${calc.cpuMs} ms`, ok: bodyCipher === "aes_256_gcm" },
      ],
      debriefSummary: "切记区分公钥密码方向：保密通信“用接收方公钥加密”，数字签名“用发送方私钥签名”，绝不可混淆。",
    });
  }, [calc, keyWrapAlg, bodyCipher, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-6">
        <LabToggleGroup
          label="第 1 步：对称会话密钥 K_s 的分发保护方式（Alice → Bob）"
          value={keyWrapAlg}
          options={[
            { value: "plain_key", label: "明文附带 K_s" },
            { value: "alice_priv_rsa", label: "用 Alice 私钥加密 K_s" },
            { value: "bob_pub_rsa", label: "用 Bob 公钥封装 K_s" },
          ]}
          onChange={setKeyWrapAlg}
        />
        <LabToggleGroup
          label="第 2 步：10 MB 业务报文正文的加密算法"
          value={bodyCipher}
          options={[
            { value: "none", label: "不加密正文" },
            { value: "rsa_2048", label: "RSA-2048 逐块加密" },
            { value: "aes_256_gcm", label: "AES-256-GCM 对称流" },
          ]}
          onChange={setBodyCipher}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
        <MetricTile label="信道机密性判定" value={calc.bodySecret ? "机密安全 (仅Bob可解)" : "中间人可破译!"} tone={calc.bodySecret ? "emerald" : "rose"} />
        <MetricTile label="单次传输 CPU 耗时" value={`${calc.cpuMs} ms`} sub="目标 ≤ 10 ms" tone={calc.cpuMs <= 10 && calc.bodySecret ? "emerald" : "amber"} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch07_02 数字签名与 PKI CA 证书信任链组装验签                           */
/* ------------------------------------------------------------------ */
export function LabCh0702({ tier, onEvaluate }: LabRuntimeProps) {
  const [signKey, setSignKey] = useState<"none" | "alice_pub" | "alice_priv">("none");
  const [caCertMode, setCaCertMode] = useState<"self_signed" | "root_ca_verified">("self_signed");
  const [tamperTestDone, setTamperTestDone] = useState(false);

  useEffect(() => {
    const sigValid = signKey === "alice_priv";
    const caValid = caCertMode === "root_ca_verified";
    const checks = [
      { label: "发送方使用 Alice 私钥对 SHA-256 摘要生成数字签名", done: sigValid },
      { label: "绑定受信任权威 CA 签发的数字证书抵御公钥掉包（MITM）", done: caValid },
      { label: "触发 1-bit 报文篡改注入测试，验证摘要雪崩拒签能力", done: tamperTestDone },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const passed = sigValid && caValid && (tier === "foundation" || tamperTestDone);
    const stars: 0 | 1 | 2 | 3 = sigValid && caValid && tamperTestDone ? 3 : passed ? 2 : 0;

    onEvaluate({
      passed,
      stars,
      score: Math.round((doneCount / 3) * 100),
      statusText: passed
        ? "PKI 证书链与私钥数字签名闭环建立，成功检出并阻断中间人伪造与篡改"
        : `已完成 ${doneCount}/3 项信任链配置（配置私钥签名与权威 CA 证书后，请点击篡改测试验证雪崩告警）`,
      metrics: { signKey, caCertMode, tamperTestDone },
      checks,
      stateDiffs: [
        { label: "签名密钥归属", before: "无签名", after: sigValid ? "Alice 私钥签名" : "错误密钥", ok: sigValid },
        { label: "公钥真实性背书", before: "自签证书 (易遭中间人替换)", after: caValid ? "根 CA 证书链验签通过" : "不受信任", ok: caValid },
      ],
      debriefSummary: "SHA-256 保障数据完整性，发送方私钥签名保障不可否认性，权威 CA 数字证书保障“公钥确实属于声明者本人”。",
    });
  }, [signKey, caCertMode, tamperTestDone, tier, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-6">
        <LabToggleGroup
          label="发送方 Alice 摘要签名所用密钥"
          value={signKey}
          options={[
            { value: "none", label: "仅发裸哈希" },
            { value: "alice_pub", label: "Alice 公钥" },
            { value: "alice_priv", label: "Alice 私钥 (正确签名)" },
          ]}
          onChange={setSignKey}
        />
        <LabToggleGroup
          label="公钥分发凭证（防中间人替换公钥）"
          value={caCertMode}
          options={[
            { value: "self_signed", label: "无CA / 自签证书" },
            { value: "root_ca_verified", label: "权威 Root CA 签发证书" },
          ]}
          onChange={setCaCertMode}
        />
        <button
          type="button"
          onClick={() => setTamperTestDone(true)}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-amber-300 transition-colors hover:border-amber-400/50"
        >
          {tamperTestDone ? "✓ 已完成 1-bit 篡改雪崩校验测试（SHA-256 摘要突变已被拦截）" : "注入 1-bit 信道篡改检验验签拦截能力"}
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
        <MetricTile label="身份不可否认性" value={signKey === "alice_priv" ? "私钥唯签有效" : "可被伪造!"} tone={signKey === "alice_priv" ? "emerald" : "rose"} />
        <MetricTile label="CA 证书链状态" value={caCertMode === "root_ca_verified" ? "Root CA 授信 ✓" : "MITM 掉包高危"} tone={caCertMode === "root_ca_verified" ? "emerald" : "rose"} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ch07_04 全栈自由实验台 (Sandbox)                                     */
/* ------------------------------------------------------------------ */
export function LabCh0704({ onEvaluate }: LabRuntimeProps) {
  const [bwMbps, setBwMbps] = useState(100);
  const [lossPct, setLossPct] = useState(1);
  const [hops, setHops] = useState(4);
  const [httpMode, setHttpMode] = useState<"http11" | "http2">("http2");
  const [tlsEnabled, setTlsEnabled] = useState<"on" | "off">("on");

  const sim = useMemo(() => {
    const rtt = hops * 10;
    const throughput = Math.max(1, bwMbps * (1 - lossPct * 0.04) * (httpMode === "http2" ? 0.94 : 0.72));
    const pageLoadMs = Math.round((httpMode === "http2" ? 2.2 : 6.5) * rtt + (tlsEnabled === "on" ? 18 : 0));
    return { rtt, throughput, pageLoadMs };
  }, [bwMbps, lossPct, hops, httpMode, tlsEnabled]);

  useEffect(() => {
    onEvaluate({
      passed: true,
      stars: 3,
      score: 100,
      statusText: `全栈实验台运行中：有效吞吐 ${sim.throughput.toFixed(1)} Mbps · 首屏耗时 ${sim.pageLoadMs} ms · ${tlsEnabled === "on" ? "TLS 1.3 前向保密" : "明文"}`,
      metrics: { bwMbps, lossPct, hops, httpMode, tlsEnabled },
    });
  }, [sim, bwMbps, lossPct, hops, httpMode, tlsEnabled, onEvaluate]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:col-span-5">
        <LabSlider label="物理链路带宽" value={bwMbps} min={10} max={1000} step={10} unit="Mbps" onChange={setBwMbps} />
        <LabSlider label="广域网丢包率" value={lossPct} min={0} max={15} step={1} unit="%" onChange={setLossPct} />
        <LabSlider label="骨干路由跳数" value={hops} min={1} max={10} step={1} unit="跳" onChange={setHops} />
        <div className="grid grid-cols-2 gap-3">
          <LabToggleGroup
            label="应用层协议"
            value={httpMode}
            options={[{ value: "http11", label: "HTTP/1.1" }, { value: "http2", label: "HTTP/2" }]}
            onChange={setHttpMode}
          />
          <LabToggleGroup
            label="传输安全层"
            value={tlsEnabled}
            options={[{ value: "on", label: "TLS 1.3" }, { value: "off", label: "明文" }]}
            onChange={setTlsEnabled}
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 lg:col-span-7">
        <MetricTile label="端到端吞吐率" value={`${sim.throughput.toFixed(1)} Mbps`} tone="amber" />
        <MetricTile label="首屏瀑布流耗时" value={`${sim.pageLoadMs} ms`} tone="emerald" sub={`RTT = ${sim.rtt} ms`} />
        <MetricTile label="安全保障等级" value={tlsEnabled === "on" ? "机密+完整+认证" : "明文裸奔"} tone={tlsEnabled === "on" ? "emerald" : "rose"} />
      </div>
    </div>
  );
}
