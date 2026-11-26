"""Read locally uploaded answer evidence for the grading engine."""

import asyncio
import base64
import io
import re
import uuid
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pdfplumber
from docx import Document
from docx.table import Table
from fastapi import HTTPException
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

_UPLOAD_URL = re.compile(r"/api/uploads/files/([0-9a-f]{32}\.[a-z0-9]+)", re.IGNORECASE)
_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp"}
_MAX_REFERENCES = 8
_MAX_IMAGES = 12
_MAX_DOCUMENT_PAGES = 20
_MAX_TEXT_CHARS = 30_000


class _InlineImages(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.sources: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "img":
            src = dict(attrs).get("src")
            if src:
                self.sources.append(src)


def answer_attachment_refs(answer: dict[str, Any]) -> list[dict[str, str]]:
    refs: dict[str, str] = {}
    attachments = answer.get("attachments")
    for item in attachments if isinstance(attachments, list) else []:
        if not isinstance(item, dict):
            continue
        url, name = item.get("url"), item.get("name")
        if isinstance(url, str) and url.strip():
            refs[url.strip()] = name.strip() if isinstance(name, str) and name.strip() else "附件"

    html = answer.get("html")
    if isinstance(html, str) and re.search(r"<img\b", html, re.IGNORECASE):
        parser = _InlineImages()
        parser.feed(html)
        for src in parser.sources:
            refs.setdefault(src.strip(), "作答图片")
    return [{"name": name, "url": url} for url, name in refs.items()]


@dataclass
class AnswerEvidence:
    documents: list[dict[str, str]] = field(default_factory=list)
    images: list[str] = field(default_factory=list)

    def add_image(self, image: Image.Image) -> None:
        if len(self.images) >= _MAX_IMAGES:
            raise ValueError(f"答卷图片超过 {_MAX_IMAGES} 张，需人工评分")
        if image.width * image.height > 30_000_000:
            raise ValueError("答卷图片尺寸过大，需人工评分")
        image.thumbnail((1800, 1800))
        if image.mode in {"RGBA", "LA"} or "transparency" in image.info:
            rgba = image.convert("RGBA")
            background = Image.new("RGB", rgba.size, "white")
            background.paste(rgba, mask=rgba.getchannel("A"))
            image = background
        else:
            image = image.convert("RGB")
        with io.BytesIO() as buffer:
            image.save(buffer, format="JPEG", quality=90)
            self.images.append(f"data:image/jpeg;base64,{base64.b64encode(buffer.getvalue()).decode('ascii')}")


def _read_document(path: Path, evidence: AnswerEvidence) -> str:
    if path.suffix.lower() == ".pdf":
        with pdfplumber.open(path) as pdf:
            if len(pdf.pages) > _MAX_DOCUMENT_PAGES:
                raise ValueError(f"PDF 超过 {_MAX_DOCUMENT_PAGES} 页，需人工评分")
            text = []
            for page in pdf.pages:
                page_text = (page.extract_text() or "").strip()
                if page_text:
                    text.append(f"第 {page.page_number} 页\n{page_text}")
                if page.images or page.curves or page.lines or page.rects or not page_text:
                    render_size = {"width": 1800} if page.width >= page.height else {"height": 1800}
                    evidence.add_image(page.to_image(**render_size).original)
            return "\n\n".join(text)

    with ZipFile(path) as archive:
        entries = archive.infolist()
        if sum(entry.file_size for entry in entries) > 40_000_000:
            raise ValueError("Word 附件解压后体积过大，需人工评分")
        for entry in entries:
            if entry.filename.startswith("word/media/") and Path(entry.filename).suffix.lower() in _IMAGE_EXTENSIONS:
                with Image.open(io.BytesIO(archive.read(entry))) as image:
                    evidence.add_image(image)
    document = Document(path)
    blocks = []
    for item in document.iter_inner_content():
        if isinstance(item, Table):
            blocks.extend("\t".join(cell.text for cell in row.cells) for row in item.rows)
        else:
            blocks.append(item.text)
    return "\n".join(blocks).strip()


def _read_evidence(files: list[tuple[str, Path]]) -> AnswerEvidence:
    evidence = AnswerEvidence()
    for name, path in files:
        before = len(evidence.images)
        try:
            if path.suffix.lower() in _IMAGE_EXTENSIONS:
                with Image.open(path) as image:
                    evidence.add_image(image)
                text = ""
            else:
                text = _read_document(path, evidence)
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f"无法读取答卷附件「{name}」，请人工评分") from exc
        if not text and len(evidence.images) == before:
            raise ValueError(f"答卷附件「{name}」没有可读取的内容，请人工评分")
        if text:
            evidence.documents.append({"name": name, "text": text})
    if sum(len(document["text"]) for document in evidence.documents) > _MAX_TEXT_CHARS:
        raise ValueError("答卷附件文字过长，请人工评分")
    return evidence


async def load_answer_evidence(db: AsyncSession, student_id: uuid.UUID, refs: list[dict[str, str]]) -> AnswerEvidence:
    from app.uploads.router import MAX_FILE_SIZE, UPLOAD_DIR, resolve_uploaded_file

    if len(refs) > _MAX_REFERENCES:
        raise ValueError(f"答卷附件超过 {_MAX_REFERENCES} 个，需人工评分")
    files = []
    total_size = 0
    for item in refs:
        name = item["name"][:120]
        match = _UPLOAD_URL.fullmatch(item["url"])
        if not match:
            raise ValueError(f"附件「{name}」不是本站作答上传的文件，请人工评分")
        filename = match.group(1)
        if Path(filename).suffix.lower() not in _IMAGE_EXTENSIONS | {".docx", ".pdf"}:
            raise ValueError(f"附件「{name}」格式不受支持，请人工评分")
        try:
            path = (await resolve_uploaded_file(db, filename, student_id)).resolve(strict=True)
            if path.parent != UPLOAD_DIR.resolve() or not path.is_file():
                raise ValueError("invalid upload path")
            size = path.stat().st_size
        except (HTTPException, OSError, ValueError) as exc:
            raise ValueError(f"附件「{name}」已丢失或无法访问，请人工评分") from exc
        total_size += size
        if size > MAX_FILE_SIZE or total_size > 25 * 1024 * 1024:
            raise ValueError("答卷附件体积过大，请人工评分")
        files.append((name, path))
    return await asyncio.to_thread(_read_evidence, files)
