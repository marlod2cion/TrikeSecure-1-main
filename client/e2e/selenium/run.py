"""Run the TrikeSecure Selenium catalog and write one Excel workbook per run."""
import argparse
import os
from collections import Counter
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from fnmatch import fnmatchcase
from math import isfinite
from pathlib import Path
from time import perf_counter

from selenium import webdriver
from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.chrome.service import Service

from browser import FixtureBrowser
from cases import CASES
from fixtures import serve
from live import LOGIN_CASES, LOGOUT_CASES, ORIGIN, LiveBrowser, LivePrerequisiteError, load_accounts
from live_cases import LIVE_CASES
from report import STATUSES, Result, make_report

HERE = Path(__file__).resolve().parent
CLIENT = HERE.parents[1]
TAIPEI = timezone(timedelta(hours=8), "Asia/Taipei")


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", action="append", metavar="ID_OR_PATTERN",
                        help="Run matching IDs (e.g. AUTH-01 or RIDE-*). Repeat to combine selections.")
    parser.add_argument("--catalog-only", action="store_true", help="Regenerate the unexecuted Excel catalog.")
    parser.add_argument("--headed", action="store_true", help="Show the browser during the run.")
    parser.add_argument("--live", action="store_true", help=f"Test the deployed site at {ORIGIN} using private demo accounts.")
    parser.add_argument("--accounts-file", type=Path, help="Private account file for --live (or set QA_ACCOUNTS_FILE).")
    parser.add_argument("--build-dir", type=Path, default=CLIENT / "dist", help="Vite production build directory.")
    parser.add_argument("--reports", type=Path, help="Override the parent directory for timestamped run reports.")
    parser.add_argument("--timeout", type=float, default=6, help="Seconds to wait for each browser action.")
    args = parser.parse_args()
    if not isfinite(args.timeout) or args.timeout <= 0:
        parser.error("--timeout must be positive")
    if args.accounts_file and not args.live:
        parser.error("--accounts-file requires --live")
    if args.catalog_only and args.case:
        parser.error("--catalog-only always exports the full catalog")
    for pattern in args.case or ():
        if not any(fnmatchcase(case.id, pattern.upper()) for case in CASES):
            parser.error(f"no case matched {pattern!r}")
    return args


def start_chrome(headed, live=False):
    options = webdriver.ChromeOptions()
    options.page_load_strategy = "eager"
    if not headed:
        options.add_argument("--headless")
    options.add_argument("--window-size=1280,1000")
    options.add_argument("--disable-background-networking")
    if not live:
        options.add_argument("--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1")
    options.add_experimental_option("prefs", {
        "profile.default_content_setting_values.geolocation": 2,
        "profile.default_content_setting_values.media_stream_camera": 2,
    })
    if binary := os.environ.get("CHROME_PATH"):
        options.binary_location = binary
    return webdriver.Chrome(service=Service(os.environ.get("CHROMEDRIVER_PATH")), options=options)


def describe(error):
    message = getattr(error, "msg", None) or str(error)
    return f"{type(error).__name__}: {message.split('Stacktrace:')[0].strip()}"


def save_screenshot(driver, folder, case_id):
    relative = Path("screenshots") / f"{case_id}.png"
    try:
        mask = driver.execute_script("""
            const selector = 'input[type="password"], input[autocomplete$="password" i], '
              + 'input[name*="password" i], #login-pass, #login-confirm-pass, #admin-pass';
            const style = document.createElement('style');
            style.textContent = selector + ' { -webkit-text-fill-color: transparent !important; '
              + 'color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }';
            document.head.append(style);
            const masked = [...document.querySelectorAll(selector)].every(field =>
                getComputedStyle(field).webkitTextFillColor === 'rgba(0, 0, 0, 0)');
            if (!style.sheet || !masked) {
                style.remove();
                return null;
            }
            return style;
        """)
        if mask is None:
            return ""
        try:
            image = driver.get_screenshot_as_png()
        finally:
            try:
                driver.execute_script("arguments[0].remove()", mask)
            except WebDriverException:
                pass
        if image:
            path = folder / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(image)
            return relative.as_posix()
    except (OSError, WebDriverException):
        pass
    return ""


def execute_case(browser, case, folder):
    start = perf_counter()
    step = "Open the app and initialize the test session."
    ready = False
    try:
        browser.start(case)
        ready = True
        for current in case.steps:
            step = current.description
            current.perform(browser)
        status = "Passed"
        detail = "All expected checks passed."
        if case.live and case.id in LOGIN_CASES:
            detail = "Demo account sign-in verified on the live deployment. " + detail
    except LivePrerequisiteError as error:
        status = "Failed" if case.id in LOGIN_CASES else "Blocked"
        detail = str(error)
    except Exception as error:
        status = "Failed" if isinstance(error, (AssertionError, TimeoutException)) else "Error"
        detail = f"{step}\n{describe(error)}"

    duration = perf_counter() - start
    screenshot = save_screenshot(browser.driver, folder, case.id) if ready else ""
    if ready and not screenshot:
        detail += "\nChrome could not capture screenshot evidence."
    return Result(status, duration, detail, screenshot)


def main():
    args = arguments()
    cases = LIVE_CASES if args.live else CASES
    environment = (f"Deployed React app at {ORIGIN} using private demo accounts." if args.live else
                   "Browser coverage for the built React app using synthetic local API responses.")
    if args.catalog_only:
        output = HERE / ("TrikeSecure-Live-Test-Cases.xlsx" if args.live else "TrikeSecure-Test-Cases.xlsx")
        make_report(output, cases, {}, {"environment": environment})
        print(f"Excel catalog: {output}")
        return 0

    selected = [case for case in cases if not args.case
                or any(fnmatchcase(case.id, pattern.upper()) for pattern in args.case)]
    if args.live:
        selected.sort(key=lambda case: case.id in LOGOUT_CASES)
    started = datetime.now(TAIPEI)
    run_id = started.strftime("%Y%m%d-%H%M%S-%f")
    default_reports = CLIENT / "test-results" / ("selenium-live" if args.live else "selenium")
    output = (args.reports or default_reports).resolve() / run_id / "summary.xlsx"
    metadata = {"run": run_id, "started": started.strftime("%Y-%m-%d %H:%M:%S UTC+08:00"),
                "browser": "Chrome (session pending)", "selected": len(selected), "environment": environment}
    if args.live:
        metadata["note"] = "Live checks use navigation, reads, form validation, and sign-in or sign-out. Category tabs include screenshot evidence."
    results = {}
    exit_code = 0
    try:
        with ExitStack() as stack:
            if args.live:
                accounts = load_accounts(CLIENT.parent, args.accounts_file)
            else:
                server = stack.enter_context(serve(args.build_dir.resolve()))
            driver = stack.enter_context(start_chrome(args.headed, args.live))
            metadata["browser"] = "Chrome " + driver.capabilities.get("browserVersion", "")
            driver.set_page_load_timeout(25)
            driver.set_script_timeout(15)
            if args.live:
                browser = LiveBrowser(driver, accounts, args.timeout)
                browser.navigate("/")
            else:
                browser = FixtureBrowser(driver, server, args.timeout)
                driver.get(browser.origin + "/__qa_blank")
            for number, case in enumerate(selected, 1):
                result = execute_case(browser, case, output.parent)
                results[case.id] = result
                print(f"[{number:3}/{len(selected)}] {case.id} {result.status:7} {case.title}", flush=True)
    except KeyboardInterrupt:
        metadata["note"] = "Run interrupted. Remaining cases are marked Not Run."
        exit_code = 130
    except (OSError, WebDriverException, LivePrerequisiteError) as error:
        reason = describe(error)
        metadata["note"] = "The test environment could not complete the run. See the case diagnostics."
        for case in selected:
            results.setdefault(case.id, Result("Blocked", detail=reason))
        print(reason)
        exit_code = 1
    finally:
        make_report(output, cases, results, metadata)
        counts = Counter(results.get(case.id, Result()).status for case in cases)
        print(" | ".join(f"{status}: {counts[status]}" for status in STATUSES))
        print(f"Excel run report: {output}")

    return exit_code or int(any(counts[status] for status in ("Failed", "Error", "Blocked")))


if __name__ == "__main__":
    raise SystemExit(main())

