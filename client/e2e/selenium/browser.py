"""Browser actions shared by the test catalog."""
from dataclasses import dataclass
from typing import Callable

from selenium.common.exceptions import ElementClickInterceptedException, StaleElementReferenceException
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait

from fixtures import ACCOUNTS, PASSWORD, Fixtures


def css(value):
    return By.CSS_SELECTOR, value


def xpath(value):
    return By.XPATH, value


def literal(value):
    if "'" not in value:
        return f"'{value}'"
    if '"' not in value:
        return f'"{value}"'
    parts = ', "\'", '.join(f"'{part}'" for part in value.split("'"))
    return f"concat({parts})"


def text_is(value, scope="//*"):
    return xpath(f"{scope}[normalize-space(.)={literal(value)}]")


def button(value, scope="//button"):
    return text_is(value, scope)


def aria(value):
    return css(f'[aria-label="{value}"]')


def tour(value):
    return css(f'[data-tour="{value}"]')


class Browser:
    def __init__(self, driver, origin, timeout):
        self.driver = driver
        self.origin = origin
        self.wait = WebDriverWait(driver, timeout, poll_frequency=0.10,
                                  ignored_exceptions=(StaleElementReferenceException, ElementClickInterceptedException))

    def visible_now(self, locator):
        return next((element for element in self.driver.find_elements(*locator) if element.is_displayed()), None)

    def visible(self, locator):
        return self.wait.until(lambda _: self.visible_now(locator), f"Visible element {locator}")

    def click(self, locator):
        def click_enabled(_):
            element = self.visible_now(locator)
            if element and element.is_enabled():
                element.click()
                return True
            return False
        self.wait.until(click_enabled, f"Clickable element {locator}")


class FixtureBrowser(Browser):
    def __init__(self, driver, server, timeout):
        super().__init__(driver, f"http://127.0.0.1:{server.server_port}", timeout)
        self.server = server

    def start(self, case):
        driver = self.driver
        driver.get(self.origin + "/__qa_blank")
        driver.delete_all_cookies()
        driver.execute_script("localStorage.clear(); sessionStorage.clear();")
        self.server.fixtures = Fixtures(case.scenario)
        for key, account in ACCOUNTS.items():
            prefix = "commuter" if key == "commuter" else "driver"
            driver.execute_script("localStorage.setItem(arguments[0], '1');",
                                  f"ts_{prefix}_tour_done:{account['userId']}")
        if case.actor:
            driver.add_cookie({"name": "qa_actor", "value": case.actor, "path": "/", "httpOnly": True})
        driver.get(self.origin + case.route)

@dataclass(frozen=True)
class Step:
    description: str
    perform: Callable[[Browser], object]
    check: bool = False


def click(locator, name):
    return Step(f'Click {name}.', lambda ui: ui.click(locator))


def fill(locator, value, name, *, secret=False):
    def enter(ui):
        element = ui.visible(locator)
        element.send_keys(Keys.CONTROL, "a")
        if value:
            element.send_keys(value)
        else:
            element.send_keys(Keys.BACKSPACE)
    label = "the shared synthetic password" if secret and value == PASSWORD else repr(value)
    return Step(f"Enter {label} in {name}.", enter)


def press(locator, key, name):
    key_name = {Keys.ENTER: "Enter", Keys.ESCAPE: "Escape", Keys.ARROW_DOWN: "Down Arrow", Keys.SPACE: "Space"}[key]
    return Step(f"Press {key_name} in {name}.", lambda ui: ui.visible(locator).send_keys(key))


def refresh():
    return Step("Refresh the page.", lambda ui: ui.driver.refresh())


def see(locator, name):
    return Step(f"{name} is visible.", lambda ui: ui.visible(locator), check=True)


def see_text(value):
    return see(text_is(value), f'“{value}”')


def absent(locator, name):
    def verify(ui):
        ui.wait.until(lambda _: not ui.visible_now(locator), f"Hidden element {locator}")
    return Step(f"{name} is hidden.", verify, check=True)


def attribute(locator, name, expected, label):
    def verify(ui):
        def matches(_):
            element = ui.visible_now(locator)
            return element and element.get_attribute(name) == expected
        ui.wait.until(matches, f"{label} should have {name}={expected!r}")
    return Step(f"{label} has {name}={expected!r}.", verify, check=True)


def enabled(locator, name, expected=True):
    def verify(ui):
        def matches(_):
            element = ui.visible_now(locator)
            return element and element.is_enabled() == expected
        ui.wait.until(matches, f"{name} should be {'enabled' if expected else 'disabled'}")
    return Step(f"{name} is {'enabled' if expected else 'disabled'}.", verify, check=True)


def contains(locator, value, label):
    def verify(ui):
        def matches(_):
            element = ui.visible_now(locator)
            return element and value in element.text
        ui.wait.until(matches, f"{label} should contain {value!r}")
    return Step(f"{label} displays “{value}”.", verify, check=True)


def focused(locator, name):
    def verify(ui):
        ui.wait.until(lambda driver: ui.visible_now(locator) == driver.switch_to.active_element,
                      f"{name} should have focus")
    return Step(f"{name} has keyboard focus.", verify, check=True)


def path_is(path):
    def verify(ui):
        ui.wait.until(lambda driver: driver.current_url == ui.origin + path, f"Browser is at {path}")
    return Step(f"The browser URL ends in {path}.", verify, check=True)


def request(method, path, **fields):
    def verify(ui):
        def matches(_):
            return any(m == method and p == path and all(data.get(key) == value for key, value in fields.items())
                       for m, p, data in ui.server.fixtures.writes)
        ui.wait.until(matches, f"Expected synthetic {method} {path} with {fields}")
    expected_fields = ", ".join(f"{name}={value!r}" for name, value in fields.items())
    details = f" with {expected_fields}" if fields else ""
    return Step(f"The browser sends {method} /api{path}{details}.", verify, check=True)


def no_request(method, path):
    def verify(ui):
        assert not any((m, p) == (method, path) for m, p, _ in ui.server.fixtures.writes), f"Unexpected {method} {path}"
    return Step(f"The browser sends no {method} /api{path} request.", verify, check=True)

