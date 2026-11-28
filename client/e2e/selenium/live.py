"""Browser setup for the deployed app and its private demo accounts."""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit

from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.common.keys import Keys

from browser import Browser, css

ORIGIN = "https://trikesecure.online"
DEMO_ROLES = {"LGU": "admin", "PRESIDENT": "president", "DRIVER": "driver", "COMMUTER": "commuter"}
LOGIN_CASES = {"AUTH-10", "AUTH-12", "DRV-09", "LGU-01"}
LOGOUT_CASES = {"AUTH-14", "LGU-14"}
DRIVER_LOOKUP_CASES = {"SAFE-02", "SAFE-03", "SAFE-04", "SAFE-07", "SAFE-10"}


class LivePrerequisiteError(Exception):
    """A private demo session or its data was unavailable."""


def load_accounts(root, specified=None):
    configured = specified or os.environ.get("QA_ACCOUNTS_FILE")
    if configured:
        file = Path(configured)
    else:
        paths = list((root / "dist-hostinger").glob("trikesecure-demo-accounts-*.txt"))
        if len(paths) != 1:
            raise LivePrerequisiteError("Set --accounts-file to your private TrikeSecure demo account file.")
        file = paths[0]
    content = file.read_text(encoding="utf-8-sig")
    pattern = r"^(LGU|PRESIDENT|DRIVER|COMMUTER)\nEmail: ([^\n]+)\nPassword: ([^\n]+)"
    entries = re.findall(pattern, content, re.MULTILINE)
    accounts = {DEMO_ROLES[role]: (email.strip(), password) for role, email, password in entries}
    if len(entries) != len(DEMO_ROLES) or accounts.keys() != set(DEMO_ROLES.values()):
        raise LivePrerequisiteError("The private account file must contain the four role sections.")
    if any(not email.lower().endswith("@example.invalid") or not password for email, password in accounts.values()):
        raise LivePrerequisiteError("Use the generated synthetic demo accounts for the live suite.")
    return accounts


class LiveBrowser(Browser):
    def __init__(self, driver, accounts, timeout):
        super().__init__(driver, ORIGIN, timeout)
        self.accounts = accounts
        self.users = {}
        self.sessions = {}
        self.failures = {}
        self.driver_profile = {}
        self.driver.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {
            "source": """
                if (location.origin === 'https://trikesecure.online') {
                    const fetchFromPage = window.fetch.bind(window);
                    const posts = ['/api/auth/login', '/api/auth/logout', '/api/rides/quote'];
                    window.fetch = (input, init) => {
                        const request = input instanceof Request ? input : null;
                        const method = (init?.method || request?.method || 'GET').toUpperCase();
                        if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return fetchFromPage(input, init);
                        const url = new URL(request?.url ?? input, location.href);
                        if (method === 'POST' && url.origin === location.origin && posts.includes(url.pathname)) {
                            return fetchFromPage(input, init);
                        }
                        return Promise.reject(new TypeError('Write blocked by the live Selenium run.'));
                    };
                }
            """,
        })

    def verify_origin(self):
        url = urlsplit(self.driver.current_url)
        if (url.scheme, url.netloc) != ("https", "trikesecure.online"):
            raise LivePrerequisiteError("TrikeSecure did not stay on the verified HTTPS origin.")

    def navigate(self, path):
        self.driver.get(self.origin + path)
        self.verify_origin()

    def reset(self):
        self.driver.get("about:blank")
        self.driver.execute_cdp_cmd("Storage.clearDataForOrigin", {
            "origin": self.origin, "storageTypes": "local_storage",
        })
        self.driver.execute_cdp_cmd("Network.clearBrowserCookies", {})

    def api(self, path):
        self.verify_origin()
        return self.driver.execute_async_script("""
            const done = arguments[arguments.length - 1];
            fetch('/api' + arguments[0], {cache: 'no-store', credentials: 'same-origin'})
              .then(async response => done({status: response.status, data: await response.json()}))
              .catch(() => done({status: 0, data: null}));
        """, path)

    def login(self, actor):
        if actor in self.failures:
            raise LivePrerequisiteError(self.failures[actor])
        if actor in self.sessions:
            return
        try:
            self._login(actor)
        except (LivePrerequisiteError, TimeoutException, WebDriverException) as error:
            role = "LGU admin" if actor == "admin" else actor
            reason = str(error) if isinstance(error, LivePrerequisiteError) else type(error).__name__
            self.failures[actor] = f"The {role} demo sign-in could not be verified. {reason}"
            raise LivePrerequisiteError(self.failures[actor]) from None

    def _login(self, actor):
        self.reset()
        email, password = self.accounts[actor]
        admin = actor == "admin"
        self.navigate("/admin" if admin else "/")
        fields = "admin" if admin else "login"
        email_field = self.visible(css(f"#{fields}-email"))
        password_field = self.visible(css(f"#{fields}-pass"))
        self.verify_origin()
        email_field.send_keys(email)
        password_field.send_keys(password, Keys.ENTER)
        dashboard = css(".admin-root" if admin else
                        '[data-tour="nav-account"]' if actor == "commuter" else
                        '[data-tour="driver-nav-account"], [data-tour="driver-tutorial-shortcut"]')

        def outcome(_):
            if self.visible_now(dashboard):
                return "dashboard"
            body = self.visible_now(css("body")).text
            for message in ("Invalid credentials.", "Unauthorized.", "Too many", "Network error", "Unable to reach"):
                if message in body:
                    return message
            return False

        result = self.wait.until(outcome, "Successful demo dashboard or sign-in error")
        if result != "dashboard":
            raise LivePrerequisiteError(result)
        response = self.api("/auth/me")
        account = response["data"] or {}
        role = account.get("role")
        expected = {"admin", "lgu"} if admin else {"commuter" if actor == "commuter" else "driver"}
        cookie = self.driver.get_cookie("sid")
        if response["status"] != 200 or account.get("email", "").casefold() != email.casefold() or role not in expected or not cookie:
            raise LivePrerequisiteError("The live session identity did not match the selected demo account.")
        self.sessions[actor] = cookie
        self.users[actor] = account
        if actor == "driver":
            profile = self.api("/rides/driver-profile")
            if profile["status"] == 200:
                self.driver_profile = profile["data"] or {}

    def restore_cookie(self, actor):
        cookie = self.sessions[actor]
        details = {key: cookie[key] for key in ("name", "value", "path", "secure", "httpOnly", "sameSite") if key in cookie}
        details["url"] = self.origin
        if "expiry" in cookie:
            details["expires"] = cookie["expiry"]
        result = self.driver.execute_cdp_cmd("Network.setCookie", details)
        if not result["success"]:
            raise LivePrerequisiteError("Could not restore the demo browser session.")

    def start(self, case):
        if case.id in DRIVER_LOOKUP_CASES:
            self.login("driver")
        if case.actor:
            self.login(case.actor)
        self.reset()
        if case.actor:
            self.restore_cookie(case.actor)
            user = self.users[case.actor]
            prefix = "commuter" if case.actor == "commuter" else "driver"
            key = json.dumps(f"ts_{prefix}_tour_done:{user['userId']}")
            hook = self.driver.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {
                "source": f"if (location.origin === {json.dumps(self.origin)}) localStorage.setItem({key}, '1');",
            })
            try:
                self.navigate(case.route)
            finally:
                self.driver.execute_cdp_cmd("Page.removeScriptToEvaluateOnNewDocument", hook)
        else:
            self.navigate(case.route)

    def demo_vehicle(self, field):
        value = self.driver_profile.get(field)
        if not isinstance(value, str) or not value.strip():
            raise LivePrerequisiteError("The demo driver profile did not provide the required vehicle information.")
        return value

