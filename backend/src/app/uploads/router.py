import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from typing import Annotated
from sqlalchemy import select, or_
from sqlalchemy.ext.asyncio import AsyncSession
from app.auth.dependencies import OptionalUser, user_has_role
from app.database import get_db
from app.job_models.models import LearningResource
from app.teacher_courses.access import require_material_access
from fastapi.responses import FileResponse

router = APIRouter()

UPLOAD_DIR = Path(__file__).resolve().parents[3] / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

IMAGE_EXTENSIONS = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}
FILE_EXTENSIONS = {
    **IMAGE_EXTENSIONS,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/pdf": ".pdf",
}
MAX_FILE_SIZE = 10 * 1024 * 1024


@router.post("/image")
async def upload_image(file: UploadFile) -> dict[str, str]:
    if file.content_type not in IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的文件类型: {file.content_type}。支持: png, jpeg, gif, webp",
        )

    contents = await file.read()
    if len(contents) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="文件大小不能超过 10MB")

    ext = IMAGE_EXTENSIONS[file.content_type]
    filename = f"{uuid.uuid4().hex}{ext}"
    filepath = UPLOAD_DIR / filename
    filepath.write_bytes(contents)

    return {"url": f"/api/uploads/files/{filename}"}


@router.post("/file")
async def upload_file(file: UploadFile) -> dict[str, str]:
    if file.content_type not in FILE_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="仅支持 PNG、JPG、GIF、WebP、Word (.docx) 和 PDF。",
        )

    contents = await file.read()
    if len(contents) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="文件大小不能超过 10MB")

    ext = FILE_EXTENSIONS[file.content_type]
    filename = f"{uuid.uuid4().hex}{ext}"
    filepath = UPLOAD_DIR / filename
    filepath.write_bytes(contents)

    return {"url": f"/api/uploads/files/{filename}"}


async def resolve_uploaded_file(
    db: AsyncSession, filename: str, user_id: uuid.UUID | None, *, allow_admin: bool = False,
) -> Path:
    safe_name = Path(filename).name
    filepath = UPLOAD_DIR / safe_name
    if not filepath.exists():
        raise HTTPException(status_code=404, detail="文件不存在")
    resources = list(
        await db.scalars(
            select(LearningResource).where(
                or_(
                    LearningResource.url == f"/api/uploads/files/{safe_name}",
                    LearningResource.file_path == str(filepath),
                )
            )
        )
    )
    # Uploaded-file records are authoritative. A link to an existing URL must
    # neither grant access to a private file nor make a public file private.
    file_resources = [resource for resource in resources if resource.file_path]
    for resource in file_resources or resources:
        await require_material_access(
            db,
            resource,
            user_id,
            is_admin=bool(allow_admin and user_id and await user_has_role(db, user_id, "platform_admin")),
        )
    return filepath


@router.get("/files/{filename}")
async def serve_file(filename: str, user: OptionalUser, db: Annotated[AsyncSession, Depends(get_db)]) -> FileResponse:
    filepath = await resolve_uploaded_file(db, filename, user.id if user else None, allow_admin=True)
    return FileResponse(filepath, headers={"Cache-Control": "private, no-store"})
