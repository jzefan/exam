import type { IKnowledgePointDetail } from "./types";

export function getReadOnlyKnowledgeFeedback(node?: IKnowledgePointDetail | null): string {
  if (node?.parent_id == null) {
    return "公共主知识不可修改或删除，可在其下添加补充知识。";
  }
  return "公共知识点不可修改或删除，可在其下添加补充知识。";
}

export function getReadOnlyMajorFeedback(): string {
  return "公共专业不可修改或删除，可在其下补充知识内容。";
}

export function getReadOnlyDirectionFeedback(): string {
  return "公共方向不可修改或删除，可在其下添加主知识。";
}
