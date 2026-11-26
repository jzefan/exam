"""Read explicitly numbered Markdown questions without splitting their contents."""

import re
import uuid
from collections.abc import Iterable, Iterator
from textwrap import dedent

from app.questions.models import QuestionType
from app.questions.schemas import QuestionImportDocumentRecognizeResponse, QuestionImportDraft
from app.questions.service import (
    _detect_question_type,
    _extract_options,
    _normalize_difficulty,
    _strip_inline_options_from_line,
    build_import_document_summary,
)

_QUESTION_HEADING = re.compile(r" {0,3}#{1,6}[ \t]+第[ \t]*(\d+)[ \t]*题(?:[ \t]*[:：].*)?(?:[ \t]+#+)?[ \t]*$")
_FIELD_NAME = {
    "题型": "type",
    "题干": "stem",
    "题目内容": "stem",
    "选项": "options",
    "答案": "answer",
    "参考答案": "answer",
    "解析": "analysis",
    "分析": "analysis",
    "难度": "difficulty",
}
_FIELD = re.compile(
    r"^[ \t]*(?:[-*+][ \t]+)?(?:\*\*)?"
    rf"({'|'.join(_FIELD_NAME)})(?:\*\*)?[：:](?:\*\*)?[ \t]*(.*)$"
)
_FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})(.*)$")
_RULE = re.compile(r" {0,3}(?:-{3,}|\*{3,})[ \t]*$")
_LIST_BULLET = re.compile(r"^[-*+]\s+")


def _closes_fence(marker: re.Match[str] | None, fence: str) -> bool:
    return marker is not None and marker[1].startswith(fence) and not marker[2].strip()


def _markdown_lines(lines: Iterable[str]) -> Iterator[tuple[str, bool]]:
    """Flag fence delimiters and their contents so they stay part of the active field."""
    fence = ""
    for line in lines:
        marker = _FENCE.match(line)
        if fence:
            if _closes_fence(marker, fence):
                fence = ""
            yield line, True
        elif marker:
            fence = marker[1]
            yield line, True
        else:
            yield line, False


def _field_value(fields: dict[str, list[str]], field: str) -> str:
    lines = fields.get(field)
    if not lines:
        return ""
    inline, *continuation = lines
    body = dedent("\n".join(continuation)).strip("\n")
    return "\n".join(part for part in (inline.strip(), body) if part)


def _unwrap_fenced_answer(answer: str) -> str:
    lines = answer.splitlines()
    if not lines or not (opening := _FENCE.match(lines[0])):
        return answer
    for index, line in enumerate(lines[1:], start=1):
        if _closes_fence(_FENCE.match(line), opening[1]):
            return "\n".join(lines[1:index]) if index == len(lines) - 1 else answer
    return answer


def _parse_question(
    number: int, lines: list[tuple[str, bool]],
) -> QuestionImportDraft | None:
    fields: dict[str, list[str]] = {}
    current_field: list[str] | None = None
    for line, in_fence in lines:
        field = None if in_fence else _FIELD.match(line)
        if field:
            current_field = [field[2]]
            fields[_FIELD_NAME[field[1]]] = current_field
        elif current_field is not None and (in_fence or not _RULE.fullmatch(line)):
            current_field.append(line)

    type_label = _field_value(fields, "type")
    stem = _field_value(fields, "stem")
    if not type_label or not stem:
        return None
    try:
        question_type = QuestionType(type_label.lower())
    except ValueError:
        detected, confidence = _detect_question_type(type_label, {}, "")
        if confidence != "high":
            return None
        question_type = QuestionType(detected)

    stem_lines = stem.splitlines()
    options = None
    issues = []
    if question_type == QuestionType.CHOICE:
        options_text = _field_value(fields, "options")
        option_lines = [
            _LIST_BULLET.sub("", line.strip()) if not in_fence else ""
            for line, in_fence in _markdown_lines(options_text.splitlines() if options_text else stem_lines)
        ]
        options, consumed = _extract_options(option_lines)
        if not options_text:
            stem_lines = [
                _strip_inline_options_from_line(line) if index in consumed else line
                for index, line in enumerate(stem_lines)
            ]
        if len(options) < 2:
            issues.append("选择题选项不完整")

    # An answer consisting of a single fenced block is stored as its text/code.
    answer = _unwrap_fenced_answer(_field_value(fields, "answer"))
    if not answer.strip():
        issues.append("未识别到答案")

    content_text = "\n".join(stem_lines).strip("\n")
    if not content_text.strip():
        return None
    return QuestionImportDraft(
        draft_id=str(uuid.uuid4()),
        raw_text="\n".join(line for line, _ in lines).rstrip(),
        title=" ".join(content_text.split())[:120],
        type=question_type,
        content_text=content_text,
        options=options or None,
        answer_text=answer or None,
        analysis=_field_value(fields, "analysis") or None,
        difficulty=_normalize_difficulty(_field_value(fields, "difficulty")),
        segment_source="markdown_template",
        type_confidence="high",
        boundary_confidence="high",
        issues=issues,
        question_number=number,
    )


def recognize_structured_markdown_paper(raw_text: str) -> QuestionImportDocumentRecognizeResponse | None:
    sections: list[tuple[int, list[tuple[str, bool]]]] = []
    for line, in_fence in _markdown_lines(raw_text.lstrip("\ufeff").splitlines()):
        heading = None if in_fence else _QUESTION_HEADING.fullmatch(line)
        if heading:
            sections.append((int(heading[1]), []))
        if sections:
            sections[-1][1].append((line, in_fence))

    drafts = []
    for number, lines in sections:
        draft = _parse_question(number, lines)
        if draft is None:
            return None
        drafts.append(draft)

    if not drafts:
        return None
    return QuestionImportDocumentRecognizeResponse(
        mode="template", summary=build_import_document_summary(drafts), drafts=drafts,
    )
