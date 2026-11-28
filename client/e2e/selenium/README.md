# TrikeSecure Selenium tests

The catalog contains 100 browser cases across sign-in and session handling, registration, ride booking, vehicle verification and safety, commuter accounts and support, driver and TODA tools, and LGU administration. Each case ID in [the Excel catalog](TrikeSecure-Test-Cases.xlsx) matches a browser check in the suite.

The local suite serves the compiled React app on a loopback port and supplies synthetic API responses and accounts. Booking, registration, cancellation, and support submissions write only to test memory. Database persistence and session enforcement are covered by the existing [database-backed quality checks](../../../README.md#development-checks).

## Test the deployed site

The live run connects to https://trikesecure.online and verifies sign-in for the commuter, tricycle driver, TODA president, and LGU administrator with the provisioned demo account file. It uses real site responses for the remaining checks. Live cases cover navigation, read-only workflows, and form validation, along with sign-in and sign-out.

Run from the repository root in PowerShell.

```powershell
python -m pip install -r .\client\e2e\selenium\requirements.txt
python -B .\client\e2e\selenium\run.py --live --headed --timeout 10
```

The runner uses the sole `dist-hostinger\trikesecure-demo-accounts-*.txt` file by default. Pass `--accounts-file PATH` or set `QA_ACCOUNTS_FILE` if you keep it elsewhere or have several account files. Keep the credentials file private. The Excel report records verified roles, diagnostics, and browser screenshots. The runner masks password fields during capture.

The [live Excel catalog](TrikeSecure-Live-Test-Cases.xlsx) lists the deployed checks. Live reports are saved under `client/test-results/selenium-live/`. Use `--live --catalog-only` to generate a standalone Excel catalog of the live cases.

## Run the 100 local fixture cases

From the repository root in PowerShell, use Python 3.10 or newer and Chrome. If Selenium is already installed, pip will install any remaining requirements.

```powershell
python -m pip install -r .\client\e2e\selenium\requirements.txt
$env:VITE_API_URL = '/api'
npm.cmd run build --prefix client
python -B .\client\e2e\selenium\run.py
```

Selenium Manager normally finds or downloads ChromeDriver. With a local driver that matches your Chrome version, set `$env:CHROMEDRIVER_PATH` to the full path of `chromedriver.exe`. Set `$env:CHROME_PATH` if you use a custom Chrome executable.

## Run selected cases

```powershell
python -B .\client\e2e\selenium\run.py --case 'RIDE-*'
python -B .\client\e2e\selenium\run.py --case AUTH-01 --case SAFE-04 --headed
```

Use `--build-dir PATH` to test a build outside `client/dist`. Use `--catalog-only` to regenerate the Excel catalog with all cases marked **Not Run**.

## Read the Excel summary

Each run prints the location of its `summary.xlsx`. Open it in Excel to view the summary formulas and filter the **Test Cases** sheet.

- **Summary** shows totals and pass rates. Select a category name to jump to its tab.
- **Test Cases** lists the full suite. On a blank catalog, update status in this tab to refresh the Summary and category tabs.
- **Category tabs** provide filters and an Evidence column with an embedded preview for cases Chrome could capture. Select **Open full screenshot** to see the original PNG. Keep the workbook and its screenshots folder together for those links.
- **Blocked** identifies a browser or fixture startup issue. **Not Run** identifies cases outside the selection or cases left after interruption. The runner returns a nonzero exit code for failures, errors, or blocked cases.

