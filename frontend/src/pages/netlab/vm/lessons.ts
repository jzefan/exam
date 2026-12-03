interface VmStep {
  title: string;
  command: string;
}

export const vmLessons = {
  ch01_vm: [
    { title: "查看回环接口，将地址记录到 lo.txt。", command: "ip addr show lo | tee /tmp/lo.txt" },
    {
      title: "向本机发送两次 ping，保存应答。",
      command: "ping -c 2 127.0.0.1 | tee /tmp/ping.txt",
    },
  ],
  ch04_vm: [
    { title: "给 eth0 配置实验地址。", command: "ip addr add 192.0.2.10/24 dev eth0" },
    {
      title: "添加静态路由，查询目标地址使用的下一跳。",
      command: "ip route replace 198.51.100.0/24 via 192.0.2.1\nip route get 198.51.100.7",
    },
  ],
  ch06_vm: [
    {
      title: "将本机 HTTP 站点的首页改为 Hello NetLab。",
      command: "echo 'Hello NetLab' > /var/www/index.html",
    },
    {
      title: "从 8080 端口读取首页，保存响应正文。",
      command: "curl -fsS http://127.0.0.1:8080/ | tee /tmp/page.txt",
    },
  ],
} satisfies Record<string, [VmStep, VmStep]>;

export type VmLessonKey = keyof typeof vmLessons;
export function isVmLesson(key: string): key is VmLessonKey {
  return Object.hasOwn(vmLessons, key);
}
