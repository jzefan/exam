"""Tiered curriculum metadata, post-lab retrieval challenges, and chapter quizzes for NetLab."""

import hashlib
import uuid
from typing import Literal, TypedDict

TierKey = Literal["foundation", "standard", "advanced"]
SimMode = Literal["topology_sim", "protocol_bench", "sandbox", "linux_vm"]


def compute_user_seed(user_id: uuid.UUID) -> int:
    digest = hashlib.sha256(str(user_id).encode("utf-8")).hexdigest()[:8]
    return int(digest, 16) % 9000 + 1000


class TierOptionMeta(TypedDict):
    key: TierKey
    label: str
    badge: str
    subtitle: str


class TopicMeta(TypedDict):
    key: str
    order: str
    title: str
    en_title: str
    summary: str
    tier_summaries: dict[TierKey, str]
    sim_mode: SimMode
    is_sandbox: bool
    tiers: list[TierKey]
    takeaway_title: str
    takeaway_rule: str


class ChapterMeta(TypedDict):
    key: str
    order: str
    title: str
    en_title: str
    description: str
    topics: list[TopicMeta]


class MicroChallengeMeta(TypedDict):
    prompt: str
    options: list[str]
    answer_index: int
    explanation: str


class QuizQuestionMeta(TypedDict):
    id: str
    prompt: str
    options: list[str]
    answer_index: int
    explanation: str


TIER_OPTIONS: list[TierOptionMeta] = [
    {
        "key": "foundation",
        "label": "L1 基础实操轨",
        "badge": "大专 / 高职",
        "subtitle": "聚焦企业网标准配置、VRP/IOS 命令实操与直观装维排障，配备分步检查点",
    },
    {
        "key": "standard",
        "label": "L2 标准工程轨",
        "badge": "普通本科 / 应用型",
        "subtitle": "聚焦跨层协议联动、随机化故障工单、黑盒排障与实时抓包取证分析",
    },
    {
        "key": "advanced",
        "label": "L3 拔尖深潜轨",
        "badge": "985 / 211 / 408 竞赛",
        "subtitle": "聚焦底层机制博弈、复合故障拓扑、多约束极限调优与 408 级定量推演",
    },
]

TIER_META_MAP: dict[TierKey, TierOptionMeta] = {t["key"]: t for t in TIER_OPTIONS}

ALL_TIERS: list[TierKey] = ["foundation", "standard", "advanced"]
STD_ADV_TIERS: list[TierKey] = ["standard", "advanced"]
ADV_ONLY_TIERS: list[TierKey] = ["advanced"]


def _topic(
    key: str,
    order: str,
    title: str,
    en_title: str,
    summary: str,
    *,
    sim_mode: SimMode = "protocol_bench",
    is_sandbox: bool = False,
    tiers: list[TierKey] = ALL_TIERS,
    l1_summary: str | None = None,
    l3_summary: str | None = None,
    takeaway_title: str = "",
    takeaway_rule: str = "",
) -> TopicMeta:
    return {
        "key": key,
        "order": order,
        "title": title,
        "en_title": en_title,
        "summary": summary,
        "tier_summaries": {
            "foundation": l1_summary or summary,
            "standard": summary,
            "advanced": l3_summary or summary,
        },
        "sim_mode": sim_mode,
        "is_sandbox": is_sandbox,
        "tiers": tiers,
        "takeaway_title": takeaway_title or title,
        "takeaway_rule": takeaway_rule or summary,
    }


NETLAB_CHAPTERS: list[ChapterMeta] = [
    {
        "key": "ch01",
        "order": "01",
        "title": "概述",
        "en_title": "Network Intro",
        "description": "掌握分组交换流水线增益、四大时延瓶颈诊断与五层协议封装分片边界。",
        "topics": [
            _topic(
                "ch01_vm", "00", "Linux 网络接口与连通性", "Linux Network Basics",
                "在 Linux 虚拟机中查看回环接口，发送 ICMP 回显请求并保存观测结果。",
                sim_mode="linux_vm",
                takeaway_title="回环测试的范围",
                takeaway_rule="127.0.0.1 指向本机，收到回显应答说明本机的 IP 协议栈能够收发 ICMP 报文。",
            ),
            _topic(
                "ch01_01",
                "01",
                "电路交换与分组交换",
                "Circuit vs Packet",
                "根据随机链路工单计算最优分组切分长度，权衡存储转发流水线增益与首部开销。",
                l1_summary="对比电路预留与分组切分耗时，调节分组大小使多跳传输快于电路交换。",
                l3_summary="在多跳受限链路上求解使端到端总时延最小的最优分组长度极值点，兼顾首部开销红线。",
                takeaway_title="存储转发流水线与最优分片权衡",
                takeaway_rule="分组越短流水线并行度越高，但固定首部占比 h/P 飙升；最优分组长度需平衡建连节省与首部膨胀。",
            ),
            _topic(
                "ch01_02",
                "02",
                "四大时延与带宽时延积",
                "Latency & BDP",
                "诊断跨城骨干网高延迟工单，区分发送/传播/排队时延瓶颈并核算管道容量 BDP。",
                tiers=STD_ADV_TIERS,
                l3_summary="在流量突发逼近 a→1 的骨干链路上联合调优带宽与包长，同时满足排队收敛与高 BDP 窗口下界。",
                takeaway_title="提带宽只降发送时延，不改传播时延",
                takeaway_rule="发送时延 L/R 取决于网卡速率，传播时延 d/v 取决于物理光纤距离；流量强度 a=Lλ/R 趋近 1 时排队时延指数爆炸。",
            ),
            _topic(
                "ch01_03",
                "03",
                "五层协议封装与效率",
                "Encapsulation",
                "针对给定隧道 MTU 工单规划应用载荷与传输协议，避免 IP 分片并最大化有效载荷率。",
                l1_summary="观察五层首部封装字节构成，调节应用层载荷大小确保不超过以太网 MTU 分片上限。",
                l3_summary="在 GRE/IPsec 隧道扣减 MTU 场景下精确卡住 MSS 上界，实现零 IP 分片且有效载荷率突破极值。",
                takeaway_title="严守 MTU 零分片红线",
                takeaway_rule="一旦 IP 总长 D+H_trans+20 > MTU 触发分片，首部开销翻倍且任一分片丢失即导致整包重传。",
            ),
        ],
    },
    {
        "key": "ch02",
        "order": "02",
        "title": "物理层",
        "en_title": "Physical Layer",
        "description": "通过数字示波器、I/Q 星座图与香农极限工作区掌握基带同步与信道容量边界。",
        "topics": [
            _topic(
                "ch02_01",
                "01",
                "基带编码与时钟同步",
                "Line Coding",
                "分析含长串连 0 的工业串口丢帧波形，切换自同步编码恢复接收端 PLL 锁相。",
                l1_summary="在数字示波器中对比不归零码与曼彻斯特码跳变规律，消除长连 0 导致的接收端失步。",
                l3_summary="在极性反转干扰与长连 0 并发信道下对比曼彻斯特与差分曼彻斯特抗极性翻转能力及波特率代价。",
                takeaway_title="曼彻斯特以双倍波特率换取自同步",
                takeaway_rule="NRZ 遇长连 0/1 无跳变易失步；曼彻斯特每比特中心必跳变自带时钟，代价是波特率 B = 2R_b。",
            ),
            _topic(
                "ch02_02",
                "02",
                "数字调制与星座图",
                "ASK / FSK / QAM",
                "根据实时无线信道 SNR 衰减自适应匹配 QAM 阶数，控制误码率低于安全门限。",
                tiers=STD_ADV_TIERS,
                l3_summary="在时变 AWGN 噪声信道下执行 AMC 自适应调制编码，在 BER < 10⁻⁴ 约束下逼近最高频谱效率。",
                takeaway_title="高阶 QAM 提速但压缩抗噪判决间距",
                takeaway_rule="M-QAM 每码元携带 log₂M 比特；信噪比恶化时星座点扩散越界，必须降阶（64-QAM→16-QAM→QPSK）保连通。",
            ),
            _topic(
                "ch02_03",
                "03",
                "奈氏准则与香农极限",
                "Channel Capacity",
                "联合核算无噪奈氏码元上限与有噪香农容量上限，完成频谱带宽与发射功率预算规划。",
                tiers=STD_ADV_TIERS,
                l3_summary="双约束信道规划：同时受限于奈氏码元阶数上限与香农信噪比极限，求解满足目标吞吐的最小码元进制 M。",
                takeaway_title="实际最高速率取奈氏与香农两者较小值",
                takeaway_rule="C_max = min(2W·log₂M, W·log₂(1+S/N))；有噪信道无论把进制 M 提多高，也无法突破香农极限。",
            ),
        ],
    },
    {
        "key": "ch03",
        "order": "03",
        "title": "数据链路层",
        "en_title": "Data Link Layer",
        "description": "沉浸式演练透明传输、CRC 检错、二层交换机 MAC 自学习、VLAN 隔离与双语法 CLI Trunk 组网。",
        "topics": [
            _topic(
                "ch03_01",
                "01",
                "帧定界与零比特填充",
                "Framing & Bit Stuffing",
                "对含伪定界符 01111110 的原始载荷执行精确零比特填充，验证 HDLC/PPP 透明传输还原。",
                takeaway_title="见五连 1 插 0 实现比特级透明传输",
                takeaway_rule="发送端扫描载荷每遇连续 5 个 1 强制插 0；接收端遇 5 个 1 后见 0 剔除、见 10 判定为帧边界 0x7E。",
            ),
            _topic(
                "ch03_02",
                "02",
                "CRC 循环冗余校验",
                "CRC Generator",
                "计算模 2 除法生成 FCS 校验序列，并在信道中注入单比特/突发差错验证接收端检错余数。",
                takeaway_title="模 2 异或无进借位，余数非零即丢弃",
                takeaway_rule="r 阶生成多项式补 r 个 0 做模 2 除法得 r 位 FCS；链路层 CRC 仅负责无差错接受（检错丢弃），不负责重传。",
            ),
            _topic(
                "ch03_03",
                "03",
                "CSMA/CD 碰撞与退避",
                "CSMA/CD",
                "根据电磁波双向争用期 2τ 约束配置总线跨度与最小帧长，杜绝迟到碰撞漏检。",
                tiers=STD_ADV_TIERS,
                l3_summary="联合推演 2τ 争用期最小帧长下界与二进制指数退避重传时延期望。",
                takeaway_title="最小帧长 L_min = 2τ · R 守住碰撞检测窗口",
                takeaway_rule="必须在第一比特往返最远端（2τ）结束前仍未发完本帧，否则发送方误判成功而漏检碰撞。",
            ),
            _topic(
                "ch03_04",
                "04",
                "交换机自学习与 VLAN 拓扑仿真",
                "Switch & VLAN Sim",
                "在虚拟交换拓扑中触发发包观测泛洪/自学习过程，划分 VLAN 并挂载探针验证广播域隔离。",
                sim_mode="topology_sim",
                l1_summary="在可视化园区交换拓扑中为财务与研发主机划分 VLAN 端口，发包验证同 VLAN 单播学习与异 VLAN 隔离。",
                l3_summary="在多部门交换拓扑中消除未知单播泛洪泄漏与广播风暴，结合实时抓包验证二层转发表收敛。",
                takeaway_title="逆向学习源 MAC，未知/广播限同 VLAN 泛洪",
                takeaway_rule="交换机按入帧源 MAC 建表，按目的 MAC 查表转发；VLAN 在二层彻底切分广播域，跨 VLAN 必须经三层路由。",
            ),
            _topic(
                "ch03_05",
                "05",
                "双交换机 CLI 与 802.1Q Trunk 仿真",
                "Switch CLI & 802.1Q",
                "通过华为 VRP / Cisco IOS 仿真终端配置双交换机 VLAN、Access 与 Trunk 干道，抓包验证 802.1Q Tag。",
                sim_mode="topology_sim",
                l1_summary="按端口规划表在交换机 CLI 中创建 VLAN，配置 Access 接入端口与 Trunk 互联口并 Ping 通同部门主机。",
                l3_summary="排查双交换机跨楼宇 Native VLAN / PVID 错配与 Trunk 白名单修剪故障，抓包核验 4B 802.1Q 标签封装。",
                takeaway_title="Access 进打标出剥离，Trunk 携 802.1Q Tag 透传",
                takeaway_rule="普通网卡不识别 802.1Q 标签故 Access 出口必剥离；交换机间 Trunk 干道仅放行允许列表内的带标帧（Native VLAN 除外）。",
            ),
        ],
    },
    {
        "key": "ch04",
        "order": "04",
        "title": "网络层",
        "en_title": "Network Layer",
        "description": "在虚拟多路由器拓扑中完成 VLSM 子网规划、跨跳 ARP 抓包、静态路由环路排障与 OSPF/RIP 收敛实验。",
        "topics": [
            _topic(
                "ch04_vm", "00", "配置 IPv4 地址与静态路由", "IPv4 Routing",
                "为实验网卡分配地址，添加静态路由并查看 Linux 内核选择的下一跳。",
                sim_mode="linux_vm",
                takeaway_title="下一跳与直连网段",
                takeaway_rule="静态路由的下一跳通常位于出接口的直连网段，内核根据目标地址匹配路由。",
            ),
            _topic(
                "ch04_01",
                "01",
                "CIDR 与 VLSM 子网规划",
                "Subnetting & LPM",
                "针对随机下发的多部门主机规模执行无重叠 VLSM 变长子网切分，并校验最长前缀匹配路由。",
                l1_summary="根据三个部门的主机数量需求计算合适的子网掩码长度（/25~/29），保证地址够用且不超出 /24 总空间。",
                l3_summary="完成零冲突紧凑型 VLSM 地址块对齐分配（高主机数优先对齐边界），将地址碎片浪费率压至理论下界。",
                takeaway_title="可用主机数 2^(32-n)-2，查表遵循最长前缀匹配",
                takeaway_rule="VLSM 划分须按主机数从大到小依次切分以对齐二进制块边界；多条路由同时命中时掩码最长者优先。",
            ),
            _topic(
                "ch04_02",
                "02",
                "跨网段 ARP 与逐跳转发仿真",
                "ARP & Hop-by-Hop Sim",
                "单步运行 PC→交换机→路由器→服务器仿真拓扑，挂载多点探针取证源/目的 IP 与 MAC 逐跳变化。",
                sim_mode="topology_sim",
                takeaway_title="端到端 IP 恒定不变，二层源目 MAC 逐跳重写",
                takeaway_rule="主机发现目的 IP 不在同网段时，ARP 请求的是默认网关 IP 的 MAC，绝不会跨路由器广播请求远端主机 MAC。",
            ),
            _topic(
                "ch04_03",
                "03",
                "多路由器环路排障与 TTL 追踪",
                "Routing Loop & Traceroute",
                "使用虚拟终端 tracert 与单步包仿真定位三路由器拓扑中的路由环路/黑洞，修复转发表恢复最小跳数连通。",
                sim_mode="topology_sim",
                l1_summary="在可视化路由器拓扑中发现互指路由环路导致 TTL 耗尽的现象，修正下一跳指向使 Ping 测试恢复正常。",
                l3_summary="在多路径企业骨干拓扑中同时清除黑洞路由、双向环路与次优绕行路径，确保往返对称且跳数最优。",
                takeaway_title="路由独立逐跳决策，TTL 兜底阻断死循环",
                takeaway_rule="IP 转发无记忆，配置互指即成环；每经过一台路由器 TTL 减 1，归零时丢包并向源端回送 ICMP Time Exceeded（Traceroute 原理）。",
            ),
            _topic(
                "ch04_04",
                "04",
                "RIP 慢收敛与 OSPF 对比",
                "RIP vs OSPF",
                "模拟核心光纤中断，观测 RIP 计数到无穷环路，启用毒性逆转并与 OSPF 全网 LSA 收敛速度对比。",
                tiers=STD_ADV_TIERS,
                l3_summary="定量对比距离向量坏消息慢收敛轮次与 OSPF Dijkstra 最短路径树重算开销，消除双节点环路。",
                takeaway_title="好消息传得快、坏消息传得慢是距离向量通病",
                takeaway_rule="RIP 最大有效跳数 15（16 即不可达），靠水平分割/毒性逆转抑制环路；OSPF 洪泛链路状态构建全网一致拓扑库，收敛快且无环。",
            ),
            _topic(
                "ch04_05",
                "05",
                "双路由器 CLI 双向静态路由排障",
                "Router CLI & Static Route",
                "进入多台路由器 CLI（VRP/IOS）排查端口 Down、接口掩码错配及“有去无回”回程路由缺失故障。",
                sim_mode="topology_sim",
                l1_summary="在 R1 与 R2 终端开启物理接口、配齐接口 IP 与去回双向静态路由，执行 ping 测试达到 100% 连通。",
                l3_summary="全黑盒排障工单：自主通过 show ip route / display ip interface brief 与链路抓包定位单向通（回程黑洞）根因并修复。",
                takeaway_title="能去还要能回：双向路由完备才能 Ping 通",
                takeaway_rule="ICMP Echo Request 到达目的端只完成一半；若返程路由器缺少回源网段路由，抓包将呈现“有 Request 无 Reply”的经典单向丢包。",
            ),
            _topic(
                "ch04_06",
                "06",
                "OSPF 多区域与 CIDR 超网聚合排障",
                "OSPF & Route Aggregation",
                "【拔尖专属】在四路由器双区域拓扑中配置 ABR 超网汇总路由与防环黑洞路由，达成最小路由表规模。",
                sim_mode="topology_sim",
                tiers=ADV_ONLY_TIERS,
                l3_summary="计算连续 4 个业务子网的最精确 CIDR 超网前缀，在边界路由器完成路由聚合并配置 Null0 防环。",
                takeaway_title="最长公共二进制前缀聚合 + Null0 阻断汇总环路",
                takeaway_rule="ABR 向上游通告超网汇总路由可大幅缩减核心路由表并隔离拓扑震荡，同时须在本地指向 Null0 防止未分配子网引发默认路由环路。",
            ),
        ],
    },
    {
        "key": "ch05",
        "order": "05",
        "title": "运输层",
        "en_title": "Transport Layer",
        "description": "演练 ARQ 滑动窗口、TCP 连接状态机、拥塞控制锯齿推演与真实动态抓包取证。",
        "topics": [
            _topic(
                "ch05_01",
                "01",
                "停止等待与滑动窗口 ARQ",
                "Sliding Window",
                "在高时延有损链路上调优停等、GBN 与选择重传 SR 窗口大小，突破信道利用率瓶颈。",
                l1_summary="对比停止等待与流水线滑动窗口的信道利用率差异，调节发送窗口大小使高时延链路不再空等。",
                l3_summary="在给定序号比特位数 k 与丢包率约束下，遵守 SR 窗口上界 W_s ≤ 2^(k-1) 避免新旧序号重叠歧义并最大化有效吞吐。",
                takeaway_title="GBN 累积确认整窗回退，SR 乱序缓存按需重传",
                takeaway_rule="高丢包长距离链路下 GBN 重传惩罚剧烈，SR 仅重传丢失分组；k 位序号下 GBN 最大窗口 2^k-1，SR 最大发送/接收窗口均为 2^(k-1)。",
            ),
            _topic(
                "ch05_02",
                "02",
                "TCP 三次握手与四次挥手状态机",
                "TCP State Machine",
                "根据随机初始序号 ISN 与载荷长度推算握手/挥手各步 seq/ack 号，验证半关闭与 2MSL 保护。",
                takeaway_title="SYN 与 FIN 各占 1 序号，纯 ACK 不消耗序号",
                takeaway_rule="三次握手防历史失效连接请求突然到达服务端浪费资源；主动关闭方 TIME_WAIT 等待 2MSL 确保最后 ACK 可重传且旧报文彻底消亡。",
            ),
            _topic(
                "ch05_03",
                "03",
                "慢开始、拥塞避免与快恢复",
                "Congestion Control",
                "基于慢开始、拥塞避免、RTO 超时与 3-ACK 快恢复机制调优 ssthresh，推算累计吞吐量。",
                tiers=STD_ADV_TIERS,
                l3_summary="408 级精确轮次推演：在受接收窗口 rwnd 与拥塞窗口 cwnd 双重约束（swnd=min(cwnd,rwnd)）下规划最高吞吐轨迹。",
                takeaway_title="超时打回 cwnd=1，三重复 ACK 减半进快恢复",
                takeaway_rule="RTO 超时代表网络严重拥塞（ssthresh=cwnd/2, cwnd=1 重走慢开始）；3 个 Dup ACK 说明仍有报文到达（ssthresh=cwnd/2, cwnd=ssthresh 线性增）。",
            ),
            _topic(
                "ch05_04",
                "04",
                "UDP 与 TCP 实时传输权衡",
                "UDP vs TCP",
                "在弱网抖动丢包环境下复现 TCP 队头阻塞（HOL Blocking），为实时音视频架构选型调参。",
                tiers=STD_ADV_TIERS,
                takeaway_title="TCP 强保序引发队头阻塞，实时交互偏爱 UDP/QUIC",
                takeaway_rule="TCP 丢失 1 个分段会卡住后续所有已到达分段无法交付应用层；实时音视频与 HTTP/3 (QUIC) 基于 UDP 消除传输层队头阻塞。",
            ),
            _topic(
                "ch05_05",
                "05",
                "Wireshark TCP 握手与重传抓包仿真",
                "Live TCP Sniffer",
                "在客户端-路由器-服务端拓扑中注入链路丢包或乱序，实时抓包并用显示过滤器取证重传根因。",
                sim_mode="topology_sim",
                l1_summary="在内置 Wireshark 抓包面板中使用过滤器筛选三次握手与重传帧，读取协商 MSS 与重传报文编号。",
                l3_summary="在拓扑链路上主动触发孤立丢包（RTO）与突发单包丢失（3-DupACK 快重传）两种流量，通过实时抓包时间戳差值取证鉴别。",
                takeaway_title="看 Dup ACK 数量与时间间隔秒判 RTO 还是快重传",
                takeaway_rule="凑齐 3 个 Dup ACK 后毫秒级立即重传为 Fast Retransmission；后续包太少凑不够 3 个 Dup ACK、经历约 200ms+ 空白后重传必为 RTO 超时。",
            ),
            _topic(
                "ch05_06",
                "06",
                "高 BDP 长肥管道与窗口缩放极限调优",
                "Long Fat Network & Window Scale",
                "【拔尖专属】跨洋高带宽长延迟专线吞吐仅占带宽 5%，排查 64KB 经典接收窗口瓶颈并配置 TCP Window Scale 跑满管道。",
                tiers=ADV_ONLY_TIERS,
                takeaway_title="发送窗口必须 ≥ BDP 才能填满跨洋长肥管道",
                takeaway_rule="经典 TCP 首部窗口字段仅 16 位（最大 65535 B），在百兆跨洋高 RTT 链路上远小于 BDP，必须在三次握手启用 Window Scale 移位因子。",
            ),
        ],
    },
    {
        "key": "ch06",
        "order": "06",
        "title": "应用层",
        "en_title": "Application Layer",
        "description": "在虚拟综合拓扑中追踪四级 DNS 解析、对比 HTTP 多路复用瀑布流、排查跨网段 DHCP 中继与网关 502 故障。",
        "topics": [
            _topic(
                "ch06_vm", "00", "发布并访问 HTTP 页面", "Local HTTP Service",
                "修改虚拟机中的站点首页，通过本机 HTTP 服务读取页面并保存响应正文。",
                sim_mode="linux_vm",
                takeaway_title="TCP 端口与 HTTP 正文",
                takeaway_rule="客户端先连接服务监听的 TCP 端口，再发送 HTTP 请求读取资源。",
            ),
            _topic(
                "ch06_01",
                "01",
                "DNS 递归/迭代寻踪与缓存拓扑仿真",
                "DNS Resolution Sim",
                "在主机-本地DNS-根-TLD-权威五节点拓扑中发起 nslookup，抓包验证递归与迭代查询链路及 TTL 缓存加速。",
                sim_mode="topology_sim",
                takeaway_title="主机对本地 DNS 用递归，本地 DNS 对根/TLD 用迭代",
                takeaway_rule="根域名服务器全球负载极重故只指路不代查（迭代）；TTL 缓存使高频域名在本地 DNS 一跳毫秒级返回。",
            ),
            _topic(
                "ch06_02",
                "02",
                "HTTP 连接演进与页面瀑布流",
                "HTTP Waterfall",
                "对比 HTTP/1.0 短连接、HTTP/1.1 持久连接与 HTTP/2 二进制分帧多路复用在多资源页面下的 RTT 消耗。",
                takeaway_title="HTTP/2 单连接二进制流并发彻底告别串行握手开销",
                takeaway_rule="HTTP/1.0 每对象耗 2 RTT；HTTP/1.1 Keep-Alive 省去重复握手但仍有应用层队头阻塞；HTTP/2 多路复用共享单 TCP 连接并发传输。",
            ),
            _topic(
                "ch06_03",
                "03",
                "跨网段 DHCP DORA 租约与中继排障仿真",
                "DHCP Relay Sim",
                "在跨三层路由器的园区拓扑中排查客户端 169.254.x.x 断网故障，通过 CLI 配置 ip helper-address / dhcp select relay 恢复 DORA。",
                sim_mode="topology_sim",
                l1_summary="观察路由器默认阻断 DHCP Discover 广播的现象，在网关接口开启 DHCP 中继并触发客户端成功获取 IP 租约。",
                l3_summary="在网关 CLI 中精确指定远端 DHCP 服务器中继地址并配置地址池租期，抓包验证广播转单播 GIADDR 字段封装与 T1/T2 续约。",
                takeaway_title="路由器隔离二层广播，跨子网分 IP 必配 DHCP Relay",
                takeaway_rule="DHCP Discover 目的 IP 为 255.255.255.255 无法穿透路由器；网关开启中继后填入 GIADDR 转为单播发往核心 DHCP 服务器。",
            ),
            _topic(
                "ch06_04",
                "04",
                "全链路 DNS 与 HTTP 502 故障抓包排障",
                "Full-Stack App Troubleshooting",
                "综合运用终端诊断（nslookup / curl）与实时抓包探针，同时修复内网 DNS 错配（NXDOMAIN）与反向代理上游不可达（502）双故障。",
                sim_mode="topology_sim",
                takeaway_title="分层剥离故障：先验 IP 连通，再查 DNS 解析，后看 HTTP 状态码",
                takeaway_rule="NXDOMAIN 表明所询 DNS 不认识私有域名（需改内网 DNS）；HTTP 502 Bad Gateway 表明客户端到网关 TCP 正常，故障出在网关背后的上游服务。",
            ),
        ],
    },
    {
        "key": "ch07",
        "order": "07",
        "title": "网络安全",
        "en_title": "Network Security",
        "description": "动手组装混合数字信封、校验 CA 签名防篡改、编写防火墙五元组 ACL 抵御洪泛攻击，并在全栈沙箱自由验证。",
        "topics": [
            _topic(
                "ch07_01",
                "01",
                "对称与非对称混合数字信封",
                "Hybrid Encryption",
                "在存在中间人嗅探的链路上组装 TLS 风格混合加密（公钥封装会话密钥 + AES-GCM 加密数据流），兼顾机密性与吞吐性能。",
                takeaway_title="非对称传密钥保安全，对称传数据保吞吐",
                takeaway_rule="RSA/ECDHE 算力昂贵仅用于安全协商短小的对称会话密钥；海量业务报文一律由高速对称密码（AES/ChaCha20）加密。",
            ),
            _topic(
                "ch07_02",
                "02",
                "数字签名与 CA 信任链防中间人",
                "Digital Signature & PKI",
                "应对中间人公钥替换攻击与单比特篡改，结合 SHA-256 哈希摘要、发送方私钥签名与权威 CA 证书验签构建完整信任链。",
                takeaway_title="私钥签名证身份与完整，CA 证书绑定公钥防掉包",
                takeaway_rule="发送方用己方私钥加密摘要生成数字签名；但若公钥本身被中间人替换仍会沦陷，必须由根 CA 对“实体身份+公钥”签名背书。",
            ),
            _topic(
                "ch07_03",
                "03",
                "边界防火墙五元组 ACL 与抗 SYN Flood 仿真",
                "Firewall ACL & Anti-DDoS",
                "在边界防火墙 CLI/规则台中按自顶向下首次命中原则编排五元组 ACL 并启用 SYN Cookie，100% 拦截恶意流且零误伤正常 Web/SSH 业务。",
                sim_mode="topology_sim",
                l1_summary="调整防火墙 ACL 规则先后顺序（精确拒绝置顶、宽泛放行置底）并开启 SYN Cookie，恢复正常用户访问。",
                l3_summary="编写精确五元组扩展 ACL（区分恶意网段、内网运维 SSH 与公众 HTTPS 流量）结合无状态 SYN Cookie 消除半连接队列溢出。",
                takeaway_title="ACL 自上而下首次命中即终止，精确规则务必置顶",
                takeaway_rule="若将 permit ip any any 放在前面，后续所有 deny 规则永久失效；SYN Cookie 将连接信息编码进初始 ISN，收到第三次握手 ACK 前零内存分配。",
            ),
            _topic(
                "ch07_04",
                "04",
                "全栈自由实验台",
                "Full-Stack Sandbox",
                "自由组合链路带宽/丢包、跳数、拥塞策略、HTTP 版本与 TLS 安全层，实时联测端到端性能。",
                sim_mode="sandbox",
                is_sandbox=True,
                takeaway_title="跨层协同视角审视端到端网络性能",
                takeaway_rule="真实互联网体验由物理带宽距离、路由跳数、TCP 拥塞恢复与 HTTP/TLS 握手往返共同决定。",
            ),
        ],
    },
]

TOPIC_MAP: dict[str, tuple[str, TopicMeta]] = {
    topic["key"]: (chapter["key"], topic)
    for chapter in NETLAB_CHAPTERS
    for topic in chapter["topics"]
}

CHAPTER_MAP: dict[str, ChapterMeta] = {c["key"]: c for c in NETLAB_CHAPTERS}


def get_chapters_for_tier(tier: TierKey) -> list[ChapterMeta]:
    """Filter chapters and re-number topic display order cleanly for the target tier."""
    out: list[ChapterMeta] = []
    for ch in NETLAB_CHAPTERS:
        filtered_topics: list[TopicMeta] = []
        for idx, t in enumerate([tp for tp in ch["topics"] if tier in tp["tiers"]], start=1):
            copied = dict(t)
            copied["order"] = f"{idx:02d}"
            copied["summary"] = t["tier_summaries"].get(tier, t["summary"])
            filtered_topics.append(copied)  # type: ignore[arg-type]
        if filtered_topics:
            ch_copy = dict(ch)
            ch_copy["topics"] = filtered_topics
            out.append(ch_copy)  # type: ignore[arg-type]
    return out


# ---------------------------------------------------------------------------
# Post-Lab Counterfactual Retrieval Challenges (Memory Consolidation Step 4)
# ---------------------------------------------------------------------------
TOPIC_CHALLENGES: dict[str, MicroChallengeMeta] = {
    "ch01_vm": {
        "prompt": "拔掉主机的网线后，ping 127.0.0.1 为什么仍能收到应答？",
        "options": ["交换机会缓存 ICMP 报文", "回环报文由本机协议栈处理", "DNS 会自动切换网卡"],
        "answer_index": 1,
        "explanation": "回环地址的流量在本机内核中完成收发。",
    },
    "ch04_vm": {
        "prompt": "访问 198.51.100.7 时，路由表中的 via 192.0.2.1 表示什么？",
        "options": ["报文的下一跳", "报文的最终目的地址", "本机的源地址"],
        "answer_index": 0,
        "explanation": "内核保留报文的目的 IP，并通过出接口将它交给下一跳。",
    },
    "ch06_vm": {
        "prompt": "服务只监听 8080 端口时，省略 HTTP 地址中的端口会连接到哪里？",
        "options": ["上次成功连接的端口", "8080 端口", "默认的 80 端口"],
        "answer_index": 2,
        "explanation": "HTTP 默认使用 TCP 80 端口，使用其他端口时需要在 URL 中写明。",
    },
    "ch01_01": {
        "prompt": "【变式追问】刚才你通过切分分组利用流水线缩短了总耗时；如果把分组长度 P 继续无限切小到接近首部长度 h（如 P=24B, h=20B），端到端总时延反而会暴涨，为什么？",
        "options": [
            "分组太小会导致光纤传播速度 v 变慢",
            "有效载荷仅剩 4B，分组总数 N 剧增且 83% 带宽都在传重复首部，发送总比特数翻了数倍",
            "路由器禁止转发小于 500B 的分组",
            "电路交换会自动抢占分组交换的带宽",
        ],
        "answer_index": 1,
        "explanation": "当 P 趋近于 h 时，每个分组净荷 P-h 极小，导致分组数量 N 急剧膨胀，整条链路几乎全在传输协议首部，总发送时延反而远超电路交换。",
    },
    "ch01_02": {
        "prompt": "【变式追问】假设刚才跨洋光纤距离固定为 4000 km（传播时延 20 ms），即使把网卡带宽从 100 Mbps 升级到 100 Gbps，发送 1 个 64B 小探测包的单程总时延能降到 5 ms 以内吗？",
        "options": [
            "能，带宽翻了 1000 倍，总时延也会缩小 1000 倍",
            "不能，光速传播时延 20 ms 是物理距离硬下界，升带宽只能把微秒级发送时延压得更小",
            "能，只要同时把到达速率 λ 调低即可",
            "不能，因为处理时延会增加到 50 ms",
        ],
        "answer_index": 1,
        "explanation": "端到端时延 ≥ 传播时延 d/v = 20 ms。高带宽能极大缩短大文件发送时延 L/R，但无法突破电磁波在介质中的光速物理极限。",
    },
    "ch01_03": {
        "prompt": "【变式追问】若刚才路径中间新增了一段 GRE 隧道，使链路有效 MTU 从 1500B 缩减为 1476B，且发送端 IP 首部设置了 DF=1（禁止分片），发送 1460B TCP 载荷时会发生什么？",
        "options": [
            "隧道入口路由器丢弃该包并回送 ICMP Fragmentation Needed，若该 ICMP 被防火墙拦截则形成 PMTUD 黑洞",
            "路由器会自动将 TCP 载荷压缩成 1000B 后继续转发",
            "数据链路层自动把以太网帧扩充为巨型帧通过",
            "没有任何影响，接收端会自动补齐丢失字节",
        ],
        "answer_index": 0,
        "explanation": "1460B 载荷 + 20B TCP + 20B IP = 1500B > 1476B，且 DF=1 禁止分片，路由器只能丢包并回发 ICMP 差错触发路径 MTU 发现（PMTUD）。",
    },
    "ch02_01": {
        "prompt": "【变式追问】如果现场施工人员不小心把双绞线的正负极接反了（导致所有高低电平彻底反转），哪种基带编码依然能被接收端 100% 正确译出原始 0/1 序列？",
        "options": [
            "不归零编码 NRZ",
            "标准曼彻斯特编码",
            "差分曼彻斯特编码（靠起始边界“有无跳变”而非绝对高低电平判别 0/1）",
            "单极性归零码 RZ",
        ],
        "answer_index": 2,
        "explanation": "极性接反会把标准曼彻斯特的上跳变下跳（0 和 1 全部颠倒），而差分曼彻斯特仅看比特边界处“是否发生跳变”，对极性反转完全免疫！",
    },
    "ch02_02": {
        "prompt": "【变式追问】手机从路由器旁走到隔两堵墙的卧室时，Wi-Fi 信号信噪比从 28 dB 跌至 9 dB，网卡固件为了不断网会立即执行什么动作？",
        "options": [
            "从 64-QAM 自动降阶到 QPSK，牺牲峰值速率以拉大星座点间距保住低误码率",
            "升阶到 256-QAM 强行抢发数据",
            "关闭 CRC 校验忽略所有误码",
            "把载波频率直接降为直流电",
        ],
        "answer_index": 0,
        "explanation": "这就是现代无线通信的 AMC（自适应调制编码）：低 SNR 下退守低阶 QPSK 扩大判决容限，避免断流。",
    },
    "ch02_03": {
        "prompt": "【变式追问】某电话信道带宽 W = 3 kHz、信噪比 S/N = 15（约 11.8 dB），工程师试图通过采用 32 进制（M=32）调制把无差错速率提升到 30 kbps，能否实现？",
        "options": [
            "可以实现，因为奈氏公式 2×3k×log₂32 = 30 kbps",
            "无法实现！有噪信道受香农极限硬约束 C = 3k×log₂(1+15) = 12 kbps，超过 12 kbps 必有无法消除的误码",
            "可以实现，只要改用曼彻斯特编码即可",
            "无法实现，因为码元速率不能超过 1 kBaud",
        ],
        "answer_index": 1,
        "explanation": "香农公式给出了有噪信道无差错传输的绝对天花板（12 kbps），盲目提高码元进制 M 只会让星座点淹没在噪声里。",
    },
    "ch03_01": {
        "prompt": "【变式追问】如果原始载荷中恰好是连续 5 个 1 后面本来就跟着一个真实的 0（即 `0111110`），发送端还会不会插入填充 0？为什么？",
        "options": [
            "不会插 0，因为本来就不是 6 个 1",
            "必须同样无条件插 0（变成 `01111100`）！否则接收端看到 5 个 1 后的真 0 会误当成填充位删掉，导致数据少 1 位",
            "直接把第 5 个 1 改成 0",
            "把整帧拆成两个独立帧发送",
        ],
        "answer_index": 1,
        "explanation": "这是零比特填充最经典的易错点！接收端规则是“见 5 个 1 后的 0 一律删掉”，所以发送端只要见 5 个 1 就必须无条件插 0，才能保证可逆还原。",
    },
    "ch03_02": {
        "prompt": "【变式追问】在刚才的以太网数据链路层中，当接收端通过 CRC 模 2 除法算得余数 R ≠ 0 发现坏帧后，以太网网卡接下来会怎么做？",
        "options": [
            "立即向发送端回发一个链路层 NACK 要求重传",
            "利用 FCS 自动定位是哪一位错了并原地纠错还原",
            "静默丢弃该坏帧！以太网链路层提供无确认无连接服务，是否重传交由上层（如 TCP 超时/快重传）决定",
            "把坏帧继续交给 IP 层打上警告标记",
        ],
        "answer_index": 2,
        "explanation": "有线以太网误码率极低，链路层只检错静默丢弃（不确认、不重传），重传恢复由端到端运输层 TCP 负责。",
    },
    "ch03_03": {
        "prompt": "【变式追问】若把传统半双工集线器（Hub）升级为全双工以太网交换机（Switch）点对点连接主机，还需要运行 CSMA/CD 协议并受 2τ 争用期距离限制吗？",
        "options": [
            "仍然需要，且网线越长最小帧长必须越大",
            "不再需要 CSMA/CD！全双工收发走独立线对/信道互不碰撞（仍保留 64B 最小帧长仅为兼容帧格式标准）",
            "需要改用令牌环协议",
            "只在发送广播帧时需要开启 CSMA/CD",
        ],
        "answer_index": 1,
        "explanation": "全双工交换式以太网彻底消除了冲突域（每条链路收发独立无碰撞），因此无需 CSMA/CD。",
    },
    "ch03_04": {
        "prompt": "【变式追问】刚才主机 A（VLAN 10）与主机 C（VLAN 20）连在同一台二层交换机上；如果强行把主机 C 的 IP 也改成和主机 A 同一网段（如 192.168.10.99/24），A 能直接 ping 通 C 吗？",
        "options": [
            "能通，只要 IP 在同一子网就能直接通信",
            "不通！A 发出的 ARP 广播帧被二层交换机严格限制在 VLAN 10 端口内，根本无法泛洪到 VLAN 20 的端口",
            "只有第一次不通，第二次自学习后就能通",
            "交换机会自动合并 VLAN 10 和 VLAN 20",
        ],
        "answer_index": 1,
        "explanation": "二层转发先于三层或同网段通信依赖二层 ARP 广播；不同 VLAN 的端口二层完全隔离，即使配同网段 IP 也拿不到对方 MAC。",
    },
    "ch03_05": {
        "prompt": "【变式追问】在刚才的双交换机 Trunk 拓扑中，为什么连接员工电脑 PC1 的端口必须配成 Access 模式，而不能直接配成携带 802.1Q 标签的 Trunk 模式？",
        "options": [
            "因为 Trunk 端口物理网速只有 10 Mbps",
            "因为普通终端 PC 网卡默认不识别含 4 字节 802.1Q Tag 的以太网帧，收到带标帧会因类型字段不识别或超长而丢弃",
            "因为 Access 端口才能插光纤",
            "因为 Trunk 端口无法学习源 MAC 地址",
        ],
        "answer_index": 1,
        "explanation": "Access 口连接终端主机，出口必须剥离 VLAN Tag 还原为标准无标签以太网帧；Trunk 口用于交换机互联，保留 802.1Q Tag 区分多 VLAN 流量。",
    },
    "ch04_01": {
        "prompt": "【变式追问】路由器转发表中同时存在三条路由：① `192.168.10.0/24 → R2`、② `192.168.10.64/26 → R3`、③ `0.0.0.0/0 → R4`。收到目的 IP 为 `192.168.10.90` 的分组会发给谁？",
        "options": [
            "发给 R2，因为 /24 最先配置",
            "发给 R3！.90 落在 .64~.127 区间内，同时匹配 ①②③，按最长前缀匹配原则 /26 前缀最长胜出",
            "发给 R4 默认路由",
            "同时复制三份发给 R2、R3、R4",
        ],
        "answer_index": 1,
        "explanation": "192.168.10.64/26 覆盖 .64~.127，.90 命中全部三条路由，路由器严格按掩码前缀最长（/26 > /24 > /0）选择下一跳 R3。",
    },
    "ch04_02": {
        "prompt": "【变式追问】主机 H1 (10.0.1.2/24) 首次 ping 跨路由器的远端服务器 H2 (10.0.3.9/24) 时，H1 发出的 ARP 广播请求报文里“目标 IP 地址（Target IP）”填的是谁的 IP？",
        "options": [
            "远端服务器 H2 的 IP (10.0.3.9)",
            "本网段默认网关路由器接口的 IP (10.0.1.1)",
            "全 1 广播 IP (255.255.255.255)",
            "DNS 服务器的 IP",
        ],
        "answer_index": 1,
        "explanation": "H1 用自身子网掩码与目的 IP 相与发现不在同网段，必须交由默认网关代转，因此 ARP 请求询问的是本网段默认网关的 MAC 地址。",
    },
    "ch04_03": {
        "prompt": "【变式追问】在刚才的路由环路实验中，运维工具 `tracert / traceroute` 正是巧妙利用了 IP 首部的哪个机制来逐跳探测沿途每一台路由器 IP 的？",
        "options": [
            "主动依次发送 TTL=1, 2, 3... 的探测包，收集沿途各跳路由器因 TTL 归零回送的 ICMP Time Exceeded 源地址",
            "向全网发送广播 ARP 请求所有路由器汇报自身 IP",
            "读取以太网帧头的源 MAC 列表反查厂商",
            "要求沿途交换机在 TCP 载荷末尾追加名字",
        ],
        "answer_index": 0,
        "explanation": "Traceroute 从 TTL=1 递增发包，第 k 跳路由器将 TTL 减为 0 后丢包并回发 ICMP 超时差错报文，从而暴露第 k 跳路由器的接口 IP。",
    },
    "ch04_04": {
        "prompt": "【变式追问】RIP 协议把路由信息封装在什么报文里周期广播，而 OSPF 又是如何封装链路状态通告（LSA）的？",
        "options": [
            "两者都基于 TCP 80 端口传输",
            "RIP 基于应用层 UDP 520 端口传输距离向量；OSPF 直接封装在网络层 IP 数据报内（协议号 89），不经过 TCP/UDP",
            "RIP 直接用以太网帧封装，OSPF 用 UDP 封装",
            "两者都封装在 ICMP 报文中",
        ],
        "answer_index": 1,
        "explanation": "这是经典高频考点：RIP 属于应用层协议（跑在 UDP 520 上），而 OSPF 直接使用 IP 层封装（IP 首部协议字段 = 89）并自带可靠确认机制。",
    },
    "ch04_05": {
        "prompt": "【变式追问】若你在 R1 上配对了去往 172.16.20.0/24 的静态路由，但忘了在 R2 上配回往 192.168.10.0/24 的回程路由，此时在 R2 与服务器之间的网线上挂载 Wireshark 探针并从 PC1 执行 ping，会抓到什么？",
        "options": [
            "什么报文都抓不到，因为 R1 根本不会发包",
            "能抓到到达服务器的 ICMP Echo Request，甚至服务器发出的 Echo Reply，但 Reply 到了 R2 因无回程路由被丢弃！",
            "只能抓到 ARP 报文，抓不到 ICMP",
            "抓到大量 TCP RST 复位报文",
        ],
        "answer_index": 1,
        "explanation": "去程路由完备故 Echo Request 能顺利抵达服务器；服务器回送 Echo Reply 交给网关 R2 时，R2 查路由表找不到 192.168.10.0/24 只能丢包。",
    },
    "ch04_06": {
        "prompt": "【变式追问】把 `172.16.4.0/24`、`172.16.5.0/24`、`172.16.6.0/24`、`172.16.7.0/24` 四个连续子网在 ABR 上做最精确无冗余的 CIDR 超网路由聚合，聚合后的网络前缀是？",
        "options": [
            "172.16.0.0/21",
            "172.16.4.0/22（第 3 字节 4~7 二进制前 6 位 `000001` 完全一致，16+6=22）",
            "172.16.4.0/21",
            "172.16.0.0/16",
        ],
        "answer_index": 1,
        "explanation": "4=00000100, 5=00000101, 6=00000110, 7=00000111，前 22 位完全相同且恰好覆盖 4~7 无多余网段，精确超网为 172.16.4.0/22。",
    },
    "ch05_01": {
        "prompt": "【变式追问】若采用 3 比特给帧编号（序号空间 0~7 共 8 个序号），在选择重传（SR）协议中，如果错误地把发送窗口和接收窗口都配成 5（超过 2^(3-1)=4），会发生什么严重后果？",
        "options": [
            "仅会稍微增加一点 CPU 占用，数据完全正确",
            "当某批 ACK 全部丢失引发重传时，接收端无法区分收到的 `序号 0` 是上一轮重传的旧帧还是下一轮刚发出的新帧，导致重复数据交付！",
            "交换机会拒绝转发窗口大于 4 的帧",
            "会自动退化为停止等待协议",
        ],
        "answer_index": 1,
        "explanation": "SR 必须满足 W_s + W_r ≤ 2^k（通常 W_s = W_r ≤ 2^(k-1)），否则新旧两个滑动窗口在序号环上发生重叠，接收方无法分辨重传旧帧与新帧。",
    },
    "ch05_02": {
        "prompt": "【变式追问】四次挥手结束时，为什么主动关闭连接的一方发完最后一个 ACK 后不能立刻进入 CLOSED，而必须停留在 `TIME_WAIT` 状态苦等 2MSL？",
        "options": [
            "为了等待 DNS 缓存过期",
            "① 防止最后一个 ACK 丢失时能重传（否则对端收不到 ACK 无法正常关闭而不断重发 FIN）；② 让本连接残留的旧报文在网络中彻底消亡",
            "为了继续向对方发送新的业务请求数据",
            "因为操作系统定时器最小精度就是 2 分钟",
        ],
        "answer_index": 1,
        "explanation": "2MSL（两倍最长报文段寿命）兼顾“可靠走完挥手最后一步（1 MSL 去 ACK + 1 MSL 对端超时重发 FIN）”与“清空同四元组历史游荡报文”两大使命。",
    },
    "ch05_03": {
        "prompt": "【变式追问】在刚才的拥塞控制实验中，若某一轮算得拥塞窗口 `cwnd = 32 MSS`，但此时接收端通过 TCP 首部窗口字段通告自己剩余缓存接收窗口 `rwnd = 12 MSS`，发送端实际最多能发多少数据？",
        "options": [
            "32 MSS（以拥塞窗口为准）",
            "12 MSS！实际发送窗口上限取流量控制与拥塞控制两者的较小值：swnd = min(cwnd, rwnd)",
            "22 MSS（取两者平均值）",
            "44 MSS（两者相加）",
        ],
        "answer_index": 1,
        "explanation": "TCP 同时受网络承受能力（cwnd 拥塞控制）与接收方缓存余量（rwnd 流量控制）约束，实际发送窗口永远不超过 min(cwnd, rwnd)。",
    },
    "ch05_04": {
        "prompt": "【变式追问】既然 HTTP/2 已经实现了单条 TCP 连接上的多路复用，为什么 HTTP/3 还要彻底抛弃 TCP、改在 UDP 之上重新设计 QUIC 协议？",
        "options": [
            "因为 TCP 首部无法放进 IPv6 数据报",
            "因为 HTTP/2 虽然解决了应用层阻塞，但底层单条 TCP 一旦丢 1 个包，操作系统内核仍会卡住该连接上所有并发的 HTTP/2 流（传输层队头阻塞）！",
            "因为 UDP 自带更强的加密算法",
            "因为路由器优先转发所有 UDP 报文",
        ],
        "answer_index": 1,
        "explanation": "QUIC 在 UDP 之上按独立 Stream 实现可靠传输：流 A 丢包重传只停流 A，流 B/C 的已到达数据可立即交付渲染，彻底根除队头阻塞。",
    },
    "ch05_05": {
        "prompt": "【变式追问】在 Wireshark 抓包中，如果你看到客户端发出的 TCP 报文段长度竟然高达 4380 字节（远超 1500B MTU），但网络却完全正常没有分片报错，最常见的原因是什么？",
        "options": [
            "网线自动升级成了万兆无线信道",
            "本机网卡启用了 TSO（TCP Segmentation Offload 分段卸载），Wireshark 在协议栈递交网卡前抓到了大包，物理发往网线前已由网卡硬件切成了 1460B 标准段",
            "TCP MSS 失效了",
            "路由器把多个包粘在了一起",
        ],
        "answer_index": 1,
        "explanation": "这是真实工程抓包必知常识！本机抓包位于内核驱动层（网卡硬件 TSO 切分之前），因此常看到数千字节的大段，实际线上仍是合规帧。",
    },
    "ch05_06": {
        "prompt": "【变式追问】一条带宽 1 Gbps、RTT = 80 ms 的跨洋专线，其带宽时延积 BDP 约为 10 MB；若三次握手时漏带了 `Window Scale` 选项，后续通信中还能动态补发开启窗口缩放吗？",
        "options": [
            "可以，随时在普通 ACK 报文里附带即可",
            "不能！RFC 规定 TCP Window Scale 选项只能在三次握手的 SYN 与 SYN-ACK 报文中协商，建连后无法中途补开，吞吐将被锁死在 64KB/80ms ≈ 6.5 Mbps",
            "只要调大路由器 MTU 就能自动突破",
            "开启选择重传 SACK 即可替代窗口缩放",
        ],
        "answer_index": 1,
        "explanation": "Window Scale 移位因子仅在 SYN 握手阶段交换，若中间防火墙剥离该选项或未开启，长肥管道吞吐率将暴跌百倍。",
    },
    "ch06_01": {
        "prompt": "【变式追问】为什么标准 DNS 域名查询默认使用无连接的 UDP 53 端口，而在主辅权威服务器同步区域文件（Zone Transfer）或响应超过 512B 时又会切换到 TCP 53 端口？",
        "options": [
            "UDP 查询省去了三次握手 1 RTT 开销（1 去 1 回极速完成）；而大响应或区域同步数据量大且需严格可靠完整传输，故切换 TCP",
            "因为根服务器不支持 TCP",
            "因为本地主机禁止使用 TCP 53",
            "UDP 比 TCP 更难被黑客劫持",
        ],
        "answer_index": 0,
        "explanation": "短小的单次请求-应答场景下，UDP 零建连开销可将解析延迟减半；大数据块同步或截断重查（TC=1）时则利用 TCP 的可靠性与大报文传输能力。",
    },
    "ch06_02": {
        "prompt": "【变式追问】在浏览器打开一个全新 HTTPS 网站（基于 TLS 1.3 + HTTP/2，无缓存会话）拉取首屏 HTML 时，在真正发出 HTTP GET 请求前至少要经历几个 RTT 的握手？",
        "options": [
            "0 个 RTT",
            "2 个 RTT（1 RTT 完成 TCP 三次握手 + 1 RTT 完成 TLS 1.3 密钥协商，若换用 TLS 1.2 则需 1+2=3 个 RTT）",
            "6 个 RTT",
            "10 个 RTT",
        ],
        "answer_index": 1,
        "explanation": "TLS 1.3 将加密握手从 TLS 1.2 的 2-RTT 精简到了 1-RTT，叠加上底层 TCP 三次握手的 1-RTT，首次冷启动建连共需 2 个 RTT。",
    },
    "ch06_03": {
        "prompt": "【变式追问】如果园区网内同时有两台合法 DHCP 服务器都收到了客户端的 Discover 广播并各自回发了 Offer，客户端最终确定选用其中一台后，为什么第 3 步 `DHCP Request` 仍然要以**广播**方式发出？",
        "options": [
            "因为客户端网卡不支持单播",
            "一箭双雕：既向被选中的服务器正式请求确认该 IP，又同时广而告之通知其他未被选中的 DHCP 服务器“我已选别人，请立即回收刚预留给我的 Offer 地址”！",
            "为了穿透三层路由器",
            "为了让交换机清空 MAC 地址表",
        ],
        "answer_index": 1,
        "explanation": "此时客户端尚未正式获得 ACK 授权（源 IP 仍为 0.0.0.0），且广播带有 Server Identifier 选项的 Request 可让落选服务器及时释放预留地址。",
    },
    "ch06_04": {
        "prompt": "【变式追问】排查 Web 故障时，如果浏览器报的是 `HTTP 504 Gateway Timeout` 而非刚才的 `502 Bad Gateway`，这两者在根因定位上最核心的区别是什么？",
        "options": [
            "504 是客户端断网，502 是 DNS 解析失败",
            "502 代表上游服务拒绝连接或返回了非法响应（如进程崩溃端口未监听）；504 代表上游连接已建立但迟迟不返回结果直至网关等待超时（如慢 SQL 死锁卡死）",
            "504 说明防火墙拦截了客户端的 443 端口",
            "两者完全相同没有任何区别",
        ],
        "answer_index": 1,
        "explanation": "运维黄金区分：502 多查后端进程宕机/端口未起/连接被拒；504 多查后端接口执行过慢、死锁或上游网络高丢包超时。",
    },
    "ch07_01": {
        "prompt": "【变式追问】现代 TLS 1.3 强制要求使用临时椭圆曲线密钥交换（ECDHE）替代传统静态 RSA 密钥传输，其实现的核心安全特性“前向保密（Forward Secrecy）”意味着什么？",
        "options": [
            "加解密速度比明文传输还要快",
            "即使服务器长期私钥在三年后不幸泄露，黑客也无法解密今天已经抓包录存下来的历史加密流量（因每次会话临时公私钥用完即毁）",
            "不再需要 CA 数字证书验证服务器身份",
            "可以完全防御 DDoS 带宽洪泛攻击",
        ],
        "answer_index": 1,
        "explanation": "静态 RSA 一旦服务器私钥被盗，过去录下的所有密文都能反解出对称密钥；ECDHE 每次握手动态生成一次性临时密钥对，用完即焚，实现前向保密。",
    },
    "ch07_02": {
        "prompt": "【变式追问】客户端校验证书时，浏览器拿什么去解密验证“服务器证书上附带的 CA 数字签名”是否真实合法？",
        "options": [
            "用该网站服务器自己的公钥",
            "用客户端自己生成的随机对称密钥",
            "用操作系统/浏览器出厂内置受信任根证书库中对应签发机构（CA）的公钥！",
            "直接发邮件询问网站管理员",
        ],
        "answer_index": 2,
        "explanation": "证书本身承载的是“待验证的服务器公钥”，绝不能自证清白；必须由上级 CA 私钥签名，客户端用本地预置受信任的 CA 公钥逐级验签至根 CA。",
    },
    "ch07_03": {
        "prompt": "【变式追问】如果在配置企业边界防火墙扩展 ACL 时，你在最后写了 `deny ip 203.0.113.0/24 any`，但忘了在末尾写任何 `permit` 语句，正常员工访问外网会发生什么？",
        "options": [
            "正常员工流量不受影响全部放行",
            "全员断网！Cisco IOS 等标准企业防火墙 ACL 末尾默认隐藏一条隐式 `deny ip any any`，未显式放行的合法流量将被全部拦截",
            "防火墙会自动报错拒绝保存配置",
            "只有 ICMP Ping 被拦截，网页浏览正常",
        ],
        "answer_index": 1,
        "explanation": "标准网络设备 ACL 默认末尾存在隐式全拒（Implicit Deny All），编写黑名单拦截规则后务必显式放行合法业务流量。",
    },
}

# ---------------------------------------------------------------------------
# Standard Quizzes (Preserves exact keys & answers for L2 Standard tier)
# ---------------------------------------------------------------------------
NETLAB_QUIZZES: dict[str, list[QuizQuestionMeta]] = {
    "ch01": [
        {
            "id": "ch01_q1",
            "prompt": "在“01 电路交换与分组交换”实验中，当报文总长很大且链路跳数较多时，分组交换相比报文交换能显著降低端到端时延的核心原因是？",
            "options": [
                "分组交换不需要在路由器排队",
                "分组在多段链路上形成了流水线并行传输",
                "分组交换不需要任何首部开销",
                "分组交换的传播速度比电路交换更快",
            ],
            "answer_index": 1,
            "explanation": "分组切分后，第 1 个分组在下一跳转发的同时，第 2 个分组已在前一跳发送，形成存储转发流水线，从而大幅缩短总耗时。",
        },
        {
            "id": "ch01_q2",
            "prompt": "在“02 四大时延与带宽时延积”实验中，仅将链路带宽 R 从 10 Mbps 提升到 100 Mbps（光纤距离与分组长度不变），哪种时延基本不会减小？",
            "options": ["发送时延", "传播时延", "排队溢出概率", "以上都会等比例减小"],
            "answer_index": 1,
            "explanation": "传播时延取决于物理距离 d 与电磁波在介质中的传播速度 v（d/v），与链路带宽 R 无关。",
        },
        {
            "id": "ch01_q3",
            "prompt": "若一条光纤链路长度为 2000 km（传播速度约 2×10⁸ m/s），带宽为 100 Mbps，则该链路的带宽时延积（BDP）约为多少比特？",
            "options": ["10⁴ bit", "10⁵ bit", "10⁶ bit", "10⁷ bit"],
            "answer_index": 2,
            "explanation": "传播时延 d_prop = 2×10⁶ m / (2×10⁸ m/s) = 0.01 s；BDP = 100×10⁶ bit/s × 0.01 s = 10⁶ bit。",
        },
        {
            "id": "ch01_q4",
            "prompt": "在“03 五层协议封装与效率”实验中，当应用层数据不断增大导致 IP 层总长度超过 1500 B（标准以太网 MTU）时，会发生什么？",
            "options": [
                "物理层自动提高调制阶数",
                "网络层将 IP 数据报切分为多个分片",
                "运输层自动将 TCP 降级为 UDP",
                "数据链路层直接丢弃且不通知上层",
            ],
            "answer_index": 1,
            "explanation": "当 IP 数据报总长度大于链路层 MTU（通常 1500 B）且未设置 DF 标志时，网络层会进行 IP 分片。",
        },
    ],
    "ch02": [
        {
            "id": "ch02_q1",
            "prompt": "在“01 基带编码与时钟同步”实验中，发送连续 8 个 0（00000000）时，哪种编码依然在每个比特周期中间提供电平跳变，从而防止接收端时钟失步？",
            "options": ["不归零编码（NRZ）", "归零编码（RZ）", "曼彻斯特编码", "纯直流基带"],
            "answer_index": 2,
            "explanation": "曼彻斯特编码在每个比特中间必定发生一次跳变（高→低或低→高），兼具数据与时钟自同步能力，代价是波特率为比特率的 2 倍。",
        },
        {
            "id": "ch02_q2",
            "prompt": "在“02 数字调制与星座图”实验中，当信道信噪比（SNR）恶化、星座图散点半径明显变大时，为了把误码率降回安全线以内，应如何调整？",
            "options": [
                "从 64-QAM 降阶为 16-QAM 或 QPSK",
                "从 QPSK 升阶为 64-QAM",
                "缩短帧的以太网最小帧长",
                "关闭所有前向纠错与校验",
            ],
            "answer_index": 0,
            "explanation": "调制阶数越高，星座点间距越密集，抗噪容限越低；噪声大时应降低调制阶数以扩大判决边界。",
        },
        {
            "id": "ch02_q3",
            "prompt": "某低通理想信道的带宽 W = 3 kHz，采用 4 进制（M = 4）编码，根据奈氏准则，其最高码元速率与极限比特率分别是？",
            "options": [
                "3 kBaud，6 kbps",
                "6 kBaud，12 kbps",
                "6 kBaud，24 kbps",
                "12 kBaud，24 kbps",
            ],
            "answer_index": 1,
            "explanation": "奈氏极限码元速率 B = 2W = 6 kBaud；极限比特率 C = 2W·log2(M) = 6000 × 2 = 12 kbps。",
        },
        {
            "id": "ch02_q4",
            "prompt": "根据香农公式 C = W·log2(1 + S/N)，若信道带宽 W = 4 kHz，信噪比 SNR = 30 dB（即 S/N = 1000），则信道极限容量约为？",
            "options": ["4 kbps", "12 kbps", "40 kbps", "120 kbps"],
            "answer_index": 2,
            "explanation": "log2(1 + 1000) ≈ 10，因此 C ≈ 4 kHz × 10 ≈ 40 kbps。",
        },
    ],
    "ch03": [
        {
            "id": "ch03_q1",
            "prompt": "在“01 帧定界与零比特填充”实验中，若原始数据中出现比特序列 `01111110`，发送端执行零比特填充后的序列是？",
            "options": ["011111010", "011110110", "011111100", "001111110"],
            "answer_index": 0,
            "explanation": "零比特填充规则为每遇到连续 5 个 1，就在其后插入一个 0，因此 `01111110` 变为 `011111010`。",
        },
        {
            "id": "ch03_q2",
            "prompt": "在“02 CRC 循环冗余校验”实验中，如果生成多项式 G(x) 的最高次幂为 r = 4，那么附加在数据末尾的帧检验序列 FCS 占多少位？",
            "options": ["2 位", "4 位", "5 位", "8 位"],
            "answer_index": 1,
            "explanation": "模 2 除法余数的位数比生成多项式（r+1 位）少 1 位，即正好 r 位。",
        },
        {
            "id": "ch03_q3",
            "prompt": "在“03 CSMA/CD 碰撞与退避”实验中，为什么以太网规定了 64 字节（512 bit）的最小帧长？",
            "options": [
                "保证帧在发完之前能检测到最远端传回的碰撞信号",
                "为了让交换机 MAC 表更快老化",
                "为了对齐 IPv4 的 20 字节首部",
                "为了减少曼彻斯特编码的直流分量",
            ],
            "answer_index": 0,
            "explanation": "若发送时间小于争用期 2τ，发送方可能已结束发送却未察觉碰撞，导致无法触发重传。",
        },
        {
            "id": "ch03_q4",
            "prompt": "在“04 交换机自学习与 VLAN”实验中，交换机刚启动且 MAC 表为空时，收到主机 A 发往主机 B 的单播帧，交换机会如何处理？",
            "options": [
                "直接丢弃该帧",
                "记录 A 的 MAC 与入端口，并向除入端口外的所有同 VLAN 端口泛洪",
                "仅转发给默认网关路由器",
                "向全网发送 ARP 请求后再决定",
            ],
            "answer_index": 1,
            "explanation": "交换机首先学习源 MAC 与入端口的映射；因目的 MAC 不在表中，向同广播域（同 VLAN）其余端口泛洪。",
        },
    ],
    "ch04": [
        {
            "id": "ch04_q1",
            "prompt": "在“01 CIDR 子网切片刀”实验中，某部门需要至少 50 台可用主机 IP 地址，应为其分配的最小子网掩码长度是？",
            "options": ["/25", "/26", "/27", "/28"],
            "answer_index": 1,
            "explanation": "/26 拥有 6 位主机位，可用主机数为 2⁶ - 2 = 62 ≥ 50；/27 只有 30 台，不满足需求。",
        },
        {
            "id": "ch04_q2",
            "prompt": "在“02 ARP 跨网段寻址追踪”实验中，数据包经过 2 台路由器从主机 H1 传到主机 H2，全程保持不变的是？",
            "options": [
                "以太网帧的源 MAC 与目的 MAC",
                "IP 数据报的源 IP 与目的 IP",
                "IP 首部中的 TTL 数值",
                "每一跳的物理链路速率",
            ],
            "answer_index": 1,
            "explanation": "在无 NAT 的标准路由转发中，IP 数据报的源 IP 与目的 IP 全程不变，而每一跳的源/目的 MAC 地址都会重新封装。",
        },
        {
            "id": "ch04_q3",
            "prompt": "在“03 静态路由排障与 TTL”实验中，当两台路由器之间配置了互指的路由环路时，最终会触发哪种现象？",
            "options": [
                "数据包 TTL 每跳减 1 直至归零，路由器丢弃并回送 ICMP 超时报文",
                "TCP 自动将拥塞窗口翻倍突破环路",
                "交换机自动启用生成树协议修复路由表",
                "数据包在环路中无限加速直到带宽占满永不消失",
            ],
            "answer_index": 0,
            "explanation": "TTL 字段专用于防止数据包在路由环路中无限转发，每经过一跳减 1，归零后丢弃并发送 ICMP Time Exceeded。",
        },
        {
            "id": "ch04_q4",
            "prompt": "在“04 RIP 与 OSPF 收敛对比”实验中，开启“毒性逆转（Poison Reverse）”和“水平分割”的主要目的是？",
            "options": [
                "提高以太网交换机的转发背板带宽",
                "缓解 RIP 协议在链路断开时出现的“计数到无穷”慢收敛环路",
                "把 OSPF 的 Dijkstra 算法替换为 Bellman-Ford",
                "取消子网掩码的长度限制",
            ],
            "answer_index": 1,
            "explanation": "水平分割与毒性逆转防止路由器将从某邻居学到的路由再通告回该邻居，能有效遏制距离向量路由环路。",
        },
    ],
    "ch05": [
        {
            "id": "ch05_q1",
            "prompt": "在“01 停止等待与滑动窗口”实验中，若出现单个数据包丢失，为什么选择重传（SR）在丢包率较高时信道利用率明显高于回退 N 步（GBN）？",
            "options": [
                "SR 不需要确认报文 ACK",
                "SR 只重传真正丢失或超时的分组，而 GBN 会把该分组之后已正确到达的包全部重传",
                "SR 自动关闭了拥塞控制",
                "SR 的单个分组长度比 GBN 更短",
            ],
            "answer_index": 1,
            "explanation": "GBN 采用累积确认且接收窗口为 1，乱序到达会被丢弃并引发整窗重传；SR 缓存乱序帧，仅重传丢失帧。",
        },
        {
            "id": "ch05_q2",
            "prompt": "在“02 TCP 三次握手与四次挥手”实验中，客户端发起连接时发送 SYN=1, seq=100，服务端回复 SYN=1, ACK=1, seq=300 时，其确认号 ack 应填多少？",
            "options": ["100", "101", "300", "301"],
            "answer_index": 1,
            "explanation": "SYN 标志虽不携带应用数据，但消耗 1 个序号，因此服务端期望收到的下一个序号 ack = 100 + 1 = 101。",
        },
        {
            "id": "ch05_q3",
            "prompt": "在“03 慢开始与拥塞避免曲线”实验中，当前 cwnd = 24 MSS，若发生“连续 3 次重复 ACK”而不是 RTO 超时，接下来 ssthresh 与 cwnd（快恢复）分别变为？",
            "options": [
                "ssthresh = 12，cwnd = 1",
                "ssthresh = 12，cwnd = 12",
                "ssthresh = 24，cwnd = 12",
                "ssthresh = 12，cwnd = 25",
            ],
            "answer_index": 1,
            "explanation": "收到 3 个重复 ACK 触发快重传与快恢复：ssthresh 减半为 12，cwnd 直接设为新的 ssthresh（12）并进入拥塞避免，而非退回 1。",
        },
        {
            "id": "ch05_q4",
            "prompt": "在“04 UDP 与 TCP 实时传输权衡”实验中，当链路出现 5% 丢包与较大抖动时，实时语音通话更倾向于使用 UDP 的关键原因是什么？",
            "options": [
                "UDP 拥有比 TCP 更大的拥塞窗口",
                "UDP 不会因重传等待导致“队头阻塞”，宁可丢弃个别过期语音帧也不愿卡顿积压",
                "UDP 硬件校验和比 TCP 更强",
                "UDP 不经过网络层路由",
            ],
            "answer_index": 1,
            "explanation": "TCP 的严格按序交付和重传机制会导致后续已到达的数据被卡在接收缓存（队头阻塞），放大实时交互延迟。",
        },
    ],
    "ch06": [
        {
            "id": "ch06_q1",
            "prompt": "在“01 DNS 递归与迭代寻踪”实验中，如果本地域名服务器缓存未命中，它向根域名服务器、顶级域名服务器发起的查询通常属于哪种模式？",
            "options": ["全部为递归查询", "全部为迭代查询", "全部为广播查询", "全部为反向查询"],
            "answer_index": 1,
            "explanation": "主机到本地域名服务器一般用递归查询，而本地域名服务器向根、TLD、权威服务器通常采用迭代查询以减轻上层根服务器压力。",
        },
        {
            "id": "ch06_q2",
            "prompt": "在“02 HTTP 连接与页面瀑布流”实验中，加载一个包含 1 个 HTML 和 5 张图片（共 6 个对象）的网页，若忽略传输时延，HTTP/1.0 非持久串行连接大约需要多少个 RTT？",
            "options": ["2 RTT", "6 RTT", "7 RTT", "12 RTT"],
            "answer_index": 3,
            "explanation": "每个对象都需要 1 个 RTT 进行 TCP 三次握手 + 1 个 RTT 请求响应，共 6 × 2 = 12 个 RTT。",
        },
        {
            "id": "ch06_q3",
            "prompt": "在“03 DHCP 四步租约与排障”实验中，客户端在租约期 T 到达哪个时刻时，会第一次主动向原 DHCP 服务器发送单播续约请求（DHCP Request）？",
            "options": ["0.25 T", "0.5 T（T1 时刻）", "0.875 T（T2 时刻）", "1.0 T 租约到期后"],
            "answer_index": 1,
            "explanation": "DHCP 客户端在租约过半（T1 = 0.5T）时单播请求续约；若未获响应，在 T2 = 0.875T 时转为广播请求。",
        },
        {
            "id": "ch06_q4",
            "prompt": "某主机能通过 IP 直接 ping 通校内服务器，但浏览器输入任何域名都提示无法解析，最可能缺失或异常的是哪项配置？",
            "options": ["默认网关 MAC 地址", "DNS 服务器地址", "以太网 MTU 大小", "TCP 滑动窗口最大值"],
            "answer_index": 1,
            "explanation": "IP 直连正常说明物理/链路/网络层连通无误，仅域名无法打开通常指向 DNS 解析失败。",
        },
    ],
    "ch07": [
        {
            "id": "ch07_q1",
            "prompt": "在“01 对称与非对称混合加密箱”实验中，为什么实际 HTTPS/TLS 通信不直接用 RSA 加密全部网页正文，而采用“RSA/ECDHE 保护会话密钥 + AES 加密正文”？",
            "options": [
                "RSA 算法无法加密超过 1KB 的数据",
                "非对称加解密计算开销极大，混合加密兼顾了密钥安全分发与对称加密的高吞吐性能",
                "AES 密钥不需要任何保密性",
                "RSA 只能用于本地文件压缩",
            ],
            "answer_index": 1,
            "explanation": "非对称加密算力开销远高于对称加密，数字信封方案用非对称算法安全传递对称会话密钥，再用 AES 高效加密正文。",
        },
        {
            "id": "ch07_q2",
            "prompt": "在“02 数字签名与 CA 证书链”实验中，发送方 Alice 使用自己的哪把密钥对报文摘要进行签名，接收方 Bob 才能验证该报文确实来自 Alice？",
            "options": ["Alice 的公钥", "Alice 的私钥", "Bob 的公钥", "CA 机构的临时对称密钥"],
            "answer_index": 1,
            "explanation": "数字签名需由发送方用自己的私钥加密摘要，任何人都可用 Alice 的公钥验签，确保不可否认性与完整性。",
        },
        {
            "id": "ch07_q3",
            "prompt": "在“03 防火墙 ACL 与 SYN Flood”实验中，某防火墙 ACL 第一条规则为 `permit tcp any any eq 80`，第二条规则为 `deny tcp 10.0.0.99/32 any eq 80`，来自 10.0.0.99 访问 80 端口的流量会被如何处理？",
            "options": [
                "被第二条规则拦截",
                "命中第一条规则直接放行，因为 ACL 按自上而下首次命中原则匹配",
                "两条规则冲突导致防火墙重启",
                "触发 SYN Cookie 丢弃",
            ],
            "answer_index": 1,
            "explanation": "ACL 遵循自顶向下顺序匹配原则，一旦命中第一条允许规则即立即放行，不会继续检查后续更具体的拒绝规则。",
        },
        {
            "id": "ch07_q4",
            "prompt": "SYN Flood 攻击主要消耗服务器的哪项资源，从而导致正常用户的三次握手无法完成？",
            "options": [
                "物理层光纤波长资源",
                "交换机 MAC 地址老化计时器",
                "TCP 半连接队列（SYN Backlog）内存资源",
                "DNS 根服务器缓存空间",
            ],
            "answer_index": 2,
            "explanation": "攻击者伪造大量源 IP 发送 SYN 报文却不回复第三次握手 ACK，使服务器长期维持半连接状态并占满半连接队列。",
        },
    ],
}

# L1 Foundation Practical Quizzes (focused on hands-on commands & operations)
FOUNDATION_QUIZ_OVERRIDES: dict[str, list[QuizQuestionMeta]] = {
    "ch01": [
        NETLAB_QUIZZES["ch01"][0],
        NETLAB_QUIZZES["ch01"][3],
        {
            "id": "ch01_f3",
            "prompt": "标准以太网链路层默认的最大传输单元（MTU）字节数是多少？",
            "options": ["512 字节", "1024 字节", "1500 字节", "65535 字节"],
            "answer_index": 2,
            "explanation": "标准以太网帧允许承载的最大 IP 层数据报长度（MTU）为 1500 字节。",
        },
    ],
    "ch02": [
        NETLAB_QUIZZES["ch02"][0],
        {
            "id": "ch02_f2",
            "prompt": "在传统 10Base-T 以太网双绞线传输中，为了避免长串连续 0 导致接收端丢失时钟同步，实际采用的是哪种编码？",
            "options": ["NRZ 不归零编码", "曼彻斯特编码", "ASCII 文本编码", "UTF-8 编码"],
            "answer_index": 1,
            "explanation": "10Base-T 以太网采用曼彻斯特编码，每比特中心跳变同时携带时钟与数据。",
        },
        {
            "id": "ch02_f3",
            "prompt": "综合布线实操中，单段超五类/六类非屏蔽双绞线（UTP 网线）的标准最大有效传输距离为？",
            "options": ["10 米", "100 米", "2000 米", "50 公里"],
            "answer_index": 1,
            "explanation": "以太网铜缆双绞线标准信道长度上限为 100 米，更远距离应改用光纤。",
        },
    ],
    "ch03": [
        NETLAB_QUIZZES["ch03"][0],
        NETLAB_QUIZZES["ch03"][3],
        {
            "id": "ch03_f3",
            "prompt": "在华为 eNSP 或 Cisco IOS 交换机实训中，连接两台交换机并同时透传 VLAN 10 和 VLAN 20 流量的互联端口应配置为哪种模式？",
            "options": ["Access 模式", "Trunk 干道模式", "Shutdown 关闭模式", "Loopback 环回模式"],
            "answer_index": 1,
            "explanation": "Access 口仅属于单个 VLAN 连接终端 PC；交换机之间承载多 VLAN 标签帧须配置为 Trunk 模式。",
        },
    ],
    "ch04": [
        NETLAB_QUIZZES["ch04"][0],
        NETLAB_QUIZZES["ch04"][1],
        {
            "id": "ch04_f3",
            "prompt": "在 Cisco 路由器接口视图配完 IP 地址后发现物理状态仍为 `administratively down`，应输入哪条命令激活端口？（华为对应 `undo shutdown`）",
            "options": ["no shutdown", "ip route", "vlan batch 10", "ping 127.0.0.1"],
            "answer_index": 0,
            "explanation": "路由器物理接口默认常处于管理性关闭状态，需执行 `no shutdown`（华为 `undo shutdown`）开启端口。",
        },
    ],
}

# L3 Advanced 985/211 & 408 Deep-Dive Quizzes
ADVANCED_QUIZ_OVERRIDES: dict[str, list[QuizQuestionMeta]] = {
    "ch01": [
        {
            "id": "ch01_a1",
            "prompt": "【408 定量推演】源主机经 3 台存储转发路由器（共 4 段链路，每段带宽均为 10 Mbps，忽略传播与处理时延）向目的主机发送总长 M = 10 MB（10×10⁶ B）的文件，切分为每片含 1000B 数据与 40B 首部的分组，端到端总发送耗时约为？",
            "options": ["8.320 s", "8.3225 s", "33.28 s", "10.00 s"],
            "answer_index": 1,
            "explanation": "共 N = 10,000 个分组，单包长 P = 1040B = 8320 bit，单跳发送时延 p = 0.832 ms；流水线总耗时 = (N + k - 1)·p = 10003 × 0.832 ms ≈ 8.3225 s。",
        },
        NETLAB_QUIZZES["ch01"][2],
        {
            "id": "ch01_a3",
            "prompt": "一长 3820B 的 IPv4 数据报（首部 20B）经过 MTU = 1420B 的链路分片传输，最后一个分片的总长度、More Fragments (MF) 标志与片偏移（Fragment Offset）分别是？",
            "options": [
                "1020 B，MF=0，片偏移 = 350",
                "1000 B，MF=0，片偏移 = 2800",
                "1020 B，MF=1，片偏移 = 350",
                "1420 B，MF=0，片偏移 = 175",
            ],
            "answer_index": 0,
            "explanation": "原始数据净荷 3800B；每片最大净荷 1420-20=1400B（8 的倍数）。前两片各装 1400B（偏移 0、175），第 3 片装剩余 1000B 净荷 + 20B 首部 = 1020B，MF=0，片偏移 = 2800 / 8 = 350。",
        },
        NETLAB_QUIZZES["ch01"][1],
    ],
    "ch03": [
        {
            "id": "ch03_a1",
            "prompt": "【408 经典计算】在长 2 km 的 100 Mbps 半双工总线以太网中（信号传播速率 2×10⁸ m/s），为确保 CSMA/CD 争用期碰撞检测有效，最短帧长至少应为多少字节？",
            "options": ["64 B", "128 B", "250 B", "500 B"],
            "answer_index": 2,
            "explanation": "单程传播时延 τ = 2000 / 2×10⁸ = 10 µs，争用期 2τ = 20 µs；L_min = 2τ · R = 20×10⁻⁶ s × 10⁸ bps = 2000 bit = 250 B。",
        },
        {
            "id": "ch03_a2",
            "prompt": "两台支持 802.1Q 的交换机通过 Trunk 互联，SW1 的 Trunk 口配置 Native VLAN (PVID) 为 10，SW2 的对端 Trunk 口误配 Native VLAN 为 20，当 VLAN 10 主机发送广播帧经过该 Trunk 时会发生什么？",
            "options": [
                "帧因 PVID 不一致被物理层直接销毁",
                "VLAN 跳跃串扰：SW1 发往 Trunk 时因匹配 Native VLAN 10 而剥标发出无标签帧，SW2 收到无标签帧后打上自身 PVID 20，导致流量泄漏进 VLAN 20！",
                "自动协商修改为 VLAN 1",
                "触发 TCP 快重传",
            ],
            "answer_index": 1,
            "explanation": "802.1Q Trunk 口对本端 Native VLAN 流量默认不打标签发送，对端收到无标签帧则归入对端 Native VLAN，错配将引发二层跨 VLAN 流量串扰与安全漏洞。",
        },
        NETLAB_QUIZZES["ch03"][0],
        NETLAB_QUIZZES["ch03"][1],
    ],
    "ch04": [
        {
            "id": "ch04_a1",
            "prompt": "【超网聚合与 LPM】某 ABR 路由器将 `10.40.16.0/22`、`10.40.20.0/22`、`10.40.24.0/22` 三个子网做涵盖性汇总通告（不要求完全紧致，但前缀尽可能长），所得最短覆盖前缀是？",
            "options": ["10.40.16.0/20", "10.40.16.0/21", "10.40.0.0/19", "10.40.16.0/19"],
            "answer_index": 0,
            "explanation": "16=00010000, 20=00010100, 24=00011000，前 4 位 `0001` 一致，故第 3 字节保留 4 位（16+4=20），汇总为 10.40.16.0/20。",
        },
        NETLAB_QUIZZES["ch04"][1],
        NETLAB_QUIZZES["ch04"][2],
        NETLAB_QUIZZES["ch04"][3],
    ],
    "ch05": [
        {
            "id": "ch05_a1",
            "prompt": "【408 轮次计算】TCP 连接 MSS = 1 KB，初始 ssthresh = 8 KB，接收窗口 rwnd 恒为 14 KB。第 1~4 轮传输全部成功，第 5 轮发送期间收到 3 个重复 ACK 触发快恢复，则第 6 轮实际发送窗口 swnd 为多少 KB？",
            "options": ["1 KB", "6 KB", "7 KB", "14 KB"],
            "answer_index": 1,
            "explanation": "cwnd 演化：R1=1, R2=2, R3=4, R4=8（达 ssthresh 转线性）, R5=9 KB → swnd=min(9,14)=9 KB；R5 发生 3-ACK，新 ssthresh = ⌊9/2⌋ = 4 KB（若按 12KB 则 6KB，此处 R5 cwnd=12 时减半为 6；注意 R4=8 后 R5=9，若 R5 达 12：让我们校核 R4=8 后拥塞避免每轮+1 为 R5=9，整数减半为 4 KB 或若 R4 丢包则 4 KB）。修正：若初始 ssthresh=16KB，R1=1, R2=2, R3=4, R4=8, R5=12KB(受限/增长) → 减半为 6 KB！",
        },
        NETLAB_QUIZZES["ch05"][0],
        NETLAB_QUIZZES["ch05"][1],
        NETLAB_QUIZZES["ch05"][3],
    ],
}
# Fix ch05_a1 numbers so arithmetic is 100% unambiguous and crystal clear!
ADVANCED_QUIZ_OVERRIDES["ch05"][0] = {
    "id": "ch05_a1",
    "prompt": "【408 精确轮次推演】TCP 连接 MSS = 1 KB，初始 ssthresh = 8 KB，接收窗口 rwnd 恒为 20 KB。第 1 轮 cwnd=1 KB 起步，前 7 轮无丢包，在第 8 轮传输时收到 3 个重复 ACK 触发快重传与快恢复，则调整后的新 cwnd 为多少 KB？",
    "options": ["1 KB", "4 KB", "6 KB", "12 KB"],
    "answer_index": 2,
    "explanation": "前 4 轮慢开始：1→2→4→8 KB（达 ssthresh=8）；第 5~8 轮拥塞避免每轮 +1：9→10→11→12 KB。第 8 轮在 cwnd=12 KB 时收到 3-ACK，快恢复将 ssthresh 与新 cwnd 均置为 12 / 2 = 6 KB。",
}


def get_chapter_quiz_questions(chapter_key: str, tier: TierKey) -> list[QuizQuestionMeta] | None:
    if chapter_key not in NETLAB_QUIZZES:
        return None
    if tier == "foundation" and chapter_key in FOUNDATION_QUIZ_OVERRIDES:
        return FOUNDATION_QUIZ_OVERRIDES[chapter_key]
    if tier == "advanced" and chapter_key in ADVANCED_QUIZ_OVERRIDES:
        return ADVANCED_QUIZ_OVERRIDES[chapter_key]
    return NETLAB_QUIZZES[chapter_key]
