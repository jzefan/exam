from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
Prompt = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Option = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Identifier = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,80}$")]
AnswerText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=3000)]
Goal = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
OpeningText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=3000)]
Status = Literal["draft", "open", "closed"]


class QuestionContent(BaseModel):
    prompt: Prompt
    kind: Literal["text", "single", "multiple", "rating"]
    options: list[Option] = Field(default_factory=list, max_length=15)
    required: bool = True

    @model_validator(mode="after")
    def valid_options(self):
        if self.kind in ("single", "multiple"):
            if len(self.options) < 2 or len(set(self.options)) != len(self.options):
                raise ValueError("选择题至少需要两个不同的选项，且选项不能重复")
        elif self.options:
            raise ValueError("文本题和评分题无需自定义选项")
        return self


class Question(QuestionContent):
    id: Identifier


class SurveyDraft(BaseModel):
    title: Title
    goal: Goal = ""
    opening_text: OpeningText = ""
    questions: list[Question] = Field(max_length=50)
    publish: bool = False

    @model_validator(mode="after")
    def valid_questions(self):
        if self.publish and not self.questions:
            raise ValueError("请至少添加一道题目后再发布")
        if len({q.id for q in self.questions}) != len(self.questions):
            raise ValueError("题目标识重复")
        return self

    def survey_fields(self):
        fields = dict(
            title=self.title,
            goal=self.goal,
            questions=[q.model_dump() for q in self.questions],
            status="open" if self.publish else "draft",
        )
        if "opening_text" in self.model_fields_set:
            fields["opening_text"] = self.opening_text
        return fields


class Revision(BaseModel):
    revision: int = Field(ge=1)


class SurveyEdit(SurveyDraft, Revision):
    pass


class SuggestionRequest(BaseModel):
    goal: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    existing: list[Prompt] = Field(max_length=50)
    skipped: list[Prompt] = Field(default_factory=list, max_length=8)
    instruction: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)] | None = None


class Suggestion(QuestionContent):
    rationale: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Notes(Revision):
    teacher_notes: str = Field(max_length=12000)


class Submission(BaseModel):
    submission_key: Identifier
    answers: dict[Identifier, AnswerText | Annotated[list[Option], Field(max_length=15)]] = Field(max_length=50)


class PublicSurvey(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    title: str
    opening_text: str
    questions: list[Question]


class TeacherSurvey(PublicSurvey):
    id: UUID
    goal: str
    status: Status
    revision: int
    share_code: str
    teacher_notes: str
    ai_analysis: str
    analyzed_count: int


class SurveyListItem(BaseModel):
    id: UUID
    title: str
    status: Status
    updated_at: datetime
    response_count: int
