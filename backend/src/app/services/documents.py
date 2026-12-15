"""Simple user document uploads: extract text once, keep it in the documents table.

Only the extracted text is stored (no original file on disk). Supported: PDF, DOCX, TXT, CSV.
"""
from __future__ import annotations

import hashlib
import html
import io
import re
import zipfile

from pypdf import PdfReader

MAX_UPLOAD_BYTES = 10 * 1024 * 1024      # 10 MB per file
MAX_DOCUMENTS_PER_USER = 20
MAX_STORED_CHARS = 200_000               # text kept per document
MAX_PDF_PAGES = 300
MAX_DOCX_XML_BYTES = 30 * 1024 * 1024    # guards against zip bombs
CHAT_CONTEXT_CHARS = 6_000               # document text sent to the AI per question

SUPPORTED_TYPES = {"pdf", "docx", "txt", "csv"}


class DocumentError(ValueError):
    """A user-facing problem with an uploaded file."""


def file_extension(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def clean_filename(filename: str | None) -> str:
    name = (filename or "document").replace("\\", "/").rsplit("/", 1)[-1]
    name = re.sub(r"[\x00-\x1f\x7f]", "", name).strip()
    return (name or "document")[:200]


def human_size(size: int) -> str:
    if size < 1024:
        return f"{size} B"
    if size < 1024 * 1024:
        return f"{size / 1024:.0f} KB"
    return f"{size / (1024 * 1024):.1f} MB"


def _pdf_text(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise DocumentError("This PDF is password-protected. Please upload an unlocked copy.")
        pages = reader.pages[:MAX_PDF_PAGES]
        return "\n\n".join((page.extract_text() or "") for page in pages)
    except DocumentError:
        raise
    except Exception as error:
        raise DocumentError("Could not read this PDF file.") from error


def _docx_text(data: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            info = archive.getinfo("word/document.xml")
            if info.file_size > MAX_DOCX_XML_BYTES:
                raise DocumentError("This DOCX file is too large to read.")
            xml = archive.read(info).decode("utf-8", errors="replace")
    except DocumentError:
        raise
    except Exception as error:
        raise DocumentError("Could not read this DOCX file.") from error
    xml = re.sub(r"</w:p>|<w:br[^>]*/>|<w:tab[^>]*/>", "\n", xml)
    parts = re.findall(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>|(\n)", xml)
    return html.unescape("".join(text or newline for text, newline in parts))


def _plain_text(data: bytes) -> str:
    return data.decode("utf-8-sig", errors="replace")


def extract_text(filename: str, data: bytes) -> str:
    extension = file_extension(filename)
    if extension not in SUPPORTED_TYPES:
        raise DocumentError("This file type isn't supported yet. Please upload a PDF, DOCX, TXT or CSV file.")
    if extension == "pdf":
        text = _pdf_text(data)
    elif extension == "docx":
        text = _docx_text(data)
    else:
        text = _plain_text(data)
    text = re.sub(r"[ \t]+\n", "\n", text.replace("\x00", ""))
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not text:
        raise DocumentError("No readable text was found in this file (scanned images are not supported yet).")
    return text[:MAX_STORED_CHARS]


def content_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def document_context(filename: str, text: str) -> str:
    excerpt = text[:CHAT_CONTEXT_CHARS]
    if len(text) > CHAT_CONTEXT_CHARS:
        excerpt += "\n[... document truncated ...]"
    return f"--- User's Uploaded Document ---\nDocument: {filename}\nContent: {excerpt}"
