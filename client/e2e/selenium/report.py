"""Create an Excel summary, filterable case tables, and screenshot evidence."""
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from textwrap import wrap

from openpyxl import Workbook
from openpyxl.drawing.image import Image
from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, TwoCellAnchor
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter, quote_sheetname
from openpyxl.utils.units import pixels_to_EMU
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.worksheet.table import Table, TableStyleInfo
from PIL import Image as PillowImage


STATUSES = ("Passed", "Failed", "Error", "Blocked", "Not Run")
STATUS_COLORS = ("D8F3E6", "FCE3E2", "FFE9CC", "EDE2FA", "E8EEF4")
ALL_COLUMNS = (
    ("Case ID", 14), ("Module", 31), ("Test case", 40), ("Preconditions", 33),
    ("Steps", 49), ("Expected result", 53), ("Status", 14), ("Duration (s)", 15),
    ("Actual result / diagnostic", 64), ("Evidence", 20),
)
CATEGORY_COLUMNS = (
    ("Case ID", 14), ("Status", 14), ("Test case", 38), ("Evidence", 39),
    ("Preconditions", 33), ("Steps", 49), ("Expected result", 53),
    ("Duration (s)", 15), ("Actual result / diagnostic", 64),
)


@dataclass(frozen=True)
class Result:
    status: str = "Not Run"
    duration: float | None = None
    detail: str = ""
    screenshot: str = ""


def header(sheet, row, labels):
    for column, label in enumerate(labels, 1):
        cell = sheet.cell(row, column, label)
        cell.fill = PatternFill("solid", fgColor="173654")
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    sheet.row_dimensions[row].height = 25


def widths(sheet, values):
    for index, width in enumerate(values, 1):
        sheet.column_dimensions[get_column_letter(index)].width = width


def note(sheet, row, value):
    sheet.merge_cells(start_row=row, start_column=1, end_row=row, end_column=8)
    cell = sheet.cell(row, 1, value)
    cell.alignment = Alignment(vertical="center", wrap_text=True)
    cell.font = Font(color="40566D", size=11)
    sheet.row_dimensions[row].height = 28
    return cell


def link_to_sheet(cell, sheet, row, column="A"):
    cell.hyperlink = Hyperlink(ref=cell.coordinate, location=f"{quote_sheetname(sheet.title)}!{column}{row}")
    cell.font = Font(color="0563A5", underline="single")


def case_values(case, result):
    return {
        "Case ID": case.id,
        "Module": case.area,
        "Test case": case.title,
        "Preconditions": case.preconditions,
        "Steps": case.instructions,
        "Expected result": case.expected,
        "Status": result.status,
        "Duration (s)": result.duration,
        "Actual result / diagnostic": result.detail,
        "Evidence": "View screenshot" if result.screenshot else None,
    }


def case_table(sheet, columns, cases, results, name):
    labels, column_widths = zip(*columns)
    header(sheet, 1, labels)
    widths(sheet, column_widths)
    sheet.sheet_view.showGridLines = False
    sheet.freeze_panes = "C2"
    duration_col = labels.index("Duration (s)") + 1
    for row, case in enumerate(cases, 2):
        record = case_values(case, results.get(case.id, Result()))
        longest = 1
        for column, (label, width) in enumerate(columns, 1):
            value = record[label]
            cell = sheet.cell(row, column, value)
            if isinstance(value, str):
                cell.data_type = "s"
                lines = sum(max(1, len(wrap(line, width=int(width * .9)))) for line in value.splitlines())
                longest = max(longest, lines)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
        sheet.cell(row, duration_col).number_format = "0.00"
        sheet.row_dimensions[row].height = min(152, max(30, 15 * longest + 4))

    last_row = len(cases) + 1
    table = Table(displayName=name, ref=f"A1:{get_column_letter(len(columns))}{last_row}")
    table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
    sheet.add_table(table)
    status = get_column_letter(labels.index("Status") + 1)
    for label, color in zip(STATUSES, STATUS_COLORS):
        rule = FormulaRule(formula=[f'{status}2="{label}"'], fill=PatternFill("solid", fgColor=color))
        sheet.conditional_formatting.add(f"{status}2:{status}{last_row}", rule)


def add_preview(sheet, row, folder, screenshot):
    evidence = sheet.cell(row, 4)
    evidence.value = "Open full screenshot"
    evidence.hyperlink = screenshot
    evidence.font = Font(color="0563A5", underline="single")
    try:
        with PillowImage.open(folder / screenshot) as source:
            preview = source.convert("RGB")
            preview.thumbnail((252, 180), PillowImage.Resampling.LANCZOS)
            width, height = preview.size
            buffer = BytesIO()
            preview.save(buffer, format="PNG")
            buffer.seek(0)
    except OSError:
        evidence.value = "Open screenshot (preview unavailable)"
        return

    image = Image(buffer)
    # Keep the drawing entirely within its evidence cell so it follows the row.
    image.anchor = TwoCellAnchor(
        editAs="twoCell",
        _from=AnchorMarker(col=3, row=row - 1, colOff=pixels_to_EMU(5), rowOff=pixels_to_EMU(20)),
        to=AnchorMarker(col=3, row=row - 1, colOff=pixels_to_EMU(width + 5), rowOff=pixels_to_EMU(height + 20)),
    )
    sheet.add_image(image)
    sheet.row_dimensions[row].height = max(sheet.row_dimensions[row].height, (height + 26) * .75)


def make_report(output: Path, cases, results, metadata):
    workbook = Workbook()
    summary = workbook.active
    summary.title = "Summary"
    summary.sheet_view.showGridLines = False
    detail = workbook.create_sheet("Test Cases")
    case_table(detail, ALL_COLUMNS, cases, results, "TrikeSecureTestCases")

    last_row = len(cases) + 1
    catalog = "run" not in metadata
    if catalog:
        choices = '"' + ",".join(STATUSES) + '"'
        validation = DataValidation(type="list", formula1=choices, allow_blank=False, showErrorMessage=True)
        validation.errorTitle = "Invalid status"
        validation.error = "Select a status from the list."
        detail.add_data_validation(validation)
        validation.add(f"G2:G{last_row}")

    status_range = "'Test Cases'!$G$2:$G$" + str(last_row)
    id_range = "'Test Cases'!$A$2:$A$" + str(last_row)
    module_range = "'Test Cases'!$B$2:$B$" + str(last_row)
    detail_rows = {case.id: row for row, case in enumerate(cases, 2)}
    groups = {}
    for case in cases:
        groups.setdefault(case.area, []).append(case)
    category_sheets = {}
    for number, (area, category_cases) in enumerate(groups.items(), 1):
        sheet = workbook.create_sheet(area)
        category_sheets[area] = sheet
        case_table(sheet, CATEGORY_COLUMNS, category_cases, results, f"TrikeSecureCategory{number}")
        for row, case in enumerate(category_cases, 2):
            if catalog:
                sheet.cell(row, 2, f"=INDEX({status_range},MATCH(A{row},{id_range},0))")
            result = results.get(case.id, Result())
            if result.screenshot:
                add_preview(sheet, row, output.parent, result.screenshot)
                link_to_sheet(detail.cell(detail_rows[case.id], 10), sheet, row, "D")

    widths(summary, [35, 13, 13, 13, 13, 13, 13, 15])
    summary.merge_cells("A1:H1")
    title = summary["A1"]
    title.value = "TrikeSecure Selenium test summary"
    title.font = Font(size=19, bold=True, color="FFFFFF")
    title.fill = PatternFill("solid", fgColor="173654")
    title.alignment = Alignment(vertical="center", indent=1)
    summary.row_dimensions[1].height = 39
    note(summary, 2, metadata.get("environment", "Browser coverage for the built React app using synthetic local API responses."))
    note(summary, 3, f"Run {metadata.get('run', 'Catalog preview')}  •  {metadata.get('started', 'No browser run recorded')}")
    note(summary, 4, f"Browser {metadata.get('browser', '—')}  •  Selected {metadata.get('selected', 0)} of {len(cases)} cases")
    note(summary, 5, "Pass rate uses cases with a browser result (Passed, Failed, or Error).")
    note(summary, 6, metadata.get("note", "View and filter cases by category. Run reports include screenshot previews." if not catalog
                                  else "Update statuses on Test Cases to refresh the category tabs and summary."))
    link_to_sheet(note(summary, 7, "Open all test cases or select a category below."), detail, 1)
    header(summary, 8, ["Module", "Total", *STATUSES, "Pass rate"])
    for row, area in enumerate(groups, 9):
        link_to_sheet(summary.cell(row, 1, area), category_sheets[area], 1)
        summary.cell(row, 2, f'=COUNTIF({module_range},A{row})')
        for column in range(3, 8):
            letter = get_column_letter(column)
            summary.cell(row, column, f'=COUNTIFS({module_range},$A{row},{status_range},{letter}$8)')
        summary.cell(row, 8, f'=IF(SUM(C{row}:E{row})=0,"",C{row}/SUM(C{row}:E{row}))')
        summary.cell(row, 8).number_format = "0.0%"
        for cell in summary[row][:8]:
            cell.fill = PatternFill("solid", fgColor="EAF2F8" if row % 2 else "F5F9FC")
        summary.row_dimensions[row].height = 22

    total = 9 + len(groups)
    header(summary, total, ["All modules"])
    for column in range(2, 8):
        letter = get_column_letter(column)
        summary.cell(total, column, f"=SUM({letter}9:{letter}{total - 1})")
    summary.cell(total, 8, f'=IF(SUM(C{total}:E{total})=0,"",C{total}/SUM(C{total}:E{total}))')
    summary.cell(total, 8).number_format = "0.0%"
    for cell in summary[total][:8]:
        cell.fill = PatternFill("solid", fgColor="173654")
        cell.font = Font(color="FFFFFF", bold=True)

    note(summary, total + 2, "Blocked means a browser, app, or demo-session prerequisite was unavailable. Not Run means the case was excluded or the run ended early.")
    output.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(output)

