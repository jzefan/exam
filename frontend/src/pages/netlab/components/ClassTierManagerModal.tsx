import { useEffect, useId, useRef, useState } from "react";
import { Building2, Lock, Users, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  fetchTierManagement,
  updateClassLockedTier,
  updateOrgDefaultTier,
} from "../api";
import type { NetLabTier, TierManagementOverview } from "../types";

export function ClassTierManagerModal({
  open,
  styleMode = "standard",
  onClose,
  onUpdated,
}: {
  open: boolean;
  styleMode?: "standard" | "dark";
  onClose: () => void;
  onUpdated: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { toast } = useToast();
  const [data, setData] = useState<TierManagementOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setLoading(true);
      fetchTierManagement()
        .then(setData)
        .catch(() => {
          toast({
            title: "无法加载班级等级配置",
            description: "请确认当前账号已关联所属学校或组织",
            variant: "destructive",
          });
        })
        .finally(() => setLoading(false));
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, toast]);

  const handleOrgChange = async (tier: NetLabTier) => {
    setSavingKey("org");
    try {
      const next = await updateOrgDefaultTier(tier);
      setData(next);
      onUpdated();
      toast({ title: "院校默认实训等级已更新" });
    } catch {
      toast({ title: "更新失败", variant: "destructive" });
    } finally {
      setSavingKey(null);
    }
  };

  const handleClassChange = async (classId: string, rawVal: string) => {
    setSavingKey(classId);
    try {
      const tier = rawVal === "inherit" ? null : (rawVal as NetLabTier);
      const next = await updateClassLockedTier(classId, tier);
      setData(next);
      onUpdated();
      toast({ title: "班级强制实训等级已保存" });
    } catch {
      toast({ title: "保存失败", variant: "destructive" });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className={`netlab-dialog ${styleMode === "standard" ? "netlab-theme-standard" : ""} m-auto max-h-[88vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-zinc-800 bg-[#121318] p-0 text-zinc-100 shadow-2xl open:flex open:flex-col`}
    >
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-mono text-amber-400">
            <Lock size={12} />
            <span>TIER LOCKING MANAGEMENT</span>
          </div>
          <h1 id={titleId} className="text-lg font-semibold">
            院校与班级实训等级强制锁定配置
          </h1>
        </div>
        <button
          type="button"
          aria-label="关闭班级定级配置"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
        {loading || !data ? (
          <div className="py-12 text-center text-sm text-zinc-400">正在加载院校与班级数据...</div>
        ) : (
          <>
            {/* Tier Description Legend */}
            <div className="grid gap-3 sm:grid-cols-3">
              {data.available_tiers.map((t) => (
                <div
                  key={t.key}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-100">{t.label}</span>
                    <span className="rounded bg-amber-400/15 px-2 py-0.5 text-xs text-amber-300">
                      {t.badge}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-400">{t.subtitle}</p>
                </div>
              ))}
            </div>

            {/* Organization Default Setting */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                  <Building2 size={15} className="text-amber-400" />
                  <span>院校/组织默认轨道：{data.org_name}</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  未单独指定等级的班级及未分班学生将强制适用此默认等级，学生端不可自行切换。
                </p>
              </div>
              <select
                value={data.org_default_tier}
                disabled={savingKey === "org"}
                onChange={(e) => handleOrgChange(e.target.value as NetLabTier)}
                aria-label="选择院校默认实训等级"
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm font-medium text-amber-300"
              >
                {data.available_tiers.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}（{opt.badge}）
                  </option>
                ))}
              </select>
            </div>

            {/* Per-Class Tier Assignment Table */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 font-medium text-zinc-200">
                <Users size={15} className="text-sky-400" />
                <span>所辖班级差异化定级与学情概览（共 {data.classes.length} 个班级）</span>
              </div>

              {data.classes.length === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 py-8 text-center text-sm text-zinc-500">
                  当前名下暂无班级，可在“学生与班级管理”中创建班级后再按班指定等级。
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="班级实训等级配置表"
                  className="overflow-x-auto rounded-xl border border-zinc-800"
                >
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-zinc-900 text-xs text-zinc-400">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">班级名称</th>
                        <th className="px-3.5 py-2.5 font-medium">学生人数</th>
                        <th className="px-3.5 py-2.5 font-medium">已参训人数 / 均星</th>
                        <th className="px-3.5 py-2.5 font-medium">强制锁定等级</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70 bg-zinc-950/60">
                      {data.classes.map((cls) => (
                        <tr key={cls.class_id}>
                          <td className="px-3.5 py-2.5 font-medium text-zinc-100">
                            {cls.class_name}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-zinc-300">
                            {cls.student_count} 人
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-zinc-400">
                            {cls.completed_students} 人 · {cls.avg_stars}★
                          </td>
                          <td className="px-3.5 py-2.5">
                            <select
                              value={cls.assigned_tier ?? "inherit"}
                              disabled={savingKey === cls.class_id}
                              onChange={(e) => handleClassChange(cls.class_id, e.target.value)}
                              aria-label={`${cls.class_name} 实训等级设置`}
                              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100"
                            >
                              <option value="inherit">
                                跟随院校默认（当前为{" "}
                                {data.available_tiers.find((t) => t.key === data.org_default_tier)?.label}）
                              </option>
                              {data.available_tiers.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  锁定为：{opt.label}（{opt.badge}）
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center justify-end border-t border-zinc-800 px-5 py-3.5">
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
        >
          完成关闭
        </button>
      </div>
    </dialog>
  );
}
