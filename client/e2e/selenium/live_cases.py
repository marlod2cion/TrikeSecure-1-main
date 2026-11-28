"""Adapt the 100 case IDs to deployed data and read-only checks."""
import re
from dataclasses import replace

from selenium.webdriver.common.keys import Keys

from browser import (Step, absent, aria, attribute, button, click, contains, css, enabled, fill,
                     path_is, press, see, see_text, text_is, tour, xpath)
from cases import (CASES, BOOK, CONFIRM, DESTINATION, DRIVER_ACCOUNT, DRIVER_QR, DUTY, EMAIL,
                   FARE_QUOTE, MARKET, MESSAGE, OPEN_DESTINATION, OPEN_PICKUP, PASS,
                   PORTAL, PREVIEW, REPORT, SCAN_SEARCH, SEARCH, SEND, SUBJECT, SUBMIT,
                   TO_LOGIN, TO_REGISTER, TRIP, landmark, login, registration, tap)


def check(description, condition):
    return Step(description, lambda ui: ui.wait.until(lambda _: condition(ui), description), check=True)


def api_ok(path, key):
    def verify(ui):
        response = ui.api(path)
        assert response["status"] == 200, f"Live API returned HTTP {response['status']} for {path}."
        assert isinstance(response["data"], dict) and key in response["data"], f"The live API response is missing {key}."
    return Step(f"The deployed {path} response includes {key}.", verify, check=True)


def account_value(locator, role, field, name, attribute_name=None):
    def matches(ui):
        element = ui.visible_now(locator)
        value = ui.users[role].get(field)
        return element and value and (element.get_attribute(attribute_name) if attribute_name else element.text) == value
    return check(f"{name} matches the verified demo account.", matches)


def demo_vehicle_search(field):
    def search(ui):
        query = ui.demo_vehicle(field)
        fill(SCAN_SEARCH, query, "vehicle search").perform(ui)
        press(SCAN_SEARCH, Keys.ENTER, "vehicle search").perform(ui)
        verified = text_is("Verified Driver", "//p")
        choice = xpath(f'//button[@aria-pressed and contains(., "{ui.demo_vehicle("plateNumber")}") ]')
        result = ui.wait.until(lambda _: ui.visible_now(verified) or ui.visible_now(choice), "Demo vehicle result")
        if result.tag_name == "button":
            ui.click(choice)
    return Step(f"Look up the demo driver's {field} in Scan.", search)


def demo_vehicle_value(locator, field, attribute_name=None):
    def matches(ui):
        element = ui.visible_now(locator)
        return element and ui.demo_vehicle(field) == (element.get_attribute(attribute_name) if attribute_name else element.text)
    return check(f"The displayed {field} matches the live demo driver record.", matches)


def state_for_sos(ui):
    response = ui.api("/rides/active")
    assert response["status"] == 200, "Live active-ride status could not be read."
    ride = response["data"].get("ride") or {}
    expected = bool(ride and ride.get("status") not in {"waiting", "completed", "cancelled"})
    locator = aria("Emergency SOS")
    ui.wait.until(lambda _: bool(ui.visible_now(locator)) == expected,
                  "SOS visibility matches the live commuter ride state")


def commuter_history(label, path, key, field, empty):
    def verify(ui):
        response = ui.api(path + "?limit=20&offset=0")
        assert response["status"] == 200, f"Live {label} history returned HTTP {response['status']}."
        rows = response["data"].get(key)
        assert isinstance(rows, list), f"Live {label} history did not return a list."
        ui.visible(text_is((rows[0].get(field) or "--") if rows else empty))
    return Step(f"The {label} view displays live history or its empty state.", verify, check=True)


def has_text(locator, pattern, description):
    def matches(ui):
        element = ui.visible_now(locator)
        return element and re.search(pattern, element.text)
    return check(description, matches)


OVERRIDES = {}


def live(identifier, title, *steps, **options):
    OVERRIDES[identifier] = dict(title=title, steps=steps, **options)


def commuter(identifier, title, *steps, tab=None, panel=None):
    navigation = (click(tour(f"nav-{tab}"), f"{tab.title()} tab"),) if tab else ()
    if panel:
        navigation += (tap(panel),)
    live(identifier, title, *navigation, *steps, actor="commuter")


def admin(identifier, title, *steps, tab=None, route="/admin"):
    navigation = (tap(tab, "//nav//button"),) if tab else ()
    live(identifier, title, *navigation, *steps, actor="admin", route=route)


live("AUTH-06", "Reject an unknown synthetic account on the deployed gateway",
     *login("selenium-unregistered@example.invalid", "Browser-Check!42"), see_text("Invalid credentials."))
live("AUTH-07", "Clear the invalid-email warning when the email is corrected",
     *login("commuter@local"), see_text("Please enter a valid email address."),
     fill(EMAIL, "selenium-unregistered@example.invalid", "email"),
     absent(text_is("Please enter a valid email address."), "invalid-email warning"))
commuter("AUTH-10", "Sign in to the deployment as the demo commuter", see_text("Where to?"),
         api_ok("/auth/me", "userId"))
live("AUTH-11", "Advertise browser autofill for the sign-in fields",
     attribute(EMAIL, "autocomplete", "email", "email field"),
     attribute(PASS, "autocomplete", "current-password", "password field"))
live("AUTH-12", "Sign in to the deployment as the demo tricycle driver", see_text("Duty Status"),
     api_ok("/auth/me", "userId"), actor="driver")
live("AUTH-16", "Keep a signed-in commuter outside the LGU dashboard", see(PORTAL, "Admin Portal heading"),
     api_ok("/auth/me", "userId"), absent(css(".admin-root"), "LGU dashboard"), actor="commuter", route="/admin")

live("REG-13", "Enable registration after entering valid commuter details", TO_REGISTER,
     *registration(), enabled(SUBMIT, "Register"))
live("REG-14", "Highlight the trike-rider registration role", TO_REGISTER, tap("Trike Rider"),
     see(xpath('//button[normalize-space(.)="Trike Rider" and contains(@class,"text-red-600")]'), "selected Trike Rider role"))
live("REG-15", "Offer a masked confirmation field for registration", TO_REGISTER,
     attribute(CONFIRM, "type", "password", "confirm-password field"),
     attribute(CONFIRM, "autocomplete", "new-password", "confirm-password field"))
live("REG-16", "Return to sign-in after preparing a registration", TO_REGISTER, *registration(),
     TO_LOGIN, see_text("Safe. Secure. Tricycle."), absent(css(".login-expandable.is-open"), "expanded registration fields"))

commuter("RIDE-06", "Keep popular landmarks visible for a one-character search", OPEN_PICKUP,
         fill(SEARCH, "Q", "location search"), see_text("Popular places in Nasugbu"),
         attribute(SEARCH, "aria-expanded", "false", "location search"))
commuter("RIDE-09", "Show the map option in destination search", OPEN_DESTINATION,
         enabled(button("Choose on map", "//dialog[@open]//button"), "Choose on map"))
commuter("RIDE-13", "Display the calculated trip distance for two landmarks", *TRIP,
         has_text(PREVIEW, r"(?:Road|Straight-line) distance\s*·\s*\d+\.\d+ km", "The trip preview displays a distance in kilometers."))
commuter("RIDE-14", "Explain the duration status for live directions", *TRIP,
         has_text(PREVIEW, r"Estimated time\s*·\s*\d+ min|Road directions and ETA are unavailable\.",
                  "The trip preview displays a road ETA or explains why it is unavailable."))
commuter("RIDE-15", "Display a live fare quote and enable booking", *TRIP,
         has_text(FARE_QUOTE, r"^₱\d+\.\d{2}$", "A live fare quote is formatted in Philippine pesos."),
         enabled(BOOK, "Book a Tricycle"))
commuter("RIDE-16", "Clear pickup while retaining the chosen destination", *TRIP,
         click(aria("Clear pickup"), "Clear pickup"), contains(DESTINATION, MARKET, "destination field"),
         enabled(BOOK, "Book a Tricycle", False))
commuter("RIDE-17", "Confirm a map-selected destination without booking",
         OPEN_DESTINATION, tap("Choose on map", "//dialog[@open]//button"),
         tap("Confirm pin", '//div[contains(@class, "v-pin-confirm-banner")]//button'),
         see(css('[data-tour="destination-field"][aria-label^="Edit destination at"]'), "selected pin in the destination field"))
commuter("RIDE-18", "Replace the selected destination with a different landmark", *TRIP,
         OPEN_DESTINATION, landmark("Nasugbu Municipal Hall"),
         contains(DESTINATION, "Nasugbu Municipal Hall", "destination field"),
         see(PREVIEW, "updated trip preview"))

for identifier, search, field, label in [
    ("SAFE-02", "fullName", "fullName", None),
    ("SAFE-03", "bodyNumber", "bodyNumber", "Body Number"),
    ("SAFE-04", "plateNumber", "plateNumber", "Plate Number"),
    ("SAFE-07", "plateNumber", "todaName", "TODA"),
]:
    value = xpath(f'//p[normalize-space(.)="{label}"]/following-sibling::p') if label else xpath(
        '//p[normalize-space(.)="Verified Driver"]/following-sibling::p')
    commuter(identifier, f"Verify the live demo vehicle's {label or 'driver name'}", demo_vehicle_search(search),
             see_text("Verified Driver"), demo_vehicle_value(value, field), tab="scan")

commuter("SAFE-06", "Show a labeled vehicle search field with an input limit",
         attribute(SCAN_SEARCH, "aria-label", "Find a driver or vehicle", "vehicle search"),
         attribute(SCAN_SEARCH, "maxlength", "255", "vehicle search"), tab="scan")
commuter("SAFE-08", "Show SOS only when the demo ride is eligible", see_text("Where to?"),
         Step("SOS button visibility matches the live ride status.", state_for_sos, check=True))
commuter("SAFE-10", "Open a report prefilled with the verified live vehicle", demo_vehicle_search("plateNumber"),
         tap("File a Report"), see_text("Report Center"),
         demo_vehicle_value(css('[placeholder="ABC-1234"]'), "plateNumber", "value"),
         enabled(REPORT, "Submit Report", False), tab="scan")

commuter("ACCT-01", "Show the signed-in demo commuter's name", see_text("My Account"),
         account_value(css('[data-tour="account-tools"] h3'), "commuter", "fullName", "Account name"), tab="account")
commuter("ACCT-02", "Display the verified demo commuter's email in Profile", see_text("Profile Information"),
         account_value(css('[placeholder="Email address"]'), "commuter", "email", "Profile email", "value"),
         tab="account", panel="Profile")

for identifier, label, path, key, field, empty in [
    ("ACCT-06", "Rides", "/rides/history", "rides", "pickupLocation", "No rides yet"),
    ("ACCT-07", "Reports", "/complaints/history", "complaints", "description", "No reports filed"),
    ("ACCT-08", "SOS", "/sos/history", "alerts", "message", "No SOS alerts sent"),
]:
    commuter(identifier, f"Load the live commuter {label} history", tap(label),
             commuter_history(label, path, key, field, empty), tab="account", panel="History")

commuter("ACCT-10", "Open the live support history", see_text("Recent support requests"),
         api_ok("/support/cases", "cases"), tab="account", panel="Support")
commuter("ACCT-12", "Set the support subject and message length limits",
         attribute(SUBJECT, "maxlength", "120", "support subject"),
         attribute(MESSAGE, "maxlength", "2000", "support message"), tab="account", panel="Support")
commuter("ACCT-13", "Refresh the commuter's live support history", tap("Refresh"), see_text("Recent support requests"),
         absent(text_is("Could not load your requests. Try refreshing."), "support history error"),
         api_ok("/support/cases", "cases"), tab="account", panel="Support")
commuter("ACCT-14", "Require a subject before a support request can be sent", fill(MESSAGE, "Synthetic support text.", "Message"),
         enabled(SEND, "Send request", False), tab="account", panel="Support")

live("DRV-02", "Show an enabled duty status checkbox for the approved driver", see_text("Duty Status"),
     attribute(DUTY, "type", "checkbox", "driver duty control"), enabled(DUTY, "driver duty control"), actor="driver")
live("DRV-03", "Return to driver duty controls from the QR card", DRIVER_QR, see_text("Your ID Card"),
     click(tour("driver-nav-home"), "driver Home tab"), see_text("Duty Status"), actor="driver")
live("DRV-04", "Render the live driver's QR identification card", DRIVER_QR, see_text("Your ID Card"),
     check("The QR card displays the demo driver's live body number.",
           lambda ui: ui.visible_now(text_is(ui.demo_vehicle("bodyNumber")))), actor="driver")
live("DRV-05", "Show live driver earnings in pesos", DRIVER_ACCOUNT, see_text("Today's Earnings"),
     has_text(xpath('//p[normalize-space(.)="Today\'s Earnings"]/following-sibling::h3'),
              r"^₱\d+\.\d{2}$", "Today's earnings display a peso amount."), actor="driver")
live("DRV-06", "Load completed trips for the demo driver", DRIVER_ACCOUNT, tap("Trip History"),
     see_text("Trip History"), api_ok("/rides/driver-history?limit=30&offset=0", "rides"), actor="driver")
live("DRV-09", "Sign in as the demo TODA president and open membership tools",
     click(tour("driver-nav-president"), "president navigation"),
     see(xpath('//h2[contains(normalize-space(.), "TODA")]'), "TODA membership heading"), actor="president")
live("DRV-10", "Open franchise and records for the approved demo driver", DRIVER_ACCOUNT,
     click(tour("driver-franchise-menu"), "Franchise & Records"),
     see(text_is("Franchise & Records", "//h2"), "Franchise & Records heading"), actor="driver")

admin("LGU-01", "Sign in to the deployed LGU portal with the demo administrator",
      see_text("LGU Review Center"), api_ok("/auth/me", "userId"))
admin("LGU-02", "Redirect the authenticated gateway to the deployed LGU portal",
      path_is("/admin"), see_text("LGU Review Center"), route="/")
admin("LGU-04", "Display TODA and membership review totals", see_text("Pending TODAs"),
      see_text("Pending Members"), tab="Drivers & Tricycles")

for identifier, tab, prefix in [
    ("LGU-05", "Drivers & Tricycles", "Search by name, plate, TODA, email"),
    ("LGU-06", "Franchises", "Search by name, plate, TODA, email"),
    ("LGU-08", "SOS Alerts", "Search by sender, ride, driver"),
    ("LGU-09", "Complaints", "Search by driver, plate, TODA"),
    ("LGU-12", "Ride Ratings", "Search by driver, body number"),
]:
    filter_input = css(f'input[placeholder^="{prefix}"]')
    admin(identifier, f"Filter deployed {tab} by an unmatched QA term", fill(filter_input, "zzselenium-control-unknownzz", "list filter"),
          has_text(xpath('//main//*[self::p or self::span][normalize-space(.)="0 results"]'), r"0 results",
                   "The live list shows zero results for the unmatched term."), tab=tab)

admin("LGU-07", "Refresh the deployed live-ride monitor", tap("Refresh", "//main//button"),
      see(xpath('//main//p[starts-with(normalize-space(.), "Updated ")]'), "live-ride last update"),
      tab="Live Rides")
admin("LGU-10", "Load current fare settings in the LGU portal", see_text("Base Fare (PHP)"),
      api_ok("/fare/latest", "base_fare"), tab="Fare Settings")

LIVE_CASES = tuple(replace(original, scenario="", live=True, **OVERRIDES.get(original.id, {})) for original in CASES)

