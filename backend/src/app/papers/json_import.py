"""Validate structured paper files and prepare drafts for the import review."""

import re
import uuid
from typing import Annotated

from pydantic import (
    AliasChoices,
    AliasPath,
    BaseModel,
    Field,
    FiniteFloat,
    StrictInt,
    StringConstraints,
    ValidationError,
    field_validator,
)

from app.questions.models import QuestionType
from app.questions.schemas import QuestionImportDocumentRecognizeResponse, QuestionImportDraft
from app.questions.service import build_import_document_summary

PAPER_JSON_MAX_FILE_SIZE = 40 * 1024 * 1024

_TYPE_ALIASES = {
    "single_choice": "choice",
    "multiple_choice": "choice",
    "选择题": "choice",
    "单选题": "choice",
    "单项选择题": "choice",
    "多选题": "choice",
    "多项选择题": "choice",
    "判断题": "true_false",
    "填空题": "fill_in",
    "简答题": "short_answer",
    "问答题": "short_answer",
    "论述题": "essay",
    "编程题": "code",
    "代码题": "code",
}
_DIFFICULTY_LABELS = {
    "很容易": 1,
    "容易": 2,
    "易": 2,
    "较易": 2,
    "中等": 3,
    "中": 3,
    "较难": 4,
    "难": 4,
    "很难": 5,
}
_FIELD_LABELS = {
    "title": "试卷名称",
    "description": "试卷描述",
    "questions": "题目列表",
    "type": "题型",
    "content_text": "题干",
    "options": "选项",
    "answer": "答案",
    "analysis": "解析",
    "difficulty": "难度",
}
_NonEmptyText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
_AnswerText = str | StrictInt | FiniteFloat


class _JsonQuestion(BaseModel):
    model_config = {"loc_by_alias": False}

    type: QuestionType = Field(validation_alias=AliasChoices("type", "question_type", "题型"))
    content_text: _NonEmptyText = Field(
        validation_alias=AliasChoices("content_text", AliasPath("content", "text"), "content", "题干"),
    )
    options: dict[str, _NonEmptyText] | list[_NonEmptyText] | None = Field(
        default=None, validation_alias=AliasChoices("options", "选项"),
    )
    answer: _AnswerText | bool | list[_AnswerText] = Field(
        validation_alias=AliasChoices(
            "answer_text",
            AliasPath("answer", "correct"),
            AliasPath("answer", "code"),
            AliasPath("answer", "points"),
            AliasPath("answer", "text"),
            "answer",
            "答案",
        ),
    )
    analysis: str | None = Field(default=None, validation_alias=AliasChoices("analysis", "解析"))
    difficulty: StrictInt = Field(default=3, ge=1, le=5, validation_alias=AliasChoices("difficulty", "难度"))

    @field_validator("type", mode="before")
    @classmethod
    def normalize_type(cls, value: object) -> object:
        if isinstance(value, str):
            key = value.strip().lower()
            return _TYPE_ALIASES.get(key, key)
        return value

    @field_validator("difficulty", mode="before")
    @classmethod
    def normalize_difficulty(cls, value: object) -> object:
        if isinstance(value, str):
            label = value.strip()
            if label in {"1", "2", "3", "4", "5"}:
                return int(label)
            return _DIFFICULTY_LABELS.get(label, value)
        return value

    def to_draft(self, number: int) -> QuestionImportDraft:
        answers = self.answer if isinstance(self.answer, list) else [self.answer]
        if not answers or any(not str(answer).strip() for answer in answers):
            raise ValueError(f"第 {number} 道题的答案不能为空")

        options = None
        answer_text = ("；" if self.type == QuestionType.FILL_IN else "\n").join(map(str, answers))
        if self.type == QuestionType.CHOICE:
            raw_options = self.options or {}
            options = (
                {chr(ord("A") + index): text for index, text in enumerate(raw_options)}
                if isinstance(raw_options, list)
                else {key.strip().upper(): text for key, text in raw_options.items()}
            )
            if (
                len(options) < 2
                or len(options) != len(raw_options)
                or any(not re.fullmatch(r"[A-H]", key) for key in options)
            ):
                raise ValueError(f"第 {number} 道选择题需要 2 至 8 个选项，选项编号须为 A 至 H")
            letters = re.sub(r"[\s,，;；、/|]+", "", answer_text.upper())
            if not letters or any(letter not in options for letter in letters):
                raise ValueError(f"第 {number} 道选择题的答案须使用已定义的选项编号")
            answer_text = "、".join(dict.fromkeys(letters))
        elif self.type == QuestionType.TRUE_FALSE:
            value = answer_text.strip().lower()
            if value in {"正确", "对", "true", "t", "√", "1"}:
                answer_text = "正确"
            elif value in {"错误", "错", "false", "f", "×", "0"}:
                answer_text = "错误"
            else:
                raise ValueError(f"第 {number} 道判断题的答案须为 true、false、正确或错误")

        return QuestionImportDraft(
            draft_id=str(uuid.uuid4()),
            raw_text=self.model_dump_json(indent=2, exclude_none=True),
            title=" ".join(self.content_text.split())[:120],
            type=self.type,
            content_text=self.content_text,
            options=options,
            answer_text=answer_text,
            analysis=self.analysis,
            difficulty=self.difficulty,
            segment_source="json",
            type_confidence="high",
            boundary_confidence="high",
        )


class _JsonPaper(BaseModel):
    model_config = {"loc_by_alias": False}

    title: _NonEmptyText = Field(
        max_length=200, validation_alias=AliasChoices("title", "paper_title", "试卷名称"),
    )
    description: str | None = Field(default=None, validation_alias=AliasChoices("description", "试卷描述"))
    questions: list[_JsonQuestion] = Field(
        min_length=1, max_length=500, validation_alias=AliasChoices("questions", "题目"),
    )


class PaperJsonRecognition(QuestionImportDocumentRecognizeResponse):
    title: str
    description: str | None


def recognize_paper_json(file_bytes: bytes) -> PaperJsonRecognition:
    if len(file_bytes) > PAPER_JSON_MAX_FILE_SIZE:
        raise ValueError("JSON 文件不能超过 40 MB")
    try:
        raw_text = file_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("请上传 UTF-8 编码的 JSON 文件") from exc
    try:
        paper = _JsonPaper.model_validate_json(raw_text)
    except ValidationError as exc:
        error = exc.errors(include_input=False, include_url=False)[0]
        if error["type"] == "json_invalid":
            raise ValueError("JSON 格式错误，请检查文件后重新上传") from exc
        location = error["loc"]
        if not location:
            raise ValueError("JSON 文件须包含试卷名称和题目列表") from exc
        if location[:1] == ("questions",) and len(location) > 1:
            prefix = f"第 {location[1] + 1} 道题"
            if len(location) == 2:
                raise ValueError(f"{prefix}须为 JSON 对象") from exc
            field = f"{prefix}的{_FIELD_LABELS[location[2]]}"
        else:
            field = _FIELD_LABELS[location[0]]
        reason = {
            "missing": "不能为空",
            "enum": "不受支持",
            "string_too_short": "不能为空",
            "string_too_long": "不能超过 200 个字符",
            "too_short": "须包含至少 1 道题",
            "too_long": "最多包含 500 道题",
        }.get(error["type"], "格式不正确")
        if location[:1] == ("questions",) and len(location) > 2 and location[2] == "difficulty":
            reason = "须为 1 至 5 的整数或难度名称"
        raise ValueError(f"{field}{reason}") from exc

    drafts = [question.to_draft(number) for number, question in enumerate(paper.questions, start=1)]
    return PaperJsonRecognition(
        mode="template",
        summary=build_import_document_summary(drafts),
        drafts=drafts,
        title=paper.title,
        description=paper.description,
    )
