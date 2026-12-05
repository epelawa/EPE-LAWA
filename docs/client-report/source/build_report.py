"""Builds the client report (Word + PDF) from report_content.py.

Needs python-docx and reportlab:  pip install python-docx reportlab
Run from anywhere:  python3 docs/client-report/source/build_report.py
"""
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from report_content import TITLE, SUBTITLE, DATE, PREPARED_FOR, SECTIONS  # noqa: E402

OUT = str(HERE.parent)
os.makedirs(OUT, exist_ok=True)
NAVY = (0x17, 0x26, 0x4A)
STEEL = (0x29, 0x4B, 0x91)

# ---------------------------------------------------------------- Word
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

doc = Document()
for s in doc.sections:
    s.left_margin = s.right_margin = Cm(2.2)
    s.top_margin = s.bottom_margin = Cm(2)
base = doc.styles["Normal"]
base.font.name = "Calibri"
base.font.size = Pt(11)

def shade(cell, hex_fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_fill)
    tcPr.append(shd)

t = doc.add_paragraph(); t.alignment = WD_ALIGN_PARAGRAPH.LEFT
r = t.add_run(TITLE); r.bold = True; r.font.size = Pt(30); r.font.color.rgb = RGBColor(*NAVY)
st = doc.add_paragraph(); r = st.add_run(SUBTITLE); r.font.size = Pt(15); r.font.color.rgb = RGBColor(*STEEL)
meta = doc.add_paragraph()
meta.add_run(f"Date: {DATE}\nPrepared for: {PREPARED_FOR}\nPrepared by: ").font.size = Pt(10.5)
meta.add_run("______________________").font.size = Pt(10.5)
doc.add_paragraph()

for heading, blocks in SECTIONS:
    h = doc.add_heading(heading, level=1)
    for run in h.runs: run.font.color.rgb = RGBColor(*NAVY)
    for block in blocks:
        kind = block[0]
        if kind == "p":
            doc.add_paragraph(block[1])
        elif kind == "h3":
            h3 = doc.add_heading(block[1], level=2)
            for run in h3.runs: run.font.color.rgb = RGBColor(*STEEL)
        elif kind == "bullets":
            for item in block[1]:
                doc.add_paragraph(item, style="List Bullet")
        elif kind == "table":
            header, rows = block[1], block[2]
            table = doc.add_table(rows=1, cols=len(header))
            table.style = "Table Grid"; table.alignment = WD_TABLE_ALIGNMENT.CENTER
            for i, text in enumerate(header):
                cell = table.rows[0].cells[i]; cell.text = ""
                run = cell.paragraphs[0].add_run(text); run.bold = True; run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
                shade(cell, "17264A")
            for n, row in enumerate(rows):
                cells = table.add_row().cells
                for i, text in enumerate(row):
                    cells[i].text = text
                    if i == 0: cells[i].paragraphs[0].runs[0].bold = True
                    if n % 2: shade(cells[i], "F1F4FA")
            doc.add_paragraph()

footer = doc.sections[0].footer.paragraphs[0]
footer.text = f"EPE LAWA · Project report · {DATE}"
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
doc.save(f"{OUT}/EPE-LAWA-Project-Report.docx")

# ---------------------------------------------------------------- PDF
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, ListFlowable, ListItem, KeepTogether
from xml.sax.saxutils import escape

navy = colors.Color(*(c / 255 for c in NAVY)); steel = colors.Color(*(c / 255 for c in STEEL))
ss = getSampleStyleSheet()
body = ParagraphStyle("body", parent=ss["Normal"], fontName="Helvetica", fontSize=10.5, leading=15, spaceAfter=6)
cellst = ParagraphStyle("cell", parent=body, fontSize=9.5, leading=13, spaceAfter=0)
cellb = ParagraphStyle("cellb", parent=cellst, fontName="Helvetica-Bold")
headst = ParagraphStyle("head", parent=cellst, fontName="Helvetica-Bold", textColor=colors.white)
h1 = ParagraphStyle("h1", parent=ss["Heading1"], keepWithNext=1, fontName="Helvetica-Bold", fontSize=16, textColor=navy, spaceBefore=14, spaceAfter=8)
h3 = ParagraphStyle("h3", parent=ss["Heading2"], keepWithNext=1, fontName="Helvetica-Bold", fontSize=12, textColor=steel, spaceBefore=8, spaceAfter=4)
title = ParagraphStyle("title", parent=ss["Title"], fontName="Helvetica-Bold", fontSize=32, textColor=navy, alignment=0, spaceAfter=4, leading=36)
sub = ParagraphStyle("sub", parent=body, fontSize=15, textColor=steel, leading=20, spaceAfter=14)

def P(text, style=body): return Paragraph(escape(text), style)

story = [P(TITLE, title), P(SUBTITLE, sub), P(f"Date: {DATE}"), P(f"Prepared for: {PREPARED_FOR}"), P("Prepared by: ______________________"), Spacer(1, 10)]
width = A4[0] - 4.4 * cm
for heading, blocks in SECTIONS:
    story.append(P(heading, h1))
    for block in blocks:
        kind = block[0]
        if kind == "p": story.append(P(block[1]))
        elif kind == "h3": story.append(P(block[1], h3))
        elif kind == "bullets":
            story.append(ListFlowable([ListItem(P(i), leftIndent=12, value="•") for i in block[1]], bulletType="bullet", start="•", leftIndent=14, bulletFontSize=9))
            story.append(Spacer(1, 4))
        elif kind == "table":
            header, rows = block[1], block[2]
            n = len(header)
            widths = [width * 0.3, width * 0.7] if n == 2 else [width * 0.24, width * 0.22, width * 0.54]
            data = [[Paragraph(escape(h), headst) for h in header]] + [[Paragraph(escape(c), cellb if i == 0 else cellst) for i, c in enumerate(r)] for r in rows]
            tbl = Table(data, colWidths=widths, repeatRows=1)
            style = [("BACKGROUND", (0, 0), (-1, 0), navy), ("GRID", (0, 0), (-1, -1), 0.5, colors.Color(0.82, 0.86, 0.93)),
                     ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]
            for i in range(1, len(data)):
                if i % 2 == 0: style.append(("BACKGROUND", (0, i), (-1, i), colors.Color(0.945, 0.957, 0.98)))
            tbl.setStyle(TableStyle(style))
            story += [tbl, Spacer(1, 10)]

def footer_cb(canvas, d):
    canvas.saveState(); canvas.setFont("Helvetica", 8.5); canvas.setFillColor(colors.grey)
    canvas.drawCentredString(A4[0] / 2, 1.2 * cm, f"EPE LAWA · Project report · {DATE} · Page {d.page}")
    canvas.restoreState()

SimpleDocTemplate(f"{OUT}/EPE-LAWA-Project-Report.pdf", pagesize=A4, leftMargin=2.2 * cm, rightMargin=2.2 * cm, topMargin=2 * cm, bottomMargin=2 * cm,
                  title="EPE LAWA project report", author="EPE LAWA").build(story, onFirstPage=footer_cb, onLaterPages=footer_cb)
# ---------------------------------------------------------------- Markdown
md = [f"# {TITLE}: {SUBTITLE}", "", f"Date: {DATE}<br>", f"Prepared for: {PREPARED_FOR}", ""]
for heading, blocks in SECTIONS:
    md += [f"## {heading}", ""]
    for block in blocks:
        if block[0] == "p":
            md += [block[1], ""]
        elif block[0] == "h3":
            md += [f"### {block[1]}", ""]
        elif block[0] == "bullets":
            md += [f"- {item}" for item in block[1]] + [""]
        elif block[0] == "table":
            md += ["| " + " | ".join(block[1]) + " |", "|" + "---|" * len(block[1])]
            md += ["| " + " | ".join(cell.replace("|", "/") for cell in row) + " |" for row in block[2]] + [""]
Path(OUT, "EPE-LAWA-Project-Report.md").write_text("\n".join(md), encoding="utf-8")
print("built")
