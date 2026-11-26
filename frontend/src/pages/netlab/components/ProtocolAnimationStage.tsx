import { useEffect, useState } from "react";
import { BookOpen, Film, Pause, Play, RotateCcw } from "lucide-react";

export interface CourseReferenceMeta {
  kuroseRef: string;
  kuroseUrl: string;
  uniRef: string;
  uniUrl: string;
  anim1Title: string;
  anim2Title: string;
}

export const TOPIC_REFERENCES: Record<string, CourseReferenceMeta> = {
  ch01_01: {
    kuroseRef: "Kurose & Ross §1.3 Packet Switching & Message Segmentation",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · 第003讲 电路交换 vs 分组交换",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "电路交换 vs 分组交换双轨对比",
    anim2Title: "存储转发流水线并行接力",
  },
  ch01_02: {
    kuroseRef: "Kurose & Ross §1.4 Delay, Loss & Queuing Applet",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/end-end-delay.php",
    uniRef: "湖科大教书匠 · 四大时延与排队丢包",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "发送 / 传播 / 排队时延全流程",
    anim2Title: "带宽时延积 BDP 链路管道模型",
  },
  ch01_03: {
    kuroseRef: "Kurose & Ross §1.5 Protocol Layers & Encapsulation",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "湖科大教书匠 · 协议分层封装与拆封",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "五层协议栈封装与对等拆封",
    anim2Title: "超 MTU 触发 IP 分片与重组",
  },
  ch02_01: {
    kuroseRef: "Peterson & Davie §2.2 / Physical Layer Encoding",
    kuroseUrl: "https://cs144.github.io/",
    uniRef: "湖科大教书匠 · 基带编码与时钟同步",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "NRZ 失步 vs 曼彻斯特自同步",
    anim2Title: "差分曼彻斯特极性抗干扰波形",
  },
  ch02_02: {
    kuroseRef: "Stanford CS144 · Physical Modulation & QAM Constellation",
    kuroseUrl: "https://cs144.github.io/",
    uniRef: "CMU 15-441 · AWGN Channel & Symbol Decision",
    uniUrl: "https://computer-networks.github.io/15-441-fa25/",
    anim1Title: "QAM 星座图映射与噪声抖动",
    anim2Title: "自适应降阶调制（64-QAM → QPSK）",
  },
  ch02_03: {
    kuroseRef: "Nyquist & Shannon Capacity Theorem",
    kuroseUrl: "https://cs144.github.io/",
    uniRef: "湖科大教书匠 · 奈氏准则与香农公式",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "码间串扰 ISI 与奈氏极限采样",
    anim2Title: "香农极限：带宽与信噪比互换",
  },
  ch03_01: {
    kuroseRef: "Kurose & Ross §6.1 Link Layer Framing & Bit Stuffing",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · 封装成帧与透明传输",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "发送端：遇 5 个 1 自动插 0",
    anim2Title: "接收端：去填充与定界符识别",
  },
  ch03_02: {
    kuroseRef: "Kurose & Ross §6.2 Cyclic Redundancy Check (CRC)",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · 差错检测与 CRC 校验",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "发送端：模 2 除法生成 FCS 帧尾",
    anim2Title: "接收端：比特干扰检出与丢弃",
  },
  ch03_03: {
    kuroseRef: "Kurose & Ross §6.3 CSMA/CD Random Access Applet",
    kuroseUrl: "https://netresearch.snnu.edu.cn/Resource/Applet.htm",
    uniRef: "湖科大教书匠 · CSMA/CD 协议动画演示",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "总线信号碰撞与 2τ 争用期",
    anim2Title: "最小帧长 L≥2τR 与指数退避",
  },
  ch03_04: {
    kuroseRef: "Kurose & Ross §6.4 Self-Learning Switch & VLANs",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · 交换机自学习与转发",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "未知目的 MAC：泛洪与自学习",
    anim2Title: "命中 MAC 表：单播直通与 VLAN 隔离",
  },
  ch03_05: {
    kuroseRef: "Kurose & Ross §6.4.4 VLANs & IEEE 802.1Q Trunking",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "Cisco Packet Tracer / eNSP · 802.1Q Trunk",
    uniUrl: "https://github.com/aayush301/Computer-Networks-Lab",
    anim1Title: "Access 口剥离 vs Trunk 口打 Tag",
    anim2Title: "跨交换机同 VLAN 透传隔离",
  },
  ch04_01: {
    kuroseRef: "Kurose & Ross §4.3 IPv4 Addressing & CIDR",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · 划分子网与 CIDR 最长匹配",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "VLSM 256 地址空间逐级切片",
    anim2Title: "路由器最长前缀匹配（LPM）查表",
  },
  ch04_02: {
    kuroseRef: "Kurose & Ross §6.4.2 ARP & Datagram Walkthrough",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · ARP 解析与跨网段转发",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "ARP 广播请求与单播缓存学习",
    anim2Title: "三跳转发：IP 不变 · MAC 逐跳改写",
  },
  ch04_03: {
    kuroseRef: "Kurose & Ross §5.6 ICMP & Traceroute TTL Expiration",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "Harvard CS145 / 湖科大 · 路由环路与 TTL",
    uniUrl: "https://github.com/Harvard-CS145/routing",
    anim1Title: "路由环路乒乓死循环与 TTL 归零",
    anim2Title: "修复转发表：最短路径与 ICMP 探测",
  },
  ch04_04: {
    kuroseRef: "Kurose & Ross §5.2 RIP vs OSPF Routing",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · RIP 计数到无穷与 OSPF",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "链路断开：RIP 环路 vs 毒性逆转",
    anim2Title: "OSPF LSA 全网洪泛构建拓扑库",
  },
  ch04_05: {
    kuroseRef: "Kurose & Ross §4.2 Router Static Forwarding",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "Packet Tracer / GNS3 · 静态路由与 Ping",
    uniUrl: "https://github.com/Harvard-CS145/routing",
    anim1Title: "端口 no shutdown 激活与直连路由",
    anim2Title: "静态路由指向下一跳与 Ping 往返",
  },
  ch04_06: {
    kuroseRef: "Kurose & Ross §5.3 OSPF Hierarchical Routing & CIDR Aggregation",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "408 考研 / 华为 HCIP · OSPF 多区域与 Null0 防环",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "ABR 超网聚合压缩核心路由表",
    anim2Title: "Null0 黑洞路由阻断默认路由环路",
  },
  ch05_01: {
    kuroseRef: "Kurose & Ross §3.4 Go-Back-N & Selective Repeat",
    kuroseUrl: "https://www.eecis.udel.edu/~amer/450/TransportApplets/GBNOLD/GBNindex.html",
    uniRef: "湖科大教书匠 · 停止等待 / GBN / 选择重传",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "停等空等 vs GBN 流水线回退重传",
    anim2Title: "选择重传 SR：乱序缓存与精准补发",
  },
  ch05_02: {
    kuroseRef: "Kurose & Ross §3.5.6 TCP Connection Management",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · TCP 三次握手与四次挥手",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "三次握手同步 ISN 与建连状态",
    anim2Title: "四次挥手半关闭与 2MSL 保护",
  },
  ch05_03: {
    kuroseRef: "Kurose & Ross §3.7 TCP Congestion Control",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · 慢开始、拥塞避免与快恢复",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "慢开始指数翻倍与拥塞避免线性增",
    anim2Title: "RTO 打回 cwnd=1 vs 3-ACK 快恢复",
  },
  ch05_04: {
    kuroseRef: "Kurose & Ross §3.3 UDP vs TCP & HOL Blocking",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "CMU 15-441 · Real-Time Streaming",
    uniUrl: "https://computer-networks.github.io/15-441-fa25/",
    anim1Title: "TCP 队头阻塞：后到帧被死锁等待",
    anim2Title: "UDP 实时流：跳过丢帧低延迟直达",
  },
  ch05_05: {
    kuroseRef: "Kurose & Ross · Wireshark Lab: TCP",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/wireshark.php",
    uniRef: "Stanford CS144 · Packet Capture & RTO",
    uniUrl: "https://cs144.github.io/",
    anim1Title: "Wireshark 抓包探针与 MSS 协商",
    anim2Title: "仅 1 个 Dup ACK → 触发 RTO 超时重传",
  },
  ch05_06: {
    kuroseRef: "RFC 7323 · TCP Extensions for High Performance (Window Scale)",
    kuroseUrl: "https://cs144.github.io/",
    uniRef: "CMU 15-441 · Long Fat Networks (LFN) & BDP",
    uniUrl: "https://computer-networks.github.io/15-441-fa25/",
    anim1Title: "64KB 经典窗口在跨洋链路空等瓶颈",
    anim2Title: "Window Scale 移位扩展填满 BDP 管道",
  },
  ch06_01: {
    kuroseRef: "Kurose & Ross §2.4 DNS Directory Service",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · DNS 递归与迭代查询",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "根 → 顶级 → 权威 DNS 树状迭代查询",
    anim2Title: "本地 DNS TTL 缓存命中极速返回",
  },
  ch06_02: {
    kuroseRef: "Kurose & Ross §2.2 HTTP Delay Estimation",
    kuroseUrl: "https://netresearch.snnu.edu.cn/Resource/Applet.htm",
    uniRef: "Stanford CS144 · HTTP/1.0 vs HTTP/2",
    uniUrl: "https://cs144.github.io/",
    anim1Title: "HTTP/1.0 串行逐个建连加载资源",
    anim2Title: "HTTP/2 单连接多路复用并发分帧",
  },
  ch06_03: {
    kuroseRef: "Kurose & Ross §4.3.4 DHCP DORA Protocol",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/interactive/",
    uniRef: "湖科大教书匠 · DHCP 动态主机配置与中继",
    uniUrl: "https://www.bilibili.com/video/BV1c4411d7jb/",
    anim1Title: "无中继：Discover 广播被路由器拦截",
    anim2Title: "开启 DHCP Relay：DORA 四步贯通",
  },
  ch06_04: {
    kuroseRef: "Kurose & Ross · Wireshark Labs: DNS & HTTP",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/wireshark.php",
    uniRef: "UC Berkeley CS168 · Application Diagnostics",
    uniUrl: "https://textbook.cs168.io/",
    anim1Title: "DNS 跨网误查返回 NXDOMAIN (RCODE=3)",
    anim2Title: "反向代理上游失联返回 HTTP 502",
  },
  ch07_01: {
    kuroseRef: "Kurose & Ross §8.2 Cryptography (AES & RSA)",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "Stanford CS144 · Hybrid Digital Envelope",
    uniUrl: "https://cs144.github.io/",
    anim1Title: "明文窃听风险 vs 纯 RSA 算力瓶颈",
    anim2Title: "混合数字信封：AES 锁正文 + RSA 锁密钥",
  },
  ch07_02: {
    kuroseRef: "Kurose & Ross §8.3 Digital Signatures & CA",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "UC Berkeley CS168 · PKI Trust Chain",
    uniUrl: "https://textbook.cs168.io/",
    anim1Title: "SHA-256 摘要签名与 1 比特篡改告警",
    anim2Title: "权威 CA 证书验签防中间人冒充",
  },
  ch07_03: {
    kuroseRef: "Kurose & Ross §8.9 Firewalls & SYN Cookie",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "CMU 15-441 · ACL & SYN Flood Defense",
    uniUrl: "https://computer-networks.github.io/15-441-fa25/",
    anim1Title: "ACL 规则顺序：首命中原则拦截演示",
    anim2Title: "SYN Flood 队列溢出 vs SYN Cookie",
  },
  ch07_04: {
    kuroseRef: "Kurose & Ross §6.4.3 A Day in the Life of a Web Request",
    kuroseUrl: "https://gaia.cs.umass.edu/kurose_ross/",
    uniRef: "Stanford CS144 · Lab 7 Full Stack",
    uniUrl: "https://cs144.github.io/",
    anim1Title: "Web 请求的一生：DHCP → DNS → TCP → HTTP",
    anim2Title: "全栈协同：带宽/丢包/加密权衡全景",
  },
};

function DeviceNode({
  x,
  y,
  label,
  sub,
  kind,
  highlight,
}: {
  x: number;
  y: number;
  label: string;
  sub?: string;
  kind: "host" | "router" | "switch" | "server" | "cloud";
  highlight?: "amber" | "emerald" | "rose" | "sky";
}) {
  const stroke =
    highlight === "emerald"
      ? "#34d399"
      : highlight === "rose"
        ? "#fb7185"
        : highlight === "sky"
          ? "#38bdf8"
          : highlight === "amber"
            ? "#fbbf24"
            : "#52525b";
  return (
    <g transform={`translate(${x}, ${y})`}>
      {kind === "router" ? (
        <>
          <circle r="21" fill="#18181b" stroke={stroke} strokeWidth="2" />
          <path d="M -9 -4 L 9 -4 M 5 -8 L 9 -4 L 5 0 M 9 4 L -9 4 M -5 0 L -9 4 L -5 8" stroke={stroke} strokeWidth="1.5" fill="none" />
        </>
      ) : kind === "switch" ? (
        <>
          <rect x="-26" y="-15" width="52" height="30" rx="6" fill="#18181b" stroke={stroke} strokeWidth="2" />
          <path d="M -14 -5 L 14 -5 M 10 -8 L 14 -5 L 10 -2 M 14 5 L -14 5 M -10 2 L -14 5 L -10 8" stroke={stroke} strokeWidth="1.5" fill="none" />
        </>
      ) : kind === "server" ? (
        <>
          <rect x="-22" y="-18" width="44" height="36" rx="5" fill="#18181b" stroke={stroke} strokeWidth="2" />
          <line x1="-14" y1="-7" x2="14" y2="-7" stroke={stroke} strokeWidth="1.5" />
          <line x1="-14" y1="2" x2="14" y2="2" stroke={stroke} strokeWidth="1.5" />
          <circle cx="-10" cy="10" r="2" fill={stroke} />
        </>
      ) : kind === "cloud" ? (
        <ellipse rx="32" ry="19" fill="#18181b" stroke={stroke} strokeWidth="1.8" strokeDasharray="4 2" />
      ) : (
        <>
          <rect x="-22" y="-16" width="44" height="26" rx="4" fill="#18181b" stroke={stroke} strokeWidth="2" />
          <line x1="-10" y1="15" x2="10" y2="15" stroke={stroke} strokeWidth="2" />
          <line x1="0" y1="10" x2="0" y2="15" stroke={stroke} strokeWidth="2" />
        </>
      )}
      <text y="33" textAnchor="middle" className="fill-zinc-100 font-mono text-[10px] font-semibold">
        {label}
      </text>
      {sub ? (
        <text y="44" textAnchor="middle" className="fill-zinc-400 font-mono text-[8.5px]">
          {sub}
        </text>
      ) : null}
    </g>
  );
}

function PacketPill({
  x,
  y,
  text,
  color,
}: {
  x: number;
  y: number;
  text: string;
  color: string;
}) {
  const w = Math.max(46, text.length * 6.5 + 14);
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        x={-w / 2}
        y="-11"
        width={w}
        height="22"
        rx="5"
        fill="#09090b"
        stroke={color}
        strokeWidth="1.6"
      />
      <text y="3.5" textAnchor="middle" fill={color} className="font-mono text-[9.5px] font-semibold">
        {text}
      </text>
    </g>
  );
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function renderVisualAnimation({
  topicKey,
  animIdx,
  p,
  passed,
}: {
  topicKey: string;
  animIdx: 0 | 1;
  p: number; // 0.0 -> 1.0
  passed: boolean;
}) {
  // 1. 电路交换 vs 分组交换 / 存储转发流水线
  if (topicKey === "ch01_01") {
    if (animIdx === 0) {
      const setupDone = p >= 0.25;
      const circuitP = Math.max(0, (p - 0.25) / 0.75);
      return (
        <svg viewBox="0 0 680 220" className="w-full">
          <text x="20" y="24" className="fill-sky-400 font-mono text-[11px] font-semibold">
            轨道 A：电路交换（先建连预留带宽，再整块连续发送）
          </text>
          <line x1="70" y1="62" x2="610" y2="62" stroke={setupDone ? "#38bdf8" : "#3f3f46"} strokeWidth={setupDone ? 4 : 2} strokeDasharray={setupDone ? undefined : "4 4"} />
          <DeviceNode x={70} y={62} label="Host A" kind="host" highlight="sky" />
          <DeviceNode x={250} y={62} label="交换机 S1" kind="switch" highlight={setupDone ? "sky" : undefined} />
          <DeviceNode x={430} y={62} label="交换机 S2" kind="switch" highlight={setupDone ? "sky" : undefined} />
          <DeviceNode x={610} y={62} label="Host B" kind="host" highlight="sky" />
          {!setupDone ? (
            <PacketPill x={lerp(95, 585, p / 0.25)} y={42} text="建立电路信令..." color="#fbbf24" />
          ) : (
            <rect x={95} y={56} width={lerp(0, 490, circuitP)} height={12} rx="4" fill="#38bdf8" fillOpacity="0.55" />
          )}

          <text x="20" y="132" className="fill-amber-300 font-mono text-[11px] font-semibold">
            轨道 B：分组交换（无需建连，切分分组流水线并发）
          </text>
          <line x1="70" y1="168" x2="610" y2="168" stroke="#3f3f46" strokeWidth="2.5" />
          <DeviceNode x={70} y={168} label="Host A" kind="host" highlight="amber" />
          <DeviceNode x={250} y={168} label="Router R1" kind="router" highlight="amber" />
          <DeviceNode x={430} y={168} label="Router R2" kind="router" highlight="amber" />
          <DeviceNode x={610} y={168} label="Host B" kind="host" highlight="emerald" />
          {[0, 1, 2].map((i) => {
            const local = (p * 1.4 - i * 0.22);
            if (local < 0 || local > 1) return null;
            const x = lerp(95, 585, local);
            const colors = ["#fbbf24", "#34d399", "#a78bfa"];
            return <PacketPill key={i} x={x} y={146} text={`Pkt ${i + 1}`} color={colors[i]} />;
          })}
        </svg>
      );
    }
    // Anim 2: 存储转发流水线缓存细节
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          存储转发流水线：首部(H) + 载荷(Data) 多链路同时忙碌
        </text>
        <line x1="80" y1="105" x2="600" y2="105" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={80} y={105} label="源主机 A" sub="切分 3 组" kind="host" highlight="amber" />
        <DeviceNode x={255} y={105} label="R1 存储转发" sub="整包收齐再发" kind="router" highlight="sky" />
        <DeviceNode x={430} y={105} label="R2 存储转发" sub="查表转发" kind="router" highlight="sky" />
        <DeviceNode x={600} y={105} label="目的主机 B" sub="重组报文" kind="host" highlight="emerald" />
        {[0, 1, 2].map((i) => {
          const t = Math.max(0, Math.min(1, p * 1.35 - i * 0.2));
          if (t <= 0 || t >= 1) return null;
          return <PacketPill key={i} x={lerp(105, 575, t)} y={72 + (i % 2) * 18} text={`H|Pkt${i + 1}`} color={["#fbbf24", "#38bdf8", "#34d399"][i]} />;
        })}
        <rect x="20" y="176" width="640" height="28" rx="6" fill="#18181b" stroke="#27272a" />
        <text x="340" y="194" textAnchor="middle" className="fill-zinc-300 font-mono text-[10px]">
          {p < 0.33 ? "阶段 1：Pkt 1 正在链路 A→R1 传输，R1 缓存接收" : p < 0.66 ? "阶段 2：Pkt 1 发往 R2 的同时，Pkt 2 已在 A→R1 并行发送！" : "阶段 3：流水线满载，Pkt 1/2/3 连续抵达目的主机 B"}
        </text>
      </svg>
    );
  }

  // 2. 四大时延与 BDP 管道
  if (topicKey === "ch01_02") {
    if (animIdx === 0) {
      const x = p < 0.3 ? lerp(85, 290, p / 0.3) : p < 0.55 ? 315 : lerp(340, 590, (p - 0.55) / 0.45);
      return (
        <svg viewBox="0 0 680 220" className="w-full">
          <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
            端到端四大时延接力：d_trans → d_prop → d_queue → 抵达
          </text>
          <line x1="80" y1="105" x2="600" y2="105" stroke="#3f3f46" strokeWidth="3" />
          <DeviceNode x={80} y={105} label="发送主机" sub="d_trans = L/R" kind="host" highlight="amber" />
          <DeviceNode x={315} y={105} label="路由器队列" sub={passed ? "排队稳定" : "拥塞排队!"} kind="router" highlight={passed ? "emerald" : "rose"} />
          <DeviceNode x={600} y={105} label="接收主机" sub="d_prop = d/v" kind="host" highlight="sky" />
          {/* Queue buffer bars */}
          <rect x="275" y="45" width="80" height="18" rx="4" fill="#18181b" stroke="#3f3f46" />
          <rect x="278" y="48" width={passed ? 26 : 72} height="12" rx="2" fill={passed ? "#34d399" : "#fb7185"} />
          <text x="315" y="38" textAnchor="middle" className="fill-zinc-400 font-mono text-[9px]">
            输出队列占用 ({passed ? "a < 0.85" : "a → 1 拥塞"})
          </text>
          <PacketPill x={x} y={80} text={p < 0.3 ? "发送+传播" : p < 0.55 ? "队列等待" : "光纤飞驰"} color={p < 0.55 && !passed ? "#fb7185" : "#fbbf24"} />
        </svg>
      );
    }
    // BDP Pipe
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-sky-400 font-mono text-[11px] font-semibold">
          带宽时延积 BDP = R × d_prop：链路“管道”中同时容纳的比特流总量
        </text>
        <rect x="110" y="72" width="460" height="56" rx="10" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
        <rect x="114" y="76" width={lerp(20, 452, p)} height="48" rx="7" fill="#38bdf8" fillOpacity="0.28" />
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const bx = 135 + ((i * 75 + p * 440) % 420);
          return <circle key={i} cx={bx} cy={100} r="5" fill="#fbbf24" />;
        })}
        <DeviceNode x={70} y={100} label="网卡 TX" sub="带宽 R" kind="host" highlight="amber" />
        <DeviceNode x={610} y={100} label="接收 RX" sub="长度 d_prop" kind="host" highlight="emerald" />
        <text x="340" y="164" textAnchor="middle" className="fill-zinc-300 font-mono text-[10px]">
          管道越粗（R 越大）且越长（d_prop 越大），同一时刻飞在光纤中的比特越多
        </text>
      </svg>
    );
  }

  // 3. 分层封装与 IP 分片
  if (topicKey === "ch01_03") {
    if (animIdx === 0) {
      const stage = Math.min(3, Math.floor(p * 4));
      return (
        <svg viewBox="0 0 680 220" className="w-full">
          <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
            自顶向下逐层封装：应用数据 → 运输段 → IP 数据报 → 以太网帧
          </text>
          {/* Layer stack */}
          {["应用层 Data", "运输层 +H_trans", "网络层 +H_IP (20B)", "链路层 +MAC头 +FCS尾"].map((lbl, idx) => (
            <g key={lbl} transform={`translate(50, ${44 + idx * 38})`}>
              <rect width="175" height="28" rx="5" fill={idx <= stage ? "#27272a" : "#18181b"} stroke={idx === stage ? "#fbbf24" : "#3f3f46"} />
              <text x="87" y="18" textAnchor="middle" className={`font-mono text-[10px] ${idx === stage ? "fill-amber-300 font-bold" : "fill-zinc-300"}`}>
                {lbl}
              </text>
            </g>
          ))}
          {/* Growing PDU visual */}
          <g transform="translate(275, 92)">
            {stage >= 3 ? <rect x="0" y="0" width="56" height="36" rx="4" fill="#a78bfa" fillOpacity="0.25" stroke="#a78bfa" /> : null}
            {stage >= 3 ? <text x="28" y="22" textAnchor="middle" className="fill-violet-300 font-mono text-[9px]">MAC头</text> : null}
            {stage >= 2 ? <rect x="58" y="0" width="54" height="36" rx="4" fill="#38bdf8" fillOpacity="0.25" stroke="#38bdf8" /> : null}
            {stage >= 2 ? <text x="85" y="22" textAnchor="middle" className="fill-sky-300 font-mono text-[9px]">IP头</text> : null}
            {stage >= 1 ? <rect x="114" y="0" width="54" height="36" rx="4" fill="#34d399" fillOpacity="0.25" stroke="#34d399" /> : null}
            {stage >= 1 ? <text x="141" y="22" textAnchor="middle" className="fill-emerald-300 font-mono text-[9px]">TCP/UDP</text> : null}
            <rect x="170" y="0" width="130" height="36" rx="4" fill="#fbbf24" fillOpacity="0.25" stroke="#fbbf24" />
            <text x="235" y="22" textAnchor="middle" className="fill-amber-300 font-mono text-[10px] font-bold">应用载荷 D</text>
            {stage >= 3 ? <rect x="302" y="0" width="44" height="36" rx="4" fill="#a78bfa" fillOpacity="0.25" stroke="#a78bfa" /> : null}
            {stage >= 3 ? <text x="324" y="22" textAnchor="middle" className="fill-violet-300 font-mono text-[9px]">FCS</text> : null}
          </g>
        </svg>
      );
    }
    // Anim 2: MTU 分片
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-rose-300 font-mono text-[11px] font-semibold">
          MTU 瓶颈切片演示：若 IP 包长超过 MTU，网关必须切分并重复附加首部
        </text>
        <line x1="80" y1="108" x2="600" y2="108" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={80} y={108} label="源主机" kind="host" highlight="amber" />
        <DeviceNode x={340} y={108} label="MTU 网关" sub={passed ? "L_IP ≤ MTU 直通" : "触发 IP 分片!"} kind="router" highlight={passed ? "emerald" : "rose"} />
        <DeviceNode x={600} y={108} label="目的主机" kind="host" highlight="sky" />
        {p < 0.48 ? (
          <PacketPill x={lerp(105, 315, p / 0.48)} y={82} text="IP 大报文" color="#fbbf24" />
        ) : passed ? (
          <PacketPill x={lerp(365, 575, (p - 0.48) / 0.52)} y={82} text="整帧直通 (1片)" color="#34d399" />
        ) : (
          <>
            <PacketPill x={lerp(365, 575, (p - 0.48) / 0.52)} y={66} text="分片1 (MF=1)" color="#fb7185" />
            <PacketPill x={lerp(350, 560, Math.max(0, (p - 0.55) / 0.45))} y={92} text="分片2 (MF=0)" color="#fb923c" />
          </>
        )}
      </svg>
    );
  }

  // 4. 第2章 物理层（编码 / QAM / 香农）
  if (topicKey.startsWith("ch02")) {
    if (animIdx === 0) {
      // 波形 / 星座扫描
      const scanX = lerp(40, 640, p);
      return (
        <svg viewBox="0 0 680 220" className="w-full">
          <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
            {topicKey === "ch02_01" ? "基带示波器：NRZ 长连0平线失步 vs 曼彻斯特中央跳变自同步" : topicKey === "ch02_02" ? "QAM 星座图：信号点随信道高斯噪声随机抖动" : "奈氏采样窗：码元速率 ≤ 2W 时无码间串扰"}
          </text>
          {/* NRZ */}
          <text x="36" y="64" className="fill-rose-400 font-mono text-[9.5px]">NRZ</text>
          <polyline points="70,74 140,74 140,54 210,54 210,74 560,74" fill="none" stroke="#fb7185" strokeWidth="2" />
          <text x="410" y="66" className="fill-rose-300 font-mono text-[9px]">← 长连 0 无跳变，锁相环漂移!</text>
          {/* Manchester */}
          <text x="36" y="138" className="fill-emerald-400 font-mono text-[9.5px]">曼彻斯特</text>
          <polyline
            points="70,124 105,124 105,148 140,148 140,124 175,124 175,148 210,148 210,124 245,124 245,148 280,148 280,124 315,124 315,148 350,148 350,124 385,124 385,148 420,148 420,124 455,124 455,148 490,148 490,124 525,124 525,148 560,148"
            fill="none"
            stroke="#34d399"
            strokeWidth="2"
          />
          <line x1={scanX} y1="42" x2={scanX} y2="170" stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="3 3" />
          <text x="340" y="195" textAnchor="middle" className="fill-zinc-400 font-mono text-[10px]">
            示波器同步扫描游标 · 每比特周期中央强制跳变提供时钟边沿
          </text>
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-sky-400 font-mono text-[11px] font-semibold">
          物理信道传输与判决：信号功率 S 与噪声 N 决定可用调制阶数与香农极限
        </text>
        <line x1="80" y1="108" x2="600" y2="108" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={80} y={108} label="发射机 TX" sub="调制映射" kind="host" highlight="amber" />
        <DeviceNode x={340} y={108} label="AWGN 信道" sub={passed ? "SNR 充裕" : "噪声干扰"} kind="cloud" highlight={passed ? "emerald" : "rose"} />
        <DeviceNode x={600} y={108} label="接收机 RX" sub="采样判决" kind="host" highlight="sky" />
        <PacketPill x={lerp(110, 570, p)} y={80} text={passed ? "高信噪比准确判决" : "格点越界发生误码!"} color={passed ? "#34d399" : "#fb7185"} />
      </svg>
    );
  }

  // 5. 第3章 帧与差错/CSMA-CD/交换机/Trunk
  if (topicKey === "ch03_01" || topicKey === "ch03_02") {
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {topicKey === "ch03_01"
            ? animIdx === 0
              ? "发送端硬件扫描：连续 5 个 1 后强制插入填充 0"
              : "接收端透明还原：识别 Flag(01111110) 并剔除填充 0"
            : animIdx === 0
              ? "发送端：数据 D(x) 左移 r 位模 2 除 G(x) 生成 FCS 帧尾"
              : "接收端：模 2 除法检验整帧，余数非零即刻丢弃"}
        </text>
        <line x1="90" y1="110" x2="590" y2="110" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={90} y={110} label="发送方 NIC" kind="host" highlight="amber" />
        <DeviceNode x={340} y={110} label="物理比特信道" sub={passed ? "传输正常" : "伪造定界/干扰"} kind="cloud" highlight={passed ? "sky" : "rose"} />
        <DeviceNode x={590} y={110} label="接收方 NIC" kind="host" highlight={passed ? "emerald" : "rose"} />
        <PacketPill
          x={lerp(120, 560, p)}
          y={76}
          text={topicKey === "ch03_01" ? (passed ? "011111[0]10 透明成帧" : "01111110 误判提前截断!") : passed ? "Data + FCS (余数=0)" : "1比特翻转 (余数≠0)"}
          color={passed ? "#34d399" : "#fb7185"}
        />
      </svg>
    );
  }

  if (topicKey === "ch03_03") {
    // CSMA/CD 真实总线碰撞波传播动画
    const waveA = p < 0.5 ? lerp(95, 340, p / 0.5) : lerp(340, 95, (p - 0.5) / 0.5);
    const waveB = p < 0.5 ? lerp(585, 340, p / 0.5) : lerp(340, 585, (p - 0.5) / 0.5);
    const collided = p >= 0.45 && p <= 0.72;
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {animIdx === 0 ? "CSMA/CD 总线碰撞：A、B 信号在 τ 内相撞，经 2τ 传回碰撞" : "最小帧长保护：L ≥ 2τR 确保发送完毕前必定检测到碰撞"}
        </text>
        <line x1="70" y1="115" x2="610" y2="115" stroke={collided ? "#fb7185" : "#52525b"} strokeWidth="5" />
        <DeviceNode x={90} y={115} label="站点 A" sub="t=0 发帧" kind="host" highlight="amber" />
        <DeviceNode x={590} y={115} label="站点 B" sub="t<τ 发帧" kind="host" highlight="sky" />
        <circle cx={waveA} cy={115} r="8" fill={p < 0.5 ? "#fbbf24" : "#fb7185"} />
        <circle cx={waveB} cy={115} r="8" fill={p < 0.5 ? "#38bdf8" : "#fb7185"} />
        {collided ? (
          <PacketPill x={340} y={66} text="⚡ 发生碰撞! 发送 Jam 强化信号" color="#fb7185" />
        ) : (
          <PacketPill x={340} y={66} text={p < 0.45 ? "电磁波沿总线双向传播..." : passed ? "边发边听及时中止，指数退避重传" : "帧过短已发完，漏检碰撞!"} color={p < 0.45 ? "#38bdf8" : passed ? "#34d399" : "#fb7185"} />
        )}
      </svg>
    );
  }

  if (topicKey === "ch03_04" || topicKey === "ch03_05") {
    const isFlood = animIdx === 0;
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {topicKey === "ch03_05"
            ? isFlood
              ? "Access 口去标签 / Trunk 口附加 IEEE 802.1Q (4B Tag)"
              : "跨交换机干道复用：VLAN 10 与 VLAN 20 逻辑彻底隔离"
            : isFlood
              ? "未知目的 MAC：交换机记录源 MAC 后向同 VLAN 端口泛洪"
              : "命中 MAC 转发表：点对点单播直通，不干扰其他 VLAN 主机"}
        </text>
        <line x1="90" y1="65" x2="310" y2="112" stroke="#3f3f46" strokeWidth="2.2" />
        <line x1="90" y1="160" x2="310" y2="112" stroke="#3f3f46" strokeWidth="2.2" />
        <line x1="310" y1="112" x2="580" y2="65" stroke="#38bdf8" strokeWidth="2.5" />
        <line x1="310" y1="112" x2="580" y2="160" stroke="#3f3f46" strokeWidth="2.2" />
        <DeviceNode x={90} y={65} label="PC-A (V10)" kind="host" highlight="amber" />
        <DeviceNode x={90} y={160} label="PC-C (V20)" kind="host" />
        <DeviceNode x={310} y={112} label={topicKey === "ch03_05" ? "SW1 (Trunk g0/24)" : "L2 Switch"} sub="学习源 MAC 表" kind="switch" highlight="sky" />
        <DeviceNode x={580} y={65} label="PC-B (V10)" kind="host" highlight="emerald" />
        <DeviceNode x={580} y={160} label="PC-D (V20)" kind="host" />
        {p < 0.45 ? (
          <PacketPill x={lerp(110, 290, p / 0.45)} y={lerp(65, 108, p / 0.45)} text="A→B (VLAN 10)" color="#fbbf24" />
        ) : (
          <PacketPill x={lerp(330, 560, (p - 0.45) / 0.55)} y={lerp(108, 65, (p - 0.45) / 0.55)} text={topicKey === "ch03_05" ? "802.1Q Tag=10" : isFlood ? "同 VLAN 泛洪" : "单播直通"} color="#34d399" />
        )}
      </svg>
    );
  }

  // 6. 第4章 网络层（CIDR / 跨跳转发 / 环路 / RIP-OSPF / 静态路由）
  if (topicKey === "ch04_02" || topicKey === "ch04_03" || topicKey === "ch04_05" || topicKey === "ch04_01" || topicKey === "ch04_04") {
    const isLoop = (topicKey === "ch04_03" || topicKey === "ch04_04") && !passed && animIdx === 0;
    const pktX = isLoop
      ? p < 0.35
        ? lerp(95, 255, p / 0.35)
        : p < 0.65
          ? lerp(255, 425, (p - 0.35) / 0.3)
          : lerp(425, 255, (p - 0.65) / 0.35)
      : lerp(95, 585, p);
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {topicKey === "ch04_02"
            ? animIdx === 0
              ? "ARP 广播解析默认网关 R1 的 MAC 地址"
              : "跨三跳转发：IP 首部恒定不变 · 帧头 MAC 每跳彻底改写"
            : isLoop
              ? "路由环路警告：R1 ↔ R2 互相踢皮球直至 TTL 减为 0 丢弃！"
              : "网络层拓扑转发：路由器查表转发，TTL 逐跳减 1 直达目的主机"}
        </text>
        <line x1="80" y1="112" x2="600" y2="112" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={80} y={112} label="H1 (源)" sub="192.168.1.10" kind="host" highlight="amber" />
        <DeviceNode x={255} y={112} label="Router R1" sub="查表转发" kind="router" highlight={isLoop ? "rose" : "sky"} />
        <DeviceNode x={425} y={112} label="Router R2" sub={isLoop ? "环路回指!" : "下一跳"} kind="router" highlight={isLoop ? "rose" : "sky"} />
        <DeviceNode x={600} y={112} label="H2 (目的)" sub="172.16.1.10" kind="host" highlight="emerald" />
        <PacketPill
          x={pktX}
          y={76}
          text={isLoop ? `环路折返 TTL=${Math.max(0, Math.floor(4 - p * 4))}` : p < 0.33 ? "Hop 1: MAC A→R1" : p < 0.66 ? "Hop 2: MAC R1→R2" : "Hop 3: MAC R2→H2"}
          color={isLoop ? "#fb7185" : "#34d399"}
        />
      </svg>
    );
  }

  // 7. 第5章 运输层（ARQ / 握手 / 拥塞控制 / UDP / Wireshark）
  if (topicKey === "ch05_01") {
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {animIdx === 0 ? "流水线滑动窗口：连续发送多帧，丢包时 GBN 全部回退" : "选择重传 SR：接收端缓存乱序帧 #2/#3，仅精准补发丢失帧 #1"}
        </text>
        <DeviceNode x={85} y={110} label="发送窗口 W_s" kind="host" highlight="amber" />
        <DeviceNode x={595} y={110} label="接收窗口 W_r" kind="host" highlight="emerald" />
        <line x1="115" y1="110" x2="565" y2="110" stroke="#3f3f46" strokeWidth="2.5" />
        {[0, 1, 2].map((i) => {
          const isLost = i === 1 && p < 0.6;
          const x = isLost ? lerp(130, 340, Math.min(1, p * 2)) : lerp(130, 550, Math.max(0, p * 1.2 - i * 0.12));
          return (
            <PacketPill
              key={i}
              x={x}
              y={70 + i * 26}
              text={isLost ? `seq=1 途中丢包 ✕` : i === 1 ? `精准重传 seq=1` : `DATA seq=${i}`}
              color={isLost ? "#fb7185" : i === 1 ? "#34d399" : "#38bdf8"}
            />
          );
        })}
      </svg>
    );
  }

  if (topicKey === "ch05_02") {
    const isHandshake = animIdx === 0;
    const step = Math.min(2, Math.floor(p * 3));
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {isHandshake ? "TCP 三次握手建连：双向同步初始序号 ISN" : "TCP 四次挥手释放：主动关闭方等待 2MSL 清除迷途报文"}
        </text>
        <line x1="120" y1="115" x2="560" y2="115" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={110} y={115} label="Client" sub={isHandshake ? (step === 0 ? "SYN_SENT" : "ESTABLISHED") : "TIME_WAIT 2MSL"} kind="host" highlight="amber" />
        <DeviceNode x={570} y={115} label="Server" sub={isHandshake ? (step < 2 ? "SYN_RCVD" : "ESTABLISHED") : "CLOSE_WAIT"} kind="server" highlight="sky" />
        {isHandshake ? (
          <PacketPill
            x={step === 1 ? lerp(530, 150, (p * 3) % 1) : lerp(150, 530, (p * 3) % 1)}
            y={78}
            text={step === 0 ? "① SYN=1, seq=100 →" : step === 1 ? "← ② SYN+ACK, seq=300, ack=101" : "③ ACK=1, ack=301 →"}
            color={step === 0 ? "#fbbf24" : step === 1 ? "#38bdf8" : "#34d399"}
          />
        ) : (
          <PacketPill
            x={step === 1 ? lerp(530, 150, (p * 3) % 1) : lerp(150, 530, (p * 3) % 1)}
            y={78}
            text={step === 0 ? "FIN=1 →" : step === 1 ? "← ACK + FIN" : "ACK → 等待 2MSL"}
            color="#a78bfa"
          />
        )}
      </svg>
    );
  }

  if (topicKey === "ch05_03" || topicKey === "ch05_04" || topicKey === "ch05_05") {
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {topicKey === "ch05_04"
            ? animIdx === 0
              ? "TCP 队头阻塞：第 10 帧丢失导致后续 11/12 帧被缓存锁死"
              : "UDP 无阻塞直达：忽略丢失帧，11/12 帧立即送达播放器"
            : topicKey === "ch05_05"
              ? "Wireshark 抓包取证：#5 仅收到 1 个 Dup ACK → #6 发生 RTO 超时重传"
              : animIdx === 0
                ? "TCP 拥塞窗口：慢开始指数探测 → 拥塞避免线性爬坡"
                : "3-ACK 快恢复（锯齿高位滑行）vs RTO 超时打回 cwnd=1"}
        </text>
        <line x1="90" y1="115" x2="590" y2="115" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={90} y={115} label="发送端" kind="host" highlight="amber" />
        <DeviceNode x={340} y={115} label="瓶颈路由器" sub={passed ? "流量平滑" : "队列丢包"} kind="router" highlight={passed ? "emerald" : "rose"} />
        <DeviceNode x={590} y={115} label="接收端" kind="host" highlight="sky" />
        <PacketPill
          x={lerp(120, 560, p)}
          y={80}
          text={topicKey === "ch05_04" ? (animIdx === 0 ? "帧10重传等待中(卡顿)" : "帧11/12实时直达") : "TCP 段流水线与 ACK 时钟"}
          color={passed ? "#34d399" : "#fbbf24"}
        />
      </svg>
    );
  }

  // 8. 第6章 应用层（DNS / HTTP / DHCP / Wireshark）
  if (topicKey === "ch06_01") {
    const isHit = animIdx === 1 || passed;
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {isHit ? "TTL 缓存命中：本地 DNS 毫秒级直接返回 IP" : "迭代解析链路：Local DNS 依次询问 根(.) → 顶级(.edu) → 权威 DNS"}
        </text>
        <line x1="80" y1="120" x2="240" y2="120" stroke="#38bdf8" strokeWidth="2.5" />
        <line x1="240" y1="120" x2="430" y2="62" stroke="#3f3f46" strokeWidth="2" />
        <line x1="240" y1="120" x2="430" y2="120" stroke="#3f3f46" strokeWidth="2" />
        <line x1="240" y1="120" x2="430" y2="176" stroke="#3f3f46" strokeWidth="2" />
        <DeviceNode x={80} y={120} label="Client" kind="host" highlight="amber" />
        <DeviceNode x={240} y={120} label="Local DNS" sub={isHit ? "缓存命中!" : "代理迭代"} kind="server" highlight="sky" />
        <DeviceNode x={450} y={62} label="Root DNS (.)" kind="server" />
        <DeviceNode x={450} y={120} label="TLD DNS (.edu)" kind="server" />
        <DeviceNode x={450} y={176} label="权威 DNS" kind="server" highlight="emerald" />
        {isHit ? (
          <PacketPill x={p < 0.5 ? lerp(105, 215, p * 2) : lerp(215, 105, (p - 0.5) * 2)} y={92} text={p < 0.5 ? "查询域名" : "缓存命中 2ms!"} color="#34d399" />
        ) : (
          <PacketPill x={lerp(260, 425, (p * 3) % 1)} y={p < 0.33 ? 90 : p < 0.66 ? 120 : 150} text={p < 0.33 ? "问 Root" : p < 0.66 ? "问 TLD" : "问权威 DNS"} color="#fbbf24" />
        )}
      </svg>
    );
  }

  if (topicKey === "ch06_02") {
    const isH2 = animIdx === 1 || passed;
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {isH2 ? "HTTP/2 多路复用：单条 TCP 连接并发交错传输多个资源流" : "HTTP/1.0 非持久连接：每张图片都要重新握手建连，串行阻塞"}
        </text>
        <line x1="90" y1="115" x2="590" y2="115" stroke={isH2 ? "#34d399" : "#3f3f46"} strokeWidth={isH2 ? 4 : 2.5} />
        <DeviceNode x={90} y={115} label="浏览器" kind="host" highlight="amber" />
        <DeviceNode x={590} y={115} label="Web 服务器" kind="server" highlight="sky" />
        {isH2 ? (
          [0, 1, 2].map((i) => (
            <PacketPill key={i} x={lerp(130, 550, Math.min(1, p * 1.2 - i * 0.08))} y={68 + i * 24} text={`Stream ${i + 1} (并发)`} color={["#34d399", "#38bdf8", "#fbbf24"][i]} />
          ))
        ) : (
          <PacketPill x={lerp(130, 550, (p * 3) % 1)} y={86} text={`串行请求资源 #${Math.min(3, Math.floor(p * 3) + 1)}`} color="#fb7185" />
        )}
      </svg>
    );
  }

  if (topicKey === "ch06_03" || topicKey === "ch06_04") {
    const ok = animIdx === 1 || passed;
    return (
      <svg viewBox="0 0 680 220" className="w-full">
        <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
          {topicKey === "ch06_03"
            ? ok
              ? "开启 DHCP Relay：路由器单播转发 Discover → Offer → Request → ACK"
              : "未开启中继：客户端 Discover 广播被网关路由器隔离丢弃"
            : animIdx === 0
              ? "Wireshark DNS 抓包：查询内网域名返回 NXDOMAIN (RCODE=3)"
              : "Wireshark HTTP 抓包：网关向上游超时返回 502 Bad Gateway"}
        </text>
        <line x1="90" y1="115" x2="590" y2="115" stroke="#3f3f46" strokeWidth="3" />
        <DeviceNode x={90} y={115} label="客户端" kind="host" highlight="amber" />
        <DeviceNode x={340} y={115} label={topicKey === "ch06_03" ? "网关 Relay" : "代理/DNS"} kind="router" highlight={ok ? "emerald" : "rose"} />
        <DeviceNode x={590} y={115} label={topicKey === "ch06_03" ? "DHCP 服务器" : "上游服务"} kind="server" highlight="sky" />
        <PacketPill
          x={ok ? lerp(120, 560, p) : lerp(120, 315, Math.min(1, p * 1.5))}
          y={80}
          text={ok ? "DORA / 正常响应贯通" : "在网关被拦截 / 报错 ✕"}
          color={ok ? "#34d399" : "#fb7185"}
        />
      </svg>
    );
  }

  // 9. 第7章 网络安全与全栈沙盒
  return (
    <svg viewBox="0 0 680 220" className="w-full">
      <text x="20" y="24" className="fill-amber-300 font-mono text-[11px] font-semibold">
        {topicKey === "ch07_01"
          ? animIdx === 0
            ? "明文传输被中间人 Eve 直接窃听读取 vs 数字信封加密防护"
            : "混合数字信封：AES 高速加密正文 + RSA 公钥保护会话密钥"
          : topicKey === "ch07_02"
            ? "SHA-256 摘要数字签名 + 权威 CA 证书链防篡改防冒充"
            : topicKey === "ch07_03"
              ? "五元组 ACL 精确 deny 置顶拦截 + SYN Cookie 抗洪泛"
              : "Web 请求全栈全景：DHCP → DNS → TCP/TLS → HTTP/2"}
      </text>
      <line x1="90" y1="115" x2="590" y2="115" stroke="#3f3f46" strokeWidth="3" />
      <DeviceNode x={90} y={115} label="Alice / Client" kind="host" highlight="amber" />
      <DeviceNode x={340} y={115} label="防火墙 / Eve" sub={passed ? "安全拦截/密文" : "窃听/篡改告警"} kind="router" highlight={passed ? "emerald" : "rose"} />
      <DeviceNode x={590} y={115} label="Bob / Server" kind="server" highlight="sky" />
      <PacketPill
        x={lerp(120, 560, p)}
        y={80}
        text={passed ? "🔒 密文/验签通过 · 恶意流已拦截" : "⚠ 明文泄露 / 摘要失配!"}
        color={passed ? "#34d399" : "#fb7185"}
      />
    </svg>
  );
}

export function ProtocolAnimationStage({
  topicKey,
  passed,
}: {
  topicKey: string;
  passed: boolean;
}) {
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(0.5);
  const [animIdx, setAnimIdx] = useState<0 | 1>(0);
  const [tick, setTick] = useState(0);
  const maxTicks = 400;

  useEffect(() => {
    setTick(0);
    setAnimIdx(0);
  }, [topicKey]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setTick((prev) => (prev + speed) % maxTicks);
    }, 55);
    return () => window.clearInterval(id);
  }, [playing, speed]);

  const progress = tick / maxTicks;
  const refMeta = TOPIC_REFERENCES[topicKey] ?? TOPIC_REFERENCES.ch01_01;

  return (
    <div className="rounded-xl border border-zinc-800/90 bg-[#0b0c10] p-4 shadow-inner space-y-3.5">
      {/* Header: References & Playback Speed */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-800/70 pb-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <a
            href={refMeta.uniUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-400/15 px-2.5 py-1 font-mono text-xs text-amber-300 ring-1 ring-amber-400/30 hover:bg-amber-400/25"
          >
            <BookOpen size={13} />
            {refMeta.uniRef} ↗
          </a>
          <a
            href={refMeta.kuroseUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-zinc-400 underline-offset-2 hover:text-amber-300 hover:underline"
          >
            {refMeta.kuroseRef} ↗
          </a>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="range"
            min={0}
            max={maxTicks - 1}
            step={1}
            value={Math.floor(tick)}
            onChange={(e) => {
              setPlaying(false);
              setTick(Number(e.target.value));
            }}
            title="拖动时间轴单步查看"
            className="h-1.5 w-28 cursor-pointer appearance-none rounded-full bg-zinc-800 accent-amber-400"
          />
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
            {playing ? "暂停" : "播放"}
          </button>
          <div className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
            {(
              [
                { val: 0.5 as const, label: "慢速 0.5x" },
                { val: 1 as const, label: "标准 1x" },
                { val: 2 as const, label: "快速 2x" },
              ]
            ).map((item) => (
              <button
                key={item.val}
                type="button"
                onClick={() => setSpeed(item.val)}
                className={`rounded px-2.5 py-1 font-mono transition-colors ${
                  speed === item.val
                    ? "bg-amber-400/20 text-amber-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTick(0)}
            title="重播动画"
            className="rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      {/* Multi-Animation Switcher (动画 1 / 动画 2) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500">
          <Film size={13} className="text-amber-400" />
          切换演示动效：
        </span>
        {(
          [
            { idx: 0 as const, label: `动画 1：${refMeta.anim1Title}` },
            { idx: 1 as const, label: `动画 2：${refMeta.anim2Title}` },
          ]
        ).map((tab) => (
          <button
            key={tab.idx}
            type="button"
            onClick={() => {
              setAnimIdx(tab.idx);
              setTick(0);
            }}
            className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${
              animIdx === tab.idx
                ? "border-amber-400/50 bg-amber-400/15 font-medium text-amber-300"
                : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Network Topology & Protocol Animation Canvas (kept as dark monitor in both themes) */}
      <div className="netlab-keep-dark rounded-lg border border-zinc-800/70 bg-[#0b0d13] p-2.5">
        {renderVisualAnimation({ topicKey, animIdx, p: progress, passed })}
      </div>
    </div>
  );
}
