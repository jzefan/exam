import type { NetLabTier } from "./types";

export interface TopicGuideDetail {
  explanation: string;
  formulas?: string[];
  missions: Record<NetLabTier, string>;
  slaTargets: Record<NetLabTier, string[]>;
  hints: [string, string, string];
}

export interface ResolvedMissionTicket {
  ticketCode: string;
  explanation: string;
  formulas: string[];
  missionBrief: string;
  slaTargets: string[];
  hints: [string, string, string];
}

export const TOPIC_GUIDES: Record<string, TopicGuideDetail> = {
  ch01_01: {
    explanation:
      "在传统电话网使用的“电路交换”中，通信双方必须先经历呼叫建立时延 $T_{\\text{setup}}$ 预留独占带宽后才能整块发送报文 $M$；而在互联网采用的“分组交换”中，长报文 $M$ 被切分为 $N$ 个附带控制首部 $h$ 的较小分组。\n\n分组交换在多跳骨干网中胜出的核心在于“存储转发流水线”：当路由器 R1 刚收完第 1 个分组向 R2 转发时，源端已在发送第 2 个分组。但若单分组 $P$ 切得过碎，固定首部占比 $h/P$ 急剧攀升反而浪费带宽；若 $P$ 过大又会退化为串行报文交换。",
    formulas: [
      "$T_{\\text{电路}} = T_{\\text{setup}} + \\frac{M}{R} + k \\cdot d_{\\text{prop}}$",
      "$N = \\left\\lceil \\frac{M}{P - h} \\right\\rceil,\\quad T_{\\text{分组}} = (N + k - 1) \\cdot \\frac{P}{R} + k \\cdot d_{\\text{prop}}$",
      "$\\text{首部开销占比} = \\frac{h}{P} \\times 100\\%$",
    ],
    missions: {
      foundation: "园区文件传输节点需经过多跳路由器发送数据块。请调节分组长度 P 与首部大小 h，使分组交换总耗时低于电路交换且首部开销可控。",
      standard: "跨省骨干链路需传输随机规模业务报文。请在流水线并行增益与协议首部膨胀之间寻优，使分组交换显著快于电路交换。",
      advanced: "在建连开销极低的专用多跳链路上求解分组切分极值区间：要求首部开销占比压至 ≤ 6% 同时保持最佳多跳流水线并发度。",
    },
    slaTargets: {
      foundation: ["分组交换端到端总耗时 < 电路交换总耗时", "协议首部开销占比 h/P ≤ 10%"],
      standard: ["分组交换总耗时 < 电路交换总耗时", "首部开销占比 ≤ 10% 且单包不过大退化为串行"],
      advanced: ["分组交换总耗时 < 电路交换总耗时", "首部开销占比 ≤ 6%", "分组长度处于最优流水线极值窗口 (400B~1200B)"],
    },
    hints: [
      "观察首部占比公式 h/P：首部 h 越大或分组总长 P 越小，额外传输的冗余比特就越多。",
      "将首部 h 收敛至精简值（如 20~24B），再逐步增大 P 观测分组交换耗时曲线的下降拐点。",
      "将 h 设为 20~24B、分组长度 P 调至 600~1000B 区间，即可同时满足低开销与高流水线并行度。",
    ],
  },
  ch01_02: {
    explanation:
      "端到端时延由发送时延 $d_{\\text{trans}} = L/R$、传播时延 $d_{\\text{prop}} = d/v$、排队时延 $d_{\\text{queue}}$ 与处理时延 $d_{\\text{proc}}$ 叠加而成。当流量强度 $a = \\frac{L \\cdot \\lambda}{R} \\to 1$ 时，路由器缓存排队时延呈双曲指数级暴涨；而带宽时延积 $\\text{BDP} = R \\times d_{\\text{prop}}$ 度量了整条物理链路管道同一时刻容纳的在途比特总量。",
    formulas: [
      "$d_{\\text{总}} = \\frac{L}{R} + \\frac{d}{v} + d_{\\text{queue}} + d_{\\text{proc}}\\quad (v = 2 \\times 10^8\\ \\text{m/s})$",
      "$a = \\frac{L \\cdot \\lambda}{R},\\quad \\text{BDP} = R \\times d_{\\text{prop}}$",
    ],
    missions: {
      foundation: "跨城链路排队告警，请调高链路带宽消除拥塞，并计算当前管道容量 BDP。",
      standard: "跨城骨干光纤突发排队尖峰（a=0.96），要求在不恶意限流（维持 λ ≥ 2000 pkt/s）的前提下消除排队拥塞，并手工核算当前 BDP (Mb)。",
      advanced: "高负载长途骨干专线排障：在不降低业务吞吐速率 λ 的约束下将流量强度压至 a ≤ 0.65，并精确提交链路带宽时延积 BDP 核算值。",
    },
    slaTargets: {
      foundation: ["流量强度 a ≤ 0.78", "填入正确的 BDP (Mb)"],
      standard: ["保持业务到达率 λ ≥ 2000 pkt/s", "消除排队尖峰使 a ≤ 0.78", "准确核算填入 BDP = R × (d/v)"],
      advanced: ["保持 λ ≥ 2000 pkt/s 且压低流量强度 a ≤ 0.65", "精确核算填入当前参数对应的 BDP (误差 ≤ 0.15 Mb)"],
    },
    hints: [
      "排队时延暴涨源于到达总比特率 L·λ 接近链路带宽 R（流量强度 a 趋近 1）。",
      "先求传播时延 d_prop = d / (2×10⁵ km/s)，再用当前带宽 R (Mbps) 乘以 d_prop (秒) 即得 BDP (Mb)。",
      "保持 λ ≥ 2000，将带宽 R 提升至 60~100 Mbps，然后按 BDP(Mb) = R(Mbps) × [光纤km / 200000] 填入核验框。",
    ],
  },
  ch01_03: {
    explanation:
      "应用层载荷 $D$ 自顶向下依次封装运输层首部（TCP 20B / UDP 8B）、IP 首部（20B）与以太网帧头尾（14B+4B=18B）。一旦 $D + H_{\\text{trans}} + 20 > \\text{MTU}$，网络层就必须将 IP 数据报切分为多片，每片重复携带首部且任一分片丢失即导致整包重传。",
    formulas: [
      "$L_{\\text{IP}} = D + H_{\\text{trans}} + 20 \\le \\text{MTU} \\implies D_{\\max} = \\text{MTU} - 20 - H_{\\text{trans}}$",
      "$\\eta = \\frac{D}{D + H_{\\text{trans}} + N \\cdot (20 + 18)} \\times 100\\%$",
    ],
    missions: {
      foundation: "标准以太网链路（MTU=1500B）上出现 IP 分片告警，请调整单包应用载荷 D 消除分片并保持高载荷率。",
      standard: "跨校区 GRE/VPN 隧道扣减了封装字节导致路径 MTU 缩小，请重新规划应用层净荷 D 实现零分片高效率传输。",
      advanced: "IPsec 加密隧道有效 MTU 缩减至 1420B，要求在可靠 TCP 协议约束下精确卡住 MSS 上界，达成 1 片零分片且载荷率 ≥ 95.5%。",
    },
    slaTargets: {
      foundation: ["IP 分片数 = 1 片", "有效载荷率 η ≥ 92%"],
      standard: ["隧道路径下保持 1 片零分片", "有效载荷率 η ≥ 92%"],
      advanced: ["保持 TCP 协议封装且零分片 (1 片)", "精确贴合最大未分片净荷 D = MTU - 40 (η ≥ 95.5%)"],
    },
    hints: [
      "观察当前路径 MTU 上限：IP 层总长度等于 应用净荷 D + 传输层首部 + 20B IP 首部。",
      "要使分片数为 1 且效率最高，令 D 接近但不超过 MTU - 20 - H_trans。",
      "TCP 模式下最大不触发分片的应用净荷 D = 当前路径 MTU - 40 字节。",
    ],
  },
  ch02_01: {
    explanation:
      "物理层基带编码需兼顾直流平衡与接收端锁相环（PLL）时钟同步：NRZ 遇长连 `0` 无跳变易失步；曼彻斯特编码每比特中心必跳变提供自同步时钟；差分曼彻斯特编码每比特中心跳变同步时钟、用起始边界“有无跳变”表征 `0/1`，对双绞线正负极接反（极性反转）天然免疫。",
    formulas: [
      "$\\text{NRZ}:\\ B = R_b\\ (\\text{无自同步});\\quad \\text{曼彻斯特 / 差分曼彻斯特}:\\ B = 2 R_b$",
    ],
    missions: {
      foundation: "工业传感器传输含连续 0 的帧时接收端频发时钟失步，请切换自同步基带编码恢复正常采样。",
      standard: "分析含长连 0 的基带比特流在示波器中的跳变特征，消除时钟漂移并观察波特率翻倍代价。",
      advanced: "现场施工导致双绞线 A/B 极性接反且报文含长连 0，标准曼彻斯特译码全反！请选用兼具自同步与抗极性反转的编码。",
    },
    slaTargets: {
      foundation: ["消除 PLL 时钟失步告警"],
      standard: ["消除时钟失步告警且接收端译码准确"],
      advanced: ["在双绞线极性反转干扰下同时保持 PLL 锁相稳定与 0/1 无误译码"],
    },
    hints: [
      "NRZ 在长串 0 期间呈水平直线，接收机无法提取比特边界时钟。",
      "若物理线对正负极接反，高低电平颠倒会使依赖绝对跳变方向的标准曼彻斯特把 0 译成 1。",
      "切换至“差分曼彻斯特”编码：仅根据比特边界是否发生跳变译码，既自同步又不受极性反转影响。",
    ],
  },
  ch02_02: {
    explanation:
      "正交振幅调制（QAM）利用 I/Q 平面离散星座点承载多比特（$k = \\log_2 M$）。高阶 64-QAM 虽频谱效率高，但相邻格点判决距离极近；当信道热噪声增大（SNR 降低）时必须自适应降阶以遏制误码率（BER）。",
    formulas: [
      "$k = \\log_2 M\\ (\\text{bit/symbol}),\\quad \\frac{S}{N} = 10^{\\text{SNR}_{\\text{dB}}/10}$",
    ],
    missions: {
      foundation: "无线链路误码超标，请调节调制阶数与信噪比使 BER 达标。",
      standard: "受限于无线基站最大发射功率预算，请在误码率 BER < 10⁻³ 的红线下尽可能保持高频谱效率。",
      advanced: "严苛工业无线回传链路（功率受限且要求 BER < 10⁻⁴），执行 AMC 自适应调制调优使星座点完全收敛于判决格内且效率 ≥ 4 bit/symbol。",
    },
    slaTargets: {
      foundation: ["BER < 10⁻³"],
      standard: ["BER < 10⁻³", "频谱效率 ≥ 4 bit/symbol (16-QAM 及以上)"],
      advanced: ["严苛误码红线 BER < 10⁻⁴", "在受限 SNR 上限内达成 ≥ 4 bit/symbol"],
    },
    hints: [
      "观察右侧星座图：红色散点云团重叠说明当前调制阶数相对信噪比过高。",
      "64-QAM 需要很高的 SNR 才能压低误码，而 QPSK 仅 2 bit/symbol 频谱效率不足。",
      "切换为 16-QAM 并将信噪比 SNR 提升至设备预算高位，兼顾 4 bit/symbol 效率与极低误码率。",
    ],
  },
  ch02_03: {
    explanation:
      "无噪低通信道受奈氏准则 $C_{\\text{Nyquist}} = 2W \\log_2 M$ 限制码元速率与进制；有噪信道受香农公式 $C_{\\text{Shannon}} = W \\log_2(1 + S/N)$ 限制信息容量天花板。真实通信系统的无差错速率上限必须同时满足这两条边界。",
    formulas: [
      "$C_{\\max} = \\min\\Bigl(\\,2W \\log_2 M,\\; W \\log_2(1 + 10^{\\text{SNR}/10})\\,\\Bigr)$",
    ],
    missions: {
      foundation: "调节带宽与信噪比满足目标吞吐。",
      standard: "专线扩容规划：联合配置频谱带宽 W、信噪比 SNR 与调制进制 M，使奈氏与香农双上限同时覆盖业务目标且不浪费资源。",
      advanced: "紧凑频谱预算设计：同时突破奈氏进制瓶颈与香农噪声瓶颈达成高目标速率，且控制容量冗余不超过目标值的 30%。",
    },
    slaTargets: {
      foundation: ["综合可达容量 ≥ 目标速率"],
      standard: ["香农上限 ≥ 目标速率 且 奈氏上限 ≥ 目标速率"],
      advanced: ["双定理上限均 ≥ 目标速率", "经济性约束：综合可达容量 ≤ 1.3 × 目标速率"],
    },
    hints: [
      "若香农容量够高但综合容量卡住，说明离散码元进制 M 太低（奈氏短板）；反之则是带宽或 SNR 不足。",
      "对照公式 2W·log₂M 与 W·log₂(1+S/N) 同步微调 W、SNR 与 M。",
      "先选定 M=8 或 M=16 解除奈氏限制，再微调带宽 W 与 SNR 使综合容量略高于目标红线 5%~25%。",
    ],
  },
  ch03_01: {
    explanation:
      "HDLC 与 PPP 协议使用 `01111110` 作为帧首尾定界符。为防止有效载荷中出现相同序列导致接收端提前截断帧，发送端硬件在帧数据区每扫描到 **连续 5 个 `1`** 就无条件插入 **1 个 `0`**；接收端每见连续 5 个 `1` 后紧跟 `0` 则自动剔除还原。",
    formulas: [
      "$\\text{发送填充}:\\ 11111 \\rightarrow 111110;\\quad \\text{接收还原}:\\ 111110 \\rightarrow 11111$",
    ],
    missions: {
      foundation: "原始帧载荷包含伪定界符 `01111110`，请在发送输入框中亲手完成零比特填充，使接收端硬件完整无损还原数据。",
      standard: "手动执行比特级透明传输填充：消除帧内伪边界并确保接收端去填充译码器输出与原载荷逐位一致。",
      advanced: "高易错边界挑战：原始载荷同时包含 `01111110`（6连1）与 `111110`（原生5连1跟真0），请精确手动插入全部填充 0 实现零失真还原！",
    },
    slaTargets: {
      foundation: ["发送流不含 01111110", "接收端还原结果与原始载荷 100% 吻合"],
      standard: ["帧内零 01111110 冲突", "接收端硬件去填充还原结果 100% 精确"],
      advanced: ["处理全部两处连续 5 个 1（含末尾原生 111110 边界），接收端还原一字不差"],
    },
    hints: [
      "从左向右逐位数 `1` 的连续个数，每数满 5 个连续的 `1`，就在第 5 个 `1` 后面立刻敲入一个 `0`，然后计数器归零。",
      "特别小心：哪怕原本第 5 个 `1` 后面本来就是 `0`，也必须同样插入一个填充 `0`（变成两个 `0`），否则原生的真 `0` 会被接收端误删！",
      "对普通段 `0111111001` 填为 `01111101001`；对拔尖段 `01111110111110` 两处五连1分别插0后为 `0111110101111100`。",
    ],
  },
  ch03_02: {
    explanation:
      "循环冗余校验（CRC）在 $k$ 位原始数据末尾补 $r$ 个 `0`（$r$ 为生成多项式 $G(x)$ 最高次幂），用按位异或（无进位借位）的模 2 除法除以 $G(x)$ 得到 $r$ 位余数 FCS 附在帧尾发出；接收端对整帧做相同模 2 除法，余数非零即检出差错并丢弃。",
    formulas: [
      "$\\text{FCS} = (D(x) \\cdot 2^r) \\bmod_2 G(x),\\quad R(x) = T'(x) \\bmod_2 G(x)$",
    ],
    missions: {
      foundation: "核验 FCS 校验序列并在右侧点击任意传输比特模拟电磁干扰，观察接收端余数告警。",
      standard: "根据给定原始比特串与 4 阶生成多项式 G(x)=10011 手工算出 4 位模 2 余数 FCS，再注入信道比特翻转验证检错。",
      advanced: "手工完成模 2 异或长除法填入精确 4 位 FCS，并注入多比特突发干扰验证 CRC 检错余数特征。",
    },
    slaTargets: {
      foundation: ["FCS 序列正确", "注入比特翻转触发非零余数检错"],
      standard: ["独立算对 4 位二进制 FCS 余数", "注入信道差错验证接收端 R(x) ≠ 0"],
      advanced: ["精确算对 8 位载荷的 4 位 CRC 余数 FCS", "注入突发翻转验证检错闭环"],
    },
    hints: [
      "先在原始数据末尾补 r 个 0，从最高位 1 开始对齐生成多项式 G(x) 逐位做异或（相同为 0，不同为 1）。",
      "每次异或消去最高位 1 后把后面的位拉下来继续异或，直到剩余位数不足 r+1 位，最后剩下的 r 位即为 FCS。",
      "填入算出的 FCS 变为绿色勾后，在右侧比特方格上任点 1~2 位制造红框翻转，使接收端模 2 余数变为非 0 即可通关。",
    ],
  },
  ch03_03: {
    explanation:
      "半双工总线以太网依赖 CSMA/CD“边发边听”：最远端碰撞信号传回发送端至多耗费双向争用期 $2\\tau = 2d/v$。发送方必须在整帧发完前收到潜在碰撞信号，故帧发送时间 $L/R \\ge 2\\tau$，即最短帧长 $L_{\\min} = 2\\tau R$。",
    formulas: [
      "$2\\tau = \\frac{2d}{2\\times 10^8\\ \\text{m/s}},\\quad L_{\\min} = 2\\tau \\cdot R$",
    ],
    missions: {
      foundation: "调节最短帧长覆盖争用期。",
      standard: "厂区百兆半双工长总线频发“迟到碰撞漏检”，请核算争用期 2τ 并将最短帧长调至安全下界以上。",
      advanced: "2000m 百兆总线下精确求解最短帧长理论下界（bit 与 Byte），要求既杜绝碰撞漏检又严格贴合下界不浪费短包带宽。",
    },
    slaTargets: {
      foundation: ["发送时长 T_tx ≥ 争用期 2τ"],
      standard: ["最短帧长满足 L ≥ 2τR 消除漏检"],
      advanced: ["满足 L ≥ 2τR 且帧长紧凑贴合理论最小字节数 (余量 ≤ 32B)"],
    },
    hints: [
      "波速 2×10⁸ m/s 相当于每公里单程传播 5 µs，双向往返争用期即每公里 10 µs。",
      "用争用期 2τ (µs) 乘以速率 100 (bit/µs) 得到最少比特数，再除以 8 换算为字节数。",
      "例如 2000m 对应 2τ=20µs，最小帧长 = 20 × 100 = 2000 bit = 250 B（1000m 则为 125 B）。",
    ],
  },
  ch03_04: {
    explanation:
      "二层交换机上电时 MAC 地址表为空，通过读取入站帧的**源 MAC 地址**逆向自学习端口映射；对未知目的 MAC 或广播帧仅在**同一 VLAN 广播域**内泛洪，对已知目的 MAC 直接点对点单播转发。",
    formulas: [
      "$\\text{入站逆向学习}:\\ (\\text{Src\\_MAC},\\ \\text{Ingress\\_Port},\\ \\text{VLAN}) \\to \\text{CAM 表}$",
    ],
    missions: {
      foundation: "在虚拟交换机 SW1 CLI 中将财务机 g0/1、g0/2 划入 VLAN 10，研发机 g0/3、g0/4 划入 VLAN 20，并点击顶部探测按钮观察先广播学习、再单播命中的全过程。",
      standard: "园区交换机混杂广播风暴排障：按随机分配的部门 VLAN 号在 SW1 CLI（支持华为 VRP / Cisco IOS 切换）划分四个接入端口，并分别运行同部门单播命中与跨部门广播隔离验证。",
      advanced: "零泄漏二层隔离工单：通过 CLI 完成多部门端口精确 VLAN 隔离，利用单步逐跳与链路抓包探针验证未知帧泛洪边界与二次通信零泛洪单播收敛。",
    },
    slaTargets: {
      foundation: ["g0/1, g0/2 划入目标财务 VLAN", "g0/3, g0/4 划入目标研发 VLAN", "触发两次同部门发包验证单播命中"],
      standard: ["完成全部 4 个端口的指定 VLAN 划分", "完成同 VLAN 二次发包单播直通验证", "完成跨 VLAN 广播阻断抓包验证"],
      advanced: ["精确完成全部端口 VLAN 划分", "达成 MAC 表收敛零泛洪单播与跨 VLAN 绝对二层隔离双验证"],
    },
    hints: [
      "先看 SW1 终端首行提示的目标财务 VLAN 号与研发 VLAN 号，展开终端下方的“命令语法手册”查看 VRP 或 IOS 命令。",
      "依次进入 `int g0/1` ~ `int g0/4` 绑定对应 VLAN（如 VRP: `port default vlan <id>`；IOS: `switchport access vlan <id>`）。",
      "端口配好后，连续点击两次拓扑上方的“PC1 Ping PC2”（第1次学 MAC，第2次触发单播直通），再点一次“PC1 Ping PC3”验证隔离！",
    ],
  },
  ch03_05: {
    explanation:
      "跨多台交换机延伸同一 VLAN 时，连接终端主机的端口须配为 **Access**（入打标、出剥标），而交换机之间的级联链路须配为 **802.1Q Trunk**（携带 4 字节 `0x8100` VLAN Tag 透传允许列表内的多 VLAN 帧，且两端 Native VLAN / PVID 必须一致）。",
    formulas: [
      "$\\text{Trunk 帧} = \\text{DstMAC(6B)} + \\text{SrcMAC(6B)} + \\mathbf{802.1Q\\ Tag(4B)} + \\text{Type(2B)} + \\text{Data} + \\text{FCS(4B)}$",
    ],
    missions: {
      foundation: "楼宇 B 交换机 SW2 已预配完成。请在 SW1 CLI 中创建 VLAN 10，将 g0/1 配为 Access VLAN 10，将级联口 g0/24 配为 Trunk 并放行 VLAN 10，最后发起跨楼宇 Ping 验证。",
      standard: "双楼宇跨交换机同部门不通：分别切换到 SW1 与 SW2 控制台，创建工单指定 VLAN，配齐两端 Access 接入端口与 g0/24 Trunk 干道白名单，移动探针对比有无 802.1Q Tag 的帧差异。",
      advanced: "【黑盒复合故障】双交换机跨楼宇组网不仅缺失业务 VLAN 与 Trunk 放行，SW2 干道口还隐藏了 Native VLAN (PVID) 错配漏洞！请用 display/show 命令排查修复两端配置并抓包验证。",
    },
    slaTargets: {
      foundation: ["SW1 创建 VLAN 10 且配妥 g0/1 Access 与 g0/24 Trunk", "跨交换机 Ping 测试 100% 贯通"],
      standard: ["SW1 与 SW2 双端均完成目标业务 VLAN 的 Access 与 Trunk 放行配置", "发起跨楼宇探测在干道抓到 802.1Q 标签帧"],
      advanced: ["完成双端 Access + Trunk 白名单配置", "排查并修复 SW1/SW2 干道口 Native VLAN (PVID=1) 一致性", "跨楼宇探测验证通过"],
    },
    hints: [
      "注意终端顶部可点击切换 `SW1` 和 `SW2` 两台设备！每台交换机都需检查 `g0/1`（接 PC）和 `g0/24`（互联口）。",
      "VRP 干道口需同时敲 `port link-type trunk` 和 `port trunk allow-pass vlan <id>`；若在 L3 拔尖轨，先敲 `display port vlan` 检查 SW2 的 PVID 是否为 99。",
      "在 SW1 和 SW2 配好 g0/1 Access 与 g0/24 Trunk 放行（L3 在 SW2 g0/24 补敲 `port trunk pvid vlan 1` 或 `switchport trunk native vlan 1`），最后点击上方“PC1 跨楼宇 Ping PC2”！",
    ],
  },
  ch04_01: {
    explanation:
      "可变长子网掩码（VLSM）按各部门主机规模动态分配掩码长度 `/P`：可用主机数 $= 2^{32-P} - 2$（扣除全 0 网络号与全 1 广播地址），总块大小之和不得超出 `/24`（256 地址）。路由器转发表同时命中多条前缀时，严格按**最长前缀匹配（LPM）**选路。",
    formulas: [
      "$\\text{可用主机数} = 2^{32-P} - 2 \\ge H_i,\\quad \\sum 2^{32-P_i} \\le 256$",
    ],
    missions: {
      foundation: "将 `192.168.10.0/24` 切分给研发（50台）、测试（20台）、运维（10台）三个部门，保证够用且不溢出 256 总空间。",
      standard: "按工单随机主机规模完成紧凑型 VLSM 子网规划，并判别核心路由器最长前缀匹配（LPM）的实际出接口。",
      advanced: "高密度零浪费 VLSM 切片（总需求逼近 /24 极限容量）：每个子网必须取最小够用块（零冗余档位），并完成 LPM 精确选路核验。",
    },
    slaTargets: {
      foundation: ["三个部门可用主机数均达标", "总占用 IP 数 ≤ 256"],
      standard: ["子网容量全部达标且不溢出 /24", "正确作答下方 LPM 最长前缀匹配选路题"],
      advanced: ["三子网掩码全部处于理论最紧凑档位", "总地址不溢出 /24 且 LPM 选路正确"],
    },
    hints: [
      "记住 2 的幂减 2：/25 可用 126 台（占128），/26 可用 62 台（占64），/27 可用 30 台（占32），/28 可用 14 台（占16）。",
      "对于目的 IP `192.168.10.205`：192~223 属于 `.192/27` 范围，虽然也匹配 `/24` 和 `/25`，但 `/27` 掩码最长！",
      "按各部门所需台数选择恰好够用的最大前缀值（如 110台选/25、52台选/26、26台选/27），LPM 题选 `/27` 对应的 G0/3。",
    ],
  },
  ch04_02: {
    explanation:
      "跨网段通信时，源主机用掩码判断目的 IP 在外网，遂广播 ARP 请求**本网段默认网关接口的 MAC**；沿途每台路由器剥去旧二层帧头、查表将 IP 首部 `TTL - 1`，并用当前出接口 MAC 与下一跳 MAC 重新封装二层帧头，而**源/目的 IP 全程不变**。",
    formulas: [
      "$\\text{L3 IP}:\\ (10.0.1.2 \\to 10.0.3.9)\\ \\text{不变};\\quad \\text{L2 MAC}:\\ \\text{每跳重写},\\ \\text{TTL}_{k} = \\text{TTL}_0 - k$",
    ],
    missions: {
      foundation: "点击“H1 Ping H2”或切换“单步逐跳”模式观测三跳报文帧头变化，并在底部填入抓包取证信息。",
      standard: "主机 H1 缺失默认网关无法访问跨两跳的服务器 H2。请先在 H1 终端配妥默认网关、发起跨网段抓包，再从真实捕获帧中提取 ARP 目标 IP 与第 2 跳源 MAC。",
      advanced: "端到端跨三层封装取证：独立修复主机网关路由，挂载多段探针比对第 1/2/3 跳二层帧头改写轨迹并提交精确取证字段。",
    },
    slaTargets: {
      foundation: ["触发三跳抓包仿真", "至少答对 1 项协议帧头取证"],
      standard: ["在 H1 终端配置正确本网段网关 10.0.1.1", "触发三跳抓包并准确填写全部 2 项帧头取证"],
      advanced: ["修复网关、完成三跳抓包并 100% 精确提交 ARP Target IP 与 R1→R2 源 MAC 取证"],
    },
    hints: [
      "H1 的 IP 是 `10.0.1.2/24`，它的默认网关必须是同一网段的路由器接口 `10.0.1.1`（在 H1 终端输入 `gateway 10.0.1.1`）。",
      "点击上方“H1 Ping H2”后，在右侧 Wireshark 列表中依次点击第 1 条 ARP 报文和第 3 条（R1→R2）ICMP 报文查看解析树。",
      "取证 1 填网关 IP `10.0.1.1`（跨网段 ARP 查的是网关而非远端主机）；取证 2 填 R1 出接口源 MAC `R1-01`。",
    ],
  },
  ch04_03: {
    explanation:
      "当两台路由器配置了相互指向对方的错误路由时，分组会在两者间无限乒乓往返；幸而 IP 首部设有 `TTL` 字段，每过一跳减 1，归零时丢包并向源端回送 `ICMP Time Exceeded`（这正是 `tracert / traceroute` 逐跳探测沿途路由器的底层原理）。",
    formulas: [
      "$\\text{TTL} \\leftarrow \\text{TTL} - 1;\\quad \\text{TTL}=0 \\implies \\text{ICMP Time Exceeded}$",
    ],
    missions: {
      foundation: "先点击“PC1 执行 Tracert”观察数据包在 R1⇄R2 死循环直至 TTL=0 告警的动画，再进入 R1 或 R2 修正静态路由消除环路。",
      standard: "骨干网访问 10.0.3.10 超时：利用 `tracert` 与单步模式定位环路路由器，在 CLI 中将路径优化为最短直连路径并验证连通。",
      advanced: "高可靠路由排障：不仅要将主路径切换为 R1→R3 最短跳数，还必须同步清除 R2 上残存的指回 R1 环路配置（指向 R3），确保主备零环路隐患。",
    },
    slaTargets: {
      foundation: ["消除路由环路并跑通 Tracert/Ping 验证"],
      standard: ["配置 R1 走直连 R3 最短路径", "重新执行探测验证直达 SRV"],
      advanced: ["R1 优选直连 R3 (10.0.13.3)", "同步修复 R2 静态路由指向 R3 (10.0.23.3) 根除回指隐患", "探测验证通过"],
    },
    hints: [
      "先点上方探测按钮看单步轨迹：R1 发给 R2，R2 又发回 R1，说明静态路由互指成环。",
      "切换到 `R1` 终端查看语法手册，将 `10.0.3.0/24` 下一跳指向直连高速口 `10.0.13.3`。",
      "在 R1 执行 `ip route-static 10.0.3.0 255.255.255.0 10.0.13.3`（L3 还需切到 R2 执行 `ip route-static 10.0.3.0 255.255.255.0 10.0.23.3`），最后再点一次上方 Tracert 探测按钮！",
    ],
  },
  ch04_04: {
    explanation:
      "RIP 距离向量协议在链路断开时易受邻居旧路由误导产生“计数到无穷（慢收敛至跳数 16）”，需借水平分割与**毒性逆转**抑制；而 OSPF 向全网洪泛链路状态 LSA 构建一致拓扑库并运行 Dijkstra 算法，收敛极快且无自生环路。",
    formulas: [
      "$D_x(y) = \\min_v\\{c(x,v) + D_v(y)\\},\\quad \\text{RIP 不可达跳数} = 16$",
    ],
    missions: {
      foundation: "开启毒性逆转抑制 RIP 慢收敛。",
      standard: "主干光纤切断后 RIP 陷入慢收敛环路，请开启毒性逆转观测其与 OSPF 收敛曲线的差异。",
      advanced: "定量分析距离向量坏消息慢收敛机制，启用毒性逆转并核验 RIP 协议定义的无穷大不可达度量阈值。",
    },
    slaTargets: {
      foundation: ["开启毒性逆转"],
      standard: ["在主链路中断场景下启用毒性逆转消除慢爬升曲线"],
      advanced: ["中断主链路并启用毒性逆转", "准确填入 RIP 代表不可达的跳数阈值"],
    },
    hints: [
      "观察红色曲线：关闭毒性逆转时，跳数每轮 +2 缓慢爬到 16 才意识到断网。",
      "RIP 协议规定有效路径最多 15 跳，等于 16 即表示无穷远不可达。",
      "保持“主链路中断”并切换为“开启毒性逆转”（L3 在核验框填入 `16`）。",
    ],
  },
  ch04_05: {
    explanation:
      "真实双路由器静态组网必须满足**双向路由完备**：“能去”只保证 ICMP Echo Request 抵达服务器，若远端路由器缺少回源网段的**回程路由**，Echo Reply 将在返程被丢弃，表现为抓包“有去无回”。",
    formulas: [
      "$\\text{双向连通} \\iff (\\text{R1 具去程路由}) \\land (\\text{R2 具回程路由}) \\land (\\text{沿途物理接口 UP})$",
    ],
    missions: {
      foundation: "R2 已预置回程路由。请在 R1 CLI 中进入 g0/0 配妥网关 IP `192.168.1.1/24`、执行 `undo shutdown / no shutdown` 开启接口，添加去往 `172.16.1.0/24`（下一跳 `10.0.0.2`）的静态路由并 Ping 通服务器。",
      standard: "跨网段业务完全不通：R1 内网口未起且缺去程路由，同时远端 R2 存在“有去无回”隐患！请结合 R2—SRV 链路抓包排查，配齐 R1 与 R2 双向静态路由。",
      advanced: "全黑盒企业网双向排障工单（随机子网段）：独立检查 R1 接口物理状态、去程路由及 R2 回程路由黑洞，达成 100% Ping 往返连通。",
    },
    slaTargets: {
      foundation: ["R1 g0/0 配好 IP 且物理状态 UP", "R1 配好去往 172.16.1.0/24 静态路由", "Ping 172.16.1.10 连通"],
      standard: ["完成 R1 接口激活与去程路由", "切换至 R2 补齐回源网段的回程路由", "端到端 Ping 100% 连通"],
      advanced: ["在随机内网子网工单下独立打通 R1 接口、去程路由与 R2 回程路由，抓包验证双向 Request/Reply 闭环"],
    },
    hints: [
      "先在 R1 进入 `int g0/0` 配网关 IP（看终端首行提示的网段 `.1`）并敲 `undo shutdown`（或 `no shutdown`），再退回全局配去程路由。",
      "如果 R1 配完后点 Ping 仍超时，看右侧 Wireshark（探针挂在 R2—SRV）：你会看到 Request 到了服务器但 Reply 卡在 R2！",
      "切换到 `R2` 终端标签，输入回程路由 `ip route-static 192.168.x.0 255.255.255.0 10.0.0.1`（x 为当前 PC1 所在第3字节），再点一次上方 Ping 测试！",
    ],
  },
  ch04_06: {
    explanation:
      "在 OSPF 多区域分层架构中，区域边界路由器（ABR）可将下属区域的连续子网通过**最长公共二进制前缀**聚合成单条 Type-3 Summary LSA 通告给骨干 Area 0；同时必须在 ABR 本地配置一条指向 `Null0` 的同名汇总黑洞路由，防止访问聚合块内未分配子网时与默认路由形成转发环路。",
    formulas: [
      "$4 \\text{ 个连续 } /24 \\text{ 块 } (4k \\sim 4k+3) \\xrightarrow{\\text{右移合并 2 位}} /22\\ (255.255.252.0)$",
    ],
    missions: {
      foundation: "超网聚合与防环配置。",
      standard: "超网聚合与防环配置。",
      advanced: "【985/211 拔尖专属】Area 1 包含 4 个连续 /24 业务网段，请在 ABR-R1 上计算最精确的 /22 超网前缀完成区域间汇总，并配置本地 Null0 黑洞防环路由。",
    },
    slaTargets: {
      foundation: ["完成超网汇总"],
      standard: ["完成超网汇总"],
      advanced: ["精确算出 /22 (255.255.252.0) 超网前缀并在 ABR-R1 配置汇总", "配置指向 Null0 的防环黑洞路由", "触发 LSA-3 洪泛验证通过"],
    },
    hints: [
      "查看 ABR-R1 终端首行列出的 4 个连续子网起始号（如 `172.16.8.0` ~ `172.16.11.0`），4 个 /24 合并退 2 位变成 `/22`。",
      "`/22` 对应的点分十进制子网掩码是 `255.255.252.0`（256 - 4 = 252）。",
      "在 ABR-R1 依次执行 `abr-summary 172.16.X.0 255.255.252.0` 与 `ip route-static 172.16.X.0 255.255.252.0 NULL0`（X 为起始块号），再点上方验证按钮。",
    ],
  },
  ch05_01: {
    explanation:
      "滑动窗口协议利用流水线并发填补高 RTT 空等时间，但窗口大小并非无限：若帧序号占 $k$ 比特（共 $2^k$ 个序号），选择重传（SR）要求发送窗口与接收窗口之和不超过 $2^k$（对等时 $W_s \\le 2^{k-1}$），否则 ACK 丢失重传时接收端无法分辨新帧与旧重传帧。",
    formulas: [
      "$\\text{GBN}:\\ W_s \\le 2^k - 1;\\quad \\text{SR}:\\ W_s + W_r \\le 2^k \\implies W_{s,\\max} = 2^{k-1}$",
    ],
    missions: {
      foundation: "长延迟有损链路使用停等协议效率不足 10%，请切换流水线窗口协议并调大发送窗口使信道利用率达标。",
      standard: "在 8% 丢包、4 比特序号空间（0~15）链路上选型调优，兼顾高有效利用率（≥ 65%）与序号不重叠安全边界。",
      advanced: "精确卡住 k=4 比特序号空间的 SR 理论最大无歧义窗口上界，达成当前链路最高有效吞吐率。",
    },
    slaTargets: {
      foundation: ["有效信道利用率 ≥ 55%", "无序号重叠越界"],
      standard: ["采用选择重传 SR 使有效利用率 ≥ 65%", "遵守 4-bit 序号空间窗口上限 W_s ≤ 8"],
      advanced: ["采用 SR 协议且精确设定最大安全窗口 W_s = 2^(4-1) = 8"],
    },
    hints: [
      "丢包率高达 8% 时，GBN 一丢包就重传整窗导致效率骤降，应优先选用只重传丢失帧的选择重传 SR。",
      "序号位数 k=4 时，SR 最大合法发送窗口为 2^(4-1) = 8；若滑块超过 8 会触发红框序号重叠告警！",
      "选择“选择重传 SR”并将发送窗口 W_s 精确设为 `8`。",
    ],
  },
  ch05_02: {
    explanation:
      "TCP 面向字节流编号：三次握手中 `SYN` 虽无载荷但占 1 个序号，故确认号 $\\text{ack} = \\text{ISN} + 1$；建连后发送长 $L$ 字节的数据段，对端累积确认号前进 $L$；四次挥手主动关闭方须在 `TIME_WAIT` 等待 $2\\text{MSL}$。",
    formulas: [
      "$\\text{ack}_{2} = x + 1,\\quad \\text{ack}_{3} = y + 1,\\quad \\text{ack}_{\\text{data}} = (x + 1) + L$",
    ],
    missions: {
      foundation: "已知 Client ISN=100、Server ISN=300，推算填入第 2、3 次握手确认号并开启 2MSL TIME_WAIT 保护。",
      standard: "针对工单随机生成的双端初始序号 ISN，完整推算三次握手及首段 200B 业务数据传输后的累积确认号，并启用 2MSL 保护。",
      advanced: "零差错字节流状态机推演：精确计算随机 ISN 握手与载荷字节累加后的各阶段确认号，确保建连、传输、2MSL 挥手全闭环。",
    },
    slaTargets: {
      foundation: ["填对第2、3次握手确认号", "开启 2MSL TIME_WAIT"],
      standard: ["填对第2、3次握手确认号", "填对 200B 数据段传输后的累积确认号", "开启 2MSL TIME_WAIT"],
      advanced: ["全部三项动态序号推算与 2MSL 状态保护一次准确达成"],
    },
    hints: [
      "第 2 次握手服务端确认客户端的 SYN（x），故填 `Client_ISN + 1`；第 3 次握手确认服务端的 SYN（y），故填 `Server_ISN + 1`。",
      "客户端发出的首段数据起始序号为 `Client_ISN + 1`，长度为 200 字节（占满到 +200），服务端期望收到的下一字节序号为 `Client_ISN + 1 + 200`。",
      "按面板顶部显示的 Client/Server ISN 分别加 1 填入前两格，第 3 格填 `Client_ISN + 201`，底部勾选“保留 2MSL TIME_WAIT”。",
    ],
  },
  ch05_03: {
    explanation:
      "TCP 发送方的实际发送窗口受拥塞窗口与接收方流量控制窗口共同约束：$\\text{swnd} = \\min(\\text{cwnd}, \\text{rwnd})$。遇 RTO 超时 $\\text{cwnd}$ 打回 1；遇 3 个重复 ACK 执行快恢复，$\\text{ssthresh}$ 与 $\\text{cwnd}$ 同步减半并转入线性加 1 的拥塞避免。",
    formulas: [
      "$\\text{swnd} = \\min(\\text{cwnd},\\ \\text{rwnd});\\quad \\text{3-ACK}:\\ \\text{cwnd}' = \\text{ssthresh}' = \\lfloor \\text{cwnd}/2 \\rfloor$",
    ],
    missions: {
      foundation: "调优慢开始门限与快恢复策略提升累计吞吐。",
      standard: "调优初始 ssthresh、丢包轮次与 3-ACK 快恢复机制，使 14 个 RTT 累计发送量突破 ≥ 165 MSS。",
      advanced: "【408 双窗口耦合推演】在接收窗口上限 rwnd=20 MSS 钳制下调优快恢复吞吐 ≥ 155 MSS，并精确推算丢包恢复后下一轮的实际发送窗口值。",
    },
    slaTargets: {
      foundation: ["启用快恢复提升吞吐"],
      standard: ["启用 3-ACK 快恢复", "14 轮累计吞吐 ≥ 165 MSS"],
      advanced: ["受 rwnd=20 约束下 14 轮吞吐 ≥ 155 MSS", "准确填入丢包后下一轮的实际发送窗口 swnd"],
    },
    hints: [
      "RTO 超时会把窗口直接砸回 1 MSS，而 3 次重复 ACK 快恢复仅减半，能显著提高累计吞吐。",
      "适当调高初始 ssthresh（如 16 MSS）并延后丢包轮次（如第 8~10 轮）可大幅拉高锯齿面积。",
      "若在 L3 拔尖轨，观察右侧曲线在丢包轮次 k 的高度值，除以 2 向下取整（或直接看第 k+1 轮点的纵坐标）填入核验框。",
    ],
  },
  ch05_04: {
    explanation:
      "TCP 严格按序交付机制在丢包时会卡住后续所有已到达帧，引发严重的**队头阻塞（HOL Blocking）**；实时音视频会议普遍选用无阻塞的 UDP 配合适度的应用层播放抖动缓冲（Jitter Buffer），在延迟与流畅度间取得平衡。",
    formulas: [
      "$D_{\\text{E2E}} = D_{\\text{net}} + D_{\\text{retrans/jitter\\_buf}} \\le 90\\ \\text{ms}$",
    ],
    missions: {
      foundation: "弱网语音通话延迟过高，请切换合适的传输层协议并调节抖动缓冲使延迟与卡顿双达标。",
      standard: "在丢包与 25ms 网络抖动并存的移动弱网下，消除队头阻塞并微调 Jitter Buffer 满足视频会议双项红线。",
      advanced: "在 6% 高丢包恶劣弱网下精确拿捏 Jitter Buffer 甜点窗口（过小吸收不了抖动导致高卡顿，过大导致端到端延迟超 90ms）。",
    },
    slaTargets: {
      foundation: ["延迟 ≤ 90 ms 且卡顿率 ≤ 8%"],
      standard: ["端到端延迟 ≤ 90 ms", "音视频卡顿率 ≤ 8%"],
      advanced: ["6% 丢包下同时压住端到端延迟 ≤ 90 ms 且卡顿率 ≤ 8%"],
    },
    hints: [
      "TCP 在丢包时重传等待会让延迟直接突破 180ms，实时通话必须先切换为 UDP。",
      "切到 UDP 后若 Jitter Buffer 仅 5~15ms，无法平滑 25ms 的网络抖动会导致卡顿率超 10%。",
      "选择 UDP 并将 Jitter Buffer 调至 `20 ~ 45 ms` 甜点区间即可双项达标。",
    ],
  },
  ch05_05: {
    explanation:
      "在 Wireshark 真实抓包排障中，通过显示过滤器定位异常报文后，可根据两个核心证据秒判重传根因：① 重传前是否出现连续 **3 个 `[TCP Dup ACK]`**；② 重传帧与前一帧的**时间戳间隔**（毫秒级立即发出为快重传，静默等待 200ms+ 后发出为 RTO 超时重传）。",
    formulas: [
      "$3 \\times \\text{Dup ACK} + \\Delta t \\approx 1\\text{ms} \\implies \\text{Fast Retransmit};\\quad \\Delta t \\ge 200\\text{ms} \\implies \\text{RTO}$",
    ],
    missions: {
      foundation: "点击“发起 TCP 传输并实时抓包”，在右侧 Wireshark 列表中找出发生重传的报文编号、SYN 协商 MSS 及重传原因。",
      standard: "动态生成 TCP 有损数据流，利用 Wireshark 过滤器 `tcp.flags.syn == 1` 与 `tcp.analysis.retransmission` 提取精确协议取证字段。",
      advanced: "在多包连续流（模型 B）下发起实时抓包，鉴别连续 3 个 Dup ACK 触发的毫秒级快重传特征，准确提交全部三项取证数据。",
    },
    slaTargets: {
      foundation: ["触发抓包并填对全部 3 项取证"],
      standard: ["发起实时抓包流", "准确填对重传帧 No.、协商 MSS 与重传触发机制"],
      advanced: ["在当前流量模型下独立过滤抓包，100% 精确鉴别重传帧号、动态 MSS 与快重传/RTO 机制"],
    },
    hints: [
      "务必先点击拓扑图右上方的绿色“发起 TCP 传输并实时抓包”按钮，右侧 Wireshark 才会捕获到报文！",
      "点击抓包表第 1 行 `[SYN]` 看底部协议解析树里的 `Maximum segment size`；再滚动到底部红字行看第一列 `No.`。",
      "若红字重传前只有 1 个 Dup ACK 且 Time 跳变到 `0.252s`（No.6）选 RTO；若前面有 `#1 #2 #3` 三个 Dup ACK 紧跟重传（No.8）选 3 次重复 ACK 快重传。",
    ],
  },
  ch05_06: {
    explanation:
      "经典 TCP 首部的接收窗口字段仅 16 位（最大表示 $65535\\text{ B} \\approx 64\\text{ KB}$）。在跨洋高带宽长延迟网络（Long Fat Network，高 BDP）中，64KB 窗口发完后绝大部分时间都在空等跨洋 ACK，必须在三次握手启用 **RFC 7323 Window Scale** 左移因子 $2^n$ 将窗口扩展至不小于 BDP。",
    formulas: [
      "$\\text{BDP}_{\\text{Bytes}} = \\frac{R \\times \\text{RTT}}{8},\\quad W_{\\max} = 65535 \\times 2^n \\ge \\text{BDP}_{\\text{Bytes}}$",
    ],
    missions: {
      foundation: "扩展接收窗口跑满高带宽管道。",
      standard: "扩展接收窗口跑满高带宽管道。",
      advanced: "【985/211 拔尖专属】跨洋专线（RTT=80ms）吞吐被经典 64KB 窗口锁死在不足 7 Mbps！请计算管道 BDP 字节数，配置最小够用的 Window Scale 移位因子 n 并开启 SACK 跑满专线。",
    },
    slaTargets: {
      foundation: ["吞吐达标"],
      standard: ["吞吐达标"],
      advanced: ["缩放后最大通告窗口 ≥ BDP", "移位因子 n 紧凑不虚高（最优或 +1 以内）", "开启 SACK 使有效利用率 ≥ 90%"],
    },
    hints: [
      "先算 BDP 字节数：例如 500 Mbps × 0.08 s ÷ 8 = 5,000,000 B（800 Mbps 则为 8,000,000 B）。",
      "求满足 65535 × 2^n ≥ BDP 的最小整数 n（2^6=64 对应 4.19MB，2^7=128 对应 8.38MB）。",
      "将移位因子 n 调至 `7`（500M/800M 均恰好跨过 5MB/8MB 门槛且不浪费内存），并启用 `SACK Permitted`。",
    ],
  },
  ch06_01: {
    explanation:
      "DNS 解析采用“**主机向本地 DNS 递归查询，本地 DNS 向根/TLD/权威服务器迭代查询**”的分工模式，以减轻全球 13 组根服务器负担；解析结果按 TTL 缓存在本地 DNS 内存中，后续查询无需出外网即可毫秒级响应。",
    formulas: [
      "$T_{\\text{冷启动}} = \\text{RTT}_{\\text{LAN}} + 3 \\cdot \\text{RTT}_{\\text{WAN}},\\quad T_{\\text{TTL命中}} = \\text{RTT}_{\\text{LAN}}$",
    ],
    missions: {
      foundation: "进入 LocalDNS 终端配置上游迭代模式与本地缓存，再点击“PC1 执行 nslookup”体验解析加速。",
      standard: "园区 LocalDNS 配置违规（向根服务器强求递归且未开缓存）：请通过 CLI 修正为迭代模式、开启 TTL 缓存，并连续执行两次 nslookup 抓包对比冷启动与缓存命中。",
      advanced: "全流程 DNS 抓包核验：修正 LocalDNS 上游迭代与缓存策略，通过两次连续查询在 Wireshark 中取证对比四级迭代链路与单跳缓存直回。",
    },
    slaTargets: {
      foundation: ["LocalDNS 设为 iterative 且开启缓存", "执行 nslookup 成功解析"],
      standard: ["上游查询模式修正为 iterative", "开启本地 TTL 缓存", "连续发起两次查询验证第 2 次 2ms 缓存命中"],
      advanced: ["完成 iterative + TTL 缓存配置并跑通冷热两次 nslookup 抓包验证"],
    },
    hints: [
      "先在 `LocalDNS` 终端展开底部“命令语法手册”，依次执行迭代模式命令与开启缓存命令。",
      "注意：第 1 次点“PC1 执行 nslookup”是冷启动（把记录写进缓存），必须**再点第 2 次**才能触发 TTL 缓存命中！",
      "在 LocalDNS 输入 `dns forward-mode iterative` 和 `dns cache enable`，然后连续点击两次上方绿色“PC1 执行 nslookup”按钮。",
    ],
  },
  ch06_02: {
    explanation:
      "HTTP/1.0 每加载 1 个资源都要新建 TCP 连接（耗费 $2\\,\\text{RTT}$/对象）；HTTP/1.1 持久连接复用了 TCP 但串行请求仍有队头等待；HTTP/2 在单条 TCP 连接上采用二进制分帧多路复用并发传输所有资源。",
    formulas: [
      "$N_{\\text{RTT, HTTP/1.0}} = 2 \\times (1 + N_{\\text{images}}),\\quad N_{\\text{RTT, HTTP/2}} \\approx 2$",
    ],
    missions: {
      foundation: "多图门户首页在 HTTP/1.0 下加载缓慢，请切换至 HTTP/2 多路复用观察瀑布流并行压缩效果。",
      standard: "针对当前页面的静态资源总数，切换至 HTTP/2 多路复用并定量核算该页面在 HTTP/1.0 非持久连接下的总 RTT 消耗。",
      advanced: "精确核算首屏 HTML + 内嵌图片在 HTTP/1.0 短连接下的握手+请求总 RTT 数，并切换 HTTP/2 验证单连接多流并发。",
    },
    slaTargets: {
      foundation: ["升级为 HTTP/2 多路复用"],
      standard: ["切换 HTTP/2 多路复用", "准确算出 HTTP/1.0 模式下的总 RTT 数"],
      advanced: ["切换 HTTP/2 并精确填入 2×(1+图片数) 对应的 HTTP/1.0 总 RTT 数"],
    },
    hints: [
      "别漏算主文档 `index.html` 本身！总对象数 = `1 个 HTML + N 张图片`。",
      "HTTP/1.0 非持久连接每个对象都要 `1 RTT 三次握手 + 1 RTT 请求响应 = 2 RTT`。",
      "选中“HTTP/2 多路复用”，并将 `2 × (1 + 面板提示的图片张数)` 填入核验框。",
    ],
  },
  ch06_03: {
    explanation:
      "DHCP 客户端开机无 IP，通过 `Discover → Offer → Request → ACK`（DORA）获取租约。由于 Discover 的目的地址是受限广播 `255.255.255.255`，**三层路由器默认阻断不转发**；当 DHCP 服务器跨网段集中部署时，必须在客户端网关接口配置 **DHCP Relay（中继代理）** 将广播转为带 `GIADDR` 的单播。",
    formulas: [
      "$\\text{Broadcast Discover }(255.255.255.255) \\xrightarrow{\\text{Gateway GIADDR}} \\text{Unicast to DHCP Server}$",
    ],
    missions: {
      foundation: "PC1 获取不到 IP 变成了 `169.254.88.4` 断网状态。请在网关 R1 开启 DHCP 中继指向 `172.16.50.10`，再点击“PC1 发起 DHCP DORA 寻租”恢复上网。",
      standard: "跨网段集中式 DHCP 排障：先抓包观察 Discover 广播在网关 R1 被丢弃的现象，再通过华为 VRP 或 Cisco IOS 命令配置中继代理并完成四步获配 IP。",
      advanced: "企业园区网 APIPA (169.254.x.x) 断网排障：在 R1 g0/0 完成中继单播封装指向远端核心地址池服务器，抓包验证 GIADDR 单播中继与 DORA 四步闭环。",
    },
    slaTargets: {
      foundation: ["R1 开启 DHCP 中继指向 172.16.50.10", "PC1 成功获配 192.168.20.x 租约"],
      standard: ["网关 R1 完成中继服务器地址绑定", "触发 PC1 寻租在 Wireshark 抓到完整四步 DORA 报文"],
      advanced: ["独立通过 CLI 配通网关 DHCP Relay 并驱动客户端脱离 169.254 APIPA 获配正式租约"],
    },
    hints: [
      "展开 R1 终端底部的“命令语法手册”：华为 VRP 需敲 `dhcp select relay` 和 `dhcp relay server-ip 172.16.50.10`；Cisco IOS 只需敲 `ip helper-address 172.16.50.10`。",
      "网关配好中继后，PC1 不会自动立刻重发，需要点击拓扑上方的“PC1 发起 DHCP DORA 寻租”（或在 PC1 输入 `ipconfig /renew`）。",
      "完成 R1 中继命令 + 触发一次寻租，看到 PC1 地址变为 `192.168.20.105/24` 即全部达标。",
    ],
  },
  ch06_04: {
    explanation:
      "全栈应用排障讲究**自底向上逐层剥离**：若域名解析返回 `NXDOMAIN (RCODE=3)`，说明问错了 DNS（如私有内网域名误发往公网 `8.8.8.8`）；当域名解析出网关 IP 且 TCP 建连成功，却收到 `HTTP 502 Bad Gateway`，说明故障出在反向代理与后端业务容器之间的端口/连接上。",
    formulas: [
      "$\\text{DNS NXDOMAIN} \\implies \\text{解析层错误};\\quad \\text{HTTP 502} \\implies \\text{网关上游后端连接失败}$",
    ],
    missions: {
      foundation: "内网门户打不开！请先在 PC1 将 DNS 改为内网 `10.0.0.53`，再切换到 Gateway 将后端端口修正为 `8080`，最后点“PC1 执行 curl”拿到 200 OK。",
      standard: "复合应用故障排障：先点一次 curl 抓包观察 NXDOMAIN，修好 DNS 后再点一次 curl 抓包定位 HTTP 502 与后端 TCP RST 拒连，最终修复反向代理恢复 200 OK。",
      advanced: "全链路双层联动排障：综合运用终端诊断与 Wireshark 抓包探针，依次排除内网域名泄露公网导致的 NXDOMAIN 与反向代理上游错配导致的 502 Bad Gateway。",
    },
    slaTargets: {
      foundation: ["修复 PC1 内网 DNS", "修复 Gateway 上游端口为 8080", "curl 返回 HTTP 200 OK"],
      standard: ["排除 DNS NXDOMAIN 故障", "排除 Gateway 502 Bad Gateway 故障", "抓包捕获 HTTP 200 OK 凭证"],
      advanced: ["独立完成客户端 DNS 与网关 Upstream 双层排障并获 HTTP 200 OK 验证"],
    },
    hints: [
      "本实验有两台设备需要操作：先在 `PC1` 终端输入 `dns 10.0.0.53` 解决域名无法解析。",
      "修好 DNS 后点一次探测会看到 HTTP 502（Gateway 连 8081 被 RST 拒绝），此时点击控制台标签切换到 `Gateway`！",
      "在 `Gateway` 终端输入 `upstream-server 172.16.8.99 port 8080`，然后再点一次上方“PC1 执行 curl 访问门户”即可拿到 200 OK。",
    ],
  },
  ch07_01: {
    explanation:
      "混合加密（数字信封）结合了非对称与对称密码之长：发送方随机生成一次性对称会话密钥 $K_s$，用**接收方 Bob 的公钥**封装 $K_s$（确保只有握有私钥的 Bob 能解开），同时用高速 **AES-256-GCM** 对称加密大体积正文。",
    formulas: [
      "$\\text{Envelope} = \\bigl\\langle\\, E_{\\text{PK}_{\\text{Bob}}}(K_s),\\; E_{\\text{AES}}(K_s, M) \\,\\bigr\\rangle$",
    ],
    missions: {
      foundation: "在中间人嗅探链路上正确配对“会话密钥保护方式”与“正文加密算法”，实现机密且高速传输。",
      standard: "辨析公钥保密与私钥签名的密钥方向差异，组装兼具防窃听机密性与微秒级低延迟的 TLS 数字信封。",
      advanced: "零漏洞密码套件组装：避开“误用发送方私钥加密密钥”的经典概念陷阱，达成机密性与 ≤10ms 线速吞吐。",
    },
    slaTargets: {
      foundation: ["使用 Bob 公钥封装会话密钥", "使用 AES-256-GCM 加密业务正文"],
      standard: ["确保仅接收方 Bob 可解密会话密钥", "10MB 数据加解密耗时 ≤ 10 ms"],
      advanced: ["准确配对接收方公钥密钥封装 + AES-GCM 数据流加密"],
    },
    hints: [
      "注意陷阱：Alice 的公钥是全网公开的！如果用 Alice 私钥加密会话密钥，中间人 Eve 用 Alice 公钥就能直接解开！",
      "保密通信必须用“接收方 Bob 的公钥”加密会话密钥，只有 Bob 手里的私钥能解。",
      "第 1 步选“用 Bob 公钥封装 K_s”，第 2 步选“AES-256-GCM 对称流”。",
    ],
  },
  ch07_02: {
    explanation:
      "数字签名与保密方向相反：发送方 Alice 用**自己的私钥**对报文 SHA-256 摘要签名（证明非他人伪造且未被篡改）；而为防止中间人把自己的公钥冒充成 Alice 公钥发给接收方，必须由**权威根 CA** 签发数字证书绑定身份与公钥。",
    formulas: [
      "$\\text{Sig} = \\text{Sign}_{\\text{SK}_{\\text{Alice}}}(\\text{SHA256}(M)),\\quad \\text{Cert}_{\\text{Alice}} = \\text{Sign}_{\\text{SK}_{\\text{CA}}}(\\text{ID}_{\\text{Alice}} \\parallel \\text{PK}_{\\text{Alice}})$",
    ],
    missions: {
      foundation: "为发送方选择正确的签名密钥与权威 CA 证书，并点击篡改测试验证防篡改能力。",
      standard: "构建防篡改、防抵赖且防中间人公钥替换的完整 PKI 数字签名验证链路，并完成 1-bit 雪崩测试。",
      advanced: "完成私钥签名 + Root CA 证书链授信配置，并通过比特篡改注入验证哈希摘要雪崩拦截。",
    },
    slaTargets: {
      foundation: ["选用 Alice 私钥签名", "启用权威 Root CA 证书"],
      standard: ["选用 Alice 私钥签名", "启用权威 Root CA 证书", "完成 1-bit 篡改雪崩检验"],
      advanced: ["三项密码学完整性、不可否认性与公钥真实性检验全部达成"],
    },
    hints: [
      "只有 Alice 自己拥有 Alice 私钥，因此只有用“Alice 私钥”签出的摘要才具有不可否认性。",
      "自签证书无法阻止中间人自己也签一张假证书掉包，必须使用受信任的权威 Root CA 签发证书。",
      "依次选“Alice 私钥”、“权威 Root CA 签发证书”，再点击下方篡改测试按钮完成检验。",
    ],
  },
  ch07_03: {
    explanation:
      "包过滤防火墙按规则编号**自上而下首次命中即终止**执行：必须把针对攻击源的精确 `deny` 规则排在宽泛 `permit` 之前；同时开启无状态 **SYN Cookie** 抵御伪造源 IP 的海量半连接洪泛（SYN Flood）。",
    formulas: [
      "$\\text{First-Match Rule}:\\ \\text{Specific DENY (Top)} \\prec \\text{Explicit PERMIT} \\prec \\text{Implicit DENY ALL}$",
    ],
    missions: {
      foundation: "边界防火墙遭受 `203.0.113.0/24` 洪泛攻击且黑名单被顶部 `permit any` 遮蔽！请进入 FW1 CLI 置顶黑名单规则、开启 `syn-cookie`，再点击“注入攻防混合流量验证”。",
      standard: "应急安全响应：通过防火墙 CLI 修正 ACL 首次命中顺序漏洞并启用无状态 SYN Cookie，确保恶意流量 100% 丢弃且正常客户 HTTPS 443 畅通。",
      advanced: "【五元组最小权限加固】除置顶拦截 `203.0.113.0/24` 与开启 SYN Cookie 外，还必须收紧高危管理端口 TCP 22（禁止外网访问 SSH），最后跑通混合攻防流量验证。",
    },
    slaTargets: {
      foundation: ["置顶 deny 203.0.113.0/24 规则", "开启 SYN Cookie", "混合流量压测通过"],
      standard: ["置顶精确黑名单消除规则遮蔽", "开启 SYN Cookie 使 Backlog 恢复健康", "压测 100% 拦截攻击且零误伤 HTTPS"],
      advanced: ["置顶黑名单 + 开启 SYN Cookie + 封堵外部 TCP 22 端口暴露，攻防流量压测全绿通过"],
    },
    hints: [
      "展开 FW1 终端下方的“命令语法手册”，查看置顶黑名单（rule 5 / 序号 10）与开启 syn-cookie 的命令。",
      "L3 拔尖轨还需额外输入封禁外部访问 TCP 22 端口的 ACL 规则（见语法手册第 2 条）。",
      "在 FW1 依次输入手册中的黑名单命令（L3 加敲封禁 22 端口命令）和 `firewall syn-cookie enable`，最后点击上方绿色“注入攻防混合流量验证”按钮！",
    ],
  },
  ch07_04: {
    explanation:
      "一次现代 Web 访问串联了五层协议栈的全景协作：物理/链路层承载帧传输，网络层多跳路由选路，运输层 TCP 负责可靠与拥塞控制，TLS 1.3 提供前向保密加密，应用层 HTTP/2 多路复用并发渲染。",
    formulas: [
      "$\\text{Throughput} \\approx R \\cdot (1 - \\alpha p) \\cdot \\eta_{\\text{proto}}$",
    ],
    missions: {
      foundation: "自由组合带宽、丢包、跳数、HTTP 版本与 TLS 安全层，观测端到端网络指标联动。",
      standard: "全栈自由沙箱：探索物理带宽、广域网丢包率、路由跳数与 HTTP/2 + TLS 1.3 的综合性能权衡。",
      advanced: "全栈自由沙箱：任意调节各层参数验证跨层性能耦合规律。",
    },
    slaTargets: {
      foundation: ["自由探索并保存实验快照"],
      standard: ["自由探索并保存实验快照"],
      advanced: ["自由探索并保存实验快照"],
    },
    hints: [
      "尝试调高丢包率观察吞吐率衰减。",
      "对比 HTTP/1.1 与 HTTP/2 在多跳高 RTT 下的首屏加载时间差。",
      "随时可点击右下角保存探究快照。",
    ],
  },
};

export function getTopicMissionTicket(
  topicKey: string,
  tier: NetLabTier,
  seed: number,
): ResolvedMissionTicket {
  const detail = TOPIC_GUIDES[topicKey];
  const codeSuffix = ((seed + topicKey.charCodeAt(topicKey.length - 1) * 37) % 9000) + 1000;
  const tierPrefix = tier === "foundation" ? "L1" : tier === "advanced" ? "L3" : "L2";

  if (!detail) {
    return {
      ticketCode: `${tierPrefix}-${codeSuffix}`,
      explanation: "请结合协议栈分层原理完成下方交互实验验证。",
      formulas: [],
      missionBrief: "按照当前等级指标完成网络配置与验证。",
      slaTargets: ["完成实验关键指标并通过系统校验"],
      hints: ["先观察初始故障现象", "检查关键协议参数或设备配置状态", "完成后点击底部提交验证"],
    };
  }

  return {
    ticketCode: `${tierPrefix}-${codeSuffix}`,
    explanation: detail.explanation,
    formulas: detail.formulas ?? [],
    missionBrief: detail.missions[tier],
    slaTargets: detail.slaTargets[tier],
    hints: detail.hints,
  };
}
