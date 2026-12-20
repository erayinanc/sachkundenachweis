"""PDF parsing and illustration cropping for NRW Sachkundenachweis PDFs."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pymupdf

PICTURE_PAGE_MAP: dict[int, tuple[int, ...]] = {
    0: (6, 16, 26, 46, 56),
    1: (65, 75),
}

EXPECTED_PICTURE_IDS: tuple[int, ...] = (6, 16, 26, 46, 56, 65, 75)


def _render_xobject_on_white(doc: pymupdf.Document, xref: int, smask: int) -> pymupdf.Pixmap:
    """Extract an embedded PDF image XObject and composite its alpha mask onto pure white."""
    base = pymupdf.Pixmap(doc, xref)
    if smask > 0:
        mask = pymupdf.Pixmap(doc, smask)
        if base.colorspace is None or base.colorspace.n != 3:
            rgb = pymupdf.Pixmap(pymupdf.csRGB, base)
        else:
            rgb = base
        rgba = pymupdf.Pixmap(rgb, mask)
    else:
        rgba = pymupdf.Pixmap(pymupdf.csRGB, base) if (base.colorspace is None or base.colorspace.n != 3) else base

    if rgba.alpha:
        # Composite RGBA onto a solid white RGB Pixmap
        white = pymupdf.Pixmap(pymupdf.csRGB, rgba.irect, False)
        white.set_rect(white.irect, (255, 255, 255))
        # Blend alpha manually using fast bytearray loop
        src = rgba.samples
        dst = bytearray(white.samples)
        for i in range(0, len(src), 4):
            a = src[i + 3]
            if a == 255:
                j = (i // 4) * 3
                dst[j] = src[i]
                dst[j + 1] = src[i + 1]
                dst[j + 2] = src[i + 2]
            elif a > 0:
                j = (i // 4) * 3
                inv = 255 - a
                dst[j] = (src[i] * a + 255 * inv) // 255
                dst[j + 1] = (src[i + 1] * a + 255 * inv) // 255
                dst[j + 2] = (src[i + 2] * a + 255 * inv) // 255
        return pymupdf.Pixmap(pymupdf.csRGB, rgba.width, rgba.height, bytes(dst), False)

    return rgba


def extract_question_images(
    questions_pdf_path: str | Path,
    output_dir: str | Path,
    dpi: int = 220,
    padding: float = 0.0,
) -> list[dict[str, Any]]:
    """Extract the 7 dog-expression illustrations cleanly from pages 1-2 of the Questions PDF."""
    pdf_path = Path(questions_pdf_path)
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    doc = pymupdf.open(str(pdf_path))
    if len(doc) < 2:
        doc.close()
        raise ValueError("Uploaded PDF has fewer than 2 pages; expected the NRW Questions PDF.")

    extracted: list[dict[str, Any]] = []
    try:
        for page_index, question_ids in PICTURE_PAGE_MAP.items():
            page = doc[page_index]
            img_entries: list[tuple[float, int, int, pymupdf.Rect]] = []
            seen_xrefs: set[int] = set()
            for img_info in page.get_images(full=True):
                xref = int(img_info[0])
                smask = int(img_info[1])
                if xref in seen_xrefs:
                    continue
                seen_xrefs.add(xref)
                for rect in page.get_image_rects(xref):
                    if rect.width > 40 and rect.height > 30:
                        img_entries.append((rect.y0, xref, smask, rect))

            img_entries.sort(key=lambda item: item[0])

            if len(img_entries) != len(question_ids):
                raise ValueError(
                    f"Page {page_index + 1}: expected {len(question_ids)} dog illustrations, "
                    f"found {len(img_entries)}. Please ensure you selected the Questions PDF "
                    "(not the Answer Sheet PDF)."
                )

            page_rect = page.rect
            for qid, (_y0, xref, smask, rect) in zip(question_ids, img_entries):
                try:
                    pix = _render_xobject_on_white(doc, xref, smask)
                except Exception:
                    clip = pymupdf.Rect(
                        max(page_rect.x0, rect.x0 - padding),
                        max(page_rect.y0, rect.y0 - padding),
                        min(page_rect.x1, rect.x1 + padding),
                        min(page_rect.y1, rect.y1 + padding),
                    )
                    pix = page.get_pixmap(clip=clip, dpi=dpi, alpha=False)

                filename = f"q{qid}.png"
                target = out_dir / filename
                pix.save(str(target))
                extracted.append(
                    {
                        "question_id": qid,
                        "filename": filename,
                        "width": pix.width,
                        "height": pix.height,
                    }
                )
    finally:
        doc.close()

    return extracted


def _clean_text(text: str) -> str:
    """Normalize PDF line breaks, non-breaking spaces, and soft hyphens."""
    # Remove soft hyphen artifacts (e.g., Q32 'species\xadappropriate' -> 'species-appropriate')
    text = text.replace("\u00ad", "-").replace("\u00a0", " ").replace("\ufffd", "-")
    # Collapse multiple spaces and clean spaces around newlines
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def _join_wrapped_lines(lines: list[str]) -> str:
    """Join wrapped PDF lines into clean sentences without breaking hyphenated words."""
    if not lines:
        return ""
    result = lines[0].strip()
    for nxt in lines[1:]:
        piece = nxt.strip()
        if not piece:
            continue
        if result.endswith("-") and not result.endswith(" -"):
            # Keep compound hyphens like "species-\nappropriate" or "well-\nbehaved"
            result = result + piece
        else:
            result = result + " " + piece
    return _clean_text(result)


def parse_answer_sheet_pdf(answers_pdf_path: str | Path) -> dict[int, dict[str, Any]]:
    """Parse the NRW Answer Sheet PDF into {question_id: {category_num, category_name, correct_answers}}."""
    doc = pymupdf.open(str(answers_pdf_path))
    answers: dict[int, dict[str, Any]] = {}
    try:
        for page in doc:
            # Extract lines with coordinates sorted top-to-bottom so headings stay above their tables
            blocks = page.get_text("dict")["blocks"]
            lines_with_y: list[tuple[float, float, str]] = []
            for block in blocks:
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    txt = "".join(span.get("text", "") for span in line.get("spans", [])).strip()
                    if txt:
                        bbox = line["bbox"]
                        lines_with_y.append((round(bbox[1], 1), round(bbox[0], 1), txt))
            lines_with_y.sort(key=lambda item: (item[0], item[1]))

            current_cat_num: int | None = None
            current_cat_name: str | None = None
            pending_qid: int | None = None

            for _y, _x, txt in lines_with_y:
                clean = _clean_text(txt)
                if not clean or clean in ("Answer sheet", "Question No.", "Answer"):
                    continue

                cat_match = re.match(r"^(\d{1,2})\s+([A-Za-z].+)$", clean)
                if cat_match:
                    current_cat_num = int(cat_match.group(1))
                    current_cat_name = cat_match.group(2).strip()
                    pending_qid = None
                    continue

                if re.fullmatch(r"\d{1,3}", clean):
                    pending_qid = int(clean)
                    continue

                if pending_qid is not None:
                    # Extract A-D letters (handles PDF typo like Q85 'A, B. C')
                    letters = sorted(set(re.findall(r"\b([A-D])\b", clean.upper())))
                    if not letters:
                        letters = sorted(set(re.findall(r"[A-D]", clean.upper())))
                    if current_cat_num is None or current_cat_name is None:
                        raise ValueError(f"Found answer for Q{pending_qid} before category header.")
                    answers[pending_qid] = {
                        "category_num": current_cat_num,
                        "category_name": current_cat_name,
                        "correct_answers": letters,
                    }
                    pending_qid = None
    finally:
        doc.close()

    return answers


def parse_questions_pdf(
    questions_pdf_path: str | Path,
    answer_map: dict[int, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Parse all 197 questions and options from the NRW Questions PDF and merge with answers."""
    doc = pymupdf.open(str(questions_pdf_path))
    questions_by_id: dict[int, dict[str, Any]] = {}
    picture_id_set = set(EXPECTED_PICTURE_IDS)

    try:
        current_qid: int | None = None
        current_q_lines: list[str] = []
        current_options: dict[str, list[str]] = {}
        current_opt_key: str | None = None

        def flush_current() -> None:
            nonlocal current_qid, current_q_lines, current_options, current_opt_key
            if current_qid is None:
                return
            if current_qid not in answer_map:
                raise ValueError(f"Question {current_qid} not found in answer sheet.")
            meta = answer_map[current_qid]
            options_clean = {
                k: _join_wrapped_lines(v) for k, v in sorted(current_options.items())
            }
            questions_by_id[current_qid] = {
                "id": current_qid,
                "category_num": meta["category_num"],
                "category_name": meta["category_name"],
                "question_text": _join_wrapped_lines(current_q_lines),
                "options": options_clean,
                "correct_answers": sorted(meta["correct_answers"]),
                "image_filename": f"q{current_qid}.png" if current_qid in picture_id_set else None,
            }
            current_qid = None
            current_q_lines = []
            current_options = {}
            current_opt_key = None

        for page in doc:
            blocks = page.get_text("dict")["blocks"]
            page_lines: list[tuple[float, float, bool, str]] = []

            for block in blocks:
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    spans = line.get("spans", [])
                    raw_text = "".join(s.get("text", "") for s in spans)
                    txt = _clean_text(raw_text)
                    if not txt:
                        continue
                    bbox = line["bbox"]
                    y0, x0 = bbox[1], bbox[0]
                    # Skip top page numbers (centered near y < 65)
                    if y0 < 65 and re.fullmatch(r"\d{1,2}", txt):
                        continue
                    is_bold = any(
                        "bold" in (s.get("font", "").lower()) or (s.get("flags", 0) & 16)
                        for s in spans
                        if s.get("text", "").strip()
                    )
                    page_lines.append((round(y0, 1), round(x0, 1), is_bold, txt))

            # Group lines on the same visual row (within ~3pt Y tolerance)
            page_lines.sort(key=lambda item: (item[0], item[1]))

            idx = 0
            while idx < len(page_lines):
                y0, x0, is_bold, txt = page_lines[idx]

                # Skip underlined category section titles at left margin (x0 ~ 42, e.g. '6 Training')
                if x0 < 55 and re.match(r"^\d{1,2}\s+[A-Za-z]", txt):
                    idx += 1
                    continue

                # Detect start of a new question: bold question number inside the box header (55 <= x0 < 105)
                qnum_only = re.fullmatch(r"(\d{1,3})", txt)
                qnum_inline = re.match(r"^(\d{1,3})\s+(.+)$", txt)

                if is_bold and 55 <= x0 < 105 and (qnum_only or qnum_inline):
                    candidate_id = int(qnum_only.group(1) if qnum_only else qnum_inline.group(1))
                    if candidate_id in answer_map:
                        flush_current()
                        current_qid = candidate_id
                        if qnum_inline:
                            current_q_lines.append(qnum_inline.group(2))
                        idx += 1
                        continue

                if current_qid is None:
                    idx += 1
                    continue

                # If still reading question prompt (bold text before options start)
                if is_bold and not current_options:
                    current_q_lines.append(txt)
                    idx += 1
                    continue

                # Check for option letter label (A., B., C., D., or standalone 'B' as in Q114)
                opt_inline = re.match(r"^([A-D])\.\s*(.*)$", txt)
                opt_no_dot = (
                    re.match(r"^([A-D])\s+(.+)$", txt)
                    if x0 < 140
                    else None
                )
                opt_letter_only = (
                    re.fullmatch(r"([A-D])\.?", txt)
                    if x0 < 140
                    else None
                )

                if opt_inline:
                    key = opt_inline.group(1)
                    rest = opt_inline.group(2).strip()
                    current_opt_key = key
                    current_options[key] = [rest] if rest else []
                elif opt_letter_only:
                    key = opt_letter_only.group(1)
                    current_opt_key = key
                    current_options[key] = []
                elif opt_no_dot and opt_no_dot.group(1) not in current_options:
                    # Handles Q114: "B A dog only defends..."
                    key = opt_no_dot.group(1)
                    rest = opt_no_dot.group(2).strip()
                    current_opt_key = key
                    current_options[key] = [rest]
                elif current_opt_key is not None:
                    current_options[current_opt_key].append(txt)
                else:
                    current_q_lines.append(txt)

                idx += 1

        flush_current()
    finally:
        doc.close()

    return [questions_by_id[qid] for qid in sorted(questions_by_id)]
